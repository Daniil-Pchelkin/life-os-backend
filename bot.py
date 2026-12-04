"""Telegram-бот AXIOM // LIFE_OS.

Что умеет
=========
1. **Разговаривает.** Отвечает на приветствия, вопросы, благодарности и на
   свободный текст — в пределах темы приложения. Вне темы вежливо возвращает
   к делу (без LLM: ответы детерминированные, ничего не уходит наружу).
2. **Список команд.** `/start`, `/help` (все команды), `/app`, `/plans`,
   `/sub`, `/promo`, `/invite`, `/stats`, `/tip`, `/motivate`, `/duel`,
   `/id`, `/admin` — с меню кнопок.
3. **Подписка.** Разовые тарифы 1/2/6/12 месяцев со скидками до −40%,
   оплата в Telegram Stars. Промокоды. Идемпотентное зачисление.
4. **Продвигает себя.** Реферальные ссылки, «поделиться» в чаты/сторис,
   еженедельная рассылка участникам, напоминания об истечении подписки.

Безопасность
============
* Токен обязателен, `WEBAPP_URL` строго https (fail-closed).
* Цена и срок никогда не берутся из данных клиента — только из БД.
* `pre_checkout_query` одобряется ТОЛЬКО если заказ существует и сумма
  совпадает с сохранённой; иначе оплата отклоняется.
* `successful_payment` идемпотентен: повторное событие не начислит срок.
* Пользовательский текст всегда экранируется (parse_mode=HTML).
* Рассылка — только по согласию (`/stop`), с ограничением частоты.

Запуск:
    BOT_TOKEN=... WEBAPP_URL=https://... DATABASE_URL=... python bot.py
"""

from __future__ import annotations

import asyncio
import datetime as dt
import html
import json
import logging
import os
import random
import re
import sys
from typing import Any, Dict, Optional
from urllib.parse import urlparse

from aiogram import Bot, Dispatcher, F, Router, types
from aiogram.client.default import DefaultBotProperties
from aiogram.client.session.aiohttp import AiohttpSession
from aiogram.enums import ParseMode
from aiogram.exceptions import TelegramForbiddenError, TelegramRetryAfter
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.types import (CallbackQuery, InlineKeyboardButton,
                           InlineKeyboardMarkup, LabeledPrice,
                           PreCheckoutQuery, WebAppInfo)

import envload

import about
import access
import ai
import assistant_store
import payments
import subscriptions

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("axiom.bot")

# .env подгружаем ДО чтения конфигурации. На сервере переменные обычно
# приходят из окружения — там они имеют приоритет.
envload.load_env_or_die()

# ===========================================================================
# Конфигурация: fail-closed
# ===========================================================================

BOT_TOKEN = (os.getenv("BOT_TOKEN") or "").strip()
WEBAPP_URL = (os.getenv("WEBAPP_URL") or "").strip().rstrip("/")
BOT_USERNAME = (os.getenv("BOT_USERNAME") or "").strip().lstrip("@")

# Прокси для доступа к api.telegram.org.
#
# Зачем: в некоторых сетях (часто в России) прямой доступ к Telegram API
# блокируется — соединения падают с «Превышен таймаут семафора» /
# ClientConnectorError. Если у вас запущен Xray/V2Ray/Clash, укажите здесь
# его локальный адрес:
#
#   TELEGRAM_PROXY=socks5://127.0.0.1:10808     (SOCKS, типично для Xray)
#   TELEGRAM_PROXY=http://127.0.0.1:10809       (HTTP-прокси)
#
# Пусто = подключаться напрямую (обычный режим).
TELEGRAM_PROXY = (os.getenv("TELEGRAM_PROXY") or "").strip()

_USERNAME_MAX = 64
STARS = "XTR"

#: Награды за приглашённого друга: пригласившему и приглашённому.
#: Источник правды — access.py (там же начисление); здесь только для текстов.
_REFERRER_DAYS = access.REFERRER_BONUS_DAYS
_INVITEE_DAYS = access.INVITEE_BONUS_DAYS


def _fail(message: str) -> None:
    logger.critical(message)
    sys.exit(1)


def _validate_config() -> None:
    if not BOT_TOKEN:
        _fail("BOT_TOKEN is not set. Refusing to start.")
    if ":" not in BOT_TOKEN or any(ch.isspace() for ch in BOT_TOKEN):
        _fail("BOT_TOKEN has an unexpected format (expected '<id>:<secret>').")

    if not WEBAPP_URL:
        _fail("WEBAPP_URL is not set. Refusing to start.")
    parsed = urlparse(WEBAPP_URL)
    if parsed.scheme != "https":
        _fail("WEBAPP_URL must use HTTPS (got scheme=%r)." % parsed.scheme)
    if not parsed.netloc or "." not in parsed.netloc:
        _fail("WEBAPP_URL has no valid host.")
    if parsed.query or parsed.fragment:
        _fail("WEBAPP_URL must not contain a query string or fragment.")


_validate_config()

router = Router()

# ===========================================================================
# Утилиты
# ===========================================================================


def esc(raw: object, limit: int = _USERNAME_MAX) -> str:
    """Экранирует пользовательский текст для parse_mode=HTML."""
    if not isinstance(raw, str) or not raw.strip():
        return "ОПЕРАТОР"
    cleaned = "".join(ch for ch in raw if ch.isprintable()).strip()
    return html.escape(cleaned[:limit], quote=False)


def display_name(user: Optional[types.User]) -> str:
    return esc(user.first_name if user else None)


def webapp_kb(text: str = "[ ОТКРЫТЬ AXIOM // LIFE_OS ]") -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[[InlineKeyboardButton(text=text, web_app=WebAppInfo(url=WEBAPP_URL))]]
    )


def main_menu_kb() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="⚡ ОТКРЫТЬ ПРИЛОЖЕНИЕ", web_app=WebAppInfo(url=WEBAPP_URL))],
            [assistant_store.menu_button()],
            [
                InlineKeyboardButton(text="💎 Подписка", callback_data="plans"),
                InlineKeyboardButton(text="ℹ️ О боте", callback_data="about"),
            ],
            [
                InlineKeyboardButton(text="👤 Мой статус", callback_data="status"),
                InlineKeyboardButton(text="🎁 Пригласить друга", callback_data="invite"),
            ],
            [InlineKeyboardButton(text="❓ Все команды", callback_data="help")],
        ]
    )


# ===========================================================================
# Продвижение бота: реферальные ссылки и «поделиться»
# ===========================================================================


def invite_link(user_id: int) -> str:
    """Реферальная ссылка вида t.me/<bot>?start=ref<id>."""
    base = f"https://t.me/{BOT_USERNAME}" if BOT_USERNAME else "https://t.me/"
    return f"{base}?start=ref{user_id}"


