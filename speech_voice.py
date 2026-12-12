"""Сфера «Речь» — сессии тренажёра «Голос власти».

Контракт: ``_contract_hardware.md``. Аудио сюда не приходит никогда: фронтенд
считает F0, паузы, темп и динамику локально (Web Audio) и отправляет только
четыре оценки и числовые метрики. Поэтому в таблице нет ни файлов, ни base64.

Ключевые инварианты
===================
1. ``router`` с префиксом ``/api/speech``: ``POST /voice-sessions`` и
   ``GET /voice-sessions/last``. Пользователь — ``require_identity`` (ленивый
   импорт ``main``, как в ``relationships.py``).
2. ``VoiceSessionIn`` строгий: ``extra="forbid"``, ровно четыре оценки
   0..100, ``duration_sec`` 10..120, метрики — не больше 64 ключей и 8 КБ JSON.
3. DDL идемпотентный, применяется лениво; ``ensure_table_safe()`` не роняет
   старт при недоступной БД (лог + False). Импорт без ``DATABASE_URL`` безопасен.
4. Ошибка хранилища превращается в 503, а не в голый traceback psycopg2.

Модуль можно импортировать и тестировать без Postgres: чистые функции
(``classify_timbre``, ``normalize_pauses``, ``confidence_from_metrics``) и
pydantic-модели не трогают БД.
"""

from __future__ import annotations

import asyncio
import json
import logging
import math
from contextlib import contextmanager
from typing import Any, Dict, Iterator, Mapping, Optional, Tuple

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field, field_validator

import subscriptions

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/speech", tags=["speech"])

METRICS_MAX_KEYS = 64
METRICS_MAX_BYTES = 8 * 1024

SQL_CREATE_TABLE = """
CREATE TABLE IF NOT EXISTS speech_voice_sessions (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL,
    exercise_id TEXT NOT NULL,
    scores JSONB NOT NULL,
    metrics JSONB NOT NULL,
    duration_sec INTEGER NOT NULL CHECK (duration_sec BETWEEN 10 AND 120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)
"""

SQL_CREATE_INDEX = """
CREATE INDEX IF NOT EXISTS speech_voice_sessions_owner_created_idx
    ON speech_voice_sessions (telegram_id, created_at DESC)
"""

SQL_INSERT = """
INSERT INTO speech_voice_sessions
    (telegram_id, exercise_id, scores, metrics, duration_sec)
VALUES (%s, %s, %s::jsonb, %s::jsonb, %s)
RETURNING id
"""

SQL_SELECT_LAST = """
SELECT id, exercise_id, scores, metrics, duration_sec, created_at
FROM speech_voice_sessions
WHERE telegram_id = %s
ORDER BY created_at DESC, id DESC
LIMIT 1
"""

_schema_ready = False


# ---------------------------------------------------------------------------
# Чистые функции (тестируются без БД)
# ---------------------------------------------------------------------------


def _clamp(value: float, low: float, high: float) -> float:
    if value < low:
        return low
    if value > high:
        return high
    return value


def _number(value: Any) -> float:
    """Приводит значение к конечному float; мусор — 0.0."""
    try:
        result = float(value)
    except (TypeError, ValueError):
        return 0.0
    if not math.isfinite(result):
        return 0.0
    return result


def classify_timbre(f0: Any) -> str:
    """Класс тембра по медиане F0: none / low / working / high.

    Рабочий диапазон 85–155 Гц. Это не оценка «мужской/женский»: низкий
    тембр ниже 85 Гц звучит как рык, выше 155 Гц — как носовой голос.
    """
    value = _number(f0)
    if value <= 0:
        return "none"
    if value < 85:
        return "low"
    if value > 155:
        return "high"
    return "working"


def normalize_pauses(pauses: Any, avg_pause: Any = None) -> int:
    """Оценка пауз 10..100: оптимум 4–8 пауз по 0.55–1.15 с.

    Меньше четырёх — сплошной поток. Больше восьми — речь рвётся.
    Слишком короткая или слишком длинная средняя пауза снижает оценку.
    """
    count = max(0, int(_number(pauses)))
    if count < 4:
        score = 100.0 - (4 - count) * 16.0
    elif count > 8:
        score = 100.0 - (count - 8) * 16.0
    else:
        score = 100.0

    average = _number(avg_pause) if avg_pause is not None else 0.0
    if average > 0:
        if average < 0.55:
            score -= (0.55 - average) * 40.0
        elif average > 1.15:
            score -= (average - 1.15) * 30.0
    return int(round(_clamp(score, 10.0, 100.0)))


