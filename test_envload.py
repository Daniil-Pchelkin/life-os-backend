"""Тесты загрузчика .env.

Ключевой кейс — BOM: Windows-редакторы (Notepad, PowerShell `Set-Content
-Encoding utf8`) пишут файл с меткой \ufeff в начале. Без её снятия первая
переменная (обычно BOT_TOKEN!) молча теряется, и бот пишет «BOT_TOKEN is not
set» при, казалось бы, заполненном .env. Эта ошибка уже случалась — тест
держит регрессию.
"""

import os
import tempfile
import unittest
from pathlib import Path

import envload


class TestParseEnv(unittest.TestCase):
    def test_basic_pairs(self):
        d = envload.parse_env("A=1\nB=2\n")
        self.assertEqual(d, {"A": "1", "B": "2"})

    def test_comments_and_blank_lines(self):
        d = envload.parse_env("# comment\n\nA=1\n   \n# another\nB=2\n")
        self.assertEqual(d, {"A": "1", "B": "2"})

    def test_inline_comment_stripped(self):
        self.assertEqual(envload.parse_env("A=1  # note\n")["A"], "1")

    def test_quoted_values_keep_hash(self):
        self.assertEqual(envload.parse_env('A="a#b"\n')["A"], "a#b")
        self.assertEqual(envload.parse_env("A='x=y'\n")["A"], "x=y")

    def test_export_prefix(self):
        self.assertEqual(envload.parse_env("export A=1\n")["A"], "1")

    def test_value_with_spaces(self):
        self.assertEqual(envload.parse_env("A=hello world\n")["A"], "hello world")

    def test_empty_value(self):
        self.assertEqual(envload.parse_env("A=\n")["A"], "")

    def test_invalid_lines_ignored(self):
        d = envload.parse_env("not a pair\nA=1\n123=bad\n")
        self.assertEqual(d, {"A": "1"})

    def test_db_url_preserved(self):
        url = "postgresql://u:p@host.neon.tech/db?sslmode=require"
        self.assertEqual(envload.parse_env(f"DATABASE_URL={url}\n")["DATABASE_URL"], url)


class TestLoadEnvFile(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.saved = {}
        for k in ("TEST_A_TOKEN", "TEST_B_URL"):
            self.saved[k] = os.environ.pop(k, None)

    def tearDown(self):
        for k, v in self.saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def _write(self, text: str, encoding: str = "utf-8") -> Path:
        p = self.tmp / ".env"
        p.write_text(text, encoding=encoding)
        return p

    def test_loads_values(self):
        p = self._write("TEST_A_TOKEN=abc\nTEST_B_URL=https://x.com\n")
        applied = envload.load_env(p)
        self.assertEqual(os.environ["TEST_A_TOKEN"], "abc")
        self.assertEqual(os.environ["TEST_B_URL"], "https://x.com")
        self.assertEqual(len(applied), 2)

    def test_utf8_bom_does_not_lose_first_variable(self):
        """Главная регрессия: BOM не должен съедать первую переменную."""
        p = self._write("TEST_A_TOKEN=secret123\nTEST_B_URL=https://x.com\n",
                        encoding="utf-8-sig")
        envload.load_env(p)
        self.assertEqual(
            os.environ.get("TEST_A_TOKEN"), "secret123",
            "BOM съел первую переменную — бот не увидит BOT_TOKEN",
        )

    def test_empty_env_var_does_not_shadow_file(self):
        """Пустая переменная в окружении не должна блокировать значение из .env."""
        os.environ["TEST_A_TOKEN"] = ""
        p = self._write("TEST_A_TOKEN=fromfile\n")
        envload.load_env(p)
        self.assertEqual(os.environ["TEST_A_TOKEN"], "fromfile")

    def test_existing_env_wins_by_default(self):
        """На сервере переменные приходят из окружения — они главнее."""
        os.environ["TEST_A_TOKEN"] = "fromenv"
        p = self._write("TEST_A_TOKEN=fromfile\n")
        envload.load_env(p, override=False)
        self.assertEqual(os.environ["TEST_A_TOKEN"], "fromenv")

    def test_override_flag_forces_file(self):
        os.environ["TEST_A_TOKEN"] = "fromenv"
        p = self._write("TEST_A_TOKEN=fromfile\n")
        envload.load_env(p, override=True)
        self.assertEqual(os.environ["TEST_A_TOKEN"], "fromfile")

    def test_missing_file_is_not_error(self):
        missing = self.tmp / "nope.env"
        self.assertEqual(envload.load_env(missing), {})

    def test_unreadable_dir_does_not_raise(self):
        """Каталог вместо файла — не должны падать."""
        d = self.tmp / "adir"
        d.mkdir()
        self.assertEqual(envload.load_env(d), {})

    def test_load_env_or_die_never_raises(self):
        envload.load_env_or_die()  # не должно бросить исключение


if __name__ == "__main__":
    unittest.main(verbosity=2)
