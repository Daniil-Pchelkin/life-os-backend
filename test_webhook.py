"""Тесты webhook-режима Telegram-бота (POST /tg/webhook/<secret>).

Бот переехал с отдельного polling-воркера внутрь API: free-воркер Render
засыпал и «бот выключался», а web-сервис просыпается от запроса Telegram.
Здесь проверяем защиту эндпоинта без сети и без живого бота.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import main


def _client() -> TestClient:
    return TestClient(main.app)


def test_webhook_without_secret_is_unavailable(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("BOT_TOKEN", raising=False)
    monkeypatch.delenv("TELEGRAM_WEBHOOK_SECRET", raising=False)
    r = _client().post("/tg/webhook/whatever", json={"update_id": 1})
    assert r.status_code == 503


def test_webhook_rejects_wrong_secret(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("TELEGRAM_WEBHOOK_SECRET", "s3cret-path")
    monkeypatch.setenv("BOT_TOKEN", "123:abc")
    r = _client().post("/tg/webhook/not-the-secret", json={"update_id": 1})
    assert r.status_code == 403


def test_webhook_rejects_wrong_header_when_present(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("TELEGRAM_WEBHOOK_SECRET", "path-s")
    monkeypatch.setenv("BOT_TOKEN", "123:abc")
    r = _client().post(
        "/tg/webhook/path-s",
        json={"update_id": 1},
        headers={"X-Telegram-Bot-Api-Secret-Token": "other"},
    )
    assert r.status_code == 403


def test_secret_derived_from_token_is_stable(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("TELEGRAM_WEBHOOK_SECRET", raising=False)
    monkeypatch.setenv("BOT_TOKEN", "999:token")
    first = main._tg_webhook_secret()
    second = main._tg_webhook_secret()
    assert first == second
    assert len(first) == 40
    assert ":" not in first