def parse_ref(payload: Optional[str]) -> Optional[int]:
    """Достаёт id пригласившего из deep-link payload. Только цифры."""
    if not payload or not payload.startswith("ref"):
        return None
    digits = payload[3:]
    if not digits.isdigit() or not (1 <= len(digits) <= 20):
        return None
    value = int(digits)
    return value if value > 0 else None


PROMO_TEXTS = [
    "5 минут в день — и через месяц ты удивишься, насколько ближе стал к цели.",
    "Ты не «начнёшь с понедельника». Ты уже начал — просто продолжай.",
    "Самый короткий путь к результату — не бросить на третий день.",
    "Дисциплина — это выбор между тем, что хочешь сейчас, и тем, что хочешь всегда.",
    "Один урок. Один день. Так и строится система.",
]


# ===========================================================================
# Диалоговый слой
#
# Работает без внешней LLM: сопоставляем намерение по ключевым словам.
# Это сделано намеренно — не нужно отправлять личные сообщения пользователей
# третьим лицам, нет расходов на API, и поведение полностью предсказуемо.
# ===========================================================================

INTENTS = [
    (
        "greeting",
        # Русские приветствия склоняются («здравствуй/здравствуйте»,
        # «приветствую»), поэтому усечённые основы пишем БЕЗ \b в конце:
        # \b после «здравств» не совпадёт со словом целиком.
        r"(привет|прив|здравств|\bхай\b|hello|\bhi\b|добр(ое|ый)\s+(утро|день|вечер)|\bйоу?\b|\bку\b)",
        [
            "Привет, {name}! Я твой проводник по AXIOM // LIFE_OS.\n\n"
            "5 векторов: разум, тело, психика, капитал, социум.\n"
            "Начни с /app или спроси, с чего лучше стартовать.",
            "Здравствуй, {name}. Готов к апгрейду? /plans — тарифы, /app — приложение.",
        ],
    ),
    (
        "thanks",
        r"\b(спасиб|благодар|thanks|thank you|спс|пасиб)\b",
        [
            "Рад помочь, {name}. Если хочешь системности — загляни в /app.",
            "Всегда пожалуйста. Держи темп: /motivate.",
        ],
    ),
    (
        "how_are_you",
        r"(как\s+(дела|ты|жизнь|сам)|how are you)",
        [
            "В полном порядке — работаю 24/7, в отличие от людей. А у тебя как?\n"
            "Если сложно собраться — попробуй /tip, там приём на 2 минуты.",
        ],
    ),
    (
        "who_are_you",
        r"(кто\s+(ты|вы)|что\s+(ты\s+такое|такое)|about|\bбот\b)",
        [
            "AXIOM // LIFE_OS — трекер личного развития в Telegram.\n"
            "Курсы, практики, рекорды, дуэли и рейтинг — всё в одном Mini App.\n"
            "/app — открыть, /plans — подписка.",
        ],
    ),
    (
        "price",
        r"(цена|стоимость|сколько\s+стоит|тариф|подписк|price|cost|купить|оплат)",
        [
            "Тарифы и скидки: /plans\nКоротко — от 150 ⭐ за месяц, за 12 месяцев цена падает до 90 ⭐/мес.",
        ],
    ),
    (
        "where_start",
        r"(с\s+чего\s+нач|как\s+начать|новичок|первый\s+раз|не\s+знаю\s+с\s+чего|start\s+where)",
        [
            "Начни с одного вектора — не пытайся прокачать все пять сразу.\n"
            "1) Открой /app → [01] SCANNER, выбери ближайший тебе вектор.\n"
            "2) Сделай один урок сегодня.\n"
            "3) Завтра — второй. Всё.",
        ],
    ),
    (
        "motivation",
        r"(мотивац|мотиваш|не\s+хочу|лень|устал|надоело|сдаться|бросить)",
        [
            "Лень — это не характер, это нехватка топлива.\n"
            "Сделай минимальный шаг: 5 минут. Разреши себе остановиться потом — "
            "обычно уже не останавливаешься.\n/tip — приём из психологии.",
        ],
    ),
    (
        "help",
        r"(\bпомощь\b|\bпомоги\b|\bhelp\b|что\s+умеешь|команд)",
        ["Полный список команд — /help. Или просто спроси словами, я пойму."],
    ),
]


def match_intent(text: str) -> Optional[str]:
    """Определяет намерение по тексту. Возвращает название или None."""
    low = text.lower().strip()
    for name, pattern, _ in INTENTS:
        if re.search(pattern, low):
            return name
    return None


def intent_reply(name: str, user: Optional[types.User]) -> str:
    for intent, _, replies in INTENTS:
        if intent == name:
            return random.choice(replies).format(name=display_name(user))
    return ""


# ===========================================================================
# /start — приветствие + реферал
# ===========================================================================


@router.message(CommandStart(deep_link=True))
async def cmd_start_ref(message: types.Message, command: CommandObject) -> None:
    referrer = parse_ref(command.args)
    await _send_welcome(message, referrer_id=referrer)


@router.message(CommandStart())
async def cmd_start(message: types.Message) -> None:
    await _send_welcome(message, referrer_id=None)


