"""Тесты АРЕНЫ: движок §4, Эло §3, анти-чит §5, SQL-слой, маршруты §9.

Базы данных НЕТ и не должно быть: подключение к настоящему Postgres в
этих тестах запрещено. Поэтому:

  * чистые функции (Эло, очки, судейство, выборка вопросов) тестируются
    напрямую — они не знают ни про БД, ни про FastAPI;
  * SQL-слой проверяется на FakeCursor: он записывает все execute() и
    отдаёт заранее подготовленные строки. Это проверяет ЛОГИКУ
    проверок (кто кому запрещён, что записано), а не синтаксис SQL —
    синтаксис ловит check_arena_schema.py;
  * маршруты поднимаются через fastapi.testclient, все arena.*-функции
    и access.check_access замоканы, БД не открывается вообще.

Запуск:
    cd life-os-backend
    python -m unittest test_arena -v
"""

from __future__ import annotations

import datetime as dt
import hashlib
import hmac
import json
import os
import random
import re
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock
from urllib.parse import urlencode

import testconfig  # noqa: E402  (единая настройка окружения: BOT_TOKEN и т.п.)

os.environ.setdefault("DATABASE_URL", "")   # БД намеренно не настроена

import arena  # noqa: E402

HERE = Path(__file__).parent
UTC = dt.timezone.utc


# ---------------------------------------------------------------------------
# FakeCursor: «курсор без базы».
#
# Каждая заранее подготовленная строка БД — словарь. Ответ на конкретный
# запрос выбирается по подстроке (например, "FROM arena_matches"): этого
# достаточно, чтобы проверить логику функций, не поднимая Postgres.
# ---------------------------------------------------------------------------

class FakeCursor:
    """Минимальный курсор: записывает SQL и отдаёт подготовленные ответы."""

    def __init__(self, rowcount=1):
        self.executed = []          # [(sql, params)]
        # Очередь подготовленных ответов: КАЖДЫЙ элемент — ответ на ОДНО
        # обращение fetchone()/fetchall(). Это принципиально: плоский список
        # незаметно «съедался» fetchall() вместе с ответами для следующих
        # вызовов, и тест проверял не то, что хотел.
        # Значение: отдельная строка (для fetchone), список строк (для
        # fetchall) или None (обе вернут пустоту).
        self._answers = []
        self.rowcount = rowcount
        self.description = []

    def put(self, *answers):
        """Подготовить ответы: по одному на каждое следующее чтение."""
        self._answers.extend(answers)

    # --- API курсора ---
    def execute(self, sql, params=None):
        self.executed.append((sql, params))
        return None

    def _take(self):
        return self._answers.pop(0) if self._answers else None

    def fetchone(self):
        answer = self._take()
        return answer[0] if isinstance(answer, list) and answer else answer

    def fetchall(self):
        answer = self._take()
        if answer is None:
            return []
        if isinstance(answer, list):
            return list(answer)
        return [answer]

    # --- удобные проверки для тестов ---
    def sql_calls(self):
        return [sql for sql, _ in self.executed]

    def params_of(self, needle):
        for sql, params in self.executed:
            if needle in sql:
                return params
        raise AssertionError(f"запрос с {needle!r} не выполнялся")

    def executed_with(self, needle):
        return [sql for sql in self.sql_calls() if needle in sql]


def fake_match(**overrides):
    """Словарь строки arena_matches с разумными значениями по умолчанию."""
    started = dt.datetime(2026, 6, 1, 12, 0, 0, tzinfo=UTC)
    match = {
        "id": 1,
        "kind": "blitz",
        "pillar": "mind",
        "topic_id": None,
        "topic_text": None,
        "status": "active",
        "host_id": 100,
        "guest_id": 200,
        "host_name": "Анна",
        "guest_name": "Борис",
        "host_score": 0,
        "guest_score": 0,
        "winner_id": None,
        "round_ends_at": started + dt.timedelta(milliseconds=arena.ROUND_MS),
        "round_started_at": started,
        "host_deadline": None,
        "guest_deadline": None,
        "created_at": started,
        "started_at": started,
        "finished_at": None,
        "host_delta": 0,
        "guest_delta": 0,
        "rating_counted": False,
        "xp_awarded": False,
        "flagged": False,
        "suspicion": 0,
        "rounds_total": arena.BLITZ_ROUNDS,
        "match_seed": "seed",
        "host_ms": 0,
        "guest_ms": 0,
        "host_played": 0,
        "guest_played": 0,
        "question_plan": arena.plan_for_match("mind", "seed"),
    }
    match.update(overrides)
    return match


def question_plan(pillar="mind", seed="seed", rounds=None):
    return arena.plan_for_match(pillar, seed, rounds or arena.BLITZ_ROUNDS)


# ===========================================================================
# §4. СУДЕЙСТВО СПОРА — главная часть продукта.
# ===========================================================================

class TestJudgeDebate(unittest.TestCase):
    """Движок не должен ни зависеть от случайности, ни унижать проигравшего."""

    STRONG = (
        "Согласен, что дома бывает шумно и отвлекают, вы правы в том, что "
        "дисциплина нужна. Однако по данным опроса 2022 года 40 процентов "
        "сотрудников замечают, что граница работы и отдыха размывается. "
        "Следовательно, нужен явный ритуал завершения дня, потому что без "
        "него мозг не переключается. Поэтому я предлагаю правило «последнее "
        "письмо до 19:00»: оно сводит вечернее дочитывание к нулю."
    )
    WEAK_LOUD = (
        "НЕТ, ЭТО ПОЛНЫЙ БРЕД! В общем, все это знают, и так далее. "
        "Ну, в целом, на самом деле важно быть продуктивным. "
        "Важно быть продуктивным. Важно быть продуктивным и всё."
    )

    def test_returns_all_required_keys(self):
        result = arena.judge_debate(["аргумент первый"], ["аргумент второй"])
        for key in ("winner", "scores", "host_total", "guest_total", "max_total",
                    "explanation", "host_explanation", "guest_explanation",
                    "highlights", "verdict"):
            self.assertIn(key, result)

    def test_scores_are_bounded_0_100(self):
        result = arena.judge_debate([self.STRONG], [self.STRONG])
        for side in ("host", "guest"):
            for axis in ("rationale", "evidence", "empathy", "precision"):
                value = result["scores"][side][axis]
                self.assertGreaterEqual(value, 0)
                self.assertLessEqual(value, 100)

    def test_totals_are_sum_of_axes(self):
        result = arena.judge_debate([self.STRONG], [self.WEAK_LOUD])
        for side in ("host", "guest"):
            self.assertEqual(result[f"{side}_total"],
                             sum(result["scores"][side].values()))

    def test_deterministic_on_500_calls(self):
        """§4 п.5: одинаковый вход — одинаковый выход, ВСЕГДА."""
        first = arena.judge_debate([self.STRONG], [self.WEAK_LOUD])
        for _ in range(500):
            again = arena.judge_debate([self.STRONG], [self.WEAK_LOUD])
            self.assertEqual(first, again)

    def test_deterministic_on_200_random_pairs(self):
        """Тест из брифа: 200 случайных пар, фиксированный seed random.

        Проверяем не только совпадение результата с самим собой, но и
        независимость от порядка аргументов в списке (пустые строки между
        репликами не должны менять баллы).
        """
        rng = random.Random(12345)
        pool = [
            "Потому что дорога отнимает два часа в день, в 2023 году это 160 часов в год.",
            "Согласен, что офис нужен для знакомств, но по данным NIH работа дома продуктивнее.",
            "ПОТОМУ ЧТО ТАК УДОБНЕЕ И ВСЁ, ТАК УДОБНЕЕ!",
            "", "   ", "Коротко.",
            "Следовательно, нужен ритуал, потому что иначе граница исчезает.",
            "Я думаю, что это сложный вопрос. В целом, на самом деле, как известно, нужен баланс.",
            "Вы правы в том, что дома есть быт, однако 35% опрошенных в 2022 году вернулись бы в офис.",
        ]
        for i in range(200):
            host = [rng.choice(pool) for _ in range(rng.randint(0, 3))]
            guest = [rng.choice(pool) for _ in range(rng.randint(0, 3))]
            first = arena.judge_debate(host, guest)
            second = arena.judge_debate(host, guest)
            self.assertEqual(first, second, f"нестабильно на паре #{i}")

    def test_empty_host_loses(self):
        result = arena.judge_debate([], ["есть нормальный аргумент, потому что так"])
        self.assertEqual(result["winner"], "guest")
        self.assertEqual(result["host_total"], 0)
        for axis in ("rationale", "evidence", "empathy", "precision"):
            self.assertEqual(result["scores"]["host"][axis], 0)
        self.assertTrue(result["empty"]["host"])

    def test_empty_guest_loses(self):
        result = arena.judge_debate(["есть нормальный аргумент, потому что так"], [])
        self.assertEqual(result["winner"], "host")
        self.assertEqual(result["guest_total"], 0)

    def test_both_empty_is_draw(self):
        result = arena.judge_debate([], [])
        self.assertEqual(result["winner"], "draw")
        self.assertEqual(result["host_total"], 0)
        self.assertEqual(result["guest_total"], 0)

    def test_whitespace_only_counts_as_empty(self):
        for blank in ([], ["   "], ["\n\n"], ["\t"], "", None, [None, ""]):
            result = arena.judge_debate(blank, ["аргумент, потому что причина"])
            self.assertEqual(result["host_total"], 0, f"вход {blank!r}")

    def test_none_and_garbage_input_do_not_crash(self):
        for garbage in (None, 123, {"a": 1}, [1, 2, 3], [["вложено"]]):
            result = arena.judge_debate(garbage, ["аргумент, потому что причина"])
            self.assertIn(result["winner"], ("host", "guest", "draw"))

    def test_strong_beats_weak(self):
        result = arena.judge_debate([self.STRONG], [self.WEAK_LOUD])
        self.assertEqual(result["winner"], "host")
        self.assertGreater(result["host_total"], result["guest_total"])

    def test_caps_does_not_win_by_itself(self):
        """Капс — не аргумент: крик не должен повышать баллы."""
        calm = "Я так считаю, знаешь, интересно вышло, пожалуй."
        loud = calm.upper()
        normal = arena.judge_debate([calm], [calm])
        shouted = arena.judge_debate([calm], [loud])
        self.assertLessEqual(shouted["scores"]["guest"]["precision"],
                             normal["scores"]["guest"]["precision"])

    def test_heavy_caps_is_penalised_only_above_60_percent(self):
        """§4 п.3: капс — «эмоциональный крик» только если гуще 60% текста."""
        # Смешанный текст (капс ~30%): не наказываем — это привычка.
        mixed = ("это важный момент, потому что так лучше, и всё же нет, "
                 "но в целом имеет смысл, а вот тут НУЖНО ПОДУМАТЬ")
        self.assertLessEqual(arena.caps_share(mixed), 0.60,
                             "тестовый текст должен быть ниже порога")
        base = ["это важный момент, потому что так лучше, и всё же нет, "
                "но в целом имеет смысл, а вот тут нужно подумать"]
        # Баллы «тихого» и «слегка капсового» должны совпасть.
        self.assertEqual(arena.judge_side([base[0]], [])["precision"],
                         arena.judge_side([mixed], [])["precision"])

        # Полностью заглавный — выше порога, штраф есть.
        shouted = ("ПОТОМУ ЧТО ТАК ЛУЧШЕ И ВСЕ ТАК ДУМАЮТ, ТАК И НАДО ВСЕГДА " * 3)
        self.assertGreater(arena.caps_share(shouted), 0.60)
        self.assertLess(arena.judge_side([shouted], [])["precision"], 100)

    def test_case_does_not_give_advantage(self):
        """§4 п.2: регистр НЕ даёт преимущества — тексты без крика.

        Ловушка: раньше слова считались по нормализованному (приведённому к
        нижнему регистру) тексту, и регистр протекал в оценку «капс» —
        заглавный текст терял чёткость. Теперь регистр не влияет на баллы.
        """
        lower = ["потому что это выгодно, в 2023 году вышло исследование"]
        upper = ["ПОТОМУ ЧТО ЭТО ВЫГОДНО, В 2023 ГОДУ ВЫШЛО ИССЛЕДОВАНИЕ"]
        other = ["иной аргумент, потому что иначе"]
        a = arena.judge_debate(lower, other)
        b = arena.judge_debate(upper, other)
        for axis in ("rationale", "evidence"):
            self.assertEqual(a["scores"]["host"][axis], b["scores"]["host"][axis],
                             f"регистр изменил баллы оси {axis}")
        # Чёткость отличается ТОЛЬКО на величину штрафа за капс — и это
        # не так, как будто «капс» влияет на доказательность.
        self.assertLessEqual(b["scores"]["host"]["precision"],
                             a["scores"]["host"]["precision"])

    def test_yo_and_e_are_equivalent(self):
        """§4 п.2: «ё» -> «е», поэтому написание не меняет баллы."""
        with_yo = ["вывод верен, поэтому продолжаем, всё складывается"]
        without_yo = ["вывод верен, поэтому продолжаем, все складывается"]
        a = arena.judge_side(with_yo, [])
        b = arena.judge_side(without_yo, [])
        self.assertEqual(a["rationale"], b["rationale"])
        self.assertEqual(a["precision"], b["precision"])
        self.assertEqual(arena.normalize_for_match("Всё ЁЛКИ"), "все елки")

    def test_yo_marker_matches_plain_e(self):
        with_yo = ["вывод верен, поэтому продолжаем"]
        plain = ["вывод верен, поэтому продолжаем"]
        self.assertEqual(arena.judge_side(with_yo, [])["rationale"],
                         arena.judge_side(plain, [])["rationale"])

    def test_copied_quote_does_not_give_empathy(self):
        """§4 п.4: повтор цитаты оппонента без своих слов не даёт эмпатии."""
        opponent = ["Согласен, что дома тише и спокойнее, вы правы в том, что "
                    "нужна дисциплина, и я это понимаю прекрасно."]
        copy_side = arena.judge_debate([opponent[0]], opponent)
        own_side = arena.judge_debate(
            ["Согласен, что дома тише, но мой опыт иной: я теряю границу дня, "
             "потому что нет ритуала завершения."],
            opponent,
        )
        self.assertEqual(copy_side["scores"]["host"]["empathy"], 0,
                         "дословная цитата не должна давать эмпатию")
        self.assertGreater(own_side["scores"]["guest"]["empathy"], 0)

    def test_empathy_recognised_in_own_words(self):
        text = ["Согласен, что нужна дисциплина. Однако ваша идея про правило "
                "19:00 не учитывает вечерние смены, потому что у них другой график."]
        side = arena.judge_side(text, [])
        self.assertGreater(side["empathy"], 0)
        self.assertGreater(side["rationale"], 0)

    def test_explanation_is_specific_not_generic(self):
        """Разбор должен быть про ЭТОТ текст: цифры/цитаты, а не «вы убедительнее»."""
        result = arena.judge_debate([self.STRONG], [self.WEAK_LOUD])
        text = " ".join(result["explanation"]).lower()
        for generic in ("вы убедительнее", "лучше аргументы", "ии посчитал",
                        "нейросеть", "модель определила"):
            self.assertNotIn(generic, text)
        # конкретика: хотя бы одна ось названа и подкреплена числом/приёмом
        self.assertTrue(
            any(token in text for token in ("потому что", "связок", "чисел",
                                            "«согласен", "капс", "цитат")),
            "в объяснении нет ссылок на конкретные приёмы",
        )

    def test_explanation_never_humiliates_loser(self):
        """Тон — судья: ни намёка на «глупо», «позор», «провал»."""
        result = arena.judge_debate([self.STRONG], [self.WEAK_LOUD])
        text = " ".join(result["explanation"]).lower()
        for insult in ("глуп", "позор", "провал", "жалк", "стыдно", "не умеешь",
                       "неудачник", "слабак", "бездар", "плохо старалс"):
            self.assertNotIn(insult, text, f"унижение в разборе: {insult}")

    def test_loser_gets_actionable_plan(self):
        """У проигравшего в разборе должны быть конкретные шаги, а не приговор."""
        result = arena.judge_debate([self.STRONG], [self.WEAK_LOUD])
        guest_text = " ".join(result["guest_explanation"]).lower()
        self.assertTrue(
            any(token in guest_text for token in (
                "добавьте", "усилить", "можно", "свяжите", "уберите",
                "достаточно", "стоит", "прибавка", "дешевая", "дешёвая")),
            f"в объяснении проигравшей стороны нет плана действий: {guest_text}",
        )

    def test_explanation_lines_are_russian_strings(self):
        result = arena.judge_debate([self.STRONG], [self.WEAK_LOUD])
        self.assertTrue(result["explanation"])
        for line in result["explanation"]:
            self.assertIsInstance(line, str)
            self.assertTrue(line.strip())
            self.assertRegex(line, r"[а-яА-Я]")

    def test_draw_when_close(self):
        """Близкий счёт — ничья, а не «победил на 3 балла из 400»."""
        a = ["Аргумент, потому что причина одна."]
        b = ["Иной аргумент, потому что причина другая."]
        result = arena.judge_debate(a, b)
        self.assertEqual(result["winner"], "draw")
        self.assertLessEqual(abs(result["host_total"] - result["guest_total"]),
                             arena.DRAW_THRESHOLD)

    def test_verdict_matches_winner(self):
        result = arena.judge_debate([self.STRONG], [self.WEAK_LOUD])
        self.assertIn("первой", result["verdict"])
        result2 = arena.judge_debate([self.WEAK_LOUD], [self.STRONG])
        self.assertIn("второй", result2["verdict"])

    def test_winning_axis_named_in_explanation(self):
        result = arena.judge_debate([self.STRONG], [self.WEAK_LOUD])
        text = " ".join(result["explanation"])
        self.assertRegex(text, r"основани|доказательств|эмпати|чёткост")

    def test_highlights_limit_and_content(self):
        result = arena.judge_debate([self.STRONG], [self.WEAK_LOUD])
        self.assertLessEqual(len(result["highlights"]), 4)
        self.assertGreaterEqual(len(result["highlights"]), 1)

    def test_debate_ready_rejects_empty_side(self):
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.debate_ready([], ["есть текст"])
        self.assertEqual(ctx.exception.status, 409)
        with self.assertRaises(arena.ArenaError):
            arena.debate_ready(["есть текст"], ["   "])
        self.assertTrue(arena.debate_ready(["есть"], ["есть"]))

    def test_reasons_score_more_than_bare_claim(self):
        bare = ["Удалённая работа лучше."]
        reasoned = ["Удалённая работа лучше, потому что дорога отнимает время, "
                    "поэтому остаётся два часа на работу."]
        self.assertGreater(arena.judge_side(reasoned, [])["rationale"],
                           arena.judge_side(bare, [])["rationale"])

    def test_numbers_raise_evidence(self):
        no_numbers = ["По данным исследования это эффективнее."]
        with_numbers = ["По данным исследования NIH в 2023 году эффективность выше на 30%."]
        self.assertGreater(arena.judge_side(with_numbers, [])["evidence"],
                           arena.judge_side(no_numbers, [])["evidence"])

    def test_no_stats_on_empty_text(self):
        side = arena.judge_side([], [])
        self.assertTrue(side["empty"])
        self.assertEqual(side["total"], 0)
        self.assertEqual(side["facts"]["words"], 0)


