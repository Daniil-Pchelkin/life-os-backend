"""Тесты разбора фраз голосового помощника (ai.py).

Проверяем не «красивость», а три вещи, которые ломают доверие к помощнику:
  1) опознан ли факт во фразе (набор словарей);
  2) не перепутаны ли разделы («рис» внутри «присел», температура вместо суммы);
  3) ложится ли запись в состояние ровно в том виде, в каком её ждёт модуль
     фронтенда — иначе модуль молча её выбросит.

Запуск:
    python -m unittest test_assistant -v
"""

from __future__ import annotations

import datetime as dt
import json
import unittest

import ai

TODAY = dt.date(2026, 12, 4)


def parse(text: str, today: dt.date = TODAY) -> ai.Draft:
    return ai.parse(text, today=today)


class TestNormalize(unittest.TestCase):
    def test_lower_and_yo(self):
        self.assertEqual(ai.normalize("ПРИВЁТ"), "привет")

    def test_latin_lookalikes(self):
        # Распознавание речи отдаёт латиницу вместо похожих кириллических букв.
        self.assertEqual(ai.normalize("caxap"), "сахар")

    def test_spaces_collapsed(self):
        self.assertEqual(ai.normalize("  съел   суп \n"), "съел суп")

    def test_not_a_string(self):
        self.assertEqual(ai.normalize(None), "")
        self.assertEqual(ai.normalize(42), "")

    def test_long_text_is_truncated(self):
        self.assertLessEqual(len(ai.normalize("а" * 5000)), ai.MAX_TEXT)


class TestNumbers(unittest.TestCase):
    def test_digits(self):
        self.assertEqual(ai.to_number("10"), 10)
        self.assertEqual(ai.to_number("2.5"), 2.5)
        self.assertEqual(ai.to_number("2,5"), 2.5)

    def test_words(self):
        self.assertEqual(ai.to_number("десять"), 10)
        self.assertEqual(ai.to_number("сто"), 100)

    def test_cyrillic_o_is_zero(self):
        # «1О» — если распознавание вернуло кириллическую О вместо нуля.
        self.assertEqual(ai.to_number("1о0"), 100)

    def test_garbage(self):
        self.assertIsNone(ai.to_number(""))

    def test_plural(self):
        self.assertEqual(ai.plural_ru(1, "раз", "раза", "раз"), "раз")
        self.assertEqual(ai.plural_ru(3, "раз", "раза", "раз"), "раза")
        self.assertEqual(ai.plural_ru(11, "раз", "раза", "раз"), "раз")
        self.assertEqual(ai.plural_ru(21, "раз", "раза", "раз"), "раз")


class TestDays(unittest.TestCase):
    def test_today_by_default(self):
        self.assertEqual(parse("голова болит").day, TODAY)

    def test_yesterday(self):
        self.assertEqual(parse("вчера болела голова").day,
                         TODAY - dt.timedelta(days=1))

    def test_day_before_yesterday(self):
        self.assertEqual(parse("позавчера болела голова").day,
                         TODAY - dt.timedelta(days=2))


class TestSymptoms(unittest.TestCase):
    def test_headache(self):
        d = parse("голова болит")
        self.assertEqual([s["sid"] for s in d.items["symptom"]], ["headache"])

    def test_headache_reverse_order(self):
        d = parse("болела голова")
        self.assertIn("headache", [s["sid"] for s in d.items["symptom"]])

    def test_temperature_goes_to_temp_not_symptom_twice(self):
        d = parse("температура 38.5")
        self.assertEqual(d.items.get("symptom", []), [])
        self.assertEqual(d.items["temperature"][0]["celsius"], 38.5)

    def test_temperature_words(self):
        d = parse("температура тридцать восемь")
        self.assertEqual(d.items["temperature"][0]["celsius"], 38.0)

    def test_temperature_without_dot(self):
        # «в 385» — распознавание потеряло точку.
        d = parse("температура 385")
        self.assertEqual(d.items["temperature"][0]["celsius"], 38.5)

    def test_impossible_temperature_rejected(self):
        self.assertFalse(parse("температура 200").has("temperature"))

    def test_multiple_symptoms(self):
        d = parse("головная боль, тошнит и болит горло")
        sids = [s["sid"] for s in d.items["symptom"]]
        self.assertIn("headache", sids)
        self.assertIn("nausea", sids)
        self.assertIn("sore_throat", sids)

    def test_mental_symptoms(self):
        d = parse("постоянная тревога и панические атаки")
        sids = [s["sid"] for s in d.items["symptom"]]
        self.assertIn("anxiety", sids)
        self.assertIn("panic", sids)

    def test_negative_constipation(self):
        d = parse("запор уже третий день")
        self.assertIn("constipation", [s["sid"] for s in d.items["symptom"]])

    def test_intensity(self):
        self.assertEqual(parse("очень болит голова").items["symptom"][0]["level"], 3)
        self.assertEqual(parse("немного болит голова").items["symptom"][0]["level"], 1)
        self.assertEqual(parse("болит голова").items["symptom"][0]["level"], 2)

    def test_all_symptom_ids_lowercase_tokens(self):
        # id должен подходить под SID_RE фронтенда: [a-z][a-z0-9_]{1,40}
        import re
        for key, _ in ai.SYMPTOMS:
            self.assertRegex(key, r"^[a-z][a-z0-9_]{1,40}$")

    def test_no_duplicate_phrases(self):
        seen = {}
        for key, phrases in ai.SYMPTOMS:
            for phrase in phrases:
                self.assertNotIn(phrase, seen,
                                 "фраза %r уже отдана симптому %s" % (phrase, seen.get(phrase)))
                seen[phrase] = key


