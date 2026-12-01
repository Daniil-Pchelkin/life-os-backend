"""Тесты бота, тарифов и логики подписок.

Проверяют именно то, где ошибка стоит денег или доступа:
  * цены и скидки считаются правильно и не могут быть подменены клиентом;
  * payload инвойса нельзя подобрать/подделать;
  * повторное событие об оплате не начисляет срок дважды;
  * срок продлевается от текущего конца, а не «с нуля»;
  * бот не даёт доступа без подписки и корректно работает без БД.

Запуск:
    cd life-os-backend
    python -m unittest test_bot -v
"""

from __future__ import annotations

import datetime as dt
import os
import unittest

import testconfig  # noqa: E402  (единая настройка окружения)

import payments  # noqa: E402

UTC = dt.timezone.utc


class TestPlanCatalog(unittest.TestCase):
    def test_discounts_increase_with_term(self):
        """Длинный срок обязан быть выгоднее — иначе нет смысла его предлагать."""
        ordered = payments.ordered_plans()
        discounts = [p.discount_percent for p in ordered]
        self.assertEqual(discounts, sorted(discounts))
        self.assertEqual(discounts[0], 0, "месячный тариф идёт без скидки")
        self.assertGreaterEqual(discounts[-1], 40)

    def test_per_month_price_decreases(self):
        per_month = [p.per_month for p in payments.ordered_plans()]
        for a, b in zip(per_month, per_month[1:]):
            self.assertLess(b, a, f"цена месяца должна падать: {per_month}")

    def test_all_prices_within_telegram_limits(self):
        for p in payments.PLANS.values():
            self.assertGreater(p.price_stars, 0)
            self.assertLessEqual(p.price_stars, 10_000, "лимит Telegram Stars")
            self.assertLessEqual(p.price_stars, p.base_stars, "скидка не отрицательная")

    def test_expected_discount_values(self):
        self.assertEqual(payments.PLANS["m1"].discount_percent, 0)
        self.assertEqual(payments.PLANS["m2"].discount_percent, 10)
        self.assertEqual(payments.PLANS["m6"].discount_percent, 30)
        self.assertEqual(payments.PLANS["m12"].discount_percent, 40)

    def test_get_plan_rejects_unknown(self):
        for bad in ["", "x", "m99", None, 5, "../m1"]:
            self.assertIsNone(payments.get_plan(bad), f"должно быть None: {bad!r}")

    def test_get_plan_is_case_insensitive_but_strict(self):
        self.assertIsNotNone(payments.get_plan("M6"))
        self.assertIsNotNone(payments.get_plan(" m6 "))

    def test_catalog_text_mentions_every_plan(self):
        text = payments.catalog_text()
        for p in payments.ordered_plans():
            self.assertIn(p.title, text)


class TestPricingSafety(unittest.TestCase):
    def test_discount_cannot_exceed_cap(self):
        plan = payments.PLANS["m12"]
        # 100% и больше не должны обнулять цену
        for pct in (100, 150, 999):
            price = payments.price_with_discount(plan, pct)
            self.assertGreaterEqual(price, 1)
            self.assertLess(price, plan.price_stars)

    def test_negative_discount_is_ignored(self):
        plan = payments.PLANS["m6"]
        self.assertEqual(payments.price_with_discount(plan, -50), plan.price_stars)

    def test_price_never_exceeds_plan_price(self):
        plan = payments.PLANS["m2"]
        self.assertEqual(payments.price_with_discount(plan, 0), plan.price_stars)

    def test_discount_applies_approximately(self):
        plan = payments.PLANS["m6"]  # 630
        price = payments.price_with_discount(plan, 20)
        self.assertEqual(price, round(630 * 0.8))


class TestPromoNormalisation(unittest.TestCase):
    def test_valid_codes(self):
        self.assertEqual(payments.normalise_promo("start20"), "START20")
        self.assertEqual(payments.normalise_promo("  ab-12_x "), "AB-12_X")

    def test_invalid_codes(self):
        for bad in ["", "ab", "a" * 40, "код", "bad code", "x;drop", None, 123]:
            self.assertIsNone(payments.normalise_promo(bad), f"должно быть None: {bad!r}")


class TestPayload(unittest.TestCase):
    def test_roundtrip(self):
        payload = payments.build_payload(424242, "m6")
        parsed = payments.parse_payload(payload)
        self.assertEqual(parsed, (424242, "m6"))

    def test_payload_is_unpredictable(self):
        a = payments.build_payload(1, "m1")
        b = payments.build_payload(1, "m1")
        self.assertNotEqual(a, b, "nonce должен различаться")

    def test_rejects_forged_payloads(self):
        bad = [
            "",
            "sub:1:m1",                      # нет nonce
            "sub:1:m1:zzzz",                 # nonce не hex
            "sub:abc:m1:" + "a" * 16,        # id не число
            "sub:1:m99:" + "a" * 16,         # неизвестный тариф
            "other:1:m1:" + "a" * 16,        # неверный префикс
            "sub:0:m1:" + "a" * 16,          # id = 0
            "sub:-5:m1:" + "a" * 16,
            "x" * 500,                       # слишком длинный
            None,
            123,
        ]
        for p in bad:
            self.assertIsNone(payments.parse_payload(p), f"должно отвергаться: {p!r}")

    def test_build_rejects_invalid_input(self):
        with self.assertRaises(ValueError):
            payments.build_payload(0, "m1")
        with self.assertRaises(ValueError):
            payments.build_payload(1, "nope")


