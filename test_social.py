"""Тесты сферы «Люди»: чистые функции, роуты, логика на моке БД.

Запуск: ``python -m pytest test_social.py -q`` (из life-os-backend).
Тесты не требуют Postgres: DDL проверяется как текст, а запросы — на
скриптованном курсоре.
"""

from __future__ import annotations

import datetime as dt
import unittest
from contextlib import contextmanager
from unittest.mock import patch

import social


# ---------------------------------------------------------------------------
# Чистые функции
# ---------------------------------------------------------------------------

class ParseQueryTests(unittest.TestCase):
    def test_numeric_id(self):
        self.assertEqual(social.parse_user_query("123456789"), ("id", 123456789))

    def test_at_prefix_username(self):
        self.assertEqual(social.parse_user_query("@daniil"), ("username", "daniil"))

    def test_username_trims(self):
        self.assertEqual(
            social.parse_user_query("  @Daniil_99 "), ("username", "Daniil_99")
        )

    def test_rejects_short(self):
        self.assertIsNone(social.parse_user_query("a"))
        self.assertIsNone(social.parse_user_query(""))

    def test_rejects_bad_chars(self):
        self.assertIsNone(social.parse_user_query("вася"))
        self.assertIsNone(social.parse_user_query("drop table"))
        self.assertIsNone(social.parse_user_query("<script>"))

    def test_rejects_leading_zero_id(self):
        self.assertIsNone(social.parse_user_query("0123"))

    def test_limit_and_since(self):
        self.assertEqual(social.clamp_limit("5", 10, 20), 5)
        self.assertEqual(social.clamp_limit("500", 10, 20), 20)
        self.assertEqual(social.clamp_limit("abc", 10, 20), 10)
        self.assertEqual(social.parse_since("42"), 42)
        self.assertEqual(social.parse_since("-5"), 0)
        self.assertEqual(social.parse_since(None), 0)


class CleanTextTests(unittest.TestCase):
    def test_strips_controls_and_spaces(self):
        self.assertEqual(social.clean_text("  привет \x00мир  ", 100), "привет мир")

    def test_keeps_newlines(self):
        self.assertEqual(social.clean_text("a\nb", 100), "a\nb")

    def test_limit(self):
        self.assertEqual(social.clean_text("abcdef", 3), "abc")

    def test_non_string(self):
        self.assertEqual(social.clean_text(None, 10), "")
        self.assertEqual(social.clean_text(42, 10), "")


class CardTests(unittest.TestCase):
    def test_minimal_card(self):
        card = social.normalize_card({"kind": "achievement", "title": "Первый шаг"})
        self.assertEqual(card, {"kind": "achievement", "title": "Первый шаг"})

    def test_trims_and_drops_unknown(self):
        card = social.normalize_card(
            {
                "kind": "streak",
                "title": " 7 дней ",
                "subtitle": "x" * 500,
                "secret": "не показываем",
                "html": "<b>нет</b>",
            }
        )
        self.assertEqual(card["title"], "7 дней")
        self.assertLessEqual(
            len(card["subtitle"]), social.CARD_FIELD_LIMITS["subtitle"]
        )
        self.assertNotIn("secret", card)
        self.assertNotIn("html", card)

    def test_unknown_kind(self):
        with self.assertRaises(ValueError):
            social.normalize_card({"kind": "hack", "title": "x"})

    def test_title_required(self):
        with self.assertRaises(ValueError):
            social.normalize_card({"kind": "course"})

    def test_none(self):
        self.assertIsNone(social.normalize_card(None))

    def test_decode(self):
        self.assertEqual(social.decode_card('{"kind":"stat"}'), {"kind": "stat"})
        self.assertEqual(social.decode_card({"kind": "stat"}), {"kind": "stat"})
        self.assertIsNone(social.decode_card("not json"))
        self.assertIsNone(social.decode_card(None))


class RelationTests(unittest.TestCase):
    def test_states(self):
        self.assertEqual(social.relation_state("accepted", "accepted"), "friends")
        self.assertEqual(social.relation_state("pending", None), "outgoing")
        self.assertEqual(social.relation_state(None, "pending"), "incoming")
        self.assertEqual(social.relation_state(None, None), "none")
        self.assertEqual(social.relation_state("accepted", None), "friends")


class MessagePayloadTests(unittest.TestCase):
    def test_payload(self):
        created = dt.datetime(2026, 1, 2, 3, 4, 5, tzinfo=dt.timezone.utc)
        payload = social.message_payload(
            {
                "id": 7,
                "from_id": 1,
                "to_id": 2,
                "text": "привет",
                "card_json": {"kind": "stat", "title": "XP"},
                "created_at": created,
                "read_at": None,
            }
        )
        self.assertEqual(payload["id"], 7)
        self.assertEqual(payload["card"]["title"], "XP")
        self.assertEqual(payload["created_at"], created.isoformat())
        self.assertIsNone(payload["read_at"])


class SchemaTests(unittest.TestCase):
    def test_marker_and_tables(self):
        self.assertIn("-- SOCIAL FRIENDS V1", social.DDL)
        self.assertIn("social_friends", social.DDL)
        self.assertIn("social_messages", social.DDL)
        self.assertIn("status IN ('pending', 'accepted')", social.DDL)
        self.assertIn("CHECK (from_id <> to_id)", social.DDL)

    def test_ddl_splits_into_statements(self):
        statements = social.ddl_statements()
        self.assertGreaterEqual(len(statements), 7)
        self.assertTrue(all(statement for statement in statements))

    def test_schema_sql_has_block(self):
        with open("schema.sql", encoding="utf-8") as handle:
            raw = handle.read()
        self.assertIn("-- SOCIAL FRIENDS V1", raw)
        self.assertIn("CREATE TABLE IF NOT EXISTS social_messages", raw)
        self.assertEqual(raw.count("BEGIN;"), raw.count("COMMIT;"))