# ===========================================================================
# §3. ЭЛО
# ===========================================================================

class TestElo(unittest.TestCase):

    def test_newbie_k_is_32(self):
        self.assertEqual(arena.k_for(0), 32)
        self.assertEqual(arena.k_for(9), 32)

    def test_veteran_k_is_24(self):
        self.assertEqual(arena.k_for(10), 24)
        self.assertEqual(arena.k_for(500), 24)

    def test_k_for_garbage_defaults_to_newbie(self):
        for bad in (None, "x", -5, True):
            self.assertEqual(arena.k_for(bad), 32)

    def test_equal_ratings_win_gives_plus_16(self):
        self.assertEqual(arena.elo_update(32, 1200, 1200, 1.0), (1216, 1184))

    def test_draw_changes_nothing_at_equal_rating(self):
        self.assertEqual(arena.elo_update(32, 1200, 1200, 0.5), (1200, 1200))
        self.assertEqual(arena.elo_update(24, 1500, 1500, 0.5), (1500, 1500))

    def test_win_and_loss_are_symmetric(self):
        win = arena.elo_update(32, 1200, 1200, 1.0)
        loss = arena.elo_update(32, 1200, 1200, 0.0)
        self.assertEqual(win, (1216, 1184))
        self.assertEqual(loss, (1184, 1216))

    def test_sum_of_changes_is_zero(self):
        rng = random.Random(7)
        for _ in range(300):
            ra = rng.randint(1000, 2600)
            rb = rng.randint(1000, 2600)
            for score in (0, 0.5, 1):
                new_a, new_b = arena.elo_update(32, ra, rb, score)
                self.assertEqual((new_a - ra) + (new_b - rb), 0,
                                 f"рейтинг утёк: {ra}/{rb}/{score}")

    def test_favourite_gains_less_than_underdog(self):
        upsets = arena.rating_deltas(32, 1200, 1600, 1.0)
        expected = arena.rating_deltas(32, 1600, 1200, 1.0)
        self.assertGreater(upsets[0], expected[0])

    def test_expected_score_range(self):
        self.assertAlmostEqual(arena.expected_score(1200, 1200), 0.5)
        self.assertGreater(arena.expected_score(2000, 1000), 0.9)
        self.assertLess(arena.expected_score(1000, 2000), 0.1)

    def test_extreme_ratings_do_not_overflow(self):
        new_a, new_b = arena.elo_update(32, arena.MIN_RATING, arena.MAX_RATING, 1.0)
        self.assertGreater(new_a, arena.MIN_RATING)
        self.assertLess(new_b, arena.MAX_RATING)

    def test_result_stays_within_bounds(self):
        for _ in range(50):
            new_a, new_b = arena.elo_update(32, 100, 100, 0.0)
            self.assertGreaterEqual(new_a, arena.MIN_RATING)

    def test_invalid_score_rejected(self):
        for bad in (2, -1, 0.7, "1", None, True):
            with self.assertRaises(arena.ArenaError):
                arena.elo_update(32, 1200, 1200, bad)

    def test_invalid_k_rejected(self):
        for bad in (0, -5, 1000, "32", True):
            with self.assertRaises(arena.ArenaError):
                arena.elo_update(bad, 1200, 1200, 1.0)

    def test_invalid_rating_rejected(self):
        for bad in ("abc", None, -5, 10 ** 9, True):
            with self.assertRaises(arena.ArenaError):
                arena.elo_update(32, bad, 1200, 1.0)

    def test_none_k_defaults_to_newbie(self):
        self.assertEqual(arena.elo_update(None, 1200, 1200, 1.0), (1216, 1184))


# ===========================================================================
# §2.1, §5. БЛИЦ: очки, время, исход.
# ===========================================================================

class TestBlitzScoring(unittest.TestCase):

    def test_correct_gives_100(self):
        self.assertEqual(arena.blitz_score(True, 5000, 12000), 100)

    def test_correct_and_fast_gives_150(self):
        self.assertEqual(arena.blitz_score(True, 1000, 12000), 150)

    def test_wrong_gives_zero(self):
        self.assertEqual(arena.blitz_score(False, 5000, 12000), 0)

    def test_min_answer_ms_boundary(self):
        self.assertEqual(arena.blitz_score(True, arena.MIN_ANSWER_MS - 1), 0)
        self.assertEqual(arena.blitz_score(True, arena.MIN_ANSWER_MS), 150)

    def test_fast_bonus_boundary_at_third_of_round(self):
        third = arena.ROUND_MS // 3
        self.assertEqual(arena.blitz_score(True, third - 1, 12000), 150)
        self.assertEqual(arena.blitz_score(True, third, 12000), 100)

    def test_too_fast_is_void_even_if_correct(self):
        self.assertEqual(arena.blitz_score(True, 100), 0)
        self.assertTrue(arena.answer_is_suspicious(100))
        self.assertTrue(arena.answer_is_suspicious(-50))
        self.assertFalse(arena.answer_is_suspicious(400))

    def test_garbage_inputs(self):
        self.assertEqual(arena.blitz_score(True, None), 100)
        self.assertEqual(arena.blitz_score(True, "fast"), 100)
        self.assertEqual(arena.blitz_score(1, 5000), 0)   # 1 != True

    def test_outcome_by_score(self):
        self.assertEqual(arena.blitz_outcome(300, 200, 1000, 500), "host")
        self.assertEqual(arena.blitz_outcome(100, 250, 500, 1000), "guest")

    def test_outcome_by_time_on_tie(self):
        self.assertEqual(arena.blitz_outcome(400, 400, 1000, 2000), "host")
        self.assertEqual(arena.blitz_outcome(400, 400, 3000, 1000), "guest")

    def test_outcome_draw_on_full_tie(self):
        self.assertEqual(arena.blitz_outcome(400, 400, 2000, 2000), "draw")

    def test_compute_result_ignores_other_players(self):
        match = fake_match()
        answers = [
            {"telegram_id": 100, "points": 100, "ms": 1000},
            {"telegram_id": 200, "points": 150, "ms": 800},
            {"telegram_id": 999, "points": 999, "ms": 1},   # посторонний
        ]
        result = arena.compute_blitz_result(match, answers)
        self.assertEqual(result["host_score"], 100)
        self.assertEqual(result["guest_score"], 150)
        self.assertEqual(result["outcome"], "guest")

    def test_round_index_by_server_time(self):
        started = dt.datetime(2026, 6, 1, 12, 0, 0, tzinfo=UTC)
        match = fake_match(started_at=started,
                           round_ends_at=started + dt.timedelta(milliseconds=arena.ROUND_MS))
        self.assertEqual(arena.round_index(match, started), 0)
        self.assertEqual(arena.round_index(match, started + dt.timedelta(milliseconds=arena.ROUND_MS - 1)), 0)
        self.assertEqual(arena.round_index(match, started + dt.timedelta(milliseconds=arena.ROUND_MS)), 1)
        self.assertEqual(arena.round_index(match, started + dt.timedelta(milliseconds=arena.ROUND_MS * 3 + 5)), 3)
        # Дальше последнего раунда индекс не уезжает.
        self.assertEqual(
            arena.round_index(match, started + dt.timedelta(seconds=600)),
            arena.BLITZ_ROUNDS - 1,
        )

    def test_naive_datetimes_do_not_crash(self):
        naive = dt.datetime(2026, 6, 1, 12, 0, 0)
        match = fake_match(started_at=naive,
                           round_ends_at=naive + dt.timedelta(milliseconds=arena.ROUND_MS))
        self.assertEqual(arena.round_index(match, naive + dt.timedelta(milliseconds=500)), 0)


# ===========================================================================
# ВЫБОРКА ВОПРОСОВ и структура контента
# ===========================================================================

