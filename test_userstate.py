"""Тесты серверного сохранения прогресса (userstate.py).

Проверяем два класса ошибок:
  1. ФУНКЦИОНАЛЬНЫЕ — состояние сохраняется, читается, сбрасывается;
  2. БЕЗОПАСНОСТЬ — присланный клиентом JSON не может протащить
     инъекцию, мусор, огромный объект или подделать XP.
"""

import json
import os
import unittest

os.environ.setdefault("BOT_TOKEN", "123456:TEST-TOKEN")
os.environ.setdefault("WEBAPP_URL", "https://test.example.com")

import userstate  # noqa: E402


class TestSanitizeState(unittest.TestCase):
    def test_clean_state_passes_through(self):
        raw = {
            "username": "Иван",
            "streak": 12,
            "sfx": False,
            "englishDay": 5,
            "selectedPillar": "body",
            "completedCourses": ["c_english"],
            "skills": ["Английский"],
        }
        out = userstate.sanitize_state(raw)
        self.assertEqual(out["username"], "Иван")
        self.assertEqual(out["streak"], 12)
        self.assertFalse(out["sfx"])
        self.assertEqual(out["englishDay"], 5)
        self.assertEqual(out["selectedPillar"], "body")
        self.assertEqual(out["completedCourses"], ["c_english"])

    def test_unknown_fields_dropped(self):
        out = userstate.sanitize_state({"username": "x", "evil": "drop table users",
                                        "__proto__": {"a": 1}, "hack": [1, 2]})
        self.assertNotIn("evil", out)
        self.assertNotIn("__proto__", out)
        self.assertNotIn("hack", out)

    def test_markup_stripped_from_username(self):
        out = userstate.sanitize_state({"username": '<script>alert(1)</script>Иван'})
        self.assertNotIn("<", out["username"])
        self.assertNotIn(">", out["username"])
        self.assertIn("Иван", out["username"])

    def test_username_truncated(self):
        out = userstate.sanitize_state({"username": "A" * 500})
        self.assertLessEqual(len(out["username"]), 40)

    def test_control_chars_removed(self):
        out = userstate.sanitize_state({"username": "a\x00b\x1bc"})
        self.assertNotIn("\x00", out["username"])
        self.assertNotIn("\x1b", out["username"])

    def test_numbers_clamped(self):
        out = userstate.sanitize_state({
            "streak": -999,
            "sfxVol": 99999,
            "musicVol": -50,
            "englishDay": -3,
        })
        self.assertEqual(out["streak"], 0)
        self.assertEqual(out["sfxVol"], 100)
        self.assertEqual(out["musicVol"], 0)
        self.assertEqual(out["englishDay"], 1)

    def test_nan_and_inf_handled(self):
        """NaN/Infinity в JSON — способ сломать расчёты на клиенте.

        Такие значения отбрасываются (поле не попадает в результат),
        а клиент применит свой дефолт.
        """
        out = userstate.sanitize_state({"streak": float("nan"),
                                        "sfxVol": float("inf"),
                                        "musicVol": float("-inf")})
        self.assertNotIn("streak", out)
        self.assertNotIn("sfxVol", out)
        self.assertNotIn("musicVol", out)

    def test_string_numbers_converted(self):
        out = userstate.sanitize_state({"streak": "42"})
        self.assertEqual(out["streak"], 42)

    def test_invalid_enum_rejected(self):
        out = userstate.sanitize_state({
            "selectedPillar": "<script>",
            "courseFilter": "evil",
            "lbFilter": "'; DROP TABLE users;--",
        })
        self.assertNotIn("selectedPillar", out)
        self.assertNotIn("courseFilter", out)
        self.assertNotIn("lbFilter", out)

    def test_valid_enum_accepted(self):
        for pillar in userstate.VALID_PILLARS:
            self.assertEqual(
                userstate.sanitize_state({"selectedPillar": pillar})["selectedPillar"],
                pillar,
            )

    def test_completed_courses_deduped_and_validated(self):
        out = userstate.sanitize_state({
            "completedCourses": ["c_english", "c_english", "<hack>", 123, "c_body"]
        })
        self.assertEqual(out["completedCourses"], ["c_english", "c_body"])

    def test_watched_videos_key_filtered(self):
        out = userstate.sanitize_state({"watchedVideos": {
            "c_english:d1": True,
            "<img>": True,
            "c_english:d2": "yes",   # не true
            "bad key": True,
        }})
        self.assertEqual(out["watchedVideos"], {"c_english:d1": True})

    def test_stats_only_known_pillars(self):
        out = userstate.sanitize_state({"stats": {
            "mind": {"xp": 500},
            "evil": {"xp": 999999},
        }})
        self.assertIn("mind", out["stats"])
        self.assertNotIn("evil", out["stats"])

    def test_stats_xp_non_negative(self):
        out = userstate.sanitize_state({"stats": {"mind": {"xp": -500}}})
        self.assertGreaterEqual(out["stats"]["mind"]["xp"], 0)

    def test_health_sanitised(self):
        out = userstate.sanitize_state({"health": {
            "sex": "m", "age": "30", "height": "180", "weight": "75", "lung": 4.5,
        }})
        self.assertEqual(out["health"]["sex"], "m")
        self.assertEqual(out["health"]["lung"], 4.5)
        # Вес, рост и возраст — то, что правит раздел «Здоровье → Данные».
        # Раньше тест проверял только sex/lung, поэтому их потеря в фильтре
        # осталась бы незамеченной.
        self.assertEqual(out["health"]["age"], "30")
        self.assertEqual(out["health"]["height"], "180")
        self.assertEqual(out["health"]["weight"], "75")

    def test_health_weight_height_age_survive_roundtrip(self):
        """Сохранённый профиль доезжает до хранилища в обоих местах.

        health2.js пишет вес/рост/возраст и в root.health, и в
        modules.health2.profile. Сервер должен сохранить оба места:
        иначе после перезагрузки/синхронизации экран «Данные» показывает
        старые значения.
        """
        raw = {
            "health": {"sex": "f", "age": "29", "height": "182", "weight": "78.5"},
            "modules": {
                "health2": {
                    "ver": 1,
                    "profile": {
                        "weight": "78.5", "height": "182", "age": "29",
                        "sex": "f", "temp": "36.6", "steps": 4200,
                        "stepsDate": "11.12.2026",
                    },
                },
            },
        }
        out = userstate.sanitize_state(raw)
        self.assertEqual(out["health"]["weight"], "78.5")
        self.assertEqual(out["health"]["height"], "182")
        self.assertEqual(out["health"]["age"], "29")
        profile = out["modules"]["health2"]["profile"]
        self.assertEqual(profile["weight"], "78.5")
        self.assertEqual(profile["height"], "182")
        self.assertEqual(profile["age"], "29")
        self.assertEqual(profile["sex"], "f")

    def test_health_bad_sex_rejected(self):
        out = userstate.sanitize_state({"health": {"sex": "xyz"}})
        self.assertEqual(out["health"]["sex"], "")

    def test_bp_log_sanitised(self):
        out = userstate.sanitize_state({"bpLog": [
            {"sys": 120, "dia": 80, "pulse": 70, "date": "01.12", "time": "10:00"},
            "not a dict",
            {"sys": -5, "dia": 9999, "pulse": 0, "date": "", "time": ""},
        ]})
        self.assertEqual(len(out["bpLog"]), 2)
        self.assertGreaterEqual(out["bpLog"][1]["sys"], 0)
        self.assertLessEqual(out["bpLog"][1]["dia"], 200)

    def test_records_numeric(self):
        out = userstate.sanitize_state({"records": {"pushups": 25, "bad-key": 5}})
        self.assertEqual(out["records"], {"pushups": 25})

    def test_non_dict_input_returns_empty(self):
        for bad in (None, [], "string", 42, True):
            self.assertEqual(userstate.sanitize_state(bad), {})

    def test_result_is_json_serialisable(self):
        out = userstate.sanitize_state({"username": "x", "streak": 1, "bpLog": []})
        json.dumps(out)  # не должно бросить