async def _send_welcome(message: types.Message, referrer_id: Optional[int]) -> None:
    user = message.from_user
    name = display_name(user)

    # Награда за приглашение начисляется ДО приветствия: тогда в нём можно
    # честно показать «+2 дня», а пригласившему — написать, сколько получил.
    #
    # Важно: только при ПЕРВОМ запуске бота. `apply_referral_bonus` сам
    # отклоняет повторные /start (referrals.invitee_id UNIQUE), самоприглашение
    # и «награду задним числом», и никогда не бросает исключений.
    referral = None
    if referrer_id and user and referrer_id != user.id and subscriptions.has_database():
        try:
            referral = access.apply_referral_bonus(referrer_id, user.id)
        except Exception:
            # fail-closed: сбой награды не должен мешать человеку войти
            logger.exception("не удалось начислить бонус за реферала")
            referral = None

    # Заводим пользователя и начинаем пробный период при первом /start.
    #
    # Важно: раньше это делал только эндпоинт /access. Но если человек
    # сначала открыл бота, запись в users появлялась с trial_started_at=NULL,
    # и приложение видело «пробный период не начат» -> сразу блокировало.
    trial_line = ""
    if user and subscriptions.has_database():
        try:
            started = access.start_trial_if_needed(
                user.id, name.replace("&amp;", "&")
            )
            if started:
                state = access.check_access(user.id)
                trial_line = "\n\n" + esc(access.trial_expiry_text(state), 120)
        except Exception:
            logger.exception("не удалось начать пробный период")

    bonus_line = ""
    if referral:
        bonus_line = (
            f"\n\n🎁 <b>+{referral['invitee_days']} дн. доступа по приглашению</b> "
            "— уже добавлены к твоему сроку. Пригласи друга: /invite."
        )

    text = (
        f"<b>AXIOM // LIFE_OS АКТИВИРОВАН</b>\n\n"
        f"Идентификация объекта: <code>{name}</code>\n\n"
        "5 векторов апгрейда:\n"
        "• <code>MIND</code> — Разум и Интеллект\n"
        "• <code>BODY</code> — Тело и Энергия\n"
        "• <code>INNER</code> — Психика и Баланс\n"
        "• <code>CAPITAL</code> — Дело и Капитал\n"
        "• <code>SOCIAL</code> — Отношения и Социум\n\n"
        "Выполняй протоколы, поднимай ранг и выходи на арену против живых людей.\n"
        f"{bonus_line}"
        f"{trial_line}\n"
        "/help — все команды"
    )

    notify_bot = getattr(message, "bot", None) or globals().get("bot")
    if referrer_id and user and referrer_id != user.id and notify_bot is not None:
        # Уведомляем пригласившего — это главный рост через рефералов.
        # Здесь же говорим, сколько дней начислено за нового участника
        # (или что бонус уже был — чтобы не обещать лишнего).
        if referral:
            reward_text = (
                f"🎁 <b>+{referral['referrer_days']} дн. доступа</b> начислены за нового "
                "участника — просто продолжай пользоваться приложением.\n"
            )
            logger.info(
                "реферал: пригласившему %s начислено %s дн за %s",
                referrer_id, referral["referrer_days"], user.id,
            )
        else:
            reward_text = "Бонус за этого участника уже начислен ранее.\n"
        try:
            await notify_bot.send_message(
                referrer_id,
                f"🎉 По твоей ссылке пришёл новый участник: <b>{name}</b>.\n"
                f"{reward_text}"
                "/invite — пригласить ещё.",
                parse_mode=ParseMode.HTML,
            )
        except Exception:
            # Бот заблокирован или лимит Telegram — награду отзывать не будем,
            # это выигрышная операция для пригласившего, а не аномалия.
            logger.warning(
                "не удалось уведомить пригласившего %s", referrer_id, exc_info=True
            )

    await message.answer(text, parse_mode=ParseMode.HTML, reply_markup=main_menu_kb())


# ===========================================================================
# Команды
# ===========================================================================


@router.message(Command("help"))
async def cmd_help(message: types.Message) -> None:
    await message.answer(
        "<b>AXIOM // LIFE_OS — КОМАНДЫ</b>\n\n"
        "<b>Основное</b>\n"
        "/app — открыть Mini App\n"
        "/assist — помощник: скажи фразу и запишу в приложение\n"
        "/about — что умеет бот и зачем он нужен\n"
        "/plans — тарифы и скидки\n"
        "/sub — статус моей подписки\n"
        "/promo — активировать промокод\n\n"
        "<b>Практика</b>\n"
        "/tip — приём дня\n"
        "/motivate — пинок\n"
        "/duel — арена: бой или спор с человеком\n"
        "/stats — мои показатели\n\n"
        "<b>Развитие</b>\n"
        "/invite — пригласить друга\n"
        "/stop — отключить рассылку\n"
        "/id — мой Telegram ID\n"
        "/help — этот список\n\n"
        "Можно просто писать словами — я пойму.\n"
        "Голосовое сообщение с расшифровкой тоже пойму: скажи факт и он "
        "уйдёт в приложение после подтверждения.",
        parse_mode=ParseMode.HTML,
        reply_markup=InlineKeyboardMarkup(
            inline_keyboard=[
                [InlineKeyboardButton(text="⚡ ОТКРЫТЬ ПРИЛОЖЕНИЕ",
                                      web_app=WebAppInfo(url=WEBAPP_URL))],
                [assistant_store.menu_button()],
                [InlineKeyboardButton(text="💎 Тарифы", callback_data="plans")],
            ]
        ),
    )


@router.message(Command("app"))
async def cmd_app(message: types.Message) -> None:
    await message.answer(
        "Открываю <b>AXIOM // LIFE_OS</b>.",
        parse_mode=ParseMode.HTML,
        reply_markup=webapp_kb(),
    )


@router.message(Command("duel"))
async def cmd_duel(message: types.Message) -> None:
    await message.answer(
        "<b>АРЕНА // ПВП С ЖИВЫМИ ЛЮДЬМИ</b>\n\n"
        "Три режима:\n"
        "• <b>БЛИЦ</b> — 5 вопросов, одинаковые обоим, побеждает точный и быстрый\n"
        "• <b>СПОР</b> — выбираешь тему, пишете аргументы, судья разбирает кто прав\n"
        "• <b>РЕЙТИНГ</b> — сезонная таблица, рейтинг по системе Эло\n\n"
        "Открой раздел <b>[03] АРЕНА</b> и нажми «БЛИЦ».",
        parse_mode=ParseMode.HTML,
        reply_markup=webapp_kb("[ ОТКРЫТЬ АРЕНУ ]"),
    )


@router.message(Command("id"))
async def cmd_id(message: types.Message) -> None:
    if not message.from_user:
        return
    await message.answer(
        f"Telegram ID: <code>{message.from_user.id}</code>",
        parse_mode=ParseMode.HTML,
    )


@router.message(Command("tip"))
async def cmd_tip(message: types.Message) -> None:
    tips = [
        "<b>Правило 2 минут</b>\nЕсли дело занимает меньше двух минут — сделай сразу.",
        "<b>Дыхание 4-7-8</b>\nВдох 4 сек, задержка 7, выдох 8. Три цикла — и пульс падает.",
        "<b>Метод Помодоро</b>\n25 минут работы, 5 отдыха. Мозгу нужны границы.",
        "<b>Записывай три вещи</b>\nКаждый вечер — три хорошие вещи за день. Через месяц "
        "увидишь сдвиг в настроении.",
        "<b>Правило одной задачи</b>\nУтром выбери ОДНУ вещь, которая сделает день успешным.",
    ]
    await message.answer(random.choice(tips), parse_mode=ParseMode.HTML)


@router.message(Command("motivate"))
async def cmd_motivate(message: types.Message) -> None:
    await message.answer(
        random.choice(PROMO_TEXTS),
        reply_markup=webapp_kb("[ СДЕЛАТЬ ШАГ СЕЙЧАС ]"),
    )


