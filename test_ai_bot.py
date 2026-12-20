"""Тесты ИИ-ассистента Synapse в Telegram-боте (без реального Telegram и сети).

Проверяют:
  * обращение по имени «Synapse» / «Синапс» в любом месте сообщения;
  * режим ИИ-диалога на 20 минут: последующие сообщения без имени идут в ИИ,
    «стоп»/«/stop_ai»/истечение TTL из него выводят;
  * on_text: сообщение с «Synapse» уходит в ИИ ДО быстрых команд и помощника,
    /ai и /stop_ai обрабатываются, приложение при этом не нужно;
  * карточку действий: LLM предлагает действие — бот показывает кнопки,
    в userstate ничего не пишет до подтверждения; подтверждение (aiy:ok:<code>)
    применяет действие и сохраняет state; чужая карточка/просроченная не проходит;
  * оплату/доступ: без активного тарифа ИИ отвечает предложением тарифов;
  * голосовое с расшифровкой уходит в ИИ тем же путём.

Запуск:
    cd life-os-backend
    python -m pytest test_ai_bot.py -q
"""

from __future__ import annotations

import copy
import datetime as dt
import inspect
import json
import unittest
from types import SimpleNamespace
from unittest import mock

import testconfig  # noqa: E402

testconfig.configure()

import ai_bot  # noqa: E402
import ai_chat  # noqa: E402
import bot as bot_module  # noqa: E402
import llm  # noqa: E402
import userstate  # noqa: E402

BOT_ID = 123456
CHAT_ID = 777001
USER_ID = 5001
OTHER_USER = 5002


def _state():
    return {
        "diary": [{"date": "2026-12-15", "mood": 5,
                   "text": "Выпил кофе в 21:00 и долго не мог уснуть."}],
        "sleepLog": [{"date": "2026-12-15", "bed": "01:20", "wake": "07:10",
                      "hours": 5.8, "quality": 3}],
        "moodLog": [{"date": "2026-12-15", "score": 6, "note": "устал"}],
        "modules": {"energy": {"points": [{"d": "2026-12-15", "t": "09:00", "v": 55}]}},
    }


class FakeMessage:
    def __init__(self, text, chat_id=CHAT_ID, user_id=USER_ID, username="tester", bot_id=BOT_ID):
        self.text = text
        self.chat = SimpleNamespace(id=chat_id, type="private")
        self.from_user = SimpleNamespace(id=user_id, username=username, first_name="Тест")
        self.bot = SimpleNamespace(id=bot_id) if bot_id is not None else None
        self.answers = []
        self.chat_actions = []

    async def answer(self, text, **kwargs):
        self.answers.append((text, kwargs))
        return SimpleNamespace(message_id=len(self.answers), chat=self.chat)

    async def answer_chat_action(self, action):
        self.chat_actions.append(action)

    async def edit_text(self, text, **kwargs):
        self.edited = (text, kwargs)

    @property
    def last_text(self):
        return self.answers[-1][0] if self.answers else ""


class FakeCallbackMessage:
    def __init__(self, chat_id=CHAT_ID, text="карточка"):
        self.chat = SimpleNamespace(id=chat_id, type="private")
        self.text = text
        self.edited = []

    async def edit_text(self, text, **kwargs):
        self.edited.append((text, kwargs))


class FakeCallback:
    def __init__(self, data, message, user_id=USER_ID, bot_id=BOT_ID):
        self.data = data
        self.message = message
        self.from_user = SimpleNamespace(id=user_id, username="tester", first_name="Тест")
        self.bot = SimpleNamespace(id=bot_id) if bot_id is not None else None
        self.answers = []

    async def answer(self, text=None, show_alert=False):
        self.answers.append((text, show_alert))