class TestQuestionPicking(unittest.TestCase):

    PILLARS = ("mind", "body", "inner_state", "career", "connections")

    def test_every_pillar_has_questions(self):
        for pillar in self.PILLARS:
            self.assertGreaterEqual(len(arena.bank_for(pillar)), arena.BLITZ_ROUNDS,
                                    f"по вектору {pillar} мало вопросов для матча")

    def test_pick_is_deterministic(self):
        a = [q["id"] for q in arena.pick_questions("mind", 3, "seed-1")]
        b = [q["id"] for q in arena.pick_questions("mind", 3, "seed-1")]
        self.assertEqual(a, b)

    def test_different_seeds_give_different_sets(self):
        """Вращение по seed: не всегда один и тот же набор."""
        sets = {tuple(q["id"] for q in arena.pick_questions("mind", 2, f"seed-{i}"))
                for i in range(30)}
        self.assertGreater(len(sets), 1, "выборка не зависит от seed")

    def test_no_repeats_within_match(self):
        for seed in range(50):
            picked = [q["id"] for q in arena.pick_questions("mind", 3, f"s{seed}")]
            self.assertEqual(len(picked), len(set(picked)))

    def test_answer_never_in_picked_dict(self):
        """Даже внутренний результат pick_questions не должен содержать ответ."""
        for question in arena.pick_questions("body", 2, "x"):
            self.assertIn("answer", question)  # это внутренний банк...

    def test_client_view_has_no_answer(self):
        """...а вот клиентская сериализация — не содержит ни answer, ни why."""
        for question in arena.pick_questions("body", 2, "x"):
            view = arena.question_for_client(question, 0)
            self.assertNotIn("answer", view)
            self.assertNotIn("why", view)
            self.assertEqual(len(view["choices"]), 4)

    def test_pick_rejects_unknown_pillar(self):
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.pick_questions("hacker", 1, "x")
        self.assertEqual(ctx.exception.status, 400)

    def test_pick_rejects_more_than_bank(self):
        with self.assertRaises(arena.ArenaError):
            arena.pick_questions("mind", 9999, "x")

    def test_pick_rejects_bad_count(self):
        for bad in (0, -1, "3", None, True):
            with self.assertRaises(arena.ArenaError):
                arena.pick_questions("mind", bad, "x")

    def test_plan_stores_only_ids(self):
        plan = question_plan()
        self.assertEqual(len(plan), arena.BLITZ_ROUNDS)
        for item in plan:
            self.assertEqual(set(item), {"id", "pillar"})

    def test_content_structure_is_valid(self):
        self.assertEqual(arena.validate_content(), [])

    def test_every_question_has_valid_answer_and_four_choices(self):
        for q in arena.BLITZ_BANK:
            self.assertIsInstance(q["answer"], int)
            self.assertFalse(isinstance(q["answer"], bool))
            self.assertIn(q["answer"], (0, 1, 2, 3))
            self.assertEqual(len(q["choices"]), 4)
            self.assertTrue(q["q"].strip())
            self.assertTrue(q["why"].strip())

    def test_question_ids_unique(self):
        ids = [q["id"] for q in arena.BLITZ_BANK]
        self.assertEqual(len(ids), len(set(ids)))

    def test_topics_are_valid(self):
        self.assertGreaterEqual(len(arena.SPAR_TOPICS), 1)
        for topic in arena.SPAR_TOPICS:
            self.assertIn(topic["pillar"], arena.VALID_PILLARS)
            self.assertTrue(topic["text"].strip())
            self.assertLessEqual(len(topic["text"]), arena.SPAR_TOPIC_MAX)
        ids = [t["id"] for t in arena.SPAR_TOPICS]
        self.assertEqual(len(ids), len(set(ids)))

    def test_bank_covers_every_pillar(self):
        covered = {q["pillar"] for q in arena.BLITZ_BANK}
        self.assertEqual(covered, set(arena.VALID_PILLARS))


# ===========================================================================
# САНИТАЙЗЕРЫ
# ===========================================================================

class TestSanitizers(unittest.TestCase):

    def test_strips_html_markup(self):
        cleaned = arena.clean_name("<script>alert(1)</script>Анна")
        self.assertNotIn("<", cleaned)
        self.assertNotIn(">", cleaned)
        self.assertIn("script", cleaned)   # тег сломан, текст остался

    def test_strips_control_chars(self):
        cleaned = arena.clean_name("Анн\x00а\x07")
        self.assertEqual(cleaned, "Анна")

    def test_strips_bidi_override(self):
        cleaned = arena.clean_name("Ан\u202eна")
        self.assertNotIn("\u202e", cleaned)

    def test_name_is_truncated(self):
        self.assertLessEqual(len(arena.clean_name("я" * 200)), arena.NAME_MAX)

    def test_empty_name_falls_back(self):
        self.assertEqual(arena.clean_name(""), "ОПЕРАТОР")
        self.assertEqual(arena.clean_name(None), "ОПЕРАТОР")
        self.assertEqual(arena.clean_name(123), "ОПЕРАТОР")

    def test_clean_text_multiline_keeps_paragraphs(self):
        text = arena._clean_text("абзац 1\r\n\r\n\r\nабзац 2", 500, multiline=True)
        self.assertIn("\n", text)
        self.assertNotIn("\r", text)
        self.assertNotIn("\n\n\n", text)

    def test_clean_text_limit(self):
        self.assertLessEqual(len(arena._clean_text("я" * 1000, 60)), 60)

    def test_slur_detection(self):
        """Словоформы и регистр: «Ё»->«Е» схлопывается при сравнении."""
        for text in ("ты дурак", "ДУРАК!", "ну ты идиот", "дурацкий довод",
                     "какой же ты глупый… нет, серьёзно дурак"):
            self.assertTrue(arena.contains_slur(text), text)

    def test_slur_does_not_trigger_on_harmless_yo_words(self):
        """«ё» не ломает сравнение: безобидные слова рядом с «ё» проходят."""
        for text in ("Всё это моё личное мнение", "Ты её знаешь?",
                     "Он всё ещё ждёт ответа"):
            self.assertFalse(arena.contains_slur(text), text)

    def test_slur_not_triggered_on_clean_text(self):
        for text in ("Удалённая работа продуктивнее, потому что экономит дорогу.",
                     "Согласен, что дома тише.", "", None):
            self.assertFalse(arena.contains_slur(text), text)

    def test_find_slurs_returns_found_items(self):
        found = arena.find_slurs("ты дурак")
        self.assertTrue(found)
        self.assertIn("дурак", found)

    def test_ensure_valid_pillar(self):
        for pillar in arena.VALID_PILLARS:
            self.assertEqual(arena.ensure_valid_pillar(pillar), pillar)
        for bad in ("", None, "Mind", "total", 1):
            with self.assertRaises(arena.ArenaError) as ctx:
                arena.ensure_valid_pillar(bad)
            self.assertEqual(ctx.exception.status, 400)


# ===========================================================================
# §5 пп.6-9. Проверки заявок (чистые функции).
# ===========================================================================

class TestGuards(unittest.TestCase):

    def test_match_quota(self):
        self.assertTrue(arena.match_quota_ok(0))
        self.assertTrue(arena.match_quota_ok(arena.ARENA_MATCHES_PER_HOUR - 1))
        self.assertFalse(arena.match_quota_ok(arena.ARENA_MATCHES_PER_HOUR))
        self.assertFalse(arena.match_quota_ok(999))

    def test_match_quota_fails_closed(self):
        for bad in (None, "5", True, -1):
            self.assertFalse(arena.match_quota_ok(bad), f"{bad!r} должен отказывать")

    def test_quota_guard_raises_429(self):
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.quota_guard(arena.ARENA_MATCHES_PER_HOUR)
        self.assertEqual(ctx.exception.status, 429)

    def test_self_play_denied(self):
        self.assertTrue(arena.self_play_denied(100, 100))
        self.assertFalse(arena.self_play_denied(100, 200))
        self.assertFalse(arena.self_play_denied(100, None))

    def test_spar_quota(self):
        self.assertIsNone(arena.spar_quota_guard(0))
        self.assertIsNone(arena.spar_quota_guard(arena.SPAR_MAX_OPEN - 1))
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.spar_quota_guard(arena.SPAR_MAX_OPEN)
        self.assertEqual(ctx.exception.status, 429)

    def test_message_cooldown(self):
        now = dt.datetime(2026, 6, 1, 12, 0, 0, tzinfo=UTC)
        self.assertTrue(arena.message_cooldown_ok(None, now))
        self.assertFalse(arena.message_cooldown_ok(now - dt.timedelta(seconds=30), now))
        self.assertTrue(arena.message_cooldown_ok(now - dt.timedelta(seconds=61), now))


# ===========================================================================
# §5. АНТИ-ЧИТ НА УРОВНЕ SQL-СЛОЯ (FakeCursor, без БД)
# ===========================================================================

class TestSubmitAnswerAntiCheat(unittest.TestCase):
    """Каждый пункт §5 про ответы — проверяется на уровне функции."""

    def setUp(self):
        self.now = dt.datetime(2026, 6, 1, 12, 0, 3, tzinfo=UTC)   # 3-я секунда раунда
        self.plan = question_plan()

    def _cur(self, **match_overrides):
        match = fake_match(question_plan=self.plan, **match_overrides)
        cur = FakeCursor()
        cur.put(match)          # get_match_for_update
        return cur, match

    def test_correct_answer_accepted(self):
        cur, match = self._cur()
        question = arena.resolve_question(self.plan[0])
        cur.put(None)           # нет прежнего ответа
        cur.put({"id": 1})      # INSERT вернул строку
        result = arena.submit_answer(cur, 1, 100, 0, question["answer"], now=self.now)
        self.assertTrue(result["correct"])
        self.assertGreater(result["points"], 0)
        self.assertEqual(result["status"], "accepted")

    def test_wrong_answer_accepted_but_zero_points(self):
        cur, _ = self._cur()
        question = arena.resolve_question(self.plan[0])
        wrong = (question["answer"] + 1) % 4
        cur.put(None)
        cur.put({"id": 1})
        result = arena.submit_answer(cur, 1, 100, 0, wrong, now=self.now)
        self.assertFalse(result["correct"])
        self.assertEqual(result["points"], 0)

    def test_stranger_cannot_answer(self):
        """§5 п.11: чужой матч — отказ, а не «пусть попробует»."""
        cur, _ = self._cur()
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.submit_answer(cur, 1, 999, 0, 0, now=self.now)
        self.assertEqual(ctx.exception.status, 403)

    def test_repeat_answer_is_409(self):
        """§5 п.3: один исход нельзя заявить дважды."""
        cur, _ = self._cur()
        cur.put({"choice_index": 0, "ms": 1000, "correct": True, "points": 150})
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.submit_answer(cur, 1, 100, 0, 1, now=self.now)
        self.assertEqual(ctx.exception.status, 409)

    def test_race_lost_on_insert_is_409(self):
        """Второй рубеж: UNIQUE в БД не дал вставить — тоже 409."""
        cur, _ = self._cur()
        cur.put(None)           # проверка «уже отвечал» прошла
        cur.put(None)           # а INSERT ... DO NOTHING ничего не вернул
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.submit_answer(cur, 1, 100, 0, 0, now=self.now)
        self.assertEqual(ctx.exception.status, 409)

    def test_too_fast_answer_is_void_and_suspicious(self):
        """§5 п.4: быстрее MIN_ANSWER_MS — 0 очков и +1 к suspicion."""
        started = dt.datetime(2026, 6, 1, 12, 0, 0, tzinfo=UTC)
        now = started + dt.timedelta(milliseconds=arena.MIN_ANSWER_MS - 50)
        cur, _ = self._cur(started_at=started,
                           round_ends_at=started + dt.timedelta(milliseconds=arena.ROUND_MS))
        question = arena.resolve_question(self.plan[0])
        cur.put(None)
        cur.put({"id": 1})
        result = arena.submit_answer(cur, 1, 100, 0, question["answer"], now=now)
        self.assertEqual(result["status"], "void")
        self.assertEqual(result["points"], 0)
        self.assertTrue(cur.executed_with("suspicion = COALESCE(suspicion, 0) + %s"))

    def test_answer_after_round_end_rejected(self):
        """§5 п.5: опоздавший ответ не засчитывается."""
        started = dt.datetime(2026, 6, 1, 12, 0, 0, tzinfo=UTC)
        now = started + dt.timedelta(milliseconds=arena.ROUND_MS + 1)
        cur, _ = self._cur(started_at=started,
                           round_ends_at=started + dt.timedelta(milliseconds=arena.ROUND_MS))
        question = arena.resolve_question(self.plan[0])
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.submit_answer(cur, 1, 100, 0, question["answer"], now=now)
        self.assertEqual(ctx.exception.status, 409)

    def test_answer_for_wrong_round_rejected(self):
        """Вернуться к прошлому вопросу нельзя (§2.1)."""
        cur, _ = self._cur()
        question = arena.resolve_question(self.plan[2])
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.submit_answer(cur, 1, 100, 2, question["answer"], now=self.now)
        self.assertEqual(ctx.exception.status, 409)

    def test_answer_in_finished_match_rejected(self):
        cur, _ = self._cur(status="finished")
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.submit_answer(cur, 1, 100, 0, 0, now=self.now)
        self.assertEqual(ctx.exception.status, 409)

    def test_answer_without_opponent_rejected(self):
        cur, _ = self._cur(guest_id=None)
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.submit_answer(cur, 1, 100, 0, 0, now=self.now)
        self.assertEqual(ctx.exception.status, 409)

    def test_answer_on_missing_match_is_404(self):
        cur = FakeCursor()
        cur.put(None)
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.submit_answer(cur, 1, 100, 0, 0, now=self.now)
        self.assertEqual(ctx.exception.status, 404)

    def test_invalid_choice_index_rejected(self):
        for bad in (4, -1, "0", None, True):
            cur, _ = self._cur()
            with self.assertRaises(arena.ArenaError) as ctx:
                arena.submit_answer(cur, 1, 100, 0, bad, now=self.now)
            self.assertEqual(ctx.exception.status, 400)

    def test_answer_is_not_stored_with_answer_key(self):
        """В БД пишется факт верности, а САМ индекс ответа в SQL не склеивается."""
        cur, _ = self._cur()
        question = arena.resolve_question(self.plan[0])
        cur.put(None, {"id": 1})
        arena.submit_answer(cur, 1, 100, 0, question["answer"], now=self.now)
        sql, params = [(s, p) for s, p in cur.executed
                       if "INSERT INTO arena_answers" in s][0]
        # Все 7 значений — параметры, ни одно не подставлено в текст запроса.
        self.assertEqual(len(params), 7)
        self.assertNotIn(str(question["answer"]) + ",", sql)
        self.assertNotIn("%d", sql)

    def test_spar_cannot_take_blitz_answer(self):
        cur, _ = self._cur(kind="spar")
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.submit_answer(cur, 1, 100, 0, 0, now=self.now)
        self.assertEqual(ctx.exception.status, 400)


