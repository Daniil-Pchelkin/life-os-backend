"""Тесты хранилища APK и эндпоинтов /api/app/apk, /api/admin/apk.

Живой Postgres не нужен: соединение и курсор подменяются фейками (как в
``test_app_version.py``), а сами эндпоинты проверяются через
``fastapi.testclient.TestClient`` без запуска lifespan — тогда стартовая
инициализация БД не выполняется и тесты не трогают реальную базу.

Запуск::

    cd life-os-backend
    python -m pytest tests/test_apk_store.py -q
"""

from __future__ import annotations

import contextlib
import os

import pytest

import testconfig  # noqa: E402  (единая настройка окружения)

os.environ.setdefault("DATABASE_URL", "")  # БД намеренно не настроена

import apk_store  # noqa: E402
import app_version  # noqa: E402
import main  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

client = TestClient(main.app)  # без with-блока: lifespan/БД не запускаются


# ---------------------------------------------------------------------------
# Фейковая БД для apk_store
# ---------------------------------------------------------------------------


class FakeApkCursor:
    """Курсор, который держит одну строку ``app_apk`` в памяти."""

    def __init__(self) -> None:
        self.apk: dict | None = None
        self.statements: list[tuple[str, object]] = []
        self._result: tuple | None = None

    def execute(self, sql, params=None):
        flat = " ".join(str(sql).split())
        self.statements.append((flat, params))
        if "INSERT INTO app_apk" in flat:
            version, filename, size, data = params
            self.apk = {
                "version": version,
                "filename": filename,
                "size": size,
                "uploaded_at": "2026-12-12T00:00:00+00:00",
                "data": bytes(data),
            }
        elif "FROM app_apk" in flat:
            self._result = self._row(include_data="data" in flat)

    def _row(self, include_data: bool) -> tuple | None:
        if not self.apk:
            return None
        row = (
            self.apk["version"],
            self.apk["filename"],
            self.apk["size"],
            self.apk["uploaded_at"],
        )
        if include_data:
            row = row + (self.apk["data"],)
        return row

    def fetchone(self):
        return self._result

    def close(self) -> None:
        pass


class FakeConnection:
    def commit(self) -> None:
        pass

    def rollback(self) -> None:
        pass

    def close(self) -> None:
        pass


def patch_apk_db(monkeypatch, cur: FakeApkCursor) -> None:
    """Подменяет общий механизм подключения на фейковый курсор."""

    @contextlib.contextmanager
    def connection(*args, **kwargs):
        yield FakeConnection()

    @contextlib.contextmanager
    def cursor(conn):
        yield cur

    monkeypatch.setattr(apk_store.subscriptions, "connection", connection)
    monkeypatch.setattr(apk_store.subscriptions, "cursor", cursor)


# ---------------------------------------------------------------------------
# Дефолтный URL APK (не GitHub) и миграция застрявшего значения
# ---------------------------------------------------------------------------


def test_default_apk_url_points_to_our_backend(monkeypatch):
    monkeypatch.delenv("PUBLIC_BASE_URL", raising=False)
    monkeypatch.delenv("APP_APK_URL", raising=False)

    url = app_version.default_apk_url()

    assert url == app_version.DEFAULT_APK_URL
    assert url == "https://life-os-backend-mthw.onrender.com/api/app/apk"
    assert "github.com" not in url


def test_default_apk_url_uses_public_base_url_without_trailing_slash(
    monkeypatch,
):
    monkeypatch.setenv("PUBLIC_BASE_URL", "https://api.example.com/")

    assert app_version.default_apk_url() == (
        "https://api.example.com/api/app/apk"
    )


def test_env_apk_url_wins_over_default(monkeypatch):
    monkeypatch.delenv("PUBLIC_BASE_URL", raising=False)
    monkeypatch.setenv("APP_APK_URL", "https://cdn.example.com/app.apk")

    defaults = app_version.env_defaults()

    assert defaults["apk_url"] == "https://cdn.example.com/app.apk"
    assert app_version.build_payload({})["apk_url"] == (
        "https://cdn.example.com/app.apk"
    )


class FakeSettingsCursor:
    """Курсор для app_version.ensure_defaults: только запись SQL."""

    def __init__(self) -> None:
        self.statements: list[tuple[str, object]] = []

    def execute(self, sql, params=None):
        self.statements.append((" ".join(str(sql).split()), params))

    def fetchall(self):
        return []

    def close(self) -> None:
        pass


