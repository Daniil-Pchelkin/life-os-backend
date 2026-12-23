"""Тесты платёжного потока на фейковой БД.

Настоящий PostgreSQL не нужен: подменяем слой соединения управляемой
in-memory базой, которая ведёт себя как нужные нам таблицы.
Проверяем именно логику денег:

  * заказ СБП создаётся от каталога и не подделывается клиентом;
  * повторное подтверждение оплаты НЕ начисляет срок второй раз;
  * сумма и id платежа сверяются с заказом;
  * продление идёт от конца текущей подписки;
  * payment_flow не верит «Я оплатил», а спрашивает статус у ЮKassa.

Запуск:
    cd life-os-backend
    python -m unittest test_payments_flow -v
"""

from __future__ import annotations

import datetime as dt
import os
import unittest
from unittest import mock

import testconfig  # noqa: E402  (единая настройка окружения)
os.environ.setdefault("DATABASE_URL", "postgresql://fake/fake")

import payment_flow  # noqa: E402
import payments  # noqa: E402
import sbp  # noqa: E402
import subscriptions  # noqa: E402

UTC = dt.timezone.utc


# ---------------------------------------------------------------------------
# Минимальная фейковая БД: поддерживает только те запросы, что нужны слою
# ---------------------------------------------------------------------------

