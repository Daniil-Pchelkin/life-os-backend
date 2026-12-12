"""Юнит-тесты сферы «Отношения» (без живой БД).

Запуск: ``python -m pytest test_relationships.py -q``.

Проверяем то, что легко сломать и что не видно в UI: нормализацию кода
и deep-link, валидацию тел, счётчик дней и годовщину, кулдаун импульса,
«вечерние» записки, каталог контента и коды ответов API (401 без входа,
200/404 с подменённым хранилищем).
"""

from __future__ import annotations

import datetime as dt
from contextlib import contextmanager

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import relationships


# ---------------------------------------------------------------------------
# Код приглашения и deep-link
# ---------------------------------------------------------------------------

def test_normalize_code_accepts_case_and_separators():
    assert relationships.normalize_pair_code("abc234") == "ABC234"
    assert relationships.normalize_pair_code(" AB-C2 34 ") == "ABC234"
    assert relationships.normalize_pair_code("AB C234") == "ABC234"


def test_normalize_code_accepts_contract_example_and_bad_length():
    # Пример контракта — ABC123; 0/O/1/I тоже принимаем на входе, хотя
    # генератор их не использует.
    assert relationships.normalize_pair_code("ABC123") == "ABC123"
    assert relationships.normalize_pair_code("ABC12O") == "ABC12O"
    assert relationships.normalize_pair_code("abc12i") == "ABC12I"
    assert relationships.normalize_pair_code("ABC120") == "ABC120"
    assert relationships.normalize_pair_code("ABC12") is None
    assert relationships.normalize_pair_code("ABCD123") is None
    assert relationships.normalize_pair_code(None) is None
    assert relationships.normalize_pair_code(123456) is None


def test_parse_pair_payload_only_pair_branch():
    assert relationships.parse_pair_payload("pair_abc234") == "ABC234"
    assert relationships.parse_pair_payload("PAIR_ABC234") == "ABC234"
    # Ровно тот пример, который даёт контракт/заказчик.
    assert relationships.parse_pair_payload("pair_ABC123") == "ABC123"
    assert relationships.parse_pair_payload("ref123") is None
    assert relationships.parse_pair_payload("app_ABC234") is None
    assert relationships.parse_pair_payload("get_apk") is None
    assert relationships.parse_pair_payload("pair_") is None
    assert relationships.parse_pair_payload(None) is None


def test_generate_pair_code_shape():
    seen = set()
    for _ in range(50):
        code = relationships.generate_pair_code()
        assert len(code) == 6
        assert all(ch in relationships.CODE_ALPHABET for ch in code)
        seen.add(code)
    assert len(seen) > 1


# ---------------------------------------------------------------------------
# Дни вместе и годовщина
# ---------------------------------------------------------------------------

def test_together_days_counts_start_as_day_one():
    today = dt.date(2026, 12, 12)
    assert relationships.compute_together_days(today, today) == 1
    assert relationships.compute_together_days(dt.date(2026, 12, 11), today) == 2
    assert relationships.compute_together_days(dt.date(2026, 1, 1), today) == 346


def test_together_days_none_and_future_are_zero():
    today = dt.date(2026, 12, 12)
    assert relationships.compute_together_days(None, today) == 0
    assert relationships.compute_together_days(dt.date(2026, 12, 20), today) == 0
    assert relationships.compute_together_days("not-a-date", today) == 0


def test_next_anniversary_this_year_and_next_year():
    today = dt.date(2026, 6, 1)
    assert relationships.next_anniversary(dt.date(2024, 12, 12), today) == {
        "label": "Годовщина",
        "date": "2026-12-12",
    }
    # Дата уже прошла в этом году — переносим на следующий.
    assert relationships.next_anniversary(dt.date(2024, 3, 3), today) == {
        "label": "Годовщина",
        "date": "2027-03-03",
    }


def test_next_anniversary_leap_day_and_none():
    today = dt.date(2027, 1, 10)
    assert relationships.next_anniversary(dt.date(2024, 2, 29), today) == {
        "label": "Годовщина",
        "date": "2027-02-28",
    }
    assert relationships.next_anniversary(None, today) is None


# ---------------------------------------------------------------------------
# Кулдаун импульса
# ---------------------------------------------------------------------------

def test_impulse_cooldown_zero_when_free():
    now = dt.datetime(2026, 12, 12, 12, 0, tzinfo=dt.timezone.utc)
    assert relationships.impulse_cooldown_remaining(None, now) == 0
    old = now - dt.timedelta(minutes=16)
    assert relationships.impulse_cooldown_remaining(old, now) == 0