def test_ensure_defaults_migrates_legacy_github_apk_url(monkeypatch):
    monkeypatch.delenv("PUBLIC_BASE_URL", raising=False)
    cur = FakeSettingsCursor()

    app_version.ensure_defaults(cur)

    updates = [
        params
        for sql, params in cur.statements
        if sql == " ".join(app_version.SQL_MIGRATE_LEGACY_APK_URL.split())
    ]
    assert len(updates) == 1
    new_url, key, pattern = updates[0]
    assert new_url == app_version.default_apk_url()
    assert key == app_version.SETTING_APK_URL
    assert pattern == (
        "https://github.com/%/releases/latest/download/app-latest.apk"
    )
    assert pattern.startswith("https://github.com/%")


# ---------------------------------------------------------------------------
# save_apk / load_apk / apk_meta
# ---------------------------------------------------------------------------


def test_save_load_roundtrip(monkeypatch):
    cur = FakeApkCursor()
    patch_apk_db(monkeypatch, cur)

    apk_store.save_apk(b"PK\x03\x04fake-apk", "1.2.3", "app-latest.apk")
    loaded = apk_store.load_apk()

    assert loaded is not None
    assert loaded["version"] == "1.2.3"
    assert loaded["filename"] == "app-latest.apk"
    assert loaded["size"] == len(b"PK\x03\x04fake-apk")
    assert loaded["data"] == b"PK\x03\x04fake-apk"
    assert loaded["uploaded_at"] == "2026-12-12T00:00:00+00:00"


def test_save_upsert_overwrites_previous_apk(monkeypatch):
    cur = FakeApkCursor()
    patch_apk_db(monkeypatch, cur)

    apk_store.save_apk(b"old", "1.0.0", "app-latest.apk")
    apk_store.save_apk(b"new-build", "2.0.0", "app-latest.apk")

    assert apk_store.load_apk()["version"] == "2.0.0"
    assert apk_store.load_apk()["data"] == b"new-build"
    # Курсор держит ровно одну строку: upsert не плодит записи.
    assert cur.apk is not None


def test_save_strips_path_and_forces_default_filename(monkeypatch):
    cur = FakeApkCursor()
    patch_apk_db(monkeypatch, cur)

    apk_store.save_apk(b"data", "1.0.0", "../../etc/passwd\r\n")

    assert apk_store.load_apk()["filename"] == "passwd"


def test_save_rejects_empty_file_and_version(monkeypatch):
    cur = FakeApkCursor()
    patch_apk_db(monkeypatch, cur)

    with pytest.raises(ValueError):
        apk_store.save_apk(b"", "1.0.0", "app-latest.apk")
    with pytest.raises(ValueError):
        apk_store.save_apk(b"data", "  ", "app-latest.apk")


def test_load_apk_returns_none_when_not_uploaded(monkeypatch):
    cur = FakeApkCursor()
    patch_apk_db(monkeypatch, cur)

    assert apk_store.load_apk() is None
    assert apk_store.apk_meta() is None


def test_apk_meta_has_no_bytes(monkeypatch):
    cur = FakeApkCursor()
    patch_apk_db(monkeypatch, cur)
    apk_store.save_apk(b"some-bytes", "3.2.1", "app-latest.apk")

    meta = apk_store.apk_meta()

    assert meta is not None
    assert "data" not in meta
    assert meta["version"] == "3.2.1"
    assert meta["size"] == len(b"some-bytes")
    assert meta["filename"] == "app-latest.apk"


def test_ensure_table_safe_returns_true(monkeypatch):
    cur = FakeApkCursor()
    patch_apk_db(monkeypatch, cur)

    assert apk_store.ensure_table_safe() is True
    assert any("CREATE TABLE IF NOT EXISTS app_apk" in sql for sql, _ in cur.statements)


def test_ensure_table_safe_swallows_db_error(monkeypatch):
    def broken_connection(*args, **kwargs):
        raise RuntimeError("db is down")

    monkeypatch.setattr(
        apk_store.subscriptions, "connection", broken_connection
    )

    assert apk_store.ensure_table_safe() is False


# ---------------------------------------------------------------------------
# GET /api/app/apk
# ---------------------------------------------------------------------------


def test_apk_endpoint_404_when_not_uploaded(monkeypatch):
    monkeypatch.setattr(apk_store, "load_apk", lambda: None)

    for path in ("/api/app/apk", "/app/apk"):
        response = client.get(path)

        assert response.status_code == 404
        assert response.json() == {"detail": "APK not uploaded yet"}


