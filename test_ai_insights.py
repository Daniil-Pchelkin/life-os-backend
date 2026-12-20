"""Тесты детерминированных наблюдений Synapse (ai_insights).

Данные только реальные: даты/числа собираются из state, пороги проверяются
на границах. Никаких обращений к сети и LLM.
"""
from __future__ import annotations

import unittest
from datetime import date, datetime, timedelta

import ai_insights as ai

TODAY = date(2026, 12, 19)


def d(ago: int) -> str:
    return (TODAY - timedelta(days=ago)).isoformat()


def sleep_state(*hours_by_ago):
    """hours_by_ago: пары (сколько_дней_назад, часы)."""
    return {"sleepLog": [{"date": d(ago), "hours": h} for ago, h in hours_by_ago]}


def mood_state(*scores_by_ago):
    return {"moodLog": [{"date": d(ago), "score": s} for ago, s in scores_by_ago]}


def full_state():
    """Все четыре срабатывающих сигнала на дату TODAY."""
    state = {}
    state.update(sleep_state((2, 5.8), (1, 6.2), (0, 6.5)))
    # предыдущие три: 7,7,6 (6,67); последние три: 5,4,5 (4,67)
    state.update(mood_state((5, 7), (4, 7), (3, 6), (2, 5), (1, 4), (0, 5)))
    state["habits"] = [{"id": "h1", "name": "Чтение", "kind": "good", "startedAt": d(40)}]
    state["habitLog"] = [
        {"habitId": "h1", "date": d(11), "count": 1},
        {"habitId": "h1", "date": d(9), "count": 1},
        {"habitId": "h1", "date": d(8), "count": 1},
    ]
    ops = [
        {"kind": "expense", "name": "Продукты", "amount": 1000, "date": d(26)},
        {"kind": "expense", "name": "Продукты", "amount": 1000, "date": d(23)},
        {"kind": "expense", "name": "Продукты", "amount": 1000, "date": d(20)},
        {"kind": "expense", "name": "Продукты", "amount": 1000, "date": d(15)},
        {"kind": "expense", "name": "Кафе", "amount": 1800, "date": d(4)},
        {"kind": "expense", "name": "Кафе", "amount": 1800, "date": d(3)},
        {"kind": "expense", "name": "Кафе", "amount": 1800, "date": d(2)},
        {"kind": "expense", "name": "Кафе", "amount": 1800, "date": d(1)},
    ]
    state["modules"] = {"finance": {"ops": ops}}
    return state


def kinds(items):
    return [it["kind"] for it in items]


class TestShapeAndSafety(unittest.TestCase):
    def test_full_state_contract(self):
        items = ai.build_insights(full_state(), TODAY)
        self.assertEqual(
            kinds(items), ["sleep_deficit", "mood_decline", "habit_skipped"]
        )
        self.assertLessEqual(len(items), ai.MAX_INSIGHTS)
        for item in items:
            for key in ("kind", "text", "reason", "action", "prompt", "evidence"):
                self.assertIn(key, item)
            for key in ("kind", "text", "reason", "action", "prompt"):
                self.assertIsInstance(item[key], str)
                self.assertTrue(item[key].strip())
            self.assertIsInstance(item["evidence"], dict)
            self.assertLessEqual(len(item["text"]), ai.INSIGHT_LIMIT)

    def test_deterministic(self):
        state = full_state()
        self.assertEqual(ai.build_insights(state, TODAY), ai.build_insights(state, TODAY))
        self.assertEqual(ai.build_insights(state, TODAY.isoformat()), ai.build_insights(state, TODAY))
        self.assertEqual(
            ai.build_insights(state, datetime(2026, 12, 19, 23, 59)),
            ai.build_insights(state, TODAY),
        )

    def test_sparse_or_garbage_state_never_raises(self):
        for state in (None, {}, [], "oops", 42, {"sleepLog": "nope"},
                      {"sleepLog": [None, 1, "x", {"date": "bad", "hours": "NaN"}]},
                      {"moodLog": [{"date": None, "score": "x"}]},
                      {"habits": [None, "x", {"name": ""}], "habitLog": [{"habitId": "h1"}]},
                      {"modules": {"finance": {"ops": [None, {"kind": "expense", "amount": "abc"}]}}}):
            self.assertEqual(ai.build_insights(state, TODAY), [])
            self.assertEqual(ai.insights_reply(state, TODAY), ai.EMPTY_TEXT)
            self.assertEqual(ai.insights_telegram(state, TODAY), "")

    def test_bad_now_falls_back_to_today_without_raising(self):
        self.assertIsInstance(ai.build_insights(full_state(), now="не дата"), list)

    def test_four_signals_are_cut_to_three_in_stable_order(self):
        state = full_state()
        state["moodLog"] = []  # сон, привычка и расходы срабатывают
        items = ai.build_insights(state, TODAY)
        self.assertEqual(kinds(items), ["sleep_deficit", "habit_skipped", "spending_spike"])
        # все четыре сигнала: четвёртый (расходы) отбрасывается
        items = ai.build_insights(full_state(), TODAY)
        self.assertEqual(len(items), 3)
        self.assertEqual(kinds(items), ["sleep_deficit", "mood_decline", "habit_skipped"])
        self.assertNotIn("spending_spike", kinds(items))


