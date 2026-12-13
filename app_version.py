"""Настройки приложения: версия, ссылки на APK и кеш `file_id`.

Единый источник правды для двух потребителей:

* публичного эндпоинта ``GET /api/app/version`` (main.py);
* бота: диплинк ``/start get_apk`` и админ-команды ``/set_version``.

Хранение
========
Таблица ``app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL,
updated_at TIMESTAMPTZ)`` создаётся идемпотентно и здесь, и в schema.sql.
Недостающие ключи сидируются значениями из env через
``ON CONFLICT (key) DO NOTHING`` — при редеплое уже сохранённые значения
(в т.ч. выставленные админом) не перетираются.

Если БД недоступна, публичный эндпоинт не падает, а отдаёт env-дефолты:
``load_settings_safe`` ловит любые ошибки подключения.
"""

from __future__ import annotations

import json
import logging
import os
import re
from typing import Any, Iterable, List, Optional, Tuple

import subscriptions

logger = logging.getLogger("axiom.app_version")

# ---------------------------------------------------------------------------
# Ключи и значения по умолчанию
# ---------------------------------------------------------------------------

SETTING_LATEST_VERSION = "latest_version"
SETTING_MIN_SUPPORTED_VERSION = "min_supported_version"
SETTING_RELEASE_NOTES = "release_notes"
SETTING_APK_URL = "apk_url"
SETTING_BOT_APK_URL = "bot_apk_url"
#: Кеш Telegram file_id скачанного APK (не сидируется из env).
SETTING_APK_FILE_ID = "apk_file_id"
#: Версия APK, для которой сохранён ``apk_file_id`` (не сидируется из env).
#: Нужна, чтобы бот сам сбрасывал устаревший кеш после новой сборки.
SETTING_APK_FILE_VERSION = "apk_file_version"

DEFAULT_LATEST_VERSION = "1.1.0"
DEFAULT_MIN_SUPPORTED_VERSION = "1.0.0"
DEFAULT_RELEASE_NOTES = (
    "Курсы: 60 курсов с блоками и объяснением темы",
    "Отношения: пара, банка записок и граф связей",
    "Виджеты Synapse на главном экране Android",
    "Звуки: мягкие сигналы и настройка громкости",
    "Оффлайн-старт: приложение открывается без сети",
    "Друзья и личные сообщения",
    "Дневник питания и опросник состояния",
)
#: Откуда по умолчанию раздаётся APK. GitHub Releases больше не подходит:
#: репозиторий приватный, и ссылка без авторизации отдаёт 404.
DEFAULT_PUBLIC_BASE_URL = "https://life-os-backend-mthw.onrender.com"
APK_ENDPOINT_PATH = "/api/app/apk"
#: Статический дефолт без учёта env; актуальный URL даёт default_apk_url().
DEFAULT_APK_URL = DEFAULT_PUBLIC_BASE_URL + APK_ENDPOINT_PATH
DEFAULT_BOT_USERNAME = "Obsession_Learn_Bot"

#: Порядок ключей в ответе эндпоинта.
OUTPUT_KEYS = (
    SETTING_LATEST_VERSION,
    SETTING_MIN_SUPPORTED_VERSION,
    SETTING_RELEASE_NOTES,
    SETTING_APK_URL,
    SETTING_BOT_APK_URL,
)

#: Строгий semver: ровно X.Y.Z, только цифры.
SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+$")
#: Флаг ``--force`` отдельным словом (не частью другого слова).
FORCE_RE = re.compile(r"(?:^|\s)--force(?=\s|$)")

SQL_CREATE_TABLE = """
CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
)
"""

SQL_FETCH_SETTINGS = "SELECT key, value FROM app_settings"

SQL_UPSERT_DO_NOTHING = (
    "INSERT INTO app_settings (key, value) VALUES (%s, %s) "
    "ON CONFLICT (key) DO NOTHING"
)

SQL_UPSERT = (
    "INSERT INTO app_settings (key, value, updated_at) "
    "VALUES (%s, %s, NOW()) "
    "ON CONFLICT (key) DO UPDATE "
    "SET value = EXCLUDED.value, updated_at = NOW()"
)

