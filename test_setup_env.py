"""Тесты валидаторов установщика setup_env.py.

Проверяем, что установщик НЕ примет заведомо неверные значения —
именно на этом этапе люди чаще всего вбивают токен с пробелом или
http-ссылку, а потом не понимают, почему бот не стартует.

Интерактив вызывается только из run_setup(), поэтому импорт модуля
безопасен и ничего не спрашивает.
"""

import importlib.util
import unittest
from pathlib import Path

SETUP = Path(__file__).parent / "setup_env.py"

spec = importlib.util.spec_from_file_location("setup_env_mod", SETUP)
_mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(_mod)


class TestTokenValidation(unittest.TestCase):
    def test_valid_tokens(self):
        good = [
            "123456789:AAH5xQabcdefghijklmnopqrstuvwxyz12",
            "12345:ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
        ]
        for t in good:
            self.assertIsNone(_mod.validate_token(t), t)

    def test_rejects_common_mistakes(self):
        bad = [
            "",
            "abc",
            "123:short",
            " 123456789:AAH5xQabcdefghijklmnopqrstuvwxyz12",  # пробел
            "123456789:AAH5xQ abcdefghijklmnopqrstuvwxyz12",  # пробел внутри
            "YOUR_TELEGRAM_BOT_TOKEN",
            "123456789",
            "::",
        ]
        for t in bad:
            self.assertIsNotNone(_mod.validate_token(t), f"должен отвергаться: {t!r}")

    def test_rejects_token_with_spaces(self):
        """Пробел — самая частая ошибка при копировании из BotFather."""
        self.assertIsNotNone(
            _mod.validate_token("123456789:AAH5xQabcdefghijklmnopqrstuvwxyz12 ".strip()
                                + " ")
        )


class TestUrlValidation(unittest.TestCase):
    def test_accepts_https(self):
        for u in ["https://x.vercel.app", "https://app.example.com/path",
                  "https://life-os-frontend.vercel.app"]:
            self.assertIsNone(_mod.validate_url(u, label="WEBAPP_URL"), u)

    def test_rejects_http(self):
        """Telegram Mini App требует https — http не примет."""
        err = _mod.validate_url("http://x.vercel.app", label="WEBAPP_URL")
        self.assertIsNotNone(err)
        self.assertIn("https", err)

    def test_rejects_missing_host(self):
        for u in ["https://", "https://localhost", "ftp://x.com"]:
            self.assertIsNotNone(_mod.validate_url(u, label="WEBAPP_URL"), u)

    def test_rejects_query_and_fragment(self):
        for u in ["https://x.vercel.app/?token=1", "https://x.vercel.app/#hash"]:
            self.assertIsNotNone(_mod.validate_url(u, label="WEBAPP_URL"), u)


class TestDatabaseUrlValidation(unittest.TestCase):
    def test_accepts_postgres_with_ssl(self):
        for u in [
            "postgresql://u:p@ep-x.aws.neon.tech/neondb?sslmode=require",
            "postgres://u:p@host.render.com/db?sslmode=require",
        ]:
            self.assertIsNone(_mod.validate_db_url(u), u)

    def test_rejects_non_postgres(self):
        for u in ["mysql://u:p@h/db", "https://h/db", "sqlite:///file.db"]:
            self.assertIsNotNone(_mod.validate_db_url(u), u)

    def test_warns_when_ssl_missing(self):
        err = _mod.validate_db_url("postgresql://u:p@h.neon.tech/db")
        self.assertIsNotNone(err)
        self.assertIn("sslmode", err)

    def test_rejects_url_without_host(self):
        self.assertIsNotNone(_mod.validate_db_url("postgresql:///db?sslmode=require"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
