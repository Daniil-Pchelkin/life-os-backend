"""ИИ-диалог Synapse в Telegram-боте (работает без открытого приложения).

Как это устроено
================
* Пользователь зовёт ассистента по имени — «Synapse, почему я не могу уснуть?» —
  и попадает в ИИ-чат. Следующие сообщения этого чата (в пределах
  ``AI_SESSION_TTL``) тоже идут в ИИ, даже без обращения по имени; выйти можно
  словом «стоп»/«выход» или командой ``/stop_ai``.
* Ответ готовит ``ai_chat.answer_async``: тот же код, что и у веб-чата —
  сводка состояния из userstate (сон, настроение, энергия, финансы, привычки,
  план, цели, дневник...), LLM с бесплатным провайдером и детерминированный
  фолбэк, если модель недоступна. Бот работает на сервере 24/7 по webhook и
  приложение при этом открывать не нужно.
* Предложенные действия НЕ применяются молча: бот показывает карточку
  «Предлагаю записать» с кнопками «Подтвердить» / «Отменить». После нажатия
  ``ai_chat.apply_actions`` пишет в userstate в БД, и следующий ответ ИИ уже
  видит изменения.
* Голосовые: если Telegram прислал расшифровку (transcript), сообщение идёт
  тем же путём. Если текста нет — просим написать текстом (см. bot.py).

Модуль намеренно не зависит от ``bot.py`` (чтобы избежать циклического
импорта): свои роутеры/хелперы он держит сам, а колбэки подключаются в
``build_bot_and_dispatcher`` через ``dp.include_router(ai_bot.router)``.
"""

from __future__ import annotations

import logging
import re
import secrets
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

from aiogram import F, Router, types
from aiogram.enums import ParseMode
from aiogram.filters import Command
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup

import access
import ai_chat
import ai_insights
import userstate

logger = logging.getLogger("axiom.ai_bot")

#: Сколько секунд после обращения к Synapse чат остаётся в режиме ИИ-диалога.
AI_SESSION_TTL = 20 * 60
#: Сколько минут живёт карточка подтверждения действий.
PENDING_TTL = 15 * 60
#: Сколько реплик (user+assistant) помним в истории одного чата.
HISTORY_TURNS = 12
#: Ключ в userstate.modules — напоминание, что диалогом управляет бот.
AI_STATE_KEY = "ai"

router = Router()

# ---------------------------------------------------------------------------
# Адресация и режим диалога
# ---------------------------------------------------------------------------

_NAME_RE = re.compile(r"(?<![A-Za-zА-Яа-яЁё])(synapse|синапс)(?![A-Za-zА-Яа-яЁё])", re.I)
_LEAD_RE = re.compile(r"^\s*(?:synapse|синапс)\b[\s,!.:;—–\-]*", re.I)

_EXIT_WORDS = {"стоп", "выход", "выйти", "отмена", "отменить", "пока", "хватит", "спасибо", "благодарю", "закрой чат", "закончить"}

_AI_MODE: Dict[Any, float] = {}
_HISTORY: Dict[Any, List[Dict[str, str]]] = {}
_PENDING: Dict[Tuple[int, Any, str], Dict[str, Any]] = {}
_LOCK = threading.Lock()


def is_addressed(text: Any) -> bool:
    """Есть ли в сообщении обращение к Synapse (в начале или внутри)."""
    if not isinstance(text, str):
        return False
    return bool(_NAME_RE.search(text))


def strip_address(text: Any) -> str:
    """Убирает обращение «Synapse,» из начала сообщения."""
    if not isinstance(text, str):
        return ""
    return _LEAD_RE.sub("", text, count=1).strip()


def _chat_key(message: Any) -> Any:
    chat = getattr(message, "chat", None)
    chat_id = getattr(chat, "id", None)
    if chat_id is not None:
        return chat_id
    user = getattr(message, "from_user", None)
    return getattr(user, "id", 0) or 0


