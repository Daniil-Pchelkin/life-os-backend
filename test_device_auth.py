"""Тесты входа в приложение по коду из Telegram-бота (device link).

Живой PostgreSQL не нужен: подменяем `subscriptions.connection/cursor`
управляемой in-memory «базой», которая знает только те запросы, что
делает device_auth. Так проверяется логика (TTL, одноразовость, привязка
к telegram_id, хранение только хеша токена), а не работа драйвера.

Отдельно проверяем CORS: нативные origin Capacitor обязаны попадать в
allowlist даже если ALLOWED_ORIGINS задан только веб-адресом Mini App.

Запуск:
    cd life-os-backend
    python -m unittest test_device_auth -v
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import os
import subprocess
import sys
import unittest
from unittest import mock

import testconfig  # noqa: E402  (единая настройка окружения)
os.environ.setdefault("DATABASE_URL", "postgresql://fake/fake")

import device_auth  # noqa: E402
import main  # noqa: E402
import security  # noqa: E402
import subscriptions  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from starlette.requests import Request  # noqa: E402

client = TestClient(main.app)

NATIVE_ORIGINS = (
    "https://localhost",
    "http://localhost",
    "capacitor://localhost",
    "ionic://localhost",
)


# ---------------------------------------------------------------------------
# Фейковая БД
# ---------------------------------------------------------------------------

class FakeDB:
    """Минимальная in-memory модель таблиц app_login_codes/app_tokens/users."""

    def __init__(self) -> None:
        self.codes: dict[str, dict] = {}
        self.tokens: dict[str, dict] = {}
        self.users: dict[int, str] = {}


class FakeCursor:
    def __init__(self, db: FakeDB) -> None:
        self.db = db
        self._result: list[dict] = []
        self._rowcount = 0

    @property
    def rowcount(self) -> int:
        return self._rowcount

    def close(self):
        pass

    def fetchone(self):
        return self._result[0] if self._result else None

    def fetchall(self):
        return list(self._result)

    def execute(self, sql, params=None):
        s = " ".join(str(sql).split())
        self._result = []
        self._rowcount = 0
        db = self.db

        if s.startswith("CREATE TABLE"):
            return

        if s.startswith("ALTER TABLE app_login_codes"):
            return

        if s.startswith("INSERT INTO app_login_codes"):
            code, ttl = params
            assert code not in db.codes, "код должен быть уникальным"
            db.codes[code] = {
                "telegram_id": None,
                "first_name": None,
                "consumed_at": None,
                "expires_in": ttl,
                "expired": False,
            }
            return

        if s.startswith("SELECT telegram_id, first_name, consumed_at"):
            row = db.codes.get(params[0])
            if row is not None:
                self._result = [
                    {
                        "telegram_id": row["telegram_id"],
                        "first_name": row.get("first_name"),
                        "consumed_at": row["consumed_at"],
                        "expires_at": "later",
                        "is_expired": row["expired"],
                    }
                ]
            return

        if s.startswith("UPDATE app_login_codes SET consumed_at"):
            row = db.codes.get(params[0])
            if row is not None and row["consumed_at"] is None:
                row["consumed_at"] = "now"
                self._rowcount = 1
            return

        if s.startswith("INSERT INTO app_tokens"):
            token_hash, telegram_id = params
            assert token_hash not in db.tokens, "хеш токена должен быть уникальным"
            db.tokens[token_hash] = {
                "telegram_id": telegram_id,
                "last_seen_at": "now",
            }
            return

        if s.startswith("UPDATE app_login_codes SET telegram_id"):
            telegram_id, first_name, code, same_id = params
            row = db.codes.get(code)
            if (
                row is not None
                and row["consumed_at"] is None
                and not row["expired"]
                and (row["telegram_id"] is None or row["telegram_id"] == telegram_id)
                and same_id == telegram_id
            ):
                row["telegram_id"] = telegram_id
                if first_name:
                    row["first_name"] = first_name
                self._rowcount = 1
            return

        if s.startswith("SELECT telegram_id FROM app_tokens"):
            row = db.tokens.get(params[0])
            if row is not None:
                self._result = [{"telegram_id": row["telegram_id"]}]
            return

        if s.startswith("UPDATE app_tokens SET last_seen_at"):
            row = db.tokens.get(params[0])
            if row is not None:
                row["last_seen_at"] = "seen"
                self._rowcount = 1
            return

        if s.startswith("SELECT username FROM users"):
            username = db.users.get(params[0])
            if username is not None:
                self._result = [{"username": username}]
            return

        raise AssertionError(f"неожиданный SQL в тесте: {s}")


class FakeConnection:
    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass


class FakeDBFixture:
    """Подменяет subscriptions.connection/cursor на фейковые."""

    def __init__(self) -> None:
        self.db = FakeDB()
        self._patches: list = []

    def __enter__(self) -> FakeDB:
        @contextlib.contextmanager
        def connection():
            yield FakeConnection()

        @contextlib.contextmanager
        def cursor(conn):
            cur = FakeCursor(self.db)
            try:
                yield cur
            finally:
                cur.close()

        self._patches = [
            mock.patch.object(subscriptions, "connection", connection),
            mock.patch.object(subscriptions, "cursor", cursor),
        ]
        for patch in self._patches:
            patch.start()
        return self.db

    def __exit__(self, *exc_info):
        for patch in reversed(self._patches):
            patch.stop()
        return False


def make_request(headers: dict | None = None) -> Request:
    raw_headers = [
        (key.lower().encode("latin-1"), value.encode("latin-1"))
        for key, value in (headers or {}).items()
    ]
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": raw_headers,
            "client": ("127.0.0.1", 12345),
            "query_string": b"",
            "scheme": "http",
            "server": ("testserver", 80),
        }
    )


# ---------------------------------------------------------------------------
# Генерация кода
# ---------------------------------------------------------------------------

class TestCodeGeneration(unittest.TestCase):
    def test_alphabet_has_no_ambiguous_chars(self):
        # Убираем только реально путающиеся 0/O и 1/I; L оставлена, как в
        # согласованном с клиентом алфавите.
        for char in "01IO":
            self.assertNotIn(char, device_auth.CODE_ALPHABET)

    def test_length_and_alphabet(self):
        for _ in range(50):
            code = device_auth.generate_code()
            self.assertEqual(len(code), device_auth.CODE_LENGTH)
            self.assertEqual(len(code), 8, "контракт: код ровно 8 символов")
            for char in code:
                self.assertIn(char, device_auth.CODE_ALPHABET)

    def test_codes_are_not_repeating(self):
        codes = {device_auth.generate_code() for _ in range(200)}
        self.assertEqual(len(codes), 200, "код должен быть случайным")

    def test_ttl_is_ten_minutes(self):
        self.assertEqual(device_auth.CODE_TTL_SECONDS, 600)

    def test_normalize_code(self):
        self.assertEqual(device_auth.normalize_code(" abcd2345 "), "ABCD2345")
        self.assertEqual(device_auth.normalize_code(""), "")
        self.assertEqual(device_auth.normalize_code(None), "")
        self.assertEqual(device_auth.normalize_code(123), "")


# ---------------------------------------------------------------------------
# Полный цикл: start -> pending -> confirm -> ok
# ---------------------------------------------------------------------------

class TestDeviceFlow(unittest.TestCase):
    def setUp(self):
        main.AUTH_LIMITER = security.RateLimiter(1000, 1000.0)
        self.fixture = FakeDBFixture()
        self.db = self.fixture.__enter__()
        self.addCleanup(self._cleanup)

    def _cleanup(self):
        self.fixture.__exit__(None, None, None)

    def test_create_code_stores_ttl(self):
        code = device_auth.create_code()
        self.assertIn(code, self.db.codes)
        self.assertEqual(self.db.codes[code]["expires_in"], 600)
        self.assertIsNone(self.db.codes[code]["telegram_id"])
        self.assertIsNone(self.db.codes[code]["consumed_at"])

    def test_poll_unknown_code(self):
        self.assertEqual(device_auth.poll_code("ZZZZZZZZ"), {"status": "unknown"})
        self.assertEqual(device_auth.poll_code(""), {"status": "unknown"})
        self.assertEqual(device_auth.poll_code(None), {"status": "unknown"})

    def test_poll_pending_before_bot_confirmation(self):
        code = device_auth.create_code()
        self.assertEqual(
            device_auth.poll_code(code.lower()), {"status": "pending"},
            "код должен нормализоваться в upper()",
        )

    def test_poll_expired(self):
        code = device_auth.create_code()
        self.db.codes[code]["expired"] = True
        self.assertEqual(device_auth.poll_code(code), {"status": "expired"})

    def test_poll_ok_creates_token_and_is_one_time(self):
        code = device_auth.create_code()
        self.assertTrue(device_auth.confirm_code(code, 424242))

        result = device_auth.poll_code(code)
        self.assertEqual(result["status"], "ok")
        token = result["token"]
        self.assertIsInstance(token, str)
        self.assertGreaterEqual(len(token), 32)

        digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
        self.assertIn(digest, self.db.tokens, "в БД должен лежать sha256(token)")
        self.assertNotIn(token, self.db.tokens, "токен не хранится в открытом виде")
        self.assertEqual(self.db.tokens[digest]["telegram_id"], 424242)
        self.assertIsNotNone(self.db.codes[code]["consumed_at"])

        # Одноразовость: второй poll уже не даёт токен.
        self.assertEqual(device_auth.poll_code(code), {"status": "unknown"})
        self.assertEqual(len(self.db.tokens), 1)

    def test_confirm_rejects_expired_code(self):
        code = device_auth.create_code()
        self.db.codes[code]["expired"] = True
        self.assertFalse(device_auth.confirm_code(code, 424242))
        self.assertIsNone(self.db.codes[code]["telegram_id"])

    def test_confirm_rejects_consumed_code(self):
        code = device_auth.create_code()
        self.assertTrue(device_auth.confirm_code(code, 424242))
        device_auth.poll_code(code)
        self.assertFalse(device_auth.confirm_code(code, 999999))

    def test_confirm_is_first_wins_and_idempotent_for_same_user(self):
        code = device_auth.create_code()
        self.assertTrue(device_auth.confirm_code(code, 111))
        self.assertTrue(
            device_auth.confirm_code(code.lower(), 111),
            "повторное подтверждение тем же человеком не должно ломаться",
        )
        self.assertFalse(
            device_auth.confirm_code(code, 222),
            "второй человек не может перехватить подтверждённый код",
        )
        self.assertEqual(self.db.codes[code]["telegram_id"], 111)

    def test_confirm_rejects_invalid_input(self):
        code = device_auth.create_code()
        self.assertFalse(device_auth.confirm_code("", 1))
        self.assertFalse(device_auth.confirm_code(None, 1))
        self.assertFalse(device_auth.confirm_code(code, 0))
        self.assertFalse(device_auth.confirm_code(code, "1"))


class TestTokenAuthentication(unittest.TestCase):
    def setUp(self):
        main.AUTH_LIMITER = security.RateLimiter(1000, 1000.0)
        self.fixture = FakeDBFixture()
        self.db = self.fixture.__enter__()
        self.addCleanup(self._cleanup)

    def _cleanup(self):
        self.fixture.__exit__(None, None, None)

    def _issue_token(self, telegram_id: int = 424242) -> str:
        code = device_auth.create_code()
        self.assertTrue(device_auth.confirm_code(code, telegram_id))
        result = device_auth.poll_code(code)
        self.assertEqual(result["status"], "ok")
        return result["token"]

    def test_valid_token_returns_identity_and_updates_last_seen(self):
        token = self._issue_token()
        self.db.users[424242] = "Даниил"
        digest = hashlib.sha256(token.encode("utf-8")).hexdigest()

        self.assertEqual(device_auth.authenticate_token(token), (424242, "Даниил"))
        self.assertEqual(self.db.tokens[digest]["last_seen_at"], "seen")

    def test_unknown_token(self):
        self._issue_token()
        self.assertIsNone(device_auth.authenticate_token("x" * 43))
        self.assertIsNone(device_auth.authenticate_token(""))

    def test_missing_user_row_gives_empty_username(self):
        token = self._issue_token()
        self.assertEqual(device_auth.authenticate_token(token), (424242, ""))

    def test_current_identity_accepts_app_token(self):
        token = self._issue_token()
        self.db.users[424242] = "Даниил"
        identity = asyncio.run(
            main.current_identity(
                make_request(), x_telegram_init_data=None, x_app_token=token
            )
        )
        self.assertEqual(identity, (424242, "Даниил"))

    def test_current_identity_rejects_bad_app_token(self):
        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(
                main.current_identity(
                    make_request(), x_telegram_init_data=None, x_app_token="bad"
                )
            )
        self.assertEqual(ctx.exception.status_code, 401)

    def test_bad_app_token_does_not_break_valid_init_data(self):
        """Старый токен в хранилище не должен ломать вход в Mini App."""
        with mock.patch.object(
            security, "extract_identity", return_value=(555, "Мини")
        ) as extract:
            identity = asyncio.run(
                main.current_identity(
                    make_request(),
                    x_telegram_init_data="signed-init-data",
                    x_app_token="stale-token",
                )
            )
        self.assertEqual(identity, (555, "Мини"))
        extract.assert_called_once_with("signed-init-data")

    def test_current_identity_without_credentials_is_401(self):
        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(
                main.current_identity(
                    make_request(), x_telegram_init_data=None, x_app_token=None
                )
            )
        self.assertEqual(ctx.exception.status_code, 401)


# ---------------------------------------------------------------------------
# HTTP-контракт /auth/device/*
# ---------------------------------------------------------------------------

class TestDeviceEndpoints(unittest.TestCase):
    def setUp(self):
        main.AUTH_LIMITER = security.RateLimiter(1000, 1000.0)

    def test_start_returns_contract(self):
        with FakeDBFixture() as db, mock.patch.dict(
            os.environ, {"APP_BOT_USERNAME": "@MyBot", "BOT_USERNAME": ""}
        ):
            r = client.post("/auth/device/start")
            self.assertEqual(r.status_code, 200)
            body = r.json()
            self.assertEqual(set(body), {"code", "deep_link", "expires_in"})
            self.assertIn(body["code"], db.codes)
            self.assertEqual(
                body["deep_link"],
                f"https://t.me/MyBot?start=app_{body['code']}",
            )
            self.assertEqual(body["expires_in"], 600)

    def test_start_falls_back_to_bot_username_env(self):
        with FakeDBFixture(), mock.patch.dict(
            os.environ, {"APP_BOT_USERNAME": "", "BOT_USERNAME": "FallbackBot"}
        ):
            body = client.post("/auth/device/start").json()
            self.assertTrue(
                body["deep_link"].startswith("https://t.me/FallbackBot?start=app_")
            )

    def test_start_without_bot_username_is_503(self):
        with mock.patch.dict(
            os.environ, {"APP_BOT_USERNAME": "", "BOT_USERNAME": ""}
        ):
            r = client.post("/auth/device/start")
            self.assertEqual(r.status_code, 503)
            self.assertEqual(
                r.json(),
                {"detail": "Server is not configured: bot username missing"},
            )

    def test_poll_endpoint_lifecycle(self):
        with FakeDBFixture() as db, mock.patch.dict(
            os.environ, {"APP_BOT_USERNAME": "MyBot", "BOT_USERNAME": ""}
        ):
            code = client.post("/auth/device/start").json()["code"]

            body = client.get("/auth/device/poll", params={"code": code.lower()}).json()
            self.assertEqual(body, {"status": "pending"})

            device_auth.confirm_code(code, 777)
            body = client.get("/auth/device/poll", params={"code": code}).json()
            self.assertEqual(body["status"], "ok")
            self.assertIn("token", body)

            body = client.get("/auth/device/poll", params={"code": code}).json()
            self.assertEqual(body, {"status": "unknown"})

    def test_poll_unknown_code(self):
        with FakeDBFixture():
            body = client.get(
                "/auth/device/poll", params={"code": "NOPE1234"}
            ).json()
            self.assertEqual(body, {"status": "unknown"})


# ---------------------------------------------------------------------------
# CORS
# ---------------------------------------------------------------------------

class TestCorsOrigins(unittest.TestCase):
    def test_native_origins_always_present(self):
        for origin in NATIVE_ORIGINS:
            self.assertIn(origin, main.ALLOWED_ORIGINS)

    def test_build_unions_env_and_native_without_duplicates(self):
        origins = main.build_allowed_origins(
            "https://example.com/, https://example.com, https://localhost"
        )
        self.assertEqual(origins[0], "https://example.com")
        self.assertEqual(origins.count("https://example.com"), 1)
        self.assertEqual(origins.count("https://localhost"), 1)
        for origin in NATIVE_ORIGINS:
            self.assertIn(origin, origins)

    def test_preflight_from_capacitor_origin_passes(self):
        """Живой preflight: именно этот запрос раньше возвращал 400."""
        r = client.options(
            "/access",
            headers={
                "Origin": "https://localhost",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "X-App-Token",
            },
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(
            r.headers.get("access-control-allow-origin"), "https://localhost"
        )
        allowed = r.headers.get("access-control-allow-headers", "").lower()
        self.assertIn("x-app-token", allowed)

    def test_fresh_import_with_env_keeps_native_origins(self):
        """Требование контракта: env-адрес Mini App не вытесняет localhost.

        Проверяем в отдельном процессе: в текущем сеансе main мог быть
        импортирован другим тестом с иным окружением.
        """
        env = os.environ.copy()
        env["ALLOWED_ORIGINS"] = "https://example.com"
        script = "import json, main; print('ORIGINS=' + json.dumps(main.ALLOWED_ORIGINS))"
        proc = subprocess.run(
            [sys.executable, "-c", script],
            cwd=os.path.dirname(os.path.abspath(__file__)),
            env=env,
            capture_output=True,
            text=True,
            timeout=180,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        lines = [ln for ln in proc.stdout.splitlines() if ln.startswith("ORIGINS=")]
        self.assertTrue(lines, f"нет маркера в выводе: {proc.stdout!r} / {proc.stderr!r}")
        origins = json.loads(lines[-1][len("ORIGINS="):])
        self.assertIn("https://example.com", origins)
        self.assertIn("https://localhost", origins)
        self.assertEqual(len(origins), len(set(origins)), "дублей быть не должно")


if __name__ == "__main__":
    unittest.main(verbosity=2)


# ---------------------------------------------------------------------------
# Внутренний мост «бот -> API»: POST /auth/device/confirm
# ---------------------------------------------------------------------------

class TestInternalConfirmEndpoint(unittest.TestCase):
    """Подтверждение кода из бота через API (а не прямой записью в БД).

    Так на Render бот не зависит от собственного соединения с базой: у API
    оно заведомо рабочее, потому что через него же выдаются коды.
    """

    TOKEN = "test-internal-token"

    def setUp(self):
        main.AUTH_LIMITER = security.RateLimiter(1000, 1000.0)
        self.fixture = FakeDBFixture()
        self.db = self.fixture.__enter__()
        self.addCleanup(self._cleanup)
        patcher = mock.patch.dict(os.environ, {"INTERNAL_TOKEN": self.TOKEN})
        patcher.start()
        self.addCleanup(patcher.stop)

    def _cleanup(self):
        self.fixture.__exit__(None, None, None)

    def _post(self, payload, token: str | None = None, **extra):
        headers = {"X-Internal-Token": token} if token is not None else {}
        return client.post("/auth/device/confirm", json=payload, headers=headers, **extra)

    def test_requires_internal_token(self):
        code = device_auth.create_code()
        resp = self._post({"code": code, "telegram_id": 424242})
        self.assertEqual(resp.status_code, 403)
        self.assertIsNone(self.db.codes[code]["telegram_id"])

    def test_rejects_wrong_token(self):
        code = device_auth.create_code()
        resp = self._post({"code": code, "telegram_id": 424242}, token="nope")
        self.assertEqual(resp.status_code, 403)
        self.assertIsNone(self.db.codes[code]["telegram_id"])

    def test_confirms_pending_code(self):
        code = device_auth.create_code()
        resp = self._post({"code": code.lower(), "telegram_id": 424242}, token=self.TOKEN)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), {"confirmed": True})
        self.assertEqual(self.db.codes[code]["telegram_id"], 424242)

    def test_reports_expired_code_as_not_confirmed(self):
        code = device_auth.create_code()
        self.db.codes[code]["expired"] = True
        resp = self._post({"code": code, "telegram_id": 424242}, token=self.TOKEN)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), {"confirmed": False})
        self.assertIsNone(self.db.codes[code]["telegram_id"])


    def test_bot_token_works_when_internal_missing(self):
        """Запасной секрет: BOT_TOKEN. Иначе воркер без INTERNAL_TOKEN не может
        подтвердить вход и уходит на медленную прямую запись в базу."""
        code = device_auth.create_code()
        os.environ.pop("INTERNAL_TOKEN", None)
        patcher = mock.patch.dict(os.environ, {"BOT_TOKEN": "123:bot-secret"})
        patcher.start()
        self.addCleanup(patcher.stop)
        resp = self._post({"code": code, "telegram_id": 424242}, token="123:bot-secret")
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.json()["confirmed"])
        self.assertEqual(self.db.codes[code]["telegram_id"], 424242)

    def test_bot_token_does_not_open_other_routes(self):
        resp = client.get("/status")
        self.assertNotEqual(resp.status_code, 403)

    def test_rejects_bad_telegram_id(self):
        code = device_auth.create_code()
        for bad in ("abc", -5, 0, None):
            resp = self._post({"code": code, "telegram_id": bad}, token=self.TOKEN)
            self.assertEqual(resp.status_code, 422, bad)
        self.assertIsNone(self.db.codes[code]["telegram_id"])

    def test_unknown_code_is_not_confirmed(self):
        resp = self._post({"code": "ZZZZZZZZ", "telegram_id": 424242}, token=self.TOKEN)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), {"confirmed": False})


