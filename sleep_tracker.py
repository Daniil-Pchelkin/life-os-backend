"""Ночной трекер сна: приём и чтение сессий.

Модуль намеренно тонкий: вся эвристика сна живёт на клиенте
(``life-os-frontend/js/features/sleep/sleep_engine.js``), а сюда приходит
уже готовый отчёт. Сервер валидирует данные, складывает их в
``sleep_sessions`` и отдаёт последнюю сессию для виджета.

Почему так
==========
* Микрофон и датчик движения остаются на телефоне: аудио никуда не уходит,
  в БД попадают только агрегаты (средний шум, разброс движения по эпохе).
* Таблица создаётся лениво и идемпотентно (``ensure_table_safe``), чтобы
  отсутствие БД не роняло импорт приложения и тесты.
* Идентичность — общая с остальным API (``relationships.require_identity``).

Формула восстановления — та же, что на клиенте (дословно из контракта):
``score = 100 * (0.55*deepShare + 0.35*remShare + 0.10*(1 - wakeShare/durationMin*6))``,
где доли — 0..1, ``durationMin`` — минуты. Никаких медицинских обещаний.
"""

from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

import subscriptions

logger = logging.getLogger("axiom.sleep_tracker")

router = APIRouter(prefix="/api/health", tags=["health"])

TABLE = "sleep_sessions"
ALARM_TABLE = "sleep_alarm_settings"
MAX_EPOCHS = 300
MIN_REPORT_MIN = 30

PHASES = ("WAKE", "LIGHT", "DEEP", "REM")

SQL_CREATE_TABLE = """
CREATE TABLE IF NOT EXISTS sleep_sessions (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ NOT NULL,
    duration_min INTEGER NOT NULL,
    deep_pct DOUBLE PRECISION NOT NULL,
    light_pct DOUBLE PRECISION NOT NULL,
    rem_pct DOUBLE PRECISION NOT NULL,
    wake_pct DOUBLE PRECISION NOT NULL,
    recovery_score INTEGER,
    alarm_start TEXT NOT NULL,
    alarm_end TEXT NOT NULL,
    epochs JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)
"""

SQL_CREATE_INDEX = (
    "CREATE INDEX IF NOT EXISTS idx_sleep_sessions_user_time "
    "ON sleep_sessions (telegram_id, created_at DESC)"
)

SQL_CREATE_ALARM_TABLE = """
CREATE TABLE IF NOT EXISTS sleep_alarm_settings (
    telegram_id BIGINT PRIMARY KEY,
    wake_time TEXT NOT NULL,
    smart BOOLEAN NOT NULL DEFAULT TRUE,
    window_min INTEGER NOT NULL DEFAULT 15,
    melody TEXT NOT NULL DEFAULT 'chime',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)
"""

SQL_ALARM_UPSERT = """
INSERT INTO sleep_alarm_settings (
    telegram_id, wake_time, smart, window_min, melody, updated_at
) VALUES (%s, %s, %s, %s, %s, NOW())
ON CONFLICT (telegram_id) DO UPDATE SET
    wake_time = EXCLUDED.wake_time,
    smart = EXCLUDED.smart,
    window_min = EXCLUDED.window_min,
    melody = EXCLUDED.melody,
    updated_at = NOW()
RETURNING wake_time, smart, window_min, melody, updated_at
"""

SQL_ALARM_SELECT = """
SELECT wake_time, smart, window_min, melody, updated_at
FROM sleep_alarm_settings
WHERE telegram_id = %s
"""

SQL_INSERT = """
INSERT INTO sleep_sessions (
    telegram_id, started_at, ended_at, duration_min,
    deep_pct, light_pct, rem_pct, wake_pct, recovery_score,
    alarm_start, alarm_end, epochs
) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
RETURNING id
"""

SQL_SELECT_LAST = """
SELECT id, started_at, ended_at, duration_min,
       deep_pct, light_pct, rem_pct, wake_pct, recovery_score,
       alarm_start, alarm_end, epochs, created_at
FROM sleep_sessions
WHERE telegram_id = %s
ORDER BY created_at DESC, id DESC
LIMIT 1
"""

_HHMM_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")
_MELODY_RE = re.compile(r"^[a-z0-9_:.-]{1,64}$")