def test_apk_endpoint_returns_file_with_headers(monkeypatch):
    payload = b"PK\x03\x04" + b"x" * 100
    monkeypatch.setattr(
        apk_store,
        "load_apk",
        lambda: {
            "version": "1.2.3",
            "filename": "app-latest.apk",
            "size": len(payload),
            "uploaded_at": "2026-12-12T00:00:00+00:00",
            "data": payload,
        },
    )

    response = client.get("/api/app/apk")

    assert response.status_code == 200
    assert response.content == payload
    assert response.headers["content-type"] == (
        "application/vnd.android.package-archive"
    )
    assert response.headers["content-disposition"] == (
        'attachment; filename="app-latest.apk"'
    )
    assert response.headers["content-length"] == str(len(payload))


def test_apk_endpoint_503_when_db_unavailable(monkeypatch):
    def broken():
        raise RuntimeError("db is down")

    monkeypatch.setattr(apk_store, "load_apk", broken)

    response = client.get("/api/app/apk")

    assert response.status_code == 503


# ---------------------------------------------------------------------------
# POST /api/admin/apk
# ---------------------------------------------------------------------------


def test_upload_disabled_without_server_token(monkeypatch):
    monkeypatch.delenv("APK_UPLOAD_TOKEN", raising=False)

    response = client.post(
        "/api/admin/apk?version=1.2.3",
        content=b"apk",
        headers={"X-Apk-Token": "any"},
    )

    assert response.status_code == 403
    assert "APK_UPLOAD_TOKEN" in response.json()["detail"]


def test_upload_rejects_missing_or_wrong_token(monkeypatch):
    monkeypatch.setenv("APK_UPLOAD_TOKEN", "secret-token")

    without_header = client.post(
        "/api/admin/apk?version=1.2.3", content=b"apk"
    )
    wrong = client.post(
        "/api/admin/apk?version=1.2.3",
        content=b"apk",
        headers={"X-Apk-Token": "nope"},
    )

    assert without_header.status_code == 401
    assert wrong.status_code == 401


def test_upload_stores_apk_and_returns_meta(monkeypatch):
    monkeypatch.setenv("APK_UPLOAD_TOKEN", "secret-token")
    saved: dict = {}

    def fake_save(data, version, filename):
        saved.update(data=data, version=version, filename=filename)

    monkeypatch.setattr(apk_store, "save_apk", fake_save)

    response = client.post(
        "/api/admin/apk?version=1.2.3",
        content=b"PK\x03\x04payload",
        headers={
            "X-Apk-Token": "secret-token",
            "Content-Type": "application/octet-stream",
        },
    )

    assert response.status_code == 200
    assert response.json() == {
        "ok": True,
        "version": "1.2.3",
        "size": len(b"PK\x03\x04payload"),
    }
    assert saved == {
        "data": b"PK\x03\x04payload",
        "version": "1.2.3",
        "filename": "app-latest.apk",
    }


@pytest.mark.parametrize("version", ["1.2", "v1.2.3", "1.2.3.4", "", "abc"])
def test_upload_rejects_non_semver(monkeypatch, version):
    monkeypatch.setenv("APK_UPLOAD_TOKEN", "secret-token")

    response = client.post(
        f"/api/admin/apk?version={version}",
        content=b"apk",
        headers={"X-Apk-Token": "secret-token"},
    )

    assert response.status_code == 400


def test_upload_rejects_empty_body(monkeypatch):
    monkeypatch.setenv("APK_UPLOAD_TOKEN", "secret-token")

    response = client.post(
        "/api/admin/apk?version=1.2.3",
        content=b"",
        headers={"X-Apk-Token": "secret-token"},
    )

    assert response.status_code == 400


def test_upload_rejects_too_large_body(monkeypatch):
    monkeypatch.setenv("APK_UPLOAD_TOKEN", "secret-token")
    monkeypatch.setattr(main, "APK_UPLOAD_MAX_BYTES", 8)

    response = client.post(
        "/api/admin/apk?version=1.2.3",
        content=b"x" * 9,
        headers={"X-Apk-Token": "secret-token"},
    )

    assert response.status_code == 413


def test_admin_upload_hidden_from_openapi(monkeypatch):
    schema = main.app.openapi()
    paths = set(schema["paths"])

    assert "/api/app/apk" in paths
    assert "/app/apk" not in paths
    assert "/api/admin/apk" not in paths
