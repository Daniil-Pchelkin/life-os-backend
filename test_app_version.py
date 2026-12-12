"""Тесты версии приложения, APK-настроек и /set_version.

Живой Postgres не нужен: работа с БД подменяется фейковым
соединением/курсором (как в test_reading.py), а эндпоинт проверяется
через прямой вызов функции — без сети и без реального DATABASE_URL.

Запуск::

    cd life-os-backend
    python -m pytest test_app_version.py -q
"""

from __future__ import annotations

import contextlib
import json
import os

import pytest

import testconfig  # noqa: E402  (единая настройка окружения)

os.environ.setdefault("DATABASE_URL", "")

import app_version  # noqa: E402


APP_ENV_VARS = (
    "APP_LATEST_VERSION",
    "APP_MIN_SUPPORTED_VERSION",
    "APP_RELEASE_NOTES",
    "APP_APK_URL",
    "APP_BOT_USERNAME",
)


def clear_app_env(monkeypatch) -> None:
    for name in APP_ENV_VARS:
        monkeypatch.delenv(name, raising=False)


class FakeCursor:
    def __init__(self):
        self.statements: list[tuple[str, object]] = []

    def execute(self, sql, params=None):
        self.statements.append((sql, params))

    def fetchall(self):
        return []

    def close(self):
        pass


class FakeConnection:
    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass


def patch_db(monkeypatch, cur: FakeCursor):
    """Подменяет subscriptions.connection/cursor на фейковые."""

    @contextlib.contextmanager
    def connection():
        yield FakeConnection()

    @contextlib.contextmanager
    def cursor(conn):
        yield cur

    monkeypatch.setattr(app_version.subscriptions, "connection", connection)
    monkeypatch.setattr(app_version.subscriptions, "cursor", cursor)


def executed_params(cur: FakeCursor) -> list:
    return [params for _, params in cur.statements if params is not None]


# ---------------------------------------------------------------------------
# Формат ответа эндпоинта
# ---------------------------------------------------------------------------


def test_endpoint_returns_exact_contract(monkeypatch):
    import main

    clear_app_env(monkeypatch)
    monkeypatch.setattr(
        app_version, "load_settings_safe", lambda: app_version.env_defaults()
    )

    payload = main.get_app_version()

    assert set(payload) == {
        "latest_version",
        "min_supported_version",
        "release_notes",
        "apk_url",
        "bot_apk_url",
    }
    assert isinstance(payload["latest_version"], str)
    assert isinstance(payload["min_supported_version"], str)
    assert isinstance(payload["release_notes"], list)
    assert all(isinstance(item, str) for item in payload["release_notes"])
    assert payload["apk_url"].startswith("https://")
    assert payload["bot_apk_url"].startswith("https://t.me/")


def test_endpoint_registered_under_api_prefix():
    import main

    paths = {getattr(route, "path", "") for route in main.app.routes}
    assert "/api/app/version" in paths


def test_endpoint_falls_back_to_env_when_db_unavailable(monkeypatch):
    import main

    clear_app_env(monkeypatch)

    def boom():
        raise RuntimeError("db down")

    monkeypatch.setattr(app_version, "load_settings", boom)

    payload = main.get_app_version()

    assert payload["latest_version"] == app_version.DEFAULT_LATEST_VERSION
    assert payload["min_supported_version"] == (
        app_version.DEFAULT_MIN_SUPPORTED_VERSION
    )
    assert payload["release_notes"] == list(app_version.DEFAULT_RELEASE_NOTES)
    assert payload["apk_url"] == app_version.DEFAULT_APK_URL
    assert payload["bot_apk_url"] == (
        f"https://t.me/{app_version.DEFAULT_BOT_USERNAME}?start=get_apk"
    )


# ---------------------------------------------------------------------------
# Дефолты из env
# ---------------------------------------------------------------------------


def test_env_defaults_when_nothing_set(monkeypatch):
    clear_app_env(monkeypatch)

    defaults = app_version.env_defaults()

    assert defaults["latest_version"] == app_version.DEFAULT_LATEST_VERSION
    assert defaults["min_supported_version"] == "1.0.0"
    assert defaults["release_notes"] == json.dumps(
        app_version.DEFAULT_RELEASE_NOTES, ensure_ascii=False
    )
    assert defaults["apk_url"] == app_version.DEFAULT_APK_URL
    assert defaults["bot_apk_url"] == (
        "https://t.me/Obsession_Learn_Bot?start=get_apk"
    )


def test_env_defaults_are_overridable(monkeypatch):
    clear_app_env(monkeypatch)
    monkeypatch.setenv("APP_LATEST_VERSION", "2.3.4")
    monkeypatch.setenv("APP_MIN_SUPPORTED_VERSION", "2.0.0")
    monkeypatch.setenv("APP_RELEASE_NOTES", "Строка 1\nСтрока 2")
    monkeypatch.setenv("APP_APK_URL", "https://example.com/app.apk")
    monkeypatch.setenv("APP_BOT_USERNAME", "@MyBot")

    payload = app_version.build_payload(app_version.env_defaults())

    assert payload["latest_version"] == "2.3.4"
    assert payload["min_supported_version"] == "2.0.0"
    assert payload["release_notes"] == ["Строка 1", "Строка 2"]
    assert payload["apk_url"] == "https://example.com/app.apk"
    assert payload["bot_apk_url"] == "https://t.me/MyBot?start=get_apk"


def test_invalid_env_version_falls_back_to_default(monkeypatch):
    clear_app_env(monkeypatch)
    monkeypatch.setenv("APP_LATEST_VERSION", "not-a-version")
    monkeypatch.setenv("APP_MIN_SUPPORTED_VERSION", "1.2")

    defaults = app_version.env_defaults()

    assert defaults["latest_version"] == app_version.DEFAULT_LATEST_VERSION
    assert defaults["min_supported_version"] == "1.0.0"