#: Флаг «таблица уже создана в этом процессе» — чтобы не делать DDL на каждый
#: запрос. При ошибке БД остаётся False и DDL повторится при следующей записи.
_table_ready = False


# ---------------------------------------------------------------------------
# Чистые функции (покрыты тестами без БД)
# ---------------------------------------------------------------------------

def parse_iso(value: Any) -> datetime:
    """Парсит ISO-8601 и приводит к aware-UTC.

    ``Z`` понимается как UTC. Строка без зоны считается UTC — клиент шлёт
    ``toISOString()``; неоднозначное локальное время сервер угадывать не должен.
    """
    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, str):
        raw = value.strip()
        if not raw:
            raise ValueError("empty datetime")
        if raw.endswith(("Z", "z")):
            raw = raw[:-1] + "+00:00"
        dt = datetime.fromisoformat(raw)
    else:
        raise ValueError("datetime must be a string")
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def safe_hhmm(value: Any) -> str:
    """Возвращает время в виде ``HH:MM``; иначе ``ValueError``."""
    if not isinstance(value, str):
        raise ValueError("time must be a string")
    text = value.strip()
    match = _HHMM_RE.match(text)
    if not match:
        raise ValueError("time must be HH:MM")
    return text


def validate_phases_sum(
    deep_pct: float,
    light_pct: float,
    rem_pct: float,
    wake_pct: float,
) -> float:
    """Проверяет доли фаз: каждая 0..100, сумма 95..105. Возвращает сумму."""
    values = {
        "deep_pct": deep_pct,
        "light_pct": light_pct,
        "rem_pct": rem_pct,
        "wake_pct": wake_pct,
    }
    total = 0.0
    for name, raw in values.items():
        if raw is None:
            raise ValueError(f"{name} is required")
        try:
            number = float(raw)
        except (TypeError, ValueError):
            raise ValueError(f"{name} must be a number")
        if number != number:  # NaN
            raise ValueError(f"{name} must be a number")
        if number < 0 or number > 100:
            raise ValueError(f"{name} out of range")
        total += number
    if total < 95 or total > 105:
        raise ValueError("phases sum must be 95..105")
    return total


def recovery_from_pcts(
    deep_pct: float,
    rem_pct: float,
    wake_pct: float,
    duration_min: float,
) -> Optional[int]:
    """Оценка восстановления 0..100 по процентам фаз.

    Дословная формула контракта; ``None``, если данных меньше 30 минут.
    """
    try:
        duration = float(duration_min)
    except (TypeError, ValueError):
        return None
    if duration < MIN_REPORT_MIN:
        return None
    deep_share = max(0.0, min(1.0, float(deep_pct) / 100.0))
    rem_share = max(0.0, min(1.0, float(rem_pct) / 100.0))
    wake_share = max(0.0, min(1.0, float(wake_pct) / 100.0))
    inner = 1.0 - (wake_share / duration) * 6.0
    raw = 100.0 * (0.55 * deep_share + 0.35 * rem_share + 0.10 * inner)
    return int(round(max(0.0, min(100.0, raw))))


# ---------------------------------------------------------------------------
# Схемы
# ---------------------------------------------------------------------------

class SleepEpochIn(BaseModel):
    """Одна 5-минутная эпоха: агрегаты, без сырого аудио."""

    model_config = ConfigDict(extra="forbid")

    ts: str = Field(min_length=1, max_length=40)
    phase: str = Field(min_length=1, max_length=12)
    noiseMean: float = Field(ge=0, le=1)
    motionStd: Optional[float] = Field(default=None, ge=0, le=20)

    @field_validator("ts")
    @classmethod
    def _ts(cls, value: str) -> str:
        parse_iso(value)
        return value

    @field_validator("phase")
    @classmethod
    def _phase(cls, value: str) -> str:
        phase = value.strip().upper()
        if phase not in PHASES:
            raise ValueError("unknown phase")
        return phase