class TestWorkouts(unittest.TestCase):
    def test_pushups_before_word(self):
        d = parse("сделал 10 отжиманий")
        w = d.items["workout"][0]
        self.assertEqual(w["name"], "отжимания")
        self.assertEqual(w["amount"], 10)
        self.assertEqual(w["unit"], "раз")

    def test_pushups_word_number(self):
        d = parse("сделал десять отжиманий")
        self.assertEqual(d.items["workout"][0]["amount"], 10)

    def test_pushups_number_after(self):
        d = parse("отжался десять раз")
        self.assertEqual(d.items["workout"][0]["amount"], 10)

    def test_squats_not_food(self):
        # «рис» внутри «присЕЛ» не должен превращать тренировку в еду.
        d = parse("присел 30 раз")
        self.assertEqual(d.items["workout"][0]["name"], "приседания")
        self.assertFalse(d.has("meal"))

    def test_squats_with_word(self):
        d = parse("сделал 20 приседаний")
        self.assertEqual(d.items["workout"][0]["name"], "приседания")
        self.assertFalse(d.has("meal"))

    def test_run_km(self):
        d = parse("пробежал 5 км")
        w = d.items["workout"][0]
        self.assertEqual((w["name"], w["unit"], w["amount"]), ("бег", "км", 5.0))

    def test_run_minutes(self):
        d = parse("40 минут бега")
        w = d.items["workout"][0]
        self.assertEqual((w["unit"], w["amount"]), ("мин", 40))

    def test_steps(self):
        d = parse("прошел 12000 шагов")
        w = d.items["workout"][0]
        self.assertEqual((w["name"], w["unit"], w["amount"]), ("ходьба", "шагов", 12000))

    def test_abs(self):
        d = parse("сделал 50 раз пресс")
        self.assertEqual(d.items["workout"][0]["name"], "пресс")

    def test_bare_exercise_without_number(self):
        # Без количества записывать нечего — но и падать нельзя.
        self.assertFalse(parse("отжался").has("workout"))


class TestFood(unittest.TestCase):
    def test_borscht_plate(self):
        d = parse("съел тарелку борща")
        m = d.items["meal"][0]
        self.assertEqual(m["n"], "Борщ")
        self.assertEqual(m["g"], 250)

    def test_coffee(self):
        self.assertTrue(parse("выпил кофе").has("meal"))

    def test_grams(self):
        d = parse("съел 200 грамм творога")
        self.assertEqual(d.items["meal"][0]["g"], 200)

    def test_meal_kind_by_time_is_valid(self):
        for text in ("съел яблоко",):
            d = parse(text)
            self.assertIn(d.items["meal"][0]["m"], ("b", "l", "d", "s"))

    def test_breakfast_word(self):
        d = parse("на завтрак съел овсянку")
        self.assertEqual(d.items["meal"][0]["m"], "b")

    def test_meal_calories_positive(self):
        d = parse("съел пиццу")
        self.assertGreater(d.items["meal"][0]["kc"], 100)

    def test_no_meal_without_verb(self):
        self.assertFalse(parse("суп").has("meal"))


class TestMoney(unittest.TestCase):
    def test_expense(self):
        d = parse("потратил 1500 на продукты")
        m = d.items["money"][0]
        self.assertEqual((m["kind"], m["amount"], m["cat"]), ("expense", 1500.0, "groceries"))

    def test_income(self):
        d = parse("получил зарплату 80000")
        m = d.items["money"][0]
        self.assertEqual((m["kind"], m["amount"]), ("income", 80000.0))

    def test_buy_with_price(self):
        d = parse("купил кроссовки за 7000")
        self.assertEqual(d.items["money"][0]["amount"], 7000.0)

    def test_temperature_is_not_money(self):
        # Главная ловушка: во фразе два числа, суммой должно стать 1500.
        d = parse("температура 38.5 и потратил 1500 на продукты")
        self.assertEqual(d.items["money"][0]["amount"], 1500.0)

    def test_rubles_word(self):
        d = parse("потратил 500 рублей на такси")
        self.assertEqual(d.items["money"][0]["cat"], "transport")

    def test_no_money_without_verb(self):
        self.assertFalse(parse("1500 рублей").has("money"))

    def test_unknown_category_falls_back(self):
        d = parse("потратил 100 на что-то")
        self.assertEqual(d.items["money"][0]["cat"], "other")

    def test_category_known(self):
        used = ai.known_expense_categories()
        for text in ("потратил 100 на еду", "потратил 100 на такси",
                     "потратил 100 на аптеку"):
            d = parse(text)
            self.assertIn(d.items["money"][0]["cat"], used)


