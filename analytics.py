"""Продуктовая аналитика: приём событий приложения и сводка для админов.

Что здесь
=========
* ``POST /api/analytics/events`` — батч событий от клиента (1..50 за раз),
  авторизация та же, что у остального API (``require_identity``).
* ``GET /api/analytics/summary`` — агрегированная сводка за N дней для
  админов/модераторов (``require_moderator``).
* ``summary_text(days)`` — та же сводка текстом для Telegram-бота.
* ``record_event(...)`` — запись серверного события (сейчас это
  ``payment_paid`` из ``subscriptions.mark_sbp_order_paid``). Ошибка записи
  аналитики не должна ломать основной сценарий — вызывающий ловит исключения.

Таблица ``analytics_events`` создаётся лениво и идемпотентно
(``ensure_table_safe``), поэтому отсутствие БД не роняет импорт.
"""

from __future__ import annotations

import asyncio
import datetime as dt
import html
import json
import logging
import re
from typing import Any, Dict, List, Optional, Sequence

from fastapi import APIRouter, Body, HTTPException, Query, Request, status
from psycopg2.extras import RealDictCursor

import security
import subscriptions

logger = logging.getLogger("axiom.analytics")

router = APIRouter(prefix="/api/analytics", tags=["analytics"])

TABLE = "analytics_events"

MAX_EVENTS_PER_REQUEST = 50
MAX_PROPS_BYTES = 2048
MAX_SCREEN_LEN = 48
MAX_SESSION_LEN = 64
MAX_PLATFORM_LEN = 20
MAX_APP_VERSION_LEN = 20
TS_WINDOW_MS = 30 * 24 * 60 * 60 * 1000  # ±30 дней вокруг now

DEFAULT_DAYS = 7
MAX_DAYS = 90

FUNNEL_STEPS = (
    "app_open",
    "onboarding_start",
    "onboarding_done",
    "paywall_shown",
    "checkout_open",
    "payment_paid",
)

MAX_SUMMARY_TEXT = 3500

_NAME_RE = re.compile(r"[a-z][a-z0-9_.]{0,63}")
_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")

# ---------------------------------------------------------------------------
# SQL
# ---------------------------------------------------------------------------

SQL_CREATE_TABLE = """
CREATE TABLE IF NOT EXISTS analytics_events (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT NOT NULL,
    name TEXT NOT NULL,
    props JSONB NOT NULL DEFAULT '{}'::jsonb,
    screen TEXT NULL,
    session_id TEXT NULL,
    platform TEXT NULL,
    app_version TEXT NULL,
    client_ts TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)
"""

SQL_CREATE_INDEX_USER_TIME = (
    "CREATE INDEX IF NOT EXISTS idx_analytics_events_user_time "
    "ON analytics_events (telegram_id, created_at)"
)
SQL_CREATE_INDEX_NAME_TIME = (
    "CREATE INDEX IF NOT EXISTS idx_analytics_events_name_time "
    "ON analytics_events (name, created_at)"
)
SQL_CREATE_INDEX_TIME = (
    "CREATE INDEX IF NOT EXISTS idx_analytics_events_time "
    "ON analytics_events (created_at)"
)

# Neon рвёт соединение на 4-м запросе в одной транзакции (см. subscriptions.py),
# поэтому DDL разбит на две транзакции: не больше двух операторов в каждой.
DDL_GROUPS = (
    (SQL_CREATE_TABLE, SQL_CREATE_INDEX_USER_TIME),
    (SQL_CREATE_INDEX_NAME_TIME, SQL_CREATE_INDEX_TIME),
)

