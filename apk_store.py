"""Хранилище APK-файла в PostgreSQL.

Зачем
=====
Репозиторий фронтенда может быть приватным, а GitHub Releases приватного
репозитория отдают файлы только с авторизацией. Поэтому APK храним у себя:
CI заливает его админ-эндпоинтом, а публичный ``GET /api/app/apk`` и бот
читают из таблицы ``app_apk``.

В таблице всегда не больше одной строки (``id = 1``): новая сборка
перезаписывает предыдущую, поэтому «вечная» ссылка не меняется от версии
к версии и старый файл не копится в базе.

Подключение к БД — общее с остальным бэкендом (``subscriptions.connection``
и ``subscriptions.cursor``), своего пула здесь нет. Если БД недоступна,
``ensure_table_safe`` только пишет предупреждение: сервис должен подняться,
а таблица создастся при следующем старте или при первой записи.
"""

from __future__ import annotations

import logging
from typing import Optional

import subscriptions

logger = logging.getLogger("axiom.apk_store")

#: Ограничение размера APK на стороне API (Telegram принимает до 50 МБ,
#: поэтому при загрузке держим запас).
MAX_APK_BYTES = 60 * 1024 * 1024

#: Имя файла по умолчанию: так APK назывался и в GitHub Release.
DEFAULT_APK_FILENAME = "app-latest.apk"

SQL_CREATE_TABLE = """
CREATE TABLE IF NOT EXISTS app_apk (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version TEXT NOT NULL,
    filename TEXT NOT NULL,
    size BIGINT NOT NULL,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    data BYTEA NOT NULL
)
"""

SQL_UPSERT_APK = """
INSERT INTO app_apk (id, version, filename, size, uploaded_at, data)
VALUES (1, %s, %s, %s, NOW(), %s)
ON CONFLICT (id) DO UPDATE
SET version = EXCLUDED.version,
    filename = EXCLUDED.filename,
    size = EXCLUDED.size,
    uploaded_at = NOW(),
    data = EXCLUDED.data
"""

SQL_SELECT_APK = (
    "SELECT version, filename, size, uploaded_at, data "
    "FROM app_apk WHERE id = 1"
)

SQL_SELECT_META = (
    "SELECT version, filename, size, uploaded_at FROM app_apk WHERE id = 1"
)


def _connection():
    """Соединение с БД через общий механизм проекта.

    Тестовые заглушки иногда принимают ``connection()`` без аргументов,
    поэтому TypeError откатывается к вызову без таймаута — как в
    ``app_version._fast_connection``.
    """
    try:
        return subscriptions.connection(timeout=20)
    except TypeError:
        return subscriptions.connection()


def _row_value(row, key: str, index: int):
    """Достаёт поле строки из dict-курсора или обычного кортежа."""
    try:
        return row[key]
    except (KeyError, TypeError, IndexError):
        return row[index]


def _safe_filename(filename: str) -> str:
    """Имя файла без пути и переводов строк — его отдаём в заголовке."""
    name = (filename or "").strip().replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(ch for ch in name if ch not in '\r\n"')
    if not name:
        return DEFAULT_APK_FILENAME
    return name[:255]


def ensure_table_safe() -> bool:
    """Идемпотентно создаёт ``app_apk``; ошибка БД не роняет сервис."""
    try:
        with _connection() as conn, subscriptions.cursor(conn) as cur:
            cur.execute(SQL_CREATE_TABLE)
        return True
    except Exception as exc:  # noqa: BLE001 — старт не должен падать
        logger.warning(
            "app_apk: инициализация отложена (%s)", type(exc).__name__
        )
        return False


def save_apk(data: bytes, version: str, filename: str) -> None:
    """Сохраняет APK, перезаписывая единственную строку ``id = 1``.

    ``version`` — строгий semver (валидирует вызывающий код), ``filename`` —
    имя, которое увидит пользователь в Content-Disposition. Пустой файл
    сохранять бессмысленно, поэтому это ошибка вызывающего кода.
    """
    raw = bytes(data or b"")
    if not raw:
        raise ValueError("Пустой APK")
    safe_version = (version or "").strip()
    if not safe_version:
        raise ValueError("Не указана версия APK")
    name = _safe_filename(filename)

    with _connection() as conn, subscriptions.cursor(conn) as cur:
        # Таблица может отсутствовать, если стартовая инициализация не
        # успела (БД поднялась позже) — создаём перед записью.
        cur.execute(SQL_CREATE_TABLE)
        cur.execute(
            SQL_UPSERT_APK, (safe_version, name, len(raw), raw)
        )
        # Новая сборка делает Telegram-кеш file_id бота устаревшим:
        # сбрасываем его, чтобы следующий запрос APK скачал свежий файл.
        cur.execute(
            "CREATE TABLE IF NOT EXISTS app_settings ("
            "key TEXT PRIMARY KEY, value TEXT NOT NULL, "
            "updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"
        )
        cur.execute(
            "DELETE FROM app_settings WHERE key IN "
            "('apk_file_id', 'apk_file_version')"
        )


def _fetch_apk(select_sql: str) -> Optional[dict]:
    """Читает строку APK (или ``None``, если файла ещё нет)."""
    with _connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute(select_sql)
        row = cur.fetchone()
    if not row:
        return None
    return row


def load_apk() -> Optional[dict]:
    """Возвращает метаданные и байты APK: ``None``, если файл не залит."""
    row = _fetch_apk(SQL_SELECT_APK)
    if row is None:
        return None
    return {
        "version": str(_row_value(row, "version", 0)),
        "filename": _safe_filename(
            str(_row_value(row, "filename", 1) or DEFAULT_APK_FILENAME)
        ),
        "size": int(_row_value(row, "size", 2) or 0),
        "uploaded_at": _row_value(row, "uploaded_at", 3),
        "data": bytes(_row_value(row, "data", 4) or b""),
    }


def apk_meta() -> Optional[dict]:
    """Метаданные без байтов — для диагностики и админских проверок."""
    row = _fetch_apk(SQL_SELECT_META)
    if row is None:
        return None
    return {
        "version": str(_row_value(row, "version", 0)),
        "filename": _safe_filename(
            str(_row_value(row, "filename", 1) or DEFAULT_APK_FILENAME)
        ),
        "size": int(_row_value(row, "size", 2) or 0),
        "uploaded_at": _row_value(row, "uploaded_at", 3),
    }