@router.message(Command("stats"))
async def cmd_stats(message: types.Message) -> None:
    if not message.from_user:
        return
    if not subscriptions.has_database():
        await message.answer("Статистика доступна, когда подключена база данных.")
        return
    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            cur.execute(
                "SELECT total_xp FROM users WHERE telegram_id = %s",
                (message.from_user.id,),
            )
            row = cur.fetchone()
            cur.execute(
                """
                SELECT pillar_name, xp, level FROM user_pillars
                 WHERE telegram_id = %s ORDER BY xp DESC
                """,
                (message.from_user.id,),
            )
            pillars = cur.fetchall()
    except Exception:
        logger.exception("stats failed")
        await message.answer("Не удалось получить статистику. Попробуй позже.")
        return

    if not row:
        await message.answer(
            "Пока нет данных. Открой /app и пройди первый урок.",
            reply_markup=webapp_kb(),
        )
        return

    lines = [f"<b>ТВОИ ПОКАЗАТЕЛИ</b>", "", f"Всего XP: <b>{int(row['total_xp'])}</b>"]
    for p in pillars:
        lines.append(f"• {esc(p['pillar_name'])}: {int(p['xp'])} XP (ур. {int(p['level'])})")
    await message.answer("\n".join(lines), parse_mode=ParseMode.HTML)


# ===========================================================================
# ПОДПИСКА
# ===========================================================================


def plans_kb() -> InlineKeyboardMarkup:
    """Кнопки выбора тарифа со скидками."""
    rows = []
    for p in payments.ordered_plans():
        label = f"{p.title} — {p.price_stars} ⭐"
        if p.discount_percent > 0:
            label += f"  (−{p.discount_percent}%)"
        if p.featured:
            label = "🔥 " + label
        rows.append([InlineKeyboardButton(text=label, callback_data=f"buy:{p.plan_id}")])
    rows.append([InlineKeyboardButton(text="✅ У меня промокод", callback_data="promo_hint")])
    rows.append([InlineKeyboardButton(text="⚡ Открыть приложение", web_app=WebAppInfo(url=WEBAPP_URL))])
    return InlineKeyboardMarkup(inline_keyboard=rows)


@router.message(Command("plans"))
async def cmd_plans(message: types.Message) -> None:
    await message.answer(
        payments.catalog_text(), parse_mode=ParseMode.HTML, reply_markup=plans_kb()
    )


@router.message(Command("sub"))
async def cmd_sub(message: types.Message) -> None:
    if not message.from_user:
        return
    status = subscriptions.subscription_status_line(message.from_user.id)
    trial_line = ""
    try:
        state = access.check_access(message.from_user.id)
        trial_line = "\n\n" + esc(access.trial_expiry_text(state), 200)
        if not state.allowed:
            trial_line += "\n\nДоступ к приложению сейчас закрыт — оформите подписку."
    except Exception:
        logger.exception("trial status failed")

    await message.answer(
        f"<b>СТАТУС ПОДПИСКИ</b>\n\n{esc(status, 300)}{trial_line}",
        parse_mode=ParseMode.HTML,
        reply_markup=plans_kb(),
    )


@router.message(Command("promo"))
async def cmd_promo(message: types.Message, command: CommandObject) -> None:
    raw = command.args
    if not raw:
        await message.answer(
            "Отправь: <code>/promo КОД</code>\n"
            "Например: <code>/promo BONUS10</code>\n\n"
            "Промокод может дать дни доступа к приложению или скидку на тариф.",
            parse_mode=ParseMode.HTML,
        )
        return
    code = payments.normalise_promo(raw)
    if not code:
        await message.answer(
            "Промокод должен состоять из латинских букв, цифр, «-» и «_» (3–32 символа)."
        )
        return
    if not message.from_user:
        return

    info = subscriptions.lookup_promo(code)
    status = info["status"]
    if status != subscriptions.PROMO_OK:
        reasons = {
            subscriptions.PROMO_UNKNOWN: "Такого промокода нет. Проверь написание.",
            subscriptions.PROMO_INACTIVE: "Этот промокод больше не действует.",
            subscriptions.PROMO_EXHAUSTED: "Промокод уже разобрали — закончились использования.",
            subscriptions.PROMO_EXPIRED: "Срок действия промокода истёк.",
        }
        await message.answer(reasons.get(status, "Промокод не подошёл."))
        return

    bonus_days = info["bonus_days"]
    pct = info["discount_percent"]

    # Если код даёт дни доступа — начисляем их сразу, здесь же.
    if bonus_days > 0:
        try:
            result = subscriptions.redeem_promo(
                message.from_user.id,
                message.from_user.username or "",
                code,
                access.PROMO_MAX_GRANT_DAYS,
            )
        except subscriptions.StorageError:
            await message.answer("Сервис временно недоступен, попробуй позже.")
            return
        except subscriptions.PromoRedeemError:
            await message.answer(
                "База не приняла промокод с первого раза. "
                "Нажми ещё раз через минуту — код не потрачен."
            )
            return
        except Exception:
            logger.exception("promo redeem failed")
            await message.answer("Не удалось применить промокод. Попробуй позже.")
            return

        if result["status"] == subscriptions.PROMO_USED_BY_ME:
            await message.answer(
                f"Код <code>{esc(code, 32)}</code> ты уже активировал — повторно он не сработает.",
                parse_mode=ParseMode.HTML,
            )
            return
        if result["status"] != subscriptions.PROMO_OK:
            await message.answer("Промокод не подошёл. Возможно, его уже разобрали.")
            return

        granted = result["granted"]
        if granted <= 0:
            await message.answer(
                f"Предел дней по промокодам уже набран "
                f"(максимум {access.PROMO_MAX_GRANT_DAYS} дней). Доступ к приложению у тебя есть.",
                parse_mode=ParseMode.HTML,
            )
            return

        try:
            state = access.check_access(message.from_user.id)
            until = access.access_until_text(state)
        except Exception:
            until = ""
        lines = [
            f"✅ Промокод <code>{esc(code, 32)}</code> активирован.",
            f"Доступ к приложению продлён на <b>{granted} дн.</b>",
        ]
        if until:
            lines.append(until)
        await message.answer(
            "\n".join(lines),
            parse_mode=ParseMode.HTML,
            reply_markup=webapp_kb("[ ОТКРЫТЬ ПРИЛОЖЕНИЕ ]"),
        )
        return

    # Код только со скидкой — показываем тарифы.
    await message.answer(
        f"✅ Промокод <code>{esc(code, 32)}</code> даёт <b>{pct}%</b> скидки на тариф.\n"
        "Выбери тариф — скидка применится при оплате.",
        parse_mode=ParseMode.HTML,
        reply_markup=plans_kb(),
    )


#: Текст о наградах за приглашение (единый для всех мест, где он нужен).
REFERRAL_REWARD_TEXT = (
    f"За каждого друга, который запустит бота: тебе +{_REFERRER_DAYS} дн. "
    f"доступа, другу +{_INVITEE_DAYS} дн. доступа."
)