class TestFakeDBRoundtrip(unittest.TestCase):
    """Сохранение/чтение/удаление на фейковой БД."""

    def setUp(self):
        import contextlib
        from unittest import mock

        self.rows = {}

        class Cur:
            def __init__(self, rows):
                self.rows = rows
                self._r = []

            def execute(self, sql, params=()):
                s = " ".join(sql.split())
                self._r = []
                if s.startswith("INSERT INTO users"):
                    pass
                elif s.startswith("INSERT INTO user_state"):
                    tg, payload, now = params
                    self.rows[tg] = {"state": payload, "updated_at": now}
                elif s.startswith("SELECT state"):
                    row = self.rows.get(params[0])
                    self._r = [row] if row else []
                elif s.startswith("DELETE FROM user_state"):
                    self.rows.pop(params[0], None)
                else:
                    raise AssertionError(f"неожиданный запрос: {s[:60]}")

            def fetchone(self):
                return self._r[0] if self._r else None

            def close(self):
                pass

        class Conn:
            def __init__(self, rows):
                self.rows = rows

            def commit(self):
                pass

            def rollback(self):
                pass

            def close(self):
                pass

            def cursor(self, cursor_factory=None):
                return Cur(self.rows)

        @contextlib.contextmanager
        def fake_connection():
            yield Conn(self.rows)

        self._patch = mock.patch.object(userstate.subscriptions, "connection",
                                        fake_connection)
        self._patch.start()
        self.addCleanup(self._patch.stop)

    def test_save_and_load(self):
        userstate.save_state(1, "tester", {"username": "Иван", "streak": 5})
        got = userstate.get_state(1)
        self.assertIsNotNone(got)
        self.assertEqual(got["state"]["username"], "Иван")
        self.assertEqual(got["state"]["streak"], 5)

    def test_load_missing_returns_none(self):
        self.assertIsNone(userstate.get_state(404))

    def test_reset_removes(self):
        userstate.save_state(1, "t", {"username": "x"})
        userstate.delete_state(1)
        self.assertIsNone(userstate.get_state(1))

    def test_sanitisation_bounds_state_size(self):
        """Главная защита от раздувания — не исключение в save_state,
        а сама санитизация: она режет списки и длины строк, поэтому даже
        максимально «набитое» состояние укладывается в лимит БД.

        Проверяем именно это свойство.
        """
        import json as _json
        huge = {
            "bpLog": [{"sys": 100 + i % 100, "dia": 60 + i % 60,
                       "pulse": 60 + i % 100, "date": "x" * 20, "time": "y" * 20}
                      for i in range(5000)],
            "skills": [f"Навык{i}" + "z" * 500 for i in range(5000)],
            "watchedVideos": {f"c_x:d{i}": True for i in range(5000)},
            "completedCourses": ["c_" + "a" * 200 for _ in range(5000)],
        }
        clean = userstate.sanitize_state(huge)
        size = len(_json.dumps(clean, ensure_ascii=False,
                               separators=(",", ":")).encode("utf-8"))
        self.assertLessEqual(
            size, userstate.MAX_STATE_BYTES,
            f"санитизация пропустила {size} байт при лимите {userstate.MAX_STATE_BYTES}",
        )

    def test_save_rejects_state_above_limit(self):
        """Если лимит когда-нибудь всё же будет превышен — save_state
        обязан отказать, а не записать в БД (там то же ограничение)."""
        original_max = userstate.MAX_STATE_BYTES
        try:
            userstate.MAX_STATE_BYTES = 10   # искусственно жёсткий лимит
            with self.assertRaises(ValueError):
                userstate.save_state(1, "t", {"username": "Иван"})
        finally:
            userstate.MAX_STATE_BYTES = original_max

    def test_normal_state_size_accepted(self):
        """Обычное состояние не должно упираться в лимит."""
        normal = {
            "username": "Иван",
            "streak": 30,
            "skills": ["Английский", "Медитация"],
            "bpLog": [{"sys": 120, "dia": 80, "pulse": 70,
                       "date": "01.12", "time": "10:00"}] * 20,
            "completedCourses": ["c_english"],
        }
        result = userstate.save_state(1, "t", normal)
        self.assertEqual(result["state"]["username"], "Иван")

    def test_save_returns_sanitised(self):
        result = userstate.save_state(1, "t", {"username": "<b>x</b>"})
        self.assertNotIn("<", result["state"]["username"])