class SleepSessionIn(BaseModel):
    """Тело POST /api/health/sleep-sessions."""

    model_config = ConfigDict(extra="forbid")

    started_at: str = Field(min_length=1, max_length=64)
    ended_at: str = Field(min_length=1, max_length=64)
    duration_min: int = Field(ge=1, le=1440)
    deep_pct: float = Field(ge=0, le=100)
    light_pct: float = Field(ge=0, le=100)
    rem_pct: float = Field(ge=0, le=100)
    wake_pct: float = Field(ge=0, le=100)
    recovery_score: Optional[int] = Field(default=None, ge=0, le=100)
    alarm_start: str = Field(min_length=5, max_length=5)
    alarm_end: str = Field(min_length=5, max_length=5)
    epochs: List[SleepEpochIn] = Field(default_factory=list, max_length=MAX_EPOCHS)

    @field_validator("started_at", "ended_at")
    @classmethod
    def _iso(cls, value: str) -> str:
        parse_iso(value)
        return value

    @field_validator("alarm_start", "alarm_end")
    @classmethod
    def _alarm(cls, value: str) -> str:
        return safe_hhmm(value)

    @model_validator(mode="after")
    def _check(self) -> "SleepSessionIn":
        validate_phases_sum(
            self.deep_pct, self.light_pct, self.rem_pct, self.wake_pct
        )
        if parse_iso(self.ended_at) <= parse_iso(self.started_at):
            raise ValueError("ended_at must be after started_at")
        return self


class SleepSessionCreated(BaseModel):
    ok: bool = True
    id: int


class SleepAlarmSettingsIn(BaseModel):
    """Настройки будильника сна: время подъёма, умный режим, мелодия."""

    model_config = ConfigDict(extra="forbid")

    wake_time: str = Field(min_length=5, max_length=5)
    smart: bool = True
    window_min: int = Field(default=15, ge=5, le=30)
    melody: str = Field(default="chime", min_length=1, max_length=64)

    @field_validator("wake_time")
    @classmethod
    def _wake(cls, value: str) -> str:
        return safe_hhmm(value)

    @field_validator("melody")
    @classmethod
    def _melody(cls, value: str) -> str:
        text = value.strip().lower()
        if not _MELODY_RE.match(text):
            raise ValueError("melody must be a short preset id")
        return text


class SleepAlarmSettingsOut(BaseModel):
    wake_time: str
    smart: bool
    window_min: int
    melody: str


# ---------------------------------------------------------------------------
# Аутентификация (копия паттерна relationships.require_identity)
# ---------------------------------------------------------------------------

async def require_identity(request: Request) -> Tuple[int, str]:
    """Единая проверка пользователя, как у остального API.

    Импорт ``main`` ленивый: ``main`` импортирует этот модуль на старте,
    и обычный импорт на уровне модуля дал бы цикл. К моменту запроса main
    уже полностью загружен.
    """
    import main as main_module

    return await main_module.current_identity(
        request,
        x_telegram_init_data=request.headers.get("X-Telegram-Init-Data"),
        x_app_token=request.headers.get("X-App-Token"),
    )


# ---------------------------------------------------------------------------
# Хранилище
# ---------------------------------------------------------------------------

def _connection():
    try:
        return subscriptions.connection(timeout=20)
    except TypeError:  # тестовые заглушки без таймаута
        return subscriptions.connection()


def _cursor(conn):
    return subscriptions.cursor(conn)


def ensure_table_safe() -> bool:
    """Идемпотентно создаёт таблицу и индекс; ошибка БД не роняет сервис."""
    global _table_ready
    try:
        with _connection() as conn, _cursor(conn) as cur:
            cur.execute(SQL_CREATE_TABLE)
            cur.execute(SQL_CREATE_INDEX)
            cur.execute(SQL_CREATE_ALARM_TABLE)
        _table_ready = True
        return True
    except Exception as exc:  # noqa: BLE001 — старт не должен падать
        logger.warning(
            "sleep_sessions: инициализация отложена (%s)", type(exc).__name__
        )
        return False


def _ensure_once() -> None:
    if not _table_ready:
        ensure_table_safe()


def _iso(value: Any) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, datetime):
        dt = value
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    return str(value)


