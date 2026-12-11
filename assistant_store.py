"""Помощник в боте: диалог «скажи фразу — я запишу».

Модуль держит только слой общения и хранения черновика. Сам разбор текста —
в ai.py, состояние пользователя — в userstate.py. Здесь ничего не пишется в
приложение автоматически: сначала карточка «Понял: ...», потом кнопка
«Сохранить».

Почему так: помощник получает последним всё, что человек написал боту — от
вопроса про тарифы до сообщения в клубе. Молчаливая запись «понял, сохранил»
на такой фразе испортила бы дневник, поэтому запись всегда через подтверждение.
"""

from __future__ import annotations

import datetime as dt
import html
import json
import logging
from typing import Any, Dict, Optional

from aiogram import F, Router, types
from aiogram.enums import ParseMode
from aiogram.filters import Command
from aiogram.types import (CallbackQuery, InlineKeyboardButton,
                           InlineKeyboardMarkup)

import access
import ai
import userstate

logger = logging.getLogger(__name__)

router = Router()
#: Обработчики регистрируются здесь сразу: bot.py только подключает роутер
#: через `dp.include_router(assistant_store.router)`.
#: Сколько байт текста в объяснении (защита от гигантских вставок).
MAX_TEXT = ai.MAX_TEXT
#: Сколько минут живёт черновик «Понял: ...» — потом надо проговорить заново.
DRAFT_TTL_SECONDS = 15 * 60

# ===========================================================================
# Тексты
# ===========================================================================

HELP_TEXT = (
    "<b>Помощник // говори, я запишу</b>\n\n"
    "Скажи одну фразу, как другу, — я сам разложу её по разделам:\n"
    "• <i>«голова болит и температура 38»</i> — здоровье\n"
    "• <i>«сделал 10 отжиманий»</i> — тренировки\n"
    "• <i>«потратил 1500 на продукты»</i> — деньги\n"
    "• <i>«съел тарелку борща»</i> — калории\n"
    "• <i>«настроение 7, выпил 2 литра воды»</i> — настроение и вода\n"
    "• <i>«как прошёл день: утром бегал, вечером читал»</i> — дневник\n\n"
    "Фактов можно напихать сколько угодно в одну фразу. Сначала покажу, что "
    "понял, — запишется только после «Сохранить», чтобы я не испортил дневник "
    "своими догадками.\n\n"
    "Голосовое тоже подойдёт, если в нём есть расшифровка. Не понял — скажи "
    "иначе, не стесняйся."
)

NOHUMAN_TEXT = (
    "Не понял, что записывать. Скажи конкретнее: что болит, сколько сделал, "
    "сколько потратил. /assist — примеры."
)

CANCEL_TEXT = "Отменил. Ничего не записал."
NOTHING_TEXT = ("Это уже сохранено, или черновик протух — он живёт 15 минут. "
                "Скажи фразу заново.")
UNAVAILABLE_TEXT = (
    "Помощник сейчас без базы — записывать некуда. Приложение при этом работает."
)


def _kb(*rows) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=list(rows))


def _start_kb() -> InlineKeyboardMarkup:
    return _kb(
        [InlineKeyboardButton(text="✅ Как сказать", callback_data="as.m:help")],
        [InlineKeyboardButton(text="❌ Отмена", callback_data="as.m:no")],
    )


# ===========================================================================
# Хранилище «последний разбор» в памяти процесса
# ===========================================================================
#
# В базе хранить незачем: черновик живёт минуты и только до подтверждения.
# Храним по (uid_бота, chat_id): один процесс, один пользователь.
#
# Код разбора случайный: по нему кнопка находит, что именно сохранять.
# Так «Сохранить» из старого сообщения не запишет новую фразу — код не сойдётся.

import random
import string
import time

_DRAFTS: Dict[tuple, Dict[str, Any]] = {}


def _new_code() -> str:
    return "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(10))


def put_draft(bot_id: int, chat_id: int, text: str, draft: ai.Draft) -> str:
    code = _new_code()
    _DRAFTS[(bot_id, chat_id)] = {
        "code": code,
        "text": text,
        "draft": draft,
        "at": time.time(),
    }
    return code