class TestWaterAndBody(unittest.TestCase):
    def test_liters(self):
        self.assertEqual(parse("выпил 2 литра воды").items["water"][0]["ml"], 2000)

    def test_milliliters(self):
        self.assertEqual(parse("выпил 500 мл воды").items["water"][0]["ml"], 500)

    def test_glass(self):
        self.assertEqual(parse("выпил стакан воды").items["water"][0]["ml"], 250)

    def test_water_without_amount_is_not_water_log(self):
        self.assertFalse(parse("вода").has("water"))

    def test_water_without_amount_is_not_food(self):
        # «выпил воду» — не блюдо на 100 г.
        self.assertFalse(parse("выпил воду").has("meal"))

    def test_water_is_not_food(self):
        d = parse("выпил 2 литра воды")
        self.assertFalse(d.has("meal"))

    def test_height_and_age_shown(self):
        rows = ai.describe(parse("вешу 78 и рост 182 и мне 25 лет"))
        text = "\n".join(rows)
        self.assertIn("Рост 182", text)
        self.assertIn("Возраст 25", text)

    def test_money_is_humanized(self):
        rows = ai.describe(parse("потратил 1500 на продукты"))
        self.assertIn("1 500", rows[1])
        self.assertIn("продукты", rows[1])

    def test_absurd_water_rejected(self):
        self.assertFalse(parse("выпил 50 литров воды").has("water"))

    def test_weight(self):
        self.assertEqual(parse("вешу 78").items["weight"][0]["kg"], 78.0)

    def test_weight_decimal(self):
        self.assertEqual(parse("вешу 78.5").items["weight"][0]["kg"], 78.5)

    def test_height(self):
        self.assertEqual(parse("рост 182").items["height"][0]["cm"], 182)

    def test_age(self):
        self.assertEqual(parse("мне 25 лет").items["age"][0]["years"], 25)

    def test_absurd_weight_rejected(self):
        self.assertFalse(parse("вешу 500").has("weight"))


class TestMood(unittest.TestCase):
    def test_number(self):
        self.assertEqual(parse("настроение 7").items["mood"][0]["score"], 7)

    def test_word(self):
        self.assertEqual(parse("настроение отличное").items["mood"][0]["score"], 9)

    def test_bad_word(self):
        self.assertEqual(parse("настроение плохое").items["mood"][0]["score"], 3)

    def test_out_of_range(self):
        self.assertFalse(parse("настроение 25").has("mood"))


class TestHabitsAndGoals(unittest.TestCase):
    def test_walk(self):
        d = parse("погулял 30 минут")
        self.assertEqual(d.items["habit"][0]["habitId"], "walk")
        self.assertFalse(d.has("workout"))

    def test_read(self):
        self.assertEqual(parse("почитал книгу").items["habit"][0]["habitId"], "read")

    def test_no_sugar(self):
        self.assertEqual(parse("сегодня без сахара").items["habit"][0]["habitId"], "no_sugar")

    def test_goal(self):
        d = parse("хочу научиться играть на гитаре")
        self.assertIn("гитаре", d.items["goal"][0]["title"])

    def test_goal_horizon(self):
        d = parse("моя цель в этом году — пробежать марафон")
        self.assertEqual(d.items["goal"][0]["horizon"], "year")

    def test_habit_ids_known(self):
        for key, _, unit in ai.DEFAULT_HABITS:
            self.assertTrue(key)
            self.assertTrue(unit)


class TestDiaryAndChat(unittest.TestCase):
    def test_day_story(self):
        d = parse("как прошел день: утром бегал, днём работал, вечером читал")
        self.assertTrue(d.has("diary_note"))

    def test_long_text_is_diary(self):
        d = parse("сегодня был тяжёлый день. " + "Очень много всего произошло. " * 8)
        self.assertTrue(d.has("diary_note"))

    def test_club_question_is_not_logged(self):
        d = parse("[Спор] А я считаю, что деньги важнее. Ты как?")
        self.assertTrue(d.empty)
        self.assertEqual(d.intent, "chat")

    def test_short_unknown_is_empty(self):
        d = parse("привет")
        self.assertTrue(d.empty)
        self.assertTrue(d.unknown)

    def test_empty_string(self):
        self.assertTrue(parse("").empty)

    def test_mixed_fact_and_story(self):
        # Симптом + длинный рассказ: симптом всё равно фиксируется.
        d = parse("голова болит. " + "Долго работал, потом ещё поехал. " * 8)
        self.assertTrue(d.has("symptom"))