#: Старая ссылка на APK из GitHub Releases (репозиторий стал приватным).
LEGACY_APK_URL_LIKE = (
    "https://github.com/%/releases/latest/download/app-latest.apk"
)

#: Заменяет «застрявшую» github-ссылку на наш собственный эндпоинт.
#: Админский URL, заданный руками, под LIKE не попадает и не трогается.
SQL_MIGRATE_LEGACY_APK_URL = (
    "UPDATE app_settings SET value = %s, updated_at = NOW() "
    "WHERE key = %s AND value LIKE %s"
)


class VersionCommandError(ValueError):
    """Ошибка разбора аргументов ``/set_version`` (текст — для админа)."""


# ---------------------------------------------------------------------------
# Env-дефолты и парсинг release notes
# ---------------------------------------------------------------------------


def _env(name: str, default: str) -> str:
    value = (os.getenv(name) or "").strip()
    return value or default


def _env_version(name: str, default: str) -> str:
    """Версия из env; некорректная строка не должна ломать эндпоинт."""
    value = _env(name, default)
    return value if SEMVER_RE.fullmatch(value) else default


def default_apk_url() -> str:
    """Публичный URL APK на нашем бэкенде.

    База берётся из ``PUBLIC_BASE_URL`` (тот же env, что у ссылок СБП),
    путь — ``/api/app/apk``. Хвостовой слэш у базы убираем, иначе в URL
    получится ``//api/app/apk``.
    """
    base = _env("PUBLIC_BASE_URL", DEFAULT_PUBLIC_BASE_URL).rstrip("/")
    return f"{base}{APK_ENDPOINT_PATH}"


def parse_release_notes(raw: Any) -> List[str]:
    """Приводит release notes к ``list[str]``.

    Поддерживаются JSON-массив (так значение лежит в БД), обычная строка
    или строка с переводами строк (каждая непустая строка — отдельный
    пункт). Пустые элементы отбрасываются.
    """
    if raw is None:
        items: Iterable[Any] = []
    elif isinstance(raw, (list, tuple)):
        items = list(raw)
    else:
        text = str(raw).strip()
        if not text:
            items = []
        elif text.startswith("["):
            try:
                parsed = json.loads(text)
            except (ValueError, TypeError):
                parsed = None
            if isinstance(parsed, list):
                items = parsed
            else:
                items = text.splitlines()
        else:
            items = text.splitlines()

    result: List[str] = []
    for item in items:
        value = str(item).strip()
        if value:
            result.append(value)
    return result


def release_notes_value(notes: Any) -> str:
    """Сериализует заметки для колонки value (JSON-массив)."""
    parsed = parse_release_notes(notes)
    return json.dumps(parsed, ensure_ascii=False)


def semver_tuple(value: Any) -> Optional[Tuple[int, int, int]]:
    """Разбирает ``X.Y.Z`` в сравнимый кортеж; мусор/пусто -> ``None``."""
    text = str(value or "").strip()
    if not SEMVER_RE.fullmatch(text):
        return None
    major, minor, patch = text.split(".")
    return int(major), int(minor), int(patch)


def is_newer_version(candidate: Any, current: Any) -> bool:
    """True, если ``candidate`` строго новее ``current``.

    Невалидный ``candidate`` ничего не обновляет (лучше оставить как есть,
    чем записать в БД мусор). Невалидный/пустой ``current`` считаем старее
    любого валидного кандидата: иначе одна битая строка в настройках
    навсегда заморозила бы версию.
    """
    new = semver_tuple(candidate)
    old = semver_tuple(current)
    if new is None:
        return False
    if old is None:
        return True
    return new > old


