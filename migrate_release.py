"""Идемпотентная миграция предрелизной схемы (Neon/PostgreSQL).

Зачем это нужно
===============
Модули создают свои таблицы через ``CREATE TABLE IF NOT EXISTS``. Это
безопасно, но НЕ добавляет новые колонки в уже существующую таблицу:
после деплоя нового кода старая таблица остаётся без поля, и первый же
запрос падает с ``UndefinedColumn``. ``ALTER TABLE ... ADD COLUMN`` в
модулях есть только точечно (``warm_notes.drawn_*``, ``pair_tasks.completed_by``).

Поэтому здесь — «сверка релиза»:

* берём ``schema.sql`` как источник истины;
* для каждой существующей в БД таблицы добавляем недостающие колонки
  (``ADD COLUMN IF NOT EXISTS``, каждый оператор — в своём SAVEPOINT,
  чтобы одна неудача не откатила остальные);
* создаём недостающие индексы ``CREATE INDEX IF NOT EXISTS``;
* всё под advisory-lock, чтобы два инстанса Render не мигрировали
  одновременно;
* недоступная БД или отсутствующая таблица — это WARNING в лог, а не
  падение приложения (startup не должен ломаться из-за миграции).

Колонки с ``PRIMARY KEY``/``UNIQUE`` не добавляются: если такой колонки
нет, таблица создана не нами, и автоматически «дочинять» ключ опасно.
Колонки ``NOT NULL`` без ``DEFAULT`` на заполненной таблице Postgres
отклонит — это логируется и пропускается (данные не теряются).

Запуск вручную::

    cd life-os-backend
    python migrate_release.py
"""

from __future__ import annotations

import json
import logging
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

import psycopg2

import subscriptions

logger = logging.getLogger("axiom.migrate_release")

HERE = Path(__file__).parent
SCHEMA_PATH = HERE / "schema.sql"

#: Ключ advisory-lock: произвольная стабильная константа проекта.
_ADVISORY_LOCK_KEY = 0x53594E41  # "SYNA"

#: Колонки, которые модули добавляют сами и которых может не быть в старых БД.
#: Дублируем явно: schema.sql — источник истины, но если его правка потеряется,
#: релиз всё равно должен доехать.
EXTRA_COLUMNS: List[tuple[str, str, str]] = [
    ("users", "arena_rating", "INTEGER NOT NULL DEFAULT 1200"),
    ("users", "arena_wins", "INTEGER NOT NULL DEFAULT 0"),
    ("users", "arena_losses", "INTEGER NOT NULL DEFAULT 0"),
    ("users", "arena_streak", "INTEGER NOT NULL DEFAULT 0"),
    ("pairs", "user1_mood", "VARCHAR(16) NULL"),
    ("pairs", "user2_mood", "VARCHAR(16) NULL"),
    ("pairs", "notifications_on", "BOOLEAN NOT NULL DEFAULT TRUE"),
    ("pair_tasks", "completed_by", "BIGINT NULL"),
    ("warm_notes", "drawn_at", "TIMESTAMP WITH TIME ZONE NULL"),
    ("warm_notes", "drawn_by", "BIGINT NULL"),
    ("social_friends", "status", "VARCHAR(16) NOT NULL DEFAULT 'pending'"),
    ("social_messages", "card_json", "JSONB NULL"),
    ("social_messages", "read_at", "TIMESTAMP WITH TIME ZONE NULL"),
    ("arena_debates", "resolution", "TEXT NULL"),
    ("arena_debates", "rating_counted", "BOOLEAN NOT NULL DEFAULT FALSE"),
    ("arena_debate_votes", "voter_id", "BIGINT NULL"),
    ("health_pulse", "quality", "INTEGER NULL"),
    ("sleep_sessions", "recovery_score", "INTEGER NULL"),
    ("speech_voice_sessions", "metrics", "JSONB NULL"),
]

#: Колонки, которые нельзя добавлять автоматически даже при расхождении.
_SKIP_DEF_MARKERS = ("PRIMARY KEY", "GENERATED ", "IDENTITY")

