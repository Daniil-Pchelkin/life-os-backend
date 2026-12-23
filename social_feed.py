"""Лента сообщества Synapse: посты, реакции, комментарии, репосты, видео.

Модуль самодостаточный: DDL, работа с БД, ``APIRouter`` с префиксом
``/social``. Роутер подключается одной строкой в ``main.py``.

Ключевые инварианты
===================
1. Лента общая: ``GET /social/posts`` видит любой авторизованный
   пользователь. Авторизация — та же зависимость ``social.require_identity``
   (она лениво импортирует ``main``, поэтому цикла импортов нет).
2. Если таблица постов пуста — при первом чтении ленты засеваются четыре
   демо-поста от системных пользователей с отрицательными ``telegram_id``.
   Повторно они не создаются; сидирование защищено advisory-локом.
3. Видео хранится в отдельной таблице ``social_post_media`` (BYTEA), а
   наружу отдаётся по публичному URL ``/social/media/<token>``. Токен —
   случайные 18 байт ``secrets.token_urlsafe``; содержимое проверяется до
   записи: base64, разрешённый MIME, лимит 12 МБ.
4. Стиль поста — ограниченный whitelist (шрифт, цвет, размер, выравнивание,
   жирность/курсив). Незнакомые значения заменяются дефолтами.
5. Ошибки: 401/403/404/422/429 — с понятным русским ``detail``; сбой БД —
   503. Внутренние тексты исключений наружу не отдаются.
6. Анти-спам: один новый пост на пользователя раз в 5 секунд (in-memory).
"""

from __future__ import annotations

import base64
import binascii
import datetime as dt
import json
import logging
import math
import re
import secrets
import threading
import time
from contextlib import contextmanager
from typing import Any, Dict, Iterator, List, Optional, Tuple
from urllib.parse import urlsplit

import psycopg2
from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request, status
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict

import social
import subscriptions

logger = logging.getLogger("axiom.social_feed")

# ---------------------------------------------------------------------------
# Константы контракта
# ---------------------------------------------------------------------------

MAX_TITLE_LEN = 120
MAX_BODY_LEN = 4000
MAX_TAGS = 8
MAX_TAG_LEN = 24
MAX_COMMENT_LEN = 1000
MAX_VIDEO_BYTES = 12 * 1024 * 1024  # 12 МБ

DEFAULT_POSTS_LIMIT = 20
MAX_POSTS_LIMIT = 50
DEFAULT_COMMENTS_LIMIT = 50
MAX_COMMENTS_LIMIT = 100

POST_RATE_WINDOW_SEC = 5.0

STYLE_FONTS = ("sans", "serif", "mono", "display")
STYLE_SIZES = ("s", "m", "l")
STYLE_ALIGNS = ("left", "center")

DEFAULT_STYLE: Dict[str, Any] = {
    "font": "sans",
    "color": "#f3d08a",
    "size": "m",
    "align": "left",
    "bold": False,
    "italic": False,
}

REACTIONS: Tuple[str, ...] = (
    "like",
    "heart",
    "fire",
    "strong",
    "insight",
    "support",
    "laugh",
    "wow",
    "sad",
    "angry",
    "dislike",
    "sick",
)

#: Максимальная длина текста сообщения в чате (как в social.py).
MAX_CHAT_TEXT_LEN = 2000

#: Максимум сообщений, отдаваемых в одном ответе треда.
CHAT_MAX_MESSAGES = 200

#: Максимум символов JSON-карточки в сообщении чата.
MAX_CHAT_CARD_BYTES = 4000

#: Максимальная длина подписи/заголовка в карточке репоста.
REPOST_TITLE_LEN = 120
REPOST_EXCERPT_LEN = 240

#: Максимум сообщений в минуту от одного пользователя (как в social.py).
MAX_CHAT_MESSAGES_PER_MINUTE = 30

# --- Rich post content ------------------------------------------------------

MAX_CONTENT_BLOCKS = 80
MAX_CONTENT_BLOCK_TEXT = 4000
MAX_CONTENT_TOTAL_TEXT = 12000
MAX_LINK_URL_LEN = 2048
CONTENT_VERSION = 1
CONTENT_MARK_BOOLS: Tuple[str, ...] = ("bold", "italic", "underline", "strike")
CONTENT_FONTS = STYLE_FONTS
CONTENT_SIZES = STYLE_SIZES
#: Внутренний префикс URL медиа, загруженных через /social/assets/upload.
ASSET_URL_PREFIX = "/social/assets/"

ALLOWED_VIDEO_MIMES: Tuple[str, ...] = (
    "video/mp4",
    "video/webm",
    "video/quicktime",
    "video/x-m4v",
)

#: Расширение файла → MIME. ``.mov`` — это ``video/quicktime``.
VIDEO_EXTENSION_MIME: Dict[str, str] = {
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".m4v": "video/x-m4v",
}

VIDEO_MIME_EXTENSION: Dict[str, str] = {
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "video/quicktime": ".mov",
    "video/x-m4v": ".m4v",
}

# --- Media assets / profile photos -----------------------------------------

MAX_ASSET_IMAGE_BYTES = 3 * 1024 * 1024  # 3 МБ
MAX_ASSET_VIDEO_BYTES = MAX_VIDEO_BYTES  # 12 МБ
MAX_PROFILE_PHOTO_BYTES = 2 * 1024 * 1024  # 2 МБ
MAX_PROFILE_PHOTOS = 12

ALLOWED_IMAGE_MIMES: Tuple[str, ...] = (
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
)
ALLOWED_ASSET_VIDEO_MIMES: Tuple[str, ...] = ALLOWED_VIDEO_MIMES
ALLOWED_ASSET_MIMES: Tuple[str, ...] = (
    ALLOWED_IMAGE_MIMES + ALLOWED_ASSET_VIDEO_MIMES
)
PROFILE_PHOTO_MIMES: Tuple[str, ...] = ("image/jpeg", "image/png", "image/webp")

IMAGE_MIME_EXTENSION: Dict[str, str] = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
ASSET_MIME_EXTENSION: Dict[str, str] = {
    **VIDEO_MIME_EXTENSION,
    **IMAGE_MIME_EXTENSION,
}

SERVICE_UNAVAILABLE_DETAIL = "Сервис публикаций временно недоступен. Попробуйте позже"
MEDIA_NOT_FOUND_DETAIL = "Видео не найдено"
POST_NOT_FOUND_DETAIL = "Пост не найден"

#: Признак того, что DDL уже применён в этом процессе.
_schema_ready = False
_schema_lock = threading.Lock()

#: Ключи advisory-локов PostgreSQL (не пересекаются с другими модулями).
_DDL_LOCK_KEY = 4815162342
_SEED_LOCK_KEY = 4815162343


def _utc_now() -> dt.datetime:
    """Текущее UTC-время (единая точка для тестовой подмены часов)."""
    return dt.datetime.now(dt.timezone.utc)

#: In-memory анти-спам на создание поста: user_id → monotonic timestamp.
_rate_lock = threading.Lock()
_last_post_at: Dict[int, float] = {}

_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{16,64}$")
_DATA_URL_RE = re.compile(r"^data:([^,]*),(.*)$", re.DOTALL | re.IGNORECASE)
_BASE64_RE = re.compile(r"^[A-Za-z0-9+/]+={0,2}$")


# ---------------------------------------------------------------------------
# DDL (тот же текст добавлен в schema.sql блоком "-- SOCIAL FEED V1")
# ---------------------------------------------------------------------------

DDL = """
CREATE TABLE IF NOT EXISTS social_feed_posts (
    id BIGSERIAL PRIMARY KEY,
    author_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    title VARCHAR(120) NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    tags TEXT[] NOT NULL DEFAULT '{}',
    style_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT social_feed_posts_title_len CHECK (char_length(title) <= 120),
    CONSTRAINT social_feed_posts_body_len CHECK (char_length(body) <= 4000)
);
CREATE INDEX IF NOT EXISTS social_feed_posts_created_idx
    ON social_feed_posts (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS social_feed_posts_author_idx
    ON social_feed_posts (author_id, created_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS social_post_media (
    post_id BIGINT PRIMARY KEY REFERENCES social_feed_posts(id) ON DELETE CASCADE,
    token VARCHAR(64) NOT NULL UNIQUE,
    mime VARCHAR(64) NOT NULL,
    filename TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    data BYTEA NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT social_post_media_size_check CHECK (size >= 0 AND size <= 12582912),
    CONSTRAINT social_post_media_mime_check
        CHECK (mime IN ('video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'))
);
CREATE INDEX IF NOT EXISTS social_post_media_created_idx
    ON social_post_media (created_at DESC);
CREATE TABLE IF NOT EXISTS social_post_reactions (
    post_id BIGINT NOT NULL REFERENCES social_feed_posts(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    reaction VARCHAR(16) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    PRIMARY KEY (post_id, user_id),
    CONSTRAINT social_post_reactions_type_check
        CHECK (reaction IN ('like', 'heart', 'fire', 'strong', 'insight', 'support',
                            'laugh', 'wow', 'sad', 'angry', 'dislike', 'sick'))
);
CREATE INDEX IF NOT EXISTS social_post_reactions_user_idx
    ON social_post_reactions (user_id, post_id);
CREATE TABLE IF NOT EXISTS social_post_comments (
    id BIGSERIAL PRIMARY KEY,
    post_id BIGINT NOT NULL REFERENCES social_feed_posts(id) ON DELETE CASCADE,
    author_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT social_post_comments_text_len
        CHECK (char_length(text) BETWEEN 1 AND 1000)
);
CREATE INDEX IF NOT EXISTS social_post_comments_post_idx
    ON social_post_comments (post_id, created_at ASC, id ASC);
CREATE TABLE IF NOT EXISTS social_post_reposts (
    post_id BIGINT NOT NULL REFERENCES social_feed_posts(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS social_post_reposts_user_idx
    ON social_post_reposts (user_id, created_at DESC);
ALTER TABLE social_feed_posts
    ADD COLUMN IF NOT EXISTS content_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS avatar_url TEXT NULL;
ALTER TABLE social_post_reactions
    DROP CONSTRAINT IF EXISTS social_post_reactions_type_check;
ALTER TABLE social_post_reactions
    ADD CONSTRAINT social_post_reactions_type_check
        CHECK (reaction IN ('like', 'heart', 'fire', 'strong', 'insight', 'support',
                            'laugh', 'wow', 'sad', 'angry', 'dislike', 'sick'));
CREATE TABLE IF NOT EXISTS social_media_assets (
    id BIGSERIAL PRIMARY KEY,
    token VARCHAR(64) NOT NULL UNIQUE,
    owner_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    kind VARCHAR(16) NOT NULL,
    mime VARCHAR(64) NOT NULL,
    filename TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    data BYTEA NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT social_media_assets_kind_check CHECK (kind IN ('image', 'video')),
    CONSTRAINT social_media_assets_mime_check
        CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif',
                        'video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v')),
    CONSTRAINT social_media_assets_size_check CHECK (size >= 0 AND size <= 12582912)
);
CREATE INDEX IF NOT EXISTS social_media_assets_owner_idx
    ON social_media_assets (owner_id, created_at DESC);
CREATE TABLE IF NOT EXISTS social_profile_photos (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    token VARCHAR(64) NOT NULL UNIQUE,
    mime VARCHAR(64) NOT NULL,
    data BYTEA NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT social_profile_photos_mime_check
        CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
    CONSTRAINT social_profile_photos_size_check
        CHECK (octet_length(data) > 0 AND octet_length(data) <= 2097152)
);
CREATE INDEX IF NOT EXISTS social_profile_photos_user_idx
    ON social_profile_photos (user_id, created_at DESC, id DESC);
"""