class FakeCursor:
    def __init__(self, db):
        self.db = db
        self._result = []
        self._rowcount = 0
        self.last_sql = ""

    @property
    def rowcount(self):
        return self._rowcount

    def execute(self, sql, params=()):
        s = " ".join(sql.split())
        self.last_sql = s
        self._result = []
        self._rowcount = 0
        db = self.db

        if s.startswith("INSERT INTO users"):
            db["users"].setdefault(params[0], {"username": params[1]})
        elif s.startswith("INSERT INTO sbp_orders"):
            token, tg, username, plan, amount, promo = params
            if token in db["sbp_orders"]:
                raise AssertionError("duplicate token")
            db["sbp_orders"][token] = {
                "token": token, "telegram_id": tg, "username": username,
                "plan_id": plan, "amount_kop": amount, "status": "pending",
                "promo_code": promo, "payment_id": None, "qr_text": None,
                "charge_id": None,
                "created_at": dt.datetime.now(UTC), "paid_at": None,
            }
        elif s.startswith("SELECT * FROM sbp_orders WHERE token"):
            row = db["sbp_orders"].get(params[0])
            self._result = [dict(row)] if row else []
        elif s.startswith("UPDATE sbp_orders SET payment_id"):
            payment_id, qr_text, token = params
            row = db["sbp_orders"].get(token)
            if row and row["status"] == "pending":
                row["payment_id"] = payment_id
                if qr_text:
                    row["qr_text"] = qr_text
                self._rowcount = 1
        elif "UPDATE sbp_orders" in s and "SET status = 'paid'" in s:
            payment_id, charge_id, token, amount, payment_id2 = params
            row = db["sbp_orders"].get(token)
            if (row is not None and row["status"] != "paid"
                    and row["amount_kop"] == amount
                    and (row["payment_id"] is None or row["payment_id"] == payment_id)):
                row["status"] = "paid"
                row["paid_at"] = dt.datetime.now(UTC)
                row["payment_id"] = row["payment_id"] or payment_id
                row["charge_id"] = row["charge_id"] or charge_id
                self._result = [{"telegram_id": row["telegram_id"],
                                 "plan_id": row["plan_id"],
                                 "amount_kop": row["amount_kop"]}]
                self._rowcount = 1
        elif s.startswith("SELECT status, amount_kop, payment_id FROM sbp_orders"):
            row = db["sbp_orders"].get(params[0])
            self._result = ([{"status": row["status"],
                              "amount_kop": row["amount_kop"],
                              "payment_id": row["payment_id"]}]
                            if row else [])
        elif "UPDATE sbp_orders SET status = %s" in s:
            status, token = params
            row = db["sbp_orders"].get(token)
            if row and row["status"] == "pending":
                row["status"] = status
                self._rowcount = 1
        elif s.startswith("SELECT expires_at") and "FROM subscriptions" in s:
            sub = db["subscriptions"].get(params[0])
            self._result = [{
                "expires_at": sub["expires_at"],
                "plan_id": sub.get("plan_id"),
            }] if sub else []
        elif s.startswith("INSERT INTO subscriptions"):
            tg, plan, started, expires = params
            db["subscriptions"][tg] = {
                "telegram_id": tg, "plan_id": plan,
                "started_at": started, "expires_at": expires,
                "auto_renew": False, "is_active": True,
            }
        elif s.startswith("SELECT telegram_id, plan_id, expires_at"):
            sub = db["subscriptions"].get(params[0])
            self._result = [dict(sub)] if sub else []
        elif s.startswith("SELECT discount_percent"):
            promo = db["promo"].get(params[0])
            self._result = [dict(promo)] if promo else []
        elif s.startswith("SELECT bonus_days, discount_percent"):
            promo = db["promo"].get(params[0])
            self._result = [dict(promo)] if promo else []
        elif s.startswith("SELECT code, bonus_days"):
            promo = db["promo"].get(params[0])
            if promo:
                row = dict(promo)
                row["code"] = params[0]
                self._result = [row]
            else:
                self._result = []
        elif s.startswith("SELECT code FROM promo_redemptions"):
            tg = params[0]
            self._result = [
                {"code": r["code"]} for r in db["promo_redemptions"]
                if r["telegram_id"] == tg
            ]
        elif s.startswith("SELECT 1 FROM promo_redemptions"):
            tg, code = params
            hit = any(r["telegram_id"] == tg and r["code"] == code
                      for r in db["promo_redemptions"])
            self._result = [{"?column?": 1}] if hit else []
        elif "UPDATE promo_codes" in s and "RETURNING bonus_days" in s:
            code, now = params
            promo = db["promo"].get(code)
            self._result = []
            self._rowcount = 0
            if promo and promo.get("is_active", True):
                until = promo.get("valid_until")
                if until is None or until > now:
                    if promo["max_uses"] is None or promo["used_count"] < promo["max_uses"]:
                        promo["used_count"] += 1
                        self._result = [{"bonus_days": promo["bonus_days"]}]
                        self._rowcount = 1
        elif "UPDATE promo_codes" in s and "RETURNING discount_percent" in s:
            code, now = params
            promo = db["promo"].get(code)
            self._result = []
            self._rowcount = 0
            if promo and promo.get("is_active", True) and promo.get("discount_percent", 0) > 0:
                until = promo.get("valid_until")
                if until is None or until > now:
                    if promo["max_uses"] is None or promo["used_count"] < promo["max_uses"]:
                        promo["used_count"] += 1
                        self._result = [{"discount_percent": promo["discount_percent"]}]
                        self._rowcount = 1
        elif s.startswith("SELECT is_active, valid_until"):
            promo = db["promo"].get(params[0])
            self._result = [dict(promo)] if promo else []
        elif s.startswith("INSERT INTO promo_redemptions"):
            tg, code = params[0], params[1]
            days = params[2] if len(params) > 2 else 0
            if any(r["telegram_id"] == tg and r["code"] == code
                   for r in db["promo_redemptions"]):
                raise AssertionError("повторное использование кода")
            db["promo_redemptions"].append(
                {"telegram_id": tg, "code": code, "days_granted": days})
        elif s.startswith("SELECT bonus_days FROM users"):
            user = db["users"].get(params[0])
            self._result = [{"bonus_days": user.get("bonus_days", 0)}] if user else []
        elif s.startswith("SELECT promo_bonus_days FROM users"):
            user = db["users"].get(params[0])
            self._result = (
                [{"promo_bonus_days": user.get("promo_bonus_days", 0)}] if user else [])
        elif "UPDATE users" in s and "promo_bonus_days" in s:
            days, cap, days2, cap2, tg, days3, cap3, days4, cap4 = params
            user = db["users"].setdefault(tg, {"username": ""})
            before = user.get("promo_bonus_days", 0)
            add = max(0, min(int(days), int(cap) - before))
            user["bonus_days"] = user.get("bonus_days", 0) + add
            user["promo_bonus_days"] = before + add
            self._result = [{"granted": add}]
            self._rowcount = 1
        elif s.startswith("UPDATE promo_codes SET used_count = used_count - 1"):
            promo = db["promo"].get(params[0])
            if promo:
                promo["used_count"] = max(0, promo["used_count"] - 1)
            self._rowcount = 1
        elif s.startswith("UPDATE promo_codes SET used_count"):
            promo = db["promo"].get(params[0])
            self._rowcount = 0
            if promo:
                if promo["max_uses"] is None or promo["used_count"] < promo["max_uses"]:
                    promo["used_count"] += 1
                    self._rowcount = 1
        elif s.startswith("ALTER TABLE"):
            pass
        else:
            raise AssertionError(f"FakeCursor: неожиданный запрос: {s[:100]}")

    def fetchone(self):
        return self._result[0] if self._result else None

    def fetchall(self):
        return self._result

    def close(self):
        pass