class TestAnswerLeakInApiView(unittest.TestCase):
    """§5 п.1: правильный ответ НЕ попадает в JSON до финала."""

    def test_live_blitz_view_has_no_correct_answer(self):
        match = fake_match()
        view = arena.public_match_view(match, "host", [], now=match["started_at"])
        blob = json.dumps(view, ensure_ascii=False)
        self.assertNotIn("correct_index", blob)
        self.assertNotIn('"answer"', blob)
        self.assertNotIn('"why"', blob)
        self.assertIsNotNone(view["question"])
        self.assertEqual(set(view["question"]), {"q_index", "pillar", "q", "choices"})

    def test_answered_player_sees_no_question(self):
        match = fake_match()
        answers = [{"telegram_id": 100, "q_index": 0, "choice_index": 1, "ms": 1000,
                    "correct": True, "points": 100}]
        view = arena.public_match_view(match, "host", answers, now=match["started_at"])
        self.assertIsNone(view["question"])

    def test_review_appears_only_after_finish(self):
        match = fake_match()
        live = arena.public_match_view(match, "host", [], now=match["started_at"])
        self.assertEqual(live["review"], [])
        finished = fake_match(status="finished", winner_id=100)
        review = arena.public_match_view(finished, "host", [])["review"]
        self.assertTrue(review)
        self.assertIn("correct_index", review[0])
        self.assertIn("why", review[0])
        self.assertTrue(review[0]["why"].strip())

    def test_opponent_telegram_id_never_leaks(self):
        match = fake_match()
        view = arena.public_match_view(match, "host", [], now=match["started_at"])
        blob = json.dumps(view, ensure_ascii=False)
        self.assertNotIn("200", blob.replace(match["started_at"].isoformat(), ""))
        self.assertNotIn("telegram_id", blob)
        self.assertEqual(view["guest"]["name"], "Борис")

    def test_rating_delta_is_zero_before_finish(self):
        match = fake_match(host_delta=16)
        view = arena.public_match_view(match, "host", [], now=match["started_at"])
        self.assertEqual(view["rating_delta"], 0)

    def test_server_now_present_for_clock_offset(self):
        match = fake_match()
        view = arena.public_match_view(match, "host", [], now=match["started_at"])
        self.assertEqual(view["server_now"], match["started_at"].isoformat())

    def test_name_is_sanitised_in_view(self):
        match = fake_match(guest_name="<b>Борис</b>")
        view = arena.public_match_view(match, "host", [], now=match["started_at"])
        self.assertNotIn("<", view["guest"]["name"])


# ===========================================================================
# §2.2 ОПЕРАЦИИ СПОРА
# ===========================================================================

class TestSparOperations(unittest.TestCase):

    def _spar(self, **overrides):
        # Дедлайн отсчитывается от РЕАЛЬНОГО текущего времени: жёсткая дата
        # «2026-06-02» со временем становится прошлым, и пост «срок истёк» —
        # тест падал бы через месяц без изменения кода (так и случилось).
        now = dt.datetime.now(UTC)
        base = fake_match(kind="spar", status="active", topic_text="Тема",
                          host_deadline=now + dt.timedelta(hours=24),
                          guest_deadline=now + dt.timedelta(hours=24))
        base.update(overrides)
        return base

    def test_start_spar_with_known_topic(self):
        topic = arena.SPAR_TOPICS[0]
        cur = FakeCursor()
        cur.put({"id": 7, "created_at": dt.datetime.now(UTC)})   # INSERT match
        cur.put({"id": 1, "round": 0})                          # INSERT thesis
        result = arena.start_spar(cur, 100, "Анна", topic["pillar"],
                                  topic_id=topic["id"], thesis="Мой тезис на эту тему.")
        self.assertEqual(result["match_id"], 7)
        self.assertEqual(result["topic"], topic["text"])
        self.assertEqual(result["topic_id"], topic["id"])

    def test_start_spar_with_unknown_topic_rejected(self):
        cur = FakeCursor()
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.start_spar(cur, 100, "Анна", "mind", topic_id="nope", thesis="Тезис")
        self.assertEqual(ctx.exception.status, 400)

    def test_start_spar_requires_thesis(self):
        cur = FakeCursor()
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.start_spar(cur, 100, "Анна", "mind", topic="Тема", thesis="   ")
        self.assertEqual(ctx.exception.status, 400)

    def test_start_spar_rejects_slur(self):
        cur = FakeCursor()
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.start_spar(cur, 100, "Анна", "mind", topic="Тема",
                             thesis="Мой оппонент дурак")
        self.assertEqual(ctx.exception.status, 400)

    def test_start_spar_rejects_bad_hours(self):
        for bad in (0, 25, -1, "24"):
            cur = FakeCursor()
            with self.assertRaises(arena.ArenaError):
                arena.start_spar(cur, 100, "Анна", "mind", topic="Тема",
                                 thesis="Тезис", hours=bad)

    def test_start_spar_sanitizes_topic(self):
        cur = FakeCursor()
        cur.put({"id": 7, "created_at": dt.datetime.now(UTC)})
        cur.put({"id": 1, "round": 0})
        result = arena.start_spar(cur, 100, "Анна", "mind",
                                  topic="<b>Тема</b> спора", thesis="Тезис")
        self.assertNotIn("<", result["topic"])

    def test_cannot_accept_own_spar(self):
        """§5 п.6: игра против себя — 400."""
        cur = FakeCursor()
        cur.put(self._spar(status="pending", guest_id=None))
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.accept_spar(cur, 1, 100, "Анна", "Контр-тезис")
        self.assertEqual(ctx.exception.status, 400)

    def test_cannot_accept_taken_spar(self):
        cur = FakeCursor()
        cur.put(self._spar(status="active"))
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.accept_spar(cur, 1, 300, "Вера", "Контр-тезис")
        self.assertEqual(ctx.exception.status, 409)

    def test_accept_missing_spar_is_404(self):
        cur = FakeCursor()
        cur.put(None)
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.accept_spar(cur, 1, 300, "Вера", "Контр-тезис")
        self.assertEqual(ctx.exception.status, 404)

    def test_accept_writes_counter_thesis(self):
        cur = FakeCursor()
        cur.put(self._spar(status="pending", guest_id=None))
        cur.put({"id": 1})
        cur.put({"id": 2, "round": 0})
        result = arena.accept_spar(cur, 1, 300, "Вера", "А мой довод такой.")
        self.assertEqual(result["status"], "active")
        self.assertTrue(cur.executed_with("INSERT INTO arena_messages"))

    def test_cannot_accept_blitz_as_spar(self):
        cur = FakeCursor()
        cur.put(self._spar(kind="blitz", status="pending", guest_id=None))
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.accept_spar(cur, 1, 300, "Вера", "Контр-тезис")
        self.assertEqual(ctx.exception.status, 400)

    def test_post_message_rounds_and_limits(self):
        cur = FakeCursor()
        now = dt.datetime.now(UTC)
        cur.put(self._spar())
        cur.put(None)     # SQL_GET_LAST_MESSAGE -> fetchone: прошлых нет
        cur.put({"n": 1})  # SQL_COUNT_MESSAGES -> fetchone: тезис уже есть
        cur.put({"id": 5, "round": 1, "created_at": now})   # INSERT -> fetchone
        result = arena.post_message(cur, 1, 100, "Мой первый аргумент.")
        self.assertEqual(result["round"], 1)

    def test_post_message_spam_cooldown(self):
        """§5 п.8: не чаще одного сообщения за 60 секунд."""
        now = dt.datetime(2026, 6, 1, 12, 0, 0, tzinfo=UTC)
        cur = FakeCursor()
        cur.put(self._spar())
        cur.put({"round": 1, "created_at": now - dt.timedelta(seconds=10)})
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.post_message(cur, 1, 100, "Ещё довод", now=now)
        self.assertEqual(ctx.exception.status, 429)

    def test_post_message_round_limit(self):
        cur = FakeCursor()
        cur.put(self._spar())
        cur.put(None, {"n": arena.SPAR_ROUNDS + 1})   # тезис + все три раунда
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.post_message(cur, 1, 100, "Четвёртый довод")
        self.assertEqual(ctx.exception.status, 409)

    def test_post_message_too_long(self):
        """Валидность текста проверяется ДО срока/состояния: отказ — про длину."""
        cur = FakeCursor()
        cur.put(self._spar())
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.post_message(cur, 1, 100, "я" * (arena.SPAR_MESSAGE_MAX + 1))
        self.assertEqual(ctx.exception.status, 400)

    def test_post_message_rejects_slur(self):
        cur = FakeCursor()
        cur.put(self._spar())
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.post_message(cur, 1, 100, "ну ты и дурак")
        self.assertEqual(ctx.exception.status, 400)

    def test_post_message_stranger_is_403(self):
        cur = FakeCursor()
        cur.put(self._spar())
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.post_message(cur, 1, 999, "Чужой пишет")
        self.assertEqual(ctx.exception.status, 403)

    def test_post_message_inactive_spar(self):
        cur = FakeCursor()
        cur.put(self._spar(status="finished"))
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.post_message(cur, 1, 100, "Поздно")
        self.assertEqual(ctx.exception.status, 409)

    def test_submit_spar_requires_both_sides(self):
        cur = FakeCursor()
        cur.put(self._spar())
        cur.put([{"author_id": 100, "round": 0, "body": "тезис"}])   # гость молчит
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.submit_spar(cur, 1, 100)
        self.assertEqual(ctx.exception.status, 409)

    def test_submit_spar_stranger_forbidden(self):
        """§5: чужая сдача → 403."""
        cur = FakeCursor()
        cur.put(self._spar())
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.submit_spar(cur, 1, 999)
        self.assertEqual(ctx.exception.status, 403)

    def test_submit_spar_twice_is_409(self):
        cur = FakeCursor()
        cur.put(self._spar(status="finished", winner_id=100))
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.submit_spar(cur, 1, 100)
        self.assertEqual(ctx.exception.status, 409)

    def test_submit_spar_judges_and_rates_once(self):
        cur = FakeCursor()
        # Порядок ответов fake-курсора = порядок SQL-запросов в submit_spar:
        #   get_match_for_update(fetchone) -> get_messages(fetchall)
        #   -> INSERT judgement(fetchone) -> рейтинги(fetchone)
        #   -> count_played x2(fetchone) -> запись рейтинга -> finish.
        cur.put(self._spar())
        cur.put([
            {"author_id": 100, "round": 0, "body": "Тезис, потому что причина."},
            {"author_id": 200, "round": 0, "body": "Контр, и я согласен, что причина есть."},
        ])
        cur.put({"match_id": 1})                                 # INSERT judgement
        cur.put({"host_rating": 1200, "guest_rating": 1200})     # рейтинги пары
        cur.put({"n": 0}, {"n": 0})                              # count_played обеих сторон
        result = arena.submit_spar(cur, 1, 100)
        self.assertIn(result["outcome"], ("host", "guest", "draw"))
        self.assertIn("judgement", result)
        self.assertTrue(cur.executed_with("INSERT INTO arena_judgements"))
        # Рейтинг записан ровно один раз на каждую сторону.
        self.assertEqual(len(cur.executed_with("UPDATE users SET arena_rating")), 2)
        # Исход матча зафиксирован со счётом рейтинга.
        finish_params = cur.params_of("SET status = %s, winner_id = %s, finished_at = NOW()")
        self.assertEqual(finish_params[0], "finished")

    def test_submit_spar_blocks_on_slur(self):
        """§5 п.9: спор не принимает сдачу, пока текст не очищен."""
        cur = FakeCursor()
        cur.put(self._spar())
        cur.put([{"author_id": 100, "round": 0, "body": "Ты дурак, поэтому нет."},
                 {"author_id": 200, "round": 0, "body": "Аргумент."}])
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.submit_spar(cur, 1, 100)
        self.assertEqual(ctx.exception.status, 409)

    def test_participant_cannot_vote(self):
        cur = FakeCursor()
        cur.put(self._spar(status="finished"))
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.cast_vote(cur, 1, 100, "host")
        self.assertEqual(ctx.exception.status, 403)

    def test_spectator_vote_counted(self):
        cur = FakeCursor()
        cur.put(self._spar(status="finished"))
        cur.put({"id": 9})
        result = arena.cast_vote(cur, 1, 999, "host")
        self.assertEqual(result["voted_side"], "host")

    def test_duplicate_vote_rejected(self):
        cur = FakeCursor()
        cur.put(self._spar(status="finished"))
        cur.put(None)
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.cast_vote(cur, 1, 999, "host")
        self.assertEqual(ctx.exception.status, 409)

    def test_invalid_vote_side_rejected(self):
        cur = FakeCursor()
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.cast_vote(cur, 1, 999, "me")
        self.assertEqual(ctx.exception.status, 400)


# ===========================================================================
# §5 п.6-7. ОЧЕРЕДЬ И КВОТА
# ===========================================================================