def ddl_statements() -> List[str]:
    """Разбивает DDL на отдельные выражения (psycopg2 не ест пачку)."""
    return [part.strip() for part in DDL.split(";") if part.strip()]


# ---------------------------------------------------------------------------
# Демо-контент: системные авторы и четыре поста про саморазвитие
# ---------------------------------------------------------------------------

SEED_USERS: Tuple[Dict[str, Any], ...] = (
    {
        "telegram_id": -1001,
        "username": "anna_grows",
        "total_xp": 4820,
        "streak_days": 21,
    },
    {
        "telegram_id": -1002,
        "username": "mikhail_focus",
        "total_xp": 3160,
        "streak_days": 12,
    },
    {
        "telegram_id": -1003,
        "username": "lena_balance",
        "total_xp": 6240,
        "streak_days": 34,
    },
    {
        "telegram_id": -1004,
        "username": "ivan_practice",
        "total_xp": 2590,
        "streak_days": 8,
    },
)

SEED_POSTS: Tuple[Dict[str, Any], ...] = (
    {
        "author_id": -1001,
        "title": "Одно маленькое действие важнее большого плана",
        "body": (
            "Раньше я ждала понедельника, чтобы начать новую жизнь. Теперь "
            "выбираю одно крошечное действие на сегодня: десять минут чтения, "
            "стакан воды, короткая прогулка.\n\n"
            "Маленький шаг легко повторить. А то, что повторяется, становится "
            "привычкой. Начните с того, что невозможно провалить."
        ),
        "tags": ["привычки", "старт", "дисциплина"],
        "style": {
            "font": "serif",
            "color": "#f3d08a",
            "size": "m",
            "align": "left",
            "bold": False,
            "italic": False,
        },
        "offset_hours": 26,
    },
    {
        "author_id": -1002,
        "title": "Утро без телефона: семь дней эксперимента",
        "body": (
            "Неделю я не брал телефон в руки первые тридцать минут после "
            "пробуждения. Первые два дня было неуютно, зато потом появилось "
            "ощущение, что день начинаю я, а не чужие уведомления.\n\n"
            "Мой минимум: умыться, выпить воды, записать одну задачу на день. "
            "Советую попробовать хотя бы три дня."
        ),
        "tags": ["утро", "фокус", "цифровой детокс"],
        "style": {
            "font": "sans",
            "color": "#9be7c4",
            "size": "m",
            "align": "left",
            "bold": False,
            "italic": False,
        },
        "offset_hours": 9,
    },
    {
        "author_id": -1003,
        "title": "Не сравнивай свой старт с чужой серединой",
        "body": (
            "Когда смотришь на чужой результат, не видно всего пути: срывов, "
            "сомнений и сотен незаметных повторений.\n\n"
            "Сравнивай себя только с собой вчерашним. Один честный шаг "
            "сегодня — уже победа."
        ),
        "tags": ["мотивация", "рост", "рефлексия"],
        "style": {
            "font": "display",
            "color": "#ffb86b",
            "size": "l",
            "align": "center",
            "bold": True,
            "italic": False,
        },
        "offset_hours": 5,
    },
    {
        "author_id": -1004,
        "title": "Три вопроса, которые стоит задать себе вечером",
        "body": (
            "Веду дневник уже год. Вместо длинных записей — три вопроса:\n"
            "1. Что сегодня получилось?\n"
            "2. Что забрало больше всего сил?\n"
            "3. Что завтра сделаю иначе?\n\n"
            "Пять минут вечером помогают видеть прогресс и не тащить старые "
            "ошибки в новый день."
        ),
        "tags": ["дневник", "рефлексия", "ясность"],
        "style": {
            "font": "mono",
            "color": "#c9d7ff",
            "size": "s",
            "align": "left",
            "bold": False,
            "italic": True,
        },
        "offset_hours": 2,
    },
)


# ---------------------------------------------------------------------------
# Чистые функции (тестируются без БД)
# ---------------------------------------------------------------------------

class FeedValidationError(ValueError):
    """Пользовательская ошибка валидации (→ HTTP 422, текст по-русски)."""


class RangeNotSatisfiable(ValueError):
    """Range-заголовок корректен, но запрошенный диапазон вне файла (→ 416)."""


def _clean_user_text(value: Any) -> str:
    """Нормализует переводы строк и выкидывает управляющие символы."""
    if not isinstance(value, str):
        return ""
    raw = value.replace("\r\n", "\n").replace("\r", "\n")
    kept = "".join(
        ch for ch in raw if ch == "\n" or ch == "\t" or ord(ch) >= 32
    )
    return kept


def clean_username(value: Any) -> str:
    """Безопасный username для users.username (до 64 символов, без мусора)."""
    cleaned = _clean_user_text(value)
    cleaned = cleaned.replace("\n", " ").replace("\t", " ")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:64]


def clean_title(value: Any) -> str:
    """Заголовок: одна строка, схлопнутые пробелы, до 120 символов."""
    if value is None:
        return ""
    if not isinstance(value, str):
        raise FeedValidationError("Название должно быть строкой")
    text = _clean_user_text(value)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > MAX_TITLE_LEN:
        raise FeedValidationError(
            f"Название не должно быть длиннее {MAX_TITLE_LEN} символов"
        )
    return text


def clean_body(value: Any) -> str:
    """Текст поста: переводы строк сохраняются, до 4000 символов."""
    if value is None:
        return ""
    if not isinstance(value, str):
        raise FeedValidationError("Текст поста должен быть строкой")
    text = _clean_user_text(value).strip()
    if len(text) > MAX_BODY_LEN:
        raise FeedValidationError(
            f"Текст поста не должен быть длиннее {MAX_BODY_LEN} символов"
        )
    return text


def clean_tag(value: Any) -> str:
    """Один тег: trim, убрать ведущие '#', схлопнуть пробелы, обрезать до 24."""
    if not isinstance(value, str):
        return ""
    text = _clean_user_text(value).strip()
    text = text.lstrip("#").strip()
    text = re.sub(r"\s+", " ", text).strip()
    text = text[:MAX_TAG_LEN].strip()
    return text


def clean_tags(raw: Any) -> List[str]:
    """Нормализует список тегов: до 8 строк, очистка '#'/trim, без дублей."""
    if raw is None:
        return []
    if isinstance(raw, str):
        items: List[Any] = raw.split(",")
    elif isinstance(raw, (list, tuple)):
        items = list(raw)
    else:
        raise FeedValidationError("Теги должны быть списком строк")
    if len(items) > MAX_TAGS:
        raise FeedValidationError(f"Можно добавить не больше {MAX_TAGS} тегов")
    result: List[str] = []
    seen = set()
    for item in items:
        tag = clean_tag(item)
        if not tag:
            continue
        key = tag.casefold()
        if key in seen:
            continue
        seen.add(key)
        result.append(tag)
    return result[:MAX_TAGS]


def normalize_style(raw: Any) -> Dict[str, Any]:
    """Whitelist стиля: незнакомые/отсутствующие значения → дефолты."""
    source: Dict[str, Any] = raw if isinstance(raw, dict) else {}

    font = source.get("font")
    font = font.strip().lower() if isinstance(font, str) else ""
    if font not in STYLE_FONTS:
        font = DEFAULT_STYLE["font"]

    color = source.get("color")
    color = color.strip() if isinstance(color, str) else ""
    if not _COLOR_RE.match(color):
        color = DEFAULT_STYLE["color"]
    color = color.lower()

    size = source.get("size")
    size = size.strip().lower() if isinstance(size, str) else ""
    if size not in STYLE_SIZES:
        size = DEFAULT_STYLE["size"]

    align = source.get("align")
    align = align.strip().lower() if isinstance(align, str) else ""
    if align not in STYLE_ALIGNS:
        align = DEFAULT_STYLE["align"]

    return {
        "font": font,
        "color": color,
        "size": size,
        "align": align,
        "bold": source.get("bold") is True,
        "italic": source.get("italic") is True,
    }


def normalize_comment_text(value: Any) -> str:
    """Текст комментария: trim, 1..1000 символов."""
    if not isinstance(value, str):
        raise FeedValidationError("Комментарий должен быть текстом")
    text = _clean_user_text(value).strip()
    if not text:
        raise FeedValidationError("Комментарий не может быть пустым")
    if len(text) > MAX_COMMENT_LEN:
        raise FeedValidationError(
            f"Комментарий не должен быть длиннее {MAX_COMMENT_LEN} символов"
        )
    return text


def normalize_reaction(value: Any) -> str:
    """Проверяет реакцию по whitelist из двенадцати типов."""
    if not isinstance(value, str):
        raise FeedValidationError("Укажите реакцию")
    reaction = value.strip().lower()
    if reaction not in REACTIONS:
        raise FeedValidationError(
            "Неизвестная реакция. Допустимы: " + ", ".join(REACTIONS)
        )
    return reaction


