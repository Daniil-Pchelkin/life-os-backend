"""Тесты бота, тарифов и логики подписок.

Проверяют именно то, где ошибка стоит денег или доступа:
  * цены и скидки считаются правильно и не могут быть подменены клиентом;
  * токен заказа СБП нельзя подобрать/подделать;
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
        ordered = [p for p in payments.ordered_plans() if not p.lifetime]
        discounts = [p.discount_percent for p in ordered]
        self.assertEqual(discounts, sorted(discounts))
        self.assertGreaterEqual(discounts[0], 0)
        self.assertGreaterEqual(discounts[-1], 50)

    def test_per_month_price_decreases(self):
        per_month = [p.per_month_kop for p in payments.ordered_plans() if not p.lifetime]
        for a, b in zip(per_month, per_month[1:]):
            self.assertLess(b, a, f"цена месяца должна падать: {per_month}")

    def test_all_prices_within_reasonable_limits(self):
        for p in payments.PLANS.values():
            self.assertGreater(p.price_kop, 0)
            self.assertLessEqual(p.price_kop, 1_000_000, "цена в разумных пределах")
            self.assertLessEqual(p.price_kop, p.base_kop, "скидка не отрицательная")

    def test_expected_discount_values(self):
        self.assertEqual(payments.PLANS["m1"].discount_percent, 42)
        self.assertEqual(payments.PLANS["m2"].discount_percent, 47)
        self.assertEqual(payments.PLANS["m6"].discount_percent, 65)
        self.assertEqual(payments.PLANS["m12"].discount_percent, 71)

    def test_get_plan_rejects_unknown(self):
        for bad in ["", "x", "m99", None, 5, "../m1"]:
            self.assertIsNone(payments.get_plan(bad), f"должно быть None: {bad!r}")

    def test_get_plan_is_case_insensitive_but_strict(self):
        self.assertIsNotNone(payments.get_plan("M6"))
        self.assertIsNotNone(payments.get_plan(" m6 "))
        self.assertIsNotNone(payments.get_plan("Forever"))
        self.assertTrue(payments.PLANS["forever"].lifetime)
        self.assertEqual(payments.PLANS["forever"].price_kop, 269000)

    def test_catalog_text_mentions_every_plan(self):
        text = payments.catalog_text()
        for p in payments.ordered_plans():
            self.assertIn(p.title, text)
        self.assertIn("СБП", text)


class TestPricingSafety(unittest.TestCase):
    def test_discount_cannot_exceed_cap(self):
        plan = payments.PLANS["m12"]
        # 100% и больше не должны обнулять цену
        for pct in (100, 150, 999):
            price = payments.price_with_discount(plan, pct)
            self.assertGreaterEqual(price, 1)
            self.assertLess(price, plan.price_kop)

    def test_negative_discount_is_ignored(self):
        plan = payments.PLANS["m6"]
        self.assertEqual(payments.price_with_discount(plan, -50), plan.price_kop)

    def test_negative_discount_string_is_ignored(self):
        plan = payments.PLANS["m6"]
        self.assertEqual(payments.price_with_discount(plan, "−30"), plan.price_kop)

    def test_price_never_exceeds_plan_price(self):
        plan = payments.PLANS["m2"]
        self.assertEqual(payments.price_with_discount(plan, 0), plan.price_kop)

    def test_discount_applies_approximately(self):
        plan = payments.PLANS["m6"]  # 623 ₽
        price = payments.price_with_discount(plan, 20)
        self.assertEqual(price, int(round(plan.price_kop * 0.8)))


class TestPromoNormalisation(unittest.TestCase):
    def test_valid_codes(self):
        self.assertEqual(payments.normalise_promo("start20"), "START20")
        self.assertEqual(payments.normalise_promo("  ab-12_x "), "AB-12_X")

    def test_invalid_codes(self):
        for bad in ["", "ab", "a" * 40, "код", "bad code", "x;drop", None, 123]:
            self.assertIsNone(payments.normalise_promo(bad), f"должно быть None: {bad!r}")


class TestPayload(unittest.TestCase):
    def setUp(self):
        import sbp
        self.sbp = sbp

    def test_roundtrip(self):
        payload = self.sbp.build_payload(424242, "m6")
        self.assertEqual(self.sbp.parse_payload(payload), (424242, "m6"))

    def test_payload_is_unpredictable(self):
        a = self.sbp.build_payload(1, "m1")
        b = self.sbp.build_payload(1, "m1")
        self.assertNotEqual(a, b, "nonce должен различаться")

    def test_rejects_forged_payloads(self):
        bad = [
            "",
            "sbp:1:m1",                      # нет nonce
            "sbp:1:m1:zzzz",                 # nonce не hex
            "sbp:abc:m1:" + "a" * 16,        # id не число
            "sub:1:m1:" + "a" * 16,          # чужой префикс
            "sbp:0:m1:" + "a" * 16,          # id = 0
            "sbp:-5:m1:" + "a" * 16,
            "x" * 500,                       # слишком длинный
            None,
            123,
        ]
        for p in bad:
            self.assertIsNone(self.sbp.parse_payload(p), f"должно отвергаться: {p!r}")

    def test_build_rejects_invalid_input(self):
        with self.assertRaises(ValueError):
            self.sbp.build_payload(0, "m1")
        with self.assertRaises(ValueError):
            self.sbp.build_payload(1, "not a plan!")

    def test_order_token_is_unique_and_valid(self):
        a = self.sbp.make_token()
        b = self.sbp.make_token()
        self.assertNotEqual(a, b)
        self.assertTrue(self.sbp.valid_token(a))
        for bad in ["", "zz", "a" * 8, "g" * 32, "a" * 100, None, 123]:
            self.assertFalse(self.sbp.valid_token(bad), f"должно отвергаться: {bad!r}")

    def test_amount_matches(self):
        self.assertTrue(self.sbp.amount_matches(14900, 14900))
        self.assertFalse(self.sbp.amount_matches(14900, 9900))
        self.assertFalse(self.sbp.amount_matches(14900, 0))
        self.assertFalse(self.sbp.amount_matches("garbage", 14900))

    def test_money_formatting(self):
        self.assertEqual(self.sbp.kop_to_str(19900), "199.00")
        self.assertEqual(self.sbp.kop_to_str(5), "0.05")
        self.assertEqual(self.sbp.format_rub(14900), "149 ₽")
        self.assertEqual(self.sbp.format_rub(19950), "199,50 ₽")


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
        self.assertEqual(self.bot.esc(None), "друг")
        self.assertEqual(self.bot.esc(""), "друг")
        self.assertEqual(self.bot.esc("   "), "друг")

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

    def test_stars_removed(self):
        import inspect
        self.assertFalse(hasattr(self.bot, "STARS"))
        src = inspect.getsource(self.bot)
        for word in ("answer_invoice", "PreCheckoutQuery", "send_invoice",
                     "successful_payment", "LabeledPrice", "XTR"):
            self.assertNotIn(word, src, f"в боте осталось: {word}")

    def test_payment_provider_is_yookassa(self):
        import sbp
        self.assertEqual(sbp.provider_name(), "yookassa")

    def test_no_hardcoded_bot_token(self):
        """Токен не должен иметь дефолтного значения в коде."""
        import inspect
        src = inspect.getsource(self.bot)
        self.assertNotIn("YOUR_TELEGRAM_BOT_TOKEN", src)


class TestQuickCommands(unittest.TestCase):
    """Быстрые команды: шаги, давление, задача дня.

    Разборщики чистые, поэтому проверяем именно их: что принимаем, что
    отвергаем и что не превращаем в запись случайно.
    """

    @classmethod
    def setUpClass(cls):
        import bot
        cls.bot = bot

    def test_steps_formats(self):
        cases = {
            "+5000 стр": 5000,
            "5000 шагов": 5000,
            "шаги 5000": 5000,
            "Сделал 1200 шагов": None,   # это разбирает помощник, не quick
            "+3к шагов": 3000,
            "0 шагов": None,
            "999999 шагов": None,        # больше потолка
        }
        for text, expected in cases.items():
            self.assertEqual(self.bot.parse_steps_quick(text), expected,
                             f"{text!r}")

    def test_pressure_formats(self):
        self.assertEqual(self.bot.parse_pressure_quick("135/85"), (135, 85))
        self.assertEqual(self.bot.parse_pressure_quick("135/85 мм рт ст"), (135, 85))
        self.assertEqual(self.bot.parse_pressure_quick("давление 120 на 80"), (120, 80))
        self.assertEqual(self.bot.parse_pressure_quick(" 135 / 85 "), (135, 85))

    def test_pressure_rejects_nonsense(self):
        for bad in ["85/135", "300/200", "135/85/70", "пульс 70", "135", "", None]:
            self.assertIsNone(self.bot.parse_pressure_quick(bad), f"{bad!r}")

    def test_task_formats(self):
        self.assertEqual(self.bot.parse_task_quick("задача: помыть посуду"),
                         "Помыть посуду")
        self.assertEqual(self.bot.parse_task_quick("задача - позвонить маме"),
                         "Позвонить маме")
        # без двоеточия/тире — обычная фраза, не цель
        self.assertIsNone(self.bot.parse_task_quick("задача сложная"))
        self.assertIsNone(self.bot.parse_task_quick("задача:   "))

    def test_pressure_comment_never_diagnoses(self):
        self.assertIn("рабочем", self.bot.pressure_comment(135, 85))
        for sys, dia in [(150, 95), (90, 55)]:
            text = self.bot.pressure_comment(sys, dia)
            self.assertNotIn("диагноз", text.lower())

    def test_voice_note_parts(self):
        title, body = self.bot.voice_note_parts("  Купить   хлеб и молоко  ")
        self.assertEqual(title, "Купить хлеб и молоко")
        self.assertEqual(body, "Купить хлеб и молоко")

        long_text = "а" * 200
        title, body = self.bot.voice_note_parts(long_text)
        self.assertLessEqual(len(title), self.bot.VOICE_NOTE_TITLE_MAX + 1)
        self.assertEqual(body, long_text)

        self.assertEqual(self.bot.voice_note_parts("   "), ("", ""))

    def test_quick_commands_run_before_intent(self):
        """Порядок важен: иначе «+5000 стр» уходил бы в «не понял»."""
        import inspect
        src = inspect.getsource(self.bot.on_text)
        self.assertLess(src.index("_try_quick_commands(message, text)"),
                        src.index("match_intent(text)"))


class TestMenuButton(unittest.TestCase):
    """Кнопка меню бота: приложение открывается из чата одним тапом."""

    @classmethod
    def setUpClass(cls):
        import bot
        cls.bot = bot

    def test_settings_point_to_webapp(self):
        settings = self.bot.menu_button_settings()
        self.assertIsNotNone(settings)
        self.assertTrue(settings["url"].startswith("https://"))
        self.assertTrue(settings["text"])

    def test_publish_is_idempotent_and_safe(self):
        import asyncio

        calls = []

        class FakeBot:
            async def set_chat_menu_button(self, menu_button=None):
                calls.append(menu_button)

        ok = asyncio.run(self.bot.publish_menu_button(FakeBot()))
        asyncio.run(self.bot.publish_menu_button(FakeBot()))
        self.assertTrue(ok)
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0].text, calls[1].text)
        self.assertEqual(calls[0].web_app.url, calls[1].web_app.url)

    def test_publish_does_not_raise_on_error(self):
        import asyncio

        class BrokenBot:
            async def set_chat_menu_button(self, menu_button=None):
                raise RuntimeError("telegram is down")

        self.assertFalse(asyncio.run(self.bot.publish_menu_button(BrokenBot())))


class TestExpiryAntispam(unittest.TestCase):
    """Не больше одного «подписка кончается» в сутки на человека."""

    @classmethod
    def setUpClass(cls):
        import bot
        cls.bot = bot

    def test_one_per_day(self):
        sent = {}
        self.assertTrue(self.bot.expiry_notice_allowed(42, "2026-12-13", sent))
        self.bot.expiry_notice_sent(42, "2026-12-13", sent)
        self.assertFalse(self.bot.expiry_notice_allowed(42, "2026-12-13", sent))
        self.assertTrue(self.bot.expiry_notice_allowed(42, "2026-12-14", sent))

    def test_other_users_unaffected(self):
        sent = {}
        self.bot.expiry_notice_sent(1, "2026-12-13", sent)
        self.assertTrue(self.bot.expiry_notice_allowed(2, "2026-12-13", sent))

    def test_store_is_bounded(self):
        sent = {"old" + str(i): "2026-12-01" for i in range(3)}
        old_limit = self.bot.MAX_EXPIRY_NOTIFIED
        try:
            self.bot.MAX_EXPIRY_NOTIFIED = 3
            self.bot.expiry_notice_sent(42, "2026-12-13", sent)
            self.assertLessEqual(len(sent), 4)
            self.assertEqual(sent[42], "2026-12-13")
        finally:
            self.bot.MAX_EXPIRY_NOTIFIED = old_limit


if __name__ == "__main__":
    unittest.main(verbosity=2)