def confidence_from_metrics(metrics: Mapping[str, Any]) -> int:
    """Уверенность 0..100 из метрик — та же формула, что на фронтенде.

    32% — говорение без провалов, 28% — не проглатывает концовки,
    20% — динамический диапазон, 20% — стабильность F0. Jitter > 8%
    дополнительно снимает 8 баллов.
    """
    data = metrics or {}
    speech = _clamp(_number(data.get("speechRatio", data.get("speech_ratio"))), 0.0, 1.0)
    endings = _clamp(_number(data.get("endingsSwallowed", data.get("endings_swallowed"))), 0.0, 1.0)
    dynamics = max(0.0, _number(data.get("dynamicsDb", data.get("dynamics_db"))))
    stability = _clamp(_number(data.get("stability")), 0.0, 1.0)
    jitter = _clamp(_number(data.get("jitter")), 0.0, 1.0)

    if speech <= 0:
        # Не говорил — уверенности нет вообще. Иначе пустые метрики
        # получали бы 28 баллов «за непроглоченные концовки».
        return 0
    if speech < 0.55:
        speech_fit = speech / 0.55
    else:
        speech_fit = 1.0

    dyn_fit = _clamp(dynamics / 12.0, 0.0, 1.0)
    if dynamics > 30:
        dyn_fit = max(0.7, dyn_fit - (dynamics - 30.0) / 60.0)

    raw = 100.0 * (
        0.32 * speech_fit
        + 0.28 * (1.0 - endings)
        + 0.20 * dyn_fit
        + 0.20 * stability
    )
    if jitter > 0.08:
        raw -= 8.0
    return int(round(_clamp(raw, 0.0, 100.0)))


# ---------------------------------------------------------------------------
# Модели
# ---------------------------------------------------------------------------


class VoiceScores(BaseModel):
    """Ровно четыре оценки 0..100. Лишний ключ — ошибка 422."""

    model_config = ConfigDict(extra="forbid")

    timbre: int = Field(ge=0, le=100)
    pauses: int = Field(ge=0, le=100)
    pace: int = Field(ge=0, le=100)
    confidence: int = Field(ge=0, le=100)

    @field_validator("timbre", "pauses", "pace", "confidence", mode="before")
    @classmethod
    def _reject_bool(cls, value: Any) -> Any:
        if isinstance(value, bool):
            raise ValueError("ожидается целое число 0..100")
        return value