def in_ai_mode(chat_id: Any, now: Optional[float] = None) -> bool:
    now = time.time() if now is None else now
    with _LOCK:
        until = _AI_MODE.get(chat_id)
        if until is None:
            return False
        if until < now:
            _AI_MODE.pop(chat_id, None)
            return False
        return True


def mark_ai_mode(chat_id: Any, now: Optional[float] = None) -> None:
    now = time.time() if now is None else now
    with _LOCK:
        if len(_AI_MODE) > 5000:
            for key in [k for k, v in _AI_MODE.items() if v < now]:
                _AI_MODE.pop(key, None)
        _AI_MODE[chat_id] = now + AI_SESSION_TTL


def leave_ai_mode(chat_id: Any) -> None:
    with _LOCK:
        _AI_MODE.pop(chat_id, None)
        _HISTORY.pop(chat_id, None)


def reset_dialogs() -> None:
    """Сбрасывает всё состояние модуля (для тестов)."""
    with _LOCK:
        _AI_MODE.clear()
        _HISTORY.clear()
        _PENDING.clear()


def is_exit_word(text: Any) -> bool:
    if not isinstance(text, str):
        return False
    t = text.strip().lower().rstrip("!.)").replace("ё", "е")
    return t in _EXIT_WORDS


def should_handle_ai(message: Any, text: Any) -> Tuple[bool, bool]:
    """(идти ли в ИИ, было ли обращение по имени) для входящего текста."""
    if not isinstance(text, str) or not text.strip():
        return False, False
    addressed = is_addressed(text)
    if addressed:
        return True, True
    return in_ai_mode(_chat_key(message)), False


# ---------------------------------------------------------------------------
# История диалога
# ---------------------------------------------------------------------------


def get_history(chat_id: Any) -> List[Dict[str, str]]:
    with _LOCK:
        rows = _HISTORY.get(chat_id) or []
        return [dict(r) for r in rows]


def push_history(chat_id: Any, user_text: str, assistant_text: str) -> None:
    with _LOCK:
        rows = list(_HISTORY.get(chat_id) or [])
        rows.append({"role": "user", "content": user_text[:2000]})
        rows.append({"role": "assistant", "content": (assistant_text or "")[:2000]})
        if len(rows) > HISTORY_TURNS * 2:
            rows = rows[-HISTORY_TURNS * 2:]
        _HISTORY[chat_id] = rows


# ---------------------------------------------------------------------------
# Отложенные (ожидающие подтверждения) действия
# ---------------------------------------------------------------------------


def _new_code() -> str:
    return secrets.token_hex(4)


def put_pending(bot_id: int, chat_id: Any, owner_id: int, actions: List[Dict[str, Any]],
                now: Optional[float] = None) -> str:
    now = time.time() if now is None else now
    code = _new_code()
    with _LOCK:
        # чистим просроченные карточки
        expired = [k for k, v in _PENDING.items() if v.get("at", 0) + PENDING_TTL < now]
        for k in expired:
            _PENDING.pop(k, None)
        if len(_PENDING) > 2000:
            _PENDING.clear()
        _PENDING[(bot_id, chat_id, code)] = {"actions": actions, "owner": owner_id,
                                             "at": now, "chat_id": chat_id}
    return code


def get_pending(bot_id: int, chat_id: Any, code: str,
                now: Optional[float] = None) -> Optional[Dict[str, Any]]:
    now = time.time() if now is None else now
    with _LOCK:
        row = _PENDING.get((bot_id, chat_id, code))
        if not row:
            return None
        if row.get("at", 0) + PENDING_TTL < now:
            _PENDING.pop((bot_id, chat_id, code), None)
            return None
        return row


def drop_pending(bot_id: int, chat_id: Any, code: str) -> None:
    with _LOCK:
        _PENDING.pop((bot_id, chat_id, code), None)


# ---------------------------------------------------------------------------
# Клавиатуры
# ---------------------------------------------------------------------------


def actions_kb(code: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text="✅ Подтвердить", callback_data="aiy:ok:" + code),
         InlineKeyboardButton(text="❌ Отменить", callback_data="aiy:no:" + code)],
    ])


