"""Вход в приложение по коду из Telegram-бота (device link).

Зачем это нужно
===============
В APK нет Telegram WebApp, поэтому `initData` взять неоткуда — приложение
оставалось на экране «СЕРВЕР НЕ ОТВЕТИЛ». Схема входа:

1. приложение просит код (`POST /auth/device/start`) и показывает deep-link
   на бота;
2. человек открывает бота, тот подтверждает код своим `telegram_id`;
3. приложение опрашивает `/auth/device/poll` и получает одноразовый токен.

Токен — это самостоятельный секрет: сервер хранит только его SHA-256.
Хеш без соли здесь достаточен, потому что сам токен — 32 случайных байта
(`secrets.token_urlsafe`), перебрать его нельзя. Пароли так хранить нельзя,
но токены — можно и нужно: утечка дампа не даёт войти.

Код живёт 10 минут и одноразовый. `telegram_id` в коде появляется только
после подтверждения в боте — до этого опрос возвращает `pending`.
"""

from __future__ import annotations

import hashlib
import logging
import os
import secrets
from typing import Optional

import psycopg2

import subscriptions

logger = logging.getLogger("axiom.device_auth")

#: Алфавит без визуально похожих символов (0/O, 1/I). Код диктуют
#: глазами с экрана телефона, поэтому такие пары — источник ошибок.
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

#: Длина кода: 32^8 ~ 1.1e12 вариантов. С учётом TTL и rate limit
#: подобрать перебором нереально.
CODE_LENGTH = 8

#: Сколько живёт код. 10 минут — человек успевает открыть Telegram,
#: а «висящий» код не остаётся рабочим навсегда.
CODE_TTL_SECONDS = 600

#: Сколько случайных байт в токене. 32 байта = 256 бит энтропии.
TOKEN_BYTES = 32

STATUS_PENDING = "pending"
STATUS_OK = "ok"
STATUS_EXPIRED = "expired"
STATUS_UNKNOWN = "unknown"

SQL_CREATE_CODES = """
CREATE TABLE IF NOT EXISTS app_login_codes (
    code TEXT PRIMARY KEY,
    telegram_id BIGINT NULL,
    first_name TEXT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    consumed_at TIMESTAMP WITH TIME ZONE NULL
)
"""

SQL_CREATE_TOKENS = """
CREATE TABLE IF NOT EXISTS app_tokens (
    token_hash TEXT PRIMARY KEY,
    telegram_id BIGINT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMP WITH TIME ZONE NULL
)
"""


class BotUsernameMissing(RuntimeError):
    """Не задан username бота — deep-link собрать невозможно.

    Это ошибка настройки (503), а не пользователя: без имени бота
    приложение не сможет показать ссылку, по которой надо перейти.
    """


def bot_username() -> str:
    """Username бота для deep-link: APP_BOT_USERNAME, иначе BOT_USERNAME.

    `APP_BOT_USERNAME` — отдельная переменная, потому что API может жить
    в другом сервисе, чем воркер бота, и имя бота там не всегда задано.
    Ведущий `@` снимаем: Telegram не принимает его в ссылке.
    """
    name = (
        (os.getenv("APP_BOT_USERNAME") or "").strip()
        or (os.getenv("BOT_USERNAME") or "").strip()
    ).lstrip("@")
    if not name:
        raise BotUsernameMissing("bot username is not configured")
    return name


def generate_code(length: int = CODE_LENGTH) -> str:
    """Случайный код из алфавита без похожих символов.

    `secrets.choice`, а не `random`: код — это учётные данные, и
    предсказуемый ГПСЧ позволил бы вычислить следующий код по прошлым.
    """
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(length))


def normalize_code(raw: object) -> str:
    """Приводит код к каноническому виду: без пробелов, в верхнем регистре.

    Человек может ввести код руками или он придёт в deep-link как есть,
    поэтому регистр не должен иметь значения.
    """
    if not isinstance(raw, str):
        return ""
    return raw.strip().upper()