class TestNewModulesState(unittest.TestCase):
    """Поля новых модулей: интересы, работа, сон, задания, достижения."""

    def test_interests_filtered(self):
        out = userstate.sanitize_state(
            {"interests": ["sport", "tech", "нет-такого", 42, "sport"]})
        self.assertEqual(out["interests"], ["sport", "tech"])

    def test_work_truncated_and_cleaned(self):
        out = userstate.sanitize_state({"work": "<b>разработчик</b>"})
        self.assertNotIn("<", out["work"])
        self.assertLessEqual(len(out["work"]), 60)

    def test_sleep_log_validated(self):
        out = userstate.sanitize_state({"sleepLog": [
            {"bed": "23:30", "wake": "07:00", "quality": 4, "hours": 7.5, "date": "02.12.2026"},
            {"bed": "x", "wake": "y", "quality": 99, "hours": -5, "date": "01.12.2026"},
            "мусор",
        ]})
        self.assertEqual(len(out["sleepLog"]), 1)
        self.assertEqual(out["sleepLog"][0]["hours"], 7.5)
        self.assertEqual(out["sleepLog"][0]["quality"], 4)

    def test_sleep_quality_clamped(self):
        out = userstate.sanitize_state({"sleepLog": [
            {"bed": "23:00", "wake": "07:00", "quality": 99, "hours": 8, "date": "02.12"}
        ]})
        self.assertLessEqual(out["sleepLog"][0]["quality"], 5)

    def test_quests_validated(self):
        out = userstate.sanitize_state({"quests": {
            "date": "02.12.2026", "done": ["course", "sleep", "__bad__"], "claimed": "yes"}})
        self.assertEqual(out["quests"]["done"], ["course", "sleep"])
        self.assertFalse(out["quests"]["claimed"])

    def test_achievements_validated(self):
        out = userstate.sanitize_state(
            {"achievements": ["first_course", "__bad__", "xp1000", "first_course"]})
        self.assertEqual(out["achievements"], ["first_course", "xp1000"])

    def test_all_new_fields_survive_roundtrip(self):
        raw = {
            "interests": ["sport", "money"],
            "work": "аналитик",
            "sleepLog": [{"bed": "23:00", "wake": "07:00", "quality": 5,
                          "hours": 8, "date": "02.12.2026"}],
            "quests": {"date": "02.12.2026", "done": ["course"], "claimed": False},
            "achievements": ["streak3"],
        }
        out = userstate.sanitize_state(raw)
        for key in ("interests", "work", "sleepLog", "quests", "achievements"):
            self.assertIn(key, out, f"поле {key} потерялось")