def env_defaults() -> dict[str, str]:
    """Значения по умолчанию из env (используются при сидировании и fallback)."""
    bot_username = _env("APP_BOT_USERNAME", DEFAULT_BOT_USERNAME).lstrip("@")
    notes = parse_release_notes(_env("APP_RELEASE_NOTES", DEFAULT_RELEASE_NOTES))
    if not notes:
        notes = [DEFAULT_RELEASE_NOTES]
    return {
        SETTING_LATEST_VERSION: _env_version(
            "APP_LATEST_VERSION", DEFAULT_LATEST_VERSION
        ),
        SETTING_MIN_SUPPORTED_VERSION: _env_version(
            "APP_MIN_SUPPORTED_VERSION", DEFAULT_MIN_SUPPORTED_VERSION
        ),
        SETTING_RELEASE_NOTES: json.dumps(notes, ensure_ascii=False),
        SETTING_APK_URL: _env("APP_APK_URL", default_apk_url()),
        SETTING_BOT_APK_URL: f"https://t.me/{bot_username}?start=get_apk",
    }


def _pick(settings: dict, key: str, defaults: dict[str, str]) -> str:
    value = settings.get(key)
    if value is not None and str(value).strip():
        return str(value)
    return defaults[key]


def build_payload(settings: Optional[dict] = None) -> dict:
    """Формирует JSON ответа строго из пяти полей.

    ``release_notes`` всегда ``list[str]``; при пустом/битом значении
    берутся заметки из env-дефолтов.
    """
    defaults = env_defaults()
    data = settings or {}
    notes = parse_release_notes(data.get(SETTING_RELEASE_NOTES))
    if not notes:
        notes = parse_release_notes(defaults[SETTING_RELEASE_NOTES])
    if not notes:
        notes = [DEFAULT_RELEASE_NOTES]
    return {
        SETTING_LATEST_VERSION: _pick(data, SETTING_LATEST_VERSION, defaults),
        SETTING_MIN_SUPPORTED_VERSION: _pick(
            data, SETTING_MIN_SUPPORTED_VERSION, defaults
        ),
        SETTING_RELEASE_NOTES: notes,
        SETTING_APK_URL: _pick(data, SETTING_APK_URL, defaults),
        SETTING_BOT_APK_URL: _pick(data, SETTING_BOT_APK_URL, defaults),
    }


# ---------------------------------------------------------------------------
# Чтение/запись настроек в БД
# ---------------------------------------------------------------------------


def ensure_defaults(cur, defaults: Optional[dict[str, str]] = None) -> None:
    """Создаёт таблицу и добавляет отсутствующие ключи (без перезаписи).

    Дополнительно мигрирует «застрявшую» github-ссылку APK на наш
    собственный эндпоинт. Это делается после сидирования и только для
    значения, которое совпало со старой ссылкой: если админ задал URL
    руками, UPDATE его не затронет.
    """
    cur.execute(SQL_CREATE_TABLE)
    values = defaults if defaults is not None else env_defaults()
    for key, value in values.items():
        cur.execute(SQL_UPSERT_DO_NOTHING, (key, str(value)))
    cur.execute(
        SQL_MIGRATE_LEGACY_APK_URL,
        (default_apk_url(), SETTING_APK_URL, LEGACY_APK_URL_LIKE),
    )


def fetch_settings(cur) -> dict[str, str]:
    """Читает всю таблицу настроек в обычный dict."""
    cur.execute(SQL_FETCH_SETTINGS)
    rows = cur.fetchall() or []
    settings: dict[str, str] = {}
    for row in rows:
        try:
            key, value = row["key"], row["value"]
        except (TypeError, KeyError, IndexError):
            key, value = row[0], row[1]
        settings[str(key)] = "" if value is None else str(value)
    return settings


def _fast_connection():
    """Соединение с коротким таймаутом.

    Публичный эндпоинт версии должен отвечать быстро даже при лежащей БД,
    поэтому таймаут 3 с вместо обычных 20. Тестовые заглушки принимают
    connection() без аргументов — TypeError откатывается к ним.
    """
    try:
        return subscriptions.connection(timeout=3)
    except TypeError:
        return subscriptions.connection()


#: Заполняем таблицу дефолтами один раз за жизнь процесса: это лишние
#: round-trip к Neon на каждом запросе версии.
_DEFAULTS_READY = False
_SETTINGS_CACHE: dict = {"ts": 0.0, "data": None}
_SETTINGS_TTL = 60.0