class TestApplyState(unittest.TestCase):
    def test_empty_draft_changes_nothing(self):
        state = {}
        self.assertEqual(ai.apply_draft(state, parse("привет")), {})
        self.assertEqual(state, {})

    def test_not_a_dict(self):
        with self.assertRaises(TypeError):
            ai.apply_draft([], parse("голова болит"))

    def test_symptom_record_matches_health2(self):
        state = {}
        ai.apply_draft(state, parse("голова болит и температура 38"))
        rec = state["modules"]["health2"]["symptoms"][0]
        self.assertEqual(rec["date"], TODAY.isoformat())
        self.assertRegex(rec["id"], r"^[A-Za-z0-9_\-]{1,40}$")
        self.assertEqual(rec["items"][0]["sid"], "headache")
        self.assertIn(rec["items"][0]["level"], (1, 2, 3))
        self.assertEqual(rec["temp"], 38.0)

    def test_symptoms_same_day_merge(self):
        state = {}
        ai.apply_draft(state, parse("голова болит"))
        ai.apply_draft(state, parse("тошнит"))
        recs = state["modules"]["health2"]["symptoms"]
        self.assertEqual(len(recs), 1)
        sids = [i["sid"] for i in recs[0]["items"]]
        self.assertEqual(sids, ["headache", "nausea"])

    def test_symptoms_dedupe(self):
        state = {}
        ai.apply_draft(state, parse("голова болит"))
        ai.apply_draft(state, parse("опять болит голова"))
        self.assertEqual(len(state["modules"]["health2"]["symptoms"][0]["items"]), 1)

    def test_mood_matches_mood_module(self):
        state = {}
        ai.apply_draft(state, parse("настроение 8"))
        row = state["moodLog"][0]
        self.assertEqual(row, {"date": TODAY.isoformat(), "score": 8, "note": "",
                               "energy": None, "anxiety": None})

    def test_mood_overwrites_same_day(self):
        state = {}
        ai.apply_draft(state, parse("настроение 8"))
        ai.apply_draft(state, parse("настроение 3"))
        self.assertEqual(len(state["moodLog"]), 1)
        self.assertEqual(state["moodLog"][0]["score"], 3)

    def test_habit_accumulates(self):
        state = {}
        ai.apply_draft(state, parse("погулял 30 минут"))
        ai.apply_draft(state, parse("погулял 20 минут"))
        self.assertEqual(len(state["habitLog"]), 1)
        self.assertEqual(state["habitLog"][0]["count"], 2)

    def test_habit_is_created(self):
        state = {}
        ai.apply_draft(state, parse("почитал книгу"))
        habit = state["habits"][0]
        for field in ("id", "name", "kind", "unit", "startedAt"):
            self.assertIn(field, habit)
        self.assertEqual(habit["kind"], "good")
        # Запись лога обязана ссылаться на существующую привычку.
        self.assertEqual(state["habitLog"][0]["habitId"], habit["id"])

    def test_money_record_matches_finance(self):
        state = {}
        ai.apply_draft(state, parse("потратил 1500 на продукты"))
        op = state["modules"]["finance"]["ops"][0]
        self.assertEqual(op["kind"], "expense")
        self.assertEqual(op["amount"], 1500.0)
        self.assertIn(op["cat"], ai.known_expense_categories())
        self.assertRegex(op["id"], r"^[A-Za-z0-9_\-]{1,40}$")
        self.assertIsInstance(op["at"], int)

    def test_meal_record_matches_calories(self):
        state = {}
        ai.apply_draft(state, parse("съел тарелку борща"))
        row = state["modules"]["calories"]["log"][0]
        for field in ("id", "d", "m", "ts", "i", "n", "g", "kc", "p", "f", "c"):
            self.assertIn(field, row)
        self.assertIn(row["m"], ("b", "l", "d", "s"))
        self.assertIsInstance(row["ts"], int)

    def test_water_accumulates(self):
        state = {}
        ai.apply_draft(state, parse("выпил 2 литра воды"))
        ai.apply_draft(state, parse("выпил 500 мл воды"))
        self.assertEqual(state["modules"]["calories"]["water"][0]["ml"], 2500)

    def test_weight_goes_to_profile(self):
        state = {}
        ai.apply_draft(state, parse("вешу 78 и рост 182"))
        profile = state["modules"]["calories"]["profile"]
        self.assertEqual(profile["weight"], 78.0)
        self.assertEqual(profile["height"], 182)

    def test_diary_matches_diary_module(self):
        state = {}
        ai.apply_draft(state, parse("как прошел день: было хорошо"))
        row = state["diary"][0]
        self.assertEqual(row["date"], TODAY.isoformat())
        for field in ("text", "mood", "tags", "createdAt"):
            self.assertIn(field, row)

    def test_diary_concatenates_same_day(self):
        state = {}
        ai.apply_draft(state, parse("как прошел день: утром бегал"))
        ai.apply_draft(state, parse("как прошел день: вечером читал"))
        self.assertEqual(len(state["diary"]), 1)
        self.assertIn("бегал", state["diary"][0]["text"])
        self.assertIn("читал", state["diary"][0]["text"])

    def test_workout_record(self):
        state = {}
        ai.apply_draft(state, parse("сделал 10 отжиманий"))
        w = state["workouts"][0]
        self.assertEqual((w["name"], w["amount"], w["unit"]), ("отжимания", 10, "раз"))

    def test_goal_record_matches_goals_module(self):
        state = {}
        ai.apply_draft(state, parse("хочу выучить испанский"))
        g = state["goals"][0]
        for field in ("id", "title", "horizon", "done", "note", "parentId", "due"):
            self.assertIn(field, g)
        self.assertIn(g["horizon"], ("year", "month", "day"))

    def test_existing_state_is_kept(self):
        state = {"diary": [{"date": "2026-01-01", "text": "старое"}],
                 "modules": {"finance": {"v": 1, "ops": [{"id": "x"}]}}}
        ai.apply_draft(state, parse("потратил 100 на еду"))
        self.assertEqual(len(state["diary"]), 1)
        self.assertEqual(state["modules"]["finance"]["ops"][0]["id"], "x")
        self.assertEqual(len(state["modules"]["finance"]["ops"]), 2)

    def test_garbage_state_is_repaired(self):
        state = {"modules": "мусор", "moodLog": {}, "habits": 5, "habitLog": None}
        ai.apply_draft(state, parse("настроение 5 и почитал"))
        self.assertIsInstance(state["modules"], dict)
        self.assertIsInstance(state["moodLog"], list)
        self.assertIsInstance(state["habits"], list)

    def test_state_is_json_serializable(self):
        state = {}
        ai.apply_draft(state, parse(
            "голова болит, температура 38, потратил 500 на еду, сделал 10 отжиманий, "
            "настроение 5, выпил 2 литра воды, вешу 80, съел тарелку борща, "
            "хочу выучить испанский, как прошел день: хорошо"))
        json.dumps(state, ensure_ascii=False)