class TestCourseProgress(unittest.TestCase):
    """Прогресс модулей: без него при входе с другого устройства все
    модули снова закрыты, хотя на этом устройстве они пройдены."""

    def test_progress_survives(self):
        out = userstate.sanitize_state(
            {"courseProgress": {"c_mnemonics": {"done": [0, 1], "cur": 2}}})
        self.assertEqual(out["courseProgress"]["c_mnemonics"],
                         {"done": [0, 1], "cur": 2})

    def test_bad_course_ids_dropped(self):
        out = userstate.sanitize_state({"courseProgress": {
            "c_ok": {"done": [0], "cur": 1},
            "<script>": {"done": [0], "cur": 1},
            "A": {"done": [0], "cur": 1},
            "c_ok2": {"done": [0], "cur": 1},
        }})
        self.assertEqual(sorted(out["courseProgress"]), ["c_ok", "c_ok2"])

    def test_indices_validated(self):
        out = userstate.sanitize_state({"courseProgress": {
            "c_x": {"done": [0, 1, 500, -1, "2", 3.5, True], "cur": 999}}})
        entry = out["courseProgress"]["c_x"]
        self.assertEqual(entry["done"], [0, 1])
        # cur вне диапазона приводится к нулю
        self.assertEqual(entry["cur"], 0)

    def test_duplicates_removed(self):
        out = userstate.sanitize_state({"courseProgress": {
            "c_x": {"done": [2, 2, 0, 0], "cur": 1}}})
        self.assertEqual(out["courseProgress"]["c_x"]["done"], [2, 0])

    def test_non_dict_entries_skipped(self):
        out = userstate.sanitize_state({"courseProgress": {
            "c_x": "мусор", "c_y": [1, 2], "c_z": {"done": "нет"}}})
        self.assertEqual(out["courseProgress"], {})

    def test_size_bounded(self):
        many = {f"c_{i:04d}": {"done": list(range(200)), "cur": 0} for i in range(500)}
        out = userstate.sanitize_state({"courseProgress": many})
        self.assertLessEqual(len(out["courseProgress"]), 200)