def _row_to_session(row: Any) -> Dict[str, Any]:
    epochs = row["epochs"]
    if isinstance(epochs, str):
        try:
            epochs = json.loads(epochs)
        except (TypeError, ValueError):
            epochs = []
    if not isinstance(epochs, list):
        epochs = []
    return {
        "id": row["id"],
        "started_at": _iso(row["started_at"]),
        "ended_at": _iso(row["ended_at"]),
        "duration_min": row["duration_min"],
        "deep_pct": float(row["deep_pct"]),
        "light_pct": float(row["light_pct"]),
        "rem_pct": float(row["rem_pct"]),
        "wake_pct": float(row["wake_pct"]),
        "recovery_score": row["recovery_score"],
        "alarm_start": row["alarm_start"],
        "alarm_end": row["alarm_end"],
        "epochs": epochs,
        "created_at": _iso(row["created_at"]),
    }


def _row_to_alarm(row: Any) -> Dict[str, Any]:
    return {
        "wake_time": row["wake_time"],
        "smart": bool(row["smart"]),
        "window_min": int(row["window_min"]),
        "melody": row["melody"],
    }


# ---------------------------------------------------------------------------
# Эндпоинты
# ---------------------------------------------------------------------------

@router.post("/sleep-sessions")
async def create_sleep_session(
    payload: SleepSessionIn, request: Request
) -> SleepSessionCreated:
    """Сохраняет сессию сна текущего пользователя."""
    telegram_id, _ = await require_identity(request)

    epochs = [epoch.model_dump() for epoch in payload.epochs]
    rows = (
        telegram_id,
        parse_iso(payload.started_at).isoformat(),
        parse_iso(payload.ended_at).isoformat(),
        payload.duration_min,
        payload.deep_pct,
        payload.light_pct,
        payload.rem_pct,
        payload.wake_pct,
        payload.recovery_score,
        payload.alarm_start,
        payload.alarm_end,
        json.dumps(epochs, ensure_ascii=False),
    )

    try:
        _ensure_once()
        with _connection() as conn, _cursor(conn) as cur:
            cur.execute(SQL_INSERT, rows)
            row = cur.fetchone()
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001 — БД не должна давать 500-стек
        logger.warning("sleep_sessions: не удалось сохранить (%s)", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Sleep storage is unavailable",
        )

    if not row:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Sleep storage is unavailable",
        )
    session_id = row["id"] if hasattr(row, "keys") else row[0]
    return SleepSessionCreated(ok=True, id=int(session_id))


@router.get("/sleep-sessions/last")
async def get_last_sleep_session(request: Request) -> Optional[Dict[str, Any]]:
    """Последняя сессия сна или ``null``, если их ещё нет."""
    telegram_id, _ = await require_identity(request)
    try:
        _ensure_once()
        with _connection() as conn, _cursor(conn) as cur:
            cur.execute(SQL_SELECT_LAST, (telegram_id,))
            row = cur.fetchone()
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.warning("sleep_sessions: не удалось прочитать (%s)", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Sleep storage is unavailable",
        )
    if not row:
        return None
    return _row_to_session(row)


@router.get("/sleep-alarm")
async def get_sleep_alarm(request: Request) -> Optional[SleepAlarmSettingsOut]:
    """Настройки будильника сна пользователя или ``null``."""
    telegram_id, _ = await require_identity(request)
    try:
        _ensure_once()
        with _connection() as conn, _cursor(conn) as cur:
            cur.execute(SQL_ALARM_SELECT, (telegram_id,))
            row = cur.fetchone()
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.warning("sleep_alarm: не удалось прочитать (%s)", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Sleep storage is unavailable",
        )
    if not row:
        return None
    return SleepAlarmSettingsOut(**_row_to_alarm(row))


@router.put("/sleep-alarm")
async def put_sleep_alarm(
    payload: SleepAlarmSettingsIn, request: Request
) -> SleepAlarmSettingsOut:
    """Сохраняет настройки будильника сна (upsert по пользователю)."""
    telegram_id, _ = await require_identity(request)
    rows = (
        telegram_id,
        payload.wake_time,
        bool(payload.smart),
        int(payload.window_min),
        payload.melody,
    )
    try:
        _ensure_once()
        with _connection() as conn, _cursor(conn) as cur:
            cur.execute(SQL_ALARM_UPSERT, rows)
            row = cur.fetchone()
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.warning("sleep_alarm: не удалось сохранить (%s)", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Sleep storage is unavailable",
        )
    if not row:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Sleep storage is unavailable",
        )
    return SleepAlarmSettingsOut(**_row_to_alarm(row))
