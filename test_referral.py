"""Тесты наград за рефералов: пригласивший +3 дня, приглашённый +2 дня.

Почему эти тесты важны
======================
Награда за приглашение — прямая выдача бесплатного доступа. Ошибка здесь
стоит денег, а «двойное начисление» открывает дыру: человек может
разослать ссылку на свой второй аккаунт и бесконечно продлевать доступ.

Поэтому проверяем:
  * начисление идёт обоим — пригласившему и приглашённому;
  * повторный /start по той же ссылке не начисляет второй раз;
  * самоприглашение отклоняется;
  * нельзя получить награду задним числом (приглашённый уже был в базе);
  * бонусные дни продлевают и пробный период, и оплаченную подписку;
  * ошибка БД не роняет процесс (/start продолжает работать).

Реальная БД не нужна: `subscriptions.connection` замокан миниатюрной
имитацией PostgreSQL с той же семантикой уникальности по `invitee_id`
и откатом транзакции при исключении.

Запуск:
    cd life-os-backend
    python -m unittest test_referral -v
"""

from __future__ import annotations

import contextlib
import datetime as dt
import os
import unittest
from unittest import mock

os.environ.setdefault("BOT_TOKEN", "123456:TEST-TOKEN")
os.environ.setdefault("WEBAPP_URL", "https://test.example.com")

import access  # noqa: E402
import bot  # noqa: E402
import subscriptions  # noqa: E402

UTC = dt.timezone.utc


# ---------------------------------------------------------------------------
# Имитация БД
# ---------------------------------------------------------------------------

class FakeUniqueViolation(Exception):
    """Копия поведения psycopg2.errors.UniqueViolation (SQLSTATE 23505)."""

    pgcode = "23505"


class FakeDB:
    """Мини-хранилище с семантикой PostgreSQL для нужных запросов.

    Состояние: users (dict), referrals (list), счётчик id.

    `enforce_checks` включает ограничения схемы (UNIQUE invitee_id,
    CHECK referrer_id <> invitee_id). Выключаем их только в отдельных
    тестах, чтобы убедиться: приложение защищено САМО, не полагаясь
    лишь на БД (defence in depth проверяется с двух сторон).
    """

    def __init__(self, enforce_checks: bool = True):
        self.users: dict[int, dict] = {}
        self.referrals: list[dict] = []
        self.next_id = 1
        self.fail_on: str | None = None   # подстрока SQL, на которой «упасть»
        self.enforce_checks = enforce_checks
        self.enforce_unique = enforce_checks
        self.next_insert_returns_nothing = False

    # --- служебное ---------------------------------------------------------

    def _maybe_fail(self, sql: str) -> None:
        if self.fail_on and self.fail_on in sql:
            raise RuntimeError("db is down")

    def snapshot(self) -> dict:
        """Снимок состояния — для проверки отката транзакции."""
        return {
            "users": {k: dict(v) for k, v in self.users.items()},
            "referrals": [dict(r) for r in self.referrals],
        }

    def restore(self, snap: dict) -> None:
        self.users = snap["users"]
        self.referrals = snap["referrals"]