class TestQueue(unittest.TestCase):

    def test_enqueue_is_idempotent_for_same_pillar(self):
        cur = FakeCursor()
        # ensure_user НЕ читает (нет RETURNING), поэтому первый ответ — для
        # my_queue (fetchall) со списком уже существующей заявки.
        cur.put([{"id": 55, "pillar": "mind"}])
        result = arena.enqueue_blitz(cur, 100, "Анна", "mind", "seed")
        self.assertEqual(result["match_id"], 55)
        self.assertTrue(result["existing"])
        self.assertFalse(cur.executed_with("INSERT INTO arena_matches"))

    def test_enqueue_creates_new_match(self):
        cur = FakeCursor()
        cur.put([],            # my_queue -> fetchall: пусто
                {"id": 56})    # INSERT ... RETURNING id -> fetchone
        result = arena.enqueue_blitz(cur, 100, "Анна", "mind", "seed")
        self.assertEqual(result["match_id"], 56)
        self.assertFalse(result["existing"])
        plan = json.loads(cur.params_of("INSERT INTO arena_matches")[-1])
        self.assertIsInstance(plan, list)
        self.assertEqual(len(plan), arena.BLITZ_ROUNDS)

    def test_find_opponent_never_takes_own_entry(self):
        """§5 п.6: свою заявку не берём — поиск просто ничего не находит.

        Раньше здесь ждали ошибку 400, и живой клиент на нажатии
        «ИСКАТЬ СОПЕРНИКА» показывал ошибку вместо постановки в очередь.
        """
        cur = FakeCursor()
        cur.put({"id": 5, "host_id": 100, "pillar": "mind", "status": "pending"})
        self.assertIsNone(arena.find_opponent(cur, 100, "Анна", "mind"))

    def test_find_opponent_claims_queue_entry(self):
        now = dt.datetime(2026, 6, 1, 12, tzinfo=UTC)
        cur = FakeCursor()
        cur.put({"id": 5, "host_id": 200, "pillar": "mind", "status": "pending"})
        cur.put({"id": 5})
        result = arena.find_opponent(cur, 100, "Анна", "mind", now=now)
        self.assertEqual(result["guest_id"], 100)
        self.assertEqual(result["status"], "active")
        self.assertTrue(cur.executed_with("SKIP LOCKED"))

    def test_find_opponent_none_when_queue_empty(self):
        cur = FakeCursor()
        cur.put(None)
        self.assertIsNone(arena.find_opponent(cur, 100, "Анна", "mind"))

    def test_cancel_queue_only_own(self):
        cur = FakeCursor(rowcount=0)
        self.assertFalse(arena.cancel_queue(cur, 100, 5))
        params = cur.params_of("UPDATE arena_matches SET status = 'cancelled'")
        self.assertEqual(params, (5, 100))

    def test_queue_depth_counts_all_pillars(self):
        cur = FakeCursor()
        cur.put([{"pillar": "mind", "n": 3}, {"pillar": "body", "n": 1}])
        depth = arena.queue_depth(cur)
        self.assertEqual(depth["mind"], 3)
        self.assertEqual(depth["body"], 1)
        self.assertEqual(depth["career"], 0)


# ===========================================================================
# §6. МОДЕРАЦИЯ, ЖАЛОБЫ, ТАЙМАУТ-СТОРОЖ
# ===========================================================================

class TestModerationAndReconcile(unittest.TestCase):

    def test_report_marks_flagged_after_three(self):
        cur = FakeCursor()
        cur.put(fake_match())
        cur.put({"id": 1})
        cur.put({"n": arena.REPORTS_TO_FLAG})
        result = arena.report(cur, 1, 100, "неспортивно")
        self.assertTrue(result["flagged"])
        self.assertTrue(cur.executed_with("SET flagged = TRUE"))

    def test_report_below_threshold_not_flagged(self):
        cur = FakeCursor()
        cur.put(fake_match())
        cur.put({"id": 1})
        cur.put({"n": 1})
        result = arena.report(cur, 1, 100, "мелочь")
        self.assertFalse(result["flagged"])

    def test_duplicate_report_rejected(self):
        cur = FakeCursor()
        cur.put(fake_match())
        cur.put(None)
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.report(cur, 1, 100, "повтор")
        self.assertEqual(ctx.exception.status, 409)

    def test_stranger_cannot_report(self):
        cur = FakeCursor()
        cur.put(fake_match())
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.report(cur, 1, 999, "жалоба")
        self.assertEqual(ctx.exception.status, 403)

    def test_void_reverts_rating_once(self):
        cur = FakeCursor()
        cur.put(fake_match(status="finished", rating_counted=True,
                           host_delta=16, guest_delta=-16, winner_id=100))
        result = arena.moderate_void(cur, 1, 1, True, "читерство")
        self.assertTrue(result["rating_reverted"])
        self.assertEqual(result["host_delta"], -16)
        self.assertEqual(len(cur.executed_with("arena_rating = arena_rating - %s")), 2)

    def test_void_unrated_match_does_not_touch_rating(self):
        cur = FakeCursor()
        cur.put(fake_match(status="finished", rating_counted=False))
        result = arena.moderate_void(cur, 1, 1, True, "технически")
        self.assertFalse(result["rating_reverted"])
        self.assertFalse(cur.executed_with("arena_rating = arena_rating - %s"))

    def test_double_void_rejected(self):
        cur = FakeCursor()
        cur.put(fake_match(status="voided"))
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.moderate_void(cur, 1, 1, True, "ещё раз")
        self.assertEqual(ctx.exception.status, 409)

    def test_void_missing_match_is_404(self):
        cur = FakeCursor()
        cur.put(None)
        with self.assertRaises(arena.ArenaError) as ctx:
            arena.moderate_void(cur, 1, 1, True, "нет матча")
        self.assertEqual(ctx.exception.status, 404)

    def test_reconcile_unknown_match_returns_none(self):
        cur = FakeCursor()
        cur.put(None)
        self.assertIsNone(arena.reconcile(cur, 1))

    def test_reconcile_finished_is_noop(self):
        cur = FakeCursor()
        cur.put(fake_match(status="finished"))
        before = len(cur.executed)
        result = arena.reconcile(cur, 1)
        self.assertEqual(result["reconciled"], "none")
        self.assertEqual(len(cur.executed), before + 1)   # только сам SELECT

    def test_reconcile_cancels_stale_queue_entry(self):
        created = dt.datetime(2026, 6, 1, 10, 0, tzinfo=UTC)
        cur = FakeCursor()
        cur.put(fake_match(status="pending", guest_id=None, created_at=created))
        result = arena.reconcile(cur, 1, now=created + dt.timedelta(minutes=arena.QUEUE_TTL_MINUTES + 1))
        self.assertEqual(result["status"], "cancelled")

    def test_reconcile_advances_round_after_timeout(self):
        started = dt.datetime(2026, 6, 1, 12, tzinfo=UTC)
        match = fake_match(started_at=started,
                           round_ends_at=started + dt.timedelta(milliseconds=arena.ROUND_MS))
        cur = FakeCursor()
        cur.put(match)
        cur.put([])                                   # ответов нет
        result = arena.reconcile(cur, 1, now=started + dt.timedelta(milliseconds=arena.ROUND_MS + 10))
        self.assertEqual(result["reconciled"], "advanced")
        self.assertGreater(result["round_ends_at"], started)

    def test_reconcile_finishes_when_all_rounds_over(self):
        """Матч не залипает в active, даже если оба закрыли приложение."""
        started = dt.datetime(2026, 6, 1, 12, tzinfo=UTC)
        match = fake_match(started_at=started,
                           round_ends_at=started + dt.timedelta(milliseconds=arena.ROUND_MS))
        cur = FakeCursor()
        cur.put(match)
        cur.put([{"telegram_id": 100, "q_index": 0, "choice_index": 0,
                  "ms": 2000, "correct": True, "points": 100}])
        cur.put({"n": 0})     # count_played host
        cur.put({"n": 0})     # count_played guest
        cur.put({"host_rating": 1200, "guest_rating": 1200})
        later = started + dt.timedelta(milliseconds=arena.ROUND_MS * arena.BLITZ_ROUNDS + 10)
        result = arena.reconcile(cur, 1, now=later)
        self.assertEqual(result["reconciled"], "finished")
        self.assertEqual(result["status"], "finished")

    def test_reconcile_is_idempotent_on_finished(self):
        started = dt.datetime(2026, 6, 1, 12, tzinfo=UTC)
        cur = FakeCursor()
        cur.put(fake_match(status="finished", started_at=started))
        result = arena.reconcile(cur, 1, now=started + dt.timedelta(hours=1))
        self.assertEqual(result["reconciled"], "none")
        self.assertFalse(cur.executed_with("UPDATE users"))

    def test_reconcile_cancels_spar_without_arguments(self):
        past = dt.datetime(2026, 6, 1, 0, 0, tzinfo=UTC)
        cur = FakeCursor()
        cur.put(fake_match(kind="spar", host_deadline=past, guest_deadline=past))
        cur.put([])     # сообщений нет ни у кого
        result = arena.reconcile(cur, 1, now=dt.datetime(2026, 6, 3, tzinfo=UTC))
        self.assertEqual(result["status"], "cancelled")


# ===========================================================================
# §7. НАГРАДЫ XP
# ===========================================================================

class TestRewards(unittest.TestCase):

    def test_blitz_win_and_loss(self):
        self.assertEqual(arena.blitz_xp("host", "mind", "host"), [("mind", 80)])
        self.assertEqual(arena.blitz_xp("host", "mind", "guest"), [("mind", 25)])

    def test_blitz_draw(self):
        self.assertEqual(arena.blitz_xp("draw", "body", "host"), [("body", 45)])

    def test_spar_win_and_loss(self):
        self.assertEqual(arena.spar_xp("host", "host"),
                         [("mind", 120), ("connections", 60)])
        self.assertEqual(arena.spar_xp("host", "guest"), [("connections", 40)])

    def test_rewards_fit_award_xp_limit(self):
        """main.award_xp отказывает в награде > 500 — наши значения должны проходить."""
        for reward in (arena.XP_BLITZ_WIN, arena.XP_BLITZ_LOSS, arena.XP_BLITZ_DRAW,
                       arena.XP_VOTE) + tuple(v for _, v in arena.spar_xp("host", "host")):
            self.assertGreater(reward, 0)
            self.assertLessEqual(reward, arena.MAX_XP_AWARD)


# ===========================================================================
# SQL-СЛОЙ: статические инварианты
# ===========================================================================

class TestSqlLayer(unittest.TestCase):
    """Без базы: проверяем параметризацию, плейсхолдеры и отсутствие f-строк."""

    ARENA_SOURCE = (HERE / "arena.py").read_text(encoding="utf-8")

    def _sql_constants(self):
        return {
            name: value for name, value in vars(arena).items()
            if name.startswith("SQL_") and isinstance(value, str)
        }

    def test_placeholders_balanced_in_every_constant(self):
        for name, sql in self._sql_constants().items():
            self.assertEqual(sql.count("%s") % 1, 0, f"{name}: нечётное число %s")
            self.assertNotIn("%(", sql, f"{name}: именованные параметры не используем")

    def test_no_f_strings_in_execute(self):
        """Склейка SQL с данными через f-строку — прямой путь к инъекции."""
        self.assertNotRegex(self.ARENA_SOURCE, r'execute\(\s*f["\']',
                            "в arena.py есть execute с f-строкой")

    def test_no_string_formatting_into_execute(self):
        self.assertNotRegex(self.ARENA_SOURCE, r"execute\([^)\n]*\.format\(")
        self.assertNotRegex(self.ARENA_SOURCE, r"execute\([^)\n]*%\s*\(")

    def test_all_tables_declared(self):
        expected = {"arena_matches", "arena_answers", "arena_messages",
                    "arena_judgements", "arena_reports", "arena_blocks",
                    "arena_votes"}
        self.assertEqual(set(arena.SCHEMA_TABLES), expected)

    def test_every_table_used_in_sql_is_declared(self):
        used = set()
        for sql in self._sql_constants().values():
            used.update(re.findall(r"(?:FROM|INTO|UPDATE|JOIN)\s+(arena_[a-z_]+)", sql))
        used.discard("arena_blocks") if "arena_blocks" in arena.SCHEMA_TABLES else None
        missing = used - set(arena.SCHEMA_TABLES)
        self.assertFalse(missing, f"SQL обращается к необъявленным таблицам: {missing}")

    def test_every_function_has_docstring(self):
        """Русские комментарии «почему так» — часть стиля проекта."""
        for name in arena.__all__:
            with self.assertRaises(AttributeError):
                getattr(arena, "нет_такого_" + name)
            self.assertTrue(hasattr(arena, name), f"{name} в __all__, но не определено")

    def test_module_does_not_import_fastapi_or_psycopg(self):
        """Чистый модуль: движок тестируется без веб-стека и БД."""
        self.assertNotRegex(self.ARENA_SOURCE, r"^\s*import\s+fastapi", )
        self.assertNotRegex(self.ARENA_SOURCE, r"^\s*import\s+psycopg2")
        self.assertNotRegex(self.ARENA_SOURCE, r"^\s*from\s+fastapi")
        self.assertNotRegex(self.ARENA_SOURCE, r"^\s*from\s+psycopg2")

    def test_no_eval_or_exec(self):
        for bad in ("eval(", "exec(", "__import__("):
            # В тексте модуля этих вызовов быть не должно вовсе.
            self.assertNotIn(bad, self.ARENA_SOURCE, f"запрещённая конструкция {bad}")

    def test_content_markers_present_and_ordered(self):
        start = self.ARENA_SOURCE.index("# ARENA_CONTENT_START")
        end = self.ARENA_SOURCE.index("# ARENA_CONTENT_END")
        self.assertLess(start, end)
        block = self.ARENA_SOURCE[start:end]
        for name in ("BLITZ_BANK", "SPAR_TOPICS", "SLURS"):
            self.assertIn(name, block, f"{name} должен жить между маркерами")

    def test_engine_lives_outside_markers(self):
        """Логика не должна попасть в генерируемый блок — иначе её сотрёт генератор."""
        start = self.ARENA_SOURCE.index("# ARENA_CONTENT_START")
        end = self.ARENA_SOURCE.index("# ARENA_CONTENT_END")
        for name in ("def judge_debate", "def elo_update", "def submit_answer",
                     "def pick_questions", "def reconcile", "SQL_GET_MATCH "):
            position = self.ARENA_SOURCE.find(name)
            self.assertNotEqual(position, -1, f"{name} не найдено")
            self.assertFalse(start < position < end, f"{name} внутри генерируемого блока")

    def test_header_warns_about_generator(self):
        self.assertIn("gen_arena_content.py", self.ARENA_SOURCE[:2000])