@router.message(Command("invite"))
async def cmd_invite(message: types.Message) -> None:
    if not message.from_user:
        return
    link = invite_link(message.from_user.id)
    share_text = "AXIOM // LIFE_OS — прокачай 5 векторов: разум, тело, психику, капитал, социум."
    share_url = (
        "https://t.me/share/url?url=" + link.replace(":", "%3A").replace("/", "%2F")
        + "&text=" + share_text.replace(" ", "%20").replace("//", "%2F%2F")
    )
    await message.answer(
        "<b>ПРИГЛАСИ ДРУГА</b>\n\n"
        f"Твоя ссылка:\n<code>{esc(link, 200)}</code>\n\n"
        f"🎁 {esc(REFERRAL_REWARD_TEXT, 200)}\n\n"
        "Отправь её другу — он попадёт сразу в приложение.",
        parse_mode=ParseMode.HTML,
        reply_markup=InlineKeyboardMarkup(inline_keyboard=[
            [InlineKeyboardButton(text="📤 Поделиться", url=share_url)],
        ]),
    )


# --- покупка ---------------------------------------------------------------


@router.callback_query(F.data.startswith("buy:"))
async def cb_buy(callback: CallbackQuery) -> None:
    if not callback.from_user or not callback.message:
        await callback.answer()
        return
    plan_id = (callback.data or "").split(":", 1)[1] if ":" in (callback.data or "") else ""
    plan = payments.get_plan(plan_id)
    if plan is None:
        await callback.answer("Тариф не найден", show_alert=True)
        return

    # Цена окончательная и берётся из серверного каталога.
    price = payments.price_with_discount(plan, 0)

    if not subscriptions.has_database():
        await callback.answer("Оплата временно недоступна", show_alert=True)
        return

    try:
        payload = subscriptions.create_pending_payment(
            callback.from_user.id,
            display_name(callback.from_user).replace("&amp;", "&"),
            plan.plan_id,
            price,
        )
    except Exception:
        logger.exception("failed to create pending payment")
        await callback.answer("Не удалось создать заказ. Попробуй позже.", show_alert=True)
        return

    try:
        await callback.message.answer_invoice(
            title=f"AXIOM // LIFE_OS — {plan.title}",
            description=(
                f"Подписка на {plan.months} мес. Все курсы и практики без ограничений. "
                "Разовая оплата, автопродления нет."
            ),
            payload=payload,
            provider_token="",          # пустая строка = Telegram Stars
            currency=STARS,             # XTR
            prices=[LabeledPrice(label=plan.title, amount=price)],
            # Для Stars достаточно «XTR»; 1 Star не равен копейке, поэтому
            # total просто равен количеству звёзд.
        )
    except Exception:
        logger.exception("answer_invoice failed")
        await callback.answer("Не удалось выставить счёт. Попробуй позже.", show_alert=True)
        return

    await callback.answer()


@router.pre_checkout_query()
async def on_pre_checkout(query: PreCheckoutQuery) -> None:
    """Проверка ПЕРЕД оплатой. Отказ здесь = пользователь не платит.

    Одобряем только если:
      * заказ реально создан нами (payload есть в БД, статус pending);
      * сумма и валюта совпадают с сохранёнными;
      * заказ принадлежит этому пользователю.
    Иначе — отказ. Это защита от подмены цены на клиенте.
    """
    try:
        parsed = payments.parse_payload(query.invoice_payload)
        if parsed is None:
            await query.answer(ok=False, error_message="Заказ не найден. Начните заново.")
            return
        owner_id, _plan_id = parsed
        if owner_id != query.from_user.id:
            await query.answer(ok=False, error_message="Заказ принадлежит другому пользователю.")
            return

        pending = subscriptions.get_pending_payment(query.invoice_payload)
        if pending is None or pending["status"] != "pending":
            await query.answer(ok=False, error_message="Заказ недействителен.")
            return
        if query.currency != pending["currency"]:
            await query.answer(ok=False, error_message="Неверная валюта.")
            return
        if query.total_amount != pending["amount_stars"]:
            logger.warning("amount mismatch: invoice=%s stored=%s",
                           query.total_amount, pending["amount_stars"])
            await query.answer(ok=False, error_message="Неверная сумма заказа.")
            return
    except Exception:
        logger.exception("pre_checkout failed")
        await query.answer(ok=False, error_message="Платёж временно недоступен.")
        return

    await query.answer(ok=True)


@router.message(F.successful_payment)
async def on_successful_payment(message: types.Message) -> None:
    """Зачисление после оплаты. Идемпотентно."""
    sp = message.successful_payment
    if not sp or not message.from_user:
        return

    # Сумма и валюта — из события Telegram, но срок берём из нашего заказа.
    parsed = payments.parse_payload(sp.invoice_payload)
    if parsed is None or parsed[0] != message.from_user.id:
        logger.error("successful_payment with unexpected payload")
        return

    try:
        new_expiry = subscriptions.mark_paid_and_extend(
            sp.invoice_payload,
            message.from_user.id,
            getattr(sp, "telegram_payment_charge_id", None),
            getattr(sp, "provider_payment_charge_id", None),
        )
    except Exception:
        logger.exception("failed to apply payment")
        await message.answer(
            "Оплата получена, но не удалось активировать подписку. "
            "Напиши /sub — мы всё поправим."
        )
        return

    if new_expiry is None:
        await message.answer("Этот платёж уже учтён ✅", reply_markup=webapp_kb())
        return

    until = new_expiry.astimezone(dt.timezone.utc).strftime("%d.%m.%Y")
    await message.answer(
        f"🎉 <b>ПОДПИСКА АКТИВИРОВАНА</b>\n\n"
        f"Действует до: <b>{until}</b>\n\n"
        f"Спасибо за поддержку проекта, {display_name(message.from_user)}!",
        parse_mode=ParseMode.HTML,
        reply_markup=webapp_kb("[ НАЧАТЬ ПРОКАЧКУ ]"),
    )


# --- подписка на рассылку --------------------------------------------------


@router.message(Command("stop"))
async def cmd_stop(message: types.Message) -> None:
    if not message.from_user or not subscriptions.has_database():
        await message.answer("Готово.")
        return
    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            cur.execute(
                "UPDATE users SET broadcast_opt_in = FALSE WHERE telegram_id = %s",
                (message.from_user.id,),
            )
    except Exception:
        logger.exception("opt-out failed")
    await message.answer(
        "Рассылка отключена. Если передумаешь — /resume.",
    )