class TestSleep(unittest.TestCase):
    def test_three_nights_below_target(self):
        items = ai.build_insights(sleep_state((2, 5.8), (1, 6.2), (0, 6.5)), TODAY)
        self.assertEqual(kinds(items), ["sleep_deficit"])
        insight = items[0]
        self.assertIn("3 ночи подряд", insight["text"])
        self.assertIn("6,2 ч", insight["text"])
        self.assertIn("7 ч", insight["text"])
        self.assertEqual(insight["evidence"]["nights"], 3)
        self.assertEqual(insight["evidence"]["target_hours"], 7.0)
        self.assertEqual(len(insight["evidence"]["dates"]), 3)
        self.assertAlmostEqual(insight["evidence"]["average_hours"], 6.17, places=2)

    def test_two_nights_are_not_enough(self):
        self.assertEqual(ai.build_insights(sleep_state((1, 5.0), (0, 5.0)), TODAY), [])

    def test_one_good_night_breaks_the_streak(self):
        state = sleep_state((4, 5.0), (3, 5.0), (2, 5.0), (1, 7.0), (0, 6.0))
        self.assertEqual(ai.build_insights(state, TODAY), [])

    def test_exactly_target_is_not_below(self):
        state = sleep_state((2, 6.0), (1, 6.0), (0, 7.0))
        self.assertEqual(ai.build_insights(state, TODAY), [])

    def test_missing_calendar_day_breaks_the_streak(self):
        state = sleep_state((3, 5.0), (2, 5.0), (0, 5.0))
        self.assertEqual(ai.build_insights(state, TODAY), [])

    def test_stale_sleep_is_ignored(self):
        state = sleep_state((5, 5.0), (4, 5.0), (3, 5.0))
        self.assertEqual(ai.build_insights(state, TODAY), [])

    def test_streak_extends_back_and_future_records_ignored(self):
        state = sleep_state((4, 5.0), (3, 5.5), (2, 6.0), (1, 6.5), (0, 6.0), (-1, 3.0))
        items = ai.build_insights(state, TODAY)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["evidence"]["nights"], 5)
        self.assertNotIn((TODAY + timedelta(days=1)).isoformat(), items[0]["evidence"]["dates"])
        self.assertIn("5 ночей подряд", items[0]["text"])

    def test_long_streak_reason_is_bounded(self):
        state = sleep_state(*[(i, 5.0) for i in range(40)])
        items = ai.build_insights(state, TODAY)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["evidence"]["nights"], 40)
        self.assertLessEqual(len(items[0]["reason"]), ai.REASON_LIMIT)

    def test_latest_night_may_be_yesterday(self):
        state = sleep_state((3, 5.0), (2, 5.0), (1, 5.0))
        self.assertEqual(kinds(ai.build_insights(state, TODAY)), ["sleep_deficit"])