def load_settings() -> dict[str, str]:
    """Читает настройки из БД; бросает исключение, если БД недоступна."""
    global _DEFAULTS_READY
    with _fast_connection() as conn, subscriptions.cursor(conn) as cur:
        if not _DEFAULTS_READY:
            ensure_defaults(cur)
            _DEFAULTS_READY = True
        settings = fetch_settings(cur)
        # После деплоя новой сборки в БД может лежать старый latest_version
        # (сидирование идёт ON CONFLICT DO NOTHING). Подтягиваем его здесь
        # же, чтобы публичный эндпоинт сразу отдавал новый номер.
        upgrade_stale_latest_version(cur, settings)
        return settings


def load_settings_safe() -> dict[str, str]:
    """Как ``load_settings``, но при любой ошибке БД возвращает env-дефолты."""
    import time as _time

    cache = _SETTINGS_CACHE
    now = _time.monotonic()
    if cache["data"] is not None and now - cache["ts"] < _SETTINGS_TTL:
        return dict(cache["data"])
    try:
        data = load_settings()
    except Exception as exc:  # noqa: BLE001 — эндпоинт не должен падать
        logger.warning(
            "app_settings недоступны, отдаю env-дефолты: %s", type(exc).__name__
        )
        return env_defaults()
    cache["data"] = dict(data)
    cache["ts"] = now
    return dict(data)


def ensure_defaults_safe() -> bool:
    """Инициализация при старте процесса; ошибка БД не роняет сервис."""
    try:
        with _fast_connection() as conn, subscriptions.cursor(conn) as cur:
            ensure_defaults(cur)
            settings = fetch_settings(cur)
            upgrade_stale_latest_version(cur, settings)
        return True
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "app_settings: инициализация отложена (%s)", type(exc).__name__
        )
        return False


def write_settings(cur, values: dict[str, str]) -> None:
    """Upsert набора ключей одной транзакцией курсора."""
    for key, value in values.items():
        cur.execute(SQL_UPSERT, (key, str(value)))


def upgrade_stale_latest_version(
    cur,
    settings: Optional[dict] = None,
    defaults: Optional[dict[str, str]] = None,
) -> bool:
    """Поднимает сохранённый ``latest_version`` до текущего дефолта.

    Зачем. Ключи в ``app_settings`` сидируются через
    ``ON CONFLICT DO NOTHING`` — это правильно для ручных настроек админа,
    но после деплоя новой сборки в БД остаётся старый ``latest_version``
    (например, ``1.0.1``), и приложение продолжает считать себя актуальным.
    Здесь мы сравниваем сохранённое значение с актуальным дефолтом и, если
    оно старше, перезаписываем строку.

    Идемпотентно: как только в БД лежит актуальный (или более новый) номер,
    условие ложно и никаких UPDATE не выполняется. Более новая версия,
    выставленная админом через ``/set_version``, не понижается.

    Вместе с ``latest_version`` обновляются ``release_notes`` (иначе к новой
    версии показался бы старый список изменений) и сбрасывается кеш
    Telegram ``file_id`` — он привязан к прежней сборке.

    ``settings`` — уже прочитанный словарь: его обновляем на месте, чтобы
    вызывающий код сразу увидел новый номер. Возвращает True, если запись
    действительно обновлена.
    """
    if settings is None:
        # Без прочитанных настроек не знаем, что там лежит: ничего не пишем.
        return False

    effective = defaults if defaults is not None else env_defaults()
    target = effective[SETTING_LATEST_VERSION]
    stored = settings.get(SETTING_LATEST_VERSION)
    if not is_newer_version(target, stored):
        return False

    updates = {
        SETTING_LATEST_VERSION: target,
        # write_settings кладёт str(value), поэтому список обязан стать
        # JSON-массивом: иначе в БД попадёт Python-repr и профиль покажет
        # одну строку «['Курсы: ...', ...]» вместо списка пунктов.
        SETTING_RELEASE_NOTES: release_notes_value(
            effective[SETTING_RELEASE_NOTES]
        ),
        SETTING_APK_FILE_ID: "",
        SETTING_APK_FILE_VERSION: "",
    }
    write_settings(cur, updates)
    settings.update(updates)
    logger.info(
        "app_settings: latest_version %r -> %s (release notes обновлены, "
        "кеш APK сброшен)",
        stored,
        target,
    )
    return True