class _BotCase(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        ai_bot.reset_dialogs()
        self.store = {"state": _state(), "updated_at": "2026-12-16T09:00:00"}
        self.access = mock.patch.object(ai_bot.access, "check_access",
                                        return_value=SimpleNamespace(allowed=True))
        self.access.start()
        self.get_patch = mock.patch.object(ai_bot.userstate, "get_state",
                                           side_effect=lambda tg: {"state": self.store["state"],
                                                                   "updated_at": self.store["updated_at"]})
        self.get_patch.start()
        self.save_mock = mock.Mock(side_effect=self._save)
        self.save_patch = mock.patch.object(ai_bot.userstate, "save_state", self.save_mock)
        self.save_patch.start()

    def _save(self, tg_id, username, raw):
        self.store["state"] = raw
        self.store["updated_at"] = "2026-12-16T12:00:00"
        return {"state": raw, "updated_at": self.store["updated_at"]}

    def tearDown(self):
        self.save_patch.stop()
        self.get_patch.stop()
        self.access.stop()
        ai_bot.reset_dialogs()

    def _fail_llm(self):
        return mock.patch.object(llm, "achat", new=mock.AsyncMock(side_effect=llm.LLMError("down")))

    def _mock_llm(self, payload):
        content = payload if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False)
        result = llm.LLMResult(content=content, provider="mock", model="mock-model", elapsed_ms=1)
        return mock.patch.object(llm, "achat", new=mock.AsyncMock(return_value=result))


# ---------------------------------------------------------------------------
# Обращение по имени и режим диалога
# ---------------------------------------------------------------------------


class TestAddressing(unittest.TestCase):
    def test_name_at_start(self):
        self.assertTrue(ai_bot.is_addressed("Synapse, почему я не могу уснуть?"))
        self.assertTrue(ai_bot.is_addressed("synapse: добавь задачу"))
        self.assertTrue(ai_bot.is_addressed("SYNAPSE помоги"))
        self.assertTrue(ai_bot.is_addressed("  Synapse!"))

    def test_name_inside_or_cyrillic(self):
        self.assertTrue(ai_bot.is_addressed("Привет, Synapse, есть минутка?"))
        self.assertTrue(ai_bot.is_addressed("Синапс, запиши настроение 7"))
        self.assertTrue(ai_bot.is_addressed("синапс почему я устал"))
        self.assertTrue(ai_bot.is_addressed("Synapse, добавь задачу"))

    def test_not_addressed_words_are_ignored(self):
        for text in ("Просто вопрос без имени", "Нейросинапс — это интересно",
                     "synaptic plasticity", "", "   ", None, 42, "синапсный"):
            self.assertFalse(ai_bot.is_addressed(text), repr(text))

    def test_strip_address(self):
        self.assertEqual(ai_bot.strip_address("Synapse, почему я не могу уснуть?"),
                         "почему я не могу уснуть?")
        self.assertEqual(ai_bot.strip_address("Synapse: привет"), "привет")
        self.assertEqual(ai_bot.strip_address("synapse — добавь задачу"), "добавь задачу")
        # обращение внутри не вырезается, только в начале
        self.assertEqual(ai_bot.strip_address("Привет, Synapse"), "Привет, Synapse")
        self.assertEqual(ai_bot.strip_address("просто текст"), "просто текст")
        self.assertEqual(ai_bot.strip_address(None), "")

    def test_exit_words(self):
        for w in ("стоп", "Стоп!", "выход", "спасибо", "Хватит.", "закрой чат"):
            self.assertTrue(ai_bot.is_exit_word(w), w)
        for w in ("стоп-кран", "почему", "спасибо за совет, но расскажи подробнее", ""):
            self.assertFalse(ai_bot.is_exit_word(w), w)


