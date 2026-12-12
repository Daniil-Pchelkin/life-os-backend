"""Пульс по камере: приём и выдача последнего замера.

Фронтенд считает BPM/RMSSD/стресс на телефоне (см. ppg.js) и присылает
готовый результат. Сервер здесь — журнал, а не эксперт: он валидирует
диапазоны, складывает строку в health_pulse и умеет отдать последний замер.

Роуты:
    POST /api/health/pulse       — сохранить замер
    GET  /api/health/pulse/last  — последний замер пользователя

Идентичность берём из main.current_identity тем же способом, что
relationships.py: ленивый import main, чтобы модуль импортировался без
поднятого приложения и без DATABASE_URL.

Таблица создаётся лениво (ensure_table_safe), как в apk_store.py: импорт
модуля без базы не должен падать, поэтому все ошибки только логируются.
"""

from __future__ import annotations

import datetime as dt
import logging
from contextlib import contextmanager
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator

import subscriptions

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/health", tags=["health"])

# Границы физиологии. Это не диагноз: всё, что вне диапазона, отсекаем,
# чтобы мусор с камеры не портил графики.
BPM_MIN = 30
BPM_MAX = 220
RMSSD_MAX = 300.0
STRESS_MAX = 100
QUALITY_MAX = 100
# При каком RMSSD стресс считается максимальным (формула с фронтенда).
RMSSD_STRESS_FULL = 80.0

SQL_CREATE_TABLE = """
CREATE TABLE IF NOT EXISTS health_pulse (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL,
    bpm INTEGER NOT NULL CHECK (bpm BETWEEN 30 AND 220),
    rmssd DOUBLE PRECISION NOT NULL CHECK (rmssd >= 0),
    stress_index INTEGER NOT NULL CHECK (stress_index BETWEEN 0 AND 100),
    quality INTEGER NOT NULL CHECK (quality BETWEEN 0 AND 100),
    measured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)
"""

SQL_CREATE_INDEX = """
CREATE INDEX IF NOT EXISTS idx_health_pulse_user_time
    ON health_pulse (telegram_id, created_at DESC)
"""

SQL_INSERT = """
INSERT INTO health_pulse (telegram_id, bpm, rmssd, stress_index, quality, measured_at)
VALUES (%s, %s, %s, %s, %s, %s)
RETURNING id
"""

SQL_LAST = """
SELECT id, bpm, rmssd, stress_index, quality, measured_at, created_at
FROM health_pulse
WHERE telegram_id = %s
ORDER BY measured_at DESC, id DESC
LIMIT 1
"""

_schema_ready = False


# ---------------------------------------------------------------------
# Чистые функции (их проверяют тесты и использует роут)
# ---------------------------------------------------------------------