def _normalize_mime(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    return value.split(";", 1)[0].strip().lower()


def video_extension(filename: Any) -> str:
    """Расширение файла в нижнем регистре (без пути)."""
    if not isinstance(filename, str):
        return ""
    name = filename.replace("\\", "/").split("/")[-1].strip().lower()
    dot = name.rfind(".")
    if dot <= 0 or dot == len(name) - 1:
        return ""
    ext = name[dot:]
    return ext if len(ext) <= 6 else ""


def resolve_video_mime(
    video_mime: Any = None, video_name: Any = None, data_mime: Any = None
) -> str:
    """Определяет MIME видео по явному типу, data URL или расширению (.mov → quicktime)."""
    unsupported = FeedValidationError(
        "Неподдерживаемый формат видео. Разрешены MP4, WebM, MOV и M4V"
    )
    explicit = _normalize_mime(video_mime)
    from_data = _normalize_mime(data_mime)

    if from_data and from_data not in ALLOWED_VIDEO_MIMES:
        raise unsupported
    candidate = explicit or from_data
    if candidate in ALLOWED_VIDEO_MIMES:
        return candidate
    if candidate and candidate != "application/octet-stream":
        raise unsupported

    inferred = VIDEO_EXTENSION_MIME.get(video_extension(video_name))
    if inferred:
        return inferred
    raise unsupported


def safe_filename(raw: Any, mime: str = "video/mp4") -> str:
    """Безопасное имя файла: без пути, управляющих символов и опасных знаков."""
    candidate = raw if isinstance(raw, str) else ""
    candidate = candidate.replace("\\", "/").split("/")[-1]
    candidate = "".join(
        ch for ch in candidate if ch.isprintable() and ch not in '<>:"|?*'
    )
    candidate = re.sub(r"[^\w.\- ]+", "_", candidate, flags=re.UNICODE)
    candidate = re.sub(r"\s+", " ", candidate).strip(" ._")
    norm_mime = _normalize_mime(mime)
    ext = ASSET_MIME_EXTENSION.get(norm_mime, "")
    default_stem = "video" if norm_mime in ALLOWED_VIDEO_MIMES else "image"
    if ext and not candidate.lower().endswith(ext):
        stem = re.sub(r"\.[A-Za-z0-9]{1,6}$", "", candidate).strip(" ._")
        candidate = stem or default_stem
    if not candidate:
        candidate = default_stem
    if ext and not candidate.lower().endswith(ext):
        candidate = candidate + ext
    if len(candidate) > 120:
        if ext and len(ext) < 120:
            candidate = candidate[: 120 - len(ext)].rstrip(" ._") + ext
        else:
            candidate = candidate[:120]
    return candidate or default_stem + ext


def decode_video(
    raw_base64: Any = None, video_mime: Any = None, video_name: Any = None
) -> Optional[Dict[str, Any]]:
    """Строго декодирует видео из base64 (в т.ч. data URL) и валидирует.

    Возвращает ``None``, если видео нет. Иначе словарь
    ``{data: bytes, mime: str, filename: str, size: int}``.
    Бросает ``FeedValidationError`` с русским текстом.
    """
    if raw_base64 is None:
        return None
    if not isinstance(raw_base64, str):
        raise FeedValidationError("Некорректные данные видео")
    text = raw_base64.strip()
    if not text:
        return None

    data_mime = ""
    payload = text
    if text[:5].lower() == "data:":
        match = _DATA_URL_RE.match(text)
        if not match:
            raise FeedValidationError("Некорректный data URL видео")
        header = match.group(1)
        payload = match.group(2)
        parts = [part.strip() for part in header.split(";")]
        data_mime = parts[0].lower() if parts else ""
        if not any(part.lower() == "base64" for part in parts[1:]):
            raise FeedValidationError("Видео должно быть закодировано в base64")

    mime = resolve_video_mime(video_mime, video_name, data_mime)

    payload = re.sub(r"\s+", "", payload)
    if not payload:
        raise FeedValidationError("Файл видео пуст")
    if len(payload) % 4 != 0 or not _BASE64_RE.match(payload):
        raise FeedValidationError(
            "Некорректные данные видео: ожидается корректный base64"
        )
    max_encoded = ((MAX_VIDEO_BYTES + 2) // 3) * 4
    if len(payload) > max_encoded:
        raise FeedValidationError(
            "Видео слишком большое. Максимальный размер — 12 МБ"
        )
    try:
        data = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise FeedValidationError(
            "Некорректные данные видео: ожидается корректный base64"
        ) from exc
    if not data:
        raise FeedValidationError("Файл видео пуст")
    if len(data) > MAX_VIDEO_BYTES:
        raise FeedValidationError(
            "Видео слишком большое. Максимальный размер — 12 МБ"
        )
    return {
        "data": data,
        "mime": mime,
        "filename": safe_filename(video_name, mime),
        "size": len(data),
    }


def validate_post_payload(raw: Any) -> Dict[str, Any]:
    """Валидирует тело POST /social/posts и возвращает нормализованные поля."""
    if not isinstance(raw, dict):
        raise FeedValidationError("Некорректные данные поста")
    title = clean_title(raw.get("title"))
    body = clean_body(raw.get("body"))
    tags = clean_tags(raw.get("tags"))
    style = normalize_style(raw.get("style"))
    content = normalize_content(raw.get("content"))
    video = decode_video(
        raw.get("video_base64"), raw.get("video_mime"), raw.get("video_name")
    )
    if not title and not body and not content.get("blocks") and video is None:
        raise FeedValidationError("Добавьте название, текст или видео")
    return {
        "title": title,
        "body": body,
        "tags": tags,
        "style": style,
        "content": content,
        "video": video,
    }


# ---------------------------------------------------------------------------
# Rich-контент поста: {"v": 1, "blocks": [...]}
# ---------------------------------------------------------------------------

_CONTENT_COLOR_RE = re.compile(r"^#(?:[0-9a-f]{3}|[0-9a-f]{6})$")


def _normalize_content_marks(raw: Any) -> Dict[str, Any]:
    """Whitelist форматирования text-блока (безопасные значения)."""
    source = raw if isinstance(raw, dict) else {}
    marks: Dict[str, Any] = {}
    for name in CONTENT_MARK_BOOLS:
        if source.get(name) is True:
            marks[name] = True
    color = source.get("color")
    if isinstance(color, str):
        value = color.strip().lower()
        if _CONTENT_COLOR_RE.match(value):
            if len(value) == 4:
                value = "#" + "".join(ch * 2 for ch in value[1:])
            marks["color"] = value
    font = source.get("font")
    font = font.strip().lower() if isinstance(font, str) else ""
    if font in CONTENT_FONTS:
        marks["font"] = font
    size = source.get("size")
    size = size.strip().lower() if isinstance(size, str) else ""
    if size in CONTENT_SIZES:
        marks["size"] = size
    return marks


def normalize_link_url(value: Any) -> str:
    """Ссылка в блоке: только абсолютные http/https URL, до 2048 символов."""
    if not isinstance(value, str):
        raise FeedValidationError("Ссылка должна быть строкой")
    url = value.strip()
    if not url:
        raise FeedValidationError("Укажите адрес ссылки")
    if len(url) > MAX_LINK_URL_LEN:
        raise FeedValidationError(
            f"Ссылка не должна быть длиннее {MAX_LINK_URL_LEN} символов"
        )
    if any(ord(ch) < 32 or ch.isspace() for ch in url):
        raise FeedValidationError("Некорректный адрес ссылки")
    try:
        parts = urlsplit(url)
    except ValueError as exc:
        raise FeedValidationError("Некорректный адрес ссылки") from exc
    if (parts.scheme or "").lower() not in ("http", "https") or not parts.netloc:
        raise FeedValidationError("Разрешены только ссылки http и https")
    return url


def _normalize_asset_block_url(value: Any) -> str:
    """URL медиа в посте: только внутренние /social/assets/<token>."""
    if not isinstance(value, str):
        raise FeedValidationError("Не указан адрес изображения или видео")
    url = value.strip()
    rest = url[len(ASSET_URL_PREFIX):] if url.startswith(ASSET_URL_PREFIX) else ""
    if (
        not rest
        or len(url) > 300
        or any(ord(ch) < 32 or ch.isspace() for ch in rest)
    ):
        raise FeedValidationError(
            "Изображения и видео в посте должны быть загружены через /social/assets/"
        )
    return url


def normalize_content(raw: Any) -> Dict[str, Any]:
    """Валидирует/санитизирует rich-контент поста.

    Возвращает ``{}`` для пустого контента либо ``{"v": 1, "blocks": [...]}``.
    Неизвестные типы блоков отбрасываются, небезопасные значения — 422.
    """
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise FeedValidationError("Содержимое поста должно быть объектом")
    version = raw.get("v", CONTENT_VERSION)
    if version is None:
        version = CONTENT_VERSION
    if isinstance(version, bool) or version != CONTENT_VERSION:
        raise FeedValidationError("Неподдерживаемая версия содержимого поста")
    raw_blocks = raw.get("blocks")
    if raw_blocks is None:
        raw_blocks = []
    if not isinstance(raw_blocks, list):
        raise FeedValidationError("Список блоков содержимого должен быть массивом")
    if len(raw_blocks) > MAX_CONTENT_BLOCKS:
        raise FeedValidationError(
            f"Слишком много блоков содержимого: максимум {MAX_CONTENT_BLOCKS}"
        )
    blocks: List[Dict[str, Any]] = []
    total_text = 0
    for raw_block in raw_blocks:
        if not isinstance(raw_block, dict):
            raise FeedValidationError("Некорректный блок содержимого")
        block_type = raw_block.get("type")
        block_type = block_type.strip().lower() if isinstance(block_type, str) else ""
        if block_type == "text":
            text = raw_block.get("text")
            if text is None:
                text = ""
            if not isinstance(text, str):
                raise FeedValidationError("Текст блока должен быть строкой")
            # ВАЖНО: не strip() текст непустого блока. Фронтенд режет абзац на
            # runs по границам форматирования ({"text": "Строка1\n"},
            # {"text": "Строка2"}); strip() склеил бы строки. Пробелы проверяем
            # только для пропуска пустых блоков, храним исходный текст как есть.
            text = _clean_user_text(text)
            if not text.strip():
                continue
            if len(text) > MAX_CONTENT_BLOCK_TEXT:
                raise FeedValidationError(
                    f"Текст блока не должен быть длиннее {MAX_CONTENT_BLOCK_TEXT} символов"
                )
            total_text += len(text)
            blocks.append(
                {
                    "type": "text",
                    "text": text,
                    "marks": _normalize_content_marks(raw_block.get("marks")),
                }
            )
        elif block_type == "link":
            url = normalize_link_url(raw_block.get("url"))
            text = raw_block.get("text")
            if text is None:
                text = ""
            if not isinstance(text, str):
                raise FeedValidationError("Текст ссылки должен быть строкой")
            # Подпись ссылки тоже сохраняем без strip(), чтобы не терять
            # значимые переводы строк/пробелы; чистим только управляющие.
            text = _clean_user_text(text)
            if not text.strip():
                text = ""
            if len(text) > MAX_CONTENT_BLOCK_TEXT:
                raise FeedValidationError(
                    f"Текст блока не должен быть длиннее {MAX_CONTENT_BLOCK_TEXT} символов"
                )
            total_text += len(text)
            blocks.append({"type": "link", "url": url, "text": text})
        elif block_type in ("image", "video", "gif"):
            url = _normalize_asset_block_url(raw_block.get("url"))
            blocks.append(
                {
                    "type": "image" if block_type == "gif" else block_type,
                    "url": url,
                }
            )
        else:
            # Неизвестные типы блоков безопасно отбрасываем.
            continue
    if total_text > MAX_CONTENT_TOTAL_TEXT:
        raise FeedValidationError(
            f"Общий текст содержимого не должен быть длиннее {MAX_CONTENT_TOTAL_TEXT} символов"
        )
    if not blocks:
        return {}
    return {"v": CONTENT_VERSION, "blocks": blocks}


# ---------------------------------------------------------------------------
# Загрузка медиа-ассетов и фото профиля (data URL → строгий base64 + магия)
# ---------------------------------------------------------------------------

def _magic_matches(mime: str, data: bytes) -> bool:
    """Проверяет сигнатуру файла (magic bytes) для заявленного MIME."""
    if mime == "image/jpeg":
        return data[:3] == b"\xff\xd8\xff"
    if mime == "image/png":
        return data[:8] == b"\x89PNG\r\n\x1a\n"
    if mime == "image/webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if mime == "image/gif":
        return data[:6] in (b"GIF87a", b"GIF89a")
    if mime == "video/webm":
        return data[:4] == b"\x1a\x45\xdf\xa3"
    if mime in ("video/mp4", "video/quicktime", "video/x-m4v"):
        return len(data) >= 12 and data[4:8] == b"ftyp"
    return False


def _decode_data_url_media(
    data_url: Any,
    allowed_mimes: Tuple[str, ...],
    max_bytes_for: Any,
    unsupported_detail: str,
    size_detail_for: Any,
) -> Tuple[str, bytes]:
    """Строго декодирует ``data:<mime>;base64,<payload>``."""
    if not isinstance(data_url, str) or not data_url.strip():
        raise FeedValidationError("Файл не передан")
    match = _DATA_URL_RE.match(data_url.strip())
    if not match:
        raise FeedValidationError("Некорректный формат файла: ожидается data URL")
    header, payload = match.group(1), match.group(2)
    parts = [part.strip() for part in header.split(";")]
    mime = parts[0].lower() if parts else ""
    if not any(part.lower() == "base64" for part in parts[1:]):
        raise FeedValidationError("Файл должен быть закодирован в base64")
    if mime not in allowed_mimes:
        raise FeedValidationError(unsupported_detail)
    limit = max_bytes_for(mime)
    size_detail = size_detail_for(mime)
    payload = re.sub(r"\s+", "", payload)
    if not payload:
        raise FeedValidationError("Файл пуст")
    max_encoded = ((limit + 2) // 3) * 4
    if len(payload) > max_encoded:
        raise FeedValidationError(size_detail)
    if len(payload) % 4 != 0 or not _BASE64_RE.match(payload):
        raise FeedValidationError(
            "Некорректные данные файла: ожидается корректный base64"
        )
    try:
        data = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise FeedValidationError(
            "Некорректные данные файла: ожидается корректный base64"
        ) from exc
    if not data:
        raise FeedValidationError("Файл пуст")
    if len(data) > limit:
        raise FeedValidationError(size_detail)
    if not _magic_matches(mime, data):
        raise FeedValidationError(
            "Содержимое файла не соответствует заявленному формату"
        )
    return mime, data


def decode_media_asset(
    data_url: Any, filename: Any = None
) -> Dict[str, Any]:
    """Валидирует загрузку вложения: image (JPEG/PNG/WebP/GIF ≤ 3 МБ) или
    video (MP4/WebM/MOV/M4V ≤ 12 МБ)."""

    def _limit(mime: str) -> int:
        return (
            MAX_ASSET_IMAGE_BYTES
            if mime in ALLOWED_IMAGE_MIMES
            else MAX_ASSET_VIDEO_BYTES
        )

    def _size_detail(mime: str) -> str:
        if mime in ALLOWED_IMAGE_MIMES:
            return "Изображение слишком большое. Максимальный размер — 3 МБ"
        return "Видео слишком большое. Максимальный размер — 12 МБ"

    mime, data = _decode_data_url_media(
        data_url,
        ALLOWED_ASSET_MIMES,
        _limit,
        "Неподдерживаемый формат файла. Разрешены JPEG, PNG, WebP, GIF, MP4, WebM, MOV и M4V",
        _size_detail,
    )
    kind = "image" if mime in ALLOWED_IMAGE_MIMES else "video"
    return {
        "data": data,
        "mime": mime,
        "kind": kind,
        "filename": safe_filename(filename, mime),
        "size": len(data),
    }


def decode_profile_photo(data_url: Any) -> Dict[str, Any]:
    """Фото профиля: JPEG/PNG/WebP ≤ 2 МБ."""
    mime, data = _decode_data_url_media(
        data_url,
        PROFILE_PHOTO_MIMES,
        lambda _mime: MAX_PROFILE_PHOTO_BYTES,
        "Неподдерживаемый формат фото. Разрешены JPEG, PNG и WebP",
        lambda _mime: "Фото слишком большое. Максимальный размер — 2 МБ",
    )
    return {"mime": mime, "data": data, "size": len(data)}


def photo_payload(row: Dict[str, Any]) -> Dict[str, Any]:
    photo_id = int(row.get("id") or 0)
    return {
        "id": photo_id,
        "url": f"/social/photos/{photo_id}",
        "created_at": _iso(row.get("created_at")),
    }


# ---------------------------------------------------------------------------
# Чаты: сообщения любому существующему пользователю без дружбы
# ---------------------------------------------------------------------------

def normalize_chat_text(value: Any) -> str:
    """Текст сообщения: trim, переводы строк сохраняются, до 2000 символов."""
    if value is None:
        return ""
    if not isinstance(value, str):
        raise FeedValidationError("Текст сообщения должен быть строкой")
    text = _clean_user_text(value).strip()
    if len(text) > MAX_CHAT_TEXT_LEN:
        raise FeedValidationError(
            f"Сообщение не должно быть длиннее {MAX_CHAT_TEXT_LEN} символов"
        )
    return text


def _clean_card_text(value: Any, limit: int, single_line: bool = False) -> str:
    if not isinstance(value, str):
        return ""
    text = _clean_user_text(value)
    if single_line:
        text = re.sub(r"\s+", " ", text)
    return text.strip()[:limit]


def _sanitize_card_value(value: Any, depth: int = 0) -> Any:
    """JSON-безопасная очистка произвольной карточки (с ограничением вложенности)."""
    if value is None or isinstance(value, (bool, int)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, str):
        return _clean_user_text(value)[:500]
    if depth >= 4:
        return None
    if isinstance(value, list):
        return [_sanitize_card_value(item, depth + 1) for item in value[:100]]
    if isinstance(value, dict):
        result: Dict[str, Any] = {}
        for key, item in list(value.items())[:64]:
            if not isinstance(key, str):
                continue
            clean_key = re.sub(r"\s+", " ", _clean_user_text(key)).strip()[:64]
            if not clean_key:
                continue
            result[clean_key] = _sanitize_card_value(item, depth + 1)
        return result
    return None


def normalize_chat_card(card: Any) -> Optional[Dict[str, Any]]:
    """Санитизирует карточку сообщения чата.

    Поддерживает карточку репоста (``kind: "repost"``), стандартные карточки
    social.py (achievement/streak/course/stat) и произвольный небольшой dict
    (до 4 КБ JSON).
    """
    if card is None:
        return None
    if not isinstance(card, dict):
        raise FeedValidationError("Карточка сообщения должна быть объектом")
    if not card:
        return None
    kind = card.get("kind")
    kind = kind.strip().lower() if isinstance(kind, str) else ""
    normalized: Optional[Dict[str, Any]]
    if kind == "repost":
        raw_post_id = card.get("post_id")
        if isinstance(raw_post_id, bool) or not isinstance(
            raw_post_id, (int, float, str)
        ):
            raise FeedValidationError(
                "Некорректная карточка репоста: укажите post_id"
            )
        if isinstance(raw_post_id, float) and not raw_post_id.is_integer():
            raise FeedValidationError(
                "Некорректная карточка репоста: укажите post_id"
            )
        try:
            post_id = int(raw_post_id)
        except (TypeError, ValueError):
            raise FeedValidationError(
                "Некорректная карточка репоста: укажите post_id"
            ) from None
        if post_id < 1:
            raise FeedValidationError(
                "Некорректная карточка репоста: укажите post_id"
            )
        normalized = {"kind": "repost", "post_id": post_id}
        title = _clean_card_text(
            card.get("title"), REPOST_TITLE_LEN, single_line=True
        )
        if title:
            normalized["title"] = title
        excerpt = _clean_card_text(card.get("excerpt"), REPOST_EXCERPT_LEN)
        if excerpt:
            normalized["excerpt"] = excerpt
        author_raw = card.get("author")
        if isinstance(author_raw, dict):
            author: Dict[str, Any] = {}
            tg = author_raw.get("telegram_id")
            if isinstance(tg, int) and not isinstance(tg, bool):
                author["telegram_id"] = tg
            username = _clean_card_text(
                author_raw.get("username"), 64, single_line=True
            )
            if username:
                author["username"] = username
            if author:
                normalized["author"] = author
    elif kind in social.CARD_KINDS:
        try:
            normalized = social.normalize_card(card)
        except (ValueError, TypeError) as exc:
            raise FeedValidationError("Некорректная карточка сообщения") from exc
    else:
        # Произвольную карточку ограничиваем по исходному размеру: иначе
        # длинные строки молча обрезались бы и клиент не узнал о превышении.
        try:
            raw_encoded = json.dumps(
                card, ensure_ascii=False, allow_nan=False
            ).encode("utf-8")
        except (TypeError, ValueError) as exc:
            raise FeedValidationError("Некорректная карточка сообщения") from exc
        if len(raw_encoded) > MAX_CHAT_CARD_BYTES:
            raise FeedValidationError(
                "Карточка сообщения слишком большая. Максимальный размер — 4 КБ"
            )
        sanitized = _sanitize_card_value(card, 0)
        if not isinstance(sanitized, dict):
            raise FeedValidationError("Карточка сообщения должна быть объектом")
        normalized = sanitized
    if not normalized:
        return None
    try:
        encoded = json.dumps(
            normalized, ensure_ascii=False, allow_nan=False
        ).encode("utf-8")
    except (TypeError, ValueError) as exc:
        raise FeedValidationError("Некорректная карточка сообщения") from exc
    if len(encoded) > MAX_CHAT_CARD_BYTES:
        raise FeedValidationError(
            "Карточка сообщения слишком большая. Максимальный размер — 4 КБ"
        )
    return normalized


def validate_chat_message(raw_text: Any, raw_card: Any) -> Dict[str, Any]:
    """Валидирует сообщение чата: нужен непустой текст или карточка."""
    text = normalize_chat_text(raw_text)
    card = normalize_chat_card(raw_card)
    if not text and card is None:
        raise FeedValidationError("Сообщение не может быть пустым")
    return {"text": text, "card": card}


def chat_message_payload(row: Dict[str, Any], viewer_id: int) -> Dict[str, Any]:
    """Сообщение social_messages в форме для чата (с признаком ``mine``)."""
    payload = social.message_payload(row)
    payload["mine"] = int(payload["from_id"]) == int(viewer_id)
    return payload


def chat_user_payload(row: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "telegram_id": int(row.get("telegram_id") or 0),
        "username": str(row.get("username") or ""),
        "avatar_url": row.get("avatar_url") or None,
        "xp": int(row.get("total_xp") or 0),
        "streak": int(row.get("streak_days") or 0),
    }


def new_media_token() -> str:
    """Токен публичного URL видео: 18 случайных байт в URL-safe base64."""
    return secrets.token_urlsafe(18)


def parse_range_header(
    header: Optional[str], total: int
) -> Optional[Tuple[int, int]]:
    """Разбирает один Range-диапазон ``bytes=``.

    Возвращает включительный ``(start, end)``, ``None`` — если заголовка нет
    или он не подходит (отдаём файл целиком, 200). Для корректного, но
    невыполнимого диапазона бросает ``RangeNotSatisfiable`` (→ 416).
    """
    if not header or total <= 0:
        return None
    value = header.strip()
    if not value.lower().startswith("bytes="):
        return None
    spec = value[6:].strip()
    if not spec or "," in spec or "-" not in spec:
        return None
    start_raw, end_raw = spec.split("-", 1)
    start_raw = start_raw.strip()
    end_raw = end_raw.strip()
    if not start_raw and not end_raw:
        return None
    if not start_raw:
        try:
            suffix = int(end_raw)
        except ValueError:
            return None
        if suffix <= 0:
            raise RangeNotSatisfiable("суффикс Range должен быть положительным")
        return max(0, total - suffix), total - 1
    try:
        start = int(start_raw)
    except ValueError:
        return None
    if start < 0:
        return None
    if end_raw:
        try:
            end = int(end_raw)
        except ValueError:
            return None
        if end < start:
            return None
    else:
        end = total - 1
    if start >= total:
        raise RangeNotSatisfiable("начало Range за пределами файла")
    return start, min(end, total - 1)


def _iso(value: Any) -> Any:
    return value.isoformat() if hasattr(value, "isoformat") else value


def _maybe_json(value: Any) -> Any:
    if isinstance(value, dict):
        return value
    if isinstance(value, (str, bytes, bytearray)):
        try:
            decoded = json.loads(value)
        except (ValueError, TypeError):
            return {}
        return decoded if isinstance(decoded, dict) else {}
    return {}


def empty_reactions() -> Dict[str, int]:
    """Счётчики всех реакций из REACTIONS (нули), в порядке контракта."""
    return {reaction: 0 for reaction in REACTIONS}


def fill_reaction_counts(rows: Any) -> Dict[str, int]:
    """Сводит строки (reaction, n) к словарю из REACTIONS."""
    counts = empty_reactions()
    for row in rows or []:
        reaction = row.get("reaction") if hasattr(row, "get") else None
        if reaction in counts:
            counts[reaction] = int(row.get("n") or 0)
    return counts


def group_reaction_counts(rows: Any) -> Dict[int, Dict[str, int]]:
    """Группирует строки (post_id, reaction, n) по постам."""
    grouped: Dict[int, Dict[str, int]] = {}
    for row in rows or []:
        if not hasattr(row, "get"):
            continue
        reaction = row.get("reaction")
        if reaction not in REACTIONS:
            continue
        try:
            post_id = int(row.get("post_id") or 0)
        except (TypeError, ValueError):
            continue
        grouped.setdefault(post_id, empty_reactions())[reaction] = int(
            row.get("n") or 0
        )
    return grouped


def post_payload(
    row: Dict[str, Any],
    counts: Optional[Dict[str, int]] = None,
    viewer_id: Optional[int] = None,
) -> Dict[str, Any]:
    """Сериализует строку выборки ленты в JSON-форму Post из контракта."""
    feed_counts = empty_reactions()
    if isinstance(counts, dict):
        for reaction in REACTIONS:
            try:
                feed_counts[reaction] = int(counts.get(reaction) or 0)
            except (TypeError, ValueError):
                feed_counts[reaction] = 0
    tags_raw = row.get("tags")
    if isinstance(tags_raw, str):
        try:
            tags_raw = json.loads(tags_raw)
        except ValueError:
            tags_raw = []
    if not isinstance(tags_raw, (list, tuple)):
        tags_raw = []
    tags = [str(tag) for tag in tags_raw if isinstance(tag, str) and tag]
    my_reaction = row.get("my_reaction")
    if my_reaction not in REACTIONS:
        my_reaction = None
    author_id = int(row.get("author_id") or 0)
    token = row.get("media_token")
    try:
        viewer = int(viewer_id) if viewer_id is not None else None
    except (TypeError, ValueError):
        viewer = None
    return {
        "id": int(row.get("id") or 0),
        "author": {
            "telegram_id": author_id,
            "username": str(row.get("author_username") or ""),
            "xp": int(row.get("author_xp") or 0),
            "streak": int(row.get("author_streak") or 0),
        },
        "title": row.get("title") or "",
        "body": row.get("body") or "",
        "tags": tags,
        "style": normalize_style(_maybe_json(row.get("style_json"))),
        "content": normalize_content(_maybe_json(row.get("content_json"))),
        "video_url": f"/social/media/{token}" if token else None,
        "created_at": _iso(row.get("created_at")),
        "reactions": feed_counts,
        "my_reaction": my_reaction,
        "comments_count": int(row.get("comments_count") or 0),
        "reposts_count": int(row.get("reposts_count") or 0),
        "reposted": bool(row.get("reposted")),
        "mine": viewer is not None and author_id == viewer,
    }


def comment_payload(row: Dict[str, Any]) -> Dict[str, Any]:
    """Сериализует строку комментария в JSON-форму Comment из контракта."""
    return {
        "id": int(row.get("id") or 0),
        "author": {
            "telegram_id": int(row.get("author_id") or 0),
            "username": str(row.get("author_username") or ""),
        },
        "text": row.get("text") or "",
        "created_at": _iso(row.get("created_at")),
    }


# ---------------------------------------------------------------------------
# Анти-спам (in-memory, на пользователя)
# ---------------------------------------------------------------------------

def reset_rate_limit() -> None:
    """Сбрасывает анти-спам (используется тестами)."""
    with _rate_lock:
        _last_post_at.clear()


def _reserve_post_slot(user_id: int) -> float:
    """Занимает слот публикации; при слишком частом запросе — HTTP 429."""
    now = time.monotonic()
    with _rate_lock:
        last = _last_post_at.get(user_id)
        if last is not None:
            elapsed = now - last
            if elapsed < POST_RATE_WINDOW_SEC:
                wait = POST_RATE_WINDOW_SEC - elapsed
                seconds = max(1, int(math.ceil(wait)))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=(
                        "Слишком часто: новый пост можно опубликовать раз в "
                        f"{int(POST_RATE_WINDOW_SEC)} секунд. Повторите через {seconds} с."
                    ),
                    headers={"Retry-After": str(seconds)},
                )
        _last_post_at[user_id] = now
        return now


def _release_post_slot(user_id: int, reserved_at: float) -> None:
    """Возвращает слот, если пост так и не был создан (ошибка БД и т.п.)."""
    with _rate_lock:
        if _last_post_at.get(user_id) == reserved_at:
            _last_post_at.pop(user_id, None)


# ---------------------------------------------------------------------------
# БД
# ---------------------------------------------------------------------------

@contextmanager
def _cursor() -> Iterator[Any]:
    """Соединение + RealDictCursor с ленивым применением DDL.

    ``StorageError``/ошибки psycopg2 превращаются в 503 с русским текстом:
    клиент должен видеть «сервис недоступен», а не голый traceback.
    """
    global _schema_ready
    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            applied = False
            if not _schema_ready:
                with _schema_lock:
                    if not _schema_ready:
                        # Сериализуем DDL между процессами на время транзакции.
                        cur.execute("SELECT pg_advisory_xact_lock(%s)", (_DDL_LOCK_KEY,))
                        for statement in ddl_statements():
                            cur.execute(statement)
                        applied = True
            yield cur
        if applied:
            _schema_ready = True
    except subscriptions.StorageError as exc:
        logger.error("БД ленты сообщества недоступна: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=SERVICE_UNAVAILABLE_DETAIL,
        ) from exc
    except psycopg2.Error as exc:
        logger.error("Ошибка БД ленты сообщества: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=SERVICE_UNAVAILABLE_DETAIL,
        ) from exc


def ensure_schema() -> None:
    """Публичная точка применения DDL (тесты/деплой)."""
    with _cursor():
        pass


def ensure_schema_safe() -> None:
    """Применяет DDL и никогда не роняет старт приложения."""
    try:
        ensure_schema()
    except Exception as exc:  # noqa: BLE001 - старт не должен падать
        logger.warning("Не удалось применить DDL ленты сообщества: %s", exc)


def _ensure_user(cur, telegram_id: int, username: str = "") -> None:
    """Создаёт строку users, если пользователь ещё не появлялся в state."""
    safe = clean_username(username) or f"OPERATOR_{telegram_id}"
    cur.execute(
        """
        INSERT INTO users (telegram_id, username) VALUES (%s, %s)
        ON CONFLICT (telegram_id) DO NOTHING
        """,
        (telegram_id, safe),
    )


def _username_for(cur, telegram_id: int) -> str:
    """Актуальный username из users (или безопасный фолбэк)."""
    cur.execute(
        "SELECT username FROM users WHERE telegram_id = %s", (telegram_id,)
    )
    row = cur.fetchone() or {}
    return str(row.get("username") or "") or f"OPERATOR_{telegram_id}"


def _post_exists(cur, post_id: int) -> bool:
    cur.execute("SELECT id FROM social_feed_posts WHERE id = %s", (post_id,))
    return cur.fetchone() is not None


def _seed_feed_if_empty(cur) -> bool:
    """Засевает 4 демо-поста, только если таблица постов пуста.

    Проверка повторяется под advisory-локом: два одновременных первых
    запроса не создадут дубли.
    """
    cur.execute("SELECT COUNT(*) AS n FROM social_feed_posts")
    row = cur.fetchone() or {}
    if int(row.get("n") or 0) > 0:
        return False

    cur.execute("SELECT pg_advisory_xact_lock(%s)", (_SEED_LOCK_KEY,))
    cur.execute("SELECT COUNT(*) AS n FROM social_feed_posts")
    row = cur.fetchone() or {}
    if int(row.get("n") or 0) > 0:
        return False

    for user in SEED_USERS:
        cur.execute(
            """
            INSERT INTO users (telegram_id, username, total_xp, streak_days)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (telegram_id) DO NOTHING
            """,
            (
                user["telegram_id"],
                user["username"],
                user["total_xp"],
                user["streak_days"],
            ),
        )
    now = _utc_now()
    for post in SEED_POSTS:
        cur.execute(
            """
            INSERT INTO social_feed_posts
                (author_id, title, body, tags, style_json, created_at)
            VALUES (%s, %s, %s, %s::text[], %s::jsonb, %s)
            """,
            (
                post["author_id"],
                post["title"],
                post["body"],
                list(post["tags"]),
                json.dumps(post["style"], ensure_ascii=False),
                now - dt.timedelta(hours=int(post["offset_hours"])),
            ),
        )
    logger.info("Лента сообщества: добавлены 4 демо-поста")
    return True


_POST_SELECT = """
SELECT
    p.id,
    p.author_id,
    p.title,
    p.body,
    p.tags,
    p.style_json,
    p.content_json,
    p.created_at,
    u.username AS author_username,
    u.total_xp AS author_xp,
    u.streak_days AS author_streak,
    m.token AS media_token,
    (SELECT COUNT(*) FROM social_post_comments c WHERE c.post_id = p.id)
        AS comments_count,
    (SELECT COUNT(*) FROM social_post_reposts r WHERE r.post_id = p.id)
        AS reposts_count,
    EXISTS (
        SELECT 1 FROM social_post_reposts r2
        WHERE r2.post_id = p.id AND r2.user_id = %s
    ) AS reposted,
    (
        SELECT r3.reaction FROM social_post_reactions r3
        WHERE r3.post_id = p.id AND r3.user_id = %s
    ) AS my_reaction
FROM social_feed_posts p
JOIN users u ON u.telegram_id = p.author_id
LEFT JOIN social_post_media m ON m.post_id = p.id
{where}
ORDER BY p.created_at DESC, p.id DESC
LIMIT %s
"""

_REACTION_COUNTS_SQL = """
SELECT post_id, reaction, COUNT(*) AS n
FROM social_post_reactions
WHERE post_id = ANY(%s)
GROUP BY post_id, reaction
"""

_COMMENTS_SELECT = """
SELECT
    c.id,
    c.author_id,
    c.text,
    c.created_at,
    u.username AS author_username
FROM social_post_comments c
JOIN users u ON u.telegram_id = c.author_id
WHERE c.post_id = %s
ORDER BY c.created_at ASC, c.id ASC
LIMIT %s
"""

_USER_PROFILE_SELECT = """
SELECT telegram_id, username, avatar_url, total_xp, streak_days
FROM users
WHERE telegram_id = %s
"""

_CHAT_USERS_SELECT = """
SELECT telegram_id, username, avatar_url, total_xp, streak_days
FROM users
WHERE telegram_id = ANY(%s)
"""

#: Сколько последних постов автора отдаёт публичный профиль.
PROFILE_POSTS_LIMIT = 30

#: Сколько XP нужно на следующий уровень (та же формула, что в widgets_api.py).
XP_PER_LEVEL = 250


def profile_level(xp: Any) -> int:
    """Уровень пользователя: 1 + total_xp // 250 (не меньше 1)."""
    try:
        value = int(xp or 0)
    except (TypeError, ValueError):
        value = 0
    return 1 + max(0, value) // XP_PER_LEVEL


def _ensure_seed_user(cur, telegram_id: int) -> None:
    """Создаёт строку системного (демо) пользователя, если её ещё нет.

    Нужно, чтобы публичные профили и чаты с seed-пользователями работали
    даже до первого сидирования ленты. Существующие данные не меняются.
    """
    for user in SEED_USERS:
        if int(user["telegram_id"]) == int(telegram_id):
            cur.execute(
                """
                INSERT INTO users (telegram_id, username, total_xp, streak_days)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (telegram_id) DO NOTHING
                """,
                (
                    user["telegram_id"],
                    user["username"],
                    user["total_xp"],
                    user["streak_days"],
                ),
            )
            return


def _fetch_posts(
    cur,
    viewer_id: int,
    limit: int,
    before_id: Optional[int] = None,
    post_id: Optional[int] = None,
    author_id: Optional[int] = None,
) -> List[Any]:
    """Выборка постов ленты (новые сверху) с данными автора и зрителя."""
    params: List[Any] = [viewer_id, viewer_id]
    where = ""
    if post_id is not None:
        where = "WHERE p.id = %s"
        params.append(post_id)
    elif before_id is not None:
        where = "WHERE p.id < %s"
        params.append(before_id)
    elif author_id is not None:
        where = "WHERE p.author_id = %s"
        params.append(author_id)
    params.append(limit)
    cur.execute(_POST_SELECT.format(where=where), tuple(params))
    return list(cur.fetchall() or [])


def _build_posts(cur, rows: Any, viewer_id: int) -> List[Dict[str, Any]]:
    """Добавляет к строкам постов агрегированные счётчики реакций."""
    rows = list(rows or [])
    if not rows:
        return []
    ids = [int(row["id"]) for row in rows]
    cur.execute(_REACTION_COUNTS_SQL, (ids,))
    grouped = group_reaction_counts(cur.fetchall() or [])
    return [
        post_payload(row, grouped.get(int(row["id"])), viewer_id) for row in rows
    ]


# ---------------------------------------------------------------------------
# Роутер и аутентификация
# ---------------------------------------------------------------------------

#: Та же зависимость, что в social.py (лениво импортирует main внутри себя).
require_identity = social.require_identity

router = APIRouter(prefix="/social", tags=["social-feed"])


# ---------------------------------------------------------------------------
# Модели запросов (семантическая валидация — чистыми функциями выше)
# ---------------------------------------------------------------------------

class PostCreateIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    title: Any = ""
    body: Any = ""
    tags: Any = None
    style: Any = None
    content: Any = None
    video_base64: Any = None
    video_mime: Any = None
    video_name: Any = None


class ReactionIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    reaction: Any = None


class CommentIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    text: Any = ""


class RepostIn(BaseModel):
    model_config = ConfigDict(extra="ignore")


class AssetUploadIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    data_url: Any = None
    filename: Any = None


class PhotoUploadIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    data_url: Any = None


class ChatSendIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    text: Any = ""
    card: Any = None


# ---------------------------------------------------------------------------
# Вспомогательные разборы параметров
# ---------------------------------------------------------------------------

def _identity_parts(identity: Any) -> Tuple[int, str]:
    """(telegram_id, username) из результата require_identity."""
    try:
        user_id = int(identity[0])
    except (TypeError, ValueError, IndexError, KeyError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Требуется вход"
        ) from exc
    username = ""
    try:
        if len(identity) > 1 and identity[1] is not None:
            username = str(identity[1])
    except TypeError:
        username = ""
    return user_id, username


def _parse_limit(
    raw: Any, default: int, minimum: int, maximum: int
) -> int:
    """Строгий разбор limit из query string (ошибка → 422 по-русски)."""
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        return default
    if isinstance(raw, bool):
        raise HTTPException(status_code=422, detail="Параметр limit должен быть целым числом")
    try:
        value = int(str(raw).strip())
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=422, detail="Параметр limit должен быть целым числом"
        ) from exc
    if value < minimum or value > maximum:
        raise HTTPException(
            status_code=422,
            detail=f"Параметр limit должен быть от {minimum} до {maximum}",
        )
    return value


def _parse_before_id(raw: Any) -> Optional[int]:
    """Курсор before_id: положительное целое или None."""
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        return None
    if isinstance(raw, bool):
        raise HTTPException(status_code=422, detail="Некорректный курсор before_id")
    try:
        value = int(str(raw).strip())
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=422, detail="Некорректный курсор before_id"
        ) from exc
    if value < 1:
        raise HTTPException(status_code=422, detail="Некорректный курсор before_id")
    return value


