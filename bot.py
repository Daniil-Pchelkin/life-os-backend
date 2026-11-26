import asyncio
import os
from aiogram import Bot, Dispatcher, types
from aiogram.filters import CommandStart, Command
from aiogram.types import InlineKeyboardMarkup, InlineKeyboardButton, WebAppInfo

BOT_TOKEN = os.getenv("BOT_TOKEN", "YOUR_TELEGRAM_BOT_TOKEN")
WEBAPP_URL = os.getenv("WEBAPP_URL", "https://your-vercel-app.vercel.app")

dp = Dispatcher()


@dp.message(CommandStart())
async def cmd_start(message: types.Message):
    kb = InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="[ ЗАПУСТИТЬ AXIOM // LIFE_OS ]",
                    web_app=WebAppInfo(url=WEBAPP_URL),
                )
            ]
        ]
    )
    await message.answer(
        "<b>AXIOM // LIFE_OS АКТИВИРОВАН</b>\n\n"
        "5 векторов апгрейда:\n"
        "• <code>MIND</code> — Разум и Интеллект\n"
        "• <code>BODY</code> — Тело и Энергия\n"
        "• <code>INNER</code> — Психика и Баланс\n"
        "• <code>CAPITAL</code> — Дело и Капитал\n"
        "• <code>SOCIAL</code> — Отношения и Социум\n\n"
        "Выполняй протоколы, поднимай ранг и вызывай других на PvP-дуэли.",
        parse_mode="HTML",
        reply_markup=kb,
    )


@dp.message(Command("duel"))
async def cmd_duel(message: types.Message):
    kb = InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="[ ОТКРЫТЬ ARENA // PVP ]",
                    web_app=WebAppInfo(url=WEBAPP_URL),
                )
            ]
        ]
    )
    await message.answer(
        "Перейди в раздел <b>[02] ARENA</b> внутри Mini App, чтобы выбрать соперника и ставку XP.",
        parse_mode="HTML",
        reply_markup=kb,
    )


async def main():
    bot = Bot(token=BOT_TOKEN)
    await dp.start_polling(bot)


if __name__ == "__main__":
    asyncio.run(main())
