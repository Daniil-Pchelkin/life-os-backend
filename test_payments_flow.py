"""Тесты платёжного потока на фейковой БД.

Настоящий PostgreSQL не нужен: подменяем слой соединения управляемой
in-memory базой, которая ведёт себя как нужные нам таблицы.
Проверяем именно логику денег:

  * pre_checkout одобряется только при совпадении суммы;
  * повторный successful_payment НЕ начисляет срок второй раз;
  * чужой payload не активирует подписку;
  * продление идёт от конца текущей подписки.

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

import payments  # noqa: E402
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
        elif s.startswith("INSERT INTO payments"):
            # INSERT задаёт currency литералом 'XTR', поэтому параметров 4.
            tg, plan, payload, amount = params
            if payload in db["payments"]:
                raise AssertionError("duplicate payload")
            db["payments"][payload] = {
                "id": len(db["payments"]) + 1,
                "telegram_id": tg, "plan_id": plan, "payload": payload,
                "amount_stars": amount, "currency": "XTR", "status": "pending",
            }
        elif s.startswith("SELECT * FROM payments WHERE payload"):
            p = db["payments"].get(params[0])
            self._result = [dict(p)] if p else []
        elif s.startswith("UPDATE payments SET status = 'failed'"):
            p = db["payments"].get(params[0])
            if p and p["status"] == "pending":
                p["status"] = "failed"
        elif s.startswith("SELECT * FROM payments WHERE payload") and "FOR UPDATE" in s:
            p = db["payments"].get(params[0])
            self._result = [dict(p)] if p else []
        elif s.startswith("UPDATE payments SET status = 'paid'"):
            charge, tg_charge, prov_charge, pid = params
            for p in db["payments"].values():
                if p["id"] == pid:
                    p["status"] = "paid"
                    p["charge_id"] = charge
        elif s.startswith("SELECT expires_at FROM subscriptions"):
            sub = db["subscriptions"].get(params[0])
            self._result = [{"expires_at": sub["expires_at"]}] if sub else []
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
            # lookup_promo: колонки читаются поимённо из словаря.
            promo = db["promo"].get(params[0])
            self._result = [dict(promo)] if promo else []
        elif s.startswith("SELECT code, bonus_days"):
            # redeem_promo: строка блокируется на время транзакции.
            promo = db["promo"].get(params[0])
            if promo:
                row = dict(promo)
                row["code"] = params[0]
                self._result = [row]
            else:
                self._result = []
        elif s.startswith("SELECT code FROM promo_redemptions"):
            # redeem_promo заранее читает, какие коды человек уже брал.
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
            # Бронь использования: активность, срок и лимит проверяются
            # прямо в UPDATE, чтобы не тратить запросы транзакции.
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
        elif s.startswith("SELECT is_active, valid_until"):
            promo = db["promo"].get(params[0])
            self._result = [dict(promo)] if promo else []
        elif s.startswith("INSERT INTO promo_redemptions"):
            tg, code, days = params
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
            # Один запрос: предел и начисление. SQL прибавляет
            # min(days, cap - было) и возвращает ровно эту прибавку.
            days, cap, days2, cap2, tg, days3, cap3, days4, cap4 = params
            user = db["users"].setdefault(tg, {"username": ""})
            before = user.get("promo_bonus_days", 0)
            add = max(0, min(int(days), int(cap) - before))
            user["bonus_days"] = user.get("bonus_days", 0) + add
            user["promo_bonus_days"] = before + add
            self._result = [{"granted": add}]
            self._rowcount = 1
        elif s.startswith("INSERT INTO promo_redemptions"):
            tg, code, days = params
            already = any(r["telegram_id"] == tg and r["code"] == code
                          for r in db["promo_redemptions"])
            if not already:
                db["promo_redemptions"].append(
                    {"telegram_id": tg, "code": code, "days_granted": days})
                self._rowcount = 1
            else:
                self._rowcount = 0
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


class FakeDB:
    def __init__(self):
        self.data = {"users": {}, "payments": {}, "subscriptions": {}, "promo": {}}

    def __enter__(self):
        import contextlib
        self._ctx = contextlib.nullcontext(FakeConn(self.data))
        return self._ctx.__enter__()

    def __exit__(self, *a):
        return self._ctx.__exit__(*a)


def fake_connection(db):
    return lambda: FakeDB.__new__(FakeDB).__init__() or FakeDB()


class Setup(unittest.TestCase):
    def setUp(self):
        self.db = {"users": {}, "payments": {}, "subscriptions": {}, "promo": {}}
        import contextlib

        @contextlib.contextmanager
        def conn():
            yield FakeConn(self.db)

        self._patch = mock.patch.object(subscriptions, "connection", conn)
        self._patch.start()

    def tearDown(self):
        self._patch.stop()


class TestPaymentFlow(Setup):
    def test_create_pending_payment(self):
        payload = subscriptions.create_pending_payment(5, "tester", "m6", 630)
        self.assertIn(payload, self.db["payments"])
        self.assertEqual(self.db["payments"][payload]["status"], "pending")
        self.assertEqual(self.db["payments"][payload]["amount_stars"], 630)

    def test_create_rejects_unknown_plan(self):
        with self.assertRaises(ValueError):
            subscriptions.create_pending_payment(5, "t", "m99", 100)

    def test_create_rejects_bad_amount(self):
        for bad in (0, -10):
            with self.assertRaises(ValueError):
                subscriptions.create_pending_payment(5, "t", "m1", bad)

    def test_payment_activates_subscription(self):
        payload = subscriptions.create_pending_payment(5, "t", "m1", 150)
        expiry = subscriptions.mark_paid_and_extend(payload, 5, "chg1", "prov1")
        self.assertIsNotNone(expiry)
        self.assertEqual(self.db["payments"][payload]["status"], "paid")
        self.assertIn(5, self.db["subscriptions"])

    def test_duplicate_payment_is_idempotent(self):
        """Главный тест денег: повторное событие не даёт второй срок."""
        payload = subscriptions.create_pending_payment(5, "t", "m1", 150)
        first = subscriptions.mark_paid_and_extend(payload, 5, "chg1", None)
        second = subscriptions.mark_paid_and_extend(payload, 5, "chg1", None)
        self.assertIsNotNone(first)
        self.assertIsNone(second, "повторное зачисление должно игнорироваться")
        sub = self.db["subscriptions"][5]
        self.assertEqual(sub["expires_at"], first, "срок не должен увеличиться дважды")

    def test_foreign_payload_refused(self):
        """Чужой payload не должен активировать подписку."""
        payload = subscriptions.create_pending_payment(5, "t", "m1", 150)
        result = subscriptions.mark_paid_and_extend(payload, 999, "chg", None)
        self.assertIsNone(result)
        self.assertNotIn(999, self.db["subscriptions"])
        self.assertEqual(self.db["payments"][payload]["status"], "pending")

    def test_unknown_payload_returns_none(self):
        self.assertIsNone(subscriptions.mark_paid_and_extend("sub:1:m1:" + "a" * 16, 1, None, None))

    def test_extension_stacks(self):
        """Две покупки подряд суммируют срок."""
        p1 = subscriptions.create_pending_payment(5, "t", "m1", 150)
        e1 = subscriptions.mark_paid_and_extend(p1, 5, "c1", None)
        p2 = subscriptions.create_pending_payment(5, "t", "m2", 270)
        e2 = subscriptions.mark_paid_and_extend(p2, 5, "c2", None)
        self.assertGreater(e2, e1)
        self.assertAlmostEqual((e2 - e1).days, 60, delta=1)

    def test_cancel_payment(self):
        payload = subscriptions.create_pending_payment(5, "t", "m1", 150)
        subscriptions.cancel_payment(payload)
        self.assertEqual(self.db["payments"][payload]["status"], "failed")
        # отменённый заказ нельзя оплатить
        self.assertIsNone(subscriptions.mark_paid_and_extend(payload, 5, "c", None))

    def test_get_pending_payment(self):
        payload = subscriptions.create_pending_payment(5, "t", "m1", 150)
        row = subscriptions.get_pending_payment(payload)
        self.assertIsNotNone(row)
        self.assertEqual(row["status"], "pending")


class TestPreCheckoutValidation(Setup):
    """Проверяем правила проверки заказа до оплаты (логика, не HTTP)."""

    def _validate(self, total_amount, payload, currency="XTR"):
        """Повторяет логику on_pre_checkout без Telegram-объектов."""
        parsed = payments.parse_payload(payload)
        if parsed is None:
            return False
        pending = subscriptions.get_pending_payment(payload)
        if pending is None or pending["status"] != "pending":
            return False
        if currency != pending["currency"]:
            return False
        if total_amount != pending["amount_stars"]:
            return False
        return True

    def test_correct_amount_accepted(self):
        payload = subscriptions.create_pending_payment(5, "t", "m6", 630)
        self.assertTrue(self._validate(630, payload))

    def test_wrong_amount_rejected(self):
        payload = subscriptions.create_pending_payment(5, "t", "m6", 630)
        self.assertFalse(self._validate(1, payload), "подмена суммы должна отвергаться")
        self.assertFalse(self._validate(99999, payload))

    def test_wrong_currency_rejected(self):
        payload = subscriptions.create_pending_payment(5, "t", "m6", 630)
        self.assertFalse(self._validate(630, payload, currency="USD"))

    def test_unknown_payload_rejected(self):
        self.assertFalse(self._validate(100, "sub:1:m1:" + "b" * 16))

    def test_forged_payload_rejected(self):
        self.assertFalse(self._validate(100, "garbage"))
        self.assertFalse(self._validate(100, None))

    def test_already_paid_rejected(self):
        payload = subscriptions.create_pending_payment(5, "t", "m1", 150)
        subscriptions.mark_paid_and_extend(payload, 5, "c", None)
        self.assertFalse(self._validate(150, payload), "оплаченный заказ нельзя оплатить снова")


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