class FakeConn:
    def __init__(self, db):
        self.db = db

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass

    def cursor(self, cursor_factory=None):
        return FakeCursor(self.db)


class Setup(unittest.TestCase):
    def setUp(self):
        self.db = {"users": {}, "sbp_orders": {}, "subscriptions": {},
                   "promo": {}, "promo_redemptions": []}
        import contextlib

        @contextlib.contextmanager
        def conn():
            yield FakeConn(self.db)

        self._patch = mock.patch.object(subscriptions, "connection", conn)
        self._patch.start()

    def tearDown(self):
        self._patch.stop()


class TestSbpOrders(Setup):
    def _create(self, tg=5, plan="m6", amount=None):
        plan_obj = payments.PLANS[plan]
        return subscriptions.create_sbp_order(
            tg, "tester", plan, amounts(amount, plan_obj.price_kop))

    def test_create_pending_order(self):
        token = self._create()
        row = self.db["sbp_orders"][token]
        self.assertEqual(row["status"], "pending")
        self.assertEqual(row["amount_kop"], payments.PLANS["m6"].price_kop)
        self.assertIn(token, self.db["sbp_orders"])

    def test_create_rejects_unknown_plan(self):
        with self.assertRaises(ValueError):
            subscriptions.create_sbp_order(5, "t", "m99", payments.PLANS["m6"].price_kop)

    def test_create_rejects_bad_amount(self):
        for bad in (0, -10, 1):
            with self.assertRaises(ValueError):
                subscriptions.create_sbp_order(5, "t", "m1", bad)

    def test_attach_payment(self):
        token = self._create(plan="m1", amount=payments.PLANS["m1"].price_kop)
        subscriptions.attach_sbp_payment(token, "pay_123", "https://qr.nspk.ru/abc")
        row = self.db["sbp_orders"][token]
        self.assertEqual(row["payment_id"], "pay_123")
        self.assertEqual(row["qr_text"], "https://qr.nspk.ru/abc")

    def test_payment_activates_subscription(self):
        token = self._create(plan="m1", amount=payments.PLANS["m1"].price_kop)
        result = subscriptions.mark_sbp_order_paid(token, "pay_1", payments.PLANS["m1"].price_kop)
        self.assertEqual(result["status"], "paid")
        self.assertEqual(self.db["sbp_orders"][token]["status"], "paid")
        self.assertIn(5, self.db["subscriptions"])

    def test_duplicate_payment_is_idempotent(self):
        """Главный тест денег: повторное событие не даёт второй срок."""
        token = self._create(plan="m1", amount=payments.PLANS["m1"].price_kop)
        first = subscriptions.mark_sbp_order_paid(token, "pay_1", payments.PLANS["m1"].price_kop)
        second = subscriptions.mark_sbp_order_paid(token, "pay_1", payments.PLANS["m1"].price_kop)
        self.assertEqual(first["status"], "paid")
        self.assertEqual(second["status"], "already")
        sub = self.db["subscriptions"][5]
        self.assertEqual(sub["expires_at"], first["expires_at"],
                         "срок не должен увеличиться дважды")

    def test_amount_mismatch_is_not_granted(self):
        token = self._create(plan="m6", amount=payments.PLANS["m6"].price_kop)
        result = subscriptions.mark_sbp_order_paid(token, "pay_1", 9900)
        self.assertEqual(result["status"], "amount_mismatch")
        self.assertNotIn(5, self.db["subscriptions"])

    def test_foreign_payment_id_refused(self):
        token = self._create(plan="m1", amount=payments.PLANS["m1"].price_kop)
        subscriptions.attach_sbp_payment(token, "pay_A")
        result = subscriptions.mark_sbp_order_paid(token, "pay_B", payments.PLANS["m1"].price_kop)
        self.assertEqual(result["status"], "wrong_payment")
        self.assertNotIn(5, self.db["subscriptions"])

    def test_unknown_token(self):
        self.assertEqual(
            subscriptions.mark_sbp_order_paid("a" * 32, "pay", payments.PLANS["m1"].price_kop)["status"],
            "not_found")

    def test_extension_stacks(self):
        """Две покупки подряд суммируют срок."""
        p1 = self._create(plan="m1", amount=payments.PLANS["m1"].price_kop)
        e1 = subscriptions.mark_sbp_order_paid(p1, "p1", payments.PLANS["m1"].price_kop)["expires_at"]
        p2 = self._create(plan="m2", amount=payments.PLANS["m2"].price_kop)
        e2 = subscriptions.mark_sbp_order_paid(p2, "p2", payments.PLANS["m2"].price_kop)["expires_at"]
        self.assertGreater(e2, e1)
        self.assertAlmostEqual((e2 - e1).days, 60, delta=1)

    def test_forever_plan_grants_lifetime(self):
        """Тариф «Навсегда»: 2 690 ₽, 0 месяцев, срок ~200 лет."""
        plan = payments.get_plan("forever")
        self.assertIsNotNone(plan)
        self.assertTrue(plan.lifetime)
        self.assertEqual(plan.price_kop, 269000)
        self.assertEqual(plan.months, 0)
        self.assertEqual(plan.days, 0)
        self.assertEqual(plan.discount_percent, 0)
        token = self._create(plan="forever", amount=plan.price_kop)
        result = subscriptions.mark_sbp_order_paid(token, "pay_forever", plan.price_kop)
        self.assertEqual(result["status"], "paid")
        self.assertTrue(result["lifetime"])
        self.assertEqual(result["months"], 0)
        self.assertGreater((result["expires_at"] - dt.datetime.now(dt.timezone.utc)).days,
                           365 * 100)
        sub = self.db["subscriptions"][5]
        self.assertEqual(sub["plan_id"], "forever")
        self.assertTrue(payments.is_lifetime_expiry(sub["expires_at"]))

    def test_forever_catalog_is_valid(self):
        self.assertEqual(payments.validate_catalog(), [])
        self.assertEqual(payments.ordered_plans()[-1].plan_id, "forever")

    def test_cancel_order(self):
        token = self._create(plan="m1", amount=payments.PLANS["m1"].price_kop)
        subscriptions.close_sbp_order(token, subscriptions.ORDER_CANCELED)
        self.assertEqual(self.db["sbp_orders"][token]["status"], "canceled")
        self.assertNotIn(5, self.db["subscriptions"])
        # Отмена — не запрет: если человек всё же заплатил, деньги не
        # должны пропасть, поэтому подтверждённая оплата начисляется.
        result = subscriptions.mark_sbp_order_paid(token, "p", payments.PLANS["m1"].price_kop)
        self.assertEqual(result["status"], "paid")

    def test_get_order(self):
        token = self._create(plan="m1", amount=payments.PLANS["m1"].price_kop)
        row = subscriptions.get_sbp_order(token)
        self.assertIsNotNone(row)
        self.assertEqual(row["status"], "pending")


