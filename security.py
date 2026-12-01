"""Слой безопасности AXIOM // LIFE_OS.

Здесь живёт всё, что отвечает за доверие к запросу:

1. Проверка `initData` из Telegram WebApp (HMAC-SHA256 по контракту Telegram).
2. Извлечение проверенного `telegram_id` — единственного источника истины
   о том, кто делает запрос.
3. Rate limiting (простой, in-memory, без внешних зависимостей).
4. Security-заголовки для ответов API.

Важно: `initDataUnsafe` во фронтенде — это НЕ доверенные данные. Сервер обязан
пересчитать подпись сам, иначе любой может прислать чужой telegram_id.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import threading
import time
from typing import Dict, Optional, Tuple
from urllib.parse import parse_qsl

from fastapi import HTTPException, Request, status

logger = logging.getLogger("axiom.security")

# ---------------------------------------------------------------------------
# Конфигурация
# ---------------------------------------------------------------------------

# Сколько секунд считаем initData «свежим». Telegram рекомендует проверять
# auth_date, чтобы украденная/старая строка не работала вечно.
INIT_DATA_MAX_AGE_SECONDS: int = int(os.getenv("INIT_DATA_MAX_AGE_SECONDS", "86400"))

# Допустимое расхождение часов вперёд (на случай неточных часов клиента).
INIT_DATA_MAX_SKEW_SECONDS: int = 60

# Отключать проверку подписи можно ТОЛЬКО локально для отладки.
# По умолчанию — включена (fail-closed).
ALLOW_INSECURE_DEV: bool = os.getenv("ALLOW_INSECURE_DEV", "0") == "1"


class BotTokenMissing(RuntimeError):
    """BOT_TOKEN не задан, поэтому подпись initData проверить невозможно.

    Отдельный класс нужен, чтобы HTTP-слой мог вернуть понятный 503
    («сервис настроен неверно»), а не безымянный 500. Именно эта ошибка
    возникала, когда переменную задали только воркеру бота, но забыли
    в веб-сервисе API.
    """


def _bot_token() -> str:
    token = (os.getenv("BOT_TOKEN") or "").strip()
    if not token:
        raise BotTokenMissing(
            "BOT_TOKEN is not configured: initData cannot be verified."
        )
    return token


def bot_token_configured() -> bool:
    """Есть ли токен. Используется диагностикой /health."""
    return bool((os.getenv("BOT_TOKEN") or "").strip())


# ---------------------------------------------------------------------------
# Telegram initData verification
# ---------------------------------------------------------------------------

def _build_data_check_string(pairs: list[Tuple[str, str]]) -> str:
    """Собирает data-check-string: все поля кроме hash, сортировка по ключу,
    формат `key=value`, разделитель `\\n`."""
    return "\n".join(f"{k}={v}" for k, v in sorted(pairs, key=lambda p: p[0]))


def verify_init_data(init_data: str) -> Dict[str, object]:
    """Проверяет подпись initData и возвращает словарь полей.

    Контракт Telegram:
        secret_key = HMAC_SHA256(key="WebAppData", msg=BOT_TOKEN)
        hash       = hex(HMAC_SHA256(key=secret_key, msg=data_check_string))

    Бросает HTTPException(401) при любой проблеме. Никаких «частично доверенных»
    путей: либо подпись верна и свежа, либо запрос отклоняется.
    """
    if not isinstance(init_data, str) or not init_data:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Telegram initData",
        )

    # ограничим размер, чтобы не платить за разбор мегабайтных строк
    if len(init_data) > 8192:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="initData too large",
        )

    try:
        pairs = parse_qsl(init_data, keep_blank_values=True, strict_parsing=False)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed initData",
        )

    # Защита от дублирующихся ключей: parse_qsl вернёт оба, а Telegram
    # подписывал ровно одно значение. Берём последнее вхождение, как это
    # делает клиент, но отказываем при явных дублях `hash`.
    received_hash: Optional[str] = None
    filtered: list[Tuple[str, str]] = []
    seen = set()
    for key, value in pairs:
        if key == "hash":
            received_hash = value
            continue
        if key in seen:
            # дубликат поля — не влияет на подпись, но это аномалия
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Duplicate field in initData",
            )
        seen.add(key)
        filtered.append((key, value))

    if not received_hash:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="initData has no hash",
        )

    data_check_string = _build_data_check_string(filtered)
    secret_key = hmac.new(b"WebAppData", _bot_token().encode(), hashlib.sha256).digest()
    expected_hash = hmac.new(
        secret_key, data_check_string.encode(), hashlib.sha256
    ).hexdigest()

    # compare_digest — защита от timing-атак
    if not hmac.compare_digest(expected_hash, received_hash.lower()):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid initData signature",
        )

    auth_date_raw = dict(filtered).get("auth_date", "")
    try:
        auth_date = int(auth_date_raw)
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="initData has invalid auth_date",
        )

    now = int(time.time())
    if auth_date > now + INIT_DATA_MAX_SKEW_SECONDS:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="initData auth_date is in the future",
        )
    if now - auth_date > INIT_DATA_MAX_AGE_SECONDS:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="initData has expired",
        )

    result: Dict[str, object] = dict(filtered)

    raw_user = result.get("user")
    if isinstance(raw_user, str) and raw_user:
        try:
            user = json.loads(raw_user)
        except json.JSONDecodeError:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="initData user is not valid JSON",
            )
        if not isinstance(user, dict):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="initData user has unexpected shape",
            )
        result["user"] = user

    return result


def extract_identity(init_data: str) -> Tuple[int, str]:
    """Возвращает (telegram_id, username) из ПРОВЕРЕННОЙ initData."""
    data = verify_init_data(init_data)
    user = data.get("user")
    if not isinstance(user, dict):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="initData has no user",
        )

    raw_id = user.get("id")
    if not isinstance(raw_id, int):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="initData user.id is missing or invalid",
        )

    # username из Telegram: [A-Za-z0-9_]{5,32}; first_name — свободный текст.
    username = user.get("username")
    if not isinstance(username, str) or not username:
        username = user.get("first_name")
    if not isinstance(username, str) or not username.strip():
        username = f"OPERATOR_{raw_id}"

    # жёстко обрезаем под VARCHAR(64) и вычищаем управляющие символы
    username = "".join(ch for ch in username if ch.isprintable()).strip()[:64]
    return raw_id, username or f"OPERATOR_{raw_id}"


# ---------------------------------------------------------------------------
# Rate limiting
# ---------------------------------------------------------------------------

class _TokenBucket:
    __slots__ = ("tokens", "updated_at", "capacity", "refill_per_sec")

    def __init__(self, capacity: int, refill_per_sec: float) -> None:
        self.capacity = float(capacity)
        self.refill_per_sec = float(refill_per_sec)
        self.tokens = float(capacity)
        self.updated_at = time.monotonic()

    def consume(self) -> bool:
        now = time.monotonic()
        elapsed = now - self.updated_at
        if elapsed > 0:
            self.tokens = min(self.capacity, self.tokens + elapsed * self.refill_per_sec)
            self.updated_at = now
        if self.tokens >= 1.0:
            self.tokens -= 1.0
            return True
        return False


class RateLimiter:
    """Потокобезопасный in-memory rate limiter по ключу.

    Для одного инстанса uvicorn этого достаточно. При горизонтальном
    масштабировании замените хранилище на Redis.
    """

    _SWEEP_INTERVAL = 300.0

    def __init__(self, capacity: int, refill_per_sec: float) -> None:
        self._buckets: Dict[str, _TokenBucket] = {}
        self._lock = threading.Lock()
        self._capacity = capacity
        self._refill = refill_per_sec
        self._last_sweep = time.monotonic()

    def _sweep(self, now: float) -> None:
        if now - self._last_sweep < self._SWEEP_INTERVAL:
            return
        self._last_sweep = now
        stale = [
            key
            for key, bucket in self._buckets.items()
            if now - bucket.updated_at > 3600.0
        ]
        for key in stale:
            del self._buckets[key]

    def allow(self, key: str) -> bool:
        with self._lock:
            self._sweep(time.monotonic())
            bucket = self._buckets.get(key)
            if bucket is None:
                bucket = _TokenBucket(self._capacity, self._refill)
                self._buckets[key] = bucket
            return bucket.consume()


def client_ip(request: Request) -> str:
    """IP клиента с учётом прокси (Render/Vercel ставят X-Forwarded-For)."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        # первый адрес в цепочке — исходный клиент
        return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


async def enforce_rate_limit(
    bucket: RateLimiter, request: Request, key: Optional[str] = None
) -> None:
    ident = key or client_ip(request)
    if not bucket.allow(ident):
        logger.warning("rate limit hit for %s", ident)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests",
        )


# ---------------------------------------------------------------------------
# Security headers
# ---------------------------------------------------------------------------

BASE_SECURITY_HEADERS: Dict[str, str] = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "geolocation=(), microphone=(), camera=()",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    "Cache-Control": "no-store",
}

HSTS_HEADER = {"Strict-Transport-Security": "max-age=31536000; includeSubDomains"}