class TestGoalsState(unittest.TestCase):
    """Цели: год / месяц / день."""

    def test_goal_survives(self):
        out = userstate.sanitize_state({"goals": [{
            "id": "g1", "title": "Пробежать 10 км", "horizon": "year",
            "done": False, "note": "к лету", "due": "2027-06-01",
            "parentId": None, "createdAt": "2026-12-03",
        }]})
        g = out["goals"][0]
        self.assertEqual(g["title"], "Пробежать 10 км")
        self.assertEqual(g["horizon"], "year")

    def test_bad_horizon_dropped(self):
        out = userstate.sanitize_state({"goals": [
            {"id": "g1", "title": "A", "horizon": "week"},
            {"id": "g2", "title": "B", "horizon": "day"},
        ]})
        self.assertEqual([g["id"] for g in out["goals"]], ["g2"])

    def test_empty_title_dropped(self):
        out = userstate.sanitize_state({"goals": [
            {"id": "g1", "title": "   ", "horizon": "day"},
            {"id": "g2", "title": "Есть", "horizon": "day"},
        ]})
        self.assertEqual(len(out["goals"]), 1)

    def test_title_truncated(self):
        out = userstate.sanitize_state({"goals": [
            {"id": "g1", "title": "я" * 500, "horizon": "day"}]})
        self.assertLessEqual(len(out["goals"][0]["title"]), 120)

    def test_xss_stripped_from_title(self):
        out = userstate.sanitize_state({"goals": [{
            "id": "g1", "title": "<script>alert(1)</script>", "horizon": "day"}]})
        self.assertNotIn("<", out["goals"][0]["title"])
        self.assertNotIn(">", out["goals"][0]["title"])

    def test_orphan_parent_reset(self):
        out = userstate.sanitize_state({"goals": [{
            "id": "g1", "title": "Месяц", "horizon": "month",
            "parentId": "не-существует"}]})
        self.assertIsNone(out["goals"][0]["parentId"])

    def test_duplicate_ids_dropped(self):
        out = userstate.sanitize_state({"goals": [
            {"id": "g1", "title": "A", "horizon": "day"},
            {"id": "g1", "title": "B", "horizon": "day"},
        ]})
        self.assertEqual(len(out["goals"]), 1)

    def test_done_is_strict_bool(self):
        out = userstate.sanitize_state({"goals": [
            {"id": "g1", "title": "A", "horizon": "day", "done": "да"}]})
        self.assertIs(out["goals"][0]["done"], False)