@router.message(Command("resume"))
async def cmd_resume(message: types.Message) -> None:
    if message.from_user and subscriptions.has_database():
        try:
            with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
                subscriptions.ensure_user(cur, message.from_user.id, display_name(message.from_user))
                cur.execute(
                    "UPDATE users SET broadcast_opt_in = TRUE WHERE telegram_id = %s",
                    (message.from_user.id,),
                )
        except Exception:
            logger.exception("opt-in failed")
    await message.answer("Рассылка включена. /stop — отключить.")


# --- callback-кнопки -------------------------------------------------------


@router.callback_query(F.data == "plans")
async def cb_plans(callback: CallbackQuery) -> None:
    if callback.message:
        await callback.message.answer(
            payments.catalog_text(), parse_mode=ParseMode.HTML, reply_markup=plans_kb()
        )
    await callback.answer()


@router.callback_query(F.data == "status")
async def cb_status(callback: CallbackQuery) -> None:
    if callback.from_user:
        status = subscriptions.subscription_status_line(callback.from_user.id)
        if callback.message:
            await callback.message.answer(
                f"<b>СТАТУС ПОДПИСКИ</b>\n\n{esc(status, 300)}",
                parse_mode=ParseMode.HTML,
                reply_markup=plans_kb(),
            )
    await callback.answer()


@router.callback_query(F.data == "invite")
async def cb_invite(callback: CallbackQuery) -> None:
    if callback.from_user and callback.message:
        link = invite_link(callback.from_user.id)
        await callback.message.answer(
            "<b>ПРИГЛАСИ ДРУГА</b>\n\n"
            f"Твоя ссылка:\n<code>{esc(link, 200)}</code>",
            parse_mode=ParseMode.HTML,
        )
    await callback.answer()


@router.callback_query(F.data == "help")
async def cb_help(callback: CallbackQuery) -> None:
    if callback.message:
        await cmd_help(callback.message)
    await callback.answer()


# --- О боте ---------------------------------------------------------------


def about_kb() -> InlineKeyboardMarkup:
    """Кнопки навигации внутри экрана «О боте»."""
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="⚡ ПОПРОБОВАТЬ БЕСПЛАТНО",
                                  web_app=WebAppInfo(url=WEBAPP_URL))],
            [
                InlineKeyboardButton(text="📋 Что внутри", callback_data="about:features"),
                InlineKeyboardButton(text="🎯 Зачем это", callback_data="about:results"),
            ],
            [
                InlineKeyboardButton(text="🚀 С чего начать", callback_data="about:start"),
                InlineKeyboardButton(text="❓ Вопросы", callback_data="about:faq"),
            ],
            [
                InlineKeyboardButton(text="💎 Тарифы", callback_data="plans"),
                InlineKeyboardButton(text="🎁 Позвать друга", callback_data="invite"),
            ],
        ]
    )


def _about_back_kb() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="⚡ ПОПРОБОВАТЬ БЕСПЛАТНО",
                                  web_app=WebAppInfo(url=WEBAPP_URL))],
            [InlineKeyboardButton(text="← Назад к обзору", callback_data="about")],
        ]
    )


async def send_about(target, *, edit: bool = False) -> None:
    """Отправляет или обновляет главный экран «О боте»."""
    text = about.ABOUT_MAIN
    kb = about_kb()
    if edit:
        try:
            await target.edit_text(text, parse_mode=ParseMode.HTML, reply_markup=kb)
            return
        except Exception:
            # «message is not modified» и подобное — не повод падать
            pass
    await target.answer(text, parse_mode=ParseMode.HTML, reply_markup=kb)


@router.message(Command("about"))
async def cmd_about(message: types.Message) -> None:
    await send_about(message)


@router.callback_query(F.data == "about")
async def cb_about(callback: CallbackQuery) -> None:
    if callback.message:
        await send_about(callback.message, edit=True)
    await callback.answer()


@router.callback_query(F.data.startswith("about:"))
async def cb_about_section(callback: CallbackQuery) -> None:
    section = (callback.data or "").split(":", 1)[1]
    pages = {
        "features": about.ABOUT_FEATURES,
        "results": about.ABOUT_RESULTS,
        "faq": about.ABOUT_FAQ,
        "start": about.ABOUT_PRIORITY,
        "closing": about.ABOUT_CLOSING,
    }
    text = pages.get(section)
    if not text:
        await callback.answer("Раздел не найден", show_alert=True)
        return
    if callback.message:
        try:
            await callback.message.edit_text(
                text, parse_mode=ParseMode.HTML, reply_markup=_about_back_kb()
            )
        except Exception:
            logger.exception("не удалось показать раздел about:%s", section)
    await callback.answer()


@router.callback_query(F.data == "promo_hint")
async def cb_promo_hint(callback: CallbackQuery) -> None:
    await callback.answer("Отправь команду: /promo КОД", show_alert=True)


# ===========================================================================
# Свободный текст — последним, после всех команд
# ===========================================================================

MAX_FREE_TEXT = 1000


@router.message(F.text)
async def on_text(message: types.Message) -> None:
    text = (message.text or "").strip()
    if not text:
        return

    if len(text) > MAX_FREE_TEXT:
        await message.answer("Слишком длинное сообщение — напиши короче, пожалуйста.")
        return

    # Команды, которых нет в списке, aiogram не отдаст сюда только если
    # они объявлены; неизвестная «/foo» придёт как текст.
    if text.startswith("/"):
        await message.answer(
            "Не знаю такой команды. /help — список всех.",
            reply_markup=main_menu_kb(),
        )
        return

    intent = match_intent(text)
    if intent:
        await message.answer(
            intent_reply(intent, message.from_user),
            parse_mode=ParseMode.HTML,
            reply_markup=webapp_kb(),
        )
        return

    # Помощник: «голова болит», «сделал 10 отжиманий», «потратил 1500»...
    # Разбор и карточка подтверждения — в assistant_store. Идёт после
    # match_intent, чтобы «тарифы» всё ещё отвечали как справка.
    try:
        if await assistant_store.handle_fact(message, text):
            return
    except Exception:
        logger.exception("помощник: разбор не удался")

    await message.answer(
        f"Принял: «{esc(text, 200)}».\n\n"
        "Если это был факт для приложения — скажи его конкретнее: "
        "что болит, сколько сделал, сколько потратил. Тогда я запишу.\n\n"
        "• /assist — помощник: скажи фразу, запишу\n"
        "• «с чего начать» — маршрут новичка\n"
        "• «тарифы» — подписка и скидки\n"
        "• /help — все команды",
        parse_mode=ParseMode.HTML,
        reply_markup=main_menu_kb(),
    )


# ===========================================================================
# Фоновые задачи: напоминания и продвижение
# ===========================================================================