class TestDialogMode(unittest.TestCase):
    def setUp(self):
        ai_bot.reset_dialogs()
        self.message = FakeMessage("что-то", chat_id=CHAT_ID)

    def tearDown(self):
        ai_bot.reset_dialogs()

    def test_unaddressed_without_mode_goes_to_regular_pipeline(self):
        self.assertEqual(ai_bot.should_handle_ai(self.message, "как дела?"), (False, False))
        self.assertEqual(ai_bot.should_handle_ai(self.message, "почему я устал?"), (False, False))

    def test_addressed_starts_ai_and_opens_mode(self):
        self.assertEqual(ai_bot.should_handle_ai(self.message, "Synapse, как дела?"), (True, True))
        self.assertFalse(ai_bot.in_ai_mode(CHAT_ID))
        ai_bot.mark_ai_mode(CHAT_ID)
        self.assertTrue(ai_bot.in_ai_mode(CHAT_ID))
        # следующее сообщение без имени в этом же чате идёт в ИИ
        self.assertEqual(ai_bot.should_handle_ai(self.message, "почему я устал?"), (True, False))
        # другой чат — не в режиме
        other = FakeMessage("привет", chat_id=CHAT_ID + 1)
        self.assertEqual(ai_bot.should_handle_ai(other, "почему я устал?"), (False, False))

    def test_mode_expires_after_ttl(self):
        ai_bot.mark_ai_mode(CHAT_ID, now=1000.0)
        self.assertTrue(ai_bot.in_ai_mode(CHAT_ID, now=1000.0 + ai_bot.AI_SESSION_TTL - 1))
        self.assertFalse(ai_bot.in_ai_mode(CHAT_ID, now=1000.0 + ai_bot.AI_SESSION_TTL + 1))
        self.assertFalse(ai_bot.in_ai_mode(CHAT_ID, now=1000.0 + ai_bot.AI_SESSION_TTL + 2))

    def test_leave_clears_mode_and_history(self):
        ai_bot.mark_ai_mode(CHAT_ID)
        ai_bot.push_history(CHAT_ID, "вопрос", "ответ")
        self.assertTrue(ai_bot.get_history(CHAT_ID))
        ai_bot.leave_ai_mode(CHAT_ID)
        self.assertFalse(ai_bot.in_ai_mode(CHAT_ID))
        self.assertEqual(ai_bot.get_history(CHAT_ID), [])


# ---------------------------------------------------------------------------
# handle_ai_message: ответы, фолбэк, действия
# ---------------------------------------------------------------------------