class FakeCursor:
    def __init__(self, db: FakeDB):
        self.db = db
        self._rows: list[dict] = []
        self._columns: list[str] = []

    # --- выполнение --------------------------------------------------------

    def execute(self, sql, params=()):
        s = " ".join(sql.split())
        self.db._maybe_fail(s)
        self._rows = []
        self._columns = []

        if s.startswith("INSERT INTO referrals"):
            self._insert_referral(params)
        elif s.startswith("SELECT created_at FROM users"):
            self._select_user_created_at(params)
        elif s.startswith("INSERT INTO users"):
            self._insert_user(params)
        elif "SET trial_started_at = COALESCE" in s:
            self._update_trial(params)
        elif s.startswith("UPDATE users") and "bonus_days = COALESCE(bonus_days, 0) + " in s:
            self._add_bonus(params)
        elif s.startswith("UPDATE referrals"):
            self._mark_rewarded(params)
        elif s.startswith("SELECT bonus_days"):
            self._select_bonus(params)
        elif s.startswith("DELETE FROM referrals"):
            self._delete_referral(params)
        elif s.startswith("UPDATE users") and "GREATEST" in s:
            self._subtract_bonus(params)
        elif s.startswith("SELECT trial_started_at, first_seen_at"):
            self._select_trial(params)
        else:
            raise AssertionError(f"неожиданный запрос: {s[:90]}")

    # --- отдельные запросы -------------------------------------------------

    def _insert_referral(self, params):
        referrer_id, invitee_id = params
        # CHECK (referrer_id <> invitee_id)
        if self.db.enforce_checks and referrer_id == invitee_id:
            raise FakeUniqueViolation('check constraint "referrals_no_self_invite"')
        # UNIQUE (invitee_id) + ON CONFLICT DO NOTHING:
        # при дубле строки нет и RETURNING ничего не вернёт — начислять нечего.
        if self.db.enforce_unique and any(
            r["invitee_id"] == invitee_id for r in self.db.referrals
        ):
            self._rows = []
            return
        if self.db.next_insert_returns_nothing:
            # Имитация DO NOTHING «снаружи», без реального конфликта:
            # нужно, чтобы проверить именно обработку пустого RETURNING.
            self.db.next_insert_returns_nothing = False
            self._rows = []
            return
        row = {"id": self.db.next_id, "referrer_id": referrer_id,
               "invitee_id": invitee_id, "rewarded": False,
               "created_at": dt.datetime.now(UTC)}
        self.db.next_id += 1
        self.db.referrals.append(row)
        self._rows = [{"id": row["id"]}]

    def _select_user_created_at(self, params):
        row = self.db.users.get(params[0])
        if row is not None:
            self._rows = [{"created_at": row.get("created_at")}]

    def _insert_user(self, params):
        tg_id, username = params
        row = self.db.users.setdefault(tg_id, {
            "telegram_id": tg_id, "username": "", "bonus_days": 0,
            "trial_started_at": None, "first_seen_at": None,
            "created_at": dt.datetime.now(UTC),
        })
        if not row.get("username"):
            row["username"] = username

    def _update_trial(self, params):
        now, now2, tg = params
        row = self.db.users.setdefault(tg, {
            "telegram_id": tg, "username": "", "bonus_days": 0,
            "trial_started_at": None, "first_seen_at": None,
            "created_at": dt.datetime.now(UTC),
        })
        if row.get("trial_started_at") is None:
            row["trial_started_at"] = now
        if row.get("first_seen_at") is None:
            row["first_seen_at"] = now2
        self._rows = [{"trial_started_at": row["trial_started_at"]}]

    def _add_bonus(self, params):
        days, tg = params
        row = self.db.users.get(tg)
        if row is None:
            self._rows = []
            return
        row["bonus_days"] = int(row.get("bonus_days") or 0) + int(days)
        self._rows = [{"bonus_days": row["bonus_days"]}]

    def _mark_rewarded(self, params):
        invitee_id = params[0]
        for r in self.db.referrals:
            if r["invitee_id"] == invitee_id:
                r["rewarded"] = True

    def _select_bonus(self, params):
        row = self.db.users.get(params[0])
        self._rows = [{"bonus_days": row.get("bonus_days") or 0}] if row else []

    def _delete_referral(self, params):
        invitee_id = params[0]
        for i, r in enumerate(self.db.referrals):
            if r["invitee_id"] == invitee_id and r["rewarded"]:
                del self.db.referrals[i]
                self._rows = [{"referrer_id": r["referrer_id"]}]
                return
        self._rows = []

    def _subtract_bonus(self, params):
        days, tg = params
        row = self.db.users.get(tg)
        if row is not None:
            row["bonus_days"] = max(0, int(row.get("bonus_days") or 0) - int(days))

    def _select_trial(self, params):
        row = self.db.users.get(params[0])
        self._rows = [dict(row)] if row else []

    # --- чтение ------------------------------------------------------------

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return list(self._rows)

    def close(self):
        pass


class FakeConn:
    """Соединение с откатом, как у psycopg2 при исключении в блоке with."""

    def __init__(self, db: FakeDB):
        self.db = db

    def cursor(self, cursor_factory=None):
        return FakeCursor(self.db)

    def commit(self):
        pass

    def rollback(self):
        # Реальный откат делает контекстный менеджер `connection()`:
        # он вызывает conn.rollback(), а состояние уже изменено — поэтому
        # для честной имитации восстанавливаем снимок из connection().
        pass

    def close(self):
        pass


