"""AXIOM // LIFE_OS — FastAPI backend.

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

import logging
import os
import re
from contextlib import contextmanager
from typing import Iterator, Optional

import psycopg2
from fastapi import Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, ConfigDict, Field, field_validator

import access
import envload

import payments
import security
import subscriptions
import userstate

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
_raw_origins = os.getenv("ALLOWED_ORIGINS", "")
ALLOWED_ORIGINS = [o.strip().rstrip("/") for o in _raw_origins.split(",") if o.strip()]

if not ALLOWED_ORIGINS:
    logger.warning(
        "ALLOWED_ORIGINS is empty: cross-origin browser requests will be denied. "
        "Set it to your Mini App origin, e.g. https://your-app.vercel.app"
    )

# Кто может модерировать тренировки. Пусто = модерация недоступна никому
# (fail-closed), а не «доступна всем».
MODERATOR_IDS = {
    int(x) for x in re.findall(r"\d+", os.getenv("MODERATOR_IDS", ""))
}

MAX_LIMIT = 100

app = FastAPI(
    title="AXIOM // LIFE_OS API",
    version="2.0.0",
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

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,  # аутентификация через заголовок, не cookie
    allow_methods=CORS_ALLOWED_METHODS,
    allow_headers=["Content-Type", "X-Telegram-Init-Data"],
    max_age=600,
)


# ---------------------------------------------------------------------------
# Middleware: security headers + same-origin защита
# ---------------------------------------------------------------------------

@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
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
    conn = envload.db_connect(database_url(), connect_timeout=20)
    try:
        yield conn
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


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


# ---------------------------------------------------------------------------
# Аутентификация
# ---------------------------------------------------------------------------

async def current_identity(
    request: Request,
    x_telegram_init_data: Optional[str] = Header(default=None, alias="X-Telegram-Init-Data"),
) -> tuple[int, str]:
    """Единая точка проверки подписи. Возвращает (telegram_id, username)."""
    await security.enforce_rate_limit(
        AUTH_LIMITER, request, key=f"auth:{security.client_ip(request)}"
    )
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


@app.get("/health")
async def health():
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
    }
    # Явно показываем, что именно сломано: без токена любой запрос с
    # подписью Telegram завершится ошибкой проверки.
    if not result["bot_token_set"]:
        result["status"] = "misconfigured"
        result["hint"] = "BOT_TOKEN не задан — добавьте его в переменные веб-сервиса"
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
    }


@app.get("/plans")
async def get_plans(request: Request):
    """Витрина тарифов. Публичная: цены и так видны в боте.

    Цены приходят ТОЛЬКО отсюда и из серверного каталога. Клиент не может
    прислать свою цену — её всё равно перепроверит pre_checkout_query.
    """
    await security.enforce_rate_limit(READ_LIMITER, request)
    return {
        "status": "success",
        "currency": "XTR",
        "plans": [
            {
                "plan_id": p.plan_id,
                "title": p.title,
                "months": p.months,
                "price_stars": p.price_stars,
                "base_stars": p.base_stars,
                "discount_percent": p.discount_percent,
                "per_month": p.per_month,
                "badge": p.badge,
                "featured": p.featured,
            }
            for p in payments.ordered_plans()
        ],
    }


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

@app.get("/")
def read_root():
    return {"status": "ok", "system": "AXIOM // LIFE_OS"}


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