class TestDescriptions(unittest.TestCase):
    def test_empty(self):
        self.assertEqual(ai.describe(parse("привет")), [])

    def test_lines(self):
        rows = ai.describe(parse("голова болит и сделал 10 отжиманий"))
        self.assertTrue(rows[0].startswith("Понял (за "))
        self.assertEqual(len(rows), 3)

    def test_html_escaped(self):
        # Пользовательский текст не должен попадать в разметку как HTML.
        draft = parse("<b>привет</b> голова болит")
        draft.items["diary_note"] = ["<script>alert(1)</script>"]
        out = ai.summary_html(draft)
        self.assertNotIn("<script>", out)
        self.assertNotIn("<b>привет", out)

    def test_help_text(self):
        self.assertIn("Сохранить", ai.help_text_html())


class TestContentIntegrity(unittest.TestCase):
    """Словари помощника должны совпадать со словарями приложения."""

    def test_every_symptom_has_human_name(self):
        for key, _ in ai.SYMPTOMS:
            self.assertIn(key, ai.SYMPTOM_NAMES, "нет названия для %s" % key)

    def test_habit_ids_unique(self):
        keys = [k for k, _, _ in ai.DEFAULT_HABITS]
        self.assertEqual(len(keys), len(set(keys)))

    def test_aliases_reference_known_habits(self):
        known = ai.known_habit_ids()
        for key in ai.HABIT_ALIASES:
            self.assertIn(key, known)

    def test_categories_match_frontend_names(self):
        # Названия категорий обязаны совпадать с finance.js — иначе модуль
        # отбросит операцию и трата «потеряется».
        expected = {"food", "groceries", "transport", "housing", "health", "sport",
                    "study", "clothes", "tech", "fun", "subs", "comm", "gifts", "other"}
        self.assertEqual(ai.known_expense_categories(), expected)

    def test_income_categories(self):
        self.assertEqual(ai.known_income_categories(),
                         {"salary", "freelance", "gift", "debt", "other"})

    def test_disclaimer_mentions_doctor(self):
        self.assertIn("врач", ai.DISCLAIMER)


# --- новые типы фактов -----------------------------------------------------
#
# Ниже — проверки того, что помощник выучил: сон, шаги, чтение, учёбу,
# медитацию, курение, алкоголь, заметки, вопросы-подсказки, числа словами и
# время суток. Для каждого факта проверяются три вещи: что он опознан,
# что его человеческое описание понятно и что запись в состояние попадает
# в ту форму, которую ждёт фронтенд.


def _only(draft: ai.Draft, kind: str):
    """Единственный элемент раздела или None — удобно проверять без шума."""
    items = draft.items.get(kind) or []
    if len(items) != 1:
        return None
    return items[0]


class TestSleepFacts(unittest.TestCase):
    def test_hours(self):
        item = _only(parse("спал 7 часов"), "sleep")
        self.assertEqual(item["hours"], 7.0)

    def test_hours_with_comma(self):
        self.assertEqual(_only(parse("спал 7,5 часов"), "sleep")["hours"], 7.5)

    def test_slept_half_hour(self):
        self.assertEqual(_only(parse("поспал полтора часа"), "sleep")["hours"], 1.5)

    def test_slept_pair_of_hours(self):
        # «пару часов» — число словами, не провал разбора.
        self.assertEqual(_only(parse("спал пару часов"), "sleep")["hours"], 2.0)

    def test_bed_at_one_am(self):
        item = _only(parse("лёг в час ночи"), "sleep")
        self.assertEqual(item["bed"], "01:00")
        self.assertIsNone(item["hours"])

    def test_bed_words(self):
        self.assertEqual(_only(parse("лег спать в 23:30"), "sleep")["bed"], "23:30")

    def test_wake_time(self):
        self.assertEqual(_only(parse("проснулся в 6:30"), "sleep")["wake"], "06:30")

    def test_wake_words(self):
        self.assertEqual(_only(parse("встал в 7"), "sleep")["wake"], "07:00")

    def test_hours_from_bed_and_wake(self):
        item = _only(parse("лег спать в 23:30, проснулся в 6:30"), "sleep")
        self.assertEqual(item["bed"], "23:30")
        self.assertEqual(item["wake"], "06:30")
        self.assertEqual(item["hours"], 7.0)

    def test_no_sleep_at_all(self):
        item = _only(parse("не спал всю ночь"), "sleep")
        self.assertEqual(item["hours"], 0.0)

    def test_describe_sleep(self):
        rows = ai.describe(parse("спал 7 часов"))
        self.assertTrue(any("Сон" in row and "7" in row for row in rows))

    def test_apply_sleep_log(self):
        state: dict = {}
        applied = ai.apply_draft(state, parse("спал 7 часов"))
        self.assertEqual(applied.get("sleep"), 1)
        entry = state["sleepLog"][0]
        self.assertEqual(entry["date"], "2026-12-04")
        self.assertEqual(entry["hours"], 7.0)
        self.assertEqual(entry["quality"], 3)

    def test_apply_sleep_same_day_replaces(self):
        state: dict = {}
        ai.apply_draft(state, parse("спал 7 часов"))
        ai.apply_draft(state, parse("спал 8 часов"))
        self.assertEqual(len(state["sleepLog"]), 1)
        self.assertEqual(state["sleepLog"][0]["hours"], 8.0)

    def test_sleep_module_survives_sanitizer(self):
        # Верхние ключи, которых нет в whitelist, теряются; модуль должен
        # уцелеть — иначе шаги/чтение/учёба пропадут после записи ботом.
        from userstate import sanitize_state

        state: dict = {}
        ai.apply_draft(state, parse("спал 7 часов"))
        day = ai._day_key(TODAY)
        clean = sanitize_state(state)
        days = clean["modules"]["assistant"]["days"]
        self.assertIn(day, days)
        self.assertEqual(days[day]["sleep"][0]["hours"], 7.0)