SQL_TOTAL_USERS = "SELECT COUNT(*) AS n FROM users"
SQL_NEW_USERS = "SELECT COUNT(*) AS n FROM users WHERE created_at >= %s"
SQL_ACTIVITY = """
SELECT COUNT(DISTINCT telegram_id) AS active_users,
       COUNT(*) AS events,
       COUNT(DISTINCT NULLIF(session_id, '')) AS sessions
FROM analytics_events
WHERE created_at >= %s
"""
SQL_DAILY = """
SELECT (created_at AT TIME ZONE 'UTC')::date AS day,
       COUNT(*) AS events,
       COUNT(DISTINCT telegram_id) AS users
FROM analytics_events
WHERE created_at >= %s
GROUP BY 1
ORDER BY 1
"""
SQL_TOP_EVENTS = """
SELECT name, COUNT(*) AS count
FROM analytics_events
WHERE created_at >= %s
GROUP BY name
ORDER BY count DESC, name ASC
LIMIT 15
"""
SQL_TOP_VIEWS = """
SELECT screen, COUNT(*) AS count
FROM analytics_events
WHERE created_at >= %s
  AND name = 'view_open'
  AND screen IS NOT NULL AND screen <> ''
GROUP BY screen
ORDER BY count DESC, screen ASC
LIMIT 10
"""
SQL_FUNNEL = """
SELECT name, COUNT(DISTINCT telegram_id) AS count
FROM analytics_events
WHERE created_at >= %s AND name = ANY(%s)
GROUP BY name
"""
SQL_USER_DAYS = """
SELECT telegram_id, (created_at AT TIME ZONE 'UTC')::date AS day
FROM analytics_events
GROUP BY telegram_id, (created_at AT TIME ZONE 'UTC')::date
"""
SQL_PLATFORMS = """
SELECT platform, COUNT(*) AS count
FROM analytics_events
WHERE created_at >= %s AND platform IS NOT NULL AND platform <> ''
GROUP BY platform
ORDER BY count DESC, platform ASC
"""
SQL_VERSIONS = """
SELECT app_version AS version, COUNT(*) AS count
FROM analytics_events
WHERE created_at >= %s AND app_version IS NOT NULL AND app_version <> ''
GROUP BY app_version
ORDER BY count DESC, app_version ASC
"""
SQL_PAID_USERS = """
SELECT COUNT(*) AS n
FROM subscriptions
WHERE is_active = TRUE AND expires_at > NOW()
"""

# ---------------------------------------------------------------------------
# Rate limiting (60 запросов/мин и 300 событий/мин на пользователя)
# ---------------------------------------------------------------------------

_EVENTS_REQ_LIMITER = security.RateLimiter(capacity=30, refill_per_sec=1.0)
_EVENTS_COUNT_LIMITER = security.RateLimiter(capacity=300, refill_per_sec=5.0)

#: Флаг «таблица уже создана в этом процессе» — чтобы не делать DDL на каждый
#: запрос. При ошибке БД остаётся False и DDL повторится при следующей записи.
_table_ready = False


# ---------------------------------------------------------------------------
# Валидация (чистые функции, покрыты тестами без БД)
# ---------------------------------------------------------------------------

class EventError(ValueError):
    """Ошибка валидации события/пачки; текст можно показывать клиенту."""


class EventLimitError(EventError):
    """Слишком много событий за раз (отдельный код 413)."""


def _now_ms(now: Optional[dt.datetime] = None) -> int:
    moment = now or dt.datetime.now(dt.timezone.utc)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=dt.timezone.utc)
    return int(moment.timestamp() * 1000)


def clean_text(value: Any, limit: int) -> Optional[str]:
    """Обрезает строку до ``limit``, выкидывает управляющие символы и пустую."""
    if not isinstance(value, str):
        return None
    text = _CONTROL_RE.sub("", value).strip()
    if not text:
        return None
    text = text[:limit].strip()
    return text or None


def _serialize_props(name: str, props: Any) -> str:
    if props is None:
        props = {}
    if not isinstance(props, dict):
        raise EventError(
            f"props события «{name[:40]}» должен быть объектом JSON."
        )
    try:
        payload = json.dumps(props, ensure_ascii=False, separators=(",", ":"))
    except (TypeError, ValueError):
        raise EventError(
            f"props события «{name[:40]}» не сериализуется в JSON."
        )
    if len(payload.encode("utf-8")) > MAX_PROPS_BYTES:
        raise EventError(
            f"props события «{name[:40]}» больше {MAX_PROPS_BYTES} байт в JSON."
        )
    return payload