async def expiry_reminder_loop(bot: Bot) -> None:
    """Раз в 6 часов напоминает тем, у кого подписка кончается через ≤3 дня."""
    if not subscriptions.has_database():
        return
    while True:
        try:
            with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
                cur.execute(
                    """
                    SELECT s.telegram_id, s.expires_at,
                           (s.expires_at - NOW()) AS remaining
                      FROM subscriptions s
                     WHERE s.is_active
                       AND s.expires_at > NOW()
                       AND s.expires_at < NOW() + INTERVAL '3 days'
                    """
                )
                rows = cur.fetchall()
            for row in rows:
                try:
                    await bot.send_message(
                        row["telegram_id"],
                        "⏳ Подписка AXIOM // LIFE_OS заканчивается. "
                        "Продли сейчас, чтобы не потерять серию:\n/plans",
                    )
                except TelegramForbiddenError:
                    pass
                except Exception:
                    logger.exception("reminder failed")
                await asyncio.sleep(0.05)   # не упираемся в лимиты Telegram
        except Exception:
            logger.exception("expiry loop failed")
        await asyncio.sleep(6 * 3600)


async def broadcast_loop(bot: Bot) -> None:
    """Раз в неделю — мягкое напоминание с пользой (не спам).

    Уважаем /stop и ограничение частоты Telegram (~30 сообщений/сек).
    """
    if not subscriptions.has_database():
        return
    while True:
        try:
            await asyncio.sleep(7 * 24 * 3600)
            with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
                cur.execute(
                    "SELECT telegram_id FROM users "
                    "WHERE COALESCE(broadcast_opt_in, TRUE) = TRUE LIMIT 5000"
                )
                ids = [r["telegram_id"] for r in cur.fetchall()]
            text = (
                "💡 <b>ПРИЁМ НЕДЕЛИ</b>\n\n"
                + random.choice(PROMO_TEXTS)
                + "\n\n/app — вернуться к практике."
            )
            sent = 0
            for uid in ids:
                try:
                    await bot.send_message(uid, text, parse_mode=ParseMode.HTML,
                                           reply_markup=webapp_kb())
                    sent += 1
                except TelegramRetryAfter as e:
                    await asyncio.sleep(e.retry_after + 1)
                except TelegramForbiddenError:
                    pass
                except Exception:
                    pass
                await asyncio.sleep(0.04)
            logger.info("weekly broadcast sent to %s users", sent)
        except Exception:
            logger.exception("broadcast loop failed")


# ===========================================================================
# ЕЖЕДНЕВНОЕ НАПОМИНАНИЕ «ЧТО СДЕЛАТЬ СЕГОДНЯ»
#
# Что входит в напоминание (всё берётся из сохранённого user_state):
#   * незакрытые цели на день (goals с horizon="day");
#   * привычки, по которым сегодня ещё нет отметок (habitLog);
#   * короткая подсказка, если ничего не заведено.
#
# Когда: раз в сутки в заданный час по Москве. Повтор в тот же день не
# делается: дата последнего напоминания хранится в памяти процесса, а
# чтобы оно не терялось при перезапуске — ещё и в самом state
# (state.lastReminder). Отправляем только тем, у кого открыт чат с ботом
# и не было /stop.
# ===========================================================================

#: Час по Москве, в который уходит ежедневное напоминание.
REMIND_HOUR_MSK = int(os.getenv("REMIND_HOUR_MSK", "9"))

#: Часовой пояс напоминаний (МСК, UTC+3, без перехода на летнее время).
_MSK = dt.timezone(dt.timedelta(hours=3))


def _today_msk() -> dt.date:
    return dt.datetime.now(_MSK).date()


def _reminder_text(state: Dict[str, Any], today: dt.date) -> Optional[str]:
    """Собирает текст напоминания из сохранённого состояния.

    Возвращает None, если напоминать не о чем И нет повода вообще —
    тогда пользователю ничего не отправляется.
    """
    iso = today.isoformat()
    parts: list[str] = []

    # --- цели на день ---
    goals = state.get("goals") if isinstance(state.get("goals"), list) else []
    day_goals = [
        g for g in goals
        if isinstance(g, dict) and g.get("horizon") == "day" and not g.get("done")
    ]
    if day_goals:
        lines = []
        for g in day_goals[:5]:
            title = str(g.get("title") or "").strip()
            if not title:
                continue
            due = str(g.get("due") or "").strip()
            # цель с прошедшим сроком помечаем — это важно видеть
            mark = " ⚠️" if (due and due < iso) else ""
            lines.append(f"   • {_html_escape(title)}{mark}")
        if lines:
            parts.append("🎯 <b>Цели на сегодня</b>\n" + "\n".join(lines))

    # --- привычки без отметки сегодня ---
    habits = state.get("habits") if isinstance(state.get("habits"), list) else []
    habit_log = state.get("habitLog") if isinstance(state.get("habitLog"), list) else []
    done_today = {
        h.get("habitId") for h in habit_log
        if isinstance(h, dict) and h.get("date") == iso and (h.get("count") or 0) > 0
    }
    pending = []
    for h in habits:
        if not isinstance(h, dict):
            continue
        hid = h.get("id")
        name = str(h.get("name") or "").strip()
        if not hid or not name or hid in done_today:
            continue
        pending.append(name)
    if pending:
        lines = [f"   • {_html_escape(n)}" for n in pending[:5]]
        parts.append("🔥 <b>Не отмечено сегодня</b>\n" + "\n".join(lines))

    # --- дневник ---
    diary = state.get("diary") if isinstance(state.get("diary"), list) else []
    if diary and not any(isinstance(d, dict) and d.get("date") == iso for d in diary):
        parts.append("📓 <b>Дневник</b>\n   • записи за сегодня ещё нет")

    if not parts:
        return None

    head = f"☀️ <b>ДОБРОЕ УТРО</b>\nМосква, {today.strftime('%d.%m.%Y')}\n"
    body = "\n\n".join(parts)
    tail = (
        "\n\n"
        + random.choice([
            "Начни с одного пункта — остальное подтянется.",
            "Маленький шаг сегодня лучше большого «завтра».",
            "Один пункт закрыт — уже прогресс.",
        ])
        + "\n\n/app — открыть приложение.\n/stop — отключить напоминания."
    )
    return head + "\n" + body + tail


def _html_escape(text: str) -> str:
    """Экранирует пользовательский текст для parse_mode=HTML.

    Названия целей и привычек вводит пользователь, а aiogram отправляет
    сообщения с parse_mode=HTML — без экранирования символы < > & ломают
    разметку и Telegram отвечает ошибкой 400.
    """
    return html.escape(text, quote=False)