def ai_menu_kb() -> InlineKeyboardMarkup:
    import bot as bot_module  # лениво: bot.py импортирует этот модуль

    try:
        return InlineKeyboardMarkup(inline_keyboard=[
            [InlineKeyboardButton(text="🎙 Скажи, я запишу", callback_data="as.m:help")],
            [InlineKeyboardButton(text="⚡ Открыть приложение",
                                  web_app=types.WebAppInfo(url=bot_module.webapp_url()))],
        ])
    except Exception:
        return InlineKeyboardMarkup(inline_keyboard=[
            [InlineKeyboardButton(text="🎙 Скажи, я запишу", callback_data="as.m:help")],
        ])


AI_HINT = ("Спроси что угодно о саморазвитии — отвечу по твоим данным. Могу и записать: "
           "«добавь задачу: английский 20 минут, в 19:00», «настроение 7, энергия 6», "
           "«отметь привычку „Чтение“». Записываю только после твоего подтверждения. "
           "Чтобы выйти из ИИ-чата — скажи «стоп».")


# ---------------------------------------------------------------------------
# Обработка сообщения
# ---------------------------------------------------------------------------


def _username(user: Any) -> str:
    return (getattr(user, "username", "") or getattr(user, "first_name", "") or "").strip()


def _has_access(telegram_id: int) -> bool:
    try:
        return access.check_access(telegram_id).allowed
    except Exception:
        logger.exception("ИИ-бот: не удалось проверить доступ")
        return True


def _paywall_kb() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text="💎 Тарифы", callback_data="plans")]])


def _load_state(telegram_id: int) -> Dict[str, Any]:
    try:
        stored = userstate.get_state(telegram_id)
    except Exception:
        logger.exception("ИИ-бот: не удалось прочитать состояние")
        return {}
    state = (stored or {}).get("state") if isinstance(stored, dict) else None
    return state if isinstance(state, dict) else {}


async def _safe_chat_action(message: Any) -> None:
    try:
        action = getattr(message, "answer_chat_action", None)
        if action is not None:
            await action("typing")
    except Exception:
        pass