class TestHandleAIMessage(_BotCase):
    async def test_synapse_question_answers_from_data_via_fallback(self):
        msg = FakeMessage("Synapse, почему я не могу уснуть?")
        with self._fail_llm():
            handled = await ai_bot.handle_ai_message(msg, msg.text, addressed=True)
        self.assertTrue(handled)
        self.assertEqual(len(msg.answers), 1)
        text, kwargs = msg.answers[0]
        self.assertIn("5.8", text, "ответ должен опираться на сон из userstate")
        self.assertIn("кофе", text.lower())
        self.assertIn("ИИ сейчас временно недоступен", text)
        self.assertEqual(kwargs.get("parse_mode"), "HTML")
        self.assertIsNone(kwargs.get("reply_markup"))
        self.assertIn("typing", msg.chat_actions)
        self.assertTrue(ai_bot.in_ai_mode(CHAT_ID))
        self.assertEqual(len(ai_bot.get_history(CHAT_ID)), 2)
        self.assertEqual(ai_bot.get_history(CHAT_ID)[0]["content"], "почему я не могу уснуть?")
        self.save_mock.assert_not_called()

    async def test_followup_without_name_in_mode_works(self):
        msg = FakeMessage("Synapse, как дела?")
        with self._fail_llm():
            await ai_bot.handle_ai_message(msg, msg.text, addressed=True)
            msg2 = FakeMessage("А что с энергией сегодня?")
            use_ai, addressed = ai_bot.should_handle_ai(msg2, msg2.text)
            self.assertEqual((use_ai, addressed), (True, False))
            handled = await ai_bot.handle_ai_message(msg2, msg2.text, addressed=addressed)
        self.assertTrue(handled)
        self.assertIn("энерг", msg2.last_text.lower())

    async def test_synapse_alone_greets_and_enters_mode(self):
        msg = FakeMessage("Synapse")
        handled = await ai_bot.handle_ai_message(msg, msg.text, addressed=True)
        self.assertTrue(handled)
        self.assertIn("Synapse", msg.last_text)
        self.assertTrue(ai_bot.in_ai_mode(CHAT_ID))
        self.assertIsNotNone(msg.answers[0][1].get("reply_markup"))

    async def test_stop_word_leaves_ai_chat(self):
        ai_bot.mark_ai_mode(CHAT_ID)
        msg = FakeMessage("Synapse, стоп")
        handled = await ai_bot.handle_ai_message(msg, msg.text, addressed=True)
        self.assertTrue(handled)
        self.assertIn("выхожу из ИИ-чата", msg.last_text)
        self.assertFalse(ai_bot.in_ai_mode(CHAT_ID))

        # в режиме «спасибо»/«отмена» тоже выход, без вызова LLM
        ai_bot.mark_ai_mode(CHAT_ID)
        msg2 = FakeMessage("спасибо")
        with mock.patch.object(llm, "achat", new=mock.AsyncMock(side_effect=AssertionError("LLM не должен вызываться"))):
            await ai_bot.handle_ai_message(msg2, msg2.text, addressed=False)
        self.assertIn("выхожу из ИИ-чата", msg2.last_text)
        self.assertFalse(ai_bot.in_ai_mode(CHAT_ID))

    async def test_access_required(self):
        self.access.stop()
        self.access = mock.patch.object(ai_bot.access, "check_access",
                                        return_value=SimpleNamespace(allowed=False))
        self.access.start()
        msg = FakeMessage("Synapse, почему я не могу уснуть?")
        with mock.patch.object(llm, "achat", new=mock.AsyncMock(side_effect=AssertionError("нельзя"))) as achat:
            handled = await ai_bot.handle_ai_message(msg, msg.text, addressed=True)
        self.assertTrue(handled)
        self.assertIn("тариф", msg.last_text.lower())
        achat.assert_not_called()
        self.assertFalse(ai_bot.in_ai_mode(CHAT_ID))
        self.save_mock.assert_not_called()

    async def test_llm_actions_are_proposed_with_confirm_buttons_not_applied(self):
        payload = {"reply": "Вижу, что вечером настроение проседает.",
                   "actions": [{"type": "mood", "value": 7, "note": "вечер", "admin": True},
                               {"type": "water", "ml": 500},
                               {"type": "unknown_evil"}]}
        msg = FakeMessage("Synapse, запиши настроение 7, выпил 500 мл воды")
        before = copy.deepcopy(self.store["state"])
        with self._mock_llm(payload) as achat:
            handled = await ai_bot.handle_ai_message(msg, msg.text, addressed=True)
        self.assertTrue(handled)
        achat.assert_called_once()
        text, kwargs = msg.answers[0]
        self.assertIn("Вижу, что вечером настроение проседает.", text)
        self.assertIn("Предлагаю записать", text)
        self.assertIn("Настроение", text)
        self.assertIn("Вода", text)
        self.assertNotIn("unknown_evil", text)
        self.assertIn("формат не подошёл", text)
        # состояние не изменилось до подтверждения
        self.assertEqual(self.store["state"], before)
        self.save_mock.assert_not_called()
        kb = kwargs.get("reply_markup")
        self.assertIsNotNone(kb)
        data = [btn.callback_data for row in kb.inline_keyboard for btn in row]
        ok_data = [d for d in data if d.startswith("aiy:ok:")]
        self.assertEqual(len(ok_data), 1)
        code = ok_data[0].split(":")[2]
        pending = ai_bot.get_pending(BOT_ID, CHAT_ID, code)
        self.assertIsNotNone(pending)
        self.assertEqual([a["type"] for a in pending["actions"]], ["mood", "water"])
        self.assertNotIn("admin", pending["actions"][0])

    async def test_too_long_message(self):
        msg = FakeMessage("Synapse, " + "а" * (ai_chat.MAX_MESSAGE + 10))
        with mock.patch.object(llm, "achat", new=mock.AsyncMock(side_effect=AssertionError("LLM не должен вызываться"))) as achat:
            handled = await ai_bot.handle_ai_message(msg, msg.text, addressed=True)
        self.assertTrue(handled)
        self.assertIn("длинн", msg.last_text.lower())
        achat.assert_not_called()
        self.save_mock.assert_not_called()


