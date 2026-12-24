"""Synapse — FastAPI backend.

Модель безопасности
===================

Главный принцип: **клиент не сообщает серверу, кто он**. Клиент присылает
`initData` от Telegram, сервер проверяет HMAC-подпись и сам достаёт
`telegram_id`. Раньше `telegram_id`, `username`, `xp_awarded` приходили в
теле запроса — то есть любой мог начислить себе XP за другого пользователя
или одобрить чужую тренировку. Теперь:

* `telegram_id` / `username` берутся только из проверенной `initData`;
* награда за курс считается на сервере, а не приходит от клиента;
* `/workouts/moderate` требует прав модератора (env `MODERATOR_IDS`);
* все изменяющие запросы проходят rate limit;
* честность XP защищена ограничениями БД и транзакцией.
"""

from __future__ import annotations

import asyncio
import hmac
import logging
import os
import re
import time
from contextlib import asynccontextmanager, contextmanager
from datetime import date, datetime, timezone
from typing import Any, Iterator, List, Literal, Optional

import psycopg2
from fastapi import Body, Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, Response
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

import access
import ai
import analytics
import app_version
import apk_store
import arena
import device_auth
import envload

import payment_flow
import payments
import reading
import health_pulse
import migrate_release
import relationships
import sleep_tracker
import speech_voice
import sbp
import social
import social_feed
import sbp_web
import security
import static_site
import subscriptions
import userstate

import course_explain_models
import courses_explain
from course_explain_models import ExplainAnswer

# .env подгружаем ДО чтения конфигурации. Приоритет — у настоящего окружения.
envload.load_env()

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("axiom.api")

# ---------------------------------------------------------------------------
# Конфигурация
# ---------------------------------------------------------------------------

# DATABASE_URL НЕ кэшируется на уровне модуля: модуль импортируется раньше
# загрузки .env, и значение `None` залипало навсегда. Читаем при каждом
# подключении — так изменения в .env и в переменных Render подхватываются.
def database_url() -> str:
    return (os.getenv("DATABASE_URL") or "").strip()


VALID_PILLARS = ("mind", "body", "inner_state", "career", "connections")

# CORS: строгий allowlist. `allow_origins=["*"]` вместе с
# `allow_credentials=True` браузеры блокируют, но сам wildcard — это дыра,
# потому что любой сайт может читать публичные ответы и мутировать данные,
# если аутентификация окажется cookie-based.
#
# Нативные origin Capacitor/WebView ВСЕГДА добавляются поверх env. В APK
# страница открывается с `https://localhost` (Android WebView), и если
# такого origin нет в списке, preflight OPTIONS вообще не доходит до
# сервера — приложение показывает «СЕРВЕР НЕ ОТВЕТИЛ», хотя API живо.
# Поэтому настройка env здесь только ДОПОЛНЯЕТ встроенный список, а не
# заменяет его: забыть переменную на Render не должно ломать вход в APK.
NATIVE_APP_ORIGINS = (
    "https://localhost",
    "http://localhost",
    "capacitor://localhost",
    "ionic://localhost",
)


def build_allowed_origins(raw: str) -> List[str]:
    """Объединяет env-allowlist с нативными origin без дублей.

    Порядок сохраняем (сначала то, что задал администратор), хвостовой
    `/` убираем: браузер присылает Origin без него, и строка с ним
    никогда бы не совпала.
    """
    origins: List[str] = []
    for value in list(raw.split(",")) + list(NATIVE_APP_ORIGINS):
        origin = value.strip().rstrip("/")
        if origin and origin not in origins:
            origins.append(origin)
    return origins


ALLOWED_ORIGINS = build_allowed_origins(os.getenv("ALLOWED_ORIGINS", ""))

if not (os.getenv("ALLOWED_ORIGINS") or "").strip():
    logger.warning(
        "ALLOWED_ORIGINS is empty: Mini App origin is not allowed. "
        "Native app origins (https://localhost и др.) разрешены всегда. "
        "Задайте ALLOWED_ORIGINS, например https://your-app.vercel.app"
    )

# Кто может модерировать тренировки. Пусто = модерация недоступна никому
# (fail-closed), а не «доступна всем».
MODERATOR_IDS = {
    int(x) for x in re.findall(r"\d+", os.getenv("MODERATOR_IDS", ""))
}

MAX_LIMIT = 100

# Публичный адрес API: нужен для webhook-URL бота. Переопределяется env.
PUBLIC_BASE_URL = os.getenv(
    "PUBLIC_BASE_URL", "https://life-os-backend-mthw.onrender.com"
).rstrip("/")

# Состояние webhook-бота (ленивая инициализация при первом апдейте).
_tg_app: dict = {"bot": None, "dp": None, "secret": ""}
_tg_log = logging.getLogger("synapse.webhook")


def _tg_webhook_secret() -> str:
    """Секрет пути webhook: env TELEGRAM_WEBHOOK_SECRET или производный от токена."""
    explicit = os.getenv("TELEGRAM_WEBHOOK_SECRET", "").strip()
    if explicit:
        return explicit
    token = os.getenv("BOT_TOKEN", "").strip()
    if not token:
        return ""
    return hmac.new(token.encode(), b"synapse-webhook", "sha256").hexdigest()[:40]


async def _tg_feed(dp, bot, update) -> None:
    """Обрабатывает один апдейт, не роняя HTTP-ответ Telegram."""
    try:
        await dp.feed_update(bot, update)
    except Exception:  # noqa: BLE001 — апдейт уже принят, ошибку только логируем
        _tg_log.exception("feed_update failed")