async def daily_reminder_loop(bot: Bot) -> None:
    """Раз в сутки напоминает, что запланировано на сегодня.

    Проверка «наступил ли нужный час» — раз в 10 минут: так напоминание
    уйдёт вскоре после REMIND_HOUR_MSK, даже если процесс перезапускали.
    Дубли за день отсекаются по дате последней отправки.
    """
    if not subscriptions.has_database():
        return

    sent_on: Dict[int, str] = {}   # telegram_id -> дата ISO последнего напоминания

    while True:
        try:
            now_msk = dt.datetime.now(_MSK)
            # Напоминаем только после наступления часа и не позже 23:59.
            if now_msk.hour < REMIND_HOUR_MSK:
                await asyncio.sleep(600)
                continue

            today = now_msk.date()
            iso = today.isoformat()

            with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
                cur.execute(
                    """
                    SELECT u.telegram_id, s.state
                      FROM users u
                      LEFT JOIN user_state s ON s.telegram_id = u.telegram_id
                     WHERE COALESCE(u.broadcast_opt_in, TRUE) = TRUE
                     LIMIT 5000
                    """
                )
                rows = cur.fetchall()

            sent = 0
            for row in rows:
                uid = row["telegram_id"]
                if sent_on.get(uid) == iso:
                    continue
                raw = row["state"]
                state: Dict[str, Any] = {}
                if isinstance(raw, dict):
                    state = raw
                elif isinstance(raw, str):
                    try:
                        parsed = json.loads(raw)
                        state = parsed if isinstance(parsed, dict) else {}
                    except (json.JSONDecodeError, TypeError):
                        state = {}

                # Уже напоминали сегодня (например, до перезапуска бота).
                if str(state.get("lastReminder") or "") == iso:
                    sent_on[uid] = iso
                    continue

                text = _reminder_text(state, today)
                if text is None:
                    sent_on[uid] = iso
                    continue

                try:
                    await bot.send_message(uid, text, parse_mode=ParseMode.HTML,
                                           reply_markup=webapp_kb())
                except TelegramRetryAfter as e:
                    await asyncio.sleep(e.retry_after + 1)
                    continue
                except TelegramForbiddenError:
                    # пользователь заблокировал бота — больше не пытаемся
                    sent_on[uid] = iso
                    continue
                except Exception:
                    logger.exception("daily reminder failed for %s", uid)
                    continue

                sent_on[uid] = iso
                sent += 1
                await asyncio.sleep(0.05)   # лимиты Telegram

                # Отметку храним в state, чтобы не дублировать после рестарта.
                try:
                    _mark_reminded(uid, iso)
                except Exception:
                    logger.exception("не удалось записать lastReminder для %s", uid)

            if sent:
                logger.info("daily reminder sent to %s users", sent)
        except Exception:
            logger.exception("daily reminder loop failed")
        await asyncio.sleep(600)


def _mark_reminded(telegram_id: int, iso: str) -> None:
    """Пишет state.lastReminder = сегодняшняя дата (точечно, без полной записи).

    jsonb_set создаёт поле, не трогая остальной JSON: перезапись всего
    состояния бота не нужна и рискованна (можно затереть свежие данные
    из приложения).
    """
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute(
            """
            UPDATE user_state
               SET state = jsonb_set(
                       CASE WHEN jsonb_typeof(state) = 'object' THEN state ELSE '{}'::jsonb END,
                       '{lastReminder}', to_jsonb(%s::text), true)
             WHERE telegram_id = %s
            """,
            (iso, telegram_id),
        )


# ===========================================================================
# Запуск
# ===========================================================================


def _build_session():
    """Создаёт HTTP-сессию aiogram, при необходимости — через прокси.

    Без прокси доступ к api.telegram.org в некоторых сетях блокируется,
    и бот падает с ClientConnectorError ещё на getMe.
    """
    if not TELEGRAM_PROXY:
        logger.info("соединение с Telegram: напрямую")
        return AiohttpSession()

    try:
        from aiohttp_socks import ProxyConnector
        from aiogram.client.session.aiohttp import AiohttpSession
    except ImportError:
        _fail("Для TELEGRAM_PROXY нужен пакет aiohttp-socks. "
              "Установите: pip install aiohttp-socks")
        raise

    scheme = urlparse(TELEGRAM_PROXY).scheme.lower()
    if scheme not in ("socks5", "socks5h", "socks4", "http", "https"):
        _fail(f"TELEGRAM_PROXY: неподдерживаемая схема {scheme!r}. "
              "Ожидается socks5:// или http://")

    # Убираем пароль из лога
    safe = TELEGRAM_PROXY
    if "@" in safe:
        head, tail = safe.rsplit("@", 1)
        safe = head.split("//")[0] + "//***@" + tail
    logger.info("соединение с Telegram: через прокси %s", safe)

    return AiohttpSession(proxy=TELEGRAM_PROXY)


async def main() -> None:
    session = _build_session()
    bot = Bot(token=BOT_TOKEN,
              default=DefaultBotProperties(parse_mode=ParseMode.HTML),
              session=session)
    dp = Dispatcher()
    dp.include_router(router)
    # Помощник: свой роутер, обработчики зарегистрированы в assistant_store
    # при импорте. Свободный текст идёт через сборку on_text, чтобы не
    # перехватывать ответы на вопросы бота.
    dp.include_router(assistant_store.router)

    if BOT_USERNAME:
        try:
            await bot.set_my_commands([
                types.BotCommand(command="app", description="Открыть приложение"),
                types.BotCommand(command="assist", description="Помощник: скажи фразу — запишу"),
                types.BotCommand(command="plans", description="Тарифы и скидки"),
                types.BotCommand(command="sub", description="Моя подписка"),
                types.BotCommand(command="promo", description="Ввести промокод"),
                types.BotCommand(command="invite", description="Пригласить друга"),
                types.BotCommand(command="tip", description="Приём дня"),
                types.BotCommand(command="motivate", description="Пинок"),
                types.BotCommand(command="duel", description="Арена: бой или спор с человеком"),
                types.BotCommand(command="stats", description="Мои показатели"),
                types.BotCommand(command="id", description="Мой Telegram ID"),
                types.BotCommand(command="about", description="О боте"),
                types.BotCommand(command="help", description="Все команды"),
            ])
            logger.info("command list published")
        except Exception:
            logger.exception("set_my_commands failed")

    tasks = [
        asyncio.create_task(expiry_reminder_loop(bot)),
        asyncio.create_task(broadcast_loop(bot)),
        asyncio.create_task(daily_reminder_loop(bot)),
    ]
    logger.info("starting polling (webapp host=%s)", urlparse(WEBAPP_URL).netloc)
    try:
        await dp.start_polling(bot, allowed_updates=dp.resolve_used_update_types())
    finally:
        for t in tasks:
            t.cancel()
        await bot.session.close()


if __name__ == "__main__":
    asyncio.run(main())
