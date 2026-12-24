"""Telegram-бот Synapse.

Что умеет
=========
1. **Разговаривает.** Отвечает на приветствия, вопросы, благодарности и на
   свободный текст — в пределах темы приложения. Вне темы вежливо возвращает
   к делу (без LLM: ответы детерминированные, ничего не уходит наружу).
2. **Список команд.** `/start`, `/help` (все команды), `/app`, `/plans`,
   `/sub`, `/promo`, `/invite`, `/stats`, `/tip`, `/motivate`, `/duel`,
   `/id`, `/admin` — с меню кнопок.
3. **Подписка.** Разовые тарифы 1/2/6/12 месяцев и «Навсегда» (2 690 ₽),
   оплата ТОЛЬКО по СБП: бот показывает QR-код, человек платит из
   приложения своего банка. Промокоды. Идемпотентное зачисление.
4. **Продвигает себя.** Реферальные ссылки, «поделиться» в чаты/сторис,
   еженедельная рассылка участникам, напоминания об истечении подписки.

Безопасность
============
* Токен обязателен, `WEBAPP_URL` строго https (fail-closed).
* Цена и срок никогда не берутся из данных клиента — только из БД.
* Оплата подтверждается ТОЛЬКО по ответу API ЮKassa (не по телу вебхука
  и не по нажатию кнопки); сумма сверяется с заказом.
* Зачисление идемпотентно: повторный вебхук не начислит срок дважды.
* Пользовательский текст всегда экранируется (parse_mode=HTML).
* Рассылка — только по согласию (`/stop`), с ограничением частоты.

Запуск:
    BOT_TOKEN=... WEBAPP_URL=https://... DATABASE_URL=... \
    SBP_YOOKASSA_SHOP_ID=... SBP_YOOKASSA_SECRET=... python bot.py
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
import time
from typing import Any, Dict, Optional
from urllib.parse import quote, urlparse

from aiogram import Bot, Dispatcher, F, Router, types
from aiogram.client.default import DefaultBotProperties
from aiogram.client.session.aiohttp import AiohttpSession
from aiogram.enums import ParseMode
from aiogram.exceptions import TelegramForbiddenError, TelegramRetryAfter
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.types import (BufferedInputFile, CallbackQuery,
                           InlineKeyboardButton, InlineKeyboardMarkup,
                           WebAppInfo)

import httpx

import envload

import about
import access
import ai
import ai_bot
import analytics
import app_version
import apk_store
import assistant_store
import device_auth
import export_pdf
import payment_flow
import payments
import reading
import relationships
import sbp
import subscriptions
import userstate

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

# База API для внутренних вызовов бота (связка пары по deep-link).
# На Render бот и API — разные сервисы, поэтому PUBLIC_BASE_URL должен
# указывать на API. API_BASE_URL — явный override для локальной отладки.
API_BASE_URL = (
    (os.getenv("API_BASE_URL") or "").strip()
    or (os.getenv("PUBLIC_BASE_URL") or "").strip()
    or app_version.DEFAULT_PUBLIC_BASE_URL
).rstrip("/")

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
    # Query-строка разрешена: в неё добавляется метка сборки (b=...), чтобы
    # Telegram-webview не показывал закешированную старую страницу. Фрагмент
    # по-прежнему запрещён: его занимает telegram-web-app.js.
    if parsed.fragment:
        _fail("WEBAPP_URL must not contain a fragment.")


_validate_config()

router = Router()

# ===========================================================================
# Утилиты
# ===========================================================================


def esc(raw: object, limit: int = _USERNAME_MAX) -> str:
    """Экранирует пользовательский текст для parse_mode=HTML."""
    if not isinstance(raw, str) or not raw.strip():
        return "друг"
    cleaned = "".join(ch for ch in raw if ch.isprintable()).strip()
    return html.escape(cleaned[:limit], quote=False)


def display_name(user: Optional[types.User]) -> str:
    return esc(user.first_name if user else None)


#: Метка сборки для cache-busting внутри Telegram-webview. Меняется с каждой
#: версией APK/веба — иначе человек видит старую страницу из кеша.
WEBAPP_CACHE_TAG = (os.getenv("APP_BUILD_TAG") or app_version.DEFAULT_LATEST_VERSION).strip()


def webapp_url() -> str:
    """WEBAPP_URL с меткой сборки: Telegram не должен отдавать кеш."""
    if not WEBAPP_URL or not WEBAPP_CACHE_TAG:
        return WEBAPP_URL
    sep = "&" if "?" in WEBAPP_URL else "?"
    return WEBAPP_URL + sep + "b=" + quote(WEBAPP_CACHE_TAG, safe="")


#: Каким текстом подписываем кнопку меню бота. Она открывает приложение —
#: до этого в меню висела стандартная кнопка «Меню», и человек не догадывался,
#: что приложение вообще есть.
MENU_BUTTON_TEXT = "Открыть Synapse"


def menu_button_settings() -> Optional[Dict[str, str]]:
    """Настройки кнопки меню как словарь — чтобы тестировать без сети.

    None, если WEBAPP_URL не задан: кнопка без адреса приложение не откроет,
    и лучше оставить меню как есть, чем показывать сломанную кнопку.
    """
    url = webapp_url()
    if not url:
        return None
    return {"text": MENU_BUTTON_TEXT, "url": url}


async def publish_menu_button(bot: Bot) -> bool:
    """Ставит кнопку «Открыть Synapse» в меню бота (идемпотентно).

    Telegram перезаписывает кнопку одним и тем же значением, поэтому вызов
    безопасен при каждом старте. Ошибка (сеть, старая Bot API, отсутствие
    прав) не должна мешать боту работать: голосовые, команды и приём
    сообщений от кнопки меню не зависят.
    """
    settings = menu_button_settings()
    if settings is None:
        logger.info("menu button skipped: WEBAPP_URL is not set")
        return False
    try:
        await bot.set_chat_menu_button(
            menu_button=types.MenuButtonWebApp(
                text=settings["text"],
                web_app=WebAppInfo(url=settings["url"]),
            )
        )
        logger.info("chat menu button published")
        return True
    except Exception:
        logger.exception("set_chat_menu_button failed")
        return False


def webapp_kb(text: str = "[ Открыть Synapse ]") -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[[InlineKeyboardButton(text=text, web_app=WebAppInfo(url=webapp_url()))]]
    )


def _billing_free() -> bool:
    """Приложение бесплатное: подписки скрыты, код оплаты сохранён."""
    return True


def donate_kb() -> InlineKeyboardMarkup:
    """Кнопка ручного выбора суммы поддержки и вход в приложение."""
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="✏️ Указать сумму", callback_data="donate:custom")],
            [InlineKeyboardButton(text="⚡ Открыть приложение",
                                  web_app=WebAppInfo(url=webapp_url()))],
        ]
    )


def donate_text() -> str:
    return (
        "<b>Synapse бесплатный</b>\n\n"
        "Никаких подписок и сроков: все функции доступны без оплаты.\n"
        "Если хочешь поддержать проект — выбери сумму сам. "
        "Например, 100, 300 или 1000 ₽: нажми «Указать сумму» и напиши число. "
        "Это добровольно и ничего не блокирует; спасибо тебе."
    )


# Ожидание суммы пожертвования: user_id -> monotonic-время запроса.
_DONATE_PENDING: Dict[int, float] = {}
_DONATE_TTL = 15 * 60


def _donate_pending_get(uid: int) -> bool:
    ts = _DONATE_PENDING.get(uid)
    if not ts:
        return False
    if time.time() - ts > _DONATE_TTL:
        _DONATE_PENDING.pop(uid, None)
        return False
    return True


def _donate_cancel_kb() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text="Отмена", callback_data="donate:cancel")],
    ])


async def _ask_donate_amount(target, uid: int = 0) -> None:
    """Просит написать сумму пожертвования числом."""
    if not uid:
        try:
            uid = int(target.from_user.id)
        except Exception:
            return
    uid = int(uid)
    _DONATE_PENDING[uid] = time.time()
    await target.answer(
        "<b>Поддержка проекта</b>\n\n"
        "Напиши сумму в рублях одним сообщением — от 10 до 100 000 ₽.\n"
        "Например: <code>300</code> или <code>1 000</code>.\n\n"
        "Приложение остаётся бесплатным при любой поддержке.",
        parse_mode=ParseMode.HTML,
        reply_markup=_donate_cancel_kb(),
    )


async def _send_donation_order(message: types.Message, uid: int, amount_kop: int) -> None:
    """Создаёт платёж на выбранную сумму и присылает ссылку на СБП."""
    username = ""
    if getattr(message, "from_user", None) is not None:
        username = message.from_user.username or display_name(message.from_user)
    try:
        token = await asyncio.to_thread(
            subscriptions.create_donation_order, uid, username, amount_kop
        )
        payment = await asyncio.to_thread(
            sbp.create_payment, amount_kop, "Поддержка Synapse", token, uid
        )
        await asyncio.to_thread(subscriptions.attach_sbp_payment,
                                token, payment["payment_id"], payment.get("qr_text"))
        pay_url = payment.get("url") or sbp.order_url(token)
        text = (
            f"<b>Поддержка Synapse: {payments.format_rub(amount_kop)}</b>\n\n"
            "1. Нажми кнопку «Поддержать по СБП»\n"
            "2. Выбери банк — приложение банка откроется само\n"
            "3. Подтверди платёж\n\n"
            "<i>Спасибо! Это добровольное пожертвование: приложение "
            "остаётся бесплатным, ничего не блокируется.</i>"
        )
        await message.answer(
            text + f"\n\nСтраница оплаты: {esc(pay_url, 300)}",
            parse_mode=ParseMode.HTML,
            reply_markup=order_kb(token, pay_url),
        )
    except Exception as exc:
        logger.exception("failed to create donation payment")
        text = payment_flow.describe_error(exc) if isinstance(exc, Exception) else ""
        if isinstance(exc, ValueError):
            text = "Сумма не подошла. Напиши число от 10 до 100 000 рублей."
        await message.answer(text or "Не получилось создать платёж. Попробуй позже.")


def main_menu_kb() -> InlineKeyboardMarkup:
    billing_btn = InlineKeyboardButton(text="❤️ Поддержать проект", callback_data="donate")
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="⚡ Открыть приложение", web_app=WebAppInfo(url=webapp_url()))],
            [InlineKeyboardButton(text="📲 Скачать APK для Android", callback_data="apk")],
            [assistant_store.menu_button()],
            [
                billing_btn,
                InlineKeyboardButton(text="ℹ️ О боте", callback_data="about"),
            ],
            [
                InlineKeyboardButton(text="👤 Мой статус", callback_data="status"),
                InlineKeyboardButton(text="🎁 Позвать друга", callback_data="invite"),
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
    "Пять минут сегодня лучше пяти часов в воскресенье. Проверено на тех, кто «начнёт с понедельника».",
    "Ты не начинаешь заново. Продолжаешь, просто с паузой.",
    "Скучные доходят до конца. Они не переизобретают систему каждый вторник.",
    "Дисциплина не про силу воли. Это выключить телефон, когда не хочется.",
    "Один урок. Один день. Потом ещё один. Гениально, да?",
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
            "Привет, {name}. Про день не спрашиваю: сам расскажешь. /app откроет приложение, /help покажет остальное.",
            "О, {name}. Привет. Мотивации у меня на пять минут, "
            "дальше работа. /app откроет приложение — оно бесплатное.",
            "Здравствуй, {name}. Тут надо делать. Разговаривать не обязательно. "
            "Хотя сначала можно глянуть, что внутри: /about.",
        ],
    ),
    (
        "thanks",
        r"\b(спасиб|благодар|thanks|thank you|спс|пасиб)\b",
        [
            "Не за что, {name}. Хочу, чтобы через месяц ты "
            "не спрашивал себя «и где я был». /app.",
            "Пожалуйста. Лучше сделай сегодня хоть что-нибудь. "
            "/motivate, если совсем не идёт.",
        ],
    ),
    (
        "how_are_you",
        r"(как\s+(дела|ты|жизнь|сам)|how are you)",
        [
            "Работаю. Не жалуюсь: у меня нет нервной системы, только сервер и твои "
            "уведомления. А ты как? Если третий день не можешь собраться, /tip. "
            "Приём на две минуты.",
            "Лучше всех, если честно. Мне не надо платить за квартиру. "
            "Расскажи, как у тебя: /tip.",
        ],
    ),
    (
        "who_are_you",
        r"(кто\s+(ты|вы)|что\s+(ты\s+такое|такое)|about|\bбот\b)",
        [
            "Synapse. Трекер в Telegram: записываю отжимания, траты, сон "
            "и настроение, потом показываю графики и рейтинг. /app всё покажет — бесплатно.",
            "Я Synapse. Не психолог и не коуч. Просто бот, "
            "который не даёт забыть, что ты собирался начать. /app.",
        ],
    ),
    (
        "price",
        r"(цена|стоимость|сколько\s+стоит|тариф|подписк|price|cost|купить|оплат)",
        [
            "Synapse полностью бесплатный: ни подписок, ни платных тарифов. "
            "Все функции доступны без оплаты. Если хочешь поддержать проект — /donate.",
            "Приложение бесплатное и без подписок. Поддержать развитие можно "
            "добровольным пожертвованием через СБП: /donate.",
        ],
    ),
    (
        "where_start",
        r"(с\s+чего\s+нач|как\s+начать|новичок|первый\s+раз|не\s+знаю\s+с\s+чего|start\s+where)",
        [
            "Не пытайся прокачать все пять векторов сразу. Это ошибка первой недели, "
            "на ней все и заканчивают. Открой /app, выбери один вектор, который болит "
            "сильнее остальных, и сделай сегодня одно дело. Завтра второе. Всё.",
            "Начни с одного. /app → SCANNER → самый проблемный вектор → один урок. "
            "Не пять и не «программу на месяц». Один. Через неделю сам добавишь второй, "
            "без надрыва.",
        ],
    ),
    (
        "motivation",
        r"(мотивац|мотиваш|не\s+хочу|лень|устал|надоело|сдаться|бросить)",
        [
            "Лень не недостаток характера. Просто кончились силы. Не ищи "
            "мотивацию: пять минут, одно действие. "
            "/tip: приём, после которого легче.",
            "Заметил за всё время: бросают не те, у кого нет силы воли. Бросают те, "
            "кто начинает слишком бодро. Сделай сегодня минимум и разреши себе завтра "
            "бросить. Посмотри, что будет. /tip.",
        ],
    ),
    (
        "help",
        r"(\bпомощь\b|\bпомоги\b|\bhelp\b|что\s+умеешь|команд)",
        ["Все команды в /help. Или пиши словами, я не кусаюсь."],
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


#: Инструкция к APK. Коротко: что сделать и что разрешить.
_APK_CAPTION = (
    "<b>Synapse для Android</b>\n\n"
    "1. Скачай файл ниже.\n"
    "2. Открой его.\n"
    "3. Разреши установку из неизвестных источников "
    "(Настройки → Безопасность → Установка неизвестных приложений).\n"
    "4. Установи и открой — вход через Telegram.\n\n"
    "Не скачалось — попробуй ещё раз: /apk или /app."
)

#: Telegram Bot API принимает документы до 50 МБ; держим запас.
_APK_MAX_BYTES = 49 * 1024 * 1024


def _apk_filename(url: str) -> str:
    name = os.path.basename((url or "").split("?")[0]).strip()
    if not name.lower().endswith(".apk"):
        return "app-latest.apk"
    return name


#: Сколько ждём холодный старт Render: бесплатный инстанс просыпается
#: до ~2,5 минут, за это время первый запрос может не отдать ни байта.
_APK_TIMEOUT = 180.0
#: Повтор после таймаута: часто второй запрос попадает уже в живой сервер.
_APK_ATTEMPTS = 2


async def _download_apk(url: str) -> tuple[bytes, str]:
    """Скачивает APK по HTTPS. Бросает исключение при любой проблеме.

    APK раздаёт тот же Render-сервис, что и API, а бесплатный инстанс
    засыпает. Поэтому ждём холодный старт долго и пробуем дважды: иначе
    первый запрос после паузы отдаёт пустую ссылку в fallback-сообщении.
    """
    if not url.lower().startswith("https://"):
        raise ValueError("APK URL должен быть https")
    last_error: BaseException | None = None
    async with httpx.AsyncClient(
        timeout=_APK_TIMEOUT, follow_redirects=True,
        headers={"User-Agent": "SynapseBot/1.0"},
    ) as client:
        for attempt in range(1, _APK_ATTEMPTS + 1):
            try:
                response = await client.get(url)
                response.raise_for_status()
                data = response.content
                if not data:
                    raise ValueError("Пустой файл APK")
                if len(data) > _APK_MAX_BYTES:
                    raise ValueError("APK больше лимита Telegram")
                return data, _apk_filename(url)
            except Exception as exc:  # noqa: BLE001 — повторяем на любой сбой
                last_error = exc
                logger.warning(
                    "APK: попытка %s/%s не удалась (%s: %s)",
                    attempt, _APK_ATTEMPTS, type(exc).__name__, exc,
                )
                if attempt < _APK_ATTEMPTS:
                    await asyncio.sleep(4.0)

    raise last_error if last_error is not None else RuntimeError("APK fail")


async def send_apk(message: types.Message) -> None:
    """Отправляет актуальный APK: по file_id из кеша или скачивает заново.

    Кеш Telegram привязан к версии: если ``latest_version`` в настройках
    новее той, для которой сохранён file_id, кеш игнорируется. Так новая
    сборка, залитая CI на бэкенд, подхватывается без ручного /set_version.

    При сбое скачивания/отправки присылает прямую ссылку — человек не
    остаётся без способа установить приложение.
    """
    settings = app_version.load_settings_safe()
    apk_url = settings.get(app_version.SETTING_APK_URL) or (
        app_version.env_defaults()[app_version.SETTING_APK_URL]
    )
    latest_version = (settings.get(app_version.SETTING_LATEST_VERSION) or "").strip()
    file_id = (settings.get(app_version.SETTING_APK_FILE_ID) or "").strip()
    file_version = (
        settings.get(app_version.SETTING_APK_FILE_VERSION) or ""
    ).strip()

    # Версия фактически загруженного на бэкенд APK. CI кладёт новую сборку
    # раньше, чем админ успевает вызвать /set_version, поэтому кеш сверяем
    # и с ней: иначе бот до вечера отдавал бы старый file_id.
    stored_apk_version = ""
    try:
        meta = apk_store.apk_meta()
        if meta:
            stored_apk_version = str(meta.get("version") or "").strip()
    except Exception:  # noqa: BLE001 — БД может лежать, кеш всё равно проверим
        logger.warning("не удалось прочитать версию APK из БД", exc_info=True)

    expected_version = stored_apk_version or latest_version
    if file_id and expected_version and file_version != expected_version:
        logger.info(
            "кеш APK от версии %s, ожидается %s — скачиваю заново",
            file_version or "неизвестно",
            expected_version,
        )
        file_id = ""

    if file_id:
        try:
            await message.answer_document(
                file_id, caption=_APK_CAPTION, parse_mode=ParseMode.HTML
            )
            return
        except Exception:  # noqa: BLE001 — кеш мог устареть
            logger.warning(
                "APK по file_id не отправился, скачиваю заново", exc_info=True
            )

    try:
        try:
            # Холодный старт Render бывает долгим: пусть в чате видно,
            # что бот работает, а не молчит две минуты.
            await message.chat.do("upload_document")
        except Exception:  # noqa: BLE001 — индикатор не критичен
            pass
        data, filename = await _download_apk(apk_url)
    except Exception:  # noqa: BLE001
        logger.exception("не удалось скачать APK: %s", apk_url)
        bot_link = (
            settings.get(app_version.SETTING_BOT_APK_URL)
            or app_version.env_defaults()[app_version.SETTING_BOT_APK_URL]
        )
        await message.answer(
            "Сервер не отдал файл с первого раза — он просыпается до двух "
            "минут. Нажми /apk ещё раз через минуту или скачай напрямую:\n"
            f"{esc(apk_url, 500)}\n\n"
            f"Запасной путь через бота: {esc(bot_link, 300)}",
            parse_mode=ParseMode.HTML,
        )
        return

    try:
        sent = await message.answer_document(
            BufferedInputFile(data, filename=filename),
            caption=_APK_CAPTION,
            parse_mode=ParseMode.HTML,
        )
    except Exception:  # noqa: BLE001
        logger.exception("не удалось отправить APK документом")
        await message.answer(
            "Telegram не принял файл. Скачай напрямую:\n"
            f"{esc(apk_url, 500)}",
            parse_mode=ParseMode.HTML,
        )
        return

    document = getattr(sent, "document", None)
    new_file_id = getattr(document, "file_id", None)
    if new_file_id:
        try:
            app_version.save_apk_file_id(new_file_id, expected_version)
        except Exception:  # noqa: BLE001 — кеш не критичен
            logger.warning("не удалось сохранить file_id APK", exc_info=True)


@router.message(CommandStart(deep_link=True))
async def cmd_start_ref(message: types.Message, command: CommandObject) -> None:
    payload = (command.args or "").strip()
    # start=get_apk приходит сюда как /start get_apk.
    if payload.lower() == "get_apk":
        await send_apk(message)
        return
    # start=pair_<CODE> — приглашение в пару из сферы «Отношения».
    # Связку делает API: у бота нет прав писать в пары напрямую, зато
    # Telegram сам сообщает достоверный telegram_id написавшего.
    if payload[:5].lower() == "pair_":
        await _handle_pair_start(message, payload)
        return
    # start=app_<CODE> — вход в APK по коду из приложения. Регистр кода
    # не важен: Telegram мог передать payload как есть, а человек — набрать
    # руками; нормализация в upper() живёт в device_auth.
    if payload[:4].lower() == "app_":
        await _confirm_app_login(message, payload[4:])
        return
    referrer = parse_ref(payload)
    await _send_welcome(message, referrer_id=referrer)


async def _handle_pair_start(message: types.Message, payload: str) -> None:
    """Связывает пару по deep-link ``?start=pair_CODE`` и приветствует обоих.

    Код приходит из API (``POST /relationships/pair/accept``) с header
    ``X-Internal-Token``: бот — единственный, кто знает достоверный
    telegram_id из update, поэтому API разрешает ему назвать id в теле.
    """
    code = relationships.parse_pair_payload(payload)
    if code is None:
        await message.answer(
            "Ссылка на пару повреждена. Попроси партнёра прислать новую.",
            parse_mode=ParseMode.HTML,
        )
        return

    user = message.from_user
    if user is None:
        return
    _ensure_user_and_trial(user)
    pair = await _accept_pair_via_api(code, user.id)
    if pair is None:
        await message.answer(
            "Не получилось соединить пару: код мог устареть или уже сработать. "
            "Открой «Отношения» и попроси новую ссылку.",
            parse_mode=ParseMode.HTML,
        )
        return

    partner = pair.get("partner") or {}
    partner_name = esc(partner.get("name"))
    self_name = esc(user.first_name)
    together = pair.get("together_days") or 1
    await message.answer(
        f"💞 <b>Вы теперь пара</b>\n\n"
        f"{partner_name} уже рядом. Счётчик пошёл: вместе {together} дн.\n"
        "Откройте «Отношения»: импульс тепла, банка записок и задания на двоих.",
        parse_mode=ParseMode.HTML,
        reply_markup=webapp_kb("💞 Открыть «Отношения»"),
    )

    partner_id = partner.get("telegram_id")
    if partner_id and message.bot is not None:
        try:
            await message.bot.send_message(
                partner_id,
                f"💞 <b>{self_name}</b> принял(а) твоё приглашение — теперь вы пара.\n"
                "Загляните в «Отношения» вместе: импульс тепла, записки и задания.",
                parse_mode=ParseMode.HTML,
                reply_markup=webapp_kb("💞 Открыть «Отношения»"),
            )
        except Exception:  # noqa: BLE001 — партнёр мог заблокировать бота
            logger.warning("не удалось поприветствовать партнёра пары", exc_info=True)


async def _accept_pair_via_api(code: str, telegram_id: int) -> Optional[dict]:
    """POST /relationships/pair/accept от имени бота. None при любой ошибке."""
    token = (os.getenv("INTERNAL_TOKEN") or "").strip()
    if not token:
        logger.warning(
            "INTERNAL_TOKEN не задан: связка пары из бота недоступна. "
            "Добавьте INTERNAL_TOKEN в переменные окружения бота и API."
        )
        return None
    url = f"{API_BASE_URL}/relationships/pair/accept"
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.post(
                url,
                json={"code": code, "telegram_id": telegram_id},
                headers={"X-Internal-Token": token},
            )
    except Exception:  # noqa: BLE001 — сеть не должна ронять обработчик /start
        logger.exception("не удалось вызвать API для связки пары")
        return None
    if response.status_code != 200:
        logger.warning(
            "pair accept вернул %s: %s", response.status_code, response.text[:200]
        )
        return None
    try:
        return (response.json() or {}).get("pair")
    except ValueError:
        logger.warning("pair accept вернул не JSON")
        return None


@router.message(CommandStart())
async def cmd_start(message: types.Message, command: Optional[CommandObject] = None) -> None:
    payload = (command.args or "").strip() if command else ""
    if payload == "donate":
        await cmd_donate(message)
        return
    await _send_welcome(message, referrer_id=None)


def _ensure_user_and_trial(user: Optional[types.User]) -> str:
    """Заводит пользователя и запускает пробный период.

    Возвращает строку про пробный период (пустую, если он уже идёт или
    БД недоступна). Вынесено из приветствия, чтобы вход по коду из
    приложения давал ровно те же последствия, что обычный /start:
    иначе человек, вошедший через APK, не получил бы пробный период.
    """
    if not user or not subscriptions.has_database():
        return ""
    try:
        started = access.start_trial_if_needed(
            user.id, display_name(user).replace("&amp;", "&")
        )
        if started:
            state = access.check_access(user.id)
            return "\n\n" + esc(access.trial_expiry_text(state), 120)
    except Exception:
        logger.exception("не удалось начать пробный период")
    return ""


async def _confirm_app_login(message: types.Message, raw_code: str) -> None:
    """Подтверждает код входа из приложения от имени написавшего боту.

    Код привязан к `telegram_id` ТОЛЬКО здесь: приложение не может назвать
    себя чужим id, а этот id Telegram сам положил в update. Само подтверждение
    делает API (у него здоровое соединение с базой); прямая запись — запасной
    путь, если внутренний мост не настроен.
    """
    user = message.from_user

    # Сначала подтверждение: оно идёт через API и занимает секунды. Заводить
    # пользователя здесь не обязательно — это сделает GET /access при первом
    # входе (access.start_trial_if_needed). Синхронный psycopg2 уводим в пул
    # потоков и не ждём: иначе отвалившаяся у бота база вешала ответ на минуту.
    confirmed = False
    reason = "none"
    if user is not None and raw_code:
        confirmed, reason = await _confirm_device_code(raw_code, user.id, display_name(user))

    if confirmed:
        if user is not None:
            try:
                asyncio.create_task(asyncio.to_thread(_ensure_user_and_trial, user))
            except Exception:
                logger.exception("не удалось запланировать завод пользователя")
        await message.answer(
            "Готово. Вернись в приложение — оно уже подключается.",
            parse_mode=ParseMode.HTML,
            reply_markup=webapp_kb(),
        )
        return

    try:
        await asyncio.to_thread(_ensure_user_and_trial, user)
    except Exception:
        logger.exception("не удалось завести пользователя перед входом")

    if reason in ("api-timeout", "api-5xx", "api-none"):
        await message.answer(
            "Сервер не ответил. Код живёт 10 минут — вернись в приложение через "
            "полминуты: если оно ещё не подключилось, нажми «Войти» ещё раз.\n"
            "Код причины: <code>%s</code>." % reason,
            parse_mode=ParseMode.HTML,
        )
        return

    await message.answer(
        "Код устарел. Открой приложение и нажми «Войти» ещё раз.\n"
        "Код причины: <code>%s</code>." % reason,
        parse_mode=ParseMode.HTML,
    )


async def _confirm_device_code(raw_code: str, telegram_id: int, name: str = "") -> tuple[bool, str]:
    """Подтверждает код через API. Возвращает (подтверждён, причина).

    Причина нужна в ответе бота: «код устарел» без пояснения не отличить от
    «сервер ответил 403» или «API не дозвонились», и чинить вслепую дорого.
    Секретов может быть два: INTERNAL_TOKEN и BOT_TOKEN; пробуем оба, потому
    что они задаются в разных сервисах Render и могут разойтись.
    """
    tokens = []
    for name in ("INTERNAL_TOKEN", "BOT_TOKEN"):
        value = (os.getenv(name) or "").strip()
        if value and value not in tokens:
            tokens.append((name, value))

    last_reason = "api-none"
    for attempt in (1, 2):
        for name, token in tokens:
            try:
                async with httpx.AsyncClient(timeout=40.0) as client:
                    resp = await client.post(
                        f"{API_BASE_URL}/auth/device/confirm",
                        json={
                            "code": raw_code,
                            "telegram_id": telegram_id,
                            # Имя нужно приложению: в APK нет Telegram initData,
                            # и без него профиль показывает заглушку «АЛЕКСАНДР».
                            "first_name": (name or "").strip()[:64],
                        },
                        headers={"X-Internal-Token": token},
                    )
                if resp.status_code == 200:
                    logger.info("код входа подтверждён через API (%s)", name)
                    return bool((resp.json() or {}).get("confirmed")), "api"
                last_reason = "api-%s" % resp.status_code
                logger.warning(
                    "подтверждение кода через API (%s): HTTP %s body=%s",
                    name, resp.status_code, resp.text[:160],
                )
            except Exception:
                last_reason = "api-timeout"
                logger.warning(
                    "подтверждение кода через API (%s) не удалось", name, exc_info=True,
                )
        if attempt == 1:
            await asyncio.sleep(1.5)

    try:
        ok = await asyncio.to_thread(
            device_auth.confirm_code, raw_code, telegram_id, name
        )
        return bool(ok), "db"
    except Exception:
        logger.exception("не удалось подтвердить код входа из приложения")
        return False, "db-error"

    return False, last_reason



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
    # Логика живёт в _ensure_user_and_trial: её же использует вход по коду.
    trial_line = _ensure_user_and_trial(user)

    bonus_line = ""
    if referral:
        bonus_line = (
            f"\n\n🎁 <b>+{referral['invitee_days']} дн. доступа по приглашению</b>"
            ". Уже начислил. Позови ещё: /invite."
        )

    text = (
        f"<b>{name}, ты внутри</b>\n\n"
        "Если коротко, что тут есть:\n"
        "• <code>MIND</code>: разум\n"
        "• <code>BODY</code>: тело\n"
        "• <code>INNER</code>: психика\n"
        "• <code>CAPITAL</code>: дело и деньги\n"
        "• <code>SOCIAL</code>: люди\n\n"
        "Всё живёт в приложении: /app. Там рейтинг, дуэли и арена.\n"
        "Прокачивай по одному вектору. За все пять сразу берутся только в рекламе.\n"
        f"{bonus_line}"
        f"{trial_line}\n"
        "Android-версия ставится файлом: /apk. Бот пришлёт установщик.\n"
        "/help, если что-то потерялось"
    )

    notify_bot = getattr(message, "bot", None) or globals().get("bot")
    if referrer_id and user and referrer_id != user.id and notify_bot is not None:
        # Уведомляем пригласившего — это главный рост через рефералов.
        # Здесь же говорим, сколько дней начислено за нового участника
        # (или что бонус уже был — чтобы не обещать лишнего).
        if referral:
            reward_text = (
                f"Тебе за это <b>+{referral['referrer_days']} дн. доступа</b>. "
                "Уже начислил.\n"
            )
            logger.info(
                "реферал: пригласившему %s начислено %s дн за %s",
                referrer_id, referral["referrer_days"], user.id,
            )
        else:
            reward_text = ("Бонус за этого участника уже начислен. "
                           "Второй раз не даю, так честнее.\n")
        try:
            await notify_bot.send_message(
                referrer_id,
                f"🎉 По твоей ссылке пришёл новый участник: <b>{name}</b>.\n"
                f"{reward_text}"
                "/invite: позвать ещё.",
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
    admin_block = ""
    if _is_admin(message.from_user):
        admin_block = (
            "\n<b>Админу</b>\n"
            "/analytics: сводка по продукту, можно с числом дней (/analytics 14)\n"
            "/diag: что с окружением воркера\n"
            "/testpay: тестовый платёж по тарифу без списания денег\n"
        )
    await message.answer(
        "<b>Что я умею</b>\n\n"
        "<b>Приложение</b>\n"
        "/app: открыть\n"
        "/apk: скачать APK для Android\n"
        "/assist: скажи фразу словами, я запишу в дневник. «Сделал 10 отжиманий», "
        "«потратил 1500 на еду»\n"
        "/ai: ИИ-чат Synapse о саморазвитии по твоим данным. Или просто позови "
        "«Synapse, почему я не могу уснуть?» — отвечу без открытого приложения\n"
        "/insights: наблюдения Synapse по твоим записям — сон, настроение, "
        "привычки, расходы\n"
        "/report: PDF-отчёт с историей за всё время\n"
        "/about: зачем это всё\n\n"
        "<b>Деньги</b>\n"
        "/donate: добровольное пожертвование через СБП\n"
        "Подписок и платных тарифов нет — приложение полностью бесплатное.\n\n"
        "<b>По мелочи</b>\n"
        "/tip: приём дня\n"
        "/motivate: пинок\n"
        "/duel: арена, бой или спор\n"
        "/stats: мои цифры\n"
        "/invite: позвать друга\n"
        "/id: твой Telegram ID\n"
        "/stop: отключить рассылку\n"
        "/help: этот список\n"
        + admin_block
        + "\n"
        "Команды можно не запоминать: пиши словами, я пойму.\n"
        "Голосовое тоже пойму, если в нём есть расшифровка. Скажи факт, а я покажу, "
        "что собираюсь записать.",
        parse_mode=ParseMode.HTML,
        reply_markup=InlineKeyboardMarkup(
            inline_keyboard=[
                [InlineKeyboardButton(text="⚡ Открыть приложение",
                                      web_app=WebAppInfo(url=webapp_url()))],
                [InlineKeyboardButton(text="📲 Скачать APK для Android",
                                      callback_data="apk")],
                [assistant_store.menu_button()],
                [InlineKeyboardButton(text="❤️ Поддержать проект", callback_data="donate")],
            ]
        ),
    )


@router.message(Command("app"))
async def cmd_app(message: types.Message) -> None:
    await message.answer(
        "Открываю. Дальше сам: работать вместо тебя я не могу.",
        parse_mode=ParseMode.HTML,
        reply_markup=webapp_kb(),
    )


@router.message(Command("apk"))
async def cmd_apk(message: types.Message) -> None:
    """Присылает установщик Android-приложения."""
    await send_apk(message)


@router.callback_query(F.data == "apk")
async def cb_apk(callback: CallbackQuery) -> None:
    if callback.message:
        await send_apk(callback.message)
    await callback.answer()


def _admin_ids() -> set[int]:
    """ID администраторов: ``ADMIN_ID`` плюс ``MODERATOR_IDS``.

    ``ADMIN_ID`` — отдельный список для команд версии, но проект уже знает
    владельца в ``MODERATOR_IDS`` (модерация арены). Если завести только
    одно из двух, команда молча окажется недоступной никому, поэтому
    объединяем: пустые списки ничего не добавляют.
    """
    ids = {int(m) for m in re.findall(r"\d+", os.getenv("ADMIN_ID", ""))}
    ids |= {int(m) for m in re.findall(r"\d+", os.getenv("MODERATOR_IDS", ""))}
    return ids


def _is_admin(user: Optional[types.User]) -> bool:
    """Fail-closed: пустой ADMIN_ID = команда недоступна никому."""
    return bool(user) and user.id in _admin_ids()


@router.message(Command("diag"))
async def cmd_diag(message: types.Message) -> None:
    """Диагностика окружения воркера: секреты, API, база. Только админам.

    Нужна, когда «бот не отвечает» или «код устарел» и непонятно, где обрыв:
    до API не доходит, база у воркера отвалилась или не задан общий секрет.
    """
    if not _is_admin(message.from_user):
        return

    lines = ["<b>ДИАГНОСТИКА</b>"]
    internal = (os.getenv("INTERNAL_TOKEN") or "").strip()
    bot_token = (os.getenv("BOT_TOKEN") or "").strip()
    lines.append("INTERNAL_TOKEN: " + ("задан" if internal else "НЕ ЗАДАН"))
    lines.append("BOT_TOKEN: " + ("задан" if bot_token else "НЕ ЗАДАН"))
    lines.append("API: " + html.escape(API_BASE_URL))

    started = time.monotonic()
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.get(f"{API_BASE_URL}/healthz")
        lines.append(
            "GET /healthz: %s за %d мс" % (resp.status_code, int((time.monotonic() - started) * 1000))
        )
    except Exception as exc:  # noqa: BLE001 — это диагностика
        lines.append(
            "GET /healthz: ошибка %s за %d мс"
            % (type(exc).__name__, int((time.monotonic() - started) * 1000))
        )

    secret = internal or bot_token
    if secret:
        started = time.monotonic()
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    f"{API_BASE_URL}/auth/device/confirm",
                    json={"code": "DIAGNOSTIC", "telegram_id": 1},
                    headers={"X-Internal-Token": secret},
                )
            lines.append(
                "POST /auth/device/confirm: %s за %d мс (200/403 = мост жив)"
                % (resp.status_code, int((time.monotonic() - started) * 1000))
            )
        except Exception as exc:  # noqa: BLE001
            lines.append("POST /auth/device/confirm: ошибка %s" % type(exc).__name__)
    else:
        lines.append("мост подтверждения: нет секрета — только прямая запись в БД")

    if subscriptions.has_database():
        def _probe():
            with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
                cur.execute("SELECT 1 AS one")
                return cur.fetchone()

        started = time.monotonic()
        try:
            await asyncio.wait_for(asyncio.to_thread(_probe), timeout=10.0)
            lines.append(
                "БД SELECT 1: ок за %d мс" % int((time.monotonic() - started) * 1000)
            )
        except asyncio.TimeoutError:
            lines.append("БД SELECT 1: таймаут 10 с")
        except Exception as exc:  # noqa: BLE001
            lines.append("БД SELECT 1: ошибка %s" % type(exc).__name__)
    else:
        lines.append("БД: DATABASE_URL не задан")

    await message.answer("\n".join(lines), parse_mode=ParseMode.HTML)


@router.message(Command("analytics"))
async def cmd_analytics(
    message: types.Message, command: CommandObject
) -> None:
    """Админ: сводка по продукту за N дней (1..90, по умолчанию 7).

    Формат: ``/analytics [дней]``. Сводку собирает analytics.summary_text —
    тот же расчёт, что у GET /api/analytics/summary. Только для ADMIN_ID
    и MODERATOR_IDS (тот же список, что у /diag).
    """
    if not _is_admin(message.from_user):
        return

    raw = (command.args or "").strip()
    if raw:
        try:
            days = int(raw.split()[0])
        except (TypeError, ValueError):
            await message.answer(
                "Дней нужно числом от 1 до 90. Например: "
                "<code>/analytics 14</code>",
                parse_mode=ParseMode.HTML,
            )
            return
        if days < 1 or days > analytics.MAX_DAYS:
            await message.answer(
                "Дней можно от 1 до 90. Например: "
                "<code>/analytics 14</code>",
                parse_mode=ParseMode.HTML,
            )
            return
    else:
        days = analytics.DEFAULT_DAYS

    if not subscriptions.has_database():
        await message.answer(
            "База не подключена: DATABASE_URL не задан. Сводку не собрать."
        )
        return

    try:
        text = await asyncio.wait_for(
            asyncio.to_thread(analytics.summary_text, days), timeout=40.0
        )
    except asyncio.TimeoutError:
        await message.answer(
            "База отвечает слишком долго (40 секунд). Попробуй ещё раз позже."
        )
        return
    except Exception:  # noqa: BLE001 — бот не должен падать из-за сводки
        logger.exception("analytics: не удалось собрать сводку")
        await message.answer(
            "Не смог собрать сводку: база не ответила. Попробуй ещё раз позже."
        )
        return

    await message.answer(text, parse_mode=ParseMode.HTML)


@router.message(Command("set_version"))
async def cmd_set_version(
    message: types.Message, command: CommandObject
) -> None:
    """Админ: обновляет версию/заметки и сбрасывает кеш APK.

    Формат: ``/set_version <X.Y.Z> [--force] <описание изменений>``.
    ``--force`` дополнительно поднимает ``min_supported_version``.
    """
    if not _is_admin(message.from_user):
        await message.answer("Эта команда доступна только администратору.")
        return

    try:
        version, notes, force = app_version.parse_set_version_args(command.args)
    except app_version.VersionCommandError as exc:
        await message.answer(
            f"Не обновил: {esc(str(exc), 300)}\n\n"
            "Формат: <code>/set_version 1.1.0 [--force] описание изменений</code>",
            parse_mode=ParseMode.HTML,
        )
        return

    try:
        result = app_version.apply_version_update(version, notes, force=force)
    except Exception:  # noqa: BLE001
        logger.exception("set_version: не удалось сохранить настройки")
        await message.answer(
            "Не смог обновить версию: база недоступна. Попробуй позже."
        )
        return

    lines = [
        "<b>Версия обновлена</b>",
        f"latest_version: <code>{esc(result['latest_version'], 32)}</code>",
    ]
    if result.get(app_version.SETTING_MIN_SUPPORTED_VERSION):
        lines.append(
            "min_supported_version: "
            f"<code>{esc(result[app_version.SETTING_MIN_SUPPORTED_VERSION], 32)}</code>"
            " (--force)"
        )
    lines.append("Изменения:")
    lines.extend(f"• {esc(note, 500)}" for note in result["release_notes"])
    lines.append("")
    lines.append(
        "Кеш APK сброшен: при следующем /start get_apk бот скачает новый файл."
    )
    await message.answer("\n".join(lines), parse_mode=ParseMode.HTML)


@router.message(Command("duel"))
async def cmd_duel(message: types.Message) -> None:
    await message.answer(
        "<b>Арена</b>\n"
        "Никаких ботов. Только живые люди.\n\n"
        "<b>БЛИЦ</b>: пять вопросов, одинаковых обоим. Кто точнее и быстрее, тот "
        "забрал XP.\n"
        "<b>СПОР</b>: выбираешь тему, оба пишут аргументы, судья решает.\n"
        "<b>РЕЙТИНГ</b>: сезонная таблица по системе Эло.\n\n"
        "Открой [03] АРЕНА и ткни в «БЛИЦ».",
        parse_mode=ParseMode.HTML,
        reply_markup=webapp_kb("[ Открыть арену ]"),
    )


@router.message(Command("id"))
async def cmd_id(message: types.Message) -> None:
    if not message.from_user:
        return
    await message.answer(
        f"Твой ID: <code>{message.from_user.id}</code>. Пригодится, если будешь "
        "писать в поддержку.",
        parse_mode=ParseMode.HTML,
    )


@router.message(Command("tip"))
async def cmd_tip(message: types.Message) -> None:
    tips = [
        "<b>Правило двух минут</b>\nЕсли дело занимает меньше двух минут, сделай сразу. "
        "Посуда, письмо, звонок. Иначе эта мелочь будет висеть на тебе весь день.",
        "<b>Дыхание 4-7-8</b>\nВдох на четыре, задержка на семь, выдох на восемь. "
        "Три цикла. Придумал Эндрю Вейл, но работает и без веры в метод: просто физиология.",
        "<b>Помодоро</b>\n25 минут работы, 5 отдыха. Франческо Чирилло придумал это "
        "в конце 80-х, и с тех пор ничего лучше не придумали.",
        "<b>Три вещи за день</b>\nВечером запиши три вещи, которые сегодня нормально "
        "прошли. Не «достижения», просто нормально. Через месяц перечитаешь и удивишься.",
        "<b>Одна задача</b>\nУтром выбери одну вещь, которая сделает день "
        "нормальным. Сделай её до обеда.",
    ]
    await message.answer(random.choice(tips), parse_mode=ParseMode.HTML)


@router.message(Command("motivate"))
async def cmd_motivate(message: types.Message) -> None:
    await message.answer(
        random.choice(PROMO_TEXTS),
        reply_markup=webapp_kb("[ Сделать шаг ]"),
    )


@router.message(Command("stats"))
async def cmd_stats(message: types.Message) -> None:
    if not message.from_user:
        return
    if not subscriptions.has_database():
        await message.answer("Статистика будет, когда подключим базу. Пока нечего показывать.")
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
        await message.answer("Не смог достать статистику. Что-то с базой, попробуй через минуту.")
        return

    if not row:
        await message.answer(
            "Пока пусто. Я знаю о тебе только то, что ты нажал /stats. "
            "Открой /app и сделай первый урок, тогда будет что смотреть.",
            reply_markup=webapp_kb(),
        )
        return

    lines = [f"<b>Твои цифры</b>", "", f"Всего XP: <b>{int(row['total_xp'])}</b>"]
    for p in pillars:
        lines.append(f"• {esc(p['pillar_name'])}: {int(p['xp'])} XP (ур. {int(p['level'])})")
    await message.answer("\n".join(lines), parse_mode=ParseMode.HTML)


@router.message(Command("report", "pdf"))
async def cmd_report(message: types.Message) -> None:
    """PDF-отчёт с историей: тот же export_pdf, что и в приложении."""
    if not message.from_user:
        return
    telegram_id = message.from_user.id
    if not _quick_has_access(telegram_id):
        await _quick_paywall(message)
        return
    if not subscriptions.has_database():
        await message.answer("Отчёт будет, когда подключим базу. Пока нечего экспортировать.")
        return
    try:
        saved = userstate.get_state(telegram_id)
    except Exception:
        logger.exception("report: не удалось прочитать состояние")
        await message.answer("Не смог достать твои записи. Попробуй через минуту.")
        return
    state = (saved or {}).get("state") if isinstance(saved, dict) else None
    if not state:
        await message.answer(
            "Пока пусто: в базе нет твоих записей. Открой приложение, сделай пару отметок — "
            "и /report соберёт PDF.",
            reply_markup=webapp_kb(),
        )
        return
    try:
        payload = export_pdf.generate_pdf(state)
    except Exception:
        logger.exception("report: не удалось собрать PDF")
        await message.answer("Не смог собрать PDF. Попробуй ещё раз чуть позже.")
        return
    if not payload.startswith(b"%PDF-"):
        logger.error("report: генератор вернул не PDF (%d байт)", len(payload))
        await message.answer("Не смог собрать PDF: файл получился битым. Попробуй ещё раз.")
        return
    try:
        try:
            await message.chat.do("upload_document")
        except Exception:  # noqa: BLE001 — индикатор не критичен
            pass
        await message.answer_document(
            BufferedInputFile(payload, filename=export_pdf.pdf_filename()),
            caption="📄 <b>Твой отчёт Synapse</b>\nОткрой файл в любом просмотрщике PDF.",
            parse_mode=ParseMode.HTML,
        )
    except Exception:
        logger.exception("report: не удалось отправить PDF")
        await message.answer("PDF собрался, но Telegram не принял файл. Попробуй ещё раз.")


# ===========================================================================
# ПОДПИСКА
# ===========================================================================


def plans_kb(promo_code: str = "") -> InlineKeyboardMarkup:
    """Кнопки выбора тарифа со скидками (цены в рублях).

    Если передан скидочный промокод, он уходит в callback_data кнопки —
    цена со скидкой применяется в cb_buy.
    """
    rows = []
    for p in payments.ordered_plans():
        label = f"{p.title}: {payments.format_rub(p.price_kop)}"
        if p.lifetime:
            label = "∞ " + label
        if p.discount_percent > 0:
            label += f"  (−{p.discount_percent}%)"
        if p.featured:
            label = "🔥 " + label
        data = f"buy:{p.plan_id}"
        if promo_code:
            data += f"|{promo_code}"
        rows.append([InlineKeyboardButton(text=label, callback_data=data)])
    rows.append([InlineKeyboardButton(text="🎟 У меня промокод", callback_data="promo_hint")])
    rows.append([InlineKeyboardButton(text="⚡ Открыть приложение", web_app=WebAppInfo(url=webapp_url()))])
    return InlineKeyboardMarkup(inline_keyboard=rows)


@router.message(Command("plans"))
async def cmd_plans(message: types.Message) -> None:
    if _billing_free():
        await message.answer(donate_text(), parse_mode=ParseMode.HTML,
                             reply_markup=donate_kb())
        return
    await message.answer(
        payments.catalog_text(), parse_mode=ParseMode.HTML, reply_markup=plans_kb()
    )


@router.message(Command("donate"))
async def cmd_donate(message: types.Message) -> None:
    await message.answer(donate_text(), parse_mode=ParseMode.HTML,
                         reply_markup=donate_kb())


@router.callback_query(F.data == "donate")
async def cb_donate(callback: CallbackQuery) -> None:
    await callback.answer()
    if callback.message:
        await callback.message.answer(donate_text(), parse_mode=ParseMode.HTML,
                                      reply_markup=donate_kb())


@router.callback_query(F.data == "donate:custom")
async def cb_donate_custom(callback: CallbackQuery) -> None:
    await callback.answer()
    if callback.message and callback.from_user:
        await _ask_donate_amount(callback.message, int(callback.from_user.id))


@router.callback_query(F.data == "donate:cancel")
async def cb_donate_cancel(callback: CallbackQuery) -> None:
    if callback.from_user:
        _DONATE_PENDING.pop(int(callback.from_user.id), None)
    await callback.answer("Отменено")
    if callback.message:
        await callback.message.answer(donate_text(), parse_mode=ParseMode.HTML,
                                      reply_markup=donate_kb())


@router.message(F.text.regexp(r"^\s*\d[\d\s]{0,8}\s*(?:₽|руб\.?|р\.?)?\s*$"))
async def msg_donate_amount(message: types.Message) -> None:
    """Пользователь сам написал сумму поддержки (в ожидании /donate)."""
    if not message.from_user or not message.text:
        return
    uid = int(message.from_user.id)
    if not _donate_pending_get(uid):
        return
    digits = "".join(ch for ch in message.text if ch.isdigit())
    if not digits:
        return
    rub = int(digits)
    if rub < 10 or rub > 100000:
        await message.answer("Сумма должна быть от 10 до 100 000 рублей. Напиши ещё раз.",
                             reply_markup=_donate_cancel_kb())
        return
    _DONATE_PENDING.pop(uid, None)
    await _send_donation_order(message, uid, rub * 100)


@router.message(Command("sub"))
async def cmd_sub(message: types.Message) -> None:
    if _billing_free():
        await message.answer(donate_text(), parse_mode=ParseMode.HTML,
                             reply_markup=donate_kb())
        return
    if not message.from_user:
        return
    status = subscriptions.subscription_status_line(message.from_user.id)
    trial_line = ""
    try:
        state = access.check_access(message.from_user.id)
        trial_line = "\n\n" + esc(access.trial_expiry_text(state), 200)
        if not state.allowed:
            trial_line += ("\n\nДоступ закрыт. Оформи подписку, если хочешь "
                           "вернуться: /plans.")
    except Exception:
        logger.exception("trial status failed")

    await message.answer(
        f"<b>Что с подпиской</b>\n\n{esc(status, 300)}{trial_line}",
        parse_mode=ParseMode.HTML,
        reply_markup=plans_kb(),
    )


@router.message(Command("testpay"))
async def cmd_testpay(message: types.Message, command: CommandObject) -> None:
    """Тестовый платёж админа: начисляет тариф без обращения к ЮKassa.

    Нужен, чтобы проверить выдачу доступа и новые тарифы в боевом боте
    без реальных денег. Заказ создаётся в той же таблице с payment_id
    ``test_...`` и проводится через mark_sbp_order_paid(); аналитика
    оплат тестовые заказы не учитывает.
    """
    if not message.from_user or not _is_admin(message.from_user):
        return
    raw = (command.args or "").strip().lower()
    if not raw:
        ids = ", ".join(p.plan_id for p in payments.ordered_plans())
        await message.answer(
            "Тестовый платёж: <code>/testpay &lt;тариф&gt;</code>\n"
            f"Доступные тарифы: <code>{ids}</code>\n"
            "Например: <code>/testpay forever</code>.\n\n"
            "Деньги не списываются, но тариф зачислится на твой аккаунт.",
            parse_mode=ParseMode.HTML,
        )
        return
    plan = payments.get_plan(raw)
    if plan is None:
        await message.answer("Такого тарифа нет. /testpay без аргумента покажет список.")
        return
    if not subscriptions.has_database():
        await message.answer("База не настроена — тестовый платёж не провести.")
        return

    telegram_id = message.from_user.id
    try:
        token = subscriptions.create_sbp_order(
            telegram_id,
            message.from_user.username or display_name(message.from_user),
            plan.plan_id,
            plan.price_kop,
            None,
        )
        result = subscriptions.mark_sbp_order_paid(
            token,
            "test_" + token,
            plan.price_kop,
            "test_charge",
        )
        sub = subscriptions.get_subscription(telegram_id)
    except Exception:
        logger.exception("testpay failed")
        await message.answer("Не смог провести тестовый платёж. Смотри логи.")
        return

    if result.get("status") not in ("paid", "already"):
        await message.answer(f"Тестовый платёж не прошёл: {result.get('status')}")
        return
    if sub and sub.get("active"):
        if sub.get("lifetime"):
            access_line = "Доступ навсегда."
        else:
            until = sub["expires_at"].astimezone(dt.timezone.utc).strftime("%d.%m.%Y")
            access_line = f"Подписка до {until}, осталось {sub['days_left']} дн."
    else:
        access_line = "Подписка не активна."
    await message.answer(
        "🧪 <b>Тестовый платёж</b>\n"
        f"Тариф: «{esc(plan.title, 40)}» — {payments.format_rub(plan.price_kop)}\n"
        "Статус: <b>paid</b>, деньги не списывались.\n"
        f"{esc(access_line, 200)}\n\n"
        "Проверка: /sub покажет тот же срок.",
        parse_mode=ParseMode.HTML,
        reply_markup=webapp_kb("[ Открыть приложение ]"),
    )


@router.message(Command("promo"))
async def cmd_promo(message: types.Message, command: CommandObject) -> None:
    if _billing_free():
        await message.answer(donate_text(), parse_mode=ParseMode.HTML,
                             reply_markup=donate_kb())
        return
    raw = command.args
    if not raw:
        await message.answer(
            "Отправь код: <code>/promo КОД</code>\n"
            "Например: <code>/promo BONUS10</code>\n\n"
            "Код может дать дни доступа или скидку на тариф.",
            parse_mode=ParseMode.HTML,
        )
        return
    code = payments.normalise_promo(raw)
    if not code:
        await message.answer(
            "Такой код не подойдёт: нужны латинские буквы, цифры, «-» или «_», "
            "от 3 до 32 символов."
        )
        return
    if not message.from_user:
        return

    info = subscriptions.lookup_promo(code)
    status = info["status"]
    if status != subscriptions.PROMO_OK:
        reasons = {
            subscriptions.PROMO_UNKNOWN: "Такого кода нет. Перепроверь: может, лишний "
                                         "пробел или другая раскладка.",
            subscriptions.PROMO_INACTIVE: "Этот код уже отключили. Не твоя вина.",
            subscriptions.PROMO_EXHAUSTED: "Код разобрали. Кончился лимит использований.",
            subscriptions.PROMO_EXPIRED: "Срок кода истёк. Бывает.",
            subscriptions.PROMO_UNAVAILABLE: "База сейчас не отвечает, поэтому код "
                                            "не проверить. Это не «нет кода» — "
                                            "повтори через минуту.",
        }
        await message.answer(reasons.get(status, "Код не подошёл. Возьми другой "
                                                "или спроси у того, кто дал."))
        return

    bonus_days = info["bonus_days"]
    pct = info["discount_percent"]

    # Если код даёт дни доступа или вечный доступ — начисляем сразу.
    if bonus_days > 0 or info.get("lifetime"):
        try:
            if info.get("lifetime"):
                result = subscriptions.redeem_lifetime_promo(
                    message.from_user.id,
                    message.from_user.username or "",
                    code,
                    access.PROMO_MAX_GRANT_DAYS,
                )
            else:
                result = subscriptions.redeem_promo(
                    message.from_user.id,
                    message.from_user.username or "",
                    code,
                    access.PROMO_MAX_GRANT_DAYS,
                )
        except subscriptions.StorageError:
            await message.answer("Сервис прилёг. Попробуй через минуту.")
            return
        except subscriptions.PromoRedeemError:
            await message.answer(
                "База не приняла код с первого раза, он не потрачен. "
                "Нажми ещё раз через минуту."
            )
            return
        except Exception:
            logger.exception("promo redeem failed")
            await message.answer("Не смог применить код. Попробуй позже.")
            return

        if result["status"] == subscriptions.PROMO_USED_BY_ME:
            await message.answer(
                f"Код <code>{esc(code, 32)}</code> ты уже вводил. Второй раз "
                "не сработает, так задумано.",
                parse_mode=ParseMode.HTML,
            )
            return
        if result["status"] != subscriptions.PROMO_OK:
            await message.answer("Код не подошёл. Может, уже разобрали.")
            return

        if result.get("lifetime"):
            await message.answer(
                f"Код <code>{esc(code, 32)}</code> сработал.\n"
                "Доступ навсегда: подписка больше не истечёт.",
                parse_mode=ParseMode.HTML,
                reply_markup=webapp_kb("[ Открыть приложение ]"),
            )
            return

        granted = result["granted"]
        if granted <= 0:
            await message.answer(
                f"Ты упёрся в лимит дней по промокодам: максимум "
                f"{access.PROMO_MAX_GRANT_DAYS}. Доступ у тебя и так есть.",
                parse_mode=ParseMode.HTML,
            )
            return

        try:
            state = access.check_access(message.from_user.id)
            until = access.access_until_text(state)
        except Exception:
            until = ""
        lines = [
            f"Код <code>{esc(code, 32)}</code> сработал.",
            f"+{granted} дн. доступа. Уже начислил.",
        ]
        if until:
            lines.append(until)
        await message.answer(
            "\n".join(lines),
            parse_mode=ParseMode.HTML,
            reply_markup=webapp_kb("[ Открыть приложение ]"),
        )
        return

    # Код только со скидкой — показываем тарифы.
    await message.answer(
        f"Код <code>{esc(code, 32)}</code> даёт <b>{pct}%</b> скидки.\n"
        "Выбери тариф, скидка применится сама. Код сработает один раз.",
        parse_mode=ParseMode.HTML,
        reply_markup=plans_kb(code),
    )


#: Текст о наградах за приглашение (единый для всех мест, где он нужен).
REFERRAL_REWARD_TEXT = (
    f"За друга, который запустит бота: тебе +{_REFERRER_DAYS} дн. доступа, "
    f"ему +{_INVITEE_DAYS} дн. Только не приглашай себя со второго аккаунта: "
    "я это вижу."
)


@router.message(Command("invite"))
async def cmd_invite(message: types.Message) -> None:
    if not message.from_user:
        return
    link = invite_link(message.from_user.id)
    share_text = ("Synapse. Трекер, который не даёт бросить. "
                  "Разум, тело, психика, деньги, люди.")
    share_url = (
        "https://t.me/share/url?url=" + link.replace(":", "%3A").replace("/", "%2F")
        + "&text=" + share_text.replace(" ", "%20").replace("//", "%2F%2F")
    )
    await message.answer(
        "<b>Позови друга</b>\n\n"
        f"Твоя ссылка:\n<code>{esc(link, 200)}</code>\n\n"
        f"🎁 {esc(REFERRAL_REWARD_TEXT, 200)}\n\n"
        "Отправь другу. Он зайдёт и сразу получит свои дни, а ты свои.",
        parse_mode=ParseMode.HTML,
        reply_markup=InlineKeyboardMarkup(inline_keyboard=[
            [InlineKeyboardButton(text="📤 Поделиться", url=share_url)],
        ]),
    )


# --- покупка по СБП --------------------------------------------------------


def order_kb(token: str, pay_url: str = "") -> InlineKeyboardMarkup:
    """Кнопки оплаты: открыть страницу ЮKassa (или QR) и «Я оплатил»."""
    url = pay_url or sbp.order_url(token)
    label = (("❤️ Поддержать по СБП" if _billing_free() else "💳 Оплатить по СБП")
             if pay_url else "💳 Открыть страницу оплаты")
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text=label, url=url)],
            [InlineKeyboardButton(text="✅ Я оплатил", callback_data=f"check:{token}")],
        ]
    )


def order_caption(plan: payments.Plan, amount_kop: int, token: str,
                  redirect: bool = False) -> str:
    """Текст к QR-коду. Короткий: у подписи к фото лимит 1024 символа."""
    if _billing_free():
        title = "Поддержка Synapse"
        tail = ("<i>Спасибо! Это добровольное пожертвование: приложение "
                "остаётся бесплатным, ничего не блокируется.</i>")
        if redirect:
            return (
                f"<b>{title}: {payments.format_rub(amount_kop)}</b>\n\n"
                "1. Нажми кнопку «Поддержать по СБП»\n"
                "2. Выбери банк — приложение банка откроется само\n"
                "3. Подтверди платёж\n\n" + tail
            )
        return (
            f"<b>{title}: {payments.format_rub(amount_kop)}</b>\n\n"
            "1. Открой приложение банка → «Оплата по QR»\n"
            "2. Сканируй код и подтверди\n"
            "3. Вернись сюда и нажми «Я оплатил»\n\n" + tail
        )
    if redirect:
        return (
            f"<b>{esc(plan.title, 40)}: {payments.format_rub(amount_kop)}</b>\n\n"
            "1. Нажми кнопку «Оплатить по СБП»\n"
            "2. На странице выбери банк — приложение банка откроется само\n"
            "3. Подтверди платёж\n\n"
            f"<i>Ссылка действует {sbp.order_ttl_minutes()} мин. Подписка "
            "включится сама после оплаты, карта не нужна.</i>"
            + ("\n\n<b>Доступ навсегда — продлевать ничего не нужно.</b>"
               if plan.lifetime else "")
        )
    return (
        f"<b>{esc(plan.title, 40)}: {payments.format_rub(amount_kop)}</b>\n\n"
        "1. Открой приложение банка → «Оплата по QR»\n"
        "2. Сканируй код и подтверди\n"
        "3. Вернись сюда и нажми «Я оплатил»\n\n"
        f"<i>QR живёт {sbp.order_ttl_minutes()} мин. Подписка включится сама "
        "после оплаты, карта не нужна.</i>"
        + ("\n\n<b>Доступ навсегда — продлевать ничего не нужно.</b>"
           if plan.lifetime else "")
    )


@router.callback_query(F.data.startswith("buy:"))
async def cb_buy(callback: CallbackQuery) -> None:
    if not callback.from_user or not callback.message:
        await callback.answer()
        return
    if _billing_free():
        await callback.answer()
        await callback.message.answer(donate_text(), parse_mode=ParseMode.HTML,
                                      reply_markup=donate_kb())
        return
    raw_data = callback.data or ""
    after = raw_data.split(":", 1)[1] if ":" in raw_data else ""
    plan_id = after.split("|", 1)[0]
    plan = payments.get_plan(plan_id)
    if plan is None:
        await callback.answer("Такого тарифа нет. Может, кнопка устарела: /plans.",
                              show_alert=True)
        return

    # Скидка берётся только из промокода в callback_data и проверяется
    # на сервере; цена всё равно считается из серверного каталога.
    promo_code = ""
    discount_pct = 0
    if "|" in raw_data:
        promo_code = payments.normalise_promo(raw_data.split("|", 1)[1]) or ""
    if promo_code:
        info = subscriptions.lookup_promo(promo_code)
        if info["status"] != subscriptions.PROMO_OK or info["discount_percent"] <= 0:
            await callback.answer("Промокод больше не действует. Открой /app заново.",
                                  show_alert=True)
            return
        discount_pct = info["discount_percent"]
    amount = payments.price_with_discount(plan, discount_pct)

    if not subscriptions.has_database():
        await callback.answer("Оплата сейчас недоступна. Попробуй позже.",
                              show_alert=True)
        return
    if not sbp.is_configured():
        # Не показываем человеку внутренности — только «попробуйте позже»,
        # а в лог пишем, чего не хватает администратору.
        logger.error("sbp is not configured: %s", sbp.config_hint())
        await callback.answer(
            "Оплата сейчас не работает. Я уже знаю почему, чинят. "
            "Попробуй позже.", show_alert=True
        )
        return

    if promo_code:
        redeemed = await asyncio.to_thread(
            subscriptions.redeem_discount_promo,
            callback.from_user.id,
            callback.from_user.username or display_name(callback.from_user),
            promo_code,
        )
        if redeemed["status"] == subscriptions.PROMO_USED_BY_ME:
            await callback.answer("Ты уже использовал этот промокод.", show_alert=True)
            return
        if redeemed["status"] != subscriptions.PROMO_OK:
            await callback.answer("Промокод больше не действует. Открой /app заново.",
                                  show_alert=True)
            return

    try:
        token = subscriptions.create_sbp_order(
            callback.from_user.id,
            callback.from_user.username or display_name(callback.from_user),
            plan.plan_id,
            amount,
            promo_code or None,
        )
    except Exception:
        logger.exception("failed to create sbp order")
        await callback.answer("Не смог создать заказ. Попробуй ещё раз через минуту.",
                              show_alert=True)
        return

    try:
        payment = await asyncio.to_thread(
            sbp.create_payment,
            amount,
            f"Synapse: {plan.title}",
            token,
            callback.from_user.id,
        )
    except Exception as exc:
        logger.exception("failed to create sbp payment")
        try:
            subscriptions.close_sbp_order(token)
        except Exception:
            logger.exception("failed to close sbp order")
        await callback.answer(payment_flow.describe_error(exc), show_alert=True)
        return

    # Привязываем платёж к заказу ДО того, как человек его увидит: иначе
    # кнопка «Я оплатил» не знала бы, какой платёж проверять.
    try:
        subscriptions.attach_sbp_payment(
            token, payment["payment_id"], payment.get("qr_text")
        )
    except Exception:
        logger.exception("failed to attach payment id")
        try:
            subscriptions.close_sbp_order(token)
        except Exception:
            pass
        await callback.answer(
            "Счёт не выставился. Попробуй позже.", show_alert=True
        )
        return

    redirect = payment.get("confirmation_type") == "redirect" or not payment.get("qr_text")
    if redirect:
        pay_url = payment.get("url") or sbp.order_url(token)
        text = order_caption(plan, amount, token, redirect=True)
        await callback.message.answer(
            text + f"\n\nСтраница оплаты: {esc(pay_url, 300)}",
            parse_mode=ParseMode.HTML,
            reply_markup=order_kb(token, pay_url),
        )
        await callback.answer()
        return

    text = order_caption(plan, amount, token)
    png = sbp.render_png(payment.get("qr_text") or "") if payment.get("qr_text") else None
    if png:
        try:
            await callback.message.answer_photo(
                BufferedInputFile(png, filename=f"sbp-{token[:8]}.png"),
                caption=text,
                parse_mode=ParseMode.HTML,
                reply_markup=order_kb(token),
            )
            await callback.answer()
            return
        except Exception:
            # Например, Telegram отклонил картинку — остаётся кнопка-ссылка.
            logger.exception("failed to send qr photo")

    await callback.message.answer(
        text + f"\n\nСтраница оплаты: {esc(sbp.order_url(token), 200)}",
        parse_mode=ParseMode.HTML,
        reply_markup=order_kb(token),
    )
    await callback.answer()


@router.callback_query(F.data.startswith("check:"))
async def cb_check_order(callback: CallbackQuery) -> None:
    """«Я оплатил»: спрашиваем ЮKassa и начисляем срок, если оплачено."""
    token = (callback.data or "").split(":", 1)[1] if ":" in (callback.data or "") else ""
    if not sbp.valid_token(token):
        await callback.answer("Заказ не нашёл. Открой /plans и выбери тариф заново.",
                              show_alert=True)
        return

    try:
        result = await asyncio.to_thread(payment_flow.refresh_order, token)
    except Exception as exc:
        logger.exception("failed to refresh sbp order")
        await callback.answer(payment_flow.describe_error(exc), show_alert=True)
        return

    status = result.get("status")
    if status in ("paid", "already"):
        order = result.get("order") or {}
        plan = result.get("plan") or payments.get_plan(order.get("plan_id", ""))
        plan_title = plan.title if plan else "подписка"
        expires_at = result.get("expires_at")
        is_lifetime = bool(result.get("lifetime")) or bool(
            plan and plan.lifetime
        ) or payments.is_lifetime_expiry(expires_at)
        until = ""
        if isinstance(expires_at, dt.datetime):
            until = expires_at.astimezone(dt.timezone.utc).strftime("%d.%m.%Y")
        if status == "already":
            text = "Этот платёж уже зачтён ✅ Второй раз не начислю, но спасибо."
        elif _billing_free():
            text = ("<b>Спасибо за поддержку проекта ❤️</b>\n\n"
                    "Synapse остаётся бесплатным для всех. "
                    "Твоё пожертвование помогает его развивать.")
        else:
            text = (
                f"<b>Готово, подписка активна</b>\n\n"
                f"{esc(plan_title, 40)}\n"
                + ("Доступ навсегда\n\n" if is_lifetime
                   else (f"Оплачено до {until}\n\n" if until else "\n"))
                + f"Спасибо, {esc(display_name(callback.from_user), 60)}. "
                "Теперь главное: не забросить на третьей неделе."
            )
        # Сообщение с QR — это фото: правим подпись. Если не получилось
        # (сообщение уже изменено, это текст) — пробуем обычное редактирование.
        try:
            await callback.message.edit_caption(
                caption=text, parse_mode=ParseMode.HTML,
                reply_markup=webapp_kb("[ Начать ]"),
            )
        except Exception:
            try:
                await callback.message.edit_text(
                    text, parse_mode=ParseMode.HTML,
                    reply_markup=webapp_kb("[ Начать ]"),
                )
            except Exception:
                await callback.message.answer(
                    text, parse_mode=ParseMode.HTML,
                    reply_markup=webapp_kb("[ Начать ]"),
                )
        await callback.answer("Оплата пришла ✅")
        return

    if status == "amount_mismatch":
        logger.error("sbp amount mismatch token=%s", token)
        await callback.answer(
            "Сумма не сошлась с заказом. Начислять наугад не буду, напиши "
            "в поддержку, разберёмся.",
            show_alert=True,
        )
        return
    if status == "canceled":
        await callback.answer("Платёж отменён. Не страшно, выбери тариф заново, "
                              "если передумал.", show_alert=True)
        return
    if status == "expired":
        await callback.message.answer(
            "⌛ Срок оплаты истёк. Выбери тариф, сделаю новый.",
            reply_markup=plans_kb(),
        )
        await callback.answer()
        return
    if status == "not_found":
        await callback.answer("Заказ потерялся. Выбери тариф заново.", show_alert=True)
        return

    # pending и прочие промежуточные статусы.
    await callback.answer(
        "Платежа пока не вижу. Банк иногда думает полминуты: подожди и нажми "
        "ещё раз. Если оплачено, подписка включится сама.",
        show_alert=True,
    )



# --- подписка на рассылку --------------------------------------------------


@router.message(Command("stop"))
async def cmd_stop(message: types.Message) -> None:
    if not message.from_user or not subscriptions.has_database():
        await message.answer("Ладно, молчу.")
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
        "Всё, рассылку выключил. Вернуть: /resume.",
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
    await message.answer("Снова на связи. /stop, если передумаешь.")


# --- callback-кнопки -------------------------------------------------------


@router.callback_query(F.data == "plans")
async def cb_plans(callback: CallbackQuery) -> None:
    if callback.message:
        await callback.message.answer(
            donate_text(), parse_mode=ParseMode.HTML, reply_markup=donate_kb()
        )
    await callback.answer()


@router.callback_query(F.data == "status")
async def cb_status(callback: CallbackQuery) -> None:
    if callback.message:
        await callback.message.answer(
            donate_text(), parse_mode=ParseMode.HTML, reply_markup=donate_kb()
        )
    await callback.answer()


@router.callback_query(F.data == "invite")
async def cb_invite(callback: CallbackQuery) -> None:
    if callback.from_user and callback.message:
        link = invite_link(callback.from_user.id)
        await callback.message.answer(
            "<b>Твоя ссылка</b>\n"
            f"<code>{esc(link, 200)}</code>\n\n"
            "Отправь другу: он получит дни, ты тоже.",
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
            [InlineKeyboardButton(text="⚡ Попробовать бесплатно",
                                  web_app=WebAppInfo(url=webapp_url()))],
            [
                InlineKeyboardButton(text="📋 Что внутри", callback_data="about:features"),
                InlineKeyboardButton(text="🎯 Зачем это", callback_data="about:results"),
            ],
            [
                InlineKeyboardButton(text="🚀 С чего начать", callback_data="about:start"),
                InlineKeyboardButton(text="❓ Вопросы", callback_data="about:faq"),
            ],
            [
                InlineKeyboardButton(text="❤️ Поддержать проект", callback_data="donate"),
                InlineKeyboardButton(text="🎁 Позвать друга", callback_data="invite"),
            ],
        ]
    )


def _about_back_kb() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="⚡ Попробовать бесплатно",
                                  web_app=WebAppInfo(url=webapp_url()))],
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
    await callback.answer("Подписок и промокодов больше нет: Synapse бесплатный. Поддержать проект — /donate", show_alert=True)


# ===========================================================================
# Быстрые команды: шаги, давление, задача дня
#
# Зачем отдельные разборщики, если есть ai.parse: у «+5000 стр» и «135/85»
# нет слов-триггеров помощника, и они попадали в «не понял». Здесь —
# короткие детерминированные команды без LLM, каждая пишет сразу (без
# карточки подтверждения: это одна цифра, отменять нечего).
#
# Разборщики — чистые функции (текст -> значение), поэтому их удобно
# тестировать без Telegram и БД.
# ===========================================================================

_QUICK_ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"


def _quick_id(prefix: str) -> str:
    """Короткий id в стиле модулей приложения: `g3f8k2xa`."""
    return prefix + "".join(random.choice(_QUICK_ID_ALPHABET) for _ in range(8))


# «135/85», «135/85 мм рт ст», «давление 135/85», «135 на 85».
_BP_RE = re.compile(
    r"(?iu)^\s*(?:давление|ад)?\s*[:\-—]?\s*"
    r"(\d{2,3})\s*(?:/|\\|на)\s*(\d{2,3})"
    r"\s*(?:мм\s*рт\.?\s*ст\.?|мм)?\s*$"
)

_STEPS_RES = (
    # «+5000 стр», «5000 шагов», «шаги 5000», «+3к шагов»
    re.compile(r"(?iu)^\s*\+?\s*(\d{1,6})\s*(?:шаг(?:ов|а)?|стр\.?|steps?)\s*$"),
    re.compile(r"(?iu)^\s*(?:шаги|шагов|steps)\s*[:\-—]?\s*(\d{1,6})\s*$"),
    re.compile(r"(?iu)^\s*\+?(\d{1,4}(?:[.,]\d)?)\s*(?:к|k|тыс\.?)\s*(?:шаг(?:ов|а)?)?\s*$"),
)

# «задача: помыть посуду» — только с двоеточием/тире, иначе обычный текст
# («задача сложная») не должен превращаться в цель.
_TASK_RE = re.compile(r"(?iu)^\s*задача\s*[:\-—]\s*(.{1,120})$")

#: Максимум шагов в одну команду: 100к за день — уже нереально, а больше
#: похоже на случайные цифры.
MAX_STEPS_QUICK = 100000


def parse_steps_quick(text: str) -> Optional[int]:
    """«+5000 стр» / «5000 шагов» / «шаги 5000» -> 5000. Иначе None."""
    if not isinstance(text, str):
        return None
    raw = text.strip()
    if not raw or len(raw) > 40:
        return None
    for pattern in _STEPS_RES:
        m = pattern.match(raw)
        if not m:
            continue
        number = m.group(1).replace(",", ".")
        if pattern is _STEPS_RES[2]:
            # «3к» = 3000: суффикс «к/тыс» применим только к последнему шаблону
            try:
                value = int(round(float(number) * 1000))
            except ValueError:
                return None
        else:
            try:
                value = int(number)
            except ValueError:
                return None
        if 1 <= value <= MAX_STEPS_QUICK:
            return value
        return None
    return None


def parse_pressure_quick(text: str) -> Optional[tuple]:
    """«135/85» -> (135, 85). Иначе None."""
    if not isinstance(text, str):
        return None
    raw = text.strip()
    if not raw or len(raw) > 40:
        return None
    m = _BP_RE.match(raw)
    if not m:
        return None
    try:
        systolic, diastolic = int(m.group(1)), int(m.group(2))
    except ValueError:
        return None
    # Медицинские границы: за ними это уже не измерение, а опечатка.
    if not (60 <= systolic <= 260):
        return None
    if not (30 <= diastolic <= 160):
        return None
    if systolic <= diastolic:
        return None
    return systolic, diastolic


def parse_task_quick(text: str) -> Optional[str]:
    """«задача: помыть посуду» -> «Помыть посуду». Иначе None."""
    if not isinstance(text, str):
        return None
    m = _TASK_RE.match(text.strip())
    if not m:
        return None
    title = " ".join(m.group(1).split()).strip(" .!?;,—-")
    if not title:
        return None
    return title[:1].upper() + title[1:]


def pressure_comment(systolic: int, diastolic: int) -> str:
    """Короткая бытовая трактовка. Не диагноз и не лечение."""
    if systolic >= 140 or diastolic >= 90:
        return "Выше обычной нормы. Сядь, отдохни 5 минут и перемерь. " \
               "Если так несколько дней — покажи цифры врачу."
    if systolic < 100 or diastolic < 60:
        return "Низковато. Попей воды, не вставай резко. " \
               "Если кружится голова — приляг."
    return "В рабочем диапазоне. Записал в дневник."


def _quick_username(user: Optional[types.User]) -> str:
    if user is None:
        return ""
    return (getattr(user, "username", "") or getattr(user, "first_name", "") or "").strip()


def _quick_has_access(telegram_id: int) -> bool:
    """Та же логика, что у помощника: сбой проверки не блокирует запись."""
    try:
        return access.check_access(telegram_id).allowed
    except Exception:
        logger.exception("быстрые команды: не удалось проверить доступ")
        return True


def _quick_save(telegram_id: int, username: str, draft: "ai.Draft") -> bool:
    """Пишет черновик в состояние сразу. True — сохранилось."""
    try:
        applied = assistant_store.save_to_app(telegram_id, username, draft)
    except Exception:
        logger.exception("быстрая команда: не удалось сохранить")
        return False
    return bool(applied)


async def _quick_paywall(message: types.Message) -> None:
    await message.answer(
        "Synapse бесплатный: запись доступна без оплаты и подписок. "
        "Поддержать проект можно здесь: /donate",
        reply_markup=donate_kb(),
    )


async def _try_quick_commands(message: types.Message, text: str) -> bool:
    """Шаги / давление / задача дня. True — сообщение обработано."""
    if not message.from_user:
        return False
    telegram_id = message.from_user.id
    username = _quick_username(message.from_user)

    steps = parse_steps_quick(text)
    if steps is not None:
        if not _quick_has_access(telegram_id):
            await _quick_paywall(message)
            return True
        draft = ai.Draft()
        draft.text = f"сделал {steps} шагов"
        draft.add("steps", {"date": dt.date.today().isoformat(), "steps": steps})
        if not _quick_save(telegram_id, username, draft):
            await message.answer("Не смог записать шаги: хранилище недоступно. "
                                 "Попробуй ещё раз позже.")
            return True
        await message.answer(
            f"👟 Записал <b>{steps:,}</b> шагов за сегодня.".replace(",", " "),
            parse_mode=ParseMode.HTML,
        )
        return True

    pressure = parse_pressure_quick(text)
    if pressure is not None:
        if not _quick_has_access(telegram_id):
            await _quick_paywall(message)
            return True
        systolic, diastolic = pressure
        draft = ai.Draft()
        draft.text = f"Давление {systolic}/{diastolic}"
        draft.add("diary_note", f"Давление {systolic}/{diastolic}")
        if not _quick_save(telegram_id, username, draft):
            await message.answer("Не смог записать давление: хранилище недоступно.")
            return True
        await message.answer(
            f"🩺 Записал давление <b>{systolic}/{diastolic}</b>.\n\n"
            + esc(pressure_comment(systolic, diastolic)),
            parse_mode=ParseMode.HTML,
        )
        return True

    title = parse_task_quick(text)
    if title is not None:
        if not _quick_has_access(telegram_id):
            await _quick_paywall(message)
            return True
        draft = ai.Draft()
        draft.text = title
        draft.add("goal", {"title": title, "horizon": "day"})
        if not _quick_save(telegram_id, username, draft):
            await message.answer("Не смог записать задачу: хранилище недоступно.")
            return True
        await message.answer(
            f"✅ Задача дня: <b>{esc(title)}</b>\n\n"
            "Она в целях на сегодня — откроется в приложении на главной.",
            parse_mode=ParseMode.HTML,
        )
        return True

    return False


#: Сколько символов из голосового текста кладём в заголовок заметки графа.
VOICE_NOTE_TITLE_MAX = 80


def voice_note_parts(text: str) -> tuple:
    """Заголовок и тело заметки графа из расшифровки. Чистая функция."""
    clean = " ".join(str(text or "").split()).strip()
    if not clean:
        return "", ""
    title = clean[:VOICE_NOTE_TITLE_MAX]
    if len(clean) > VOICE_NOTE_TITLE_MAX:
        # Обрезка по границе слова, чтобы заголовок не кончался на полуслове.
        cut = title.rfind(" ")
        if cut > VOICE_NOTE_TITLE_MAX // 2:
            title = title[:cut]
        title = title.rstrip(" ,.;:—–-") + "…"
    return title, clean


def save_voice_note(telegram_id: int, username: str, text: str) -> Optional[Dict[str, Any]]:
    """Голосовая мысль -> заметка графа. None, если сохранить не удалось."""
    title, body = voice_note_parts(text)
    if not title or not body:
        return None
    try:
        return reading.upsert_graph_note(
            telegram_id=telegram_id,
            username=username,
            uid=_quick_id("v"),
            title=title,
            body=body,
            tags=["голос", "мысль"],
        )
    except Exception:
        logger.exception("голосовая заметка: не удалось сохранить в граф")
        return None


@router.message(F.voice)
async def on_voice_message(message: types.Message) -> None:
    """Голосовое: факт -> карточка помощника, мысль -> заметка графа.

    Регистрируется здесь, а не в assistant_store: роутер bot.py подключается
    первым, поэтому этот обработчик и решает судьбу голосового, а факты
    передаёт в общий разбор помощника. Своего распознавания нет: текст берём
    из транскрипции Telegram, голос никуда не отправляем.
    """
    if not message.from_user:
        return
    text = (getattr(message, "text", None)
            or getattr(message, "caption", None)
            or getattr(getattr(message, "voice", None), "transcript", None))
    if not isinstance(text, str) or not text.strip():
        # Нет расшифровки — пусть ответит общий обработчик: у него готовый
        # текст «продиктуй сам».
        await assistant_store.voice_handler(message)
        return

    text = text.strip()
    if len(text) > MAX_FREE_TEXT:
        await message.answer("Слишком длинная запись. Скажи короче — сохраню "
                             "главное.")
        return

    if not _quick_has_access(message.from_user.id):
        await _quick_paywall(message)
        return

    # ИИ-ассистент Synapse: обращение по имени («Synapse, ...») или активный
    # ИИ-диалог. Работает по расшифровке голосового, если Telegram её прислал.
    _voice_ai, _voice_addressed = ai_bot.should_handle_ai(message, text)
    if _voice_ai:
        try:
            if await ai_bot.handle_ai_message(message, text, addressed=_voice_addressed):
                return
        except Exception:
            logger.exception("голосовое: ИИ-ассистент не ответил")

    # Сначала пробуем как факт для дневника («выпил 2 литра воды»).
    try:
        if await assistant_store.handle_fact(message, text):
            return
    except Exception:
        logger.exception("голосовое: разбор помощника не удался")

    note = await asyncio.to_thread(
        save_voice_note, message.from_user.id, _quick_username(message.from_user), text
    )
    if note is None:
        await message.answer(
            "Голосовое получил, но сохранить мысль не смог. "
            "Напиши её текстом — запишу в граф."
        )
        return
    await message.answer(
        "🎙 Записал мысль в граф:\n"
        f"«{esc(note.get('title') or text, 160)}»\n\n"
        "Найдёшь в приложении: Граф → заметки. Можно связать с другими "
        "мыслями и открыть как заметку.",
        parse_mode=ParseMode.HTML,
    )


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
        await message.answer("Слишком длинно, я такое не переварю. "
                             "Сократи до пары предложений.")
        return

    # Команды, которых нет в списке, aiogram не отдаст сюда только если
    # они объявлены; неизвестная «/foo» придёт как текст.
    if text.startswith("/"):
        first_cmd = text.split(None, 1)[0].lower().split("@", 1)[0]
        if first_cmd == "/ai":
            # «/ai» — войти в ИИ-диалог, «/ai вопрос» — сразу спросить.
            rest = text[len(text.split(None, 1)[0]):].strip()
            try:
                if rest:
                    await ai_bot.handle_ai_message(message, rest)
                else:
                    await ai_bot.cmd_ai(message)
            except Exception:
                logger.exception("ИИ-ассистент: команда /ai не удалась")
            return
        if first_cmd == "/stop_ai":
            try:
                await ai_bot.cmd_stop_ai(message)
            except Exception:
                logger.exception("ИИ-ассистент: команда /stop_ai не удалась")
            return
        if first_cmd == "/insights":
            try:
                await ai_bot.cmd_insights(message)
            except Exception:
                logger.exception("ИИ-ассистент: команда /insights не удалась")
            return
        await message.answer(
            "Нет такой команды. Смотри /help.",
            reply_markup=main_menu_kb(),
        )
        return

    # ИИ-ассистент Synapse: обращение по имени («Synapse, почему я не могу
    # уснуть?», «Synapse добавь задачу...») или продолжение ИИ-диалога
    # (20 минут после обращения). Идёт ДО быстрых команд и помощника: так
    # ИИ получает и вопросы, и просьбы записать что-то. Приложение при этом
    # не нужно — бот отвечает по данным userstate из БД.
    _ai_use, _ai_addressed = ai_bot.should_handle_ai(message, text)
    if _ai_use:
        try:
            if await ai_bot.handle_ai_message(message, text, addressed=_ai_addressed):
                return
        except Exception:
            logger.exception("ИИ-ассистент: не удалось обработать сообщение")

    # Быстрые команды: «+5000 стр», «135/85», «задача: ...». Идут до
    # match_intent и до помощника: у них нет слов-триггеров, и без этого
    # блока они попадали в «не понял».
    if await _try_quick_commands(message, text):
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
        f"Услышал: «{esc(text, 200)}».\n\n"
        "Но что с этим делать, не понял. Если это факт для дневника, скажи "
        "конкретнее: что болит, сколько сделал, сколько потратил. Тогда сохраню.\n\n"
        "• /assist: примеры фраз\n"
        "• «с чего начать»: маршрут новичка\n"
        "• /donate: поддержать проект (добровольно)\n"
        "• /help: все команды",
        parse_mode=ParseMode.HTML,
        reply_markup=main_menu_kb(),
    )


# ===========================================================================
# Фоновые задачи: напоминания и продвижение
# ===========================================================================


# ---------------------------------------------------------------------------
# Синхронные запросы к БД выносим в thread pool.
#
# psycopg2 блокирует поток, вместе с ним встаёт event loop, и бот перестаёт
# читать апдейты Telegram. Раньше из-за этого сообщения «привет» висели в
# очереди, пока фоновый цикл ждал ответа базы (Neon может думать секунды).
# ---------------------------------------------------------------------------
def _query_expiring_subscriptions() -> list:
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
        return cur.fetchall()


def _query_broadcast_ids() -> list:
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute(
            "SELECT telegram_id FROM users "
            "WHERE COALESCE(broadcast_opt_in, TRUE) = TRUE LIMIT 5000"
        )
        return [r["telegram_id"] for r in cur.fetchall()]


def _query_users_with_state() -> list:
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
        return cur.fetchall()


#: Кому уже напоминали о подписке сегодня: telegram_id -> дата ISO.
#: Живёт в памяти процесса: после рестарта максимум одно лишнее напоминание,
#: а в state писать не хотим — напоминание не должно затирать данные приложения.
_EXPIRY_NOTIFIED: Dict[int, str] = {}

#: Потолок карты, чтобы долгоживущий процесс не рос бесконечно.
MAX_EXPIRY_NOTIFIED = 20000


def expiry_notice_allowed(
    telegram_id: int, today_iso: str, sent: Optional[Dict[int, str]] = None
) -> bool:
    """Можно ли сегодня напомнить этому человеку про подписку."""
    store = _EXPIRY_NOTIFIED if sent is None else sent
    return store.get(int(telegram_id)) != today_iso


def expiry_notice_sent(
    telegram_id: int, today_iso: str, sent: Optional[Dict[int, str]] = None
) -> None:
    """Отмечает факт напоминания, не давая словарю расти без предела."""
    store = _EXPIRY_NOTIFIED if sent is None else sent
    if len(store) >= MAX_EXPIRY_NOTIFIED:
        # Удаляем записи за прошлые дни: сегодняшние должны остаться,
        # иначе после чистки возможен дубль.
        stale = [uid for uid, iso in store.items() if iso != today_iso]
        for uid in stale[: max(1, len(store) // 2)]:
            store.pop(uid, None)
    store[int(telegram_id)] = today_iso


async def expiry_reminder_loop(bot: Bot) -> None:
    """Раз в 6 часов напоминает тем, у кого подписка кончается через ≤3 дня.

    Антиспам: не больше одного сообщения о подписке в сутки на человека.
    Цикл просыпается каждые 6 часов, то есть без этой проверки человек
    получал бы до четырёх одинаковых «подписка кончается» в день.
    """
    if _billing_free() or not subscriptions.has_database():
        return
    while True:
        try:
            rows = await asyncio.to_thread(_query_expiring_subscriptions)
            for row in rows:
                uid = int(row["telegram_id"])
                today_iso = dt.datetime.now(_MSK).date().isoformat()
                if not expiry_notice_allowed(uid, today_iso):
                    continue
                try:
                    await bot.send_message(
                        uid,
                        "⏳ Подписка заканчивается через пару дней. Нужна: /plans. "
                        "Не нужна, тоже нормально, просто предупреждаю.",
                    )
                except TelegramForbiddenError:
                    pass
                except Exception:
                    logger.exception("reminder failed")
                    continue
                else:
                    expiry_notice_sent(uid, today_iso)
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
            ids = await asyncio.to_thread(_query_broadcast_ids)
            text = (
                "💡 <b>Приём недели</b>\n\n"
                + random.choice(PROMO_TEXTS)
                + "\n\n/app, чтобы применить."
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
            parts.append("🎯 <b>На сегодня</b>\n" + "\n".join(lines))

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
        parts.append("🔥 <b>Ещё не отмечено</b>\n" + "\n".join(lines))

    # --- дневник ---
    diary = state.get("diary") if isinstance(state.get("diary"), list) else []
    if diary and not any(isinstance(d, dict) and d.get("date") == iso for d in diary):
        parts.append("📓 <b>Дневник</b>\n   • сегодня пусто")

    if not parts:
        return None

    head = f"☀️ <b>Утро, {today.strftime('%d.%m.%Y')}</b>\n"
    body = "\n\n".join(parts)
    tail = (
        "\n\n"
        + random.choice([
            "Начни с одного пункта. Остальное подтянется. Или нет, но один уже будет.",
            "Маленький шаг сегодня лучше большого «в понедельник».",
            "Закрой один пункт, и хватит на сегодня. Серьёзно.",
        ])
        + "\n\n/app: открыть приложение.\n/stop: отключить напоминания."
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

            rows = await asyncio.to_thread(_query_users_with_state)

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
                    await asyncio.to_thread(_mark_reminded, uid, iso)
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
    from aiogram.client.session.aiohttp import AiohttpSession

    if not TELEGRAM_PROXY:
        logger.info("соединение с Telegram: напрямую")
        return AiohttpSession()

    try:
        from aiohttp_socks import ProxyConnector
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


#: Render засыпает после ~15 минут без запросов, а холодный старт длится
#: до 2,5 минут. Бот работает постоянно, поэтому раз в 4 минуты дёргаем
#: healthz, чтобы приложение в Telegram открывалось мгновенно.
_KEEPALIVE_EVERY = 240.0


async def _keepalive_loop(url: str) -> None:
    """Держит Render-сервис (и API, и статику) в бодрствующем состоянии."""
    async with httpx.AsyncClient(timeout=45.0) as client:
        while True:
            try:
                await client.get(url)
            except Exception:  # noqa: BLE001 — пинг best-effort
                logger.debug("keepalive: %s недоступен", url, exc_info=True)
            await asyncio.sleep(_KEEPALIVE_EVERY)


def build_bot_and_dispatcher():
    """Создаёт Bot и Dispatcher с роутерами — для polling и для webhook.

    Вынесено из main(), чтобы API мог поднять бота внутри себя и принимать
    апдейты через POST /tg/webhook/<secret> (free-воркер Render засыпает и
    бот «выключается», а web-сервис будится запросом Telegram).
    """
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
    # ИИ-ассистент Synapse: колбэки подтверждения предложенных действий
    # (aiy:ok:<code> / aiy:no:<code>). Текстовые сообщения ИИ обрабатывает
    # on_text в этом файле — он вызывается до роутеров-помощников.
    dp.include_router(ai_bot.router)
    return bot, dp


async def main() -> None:
    bot, dp = build_bot_and_dispatcher()

    # Идемпотентно создаём app_settings и сидируем env-дефолты. Ошибка БД
    # не мешает боту стартовать: команды, которым нужна база, сами скажут,
    # что она недоступна.
    #
    # ВАЖНО: не ждём это перед polling. Neon отвечает по 1–2 минуты на
    # холодную, и всё это время бот не читает сообщения — со стороны он
    # «молчит». Настройки и так берутся из env-дефолтов, поэтому
    # инициализацию уводим в фоновую задачу.
    if subscriptions.has_database():
        asyncio.create_task(asyncio.to_thread(app_version.ensure_defaults_safe))

    # Пинг Render: бесплатный инстанс засыпает, а холодный старт ломает
    # первый открытый экран приложения. Отключается KEEPALIVE=0.
    if os.getenv("KEEPALIVE", "1") != "0":
        keepalive_url = os.getenv(
            "KEEPALIVE_URL",
            app_version.DEFAULT_PUBLIC_BASE_URL + "/healthz",
        )
        asyncio.create_task(_keepalive_loop(keepalive_url))

    if BOT_USERNAME:
        try:
            await bot.set_my_commands([
                types.BotCommand(command="app", description="Открыть приложение"),
                types.BotCommand(command="apk", description="Скачать APK для Android"),
                types.BotCommand(command="assist", description="Скажи фразу, я запишу"),
                types.BotCommand(command="report", description="PDF-отчёт об истории"),
                types.BotCommand(command="insights", description="Наблюдения Synapse"),
                types.BotCommand(command="donate", description="Поддержать проект"),
                types.BotCommand(command="invite", description="Позвать друга"),
                types.BotCommand(command="tip", description="Приём дня"),
                types.BotCommand(command="motivate", description="Пинок"),
                types.BotCommand(command="duel", description="Арена: бой или спор"),
                types.BotCommand(command="stats", description="Мои цифры"),
                types.BotCommand(command="id", description="Мой Telegram ID"),
                types.BotCommand(command="about", description="О боте"),
                types.BotCommand(command="help", description="Все команды"),
            ])
            logger.info("command list published")
        except Exception:
            logger.exception("set_my_commands failed")

    # Кнопка «Открыть Synapse» в меню — заменяет стандартное «Меню».
    # Идемпотентно и не критично: ошибка уже залогирована внутри.
    await publish_menu_button(bot)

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
