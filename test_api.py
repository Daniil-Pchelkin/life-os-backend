"""End-to-end проверка маршрутов через реальный ASGI-стек.

Здесь мы не мокаем FastAPI: поднимаем приложение и дёргаем его через
TestClient, чтобы убедиться, что проверки действительно применяются
к HTTP-запросам, а не только существуют в виде отдельных функций.

База данных не нужна: все проверяемые запросы отклоняются ДО обращения к БД
(аутентификация/валидация/права). Это как раз то, что нас интересует.

Запуск:
    cd life-os-backend
    python -m unittest test_api -v
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import time
import unittest
from unittest import mock
from urllib.parse import urlencode

import testconfig  # noqa: E402  (единая настройка окружения)
TEST_BOT_TOKEN = testconfig.TEST_BOT_TOKEN
os.environ.setdefault("DATABASE_URL", "")  # БД намеренно не настроена

import main  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

client = TestClient(main.app)


def sign_init_data(fields: dict, bot_token: str = TEST_BOT_TOKEN) -> str:
    pairs = [
        (k, v if isinstance(v, str) else json.dumps(v, separators=(",", ":")))
        for k, v in fields.items()
        if k != "hash"
    ]
    dcs = "\n".join(f"{k}={v}" for k, v in sorted(pairs, key=lambda p: p[0]))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    digest = hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()
    return urlencode(pairs + [("hash", digest)])


def fresh_init(tg_id: int = 424242, username: str = "daniil") -> str:
    return sign_init_data(
        {
            "auth_date": str(int(time.time())),
            "user": {"id": tg_id, "first_name": "D", "username": username},
        }
    )


class TestRoutesRequireAuth(unittest.TestCase):
    def setUp(self):
        # у каждого теста свежие квоты
        import security
        security.AUTH_LIMITER = security.RateLimiter(1000, 1000.0)
        main.AUTH_LIMITER = security.AUTH_LIMITER
        main.WRITE_LIMITER = security.RateLimiter(1000, 1000.0)
        main.READ_LIMITER = security.RateLimiter(1000, 1000.0)

        # Эти тесты проверяют АУТЕНТИФИКАЦИЮ и ВАЛИДАЦИЮ, а не доступ
        # по подписке. Без БД проверка доступа вернула бы 402 и маскировала
        # то, что мы хотим проверить. Поэтому явно открываем доступ.
        from types import SimpleNamespace
        import access as access_mod
        self._access_patch = mock.patch.object(
            access_mod, "check_access",
            lambda tg: SimpleNamespace(allowed=True, reason="paid", as_dict=lambda: {},
                                       trial_days_left=0, subscription_active=True,
                                       in_trial=False, expires_at=None, days_left=99),
        )
        self._access_patch.start()
        self.addCleanup(self._access_patch.stop)

    def test_root_is_public(self):
        # Корень отдаёт SPA-страницу (static_site.py), а не JSON.
        r = client.get("/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("text/html", r.headers.get("content-type", ""))
        self.assertIn("Synapse", r.text)

    def test_course_complete_without_init_data_is_401(self):
        r = client.post("/courses/complete", json={"course_id": "c_english", "quiz_score": 10})
        self.assertEqual(r.status_code, 401)

    def test_course_complete_with_forged_init_data_is_401(self):
        forged = sign_init_data(
            {"auth_date": str(int(time.time())), "user": {"id": 424242}},
            bot_token="999:ATTACKER",
        )
        r = client.post(
            "/courses/complete",
            json={"course_id": "c_english", "quiz_score": 10},
            headers={"X-Telegram-Init-Data": forged},
        )
        self.assertEqual(r.status_code, 401)

    def test_course_complete_with_legacy_body_is_422(self):
        """Старое тело с telegram_id/xp_awarded должно отвергаться схемой."""
        r = client.post(
            "/courses/complete",
            json={
                "telegram_id": 999,
                "username": "attacker",
                "course_id": "c_english",
                "skill_name": "x",
                "pillar_name": "mind",
                "quiz_score": 10,
                "xp_awarded": 500,
            },
            headers={"X-Telegram-Init-Data": fresh_init()},
        )
        self.assertEqual(r.status_code, 422)

    def test_workout_moderate_requires_moderator(self):
        """Обычный (валидно аутентифицированный) юзер не должен модерировать."""
        r = client.post(
            "/workouts/moderate",
            json={"submission_id": 1, "approve": True, "reason": "ok"},
            headers={"X-Telegram-Init-Data": fresh_init(tg_id=555)},
        )
        self.assertEqual(r.status_code, 403)

    def test_workout_moderate_unauthenticated_is_401(self):
        r = client.post("/workouts/moderate", json={"submission_id": 1, "approve": True})
        self.assertEqual(r.status_code, 401)

    def test_leaderboard_rejects_bad_limit(self):
        for bad in (0, -1, 101, 10_000):
            r = client.get(f"/leaderboard?limit={bad}")
            self.assertEqual(r.status_code, 400, f"limit={bad} должен отвергаться")

    def test_leaderboard_rejects_bad_pillar(self):
        r = client.get("/leaderboard?pillar=total'; DROP TABLE users;--")
        self.assertEqual(r.status_code, 400)

    def test_validation_error_does_not_echo_input(self):
        r = client.post(
            "/courses/complete",
            json={"course_id": "<script>alert(1)</script>", "quiz_score": 1},
            headers={"X-Telegram-Init-Data": fresh_init()},
        )
        self.assertEqual(r.status_code, 422)
        self.assertNotIn("script", r.text.lower())
        self.assertEqual(r.json(), {"detail": "Invalid request body"})


class TestSubscriptionEndpoints(unittest.TestCase):
    def setUp(self):
        import security
        main.AUTH_LIMITER = security.RateLimiter(1000, 1000.0)
        main.WRITE_LIMITER = security.RateLimiter(1000, 1000.0)
        main.READ_LIMITER = security.RateLimiter(1000, 1000.0)

    def test_plans_is_public_and_lists_all(self):
        r = client.get("/plans")
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual(body["currency"], "RUB")
        self.assertEqual(body["payment"], "sbp")
        for p in body["plans"]:
            self.assertGreater(p["price_kop"], 0)
            self.assertIn("₽", p["price"])
            self.assertNotIn("price_stars", p)
        ids = {p["plan_id"] for p in body["plans"]}
        self.assertEqual(ids, {"m1", "m2", "m6", "m12", "forever"})
        forever = next(p for p in body["plans"] if p["plan_id"] == "forever")
        self.assertTrue(forever["lifetime"])
        self.assertEqual(forever["price_kop"], 269000)
        self.assertEqual(forever["months"], 0)

    def test_plans_discounts_are_progressive(self):
        plans = client.get("/plans").json()["plans"]
        timed = [p for p in plans if not p.get("lifetime")]
        discounts = [p["discount_percent"] for p in timed]
        self.assertEqual(discounts, sorted(discounts))
        self.assertGreaterEqual(discounts[-1], 40)
        self.assertTrue(plans[-1].get("lifetime"), "бессрочный тариф должен идти последним")

    def test_subscription_requires_auth(self):
        r = client.get("/subscription")
        self.assertEqual(r.status_code, 401)

    def test_subscription_rejects_forged_init_data(self):
        forged = sign_init_data(
            {"auth_date": str(int(time.time())), "user": {"id": 1}},
            bot_token="999:ATTACKER",
        )
        r = client.get("/subscription", headers={"X-Telegram-Init-Data": forged})
        self.assertEqual(r.status_code, 401)

    def test_subscription_without_db_is_graceful(self):
        """Без настроенной БД эндпоинт не должен падать с 500.

        Важно: DATABASE_URL читается динамически, поэтому подменяем его
        на время теста — иначе локальный .env с рабочей базой даст «живые»
        данные и тест перестанет быть изолированным.
        """
        with mock.patch.dict(os.environ, {"DATABASE_URL": ""}):
            r = client.get("/subscription", headers={"X-Telegram-Init-Data": fresh_init()})
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertFalse(body["active"])
        self.assertFalse(body["available"])


class TestAccessEnforcement(unittest.TestCase):
    """Серверная защита: без подписки и пробного периода операции не проходят.

    Это ГЛАВНЫЙ рубеж — экран блокировки в JS можно убрать через DevTools,
    а здесь сервер всё равно откажет.
    """

    def setUp(self):
        import security
        main.AUTH_LIMITER = security.RateLimiter(1000, 1000.0)
        main.WRITE_LIMITER = security.RateLimiter(1000, 1000.0)
        main.READ_LIMITER = security.RateLimiter(1000, 1000.0)

    def _deny(self):
        from types import SimpleNamespace
        import access as access_mod
        p = mock.patch.object(
            access_mod, "check_access",
            lambda tg: SimpleNamespace(allowed=False, reason="trial_expired", as_dict=lambda: {},
                                       trial_days_left=0, subscription_active=False,
                                       in_trial=False, expires_at=None, days_left=0),
        )
        p.start()
        self.addCleanup(p.stop)

    def test_course_complete_requires_access(self):
        self._deny()
        r = client.post(
            "/courses/complete",
            json={"course_id": "c_english", "quiz_score": 10},
            headers={"X-Telegram-Init-Data": fresh_init()},
        )
        self.assertEqual(r.status_code, 402, "без доступа должен быть 402")

    def test_workout_submit_requires_access(self):
        self._deny()
        r = client.post(
            "/workouts/submit",
            json={"workout_title": "x", "video_file_id": "abc123", "note": ""},
            headers={"X-Telegram-Init-Data": fresh_init()},
        )
        self.assertEqual(r.status_code, 402)

    def test_valid_but_expired_user_cannot_complete(self):
        """Даже с валидной подписью initData доступ закрывается без оплаты."""
        self._deny()
        r = client.post(
            "/courses/complete",
            json={"course_id": "c_english", "quiz_score": 10},
            headers={"X-Telegram-Init-Data": fresh_init(tg_id=777)},
        )
        self.assertEqual(r.status_code, 402)

    def test_access_endpoint_returns_state(self):
        r = client.get("/access", headers={"X-Telegram-Init-Data": fresh_init()})
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertIn("allowed", body)
        self.assertIn("reason", body)
        self.assertIn("trial_days", body)

    def test_access_requires_auth(self):
        self.assertEqual(client.get("/access").status_code, 401)


class TestMissingBotToken(unittest.TestCase):
    """Самая коварная ошибка развёртывания: BOT_TOKEN задан воркеру бота,
    но забыт в веб-сервисе API. Без токена подпись initData проверить
    невозможно, и раньше это выливалось в безымянную 500 у всех
    авторизованных запросов.

    Теперь: 503 с понятным текстом + /health прямо говорит о проблеме.
    """

    def setUp(self):
        import security
        main.AUTH_LIMITER = security.RateLimiter(1000, 1000.0)
        main.READ_LIMITER = security.RateLimiter(1000, 1000.0)
        main.WRITE_LIMITER = security.RateLimiter(1000, 1000.0)

    def test_auth_returns_503_not_500(self):
        import security
        with mock.patch.object(
            security, "extract_identity",
            side_effect=security.BotTokenMissing("no token"),
        ):
            r = client.get("/access", headers={"X-Telegram-Init-Data": "a=1&hash=x"})
        self.assertEqual(r.status_code, 503, "должен быть 503, а не 500")
        self.assertIn("BOT_TOKEN", r.json().get("detail", ""))

    def test_health_reports_misconfiguration(self):
        import security
        with mock.patch.object(security, "bot_token_configured", return_value=False):
            r = client.get("/health")
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertFalse(body["bot_token_set"])
        self.assertEqual(body["status"], "misconfigured")
        self.assertIn("BOT_TOKEN", body.get("hint", ""))

    def test_health_reports_token_ok(self):
        import security
        with mock.patch.object(security, "bot_token_configured", return_value=True):
            body = client.get("/health").json()
        self.assertTrue(body["bot_token_set"])

    def test_missing_token_never_grants_access(self):
        """Даже при сбое конфигурации доступ не должен открываться."""
        import security
        with mock.patch.object(
            security, "extract_identity",
            side_effect=security.BotTokenMissing("no token"),
        ):
            r = client.put("/state", json={"state": {"username": "x"}},
                           headers={"X-Telegram-Init-Data": "a=1&hash=x"})
        self.assertIn(r.status_code, (401, 503))


class TestCorsAllowsAllApiMethods(unittest.TestCase):
    """CORS должен разрешать РОВНО те методы, которые использует фронтенд.

    Эта проверка появилась после реальной аварии: в allow_methods стояли
    только GET и POST, а сохранение прогресса идёт через PUT /state, сброс —
    через DELETE /state. Браузер отклонял их на preflight, и запрос вообще
    не доходил до сервера. Тесты через curl/testclient этого не видели,
    потому что не выполняют preflight — поэтому проверяем именно OPTIONS.
    """

    ORIGIN = "https://life-os-frontend-hazel.vercel.app"

    def _preflight(self, path: str, method: str, headers: str = ""):
        hdrs = {"Origin": self.ORIGIN, "Access-Control-Request-Method": method}
        if headers:
            hdrs["Access-Control-Request-Headers"] = headers
        return client.options(path, headers=hdrs)

    def test_state_put_allowed(self):
        r = self._preflight("/state", "PUT",
                            "content-type,x-telegram-init-data")
        self.assertEqual(r.status_code, 200,
                         "preflight для PUT /state должен проходить")
        allowed = r.headers.get("access-control-allow-methods", "")
        self.assertIn("PUT", allowed)

    def test_state_delete_allowed(self):
        r = self._preflight("/state", "DELETE", "x-telegram-init-data")
        self.assertEqual(r.status_code, 200,
                         "preflight для DELETE /state должен проходить")
        self.assertIn("DELETE", r.headers.get("access-control-allow-methods", ""))

    def test_get_and_post_still_allowed(self):
        for method, path in (("GET", "/access"), ("POST", "/courses/complete")):
            r = self._preflight(path, method, "content-type")
            self.assertEqual(r.status_code, 200, f"preflight {method} {path}")
            self.assertIn(method, r.headers.get("access-control-allow-methods", ""))

    def test_custom_auth_header_allowed(self):
        """Без этого заголовка браузер отбросит запрос, даже если метод разрешён."""
        r = self._preflight("/state", "PUT", "x-telegram-init-data")
        allowed = r.headers.get("access-control-allow-headers", "").lower()
        self.assertIn("x-telegram-init-data", allowed)

    def test_methods_cover_all_endpoints(self):
        """Страховка на будущее: каждый метод из маршрутов должен быть в CORS."""
        import re
        src = open("main.py", encoding="utf-8").read()
        used = set(m.upper() for m in re.findall(
            r'@app\.(get|post|put|delete|patch)\(', src))
        cors = re.search(r"CORS_ALLOWED_METHODS\s*=\s*\[([^\]]+)\]", src)
        self.assertIsNotNone(cors, "не найдена константа CORS_ALLOWED_METHODS")
        configured = set(re.findall(r'"([A-Z]+)"', cors.group(1)))
        missing = used - configured
        self.assertFalse(missing, f"методы есть в API, но запрещены в CORS: {missing}")

    def test_health_reports_actual_cors_methods(self):
        """health должен показывать настоящий список, а не копию литерала."""
        body = client.get("/health").json()
        self.assertIn("cors_methods", body)
        for method in ("GET", "POST", "PUT", "DELETE"):
            self.assertIn(method, body["cors_methods"])

    def test_unknown_origin_still_rejected(self):
        r = client.options("/state", headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "PUT",
        })
        self.assertNotEqual(r.headers.get("access-control-allow-origin"),
                            "https://evil.example")


class TestAssistantEndpoints(unittest.TestCase):
    """Помощник «скажи фразой» через HTTP.

    Важно: /assist/parse не должен ничего писать — иначе одно нажатие
    «ПОНЯТЬ» навсегда портило бы историю здоровья.
    """

    def setUp(self):
        import security
        main.AUTH_LIMITER = security.RateLimiter(1000, 1000.0)
        main.WRITE_LIMITER = security.RateLimiter(1000, 1000.0)
        main.READ_LIMITER = security.RateLimiter(1000, 1000.0)

    def _allow(self):
        from types import SimpleNamespace
        import access as access_mod
        p = mock.patch.object(
            access_mod, "check_access",
            lambda tg: SimpleNamespace(allowed=True, reason="trial", as_dict=lambda: {},
                                       trial_days_left=3, subscription_active=False,
                                       in_trial=True, expires_at=None, days_left=3),
        )
        p.start()
        self.addCleanup(p.stop)

    def test_assist_requires_auth(self):
        for path in ("/assist/parse", "/assist/apply"):
            r = client.post(path, json={"text": "голова болит"})
            self.assertEqual(r.status_code, 401, path)
        self.assertEqual(client.get("/assist/examples").status_code, 401)

    def test_assist_requires_access(self):
        from types import SimpleNamespace
        import access as access_mod
        p = mock.patch.object(
            access_mod, "check_access",
            lambda tg: SimpleNamespace(allowed=False, reason="trial_expired",
                                       as_dict=lambda: {}, trial_days_left=0,
                                       subscription_active=False, in_trial=False,
                                       expires_at=None, days_left=0),
        )
        p.start()
        self.addCleanup(p.stop)
        r = client.post("/assist/apply", json={"text": "голова болит"},
                        headers={"X-Telegram-Init-Data": fresh_init()})
        self.assertEqual(r.status_code, 402)

    def test_parse_rejects_empty_and_too_long(self):
        self._allow()
        headers = {"X-Telegram-Init-Data": fresh_init()}
        self.assertEqual(client.post("/assist/parse", json={"text": ""},
                                     headers=headers).status_code, 422)
        self.assertEqual(client.post("/assist/parse", json={"text": " " * 3},
                                     headers=headers).status_code, 422)
        self.assertEqual(client.post("/assist/parse", json={"text": "б" * 5000},
                                     headers=headers).status_code, 422)

    def test_parse_rejects_extra_fields(self):
        """Сервер не принимает от клиента «enabled»-флаги и т.п."""
        self._allow()
        r = client.post("/assist/parse",
                        json={"text": "голова болит", "apply": True, "tg": 1},
                        headers={"X-Telegram-Init-Data": fresh_init()})
        self.assertEqual(r.status_code, 422)

    def test_parse_does_not_touch_state(self):
        self._allow()
        saved = []
        p = mock.patch.object(main.userstate, "save_state",
                              lambda *a, **k: saved.append(a))
        p.start()
        self.addCleanup(p.stop)
        r = client.post("/assist/parse", json={"text": "голова болит и температура 38"},
                        headers={"X-Telegram-Init-Data": fresh_init()})
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertTrue(body["understood"])
        self.assertTrue(any("Головная боль" in x for x in body["items"]))
        self.assertEqual(saved, [], "разбор не должен сохранять состояние")

    def test_parse_unknown_phrase_is_graceful(self):
        self._allow()
        r = client.post("/assist/parse", json={"text": "ааа ббб ввв"},
                        headers={"X-Telegram-Init-Data": fresh_init()})
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.json()["understood"])
        self.assertEqual(r.json()["items"], [])

    def test_apply_writes_state(self):
        self._allow()
        written = {}

        from types import SimpleNamespace
        p = mock.patch.object(main.userstate, "get_state", lambda tg: {
            "state": {"moodLog": [], "diary": [], "habits": [], "habitLog": [],
                      "goals": [], "workouts": [], "modules": {}},
            "updated_at": "2026-12-04T00:00:00+00:00",
        })
        p.start()
        self.addCleanup(p.stop)

        def fake_save(tg, username, raw):
            written["tg"] = tg
            written["raw"] = raw
            return {"state": raw, "updated_at": "2026-12-04T00:00:01+00:00"}

        p2 = mock.patch.object(main.userstate, "save_state", fake_save)
        p2.start()
        self.addCleanup(p2.stop)

        r = client.post("/assist/apply",
                        json={"text": "настроение 7, выпил 2 литра воды"},
                        headers={"X-Telegram-Init-Data": fresh_init(tg_id=424242)})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(written, "состояние должно быть сохранено")
        self.assertEqual(written["tg"], 424242)
        state = written["raw"]
        self.assertTrue(state["moodLog"], "настроение должно попасть в moodLog")
        self.assertEqual(state["assistDay"], state["assistDay"])  # дата записана
        self.assertEqual(state["assistCount"], 1)

    def test_apply_daily_limit(self):
        self._allow()
        import ai as ai_mod
        p = mock.patch.object(main.userstate, "get_state", lambda tg: {
            "state": {"assistDay": main.ai.parse("настроение 7").day.isoformat(),
                      "assistCount": main.ASSIST_DAILY_LIMIT},
            "updated_at": None,
        })
        p.start()
        self.addCleanup(p.stop)
        p2 = mock.patch.object(main.userstate, "save_state",
                               lambda *a, **k: self.fail("не должно сохраняться"))
        p2.start()
        self.addCleanup(p2.stop)
        r = client.post("/assist/apply", json={"text": "настроение 7"},
                        headers={"X-Telegram-Init-Data": fresh_init()})
        self.assertEqual(r.status_code, 429)

    def test_examples_returns_list(self):
        self._allow()
        r = client.get("/assist/examples",
                       headers={"X-Telegram-Init-Data": fresh_init()})
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertIsInstance(body["examples"], list)
        self.assertGreater(len(body["examples"]), 3)
        self.assertEqual(body["max_len"], main.ai.MAX_TEXT)


class TestResponseHeaders(unittest.TestCase):
    def test_security_headers_present(self):
        # Заголовки безопасности вешает middleware на API-ответы;
        # статика получает CSP и frame-ancestors из мета-тегов страницы.
        r = client.get("/health")
        expected = {
            "x-content-type-options": "nosniff",
            "x-frame-options": "DENY",
            "referrer-policy": "no-referrer",
            "cross-origin-resource-policy": "same-origin",
            "cache-control": "no-store",
        }
        for header, value in expected.items():
            self.assertEqual(r.headers.get(header), value, f"нет заголовка {header}")

    def test_csp_present(self):
        r = client.get("/health")
        self.assertIn("default-src 'none'", r.headers.get("content-security-policy", ""))

    def test_docs_disabled_by_default(self):
        self.assertIsNone(main.app.docs_url)
        self.assertIsNone(main.app.openapi_url)
        r = client.get("/openapi.json")
        self.assertEqual(r.status_code, 404)

    def test_cors_rejects_unknown_origin(self):
        r = client.get("/", headers={"Origin": "https://evil.example"})
        self.assertNotEqual(r.headers.get("access-control-allow-origin"), "*")


if __name__ == "__main__":
    unittest.main(verbosity=2)