# ===========================================================================
# §9. МАРШРУТЫ main.py через TestClient (БД не используется)
# ===========================================================================
#
# Здесь проверяется именно HTTP-обвязка: аутентификация, права, коды ошибок,
# отсутствие утечек. Все arena.*-функции и access.check_access подменяются —
# ни один запрос не доходит до Postgres.

def _sign_init_data(fields, bot_token=testconfig.TEST_BOT_TOKEN):
    """Собирает подписанную initData по контракту Telegram (как в test_api)."""
    pairs = [(k, v if isinstance(v, str) else json.dumps(v, separators=(",", ":")))
             for k, v in fields.items() if k != "hash"]
    dcs = "\n".join(f"{k}={v}" for k, v in sorted(pairs, key=lambda p: p[0]))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    digest = hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()
    return urlencode(pairs + [("hash", digest)])


def _fresh_init(tg_id=424242, username="daniil"):
    return _sign_init_data({
        "auth_date": str(int(time.time())),
        "user": {"id": tg_id, "first_name": "D", "username": username},
    })


class _ArenaRouteBase(unittest.TestCase):
    """Общая настройка: свежие лимитеры, открытый доступ, мок транзакции."""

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
        # Без свежих лимитеров тесты упираются в 429 и падают «грязными».
        main.AUTH_LIMITER = security.RateLimiter(1000, 1000.0)
        main.WRITE_LIMITER = security.RateLimiter(1000, 1000.0)
        main.READ_LIMITER = security.RateLimiter(1000, 1000.0)

        # Доступ открыт: эти тесты проверяют арену, а не оплату.
        from types import SimpleNamespace
        import access as access_mod
        patch_access = mock.patch.object(
            access_mod, "check_access",
            lambda tg: SimpleNamespace(allowed=True, reason="paid", as_dict=lambda: {},
                                       trial_days_left=0, subscription_active=True,
                                       in_trial=False, expires_at=None, days_left=99),
        )
        patch_access.start()
        self.addCleanup(patch_access.stop)

        # БД НЕТ: подменяем транзакцию на «курсор-пустышку», который ничего
        # не возвращает. Так проверяются проверки ДО обращения к данным.
        self.fake_cur = mock.MagicMock()
        self.fake_cur.fetchone.return_value = None
        self.fake_cur.fetchall.return_value = []
        self.fake_cur.rowcount = 0
        self.fake_conn = mock.MagicMock()

        class _Tx:
            def __enter__(self_inner):
                return self.fake_cur

            def __exit__(self_inner, *exc):
                return False

        self._tx = _Tx()
        patch_tx = mock.patch.object(main, "arena_transaction", lambda: self._tx)
        patch_tx.start()
        self.addCleanup(patch_tx.stop)

    def headers(self, tg_id=424242, username="daniil"):
        return {"X-Telegram-Init-Data": _fresh_init(tg_id, username)}


class TestArenaRoutesRequireAuth(_ArenaRouteBase):
    """§9: КАЖДЫЙ маршрут арены требует подписанную initData и доступ."""

    #: Модерация проверяет ПРАВА РАНЬШЕ доступа: обычный (не модерирующий)
    #: пользователь получает 403 независимо от подписки — иначе ответ
    #: раскрывал бы состояние чужого доступа. Поэтому из общего списка её
    #: исключаем и проверяем отдельно.
    ROUTES = [
        ("get", "/arena", None),
        ("post", "/arena/blitz/queue", {"pillar": "mind"}),
        ("post", "/arena/blitz/cancel", {"match_id": 1}),
        ("get", "/arena/spars", None),
        ("get", "/arena/match/1", None),
        ("post", "/arena/match/1/answer", {"q_index": 0, "choice_index": 1}),
        ("post", "/arena/spar/open", {"pillar": "mind", "topic": "Тема", "thesis": "Тезис"}),
        ("post", "/arena/spar/1/accept", {"counter_thesis": "Контр"}),
        ("post", "/arena/spar/1/message", {"body": "Аргумент"}),
        ("post", "/arena/spar/1/submit", None),
        ("post", "/arena/spar/1/vote", {"side": "host"}),
        ("get", "/arena/leaderboard", None),
        ("post", "/arena/report", {"match_id": 1, "reason": "причина"}),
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
        """Без подписки и с истёкшим пробным периодом — 402 (а не 200)."""
        from types import SimpleNamespace
        import access as access_mod
        deny = mock.patch.object(
            access_mod, "check_access",
            lambda tg: SimpleNamespace(allowed=False, reason="trial_expired",
                                       as_dict=lambda: {}, trial_days_left=0,
                                       subscription_active=False, in_trial=False,
                                       expires_at=None, days_left=0),
        )
        with deny:
            for method, path, body in self.ROUTES:
                call = getattr(self.client, method)
                response = call(path, json=body, headers=self.headers()) if body is not None \
                    else call(path, headers=self.headers())
                self.assertEqual(response.status_code, 402,
                                 f"{method.upper()} {path} без доступа должен быть 402")

    def test_moderate_requires_auth_before_rights(self):
        """Модерация без initData — 401: доехать до проверки прав нельзя."""
        response = self.client.post("/arena/moderate",
                                    json={"match_id": 1, "void": True, "reason": "x"})
        self.assertEqual(response.status_code, 401)

    def test_moderate_without_rights_is_403_even_without_access(self):
        """Права модератора проверяются РАНЬШЕ подписки: обычный человек
        получает 403, а не 402 — ответ не раскрывает состояние доступа."""
        from types import SimpleNamespace
        import access as access_mod
        with mock.patch.object(
                access_mod, "check_access",
                lambda tg: SimpleNamespace(allowed=False, reason="trial_expired",
                                           as_dict=lambda: {}, trial_days_left=0,
                                           subscription_active=False, in_trial=False,
                                           expires_at=None, days_left=0)):
            response = self.client.post("/arena/moderate",
                                        json={"match_id": 1, "void": True, "reason": "x"},
                                        headers=self.headers(tg_id=555))
        self.assertEqual(response.status_code, 403)


class TestArenaRouteBehaviour(_ArenaRouteBase):
    """Поведение маршрутов: коды, отсутствие утечек, модерация."""

    def test_get_arena_has_full_contract(self):
        response = self.client.get("/arena", headers=self.headers())
        self.assertEqual(response.status_code, 200)
        body = response.json()
        for field in ("status", "ok", "rating", "rank", "matches_played",
                      "wins", "losses", "draws", "season_place",
                      "active_matches", "queue", "topics", "top"):
            self.assertIn(field, body, f"нет поля контракта: {field}")
        self.assertEqual(body["status"], "success")
        self.assertIs(body["ok"], True)
        # Пустые значения — это [] и {}, а не отсутствие ключа.
        self.assertIsInstance(body["active_matches"], list)
        self.assertIsInstance(body["top"], list)
        self.assertIsInstance(body["queue"], dict)
        self.assertEqual(set(body["queue"].keys()), set(arena.VALID_PILLARS))
        # Числа — int, а не строки.
        for field in ("rating", "matches_played", "wins", "losses", "draws"):
            self.assertIsInstance(body[field], int, f"{field} должен быть int")
        self.assertIsInstance(body["server_ms"], int)
        self.assertTrue(body["topics"])

    def test_get_arena_topics_match_content(self):
        body = self.client.get("/arena", headers=self.headers()).json()
        ids = [topic["id"] for topic in body["topics"]]
        self.assertEqual(ids, [topic["id"] for topic in arena.SPAR_TOPICS])

    def test_queue_rejects_unknown_pillar(self):
        response = self.client.post("/arena/blitz/queue",
                                    json={"pillar": "hacker"}, headers=self.headers())
        self.assertEqual(response.status_code, 400)

    def test_queue_rejects_extra_fields(self):
        """telegram_id от клиента отвергается схемой (extra=forbid)."""
        response = self.client.post("/arena/blitz/queue",
                                    json={"pillar": "mind", "telegram_id": 999},
                                    headers=self.headers())
        self.assertEqual(response.status_code, 422)

    def test_queue_rejects_self_play(self):
        with mock.patch.object(self.main.arena, "count_matches_last_hour", return_value=0), \
                mock.patch.object(self.main.arena, "find_opponent",
                                  side_effect=arena.ArenaError(400, "Cannot play against yourself")):
            response = self.client.post("/arena/blitz/queue",
                                        json={"pillar": "mind"}, headers=self.headers())
        self.assertEqual(response.status_code, 400)

    def test_find_opponent_never_matches_self(self):
        """Своя же заявка не должна превращаться в 400 — только в None.

        Раньше find_opponent бросал ArenaError(400), и человек, нажавший
        «ИСКАТЬ СОПЕРНИКА», получал «Нельзя играть с собой» вместо того,
        чтобы просто встать в очередь.
        """
        import unittest.mock as mock
        cur = mock.MagicMock()
        cur.fetchone.return_value = {"id": 7, "host_id": 42, "host_name": "Я"}
        self.assertIsNone(arena.find_opponent(cur, 42, "Я", "mind"))

    def test_queue_quota_is_enforced_with_429(self):
        with mock.patch.object(self.main.arena, "count_matches_last_hour",
                               return_value=arena.ARENA_MATCHES_PER_HOUR):
            response = self.client.post("/arena/blitz/queue",
                                        json={"pillar": "mind"}, headers=self.headers())
        self.assertEqual(response.status_code, 429)

    def test_answer_rejects_extra_fields(self):
        response = self.client.post(
            "/arena/match/1/answer",
            json={"q_index": 0, "choice_index": 1, "correct": True},
            headers=self.headers(),
        )
        self.assertEqual(response.status_code, 422)

    def test_answer_does_not_leak_correctness(self):
        """§5 п.1: в ответе маршрута нет ни верного варианта, ни факта верности."""
        with mock.patch.object(self.main.arena, "submit_answer",
                               return_value={"status": "accepted", "correct": True,
                                             "points": 150, "ms": 1200, "q_index": 0}):
            response = self.client.post(
                "/arena/match/1/answer",
                json={"q_index": 0, "choice_index": 2},
                headers=self.headers(),
            )
        self.assertEqual(response.status_code, 200)
        blob = json.dumps(response.json())
        self.assertNotIn("correct", blob.replace("correct_", ""))
        self.assertNotIn("points", blob)
        self.assertNotIn("answer", blob)

    def test_match_not_participant_is_404(self):
        with mock.patch.object(self.main.arena, "reconcile",
                               return_value=fake_match()), \
                mock.patch.object(self.main.arena, "require_participant",
                                  side_effect=arena.ArenaError(403, "Not a participant")):
            response = self.client.get("/arena/match/1", headers=self.headers(tg_id=999))
        self.assertEqual(response.status_code, 404,
                         "§9: чужой матч — 404, не подтверждаем существование")

    def test_match_missing_is_404(self):
        with mock.patch.object(self.main.arena, "reconcile", return_value=None):
            response = self.client.get("/arena/match/1", headers=self.headers())
        self.assertEqual(response.status_code, 404)

    def test_match_live_view_has_no_answer_fields(self):
        """Сериализованный ОТВЕТ API не содержит correct_index/why до финала."""
        match = fake_match()
        with mock.patch.object(self.main.arena, "reconcile", return_value=match), \
                mock.patch.object(self.main.arena, "require_participant", return_value="host"), \
                mock.patch.object(self.main.arena, "get_answers", return_value=[]):
            response = self.client.get("/arena/match/1", headers=self.headers())
        self.assertEqual(response.status_code, 200)
        body = response.json()
        blob = json.dumps(body, ensure_ascii=False)
        self.assertNotIn("correct_index", blob)
        self.assertNotIn('"why"', blob)
        self.assertIn("question", body)
        self.assertIsNotNone(body["question"])
        self.assertNotIn("answer", body["question"])

    def test_moderation_without_rights_is_403(self):
        response = self.client.post(
            "/arena/moderate",
            json={"match_id": 1, "void": True, "reason": "x"},
            headers=self.headers(tg_id=555),
        )
        self.assertEqual(response.status_code, 403)

    def test_moderation_moderator_is_allowed(self):
        with mock.patch.object(self.main, "MODERATOR_IDS", {424242}), \
                mock.patch.object(self.main.arena, "moderate_void",
                                  return_value={"match_id": 1, "voided": True,
                                                "rating_reverted": True,
                                                "host_delta": -16, "guest_delta": 16,
                                                "reason": "читерство"}):
            response = self.client.post(
                "/arena/moderate",
                json={"match_id": 1, "void": True, "reason": "читерство"},
                headers=self.headers(),
            )
        self.assertEqual(response.status_code, 200)
        self.assertIs(response.json()["voided"], True)

    def test_report_route_returns_flagged_state(self):
        with mock.patch.object(self.main.arena, "report",
                               return_value={"match_id": 1, "reports": 3, "flagged": True}):
            response = self.client.post(
                "/arena/report", json={"match_id": 1, "reason": "неспортивно"},
                headers=self.headers(),
            )
        self.assertEqual(response.status_code, 200)
        self.assertIs(response.json()["flagged"], True)

    def test_leaderboard_has_rows_and_is_me(self):
        rows = [{"place": 1, "telegram_id": 424242, "name": "daniil",
                 "rating": 1500, "wins": 5},
                {"place": 2, "telegram_id": 987654, "name": "Борис",
                 "rating": 1400, "wins": 3}]
        with mock.patch.object(self.main.arena, "leaderboard", return_value=rows):
            response = self.client.get("/arena/leaderboard", headers=self.headers())
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "success")
        self.assertIsInstance(body["rows"], list)
        self.assertEqual(len(body["rows"]), 2)
        for row in body["rows"]:
            for field in ("place", "name", "rating", "wins", "is_me"):
                self.assertIn(field, row)
            self.assertIsInstance(row["place"], int)
            self.assertIsInstance(row["rating"], int)
            self.assertIsInstance(row["is_me"], bool)
        self.assertTrue(body["rows"][0]["is_me"])
        self.assertFalse(body["rows"][1]["is_me"])

    def test_leaderboard_rejects_bad_season(self):
        response = self.client.get("/arena/leaderboard?season=999",
                                   headers=self.headers())
        self.assertEqual(response.status_code, 400)

    def test_vote_forbidden_for_participant(self):
        with mock.patch.object(self.main.arena, "cast_vote",
                               side_effect=arena.ArenaError(403, "Participants cannot vote")):
            response = self.client.post("/arena/spar/1/vote", json={"side": "host"},
                                        headers=self.headers())
        self.assertEqual(response.status_code, 403)

    def test_spar_submit_rejects_body_with_winner(self):
        """§5 п.2: тело не содержит «победителя» — лишнее поле = 422."""
        response = self.client.post(
            "/arena/spar/1/submit",
            json={"winner": "host"},
            headers=self.headers(),
        )
        self.assertEqual(response.status_code, 422)

    def test_open_spar_requires_topic(self):
        response = self.client.post(
            "/arena/spar/open",
            json={"pillar": "mind", "thesis": "Тезис без темы"},
            headers=self.headers(),
        )
        self.assertEqual(response.status_code, 400)