class TestMood(unittest.TestCase):
    def test_drop_against_previous_three(self):
        state = mood_state((5, 7), (4, 7), (3, 6), (2, 5), (1, 4), (0, 5))
        items = ai.build_insights(state, TODAY)
        self.assertEqual(kinds(items), ["mood_decline"])
        ev = items[0]["evidence"]
        self.assertAlmostEqual(ev["previous_average"], 6.67, places=2)
        self.assertAlmostEqual(ev["recent_average"], 4.67, places=2)
        self.assertAlmostEqual(ev["drop"], 2.0, places=2)
        self.assertEqual([r["score"] for r in ev["recent"]], [5, 4, 5])
        self.assertIn("4,7", items[0]["text"])
        self.assertIn("6,7", items[0]["text"])

    def test_small_drop_is_not_reported(self):
        state = mood_state((5, 6), (4, 6), (3, 6), (2, 5), (1, 5), (0, 5))
        self.assertEqual(ai.build_insights(state, TODAY), [])

    def test_improving_mood_is_not_reported(self):
        state = mood_state((5, 4), (4, 4), (3, 4), (2, 7), (1, 8), (0, 8))
        self.assertEqual(ai.build_insights(state, TODAY), [])

    def test_needs_six_valid_marks(self):
        self.assertEqual(ai.build_insights(mood_state((4, 7), (3, 7), (2, 6), (1, 4), (0, 4)), TODAY), [])

    def test_stale_last_mark_is_ignored(self):
        state = mood_state((8, 7), (7, 7), (6, 6), (5, 5), (4, 4), (3, 4))
        self.assertEqual(ai.build_insights(state, TODAY), [])

    def test_too_long_gap_between_groups(self):
        state = mood_state((20, 7), (19, 7), (18, 6), (2, 5), (1, 4), (0, 5))
        self.assertEqual(ai.build_insights(state, TODAY), [])

    def test_invalid_and_future_scores_are_ignored(self):
        state = mood_state((5, 7), (4, 7), (3, 6), (2, 5), (1, 4), (0, 5))
        state["moodLog"] += [
            {"date": d(-1), "score": 1},
            {"date": d(10), "score": 99},
            {"date": d(11), "score": "плохо"},
            {"date": "не дата", "score": 2},
        ]
        items = ai.build_insights(state, TODAY)
        self.assertEqual(kinds(items), ["mood_decline"])
        self.assertEqual(len(items[0]["evidence"]["recent"]), 3)

    def test_uses_last_six_records_not_just_last_six_days(self):
        # отметки не каждый день: последние три — 10, 8, 6; до них — 5, 4, 3 (6,67)
        state = mood_state((10, 7), (8, 7), (6, 6), (5, 5), (4, 4), (3, 5), (2, 9), (1, 9), (0, 9))
        # будет 9 записей: последние 3 = 9,9,9 — роста нет
        self.assertEqual(ai.build_insights(state, TODAY), [])
        state = mood_state((10, 7), (8, 7), (6, 6), (5, 5), (4, 4), (3, 5))
        # последняя отметка 3 дня назад -> устарела
        self.assertEqual(ai.build_insights(state, TODAY), [])