def test_impulse_cooldown_counts_down_and_rounds_up():
    now = dt.datetime(2026, 12, 12, 12, 0, tzinfo=dt.timezone.utc)
    just_sent = now - dt.timedelta(seconds=1)
    assert relationships.impulse_cooldown_remaining(just_sent, now) == 899
    ten_min = now - dt.timedelta(minutes=10)
    assert relationships.impulse_cooldown_remaining(ten_min, now) == 300


def test_impulse_cooldown_is_per_pair_not_per_user():
    """Функция получает последний импульс ПАРЫ, поэтому второй участник
    тоже ждёт: иначе кулдаун обходится сменой отправителя."""
    now = dt.datetime(2026, 12, 12, 12, 0, tzinfo=dt.timezone.utc)
    last_from_other = now - dt.timedelta(minutes=14)
    assert relationships.impulse_cooldown_remaining(last_from_other, now) == 60


def test_impulse_cooldown_handles_naive_and_iso_timestamps():
    now = dt.datetime(2026, 12, 12, 12, 0, tzinfo=dt.timezone.utc)
    naive = dt.datetime(2026, 12, 12, 11, 55)
    assert relationships.impulse_cooldown_remaining(naive, now) == 600
    iso = "2026-12-12T11:55:00+00:00"
    assert relationships.impulse_cooldown_remaining(iso, now) == 600


# ---------------------------------------------------------------------------
# «Вечерние» записки
# ---------------------------------------------------------------------------

def test_evening_unlock_starts_at_20():
    assert relationships.is_evening_unlocked(dt.datetime(2026, 12, 12, 19, 59)) is False
    assert relationships.is_evening_unlocked(dt.datetime(2026, 12, 12, 20, 0)) is True
    assert relationships.is_evening_unlocked(dt.datetime(2026, 12, 12, 23, 30)) is True


def test_note_visibility_rules():
    day = dt.datetime(2026, 12, 12, 12, 0)
    evening = dt.datetime(2026, 12, 12, 21, 0)
    plain = {"unlock_evening": False}
    secret = {"unlock_evening": True, "unlocked_at": None}
    opened = {"unlock_evening": True, "unlocked_at": dt.datetime(2026, 12, 1)}

    assert relationships.is_note_unlocked(plain, day)
    assert not relationships.is_note_unlocked(secret, day)
    assert relationships.is_note_unlocked(opened, day)
    assert relationships.is_note_unlocked(secret, evening)


def test_note_payload_hides_locked_partner_text():
    day = dt.datetime(2026, 12, 12, 12, 0)
    note = {
        "id": 7,
        "author_id": 200,
        "text": "секрет",
        "unlock_evening": True,
        "unlocked_at": None,
        "created_at": dt.datetime(2026, 12, 1, 10, 0),
    }
    partner_view = relationships._note_payload(note, viewer_id=100, now=day)
    assert partner_view["unlocked"] is False
    assert partner_view["text"] == ""
    author_view = relationships._note_payload(note, viewer_id=200, now=day)
    assert author_view["text"] == "секрет"


def test_notes_summary_counts_secret_pending():
    day = dt.datetime(2026, 12, 12, 12, 0)
    notes = [
        {"unlock_evening": False, "unlocked_at": None},
        {"unlock_evening": True, "unlocked_at": None},
        {"unlock_evening": True, "unlocked_at": dt.datetime(2026, 12, 1)},
    ]
    assert relationships._notes_summary(notes, day) == {
        "total": 3,
        "available": 2,
        "secret_pending": 1,
    }


# ---------------------------------------------------------------------------
# Валидация тел (Pydantic)
# ---------------------------------------------------------------------------

def test_mood_validation():
    assert relationships.MoodRequest(mood="HUG").mood == "hug"
    for bad in ("", "angry", None):
        with pytest.raises(Exception):
            relationships.MoodRequest(mood=bad)


def test_note_validation_strips_and_limits():
    note = relationships.NoteRequest(text="  привет  ")
    assert note.text == "привет"
    assert note.unlock_evening is False
    with pytest.raises(Exception):
        relationships.NoteRequest(text="   ")
    with pytest.raises(Exception):
        relationships.NoteRequest(text="x" * (relationships.MAX_NOTE_LEN + 1))


def test_strict_bodies_reject_unknown_fields():
    with pytest.raises(Exception):
        relationships.SettingsRequest(notifications_on=True, hacker=True)
    with pytest.raises(Exception):
        relationships.AcceptRequest(code="ABC234", telegram_id=-5)