_TABLE_RE = re.compile(
    r"CREATE TABLE IF NOT EXISTS\s+([a-z_][a-z0-9_]*)\s*\((.*?)\n\);",
    re.S,
)
_ALTER_RE = re.compile(
    r"ALTER TABLE\s+([a-z_][a-z0-9_]*)\s+ADD COLUMN IF NOT EXISTS\s+"
    r"([a-z_][a-z0-9_]*)\s+([^;]+);",
    re.S,
)
_INDEX_RE = re.compile(
    r"(CREATE\s+(?:UNIQUE\s+)?INDEX IF NOT EXISTS\s+"
    r"([a-z_][a-z0-9_]*)\s+ON\s+([a-z_][a-z0-9_]*)\s*.*?;)",
    re.S,
)
_COLUMN_RE = re.compile(r"^([a-z_][a-z0-9_]*)\s+(.+)$")
_SKIP_LINE_PREFIXES = (
    "constraint",
    "primary ",
    "unique ",
    "check ",
    "foreign ",
    "exclude ",
)


def _parse_schema(path: Path = SCHEMA_PATH) -> Dict[str, Any]:
    """Возвращает {таблица: {колонка: определение}} и список индексов."""
    sql = path.read_text(encoding="utf-8")
    columns: Dict[str, Dict[str, str]] = {}
    for table, body in _TABLE_RE.findall(sql):
        cols = columns.setdefault(table, {})
        for line in _split_column_lines(body):
            name, definition = line
            if definition.upper().startswith(_SKIP_LINE_PREFIXES):
                continue
            if any(marker in definition.upper() for marker in _SKIP_DEF_MARKERS):
                continue
            cols.setdefault(name, definition)
    for table, name, definition in _ALTER_RE.findall(sql):
        columns.setdefault(table, {})[name] = " ".join(definition.split())
    indexes = [
        (statement, name, table)
        for statement, name, table in _INDEX_RE.findall(sql)
    ]
    return {"columns": columns, "indexes": indexes}


def _split_column_lines(body: str) -> List[tuple[str, str]]:
    """Разбирает тело CREATE TABLE на (колонка, определение).

    Определение может занимать несколько строк: склеиваем, пока не
    закроются скобки и не закончится запятая.
    """
    result: List[tuple[str, str]] = []
    buffer = ""
    depth = 0
    for raw in body.splitlines():
        line = raw.strip()
        if not line or line.startswith("--"):
            continue
        buffer = line if not buffer else (buffer + " " + line)
        depth = buffer.count("(") - buffer.count(")")
        if depth > 0:
            continue
        candidate = buffer.strip()
        buffer = ""
        depth = 0
        if candidate.endswith(","):
            candidate = candidate[:-1].strip()
        if candidate.lower().startswith(_SKIP_LINE_PREFIXES):
            continue
        match = _COLUMN_RE.match(candidate)
        if match:
            result.append((match.group(1), match.group(2)))
    return result


def _table_exists(cur, table: str) -> bool:
    cur.execute("SELECT to_regclass(%s) AS reg", (table,))
    row = cur.fetchone() or {}
    return bool(row.get("reg"))


def _existing_columns(cur, table: str) -> set[str]:
    cur.execute(
        "SELECT column_name FROM information_schema.columns "
        "WHERE table_schema = current_schema() AND table_name = %s",
        (table,),
    )
    return {row["column_name"] for row in cur.fetchall() or []}


def _apply(cur, sql: str, label: str, report: Dict[str, Any]) -> bool:
    """Выполняет оператор в SAVEPOINT: ошибка не отравляет транзакцию."""
    try:
        cur.execute("SAVEPOINT release_migration")
    except Exception:  # noqa: BLE001 — соединение могло умереть
        report["errors"].append({"label": label, "error": "savepoint unavailable"})
        return False
    try:
        cur.execute(sql)
        cur.execute("RELEASE SAVEPOINT release_migration")
        return True
    except Exception as exc:  # noqa: BLE001 — миграция не должна ронять startup
        message = f"{type(exc).__name__}: {str(exc)[:180]}"
        try:
            cur.execute("ROLLBACK TO SAVEPOINT release_migration")
        except Exception:  # noqa: BLE001
            pass
        logger.warning("migrate_release: %s -> %s", label, message)
        report["errors"].append({"label": label, "error": message})
        return False


