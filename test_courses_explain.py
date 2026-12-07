"""Тесты проверки «объясни своими словами» для модулей курсов.

Базы данных НЕТ и не должно быть: подключение к настоящему Postgres в
этих тестах запрещено. Поэтому здесь три уровня:

  * чистая логика (courses_explain): нормализация, основы слов, проценты,
    порог, вердикты — совпадают с ExplainModule.check из explain.js;
  * прогресс и квоты: списки модулей, следующий открытый модуль, окно
    попыток и склейка двойного клика;
  * маршруты main.py через TestClient — на FakeCursor подменяются
    get_conn/transaction, БД не открывается вообще.

Запуск:
    cd life-os-backend
    python -m unittest test_courses_explain -v
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import time
import unittest
from types import SimpleNamespace
from unittest import mock
from urllib.parse import urlencode

import testconfig  # noqa: E402  (единая настройка окружения: BOT_TOKEN и т.п.)

os.environ.setdefault("DATABASE_URL", "")   # БД намеренно не настроена

import courses_explain as cx  # noqa: E402

TG_ID = 424242


# ---------------------------------------------------------------------------
# FakeCursor: «курсор без базы».
#
# Каждый элемент очереди — ответ на ОДНО обращение fetchone()/fetchall().
# Ответ подставляется по порядку чтений внутри запроса-обработчика.
# ---------------------------------------------------------------------------

class FakeCursor:
    """Минимальный курсор: записывает SQL и отдаёт подготовленные ответы."""

    def __init__(self, rowcount=1):
        self.executed = []          # [(sql, params)]
        self._answers = []
        self.rowcount = rowcount
        self.description = []

    def put(self, *answers):
        self._answers.extend(answers)
        return self

    def execute(self, sql, params=None):
        self.executed.append((sql, params))
        return None

    def _take(self):
        return self._answers.pop(0) if self._answers else None

    def fetchone(self):
        answer = self._take()
        if isinstance(answer, list):
            return answer[0] if answer else None
        return answer

    def fetchall(self):
        answer = self._take()
        if answer is None:
            return []
        if isinstance(answer, list):
            return list(answer)
        return [answer]

    def close(self):
        return None

    # --- удобства для проверок ---
    def sql_calls(self):
        return [sql for sql, _params in self.executed]

    def params_of(self, needle):
        for sql, params in self.executed:
            if needle in sql:
                return params
        raise AssertionError(f"запрос с «{needle}» не выполнялся: {self.sql_calls()}")

    def executed_with(self, needle):
        return any(needle in sql for sql in self.sql_calls())


# ---------------------------------------------------------------------------
# §1. Чистая логика: нормализация и основы слов
# ---------------------------------------------------------------------------

class TestNormalization(unittest.TestCase):
    """norm/stem/low — зеркало explain.js."""

    def test_norm_splits_on_punctuation(self):
        self.assertEqual(cx.norm("Внимание, фокус!!! мысль... дыхание?"),
                         ["внимание", "фокус", "мысль", "дыхание"])

    def test_norm_folds_yo(self):
        self.assertEqual(cx.norm("Ёлка ёжик"), ["елка", "ежик"])

    def test_norm_keeps_digits_and_latin(self):
        self.assertEqual(cx.norm("сон 8 часов и deep work"),
                         ["сон", "8", "часов", "и", "deep", "work"])

    def test_norm_treats_nbsp_and_tabs_as_space(self):
        self.assertEqual(cx.norm("внимание\u00a0фокус\tмысль"), ["внимание", "фокус", "мысль"])

    def test_norm_empty(self):
        self.assertEqual(cx.norm(""), [])
        self.assertEqual(cx.norm(None), [])
        self.assertEqual(cx.norm("!!! ??? ..."), [])

    def test_norm_drops_cyrillic_outside_a_to_ya_range(self):
        # «ё» приводится к «е»; знаки препинания и эмодзи — разделители.
        self.assertEqual(cx.norm("👀 внимание фокус"), ["внимание", "фокус"])

    def test_stem_short_words_untouched(self):
        for word in ("я", "он", "свет", "ум"):
            self.assertEqual(cx.stem(word), word)

    def test_stem_strips_endings(self):
        self.assertEqual(cx.stem("внимание"), "внимани")
        self.assertEqual(cx.stem("мысль"), "мысл")
        self.assertEqual(cx.stem("фокус"), "фокус")
        self.assertEqual(cx.stem("прочувствовать"), "прочувствов")
        self.assertEqual(cx.stem("чувство"), "чувств")

    def test_stem_keeps_four_letters(self):
        """Окончание снимается, только если остаётся 4+ буквы (как в JS)."""
        self.assertEqual(cx.stem("дела"), "дела")     # осталось бы 2
        self.assertEqual(cx.stem("окна"), "окна")     # осталось бы 2
        self.assertEqual(cx.stem("делать"), "делат")  # 4 буквы — снимаем

    def test_stem_ignores_punctuation(self):
        self.assertEqual(cx.stem("«Мысль.»"), "мысл")


# ---------------------------------------------------------------------------
# §2. Чистая логика: поиск понятия и проценты
# ---------------------------------------------------------------------------

class TestFound(unittest.TestCase):
    """Правила _hit_word: префикс, три буквы, вхождение с допуском 6."""

    def _hit(self, text, key):
        return cx.found(cx.norm(text), key)

    def test_prefix_hit(self):
        # stem("внимание") = "внимани", а "вниманием" начинается с него.
        # Сверено с ExplainModule: JS hitWord → true.
        self.assertEqual(cx.stem("внимание"), "внимани")
        self.assertTrue(self._hit("вниманием", "внимание"))

    def test_exact_hit(self):
        self.assertTrue(self._hit("это про фокус", "фокус"))

    def test_substring_hit_within_drift(self):
        # stem("чувство") = "чувств", "чувствовать" содержит его: разница 5 <= 6.
        # Сверено с ExplainModule: JS hitWord → true.
        self.assertEqual(cx.stem("чувство"), "чувств")
        self.assertTrue(self._hit("чувствовать", "чувство"))

    def test_too_far_drift_is_miss(self):
        # «прочувствовать» тоже содержит «чувств», но разница 8 > 6 —
        # клиент это слово не засчитывает, сервер обязан вести себя так же.
        self.assertFalse(self._hit("надо прочувствовать", "чувство"))

    def test_prefix_needs_word_start(self):
        # «внимательность» лишь начинается на «внимани», но восьмая буква
        # расходится с «внимание» — клиент тоже даёт false.
        self.assertFalse(self._hit("внимательность растёт", "внимание"))

    def test_no_hit_for_other_word(self):
        self.assertFalse(self._hit("это про деньги", "фокус"))

    def test_short_stem_three_letters(self):
        # Основа из трёх букв ищется в начале слова (правило st.length===3).
        self.assertEqual(cx.stem("себя"), "себя")
        self.assertTrue(self._hit("защищаю себя", "себя"))

    def test_multiword_key_needs_all_parts(self):
        # Ключ считается найденным, только если в тексте есть КАЖДАЯ часть.
        # Сверено с ExplainModule.found: ["без","совета"] → обе находятся.
        self.assertTrue(self._hit("говорить без совета", "без совета"))
        self.assertFalse(self._hit("говорить без слов", "без совета"))
        self.assertFalse(self._hit("без", "без совета"))

    def test_multiword_key_partial_match_trap(self):
        # «простой сложный процент» — есть «сложный», но нет «процент».
        self.assertFalse(self._hit("только сложный расчёт", "сложный процент"))
        self.assertTrue(self._hit("сложный процент копится", "сложный процент"))

    def test_empty_key_never_found(self):
        self.assertFalse(cx.found(cx.norm("любой текст"), ""))
        self.assertFalse(cx.found(cx.norm("любой текст"), None))


class TestPercent(unittest.TestCase):
    """Процент = доля найденных понятий, округление как Math.round."""

    def test_percent_values(self):
        self.assertEqual(cx.percent(3, 3), 100)
        self.assertEqual(cx.percent(0, 3), 0)
        self.assertEqual(cx.percent(1, 3), 33)
        self.assertEqual(cx.percent(2, 3), 67)
        self.assertEqual(cx.percent(1, 8), 13)
        self.assertEqual(cx.percent(5, 8), 63)

    def test_half_rounds_up(self):
        """Math.round(12.5) = 13; встроенный round() дал бы 12."""
        self.assertEqual(cx.round_half_up(12.5), 13)
        self.assertEqual(cx.percent(1, 2), 50)
        self.assertEqual(cx.percent(1, 8 + 0), 13)

    def test_no_keys_is_zero(self):
        self.assertEqual(cx.percent(0, 0), 0)
        self.assertEqual(cx.percent(3, 0), 0)


# ---------------------------------------------------------------------------
# §3. Чистая логика: оценка объяснения (evaluate)
# ---------------------------------------------------------------------------

class TestEvaluate(unittest.TestCase):
    """evaluate — та же выдача, что отдаёт маршрут."""

    KEYS = ("фокус", "внимание", "мысль")

    def test_all_keys_found_passes(self):
        result = cx.evaluate("Фокус и внимание: любая мысль возвращает внимание.", self.KEYS)
        self.assertEqual(result["pct"], 100)
        self.assertTrue(result["passed"])
        self.assertEqual(result["found"], list(self.KEYS))
        self.assertEqual(result["missing"], [])
        self.assertEqual(result["verdict"], cx.VERDICT_GOOD)
        self.assertEqual(result["threshold"], 60)

    def test_two_of_three_passes(self):
        result = cx.evaluate("Медитация учит возвращать внимание к дыханию и не бояться мыслей.",
                             self.KEYS)
        self.assertEqual(result["pct"], 67)
        self.assertTrue(result["passed"])
        self.assertEqual(result["found"], ["внимание", "мысль"])
        self.assertEqual(result["missing"], ["фокус"])
        self.assertEqual(result["verdict"], cx.VERDICT_PART)

    def test_one_of_three_fails(self):
        result = cx.evaluate("Дыхание и спокойствие помогают уснуть вечером.", self.KEYS)
        self.assertEqual(result["pct"], 0)
        self.assertFalse(result["passed"])
        self.assertEqual(result["verdict"], cx.VERDICT_LOW)

    def test_threshold_is_inclusive_sixty(self):
        """Ровно 60% — зачёт: порог «60 и больше»."""
        # 3 из 5 понятий = ровно 60%.
        text = "Внимание и фокус на мысли помогают каждый день."
        keys = ["внимание", "фокус", "мысль", "навык", "тренировка"]
        result = cx.evaluate(text, keys)
        self.assertEqual(result["pct"], 60)
        self.assertTrue(result["passed"])
        self.assertEqual(result["found"], ["внимание", "фокус", "мысль"])

    def test_threshold_slightly_below_is_fail(self):
        # 2 из 5 = 40% — уже незачёт.
        text = "Внимание и фокус на мысли помогают каждый день."
        keys = ["внимание", "фокус", "навык", "тренировка", "повторение"]
        result = cx.evaluate(text, keys)
        self.assertEqual(result["pct"], 40)
        self.assertFalse(result["passed"])

    def test_custom_threshold_respected(self):
        text = "Внимание и фокус на мысли помогают каждый день."
        keys = ["внимание", "фокус", "мысль", "навык", "тренировка"]
        self.assertTrue(cx.evaluate(text, keys, threshold=60)["passed"])
        self.assertFalse(cx.evaluate(text, keys, threshold=70)["passed"])

    def test_short_text_is_zero(self):
        result = cx.evaluate("да", self.KEYS)
        self.assertEqual(result["pct"], 0)
        self.assertFalse(result["passed"])
        self.assertIn("Слишком коротко", result["hint"])

    def test_few_words_is_zero_even_if_long(self):
        """Одно слово из 20 символов — не объяснение."""
        result = cx.evaluate("фокусфокусфокусфокус", self.KEYS)
        self.assertEqual(result["pct"], 0)
        self.assertFalse(result["passed"])

    def test_empty_text_hint(self):
        result = cx.evaluate("", self.KEYS)
        self.assertEqual(result["pct"], 0)
        self.assertIn("Напиши 2-3 предложения", result["hint"])

    def test_none_text_does_not_raise(self):
        result = cx.evaluate(None, self.KEYS)
        self.assertEqual(result["pct"], 0)

    def test_long_part_hint_lists_missing(self):
        text = "Медитация учит возвращать внимание к дыханию и не бояться мыслей."
        result = cx.evaluate(text, self.KEYS)
        self.assertIn("фокус", result["hint"])

    def test_low_hint_starts_from_missing(self):
        result = cx.evaluate("Дыхание и спокойствие помогают уснуть вечером.", self.KEYS)
        self.assertIn("фокус", result["hint"])
        self.assertIn("внимание", result["hint"])

    def test_keys_are_sanitized(self):
        result = cx.evaluate("Фокус и внимание на мыслях.", ["фокус", "фокус", "внимание"])
        self.assertEqual(len(result["found"]) + len(result["missing"]), 2)

    def test_no_keys_means_zero(self):
        result = cx.evaluate("Достаточно длинный текст для проверки длины.", [])
        self.assertEqual(result["pct"], 0)

    def test_dict_has_only_contract_fields(self):
        result = cx.evaluate("Фокус и внимание на мыслях, спокойно.", self.KEYS)
        self.assertEqual(set(result), {"pct", "passed", "found", "missing",
                                       "verdict", "hint", "threshold"})

    def test_verdict_bands(self):
        self.assertEqual(cx.verdict(100), (cx.VERDICT_GOOD, "good"))
        self.assertEqual(cx.verdict(71), (cx.VERDICT_GOOD, "good"))
        self.assertEqual(cx.verdict(70), (cx.VERDICT_PART, "part"))
        self.assertEqual(cx.verdict(30), (cx.VERDICT_PART, "part"))
        self.assertEqual(cx.verdict(29), (cx.VERDICT_LOW, "low"))


# ---------------------------------------------------------------------------
# §4. Чистка входа
# ---------------------------------------------------------------------------

class TestSanitize(unittest.TestCase):

    def test_text_keeps_newlines(self):
        clean, truncated = cx.sanitize_text("первая строка\nвторая")
        self.assertEqual(clean, "первая строка\nвторая")
        self.assertFalse(truncated)

    def test_text_drops_control_chars(self):
        clean, _ = cx.sanitize_text("фокус\x00\x01 и внимание")
        self.assertNotIn("\x00", clean)
        self.assertIn("фокус", clean)

    def test_text_truncated_at_limit(self):
        clean, truncated = cx.sanitize_text("слово " * 300)
        self.assertTrue(truncated)
        self.assertLessEqual(len(clean), cx.MAX_TEXT)

    def test_text_cut_on_word_boundary(self):
        clean, _ = cx.sanitize_text("а" * 590 + " понятие")
        self.assertFalse(clean.endswith(" "))

    def test_keys_dedupe_and_collapse(self):
        self.assertEqual(cx.sanitize_keys(["  фокус  ", "фокус", "внимание"]),
                         ["фокус", "внимание"])

    def test_keys_limit(self):
        self.assertEqual(len(cx.sanitize_keys([f"к{i}" for i in range(50)])), cx.MAX_KEYS)

    def test_keys_drop_empty_and_long(self):
        self.assertEqual(cx.sanitize_keys(["", "   ", "я" * 100, "фокус"]), ["фокус"])

    def test_keys_from_none(self):
        self.assertEqual(cx.sanitize_keys(None), [])


# ---------------------------------------------------------------------------
# §5. Понятия модуля
# ---------------------------------------------------------------------------

class TestKeysFor(unittest.TestCase):

    def test_known_course_uses_own_keys(self):
        self.assertEqual(cx.keys_for("c_meditation", 1), ["фокус", "внимание", "мысль"])

    def test_unknown_module_falls_back_to_course_keys(self):
        """Модули 4+ у курса со своим набором берут общий набор (а не пустоту)."""
        keys = cx.keys_for("c_meditation", 7)
        self.assertTrue(keys)

    def test_unknown_course_uses_default(self):
        self.assertEqual(cx.keys_for("c_unknown", 1), list(cx.MODULE_KEYS["default"]))

    def test_topic_hint_used_for_focus_course(self):
        keys = cx.keys_for("c_deep_focus", 2)
        self.assertIn("фокус", keys)

    def test_topic_hint_used_for_money_course(self):
        keys = cx.keys_for("c_finance", 3)
        self.assertIn("доход", keys)

    def test_title_does_not_leak_keys(self):
        """Название модуля НЕ добавляет понятий: иначе проход — копирование заголовка."""
        base = cx.keys_for("c_unknown", 1)
        with_title = cx.keys_for("c_unknown", 1, title="Тревога и страх: разница")
        self.assertEqual(base, with_title)

    def test_bad_module_no_does_not_raise(self):
        self.assertTrue(cx.keys_for("c_english", "abc"))
        self.assertTrue(cx.keys_for("c_english", None))
        self.assertTrue(cx.keys_for(None, 1))

    def test_keys_are_nonempty_for_every_course_table(self):
        for course, table in cx.COURSE_KEYS.items():
            for number in table:
                self.assertTrue(cx.keys_for(course, number),
                                f"{course}/{number} без понятий")


# ---------------------------------------------------------------------------
# §6. Прогресс по модулям
# ---------------------------------------------------------------------------

class TestProgress(unittest.TestCase):

    def test_all_modules_present(self):
        items = cx.progress_modules([], 4)
        self.assertEqual([item["module_no"] for item in items], [1, 2, 3, 4])
        self.assertTrue(all(item["best_pct"] == 0 for item in items))
        self.assertTrue(all(not item["passed"] for item in items))

    def test_passed_flag_uses_threshold(self):
        rows = [{"module_no": 1, "best_pct": 60, "passed_at": None},
                {"module_no": 2, "best_pct": 59, "passed_at": None}]
        items = cx.progress_modules(rows, 3)
        self.assertTrue(items[0]["passed"])
        self.assertFalse(items[1]["passed"])

    def test_tuple_rows_supported(self):
        items = cx.progress_modules([(1, 80, None)], 2)
        self.assertEqual(items[0]["best_pct"], 80)
        self.assertTrue(items[0]["passed"])

    def test_best_of_duplicates(self):
        rows = [{"module_no": 1, "best_pct": 40, "passed_at": None},
                {"module_no": 1, "best_pct": 90, "passed_at": None}]
        self.assertEqual(cx.progress_modules(rows, 1)[0]["best_pct"], 90)

    def test_broken_rows_skipped(self):
        rows = [{"module_no": "x", "best_pct": 5}, None, {"module_no": 2, "best_pct": 70}]
        items = cx.progress_modules(rows, 2)
        self.assertEqual(items[1]["best_pct"], 70)

    def test_next_unlocked(self):
        rows = [{"module_no": 1, "best_pct": 100, "passed_at": None},
                {"module_no": 2, "best_pct": 70, "passed_at": None}]
        self.assertEqual(cx.next_unlocked(rows, 5), 3)

    def test_next_unlocked_first_when_empty(self):
        self.assertEqual(cx.next_unlocked([], 5), 1)

    def test_next_unlocked_all_passed(self):
        rows = [{"module_no": n, "best_pct": 100} for n in (1, 2)]
        self.assertEqual(cx.next_unlocked(rows, 2), 3)

    def test_next_unlocked_honours_passed_at(self):
        rows = [{"module_no": 1, "best_pct": 0, "passed_at": "2026-01-01"}]
        self.assertEqual(cx.next_unlocked(rows, 2), 2)


# ---------------------------------------------------------------------------
# §7. Квота и склейка
# ---------------------------------------------------------------------------

class TestExplainLimit(unittest.TestCase):

    def test_limit_counts_attempts(self):
        limiter = cx.ExplainLimit(limit=2, window_sec=3600)
        self.assertTrue(limiter.take("u1", now=100.0))
        self.assertTrue(limiter.take("u1", now=101.0))
        self.assertFalse(limiter.take("u1", now=102.0))
        self.assertEqual(limiter.left("u1", now=102.0), 0)

    def test_limit_per_user(self):
        limiter = cx.ExplainLimit(limit=1, window_sec=3600)
        self.assertTrue(limiter.take("u1", now=100.0))
        self.assertTrue(limiter.take("u2", now=100.0))

    def test_window_expires(self):
        limiter = cx.ExplainLimit(limit=1, window_sec=10)
        self.assertTrue(limiter.take("u1", now=100.0))
        self.assertFalse(limiter.take("u1", now=105.0))
        self.assertTrue(limiter.take("u1", now=111.0))

    def test_allow_does_not_consume(self):
        limiter = cx.ExplainLimit(limit=1, window_sec=3600)
        self.assertTrue(limiter.allow("u1", now=100.0))
        self.assertTrue(limiter.allow("u1", now=100.0))
        self.assertTrue(limiter.take("u1", now=100.0))

    def test_reset(self):
        limiter = cx.ExplainLimit(limit=1, window_sec=3600)
        limiter.take("u1", now=100.0)
        limiter.reset()
        self.assertTrue(limiter.take("u1", now=101.0))


class TestExplainDedup(unittest.TestCase):

    def test_returns_previous_within_window(self):
        dedup = cx.ExplainDedup(window_sec=5)
        dedup.put("k", {"pct": 70}, now=100.0)
        self.assertEqual(dedup.get("k", now=102.0), {"pct": 70})

    def test_expires(self):
        dedup = cx.ExplainDedup(window_sec=5)
        dedup.put("k", {"pct": 70}, now=100.0)
        self.assertIsNone(dedup.get("k", now=106.0))

    def test_returns_copy(self):
        dedup = cx.ExplainDedup(window_sec=5)
        dedup.put("k", {"pct": 70}, now=100.0)
        got = dedup.get("k", now=100.0)
        got["pct"] = 1
        self.assertEqual(dedup.get("k", now=100.0)["pct"], 70)

    def test_reset(self):
        dedup = cx.ExplainDedup(window_sec=5)
        dedup.put("k", {"pct": 70}, now=100.0)
        dedup.reset()
        self.assertIsNone(dedup.get("k", now=100.0))


class TestAttemptHash(unittest.TestCase):

    def test_hash_is_hex_sha256(self):
        value = cx.attempt_hash("c_english", 1, "текст")
        self.assertEqual(len(value), 64)
        int(value, 16)

    def test_hash_is_stable(self):
        self.assertEqual(cx.attempt_hash("c_english", 1, "текст"),
                         cx.attempt_hash("c_english", 1, "текст"))

    def test_hash_differs_by_module(self):
        self.assertNotEqual(cx.attempt_hash("c_english", 1, "текст"),
                            cx.attempt_hash("c_english", 2, "текст"))


# ---------------------------------------------------------------------------
# §8. Модели запросов
# ---------------------------------------------------------------------------

class TestModels(unittest.TestCase):

    def setUp(self):
        import course_explain_models as models
        self.models = models

    def test_answer_accepts_valid_body(self):
        data = self.models.ExplainAnswer(course_id="c_meditation", module_no=1,
                                         modules=30, text="Достаточно длинное объяснение")
        self.assertEqual(data.course_id, "c_meditation")

    def test_answer_rejects_extra_fields(self):
        from pydantic import ValidationError
        with self.assertRaises(ValidationError):
            self.models.ExplainAnswer(course_id="c_meditation", module_no=1, modules=1,
                                      text="Достаточно длинное объяснение", keys=["x"])

    def test_answer_rejects_bad_course_id(self):
        from pydantic import ValidationError
        with self.assertRaises(ValidationError):
            self.models.ExplainAnswer(course_id="c-meditation!", module_no=1, modules=1,
                                      text="Достаточно длинное объяснение")

    def test_answer_rejects_empty_text(self):
        from pydantic import ValidationError
        with self.assertRaises(ValidationError):
            self.models.ExplainAnswer(course_id="c_meditation", module_no=1, modules=1,
                                      text="   ")

    def test_answer_rejects_long_text(self):
        from pydantic import ValidationError
        with self.assertRaises(ValidationError):
            self.models.ExplainAnswer(course_id="c_meditation", module_no=1, modules=1,
                                      text="я" * 601)

    def test_answer_rejects_module_zero(self):
        from pydantic import ValidationError
        with self.assertRaises(ValidationError):
            self.models.ExplainAnswer(course_id="c_meditation", module_no=0, modules=1,
                                      text="Достаточно длинное объяснение")

    def test_answer_strips_control_chars(self):
        data = self.models.ExplainAnswer(course_id="c_meditation", module_no=1, modules=1,
                                         text="фокус\x00 и внимание")
        self.assertNotIn("\x00", data.text)

    def test_module_count_clamps(self):
        self.assertEqual(self.models.module_count(0), 1)
        self.assertEqual(self.models.module_count(-5), 1)
        self.assertEqual(self.models.module_count(10 ** 6), self.models.MAX_LIMIT)
        self.assertEqual(self.models.module_count("abc"), 1)
        self.assertEqual(self.models.module_count(7), 7)


# ---------------------------------------------------------------------------
# §9. Маршруты main.py через TestClient (БД не используется)
# ---------------------------------------------------------------------------

def _sign_init_data(fields, bot_token=testconfig.TEST_BOT_TOKEN):
    """Собирает подписанную initData по контракту Telegram (как в test_api)."""
    pairs = [(k, v if isinstance(v, str) else json.dumps(v, separators=(",", ":")))
             for k, v in fields.items() if k != "hash"]
    dcs = "\n".join(f"{k}={v}" for k, v in sorted(pairs, key=lambda p: p[0]))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    digest = hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()
    return urlencode(pairs + [("hash", digest)])


def _fresh_init(tg_id=TG_ID, username="daniil"):
    return _sign_init_data({
        "auth_date": str(int(time.time())),
        "user": {"id": tg_id, "first_name": "D", "username": username},
    })


class _ExplainRouteBase(unittest.TestCase):
    """Общая настройка: свежие лимитеры, открытый доступ, моки БД."""

    @classmethod
    def setUpClass(cls):
        try:
            import main  # noqa: F401
        except Exception as exc:   # noqa: BLE001
            raise unittest.SkipTest(f"main.py не импортируется: {exc}")
        from fastapi.testclient import TestClient
        cls.main = main
        cls.client = TestClient(main.app)

    def setUp(self):
        main = self.main
        import security
        main.AUTH_LIMITER = security.RateLimiter(1000, 1000.0)
        main.WRITE_LIMITER = security.RateLimiter(1000, 1000.0)
        main.READ_LIMITER = security.RateLimiter(1000, 1000.0)

        # Квоты «объясни» — свежие на каждый тест.
        main.EXPLAIN_LIMIT = cx.ExplainLimit()
        main.EXPLAIN_DEDUP = cx.ExplainDedup()

        import access as access_mod
        patch_access = mock.patch.object(
            access_mod, "check_access",
            lambda tg: SimpleNamespace(allowed=True, reason="paid", as_dict=lambda: {},
                                       trial_days_left=0, subscription_active=True,
                                       in_trial=False, expires_at=None, days_left=99),
        )
        patch_access.start()
        self.addCleanup(patch_access.stop)

        # БД НЕТ: get_conn()/transaction() подменяются на FakeCursor.
        self.cursor = FakeCursor()
        self.conns_opened = 0
        fake_conn = mock.MagicMock()

        def _get_conn():
            self.conns_opened += 1
            return mock.MagicMock()

        class _Tx:
            def __init__(inner, conn):
                pass

            def __enter__(inner):
                return self.cursor

            def __exit__(inner, *exc):
                return False

        patch_conn = mock.patch.object(main, "get_conn", _get_conn)
        patch_conn.start()
        self.addCleanup(patch_conn.stop)
        patch_tx = mock.patch.object(main, "transaction", lambda conn: _Tx(conn))
        patch_tx.start()
        self.addCleanup(patch_tx.stop)

        # XP начисляется отдельным помощником — мокаем, чтобы не ходить в БД.
        self.awarded = []
        patch_award = mock.patch.object(
            main, "award_xp",
            lambda cur, tg_id, username, pillar, xp: self.awarded.append(
                (tg_id, pillar, xp)),
        )
        patch_award.start()
        self.addCleanup(patch_award.stop)

    def headers(self, tg_id=TG_ID, username="daniil"):
        return {"X-Telegram-Init-Data": _fresh_init(tg_id, username)}


class TestExplainRoutesAuth(_ExplainRouteBase):
    """Все три маршрута требуют подписанную initData и активный доступ."""

    ROUTES = [
        ("get", "/courses/explain/threshold", None),
        ("get", "/courses/module/progress?course_id=c_english&modules=3", None),
        ("post", "/courses/module/explain",
         {"course_id": "c_english", "module_no": 1, "modules": 3,
          "text": "Достаточно длинное объяснение своими словами"}),
    ]

    def test_every_route_without_init_data_is_401(self):
        for method, path, body in self.ROUTES:
            call = getattr(self.client, method)
            response = call(path, json=body) if body is not None else call(path)
            self.assertEqual(response.status_code, 401,
                             f"{method.upper()} {path} без initData должен быть 401")

    def test_every_route_with_forged_init_data_is_401(self):
        forged = {"X-Telegram-Init-Data": _sign_init_data(
            {"auth_date": str(int(time.time())), "user": {"id": 1}},
            bot_token="999:ATTACKER",
        )}
        for method, path, body in self.ROUTES:
            call = getattr(self.client, method)
            response = call(path, json=body, headers=forged) if body is not None \
                else call(path, headers=forged)
            self.assertEqual(response.status_code, 401,
                             f"{method.upper()} {path} с поддельной подписью должен быть 401")

    def test_every_route_requires_active_access(self):
        import access as access_mod
        deny = mock.patch.object(
            access_mod, "check_access",
            lambda tg: SimpleNamespace(allowed=False, reason="trial_expired",
                                       as_dict=lambda: {}, trial_days_left=0,
                                       subscription_active=False, in_trial=False,
                                       expires_at=None, days_left=0),
        )
        deny.start()
        self.addCleanup(deny.stop)
        for method, path, body in self.ROUTES:
            call = getattr(self.client, method)
            response = call(path, json=body,
                            headers=self.headers()) if body is not None \
                else call(path, headers=self.headers())
            self.assertEqual(response.status_code, 402,
                             f"{method.upper()} {path} без доступа должен быть 402")


class TestThresholdRoute(_ExplainRouteBase):

    def test_returns_threshold_contract(self):
        response = self.client.get("/courses/explain/threshold", headers=self.headers())
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "success")
        self.assertTrue(body["ok"])
        self.assertEqual(body["threshold"], 60)
        self.assertEqual(body["thresholds"], {"low": 30, "good": 70})
        self.assertEqual(body["min_text"], 15)
        self.assertEqual(body["max_text"], 600)
        self.assertEqual(body["min_words"], 3)
        self.assertEqual(body["module_xp"], 10)


class TestProgressRoute(_ExplainRouteBase):

    def test_empty_progress_lists_all_modules(self):
        self.cursor.put([])     # SELECT course_module_progress
        response = self.client.get("/courses/module/progress",
                                   params={"course_id": "c_english", "modules": 3},
                                   headers=self.headers())
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "success")
        self.assertEqual(body["modules_total"], 3)
        self.assertEqual(body["modules_passed"], 0)
        self.assertEqual(body["percent"], 0)
        self.assertEqual(body["next_module"], 1)
        self.assertFalse(body["completed"])
        self.assertEqual([item["module_no"] for item in body["modules"]], [1, 2, 3])
        self.assertTrue(all(not item["passed"] for item in body["modules"]))

    def test_progress_reflects_rows(self):
        self.cursor.put([
            {"module_no": 1, "best_pct": 80, "passed_at": "2026-01-01T00:00:00Z"},
            {"module_no": 2, "best_pct": 40, "passed_at": None},
        ])
        response = self.client.get("/courses/module/progress",
                                   params={"course_id": "c_english", "modules": 4},
                                   headers=self.headers())
        body = response.json()
        self.assertEqual(body["modules_passed"], 1)
        self.assertEqual(body["percent"], 25)
        self.assertEqual(body["next_module"], 2)
        self.assertTrue(body["modules"][0]["passed"])
        self.assertFalse(body["modules"][1]["passed"])

    def test_progress_complete(self):
        self.cursor.put([{"module_no": 1, "best_pct": 100, "passed_at": "2026-01-01"}])
        response = self.client.get("/courses/module/progress",
                                   params={"course_id": "c_english", "modules": 1},
                                   headers=self.headers())
        body = response.json()
        self.assertTrue(body["completed"])
        self.assertEqual(body["next_module"], 2)

    def test_reads_only_the_user_rows(self):
        self.cursor.put([])
        self.client.get("/courses/module/progress",
                        params={"course_id": "c_english", "modules": 2},
                        headers=self.headers())
        params = self.cursor.params_of("FROM course_module_progress")
        self.assertEqual(params[0], TG_ID)
        self.assertEqual(params[1], "c_english")

    def test_invalid_course_id_is_422(self):
        response = self.client.get("/courses/module/progress",
                                   params={"course_id": "C English!", "modules": 2},
                                   headers=self.headers())
        self.assertEqual(response.status_code, 422)

    def test_missing_course_id_is_422(self):
        response = self.client.get("/courses/module/progress",
                                   params={"modules": 2}, headers=self.headers())
        self.assertEqual(response.status_code, 422)

    def test_modules_out_of_range_is_422(self):
        for value in (0, -1, 101, "abc"):
            response = self.client.get("/courses/module/progress",
                                       params={"course_id": "c_english", "modules": value},
                                       headers=self.headers())
            self.assertEqual(response.status_code, 422, f"modules={value}")


class TestExplainRoute(_ExplainRouteBase):

    BODY = {
        "course_id": "c_meditation",
        "module_no": 1,
        "modules": 30,
        "text": "Медитация учит возвращать внимание к дыханию и не бояться мыслей.",
    }

    def _post(self, body=None):
        return self.client.post("/courses/module/explain", json=body or self.BODY,
                                headers=self.headers())

    def test_passing_answer_awards_xp_once(self):
        self.cursor.put({"pillar_name": "inner_state"})   # courses
        self.cursor.put([])                               # прогресс пуст
        response = self._post()
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "success")
        self.assertTrue(body["ok"])
        self.assertEqual(body["pct"], 67)
        self.assertTrue(body["passed"])
        self.assertTrue(body["first_pass"])
        self.assertEqual(body["xp_awarded"], 10)
        self.assertEqual(self.awarded, [(TG_ID, "inner_state", 10)])
        self.assertEqual(body["threshold"], 60)
        self.assertEqual(body["found"], ["внимание", "мысль"])
        self.assertEqual(body["missing"], ["фокус"])
        self.assertEqual(body["best_pct"], 67)

    def test_failing_answer_awards_nothing(self):
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([])
        response = self._post(dict(self.BODY, text="Спокойствие и отдых полезны вечером."))
        body = response.json()
        self.assertFalse(body["passed"])
        self.assertEqual(body["xp_awarded"], 0)
        self.assertFalse(body["first_pass"])
        self.assertEqual(self.awarded, [])

    def test_second_pass_does_not_pay_twice(self):
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([{"module_no": 1, "best_pct": 67, "passed_at": "2026-01-01"}])
        body = self._post().json()
        self.assertTrue(body["passed"])
        self.assertFalse(body["first_pass"])
        self.assertEqual(body["xp_awarded"], 0)
        self.assertEqual(self.awarded, [])

    def test_already_passed_by_best_pct(self):
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([{"module_no": 1, "best_pct": 100, "passed_at": None}])
        body = self._post().json()
        self.assertFalse(body["first_pass"])
        self.assertEqual(self.awarded, [])

    def test_improving_previous_best_lower_result_keeps_best(self):
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([{"module_no": 1, "best_pct": 90, "passed_at": "2026-01-01"}])
        body = self._post().json()
        self.assertEqual(body["pct"], 67)
        self.assertEqual(body["best_pct"], 90)

    def test_unknown_course_uses_default_pillar(self):
        self.cursor.put(None)    # courses: курса нет
        self.cursor.put([])
        body = self._post().json()
        self.assertEqual(body["xp_awarded"], 10)
        self.assertEqual(self.awarded[0][1], self.main.VALID_PILLARS[0])

    def test_bad_pillar_falls_back_to_default(self):
        self.cursor.put({"pillar_name": "hacker"})
        self.cursor.put([])
        self._post()
        self.assertEqual(self.awarded[0][1], self.main.VALID_PILLARS[0])

    def test_upsert_gets_expected_params(self):
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([])
        self._post()
        params = self.cursor.params_of("INSERT INTO course_module_progress")
        self.assertEqual(params[:5], (TG_ID, "c_meditation", 1, 67, "NOW()"))

    def test_failed_attempt_does_not_stamp_passed_at(self):
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([])
        self._post(dict(self.BODY, text="Спокойствие и отдых полезны вечером."))
        params = self.cursor.params_of("INSERT INTO course_module_progress")
        self.assertIsNone(params[4])

    def test_never_more_than_three_queries_per_transaction(self):
        """Neon рвёт соединение на 4-м запросе в транзакции."""
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([])
        self._post()
        self.assertLessEqual(len(self.cursor.executed), 3, self.cursor.sql_calls())

    def test_next_module_reported(self):
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([])
        body = self._post(dict(self.BODY, modules=3)).json()
        self.assertEqual(body["modules_total"], 3)
        self.assertEqual(body["next_module"], 2)

    def test_short_text_scores_zero(self):
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([])
        body = self._post(dict(self.BODY, text="ну да")).json()
        self.assertEqual(body["pct"], 0)
        self.assertFalse(body["passed"])

    def test_extra_field_is_422(self):
        body = dict(self.BODY, keys=["фокус"])
        self.assertEqual(self._post(body).status_code, 422)

    def test_client_keys_are_rejected(self):
        """Свой список понятий клиент прислать не может (extra="forbid")."""
        self.assertEqual(self._post(dict(self.BODY, words=["фокус"])).status_code, 422)
        self.assertEqual(self._post(dict(self.BODY, keys=["фокус"])).status_code, 422)

    def test_server_picks_keys(self):
        """Понятия берутся из серверного набора, а не из заголовка модуля."""
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([])
        body = self._post(dict(self.BODY, module_title="Фокус и внимание")).json()
        self.assertEqual(body["keys_used"], 3)   # c_meditation/1 — ровно три своих
        self.assertEqual(body["pct"], 67)
        self.assertIn("фокус", body["missing"])

    def test_invalid_course_id_is_422(self):
        self.assertEqual(self._post(dict(self.BODY, course_id="../etc")).status_code, 422)

    def test_contract_field_names(self):
        """Поля ответа по контракту задачи: awarded и next_unlocked."""
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([])
        body = self._post().json()
        for field in ("status", "ok", "pct", "passed", "threshold", "found",
                      "missing", "verdict", "hint", "awarded", "next_unlocked"):
            self.assertIn(field, body, f"нет поля {field}")
        self.assertEqual(body["status"], "success")
        self.assertIs(body["ok"], True)
        self.assertEqual(body["awarded"], 10)
        self.assertEqual(body["next_unlocked"], 2)

    def test_module_index_is_accepted(self):
        """Клиент присылает module_index — это не повод для 422."""
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([])
        response = self._post(dict(self.BODY, module_index=0))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["module_no"], 1)

    def test_module_beyond_course_is_404(self):
        self.assertEqual(self._post(dict(self.BODY, module_no=99, modules=3)).status_code, 404)

    def test_module_zero_is_422(self):
        self.assertEqual(self._post(dict(self.BODY, module_no=0)).status_code, 422)

    def test_double_click_is_deduped(self):
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([])
        first = self._post().json()
        sql_count = len(self.cursor.executed)
        second = self._post().json()
        self.assertEqual(second, first)
        self.assertEqual(len(self.cursor.executed), sql_count,
                         "повтор не должен ходить в БД")
        self.assertEqual(len(self.awarded), 1)

    def test_second_different_text_is_new_attempt(self):
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([])
        self._post()
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([{"module_no": 1, "best_pct": 100, "passed_at": "2026-01-01"}])
        second = self._post(dict(self.BODY, text="Фокус, внимание и мысль — это важно."))
        self.assertEqual(second.status_code, 200)

    def test_quota_exhausted_is_429(self):
        self.main.EXPLAIN_LIMIT = cx.ExplainLimit(limit=1, window_sec=3600)
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([])
        self.assertEqual(self._post().status_code, 200)
        response = self._post(dict(self.BODY, text="Другой достаточно длинный текст."))
        self.assertEqual(response.status_code, 429)

    def test_no_avatar_fields_leaked(self):
        self.cursor.put({"pillar_name": "inner_state"})
        self.cursor.put([])
        body = self._post().json()
        for field in ("telegram_id", "username", "total_xp"):
            self.assertNotIn(field, body)


if __name__ == "__main__":
    unittest.main(verbosity=2)
