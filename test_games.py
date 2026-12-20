"""Тесты раздела «Развивающие игры» (чистая логика + сессия памяти)."""

from __future__ import annotations

import random
import re
import unittest
from types import SimpleNamespace

import games


class TestMemoryLogic(unittest.TestCase):
    def test_round_has_six_unique_words_and_four_lures(self):
        words, lures = games.make_memory_round(random.Random(1))
        self.assertEqual(len(words), 6)
        self.assertEqual(len(set(words)), 6)
        self.assertEqual(len(lures), 4)
        self.assertFalse(set(words) & set(lures))

    def test_grade_recall_ignores_order_case_and_punctuation(self):
        hits, missed = games.grade_recall(
            ["ёж", "берег", "море"], "МОРЕ, ЁЖ! берег"
        )
        self.assertEqual(set(hits), {"ёж", "берег", "море"})
        self.assertEqual(missed, [])

    def test_grade_recall_reports_missed_without_extras(self):
        hits, missed = games.grade_recall(
            ["берег", "ветер", "море"], "ветер, облако, лес"
        )
        self.assertEqual(hits, ["ветер"])
        self.assertEqual(missed, ["берег", "море"])

    def test_empty_answer_loses_all(self):
        words = ["берег", "ветер"]
        hits, missed = games.grade_recall(words, "")
        self.assertEqual(hits, [])
        self.assertEqual(missed, words)


class TestNBackLogic(unittest.TestCase):
    def test_sequence_shape_and_matches(self):
        seq = games.make_nback_sequence(12, random.Random(3))
        self.assertEqual(len(seq), 12)
        self.assertTrue(set(seq) <= set(games.NBACK_LETTERS))
        matches = sum(1 for i in range(2, len(seq)) if games.nback_is_match(seq, i))
        self.assertGreaterEqual(matches, 3)

    def test_first_two_trials_are_not_scored(self):
        seq = ["К", "К", "К"]
        self.assertFalse(games.nback_is_match(seq, 0))
        self.assertFalse(games.nback_is_match(seq, 1))
        self.assertTrue(games.nback_is_match(seq, 2))


class TestStroopLogic(unittest.TestCase):
    def test_trials_are_mostly_incongruent(self):
        trials = games.make_stroop_trials(10, random.Random(4))
        self.assertEqual(len(trials), 10)
        incongruent = sum(1 for w, ink in trials if w != ink)
        self.assertEqual(incongruent, 8)
        for word, ink in trials:
            self.assertIn(word, range(len(games.COLORS)))
            self.assertIn(ink, range(len(games.COLORS)))


class TestMathLogic(unittest.TestCase):
    def test_each_trial_has_correct_answer_and_four_options(self):
        trials = games.make_math_trials(10, random.Random(5))
        self.assertEqual(len(trials), 10)
        for trial in trials:
            self.assertEqual(len(trial["options"]), 4)
            self.assertEqual(len(set(trial["options"])), 4)
            self.assertIn(trial["answer"], trial["options"])
            a, op, b = re.match(r"(\d+) ([+−×]) (\d+)", trial["q"]).groups()
            a, b = int(a), int(b)
            expected = {"+": a + b, "−": a - b, "×": a * b}[op]
            self.assertEqual(trial["answer"], expected)


class TestMenuAndCards(unittest.TestCase):
    def test_menu_lists_all_games_and_is_honest(self):
        text = games.menu_text()
        for key, game in games.GAMES.items():
            self.assertIn(game["label"], text)
            self.assertIsNotNone(games.intro_text(key))
        self.assertIn("near transfer", text)
        self.assertIn("не доказан", text)

    def test_keyboards_have_expected_callbacks(self):
        buttons = [
            b.callback_data
            for row in games.menu_kb().inline_keyboard
            for b in row
        ]
        for key in games.GAMES:
            self.assertIn(f"game:start:{key}", buttons)
        self.assertIn("game:science", buttons)
        self.assertIn("help", buttons)
        self.assertIn("game:begin:memory", [
            b.callback_data
            for row in games.intro_kb("memory").inline_keyboard
            for b in row
        ])

    def test_science_text_has_citations_and_limits(self):
        text = games.science_text()
        self.assertIn("Roediger", text)
        self.assertIn("Jaeggi", text)
        self.assertIn("Stroop", text)
        self.assertIn("near transfer", text)


class TestSessionsAndText(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        games.SESSIONS.clear()

    def tearDown(self):
        games.SESSIONS.clear()

    def test_session_roundtrip_and_expiry(self):
        uid = 101
        games.set_session(uid, {"game": "memory", "phase": "show", "words": ["лес"]})
        self.assertIsNotNone(games.get_session(uid))
        games.SESSIONS[uid]["ts"] = 0
        self.assertIsNone(games.get_session(uid))
        self.assertNotIn(uid, games.SESSIONS)

    async def test_handle_text_finishes_memory_recall(self):
        uid = 202
        games.set_session(
            uid,
            {
                "game": "memory",
                "phase": "recall",
                "words": ["берег", "ветер", "море", "лес", "сад", "утро"],
            },
        )
        fake = SimpleNamespace(
            from_user=SimpleNamespace(id=uid),
            replies=[],
        )
        async def answer(text, **kwargs):
            fake.replies.append((text, kwargs))
        fake.answer = answer
        handled = await games.handle_text(fake, "Утро, море! сад, берег")
        self.assertTrue(handled)
        self.assertEqual(len(fake.replies), 1)
        text, kwargs = fake.replies[0]
        self.assertIn("4 из 6", text)
        self.assertIn("ветер", text)
        self.assertIn("лес", text)
        self.assertIn("game:begin:memory",
                      [b.callback_data for row in kwargs["reply_markup"].inline_keyboard for b in row])
        self.assertIsNone(games.get_session(uid))
        self.assertFalse(await games.handle_text(fake, "ещё раз"))


if __name__ == "__main__":
    unittest.main()