class Base(unittest.TestCase):
    """Общая обвязка: подменяет connection() и get_subscription()."""

    def setUp(self):
        self.db = FakeDB()
        self.sub = None
        self._snap = None

        @contextlib.contextmanager
        def conn():
            # Снимок «до транзакции» — для имитации отката
            snapshot = self.db.snapshot()
            fake = FakeConn(self.db)
            try:
                yield fake
            except Exception:
                self.db.restore(snapshot)
                raise

        self._patches = [
            mock.patch.object(subscriptions, "connection", conn),
            mock.patch.object(subscriptions, "get_subscription", lambda tg: self.sub),
            # bot.py и access.py держат СВОИ ссылки на модуль subscriptions,
            # поэтому подменяем и через них — иначе бот ходил бы в настоящую БД.
            mock.patch.object(bot.subscriptions, "connection", conn),
            mock.patch.object(bot.subscriptions, "get_subscription", lambda tg: self.sub),
        ]
        for p in self._patches:
            p.start()
        self.addCleanup(self._stop_patches)
        # БД «настроена»: бот иначе не пойдёт за бонусами
        self._p_hasdb = mock.patch.object(subscriptions, "has_database", lambda: True)
        self._p_hasdb.start()
        self.addCleanup(self._p_hasdb.stop)

        # Ограничение CHECK (referrer_id <> invitee_id) в имитации БД
        # действует по умолчанию — как в настоящей схеме. Тест, который
        # проверяет защиту КОДА, отключает его сам.
        self.db.enforce_checks = True
        self.db.enforce_unique = True

    def _stop_patches(self):
        for p in reversed(self._patches):
            try:
                p.stop()
            except RuntimeError:
                pass

    def _add_user(self, tg_id: int, bonus: int = 0, trial_started=None,
                  created_before: bool = True) -> None:
        """Готовит пользователя «как будто он уже в базе»."""
        self.db.users[tg_id] = {
            "telegram_id": tg_id,
            "username": f"user{tg_id}",
            "bonus_days": bonus,
            "trial_started_at": trial_started,
            "first_seen_at": trial_started,
            "created_at": (dt.datetime.now(UTC) - dt.timedelta(days=30)
                           if created_before else dt.datetime.now(UTC)),
        }

    def bonus(self, tg_id: int) -> int:
        row = self.db.users.get(tg_id)
        return int((row or {}).get("bonus_days") or 0)

    def referrals(self) -> list[dict]:
        return self.db.referrals


# ---------------------------------------------------------------------------
# 1. Базовое начисление
# ---------------------------------------------------------------------------

class TestBonusValues(unittest.TestCase):
    def test_rewards_match_product_rules(self):
        self.assertEqual(access.REFERRER_BONUS_DAYS, 3)
        self.assertEqual(access.INVITEE_BONUS_DAYS, 2)


class TestFirstReferralAwarded(Base):
    def test_referrer_gets_three_and_invitee_gets_two(self):
        self._add_user(1001)            # пригласивший уже пользовался ботом

        result = access.apply_referral_bonus(1001, 2002)

        self.assertEqual(result["referrer_days"], 3)
        self.assertEqual(result["invitee_days"], 2)
        self.assertEqual(self.bonus(1001), 3, "пригласившему +3 дня")
        self.assertEqual(self.bonus(2002), 2, "приглашённому +2 дня")

    def test_referral_row_is_written_and_rewarded(self):
        self._add_user(1001)
        access.apply_referral_bonus(1001, 2002)
        rows = self.referrals()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["referrer_id"], 1001)
        self.assertEqual(rows[0]["invitee_id"], 2002)
        self.assertTrue(rows[0]["rewarded"], "запись помечается как начисленная")

    def test_invitee_trial_starts_at_first_launch(self):
        """Приглашённый — новичок: пробный период начинается при начислении."""
        self._add_user(1001)
        access.apply_referral_bonus(1001, 2002)
        self.assertIsNotNone(self.db.users[2002]["trial_started_at"])

    def test_bonuses_accumulate(self):
        """Два разных друга — два раза по 3 дня пригласившему."""
        self._add_user(1001)
        self.assertIsNotNone(access.apply_referral_bonus(1001, 2002))
        self.assertIsNotNone(access.apply_referral_bonus(1001, 2003))
        self.assertEqual(self.bonus(1001), 6)


# ---------------------------------------------------------------------------
# 2. Идемпотентность
# ---------------------------------------------------------------------------

