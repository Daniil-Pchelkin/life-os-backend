"""Telegram-бот AXIOM // LIFE_OS.

Безопасность
============

* Токен НЕ имеет значения по умолчанию. При отсутствии переменной бот
  падает на старте, а не пытается стартовать с заглушкой.
* `WEBAPP_URL` обязан быть HTTPS: Telegram Mini App требует HTTPS, а
  `http://`-адрес в кнопке — это downgrade-атака на пользователя.
* Ссылка Mini App не содержит токена и не логируется целиком.
* Управляемый объём текста: бот не отражает пользовательский ввод обратно
  в HTML-разметку (иначе `parse_mode='HTML'` = инъекция в сообщение).

Запуск:
    BOT_TOKEN=... WEBAPP_URL=https://... python bot.py
"""

from __future__ import annotations

import asyncio
import html
import logging
import os
import sys
from urllib.parse import urlparse

from aiogram import Bot, Dispatcher, types
from aiogram.filters import Command, CommandStart
from aiogram.types import (InlineKeyboardButton, InlineKeyboardMarkup,
                           WebAppInfo)

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("axiom.bot")

# --- Конфигурация: fail-closed -----------------------------------------------

BOT_TOKEN = (os.getenv("BOT_TOKEN") or "").strip()
WEBAPP_URL = (os.getenv("WEBAPP_URL") or "").strip().rstrip("/")

# Максимальная длина username в проекте (schema: VARCHAR(64)).
_USERNAME_MAX = 64


def _fail(message: str) -> "NoReturn":  # type: ignore[name-defined]
    logger.critical(message)
    # Не печатаем сам токен даже в сообщении об ошибке.
    sys.exit(1)


def _validate_config() -> None:
    if not BOT_TOKEN:
        _fail("BOT_TOKEN is not set. Refusing to start.")
    if ":" not in BOT_TOKEN:
        _fail("BOT_TOKEN has an unexpected format (expected '<id>:<secret>').")
    if any(ch.isspace() for ch in BOT_TOKEN):
        _fail("BOT_TOKEN contains whitespace; check the environment variable.")

    if not WEBAPP_URL:
        _fail("WEBAPP_URL is not set. Refusing to start.")
    parsed = urlparse(WEBAPP_URL)
    if parsed.scheme != "https":
        _fail("WEBAPP_URL must use HTTPS: Telegram Mini Apps and this bot "
              "require it. Got scheme=%r" % parsed.scheme)
    if not parsed.netloc or "." not in parsed.netloc:
        _fail("WEBAPP_URL has no valid host.")
    if parsed.query or parsed.fragment:
        _fail("WEBAPP_URL must not contain a query string or fragment.")


_validate_config()


def _safe_name(raw: object) -> str:
    """Имя для отображения: без HTML, ограниченной длины.

    Текст из Telegram (first_name/username) — это пользовательский ввод.
    В сообщении с parse_mode='HTML' его обязательно нужно экранировать,
    иначе можно внедрить разметку в чужой (или свой) чат.
    """
    if not isinstance(raw, str) or not raw.strip():
        return "ОПЕРАТОР"
    cleaned = "".join(ch for ch in raw if ch.isprintable()).strip()
    return html.escape(cleaned[:_USERNAME_MAX], quote=False)


dp = Dispatcher()


def _webapp_keyboard() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="[ ЗАПУСТИТЬ AXIOM // LIFE_OS ]",
                    web_app=WebAppInfo(url=WEBAPP_URL),
                )
            ]
        ]
    )


@dp.message(CommandStart())
async def cmd_start(message: types.Message) -> None:
    name = _safe_name(message.from_user.first_name if message.from_user else None)
    await message.answer(
        f"<b>AXIOM // LIFE_OS АКТИВИРОВАН</b>\n\n"
        f"Идентификация объекта: <code>{name}</code>\n\n"
        "5 векторов апгрейда:\n"
        "• <code>MIND</code> — Разум и Интеллект\n"
        "• <code>BODY</code> — Тело и Энергия\n"
        "• <code>INNER</code> — Психика и Баланс\n"
        "• <code>CAPITAL</code> — Дело и Капитал\n"
        "• <code>SOCIAL</code> — Отношения и Социум\n\n"
        "Выполняй протоколы, поднимай ранг и вызывай других на PvP-дуэли.",
        parse_mode="HTML",
        reply_markup=_webapp_keyboard(),
    )


@dp.message(Command("duel"))
async def cmd_duel(message: types.Message) -> None:
    await message.answer(
        "Перейди в раздел <b>[02] ARENA</b> внутри Mini App, "
        "чтобы выбрать соперника и ставку XP.",
        parse_mode="HTML",
        reply_markup=_webapp_keyboard(),
    )


@dp.message(Command("id"))
async def cmd_id(message: types.Message) -> None:
    """Показывает Telegram ID: нужен, чтобы выдать себе роль модератора.

    Без этой команды админ не может узнать MODERATOR_IDS, не залезая в логи.
    """
    if not message.from_user:
        return
    await message.answer(
        f"Telegram ID: <code>{message.from_user.id}</code>",
        parse_mode="HTML",
    )


async def main() -> None:
    bot = Bot(token=BOT_TOKEN)
    logger.info("starting polling (webapp host=%s)", urlparse(WEBAPP_URL).netloc)
    try:
        await dp.start_polling(bot, allowed_updates=dp.resolve_used_update_types())
    finally:
        await bot.session.close()


if __name__ == "__main__":
    asyncio.run(main())