class TestRefreshOrder(Setup):
    """payment_flow: статус берём у ЮKassa, а не из «Я оплатил»."""

    def setUp(self):
        super().setUp()
        self.token = subscriptions.create_sbp_order(
            5, "t", "m1", payments.PLANS["m1"].price_kop)
        subscriptions.attach_sbp_payment(self.token, "pay_1")

    def _status(self, **kw):
        base = {"status": "pending", "paid": False, "canceled": False,
                "amount_kop": payments.PLANS["m1"].price_kop, "raw": {"id": "pay_1"}}
        base.update(kw)
        return base

    def test_paid_grants(self):
        with mock.patch.object(sbp, "fetch_payment_status",
                               return_value=self._status(status="succeeded", paid=True)):
            result = payment_flow.refresh_order(self.token)
        self.assertEqual(result["status"], "paid")
        self.assertEqual(result["plan"].plan_id, "m1")

    def test_already_after_second_refresh(self):
        with mock.patch.object(sbp, "fetch_payment_status",
                               return_value=self._status(status="succeeded", paid=True)):
            payment_flow.refresh_order(self.token)
            again = payment_flow.refresh_order(self.token)
        self.assertEqual(again["status"], "already")

    def test_amount_mismatch(self):
        with mock.patch.object(sbp, "fetch_payment_status",
                               return_value=self._status(status="succeeded", paid=True,
                                                         amount_kop=100)):
            result = payment_flow.refresh_order(self.token)
        self.assertEqual(result["status"], "amount_mismatch")
        self.assertNotIn(5, self.db["subscriptions"])

    def test_pending_stays_pending(self):
        with mock.patch.object(sbp, "fetch_payment_status",
                               return_value=self._status()):
            result = payment_flow.refresh_order(self.token)
        self.assertEqual(result["status"], "pending")

    def test_canceled(self):
        with mock.patch.object(sbp, "fetch_payment_status",
                               return_value=self._status(status="canceled", canceled=True)):
            result = payment_flow.refresh_order(self.token)
        self.assertEqual(result["status"], "canceled")

    def test_expired_order(self):
        self.db["sbp_orders"][self.token]["created_at"] = (
            dt.datetime.now(UTC) - dt.timedelta(minutes=120))
        with mock.patch.object(sbp, "fetch_payment_status",
                               return_value=self._status()):
            result = payment_flow.refresh_order(self.token)
        self.assertEqual(result["status"], "expired")

    def test_unknown_order(self):
        self.assertEqual(payment_flow.refresh_order("b" * 32)["status"], "not_found")

    def test_unpaid_order_without_payment_id_stays_pending(self):
        token = subscriptions.create_sbp_order(
            6, "t2", "m1", payments.PLANS["m1"].price_kop)
        self.assertEqual(payment_flow.refresh_order(token)["status"], "pending")