def test_custom_task_validation():
    assert relationships.CustomTaskRequest(title="  Мыть посуду ").title == "Мыть посуду"
    with pytest.raises(Exception):
        relationships.CustomTaskRequest(title="")


# ---------------------------------------------------------------------------
# Контент и DDL
# ---------------------------------------------------------------------------

def test_content_has_contract_shapes():
    content = relationships._content()
    assert [c["id"] for c in content["categories"]] == [
        "cute",
        "talk",
        "time",
        "team",
        "care",
    ]
    assert len(content["questions"]) >= 30
    assert len(content["tasks"]) >= 10
    assert len(content["gestures"]) >= 25
    assert {m["id"] for m in content["moods"]} == set(relationships.MOODS)


def test_js_object_repair_quotes_bare_keys_and_drops_trailing_commas():
    """Контент пишут руками: голые ключи и висячие запятые — норма."""
    import json

    raw = '{ categories: [ { id: "cute", title: "Милые: жесты" }, ], }'
    repaired = relationships._js_object_to_json(raw)
    data = json.loads(repaired)
    assert data["categories"][0] == {"id": "cute", "title": "Милые: жесты"}


def test_catalog_marks_gestures_cute_and_tasks_common():
    catalog = relationships._catalog()
    kinds = {item["kind"] for item in catalog}
    assert kinds == {"cute", "common"}
    assert all(item["category"] for item in catalog)
    assert len(relationships._catalog_by_id()) == len(catalog)


def test_ddl_is_idempotent_and_has_all_tables():
    ddl = relationships.DDL
    for table in ("pairs", "pair_tasks", "warm_notes", "pair_impulses"):
        assert f"CREATE TABLE IF NOT EXISTS {table}" in ddl
    assert ddl.count("CREATE TABLE IF NOT EXISTS") == 4
    assert "CREATE UNIQUE INDEX IF NOT EXISTS" in ddl
    assert "pair_xp >= 0" in ddl
    assert "status IN ('new', 'picked', 'pending_confirm', 'done')" in ddl
    assert "ADD COLUMN IF NOT EXISTS completed_by" in ddl
    # Те же имена, что в контракте.
    for column in (
        "user1_mood",
        "user2_mood",
        "pair_streak",
        "relationship_start_date",
        "notifications_on",
    ):
        assert column in ddl


def test_internal_token_disabled_when_env_empty(monkeypatch):
    monkeypatch.delenv("INTERNAL_TOKEN", raising=False)
    assert relationships._internal_token_ok("anything") is False
    monkeypatch.setenv("INTERNAL_TOKEN", "s3cret")
    assert relationships._internal_token_ok("s3cret") is True
    assert relationships._internal_token_ok("wrong") is False
    assert relationships._internal_token_ok("") is False


# ---------------------------------------------------------------------------
# API: 401 без входа, 200/404 с подменённым хранилищем
# ---------------------------------------------------------------------------

def _client_with_identity(monkeypatch) -> TestClient:
    """App без main: подменяем зависимость входа и хранилище.

    Живой БД в окружении нет, поэтому ``_cursor`` — пустой контекст с
    курсором-заглушкой, а нужные выборки подменяются точечно. Так тест
    проверяет HTTP-контракт (коды, форму ответа), а не Postgres.
    """
    app = FastAPI()
    app.include_router(relationships.router)
    app.dependency_overrides[relationships.require_identity] = lambda: (1001, "tester")

    @contextmanager
    def fake_cursor():
        yield _FakeCursor()

    monkeypatch.setattr(relationships, "_cursor", fake_cursor)
    # Во всех API-тестах ниже пары нет — проверяем именно ветку «404/пусто».
    monkeypatch.setattr(relationships, "_active_pair", lambda cur, uid: None)
    return TestClient(app)


class _FakeCursor:
    def execute(self, *args, **kwargs):
        return None

    def fetchone(self):
        return {"username": "tester"}

    def fetchall(self):
        return []


def test_state_requires_auth_without_token():
    # Реальный require_identity: ни X-App-Token, ни initData -> 401.
    app = FastAPI()
    app.include_router(relationships.router)
    client = TestClient(app)
    response = client.get("/relationships/state")
    assert response.status_code == 401


def test_state_200_without_pair(monkeypatch):
    client = _client_with_identity(monkeypatch)
    response = client.get("/relationships/state")
    assert response.status_code == 200
    body = response.json()
    assert body["pair"] is None
    assert body["self"]["telegram_id"] == 1001
    assert body["notes"] == {"total": 0, "available": 0, "secret_pending": 0}