class TestDiaryState(unittest.TestCase):
    """Личный дневник."""

    def test_entry_survives(self):
        out = userstate.sanitize_state({"diary": [{
            "date": "2026-12-03", "text": "Сегодня было хорошо",
            "mood": 8, "tags": ["спорт", "работа"]}]})
        self.assertEqual(out["diary"][0]["text"], "Сегодня было хорошо")
        self.assertEqual(out["diary"][0]["mood"], 8)
        self.assertEqual(out["diary"][0]["tags"], ["спорт", "работа"])

    def test_bad_date_dropped(self):
        out = userstate.sanitize_state({"diary": [
            {"date": "3 декабря", "text": "A"},
            {"date": "2026-13-99", "text": "B"},
            {"date": "2026-12-03", "text": "C"},
        ]})
        self.assertEqual([d["date"] for d in out["diary"]], ["2026-12-03"])

    def test_duplicate_dates_keep_last(self):
        out = userstate.sanitize_state({"diary": [
            {"date": "2026-12-03", "text": "старое"},
            {"date": "2026-12-03", "text": "новое"},
        ]})
        self.assertEqual(len(out["diary"]), 1)
        self.assertEqual(out["diary"][0]["text"], "новое")

    def test_text_truncated(self):
        out = userstate.sanitize_state({"diary": [
            {"date": "2026-12-03", "text": "я" * 5000}]})
        self.assertLessEqual(len(out["diary"][0]["text"]), 2000)

    def test_html_stripped_from_diary(self):
        out = userstate.sanitize_state({"diary": [{
            "date": "2026-12-03",
            "text": "<img src=x onerror=alert(1)>текст"}]})
        self.assertNotIn("<", out["diary"][0]["text"])
        self.assertIn("текст", out["diary"][0]["text"])

    def test_mood_out_of_range_null(self):
        out = userstate.sanitize_state({"diary": [
            {"date": "2026-12-03", "text": "A", "mood": 99}]})
        self.assertEqual(out["diary"][0]["mood"], 10)

    def test_tags_bounded(self):
        out = userstate.sanitize_state({"diary": [{
            "date": "2026-12-03", "text": "A",
            "tags": [f"t{i}" for i in range(50)]}]})
        self.assertLessEqual(len(out["diary"][0]["tags"]), 8)

    def test_newlines_preserved(self):
        """Дневник — свободный текст с абзацами.

        Раньше _text() вырезал все непечатаемые символы вместе с \\n,
        и запись «Строка 1 / Строка 2» слипалась в «Строка 1Строка 2»
        при открытии на другом устройстве.
        """
        out = userstate.sanitize_state({"diary": [{
            "date": "2026-12-03",
            "text": "Первый абзац.\nВторой абзац.\n\nТретий."}]})
        text = out["diary"][0]["text"]
        self.assertIn("\n", text)
        self.assertEqual(text.count("\n"), 3)

    def test_crlf_normalised(self):
        out = userstate.sanitize_state({"diary": [{
            "date": "2026-12-03", "text": "a\r\nb\rc"}]})
        self.assertEqual(out["diary"][0]["text"], "a\nb\nc")

    def test_many_blank_lines_collapsed(self):
        out = userstate.sanitize_state({"diary": [{
            "date": "2026-12-03", "text": "a\n\n\n\n\n\nb"}]})
        self.assertEqual(out["diary"][0]["text"], "a\n\nb")

    def test_xss_still_stripped_with_newlines(self):
        out = userstate.sanitize_state({"diary": [{
            "date": "2026-12-03",
            "text": "<script>alert(1)</script>\nтекст"}]})
        text = out["diary"][0]["text"]
        self.assertNotIn("<script>", text)
        self.assertIn("\nтекст", text)

    def test_other_fields_stay_single_line(self):
        """Работа, имя и прочие короткие поля не должны содержать переносов."""
        out = userstate.sanitize_state({"work": "офис\nвторой этаж"})
        self.assertNotIn("\n", out["work"])


class TestMoodState(unittest.TestCase):
    """График настроения."""

    def test_entry_survives(self):
        out = userstate.sanitize_state({"moodLog": [{
            "date": "2026-12-03", "score": 7, "note": "нормально",
            "energy": 4, "anxiety": 2}]})
        entry = out["moodLog"][0]
        self.assertEqual(entry["score"], 7)
        self.assertEqual(entry["energy"], 4)

    def test_score_clamped(self):
        out = userstate.sanitize_state({"moodLog": [
            {"date": "2026-12-03", "score": 99}]})
        self.assertEqual(out["moodLog"][0]["score"], 10)

    def test_score_required(self):
        out = userstate.sanitize_state({"moodLog": [
            {"date": "2026-12-03"}, {"date": "2026-12-04", "score": 5}]})
        self.assertEqual(len(out["moodLog"]), 1)

    def test_bad_date_dropped(self):
        out = userstate.sanitize_state({"moodLog": [
            {"date": "вчера", "score": 5}]})
        self.assertEqual(out["moodLog"], [])


