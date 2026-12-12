"""Сфера «Люди»: друзья, личные сообщения и шеринг результатов.

Модуль самодостаточный: DDL, работа с БД, ``APIRouter`` с префиксом
``/social``. Роутер подключается одной строкой в ``main.py``.

Ключевые инварианты
===================
1. Пользователь определяется существующей зависимостью ``main.current_identity``
   (``X-App-Token`` / Telegram initData). Импорт ``main`` ленивый, чтобы не
   было цикла ``main -> social -> main``.
2. Дружба — это две зеркальные строки ``social_friends`` со статусом
   ``accepted``. Пока заявка не принята, существует только одна строка
   ``pending`` от инициатора. Все выборки друзей требуют ``accepted``.
3. Писать сообщения можно только принятым друзьям. Проверка — на сервере,
   до любой записи: ``social_messages`` никогда не содержит сообщений
   «незнакомцам».
4. Карточка достижения — это ограниченный JSON (``card_json``), а не
   произвольный HTML. Фронтенд рисует её из известных полей, поэтому
   сервер валидирует ``kind`` и обрезает строки.
5. Ошибки — как у остального API: 401 нет входа, 403 не друг, 404 нет
   пользователя/заявки, 409 конфликт состояния, 422 валидация,
   429 слишком часто, 503 БД недоступна.
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import re
from contextlib import contextmanager
from typing import Any, Dict, Iterator, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field, field_validator

import security
import subscriptions

logger = logging.getLogger("axiom.social")

# ---------------------------------------------------------------------------
# Константы контракта
# ---------------------------------------------------------------------------

#: Максимальная длина личного сообщения.
MAX_MESSAGE_LEN = 2000

#: Максимальная длина имени пользователя (совпадает с users.username).
MAX_USERNAME_LEN = 64

#: Минимальная длина поискового запроса по username.
MIN_SEARCH_LEN = 2

#: Пределы выборки друзей / сообщений.
DEFAULT_FRIEND_LIMIT = 50
MAX_FRIEND_LIMIT = 100
DEFAULT_MESSAGE_LIMIT = 50
MAX_MESSAGE_LIMIT = 200

#: Самый длинный сериализованный card_json (защита от «картинки в сообщении»).
MAX_CARD_BYTES = 4000

#: Допустимые типы карточек. Незнакомый тип — это 422, а не «нарисуем как-нибудь».
CARD_KINDS = ("achievement", "streak", "course", "stat")

#: Максимум исходящих заявок в ожидании: мягкий антиспам.
MAX_PENDING_OUTGOING = 20

#: Сколько заявок в час можно отправить (по данным БД, переживает рестарт).
MAX_REQUESTS_PER_HOUR = 30

#: Сколько сообщений в минуту можно отправить одному человеку.
MAX_MESSAGES_PER_MINUTE = 30

#: Поля карточки, которые сервер пропускает на фронтенд.
CARD_TEXT_FIELDS = ("title", "subtitle", "value", "caption", "icon")

#: Лимиты длины текстовых полей карточки.
CARD_FIELD_LIMITS = {
    "title": 80,
    "subtitle": 120,
    "value": 40,
    "caption": 160,
    "icon": 8,
}

#: Мягкие лимитеры: поиск дешевле, отправка — самое дорогое.
_SEARCH_LIMITER = security.RateLimiter(capacity=30, refill_per_sec=0.5)
_WRITE_LIMITER = security.RateLimiter(capacity=20, refill_per_sec=0.2)

#: Признак того, что DDL уже применён в этом процессе.
_schema_ready = False

#: Username, который разрешаем искать: буквы, цифры, подчёркивание, точка, дефис.
_USERNAME_RE = re.compile(r"^[A-Za-z0-9_.\-]{2,64}$")


# ---------------------------------------------------------------------------
# DDL (та же строка добавляется в schema.sql блоком "-- SOCIAL FRIENDS V1")
# ---------------------------------------------------------------------------

DDL = """
-- SOCIAL FRIENDS V1
CREATE TABLE IF NOT EXISTS social_friends (
    owner_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    friend_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    PRIMARY KEY (owner_id, friend_id),
    CONSTRAINT social_friends_status_check
        CHECK (status IN ('pending', 'accepted')),
    CONSTRAINT social_friends_not_self CHECK (owner_id <> friend_id)
);
CREATE INDEX IF NOT EXISTS social_friends_owner_status_idx
    ON social_friends (owner_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS social_friends_friend_status_idx
    ON social_friends (friend_id, status, created_at DESC);
CREATE TABLE IF NOT EXISTS social_messages (
    id BIGSERIAL PRIMARY KEY,
    from_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    to_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    text TEXT NOT NULL DEFAULT '',
    card_json JSONB NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    read_at TIMESTAMP WITH TIME ZONE NULL,
    CONSTRAINT social_messages_not_self CHECK (from_id <> to_id),
    CONSTRAINT social_messages_has_content
        CHECK (length(text) > 0 OR card_json IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS social_messages_pair_idx
    ON social_messages (from_id, to_id, id DESC);
CREATE INDEX IF NOT EXISTS social_messages_inbox_idx
    ON social_messages (to_id, read_at, id DESC);
CREATE INDEX IF NOT EXISTS social_messages_thread_idx
    ON social_messages (from_id, to_id, created_at DESC);
"""


def ddl_statements() -> List[str]:
    """Разбивает DDL на отдельные выражения (psycopg2 не ест пачку)."""
    return [part.strip() for part in DDL.split(";") if part.strip()]


# ---------------------------------------------------------------------------
# Чистые функции (тестируются без БД)
# ---------------------------------------------------------------------------

def clean_text(value: Any, limit: int) -> str:
    """Обрезает и нормализует пользовательский текст.

    Убирает управляющие символы (кроме перевода строки) и схлопывает
    повторяющиеся пробелы. Возвращает пустую строку, если на входе не str.
    """
    if not isinstance(value, str):
        return ""
    raw = value.replace("\r\n", "\n").replace("\r", "\n")
    kept = "".join(
        ch for ch in raw if ch == "\n" or ch == "\t" or ord(ch) >= 32
    )
    if limit <= 0:
        return ""
    return kept.strip()[:limit]


def parse_user_query(raw: Any) -> Optional[Tuple[str, Any]]:
    """Разбирает поисковый запрос.

    Возвращает ``("id", 12345)`` для числового Telegram ID,
    ``("username", "daniil")`` для ника (без ведущего ``@``) или ``None``,
    если запрос слишком короткий/недопустимый. Чистая функция: используется
    и в поиске, и в тестах.
    """
    text = clean_text(raw, MAX_USERNAME_LEN + 1)
    if text.startswith("@"):
        text = text[1:].strip()
    if not text:
        return None
    if text.isdigit():
        if len(text) > 1 and text[0] == "0":
            return None
        try:
            return ("id", int(text))
        except ValueError:
            return None
    if len(text) < MIN_SEARCH_LEN or not _USERNAME_RE.match(text):
        return None
    return ("username", text)


def clamp_limit(raw: Any, default: int, maximum: int) -> int:
    """Приводит limit из query string к безопасному целому."""
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return default
    return max(1, min(maximum, value))


def parse_since(raw: Any) -> int:
    """Разбирает ``since`` для поллинга: отрицательные и мусор → 0."""
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return 0
    return max(0, value)


def normalize_card(card: Any) -> Optional[Dict[str, Any]]:
    """Валидирует и обрезает карточку результата.

    Принимает только известные типы и текстовые поля. Возвращает ``None``,
    если карточки нет. Бросает ``ValueError`` на незнакомый тип или
    слишком большой JSON.
    """
    if card is None:
        return None
    if not isinstance(card, dict):
        raise ValueError("card must be an object")
    kind = clean_text(card.get("kind"), 24).lower()
    if kind not in CARD_KINDS:
        raise ValueError("unknown card kind")
    result: Dict[str, Any] = {"kind": kind}
    for field in CARD_TEXT_FIELDS:
        value = clean_text(card.get(field), CARD_FIELD_LIMITS[field])
        if value:
            result[field] = value
    if not result.get("title"):
        raise ValueError("card title is required")
    encoded = json.dumps(result, ensure_ascii=False)
    if len(encoded.encode("utf-8")) > MAX_CARD_BYTES:
        raise ValueError("card is too large")
    return result


def decode_card(raw: Any) -> Optional[Dict[str, Any]]:
    """Достаёт карточку из jsonb (dict) или строки (на случай текстового jsonb)."""
    if raw is None:
        return None
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, (str, bytes)):
        try:
            value = json.loads(raw)
        except (ValueError, TypeError):
            return None
        return value if isinstance(value, dict) else None
    return None


def message_payload(row: Dict[str, Any]) -> Dict[str, Any]:
    """Сериализует строку social_messages в форму для фронтенда."""
    created = row.get("created_at")
    read_at = row.get("read_at")
    return {
        "id": int(row.get("id") or 0),
        "from_id": int(row.get("from_id") or 0),
        "to_id": int(row.get("to_id") or 0),
        "text": row.get("text") or "",
        "card": decode_card(row.get("card_json")),
        "created_at": created.isoformat() if hasattr(created, "isoformat") else created,
        "read_at": read_at.isoformat() if hasattr(read_at, "isoformat") else read_at,
    }


def relation_state(status_forward: Optional[str], status_reverse: Optional[str]) -> str:
    """Сводит две строки social_friends к состоянию для UI."""
    if status_forward == "accepted" and status_reverse == "accepted":
        return "friends"
    if status_forward == "pending":
        return "outgoing"
    if status_reverse == "pending":
        return "incoming"
    if status_forward == "accepted" or status_reverse == "accepted":
        return "friends"
    return "none"


# ---------------------------------------------------------------------------
# БД
# ---------------------------------------------------------------------------

@contextmanager
def _cursor() -> Iterator[Any]:
    """Соединение + RealDictCursor с ленивым применением DDL.

    ``StorageError`` превращается в 503: клиент должен видеть «сервис
    недоступен», а не голый traceback psycopg2.
    """
    global _schema_ready
    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            if not _schema_ready:
                for statement in ddl_statements():
                    cur.execute(statement)
                _schema_ready = True
            yield cur
    except subscriptions.StorageError as exc:
        logger.error("БД «Люди» недоступна: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Storage unavailable",
        ) from exc


def ensure_schema() -> None:
    """Публичная точка применения DDL (используется тестами и деплоем)."""
    global _schema_ready
    with _cursor():
        pass


def ensure_schema_safe() -> None:
    """Применяет DDL и никогда не роняет старт приложения."""
    try:
        ensure_schema()
    except Exception as exc:  # noqa: BLE001 - старт не должен падать
        logger.warning("Не удалось применить DDL «Люди»: %s", exc)


def _ensure_user(cur, telegram_id: int, username: str = "") -> None:
    """Создаёт строку users, если пользователь ещё не появлялся в state."""
    safe = clean_text(username, MAX_USERNAME_LEN) or f"OPERATOR_{telegram_id}"
    cur.execute(
        """
        INSERT INTO users (telegram_id, username) VALUES (%s, %s)
        ON CONFLICT (telegram_id) DO NOTHING
        """,
        (telegram_id, safe),
    )


def _public_user(cur, telegram_id: int) -> Optional[Dict[str, Any]]:
    """Публичная карточка пользователя: только id и ник, никаких чужих данных."""
    cur.execute(
        "SELECT telegram_id, username FROM users WHERE telegram_id = %s",
        (telegram_id,),
    )
    row = cur.fetchone()
    if not row:
        return None
    return {
        "telegram_id": int(row["telegram_id"]),
        "username": row.get("username") or "",
    }


def _friendship(cur, owner_id: int, friend_id: int) -> Optional[str]:
    """Статус строки owner→friend (``pending``/``accepted``/``None``)."""
    cur.execute(
        "SELECT status FROM social_friends WHERE owner_id = %s AND friend_id = %s",
        (owner_id, friend_id),
    )
    row = cur.fetchone()
    return (row or {}).get("status")


def _are_friends(cur, owner_id: int, friend_id: int) -> bool:
    """Настоящая дружба — только взаимные accepted-строки."""
    return (
        _friendship(cur, owner_id, friend_id) == "accepted"
        and _friendship(cur, friend_id, owner_id) == "accepted"
    )


def _require_public_user(cur, telegram_id: int) -> Dict[str, Any]:
    user = _public_user(cur, telegram_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Пользователь не найден",
        )
    return user


def _require_friend(cur, me: int, friend_id: int) -> Dict[str, Any]:
    if friend_id == me:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Нельзя писать самому себе",
        )
    friend = _require_public_user(cur, friend_id)
    if not _are_friends(cur, me, friend_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Это не ваш друг — сначала примите заявку",
        )
    return friend


def _iso(value: Any) -> Optional[str]:
    return value.isoformat() if hasattr(value, "isoformat") else value


# ---------------------------------------------------------------------------
# Аутентификация: переиспользуем main.current_identity
# ---------------------------------------------------------------------------

async def require_identity(request: Request) -> Tuple[int, str]:
    """Единая проверка пользователя, как у остального API.

    Импорт ``main`` ленивый: ``main`` импортирует этот модуль на старте,
    а обычный импорт на уровне модуля дал бы цикл. К моменту запроса
    ``main`` уже полностью загружен.
    """
    import main as main_module

    return await main_module.current_identity(
        request,
        x_telegram_init_data=request.headers.get("X-Telegram-Init-Data"),
        x_app_token=request.headers.get("X-App-Token"),
    )


router = APIRouter(prefix="/social", tags=["social"])


# ---------------------------------------------------------------------------
# Модели запросов
# ---------------------------------------------------------------------------

class FriendRequestIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    user_id: int = Field(gt=0)


class SendMessageIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    text: str = ""
    card: Optional[Dict[str, Any]] = None

    @field_validator("text")
    @classmethod
    def _text(cls, value: str) -> str:
        cleaned = clean_text(value, MAX_MESSAGE_LEN)
        if not cleaned:
            return ""
        return cleaned


class MarkReadIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    up_to: Optional[int] = Field(default=None, ge=0)


# ---------------------------------------------------------------------------
# Поиск и заявки
# ---------------------------------------------------------------------------

@router.get("/search")
async def search_users(
    request: Request,
    q: str = Query(default="", max_length=MAX_USERNAME_LEN + 1),
    limit: int = Query(default=10, ge=1, le=20),
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Ищет людей по username или точному Telegram ID.

    Отдаёт только ``telegram_id`` и ``username`` — ни прогресса, ни
    сообщений, ни настроек. Свой аккаунт из выдачи исключён.
    """
    me, _ = identity
    await security.enforce_rate_limit(_SEARCH_LIMITER, request, key=f"social-search:{me}")
    parsed = parse_user_query(q)
    if parsed is None:
        return {"query": clean_text(q, MAX_USERNAME_LEN), "users": []}

    kind, value = parsed
    found: List[Dict[str, Any]] = []
    with _cursor() as cur:
        if kind == "id":
            row = _public_user(cur, value)
            if row and row["telegram_id"] != me:
                found.append(row)
        else:
            needle = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            cur.execute(
                """
                SELECT telegram_id, username FROM users
                WHERE username ILIKE %s ESCAPE '\\'
                ORDER BY (lower(username) = lower(%s)) DESC, length(username), telegram_id
                LIMIT %s
                """,
                (f"%{needle}%", value, limit),
            )
            for row in cur.fetchall() or []:
                uid = int(row["telegram_id"])
                if uid != me:
                    found.append(
                        {"telegram_id": uid, "username": row.get("username") or ""}
                    )

        for item in found:
            uid = item["telegram_id"]
            item["relation"] = relation_state(
                _friendship(cur, me, uid), _friendship(cur, uid, me)
            )

    return {"query": clean_text(q, MAX_USERNAME_LEN), "users": found}


@router.post("/requests")
async def send_friend_request(
    body: FriendRequestIn,
    request: Request,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Отправляет заявку в друзья (идемпотентно).

    Встречная заявка автоматически принимается: люди уже нажали «добавить»
    друг друга, спрашивать ещё раз незачем.
    """
    me, username = identity
    await security.enforce_rate_limit(_WRITE_LIMITER, request, key=f"social-write:{me}")
    target = body.user_id
    if target == me:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Нельзя добавить себя",
        )

    with _cursor() as cur:
        _ensure_user(cur, me, username)
        _require_public_user(cur, target)

        forward = _friendship(cur, me, target)
        reverse = _friendship(cur, target, me)
        if forward == "accepted" and reverse == "accepted":
            return {"status": "friends", "user": _public_user(cur, target)}

        if reverse == "pending":
            # Встречная заявка: сразу дружим.
            cur.execute(
                """
                INSERT INTO social_friends (owner_id, friend_id, status)
                VALUES (%s, %s, 'accepted')
                ON CONFLICT (owner_id, friend_id) DO UPDATE
                    SET status = 'accepted', updated_at = NOW()
                """,
                (me, target),
            )
            cur.execute(
                """
                UPDATE social_friends SET status = 'accepted', updated_at = NOW()
                WHERE owner_id = %s AND friend_id = %s AND status = 'pending'
                """,
                (target, me),
            )
            return {"status": "friends", "user": _public_user(cur, target)}

        if forward == "pending":
            return {"status": "pending", "user": _public_user(cur, target)}

        if forward == "accepted":
            # Односторонний accepted (старые данные): дочиняем зеркало.
            cur.execute(
                """
                INSERT INTO social_friends (owner_id, friend_id, status)
                VALUES (%s, %s, 'accepted')
                ON CONFLICT (owner_id, friend_id) DO UPDATE
                    SET status = 'accepted', updated_at = NOW()
                """,
                (target, me),
            )
            return {"status": "friends", "user": _public_user(cur, target)}

        cur.execute(
            "SELECT COUNT(*) AS n FROM social_friends WHERE owner_id = %s AND status = 'pending'",
            (me,),
        )
        pending_total = int((cur.fetchone() or {}).get("n") or 0)
        if pending_total >= MAX_PENDING_OUTGOING:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Слишком много заявок. Дождитесь ответа",
            )
        cur.execute(
            """
            SELECT COUNT(*) AS n FROM social_friends
            WHERE owner_id = %s AND status = 'pending' AND created_at > NOW() - INTERVAL '1 hour'
            """,
            (me,),
        )
        per_hour = int((cur.fetchone() or {}).get("n") or 0)
        if per_hour >= MAX_REQUESTS_PER_HOUR:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Слишком много заявок за час",
            )
        cur.execute(
            """
            INSERT INTO social_friends (owner_id, friend_id, status)
            VALUES (%s, %s, 'pending')
            ON CONFLICT (owner_id, friend_id) DO UPDATE
                SET status = 'pending', updated_at = NOW()
                WHERE social_friends.status = 'pending'
            """,
            (me, target),
        )
        return {"status": "pending", "user": _public_user(cur, target)}


@router.post("/requests/{user_id}/accept")
async def accept_friend_request(
    user_id: int,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Принимает входящую заявку и создаёт зеркальную строку дружбы."""
    me, username = identity
    if user_id == me:
        raise HTTPException(status_code=422, detail="Нельзя принять себя")
    with _cursor() as cur:
        _ensure_user(cur, me, username)
        user = _require_public_user(cur, user_id)
        if _friendship(cur, user_id, me) != "pending":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Заявка не найдена",
            )
        cur.execute(
            """
            UPDATE social_friends SET status = 'accepted', updated_at = NOW()
            WHERE owner_id = %s AND friend_id = %s
            """,
            (user_id, me),
        )
        cur.execute(
            """
            INSERT INTO social_friends (owner_id, friend_id, status)
            VALUES (%s, %s, 'accepted')
            ON CONFLICT (owner_id, friend_id) DO UPDATE
                SET status = 'accepted', updated_at = NOW()
            """,
            (me, user_id),
        )
    return {"status": "friends", "user": user}


@router.post("/requests/{user_id}/decline")
async def decline_friend_request(
    user_id: int,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Отклоняет входящую заявку (удаляет только строку инициатора)."""
    me, _ = identity
    with _cursor() as cur:
        _require_public_user(cur, user_id)
        if _friendship(cur, user_id, me) != "pending":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Заявка не найдена",
            )
        cur.execute(
            "DELETE FROM social_friends WHERE owner_id = %s AND friend_id = %s AND status = 'pending'",
            (user_id, me),
        )
    return {"ok": True}


@router.delete("/friends/{user_id}")
async def remove_friend(
    user_id: int,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Удаляет друга (обе стороны дружбы), переписка остаётся в архиве."""
    me, _ = identity
    with _cursor() as cur:
        cur.execute(
            """
            DELETE FROM social_friends
            WHERE (owner_id = %s AND friend_id = %s)
               OR (owner_id = %s AND friend_id = %s)
            """,
            (me, user_id, user_id, me),
        )
    return {"ok": True}


@router.get("/requests")
async def list_requests(
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Входящие и исходящие заявки — для вкладки «Заявки»."""
    me, _ = identity
    with _cursor() as cur:
        cur.execute(
            """
            SELECT u.telegram_id, u.username, f.created_at
            FROM social_friends f JOIN users u ON u.telegram_id = f.owner_id
            WHERE f.friend_id = %s AND f.status = 'pending'
            ORDER BY f.created_at DESC
            LIMIT %s
            """,
            (me, MAX_FRIEND_LIMIT),
        )
        incoming = [
            {
                "telegram_id": int(row["telegram_id"]),
                "username": row.get("username") or "",
                "created_at": _iso(row.get("created_at")),
            }
            for row in cur.fetchall() or []
        ]
        cur.execute(
            """
            SELECT u.telegram_id, u.username, f.created_at
            FROM social_friends f JOIN users u ON u.telegram_id = f.friend_id
            WHERE f.owner_id = %s AND f.status = 'pending'
            ORDER BY f.created_at DESC
            LIMIT %s
            """,
            (me, MAX_FRIEND_LIMIT),
        )
        outgoing = [
            {
                "telegram_id": int(row["telegram_id"]),
                "username": row.get("username") or "",
                "created_at": _iso(row.get("created_at")),
            }
            for row in cur.fetchall() or []
        ]
    return {"incoming": incoming, "outgoing": outgoing}


# ---------------------------------------------------------------------------
# Друзья и сообщения
# ---------------------------------------------------------------------------

@router.get("/friends")
async def list_friends(
    limit: int = Query(default=DEFAULT_FRIEND_LIMIT, ge=1, le=MAX_FRIEND_LIMIT),
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Список друзей с последним сообщением и числом непрочитанных."""
    me, _ = identity
    with _cursor() as cur:
        cur.execute(
            """
            SELECT u.telegram_id, u.username, f.updated_at,
                   lm.id AS last_id, lm.text AS last_text, lm.card_json AS last_card,
                   lm.from_id AS last_from, lm.created_at AS last_at,
                   COALESCE(un.cnt, 0) AS unread
            FROM social_friends f
            JOIN users u ON u.telegram_id = f.friend_id
            LEFT JOIN LATERAL (
                SELECT id, text, card_json, from_id, created_at
                FROM social_messages
                WHERE (from_id = %s AND to_id = f.friend_id)
                   OR (from_id = f.friend_id AND to_id = %s)
                ORDER BY id DESC LIMIT 1
            ) lm ON TRUE
            LEFT JOIN LATERAL (
                SELECT COUNT(*) AS cnt
                FROM social_messages
                WHERE from_id = f.friend_id AND to_id = %s AND read_at IS NULL
            ) un ON TRUE
            WHERE f.owner_id = %s AND f.status = 'accepted'
            ORDER BY COALESCE(lm.id, 0) DESC, f.updated_at DESC
            LIMIT %s
            """,
            (me, me, me, me, limit),
        )
        friends = []
        for row in cur.fetchall() or []:
            last = None
            if row.get("last_id") is not None:
                last = {
                    "id": int(row["last_id"]),
                    "text": row.get("last_text") or "",
                    "card": decode_card(row.get("last_card")),
                    "from_id": int(row.get("last_from") or 0),
                    "created_at": _iso(row.get("last_at")),
                }
            friends.append(
                {
                    "telegram_id": int(row["telegram_id"]),
                    "username": row.get("username") or "",
                    "unread": int(row.get("unread") or 0),
                    "last_message": last,
                }
            )
    return {"friends": friends}


@router.get("/messages/{friend_id}")
async def list_messages(
    friend_id: int,
    since: str = Query(default="0", max_length=20),
    limit: int = Query(default=DEFAULT_MESSAGE_LIMIT, ge=1, le=MAX_MESSAGE_LIMIT),
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Последние сообщения с другом; ``since`` для поллинга.

    Без ``since`` отдаёт хвост переписки (limit), с ``since`` — всё новее
    указанного id по возрастанию. Порядок в ответе всегда от старых к новым,
    чтобы фронтенд просто дописывал ленту.
    """
    me, _ = identity
    after = parse_since(since)
    if friend_id == me:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Нельзя писать самому себе",
        )
    with _cursor() as cur:
        friend = _require_friend(cur, me, friend_id)
        cur.execute(
            """
            SELECT id, from_id, to_id, text, card_json, created_at, read_at
            FROM social_messages
            WHERE ((from_id = %s AND to_id = %s) OR (from_id = %s AND to_id = %s))
              AND id > %s
            ORDER BY id DESC
            LIMIT %s
            """,
            (me, friend_id, friend_id, me, after, limit),
        )
        rows = list(cur.fetchall() or [])
        rows.reverse()
        if after == 0:
            # Первый заход: отметить входящие прочитанными неявно нельзя —
            # это отдельный осознанный вызов /read, но отдаём актуальный id.
            pass
    messages = [message_payload(row) for row in rows]
    return {
        "friend": friend,
        "messages": messages,
        "last_id": messages[-1]["id"] if messages else after,
    }


@router.post("/messages/{friend_id}")
async def send_message(
    friend_id: int,
    body: SendMessageIn,
    request: Request,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Отправляет текст и/или карточку достижения другу."""
    me, username = identity
    await security.enforce_rate_limit(_WRITE_LIMITER, request, key=f"social-msg:{me}")
    text = clean_text(body.text, MAX_MESSAGE_LEN)
    try:
        card = normalize_card(body.card)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Карточка не подходит: {exc}",
        ) from exc
    if not text and card is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Пустое сообщение",
        )
    if friend_id == me:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Нельзя писать самому себе",
        )

    with _cursor() as cur:
        _ensure_user(cur, me, username)
        _require_friend(cur, me, friend_id)
        cur.execute(
            """
            SELECT COUNT(*) AS n FROM social_messages
            WHERE from_id = %s AND created_at > NOW() - INTERVAL '1 minute'
            """,
            (me,),
        )
        if int((cur.fetchone() or {}).get("n") or 0) >= MAX_MESSAGES_PER_MINUTE:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Слишком часто пишете. Секунду",
            )
        cur.execute(
            """
            INSERT INTO social_messages (from_id, to_id, text, card_json)
            VALUES (%s, %s, %s, %s)
            RETURNING id, from_id, to_id, text, card_json, created_at, read_at
            """,
            (
                me,
                friend_id,
                text,
                json.dumps(card, ensure_ascii=False) if card else None,
            ),
        )
        row = cur.fetchone()
    return {"message": message_payload(row or {})}


@router.post("/messages/{friend_id}/read")
async def mark_read(
    friend_id: int,
    body: Optional[MarkReadIn] = None,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Отмечает входящие сообщения друга прочитанными (по ``up_to`` или все)."""
    me, _ = identity
    if friend_id == me:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Нельзя писать самому себе",
        )
    with _cursor() as cur:
        _require_friend(cur, me, friend_id)
        if body and body.up_to:
            cur.execute(
                """
                UPDATE social_messages SET read_at = NOW()
                WHERE from_id = %s AND to_id = %s AND read_at IS NULL AND id <= %s
                """,
                (friend_id, me, body.up_to),
            )
        else:
            cur.execute(
                """
                UPDATE social_messages SET read_at = NOW()
                WHERE from_id = %s AND to_id = %s AND read_at IS NULL
                """,
                (friend_id, me),
            )
        updated = int(getattr(cur, "rowcount", 0) or 0)
    return {"ok": True, "marked": updated}