def test_build_payload_parses_json_release_notes(monkeypatch):
    clear_app_env(monkeypatch)

    payload = app_version.build_payload(
        {"release_notes": '["Первое", "Второе"]'}
    )

    assert payload["release_notes"] == ["Первое", "Второе"]


def test_build_payload_uses_defaults_for_empty_values(monkeypatch):
    clear_app_env(monkeypatch)

    payload = app_version.build_payload(
        {
            "latest_version": "",
            "min_supported_version": "   ",
            "release_notes": "",
            "apk_url": "",
            "bot_apk_url": "",
        }
    )

    assert payload["latest_version"] == app_version.DEFAULT_LATEST_VERSION
    assert payload["release_notes"] == list(app_version.DEFAULT_RELEASE_NOTES)


# ---------------------------------------------------------------------------
# Парсинг /set_version
# ---------------------------------------------------------------------------


def test_parse_set_version_without_force():
    version, notes, force = app_version.parse_set_version_args(
        "1.1.0 Критическое обновление"
    )

    assert version == "1.1.0"
    assert notes == ["Критическое обновление"]
    assert force is False


def test_parse_set_version_with_force():
    version, notes, force = app_version.parse_set_version_args(
        "1.1.0 --force Критическое обновление"
    )

    assert version == "1.1.0"
    assert notes == ["Критическое обновление"]
    assert force is True


def test_parse_set_version_force_is_removed_from_notes():
    _, notes, force = app_version.parse_set_version_args(
        "1.1.0 Первая строка --force вторая строка"
    )

    assert force is True
    assert notes == ["Первая строка вторая строка"]


def test_parse_set_version_multiline_notes():
    version, notes, force = app_version.parse_set_version_args(
        "1.2.3 --force первая\nвторая"
    )

    assert version == "1.2.3"
    assert force is True
    assert notes == ["первая", "вторая"]


@pytest.mark.parametrize(
    "args",
    [
        "",
        None,
        "1.1 описание",
        "v1.2.3 описание",
        "1.2.3",
        "1.2.3 --force",
        "1.2.3.4 описание",
    ],
)
def test_parse_set_version_rejects_bad_input(args):
    with pytest.raises(app_version.VersionCommandError):
        app_version.parse_set_version_args(args)


# ---------------------------------------------------------------------------
# Обновление версии и сброс кеша file_id
# ---------------------------------------------------------------------------


def test_apply_version_update_resets_apk_cache(monkeypatch):
    cur = FakeCursor()
    patch_db(monkeypatch, cur)

    result = app_version.apply_version_update(
        "1.1.0", ["Критическое обновление"], force=False
    )

    params = executed_params(cur)
    assert ("latest_version", "1.1.0") in params
    assert ("apk_file_id", "") in params
    assert ("release_notes", json.dumps(
        ["Критическое обновление"], ensure_ascii=False
    )) in params
    # Без --force минимальная версия не меняется.
    assert ("min_supported_version", "1.1.0") not in params
    assert result["latest_version"] == "1.1.0"
    assert result["release_notes"] == ["Критическое обновление"]
    assert "min_supported_version" not in result


def test_apply_version_update_force_raises_min_version(monkeypatch):
    cur = FakeCursor()
    patch_db(monkeypatch, cur)

    result = app_version.apply_version_update(
        "1.2.0", ["Критическое обновление"], force=True
    )

    params = executed_params(cur)
    assert ("min_supported_version", "1.2.0") in params
    assert ("apk_file_id", "") in params
    assert result["min_supported_version"] == "1.2.0"


def test_apply_version_update_rejects_bad_semver(monkeypatch):
    cur = FakeCursor()
    patch_db(monkeypatch, cur)

    with pytest.raises(app_version.VersionCommandError):
        app_version.apply_version_update("1.0", ["text"])

    assert cur.statements == []


def test_apply_version_update_rejects_empty_notes(monkeypatch):
    cur = FakeCursor()
    patch_db(monkeypatch, cur)

    with pytest.raises(app_version.VersionCommandError):
        app_version.apply_version_update("1.0.0", [])

    assert cur.statements == []


def test_save_apk_file_id_caches_value(monkeypatch):
    cur = FakeCursor()
    patch_db(monkeypatch, cur)

    app_version.save_apk_file_id("AgAD-test-file-id")

    assert ("apk_file_id", "AgAD-test-file-id") in executed_params(cur)


def test_save_apk_file_id_rejects_empty(monkeypatch):
    cur = FakeCursor()
    patch_db(monkeypatch, cur)

    with pytest.raises(ValueError):
        app_version.save_apk_file_id("   ")

    assert cur.statements == []


# ---------------------------------------------------------------------------
# Чтение настроек
# ---------------------------------------------------------------------------


def test_load_settings_safe_returns_env_defaults_on_failure(monkeypatch):
    clear_app_env(monkeypatch)

    def boom():
        raise RuntimeError("no db")

    monkeypatch.setattr(app_version, "load_settings", boom)

    assert app_version.load_settings_safe() == app_version.env_defaults()


def test_fetch_settings_accepts_dict_rows():
    class DictCursor(FakeCursor):
        def fetchall(self):
            return [
                {"key": "latest_version", "value": "9.9.9"},
                {"key": "release_notes", "value": '["x"]'},
            ]

    settings = app_version.fetch_settings(DictCursor())

    assert settings == {
        "latest_version": "9.9.9",
        "release_notes": '["x"]',
    }