class TestIdempotency(Base):
    def test_repeated_start_does_not_award_twice(self):
        """Повторный /start по той же ссылке не начисляет бонус снова."""
        self._add_user(1001)
        first = access.apply_referral_bonus(1001, 2002)
        for _ in range(5):
            again = access.apply_referral_bonus(1001, 2002)
            self.assertIsNone(again, "повторный вызов должен вернуть None")

        self.assertIsNotNone(first)
        self.assertEqual(self.bonus(1001), 3, "пригласившему начислено ровно один раз")
        self.assertEqual(self.bonus(2002), 2, "приглашённому начислено ровно один раз")
        self.assertEqual(len(self.referrals()), 1)

    def test_second_referrer_cannot_claim_same_invitee(self):
        """Другой пригласивший за того же человека бонус не получает."""
        self._add_user(1001)
        self._add_user(1003)
        access.apply_referral_bonus(1001, 2002)
        self.assertIsNone(access.apply_referral_bonus(1003, 2002))
        self.assertEqual(self.bonus(1003), 0)

    def test_no_row_from_insert_means_no_award(self):
        """ON CONFLICT DO NOTHING ничего не вернул -> дней не начисляем.

        Это тот же путь, что у параллельного /start: строку успел вставить
        другой запрос. Никаких повторных начислений быть не должно.
        """
        self._add_user(1001)
        self.db.next_insert_returns_nothing = True
        self.assertIsNone(access.apply_referral_bonus(1001, 2002))
        self.assertEqual(self.bonus(1001), 0, "пригласившему ничего")
        self.assertEqual(self.bonus(2002), 0, "приглашённому ничего")
        self.assertEqual(self.referrals(), [], "новая строка не появляется")

    def test_parallel_start_unique_violation_is_safe(self):
        """Гонка: БД бросает 23505 (уникальность) -> None, без дней."""
        self._add_user(1001)

        def racing_execute(self_, sql, params=()):
            if sql.strip().startswith("INSERT INTO referrals"):
                raise FakeUniqueViolation("duplicate key value violates unique constraint")
            raise AssertionError("после конфликта уникальности других запросов быть не должно")

        with mock.patch.object(FakeCursor, "execute", racing_execute):
            result = access.apply_referral_bonus(1001, 2002)
        self.assertIsNone(result)
        self.assertEqual(self.bonus(1001), 0)
        self.assertEqual(self.bonus(2002), 0)


# ---------------------------------------------------------------------------
# 3. Запреты
# ---------------------------------------------------------------------------

class TestSelfReferral(Base):
    def test_self_referral_rejected(self):
        self._add_user(1001)
        self.assertIsNone(access.apply_referral_bonus(1001, 1001))
        self.assertEqual(self.bonus(1001), 0, "самоприглашение не даёт дней")
        self.assertEqual(self.referrals(), [], "строка не создаётся")

    def test_self_referral_is_blocked_by_application_not_only_by_db(self):
        """Защита не должна зависеть только от CHECK-ограничения в схеме.

        Выключаем ограничение в имитации БД (как будто миграция не применилась
        или кто-то снял constraint) — приложение обязано отказать само.
        """
        self._add_user(1001, bonus=5)
        self.db.enforce_checks = False
        self.db.enforce_unique = False
        self.assertIsNone(access.apply_referral_bonus(1001, 1001))
        self.assertEqual(self.bonus(1001), 5, "к своим бонусам ничего не добавилось")
        self.assertEqual(self.referrals(), [])

    def test_self_referral_stays_rejected_after_db_outage(self):
        """Даже когда БД недоступна, самоприглашение — отказ, а не «попробуем позже».

        Тест НЕ мокает connection: он проверяет, что до БД дело не доходит
        (иначе ошибка БД замаскировала бы отсутствие проверки).
        """
        db_state = {"used": False}

        @contextlib.contextmanager
        def tracking_conn():
            db_state["used"] = True
            yield None

        with mock.patch.object(subscriptions, "connection", tracking_conn):
            self.assertIsNone(access.apply_referral_bonus(1001, 1001))
        self.assertFalse(db_state["used"], "для самоприглашения БД не нужна")

    def test_invalid_ids_rejected(self):
        for bad in [(0, 2002), (1001, 0), (-5, 2002), (1001, -5)]:
            self.assertIsNone(access.apply_referral_bonus(*bad))
        for bad in [("x", 2002), (None, 2002), (1001, "y")]:
            self.assertIsNone(access.apply_referral_bonus(*bad))