def normalize_event(
    raw: Any,
    *,
    now_ms: Optional[int] = None,
    default_platform: Optional[str] = None,
    default_app_version: Optional[str] = None,
) -> Dict[str, Any]:
    """Проверяет одно событие и возвращает нормализованный словарь.

    ``ts`` вне диапазона now ± 30 дней (или не целое) заменяется на now —
    это не ошибка. Остальные поля: ``screen``/``session_id``/``platform``/
    ``app_version`` обрезаются до лимитов, пустые превращаются в ``None``.
    """
    if now_ms is None:
        now_ms = _now_ms()
    if not isinstance(raw, dict):
        raise EventError("Каждое событие должно быть объектом JSON.")

    name = raw.get("name")
    if not isinstance(name, str) or not _NAME_RE.fullmatch(name):
        shown = str(name)[:40]
        raise EventError(
            f"Недопустимое имя события «{shown}»: нужно от 1 до 64 символов, "
            "первый — строчная латинская буква, дальше a-z, 0-9, «_» или «.»."
        )

    props_json = _serialize_props(name, raw.get("props"))

    ts = raw.get("ts")
    if not isinstance(ts, int) or isinstance(ts, bool):
        ts = now_ms
    elif abs(ts - now_ms) > TS_WINDOW_MS:
        ts = now_ms
    client_ts = dt.datetime.fromtimestamp(ts / 1000.0, tz=dt.timezone.utc)

    platform = clean_text(raw.get("platform"), MAX_PLATFORM_LEN) or default_platform
    app_version = (
        clean_text(raw.get("app_version"), MAX_APP_VERSION_LEN) or default_app_version
    )
    return {
        "name": name,
        "props": props_json,
        "screen": clean_text(raw.get("screen"), MAX_SCREEN_LEN),
        "session_id": clean_text(raw.get("session_id"), MAX_SESSION_LEN),
        "platform": platform,
        "app_version": app_version,
        "client_ts": client_ts,
        "ts_ms": ts,
    }