# ---------------------------------------------------------------------------
# Мок БД и API
# ---------------------------------------------------------------------------

class ScriptedCursor:
    """Курсор, который отвечает по тексту запроса, а не по настоящей БД."""

    def __init__(self):
        self.users = {1: "tester", 2: "friend", 3: "stranger"}
        self.statuses = {(1, 2): "accepted", (2, 1): "accepted"}
        self.pending_count = 0
        self.messages_count = 0
        self.executed = []
        self._last = ""
        self.last_params = ()
        self.rowcount = 0

    @staticmethod
    def _norm(sql):
        return " ".join(str(sql).split())

    def execute(self, sql, params=None):
        self.executed.append((self._norm(sql), params))
        self._last = self._norm(sql)
        self.last_params = params or ()
        self.rowcount = 0
        if self._last.startswith(("UPDATE", "DELETE")):
            self.rowcount = 1
        if "INSERT INTO social_messages" in self._last:
            self.rowcount = 1

    def fetchone(self):
        sql = self._last
        if sql.startswith("SELECT telegram_id, username FROM users WHERE telegram_id"):
            uid = self.last_params[0]
            if uid in self.users:
                return {"telegram_id": uid, "username": self.users[uid]}
            return None
        if "SELECT status FROM social_friends" in sql:
            owner, friend = self.last_params[:2]
            status = self.statuses.get((owner, friend))
            return {"status": status} if status else None
        if "COUNT(*) AS n FROM social_friends" in sql:
            return {"n": self.pending_count}
        if "COUNT(*) AS n FROM social_messages" in sql:
            return {"n": self.messages_count}
        if "RETURNING id, from_id, to_id" in sql:
            return {
                "id": 10,
                "from_id": 1,
                "to_id": 2,
                "text": "привет",
                "card_json": {"kind": "stat", "title": "XP"},
                "created_at": dt.datetime(
                    2026, 1, 2, 3, 4, 5, tzinfo=dt.timezone.utc
                ),
                "read_at": None,
            }
        return None

    def fetchall(self):
        return []


class SocialApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import main  # noqa: F401 - регистрирует роуты
        from fastapi.testclient import TestClient

        cls.main = main
        cls.client = TestClient(main.app)

    def setUp(self):
        import social as module

        async def fake_identity():
            return (1, "tester")

        self.client.app.dependency_overrides[module.require_identity] = fake_identity

    def tearDown(self):
        self.client.app.dependency_overrides.clear()

    def test_routes_registered(self):
        registered = {
            route.path for route in self.main.app.routes if hasattr(route, "methods")
        }
        expected = {
            "/social/search",
            "/social/requests",
            "/social/requests/{user_id}/accept",
            "/social/requests/{user_id}/decline",
            "/social/friends",
            "/social/friends/{user_id}",
            "/social/messages/{friend_id}",
            "/social/messages/{friend_id}/read",
        }
        self.assertTrue(expected.issubset(registered), expected - registered)

    def test_search_empty_needs_no_db(self):
        response = self.client.get("/social/search", params={"q": ""})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["users"], [])

    def test_search_short_needs_no_db(self):
        response = self.client.get("/social/search", params={"q": "a"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["users"], [])

    def test_bad_friend_id_in_body(self):
        response = self.client.post("/social/requests", json={"user_id": 0})
        self.assertEqual(response.status_code, 422)

    def test_message_to_self_is_422(self):
        response = self.client.post("/social/messages/1", json={"text": "я"})
        self.assertEqual(response.status_code, 422)

    def test_empty_message_is_422(self):
        response = self.client.post("/social/messages/2", json={"text": "   "})
        self.assertEqual(response.status_code, 422)

    def test_bad_card_is_422(self):
        response = self.client.post(
            "/social/messages/2",
            json={"text": "", "card": {"kind": "hack", "title": "x"}},
        )
        self.assertEqual(response.status_code, 422)


class SocialDbLogicTests(unittest.TestCase):
    """Бизнес-логика на скриптованном курсоре."""

    def setUp(self):
        import main  # noqa: F401
        from fastapi.testclient import TestClient

        self.main = main
        self.client = TestClient(main.app)
        self.cur = ScriptedCursor()

        async def fake_identity():
            return (1, "tester")

        self.client.app.dependency_overrides[social.require_identity] = fake_identity

    def tearDown(self):
        self.client.app.dependency_overrides.clear()

    def _cursor(self):
        cur = self.cur

        @contextmanager
        def _fake_cursor():
            yield cur

        return _fake_cursor()

    def test_send_to_stranger_forbidden(self):
        with patch.object(social, "_cursor", self._cursor):
            response = self.client.post("/social/messages/3", json={"text": "привет"})
        self.assertEqual(response.status_code, 403)

    def test_send_to_friend_returns_message(self):
        with patch.object(social, "_cursor", self._cursor):
            response = self.client.post(
                "/social/messages/2",
                json={"text": "привет", "card": {"kind": "stat", "title": "XP"}},
            )
        self.assertEqual(response.status_code, 200)
        message = response.json()["message"]
        self.assertEqual(message["id"], 10)
        self.assertEqual(message["card"]["title"], "XP")

    def test_accept_missing_request_404(self):
        with patch.object(social, "_cursor", self._cursor):
            response = self.client.post("/social/requests/2/accept")
        self.assertEqual(response.status_code, 404)

    def test_decline_missing_request_404(self):
        with patch.object(social, "_cursor", self._cursor):
            response = self.client.post("/social/requests/2/decline")
        self.assertEqual(response.status_code, 404)


if __name__ == "__main__":
    unittest.main()