async def handle_ai_message(message: types.Message, text: str, *, addressed: bool = False) -> bool:
    """Обрабатывает сообщение в ИИ-диалоге. True — сообщение обработано."""
    user = getattr(message, "from_user", None)
    if user is None:
        return False
    chat_id = _chat_key(message)
    raw = (text or "").strip()
    if len(raw) > ai_chat.MAX_MESSAGE:
        try:
            await message.answer("Слишком длинно: напиши короче (до %d символов)." % ai_chat.MAX_MESSAGE)
        except Exception:
            pass
        return True

    if not _has_access(user.id):
        await message.answer(
            "ИИ-ассистент Synapse доступен на активном тарифе или в пробном периоде. Тарифы: /plans",
            reply_markup=_paywall_kb())
        return True

    body = strip_address(raw) if addressed else raw
    if addressed and body:
        # «Synapse, стоп» — выходим из диалога
        if is_exit_word(body):
            leave_ai_mode(chat_id)
            await message.answer("Хорошо, выхожу из ИИ-чата. Снова позови Synapse, если понадоблюсь.")
            return True
    if not addressed and is_exit_word(body):
        # В режиме ИИ-диалога «стоп»/«выход»/«спасибо» завершают диалог.
        leave_ai_mode(chat_id)
        await message.answer("Хорошо, выхожу из ИИ-чата. Снова позови Synapse, если понадоблюсь.")
        return True
    if addressed and not body:
        mark_ai_mode(chat_id)
        await message.answer("Привет! Я Synapse — твой ИИ-помощник.\n\n" + AI_HINT, reply_markup=ai_menu_kb())
        return True
    if not body:
        return False

    mark_ai_mode(chat_id)
    history = get_history(chat_id)
    state = _load_state(user.id)
    await _safe_chat_action(message)
    try:
        result = await ai_chat.answer_async(state, body, history)
    except Exception:
        logger.exception("ИИ-бот: не удалось получить ответ ассистента")
        result = ai_chat.fallback_answer(state, body)

    reply = (result.get("reply") or "").strip() or "Не смог сформулировать ответ. Попробуй спросить иначе."
    actions = result.get("actions") or []
    rejected = result.get("rejected") or []
    notice = result.get("notice")
    push_history(chat_id, body, reply)

    esc = lambda s, limit=2500: _esc(s, limit)
    parts = [esc(reply, 1800)]
    if notice:
        parts.append("<i>" + esc(notice, 200) + "</i>")
    rows: List[List[InlineKeyboardButton]] = []
    if actions:
        lines = "\n".join("• " + esc(a.get("summary") or "", 160) for a in actions[:8])
        parts.append("<b>Предлагаю записать:</b>\n" + lines)
        bot_id = message.bot.id if getattr(message, "bot", None) is not None else 0
        code = put_pending(bot_id, chat_id, user.id, actions)
        kb = actions_kb(code)
        markup: Optional[InlineKeyboardMarkup] = kb
    else:
        markup = None
    if rejected:
        parts.append("<i>" + esc("Не смогу записать: %d — формат не подошёл." % len(rejected), 200) + "</i>")

    try:
        await message.answer("\n\n".join(parts), parse_mode=ParseMode.HTML, reply_markup=markup)
    except Exception:
        # Если Telegram не принял HTML (например, из-за необычных символов) —
        # отправляем простым текстом, чтобы пользователь не остался без ответа.
        logger.exception("ИИ-бот: не удалось отправить ответ, пробую простым текстом")
        plain = reply + (("\n\n" + notice) if notice else "")
        if actions:
            plain += "\n\nПредлагаю записать:\n" + "\n".join("• " + (a.get("summary") or "") for a in actions)
        await message.answer(plain, reply_markup=markup)
    return True