def parse_events_payload(
    payload: Any,
    *,
    now_ms: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """Разбирает тело запроса: ``{"events": [...]}`` или одиночное событие."""
    if now_ms is None:
        now_ms = _now_ms()

    default_platform: Optional[str] = None
    default_app_version: Optional[str] = None

    if isinstance(payload, list):
        raw_events = payload
    elif isinstance(payload, dict) and "events" in payload:
        raw_events = payload.get("events")
        if not isinstance(raw_events, list):
            raise EventError("Поле events должно быть списком событий.")
        default_platform = clean_text(payload.get("platform"), MAX_PLATFORM_LEN)
        default_app_version = clean_text(
            payload.get("app_version"), MAX_APP_VERSION_LEN
        )
    elif isinstance(payload, dict):
        raw_events = [payload]
        default_platform = clean_text(payload.get("platform"), MAX_PLATFORM_LEN)
        default_app_version = clean_text(
            payload.get("app_version"), MAX_APP_VERSION_LEN
        )
    else:
        raise EventError("Ожидается объект события или объект с полем events.")

    if len(raw_events) == 0:
        raise EventError(
            f"Пустой список событий: нужно от 1 до {MAX_EVENTS_PER_REQUEST}."
        )
    if len(raw_events) > MAX_EVENTS_PER_REQUEST:
        raise EventLimitError(
            f"Слишком много событий за раз: максимум {MAX_EVENTS_PER_REQUEST}, "
            f"пришло {len(raw_events)}."
        )

    return [
        normalize_event(
            raw,
            now_ms=now_ms,
            default_platform=default_platform,
            default_app_version=default_app_version,
        )
        for raw in raw_events
    ]


# ---------------------------------------------------------------------------
# Запись
# ---------------------------------------------------------------------------

def _connection():
    try:
        return subscriptions.connection(timeout=20)
    except TypeError:  # тестовые заглушки без таймаута
        return subscriptions.connection()


def _cursor(conn):
    return subscriptions.cursor(conn)


def ensure_table_safe() -> bool:
    """Идемпотентно создаёт таблицу и индексы; ошибка БД не роняет сервис."""
    global _table_ready
    try:
        for group in DDL_GROUPS:
            with _connection() as conn, _cursor(conn) as cur:
                for sql in group:
                    cur.execute(sql)
        _table_ready = True
        return True
    except Exception as exc:  # noqa: BLE001 — старт не должен падать
        logger.warning(
            "analytics_events: инициализация отложена (%s)", type(exc).__name__
        )
        return False


def _ensure_once() -> None:
    if not _table_ready:
        ensure_table_safe()


def _insert_sql(count: int) -> str:
    placeholders = ", ".join(
        ["(%s, %s, %s::jsonb, %s, %s, %s, %s, %s)"] * count
    )
    return (
        "INSERT INTO analytics_events "
        "(telegram_id, name, props, screen, session_id, platform, app_version, client_ts) "
        f"VALUES {placeholders}"
    )


def _event_params(telegram_id: int, event: Dict[str, Any]) -> tuple:
    return (
        int(telegram_id),
        event["name"],
        event["props"],
        event["screen"],
        event["session_id"],
        event["platform"],
        event["app_version"],
        event["client_ts"],
    )


def insert_events(cur, telegram_id: int, events: Sequence[Dict[str, Any]]) -> int:
    """Одним INSERT пишет пачку нормализованных событий (один запрос в транзакции)."""
    if not events:
        return 0
    params: List[Any] = []
    for event in events:
        params.extend(_event_params(telegram_id, event))
    cur.execute(_insert_sql(len(events)), tuple(params))
    return len(events)


def record_event(
    db: Any,
    telegram_id: int,
    name: str,
    props: Optional[Dict[str, Any]] = None,
    *,
    screen: Optional[str] = None,
    session_id: Optional[str] = None,
    platform: Optional[str] = None,
    app_version: Optional[str] = None,
    ts: Optional[int] = None,
) -> None:
    """Пишет одно серверное событие (например, ``payment_paid``).

    ``db`` — psycopg2-соединение или уже открытый курсор. С курсором commit
    остаётся на вызывающем коде; с соединением функция сама коммитит
    транзакцию из одного INSERT. Ошибки пробрасываются: вызывающий оборачивает
    вызов в try/except, чтобы аналитика не ломала основной сценарий.
    """
    event = normalize_event(
        {
            "name": name,
            "props": props,
            "screen": screen,
            "session_id": session_id,
            "platform": platform,
            "app_version": app_version,
            "ts": ts,
        }
    )
    _ensure_once()
    sql = _insert_sql(1)
    params = _event_params(telegram_id, event)

    if hasattr(db, "execute"):
        db.execute(sql, params)
        return

    conn = db
    cur = conn.cursor()
    try:
        cur.execute(sql, params)
        conn.commit()
    finally:
        try:
            cur.close()
        except Exception:  # noqa: BLE001
            pass


# ---------------------------------------------------------------------------
# Сводка: чистые функции агрегации (тестируются без БД)
# ---------------------------------------------------------------------------

def _field(row: Any, key: str, index: int) -> Any:
    if isinstance(row, dict) or hasattr(row, "keys"):
        return row[key]
    return row[index]


def _as_date(value: Any) -> dt.date:
    if isinstance(value, dt.datetime):
        if value.tzinfo is not None:
            value = value.astimezone(dt.timezone.utc)
        return value.date()
    if isinstance(value, dt.date):
        return value
    if isinstance(value, str):
        return dt.date.fromisoformat(value[:10])
    raise ValueError("bad date value")


def compute_retention(
    user_days: Sequence[Any],
    period_start: dt.date,
    period_end: dt.date,
) -> Dict[str, float]:
    """Retention по когорте «первое событие в периоде».

    ``user_days`` — пары ``(telegram_id, дата)`` (уникальные по дням).
    D1 — вернулся на следующий день после первого события (ровно day+1).
    D7 — вернулся на 7-й день или позже (``day >= first_day + 7``).
    Возвращает проценты (0..100) с одним знаком; пустая когорта -> 0.
    """
    days_by_user: Dict[int, set] = {}
    for row in user_days or ():
        try:
            uid = int(_field(row, "telegram_id", 0))
            day = _as_date(_field(row, "day", 1))
        except (TypeError, ValueError, KeyError, IndexError):
            continue
        days_by_user.setdefault(uid, set()).add(day)

    cohort: Dict[int, dt.date] = {}
    for uid, days in days_by_user.items():
        first = min(days)
        if period_start <= first <= period_end:
            cohort[uid] = first

    if not cohort:
        return {"d1": 0, "d7": 0}

    d1_hits = 0
    d7_hits = 0
    for uid, first in cohort.items():
        days = days_by_user[uid]
        if (first + dt.timedelta(days=1)) in days:
            d1_hits += 1
        if any(day >= first + dt.timedelta(days=7) for day in days):
            d7_hits += 1
    total = float(len(cohort))
    return {
        "d1": round(100.0 * d1_hits / total, 1),
        "d7": round(100.0 * d7_hits / total, 1),
    }


def build_summary(
    days: int,
    now: dt.datetime,
    data: Dict[str, Any],
) -> Dict[str, Any]:
    """Собирает итоговый JSON сводки из результатов SQL-запросов.

    ``data`` — словарь с ключами: ``total_users``, ``new_users``,
    ``activity`` ({active_users, events, sessions}), ``daily``,
    ``events``, ``views``, ``funnel``, ``user_days``, ``platforms``,
    ``versions``, ``paid_users``. Строки — dict-подобные или кортежи.
    """
    if now.tzinfo is None:
        now = now.replace(tzinfo=dt.timezone.utc)
    now = now.astimezone(dt.timezone.utc)
    today = now.date()
    start_day = today - dt.timedelta(days=days - 1)

    daily_map: Dict[dt.date, Dict[str, int]] = {}
    for row in data.get("daily") or ():
        try:
            day = _as_date(_field(row, "day", 0))
        except (TypeError, ValueError, KeyError, IndexError):
            continue
        daily_map[day] = {
            "users": int(_field(row, "users", 2)),
            "events": int(_field(row, "events", 1)),
        }
    daily: List[Dict[str, Any]] = []
    day = start_day
    while day <= today:
        item = daily_map.get(day)
        daily.append(
            {
                "date": day.isoformat(),
                "users": item["users"] if item else 0,
                "events": item["events"] if item else 0,
            }
        )
        day += dt.timedelta(days=1)

    activity = data.get("activity") or {}
    totals = {
        "users": int(data.get("total_users") or 0),
        "new_users": int(data.get("new_users") or 0),
        "active_users": int(_field(activity, "active_users", 0)) if activity else 0,
        "events": int(_field(activity, "events", 1)) if activity else 0,
        "sessions": int(_field(activity, "sessions", 2)) if activity else 0,
        "paid_users": int(data.get("paid_users") or 0),
    }

    top_events = [
        {"name": _field(row, "name", 0), "count": int(_field(row, "count", 1))}
        for row in (data.get("events") or ())
        if _field(row, "name", 0) is not None
    ]
    views = [
        {"screen": _field(row, "screen", 0), "count": int(_field(row, "count", 1))}
        for row in (data.get("views") or ())
        if _field(row, "screen", 0) is not None
    ]

    funnel_counts: Dict[str, int] = {step: 0 for step in FUNNEL_STEPS}
    for row in data.get("funnel") or ():
        name = _field(row, "name", 0)
        if name in funnel_counts:
            funnel_counts[name] = int(_field(row, "count", 1))

    platforms = [
        {
            "platform": _field(row, "platform", 0),
            "count": int(_field(row, "count", 1)),
        }
        for row in (data.get("platforms") or ())
        if _field(row, "platform", 0) is not None
    ]
    versions = [
        {"version": _field(row, "version", 0), "count": int(_field(row, "count", 1))}
        for row in (data.get("versions") or ())
        if _field(row, "version", 0) is not None
    ]

    return {
        "days": int(days),
        "generated_at": now.isoformat().replace("+00:00", "Z"),
        "totals": totals,
        "daily": daily,
        "events": top_events,
        "views": views,
        "funnel": funnel_counts,
        "retention": compute_retention(
            data.get("user_days") or (), start_day, today
        ),
        "platforms": platforms,
        "versions": versions,
    }


def _collect_summary_data(cur, start_dt: dt.datetime) -> Dict[str, Any]:
    """Выполняет запросы сводки и возвращает сырые данные для build_summary."""
    cur.execute(SQL_TOTAL_USERS)
    row = cur.fetchone()
    total_users = int(_field(row, "n", 0)) if row else 0

    cur.execute(SQL_NEW_USERS, (start_dt,))
    row = cur.fetchone()
    new_users = int(_field(row, "n", 0)) if row else 0

    cur.execute(SQL_ACTIVITY, (start_dt,))
    row = cur.fetchone()
    activity = {
        "active_users": int(_field(row, "active_users", 0)) if row else 0,
        "events": int(_field(row, "events", 1)) if row else 0,
        "sessions": int(_field(row, "sessions", 2)) if row else 0,
    }

    cur.execute(SQL_DAILY, (start_dt,))
    daily = cur.fetchall() or []

    cur.execute(SQL_TOP_EVENTS, (start_dt,))
    events = cur.fetchall() or []

    cur.execute(SQL_TOP_VIEWS, (start_dt,))
    views = cur.fetchall() or []

    cur.execute(SQL_FUNNEL, (start_dt, list(FUNNEL_STEPS)))
    funnel = cur.fetchall() or []

    cur.execute(SQL_USER_DAYS)
    user_days = cur.fetchall() or []

    cur.execute(SQL_PLATFORMS, (start_dt,))
    platforms = cur.fetchall() or []

    cur.execute(SQL_VERSIONS, (start_dt,))
    versions = cur.fetchall() or []

    cur.execute(SQL_PAID_USERS)
    row = cur.fetchone()
    paid_users = int(_field(row, "n", 0)) if row else 0

    return {
        "total_users": total_users,
        "new_users": new_users,
        "activity": activity,
        "daily": daily,
        "events": events,
        "views": views,
        "funnel": funnel,
        "user_days": user_days,
        "platforms": platforms,
        "versions": versions,
        "paid_users": paid_users,
    }


def get_summary(
    days: int = DEFAULT_DAYS,
    now: Optional[dt.datetime] = None,
) -> Dict[str, Any]:
    """Собирает сводку из БД. ``now`` можно передать в тестах."""
    days = int(days)
    if days < 1 or days > MAX_DAYS:
        raise ValueError(f"days must be between 1 and {MAX_DAYS}")
    moment = now or dt.datetime.now(dt.timezone.utc)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=dt.timezone.utc)
    moment = moment.astimezone(dt.timezone.utc)
    start_day = moment.date() - dt.timedelta(days=days - 1)
    start_dt = dt.datetime.combine(start_day, dt.time.min, tzinfo=dt.timezone.utc)

    _ensure_once()
    # Каждая команда — отдельная автокоммит-транзакция: Neon не любит больше
    # трёх запросов в одной транзакции, а сводке их нужно около десяти.
    with _connection() as conn:
        conn.autocommit = True
        try:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                data = _collect_summary_data(cur, start_dt)
        finally:
            try:
                conn.autocommit = False
            except Exception:  # noqa: BLE001
                pass
    return build_summary(days, moment, data)