class TestNoBackdatedReward(Base):
    def test_already_registered_invitee_is_not_rewarded(self):
        """«Задним числом» награждать нельзя: человек уже пользовался ботом."""
        self._add_user(1001)
        self._add_user(2002)          # приглашённый уже есть в базе

        self.assertIsNone(access.apply_referral_bonus(1001, 2002))
        self.assertEqual(self.bonus(1001), 0)
        self.assertEqual(self.bonus(2002), 0)
        self.assertEqual(self.referrals(), [], "транзакция откатывается целиком")

    def test_next_real_referral_still_works_after_rejection(self):
        self._add_user(1001)
        self._add_user(2002)
        self.assertIsNone(access.apply_referral_bonus(1001, 2002))
        self.assertIsNotNone(access.apply_referral_bonus(1001, 2003))
        self.assertEqual(self.bonus(1001), 3)


# ---------------------------------------------------------------------------
# 4. Fail-closed: ошибки БД
# ---------------------------------------------------------------------------

class TestDatabaseErrors(Base):
    def test_db_error_returns_none_and_does_not_raise(self):
        self._add_user(1001)
        self.db.fail_on = "INSERT INTO referrals"
        self.assertIsNone(access.apply_referral_bonus(1001, 2002))
        self.assertEqual(self.bonus(1001), 0)

    def test_error_during_bonus_update_rolls_back(self):
        """Сбой на середине не оставляет «полунаграды»."""
        self._add_user(1001)
        self.db.fail_on = "UPDATE users SET bonus_days"
        self.assertIsNone(access.apply_referral_bonus(1001, 2002))
        self.assertEqual(self.bonus(1001), 0, "пригласивший без бонуса")
        self.assertEqual(self.bonus(2002), 0, "приглашённый без бонуса")
        self.assertEqual(self.referrals(), [], "запись откатывается")

    def test_connection_failure_is_swallowed(self):
        @contextlib.contextmanager
        def broken():
            raise subscriptions.StorageError("no db")
            yield  # pragma: no cover

        with mock.patch.object(subscriptions, "connection", broken):
            self.assertIsNone(access.apply_referral_bonus(1001, 2002))

    def test_check_access_survives_bonus_read_error(self):
        """Не прочитались бонусные дни -> доступ считается БЕЗ бонуса."""
        started = dt.datetime.now(UTC) - dt.timedelta(days=1)
        self._add_user(1001, bonus=10, trial_started=started)
        self.db.fail_on = "SELECT bonus_days"
        state = access.check_access(1001)
        self.assertTrue(state.allowed)
        # 3 дня пробника − 1 день = 2 дня, бонус НЕ применился
        self.assertEqual(state.trial_days_left, 2)


# ---------------------------------------------------------------------------
# 5. Бонусные дни в check_access
# ---------------------------------------------------------------------------

class TestBonusInAccess(Base):
    def test_bonus_extends_trial(self):
        started = dt.datetime.now(UTC) - dt.timedelta(days=2)
        self._add_user(1001, bonus=0, trial_started=started)
        without = access.check_access(1001)

        self._add_user(1001, bonus=5, trial_started=started)
        with_bonus = access.check_access(1001)

        self.assertTrue(with_bonus.allowed)
        self.assertEqual(
            with_bonus.trial_days_left, without.trial_days_left + 5,
            "бонус должен добавлять дни к пробному периоду",
        )

    def test_bonus_revives_expired_trial(self):
        """Бонус может вернуть доступ: пробник кончился, но +5 дней хватает."""
        started = dt.datetime.now(UTC) - dt.timedelta(days=access.TRIAL_DAYS + 2)
        self._add_user(1001, bonus=5, trial_started=started)
        state = access.check_access(1001)
        self.assertTrue(state.allowed)
        self.assertEqual(state.reason, "trial")

    def test_expired_trial_and_bonus_still_blocks(self):
        started = dt.datetime.now(UTC) - dt.timedelta(days=access.TRIAL_DAYS + 1)
        self._add_user(1001, bonus=0, trial_started=started)
        state = access.check_access(1001)
        self.assertFalse(state.allowed)
        self.assertEqual(state.reason, "trial_expired")

    def test_bonus_extends_paid_subscription(self):
        expires = dt.datetime.now(UTC) + dt.timedelta(days=10)
        self.sub = {
            "telegram_id": 1001, "plan_id": "m1", "expires_at": expires,
            "auto_renew": False, "is_active": True,
            "active": True, "days_left": 10,
        }
        self._add_user(1001, bonus=3)
        state = access.check_access(1001)
        self.assertTrue(state.allowed)
        self.assertEqual(state.reason, "paid")
        self.assertEqual(state.expires_at, expires + dt.timedelta(days=3))
        self.assertEqual(state.days_left, 13)

    def test_bonus_revives_expired_paid_subscription(self):
        """Подписка истекла 1 день назад, но есть +3 бонусных дня -> доступ есть."""
        expires = dt.datetime.now(UTC) - dt.timedelta(days=1)
        self.sub = {
            "telegram_id": 1001, "plan_id": "m1", "expires_at": expires,
            "auto_renew": False, "is_active": True,
            "active": False, "days_left": 0,
        }
        self._add_user(1001, bonus=3)
        state = access.check_access(1001)
        self.assertTrue(state.allowed)
        self.assertEqual(state.reason, "paid")

    def test_no_bonus_keeps_old_behaviour(self):
        """Без бонуса правила доступа не изменились."""
        started = dt.datetime.now(UTC) - dt.timedelta(days=1, hours=6)
        self._add_user(1001, bonus=0, trial_started=started)
        state = access.check_access(1001)
        self.assertTrue(state.allowed)
        self.assertEqual(state.trial_days_left, 2)