def amounts(value, default):
    return default if value is None else value


class TestPromo(Setup):
    def _add_promo(self, code, pct=20, max_uses=None, used=0, active=True, until=None):
        self.db["promo"][code] = {
            "discount_percent": pct, "max_uses": max_uses,
            "used_count": used, "valid_until": until, "is_active": active,
        }

    def test_valid_promo_resolves(self):
        self._add_promo("START20")
        self.assertEqual(subscriptions.resolve_promo("START20"), 20)

    def test_inactive_promo(self):
        self._add_promo("OLD", active=False)
        self.assertEqual(subscriptions.resolve_promo("OLD"), 0)

    def test_exhausted_promo(self):
        self._add_promo("LIMIT", max_uses=1, used=1)
        self.assertEqual(subscriptions.resolve_promo("LIMIT"), 0)

    def test_expired_promo(self):
        self._add_promo("EXP", until=dt.datetime(2020, 1, 1, tzinfo=UTC))
        self.assertEqual(subscriptions.resolve_promo("EXP"), 0)

    def test_unknown_promo(self):
        self.assertEqual(subscriptions.resolve_promo("NOPE"), 0)
        self.assertEqual(subscriptions.resolve_promo(None), 0)

    def test_consume_increments(self):
        self._add_promo("X", max_uses=2)
        subscriptions.consume_promo("X")
        self.assertEqual(self.db["promo"]["X"]["used_count"], 1)


class TestDiscountPromoRedeem(Setup):
    def _add(self, code="SALE30", pct=30, max_uses=None, used=0, active=True):
        self.db["promo"][code] = {
            "bonus_days": 0, "discount_percent": pct, "max_uses": max_uses,
            "used_count": used, "valid_until": None, "is_active": active,
            "lifetime": False,
        }

    def test_discount_promo_redeemed_once(self):
        self._add()
        out = subscriptions.redeem_discount_promo(9, "u", "SALE30")
        self.assertEqual(out["status"], subscriptions.PROMO_OK)
        self.assertEqual(out["discount_percent"], 30)
        self.assertEqual(self.db["promo"]["SALE30"]["used_count"], 1)
        again = subscriptions.redeem_discount_promo(9, "u", "SALE30")
        self.assertEqual(again["status"], subscriptions.PROMO_USED_BY_ME)
        self.assertEqual(again["discount_percent"], 0)
        self.assertEqual(self.db["promo"]["SALE30"]["used_count"], 1)

    def test_discount_promo_exhausted(self):
        self._add(max_uses=1, used=1)
        out = subscriptions.redeem_discount_promo(9, "u", "SALE30")
        self.assertEqual(out["status"], subscriptions.PROMO_EXHAUSTED)

    def test_days_promo_is_not_discount_promo(self):
        self._add(code="DAYS", pct=0)
        out = subscriptions.redeem_discount_promo(9, "u", "DAYS")
        self.assertNotEqual(out["status"], subscriptions.PROMO_OK)