# ---------------------------------------------------------------------------
# Разбор /set_version
# ---------------------------------------------------------------------------


def parse_set_version_args(args: Optional[str]) -> Tuple[str, List[str], bool]:
    """Разбирает аргументы ``/set_version``.

    Формат::

        <X.Y.Z> [--force] <описание изменений>

    Возвращает ``(version, release_notes, force)``. Описание может быть
    многострочным — тогда каждая строка становится отдельным пунктом.
    Флаг ``--force`` распознаётся в любом месте после версии и удаляется
    из текста заметок.
    """
    text = (args or "").strip()
    if not text:
        raise VersionCommandError(
            "Формат: /set_version 1.1.0 [--force] описание изменений"
        )

    head = text.split(maxsplit=1)
    version = head[0].strip()
    if not SEMVER_RE.fullmatch(version):
        raise VersionCommandError(
            f"Версия «{version}» не semver. Нужно X.Y.Z, только цифры."
        )

    rest = head[1].strip() if len(head) > 1 else ""
    force = bool(FORCE_RE.search(" " + rest))
    notes_text = FORCE_RE.sub(" ", " " + rest).strip()
    # Убираем лишние пробелы, оставшиеся на месте вырезанного флага,
    # но сохраняем разбиение на строки.
    notes_text = "\n".join(
        " ".join(line.split()) for line in notes_text.splitlines()
    ).strip()
    notes = parse_release_notes(notes_text)
    if not notes:
        raise VersionCommandError("Добавь описание изменений после версии.")
    return version, notes, force


def apply_version_update(
    version: str, notes: Any, force: bool = False
) -> dict:
    """Обновляет latest_version/release_notes и сбрасывает кеш APK.

    ``apk_file_id`` очищается всегда, чтобы бот скачал новый APK.
    При ``force=True`` поднимает ``min_supported_version`` до ``version``.
    """
    if not SEMVER_RE.fullmatch(str(version)):
        raise VersionCommandError(f"Версия «{version}» не semver")
    parsed_notes = parse_release_notes(notes)
    if not parsed_notes:
        raise VersionCommandError("Список изменений пуст")

    updates = {
        SETTING_LATEST_VERSION: version,
        SETTING_RELEASE_NOTES: json.dumps(parsed_notes, ensure_ascii=False),
        SETTING_APK_FILE_ID: "",
        SETTING_APK_FILE_VERSION: "",
    }
    result = {
        SETTING_LATEST_VERSION: version,
        SETTING_RELEASE_NOTES: parsed_notes,
        SETTING_APK_FILE_ID: "",
        SETTING_APK_FILE_VERSION: "",
    }
    if force:
        updates[SETTING_MIN_SUPPORTED_VERSION] = version
        result[SETTING_MIN_SUPPORTED_VERSION] = version

    with _fast_connection() as conn, subscriptions.cursor(conn) as cur:
        ensure_defaults(cur)
        write_settings(cur, updates)
    return result


def save_apk_file_id(file_id: str, version: str = "") -> None:
    """Кеширует Telegram file_id APK вместе с версией сборки.

    Версия нужна боту, чтобы отличить актуальный кеш от устаревшего:
    если ``latest_version`` в настройках изменился, file_id игнорируется
    и файл скачивается заново.
    """
    value = (file_id or "").strip()
    if not value or len(value) > 1024:
        raise ValueError("Некорректный file_id")
    with _fast_connection() as conn, subscriptions.cursor(conn) as cur:
        ensure_defaults(cur)
        write_settings(
            cur,
            {
                SETTING_APK_FILE_ID: value,
                SETTING_APK_FILE_VERSION: (version or "").strip(),
            },
        )