class VoiceSessionIn(BaseModel):
    """Тело POST /api/speech/voice-sessions."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    exercise_id: str = Field(min_length=1, max_length=64)
    scores: VoiceScores
    metrics: Dict[str, Any] = Field(default_factory=dict)
    duration_sec: int = Field(ge=10, le=120)

    @field_validator("exercise_id")
    @classmethod
    def _clean_exercise_id(cls, value: str) -> str:
        cleaned = (value or "").strip()
        if not cleaned:
            raise ValueError("exercise_id не может быть пустым")
        if len(cleaned) > 64:
            raise ValueError("exercise_id: не больше 64 символов")
        return cleaned

    @field_validator("duration_sec", mode="before")
    @classmethod
    def _reject_bool_duration(cls, value: Any) -> Any:
        if isinstance(value, bool):
            raise ValueError("duration_sec — целое число секунд")
        return value

    @field_validator("metrics")
    @classmethod
    def _cap_metrics(cls, value: Dict[str, Any]) -> Dict[str, Any]:
        if len(value) > METRICS_MAX_KEYS:
            raise ValueError("metrics: не больше 64 ключей")
        try:
            encoded = json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=str)
        except (TypeError, ValueError) as exc:
            raise ValueError("metrics: значения должны быть JSON-сериализуемы") from exc
        if len(encoded.encode("utf-8")) > METRICS_MAX_BYTES:
            raise ValueError("metrics: не больше 8 КБ JSON")
        return value


# ---------------------------------------------------------------------------
# БД
# ---------------------------------------------------------------------------


def _ddl_statements() -> Tuple[str, ...]:
    return (SQL_CREATE_TABLE, SQL_CREATE_INDEX)


@contextmanager
def _cursor() -> Iterator[Any]:
    """Соединение + RealDictCursor; DDL применяется один раз лениво.

    ``StorageError`` превращается в 503: клиент видит «сервис недоступен»,
    а не traceback psycopg2.
    """
    global _schema_ready
    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            if not _schema_ready:
                for statement in _ddl_statements():
                    cur.execute(statement)
                _schema_ready = True
            yield cur
    except subscriptions.StorageError as exc:
        logger.error("БД «Речь» недоступна: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Storage unavailable",
        ) from exc


def ensure_table_safe() -> bool:
    """Идемпотентно создаёт таблицу. Ошибка БД не роняет сервис."""
    global _schema_ready
    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            for statement in _ddl_statements():
                cur.execute(statement)
        _schema_ready = True
        return True
    except Exception as exc:  # noqa: BLE001 — старт не должен падать
        logger.warning("speech_voice: инициализация отложена (%s)", type(exc).__name__)
        return False


def _insert_session(telegram_id: int, payload: VoiceSessionIn) -> int:
    scores_json = json.dumps(payload.scores.model_dump(), ensure_ascii=False, separators=(",", ":"))
    metrics_json = json.dumps(payload.metrics, ensure_ascii=False, separators=(",", ":"), default=str)
    with _cursor() as cur:
        cur.execute(
            SQL_INSERT,
            (int(telegram_id), payload.exercise_id, scores_json, metrics_json, int(payload.duration_sec)),
        )
        row = cur.fetchone()
    if not row:
        raise RuntimeError("INSERT did not return id")
    return int(row["id"])


def _row_to_session(row: Mapping[str, Any]) -> Dict[str, Any]:
    created_at = row.get("created_at")
    if created_at is not None and hasattr(created_at, "isoformat"):
        created_at = created_at.isoformat()
    return {
        "id": int(row.get("id") or 0),
        "exercise_id": row.get("exercise_id") or "",
        "scores": row.get("scores") or {},
        "metrics": row.get("metrics") or {},
        "duration_sec": int(row.get("duration_sec") or 0),
        "created_at": created_at,
    }


def _fetch_last(telegram_id: int) -> Optional[Dict[str, Any]]:
    with _cursor() as cur:
        cur.execute(SQL_SELECT_LAST, (int(telegram_id),))
        row = cur.fetchone()
    return _row_to_session(row) if row else None


# ---------------------------------------------------------------------------
# Аутентификация (паттерн relationships.py: ленивый импорт main)
# ---------------------------------------------------------------------------


async def require_identity(request: Request) -> Tuple[int, str]:
    """Единая проверка пользователя, как у остального API."""
    import main as main_module

    return await main_module.current_identity(
        request,
        x_telegram_init_data=request.headers.get("X-Telegram-Init-Data"),
        x_app_token=request.headers.get("X-App-Token"),
    )


# ---------------------------------------------------------------------------
# HTTP
# ---------------------------------------------------------------------------


@router.post("/voice-sessions")
async def create_voice_session(payload: VoiceSessionIn, request: Request) -> Dict[str, Any]:
    """Сохраняет разбор. Возвращает id строки, больше ничего не нужно."""
    telegram_id, _username = await require_identity(request)
    try:
        session_id = await asyncio.to_thread(_insert_session, int(telegram_id), payload)
    except HTTPException:
        raise
    except subscriptions.StorageError as exc:
        logger.error("БД «Речь» недоступна: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Storage unavailable",
        ) from exc
    except Exception:  # noqa: BLE001 — наружу только человеческая ошибка
        logger.exception("speech_voice: не удалось сохранить сессию")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Не удалось сохранить разбор",
        ) from None
    logger.info("speech_voice: сессия %s сохранена (telegram_id=%s)", session_id, telegram_id)
    return {"ok": True, "id": session_id}


@router.get("/voice-sessions/last")
async def get_last_voice_session(request: Request) -> Dict[str, Any]:
    """Последняя сессия пользователя или ``{"ok": true, "session": null}``."""
    telegram_id, _username = await require_identity(request)
    try:
        session = await asyncio.to_thread(_fetch_last, int(telegram_id))
    except HTTPException:
        raise
    except subscriptions.StorageError as exc:
        logger.error("БД «Речь» недоступна: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Storage unavailable",
        ) from exc
    except Exception:  # noqa: BLE001
        logger.exception("speech_voice: не удалось прочитать последнюю сессию")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Не удалось прочитать разбор",
        ) from None
    return {"ok": True, "session": session}


__all__ = [
    "router",
    "VoiceSessionIn",
    "VoiceScores",
    "classify_timbre",
    "normalize_pauses",
    "confidence_from_metrics",
    "ensure_table_safe",
]