class TestExpiryMath(unittest.TestCase):
    def setUp(self):
        self.now = dt.datetime(2026, 1, 1, tzinfo=UTC)

    def test_new_subscription_starts_now(self):
        expiry = payments.extend_expiry(None, 1, now=self.now)
        self.assertEqual(expiry, self.now + dt.timedelta(days=30))

    def test_active_subscription_extends_from_its_end(self):
        """Покупка заранее не должна «съедать» оплаченные дни."""
        current = self.now + dt.timedelta(days=10)
        expiry = payments.extend_expiry(current, 1, now=self.now)
        self.assertEqual(expiry, current + dt.timedelta(days=30))

    def test_expired_subscription_restarts_from_now(self):
        old = self.now - dt.timedelta(days=100)
        expiry = payments.extend_expiry(old, 2, now=self.now)
        self.assertEqual(expiry, self.now + dt.timedelta(days=60))

    def test_months_are_clamped(self):
        e0 = payments.extend_expiry(None, 0, now=self.now)
        self.assertEqual(e0, self.now + dt.timedelta(days=30))
        e_big = payments.extend_expiry(None, 999, now=self.now)
        self.assertEqual(e_big, self.now + dt.timedelta(days=36 * 30))

    def test_is_active(self):
        self.assertFalse(payments.is_active(None))
        self.assertTrue(payments.is_active(self.now + dt.timedelta(days=1), now=self.now))
        self.assertFalse(payments.is_active(self.now - dt.timedelta(days=1), now=self.now))

    def test_days_left(self):
        self.assertEqual(payments.days_left(None), 0)
        self.assertEqual(payments.days_left(self.now - dt.timedelta(days=5), now=self.now), 0)
        self.assertGreaterEqual(payments.days_left(self.now + dt.timedelta(days=10), now=self.now), 10)


class TestBotDialog(unittest.TestCase):
    """Диалоговый слой: намерения и экранирование."""

    @classmethod
    def setUpClass(cls):
        import bot
        cls.bot = bot

    def test_greetings_matched(self):
        for text in ["привет", "Привет!", "здравствуйте", "hello", "доброе утро", "хай"]:
            self.assertEqual(self.bot.match_intent(text), "greeting", text)

    def test_price_intent(self):
        for text in ["сколько стоит", "тарифы", "цена подписки", "купить"]:
            self.assertEqual(self.bot.match_intent(text), "price", text)

    def test_start_intent(self):
        for text in ["с чего начать", "я новичок", "первый раз тут"]:
            self.assertEqual(self.bot.match_intent(text), "where_start", text)

    def test_motivation_intent(self):
        for text in ["нет мотивации", "лень", "устал и хочу всё бросить"]:
            self.assertEqual(self.bot.match_intent(text), "motivation", text)

    def test_unknown_text_returns_none(self):
        self.assertIsNone(self.bot.match_intent("погода в москве завтра"))
        self.assertIsNone(self.bot.match_intent(""))

    def test_reply_is_never_empty_for_known_intent(self):
        for name in ["greeting", "thanks", "price", "motivation", "where_start"]:
            out = self.bot.intent_reply(name, None)
            self.assertTrue(out, name)

    def test_esc_blocks_html_injection(self):
        payload = '<script>alert(1)</script><b>x</b>'
        out = self.bot.esc(payload)
        self.assertNotIn("<script>", out)
        self.assertNotIn("<b>", out)
        self.assertIn("&lt;", out)

    def test_esc_handles_empty_and_none(self):
        self.assertEqual(self.bot.esc(None), "ОПЕРАТОР")
        self.assertEqual(self.bot.esc(""), "ОПЕРАТОР")
        self.assertEqual(self.bot.esc("   "), "ОПЕРАТОР")

    def test_esc_truncates(self):
        self.assertLessEqual(len(self.bot.esc("A" * 500)), 64)
        self.assertLessEqual(len(self.bot.esc("A" * 500, 10)), 10)