def clamp(value: float, low: float, high: float) -> float:
    """Зажать число в [low, high]; NaN/None трактуем как low."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return float(low)
    if number != number:  # NaN
        return float(low)
    return max(float(low), min(float(high), number))


def stress_index_from_rmssd(rmssd: float) -> int:
    """Индекс стресса 0..100: высокий RMSSD = низкий стресс."""
    value = clamp(rmssd, 0, RMSSD_MAX)
    return int(round(STRESS_MAX - clamp(value / RMSSD_STRESS_FULL * STRESS_MAX, 0, STRESS_MAX)))


def pulse_zone(bpm: float) -> str:
    """Низкий / норма / высокий по порогам 60 и 90 уд/мин."""
    try:
        value = float(bpm)
    except (TypeError, ValueError):
        return "normal"
    if value < 60:
        return "low"
    if value <= 90:
        return "normal"
    return "high"


def quality_grade(quality: float) -> str:
    """Словесная оценка качества сигнала — для карточки и логов."""
    value = clamp(quality, 0, QUALITY_MAX)
    if value >= 75:
        return "good"
    if value >= 45:
        return "fair"
    return "poor"


def physiology_warnings(bpm: float, rmssd: float, stress_index: int) -> List[str]:
    """Мягкие замечания о согласованности цифр.

    Сервер не спорит с телефоном и ничего не отклоняет: он лишь пишет в
    лог, если stress_index сильно расходится с формулой от RMSSD. Так
    видно кривые клиенты, но замер всё равно сохраняется.
    """
    warnings: List[str] = []
    expected = stress_index_from_rmssd(rmssd)
    if abs(int(expected) - int(stress_index)) > 35:
        warnings.append(
            "stress_index=%s расходится с формулой от rmssd=%s (ожидалось ~%s)"
            % (stress_index, rmssd, expected)
        )
    if pulse_zone(bpm) == "high" and stress_index >= 90:
        warnings.append("высокий пульс при максимальном стрессе — проверь сигнал")
    return warnings


def parse_measured_at(value: Any) -> Optional[dt.datetime]:
    """Привести время замера к aware-UTC.

    Пустая строка и мусор трактуются как «время не передано»: лучше
    записать замер с NOW(), чем потерять его из-за формата даты. ISO с
    суффиксом Z разбираем вручную — Python 3.10 не умеет fromisoformat('Z').
    """
    if value is None or value == "":
        return None
    if isinstance(value, dt.datetime):
        moment = value
    else:
        text = str(value).strip()
        if not text:
            return None
        if text.endswith("Z") or text.endswith("z"):
            text = text[:-1] + "+00:00"
        try:
            moment = dt.datetime.fromisoformat(text)
        except ValueError:
            return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=dt.timezone.utc)
    return moment.astimezone(dt.timezone.utc)


# ---------------------------------------------------------------------
# Схема запроса/ответа
# ---------------------------------------------------------------------

class PulseIn(BaseModel):
    """Замер с фронтенда. Лишние поля запрещены, чтобы клиент не разошёлся
    с сервером молча."""

    model_config = ConfigDict(extra="forbid")

    bpm: int = Field(ge=BPM_MIN, le=BPM_MAX)
    rmssd: float = Field(ge=0, le=RMSSD_MAX)
    stress_index: int = Field(ge=0, le=STRESS_MAX)
    quality: int = Field(ge=0, le=QUALITY_MAX)
    measured_at: Optional[str] = None

    @field_validator("measured_at")
    @classmethod
    def _validate_measured_at(cls, value: Optional[str]) -> Optional[str]:
        """Пустая строка = «сейчас», а вот нечитаемую дату отклоняем: молча
        подменять её на NOW() значит терять настоящий день замера."""
        if value is None or value == "":
            return None
        if parse_measured_at(value) is None:
            raise ValueError("measured_at должен быть строкой ISO 8601")
        return value

    def measured_at_utc(self) -> dt.datetime:
        """Время замера; если не пришло или битое — текущий момент UTC."""
        return parse_measured_at(self.measured_at) or dt.datetime.now(dt.timezone.utc)


# ---------------------------------------------------------------------
# Идентичность (копия require_identity из relationships.py)
# ---------------------------------------------------------------------

async def require_identity(request: Request) -> Tuple[int, str]:
    """Кто это: (telegram_id, платформа). Ленивый import main — как в
    relationships.py, чтобы модуль импортировался в тестах без приложения."""
    import main as main_module

    return await main_module.current_identity(
        request,
        x_telegram_init_data=request.headers.get("X-Telegram-Init-Data"),
        x_app_token=request.headers.get("X-App-Token"),
    )


# ---------------------------------------------------------------------
# Схема БД
# ---------------------------------------------------------------------

def ensure_table_safe() -> bool:
    """Создать таблицу и индекс, если их нет. Никогда не бросает исключений:
    импорт и старт приложения не должны зависеть от доступности базы."""
    global _schema_ready
    if not subscriptions.has_database():
        return False
    try:
        with subscriptions.connection() as conn:
            with subscriptions.cursor(conn) as cur:
                cur.execute(SQL_CREATE_TABLE)
                cur.execute(SQL_CREATE_INDEX)
        _schema_ready = True
        return True
    except Exception:
        logger.warning("health_pulse: не удалось подготовить таблицу health_pulse", exc_info=True)
        return False


@contextmanager
def _cursor():
    """Курсор с гарантированной таблицей; ошибки хранилища — 503."""
    if not _schema_ready:
        ensure_table_safe()
    try:
        with subscriptions.connection() as conn:
            with subscriptions.cursor(conn) as cur:
                yield cur
    except HTTPException:
        raise
    except subscriptions.StorageError as exc:
        logger.warning("health_pulse: хранилище недоступно: %s", exc)
        raise HTTPException(status_code=503, detail="Хранилище недоступно") from exc
    except Exception as exc:
        # psycopg2 бросает собственные ошибки мимо StorageError; наружу
        # отдаём 503, чтобы клиент показал «нет связи», а не 500.
        logger.warning("health_pulse: ошибка запроса к БД", exc_info=True)
        raise HTTPException(status_code=503, detail="Хранилище недоступно") from exc


def _serialize_pulse(row: Dict[str, Any]) -> Dict[str, Any]:
    """Строка БД → JSON без datetime-объектов."""
    measured_at = row.get("measured_at") or row.get("created_at")
    return {
        "id": int(row["id"]),
        "bpm": int(row["bpm"]),
        "rmssd": round(float(row["rmssd"]), 1),
        "stress_index": int(row["stress_index"]),
        "quality": int(row["quality"]),
        "measured_at": measured_at.isoformat() if hasattr(measured_at, "isoformat") else measured_at,
    }


# ---------------------------------------------------------------------
# Роуты
# ---------------------------------------------------------------------

@router.post("/pulse")
async def save_pulse(payload: PulseIn, request: Request) -> Dict[str, Any]:
    """Сохранить замер пульса текущего пользователя."""
    telegram_id, _platform = await require_identity(request)
    measured_at = payload.measured_at_utc()
    for warning in physiology_warnings(payload.bpm, payload.rmssd, payload.stress_index):
        logger.info("health_pulse: telegram_id=%s %s", telegram_id, warning)
    with _cursor() as cur:
        cur.execute(
            SQL_INSERT,
            (
                telegram_id,
                payload.bpm,
                payload.rmssd,
                payload.stress_index,
                payload.quality,
                measured_at,
            ),
        )
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=503, detail="Замер не сохранился")
    return {"ok": True, "id": int(row["id"]), "bpm": payload.bpm}


@router.get("/pulse/last")
async def last_pulse(request: Request) -> Dict[str, Any]:
    """Последний замер пользователя или {"ok": true, "pulse": null}."""
    telegram_id, _platform = await require_identity(request)
    with _cursor() as cur:
        cur.execute(SQL_LAST, (telegram_id,))
        row = cur.fetchone()
    if not row:
        return {"ok": True, "pulse": None}
    return {"ok": True, "pulse": _serialize_pulse(row)}
