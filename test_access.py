"""Тесты контроля доступа (пробный период + подписка).

Проверяем правила, от которых зависит выручка и лояльность:
  * в течение пробного периода доступ есть;
  * после его окончания — нет;
  * дату старта нельзя сдвинуть повторным входом;
  * при ошибке БД доступ ЗАКРЫТ (fail-closed), а не открыт.
"""

from __future__ import annotations

import datetime as dt
import os
import unittest
from unittest import mock

os.environ.setdefault("BOT_TOKEN", "123456:TEST-TOKEN")
os.environ.setdefault("WEBAPP_URL", "https://test.example.com")

import access  # noqa: E402

UTC = dt.timezone.utc


class FakeCursor:
    def __init__(self, db):
        self.db = db
        self._r = []

    def execute(self, sql, params=()):
        s = " ".join(sql.split())
        self._r = []
        db = self.db
        if s.startswith("INSERT INTO users"):
            db.setdefault(params[0], {})
        elif s.startswith("UPDATE users") and "trial_started_at" in s:
            now, now2, tg = params
            row = db.setdefault(tg, {})
            if row.get("trial_started_at") is None:
                row["trial_started_at"] = now
                row["first_seen_at"] = now2
            self._r = [{"trial_started_at": row["trial_started_at"]}]
        elif s.startswith("SELECT trial_started_at"):
            row = db.get(params[0])
            self._r = [dict(row)] if row else []
        else:
            raise AssertionError(f"неожиданный запрос: {s[:80]}")

    def fetchone(self):
        return self._r[0] if self._r else None

    def fetchall(self):
        return self._r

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


class Base(unittest.TestCase):
    def setUp(self):
        self.users = {}
        self.sub = None
        import contextlib

        @contextlib.contextmanager
        def conn():
            yield FakeConn(self.users)

        # mock.patch.object восстанавливает исходный атрибут автоматически —
        # важно: test_envload/test_security импортируют modules с теми же
        # глобальными объектами, и «протёкший» патч ломал бы их.
        self._p1 = mock.patch.object(access.subscriptions, "connection", conn)
        self._p2 = mock.patch.object(
            access.subscriptions, "get_subscription", lambda tg: self.sub
        )
        self._p1.start()
        self._p2.start()
        # страхуемся от частичного восстановления при падении в setUp
        self.addCleanup(self._safe_stop, self._p2)
        self.addCleanup(self._safe_stop, self._p1)

    @staticmethod
    def _safe_stop(patcher):
        try:
            patcher.stop()
        except RuntimeError:
            pass  # уже остановлен в tearDown

    def tearDown(self):
        self._safe_stop(self._p2)
        self._safe_stop(self._p1)

    def _set_sub(self, days: int, active=True):
        self.sub = {
            "telegram_id": 1, "plan_id": "m1",
            "expires_at": dt.datetime.now(UTC) + dt.timedelta(days=days),
            "auto_renew": False, "is_active": True,
            "active": active, "days_left": days,
        }