def test_complete_without_pair_404(monkeypatch):
    client = _client_with_identity(monkeypatch)
    response = client.post("/relationships/tasks/complete", json={"task_id": "t01"})
    assert response.status_code == 404


def test_questions_endpoint_returns_deck(monkeypatch):
    client = _client_with_identity(monkeypatch)
    response = client.get("/relationships/questions")
    assert response.status_code == 200
    questions = response.json()["questions"]
    assert len(questions) >= 30
    assert questions[0]["id"].startswith("q")


def test_tasks_endpoint_has_five_categories(monkeypatch):
    client = _client_with_identity(monkeypatch)
    response = client.get("/relationships/tasks")
    assert response.status_code == 200
    body = response.json()
    assert len(body["categories"]) == 5
    assert any(task["kind"] == "cute" for task in body["tasks"])
    assert any(task["kind"] == "common" for task in body["tasks"])


def test_accept_requires_auth_or_internal_token():
    app = FastAPI()
    app.include_router(relationships.router)
    client = TestClient(app)
    response = client.post("/relationships/pair/accept", json={"code": "ABC234"})
    assert response.status_code == 401


def test_accept_internal_token_requires_telegram_id(monkeypatch):
    monkeypatch.setenv("INTERNAL_TOKEN", "s3cret")
    app = FastAPI()
    app.include_router(relationships.router)
    client = TestClient(app)
    response = client.post(
        "/relationships/pair/accept",
        json={"code": "ABC234"},
        headers={"X-Internal-Token": "s3cret"},
    )
    assert response.status_code == 400


def test_unlink_without_pair_404(monkeypatch):
    client = _client_with_identity(monkeypatch)
    response = client.post("/relationships/pair/unlink")
    assert response.status_code == 404

def test_notes_summary_ignores_drawn_notes():
    """Вынутая записка ушла из банки: total и available уменьшаются."""
    now = dt.datetime(2026, 5, 1, 12, 0, tzinfo=dt.timezone.utc)
    notes = [
        {"id": 1, "author_id": 1, "text": "a", "unlock_evening": False, "drawn_at": now},
        {"id": 2, "author_id": 2, "text": "b", "unlock_evening": False},
        {"id": 3, "author_id": 2, "text": "c", "unlock_evening": False},
    ]
    summary = relationships._notes_summary(notes, now, viewer_id=1)
    assert summary["total"] == 2
    assert summary["available"] == 2


def test_notes_summary_hides_own_notes_from_available():
    """Свои записки лежат в банке, но вытянуть их нельзя."""
    now = dt.datetime(2026, 5, 1, 12, 0, tzinfo=dt.timezone.utc)
    notes = [
        {"id": 1, "author_id": 1, "text": "mine", "unlock_evening": False},
        {"id": 2, "author_id": 2, "text": "partner", "unlock_evening": False},
    ]
    summary = relationships._notes_summary(notes, now, viewer_id=1)
    assert summary["total"] == 2
    assert summary["available"] == 1


def test_notes_summary_keeps_locked_partner_note_out_of_available():
    """Вечернюю чужую записку нельзя вытянуть днём."""
    now = dt.datetime(2026, 5, 1, 12, 0, tzinfo=dt.timezone.utc)
    notes = [
        {"id": 2, "author_id": 2, "text": "later", "unlock_evening": True},
    ]
    summary = relationships._notes_summary(notes, now, viewer_id=1)
    assert summary["total"] == 1
    assert summary["available"] == 0
    assert summary["secret_pending"] == 1

def test_partner_available_notes_skips_own_drawn_and_locked():
    """Вытягиваются только чужие, не вынутые и доступные записки."""
    now = dt.datetime(2026, 5, 1, 12, 0, tzinfo=dt.timezone.utc)
    rows = [
        {"id": 1, "author_id": 1, "text": "own", "unlock_evening": False},
        {"id": 2, "author_id": 2, "text": "partner", "unlock_evening": False},
        {"id": 3, "author_id": 2, "text": "drawn", "unlock_evening": False, "drawn_at": now},
        {"id": 4, "author_id": 2, "text": "evening", "unlock_evening": True},
    ]
    picked = relationships._partner_available_notes(rows, viewer_id=1, now=now)
    assert [row["id"] for row in picked] == [2]


def test_partner_available_notes_empty_in_solo():
    now = dt.datetime(2026, 5, 1, 12, 0, tzinfo=dt.timezone.utc)
    rows = [{"id": 1, "author_id": 1, "text": "own", "unlock_evening": False}]
    assert relationships._partner_available_notes(rows, viewer_id=1, now=now) == []