def hash_token(token: str) -> str:
    """SHA-256 токена — в таком виде он лежит в БД."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


#: Схему проверяем один раз за жизнь процесса. `CREATE TABLE IF NOT EXISTS`
#: на каждом запросе — это два лишних round-trip к БД в горячем пути
#: `current_identity`, а таблицы за время работы процесса никто не удаляет.
_schema_ready = False


def ensure_schema(cur) -> None:
    """Создаёт таблицы лениво (как app_settings в app_version).

    Миграции в проекте не отдельным шагом, а при первом обращении:
    так новая версия поднимается без ручного прогона схемы, а на пустой
    базе эндпоинт работает сразу.
    """
    global _schema_ready
    if _schema_ready:
        return
    cur.execute(SQL_CREATE_CODES)
    cur.execute(SQL_CREATE_TOKENS)
    # Колонку добавили позже: на существующей базе CREATE TABLE её не создаст.
    cur.execute("ALTER TABLE app_login_codes ADD COLUMN IF NOT EXISTS first_name TEXT")
    _schema_ready = True


def create_code() -> str:
    """Выдаёт код и сохраняет его со сроком жизни. Возвращает код."""
    last_error: Optional[Exception] = None
    # Коллизия на 32^8 практически исключена, но если случится — просто
    # возьмём другой код, а не будем отдавать пользователю 500.
    for _ in range(5):
        code = generate_code()
        try:
            with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
                ensure_schema(cur)
                cur.execute(
                    """
                    INSERT INTO app_login_codes (code, expires_at)
                    VALUES (%s, NOW() + (%s * INTERVAL '1 second'))
                    """,
                    (code, CODE_TTL_SECONDS),
                )
            return code
        except psycopg2.IntegrityError as exc:  # code PRIMARY KEY
            last_error = exc
            continue
    logger.error("не удалось создать код входа: %s", type(last_error).__name__)
    raise subscriptions.StorageError("cannot create login code")


def confirm_code(raw_code: str, telegram_id: int, first_name: str = "") -> bool:
    """Подтверждает код от имени пользователя бота.

    Условие `telegram_id IS NULL OR telegram_id = %s` делает подтверждение
    идемпотентным для одного и того же человека и «первый победил» для
    разных: второй человек не может перехватить уже подтверждённый код
    и получить чужой токен.
    """
    code = normalize_code(raw_code)
    if not code or not isinstance(telegram_id, int) or telegram_id <= 0:
        return False
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        ensure_schema(cur)
        cur.execute(
            """
            UPDATE app_login_codes
               SET telegram_id = %s,
                   first_name = COALESCE(NULLIF(%s, ''), first_name)
             WHERE code = %s
               AND consumed_at IS NULL
               AND expires_at > NOW()
               AND (telegram_id IS NULL OR telegram_id = %s)
            """,
            (telegram_id, (first_name or "").strip()[:64], code, telegram_id),
        )
        return cur.rowcount > 0


def poll_code(raw_code: str) -> dict:
    """Возвращает состояние кода; при успехе — одноразовый токен.

    Пометка «использован» и создание токена идут в ОДНОЙ транзакции:
    иначе два одновременных опроса могли бы получить два токена по
    одному коду, а код должен работать ровно один раз.

    `FOR UPDATE` блокирует строку, поэтому второй параллельный опрос
    дождётся первого и увидит `consumed_at` -> `unknown`.
    """
    code = normalize_code(raw_code)
    if not code:
        return {"status": STATUS_UNKNOWN}

    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        ensure_schema(cur)
        cur.execute(
            """
            SELECT telegram_id, first_name, consumed_at, expires_at,
                   (expires_at <= NOW()) AS is_expired
              FROM app_login_codes
             WHERE code = %s
             FOR UPDATE
            """,
            (code,),
        )
        row = cur.fetchone()
        if row is None:
            return {"status": STATUS_UNKNOWN}
        if row["consumed_at"] is not None:
            # Одноразовость: повторный опрос уже не даёт токен.
            return {"status": STATUS_UNKNOWN}
        if row["is_expired"]:
            return {"status": STATUS_EXPIRED}
        telegram_id = row["telegram_id"]
        if telegram_id is None:
            # Бот ещё не подтвердил код.
            return {"status": STATUS_PENDING}

        token = secrets.token_urlsafe(TOKEN_BYTES)
        cur.execute(
            """
            UPDATE app_login_codes
               SET consumed_at = NOW()
             WHERE code = %s AND consumed_at IS NULL
            """,
            (code,),
        )
        if cur.rowcount != 1:
            # Гонку проиграли (не должно случиться под FOR UPDATE, но
            # проверяем явно): токен не выдаём.
            return {"status": STATUS_UNKNOWN}
        cur.execute(
            """
            INSERT INTO app_tokens (token_hash, telegram_id, last_seen_at)
            VALUES (%s, %s, NOW())
            """,
            (hash_token(token), telegram_id),
        )
        return {
            "status": STATUS_OK,
            "token": token,
            "name": (row.get("first_name") or "").strip() if hasattr(row, "get") else "",
        }


def authenticate_token(raw_token: str) -> Optional[tuple[int, str]]:
    """Проверяет токен приложения. None — токен неизвестен.

    Username берём из `users`, а не из токена: имя могло измениться в
    Mini App, и оно не должно «замерзать» на момент выдачи токена.
    Если записи в `users` нет (крайний случай), возвращаем пустую строку —
    `ensure_user` дальше подставит OPERATOR_<id>.
    """
    token = (raw_token or "").strip()
    if not token:
        return None
    digest = hash_token(token)

    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        ensure_schema(cur)
        cur.execute(
            "SELECT telegram_id FROM app_tokens WHERE token_hash = %s",
            (digest,),
        )
        row = cur.fetchone()
        if row is None:
            return None
        telegram_id = int(row["telegram_id"])
        # last_seen_at — диагностика: видно, живым ли токеном пользуются.
        cur.execute(
            "UPDATE app_tokens SET last_seen_at = NOW() WHERE token_hash = %s",
            (digest,),
        )
        cur.execute(
            "SELECT username FROM users WHERE telegram_id = %s",
            (telegram_id,),
        )
        user_row = cur.fetchone()

    username = ""
    if user_row is not None:
        username = (user_row["username"] or "").strip()
    return telegram_id, username