class TestStepsFacts(unittest.TestCase):
    def test_steps_number(self):
        self.assertEqual(_only(parse("прошел 8000 шагов"), "steps")["steps"], 8000)

    def test_steps_thousands_words(self):
        self.assertEqual(_only(parse("прошел десять тысяч шагов"), "steps")["steps"], 10000)

    def test_steps_describe(self):
        rows = ai.describe(parse("прошел 8000 шагов"))
        self.assertTrue(any("шагов" in row for row in rows))

    def test_steps_apply(self):
        state: dict = {}
        ai.apply_draft(state, parse("прошел 8000 шагов"))
        day = ai._day_key(TODAY)
        self.assertEqual(state["modules"]["assistant"]["days"][day]["steps"], 8000)

    def test_steps_accumulate(self):
        state: dict = {}
        ai.apply_draft(state, parse("прошел 8000 шагов"))
        applied = ai.apply_draft(state, parse("прошёл ещё 2000 шагов"))
        day = ai._day_key(TODAY)
        self.assertEqual(state["modules"]["assistant"]["days"][day]["steps"], 10000)
        self.assertEqual(applied.get("steps"), 10000)


class TestReadingFacts(unittest.TestCase):
    def test_pages(self):
        self.assertEqual(_only(parse("прочитал 20 страниц"), "reading")["pages"], 20)

    def test_chapter(self):
        self.assertEqual(_only(parse("дочитал главу"), "reading")["pages"], 0)

    def test_minutes(self):
        self.assertEqual(_only(parse("читал 30 минут"), "reading")["minutes"], 30)

    def test_book_title_ignored_safely(self):
        draft = parse("прочитал 15 страниц")
        self.assertTrue(draft.items.get("reading"))

    def test_apply_reading(self):
        state: dict = {}
        applied = ai.apply_draft(state, parse("прочитал 20 страниц"))
        self.assertEqual(applied.get("reading"), 20)
        day = ai._day_key(TODAY)
        self.assertEqual(state["modules"]["assistant"]["days"][day]["reading"]["pages"], 20)

    def test_describe_reading(self):
        rows = ai.describe(parse("прочитал 20 страниц"))
        self.assertTrue(any("Чтение" in row for row in rows))


class TestStudyFacts(unittest.TestCase):
    def test_minutes_and_subject(self):
        item = _only(parse("учил английский 30 минут"), "study")
        self.assertEqual(item["minutes"], 30)
        self.assertEqual(item["subject"], "английский")

    def test_hours(self):
        self.assertEqual(_only(parse("занимался 2 часа"), "study")["minutes"], 120)

    def test_hour_word(self):
        self.assertEqual(_only(parse("учил математику час"), "study")["minutes"], 60)

    def test_apply_study(self):
        state: dict = {}
        applied = ai.apply_draft(state, parse("учил английский 30 минут"))
        self.assertEqual(applied.get("study"), 30)

    def test_describe_study(self):
        rows = ai.describe(parse("учил английский 30 минут"))
        self.assertTrue(any("Учёба" in row for row in rows))


class TestMeditationFacts(unittest.TestCase):
    def test_minutes(self):
        self.assertEqual(_only(parse("медитировал 10 минут"), "meditation")["minutes"], 10)

    def test_default_ten(self):
        self.assertEqual(_only(parse("помедитировал"), "meditation")["minutes"], 10)

    def test_apply_meditation(self):
        state: dict = {}
        ai.apply_draft(state, parse("медитировал 10 минут"))
        day = ai._day_key(TODAY)
        self.assertEqual(
            state["modules"]["assistant"]["days"][day]["meditation"]["minutes"], 10)
    def test_not_a_workout_digit_mistake(self):
        draft = parse("медитировал 10 минут")
        self.assertFalse(draft.items.get("workout"))