# ---------------------------------------------------------------------------
# Карточка подтверждения: aiy:ok / aiy:no
# ---------------------------------------------------------------------------


class TestAICallbacks(_BotCase):
    def _pending(self, actions=None):
        actions = actions or [{"type": "mood", "value": 7, "note": "вечер"},
                              {"type": "water", "ml": 500}]
        code = ai_bot.put_pending(BOT_ID, CHAT_ID, USER_ID, actions)
        return code

    async def test_confirm_applies_and_saves_state(self):
        code = self._pending()
        cb = FakeCallback("aiy:ok:" + code, FakeCallbackMessage())
        await ai_bot.ai_callback(cb)
        self.assertEqual(self.save_mock.call_count, 1)
        tg_id, username, saved = self.save_mock.call_args.args
        self.assertEqual(tg_id, USER_ID)
        self.assertEqual(username, "tester")
        self.assertEqual(saved["moodLog"][-1]["score"], 7)
        self.assertEqual(saved["moodLog"][-1]["note"], "вечер")
        self.assertEqual(saved["moodLog"][-1]["date"], dt.date.today().isoformat())
        self.assertEqual(saved["modules"]["calories"]["water"][-1]["ml"], 500)
        # карточка отредактирована, кнопок больше нет
        self.assertEqual(len(cb.message.edited), 1)
        edited_text, _ = cb.message.edited[0]
        self.assertIn("Записал", edited_text)
        self.assertIn("Настроение", edited_text)
        # карточка использована и больше не действует
        self.assertIsNone(ai_bot.get_pending(BOT_ID, CHAT_ID, code))
        self.assertEqual(cb.answers[-1][0], "Готово")
        cb2 = FakeCallback("aiy:ok:" + code, FakeCallbackMessage())
        await ai_bot.ai_callback(cb2)
        self.assertEqual(self.save_mock.call_count, 1)
        self.assertTrue(cb2.answers[-1][1], "должен быть alert о том, что карточка устарела")

    async def test_confirm_only_by_owner(self):
        code = self._pending()
        cb = FakeCallback("aiy:ok:" + code, FakeCallbackMessage(), user_id=OTHER_USER)
        await ai_bot.ai_callback(cb)
        self.save_mock.assert_not_called()
        self.assertTrue(cb.answers[-1][1])
        self.assertIn("только тот", cb.answers[-1][0])
        self.assertIsNotNone(ai_bot.get_pending(BOT_ID, CHAT_ID, code))

    async def test_cancel_drops_pending_without_saving(self):
        code = self._pending()
        cb = FakeCallback("aiy:no:" + code, FakeCallbackMessage())
        await ai_bot.ai_callback(cb)
        self.save_mock.assert_not_called()
        self.assertIsNone(ai_bot.get_pending(BOT_ID, CHAT_ID, code))
        self.assertIn("ничего не записал", cb.message.edited[0][0])
        self.assertEqual(self.store["state"], _state())

    async def test_expired_pending_is_rejected(self):
        code = ai_bot.put_pending(BOT_ID, CHAT_ID, USER_ID, [{"type": "mood", "value": 7}],
                                  now=1000.0)
        cb = FakeCallback("aiy:ok:" + code, FakeCallbackMessage())
        # протухшая карточка не находится
        self.assertIsNone(ai_bot.get_pending(BOT_ID, CHAT_ID, code, now=1000.0 + ai_bot.PENDING_TTL + 5))
        await ai_bot.ai_callback(cb)
        self.save_mock.assert_not_called()
        self.assertIn("устарела", cb.answers[-1][0])

    async def test_confirm_save_failure_keeps_card(self):
        code = self._pending()
        self.save_mock.side_effect = RuntimeError("db down")
        cb = FakeCallback("aiy:ok:" + code, FakeCallbackMessage())
        await ai_bot.ai_callback(cb)
        self.assertIn("Не смог сохранить", cb.answers[-1][0])
        self.assertIsNotNone(ai_bot.get_pending(BOT_ID, CHAT_ID, code))

    async def test_invalid_action_does_not_save(self):
        code = self._pending([{"type": "drop_table"}])
        cb = FakeCallback("aiy:ok:" + code, FakeCallbackMessage())
        await ai_bot.ai_callback(cb)
        self.save_mock.assert_not_called()
        self.assertIn("Ничего не изменил", cb.message.edited[0][0])


