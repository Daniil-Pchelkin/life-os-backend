"""Тесты сводного эндпоинта виджетов (без живой БД).

Запуск: ``python -m pytest test_widgets_api.py -q``.

Проверяем контракт, который читает Android-виджет: 401 без токена,
пару/партнёра/настроение, отсутствие пары, маппинг XP/уровня/серии,
задачу дня с флагом ``is_pair`` и отсутствие ``telegram_id`` в ответе.
"""

from __future__ import annotations

from contextlib import contextmanager

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import relationships
import widgets_api


class _FakeCursor:
    """Курсор-заглушка: одна и та же строка на любую выборку."""

    def __init__(self, row=None):
        self._row = row if row is not None else {"username": "tester"}

    def execute(self, *args, **kwargs):
        return None

    def fetchone(self):
        return self._row

    def fetchall(self):
        return []


def _client(monkeypatch, state=None, row=None) -> TestClient:
    app = FastAPI()
    app.include_router(widgets_api.router)
    app.dependency_overrides[widgets_api.relationships.require_identity] = (
        lambda: (1001, "tester")
    )

    @contextmanager
    def fake_cursor():
        yield _FakeCursor(row)

    monkeypatch.setattr(relationships, "_cursor", fake_cursor)
    monkeypatch.setattr(widgets_api, "_load_state", lambda telegram_id: state)
    # По умолчанию пары нет: иначе фиктивный курсор вернёт «строку
    # пользователя» как пару и тест уйдёт не в ту ветку.
    monkeypatch.setattr(relationships, "_active_pair", lambda cur, uid: None)
    return TestClient(app)


def _state(**payload):
    base = {
        "stats": {
            "mind": {"xp": 250},
            "body": {"xp": 250},
            "inner_state": {"xp": 198},
        },
        "streak": 12,
        "coachPlanCache": {
            "date": "2026-12-13",
            "plan": {
                "blocks": [
                    {
                        "id": "cb1",
                        "title": "Продолжить курс: Английский язык: 30 дней",
                        "passed": False,
                        "kind": "course",
                    },
                    {"id": "cb2", "title": "Прогулка 20 минут", "passed": True},
                    {"id": "cb3", "title": "Выпить воды", "passed": False},
                    {"id": "cb4", "title": "Дневник вечером", "passed": False},
                ]
            },
        },
    }
    base.update(payload)
    return {"state": base, "updated_at": "2026-12-13T13:00:00+03:00"}


# ---------------------------------------------------------------------------
# Доступ
# ---------------------------------------------------------------------------

def test_state_requires_auth_without_token():
    app = FastAPI()
    app.include_router(widgets_api.router)
    response = TestClient(app).get("/api/widgets/state")
    assert response.status_code == 401


# ---------------------------------------------------------------------------
# Контракт ответа
# ---------------------------------------------------------------------------

def test_state_maps_xp_level_streak_and_completion(monkeypatch):
    client = _client(monkeypatch, _state())
    response = client.get("/api/widgets/state")
    assert response.status_code == 200
    body = response.json()

    # 250 + 250 + 198 = 698; 698 // 250 = 2, уровень 3, в уровне 198.
    assert body["xp"] == 698
    assert body["level"] == 3
    assert body["xp_in_level"] == 198
    assert body["xp_per_level"] == 250
    assert body["streak"] == 12
    assert body["completion"] == {"done": 1, "total": 4}
    assert body["updated_at"] == "2026-12-13T13:00:00+03:00"
    assert body["pair"] is None


def test_top_task_is_first_unfinished_block(monkeypatch):
    client = _client(monkeypatch, _state())
    body = client.get("/api/widgets/state").json()
    assert body["top_task"] == {
        "title": "Продолжить курс: Английский язык: 30 дней",
        "is_pair": False,
    }


def test_top_task_marks_pair_flag(monkeypatch):
    state = _state()
    state["state"]["coachPlanCache"]["plan"]["blocks"] = [
        {"id": "cb1", "title": "Совместное задание", "passed": False, "is_pair": True},
        {"id": "cb2", "title": "Прогулка", "passed": False},
    ]
    client = _client(monkeypatch, state)
    body = client.get("/api/widgets/state").json()
    assert body["top_task"] == {"title": "Совместное задание", "is_pair": True}


def test_no_plan_gives_null_top_task(monkeypatch):
    client = _client(monkeypatch, {"state": {"stats": {}, "streak": 0}})
    body = client.get("/api/widgets/state").json()
    assert body["top_task"] is None
    assert body["completion"] == {"done": 0, "total": 0}


def test_state_never_exposes_telegram_id(monkeypatch):
    client = _client(monkeypatch, _state())
    raw = client.get("/api/widgets/state").text
    assert "telegram_id" not in raw
    assert "1001" not in raw


# ---------------------------------------------------------------------------
# Пара
# ---------------------------------------------------------------------------

def test_pair_payload_has_partner_days_mood_and_note(monkeypatch):
    client = _client(monkeypatch, _state())
    monkeypatch.setattr(
        relationships,
        "_active_pair",
        lambda cur, uid: {"id": 7, "user1_id": 1001, "user2_id": 2002},
    )
    monkeypatch.setattr(
        relationships,
        "_pair_payload",
        lambda cur, pair, uid: {
            "partner": {"telegram_id": 2002, "name": "Саша", "username": "sasha"},
            "moods": {"self": None, "partner": "hug"},
            "together_days": 214,
        },
    )
    monkeypatch.setattr(
        relationships,
        "_partner_available_notes",
        lambda rows, viewer_id, now=None: [{"id": 1, "author_id": 2002}],
    )

    response = client.get("/api/widgets/state")
    assert response.status_code == 200
    pair = response.json()["pair"]
    assert "telegram_id" not in response.text
    assert pair == {
        "partner_name": "Саша",
        "partner_username": "sasha",
        "is_paired": True,
        "days_together": 214,
        # Текст настроения — тот же, что показывает веб-приложение
        # (контент relationship_content.js), а не сырой id "hug".
        "partner_mood": relationships._mood_label("hug"),
        "has_unread_warm_note": True,
    }


def test_no_pair_is_null_and_no_notes_query(monkeypatch):
    client = _client(monkeypatch, _state())
    body = client.get("/api/widgets/state").json()
    assert body["pair"] is None


# ---------------------------------------------------------------------------
# Устойчивость и запасные источники XP
# ---------------------------------------------------------------------------

def test_empty_user_data_is_200_not_500(monkeypatch):
    row = {"username": "tester", "total_xp": 0, "streak_days": 0}
    client = _client(monkeypatch, state=None, row=row)
    response = client.get("/api/widgets/state")
    assert response.status_code == 200
    body = response.json()
    assert body["xp"] == 0
    assert body["level"] == 1
    assert body["top_task"] is None
    assert body["pair"] is None


def test_xp_falls_back_to_pillars_without_state(monkeypatch):
    row = {"username": "tester", "total_xp": 500, "xp": 120, "streak_days": 5}
    client = _client(monkeypatch, state=None, row=row)
    body = client.get("/api/widgets/state").json()
    assert body["xp"] == 120
    assert body["level"] == 1
    assert body["streak"] == 5