class TestSmokingAlcoholFacts(unittest.TestCase):
    def test_cigarettes(self):
        self.assertEqual(_only(parse("выкурил 3 сигареты"), "smoking")["count"], 3)

    def test_one_cigarette(self):
        self.assertEqual(_only(parse("покурил"), "smoking")["count"], 1)

    def test_pack(self):
        item = _only(parse("выкурил пачку"), "smoking")
        self.assertEqual(item["count"], 20)
        self.assertTrue(item["pack"])

    def test_smoking_habit_created(self):
        state: dict = {}
        ai.apply_draft(state, parse("выкурил 3 сигареты"))
        ids = {h["id"] for h in state["habits"]}
        self.assertIn("smoke", ids)

    def test_glass_of_wine(self):
        item = _only(parse("выпил бокал вина"), "alcohol")
        self.assertEqual(item["count"], 1)
        self.assertEqual(item["kind"], "вино")

    def test_two_shots_vodka(self):
        item = _only(parse("выпил 2 рюмки водки"), "alcohol")
        self.assertEqual(item["count"], 2)
        self.assertEqual(item["kind"], "водка")

    def test_water_is_not_alcohol(self):
        draft = parse("выпил 2 литра воды")
        self.assertFalse(draft.items.get("alcohol"))

    def test_alcohol_habit(self):
        state: dict = {}
        ai.apply_draft(state, parse("выпил бокал вина"))
        ids = {h["id"] for h in state["habits"]}
        self.assertIn("alcohol", ids)


class TestNoteFacts(unittest.TestCase):
    def test_note_prefix(self):
        self.assertEqual(_only(parse("заметка: купить лампочку"), "note"), "купить лампочку")

    def test_zapishi(self):
        self.assertEqual(_only(parse("запиши: позвонить маме"), "note"), "позвонить маме")

    def test_note_written_to_diary(self):
        state: dict = {}
        ai.apply_draft(state, parse("заметка: купить лампочку"))
        self.assertEqual(state["diary"][0]["text"], "купить лампочку")

    def test_note_escaped_in_html(self):
        html = ai.summary_html(parse("заметка: <b>a&b</b>"))
        self.assertIn("&lt;b&gt;", html)
        self.assertNotIn("<b>a&b</b>", html)

    def test_note_not_duplicated_into_diary_twice(self):
        state: dict = {}
        ai.apply_draft(state, parse("заметка: купить лампочку"))
        self.assertEqual(len(state["diary"]), 1)


class TestQuestionIntent(unittest.TestCase):
    def test_what_to_do_today(self):
        draft = parse("что мне сделать сегодня")
        self.assertEqual(draft.intent, "question")
        self.assertTrue(draft.items.get("notice"))

    def test_money_question(self):
        self.assertEqual(parse("как дела с деньгами").intent, "question")

    def test_capabilities_question(self):
        self.assertEqual(parse("что ты умеешь").intent, "question")

    def test_question_writes_nothing(self):
        state: dict = {}
        applied = ai.apply_draft(state, parse("что мне сделать сегодня"))
        for key in ("sleepLog", "habitLog", "workouts", "diary", "habits", "goals"):
            self.assertFalse(state.get(key), key)
        self.assertNotIn("sleep", applied)

    def test_question_answer_not_empty(self):
        rows = ai.describe(parse("что ты умеешь"))
        self.assertTrue(len(rows) >= 2)
        self.assertTrue(any(len(row) > 20 for row in rows))

    def test_is_question_helper(self):
        self.assertTrue(ai.is_question("Что умеешь?"))
        self.assertTrue(ai.is_question("почему болит голова"))
        self.assertFalse(ai.is_question("голова болит"))

    def test_is_question_words_without_question_mark(self):
        self.assertTrue(ai.is_question("почему болит голова"))

    def test_plain_sympathy_is_not_question(self):
        self.assertFalse(parse("привет").items)

    def test_question_does_not_break_fact(self):
        draft = parse("прочитал 20 страниц")
        self.assertNotEqual(draft.intent, "question")


class TestNumbersInWords(unittest.TestCase):
    def test_short_words(self):
        self.assertEqual(ai.to_number("два"), 2)
        self.assertEqual(ai.to_number("три"), 3)
        self.assertEqual(ai.to_number("пять"), 5)
        self.assertEqual(ai.to_number("семь"), 7)

    def test_fractions(self):
        self.assertEqual(ai.to_number("полтора"), 1.5)
        self.assertEqual(ai.to_number("четверть"), 0.25)

    def test_ten(self):
        self.assertEqual(ai.to_number("десяток"), 10)

    def test_couple(self):
        self.assertEqual(ai.to_number("пару"), 2)

    def test_hour_word(self):
        self.assertEqual(ai.to_number("час"), 1)

    def test_number_word_helper(self):
        self.assertTrue(ai.is_number_word("десять"))
        self.assertFalse(ai.is_number_word("вчера"))

    def test_vague_number_not_crash(self):
        self.assertIsNone(ai.to_number("много"))

    def test_weight_in_words(self):
        # Вес часто называют «семьдесят два» — слова обязаны складываться.
        self.assertEqual(ai.to_number("семьдесят"), 70)