def get_draft(bot_id: int, chat_id: int, code: str) -> Optional[Dict[str, Any]]:
    row = _DRAFTS.get((bot_id, chat_id))
    if not row:
        return None
    if time.time() - row["at"] > DRAFT_TTL_SECONDS:
        _DRAFTS.pop((bot_id, chat_id), None)
        return None
    if not isinstance(code, str) or code != row["code"]:
        return None
    return row


def drop_draft(bot_id: int, chat_id: int) -> None:
    _DRAFTS.pop((bot_id, chat_id), None)


# ===========================================================================
# Сохранение
# ===========================================================================


def _load_state(telegram_id: int) -> Dict[str, Any]:
    """Читает состояние. Возвращает словарь даже при сбое базы (пустой)."""
    if not userstate.has_database():
        raise RuntimeError("нет базы")
    stored = userstate.get_state(telegram_id)
    state = (stored or {}).get("state")
    if isinstance(state, dict):
        return state
    return {}


def save_to_app(telegram_id: int, username: str, draft: ai.Draft) -> Dict[str, int]:
    """Вливает разбор в состояние и сохраняет. Возвращает счётчики."""
    state = _load_state(telegram_id)
    applied = ai.apply_draft(state, draft)
    if not applied:
        return {}
    userstate.save_state(telegram_id, username or "", ai.state_for_storage(state))
    return applied


def _username(user: Optional[types.User]) -> str:
    return (user.username or user.first_name or "") if user else ""


# ===========================================================================
# Доступ
# ===========================================================================


def _has_access(telegram_id: int) -> bool:
    """Помощник — часть приложения: нужна действующая подписка/триал."""
    try:
        return access.check_access(telegram_id).allowed
    except Exception:
        logger.exception("не удалось проверить доступ")
        # Не блокируем человека из-за сбоя проверки: запись в его же данные.
        return True


# ===========================================================================
# Хендлеры
# ===========================================================================


async def ask_handler(message: types.Message) -> None:
    if not message.from_user:
        return
    if not userstate.has_database():
        await message.answer(UNAVAILABLE_TEXT)
        return
    await message.answer(ai.help_text_html(), parse_mode=ParseMode.HTML)


async def voice_handler(message: types.Message) -> None:
    """Голосовое: Telegram отдаёт расшифровку, если она есть.

    Bot API прикладывает распознанный текст к голосовому сообщению, если
    провайдер включил транскрипцию. Своего распознавания нет намеренно:
    оно бы означало отправку голоса пользователя внешнему сервису.
    """
    if not message.from_user:
        return
    text = (getattr(message, "text", None) or getattr(message, "caption", None)
            or getattr(getattr(message, "voice", None), "transcript", None))
    if not isinstance(text, str) or not text.strip():
        await message.answer(
            "Голосовое получил, а текста в нём нет: Telegram не всегда "
            "прикладывает расшифровку.\n\n"
            "Продиктуй сам — кнопка микрофона на клавиатуре телефона, а текст "
            "отправь сюда. Или просто напиши: <i>сделал 10 отжиманий</i>.",
            parse_mode=ParseMode.HTML,
        )
        return
    applied = await handle_fact(message, text)
    if not applied:
        await message.answer(
            "В голосовом не нашёл, что записать. Скажи конкретнее: что болит, "
            "сколько сделал, сколько потратил.",
            parse_mode=ParseMode.HTML,
        )


async def handle_fact(message: types.Message, text: str) -> bool:
    """Разбирает фразу и показывает карточку подтверждения.

    Возвращает True, если разбор удался и человек увидел карточку.
    """
    if not message.from_user:
        return False
    if len(text) > MAX_TEXT:
        await message.answer("Слишком длинно. Скажи короче — я всё равно "
                             "разберу только часть.")
        return False
    draft = ai.parse(text)
    if draft.empty:
        return False
    if not _has_access(message.from_user.id):
        await message.answer(
            "Помощник — часть приложения: нужна подписка или активный пробный. "
            "/plans — посмотреть тарифы.",
            reply_markup=InlineKeyboardMarkup(
                inline_keyboard=[[InlineKeyboardButton(
                    text="💎 Тарифы", callback_data="plans")]]),
        )
        return False

    bot_id = message.bot.id if message.bot else 0
    code = put_draft(bot_id, message.chat.id, text, draft)
    await message.answer(
        ai.summary_html(draft) + "\n\n<b>Записать это в приложение?</b>",
        parse_mode=ParseMode.HTML,
        reply_markup=_kb(
            [InlineKeyboardButton(text="✅ Сохранить", callback_data="as.m:" + code),
             InlineKeyboardButton(text="❌ Отменить", callback_data="as.m:no")],
            [InlineKeyboardButton(text="✏️ Скажи иначе", callback_data="as.m:help")],
        ),
    )
    return True