# ---------------------------------------------------------------------------
# Текст для Telegram-бота
# ---------------------------------------------------------------------------

def _fmt_pct(value: Any) -> str:
    try:
        number = float(value)
    except (TypeError, ValueError):
        number = 0.0
    if abs(number - round(number)) < 1e-9:
        return f"{int(round(number))}%"
    return f"{number:.1f}%"


def format_summary_text(summary: Dict[str, Any]) -> str:
    """Текст сводки для бота (HTML-разметка, экранирование динамики)."""
    days = int(summary.get("days", DEFAULT_DAYS))
    totals = summary.get("totals") or {}
    funnel = summary.get("funnel") or {}
    retention = summary.get("retention") or {}

    lines: List[str] = [f"📊 <b>Аналитика за {days} дн.</b>", ""]
    lines.append(
        "👥 Пользователи: всего {users}, новых за {days} дн: {new}, активных: {active}".format(
            users=int(totals.get("users", 0)),
            days=days,
            new=int(totals.get("new_users", 0)),
            active=int(totals.get("active_users", 0)),
        )
    )
    lines.append(
        f"📌 События: {int(totals.get('events', 0))}, "
        f"сессий: {int(totals.get('sessions', 0))}"
    )
    lines.append(
        f"💳 С активной подпиской: {int(totals.get('paid_users', 0))}"
    )
    lines.append("")

    lines.append("🖥 Топ экранов:")
    views = summary.get("views") or []
    if views:
        for item in views[:7]:
            lines.append(
                f"• {html.escape(str(item.get('screen', '—')))} — "
                f"{int(item.get('count', 0))}"
            )
    else:
        lines.append("• пока пусто")
    lines.append("")

    app_open = int(funnel.get("app_open", 0))
    onboarding = int(funnel.get("onboarding_done", 0))
    conversion = (100.0 * onboarding / app_open) if app_open else 0.0
    lines.append(
        "🧭 Воронка: "
        f"app_open {app_open} → onboarding_done {onboarding} "
        f"({_fmt_pct(conversion)}) → "
        f"paywall_shown {int(funnel.get('paywall_shown', 0))} → "
        f"checkout_open {int(funnel.get('checkout_open', 0))} → "
        f"payment_paid {int(funnel.get('payment_paid', 0))}"
    )
    lines.append("")
    lines.append(
        "🔁 Retention: D1 {d1}, D7 {d7}".format(
            d1=_fmt_pct(retention.get("d1", 0)),
            d7=_fmt_pct(retention.get("d7", 0)),
        )
    )
    lines.append("")

    platforms = summary.get("platforms") or []
    if platforms:
        lines.append(
            "📱 Платформы: "
            + ", ".join(
                f"{html.escape(str(p.get('platform', '—')))} — {int(p.get('count', 0))}"
                for p in platforms[:5]
            )
        )
    else:
        lines.append("📱 Платформы: пока пусто")

    versions = summary.get("versions") or []
    if versions:
        lines.append(
            "🏷 Версии: "
            + ", ".join(
                f"{html.escape(str(v.get('version', '—')))} — {int(v.get('count', 0))}"
                for v in versions[:5]
            )
        )
    else:
        lines.append("🏷 Версии: пока пусто")

    text = "\n".join(lines)
    if len(text) > MAX_SUMMARY_TEXT:
        # Режем по строкам, чтобы не порвать HTML-теги и сущности.
        kept: List[str] = []
        size = 0
        for line in lines:
            if size + len(line) + 1 > MAX_SUMMARY_TEXT - 1:
                break
            kept.append(line)
            size += len(line) + 1
        text = "\n".join(kept).rstrip() + "…"
    return text