class TestDayParts(unittest.TestCase):
    def test_morning(self):
        self.assertEqual(ai.day_part("утром болела голова"), "утро")

    def test_day(self):
        self.assertEqual(ai.day_part("днём ходил в зал"), "день")

    def test_evening(self):
        self.assertEqual(ai.day_part("вечером читал"), "вечер")

    def test_night(self):
        self.assertEqual(ai.day_part("ночью не спал"), "ночь")

    def test_week_mark(self):
        self.assertEqual(ai.day_part("на прошлой неделе бегал"), "прошлая неделя")

    def test_no_part(self):
        self.assertEqual(ai.day_part("голова болит"), "")

    def test_day_part_in_draft(self):
        draft = parse("утром болела голова")
        self.assertTrue(draft.items.get("day_part"))
        self.assertEqual(draft.day, TODAY)

    def test_week_mark_is_only_note(self):
        draft = parse("на прошлой неделе бегал")
        self.assertEqual(draft.items.get("period"), ["прошлая неделя"])

    def test_yesterday(self):
        draft = parse("вчера вечером болела голова")
        self.assertEqual(draft.day, dt.date(2026, 12, 3))

    def test_day_before_yesterday(self):
        draft = parse("позавчера выпил 2 литра воды")
        self.assertEqual(draft.day, dt.date(2026, 12, 2))


class TestExpandedVocabulary(unittest.TestCase):
    def test_symptoms_count(self):
        self.assertGreaterEqual(len(ai.SYMPTOMS), 350)

    def test_symptom_phrases_count(self):
        self.assertGreaterEqual(sum(len(p) for _, p in ai.SYMPTOMS), 1000)

    def test_symptom_everyday_phrases(self):
        cases = {
            "мурашки по телу": True,
            "заложило уши": True,
            "ломит спину": True,
            "першит в горле": True,
            "крутит живот": True,
            "не могу уснуть": True,
            "онемел палец": True,
            "режет в боку": True,
            "пульс частит": True,
            "сердце колотится": True,
        }
        for text, _ in cases.items():
            self.assertIn("symptom", parse(text).items, text)

    def test_negative_symptom(self):
        self.assertFalse(parse("голова не болит").items.get("symptom"))

    def test_food_count(self):
        self.assertGreaterEqual(len(ai.FOOD_HINTS), 120)

    def test_exercises_count(self):
        self.assertGreaterEqual(len(ai.EXERCISES), 40)

    def test_exercise_plank_minutes(self):
        item = _only(parse("стоял в планке 2 минуты"), "workout")
        self.assertIn("планк", item["name"])
        self.assertEqual(item["amount"], 2)
        self.assertEqual(item["unit"], "мин")

    def test_exercise_burpee(self):
        item = _only(parse("сделал 15 берпи"), "workout")
        self.assertEqual(item["amount"], 15)

    def test_exercise_press(self):
        item = _only(parse("покачал пресс 50 раз"), "workout")
        self.assertIn(item["name"], ("пресс", "скручивания"))

    def test_no_broken_glyphs(self):
        for key, phrases in ai.SYMPTOMS:
            for phrase in phrases:
                self.assertNotIn("\ufffd", phrase, key)


class TestRobustness(unittest.TestCase):
    def test_garbage_never_raises(self):
        samples = [
            "", "   ", "😀😀😀", "\u200b\u200b", "a" * ai.MAX_TEXT,
            "<script>alert(1)</script>", "'; DROP TABLE users; --",
            "{}{}{}", "\n\n\n", "!!!", "0" * 50, "спал " + "7" * 30,
            "прочитал -5 страниц", "выкурил 0 сигарет",
        ]
        for text in samples:
            draft = ai.parse(text)
            self.assertIsInstance(draft, ai.Draft, text)
            self.assertTrue(draft.text == text[: ai.MAX_TEXT] or draft.text == "")

    def test_queue_noise_stays_empty(self):
        for text in ("", "   ", "привет", "как дела", "<script>alert(1)</script>"):
            self.assertTrue(parse(text).empty, text)

    def test_apply_empty_draft_untouched(self):
        state = {"sleepLog": [{"date": "2026-12-01", "hours": 5}]}
        self.assertEqual(ai.apply_draft(state, parse("привет")), {})
        self.assertEqual(state["sleepLog"], [{"date": "2026-12-01", "hours": 5}])

    def test_html_escaped_summary(self):
        draft = parse("заметка: <img src=x onerror=alert(1)>")
        html = ai.summary_html(draft)
        self.assertNotIn("<img", html)
        self.assertIn("&lt;img", html)

    def test_day_key_is_sanitizer_safe(self):
        key = ai._day_key(TODAY)
        self.assertRegex(key, r"^[a-z][a-z0-9_]{0,40}$")

    def test_json_serializable_with_new_facts(self):
        state: dict = {}
        for text in ("спал 7 часов", "прошел 8000 шагов", "прочитал 20 страниц",
                     "учил английский 30 минут", "медитировал 10 минут",
                     "выкурил 3 сигареты", "выпил бокал вина",
                     "заметка: купить лампочку"):
            ai.apply_draft(state, parse(text))
        json.dumps(state, ensure_ascii=False)

    def test_state_for_storage_roundtrip(self):
        state: dict = {}
        ai.apply_draft(state, parse("спал 7 часов"))
        self.assertEqual(ai.state_for_storage(state), state)


if __name__ == "__main__":
    unittest.main()