def _esc(value: Any, limit: int = 2500) -> str:
    text = value if isinstance(value, str) else str(value or "")
    if len(text) > limit:
        text = text[:limit].rstrip() + "…"
    return (text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


# ---------------------------------------------------------------------------
# Команды
# ---------------------------------------------------------------------------


@router.message(Command("ai"))
async def cmd_ai(message: types.Message) -> None:
    """«/ai вопрос» или просто «/ai» — войти в ИИ-диалог."""
    if not message.from_user:
        return
    text = (message.text or "").strip()
    body = text[len("/ai"):].strip() if text.lower().startswith("/ai") else ""
    chat_id = _chat_key(message)
    if not body:
        mark_ai_mode(chat_id)
        await message.answer(
            "🤖 <b>ИИ-ассистент Synapse</b>\n\n" + _esc(AI_HINT), parse_mode=ParseMode.HTML,
            reply_markup=ai_menu_kb())
        return
    await handle_ai_message(message, body)


@router.message(Command("stop_ai"))
async def cmd_stop_ai(message: types.Message) -> None:
    leave_ai_mode(_chat_key(message))
    await message.answer("Вышел из ИИ-чата. Снова позови Synapse, если понадоблюсь.")


@router.message(Command("insights"))
async def cmd_insights(message: types.Message) -> None:
    """«/insights» — что Synapse замечает в данных пользователя.

    Наблюдения детерминированные (ai_insights), без LLM: коротко, с опорой
    на реальные записи и без диагнозов. Ничего не сохраняем.
    """
    user = getattr(message, "from_user", None)
    if user is None:
        return
    if not _has_access(user.id):
        await message.answer(
            "ИИ-ассистент Synapse доступен на активном тарифе или в пробном периоде. Тарифы: /plans",
            reply_markup=_paywall_kb())
        return
    state = _load_state(user.id)
    try:
        items = ai_insights.build_insights(state)
    except Exception:
        logger.exception("ИИ-бот: не удалось собрать наблюдения")
        items = []
    if not items:
        await message.answer(ai_insights.EMPTY_TEXT)
        return
    try:
        html = ai_insights.insights_telegram(state)
    except Exception:
        logger.exception("ИИ-бот: не удалось собрать текст наблюдений")
        html = ""
    if html:
        try:
            await message.answer(html, parse_mode=ParseMode.HTML)
            return
        except Exception:
            logger.exception("ИИ-бот: не удалось отправить наблюдения, пробую простым текстом")
    try:
        await message.answer(ai_insights.insights_reply(state))
    except Exception:
        logger.exception("ИИ-бот: не удалось отправить наблюдения")


# ---------------------------------------------------------------------------
# Колбэки подтверждения: aiy:ok:<code> / aiy:no:<code>
# ---------------------------------------------------------------------------


async def ai_callback(callback: CallbackQuery) -> None:
    data = callback.data or ""
    parts = data.split(":", 2)
    decision = parts[1] if len(parts) > 1 else ""
    code = parts[2] if len(parts) > 2 else ""
    user = callback.from_user
    message = callback.message
    if user is None:
        await callback.answer()
        return
    if decision == "no":
        if message is not None:
            bot_id = callback.bot.id if callback.bot else 0
            drop_pending(bot_id, getattr(getattr(message, "chat", None), "id", None), code)
        await callback.answer("Отменил")
        if message is not None:
            try:
                await message.edit_text("❌ Отменил — ничего не записал.")
            except Exception:
                pass
        return

    if message is None:
        await callback.answer()
        return
    bot_id = callback.bot.id if callback.bot else 0
    chat_id = message.chat.id
    row = get_pending(bot_id, chat_id, code)
    if not row:
        await callback.answer("Эта карточка уже устарела или применена. Попроси Synapse ещё раз.", show_alert=True)
        return
    if row.get("owner") != user.id:
        await callback.answer("Подтвердить может только тот, кто попросил.", show_alert=True)
        return
    try:
        allowed = access.check_access(user.id).allowed
    except Exception:
        allowed = True
    if not allowed:
        await callback.answer("Нужен активный тариф или пробный период. /plans", show_alert=True)
        return

    state = _load_state(user.id)
    try:
        result = ai_chat.apply_actions(state, row.get("actions") or [])
    except Exception:
        logger.exception("ИИ-бот: не удалось применить действия")
        await callback.answer("Не получилось применить. Попробуй ещё раз.", show_alert=True)
        return
    if result.get("changed"):
        try:
            userstate.save_state(user.id, _username(user), state)
        except Exception:
            logger.exception("ИИ-бот: не удалось сохранить состояние")
            await callback.answer("Не смог сохранить. Попробуй ещё раз — действие не потеряется.", show_alert=True)
            return
    drop_pending(bot_id, chat_id, code)

    lines = ["✅ <b>Записал</b>"]
    for item in result.get("applied") or []:
        lines.append("• " + _esc(item.get("summary") or "", 180))
    if result.get("skipped"):
        lines.append("")
        lines.append("<i>Не записал:</i>")
        for item in result["skipped"][:8]:
            lines.append("• " + _esc(item.get("summary") or "действие", 120) + " — " + _esc(item.get("reason") or "", 160))
    if result.get("changed"):
        lines.append("")
        lines.append("В приложении всё уже на месте.")
    else:
        lines[1:] = ["Ничего не изменил: " + (_esc((result["skipped"] or [{}])[0].get("reason") or "нечего записывать", 200))]
    text_out = "\n".join(lines)
    await callback.answer("Готово" if result.get("changed") else "Нечего записывать")
    try:
        await message.edit_text(text_out, parse_mode=ParseMode.HTML)
    except Exception:
        try:
            await message.edit_text(re.sub(r"<[^>]+>", "", text_out))
        except Exception:
            pass


register_done = False


def register(r: Router = router) -> None:
    global register_done
    if register_done or getattr(r, "_ai_bot_registered", False):
        return
    register_done = True
    r._ai_bot_registered = True
    r.callback_query.register(ai_callback, F.data.startswith("aiy:"))


register()