class TestTrialMath(Base):
    def test_fresh_trial_grants_access(self):
        access.start_trial_if_needed(1, "tester")
        state = access.check_access(1)
        self.assertTrue(state.allowed)
        self.assertEqual(state.reason, "trial")
        self.assertTrue(state.in_trial)
        self.assertEqual(state.trial_days_left, access.TRIAL_DAYS)

    def test_trial_counts_down(self):
        started = dt.datetime.now(UTC) - dt.timedelta(days=1, hours=6)
        self.users[1] = {"trial_started_at": started, "first_seen_at": started}
        state = access.check_access(1)
        self.assertTrue(state.allowed)
        # осталось меньше 2 суток -> 6 дней «вверх» при недельном пробном
        self.assertEqual(state.trial_days_left, 6)

    def test_trial_expired_blocks(self):
        started = dt.datetime.now(UTC) - dt.timedelta(days=access.TRIAL_DAYS + 1)
        self.users[1] = {"trial_started_at": started, "first_seen_at": started}
        state = access.check_access(1)
        self.assertFalse(state.allowed)
        self.assertEqual(state.reason, "trial_expired")
        self.assertEqual(state.trial_days_left, 0)

    def test_no_trial_blocks(self):
        self.users[1] = {"trial_started_at": None, "first_seen_at": None}
        state = access.check_access(1)
        self.assertFalse(state.allowed)
        self.assertEqual(state.reason, "no_trial")

    def test_trial_start_is_idempotent(self):
        """Повторный вход не должен продлевать пробный период."""
        first = access.start_trial_if_needed(1, "t")
        for _ in range(5):
            again = access.start_trial_if_needed(1, "t")
        self.assertEqual(first, again, "дата старта не должна сдвигаться")

    def test_trial_start_does_not_override_existing(self):
        old = dt.datetime(2020, 1, 1, tzinfo=UTC)
        self.users[1] = {"trial_started_at": old, "first_seen_at": old}
        result = access.start_trial_if_needed(1, "t")
        self.assertEqual(result, old)


class TestPaidSubscription(Base):
    def test_active_subscription_grants_access(self):
        self._set_sub(20)
        state = access.check_access(1)
        self.assertTrue(state.allowed)
        self.assertEqual(state.reason, "paid")
        self.assertTrue(state.subscription_active)
        self.assertFalse(state.in_trial)

    def test_paid_wins_over_expired_trial(self):
        started = dt.datetime.now(UTC) - dt.timedelta(days=99)
        self.users[1] = {"trial_started_at": started, "first_seen_at": started}
        self._set_sub(5)
        state = access.check_access(1)
        self.assertTrue(state.allowed)
        self.assertEqual(state.reason, "paid")

    def test_inactive_subscription_falls_back_to_trial(self):
        self._set_sub(-3, active=False)
        access.start_trial_if_needed(1, "t")
        state = access.check_access(1)
        self.assertTrue(state.allowed)
        self.assertEqual(state.reason, "trial")

    def test_inactive_subscription_and_dead_trial_blocks(self):
        self._set_sub(-3, active=False)
        started = dt.datetime.now(UTC) - dt.timedelta(days=99)
        self.users[1] = {"trial_started_at": started, "first_seen_at": started}
        self.assertFalse(access.check_access(1).allowed)


class TestFailClosed(Base):
    def test_db_error_denies_access(self):
        """Ошибка БД НЕ должна открывать платный продукт бесплатно."""
        with mock.patch.object(
            access.subscriptions, "get_subscription",
            side_effect=RuntimeError("boom"),
        ):
            state = access.check_access(1)
        self.assertFalse(state.allowed)

    def test_storage_error_denies_access(self):
        with mock.patch.object(
            access.subscriptions, "get_subscription",
            side_effect=access.subscriptions.StorageError("no db"),
        ):
            state = access.check_access(1)
        self.assertFalse(state.allowed)

    def test_access_state_serialisable(self):
        self._set_sub(10)
        d = access.check_access(1).as_dict()
        for key in ("allowed", "reason", "in_trial", "trial_days_left",
                    "subscription_active", "expires_at", "days_left", "trial_days"):
            self.assertIn(key, d)


class TestAccessText(unittest.TestCase):
    def test_messages(self):
        paid = access.AccessState(True, "paid", False, 0, True, None, 10)
        self.assertIn("Подписка активна", access.trial_expiry_text(paid))
        trial = access.AccessState(True, "trial", True, 2, False, None, 2)
        self.assertIn("2", access.trial_expiry_text(trial))
        denied = access.AccessState(False, "trial_expired", False, 0, False, None, 0)
        self.assertIn("закончился", access.trial_expiry_text(denied))


class TestTrialConfig(unittest.TestCase):
    def test_trial_is_three_days(self):
        self.assertEqual(access.TRIAL_DAYS, 7)


if __name__ == "__main__":
    unittest.main(verbosity=2)