# ---------------------------------------------------------------------------
# Интеграция с on_text / голосовыми / сборкой диспетчера
# ---------------------------------------------------------------------------


class TestBotIntegration(_BotCase):
    async def test_on_text_synapse_goes_to_ai_before_quick_commands(self):
        msg = FakeMessage("Synapse, почему я не могу уснуть?")
        with self._fail_llm(), \
             mock.patch.object(bot_module, "_try_quick_commands", new=mock.AsyncMock()) as quick, \
             mock.patch.object(bot_module, "match_intent") as intent, \
             mock.patch.object(bot_module.assistant_store, "handle_fact", new=mock.AsyncMock()) as fact:
            await bot_module.on_text(msg)
        quick.assert_not_called()
        intent.assert_not_called()
        fact.assert_not_called()
        self.assertTrue(msg.answers, "ИИ должен ответить на сообщение с обращением Synapse")
        self.assertIn("5.8", msg.last_text)
        self.assertTrue(ai_bot.in_ai_mode(CHAT_ID))

    async def test_on_text_followup_in_ai_mode_and_stop(self):
        with self._fail_llm(), \
             mock.patch.object(bot_module, "_try_quick_commands", new=mock.AsyncMock()) as quick, \
             mock.patch.object(bot_module, "match_intent") as intent:
            first = FakeMessage("Synapse, как дела?")
            await bot_module.on_text(first)
            follow = FakeMessage("Почему я не могу уснуть?")
            await bot_module.on_text(follow)
            quick.assert_not_called()
            intent.assert_not_called()
            self.assertIn("5.8", follow.last_text)
            # в истории должен остаться контекст (вопрос + ответ + follow-up + ответ)
            self.assertTrue(len(ai_bot.get_history(CHAT_ID)) >= 4)
            stop = FakeMessage("стоп")
            await bot_module.on_text(stop)
            self.assertIn("выхожу из ИИ-чата", stop.last_text)
            self.assertFalse(ai_bot.in_ai_mode(CHAT_ID))

    async def test_on_text_slash_ai_commands(self):
        msg = FakeMessage("/ai")
        await bot_module.on_text(msg)
        self.assertIn("Synapse", msg.last_text)
        self.assertTrue(ai_bot.in_ai_mode(CHAT_ID))

        with self._fail_llm():
            q = FakeMessage("/ai почему я не могу уснуть?")
            await bot_module.on_text(q)
        self.assertIn("5.8", q.last_text)

        bye = FakeMessage("/stop_ai")
        await bot_module.on_text(bye)
        self.assertIn("Вышел из ИИ-чата", bye.last_text)
        self.assertFalse(ai_bot.in_ai_mode(CHAT_ID))

    async def test_on_text_plain_message_not_hijacked(self):
        msg = FakeMessage("обычная фраза без имени")
        with mock.patch.object(bot_module, "_try_quick_commands", new=mock.AsyncMock(return_value=True)) as quick, \
             mock.patch.object(ai_bot, "handle_ai_message", new=mock.AsyncMock()) as hm:
            await bot_module.on_text(msg)
        quick.assert_called_once()
        hm.assert_not_called()

    async def test_on_text_action_flow_end_to_end(self):
        payload = {"reply": "Хорошая привычка — отмечать настроение.",
                   "actions": [{"type": "mood", "value": 8}]}
        msg = FakeMessage("Synapse, запиши настроение 8")
        with self._mock_llm(payload):
            await bot_module.on_text(msg)
        kb = msg.answers[0][1]["reply_markup"]
        code = kb.inline_keyboard[0][0].callback_data.split(":")[2]
        self.assertEqual(self.store["state"]["moodLog"][-1]["score"], 6,
                         "до подтверждения state не меняется")
        cb = FakeCallback("aiy:ok:" + code, FakeCallbackMessage())
        await ai_bot.ai_callback(cb)
        self.assertEqual(self.store["state"]["moodLog"][-1]["score"], 8)
        self.assertEqual(self.save_mock.call_count, 1)

    async def test_voice_with_transcript_in_ai_mode(self):
        """Голос с расшифровкой: обращение по имени уходит в ИИ (тот же handle_ai_message)."""
        src = inspect.getsource(bot_module.on_voice_message)
        self.assertIn("ai_bot.should_handle_ai", src)
        self.assertIn("ai_bot.handle_ai_message", src)
        idx_ai = src.index("ai_bot.handle_ai_message")
        idx_assist = src.index("assistant_store.handle_fact")
        self.assertLess(idx_ai, idx_assist, "ИИ-обработка голоса идёт до старого помощника")

    def test_wiring_in_source(self):
        src = inspect.getsource(bot_module.on_text)
        self.assertLess(src.index("ai_bot.should_handle_ai"), src.index("_try_quick_commands(message, text)"))
        self.assertLess(src.index("ai_bot.handle_ai_message"), src.index("match_intent(text)"))
        self.assertIn("ai_bot.cmd_ai", src)
        self.assertIn("ai_bot.cmd_stop_ai", src)
        build_src = inspect.getsource(bot_module.build_bot_and_dispatcher)
        self.assertIn("ai_bot.router", build_src)
        self.assertIn("assistant_store.router", build_src)
        # обработчик колбэков зарегистрирован на роутере модуля
        self.assertTrue(ai_bot.register_done)

    def test_history_bounded(self):
        ai_bot.reset_dialogs()
        for i in range(ai_bot.HISTORY_TURNS + 5):
            ai_bot.push_history(CHAT_ID, "вопрос %d" % i, "ответ %d" % i)
        hist = ai_bot.get_history(CHAT_ID)
        self.assertEqual(len(hist), ai_bot.HISTORY_TURNS * 2)
        self.assertEqual(hist[-1]["content"], "ответ %d" % (ai_bot.HISTORY_TURNS + 4))


