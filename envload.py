"""Загрузка .env без внешних зависимостей.

Зачем свой загрузчик, а не python-dotenv
========================================
Меньше зависимостей — меньше поверхность атаки и нечего обновлять.
Нужна ровно одна функция: прочитать KEY=VALUE и положить в os.environ,
не перетирая уже заданные переменные (приоритет у настоящего окружения —
так работает любой деплой на Render/Heroku/Vercel).

Безопасность
============
* Не поддерживаем подстановку `${...}` — незачем, она же источник утечек.
* Не исполняем код: файл читается как текст.
* Если файла нет — молча выходим: в проде переменные приходят из окружения.
* Права на файл не меняем, но предупреждаем, если он читаем всем (Unix).
"""

from __future__ import annotations

import logging
import os
import re
import stat
from pathlib import Path
from typing import Dict, Optional

logger = logging.getLogger("axiom.env")

_LINE_RE = re.compile(r"^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$")


def parse_env(text: str) -> Dict[str, str]:
    """Разбирает содержимое .env. Возвращает только валидные пары."""
    result: Dict[str, str] = {}
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        # поддержка «export KEY=VALUE»
        if line.startswith("export "):
            line = line[7:].lstrip()

        match = _LINE_RE.match(line)
        if not match:
            continue
        key, value = match.group(1), match.group(2).strip()

        # снимаем кавычки, если значение в них целиком
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        else:
            # незакавыченное значение: комментарий после # с пробелом перед ним
            hash_pos = value.find(" #")
            if hash_pos != -1:
                value = value[:hash_pos].rstrip()

        result[key] = value
    return result


def load_env(path: Optional[Path] = None, override: bool = False) -> Dict[str, str]:
    """Читает .env и выставляет переменные.

    override=False (по умолчанию): настоящие переменные окружения главнее —
    на сервере настройки приходят именно оттуда.
    """
    env_path = path or Path(__file__).parent / ".env"
    if not env_path.is_file():
        return {}

    try:
        # предупреждаем, если файл с секретами доступен на чтение всем
        mode = env_path.stat().st_mode
        if os.name == "posix" and mode & (stat.S_IRWXG | stat.S_IRWXO):
            logger.warning(
                "%s доступен на чтение группе/всем — выполните chmod 600", env_path.name
            )
        # encoding="utf-8-sig" — снимаем BOM, если файл сохранён Windows-
        # редактором (Notepad, PowerShell Set-Content -Encoding utf8). Без этого
        # первая переменная читается как '\ufeffBOT_TOKEN' и молча теряется.
        text = env_path.read_text(encoding="utf-8-sig")
    except OSError as e:
        logger.error("не удалось прочитать %s: %s", env_path, e)
        return {}

    values = parse_env(text)
    applied = {}
    for key, value in values.items():
        if override or key not in os.environ or os.environ[key] == "":
            os.environ[key] = value
            applied[key] = value
    return applied


def load_env_or_die() -> None:
    """Для bot.py: .env подгружается, но его отсутствие не фатально —
    переменные могут прийти из окружения."""
    try:
        applied = load_env()
        if applied:
            logger.info("загружено из .env: %d переменных", len(applied))
    except Exception:
        logger.exception(".env не загружен (продолжаем с окружением)")


# ---------------------------------------------------------------------------
# Подключение к PostgreSQL
# ---------------------------------------------------------------------------

def normalize_db_url(url: str) -> str:
    """Чистит строку подключения от параметров, которые ломают psycopg2.

    Neon по умолчанию добавляет `channel_binding=require`. libpq 2.x его
    не поддерживает и обрывает соединение с «server closed the connection
    unexpectedly». Проще убрать — шифрование обеспечивает sslmode=require.
    """
    if not url:
        return url
    cleaned = url.replace("&channel_binding=require", "")
    cleaned = cleaned.replace("?channel_binding=require&", "?")
    cleaned = cleaned.replace("?channel_binding=require", "")
    # если параметров не осталось — убираем висящий ?
    if cleaned.endswith("?"):
        cleaned = cleaned[:-1]
    return cleaned


def db_connect(url: str, connect_timeout: int = 20):
    """Единая точка подключения к БД: чистит URL и ставит таймаут.

    Таймаут важен: без него зависшее соединение навсегда блокирует процесс.
    """
    import psycopg2

    return psycopg2.connect(
        normalize_db_url(url), connect_timeout=connect_timeout
    )