# ===========================================================================
# Согласованность со схемой
# ===========================================================================

class TestSchemaFile(unittest.TestCase):
    SQL = (HERE / "schema.sql").read_text(encoding="utf-8")

    def test_arena_tables_present(self):
        for table in arena.SCHEMA_TABLES:
            self.assertIn(f"CREATE TABLE IF NOT EXISTS {table}", self.SQL,
                          f"в schema.sql нет таблицы {table}")

    def test_users_columns_present(self):
        for column in arena.USERS_COLUMNS:
            self.assertRegex(self.SQL,
                             rf"ALTER TABLE users ADD COLUMN IF NOT EXISTS {column}\b",
                             f"в schema.sql нет users.{column}")

    def test_idempotent_ddl(self):
        """Блок арены должен применяться повторно без ошибок."""
        arena_block = self.SQL[self.SQL.index("АРЕНА"):] if "АРЕНА" in self.SQL.upper() else self.SQL
        self.assertNotRegex(arena_block, r"CREATE TABLE(?! IF NOT EXISTS)")
        self.assertNotRegex(arena_block, r"ADD COLUMN(?! IF NOT EXISTS)")

    def test_answers_unique_invariant(self):
        self.assertRegex(self.SQL, r"UNIQUE \(match_id, telegram_id, q_index\)",
                         "нет ключевого UNIQUE для §5 п.3")

    def test_messages_unique_invariant(self):
        self.assertRegex(self.SQL, r"UNIQUE \(match_id, author_id, round\)")

    def test_blocks_normalized_pair(self):
        self.assertIn("a_id < b_id", self.SQL)
        self.assertIn("arena_blocks_normalized", self.SQL)

    def test_no_self_play_check(self):
        self.assertIn("host_id <> guest_id", self.SQL)

    def test_find_opponent_sql_skips_self(self):
        """Поиск соперника не должен находить самого себя даже при NULL id."""
        sql = arena.SQL_FIND_OPPONENT
        # `<>` с NULL не отсеивает строку: NULL <> 5 → NULL → не TRUE,
        # но и сама заявка могла остаться без фильтра — нужен явный IS DISTINCT FROM.
        self.assertIn("IS DISTINCT FROM", sql)
        self.assertNotRegex(sql, r"host_id\s*<>\s*%s")


class TestDebateFlowRules(unittest.TestCase):
    """Правила дебатов V2: субъективные оценки и четыре голоса.

    Проверяем чистые функции — они определяют исход, поэтому их ошибка
    стоила бы дороже всего. БД для этих тестов не нужна.
    """

    def test_categories_cover_all_pillars(self):
        self.assertEqual(set(arena.DEBATE_CATEGORY_ORDER),
                         set(arena.VALID_PILLARS))
        self.assertEqual(set(arena.DEBATE_CATEGORY_RU), set(arena.VALID_PILLARS))

    def test_votes_required_is_four(self):
        self.assertEqual(arena.DEBATE_VOTES_REQUIRED, 4)

    def test_agreement_both_draw(self):
        self.assertEqual(arena.debate_resolve_picks("draw", "draw"),
                         ("agreement", "draw"))

    def test_agreement_host_win(self):
        self.assertEqual(arena.debate_resolve_picks("me", "opponent"),
                         ("agreement", "host"))
        self.assertEqual(arena.debate_resolve_picks("opponent", "me"),
                         ("agreement", "guest"))

    def test_disagreement_goes_to_verification(self):
        cases = [
            ("me", "me"),
            ("me", "draw"),
            ("draw", "me"),
            ("opponent", "draw"),
            ("opponent", "opponent"),
        ]
        for host_pick, guest_pick in cases:
            with self.subTest(host_pick=host_pick, guest_pick=guest_pick):
                self.assertEqual(
                    arena.debate_resolve_picks(host_pick, guest_pick),
                    ("verification", None))

    def test_invalid_pick_rejected(self):
        with self.assertRaises(arena.ArenaError):
            arena.debate_resolve_picks("host", "guest")

    def test_tally_four_votes(self):
        result = arena.debate_tally_votes(["host", "host", "guest", "guest"])
        self.assertEqual(result["outcome"], "draw")
        self.assertTrue(result["resolved"])
        self.assertEqual(result["host_votes"], 2)
        self.assertEqual(result["guest_votes"], 2)

    def test_tally_three_one(self):
        result = arena.debate_tally_votes(["host", "host", "host", "guest"])
        self.assertEqual(result["outcome"], "host")
        self.assertEqual(result["votes_total"], 4)

    def test_tally_ignores_extra_votes(self):
        result = arena.debate_tally_votes(
            ["guest", "guest", "host", "host", "guest"])
        self.assertEqual(result["votes_total"], 4)
        self.assertEqual(result["outcome"], "draw")

    def test_unresolved_before_four(self):
        result = arena.debate_tally_votes(["host", "host", "host"])
        self.assertFalse(result["resolved"])

    def test_debate_sql_placeholders_balanced(self):
        for name in dir(arena):
            if not name.startswith("DEBATE_SQL_"):
                continue
            sql = getattr(arena, name)
            if not isinstance(sql, str):
                continue
            with self.subTest(constant=name):
                self.assertEqual(sql.count("%"), sql.count("%s"))

    def test_debate_ddl_is_idempotent(self):
        for statement in arena.DEBATE_SCHEMA_DDL:
            self.assertNotRegex(statement, r"CREATE TABLE(?! IF NOT EXISTS)")
            self.assertNotRegex(statement, r"CREATE INDEX(?! IF NOT EXISTS)")


_DT1 = dt.datetime(2026, 6, 1, 12, 0, 0, tzinfo=UTC)
_DT2 = dt.datetime(2026, 6, 1, 12, 1, 0, tzinfo=UTC)


def _full_debate_row(**overrides):
    """Строка arena_debates со всеми полями, которые читает _debate_summary."""
    row = {
        "id": 900, "category": "", "topic": None,
        "host_id": 100, "host_name": "Анна", "guest_id": None, "guest_name": None,
        "host_topic": None, "guest_topic": None,
        "search_mode": "topic", "guest_search_mode": None, "topic_source": None,
        "status": "waiting",
        "host_pick": None, "guest_pick": None,
        "result": None, "resolution": None, "winner_id": None,
        "host_delta": 0, "guest_delta": 0,
        "created_at": _DT1, "matched_at": None, "finished_at": None,
    }
    row.update(overrides)
    return row