class TestHabits(unittest.TestCase):
    def _state(self, marks, **habit):
        h = {"id": "h1", "name": "Чтение", "kind": "good", "startedAt": d(40)}
        h.update(habit)
        return {
            "habits": [h],
            "habitLog": [{"habitId": "h1", "date": d(a), "count": 1} for a in marks],
        }

    def test_skipped_after_history(self):
        items = ai.build_insights(self._state([11, 9, 8]), TODAY)
        self.assertEqual(kinds(items), ["habit_skipped"])
        ev = items[0]["evidence"]
        self.assertEqual(ev["days_without_marks"], 7)
        self.assertEqual(ev["last_marked"], d(8))
        self.assertEqual(ev["marks_previous_two_weeks"], 3)
        self.assertIn("Чтение", items[0]["text"])
        self.assertIn("7 дней", items[0]["text"])

    def test_less_than_three_days_is_not_reported(self):
        # последняя отметка 3 дня назад: пропущены только вчера и позавчера
        self.assertEqual(ai.build_insights(self._state([5, 4, 3]), TODAY), [])

    def test_exactly_three_days_is_reported(self):
        items = ai.build_insights(self._state([6, 5, 4]), TODAY)
        self.assertEqual(kinds(items), ["habit_skipped"])
        items = ai.build_insights(self._state([10, 6, 5, 4]), TODAY)
        self.assertEqual(items[0]["evidence"]["days_without_marks"], 3)

    def test_marked_today_is_not_nagged(self):
        state = self._state([5, 4, 3])
        state["habitLog"].append({"habitId": "h1", "date": d(0), "count": 1})
        self.assertEqual(ai.build_insights(state, TODAY), [])

    def test_bad_habit_is_ignored(self):
        self.assertEqual(ai.build_insights(self._state([11, 9, 8], kind="bad"), TODAY), [])

    def test_habit_without_history_is_ignored(self):
        self.assertEqual(ai.build_insights(self._state([11]), TODAY), [])

    def test_history_older_than_two_weeks_is_not_enough(self):
        # последняя отметка 4 дня назад, ещё одна — 25 дней назад: в окне 14 дней всего 1
        self.assertEqual(ai.build_insights(self._state([25, 4]), TODAY), [])

    def test_habit_started_after_last_mark_is_ignored(self):
        # startedAt позже последней отметки — истории до пропуска нет
        state = self._state([11, 9, 8], startedAt=d(7))
        self.assertEqual(ai.build_insights(state, TODAY), [])
        state = self._state([11, 9, 8], startedAt=d(8))
        self.assertEqual(kinds(ai.build_insights(state, TODAY)), ["habit_skipped"])

    def test_zero_count_and_other_habit_do_not_count(self):
        state = self._state([11, 9, 8])
        state["habitLog"] += [
            {"habitId": "h1", "date": d(5), "count": 0},
            {"habitId": "h2", "date": d(1), "count": 1},
        ]
        items = ai.build_insights(state, TODAY)
        self.assertEqual(items[0]["evidence"]["days_without_marks"], 7)

    def test_picks_the_longest_gap(self):
        state = self._state([11, 9, 8])
        state["habits"].append({"id": "h2", "name": "Прогулка", "kind": "good", "startedAt": d(40)})
        state["habitLog"] += [
            {"habitId": "h2", "date": d(12), "count": 1},
            {"habitId": "h2", "date": d(10), "count": 1},
            {"habitId": "h2", "date": d(9), "count": 1},
        ]
        items = ai.build_insights(state, TODAY)
        self.assertEqual(len(items), 1)
        self.assertIn("Прогулка", items[0]["text"])

    def test_whitespace_only_name_is_skipped(self):
        self.assertEqual(ai.build_insights(self._state([11, 9, 8], name="   "), TODAY), [])

    def test_long_name_is_cut(self):
        items = ai.build_insights(self._state([11, 9, 8], name="Очень длинное название привычки " * 3), TODAY)
        self.assertEqual(len(items), 1)
        self.assertIn("…»", items[0]["text"])
        self.assertLessEqual(len(items[0]["evidence"]["habit"]), ai.HABIT_NAME_LIMIT)