def _validate_or_422(func, *args) -> Any:
    """Вызывает чистый валидатор, превращая FeedValidationError в 422."""
    try:
        return func(*args)
    except FeedValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Эндпоинты: лента постов
# ---------------------------------------------------------------------------

@router.get("/posts")
async def list_posts(
    limit: str = Query(default=str(DEFAULT_POSTS_LIMIT)),
    before_id: Optional[str] = Query(default=None),
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Общая лента постов (новые сверху), курсорная пагинация по id."""
    viewer_id, _username = _identity_parts(identity)
    lim = _parse_limit(limit, DEFAULT_POSTS_LIMIT, 1, MAX_POSTS_LIMIT)
    cursor_before = _parse_before_id(before_id)

    with _cursor() as cur:
        _seed_feed_if_empty(cur)
        rows = _fetch_posts(cur, viewer_id, lim + 1, before_id=cursor_before)
        posts = _build_posts(cur, rows, viewer_id)

    has_more = len(posts) > lim
    posts = posts[:lim]
    next_before_id = (
        int(posts[-1]["id"]) if has_more and posts else None
    )
    return {"ok": True, "posts": posts, "next_before_id": next_before_id}


@router.post("/posts", status_code=status.HTTP_201_CREATED)
async def create_post(
    payload: PostCreateIn,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Публикует пост (текст/стиль/теги и опциональное видео в base64)."""
    author_id, username = _identity_parts(identity)
    data = _validate_or_422(validate_post_payload, payload.model_dump())

    reserved_at = _reserve_post_slot(author_id)
    try:
        with _cursor() as cur:
            _ensure_user(cur, author_id, username)
            cur.execute(
                """
                INSERT INTO social_feed_posts
                    (author_id, title, body, tags, style_json, content_json)
                VALUES (%s, %s, %s, %s::text[], %s::jsonb, %s::jsonb)
                RETURNING id, created_at
                """,
                (
                    author_id,
                    data["title"],
                    data["body"],
                    data["tags"],
                    json.dumps(data["style"], ensure_ascii=False),
                    json.dumps(data["content"], ensure_ascii=False),
                ),
            )
            inserted = cur.fetchone() or {}
            post_id = int(inserted["id"])
            video = data.get("video")
            if video:
                token = new_media_token()
                cur.execute(
                    """
                    INSERT INTO social_post_media
                        (post_id, token, mime, filename, size, data)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    """,
                    (
                        post_id,
                        token,
                        video["mime"],
                        video["filename"],
                        video["size"],
                        psycopg2.Binary(video["data"]),
                    ),
                )
            rows = _fetch_posts(cur, author_id, 1, post_id=post_id)
            built = _build_posts(cur, rows, author_id)
            if not built:
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail=SERVICE_UNAVAILABLE_DETAIL,
                )
            post = built[0]
    except BaseException:
        _release_post_slot(author_id, reserved_at)
        raise
    return {"ok": True, "post": post}