async def save_callback(callback: CallbackQuery) -> None:
    if not callback.from_user or not callback.message:
        await callback.answer()
        return
    bot_id = callback.bot.id if callback.bot else 0
    chat_id = callback.message.chat.id
    code = (callback.data or "").split(":", 2)[-1]
    row = get_draft(bot_id, chat_id, code)
    if not row:
        await callback.answer(NOTHING_TEXT, show_alert=True)
        return
    try:
        applied = save_to_app(callback.from_user.id, _username(callback.from_user),
                              row["draft"])
    except Exception:
        logger.exception("помощник: не удалось сохранить")
        await callback.answer("Не смог сохранить. Попробуй ещё раз — фраза "
                              "не потеряется.", show_alert=True)
        return
    drop_draft(bot_id, chat_id)
    if not applied:
        await callback.answer()
        await callback.message.edit_text("Записывать нечего: фраза не распозналась.")
        return
    await callback.answer("Готово")
    await callback.message.edit_text(
        "✅ <b>Записал</b>\n\n" + ai.summary_html(row["draft"]).replace(
            "Понял", "Записал") +
        "\n\nВ приложении всё уже на месте.",
        parse_mode=ParseMode.HTML,
    )


async def cancel_callback(callback: CallbackQuery) -> None:
    if callback.message:
        drop_draft(callback.bot.id if callback.bot else 0, callback.message.chat.id)
        try:
            await callback.message.edit_text(CANCEL_TEXT)
        except Exception:
            pass
    await callback.answer()


async def help_callback(callback: CallbackQuery) -> None:
    if callback.message:
        drop_draft(callback.bot.id if callback.bot else 0, callback.message.chat.id)
    await callback.answer("Убрал. Скажи фразу заново.")
    if callback.message:
        try:
            await callback.message.edit_text(
                "Убрал. Теперь просто скажи фразу — текстом или голосом.",
                reply_markup=_kb([InlineKeyboardButton(
                    text="📖 Примеры фраз", callback_data="as.m:examples")]))
        except Exception:
            pass


async def examples_callback(callback: CallbackQuery) -> None:
    await callback.answer()
    if callback.message:
        await callback.message.edit_text(ai.help_text_html(),
                                         parse_mode=ParseMode.HTML)


# ===========================================================================
# Регистрация
# ===========================================================================


def register(r: Router = router) -> None:
    """Подключает помощника к роутеру бота.

    Вызывается один раз при импорте. Порядок важен: свободный текст (aiogram
    берёт первое совпадение) должен идти ПОСЛЕ этого обработчика, иначе фразы
    «потратил 1500 на еду» уйдут в общий ответ про команды.
    """
    if getattr(r, "_assistant_registered", False):
        return
    r._assistant_registered = True
    r.message.register(ask_handler, Command("assist"))
    r.message.register(ask_handler, Command("voice"))
    # Голосовое без команды: текст расшифровки aiogram кладёт в voice.message
    # только вместе с `text` в самом сообщении, поэтому проверяем оба места.
    r.message.register(voice_handler, F.voice)
    r.callback_query.register(
        save_callback,
        F.data.startswith("as.m:") & ~F.data.in_({"as.m:no", "as.m:help",
                                                  "as.m:examples"}))
    r.callback_query.register(cancel_callback, F.data == "as.m:no")
    r.callback_query.register(help_callback, F.data == "as.m:help")
    r.callback_query.register(examples_callback, F.data == "as.m:examples")


#: Подключаемся сразу при импорте: bot.py только делает
#: `Dispatcher().include_router(assistant_store.router)`.
register()


def menu_button() -> InlineKeyboardButton:
    return InlineKeyboardButton(text="🎙 Скажи, я запишу", callback_data="as.m:help")


def command_rows() -> list:
    """Строки описания для /help."""
    return [
        "/assist — скажи фразу, я запишу в приложение",
        "голосовое — то же, если в нём есть расшифровка",
    ]