def summary_text(days: int = DEFAULT_DAYS) -> str:
    """Сводка за ``days`` дней текстом для Telegram-бота (1..90)."""
    try:
        days_int = int(days)
    except (TypeError, ValueError):
        raise ValueError(f"days must be an integer from 1 to {MAX_DAYS}")
    if days_int < 1 or days_int > MAX_DAYS:
        raise ValueError(f"days must be from 1 to {MAX_DAYS}")
    return format_summary_text(get_summary(days_int))


# ---------------------------------------------------------------------------
# Аутентификация
# ---------------------------------------------------------------------------

async def require_identity(request: Request):
    """Единая проверка пользователя, как у остального API (ленивый импорт main)."""
    import main as main_module

    return await main_module.current_identity(
        request,
        x_telegram_init_data=request.headers.get("X-Telegram-Init-Data"),
        x_app_token=request.headers.get("X-App-Token"),
    )


async def require_moderator(request: Request):
    """Только админ/модератор (MODERATOR_IDS в main), как у остальных модераций."""
    import main as main_module

    identity = await main_module.current_identity(
        request,
        x_telegram_init_data=request.headers.get("X-Telegram-Init-Data"),
        x_app_token=request.headers.get("X-App-Token"),
    )
    return await main_module.require_moderator(request, identity)


