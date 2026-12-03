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
        обязан отказать, а не записать в БД (там ограничение на 64 КБ)."""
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


if __name__ == "__main__":
    unittest.main(verbosity=2)