class TestPromoRedemption(Setup):
    """Промокод, дающий дни доступа.

    Главное, что проверяем: код НАСТОЯЩЕ продлевает доступ (раньше он
    только показывал процент скидки и доступа не давал), и что один и тот
    же код нельзя активировать дважды.
    """

    CAP = 60

    def setUp(self):
        super().setUp()
        self.db["promo_redemptions"] = []

    def _add_promo(self, code, days=10, max_uses=None, used=0, active=True,
                   until=None, pct=0):
        self.db["promo"][code] = {
            "code": code, "bonus_days": days, "discount_percent": pct,
            "max_uses": max_uses, "used_count": used,
            "valid_until": until, "is_active": active,
        }
        self.db["users"].setdefault(777, {"username": "БУЛЬМЕНК"})

    def _redeem(self, code="BONUS10", tg=777):
        return subscriptions.redeem_promo(tg, "bulmenk", code, self.CAP)

    def test_grants_days(self):
        self._add_promo("BONUS10", days=10)
        result = self._redeem()
        self.assertEqual(result["granted"], 10)
        self.assertEqual(result["status"], subscriptions.PROMO_OK)
        self.assertEqual(self.db["users"][777]["promo_bonus_days"], 10)
        self.assertEqual(self.db["promo"]["BONUS10"]["used_count"], 1)

    def test_second_use_by_same_user_gives_nothing(self):
        self._add_promo("BONUS10", days=10)
        self._redeem()
        again = self._redeem()
        self.assertEqual(again["granted"], 0)
        self.assertEqual(again["status"], subscriptions.PROMO_USED_BY_ME)
        self.assertEqual(self.db["users"][777]["promo_bonus_days"], 10)
        self.assertEqual(self.db["promo"]["BONUS10"]["used_count"], 1)

    def test_different_users_each_get_days(self):
        self._add_promo("BONUS10", days=10)
        self.db["users"].setdefault(888, {"username": "other"})
        self._redeem(tg=777)
        out = subscriptions.redeem_promo(888, "other", "BONUS10", self.CAP)
        self.assertEqual(out["granted"], 10)
        self.assertEqual(self.db["promo"]["BONUS10"]["used_count"], 2)

    def test_cap_limits_accumulation(self):
        self._add_promo("BIG", days=40)
        self._add_promo("BIG2", days=40)
        self.assertEqual(self._redeem("BIG")["granted"], 40)
        # предел 60: второму коду достаётся только 20 дней
        self.assertEqual(self._redeem("BIG2")["granted"], 20)
        self.assertEqual(self.db["users"][777]["promo_bonus_days"], 60)

    def test_cap_reached_reports_zero(self):
        self._add_promo("BIG", days=60)
        self._add_promo("BIG2", days=10)
        self.assertEqual(self._redeem("BIG")["granted"], 60)
        out = self._redeem("BIG2")
        self.assertEqual(out["status"], subscriptions.PROMO_OK)
        self.assertEqual(out["granted"], 0)
        self.assertEqual(self.db["users"][777]["promo_bonus_days"], 60)

    def test_exhausted_code_grants_nothing(self):
        self._add_promo("LIMIT", days=10, max_uses=1, used=1)
        out = self._redeem("LIMIT")
        self.assertEqual(out["status"], subscriptions.PROMO_EXHAUSTED)
        self.assertEqual(out["granted"], 0)
        self.assertNotIn("bonus_days", self.db["users"][777])

    def test_expired_code_grants_nothing(self):
        self._add_promo("EXP", days=10, until=dt.datetime(2020, 1, 1, tzinfo=UTC))
        out = self._redeem("EXP")
        self.assertEqual(out["status"], subscriptions.PROMO_EXPIRED)
        self.assertEqual(out["granted"], 0)

    def test_inactive_code_grants_nothing(self):
        self._add_promo("OLD", days=10, active=False)
        out = self._redeem("OLD")
        self.assertEqual(out["status"], subscriptions.PROMO_INACTIVE)
        self.assertEqual(out["granted"], 0)

    def test_unknown_code(self):
        out = self._redeem("NOPE")
        self.assertEqual(out["status"], subscriptions.PROMO_UNKNOWN)
        self.assertEqual(out["granted"], 0)

    def test_lookup_reports_days(self):
        self._add_promo("BONUS10", days=10, pct=0)
        info = subscriptions.lookup_promo("BONUS10")
        self.assertEqual(info["status"], subscriptions.PROMO_OK)
        self.assertEqual(info["bonus_days"], 10)
        self.assertEqual(subscriptions.resolve_promo("BONUS10"), 0)

    def test_lookup_none_is_unknown(self):
        self.assertEqual(subscriptions.lookup_promo(None)["status"],
                         subscriptions.PROMO_UNKNOWN)

    def test_zero_or_negative_days_rejected(self):
        self._add_promo("ZERO", days=0)
        out = self._redeem("ZERO")
        self.assertEqual(out["granted"], 0)
        with self.assertRaises(ValueError):
            with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
                subscriptions.add_promo_bonus_days(cur, 777, -5, self.CAP)


if __name__ == "__main__":
    unittest.main(verbosity=2)