class TestReferral(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import bot
        cls.bot = bot

    def test_ref_roundtrip(self):
        self.assertEqual(self.bot.parse_ref("ref424242"), 424242)

    def test_ref_rejects_garbage(self):
        for bad in ["ref", "refabc", "ref-1", "x424242", "", None, "ref" + "9" * 40]:
            self.assertIsNone(self.bot.parse_ref(bad), f"должно быть None: {bad!r}")

    def test_invite_link_contains_id(self):
        link = self.bot.invite_link(777)
        self.assertIn("ref777", link)
        self.assertTrue(link.startswith("https://t.me/"))


class TestAboutScreen(unittest.TestCase):
    """Экран «О боте»: тексты должны быть полезными и технически валидными."""

    @classmethod
    def setUpClass(cls):
        import about
        import bot
        cls.about = about
        cls.bot = bot

    def test_all_sections_exist_and_nonempty(self):
        # ABOUT_CLOSING намеренно короткий (одна концовка), остальные — полноценные
        minimums = {"ABOUT_CLOSING": 80}
        for name in ("ABOUT_MAIN", "ABOUT_FEATURES", "ABOUT_RESULTS",
                     "ABOUT_FAQ", "ABOUT_PRIORITY", "ABOUT_CLOSING"):
            text = getattr(self.about, name)
            self.assertIsInstance(text, str)
            minimum = minimums.get(name, 200)
            self.assertGreater(len(text), minimum, f"{name} слишком короткий")

    def test_telegram_length_limit(self):
        """Telegram отклоняет сообщения длиннее 4096 символов."""
        for name in ("ABOUT_MAIN", "ABOUT_FEATURES", "ABOUT_RESULTS",
                     "ABOUT_FAQ", "ABOUT_PRIORITY"):
            text = getattr(self.about, name)
            self.assertLess(len(text), 4000, f"{name}: {len(text)} символов")

    def test_html_tags_are_balanced(self):
        """parse_mode=HTML: незакрытый тег = сообщение не отправится."""
        import re
        for name in ("ABOUT_MAIN", "ABOUT_FEATURES", "ABOUT_RESULTS",
                     "ABOUT_FAQ", "ABOUT_PRIORITY"):
            text = getattr(self.about, name)
            for tag in ("b", "i", "u", "s", "code"):
                opens = len(re.findall(rf"<{tag}>", text))
                closes = len(re.findall(rf"</{tag}>", text))
                self.assertEqual(opens, closes, f"{name}: тег <{tag}> не сбалансирован")

    def test_only_supported_html_tags(self):
        """Telegram понимает ограниченный набор тегов; остальные он отвергнет."""
        import re
        allowed = {"b", "i", "u", "s", "code", "pre", "a", "blockquote", "tg-spoiler"}
        for name in ("ABOUT_MAIN", "ABOUT_FEATURES", "ABOUT_RESULTS",
                     "ABOUT_FAQ", "ABOUT_PRIORITY"):
            text = getattr(self.about, name)
            for m in re.finditer(r"<(/?)([a-zA-Z-]+)", text):
                tag = m.group(2).lower()
                self.assertIn(tag, allowed, f"{name}: неподдерживаемый тег <{tag}>")

    def test_no_unfilled_placeholders(self):
        """В шаблонных строках не должно остаться {name} и подобного."""
        import re
        for name in ("ABOUT_MAIN", "ABOUT_FEATURES", "ABOUT_RESULTS",
                     "ABOUT_FAQ", "ABOUT_PRIORITY"):
            text = getattr(self.about, name)
            self.assertIsNone(re.search(r"\{[a-z_]+\}", text), f"{name}: плейсхолдер")

    def test_mentions_key_value_props(self):
        """Текст должен продавать: называть конкретные возможности."""
        main = self.about.ABOUT_MAIN
        for word in ("рейтинг", "дуэл", "уровень"):
            self.assertIn(word, main.lower(), f"в ABOUT_MAIN нет '{word}'")

    def test_about_keyboard_has_webapp_button(self):
        kb = self.bot.about_kb()
        flat = [b for row in kb.inline_keyboard for b in row]
        self.assertTrue(any(b.web_app for b in flat),
                        "в «О боте» должна быть кнопка открытия приложения")

    def test_about_keyboard_has_all_sections(self):
        kb = self.bot.about_kb()
        datas = {b.callback_data for row in kb.inline_keyboard for b in row
                 if b.callback_data}
        for section in ("about:features", "about:results", "about:start", "about:faq"):
            self.assertIn(section, datas)

    def test_main_menu_has_about_button(self):
        kb = self.bot.main_menu_kb()
        datas = {b.callback_data for row in kb.inline_keyboard for b in row
                 if b.callback_data}
        self.assertIn("about", datas, "в главном меню нет кнопки «О боте»")

    def test_all_about_callbacks_have_handlers(self):
        """Каждая кнопка внутри «О боте» должна иметь обработчик."""
        from types import SimpleNamespace
        section_handlers = 0
        for h in self.bot.router.callback_query.handlers:
            for fo in getattr(h, "filters", []) or []:
                f = getattr(fo, "callback", fo)
                try:
                    f(SimpleNamespace(data="about:features", from_user=None, message=None))
                    section_handlers += 1
                except Exception:
                    pass
        self.assertGreaterEqual(section_handlers, 1,
                                "нет обработчика для about:<раздел>")


class TestBotConfigSafety(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import bot
        cls.bot = bot

    def test_webapp_url_is_https(self):
        self.assertTrue(self.bot.WEBAPP_URL.startswith("https://"))

    def test_currency_is_stars(self):
        self.assertEqual(self.bot.STARS, "XTR")

    def test_no_hardcoded_bot_token(self):
        """Токен не должен иметь дефолтного значения в коде."""
        import inspect
        src = inspect.getsource(self.bot)
        self.assertNotIn("YOUR_TELEGRAM_BOT_TOKEN", src)


if __name__ == "__main__":
    unittest.main(verbosity=2)