def _reserve_event_budget(key: str, count: int) -> None:
    """Списывает count токенов событий; не хватило — стандартная ошибка 429."""
    for _ in range(count):
        if not _EVENTS_COUNT_LIMITER.allow(key):
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests",
            )


# ---------------------------------------------------------------------------
# Эндпоинты
# ---------------------------------------------------------------------------

@router.post("/events")
async def post_events(
    request: Request,
    payload: Any = Body(...),
) -> Dict[str, Any]:
    """Принимает пачку событий (1..50) от текущего пользователя."""
    telegram_id, _ = await require_identity(request)
    key = f"analytics:{telegram_id}"
    await security.enforce_rate_limit(_EVENTS_REQ_LIMITER, request, key=key)

    try:
        events = parse_events_payload(payload)
    except EventLimitError as exc:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=str(exc),
        )
    except EventError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        )

    _reserve_event_budget(key, len(events))

    try:
        _ensure_once()
        with _connection() as conn, _cursor(conn) as cur:
            insert_events(cur, telegram_id, events)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001 — БД не должна давать 500-стек
        logger.warning(
            "analytics_events: не удалось сохранить (%s)", type(exc).__name__
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Analytics storage is unavailable",
        )

    return {"ok": True, "accepted": len(events)}


@router.get("/summary")
async def analytics_summary(
    request: Request,
    days: int = Query(default=DEFAULT_DAYS, ge=1, le=MAX_DAYS),
) -> Dict[str, Any]:
    """Сводка по продукту за N дней. Только админ/модератор."""
    await require_moderator(request)
    try:
        return await asyncio.to_thread(get_summary, days)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "analytics: не удалось собрать сводку (%s)", type(exc).__name__
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Analytics storage is unavailable",
        )