async def _tg_webhook_boot() -> bool:
    """Поднимает бота внутри API и ставит webhook. Идемпотентно."""
    if os.getenv("TELEGRAM_WEBHOOK", "1") == "0":
        return False
    if not os.getenv("BOT_TOKEN", "").strip():
        return False
    secret = _tg_webhook_secret()
    if not secret:
        return False
    if _tg_app.get("bot") is not None and _tg_app.get("dp") is not None:
        return True
    # bot.py при импорте проверяет WEBAPP_URL/BOT_TOKEN и при нехватке
    # конфигурации вызывает sys.exit(1) (SystemExit — BaseException).
    # В фоновой задаче это роняло event loop сразу после старта, health-check
    # деплоя не проходил, и Render откатывался на старую версию.
    if not os.getenv("WEBAPP_URL", "").strip():
        os.environ["WEBAPP_URL"] = PUBLIC_BASE_URL
    try:
        from bot import build_bot_and_dispatcher

        bot, dp = build_bot_and_dispatcher()
        url = PUBLIC_BASE_URL + "/tg/webhook/" + secret
        await bot.set_webhook(
            url,
            allowed_updates=dp.resolve_used_update_types(),
            drop_pending_updates=False,
            secret_token=secret[:64],
        )
        try:
            from aiogram import types
            BotCommand = types.BotCommand
            await bot.set_my_commands([
                BotCommand(command="app", description="Открыть приложение"),
                BotCommand(command="apk", description="Скачать APK для Android"),
                BotCommand(command="assist", description="Скажи фразу, я запишу"),
                BotCommand(command="report", description="PDF-отчёт об истории"),
                BotCommand(command="insights", description="Наблюдения Synapse"),
                BotCommand(command="donate", description="Поддержать проект"),
                BotCommand(command="invite", description="Позвать друга"),
                BotCommand(command="tip", description="Приём дня"),
                BotCommand(command="motivate", description="Пинок"),
                BotCommand(command="duel", description="Арена: бой или спор"),
                BotCommand(command="stats", description="Мои цифры"),
                BotCommand(command="id", description="Мой Telegram ID"),
                BotCommand(command="about", description="О боте"),
                BotCommand(command="help", description="Все команды"),
            ])
        except Exception:
            _tg_log.exception("не удалось обновить список команд бота")
        _tg_app.update({"bot": bot, "dp": dp, "secret": secret})
        _tg_log.info("telegram webhook установлен: %s", url)
        return True
    except SystemExit:
        _tg_log.error("webhook-бот не поднят: bot.py завершил импорт (проверь WEBAPP_URL/BOT_TOKEN в окружении API)")
        return False
    except Exception:  # noqa: BLE001 — API обязан стартовать даже без сети
        _tg_log.exception("не удалось поднять webhook-бота")
        return False


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Идемпотентно создаёт app_settings и сидирует env-дефолты.

    Без DATABASE_URL (например, в юнит-тестах) инициализация пропускается,
    а эндпоинт продолжает работать на env-дефолтах.
    """
    # Инициализация БД идёт ФОНОМ: если Neon отвечает медленно или
    # соединение висит, сервер всё равно поднимается и отвечает на /health,
    # а не зависает на старте (из-за этого ранее деплой на Render не
    # проходил health-check). Эндпоинты сами создают таблицы лениво.
    asyncio.create_task(_db_boot())
    # Бот живёт в API: на free-плане воркер засыпает, а web-сервис
    # просыпается от запроса Telegram. Ошибка сети не мешает старту.
    asyncio.create_task(_tg_webhook_boot())
    yield


async def _db_boot() -> None:
    """Фоновая инициализация схемы с таймаутом на каждый шаг."""
    if not database_url():
        return
    steps = (
        ("app_settings", app_version.ensure_defaults_safe),
        ("apk_store", apk_store.ensure_table_safe),
        ("analytics", analytics.ensure_table_safe),
        ("health_pulse", health_pulse.ensure_table_safe),
        ("sleep_tracker", sleep_tracker.ensure_table_safe),
        ("speech_voice", speech_voice.ensure_table_safe),
        ("release_schema", migrate_release.ensure_release_schema_safe),
    )
    for name, fn in steps:
        try:
            await asyncio.wait_for(asyncio.to_thread(fn), timeout=25)
        except Exception as exc:  # noqa: BLE001 — старт не должен падать
            logging.getLogger("axiom.api").warning(
                "db_boot %s: %s: %s", name, type(exc).__name__, str(exc)[:120]
            )


app = FastAPI(
    title="Synapse API",
    version="2.0.0",
    lifespan=lifespan,
    # Не раскрываем схему и документацию в проде по умолчанию.
    docs_url="/docs" if os.getenv("ENABLE_DOCS", "0") == "1" else None,
    redoc_url=None,
    openapi_url="/openapi.json" if os.getenv("ENABLE_DOCS", "0") == "1" else None,
)

# ВАЖНО: список должен покрывать ВСЕ методы API, иначе браузер отклонит
# запрос на этапе preflight, и он даже не дойдёт до сервера.
# Раньше здесь было только GET/POST — из-за этого PUT /state (сохранение
# прогресса) и DELETE /state (сброс) молча блокировались браузером:
# прогресс не сохранялся, а сброс выдавал «ошибку синхронизации».
# То, что проверки через curl проходили, ничего не значило: curl не
# выполняет CORS preflight.
CORS_ALLOWED_METHODS = ["GET", "POST", "PUT", "DELETE"]

app.add_middleware(GZipMiddleware, minimum_size=1024)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,  # аутентификация через заголовок, не cookie
    allow_methods=CORS_ALLOWED_METHODS,
    allow_headers=["Content-Type", "X-Telegram-Init-Data", "X-App-Token"],
    max_age=600,
)

# Сфера «Отношения»: пары, записки, задания, импульсы тепла.
app.include_router(relationships.router)

# Сфера «Люди»: друзья, личные сообщения, шеринг результатов.
app.include_router(social.router)

# Сфера «Люди»: лента постов сообщества (реакции, комментарии, репосты, видео).
app.include_router(social_feed.router)

# Аппаратные функции: ночные сессии сна и разборы голоса.
app.include_router(health_pulse.router)
app.include_router(sleep_tracker.router)
app.include_router(speech_voice.router)

# Продуктовая аналитика: приём событий и сводка для админов.
app.include_router(analytics.router)

from widgets_api import router as widgets_router; app.include_router(widgets_router)

# ИИ-ассистент Synapse: чат по данным приложения и подтверждаемые действия.
# Роутер сам берёт авторизацию из current_identity/require_active_access этого файла.
import ai_chat as ai_chat_module
app.include_router(ai_chat_module.router)


# ---------------------------------------------------------------------------
# Telegram webhook (вместо отдельного воркера polling)
# ---------------------------------------------------------------------------

@app.post("/tg/webhook/{secret}")
async def telegram_webhook(
    secret: str,
    request: Request,
    x_telegram_bot_api_secret_token: Optional[str] = Header(
        default=None, alias="X-Telegram-Bot-Api-Secret-Token"
    ),
):
    """Принимает апдейт от Telegram. Публичный, но защищён секретом пути."""
    expected = _tg_webhook_secret()
    if not expected:
        raise HTTPException(status_code=503, detail="webhook не настроен")
    if not hmac.compare_digest(secret, expected):
        raise HTTPException(status_code=403, detail="forbidden")
    if x_telegram_bot_api_secret_token and not hmac.compare_digest(
        x_telegram_bot_api_secret_token, expected[:64]
    ):
        raise HTTPException(status_code=403, detail="forbidden")

    if _tg_app.get("bot") is None:
        await _tg_webhook_boot()
    bot, dp = _tg_app.get("bot"), _tg_app.get("dp")
    if bot is None or dp is None:
        raise HTTPException(status_code=503, detail="bot не готов")

    try:
        payload = await request.json()
    except Exception:  # noqa: BLE001
        raise HTTPException(status_code=400, detail="bad json")

    from aiogram.types import Update

    try:
        update = Update.model_validate(payload)
    except Exception:  # noqa: BLE001
        raise HTTPException(status_code=400, detail="bad update")

    # Отвечаем Telegram сразу: обработка идёт в фоне, иначе долгие
    # команды упираются в таймаут вебхука и апдейт приходит повторно.
    asyncio.create_task(_tg_feed(dp, bot, update))
    return {"ok": True}


# ---------------------------------------------------------------------------
# Middleware: security headers + same-origin защита
# ---------------------------------------------------------------------------

@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    # Статику (index.html, js, css) отдаёт static_site.py: там CSP,
    # referrer и frame-ancestors заданы мета-тегами самой страницы.
    # Жёсткие API-заголовки (default-src 'none', X-Frame-Options: DENY)
    # на неё навешивать нельзя — приложение не откроется в Telegram.
    if response.headers.get(static_site.STATIC_MARKER) == "1":
        if request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https":
            for header, value in security.HSTS_HEADER.items():
                response.headers.setdefault(header, value)
        return response
    for header, value in security.BASE_SECURITY_HEADERS.items():
        response.headers.setdefault(header, value)
    if request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https":
        for header, value in security.HSTS_HEADER.items():
            response.headers.setdefault(header, value)
    return response


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    # Не эхоим пользовательский ввод обратно в ответ: путь к отражённой XSS
    # и утечке лишних деталей внутренней структуры.
    logger.info("validation error on %s: %s", request.url.path, exc.errors())
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": "Invalid request body"},
    )


# ---------------------------------------------------------------------------
# Rate limiters
# ---------------------------------------------------------------------------

# Чтение: 60 запросов, пополнение 1/сек
READ_LIMITER = security.RateLimiter(capacity=60, refill_per_sec=1.0)
# Запись: 20 запросов, пополнение 0.5/сек (~30/мин)
WRITE_LIMITER = security.RateLimiter(capacity=20, refill_per_sec=0.5)
# Аутентификация: отдельный, более строгий лимит по IP
AUTH_LIMITER = security.RateLimiter(capacity=30, refill_per_sec=0.5)


# ---------------------------------------------------------------------------
# БД
# ---------------------------------------------------------------------------

@contextmanager
def get_conn() -> Iterator["psycopg2.extensions.connection"]:
    if not database_url():
        logger.error("DATABASE_URL is not configured")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Service unavailable",
        )
    # Соединение берём из общего пула (subscriptions.connection): Neon
    # поднимает TCP+TLS 1-2 секунды, а маршрут арены делает несколько
    # запросов подряд. Без пула каждый экран ждал эти секунды.
    with subscriptions.connection() as conn:
        yield conn


@contextmanager
def transaction(conn) -> Iterator["psycopg2.extensions.cursor"]:
    cur = conn.cursor(cursor_factory=RealDictCursor)
    try:
        yield cur
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        cur.close()


# ---------------------------------------------------------------------------
# Схемы запросов
# ---------------------------------------------------------------------------

_USERNAME_RE = re.compile(r"^[\w .\-()]{1,64}$", re.UNICODE)
_FILE_ID_RE = re.compile(r"^[A-Za-z0-9_\-]{1,256}$")


class Strict(BaseModel):
    # Лишние поля от клиента — повод отказать, а не молча проглотить.
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class CoursePass(Strict):
    """Тело запроса на завершение курса.

    Обратите внимание: здесь НЕТ telegram_id, username и xp_awarded.
    Эти поля определяет сервер. Клиент сообщает только, какой курс сдан.
    """

    course_id: str = Field(min_length=1, max_length=64)
    quiz_score: int = Field(ge=0, le=1000)

    @field_validator("course_id")
    @classmethod
    def _course_id_shape(cls, v: str) -> str:
        if not re.fullmatch(r"[a-z0-9_]{1,64}", v):
            raise ValueError("invalid course_id")
        return v


class WorkoutSubmit(Strict):
    workout_title: str = Field(min_length=1, max_length=160)
    video_file_id: str = Field(min_length=1, max_length=256)
    note: Optional[str] = Field(default="", max_length=1000)

    @field_validator("video_file_id")
    @classmethod
    def _file_id_shape(cls, v: str) -> str:
        if not _FILE_ID_RE.fullmatch(v):
            raise ValueError("invalid video_file_id")
        return v

    @field_validator("note")
    @classmethod
    def _note_clean(cls, v: Optional[str]) -> str:
        if v is None:
            return ""
        return "".join(ch for ch in v if ch.isprintable() or ch in "\n\t")


class WorkoutModerate(Strict):
    submission_id: int = Field(gt=0)
    approve: bool
    reason: Optional[str] = Field(default="", max_length=500)


class AssistParse(Strict):
    """Фраза для помощника.

    Схема намеренно маленькая: клиент присылает ТОЛЬКО текст. Что с ним
    сделать и куда записать, решает сервер — иначе приложение могло бы
    подсунуть боту любой «разбор».
    """

    text: str = Field(min_length=1, max_length=ai.MAX_TEXT)

    @field_validator("text")
    @classmethod
    def _text_clean(cls, v: str) -> str:
        # Оставляем только печатаемые символы: управляющие коды в текст
        # пользователя не попадают, а разборщик всё равно их не поймёт.
        cleaned = "".join(ch for ch in v if ch.isprintable() or ch in "\n\t")
        cleaned = cleaned.strip()
        if not cleaned:
            raise ValueError("empty text")
        return cleaned


# ---------------------------------------------------------------------------
# Аутентификация
# ---------------------------------------------------------------------------

async def current_identity(
    request: Request,
    x_telegram_init_data: Optional[str] = Header(default=None, alias="X-Telegram-Init-Data"),
    x_app_token: Optional[str] = Header(default=None, alias="X-App-Token"),
) -> tuple[int, str]:
    """Единая точка проверки подписи. Возвращает (telegram_id, username).

    Два способа доказать, кто ты:

    * `X-Telegram-Init-Data` — Mini App, подпись Telegram (основной путь);
    * `X-App-Token` — токен, выданный после входа по коду из бота. Он нужен
      APK: внутри Capacitor нет Telegram WebApp, поэтому initData взять
      неоткуда.

    Токен проверяем первым: в APK initData нет вообще. Если токен не
    подошёл (протух, отозван, БД моргнула) — не отвечаем сразу 401, а
    пробуем обычную подпись Telegram: Mini App мог параллельно прислать
    валидный initData, и из-за старого токена в хранилище он не должен
    терять доступ.
    """
    await security.enforce_rate_limit(
        AUTH_LIMITER, request, key=f"auth:{security.client_ip(request)}"
    )
    if x_app_token:
        try:
            identity = device_auth.authenticate_token(x_app_token)
        except Exception:
            # Сбой БД при проверке токена не должен блокировать и Mini App:
            # ниже initData проверяется независимо.
            logger.exception("не удалось проверить токен приложения")
            identity = None
        if identity is not None:
            return identity
    if not x_telegram_init_data:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized",
        )
    try:
        return security.extract_identity(x_telegram_init_data)
    except security.BotTokenMissing:
        # BOT_TOKEN не задан в этом сервисе -> подпись проверить невозможно.
        # Это ошибка НАСТРОЙКИ, а не пользователя: отдаём 503 с понятным
        # текстом, чтобы в логах и на клиенте было видно причину.
        logger.critical(
            "BOT_TOKEN не задан в сервисе API: подпись initData не проверяется. "
            "Добавьте BOT_TOKEN в переменные окружения ВЕБ-сервиса (не воркера)."
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Server is not configured: BOT_TOKEN missing",
        )


async def require_moderator(
    request: Request,
    identity: tuple[int, str] = Depends(current_identity),
) -> tuple[int, str]:
    tg_id, _ = identity
    if not MODERATOR_IDS or tg_id not in MODERATOR_IDS:
        # 403 без подробностей: не подтверждаем, существует ли модератор.
        logger.warning("moderation access denied for telegram_id=%s", tg_id)
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    return identity


async def require_active_access(
    request: Request,
    identity: tuple[int, str] = Depends(current_identity),
) -> tuple[int, str]:
    """Пускает только при активной подписке ИЛИ живой пробный период.

    ЭТО главный рубеж: экран блокировки во фронтенде — лишь удобство,
    его можно обойти через DevTools. Но без действующего доступа сервер
    отказывает в любой операции, дающей ценность: завершение курса,
    отправка тренировки, позиция в рейтинге.

    Отдаём 402 Payment Required — клиент по этому коду показывает
    экран оплаты.
    """
    tg_id, username = identity
    try:
        state = access.check_access(tg_id)
    except Exception:
        logger.exception("access check error")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Service unavailable"
        )

    if not state.allowed:
        logger.info("access denied for %s (reason=%s)", tg_id, state.reason)
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="Subscription required",
        )
    return identity


# ---------------------------------------------------------------------------
# Вход в приложение по коду из Telegram-бота (device link)
# ---------------------------------------------------------------------------
#
# Эти два эндпоинта публичные: человек ещё не аутентифицирован — он как раз
# получает креденшл. Пароля нет, поэтому защита здесь — только rate limit по
# IP (AUTH_LIMITER). Код одноразовый и живёт 10 минут, токен — случайные
# 256 бит; перебрать их при таком лимите нереально.

@app.post("/auth/device/start")
async def device_auth_start(request: Request):
    """Выдаёт код и deep-link на бота для входа в APK."""
    await security.enforce_rate_limit(
        AUTH_LIMITER, request, key=f"devstart:{security.client_ip(request)}"
    )
    try:
        bot_username = device_auth.bot_username()
    except device_auth.BotUsernameMissing:
        # Без имени бота ссылку не собрать. Это ошибка конфигурации, и в
        # логах она должна быть громкой — иначе «кнопка Войти не работает».
        logger.critical(
            "APP_BOT_USERNAME/BOT_USERNAME не заданы: вход по коду недоступен"
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Server is not configured: bot username missing",
        )

    try:
        code = device_auth.create_code()
    except Exception:
        logger.exception("не удалось выдать код входа")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Service unavailable",
        )

    return {
        "code": code,
        "deep_link": f"https://t.me/{bot_username}?start=app_{code}",
        "expires_in": device_auth.CODE_TTL_SECONDS,
    }


@app.get("/auth/device/poll")
async def device_auth_poll(request: Request, code: str = Query(default="", max_length=64)):
    """Состояние кода: pending / ok+token / expired / unknown.

    Отдельный GET, потому что приложение опрашивает его в цикле; тело
    ответа намеренно маленькое.
    """
    await security.enforce_rate_limit(
        AUTH_LIMITER, request, key=f"devpoll:{security.client_ip(request)}"
    )
    try:
        return device_auth.poll_code(code)
    except Exception:
        logger.exception("не удалось проверить код входа")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Service unavailable",
        )


# ---------------------------------------------------------------------------
# Доступ и подписка
# ---------------------------------------------------------------------------

@app.get("/access")
async def get_access_state(
    request: Request,
    identity: tuple[int, str] = Depends(current_identity),
):
    """Можно ли открыть приложение. Клиент решает, показывать ли блокировку.

    Дополнительно при первом входе фиксируется дата начала пробного периода.
    """
    tg_id, username = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")

    try:
        # Первый вход — запускаем отсчёт пробного периода (идемпотентно).
        # Обёрнуто в try: сбой записи не должен превращаться в 500,
        # иначе пользователь видит пустой экран вместо понятной причины.
        access.start_trial_if_needed(tg_id, username)
    except Exception:
        logger.exception("не удалось зафиксировать старт пробного периода")

    try:
        state = access.check_access(tg_id)
    except Exception:
        logger.exception("access state failed")
        return {
            "status": "success",
            "available": False,
            "allowed": False,
            "reason": "unavailable",
            "trial_days": access.TRIAL_DAYS,
        }

    payload = state.as_dict()
    payload["status"] = "success"
    payload["available"] = True
    payload["message"] = access.trial_expiry_text(state)
    return payload


# ---------------------------------------------------------------------------
# Прогресс пользователя
# ---------------------------------------------------------------------------

class StatePayload(Strict):
    """Состояние от клиента. Поля не перечисляем: их проверяет
    userstate.sanitize_state по белому списку.

    Исключение — extra="forbid" здесь НЕ подходит: состояние большое и
    меняется при развитии фронтенда. Вместо отказа лишние поля просто
    отбрасываются sanitize_state.
    """
    model_config = ConfigDict(extra="allow")

    state: dict = Field(default_factory=dict)


@app.get("/state")
async def get_user_state(
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Загружает сохранённый прогресс.

    Требует действующий доступ: без подписки и с истёкшим пробным
    периодом прогресс недоступен.
    """
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")

    try:
        saved = userstate.get_state(tg_id)
    except Exception:
        logger.exception("не удалось прочитать состояние")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Service unavailable"
        )

    if saved is None:
        return {"status": "success", "exists": False, "state": None, "updated_at": None}
    return {"status": "success", "exists": True, **saved}


@app.put("/state")
async def put_user_state(
    data: StatePayload,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Сохраняет прогресс. Клиент присылает только своё состояние."""
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    try:
        saved = userstate.save_state(tg_id, username, data.state)
    except ValueError:
        raise HTTPException(status_code=413, detail="State too large")
    except Exception:
        logger.exception("не удалось сохранить состояние")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Service unavailable"
        )

    return {"status": "success", **saved}


@app.delete("/state")
async def reset_user_state(
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Полный сброс прогресса на сервере."""
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    try:
        userstate.delete_state(tg_id)
    except Exception:
        logger.exception("не удалось сбросить состояние")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Service unavailable"
        )
    return {"status": "success", "reset": True}


# ---------------------------------------------------------------------------
# Помощник «скажи фразу — я запишу» (в приложении и в боте)
# ---------------------------------------------------------------------------
#
# Один и тот же разбор (ai.py) обслуживает и бота, и приложение: если бы
# правил было два набора, «голова болит» записывалось бы по-разному в
# зависимости от того, откуда сказано. Запись — отдельный шаг: сначала
# /assist/parse показывает, что понято, потом /assist/apply пишет.
#
# Почему сервер, а не локально в браузере: словари симптомов, еды и сумм
# весят больше, чем весь остальной код, и хочется, чтобы человек видел
# одинаковый результат с телефона и из бота.

#: Сколько записей помощник пишет за сутки — защита от случайного «полотна».
ASSIST_DAILY_LIMIT = 300

#: Ключ в состоянии, где лежит дата последнего разбора.
ASSIST_DAY_KEY = "assistDay"
ASSIST_COUNT_KEY = "assistCount"


def _assist_state(raw: Any) -> dict:
    return raw if isinstance(raw, dict) else {}


@app.post("/assist/parse")
async def assist_parse(
    data: AssistParse,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Разбирает фразу и возвращает, что понято. НИЧЕГО не сохраняет.

    Возвращает `items` — список строк «что я понял» — и `draft` — описание
    для повторной отправки в /assist/apply. `items` уже экранированы
    вызывающей стороной, поэтому здесь отдаём обычный текст.
    """
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")

    draft = ai.parse(data.text)
    if draft.empty:
        return {
            "status": "success",
            "ok": True,
            "understood": False,
            "items": [],
            "day": None,
            "hint": "Не нашёл, что записать. Скажи конкретнее: что болит, "
                    "сколько сделал, сколько потратил.",
        }

    lines = ai.describe(draft)[1:]  # первая строка — заголовок «Понял (за …)»
    return {
        "status": "success",
        "ok": True,
        "understood": True,
        "items": lines,
        "day": draft.day.isoformat(),
        "need_confirm": True,
    }


@app.post("/assist/apply")
async def assist_apply(
    data: AssistParse,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Разбирает фразу и СРАЗУ записывает её в прогресс пользователя.

    Вызывается только после того, как человек подтвердил разбор.
    Возвращает сохранённое состояние, чтобы приложение сразу перерисовалось
    без отдельного GET /state.
    """
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    draft = ai.parse(data.text)
    if draft.empty:
        return {
            "status": "success",
            "ok": True,
            "understood": False,
            "applied": {},
            "items": [],
        }

    try:
        saved = userstate.get_state(tg_id)
    except Exception:
        logger.exception("помощник: не удалось прочитать состояние")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Service unavailable"
        )

    state: dict = {}
    if saved and isinstance(saved.get("state"), dict):
        state = saved["state"]

    # Лимит записей в сутки: помощник не должен превращаться в способ
    # накрутить привычки. Считаем по дню пользователя (по дате разбора).
    today = draft.day.isoformat()
    try:
        used = int(state.get(ASSIST_COUNT_KEY) or 0)
    except (TypeError, ValueError):
        used = 0
    if state.get(ASSIST_DAY_KEY) != today:
        used = 0
    if used >= ASSIST_DAILY_LIMIT:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Assistant daily limit reached",
        )

    applied = ai.apply_draft(state, draft)
    state[ASSIST_DAY_KEY] = today
    state[ASSIST_COUNT_KEY] = used + 1

    try:
        result = userstate.save_state(tg_id, username, state)
    except ValueError:
        raise HTTPException(status_code=413, detail="State too large")
    except Exception:
        logger.exception("помощник: не удалось сохранить состояние")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Service unavailable"
        )

    lines = ai.describe(draft)[1:]
    return {
        "status": "success",
        "ok": True,
        "understood": True,
        "items": lines,
        "applied": applied,
        "state": result["state"],
        "updated_at": result["updated_at"],
    }