class TestHabitsState(unittest.TestCase):
    """Вредные привычки."""

    def test_habit_survives(self):
        out = userstate.sanitize_state({"habits": [{
            "id": "h1", "name": "Сигареты", "kind": "bad",
            "unit": "шт", "dailyLimit": 5, "costPerUnit": 20,
            "startedAt": "2026-12-01", "quitDate": None}]})
        h = out["habits"][0]
        self.assertEqual(h["name"], "Сигареты")
        self.assertEqual(h["kind"], "bad")
        self.assertEqual(h["costPerUnit"], 20)

    def test_kind_normalised(self):
        out = userstate.sanitize_state({"habits": [
            {"id": "h1", "name": "A", "kind": "weird"}]})
        self.assertEqual(out["habits"][0]["kind"], "bad")

    def test_empty_name_dropped(self):
        out = userstate.sanitize_state({"habits": [
            {"id": "h1", "name": ""}, {"id": "h2", "name": "Есть"}]})
        self.assertEqual(len(out["habits"]), 1)

    def test_log_filtered_by_habit(self):
        out = userstate.sanitize_state({
            "habits": [{"id": "h1", "name": "A"}],
            "habitLog": [
                {"date": "2026-12-03", "habitId": "h1", "count": 2},
                {"date": "2026-12-03", "habitId": "ghost", "count": 5},
            ],
        })
        self.assertEqual(len(out["habitLog"]), 1)
        self.assertEqual(out["habitLog"][0]["habitId"], "h1")

    def test_count_bounded(self):
        out = userstate.sanitize_state({
            "habits": [{"id": "h1", "name": "A"}],
            "habitLog": [{"date": "2026-12-03", "habitId": "h1", "count": 99999}],
        })
        self.assertLessEqual(out["habitLog"][0]["count"], 1000)

    def test_cost_bounded(self):
        out = userstate.sanitize_state({"habits": [
            {"id": "h1", "name": "A", "costPerUnit": 10**9}]})
        self.assertLessEqual(out["habits"][0]["costPerUnit"], 100000)

    def test_xss_stripped_from_name(self):
        out = userstate.sanitize_state({"habits": [{
            "id": "h1", "name": "<script>x</script>"}]})
        self.assertNotIn("<", out["habits"][0]["name"])


class TestConsentState(unittest.TestCase):
    """Согласие на обработку персональных данных."""

    def test_consent_survives(self):
        out = userstate.sanitize_state({"consent": {
            "accepted": True, "version": 1, "acceptedAt": "2026-12-03T10:00:00Z"}})
        self.assertTrue(out["consent"]["accepted"])
        self.assertEqual(out["consent"]["version"], 1)

    def test_accepted_strict_bool(self):
        out = userstate.sanitize_state({"consent": {"accepted": "да", "version": 1}})
        self.assertIs(out["consent"]["accepted"], False)

    def test_version_bounded(self):
        out = userstate.sanitize_state({"consent": {"accepted": True, "version": 10**9}})
        self.assertLessEqual(out["consent"]["version"], 1000)


class TestLastReminder(unittest.TestCase):
    """Дата напоминания должна переживать сохранение из приложения.

    Поле пишет бот через jsonb_set, но состояние перезаписывает приложение
    целиком. Без сохранения здесь поле исчезало, и напоминание приходило
    повторно в тот же день.
    """

    def test_last_reminder_survives(self):
        out = userstate.sanitize_state({"lastReminder": "2026-12-03", "goals": []})
        self.assertEqual(out["lastReminder"], "2026-12-03")

    def test_garbage_date_dropped(self):
        self.assertNotIn("lastReminder", userstate.sanitize_state({"lastReminder": "вчера"}))
        self.assertNotIn("lastReminder", userstate.sanitize_state({"lastReminder": "2026-13-99"}))
        self.assertNotIn("lastReminder", userstate.sanitize_state({"lastReminder": 12345}))