@router.delete("/posts/{post_id}")
async def delete_post(
    post_id: int,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Удаляет свой пост (чужой — 403, несуществующий — 404)."""
    viewer_id, _username = _identity_parts(identity)
    with _cursor() as cur:
        cur.execute(
            "SELECT author_id FROM social_feed_posts WHERE id = %s", (post_id,)
        )
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=POST_NOT_FOUND_DETAIL)
        if int(row.get("author_id") or 0) != viewer_id:
            raise HTTPException(
                status_code=403, detail="Можно удалить только свой пост"
            )
        cur.execute(
            "DELETE FROM social_feed_posts WHERE id = %s AND author_id = %s",
            (post_id, viewer_id),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail=POST_NOT_FOUND_DETAIL)
    return {"ok": True, "deleted": True}


# ---------------------------------------------------------------------------
# Эндпоинты: реакции
# ---------------------------------------------------------------------------

@router.post("/posts/{post_id}/reactions")
async def toggle_reaction(
    post_id: int,
    payload: ReactionIn,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Toggle реакции: та же → удалить, другая → заменить."""
    viewer_id, username = _identity_parts(identity)
    reaction = _validate_or_422(normalize_reaction, payload.reaction)

    with _cursor() as cur:
        if not _post_exists(cur, post_id):
            raise HTTPException(status_code=404, detail=POST_NOT_FOUND_DETAIL)
        _ensure_user(cur, viewer_id, username)
        cur.execute(
            """
            SELECT reaction FROM social_post_reactions
            WHERE post_id = %s AND user_id = %s
            """,
            (post_id, viewer_id),
        )
        existing = cur.fetchone()
        if existing is not None and existing.get("reaction") == reaction:
            cur.execute(
                """
                DELETE FROM social_post_reactions
                WHERE post_id = %s AND user_id = %s
                """,
                (post_id, viewer_id),
            )
            my_reaction: Optional[str] = None
        elif existing is not None:
            cur.execute(
                """
                UPDATE social_post_reactions
                SET reaction = %s, created_at = NOW()
                WHERE post_id = %s AND user_id = %s
                """,
                (reaction, post_id, viewer_id),
            )
            my_reaction = reaction
        else:
            cur.execute(
                """
                INSERT INTO social_post_reactions (post_id, user_id, reaction)
                VALUES (%s, %s, %s)
                """,
                (post_id, viewer_id, reaction),
            )
            my_reaction = reaction
        cur.execute(
            """
            SELECT reaction, COUNT(*) AS n
            FROM social_post_reactions
            WHERE post_id = %s
            GROUP BY reaction
            """,
            (post_id,),
        )
        counts = fill_reaction_counts(cur.fetchall() or [])
    return {"ok": True, "reactions": counts, "my_reaction": my_reaction}


# ---------------------------------------------------------------------------
# Эндпоинты: комментарии
# ---------------------------------------------------------------------------

@router.get("/posts/{post_id}/comments")
async def list_comments(
    post_id: int,
    limit: str = Query(default=str(DEFAULT_COMMENTS_LIMIT)),
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Комментарии к посту, старые сверху; total — всего комментариев."""
    _identity_parts(identity)
    lim = _parse_limit(limit, DEFAULT_COMMENTS_LIMIT, 1, MAX_COMMENTS_LIMIT)
    with _cursor() as cur:
        if not _post_exists(cur, post_id):
            raise HTTPException(status_code=404, detail=POST_NOT_FOUND_DETAIL)
        cur.execute(_COMMENTS_SELECT, (post_id, lim))
        rows = list(cur.fetchall() or [])
        cur.execute(
            "SELECT COUNT(*) AS n FROM social_post_comments WHERE post_id = %s",
            (post_id,),
        )
        total = int((cur.fetchone() or {}).get("n") or 0)
    return {
        "ok": True,
        "comments": [comment_payload(row) for row in rows],
        "total": total,
    }


@router.post("/posts/{post_id}/comments", status_code=status.HTTP_201_CREATED)
async def create_comment(
    post_id: int,
    payload: CommentIn,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Добавляет комментарий (1..1000 символов) к посту."""
    viewer_id, username = _identity_parts(identity)
    text = _validate_or_422(normalize_comment_text, payload.text)

    with _cursor() as cur:
        if not _post_exists(cur, post_id):
            raise HTTPException(status_code=404, detail=POST_NOT_FOUND_DETAIL)
        _ensure_user(cur, viewer_id, username)
        cur.execute(
            """
            INSERT INTO social_post_comments (post_id, author_id, text)
            VALUES (%s, %s, %s)
            RETURNING id, created_at
            """,
            (post_id, viewer_id, text),
        )
        inserted = cur.fetchone() or {}
        comment_id = int(inserted["id"])
        created_at = inserted.get("created_at")
        stored_username = _username_for(cur, viewer_id)
        cur.execute(
            "SELECT COUNT(*) AS n FROM social_post_comments WHERE post_id = %s",
            (post_id,),
        )
        total = int((cur.fetchone() or {}).get("n") or 0)
    comment = {
        "id": comment_id,
        "author": {"telegram_id": viewer_id, "username": stored_username},
        "text": text,
        "created_at": _iso(created_at),
    }
    return {"ok": True, "comment": comment, "comments_count": total}


# ---------------------------------------------------------------------------
# Эндпоинты: репосты
# ---------------------------------------------------------------------------

@router.post("/posts/{post_id}/repost")
async def toggle_repost(
    post_id: int,
    payload: Optional[RepostIn] = Body(default=None),
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Toggle репоста текущего пользователя (пустое тело или {})."""
    viewer_id, username = _identity_parts(identity)
    del payload  # тело не несёт данных: пустое или {}
    with _cursor() as cur:
        if not _post_exists(cur, post_id):
            raise HTTPException(status_code=404, detail=POST_NOT_FOUND_DETAIL)
        _ensure_user(cur, viewer_id, username)
        cur.execute(
            """
            SELECT 1 AS present FROM social_post_reposts
            WHERE post_id = %s AND user_id = %s
            """,
            (post_id, viewer_id),
        )
        exists = cur.fetchone() is not None
        if exists:
            cur.execute(
                """
                DELETE FROM social_post_reposts
                WHERE post_id = %s AND user_id = %s
                """,
                (post_id, viewer_id),
            )
            reposted = False
        else:
            cur.execute(
                """
                INSERT INTO social_post_reposts (post_id, user_id)
                VALUES (%s, %s)
                """,
                (post_id, viewer_id),
            )
            reposted = True
        cur.execute(
            "SELECT COUNT(*) AS n FROM social_post_reposts WHERE post_id = %s",
            (post_id,),
        )
        count = int((cur.fetchone() or {}).get("n") or 0)
    return {"ok": True, "reposted": reposted, "reposts_count": count}


# ---------------------------------------------------------------------------
# Эндпоинты: публичное видео (без авторизации)
# ---------------------------------------------------------------------------

@router.get("/media/{token}")
async def get_media(token: str, request: Request) -> Response:
    """Отдаёт байты видео по токену; поддерживает один Range-диапазон (206)."""
    if not _TOKEN_RE.match(token or ""):
        raise HTTPException(status_code=404, detail=MEDIA_NOT_FOUND_DETAIL)
    with _cursor() as cur:
        cur.execute(
            """
            SELECT mime, filename, size, data
            FROM social_post_media
            WHERE token = %s
            """,
            (token,),
        )
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=MEDIA_NOT_FOUND_DETAIL)

    raw = row.get("data")
    data = bytes(raw) if raw is not None else b""
    mime = str(row.get("mime") or "")
    if mime not in ALLOWED_VIDEO_MIMES:
        mime = "application/octet-stream"
    total = len(data)
    headers = {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Accept-Ranges": "bytes",
        "X-Content-Type-Options": "nosniff",
    }
    range_header = request.headers.get("range")
    try:
        parsed = parse_range_header(range_header, total)
    except RangeNotSatisfiable:
        headers["Content-Range"] = f"bytes */{total}"
        return Response(status_code=416, headers=headers)
    if parsed is None:
        return Response(content=data, media_type=mime, headers=headers)
    start, end = parsed
    headers["Content-Range"] = f"bytes {start}-{end}/{total}"
    return Response(
        content=data[start : end + 1],
        status_code=206,
        media_type=mime,
        headers=headers,
    )


# ---------------------------------------------------------------------------
# Эндпоинты: медиа-ассеты постов (загрузка — auth, чтение — public)
# ---------------------------------------------------------------------------

ASSET_NOT_FOUND_DETAIL = "Файл не найден"
PHOTO_NOT_FOUND_DETAIL = "Фото не найдено"
USER_NOT_FOUND_DETAIL = "Пользователь не найден"
SELF_CHAT_DETAIL = "Нельзя писать самому себе"

_THREAD_SELECT = """
SELECT id, from_id, to_id, text, card_json, created_at, read_at
FROM social_messages
WHERE ((from_id = %s AND to_id = %s) OR (from_id = %s AND to_id = %s))
{extra}
ORDER BY id {direction}
LIMIT %s
"""


def _serve_media_bytes(request: Request, data: bytes, mime: str) -> Response:
    """Отдаёт байты с поддержкой одного Range-диапазона (206/416)."""
    total = len(data)
    headers = {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Accept-Ranges": "bytes",
        "X-Content-Type-Options": "nosniff",
    }
    try:
        parsed = parse_range_header(request.headers.get("range"), total)
    except RangeNotSatisfiable:
        headers["Content-Range"] = f"bytes */{total}"
        return Response(status_code=416, headers=headers)
    if parsed is None:
        return Response(content=data, media_type=mime, headers=headers)
    start, end = parsed
    headers["Content-Range"] = f"bytes {start}-{end}/{total}"
    return Response(
        content=data[start : end + 1],
        status_code=206,
        media_type=mime,
        headers=headers,
    )


@router.post("/assets/upload", status_code=status.HTTP_201_CREATED)
async def upload_asset(
    payload: AssetUploadIn,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Загружает изображение (≤ 3 МБ) или видео (≤ 12 МБ) из data URL."""
    user_id, username = _identity_parts(identity)
    asset = _validate_or_422(
        decode_media_asset, payload.data_url, payload.filename
    )
    token = new_media_token()
    with _cursor() as cur:
        _ensure_user(cur, user_id, username)
        cur.execute(
            """
            INSERT INTO social_media_assets
                (token, owner_id, kind, mime, filename, size, data)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (
                token,
                user_id,
                asset["kind"],
                asset["mime"],
                asset["filename"],
                asset["size"],
                psycopg2.Binary(asset["data"]),
            ),
        )
    return {
        "token": token,
        "url": f"{ASSET_URL_PREFIX}{token}",
        "kind": asset["kind"],
        "mime": asset["mime"],
        "size": asset["size"],
    }


@router.get("/assets/{token}")
async def get_asset(token: str, request: Request) -> Response:
    """Публично отдаёт загруженный ассет (с Range для видео)."""
    if not _TOKEN_RE.match(token or ""):
        raise HTTPException(status_code=404, detail=ASSET_NOT_FOUND_DETAIL)
    with _cursor() as cur:
        cur.execute(
            """
            SELECT mime, filename, size, data
            FROM social_media_assets
            WHERE token = %s
            """,
            (token,),
        )
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=ASSET_NOT_FOUND_DETAIL)
    raw = row.get("data")
    data = bytes(raw) if raw is not None else b""
    mime = str(row.get("mime") or "")
    if mime not in ALLOWED_ASSET_MIMES:
        mime = "application/octet-stream"
    return _serve_media_bytes(request, data, mime)


# ---------------------------------------------------------------------------
# Эндпоинты: публичный профиль и фото профиля
# ---------------------------------------------------------------------------

@router.get("/photos/{photo_id}")
async def get_profile_photo(photo_id: int) -> Response:
    """Публично отдаёт байты фото профиля по id."""
    with _cursor() as cur:
        cur.execute(
            "SELECT mime, data FROM social_profile_photos WHERE id = %s",
            (photo_id,),
        )
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=PHOTO_NOT_FOUND_DETAIL)
    raw = row.get("data")
    data = bytes(raw) if raw is not None else b""
    mime = str(row.get("mime") or "")
    if mime not in PROFILE_PHOTO_MIMES:
        mime = "application/octet-stream"
    return Response(
        content=data,
        media_type=mime,
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/profile/photos", status_code=status.HTTP_201_CREATED)
async def upload_profile_photo(
    payload: PhotoUploadIn,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Добавляет фото в профиль (JPEG/PNG/WebP ≤ 2 МБ, не больше 12 фото)."""
    user_id, username = _identity_parts(identity)
    photo = _validate_or_422(decode_profile_photo, payload.data_url)
    with _cursor() as cur:
        _ensure_user(cur, user_id, username)
        cur.execute(
            "SELECT COUNT(*) AS n FROM social_profile_photos WHERE user_id = %s",
            (user_id,),
        )
        count = int((cur.fetchone() or {}).get("n") or 0)
        if count >= MAX_PROFILE_PHOTOS:
            raise HTTPException(
                status_code=422,
                detail=f"Можно добавить не больше {MAX_PROFILE_PHOTOS} фото в профиль",
            )
        cur.execute(
            """
            INSERT INTO social_profile_photos (user_id, token, mime, data)
            VALUES (%s, %s, %s, %s)
            RETURNING id, created_at
            """,
            (
                user_id,
                new_media_token(),
                photo["mime"],
                psycopg2.Binary(photo["data"]),
            ),
        )
        row = cur.fetchone() or {}
    return photo_payload(row)


@router.delete("/profile/photos/{photo_id}")
async def delete_profile_photo(
    photo_id: int,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Удаляет своё фото профиля (чужое или несуществующее → 404)."""
    user_id, _username = _identity_parts(identity)
    with _cursor() as cur:
        cur.execute(
            "DELETE FROM social_profile_photos WHERE id = %s AND user_id = %s",
            (photo_id, user_id),
        )
        if int(getattr(cur, "rowcount", 0) or 0) == 0:
            raise HTTPException(status_code=404, detail=PHOTO_NOT_FOUND_DETAIL)
    return {"ok": True, "deleted": True}


def _profile_payload(
    cur, user_row: Dict[str, Any], viewer_id: int
) -> Dict[str, Any]:
    """Полная форма публичного профиля (та же для /profile и /profile/{id})."""
    uid = int(user_row.get("telegram_id") or 0)
    xp = int(user_row.get("total_xp") or 0)
    cur.execute(
        """
        SELECT id, created_at
        FROM social_profile_photos
        WHERE user_id = %s
        ORDER BY created_at DESC, id DESC
        """,
        (uid,),
    )
    photos = [photo_payload(r) for r in (cur.fetchall() or [])]
    cur.execute(
        "SELECT COUNT(*) AS n FROM social_feed_posts WHERE author_id = %s",
        (uid,),
    )
    posts_count = int((cur.fetchone() or {}).get("n") or 0)
    rows = _fetch_posts(cur, viewer_id, PROFILE_POSTS_LIMIT, author_id=uid)
    posts = _build_posts(cur, rows, viewer_id)
    return {
        "telegram_id": uid,
        "username": str(user_row.get("username") or ""),
        "avatar_url": user_row.get("avatar_url") or None,
        "xp": xp,
        "streak": int(user_row.get("streak_days") or 0),
        "level": profile_level(xp),
        "photos": photos,
        "posts_count": posts_count,
        "is_me": uid == int(viewer_id),
        "can_message": uid != int(viewer_id),
        "posts": posts,
    }


@router.get("/profile")
async def get_my_profile(
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Профиль текущего пользователя (создаёт запись users при необходимости)."""
    viewer_id, username = _identity_parts(identity)
    with _cursor() as cur:
        _ensure_user(cur, viewer_id, username)
        cur.execute(_USER_PROFILE_SELECT, (viewer_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=USER_NOT_FOUND_DETAIL)
        payload = _profile_payload(cur, row, viewer_id)
    return payload


@router.get("/profile/{user_id}")
async def get_user_profile(
    user_id: int,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Публичный профиль любого существующего пользователя (включая seed)."""
    viewer_id, _username = _identity_parts(identity)
    with _cursor() as cur:
        _ensure_seed_user(cur, user_id)
        cur.execute(_USER_PROFILE_SELECT, (user_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=USER_NOT_FOUND_DETAIL)
        payload = _profile_payload(cur, row, viewer_id)
    return payload


# ---------------------------------------------------------------------------
# Эндпоинты: чаты с любыми существующими пользователями (без дружбы)
# ---------------------------------------------------------------------------

def _parse_after_id(raw: Any) -> Optional[int]:
    """Курсор after_id: положительное целое или None (некорректный → 422)."""
    if raw is None:
        return None
    value = str(raw).strip()
    if not value:
        return None
    try:
        parsed = int(value)
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=422,
            detail="Параметр after_id должен быть целым числом",
        ) from exc
    return parsed if parsed > 0 else None


@router.get("/chats")
async def list_chats(
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Список диалогов пользователя: по последнему сообщению, новые сверху."""
    me, _username = _identity_parts(identity)
    with _cursor() as cur:
        cur.execute(
            """
            SELECT peer_id, MAX(id) AS last_id
            FROM (
                SELECT id,
                       CASE WHEN from_id = %s THEN to_id ELSE from_id END AS peer_id
                FROM social_messages
                WHERE from_id = %s OR to_id = %s
            ) AS dialogs
            GROUP BY peer_id
            """,
            (me, me, me),
        )
        pairs = list(cur.fetchall() or [])
        if not pairs:
            return {"chats": []}
        peer_ids = [
            int(p["peer_id"]) for p in pairs if p.get("peer_id") is not None
        ]
        last_ids = [
            int(p["last_id"]) for p in pairs if p.get("last_id") is not None
        ]
        cur.execute(
            """
            SELECT id, from_id, to_id, text, card_json, created_at, read_at
            FROM social_messages
            WHERE id = ANY(%s)
            """,
            (last_ids,),
        )
        last_rows = {int(r["id"]): r for r in (cur.fetchall() or [])}
        cur.execute(_CHAT_USERS_SELECT, (peer_ids,))
        users = {int(r["telegram_id"]): r for r in (cur.fetchall() or [])}
        cur.execute(
            """
            SELECT from_id, COUNT(*) AS n
            FROM social_messages
            WHERE to_id = %s AND read_at IS NULL
            GROUP BY from_id
            """,
            (me,),
        )
        unread = {
            int(r["from_id"]): int(r.get("n") or 0)
            for r in (cur.fetchall() or [])
        }
    chats: List[Dict[str, Any]] = []
    for pair in pairs:
        peer_id = int(pair.get("peer_id") or 0)
        last = last_rows.get(int(pair.get("last_id") or 0))
        user_row = users.get(peer_id)
        if last is None or user_row is None:
            continue
        created = last.get("created_at")
        chats.append(
            {
                "user": chat_user_payload(user_row),
                "last_message": chat_message_payload(last, me),
                "unread": unread.get(peer_id, 0),
                "updated_at": _iso(created),
                "_created": created,
                "_id": int(last.get("id") or 0),
            }
        )
    chats.sort(
        key=lambda chat: (
            chat["_created"].timestamp()
            if hasattr(chat["_created"], "timestamp")
            else 0.0,
            chat["_id"],
        ),
        reverse=True,
    )
    for chat in chats:
        chat.pop("_created", None)
        chat.pop("_id", None)
    return {"chats": chats}


@router.get("/chats/{user_id}")
async def get_chat_thread(
    user_id: int,
    after_id: Optional[str] = Query(default=None),
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """История диалога (до 200 последних сообщений) + отметить входящие прочитанными."""
    me, _username = _identity_parts(identity)
    if user_id == me:
        raise HTTPException(status_code=422, detail=SELF_CHAT_DETAIL)
    after = _parse_after_id(after_id)
    with _cursor() as cur:
        _ensure_seed_user(cur, user_id)
        cur.execute(_USER_PROFILE_SELECT, (user_id,))
        user_row = cur.fetchone()
        if not user_row:
            raise HTTPException(status_code=404, detail=USER_NOT_FOUND_DETAIL)
        cur.execute(
            """
            UPDATE social_messages SET read_at = NOW()
            WHERE from_id = %s AND to_id = %s AND read_at IS NULL
            """,
            (user_id, me),
        )
        if after is not None:
            cur.execute(
                _THREAD_SELECT.format(extra="AND id > %s", direction="ASC"),
                (me, user_id, user_id, me, after, CHAT_MAX_MESSAGES),
            )
            rows = list(cur.fetchall() or [])
        else:
            cur.execute(
                _THREAD_SELECT.format(extra="", direction="DESC"),
                (me, user_id, user_id, me, CHAT_MAX_MESSAGES),
            )
            rows = list(cur.fetchall() or [])
            rows.reverse()
    return {
        "user": chat_user_payload(user_row),
        "messages": [chat_message_payload(row, me) for row in rows],
    }


@router.post("/chats/{user_id}")
async def send_chat_message(
    user_id: int,
    payload: ChatSendIn,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Отправляет сообщение (текст ≤ 2000 и/или карточку, в т.ч. репост)."""
    me, username = _identity_parts(identity)
    if user_id == me:
        raise HTTPException(status_code=422, detail=SELF_CHAT_DETAIL)
    data = _validate_or_422(validate_chat_message, payload.text, payload.card)
    with _cursor() as cur:
        _ensure_user(cur, me, username)
        _ensure_seed_user(cur, user_id)
        cur.execute(_USER_PROFILE_SELECT, (user_id,))
        if cur.fetchone() is None:
            raise HTTPException(status_code=404, detail=USER_NOT_FOUND_DETAIL)
        cur.execute(
            """
            SELECT COUNT(*) AS n FROM social_messages
            WHERE from_id = %s AND created_at > NOW() - INTERVAL '1 minute'
            """,
            (me,),
        )
        recent = int((cur.fetchone() or {}).get("n") or 0)
        if recent >= MAX_CHAT_MESSAGES_PER_MINUTE:
            raise HTTPException(
                status_code=429, detail="Слишком часто пишете. Секунду"
            )
        card = data["card"]
        cur.execute(
            """
            INSERT INTO social_messages (from_id, to_id, text, card_json)
            VALUES (%s, %s, %s, %s)
            RETURNING id, from_id, to_id, text, card_json, created_at, read_at
            """,
            (
                me,
                user_id,
                data["text"],
                json.dumps(card, ensure_ascii=False) if card is not None else None,
            ),
        )
        row = cur.fetchone() or {}
    return {"message": chat_message_payload(row, me)}


@router.post("/chats/{user_id}/read")
async def mark_chat_read(
    user_id: int,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Отмечает все входящие сообщения от пользователя прочитанными."""
    me, _username = _identity_parts(identity)
    if user_id == me:
        raise HTTPException(status_code=422, detail=SELF_CHAT_DETAIL)
    with _cursor() as cur:
        _ensure_seed_user(cur, user_id)
        cur.execute(_USER_PROFILE_SELECT, (user_id,))
        if cur.fetchone() is None:
            raise HTTPException(status_code=404, detail=USER_NOT_FOUND_DETAIL)
        cur.execute(
            """
            UPDATE social_messages SET read_at = NOW()
            WHERE from_id = %s AND to_id = %s AND read_at IS NULL
            """,
            (user_id, me),
        )
        updated = int(getattr(cur, "rowcount", 0) or 0)
    return {"ok": True, "updated": updated}