class TestSpending(unittest.TestCase):
    def _state(self, ops):
        return {"modules": {"finance": {"ops": ops}}}

    def _base(self):
        return [
            {"kind": "expense", "amount": 1000, "date": d(26)},
            {"kind": "expense", "amount": 1000, "date": d(23)},
            {"kind": "expense", "amount": 1000, "date": d(20)},
            {"kind": "expense", "amount": 1000, "date": d(15)},
        ]

    def test_spike_is_reported(self):
        ops = self._base() + [{"kind": "expense", "amount": 1800, "date": d(x)} for x in (4, 3, 2, 1)]
        items = ai.build_insights(self._state(ops), TODAY)
        self.assertEqual(kinds(items), ["spending_spike"])
        ev = items[0]["evidence"]
        self.assertEqual(ev["recent_total"], 7200)
        self.assertEqual(ev["baseline_total"], 4000)
        self.assertAlmostEqual(ev["baseline_weekly"], 4000 / 3, places=2)
        self.assertAlmostEqual(ev["ratio"], 5.4, places=2)
        self.assertIn("7 200 ₽", items[0]["text"])
        self.assertIn("1 333 ₽", items[0]["text"])
        self.assertIn("12–18 декабря", items[0]["reason"])
        self.assertIn("21 ноября — 11 декабря", items[0]["reason"])

    def test_no_baseline_is_silent(self):
        ops = [{"kind": "expense", "amount": 5000, "date": d(1)}]
        self.assertEqual(ai.build_insights(self._state(ops), TODAY), [])

    def test_less_than_four_spend_days_in_baseline(self):
        ops = [{"kind": "expense", "amount": 3000, "date": d(x)} for x in (26, 23, 20)]
        ops += [{"kind": "expense", "amount": 1000, "date": d(15)}]
        ops += [{"kind": "expense", "amount": 1800, "date": d(x)} for x in (4, 3, 2, 1)]
        # дней с тратами в базе 4, но проверяем именно 3 → убедимся, что 3 мало
        three = [o for o in ops if o["date"] != d(15)]
        self.assertEqual(ai.build_insights(self._state(three), TODAY), [])

    def test_short_baseline_coverage_is_silent(self):
        ops = [{"kind": "expense", "amount": 1000, "date": d(x)} for x in (8, 10, 12, 14)]
        ops += [{"kind": "expense", "amount": 3000, "date": d(x)} for x in (3, 2, 1)]
        self.assertEqual(ai.build_insights(self._state(ops), TODAY), [])

    def test_excess_below_minimum_is_silent(self):
        # baseline 4×450=1800 → 600 ₽/нед; recent 900 ₽ → ровно ×1.5, но превышение 300 < 500
        ops = [{"kind": "expense", "amount": 450, "date": d(x)} for x in (26, 23, 20, 15)]
        ops += [{"kind": "expense", "amount": 300, "date": d(x)} for x in (4, 3, 2)]
        self.assertEqual(ai.build_insights(self._state(ops), TODAY), [])

    def test_ratio_below_threshold_is_silent(self):
        ops = self._base() + [{"kind": "expense", "amount": 300, "date": d(3)}]
        self.assertEqual(ai.build_insights(self._state(ops), TODAY), [])

    def test_income_zero_and_today_are_ignored(self):
        ops = self._base() + [{"kind": "expense", "amount": 1800, "date": d(x)} for x in (4, 3, 2, 1)]
        noise = [
            {"kind": "income", "amount": 999999, "date": d(1)},
            {"kind": "expense", "amount": 0, "date": d(1)},
            {"kind": "expense", "amount": 999999, "date": d(0)},
            {"kind": "expense", "amount": "abc", "date": d(1)},
            {"kind": "expense", "amount": 50000, "date": "bad"},
        ]
        with_noise = ai.build_insights(self._state(ops + noise), TODAY)
        baseline = ai.build_insights(self._state(ops), TODAY)
        self.assertEqual(with_noise, baseline)
        self.assertEqual(with_noise[0]["evidence"]["recent_total"], 7200)

    def test_baseline_boundaries(self):
        # траты ровно на границе окна (28 дней назад) входят, 29 — уже нет
        ops = [
            {"kind": "expense", "amount": 1000, "date": d(28)},
            {"kind": "expense", "amount": 1000, "date": d(23)},
            {"kind": "expense", "amount": 1000, "date": d(20)},
            {"kind": "expense", "amount": 1000, "date": d(15)},
            {"kind": "expense", "amount": 1800, "date": d(4)},
            {"kind": "expense", "amount": 1800, "date": d(3)},
            {"kind": "expense", "amount": 1800, "date": d(2)},
            {"kind": "expense", "amount": 1800, "date": d(1)},
        ]
        self.assertEqual(ai.build_insights(self._state(ops), TODAY)[0]["evidence"]["baseline_total"], 4000)
        ops.append({"kind": "expense", "amount": 99999, "date": d(29)})
        self.assertEqual(ai.build_insights(self._state(ops), TODAY)[0]["evidence"]["baseline_total"], 4000)


