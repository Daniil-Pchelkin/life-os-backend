"""Тесты безопасности AXIOM // LIFE_OS.

Проверяют именно те свойства, ради которых код переписан:
подпись initData, отказ при подделке, отказ при просрочке,
и то, что клиент больше не может подставить чужой telegram_id.

Запуск:
    cd life-os-backend
    python -m unittest test_security -v
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import time
import unittest
from urllib.parse import urlencode

TEST_BOT_TOKEN = "123456:TEST-TOKEN-FOR-UNIT-TESTS_ONLY"
import testconfig  # noqa: E402,F401  (единая настройка окружения)
TEST_BOT_TOKEN = testconfig.TEST_BOT_TOKEN

import security  # noqa: E402  (импорт после установки env)
from fastapi import HTTPException  # noqa: E402


def sign_init_data(fields: dict, bot_token: str = TEST_BOT_TOKEN) -> str:
    """Строит корректно подписанную initData так же, как это делает Telegram."""
    pairs = [(k, v if isinstance(v, str) else json.dumps(v, separators=(",", ":")))
             for k, v in fields.items()
             if k != "hash"]
    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(pairs, key=lambda p: p[0]))
    secret_key = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    digest = hmac.new(secret_key, data_check_string.encode(), hashlib.sha256).hexdigest()
    return urlencode(pairs + [("hash", digest)])


def good_user(tg_id: int = 424242, username: str = "daniil") -> dict:
    return {"id": tg_id, "first_name": "Daniil", "username": username, "language_code": "ru"}


class TestInitDataSignature(unittest.TestCase):
    def test_valid_signature_is_accepted(self):
        data = sign_init_data({"auth_date": str(int(time.time())), "user": good_user()})
        result = security.verify_init_data(data)
        self.assertEqual(result["user"]["id"], 424242)

    def test_extract_identity_returns_verified_id(self):
        data = sign_init_data({"auth_date": str(int(time.time())), "user": good_user(777)})
        tg_id, username = security.extract_identity(data)
        self.assertEqual(tg_id, 777)
        self.assertEqual(username, "daniil")

    def test_tampered_user_payload_is_rejected(self):
        """Главный тест: подмена telegram_id в теле должна ломать подпись."""
        data = sign_init_data({"auth_date": str(int(time.time())), "user": good_user(424242)})
        tampered = data.replace("424242", "999999")
        self.assertNotEqual(data, tampered, "тест должен реально менять payload")
        # исходная строка валидна...
        self.assertEqual(security.verify_init_data(data)["user"]["id"], 424242)
        # ...а подделанная — нет
        with self.assertRaises(HTTPException) as ctx:
            security.verify_init_data(tampered)
        self.assertEqual(ctx.exception.status_code, 401)

    def test_wrong_bot_token_is_rejected(self):
        data = sign_init_data(
            {"auth_date": str(int(time.time())), "user": good_user()},
            bot_token="999:ATTACKER-TOKEN",
        )
        with self.assertRaises(HTTPException) as ctx:
            security.verify_init_data(data)
        self.assertEqual(ctx.exception.status_code, 401)

    def test_missing_hash_is_rejected(self):
        with self.assertRaises(HTTPException) as ctx:
            security.verify_init_data("auth_date=1&user=%7B%22id%22%3A1%7D")
        self.assertEqual(ctx.exception.status_code, 401)

    def test_empty_init_data_is_rejected(self):
        for value in ("", None, "   "):
            with self.assertRaises(HTTPException):
                security.verify_init_data(value)  # type: ignore[arg-type]

    def test_expired_init_data_is_rejected(self):
        old = int(time.time()) - (security.INIT_DATA_MAX_AGE_SECONDS + 60)
        data = sign_init_data({"auth_date": str(old), "user": good_user()})
        with self.assertRaises(HTTPException) as ctx:
            security.verify_init_data(data)
        self.assertEqual(ctx.exception.status_code, 401)

    def test_future_auth_date_is_rejected(self):
        future = int(time.time()) + 3600
        data = sign_init_data({"auth_date": str(future), "user": good_user()})
        with self.assertRaises(HTTPException) as ctx:
            security.verify_init_data(data)
        self.assertEqual(ctx.exception.status_code, 401)

    def test_oversized_init_data_is_rejected(self):
        data = sign_init_data({"auth_date": str(int(time.time())), "user": good_user()})
        with self.assertRaises(HTTPException) as ctx:
            security.verify_init_data(data + "&pad=" + "A" * 9000)
        self.assertEqual(ctx.exception.status_code, 401)

    def test_duplicate_field_is_rejected(self):
        """Дубликат ключа — классический способ сбить наивный парсер."""
        base = sign_init_data({"auth_date": str(int(time.time())), "user": good_user(1)})
        with self.assertRaises(HTTPException) as ctx:
            security.verify_init_data(base + "&user=" + "%7B%22id%22%3A666%7D")
        self.assertEqual(ctx.exception.status_code, 401)

    def test_empty_check_string_attacker_style_is_rejected(self):
        """Атака: перебрать все поля, собрать data-check-string без user."""
        secret_key = hmac.new(b"WebAppData", TEST_BOT_TOKEN.encode(), hashlib.sha256).digest()
        forged_hash = hmac.new(secret_key, b"auth_date=1700000000", hashlib.sha256).hexdigest()
        with self.assertRaises(HTTPException):
            security.verify_init_data(
                f"auth_date=1700000000&user=%7B%22id%22%3A666%7D&hash={forged_hash}"
            )

    def test_user_without_id_is_rejected(self):
        data = sign_init_data({"auth_date": str(int(time.time())), "user": {"first_name": "X"}})
        with self.assertRaises(HTTPException):
            security.extract_identity(data)

    def test_username_is_sanitised_and_truncated(self):
        long_name = "A" * 300
        data = sign_init_data(
            {"auth_date": str(int(time.time())), "user": {"id": 5, "username": long_name}}
        )
        tg_id, username = security.extract_identity(data)
        self.assertEqual(tg_id, 5)
        self.assertLessEqual(len(username), 64)

    def test_control_characters_stripped_from_username(self):
        data = sign_init_data(
            {"auth_date": str(int(time.time())), "user": {"id": 5, "username": "da\x00nn\x1biel"}}
        )
        _, username = security.extract_identity(data)
        self.assertNotIn("\x00", username)
        self.assertNotIn("\x1b", username)


class TestRateLimiter(unittest.TestCase):
    def test_limiter_blocks_burst(self):
        limiter = security.RateLimiter(capacity=3, refill_per_sec=0.0)
        self.assertTrue(limiter.allow("k"))
        self.assertTrue(limiter.allow("k"))
        self.assertTrue(limiter.allow("k"))
        self.assertFalse(limiter.allow("k"), "4-й запрос должен быть заблокирован")

    def test_limiter_isolates_keys(self):
        limiter = security.RateLimiter(capacity=1, refill_per_sec=0.0)
        self.assertTrue(limiter.allow("a"))
        self.assertFalse(limiter.allow("a"))
        self.assertTrue(limiter.allow("b"), "другой ключ должен иметь свою квоту")

    def test_limiter_refills(self):
        # Детерминированно: ждём столько, чтобы гарантированно получить токен,
        # не полагаясь на точный sleep (на загруженной машине он может
        # оказаться короче ожидаемого — это давало «плавающие» падения).
        limiter = security.RateLimiter(capacity=1, refill_per_sec=1000.0)
        self.assertTrue(limiter.allow("k"))
        self.assertFalse(limiter.allow("k"))
        deadline = time.monotonic() + 2.0
        allowed = False
        while time.monotonic() < deadline:
            if limiter.allow("k"):
                allowed = True
                break
            time.sleep(0.001)
        self.assertTrue(allowed, "после пополнения квота должна возвращаться")


class TestRequestSchemasRejectClientControlledFields(unittest.TestCase):
    """Клиент больше не может прислать telegram_id / username / xp."""

    def setUp(self):
        import main  # noqa: F401
        self.main = main

    def test_course_pass_rejects_telegram_id(self):
        from pydantic import ValidationError
        with self.assertRaises(ValidationError):
            self.main.CoursePass(
                telegram_id=999,           # <- подделка личности
                course_id="c_english",
                skill_name="x",
                pillar_name="mind",
                quiz_score=10,
                xp_awarded=500,
            )

    def test_course_pass_rejects_xp_awarded(self):
        from pydantic import ValidationError
        with self.assertRaises(ValidationError):
            self.main.CoursePass(course_id="c_english", quiz_score=10, xp_awarded=500)

    def test_course_pass_rejects_bad_course_id(self):
        from pydantic import ValidationError
        bad_ids = ["../../etc/passwd", "c english", "'; DROP TABLE users;--", "x" * 100]
        for bad in bad_ids:
            with self.assertRaises(ValidationError, msg=f"должно падать: {bad!r}"):
                self.main.CoursePass(course_id=bad, quiz_score=10)

    def test_course_pass_rejects_bad_quiz_score(self):
        from pydantic import ValidationError
        for bad in (-1, 10_000):
            with self.assertRaises(ValidationError):
                self.main.CoursePass(course_id="c_english", quiz_score=bad)

    def test_workout_rejects_telegram_id_and_xp_reward(self):
        from pydantic import ValidationError
        with self.assertRaises(ValidationError):
            self.main.WorkoutSubmit(
                telegram_id=1,
                workout_title="t",
                video_file_id="fileid1",
                xp_reward=300,
                note="",
            )

    def test_workout_rejects_oversized_note(self):
        from pydantic import ValidationError
        with self.assertRaises(ValidationError):
            self.main.WorkoutSubmit(
                workout_title="t", video_file_id="fileid1", note="A" * 5000
            )

    def test_workout_rejects_malformed_file_id(self):
        from pydantic import ValidationError
        for bad in ["<script>alert(1)</script>", "a b", "x" * 300, "../../etc"]:
            with self.assertRaises(ValidationError, msg=f"должно падать: {bad!r}"):
                self.main.WorkoutSubmit(workout_title="t", video_file_id=bad)

    def test_moderation_rejects_non_positive_id(self):
        from pydantic import ValidationError
        for bad in (0, -5):
            with self.assertRaises(ValidationError):
                self.main.WorkoutModerate(submission_id=bad, approve=True)


class TestCorsAndSecrets(unittest.TestCase):
    def test_no_wildcard_cors(self):
        import main
        self.assertNotIn("*", main.ALLOWED_ORIGINS)

    def test_moderators_fail_closed_without_env(self):
        """Пустой MODERATOR_IDS не должен означать «модератор — кто угодно».

        Важно: проверяем сам механизм, а не текущее значение — при запуске
        из папки с .env множество может быть заполнено.
        """
        import main
        self.assertIsInstance(main.MODERATOR_IDS, set)
        # поведение функции require_moderator при пустом множестве
        saved = main.MODERATOR_IDS
        try:
            main.MODERATOR_IDS = set()
            import asyncio
            from fastapi import HTTPException
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(main.require_moderator(
                    request=None, identity=(999, "user")
                ))
            self.assertEqual(ctx.exception.status_code, 403)
        finally:
            main.MODERATOR_IDS = saved

    def test_bot_token_missing_raises(self):
        saved = os.environ.pop("BOT_TOKEN", None)
        try:
            with self.assertRaises(RuntimeError):
                security._bot_token()
        finally:
            if saved is not None:
                os.environ["BOT_TOKEN"] = saved

    def test_workout_reward_is_server_side_constant(self):
        import main
        self.assertIsInstance(main.WORKOUT_XP_REWARD, int)
        self.assertGreater(main.WORKOUT_XP_REWARD, 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