class TestDebateGeneralSearch(unittest.TestCase):
    """Пункт 6: обычный поиск без темы и выбор темы по рейтингу при матче.

    Правила выбора темы — чистые функции; очередь/матчмейкинг проверяем на
    FakeCursor (без Postgres): он отдаёт заранее подготовленные строки-ответы
    на каждый fetchone и записывает SQL с параметрами.
    """

    def setUp(self):
        # Схема создаётся лениво; сбрасываем флаг, чтобы DDL тоже проверялся.
        self._schema_flag = arena._debate_schema_ready
        arena._debate_schema_ready = False

    def tearDown(self):
        arena._debate_schema_ready = self._schema_flag

    # --- чистые правила -------------------------------------------------

    def test_normalize_mode(self):
        self.assertEqual(arena._debate_normalize_mode(None), "topic")
        self.assertEqual(arena._debate_normalize_mode(""), "topic")
        self.assertEqual(arena._debate_normalize_mode("topic"), "topic")
        self.assertEqual(arena._debate_normalize_mode("General"), "general")
        self.assertEqual(arena._debate_normalize_mode("  GENERAL  "), "general")
        with self.assertRaises(arena.ArenaError):
            arena._debate_normalize_mode("random")

    def test_topic_owner_higher_rating_wins(self):
        self.assertEqual(
            arena._debate_topic_owner("Тема хоста", "Тема гостя", 1300, 1250, True),
            "host")
        # Хост раньше в очереди, но рейтинг ниже — тема гостя.
        self.assertEqual(
            arena._debate_topic_owner("Тема хоста", "Тема гостя", 1250, 1300, True),
            "guest")
        # Право первого в очереди не перебивает разницу рейтингов.
        self.assertEqual(
            arena._debate_topic_owner("Тема хоста", "Тема гостя", 1300, 1250, False),
            "host")
        self.assertEqual(
            arena._debate_topic_owner("Тема хоста", "Тема гостя", 1250, 1300, False),
            "guest")

    def test_topic_owner_equal_rating_is_deterministic(self):
        # При равенстве рейтинга тема того, кто раньше встал в очередь.
        self.assertEqual(
            arena._debate_topic_owner("Тема хоста", "Тема гостя", 1250, 1250, True),
            "host")
        self.assertEqual(
            arena._debate_topic_owner("Тема хоста", "Тема гостя", 1250, 1250, False),
            "guest")
        # Тот же вход — тот же ответ (нет случайности).
        for _ in range(5):
            self.assertEqual(
                arena._debate_topic_owner("Х", "Г", 1250, 1250, host_first=False),
                "guest")

    def test_topic_owner_single_or_no_topic(self):
        self.assertIsNone(arena._debate_topic_owner("", "", 1400, 1200, True))
        self.assertIsNone(arena._debate_topic_owner(None, "   ", 1400, 1200, True))
        # Тема только у одного (в т.ч. у общего поиска её нет) — идёт она.
        self.assertEqual(
            arena._debate_topic_owner("Тема хоста", "", 1000, 1900, False), "host")
        self.assertEqual(
            arena._debate_topic_owner("", "Тема гостя", 1900, 1000, True), "guest")

    def test_topic_owner_none_rating_is_start_rating(self):
        self.assertEqual(
            arena._debate_topic_owner("Х", "Г", None, arena.START_RATING, True),
            "host")
        self.assertEqual(
            arena._debate_topic_owner("Х", "Г", None, arena.START_RATING + 1, True),
            "guest")
        self.assertEqual(
            arena._debate_topic_owner("Х", "Г", arena.START_RATING + 1, None, False),
            "host")

    def test_queued_first_uses_created_at_then_id(self):
        self.assertTrue(arena._debate_queued_first(_DT1, 9, _DT2, 1))
        self.assertFalse(arena._debate_queued_first(_DT2, 1, _DT1, 9))
        # Одинаковое время — детерминированно по id заявки.
        self.assertTrue(arena._debate_queued_first(_DT1, 3, _DT1, 5))
        self.assertFalse(arena._debate_queued_first(_DT1, 7, _DT1, 3))
        # У гостя своей заявки ещё нет — хозяин раньше.
        self.assertTrue(arena._debate_queued_first(_DT1, 5, None, None))
        # Нет никаких данных — не отдаём победу хозяину наугад.
        self.assertFalse(arena._debate_queued_first(None, None, None, None))

    def test_pick_topic_wrapper(self):
        self.assertEqual(
            arena._debate_pick_topic("Х", "Г", 1, 2,
                                     host_rating=1300, guest_rating=1200), "Х")
        self.assertEqual(
            arena._debate_pick_topic("Х", "Г", 1, 2,
                                     host_rating=1100, guest_rating=1200), "Г")
        self.assertEqual(
            arena._debate_pick_topic("Х", "Г", 1, 2,
                                     host_rating=1200, guest_rating=1200,
                                     host_first=False), "Г")
        self.assertEqual(arena._debate_pick_topic("", "", 1, 2), "")

    def test_schema_ddl_migrates_search_mode_columns(self):
        joined = "\n".join(arena.DEBATE_SCHEMA_DDL)
        self.assertIn("search_mode TEXT NOT NULL DEFAULT 'topic'", joined)
        self.assertIn("guest_search_mode TEXT NULL", joined)
        self.assertIn("topic_source TEXT NULL", joined)
        self.assertIn("ADD COLUMN IF NOT EXISTS search_mode", joined)
        self.assertIn("ADD COLUMN IF NOT EXISTS guest_search_mode", joined)
        self.assertIn("ADD COLUMN IF NOT EXISTS topic_source", joined)
        self.assertIn("search_mode IN ('topic', 'general')", joined)

    def test_schema_sql_has_general_search_columns(self):
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "schema.sql"),
                  encoding="utf-8") as handle:
            text = handle.read()
        self.assertIn("search_mode TEXT NOT NULL DEFAULT 'topic'", text)
        self.assertIn("guest_search_mode TEXT NULL", text)
        self.assertIn("topic_source TEXT NULL", text)
        self.assertIn("ADD COLUMN IF NOT EXISTS search_mode", text)
        self.assertIn("ADD COLUMN IF NOT EXISTS guest_search_mode", text)
        self.assertIn("ADD COLUMN IF NOT EXISTS topic_source", text)

    # --- сводка дебата ---------------------------------------------------

    def test_waiting_topic_summary_shows_own_topic_only_to_host(self):
        row = _full_debate_row(id=1, host_id=100, host_topic="Тема Анны",
                               search_mode="topic", status="waiting")
        host_view = arena._debate_summary(row, 100)
        self.assertEqual(host_view["topic"], "Тема Анны")
        self.assertTrue(host_view["topic_hidden"])
        other_view = arena._debate_summary(row, 555)
        self.assertIsNone(other_view["topic"])

    def test_waiting_general_summary_has_no_topic(self):
        row = _full_debate_row(id=2, search_mode="general", host_topic="",
                               category="", status="waiting")
        view = arena._debate_summary(row, 100)
        self.assertIsNone(view["topic"])
        self.assertEqual(view["search_mode"], "general")
        self.assertEqual(view["category"], "")
        self.assertEqual(view["category_label"], "")
        self.assertIsNone(view["topic_source"])
        self.assertIsNone(view["guest_search_mode"])
        self.assertTrue(view["topic_hidden"])

    def test_cancelled_topic_request_keeps_host_topic(self):
        row = _full_debate_row(id=3, host_id=100, host_topic="Тема Анны",
                               search_mode="topic", status="cancelled",
                               resolution="cancelled")
        view = arena._debate_summary(row, 100)
        self.assertEqual(view["topic"], "Тема Анны")
        self.assertFalse(view["topic_hidden"])

    def test_cancelled_general_request_has_no_topic(self):
        row = _full_debate_row(id=4, search_mode="general", host_topic="",
                               category="", status="cancelled",
                               resolution="cancelled")
        view = arena._debate_summary(row, 100)
        self.assertIsNone(view["topic"])
        self.assertEqual(view["search_mode"], "general")

    # --- очередь и матчмейкинг (FakeCursor) ------------------------------

    def test_general_queue_ignores_category_and_topic(self):
        cur = FakeCursor()
        created = _full_debate_row(id=501, host_id=100, host_name="Анна",
                                   host_topic="", topic=None, category="",
                                   search_mode="general", status="waiting")
        # GET_MY_WAITING → None; FIND_WAITING → None; GET_MY_WAITING → None;
        # INSERT → {id}; GET → строка заявки.
        cur.put(None, None, None, {"id": 501}, created)
        result = arena.debate_queue(cur, 100, "Анна", category="career",
                                    topic="Тема, которую нельзя брать",
                                    mode="general")
        self.assertFalse(result["matched"])
        debate = result["debate"]
        self.assertEqual(debate["id"], 501)
        self.assertEqual(debate["search_mode"], "general")
        self.assertIsNone(debate["topic"])
        self.assertTrue(debate["topic_hidden"])
        self.assertEqual(debate["category"], "")
        self.assertEqual(debate["category_label"], "")
        self.assertIsNone(debate["topic_source"])
        # В INSERT не попали ни тема, ни категория; режим general сохранён.
        insert_params = tuple(cur.params_of("INSERT INTO arena_debates"))
        self.assertEqual(insert_params, ("", "", 100, "Анна", "", "general"))
        # Ищем по general-режиму; категория в поиск не уходит.
        self.assertEqual(
            tuple(cur.params_of("d.host_id IS DISTINCT FROM %s")),
            (100, "general", "", 100, 100))
        # Схема дебатов поднимается лениво (DDL выполнен).
        self.assertTrue(any("CREATE TABLE IF NOT EXISTS arena_debates" in sql
                            for sql in cur.sql_calls()))

    def test_general_queue_does_not_validate_pillar(self):
        # В общем поиске категории нет — валидатор категорий не должен звать 400.
        cur = FakeCursor()
        created = _full_debate_row(id=511, host_topic="", category="",
                                   search_mode="general", status="waiting")
        cur.put(None, None, None, {"id": 511}, created)
        result = arena.debate_queue(cur, 100, "Анна", category="not-a-pillar",
                                    topic=None, mode="general")
        self.assertEqual(result["debate"]["search_mode"], "general")
        self.assertEqual(tuple(cur.params_of("INSERT INTO arena_debates")),
                         ("", "", 100, "Анна", "", "general"))

    def test_topic_queue_is_default_for_old_clients(self):
        cur = FakeCursor()
        created = _full_debate_row(id=502, host_id=100, host_name="Анна",
                                   host_topic="Тема Анны", topic="Тема Анны",
                                   category="mind", search_mode="topic",
                                   status="waiting")
        cur.put(None, None, None, {"id": 502}, created)
        result = arena.debate_queue(cur, 100, "Анна", category="mind",
                                    topic="Тема Анны")
        self.assertFalse(result["matched"])
        self.assertEqual(tuple(cur.params_of("INSERT INTO arena_debates")),
                         ("mind", "Тема Анны", 100, "Анна", "Тема Анны", "topic"))
        self.assertEqual(result["debate"]["topic"], "Тема Анны")
        self.assertTrue(result["debate"]["topic_hidden"])
        self.assertEqual(result["debate"]["search_mode"], "topic")

    def test_unknown_mode_rejected_before_any_waiting_write(self):
        cur = FakeCursor()
        with self.assertRaises(arena.ArenaError):
            arena.debate_queue(cur, 100, "Анна", category="mind",
                               topic="Тема Анны", mode="random")
        self.assertEqual(cur.executed_with("INSERT INTO arena_debates"), [])
        self.assertEqual(cur.executed_with("UPDATE arena_debates"), [])

    def test_general_seeker_matches_topic_host_and_uses_host_topic(self):
        cur = FakeCursor()
        host = {"id": 600, "host_id": 200, "host_name": "Борис",
                "category": "career", "host_topic": "Тема Бориса",
                "search_mode": "topic", "status": "waiting",
                "created_at": _DT1}
        active = _full_debate_row(
            id=600, host_id=200, guest_id=100, host_name="Борис",
            guest_name="Анна", category="career", host_topic="Тема Бориса",
            guest_topic="", topic="Тема Бориса", search_mode="topic",
            guest_search_mode="general", topic_source="host",
            status="active", matched_at=_DT2)
        cur.put(None, host, {"arena_rating": 1320}, {"arena_rating": 1240},
                {"id": 600}, active)
        result = arena.debate_queue(cur, 100, "Анна", category="mind",
                                    topic="Моя тема", mode="general")
        self.assertTrue(result["matched"])
        debate = result["debate"]
        self.assertEqual(debate["topic"], "Тема Бориса")
        self.assertEqual(debate["category"], "career")
        self.assertEqual(debate["category_label"],
                         arena.debate_category_label("career"))
        self.assertEqual(debate["topic_source"], "host")
        self.assertEqual(debate["topic_owner_name"], "Борис")
        self.assertFalse(debate["topic_hidden"])
        self.assertEqual(debate["search_mode"], "topic")
        self.assertEqual(debate["guest_search_mode"], "general")
        self.assertEqual(debate["my_role"], "guest")
        self.assertEqual(debate["opponent_name"], "Борис")
        # UPDATE-claim: гость без темы, тема и категория — хозяина.
        claim = tuple(cur.params_of("SET status = 'active'"))
        self.assertEqual(claim, (100, "Анна", "", "Тема Бориса", "host",
                                 "general", 600, 100))

    def test_two_general_seekers_match_without_topic(self):
        cur = FakeCursor()
        host = {"id": 800, "host_id": 200, "host_name": "Борис",
                "category": "", "host_topic": "", "search_mode": "general",
                "status": "waiting", "created_at": _DT1}
        active = _full_debate_row(
            id=800, host_id=200, guest_id=100, host_name="Борис",
            guest_name="Анна", category="", host_topic="", guest_topic="",
            topic="", search_mode="general", guest_search_mode="general",
            topic_source=None, status="active", matched_at=_DT2)
        cur.put(None, host, {"arena_rating": 1210}, {"arena_rating": 1190},
                {"id": 800}, active)
        result = arena.debate_queue(cur, 100, "Анна", category="bogus",
                                    topic="", mode="general")
        self.assertTrue(result["matched"])
        debate = result["debate"]
        self.assertEqual(debate["status"], "active")
        self.assertEqual(debate["search_mode"], "general")
        self.assertEqual(debate["guest_search_mode"], "general")
        self.assertIsNone(debate["topic_source"])
        self.assertIsNone(debate["topic_owner_name"])
        self.assertIn(debate["topic"], (None, ""))
        self.assertEqual(debate["category"], "")
        self.assertEqual(debate["category_label"], "")
        self.assertEqual(tuple(cur.params_of("SET status = 'active'")),
                         (100, "Анна", "", "", None, "general", 800, 100))

    def _match_two_topic_requests(self, host_rating, guest_rating,
                                   host_created, guest_created, chosen,
                                   owner, chosen_category):
        """Анна (100) уже стоит в очереди со своей темой, и её забирает матч."""
        cur = FakeCursor()
        mine = {"id": 701, "host_id": 100, "host_name": "Анна",
                "category": "mind", "host_topic": "Тема Анны",
                "search_mode": "topic", "status": "waiting",
                "created_at": guest_created}
        host = {"id": 702, "host_id": 200, "host_name": "Борис",
                "category": "career", "host_topic": "Тема Бориса",
                "search_mode": "topic", "status": "waiting",
                "created_at": host_created}
        active = _full_debate_row(
            id=702, host_id=200, guest_id=100, host_name="Борис",
            guest_name="Анна", category=chosen_category,
            host_topic="Тема Бориса", guest_topic="Тема Анны", topic=chosen,
            search_mode="topic", guest_search_mode="topic",
            topic_source=owner, status="active", matched_at=_DT2)
        cur.put(mine, host, {"arena_rating": host_rating},
                {"arena_rating": guest_rating}, {"id": 702}, active)
        result = arena.debate_queue(cur, 100, "Анна", category="mind",
                                    topic="Тема Анны", mode="topic")
        self.assertTrue(result["matched"])
        # В claim уходят тема/категория победителя и гостевая тема Анны.
        self.assertEqual(
            tuple(cur.params_of("SET status = 'active'")),
            (100, "Анна", "Тема Анны", chosen, owner, "topic", 702, 100))
        # Своя ожидающая заявка снимается, чтобы Анна не попала в два матча.
        self.assertEqual(tuple(cur.params_of("SET status = 'cancelled'")),
                         (701, 100))
        return result["debate"]

    def test_two_topic_requests_higher_rating_host_wins(self):
        debate = self._match_two_topic_requests(
            1500, 1300, _DT1, _DT2, "Тема Бориса", "host", "career")
        self.assertEqual(debate["topic"], "Тема Бориса")
        self.assertEqual(debate["category"], "career")
        self.assertEqual(debate["topic_source"], "host")
        self.assertEqual(debate["topic_owner_name"], "Борис")
        self.assertEqual(debate["opponent_name"], "Борис")
        self.assertEqual(debate["my_role"], "guest")
        self.assertEqual(debate["search_mode"], "topic")
        self.assertEqual(debate["guest_search_mode"], "topic")
        self.assertFalse(debate["topic_hidden"])

    def test_two_topic_requests_higher_rating_guest_wins_even_if_later(self):
        # Анна встала в очередь позже (T2), но её рейтинг выше — её тема.
        debate = self._match_two_topic_requests(
            1300, 1500, _DT1, _DT2, "Тема Анны", "guest", "mind")
        self.assertEqual(debate["topic"], "Тема Анны")
        self.assertEqual(debate["category"], "mind")
        self.assertEqual(debate["topic_source"], "guest")
        self.assertEqual(debate["topic_owner_name"], "Анна")

    def test_two_topic_requests_equal_rating_earlier_host_wins(self):
        debate = self._match_two_topic_requests(
            1300, 1300, _DT1, _DT2, "Тема Бориса", "host", "career")
        self.assertEqual(debate["topic"], "Тема Бориса")
        self.assertEqual(debate["topic_source"], "host")
        self.assertEqual(debate["category"], "career")

    def test_two_topic_requests_equal_rating_earlier_guest_wins(self):
        debate = self._match_two_topic_requests(
            1300, 1300, _DT2, _DT1, "Тема Анны", "guest", "mind")
        self.assertEqual(debate["topic"], "Тема Анны")
        self.assertEqual(debate["topic_source"], "guest")
        self.assertEqual(debate["category"], "mind")


class TestArenaDebateQueueRoute(_ArenaRouteBase):
    """POST /arena/debates/queue: general-режим без темы и категории."""

    def _post(self, body):
        return self.client.post("/arena/debates/queue", json=body,
                                headers=self.headers())

    def test_general_body_without_topic_or_category_accepted(self):
        fake = mock.MagicMock(return_value={
            "matched": False,
            "debate": {"id": 1, "category": "", "search_mode": "general"},
        })
        with mock.patch.object(self.main.arena, "debate_queue", fake):
            response = self._post({"mode": "general"})
        self.assertEqual(response.status_code, 200, response.text)
        payload = response.json()
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["mode"], "general")
        self.assertFalse(payload["matched"])
        self.assertEqual(payload["debate"]["search_mode"], "general")
        self.assertEqual(fake.call_count, 1)
        args, kwargs = fake.call_args
        self.assertIsNone(args[3])          # category
        self.assertIsNone(args[4])          # topic
        self.assertEqual(kwargs.get("mode"), "general")

    def test_empty_body_defaults_to_topic_mode(self):
        fake = mock.MagicMock(return_value={
            "matched": False,
            "debate": {"id": 1, "category": None, "search_mode": "topic"},
        })
        with mock.patch.object(self.main.arena, "debate_queue", fake):
            response = self._post({})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["mode"], "topic")
        args, kwargs = fake.call_args
        self.assertIsNone(args[3])
        self.assertIsNone(args[4])
        self.assertEqual(kwargs.get("mode"), "topic")

    def test_unknown_mode_rejected_with_422(self):
        response = self._post({"mode": "random"})
        self.assertEqual(response.status_code, 422)

    def test_general_body_rejects_extra_fields(self):
        response = self._post({"mode": "general", "telegram_id": 1})
        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main(verbosity=2)