# ---------------------------------------------------------------------------
# 6. Бот: /start по реферальной ссылке
# ---------------------------------------------------------------------------

class FakeBot:
    def __init__(self):
        self.sent: list[tuple[int, str]] = []

    async def send_message(self, chat_id, text, **kwargs):
        self.sent.append((chat_id, text))


class FakeMessage:
    def __init__(self, user_id: int, bot_: FakeBot):
        self.from_user = mock.Mock(id=user_id, first_name="Новичок", username="newbie")
        self.bot = bot_
        self.answers: list[str] = []

    async def answer(self, text, **kwargs):
        self.answers.append(text)


class TestBotStartFlow(Base):
    """Сквозной сценарий: пришёл по ссылке -> награда -> приветствие."""

    def _run_start(self, user_id: int, referrer_id):
        import asyncio
        fake_bot = FakeBot()
        message = FakeMessage(user_id, fake_bot)
        asyncio.run(bot._send_welcome(message, referrer_id=referrer_id))
        return fake_bot, message

    def test_invitee_sees_bonus_in_welcome(self):
        self._add_user(1001)
        fake_bot, message = self._run_start(2002, 1001)

        welcome = message.answers[-1]
        self.assertIn("+2 дн. доступа по приглашению", welcome)
        self.assertEqual(self.bonus(2002), 2)

    def test_referrer_is_told_how_many_days(self):
        self._add_user(1001)
        fake_bot, _ = self._run_start(2002, 1001)

        self.assertEqual(len(fake_bot.sent), 1, "пригласивший получает уведомление")
        chat_id, text = fake_bot.sent[0]
        self.assertEqual(chat_id, 1001)
        self.assertIn("+3 дн. доступа", text)
        self.assertIn("новый участник", text)

    def test_second_start_does_not_promise_again(self):
        self._add_user(1001)
        self._run_start(2002, 1001)            # первый запуск — бонус
        fake_bot, message = self._run_start(2002, 1001)   # повторный

        self.assertNotIn("+2 дн. доступа по приглашению", message.answers[-1])
        _, text = fake_bot.sent[-1]
        self.assertIn("уже начислен ранее", text)
        self.assertEqual(self.bonus(1001), 3, "второй раз не начислено")

    def test_db_error_does_not_break_start(self):
        """Fail-closed: ошибка БД в награде не мешает человеку войти."""
        self._add_user(1001)
        self.db.fail_on = "INSERT INTO referrals"
        fake_bot, message = self._run_start(2002, 1001)

        welcome = message.answers[-1]
        self.assertIn("AXIOM // LIFE_OS АКТИВИРОВАН", welcome)
        self.assertNotIn("+2 дн.", welcome)

    def test_plan_bonus_text_mentions_both_sides(self):
        self.assertIn("+3", bot.REFERRAL_REWARD_TEXT)
        self.assertIn("+2", bot.REFERRAL_REWARD_TEXT)


if __name__ == "__main__":
    unittest.main(verbosity=2)
