"""Регрессионные тесты релизного аудита (2026-12-13).

Покрывают то, что раньше проверялось только руками:
* `/health/live` — liveness без БД;
* `/health/warm` — SELECT 1 с таймаутом, 200 и `db:false` при лежачей БД;
* `/api/sync/state` — контракт из `_contract_release_audit.md`, 200 на пустой
  БД и у нового пользователя, никогда не 500;
* идемпотентность заявки в друзья (повторный POST не плодит строк);
* судейство «Проверки»: ровно 4 голоса, 2:2 — ничья без падения.

Тесты не ходят в сеть: соединение с БД подменяется заглушками.
"""
from __future__ import annotations

import contextlib
from typing import Any, Dict, List, Optional

import pytest
from fastapi.testclient import TestClient

import arena
import main
import social

CONTRACT_FIELDS = {
    "unread_messages",
    "friend_requests",
    "debate_active",
    "debate_id",
    "pair_updated_at",
    "server_time",
    "warm",
}


class _FakeCursor:
    """Курсор с заранее заданными ответами fetchone."""

    def __init__(self, rows: List[Optional[Dict[str, Any]]]):
        self._rows = list(rows)
        self.executed: List[str] = []

    def execute(self, sql: str, params: Any = None) -> None:
        self.executed.append(" ".join(sql.split()))

    def fetchone(self):
        return self._rows.pop(0) if self._rows else None

    def fetchall(self):
        return []

    def close(self) -> None:
        pass


class _FakeConnection:
    def __enter__(self):
        return self

    def __exit__(self, *exc_info) -> bool:
        return False

    def close(self) -> None:
        pass


@contextlib.contextmanager
def _fake_transaction(_conn):
    yield _FakeCursor([])


def _override_identity():
    main.app.dependency_overrides[main.current_identity] = lambda: (999, "newbie")


def _clear_overrides():
    main.app.dependency_overrides.pop(main.current_identity, None)
    main.app.dependency_overrides.pop(social.require_identity, None)


@pytest.fixture()
def client():
    # Без `with`: не запускаем lifespan (в нём прогрев БД и Telegram), тестам
    # он не нужен — как и в остальных тестах проекта.
    test_client = TestClient(main.app)
    yield test_client
    test_client.close()
    _clear_overrides()


# ---------------------------------------------------------------- health


def test_health_live_does_not_touch_db(client, monkeypatch):
    def _boom(*_args, **_kwargs):
        raise AssertionError("/health/live не должен ходить в БД")

    monkeypatch.setattr(main, "database_url", _boom)
    monkeypatch.setattr(main, "get_conn", _boom)
    response = client.get("/health/live")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_health_warm_returns_200_when_db_is_down(client, monkeypatch):
    monkeypatch.setattr(main, "database_url", lambda: "postgresql://fake/db")

    def _down():
        raise RuntimeError("connection refused")

    monkeypatch.setattr(main, "get_conn", _down)
    response = client.get("/health/warm")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["db"] is False
    assert isinstance(body["ms"], int)
    assert body["ms"] >= 0
    assert body["error"] == "RuntimeError"
    # В тело не должна утекать строка подключения.
    assert "postgresql" not in response.text


def test_health_warm_ok_when_db_answers(client, monkeypatch):
    monkeypatch.setattr(main, "database_url", lambda: "postgresql://fake/db")
    monkeypatch.setattr(main, "get_conn", lambda: _FakeConnection())
    monkeypatch.setattr(main, "transaction", _fake_transaction)
    response = client.get("/health/warm")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["db"] is True
    assert "error" not in body


# ------------------------------------------------------------- sync state


def test_sync_state_new_user_with_healthy_db(client, monkeypatch):
    _override_identity()
    monkeypatch.setattr(main, "database_url", lambda: "postgresql://fake/db")
    monkeypatch.setattr(main, "get_conn", lambda: _FakeConnection())
    rows = [{"n": 0}, {"n": 0}, None, None]
    calls: List[_FakeCursor] = []

    @contextlib.contextmanager
    def _tx(_conn):
        cursor = _FakeCursor(rows)
        calls.append(cursor)
        yield cursor

    monkeypatch.setattr(main, "transaction", _tx)

    response = client.get("/api/sync/state")
    assert response.status_code == 200
    body = response.json()
    assert CONTRACT_FIELDS <= set(body)
    assert body["unread_messages"] == 0
    assert body["friend_requests"] == 0
    assert body["debate_active"] is False
    assert body["debate_id"] is None
    assert body["pair_updated_at"] is None
    assert body["warm"] is True
    assert body["db"] is True
    assert body["server_time"].endswith("Z")
    # Четыре независимых SELECT, ни одного INSERT.
    assert all("INSERT" not in sql for sql in calls[0].executed)