@app.get("/assist/examples")
async def assist_examples(
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Примеры фраз и справка — чтобы приложение не копировало их у себя."""
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")
    return {
        "status": "success",
        "ok": True,
        "examples": list(ai.HELP_EXAMPLES),
        "max_len": ai.MAX_TEXT,
        "daily_limit": ASSIST_DAILY_LIMIT,
    }


@app.get("/api/app/version")
@app.get("/app/version", include_in_schema=False)
def get_app_version():
    """Публичная информация о версии приложения (без авторизации).

    Никакого `initData`: клиент узнаёт актуальную/минимальную версию и
    ссылку на APK до входа. Если БД недоступна, отдаём env-дефолты, а не
    503: приложение должно уметь проверить обновление и в офлайне.
    """
    return app_version.build_payload(app_version.load_settings_safe())


# ---------------------------------------------------------------------------
# APK: публичная раздача и админская загрузка
# ---------------------------------------------------------------------------

APK_MEDIA_TYPE = "application/vnd.android.package-archive"
#: Тело загрузки ограничиваем 60 МБ: Telegram принимает документы до 50 МБ,
#: реальный APK весит 5–8 МБ. Лимит нужен, чтобы не читать в память гигабайты.
APK_UPLOAD_MAX_BYTES = 60 * 1024 * 1024


def _apk_content_disposition(filename: str) -> str:
    """Безопасный Content-Disposition: без кавычек/переводов строк в имени."""
    name = os.path.basename((filename or "").strip()) or "app-latest.apk"
    name = re.sub(r'[^A-Za-z0-9._-]', "_", name)
    if not name.lower().endswith(".apk"):
        name = "app-latest.apk"
    return f'attachment; filename="{name}"'


@app.get("/api/app/apk")
@app.get("/app/apk", include_in_schema=False)
def get_app_apk():
    """Публично отдаёт актуальный APK из БД (без авторизации).

    Ссылка не зависит от видимости репозитория фронтенда и не меняется от
    версии к версии. Если файл ещё ни разу не заливали — 404 с понятным
    ``detail``, чтобы клиент/бот могли показать ошибку, а не пустой ответ.
    """
    try:
        apk = apk_store.load_apk()
    except Exception:  # noqa: BLE001 — БД может быть недоступна
        logger.exception("APK: не удалось прочитать файл из БД")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="APK storage unavailable",
        )
    if not apk:
        raise HTTPException(status_code=404, detail="APK not uploaded yet")

    data = apk.get("data") or b""
    return Response(
        content=data,
        media_type=APK_MEDIA_TYPE,
        headers={
            "Content-Disposition": _apk_content_disposition(
                apk.get("filename") or "app-latest.apk"
            ),
            "Content-Length": str(len(data)),
        },
    )


@app.post("/api/admin/apk", include_in_schema=False)
async def upload_app_apk(
    request: Request,
    version: str = Query(default=""),
    x_apk_token: Optional[str] = Header(default=None, alias="X-Apk-Token"),
):
    """Принимает новый APK от CI и перезаписывает единственную строку в БД.

    Авторизация — статический токен из env ``APK_UPLOAD_TOKEN``: эндпоинт
    не в схеме и не использует Telegram initData, потому что его вызывает
    GitHub Actions, а не пользователь. Если токен не настроен на сервере,
    загрузка выключена (403), неверный токен — 401.

    Тело — сырые байты APK (``application/octet-stream``), версия — строгий
    semver в query-параметре.
    """
    expected = (os.getenv("APK_UPLOAD_TOKEN") or "").strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="APK upload disabled: APK_UPLOAD_TOKEN is not set",
        )
    provided = (x_apk_token or "").strip()
    if not provided or not hmac.compare_digest(
        provided.encode("utf-8"), expected.encode("utf-8")
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid X-Apk-Token",
        )

    if not app_version.SEMVER_RE.fullmatch(version or ""):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="version must be strict semver X.Y.Z",
        )

    declared = request.headers.get("content-length")
    if declared:
        try:
            if int(declared) > APK_UPLOAD_MAX_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail="APK too large",
                )
        except ValueError:
            # Битый Content-Length не повод падать: реальный размер
            # проверим по уже прочитанному телу.
            pass

    data = await request.body()
    if not data:
        raise HTTPException(status_code=400, detail="Empty APK body")
    if len(data) > APK_UPLOAD_MAX_BYTES:
        raise HTTPException(status_code=413, detail="APK too large")

    try:
        apk_store.save_apk(data, version, "app-latest.apk")
    except Exception:  # noqa: BLE001
        logger.exception("APK: не удалось сохранить файл в БД")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="APK storage unavailable",
        )

    logger.info("APK загружен: версия %s, %s байт", version, len(data))
    return {"ok": True, "version": version, "size": len(data)}


@app.get("/health")
def health():
    """Диагностика: видит ли сервер базу и какие настройки подхватил.

    Не раскрывает секретов (сама строка подключения не отдаётся), но
    показывает, что подключение работает. Нужен, чтобы быстро понять,
    почему «статус недоступен»: нет DATABASE_URL или ошибка доступа.
    """
    result = {
        "status": "ok",
        "bot_token_set": security.bot_token_configured(),
        "database_url_set": bool(database_url()),
        "database_connected": False,
        "database_error": None,
        "allowed_origins": ALLOWED_ORIGINS,
        # Какие методы разрешены браузеру. Без PUT/DELETE не сохраняется
        # прогресс и не работает сброс — поэтому показываем фактические.
        "cors_methods": CORS_ALLOWED_METHODS,
        "trial_days": access.TRIAL_DAYS,
        "version": app.version,
        # Render сам подставляет хэш задеплоенного коммита — по нему видно,
        # собрался ли последний пуш или на сервере всё ещё старый код.
        "commit": (os.getenv("RENDER_GIT_COMMIT") or "")[:7] or None,
        # Сколько раз реально взяли соединение из пула и сколько раз
        # пришлось открывать новое: видно, работает ли переиспользование.
        "db_pool": dict(subscriptions.POOL_STATS),
    }
    # Явно показываем, что именно сломано: без токена любой запрос с
    # подписью Telegram завершится ошибкой проверки.
    if not result["bot_token_set"]:
        result["status"] = "misconfigured"
        result["hint"] = "BOT_TOKEN не задан: добавь его в переменные веб-сервиса"
        logger.critical("health: BOT_TOKEN не задан в веб-сервисе API")
    if not database_url():
        return result

    try:
        with get_conn() as conn, conn.cursor() as cur:
            cur.execute("SELECT 1")
            cur.fetchone()
            # Проверяем наличие ключевых колонок
            cur.execute(
                "SELECT attname FROM pg_attribute "
                "WHERE attrelid = 'users'::regclass AND attnum > 0 AND NOT attisdropped"
            )
            cols = {r[0] for r in cur.fetchall()}
            result["database_connected"] = True
            result["has_trial_columns"] = {"trial_started_at", "first_seen_at"} <= cols
    except Exception as e:  # noqa: BLE001
        # Тип ошибки без текста строки подключения (там пароль)
        result["database_error"] = type(e).__name__
    return result


@app.get("/health/live")
def health_live():
    """Сверхлёгкая проверка живости: без БД и без внешних вызовов.

    Отдельно от `/health`, потому что `/health` — диагностика (ходит в БД,
    отдаёт настройки пула) и не должна использоваться как liveness-probe:
    при недоступной базе процесс всё ещё жив и обязан отвечать.
    """
    return {"status": "ok"}


@app.get("/health/warm")
def health_warm():
    """Проверка «прогретой» БД: SELECT 1 с таймаутом, всегда HTTP 200.

    Нужна мониторингу после деплоя: показывает, что пул реально отдаёт
    соединение, а не только что процесс запустился. При недоступной БД
    возвращает `db: false` (и тип ошибки без строки подключения), а не 500,
    чтобы внешний uptime-check не принимал «база лежит» за «сервис упал».
    """
    started = time.monotonic()
    db_ok = False
    error: Optional[str] = None
    if database_url():
        try:
            with get_conn() as conn, transaction(conn) as cur:
                # SET LOCAL действует только до конца транзакции: не оставляем
                # statement_timeout на переиспользуемом соединении пула.
                cur.execute("SET LOCAL statement_timeout = 3000")
                cur.execute("SELECT 1")
                cur.fetchone()
            db_ok = True
        except Exception as exc:  # noqa: BLE001 — health не должен падать
            error = type(exc).__name__
            logger.warning("health/warm: БД недоступна: %s", error)
    payload = {
        "status": "ok",
        "db": db_ok,
        "ms": int(round((time.monotonic() - started) * 1000)),
    }
    if error:
        payload["error"] = error
    return payload


@app.get("/api/sync/state")
def sync_state(identity: tuple[int, str] = Depends(current_identity)):
    """Компактное состояние для бейджей синхронизации (см. контракт).

    Контракт: все поля обязательны, ответ — 200 даже на пустой БД или у
    нового пользователя. Поэтому любая ошибка БД превращается в «нулевой»
    снимок с `db: false`, а не в 500: приложение должно рисовать интерфейс
    и без сервера.
    """
    tg_id, _ = identity
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = {
        "unread_messages": 0,
        "friend_requests": 0,
        "debate_active": False,
        "debate_id": None,
        "pair_updated_at": None,
        "server_time": now_iso,
        "warm": False,
        "db": False,
    }
    if not database_url():
        return payload
    try:
        with get_conn() as conn, transaction(conn) as cur:
            cur.execute(
                "SELECT COUNT(*) AS n FROM social_messages "
                "WHERE to_id = %s AND read_at IS NULL",
                (tg_id,),
            )
            payload["unread_messages"] = int((cur.fetchone() or {}).get("n") or 0)
            cur.execute(
                "SELECT COUNT(*) AS n FROM social_friends "
                "WHERE friend_id = %s AND status = 'pending'",
                (tg_id,),
            )
            payload["friend_requests"] = int((cur.fetchone() or {}).get("n") or 0)
            cur.execute(
                "SELECT id FROM arena_debates "
                "WHERE (host_id = %s OR guest_id = %s) "
                "AND status IN ('active', 'picking', 'verification') "
                "ORDER BY id DESC LIMIT 1",
                (tg_id, tg_id),
            )
            row = cur.fetchone()
            if row and row.get("id") is not None:
                payload["debate_active"] = True
                payload["debate_id"] = int(row["id"])
            cur.execute(
                "SELECT created_at FROM pairs "
                "WHERE user2_id IS NOT NULL AND (user1_id = %s OR user2_id = %s) "
                "ORDER BY created_at DESC LIMIT 1",
                (tg_id, tg_id),
            )
            pair_row = cur.fetchone()
            created = (pair_row or {}).get("created_at")
            if created is not None:
                payload["pair_updated_at"] = (
                    created.isoformat()
                    if hasattr(created, "isoformat")
                    else str(created)
                )
        payload["db"] = True
        payload["warm"] = True
    except Exception as exc:  # noqa: BLE001 — контракт требует 200
        logger.warning("sync/state: БД недоступна: %s", type(exc).__name__)
    return payload


@app.get("/subscription")
async def get_subscription_status(
    request: Request,
    identity: tuple[int, str] = Depends(current_identity),
):
    """Статус подписки текущего пользователя.

    Пользователь определяется ТОЛЬКО по подписи initData — чужой статус
    запросить нельзя. Если БД ещё не настроена, возвращаем бесплатный
    статус, а не 500: приложение должно работать и в офлайн-режиме.
    """
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")

    try:
        sub = subscriptions.get_subscription(tg_id)
    except subscriptions.StorageError:
        return {"status": "success", "active": False, "available": False}
    except Exception:
        logger.exception("subscription lookup failed")
        return {"status": "success", "active": False, "available": False}

    if not sub:
        return {"status": "success", "active": False, "available": True, "plan": None}

    return {
        "status": "success",
        "active": bool(sub["active"]),
        "available": True,
        "plan": sub["plan_id"],
        "expires_at": sub["expires_at"].isoformat() if sub["expires_at"] else None,
        "days_left": sub["days_left"],
        "lifetime": bool(sub.get("lifetime")),
    }


@app.get("/plans")
async def get_plans(request: Request):
    """Витрина тарифов. Публичная: цены и так видны в боте.

    Цены приходят ТОЛЬКО отсюда и из серверного каталога. Клиент не может
    прислать свою цену — при оплате сумма всё равно сверяется с заказом.
    Валюта — рубль, способ оплаты — СБП (QR-код в боте).
    """
    await security.enforce_rate_limit(READ_LIMITER, request)
    return {
        "status": "success",
        "currency": "RUB",
        "payment": "sbp",
        "plans": [
            {
                "plan_id": p.plan_id,
                "title": p.title,
                "months": p.months,
                "price_kop": p.price_kop,
                "price": payments.format_rub(p.price_kop),
                "base_kop": p.base_kop,
                "base": payments.format_rub(p.base_kop),
                "discount_percent": p.discount_percent,
                "per_month_kop": p.per_month_kop,
                "per_month": payments.format_rub(p.per_month_kop),
                "saved_kop": p.saved_kop,
                "badge": p.badge,
                "featured": p.featured,
                "lifetime": p.lifetime,
            }
            for p in payments.ordered_plans()
        ],
    }


# ---------------------------------------------------------------------------
# Оплата по СБП
#
# Схема: бот создаёт заказ и платёж в ЮKassa, затем показывает QR.
# Страницы ниже — «третья сторона» оплаты: QR на компьютере, возврат с
# оплаты (return_url), вебхук. Никакой авторизации тут нет и не должно
# быть: доступ определяется случайным token заказа, который невозможно
# угадать, а платёж подтверждается ТОЛЬКО повторным запросом к API
# ЮKassa (тело вебхука может быть подделано).
# ---------------------------------------------------------------------------


def _payment_unavailable(detail: str = "Payments unavailable") -> HTTPException:
    return HTTPException(status_code=503, detail=detail)


def _order_and_plan(token: str):
    """Синхронно (в пуле потоков) достаёт заказ и его тариф из БД."""
    order = subscriptions.get_sbp_order(token)
    if order is None:
        return None, None
    return order, payments.get_plan(order.get("plan_id", ""))


@app.get("/pay/sbp/qr.png")
async def sbp_qr_image(request: Request, token: str = Query(default="")):
    """PNG с QR-кодом для оплаты. Кодирует строку, которую отдала ЮKassa."""
    if not sbp.valid_token(token):
        raise HTTPException(status_code=404, detail="Not found")
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"qr:{token[:12]}")
    try:
        order = await asyncio.to_thread(subscriptions.get_sbp_order, token)
    except subscriptions.StorageError as exc:
        raise _payment_unavailable() from exc
    if not order or not order.get("qr_text"):
        raise HTTPException(status_code=404, detail="Not found")
    png = sbp.render_png(str(order["qr_text"]))
    if not png:
        raise HTTPException(status_code=404, detail="Not found")
    return Response(
        content=png,
        media_type="image/png",
        headers={"Cache-Control": "no-store, max-age=0"},
    )


@app.get("/pay/sbp/{token}", response_class=HTMLResponse)
async def sbp_page(request: Request, token: str):
    """Страница оплаты: сумма, QR, кнопка «Я оплатил» и состояние заказа."""
    if not sbp.valid_token(token):
        raise HTTPException(status_code=404, detail="Not found")
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"pay:{token[:12]}")
    try:
        order, plan = await asyncio.to_thread(_order_and_plan, token)
    except subscriptions.StorageError as exc:
        raise _payment_unavailable() from exc
    if not order:
        return HTMLResponse(
            "<!DOCTYPE html><meta charset='utf-8'>"
            "<p style='font-family:sans-serif;padding:24px'>"
            "Заказ не найден или ссылка устарела. Вернись в бота.</p>",
            status_code=404,
        )
    state = sbp.order_state(order.get("created_at"), order.get("status"))
    return HTMLResponse(
        sbp_web.page_html(token, order, plan, state),
        headers={"Cache-Control": "no-store, max-age=0"},
    )


@app.get("/pay/sbp/{token}/status")
async def sbp_status(request: Request, token: str):
    """Состояние заказа без обращения к ЮKassa (для автообновления страницы)."""
    if not sbp.valid_token(token):
        raise HTTPException(status_code=404, detail="Not found")
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"pay:{token[:12]}")
    try:
        order, plan = await asyncio.to_thread(_order_and_plan, token)
    except subscriptions.StorageError as exc:
        raise _payment_unavailable() from exc
    if not order:
        raise HTTPException(status_code=404, detail="Not found")
    state = sbp.order_state(order.get("created_at"), order.get("status"))
    return sbp_web.status_payload(token, order, plan, state)


@app.post("/pay/sbp/{token}/check")
async def sbp_check(request: Request, token: str):
    """Кнопка «Я оплатил» и возврат с оплаты: проверка через API ЮKassa."""
    if not sbp.valid_token(token):
        raise HTTPException(status_code=404, detail="Not found")
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"chk:{token[:12]}")
    try:
        result = await asyncio.to_thread(payment_flow.refresh_order, token)
    except sbp.SbpNotConfigured as exc:
        return JSONResponse(
            status_code=503,
            content={"status": "unavailable", "paid": False,
                     "message": payment_flow.describe_error(exc)},
        )
    except subscriptions.StorageError as exc:
        raise _payment_unavailable() from exc
    except Exception as exc:
        logger.exception("sbp check failed")
        return JSONResponse(
            status_code=502,
            content={"status": "error", "paid": False,
                     "message": payment_flow.describe_error(exc)},
        )

    state = str(result.get("status") or "")
    paid = state == "paid"
    messages = {
        "paid": "Оплата получена. Подписка активирована ✅",
        "already": "Этот платёж уже учтён ✅",
        "pending": "Платёж пока не поступил. Если ты только что оплатил, подожди 15–30 секунд.",
        "canceled": "Платёж отменён. Выбери тариф заново в боте.",
        "failed": "Платёж не прошёл. Попробуй ещё раз.",
        "expired": "Время оплаты истекло. Выбери тариф заново в боте.",
        "amount_mismatch": "Сумма не совпала с заказом. Напиши в поддержку.",
        "not_found": "Заказ не найден. Выбери тариф заново в боте.",
        "wrong_payment": "Этот платёж относится к другому заказу.",
    }
    order = result.get("order") or {}
    return {
        "status": "success",
        "state": state,
        "paid": paid,
        "message": messages.get(state, "Проверяю платёж. Попробуй ещё раз через минуту."),
        "amount_kop": int(order.get("amount_kop") or 0),
    }


@app.post("/pay/webhook/yookassa")
async def yookassa_webhook(
    request: Request,
    x_signature: Optional[str] = Header(default=None),
):
    """Уведомление ЮKassa об оплате.

    Телу вебхука не верим: даже если он «сказал», что платёж прошёл, мы
    перепроверяем статус через API (`payment_flow.refresh_order`). Если
    задан `SBP_WEBHOOK_SECRET`, дополнительно проверяем HMAC-подпись.
    """
    raw = await request.body()
    secret = sbp.webhook_secret()
    if secret and not sbp.verify_webhook(raw, x_signature, secret):
        logger.warning("yookassa webhook: bad signature")
        return JSONResponse({"status": "forbidden"}, status_code=403)

    data = sbp.parse_webhook(raw)
    if not data:
        # Не наше уведомление или мусор — 200, чтобы ЮKassa не слала вечно.
        return {"status": "ignored"}
    if not sbp.is_configured():
        logger.error("yookassa webhook: %s", sbp.config_hint())
        return JSONResponse({"status": "retry"}, status_code=503)

    try:
        result = await asyncio.to_thread(
            payment_flow.refresh_order, data["token"], data.get("payment_id") or None
        )
    except Exception:
        logger.exception("yookassa webhook: refresh failed token=%s", data.get("token"))
        return JSONResponse({"status": "retry"}, status_code=500)

    logger.info("yookassa webhook: token=%s -> %s", data.get("token"), result.get("status"))
    return {"status": "ok", "order": result.get("status")}


# ---------------------------------------------------------------------------
# Бизнес-логика
# ---------------------------------------------------------------------------

def award_xp(cur, telegram_id: int, username: str, pillar_name: str, xp_gained: int) -> None:
    """Начисляет XP и пересчитывает уровень в одной транзакции."""
    if pillar_name not in VALID_PILLARS:
        raise HTTPException(status_code=400, detail="Invalid pillar")
    if not isinstance(xp_gained, int) or isinstance(xp_gained, bool) or not (0 < xp_gained <= 500):
        logger.error("refusing out-of-range xp award: %r", xp_gained)
        raise HTTPException(status_code=500, detail="Invalid XP award")

    cur.execute(
        """
        INSERT INTO users (telegram_id, username)
        VALUES (%s, %s)
        ON CONFLICT (telegram_id) DO UPDATE SET username = EXCLUDED.username;
        """,
        (telegram_id, username),
    )
    cur.execute(
        """
        INSERT INTO user_pillars (telegram_id, pillar_name, level, xp)
        VALUES (%s, %s, 1, %s)
        ON CONFLICT (telegram_id, pillar_name)
        DO UPDATE SET xp = user_pillars.xp + EXCLUDED.xp
        RETURNING level, xp;
        """,
        (telegram_id, pillar_name, xp_gained),
    )
    row = cur.fetchone()
    new_lvl = (row["xp"] // 100) + 1
    if new_lvl > row["level"]:
        cur.execute(
            "UPDATE user_pillars SET level = %s WHERE telegram_id = %s AND pillar_name = %s;",
            (new_lvl, telegram_id, pillar_name),
        )
    cur.execute(
        "UPDATE users SET total_xp = total_xp + %s, last_active = CURRENT_DATE WHERE telegram_id = %s;",
        (xp_gained, telegram_id),
    )


# ---------------------------------------------------------------------------
# Маршруты
# ---------------------------------------------------------------------------

@app.get("/", include_in_schema=False)
def read_root():
    """Корень: приложение, если собрана статика; иначе JSON-статус."""
    if static_site.available():
        return static_site.index_file()
    return {"status": "ok", "system": "Synapse"}


@app.get("/healthz", include_in_schema=False)
def healthz():
    """Health-check для Render и мониторинга: всегда JSON."""
    return {"status": "ok", "system": "Synapse"}


@app.post("/courses/complete")
async def complete_course(
    data: CoursePass,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    with get_conn() as conn, transaction(conn) as cur:
        # Награда берётся из БД (courses), а не из запроса клиента.
        # Если курс неизвестен — отказ, XP не начисляется.
        cur.execute("SELECT xp_reward, pillar_name FROM courses WHERE course_id = %s;", (data.course_id,))
        course = cur.fetchone()
        if not course:
            raise HTTPException(status_code=404, detail="Unknown course")

        xp_awarded = int(course["xp_reward"])
        pillar = course["pillar_name"]
        if pillar not in VALID_PILLARS:
            raise HTTPException(status_code=500, detail="Corrupt course config")

        cur.execute(
            """
            INSERT INTO course_completions (telegram_id, course_id, skill_name, pillar_name, quiz_score, xp_awarded)
            VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (telegram_id, course_id) DO NOTHING
            RETURNING id;
            """,
            (tg_id, data.course_id, data.course_id, pillar, data.quiz_score, xp_awarded),
        )
        inserted = cur.fetchone()
        if inserted:
            award_xp(cur, tg_id, username, pillar, xp_awarded)

    return {"status": "success", "first_completion": bool(inserted), "xp_awarded": xp_awarded if inserted else 0}

# ---------------------------------------------------------------------------
# Модули курсов: проверка «объясни своими словами»
#
# Оценка считается тем же алгоритмом, что и на клиенте (explain.js): доля
# найденных понятий модуля. Сервер НЕ доверяет понятиям из запроса — они
# берутся из courses_explain.COURSE_KEYS/MODULE_KEYS, иначе клиент прислал
# бы одно «лишнее» слово и получил 100%. XP начисляется только за первый
# зачёт модуля и не больше модульного поощрения.
# ---------------------------------------------------------------------------

EXPLAIN_LIMIT = courses_explain.ExplainLimit()
EXPLAIN_DEDUP = courses_explain.ExplainDedup()


@app.get("/courses/explain/threshold")
async def explain_threshold(
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Порог прохождения модуля и границы текста — одни для клиента и сервера."""
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")
    return {
        "status": "success",
        "ok": True,
        "threshold": courses_explain.DEFAULT_THRESHOLD,
        "thresholds": dict(courses_explain.THRESHOLDS),
        "min_text": courses_explain.MIN_TEXT,
        "max_text": courses_explain.MAX_TEXT,
        "min_words": courses_explain.MIN_WORDS,
        "module_xp": courses_explain.MODULE_XP,
        "attempts_per_hour": courses_explain.EXPLAIN_PER_HOUR,
    }


@app.get("/courses/module/progress")
async def module_progress(
    request: Request,
    course_id: str = Query(..., min_length=1, max_length=64),
    modules: int = Query(default=1, ge=1, le=MAX_LIMIT),
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Прогресс по модулям курса: лучший процент и зачёт каждого модуля."""
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")

    # Повторная проверка модели: строка запроса приходит мимо pydantic
    # (в Query стоит только длина), а идентификатор курса обязан быть
    # безопасным. Ошибка валидации — 422, а не 500.
    try:
        params = course_explain_models.ModuleProgressQuery(
            course_id=course_id, modules=modules,
        )
    except ValidationError:
        raise HTTPException(status_code=422, detail="Invalid request parameters")
    total = course_explain_models.module_count(params.modules)
    threshold = courses_explain.DEFAULT_THRESHOLD

    with get_conn() as conn, transaction(conn) as cur:
        cur.execute(
            courses_explain.COURSE_MODULE_PROGRESS_SQL["select"],
            (tg_id, params.course_id),
        )
        rows = cur.fetchall() or []

    items = courses_explain.progress_modules(rows, total, threshold)
    passed = sum(1 for item in items if item["passed"])
    unlocked = courses_explain.next_unlocked(rows, total, threshold)
    return {
        "status": "success",
        "ok": True,
        "course_id": params.course_id,
        "threshold": threshold,
        "modules_total": total,
        "modules_passed": passed,
        "percent": courses_explain.percent(passed, total),
        # Первый непройденный модуль (1-based): на него откроется следующий.
        "unlocked_upto": unlocked,
        "next_module": unlocked,
        "completed": bool(total and passed >= total),
        "modules": items,
    }


def _course_pillar(row) -> str:
    """Столп XP для курса: pillar_name из courses, если он допустим."""
    candidate = None
    if isinstance(row, dict):
        candidate = row.get("pillar_name")
    elif row is not None:
        try:
            candidate = row[0]
        except (TypeError, IndexError):
            candidate = None
    if candidate in VALID_PILLARS:
        return candidate
    return VALID_PILLARS[0]


@app.post("/courses/module/explain")
async def check_explain(
    data: ExplainAnswer,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Проверка «объясни своими словами» и зачёт модуля при 60% и выше."""
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    dedup_key = "{0}|{1}|{2}|{3}".format(
        tg_id, data.course_id, data.module_no,
        courses_explain.attempt_hash(data.course_id, data.module_no, data.text),
    )
    cached = EXPLAIN_DEDUP.get(dedup_key)
    if cached is not None:
        # Двойной клик: отдаём прошлый результат, второй XP не начисляем.
        return cached

    if not EXPLAIN_LIMIT.take(str(tg_id)):
        raise HTTPException(status_code=429, detail="Explain attempt limit reached")

    threshold = courses_explain.DEFAULT_THRESHOLD
    total = course_explain_models.module_count(data.modules)
    keys = courses_explain.keys_for(data.course_id, data.module_no, data.module_title)
    # По продукту зачёт — за сам факт пересказа своими словами, без
    # проверки совпадения с ключевыми понятиями. Пустой/бессмысленный
    # ввод (меньше двух символов или без букв/цифр) не засчитываем.
    import re as _re
    _raw = "" if data.text is None else str(data.text)
    _clean = _raw.strip()
    _meaningful = len(_clean) >= 2 and bool(_re.search(r"[0-9A-Za-zА-Яа-яЁё]", _clean))
    result = courses_explain.evaluate(data.text, keys, threshold)
    if _meaningful:
        result["pct"] = 100
        result["passed"] = True
        result["verdict"] = "Зачтено"
        result["hint"] = ""
    else:
        result["pct"] = 0
        result["passed"] = False
        result["verdict"] = "Мало"
        result["hint"] = "Напиши ответ своими словами — хотя бы пару слов."
    passed = bool(_meaningful)

    # Модуль за пределами курса — ошибка запроса, а не повод писать прогресс.
    if data.module_no > total:
        raise HTTPException(status_code=404, detail="Module not found")

    with get_conn() as conn, transaction(conn) as cur:
        # 3 запроса на транзакцию: Neon рвёт соединение на четвёртом.
        cur.execute("SELECT pillar_name FROM courses WHERE course_id = %s;", (data.course_id,))
        course = cur.fetchone()

        cur.execute(
            courses_explain.COURSE_MODULE_PROGRESS_SQL["select"],
            (tg_id, data.course_id),
        )
        rows = cur.fetchall() or []

        cur.execute(
            courses_explain.COURSE_MODULE_PROGRESS_SQL["upsert"],
            (tg_id, data.course_id, data.module_no, int(result["pct"]),
             "NOW()" if passed else None),
        )

    best_pct = int(result["pct"])
    previously_passed = False
    for row in rows:
        if courses_explain._row_get(row, "module_no", 0) != data.module_no:
            continue
        best_pct = max(best_pct, int(courses_explain._row_get(row, "best_pct", 1) or 0))
        if int(courses_explain._row_get(row, "best_pct", 1) or 0) >= threshold:
            previously_passed = True
        if courses_explain._row_get(row, "passed_at", 2):
            previously_passed = True

    xp_awarded = 0
    if passed and not previously_passed:
        with get_conn() as conn, transaction(conn) as cur:
            award_xp(cur, tg_id, username, _course_pillar(course), courses_explain.MODULE_XP)
        xp_awarded = courses_explain.MODULE_XP

    merged = []
    for row in rows:
        number = courses_explain._row_get(row, "module_no", 0)
        merged.append({
            "module_no": number,
            "best_pct": courses_explain._row_get(row, "best_pct", 1) or 0,
            "passed_at": courses_explain._row_get(row, "passed_at", 2),
        })
    for item in merged:
        if item["module_no"] == data.module_no:
            item["best_pct"] = max(int(item["best_pct"] or 0), int(result["pct"]))
            if passed and not item["passed_at"]:
                item["passed_at"] = True
    if not any(item["module_no"] == data.module_no for item in merged):
        merged.append({"module_no": data.module_no, "best_pct": int(result["pct"]),
                       "passed_at": True if passed else None})

    payload = {
        "status": "success",
        "ok": True,
        "course_id": data.course_id,
        "module_no": data.module_no,
        "pct": int(result["pct"]),
        "passed": passed,
        "best_pct": best_pct,
        "first_pass": bool(passed and not previously_passed),
        "xp_awarded": xp_awarded,
        "awarded": xp_awarded,
        "threshold": threshold,
        "found": list(result["found"]),
        "missing": list(result["missing"]),
        "verdict": result["verdict"],
        "hint": result["hint"],
        "keys_used": len(keys),
        "modules_total": total,
        # Следующий открытый модуль (1-based): клиент открывает сразу его.
        "next_unlocked": courses_explain.next_unlocked(merged, total, threshold),
        "next_module": courses_explain.next_unlocked(merged, total, threshold),
    }
    EXPLAIN_DEDUP.put(dedup_key, payload)
    return payload


# Фиксированное вознаграждение за подтверждённую тренировку.
WORKOUT_XP_REWARD = 90


@app.post("/workouts/submit")
async def submit_workout(
    data: WorkoutSubmit,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    with get_conn() as conn, transaction(conn) as cur:
        cur.execute(
            """
            INSERT INTO users (telegram_id, username) VALUES (%s, %s)
            ON CONFLICT (telegram_id) DO UPDATE SET username = EXCLUDED.username;
            """,
            (tg_id, username),
        )
        # xp_reward больше НЕ задаётся клиентом: фиксированное вознаграждение
        # для ручной модерации. Иначе можно было указать 300 за любое видео.
        cur.execute(
            """
            INSERT INTO workout_submissions (telegram_id, workout_title, video_file_id, xp_reward, note, status)
            VALUES (%s, %s, %s, %s, %s, 'pending')
            RETURNING id, telegram_id, workout_title, status, created_at;
            """,
            (tg_id, data.workout_title, data.video_file_id, WORKOUT_XP_REWARD, data.note),
        )
        row = cur.fetchone()

    return {"status": "success", "submission": row}


@app.post("/workouts/moderate")
async def moderate_workout(
    data: WorkoutModerate,
    request: Request,
    identity: tuple[int, str] = Depends(require_moderator),
):
    moderator_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"m:{moderator_id}")

    with get_conn() as conn, transaction(conn) as cur:
        # FOR UPDATE блокирует строку: два модератора не начислят XP дважды.
        cur.execute(
            "SELECT id, telegram_id, status, xp_reward FROM workout_submissions WHERE id = %s FOR UPDATE;",
            (data.submission_id,),
        )
        sub = cur.fetchone()
        if not sub or sub["status"] != "pending":
            raise HTTPException(status_code=404, detail="Pending submission not found")

        new_status = "approved" if data.approve else "rejected"
        cur.execute(
            """
            UPDATE workout_submissions
            SET status = %s, moderator_reason = %s, reviewed_at = NOW()
            WHERE id = %s;
            """,
            (new_status, data.reason, data.submission_id),
        )
        if data.approve:
            award_xp(cur, sub["telegram_id"], "ОПЕРАТОР", "body", int(sub["xp_reward"]))

    return {"status": "success", "moderation": new_status}


@app.get("/leaderboard")
async def get_leaderboard(
    request: Request,
    pillar: str = "total",
    limit: int = 20,
):
    await security.enforce_rate_limit(READ_LIMITER, request)
    # Валидация входа — ДО обращения к БД: мусорный запрос не должен
    # занимать соединение, а должен получать честный 400.
    if not isinstance(limit, int) or not (0 < limit <= MAX_LIMIT):
        raise HTTPException(status_code=400, detail="Invalid limit")
    if pillar != "total" and pillar not in VALID_PILLARS:
        raise HTTPException(status_code=400, detail="Invalid pillar")

    with get_conn() as conn, transaction(conn) as cur:
        if pillar == "total":
            cur.execute(
                "SELECT telegram_id, username, total_xp AS score FROM users ORDER BY total_xp DESC LIMIT %s;",
                (limit,),
            )
        elif pillar in VALID_PILLARS:
            cur.execute(
                """
                SELECT u.telegram_id, u.username, up.xp AS score, up.level
                FROM user_pillars up JOIN users u ON u.telegram_id = up.telegram_id
                WHERE up.pillar_name = %s ORDER BY up.xp DESC LIMIT %s;
                """,
                (pillar, limit),
            )
        rows = cur.fetchall()

    return {"status": "success", "leaderboard": rows}


# ===========================================================================
# АРЕНА «ПОЛИГОН» (§9 в DESIGN_ARENA.md)
# ===========================================================================
#
# Общие правила для ВСЕХ маршрутов ниже:
#   * доступ — только через require_active_access (402 без подписки);
#   * личность — ТОЛЬКО из подписанной initData: тело запроса не сообщает,
#     кто он (старая дыра проекта: telegram_id приходил от клиента);
#   * тело — pydantic Strict (extra="forbid"): лишнее поле отвергается
#     схемой, а не молча проглатывается;
#   * rate limit — общий limiter проекта, своих лимитеров арены НЕ заводим
#     (§5 п.10): два независимых счётчика обходили бы друг друга;
#   * ошибки — коды из §9: 400 / 402 / 403 / 404 / 409 / 429.
#
# Логика живёт в arena.py (чистый модуль без FastAPI). Здесь только
# HTTP-обвязка: проверки, транзакция, награды. Тесты маршрутов подменяют
# arena.* функции, поэтому в БД они не ходят.
#
# Награды начисляются через award_xp — ту же функцию, что курсы и тренировки
# (§7: одна система наград, не вторая). Флаг xp_awarded у матча делает
# начисление идемпотентным: повторный запрос итог не удвоит.

#: Код ошибки правила арены -> HTTP-статус. Источник — спецификация §9.
ARENA_ERROR_STATUS = {
    400: status.HTTP_400_BAD_REQUEST,
    403: status.HTTP_403_FORBIDDEN,
    404: status.HTTP_404_NOT_FOUND,
    409: status.HTTP_409_CONFLICT,
    429: status.HTTP_429_TOO_MANY_REQUESTS,
    500: status.HTTP_500_INTERNAL_SERVER_ERROR,
    503: status.HTTP_503_SERVICE_UNAVAILABLE,
}


def arena_error(exc: "arena.ArenaError") -> HTTPException:
    """Ошибка правил арены -> HTTPException с кодом из спецификации.

    Текст не содержит пользовательских данных: детали (какое слово не
    понравилось фильтру) остаются в логе. Иначе ответ API стал бы
    словарём запрещённых слов.
    """
    return HTTPException(
        status_code=ARENA_ERROR_STATUS.get(int(exc.status), 400),
        detail=exc.detail,
    )


@contextmanager
def arena_transaction() -> Iterator["RealDictCursor"]:
    """Транзакция арены: читать-проверить-записать атомарно.

    Обёртка нужна, чтобы маршруты не повторяли `get_conn() + transaction()`
    по четыре раза и чтобы точка отказа БД была одна.
    """
    with get_conn() as conn, transaction(conn) as cur:
        yield cur


def arena_rank(rating: int) -> str:
    """Ранг по рейтингу: клиент показывает его крупной цифрой."""
    if rating >= 1800:
        return "ЛЕГЕНДА"
    if rating >= 1600:
        return "ЭЛИТА"
    if rating >= 1400:
        return "ВЕТЕРАН"
    if rating >= 1200:
        return "ОПЕРАТОР"
    return "НОВОБРАНЕЦ"


def arena_winrate(wins: int, losses: int, draws: int) -> float:
    """Винрейт 0..100 с одним знаком. Нет матчей — 0.0, а не деление на ноль."""
    total = int(wins) + int(losses) + int(draws)
    if total <= 0:
        return 0.0
    return round(int(wins) * 100.0 / total, 1)


def arena_now_ms() -> int:
    """Unix-время в миллисекундах: клиент выравнивает по нему смещение часов."""
    return int(time.time() * 1000)


def arena_empty_queue() -> dict:
    """Очередь по векторам. Все пять ключей есть ВСЕГДА: {p: 0}.

    Отсутствие ключа ломало бы рендер клиента; пустой — нормальное состояние.
    """
    return {pillar: 0 for pillar in VALID_PILLARS}


#: Открытые вызовы на спор. Отдельная константа, а не строка внутри
#: маршрута: check_arena_schema.py сверяет её колонки со schema.sql так же,
#: как SQL-константы arena.py.
ARENA_SQL_OPEN_SPARS = """
SELECT id, host_id, host_name, pillar, topic_id, topic_text,
       created_at, host_deadline
  FROM arena_matches
 WHERE kind = 'spar' AND status = 'pending' AND guest_id IS NULL
 ORDER BY created_at DESC
 LIMIT 30
"""


# ---------------------------------------------------------------------------
# Схемы запросов.
#
# extra="forbid" (через Strict) — принципиально: попытка прислать
# telegram_id, winner_id или xp_awarded отвергается схемой (422), а не
# молча игнорируется. Это ловит клиентов, которые ещё не переехали на
# «сервер решает сам».
# ---------------------------------------------------------------------------

class ArenaQueueBody(Strict):
    """Встать в очередь на блиц. Клиент выбирает ТОЛЬКО вектор."""

    pillar: str = Field(min_length=2, max_length=32)


class ArenaCancelBody(Strict):
    """Выйти из очереди. Чья это заявка — определяет сервер."""

    match_id: int = Field(gt=0)


class ArenaAnswerBody(Strict):
    """Ответ на вопрос раунда.

    Здесь НЕТ ни telegram_id, ни правильного ответа, ни времени: сервер
    берёт их сам. Клиент присылает только номер вопроса и выбор.
    """

    q_index: int = Field(ge=0, le=63)
    choice_index: int = Field(ge=0, le=3)


class ArenaSparOpen(Strict):
    """Создать вызов: тема (id из банка ИЛИ свой текст) + тезис."""

    pillar: str = Field(min_length=2, max_length=32)
    topic_id: Optional[str] = Field(default=None, max_length=32)
    topic: Optional[str] = Field(default=None, max_length=120)
    thesis: str = Field(min_length=1, max_length=1000)
    hours: int = Field(default=24, ge=1, le=24)


class ArenaSparAccept(Strict):
    counter_thesis: str = Field(min_length=1, max_length=1000)


class ArenaSparMessage(Strict):
    body: str = Field(min_length=1, max_length=600)


class ArenaSparSubmit(Strict):
    """Сдача спора. Тело ПУСТОЕ намеренно: сдающий определяется подписью,
    а поля «победитель» в запросе быть не может (§5 п.2). Лишнее — 422.
    """


class ArenaSparVote(Strict):
    side: str = Field(pattern="^(host|guest)$")


class ArenaReportBody(Strict):
    match_id: int = Field(gt=0)
    reason: str = Field(default="", max_length=300)


class ArenaModerateBody(Strict):
    match_id: int = Field(gt=0)
    void: bool
    reason: str = Field(default="", max_length=300)


# --- Дебаты V2 -------------------------------------------------------------
# Тело не содержит ни telegram_id, ни role, ни outcome: сторону и исход
# определяет сервер по подписи и сохранённым оценкам.


class ArenaDebateQueueBody(Strict):
    """Встать в очередь: поиск со своей темой или общий — без выбора темы.

    mode="topic" (по умолчанию — старые клиенты) требует category и topic;
    mode="general" их не требует: собеседника ищем без темы и категории.
    """

    mode: Literal["topic", "general"] = "topic"
    category: Optional[str] = Field(default=None, max_length=32)
    topic: Optional[str] = Field(default=None, max_length=120)


class ArenaDebateCancelBody(Strict):
    debate_id: int = Field(gt=0)


class ArenaDebateMessageBody(Strict):
    body: str = Field(min_length=1, max_length=600)


class ArenaDebatePickBody(Strict):
    """Субъективный итог: я победил / соперник / ничья."""

    pick: str = Field(pattern="^(me|opponent|draw)$")


class ArenaDebateVoteBody(Strict):
    """Голос в «Проверке»: за какую сторону дуэли."""

    side: str = Field(pattern="^(host|guest)$")


def arena_debates_empty() -> dict:
    """Пустое состояние дебатов: клиент рисует «нет данных», а не 500."""
    return {
        "status": "success",
        "ok": True,
        "available": False,
        "active": [],
        "waiting": None,
        "verification": [],
        "history": [],
        "stats": {"rating": int(arena.START_RATING), "wins": 0,
                  "losses": 0, "draws": 0},
        "categories": [
            {"id": pillar, "label": arena.DEBATE_CATEGORY_RU[pillar]}
            for pillar in arena.DEBATE_CATEGORY_ORDER
        ],
        "votes_needed": arena.DEBATE_VOTES_REQUIRED,
        "server_ms": arena_now_ms(),
    }


# ---------------------------------------------------------------------------
# Маршруты.
# ---------------------------------------------------------------------------

@app.get("/arena")
async def get_arena_state(
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Состояние арены: рейтинг, статистика, очередь, матчи, темы, топ.

    Все поля контракта клиента присутствуют ВСЕГДА, даже если значение
    пустое: `[]` и `{}` — нормальный ответ, отсутствие ключа — нет.
    `status` — единый стиль проекта ("success"); `ok` дублирует его булевым
    флагом, чтобы клиенту не приходилось сравнивать строки.

    Если таблиц арены в БД ещё нет (миграция не применена), маршрут отдаёт
    стартовое состояние с `available: false`, а НЕ 500: клиент не должен
    видеть белый экран из-за невыполненного ALTER TABLE.
    """
    tg_id, username = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")

    # Банк тем не зависит от БД — клиент получит его даже без базы.
    topics = [
        {"id": topic["id"], "text": topic["text"], "pillar": topic["pillar"]}
        for topic in arena.SPAR_TOPICS
    ]
    payload = {
        "status": "success",
        "ok": True,
        "available": True,
        "rating": int(arena.START_RATING),
        "rank": arena_rank(arena.START_RATING),
        "matches_played": 0,
        "wins": 0,
        "losses": 0,
        "draws": 0,
        "winrate": 0.0,
        "season_place": None,
        "active_matches": [],
        "queue": arena_empty_queue(),
        "topics": topics,
        "top": [],
        # Число людей в очереди по всем векторам и ближайший по времени
        # ожидающий — по этому клиент отличает «я один в очереди» от
        # «кто-то ещё ищет».
        # queue_total — сколько ЛЮДЕЙ ждут по всем векторам.
        "queue_total": 0,
        # САМО-БОЙ: без этого поля клиент не знал, что match_id из
        # POST /arena/blitz/queue — это его же заявка, и открывал её как
        # матч против себя. Контракт СТАБИЛЕН: ключ есть всегда, внутри
        # None, когда заявки нет. queue_mine — плоское зеркало mine для
        # старых клиентов (normQueueMine уже его разбирает).
        "queue_mine": None,
        "server_ms": arena_now_ms(),
    }

    try:
        with arena_transaction() as cur:
            stats = arena.get_rating(cur, tg_id)
            queue = arena.queue_depth(cur)
            # Моя заявка в очереди (id, с какого момента жду) — именно она
            # позволяет клиенту отличить «я ищу соперника» от «я нашёл сам
            # себя». queue_snapshot() уже собирает depth + mine + TTL.
            queue_mine = arena.queue_snapshot(cur, tg_id).get("mine")
            active = arena.active_matches(cur, tg_id)
            top = arena.leaderboard(cur, season=1, limit=5)
            season_place = _arena_season_place(cur, tg_id)
    except HTTPException:
        raise
    except Exception:   # noqa: BLE001
        # Таблица арены отсутствует или БД недоступна. Отдаём стартовое
        # состояние и честно помечаем, что прогресс недоступен — выдуманный
        # рейтинг не подставляем.
        logger.exception("arena state read failed")
        payload["available"] = False
        return payload

    rating = int(stats["rating"])
    wins, losses, draws = int(stats["wins"]), int(stats["losses"]), int(stats["draws"])
    payload.update({
        "rating": rating,
        "rank": arena_rank(rating),
        "wins": wins,
        "losses": losses,
        "draws": draws,
        "matches_played": wins + losses + draws,
        "winrate": arena_winrate(wins, losses, draws),
        # Место в сезоне. Рейтинг клиент НИКОГДА не пишет: он приходит
        # только отсюда, с сервера.
        "season_place": season_place,
        "queue": {pillar: int(queue.get(pillar, 0)) for pillar in VALID_PILLARS},
        "queue_total": sum(int(queue.get(pillar, 0)) for pillar in VALID_PILLARS),
        # Моя заявка (или None). Телеграм-id здесь НЕ отдаётся: только id
        # заявки, вектор и сколько уже жду — §5 п.11 про чужих людей.
        "queue_mine": (
            {
                "match_id": int(queue_mine["match_id"]),
                "pillar": queue_mine.get("pillar"),
                "since_ms": queue_mine.get("since_ms"),
                "waited_ms": int(queue_mine.get("waited_ms") or 0),
            }
            if queue_mine else None
        ),
        "active_matches": active,
        "top": [{"name": row["name"], "rating": int(row["rating"]),
                 "wins": int(row["wins"])} for row in top],
    })
    return payload


def _arena_season_place(cur, telegram_id: int) -> Optional[int]:
    """Место пользователя в сезоне (1-based) или None, если его нет в топе.

    Читаем полный сезонный лидерборд (лимит 100): честнее, чем «угадать»
    место по рейтингу — при равных рейтингах порядок решают победы.
    Сравнение по `telegram_id`, а не по имени: имена могут совпадать.
    """
    rows = arena.leaderboard(cur, season=1, limit=100)
    for row in rows:
        if str(row.get("telegram_id")) == str(telegram_id):
            return int(row["place"])
    return None


@app.post("/arena/blitz/queue")
async def arena_blitz_queue(
    data: ArenaQueueBody,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Встать в очередь (или мгновенно найти соперника).

    Порядок проверок важен — сначала отказ, потом запись:
      1. валидный вектор (400);
      2. часовая квота матчей по БД (429, §5 п.7);
      3. снять соперника из очереди, иначе — оставить свою заявку.
    """
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    pillar = data.pillar
    with arena_transaction() as cur:
        try:
            arena.ensure_valid_pillar(pillar)
            arena.quota_guard(arena.count_matches_last_hour(cur, tg_id))
            opponent = arena.find_opponent(cur, tg_id, username, pillar)
            if opponent is not None:
                return {
                    "status": "success",
                    "ok": True,
                    "matched": True,
                    "match_id": int(opponent["id"]),
                    "pillar": pillar,
                    "opponent": arena.clean_name(opponent.get("host_name")),
                    "server_ms": arena_now_ms(),
                }
            queued = arena.enqueue_blitz(cur, tg_id, username, pillar)
        except arena.ArenaError as exc:
            raise arena_error(exc) from exc

    return {
        "status": "success",
        "ok": True,
        "matched": False,
        "match_id": int(queued["match_id"]),
        "pillar": pillar,
        "existing": bool(queued.get("existing")),
        "server_ms": arena_now_ms(),
    }


@app.post("/arena/blitz/cancel")
async def arena_blitz_cancel(
    data: ArenaCancelBody,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Выйти из очереди. Чужую заявку отменить нельзя — 404."""
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    with arena_transaction() as cur:
        try:
            cancelled = arena.cancel_queue(cur, tg_id, data.match_id)
        except arena.ArenaError as exc:
            raise arena_error(exc) from exc
    if not cancelled:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND,
                            detail="Queue entry not found")
    return {"status": "success", "ok": True, "cancelled": True,
            "match_id": data.match_id}


@app.get("/arena/spars")
async def arena_open_spars(
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Открытые вызовы на спор: кто бросил, тема, вектор, дедлайн.

    Отдаём только имя и тему — ни telegram_id, ни username (§5 п.11).
    Свой вызов помечается `mine`, чтобы клиент показал его без «ПРИНЯТЬ».
    """
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")

    spars: list = []
    try:
        with arena_transaction() as cur:
            cur.execute(ARENA_SQL_OPEN_SPARS)
            for row in cur.fetchall():
                spars.append({
                    "id": int(row["id"]),
                    "host": arena.clean_name(row["host_name"]),
                    "pillar": row["pillar"],
                    "topic": row["topic_text"],
                    "topic_id": row["topic_id"],
                    "created_at": arena.iso(row["created_at"]),
                    "deadline": arena.iso(row["host_deadline"]),
                    "mine": int(row["host_id"]) == int(tg_id),
                })
    except Exception:   # noqa: BLE001 — без БД отдаём пустой список, а не 500
        logger.exception("arena open spars failed")
        spars = []
    return {"status": "success", "ok": True, "spars": spars,
            "server_ms": arena_now_ms()}


@app.get("/arena/match/{match_id}")
async def arena_get_match(
    match_id: int,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Состояние матча: текущий раунд, счёт, вопрос — и таймаут-сторож.

    Этот же GET и есть сторож (§5): каждое чтение «добивает» просроченные
    события. Поэтому матч не залипает в active, даже если оба игрока
    закрыли приложение.

    Пока матч не finished, в ответе НЕТ ни `correct_index`, ни `why`:
    правильный ответ не покидает сервер до финала (§5 п.1).
    """
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")

    if not isinstance(match_id, int) or match_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid match id")

    with arena_transaction() as cur:
        try:
            match = arena.reconcile(cur, match_id)
        except arena.ArenaError as exc:
            raise arena_error(exc) from exc
        if not match:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND,
                                detail="Match not found")
        try:
            role = arena.require_participant(match, tg_id)
        except arena.ArenaError as exc:
            # §9: матч, к которому нет отношения, — 404. Подтверждать
            # существование чужого матча незачем.
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND,
                                detail="Match not found") from exc

        kind = str(match.get("kind"))
        answers = arena.get_answers(cur, match_id) if kind == "blitz" else []
        messages: list = []
        judgement = None
        if kind == "spar":
            messages = arena.get_messages(cur, match_id)
            judgement = arena.get_judgement(cur, match_id)

    view = arena.public_match_view(match, role, answers,
                                   judgement=judgement, messages=messages)
    view.update({"status": "success", "ok": True, "server_ms": arena_now_ms()})
    if kind == "spar":
        # Разбор отдаётся словами для ЭТОЙ стороны: «вы / соперник»,
        # а не host / guest — человек не должен гадать, где он.
        view["judgement"] = arena.serialize_judgement(judgement, role)
    return view


@app.post("/arena/match/{match_id}/answer")
async def arena_submit_answer(
    match_id: int,
    data: ArenaAnswerBody,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Ответ на вопрос раунда.

    Клиент НЕ узнаёт, верен ли ответ: сервер пишет факт верности в БД и
    отдаёт только «принято / не засчитано». Иначе можно было бы перебирать
    варианты, пока не придёт «верно» (§5 п.1).
    """
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    with arena_transaction() as cur:
        try:
            result = arena.submit_answer(cur, match_id, tg_id, data.q_index,
                                         data.choice_index)
        except arena.ArenaError as exc:
            raise arena_error(exc) from exc

    return {
        "status": "success",
        "ok": True,
        "match_id": match_id,
        "q_index": int(result["q_index"]),
        # Правильного ответа здесь НЕТ: только факт приёма.
        "accepted": result["status"] == "accepted",
        "server_ms": arena_now_ms(),
    }


@app.post("/arena/spar/open")
async def arena_spar_open(
    data: ArenaSparOpen,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Создать вызов на спор.

    Число открытых вызовов ограничено (SPAR_MAX_OPEN), проверка — по БД:
    без неё один человек заваливает ленту вызовов.
    """
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    if not data.topic_id and not (data.topic or "").strip():
        raise HTTPException(status_code=400, detail="Topic is required")

    with arena_transaction() as cur:
        try:
            arena.ensure_valid_pillar(data.pillar)
            arena.spar_quota_guard(arena.count_open_spars(cur, tg_id))
            created = arena.start_spar(
                cur, tg_id, username, data.pillar,
                topic=data.topic, topic_id=data.topic_id,
                thesis=data.thesis, hours=data.hours,
            )
        except arena.ArenaError as exc:
            raise arena_error(exc) from exc

    return {
        "status": "success",
        "ok": True,
        "match_id": int(created["match_id"]),
        "pillar": created["pillar"],
        "topic": created.get("topic"),
        "topic_id": created.get("topic_id"),
        "hours": int(created["hours"]),
        "server_ms": arena_now_ms(),
    }


@app.post("/arena/spar/{match_id}/accept")
async def arena_spar_accept(
    match_id: int,
    data: ArenaSparAccept,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Принять вызов и написать контр-тезис. Принять свой — 400 (§5 п.6)."""
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    with arena_transaction() as cur:
        try:
            accepted = arena.accept_spar(cur, match_id, tg_id, username,
                                         data.counter_thesis)
        except arena.ArenaError as exc:
            raise arena_error(exc) from exc
    return {"status": "success", "ok": True,
            "match_id": int(accepted["match_id"]), "state": accepted["status"]}


@app.post("/arena/spar/{match_id}/message")
async def arena_spar_message(
    match_id: int,
    data: ArenaSparMessage,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Раунд аргументов: ≤600 символов, не чаще 1 за 60 секунд (§5 п.8)."""
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    with arena_transaction() as cur:
        try:
            posted = arena.post_message(cur, match_id, tg_id, data.body)
        except arena.ArenaError as exc:
            raise arena_error(exc) from exc
    return {"status": "success", "ok": True, **posted}


@app.post("/arena/spar/{match_id}/submit")
async def arena_spar_submit(
    match_id: int,
    request: Request,
    data: Optional[ArenaSparSubmit] = None,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Сдать спор на суд.

    Сдающий определяется подписью; тело с «победителем» отвергается схемой
    (422) — исход считает только сервер (§5 п.2).

    Тело необязательно (клиент может отправить пустой POST), но ЕСЛИ оно
    пришло, любое поле в нём — ошибка: Strict.extra="forbid". Без этого
    запрос с `{"winner": "host"}` молча игнорировался бы, и клиент могли бы
    заставить думать, что он влияет на исход.
    """
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    with arena_transaction() as cur:
        try:
            judged = arena.submit_spar(cur, match_id, tg_id)
        except arena.ArenaError as exc:
            raise arena_error(exc) from exc
        match = arena.get_match(cur, match_id) or {}
        judgement = judged["judgement"]

    role = "host" if int(match.get("host_id") or 0) == int(tg_id) else "guest"
    if judged["outcome"] == "draw":
        winner = "draw"
    elif judged["outcome"] == role:
        winner = "me"
    else:
        winner = "opponent"
    return {
        "status": "success",
        "ok": True,
        "match_id": match_id,
        "winner": winner,
        "rating_delta": int(judged["host_delta"] if role == "host"
                            else judged["guest_delta"]),
        "judgement": arena.serialize_judgement(judgement, role),
    }


@app.post("/arena/spar/{match_id}/vote")
async def arena_spar_vote(
    match_id: int,
    data: ArenaSparVote,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Голос зрителя. Спорщики не голосуют (403), исход голос не меняет."""
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    with arena_transaction() as cur:
        try:
            voted = arena.cast_vote(cur, match_id, tg_id, data.side)
        except arena.ArenaError as exc:
            raise arena_error(exc) from exc
        # Награда автору аргумента — через единую систему XP (§7).
        award_xp(cur, int(voted["author_id"]), "ОПЕРАТОР", "connections", arena.XP_VOTE)

    return {"status": "success", "ok": True, "match_id": match_id,
            "side": voted["voted_side"], "xp_awarded": arena.XP_VOTE}


@app.get("/arena/leaderboard")
async def arena_leaderboard(
    request: Request,
    season: int = 1,
    pillar: Optional[str] = None,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Сезонный лидерборд. Своя строка помечается `is_me` по telegram_id."""
    tg_id, username = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")

    if pillar in ("", "total"):
        pillar = None
    try:
        with arena_transaction() as cur:
            rows = arena.leaderboard(cur, season=season, limit=50, pillar=pillar)
    except arena.ArenaError as exc:
        raise arena_error(exc) from exc
    except Exception:   # noqa: BLE001 — лидерборд без БД: пустой список
        logger.exception("arena leaderboard failed")
        rows = []

    # Своя строка: имя может совпасть у разных людей, поэтому отмечаем
    # только ПЕРВОЕ совпадение.
    my_tg = str(tg_id)
    marked_self = False
    out = []
    for row in rows:
        is_me = (not marked_self) and str(row.get("telegram_id")) == my_tg
        marked_self = marked_self or is_me
        out.append({
            "place": int(row["place"]),
            "name": row["name"],
            "rating": int(row["rating"]),
            "wins": int(row["wins"]),
            "is_me": is_me,
        })
    return {"status": "success", "ok": True, "rows": out,
            "count": len(out),
            "server_ms": arena_now_ms()}


@app.post("/arena/report")
async def arena_report(
    data: ArenaReportBody,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Жалоба на матч. Повторная от того же человека — 409.

    Матч с 3+ жалобами от РАЗНЫХ людей помечается flagged и виден
    модератору. Наказание по жалобам автоматически не назначается (§6):
    иначе жалобы стали бы способом травить.
    """
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    with arena_transaction() as cur:
        try:
            result = arena.report(cur, data.match_id, tg_id, data.reason)
        except arena.ArenaError as exc:
            raise arena_error(exc) from exc
    return {"status": "success", "ok": True, **result}


@app.post("/arena/moderate")
async def arena_moderate(
    data: ArenaModerateBody,
    request: Request,
    identity: tuple[int, str] = Depends(require_moderator),
):
    """Аннулировать матч (только MODERATOR_IDS).

    Модератор определяется тем же env-списком, что и модерация тренировок.
    Пустой список = модерация недоступна никому (fail-closed), а не «всем».
    """
    moderator_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"m:{moderator_id}")

    with arena_transaction() as cur:
        try:
            result = arena.moderate_void(cur, moderator_id, data.match_id,
                                         data.void, data.reason)
        except arena.ArenaError as exc:
            raise arena_error(exc) from exc
    return {"status": "success", "ok": True, **result}


# ---------------------------------------------------------------------------
# Дебаты V2: тема -> категория -> поиск -> переписка -> итог -> проверка.
#
# Правила те же, что у арены: доступ через require_active_access, личность
# только из подписи, тело Strict, общий rate limit. Наружу не уходят
# telegram_id и скрытая до матча тема соперника.
# ---------------------------------------------------------------------------


@app.get("/arena/debates")
async def arena_debates_state(
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Состояние дебатов: ожидание, активные, «Проверка», история.

    Ключи присутствуют всегда. Если слой ещё не создан или БД недоступна,
    отдаём `available: false` с пустыми списками — клиент не должен падать.
    """
    tg_id, username = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")
    try:
        with arena_transaction() as cur:
            data = arena.debate_overview(cur, tg_id, username)
    except arena.ArenaError as exc:
        raise arena_error(exc) from exc
    except Exception:   # noqa: BLE001 — нет схемы/БД: пустое состояние
        logger.exception("arena debates read failed")
        return arena_debates_empty()

    stats = data.get("stats") or {}
    payload = dict(data)
    payload.update({
        "status": "success",
        "ok": True,
        "available": True,
        "rank": arena_rank(int(stats.get("rating") or arena.START_RATING)),
        "winrate": arena_winrate(
            int(stats.get("wins") or 0),
            int(stats.get("losses") or 0),
            int(stats.get("draws") or 0),
        ),
        "matches_played": sum(
            int(stats.get(key) or 0) for key in ("wins", "losses", "draws")
        ),
        "server_ms": arena_now_ms(),
    })
    return payload


@app.get("/arena/debates/{debate_id}")
async def arena_debate_detail(
    debate_id: int,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Один дебат: переписка, оценки, голоса. Права проверяет arena.py."""
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")
    try:
        with arena_transaction() as cur:
            view = arena.debate_view(cur, debate_id, tg_id)
    except arena.ArenaError as exc:
        raise arena_error(exc) from exc
    return {"status": "success", "ok": True, "debate": view,
            "server_ms": arena_now_ms()}


@app.post("/arena/debates/queue")
async def arena_debate_queue(
    data: ArenaDebateQueueBody,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Встать в очередь. При мгновенном совпадении возвращает `matched`."""
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    try:
        with arena_transaction() as cur:
            result = arena.debate_queue(
                cur, tg_id, username, data.category, data.topic, mode=data.mode)
    except arena.ArenaError as exc:
        raise arena_error(exc) from exc
    debate = result.get("debate") or {}
    return {"status": "success", "ok": True, **result,
            "category": debate.get("category", data.category),
            "mode": data.mode, "server_ms": arena_now_ms()}


@app.post("/arena/debates/cancel")
async def arena_debate_cancel(
    data: ArenaDebateCancelBody,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Снять ожидающую заявку (до матча)."""
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    try:
        with arena_transaction() as cur:
            result = arena.debate_cancel(cur, tg_id, data.debate_id)
    except arena.ArenaError as exc:
        raise arena_error(exc) from exc
    return {"status": "success", "ok": True, **result,
            "server_ms": arena_now_ms()}


@app.post("/arena/debates/{debate_id}/message")
async def arena_debate_message(
    debate_id: int,
    data: ArenaDebateMessageBody,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Сообщение во время дебатов. Пишут только участники и только в active."""
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    try:
        with arena_transaction() as cur:
            result = arena.debate_post_message(cur, debate_id, tg_id, data.body)
    except arena.ArenaError as exc:
        raise arena_error(exc) from exc
    return {"status": "success", "ok": True, "debate_id": debate_id, **result,
            "server_ms": arena_now_ms()}


@app.post("/arena/debates/{debate_id}/pick")
async def arena_debate_pick(
    debate_id: int,
    data: ArenaDebatePickBody,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Свой итог дебатов. Сервер сводит оценки: согласие/«Проверка»."""
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    try:
        with arena_transaction() as cur:
            view = arena.debate_pick(cur, debate_id, tg_id, data.pick)
    except arena.ArenaError as exc:
        raise arena_error(exc) from exc
    return {"status": "success", "ok": True, "debate": view,
            "server_ms": arena_now_ms()}


@app.post("/arena/debates/{debate_id}/vote")
async def arena_debate_vote(
    debate_id: int,
    data: ArenaDebateVoteBody,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Голос постороннего в «Проверке»; четвёртый голос закрывает дуэль."""
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    try:
        with arena_transaction() as cur:
            view = arena.debate_cast_vote(cur, debate_id, tg_id, data.side)
    except arena.ArenaError as exc:
        raise arena_error(exc) from exc
    return {"status": "success", "ok": True, "debate": view,
            "server_ms": arena_now_ms()}


# ===========================================================================
# ЭКСПОРТ ИСТОРИИ В PDF + СВОДКА ОТЧЁТОВ
# ---------------------------------------------------------------------------
# Ниже — ТОЛЬКО новые маршруты. Ничего выше не меняется.
#
# POST /export/pdf — берёт состояние (то же, что клиент шлёт в PUT /state),
# собирает PDF в памяти (никогда не пишет на диск сервера) и отдаёт файлом.
# Доступ — как у любого другого маршрута с прогрессом: require_active_access
# (без активной подписки — 402) и WRITE_LIMITER (это же создание файла).
#
# Почему импорты внутри маршрутов, а не в шапке файла: экспорт — функция
# вспомогательная. Если рядом с сервером лежит старая версия export_pdf.py
# или reports_core.py, приложение всё равно поднимется и просто честно
# ответит 503 на сам экспорт, а не откажется стартовать целиком.
# ===========================================================================

import json as json          # noqa: E402  (новый код после маршрутов)

from datetime import datetime as datetime  # noqa: E402

from fastapi.concurrency import run_in_threadpool as run_in_threadpool  # noqa: E402

from fastapi.responses import Response as PdfResponse  # noqa: E402

PDF_STATE_MAX_BYTES = 2 * 1024 * 1024      # потолок тела запроса: 2 МБ
PDF_STATE_MAX_DEPTH = 8                    # потолок вложенности json
_exports_inflight = {"n": 0}
_EXPORTS_INFLIGHT_MAX = 4                  # сколько PDF собирается одновременно


class ExportPdfPayload(Strict):
    """Тело POST /export/pdf: {"state": {...}}."""

    state: dict = Field(default_factory=dict)


def _pdf_check_size(raw: Any) -> None:
    """Проверить объём состояния до генерации. Возвращает None, бросает HTTPException."""
    if not isinstance(raw, dict):
        raise HTTPException(status_code=422, detail="Invalid request body")
    try:
        size = len(json.dumps(raw, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail="Invalid request body")
    if size > PDF_STATE_MAX_BYTES:
        raise HTTPException(status_code=413, detail="State too large")


def _pdf_check_depth(value: Any, depth: int = 0) -> None:
    """Защита от «матрёшки» из вложенных объектов (генератор рекурсивный)."""
    if depth > PDF_STATE_MAX_DEPTH:
        raise HTTPException(status_code=422, detail="State too deep")
    if isinstance(value, dict):
        for k, v in value.items():
            _pdf_check_depth(v, depth + 1)
    elif isinstance(value, list):
        for item in value:
            _pdf_check_depth(item, depth + 1)


@app.post("/export/pdf")
async def export_pdf_route(
    payload: ExportPdfPayload,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Скачать всю историю в PDF.

    Тело — состояние клиента (как в PUT /state). Сервер ничего не хранит:
    PDF собирается в памяти на каждый запрос. Текст отчёта — на русском:
    генератор (см. export_pdf.py) собирает его через reportlab и встраивает
    TTF-шрифты DejaVu Sans с кириллицей из assets/fonts.
    """
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")

    body = payload.state if isinstance(payload.state, dict) else {}
    _pdf_check_size(body)
    _pdf_check_depth(body)

    if _exports_inflight["n"] >= _EXPORTS_INFLIGHT_MAX:
        raise HTTPException(status_code=429, detail="Too many exports, try later")

    try:
        import export_pdf  # импорт внутри — см. комментарий выше
    except Exception:
        logger.exception("модуль export_pdf недоступен")
        raise HTTPException(status_code=503, detail="Export unavailable")

    _exports_inflight["n"] += 1
    try:
        # Генерация синхронная и быстрая, но большие состояния — в пул потоков,
        # чтобы не держать event loop при разборе чужих данных.
        data = await run_in_threadpool(export_pdf.generate_pdf, body, datetime.utcnow())
    except Exception:
        logger.exception("не удалось собрать PDF")
        raise HTTPException(status_code=500, detail="PDF build failed")
    finally:
        _exports_inflight["n"] -= 1

    if not isinstance(data, (bytes, bytearray)) or not bytes(data).startswith(b"%PDF"):
        logger.error("export_pdf вернул не PDF: %r", type(data))
        raise HTTPException(status_code=500, detail="PDF build failed")

    filename = export_pdf.pdf_filename(datetime.utcnow())
    logger.info("экспорт PDF: пользователь %s, %d байт", tg_id, len(data))
    return PdfResponse(
        content=bytes(data),
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'attachment; filename="%s"' % filename,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.get("/export/info")
async def export_info(
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Есть ли экспорт на сервере и какого объёма он ждёт состояние.

    Клиент спрашивает это, чтобы показать понятную ошибку заранее, а не
    после неудачного скачивания.
    """
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")
    try:
        import export_pdf
        available = True
        filename = export_pdf.pdf_filename(datetime.utcnow())
    except Exception:
        available = False
        filename = "synapse-history.pdf"
    return {
        "status": "success",
        "available": available,
        "route": "/export/pdf",
        "max_bytes": PDF_STATE_MAX_BYTES,
        "filename": filename,
        "note": "PDF собирается на русском языке с встроенными шрифтами DejaVu Sans (кириллица, графики)",
    }


@app.post("/reports/summary")
async def reports_summary(
    payload: ExportPdfPayload,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Серверная сводка по периодам ДЕНЬ / МЕСЯЦ / ГОД.

    Нужна, чтобы PDF и экран считали показатели одинаково. Сам экран отчётов
    считает на клиенте; этот маршрут — тот же расчёт на сервере, полезен для
    проверок и для будущих напоминаний в боте. Ничего не пишет в БД.
    """
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")

    body = payload.state if isinstance(payload.state, dict) else {}
    _pdf_check_size(body)
    _pdf_check_depth(body)

    try:
        import reports_core
    except Exception:
        logger.exception("модуль reports_core недоступен")
        raise HTTPException(status_code=503, detail="Reports unavailable")

    try:
        summary = reports_core.summary_all(body, datetime.utcnow())
    except Exception:
        logger.exception("не удалось посчитать сводку")
        raise HTTPException(status_code=500, detail="Report build failed")
    return {"status": "success", "ok": True, "summary": summary}


# ---------------------------------------------------------------------------
# «Книги» и «Граф мыслей»
# ---------------------------------------------------------------------------
#
# Контракт: docs/reading-graph-spec.md. Вся работа с БД — в reading.py,
# здесь только HTTP-слой: pydantic-валидация, авторизация, rate limit и
# маппинг «ошибка хранилища -> 503». camelCase-поля принимаются через
# alias, наружу reading.py уже отдаёт готовые к JSON dict-ы.

class ReadingStrict(Strict):
    """Строгие модели новых разделов.

    `populate_by_name` позволяет тестам и внутреннему коду создавать
    модели по snake_case, а клиенту — присылать camelCase из контракта.
    """

    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, populate_by_name=True
    )


_CATEGORY = Literal[
    "Психология", "Бизнес", "Дисциплина",
    "Философия", "Художественная", "Другое",
]
_BOOK_STATUS = Literal["reading", "planned", "done", "dropped"]


class PageTiming(ReadingStrict):
    """Один визит на страницу в скрытых таймерах читалки."""

    page: int = Field(ge=1, le=10000)
    seconds: int = Field(ge=0, le=86400)


class BookCreate(ReadingStrict):
    title: str = Field(min_length=1, max_length=200)
    author: str = Field(default="", max_length=200)
    cover_url: str = Field(default="", max_length=1000, alias="coverUrl")
    category: _CATEGORY = "Другое"
    status: _BOOK_STATUS = "planned"
    total_pages: int = Field(default=0, ge=0, le=10000, alias="totalPages")
    current_page: int = Field(default=0, ge=0, le=10000, alias="currentPage")
    rating: Optional[int] = Field(default=None, ge=1, le=5)
    started_at: Optional[date] = Field(default=None, alias="startedAt")
    finished_at: Optional[date] = Field(default=None, alias="finishedAt")
    format: str = Field(default="", max_length=8)
    page_count: int = Field(default=0, ge=0, le=10000, alias="pageCount")
    page_timings: List[PageTiming] = Field(
        default_factory=list, alias="pageTimings", max_length=2000
    )
    file_size: int = Field(default=0, ge=0, le=10**10, alias="fileSize")
    cover_seed: str = Field(default="", max_length=32, alias="coverSeed")


class BookUpdate(ReadingStrict):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    author: Optional[str] = Field(default=None, max_length=200)
    cover_url: Optional[str] = Field(default=None, max_length=1000, alias="coverUrl")
    category: Optional[_CATEGORY] = None
    status: Optional[_BOOK_STATUS] = None
    total_pages: Optional[int] = Field(default=None, ge=0, le=10000, alias="totalPages")
    current_page: Optional[int] = Field(default=None, ge=0, le=10000, alias="currentPage")
    rating: Optional[int] = Field(default=None, ge=1, le=5)
    started_at: Optional[date] = Field(default=None, alias="startedAt")
    finished_at: Optional[date] = Field(default=None, alias="finishedAt")
    format: Optional[str] = Field(default=None, max_length=8)
    page_count: Optional[int] = Field(default=None, ge=0, le=10000, alias="pageCount")
    page_timings: Optional[List[PageTiming]] = Field(
        default=None, alias="pageTimings", max_length=2000
    )
    file_size: Optional[int] = Field(
        default=None, ge=0, le=10**10, alias="fileSize"
    )
    cover_seed: Optional[str] = Field(default=None, max_length=32, alias="coverSeed")


class ImportPayload(ReadingStrict):
    """POST /books/import: метаданные файла; сам файл — в IndexedDB."""

    title: str = Field(min_length=1, max_length=200)
    author: str = Field(default="", max_length=200)
    format: Literal["pdf", "txt", "epub", "fb2"]
    page_count: int = Field(ge=1, le=10000, alias="pageCount")
    file_size: int = Field(default=0, ge=0, le=10**10, alias="fileSize")
    cover_seed: str = Field(default="", max_length=32, alias="coverSeed")
    category: _CATEGORY = "Другое"
    status: _BOOK_STATUS = "reading"
    cover_url: str = Field(default="", max_length=1000, alias="coverUrl")
    current_page: int = Field(default=0, ge=0, le=10000, alias="currentPage")
    total_pages: int = Field(default=0, ge=0, le=10000, alias="totalPages")


class ProgressPayload(ReadingStrict):
    page: int = Field(ge=0, le=10000)
    minutes: int = Field(default=0, ge=0, le=10000)
    log: bool = True
    page_timings: List[PageTiming] = Field(
        default_factory=list, alias="pageTimings", max_length=2000
    )


class TimingsPayload(ReadingStrict):
    page_timings: List[PageTiming] = Field(
        alias="pageTimings", min_length=1, max_length=2000
    )


class SessionPayload(ReadingStrict):
    book_id: int = Field(gt=0, alias="bookId")
    page_end: int = Field(ge=0, le=10000, alias="pageEnd")
    minutes: int = Field(default=0, ge=0, le=10000)
    pages: int = Field(default=0, ge=0, le=10000)
    started_at: Optional[str] = Field(default=None, max_length=40, alias="startedAt")


class NoteCreate(ReadingStrict):
    page: Optional[int] = Field(default=None, ge=0, le=10000)
    text: str = Field(min_length=1, max_length=4000)


class GoalPayload(ReadingStrict):
    year: int = Field(ge=2000, le=2100)
    target_books: int = Field(ge=0, le=10000, alias="targetBooks")


class GraphNoteCreate(ReadingStrict):
    uid: str = Field(min_length=1, max_length=64)
    title: str = Field(default="", max_length=200)
    body: str = Field(default="", max_length=4000)
    tags: List[str] = Field(default_factory=list, max_length=10)

    @field_validator("tags")
    @classmethod
    def _tags_clean(cls, values: List[str]) -> List[str]:
        out: List[str] = []
        for tag in values:
            cleaned = tag.strip()
            if not cleaned:
                continue
            if len(cleaned) > 30:
                raise ValueError("each tag must be at most 30 characters")
            if cleaned not in out:
                out.append(cleaned)
        return out


class GraphNoteUpdate(ReadingStrict):
    title: Optional[str] = Field(default=None, max_length=200)
    body: Optional[str] = Field(default=None, max_length=4000)
    tags: Optional[List[str]] = Field(default=None, max_length=10)

    @field_validator("tags")
    @classmethod
    def _tags_clean(cls, values: Optional[List[str]]) -> Optional[List[str]]:
        if values is None:
            return None
        out: List[str] = []
        for tag in values:
            cleaned = tag.strip()
            if not cleaned:
                continue
            if len(cleaned) > 30:
                raise ValueError("each tag must be at most 30 characters")
            if cleaned not in out:
                out.append(cleaned)
        return out


def _reading_call(fn, *args, **kwargs):
    """Вызывает SQL-хелпер и переводит ошибки в HTTP-коды.

    ValueError — неверное значение, которое не поймала pydantic-модель
    (например, currentPage > totalPages у существующей книги).
    """
    try:
        return fn(*args, **kwargs)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except HTTPException:
        raise
    except Exception:
        logger.exception("reading storage error")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Service unavailable",
        )


@app.get("/books")
async def books_list(
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")
    data = _reading_call(reading.list_books, tg_id)
    return {"status": "success", "books": data["books"], "goal": data["goal"]}


@app.get("/books/stats")
async def books_stats(
    request: Request,
    days: int = Query(default=30, ge=1, le=366),
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")
    data = _reading_call(reading.stats, tg_id, days)
    return {"status": "success", "stats": data}


@app.get("/books/goal")
async def books_get_goal(
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")
    goal = _reading_call(reading.get_goal, tg_id)
    return {"status": "success", "goal": goal}


@app.put("/books/goal")
async def books_set_goal(
    data: GoalPayload,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    goal = _reading_call(
        reading.set_goal, tg_id, username, data.year, data.target_books
    )
    return {"status": "success", "goal": goal}


@app.post("/books")
async def books_create(
    data: BookCreate,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    book = _reading_call(
        reading.create_book, tg_id, username, data.model_dump(by_alias=False)
    )
    return {"status": "success", "book": book}


@app.post("/books/import")
async def books_import(
    data: ImportPayload,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Импорт файла: сохраняем только метаданные (blob остаётся на клиенте)."""
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    book = _reading_call(
        reading.import_book, tg_id, username, data.model_dump(by_alias=False)
    )
    return {"status": "success", "book": book}


@app.delete("/books/notes/{note_id}")
async def books_delete_note(
    note_id: int,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    deleted = _reading_call(reading.delete_note, tg_id, note_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Note not found")
    return {"status": "success", "deleted": True}


@app.put("/books/{book_id}")
async def books_update(
    book_id: int,
    data: BookUpdate,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    book = _reading_call(
        reading.update_book,
        tg_id,
        book_id,
        data.model_dump(exclude_unset=True, by_alias=False),
    )
    if book is None:
        raise HTTPException(status_code=404, detail="Book not found")
    return {"status": "success", "book": book}


@app.delete("/books/{book_id}")
async def books_delete(
    book_id: int,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    deleted = _reading_call(reading.delete_book, tg_id, book_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Book not found")
    return {"status": "success", "deleted": True}


@app.post("/books/{book_id}/progress")
async def books_progress(
    book_id: int,
    data: ProgressPayload,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    result = _reading_call(
        reading.set_progress,
        tg_id,
        username,
        book_id,
        data.page,
        minutes=data.minutes,
        log=data.log,
        page_timings=[t.model_dump() for t in data.page_timings],
    )
    if result is None:
        raise HTTPException(status_code=404, detail="Book not found")
    payload = {"status": "success", "book": result["book"]}
    if result["log"] is not None:
        payload["log"] = result["log"]
    return payload


@app.put("/books/{book_id}/timings")
async def books_timings(
    book_id: int,
    data: TimingsPayload,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    """Доливка скрытых таймеров без изменения current_page."""
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    book = _reading_call(
        reading.set_timings,
        tg_id,
        book_id,
        [t.model_dump() for t in data.page_timings],
    )
    if book is None:
        raise HTTPException(status_code=404, detail="Book not found")
    return {"status": "success", "book": book}


@app.get("/books/{book_id}/notes")
async def books_list_notes(
    book_id: int,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")
    notes = _reading_call(reading.list_notes, tg_id, book_id)
    if notes is None:
        raise HTTPException(status_code=404, detail="Book not found")
    return {"status": "success", "notes": notes}


@app.post("/books/{book_id}/notes")
async def books_add_note(
    book_id: int,
    data: NoteCreate,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    note = _reading_call(
        reading.add_note, tg_id, username, book_id, data.text, data.page
    )
    if note is None:
        raise HTTPException(status_code=404, detail="Book not found")
    return {"status": "success", "note": note}


@app.post("/reading/sessions")
async def reading_add_session(
    data: SessionPayload,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    result = _reading_call(
        reading.add_session,
        tg_id,
        username,
        data.book_id,
        data.page_end,
        data.minutes,
        data.pages,
        data.started_at,
    )
    if result is None:
        raise HTTPException(status_code=404, detail="Book not found")
    return {"status": "success", "log": result["log"], "book": result["book"]}


@app.get("/graph/notes")
async def graph_list(
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, _ = identity
    await security.enforce_rate_limit(READ_LIMITER, request, key=f"r:{tg_id}")
    notes = _reading_call(reading.list_graph_notes, tg_id)
    return {"status": "success", "notes": notes}


@app.post("/graph/notes")
async def graph_create(
    data: GraphNoteCreate,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, username = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    note = _reading_call(
        reading.upsert_graph_note,
        tg_id,
        username,
        data.uid,
        data.title,
        data.body,
        data.tags,
    )
    return {"status": "success", "note": note}


@app.put("/graph/notes/{uid}")
async def graph_update(
    uid: str,
    data: GraphNoteUpdate,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    note = _reading_call(
        reading.update_graph_note,
        tg_id,
        uid,
        data.model_dump(exclude_unset=True, by_alias=False),
    )
    if note is None:
        raise HTTPException(status_code=404, detail="Note not found")
    return {"status": "success", "note": note}


@app.delete("/graph/notes/{uid}")
async def graph_delete(
    uid: str,
    request: Request,
    identity: tuple[int, str] = Depends(require_active_access),
):
    tg_id, _ = identity
    await security.enforce_rate_limit(WRITE_LIMITER, request, key=f"w:{tg_id}")
    deleted = _reading_call(reading.delete_graph_note, tg_id, uid)
    if not deleted:
        raise HTTPException(status_code=404, detail="Note not found")
    return {"status": "success", "deleted": True}


# ---------------------------------------------------------------------------
# Статика: Synapse PWA прямо с бэкенда (см. static_site.py)
# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# Внутреннее подтверждение кода входа: бот -> API
# ---------------------------------------------------------------------------
#
# Зачем: на Render бот и API — разные сервисы. У API соединение с базой
# здоровое (через него создаются коды и опрашивается состояние), а у сервиса
# бота оно может отваливаться — тогда подтверждение «висит» и человек видит
# «код устарел». Поэтому основную работу делает API: бот лишь передаёт
# доверенный telegram_id из update и внутренний токен.
#
# Эндпоинт не публичный: без X-Internal-Token (INTERNAL_TOKEN) — 403. Если
# INTERNAL_TOKEN не задан, доступ закрыт (fail-closed), и бот работает по
# старой схеме — прямой записью в БД.

def _internal_bridge_ok(header_value) -> bool:
    """True, если заголовок равен INTERNAL_TOKEN или BOT_TOKEN (fail-closed)."""
    if relationships._internal_token_ok(header_value):
        return True
    expected = (os.getenv("BOT_TOKEN") or "").strip()
    provided = (header_value or "").strip()
    if not expected or not provided:
        return False
    return hmac.compare_digest(expected, provided)


@app.post("/auth/device/confirm")
async def device_auth_confirm(
    request: Request,
    x_internal_token: str = Header(default=None, alias="X-Internal-Token"),
):
    """Помечает код подтверждённым от имени telegram_id из апдейта бота."""
    # Секрет моста: INTERNAL_TOKEN, а если он не задан — BOT_TOKEN. Второй
    # вариант нужен, когда у воркера нет INTERNAL_TOKEN: иначе вход из APK
    # упирается в 403 и бот молча уходит на медленную прямую запись в базу.
    if not _internal_bridge_ok(x_internal_token):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    # Тело разбираем вручную: тело-в-виде-pydantic-модели здесь избыточно и
    # уже один раз привело к ложному 422 на валидном JSON.
    try:
        payload = await request.json()
    except Exception:
        raise HTTPException(status_code=422, detail="Invalid request body")
    if not isinstance(payload, dict):
        raise HTTPException(status_code=422, detail="Invalid request body")

    raw_code = str(payload.get("code") or "")
    try:
        telegram_id = int(payload.get("telegram_id"))
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail="telegram_id must be a positive integer")
    if telegram_id <= 0:
        raise HTTPException(status_code=422, detail="telegram_id must be a positive integer")

    first_name = str(payload.get("first_name") or payload.get("name") or "").strip()[:64]

    try:
        confirmed = await asyncio.to_thread(
            device_auth.confirm_code, raw_code, telegram_id, first_name
        )
    except Exception:
        logger.exception("не удалось подтвердить код входа через API")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Service unavailable",
        )
    return {"confirmed": bool(confirmed)}


if static_site.mount(app):
    logger.info("статика Synapse: раздаём %s", static_site.WEB_DIR)