# ---------------------------------------------------------------------------
# Наблюдения Synapse: /insights и вопрос «что ты замечаешь?»
# ---------------------------------------------------------------------------


def _insights_state():
    """state с тремя короткими ночами — гарантированное наблюдение про сон."""
    today = dt.date.today()
    state = _state()
    state["sleepLog"] = [
        {"date": (today - dt.timedelta(days=i)).isoformat(), "hours": h}
        for i, h in ((2, 5.5), (1, 6.0), (0, 6.5))
    ]
    return state


def _skipped_habit_state(name):
    today = dt.date.today()
    iso = lambda ago: (today - dt.timedelta(days=ago)).isoformat()
    return {
        "habits": [{"id": "h1", "name": name, "kind": "good", "startedAt": iso(40)}],
        "habitLog": [{"habitId": "h1", "date": iso(a), "count": 1} for a in (11, 9, 8)],
    }


class TestInsightsCommand(_BotCase):
    async def test_insights_with_data_returns_html_observation(self):
        self.store["state"] = _insights_state()
        msg = FakeMessage("/insights")
        await ai_bot.cmd_insights(msg)
        self.assertEqual(len(msg.answers), 1)
        text, kwargs = msg.answers[0]
        self.assertIn("Synapse замечает", text)
        self.assertIn("Сон короче ориентира", text)
        self.assertIn("7 ч", text)
        self.assertIn("не диагноз", text)
        self.assertEqual(kwargs.get("parse_mode"), "HTML")
        self.save_mock.assert_not_called()
        self.assertEqual(msg.chat_actions, [], "/insights не должен звать LLM/typing")
        self.assertFalse(ai_bot.in_ai_mode(CHAT_ID), "команда не открывает ИИ-диалог")

    async def test_insights_sparse_data_is_honest(self):
        msg = FakeMessage("/insights")
        await ai_bot.cmd_insights(msg)
        self.assertEqual(msg.last_text, ai_bot.ai_insights.EMPTY_TEXT)
        self.assertNotIn("parse_mode", msg.answers[0][1])
        self.assertEqual(len(msg.answers), 1)
        self.save_mock.assert_not_called()

    async def test_insights_escapes_habit_name_in_html(self):
        self.store["state"] = _skipped_habit_state('<script>alert("x")</script> & \'q\'')
        msg = FakeMessage("/insights")
        await ai_bot.cmd_insights(msg)
        text, kwargs = msg.answers[0]
        self.assertEqual(kwargs.get("parse_mode"), "HTML")
        self.assertNotIn("<script>", text)
        self.assertIn("&lt;script&gt;", text)
        self.assertIn("&amp;", text)
        self.assertIn("Привычка", text)

    async def test_insights_requires_access(self):
        self.access.stop()
        self.access = mock.patch.object(ai_bot.access, "check_access",
                                        return_value=SimpleNamespace(allowed=False))
        self.access.start()
        msg = FakeMessage("/insights")
        await ai_bot.cmd_insights(msg)
        self.assertIn("/plans", msg.last_text)
        self.assertNotIn("Сон короче ориентира", msg.last_text)
        self.assertIn("reply_markup", msg.answers[0][1])
        self.save_mock.assert_not_called()

    async def test_question_what_do_you_notice_returns_insights_without_llm(self):
        self.store["state"] = _insights_state()
        msg = FakeMessage("Synapse, что ты замечаешь?")
        with mock.patch.object(llm, "achat", new=mock.AsyncMock(side_effect=AssertionError("LLM не должен вызываться"))):
            handled = await ai_bot.handle_ai_message(msg, msg.text, addressed=True)
        self.assertTrue(handled)
        text, kwargs = msg.answers[0]
        self.assertEqual(kwargs.get("parse_mode"), "HTML")
        self.assertIn("Сон короче ориентира", text)
        self.assertIn("не диагноз", text)
        self.assertNotIn("ИИ сейчас временно недоступен", text)
        self.assertNotIn("Подтвердить", text)
        self.assertIsNone(kwargs.get("reply_markup"))
        self.save_mock.assert_not_called()
        self.assertEqual(len(ai_bot.get_history(CHAT_ID)), 2)

    async def test_question_with_sparse_data_is_honest(self):
        msg = FakeMessage("Synapse, что ты замечаешь?")
        with mock.patch.object(llm, "achat", new=mock.AsyncMock(side_effect=AssertionError("LLM не должен вызываться"))):
            await ai_bot.handle_ai_message(msg, msg.text, addressed=True)
        self.assertEqual(msg.last_text, ai_bot.ai_insights.EMPTY_TEXT)

    async def test_on_text_routes_slash_insights(self):
        self.store["state"] = _insights_state()
        msg = FakeMessage("/insights")
        with mock.patch.object(bot_module, "_try_quick_commands", new=mock.AsyncMock()) as quick, \
             mock.patch.object(bot_module, "match_intent") as intent, \
             mock.patch.object(ai_bot, "handle_ai_message", new=mock.AsyncMock()) as hm:
            await bot_module.on_text(msg)
        quick.assert_not_called()
        intent.assert_not_called()
        hm.assert_not_called()
        self.assertTrue(msg.answers, "на /insights должен ответить бот")
        self.assertIn("Synapse замечает", msg.last_text)

    async def test_on_text_insights_works_with_bot_username_suffix(self):
        self.store["state"] = _insights_state()
        msg = FakeMessage("/insights@my_synapse_bot")
        await bot_module.on_text(msg)
        self.assertIn("Synapse замечает", msg.last_text)

    def test_insights_registered_in_bot_help_and_commands(self):
        src = inspect.getsource(bot_module.on_text)
        self.assertIn('first_cmd == "/insights"', src)
        self.assertIn("ai_bot.cmd_insights", src)
        cmd_src = inspect.getsource(bot_module.main)
        self.assertIn('command="insights"', cmd_src)
        self.assertTrue(
            any(getattr(h.callback, "__name__", "") == "cmd_insights"
                for h in ai_bot.router.message.handlers),
            "ai_bot.router должен знать команду /insights")


if __name__ == "__main__":
    unittest.main()