class TestCoachDoneLog(unittest.TestCase):
    """Отметки плана коуча должны переживать сохранение состояния.

    Раньше они жили только в localStorage: сервер поле не знал, поэтому
    после перезахода (или на другом устройстве) галочки сбрасывались и коуч
    снова предлагал те же задания.
    """

    def test_marks_survive_roundtrip(self):
        raw = {"coachDoneLog": {
            "2026-12-11": {
                "ids": {"cb1a2b3c4d": True, "cb9f8e7d6c": True},
                "xp": {"cb1a2b3c4d": 20},
                "blocks": [{"id": "cb1a2b3c4d", "title": "Прогулка",
                            "kind": "body", "time": "09:00",
                            "duration": 20, "xp": 20}],
                "total": 5, "closed": False,
                "at": "2026-12-11T09:30:00Z",
            }
        }}
        out = userstate.sanitize_state(raw)
        row = out["coachDoneLog"]["2026-12-11"]
        self.assertIs(row["ids"]["cb1a2b3c4d"], True)
        self.assertEqual(row["xp"]["cb1a2b3c4d"], 20)
        self.assertEqual(row["total"], 5)
        self.assertEqual(row["blocks"][0]["title"], "Прогулка")

    def test_garbage_dropped(self):
        out = userstate.sanitize_state({"coachDoneLog": {
            "вчера": {"ids": {"cb1": True}},
            "2026-12-11": {
                "ids": {"<script>": True, "cbzz": "yes"},
                "blocks": [{"id": "evil", "title": "x"}],
                "total": 10**9,
            },
        }})
        log = out["coachDoneLog"]
        self.assertNotIn("вчера", log)
        self.assertEqual(log["2026-12-11"]["ids"], {})
        self.assertEqual(log["2026-12-11"]["blocks"], [])
        self.assertLessEqual(log["2026-12-11"]["total"], 200)

    def test_empty_log_omitted(self):
        self.assertNotIn("coachDoneLog", userstate.sanitize_state({"coachDoneLog": {}}))


class TestAllModulesRoundtrip(unittest.TestCase):
    """Главная проверка: данные всех новых модулей не теряются."""

    def test_everything_survives(self):
        raw = {
            "goals": [{"id": "g1", "title": "Цель", "horizon": "year",
                       "done": True, "note": "n", "due": "2027-01-01"}],
            "diary": [{"date": "2026-12-03", "text": "Запись", "mood": 7,
                       "tags": ["тег"]}],
            "moodLog": [{"date": "2026-12-03", "score": 8, "note": "ok",
                         "energy": 4, "anxiety": 2}],
            "habits": [{"id": "h1", "name": "Привычка", "kind": "bad",
                        "unit": "шт", "costPerUnit": 10}],
            "habitLog": [{"date": "2026-12-03", "habitId": "h1", "count": 1}],
            "consent": {"accepted": True, "version": 1, "acceptedAt": "2026-12-03"},
        }
        out = userstate.sanitize_state(raw)
        for key in ("goals", "diary", "moodLog", "habits", "habitLog", "consent"):
            self.assertIn(key, out, f"поле {key} потерялось")
            self.assertTrue(out[key], f"поле {key} пустое после сохранения")

    def test_realistic_state_fits_limit(self):
        """Полный набор данных пользователя должен влезать в лимит."""
        raw = {
            "goals": [{"id": f"g{i}", "title": "Цель " + "я" * 60,
                       "horizon": "day", "due": "2026-12-03"} for i in range(40)],
            "diary": [{"date": f"2026-11-{d:02d}", "text": "я" * 400,
                       "mood": 5, "tags": ["a", "b", "c"]} for d in range(1, 31)],
            "moodLog": [{"date": f"2026-11-{d:02d}", "score": 6,
                         "note": "заметка"} for d in range(1, 31)],
            "habits": [{"id": f"h{i}", "name": "Привычка", "kind": "bad",
                        "costPerUnit": 10} for i in range(5)],
            "habitLog": [{"date": f"2026-11-{d:02d}", "habitId": "h0",
                          "count": 2} for d in range(1, 31)],
            "consent": {"accepted": True, "version": 1},
        }
        clean = userstate.sanitize_state(raw)
        payload = json.dumps(clean, ensure_ascii=False, separators=(",", ":"))
        size = len(payload.encode("utf-8"))
        self.assertLess(size, userstate.MAX_STATE_BYTES,
                        f"типичное состояние {size} байт не влезает в лимит")


if __name__ == "__main__":
    unittest.main(verbosity=2)