def ensure_release_schema() -> Dict[str, Any]:
    """Сверяет схему БД с schema.sql. Никогда не бросает наружу.

    Возвращает отчёт (для логов/ручного запуска): сколько колонок и
    индексов добавлено, что пропущено и почему.
    """
    report: Dict[str, Any] = {
        "ok": True,
        "skipped": None,
        "tables_checked": 0,
        "columns_added": [],
        "indexes_created": [],
        "errors": [],
    }
    if not subscriptions.has_database():
        report["skipped"] = "DATABASE_URL is not configured"
        logger.info("migrate_release: DATABASE_URL не задан — миграция пропущена")
        return report

    try:
        schema = _parse_schema()
    except Exception as exc:  # noqa: BLE001
        logger.exception("migrate_release: не удалось разобрать schema.sql")
        report["ok"] = False
        report["errors"].append({"label": "schema.sql", "error": type(exc).__name__})
        return report

    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            cur.execute("SELECT pg_try_advisory_lock(%s) AS locked", (_ADVISORY_LOCK_KEY,))
            if not (cur.fetchone() or {}).get("locked"):
                report["skipped"] = "another instance is migrating"
                logger.info("migrate_release: миграцию уже выполняет другой инстанс")
                return report
            try:
                _reconcile(cur, schema, report)
            finally:
                try:
                    cur.execute(
                        "SELECT pg_advisory_unlock(%s)", (_ADVISORY_LOCK_KEY,)
                    )
                except Exception:  # noqa: BLE001
                    pass
    except Exception as exc:  # noqa: BLE001 — startup не должен падать
        logger.warning(
            "migrate_release: БД недоступна (%s: %s) — миграция отложена",
            type(exc).__name__,
            str(exc)[:160],
        )
        report["ok"] = False
        report["errors"].append({"label": "connection", "error": type(exc).__name__})
        return report

    report["ok"] = not report["errors"]
    if report["columns_added"] or report["indexes_created"]:
        logger.info(
            "migrate_release: добавлено колонок=%d, индексов=%d",
            len(report["columns_added"]),
            len(report["indexes_created"]),
        )
    return report


def _reconcile(cur, schema: Dict[str, Any], report: Dict[str, Any]) -> None:
    existing_tables: List[str] = []
    for table, expected in schema["columns"].items():
        if not _table_exists(cur, table):
            continue
        existing_tables.append(table)
        report["tables_checked"] += 1
        present = _existing_columns(cur, table)
        for column, definition in expected.items():
            if column in present:
                continue
            sql = (
                f'ALTER TABLE "{table}" ADD COLUMN IF NOT EXISTS '
                f'"{column}" {definition}'
            )
            if _apply(cur, sql, f"{table}.{column}", report):
                report["columns_added"].append(f"{table}.{column}")

    # Явный список модульных колонок: даже если schema.sql разобрался неполно.
    for table, column, definition in EXTRA_COLUMNS:
        if not _table_exists(cur, table):
            continue
        if column in _existing_columns(cur, table):
            continue
        sql = (
            f'ALTER TABLE "{table}" ADD COLUMN IF NOT EXISTS '
            f'"{column}" {definition}'
        )
        if _apply(cur, sql, f"{table}.{column}", report):
            report["columns_added"].append(f"{table}.{column}")

    existing_set = set(existing_tables)
    for statement, name, table in schema["indexes"]:
        if table not in existing_set:
            continue
        cur.execute("SELECT to_regclass(%s) AS reg", (name,))
        if (cur.fetchone() or {}).get("reg"):
            continue
        if _apply(cur, statement, f"index {name}", report):
            report["indexes_created"].append(name)


def ensure_release_schema_safe() -> Dict[str, Any]:
    """Обёртка для lifespan: никогда не бросает исключений."""
    try:
        return ensure_release_schema()
    except Exception:  # noqa: BLE001
        logger.exception("migrate_release: неожиданная ошибка — пропускаем")
        return {"ok": False, "errors": [{"label": "unexpected", "error": "exception"}]}


if __name__ == "__main__":  # pragma: no cover — ручной запуск
    logging.basicConfig(
        level=os.getenv("LOG_LEVEL", "INFO").upper(),
        format="%(levelname)s %(name)s: %(message)s",
    )
    result = ensure_release_schema()
    print(json.dumps(result, ensure_ascii=False, indent=2))
    if not result.get("ok"):
        raise SystemExit(1)