class TestEscapeAndQuestion(unittest.TestCase):
    def test_telegram_html_escapes_user_name(self):
        state = full_state()
        state["habits"][0]["name"] = '<script>alert("x")</script> & \'q\''
        items = ai.build_insights(state, TODAY)
        habit = [it for it in items if it["kind"] == "habit_skipped"][0]
        self.assertIn("<script>", habit["text"])  # plain-текст без HTML-экранирования
        html = ai.insights_telegram(state, TODAY)
        self.assertNotIn("<script>", html)
        self.assertIn("&lt;script&gt;", html)
        self.assertIn("&amp;", html)
        # в HTML только наши теги
        stripped = html.replace("<b>", "").replace("</b>", "").replace("<i>", "").replace("</i>", "")
        self.assertNotIn("<", stripped)
        self.assertNotIn(">", stripped)

    def test_control_chars_are_removed_from_plain_text(self):
        state = full_state()
        state["habits"][0]["name"] = "Чтение\x00\x07\n\tднём"
        items = ai.build_insights(state, TODAY)
        for item in items:
            for key in ("text", "reason", "action", "prompt"):
                self.assertIsNone(ai._CTRL_RE.search(item[key]))
                self.assertNotIn("\n", item[key])
        habit = [it for it in items if it["kind"] == "habit_skipped"][0]
        self.assertIn("Чтение днём", habit["text"])

    def test_reply_is_plain_and_always_nonempty(self):
        text = ai.insights_reply(full_state(), TODAY)
        self.assertIn(ai.INTRO_TEXT, text)
        self.assertIn(ai.DISCLAIMER, text)
        self.assertIn("• ", text)
        self.assertNotIn("<b>", text)
        self.assertEqual(ai.insights_reply({}, TODAY), ai.EMPTY_TEXT)

    def test_each_insight_has_usable_prompt(self):
        for item in ai.build_insights(full_state(), TODAY):
            self.assertTrue(item["prompt"].endswith("?") or item["prompt"].endswith("?"))
            self.assertGreater(len(item["prompt"]), 20)
        self.assertEqual(ai.insights_telegram({}, TODAY), "")
        html = ai.insights_telegram(full_state(), TODAY)
        self.assertIn("<b>Synapse замечает</b>", html)
        self.assertNotIn("<script", html)

    def test_question_detection_positive(self):
        for text in (
            "Что ты замечаешь?",
            "что ты замечаешь обо мне",
            "Что ты заметил?",
            "что ты заметила в моих данных?",
            "Что ты видишь?",
            "Что интересного ты видишь в моих данных?",
            "Что нового можно заметить по моим данным?",
            "Покажи наблюдения",
            "покажи мне свои наблюдения",
            "Дай инсайты",
            "Какие у меня есть наблюдения?",
            "какие есть закономерности?",
            "Есть ли инсайты?",
            "Расскажи про наблюдения",
            "наблюдения Synapse",
            "insights",
            "What insights do you have?",
            "  ЧТО   ТЫ   ЗАМЕЧАЕШЬ?  ",
        ):
            self.assertTrue(ai.is_insight_question(text), text)

    def test_question_detection_negative(self):
        for text in (
            "", "   ", None, 42, ["что ты замечаешь"],
            "Привет",
            "Что мне съесть на ужин?",
            "Расскажи анекдот",
            "Что такое инсайт?",
            "Покажи сон",
            "Добавь задачу на завтра",
            "Как дела?",
            "Что ты думаешь про мою работу?",
            "что ты замечаешь " * 100,
        ):
            self.assertFalse(ai.is_insight_question(text), repr(text)[:80])


if __name__ == "__main__":
    unittest.main()