def test_sync_state_never_500_when_db_is_down(client, monkeypatch):
    _override_identity()
    monkeypatch.setattr(main, "database_url", lambda: "postgresql://fake/db")

    def _down():
        raise RuntimeError("pool exhausted")

    monkeypatch.setattr(main, "get_conn", _down)
    response = client.get("/api/sync/state")
    assert response.status_code == 200
    body = response.json()
    assert CONTRACT_FIELDS <= set(body)
    assert body["unread_messages"] == 0
    assert body["friend_requests"] == 0
    assert body["debate_active"] is False
    assert body["warm"] is False
    assert body["db"] is False


def test_sync_state_unconfigured_db_is_zero_snapshot(client, monkeypatch):
    _override_identity()
    monkeypatch.setattr(main, "database_url", lambda: "")
    response = client.get("/api/sync/state")
    assert response.status_code == 200
    body = response.json()
    assert CONTRACT_FIELDS <= set(body)
    assert body["db"] is False
    assert body["warm"] is False


# ------------------------------------------------------- заявки в друзья


class _FriendshipCursor(_FakeCursor):
    """Курсор для сценария «заявка уже висит»: forward=pending, reverse=None."""

    def __init__(self):
        super().__init__([])
        self.inserted_friendship = 0

    def execute(self, sql: str, params: Any = None) -> None:
        normalized = " ".join(sql.split())
        self.executed.append(normalized)
        self._last_sql = normalized
        if "INSERT INTO social_friends" in normalized:
            self.inserted_friendship += 1
        self._last_params = params

    def fetchone(self):
        sql = self._last_sql
        if "SELECT telegram_id, username FROM users" in sql:
            return {"telegram_id": 2, "username": "friend"}
        if "SELECT status FROM social_friends" in sql:
            owner, friend = self._last_params
            if (owner, friend) == (1, 2):
                return {"status": "pending"}
            return None
        return None


def test_friend_request_is_idempotent(client, monkeypatch):
    _override_identity()
    main.app.dependency_overrides[social.require_identity] = lambda: (1, "tester")
    cursors: List[_FriendshipCursor] = []

    @contextlib.contextmanager
    def _cursor_cm():
        cursor = _FriendshipCursor()
        cursors.append(cursor)
        yield cursor

    monkeypatch.setattr(social, "_cursor", _cursor_cm)
    monkeypatch.setattr(social.security, "enforce_rate_limit", _noop_rate_limit)

    first = client.post("/social/requests", json={"user_id": 2})
    second = client.post("/social/requests", json={"user_id": 2})

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["status"] == "pending"
    assert second.json()["status"] == "pending"
    assert first.json()["user"] == {"telegram_id": 2, "username": "friend"}
    # Повторная заявка не должна создавать вторую строку дружбы.
    assert sum(cursor.inserted_friendship for cursor in cursors) == 0


async def _noop_rate_limit(*_args, **_kwargs):
    return None


# ------------------------------------------------------- судейство 2:2


def test_debate_votes_require_exactly_four():
    assert arena.DEBATE_VOTES_REQUIRED == 4


def test_debate_two_two_is_draw_not_crash():
    result = arena.debate_tally_votes(["host", "host", "guest", "guest"])
    assert result["outcome"] == "draw"
    assert result["resolved"] is True
    assert result["host_votes"] == 2
    assert result["guest_votes"] == 2
    assert result["votes_total"] == 4


def test_debate_fifth_vote_is_ignored():
    result = arena.debate_tally_votes(
        ["host", "host", "guest", "guest", "host"]
    )
    assert result["votes_total"] == 4
    assert result["outcome"] == "draw"
