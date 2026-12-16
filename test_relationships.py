"""Юнит-тесты сферы «Отношения» (без живой БД).

Запуск: ``python -m pytest test_relationships.py -q``.

Проверяем то, что легко сломать и что не видно в UI: нормализацию кода
и deep-link, валидацию тел, счётчик дней и годовщину, кулдаун импульса,
«вечерние» записки, каталог контента и коды ответов API (401 без входа,
200/404 с подменённым хранилищем).
"""

from __future__ import annotations

import datetime as dt
import re
from contextlib import contextmanager
from pathlib import Path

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
    moods = relationships._mood_catalog()
    assert {m["id"] for m in moods} == set(relationships.MOODS)
    # Старые пять настроений остаются на месте.
    assert {"miss", "hug", "drained", "fire", "food"} <= {m["id"] for m in moods}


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
    for table in (
        "pairs",
        "pair_tasks",
        "warm_notes",
        "pair_impulses",
        "pair_questions",
        "pair_question_cards",
        "pair_cares",
        "pair_dates",
        "pair_xp_events",
    ):
        assert f"CREATE TABLE IF NOT EXISTS {table}" in ddl
    assert ddl.count("CREATE TABLE IF NOT EXISTS") == 9
    assert "CREATE UNIQUE INDEX IF NOT EXISTS" in ddl
    assert "pair_xp >= 0" in ddl
    assert "status IN ('new', 'picked', 'pending_confirm', 'done')" in ddl
    assert "status IN ('waiting', 'answered')" in ddl
    assert "pair_question_cards_waiting_uniq" in ddl
    assert "ADD COLUMN IF NOT EXISTS avatar_url" in ddl
    assert "ADD COLUMN IF NOT EXISTS avatar_checked_at" in ddl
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


# ---------------------------------------------------------------------------
# v2: вопросы, очередь, милости, даты, аватарки
# ---------------------------------------------------------------------------

def test_mood_catalog_keeps_legacy_and_adds_new():
    ids = [m["id"] for m in relationships._mood_catalog()]
    assert len(ids) == len(set(ids))
    for legacy in ("miss", "hug", "drained", "fire", "food"):
        assert legacy in ids
    for new in ("calm", "sad", "anxious", "tired", "playful", "romantic", "sick", "proud", "grateful"):
        assert new in ids
    assert relationships.MoodRequest(mood="ROMANTIC").mood == "romantic"
    assert relationships.MoodRequest(mood="miss").mood == "miss"
    with pytest.raises(Exception):
        relationships.MoodRequest(mood="unknown")


def test_question_catalog_has_categories_and_new_questions():
    catalog = relationships._question_catalog()
    ids = [q["id"] for q in catalog]
    assert len(ids) == len(set(ids))
    assert len(catalog) >= 99
    category_ids = {c["id"] for c in relationships._question_categories()}
    expected = {
        "deep", "closeness", "future", "money", "tenderness", "conflicts",
        "childhood", "values", "travel", "everyday", "hobbies", "gratitude",
        "dreams", "boundaries",
    }
    assert category_ids == expected
    assert all(q["category"] in category_ids for q in catalog)
    assert all(q["text"] for q in catalog)
    by_id = {q["id"]: q for q in catalog}
    # Старые вопросы получили категорию deep.
    assert by_id["q01"]["category"] == "deep"
    assert by_id["q35"]["category"] == "closeness"
    assert by_id["q99"]["category"] == "boundaries"


def test_care_catalog_has_actions():
    cares = relationships._care_catalog()
    ids = [c["id"] for c in cares]
    assert len(ids) == len(set(ids))
    assert len(cares) >= 15
    assert all(c["title"] and c["emoji"] for c in cares)
    assert {"hug", "breakfast", "massage", "compliment", "walk", "date", "help", "nearby"} <= set(ids)
    assert relationships._care_by_id("hug")["id"] == "hug"
    assert relationships._care_by_id("nope") is None


def test_custom_question_and_answer_validation():
    assert relationships.CustomQuestionRequest(text="  Что дальше?  ").text == "Что дальше?"
    assert relationships.CustomQuestionRequest(text="Вопрос", category="DREAMS").category == "dreams"
    with pytest.raises(Exception):
        relationships.CustomQuestionRequest(text="   ")
    with pytest.raises(Exception):
        relationships.CustomQuestionRequest(text="Вопрос", category="nope")
    answer = relationships.AnswerQuestionRequest(card_id=1, answer="  Мой ответ  ")
    assert answer.answer == "Мой ответ"
    with pytest.raises(Exception):
        relationships.AnswerQuestionRequest(card_id=0, answer="x")
    with pytest.raises(Exception):
        relationships.AnswerQuestionRequest(card_id=1, answer="   ")
    with pytest.raises(Exception):
        relationships.AnswerQuestionRequest(card_id=1, answer="x" * (relationships.MAX_ANSWER_LEN + 1))


def _card_row(**overrides):
    row = {
        "id": 7,
        "pair_id": 1,
        "question_id": "q35",
        "question_text": "Когда ты чувствуешь меня ближе всего?",
        "category": "closeness",
        "author_id": 1001,
        "target_id": 2002,
        "status": "waiting",
        "answer": None,
        "answered_at": None,
        "created_at": dt.datetime(2026, 5, 1, 12, 0, tzinfo=dt.timezone.utc),
    }
    row.update(overrides)
    return row


def test_question_card_payload_marks_who_must_answer():
    waiting = relationships._question_card_payload(_card_row(), viewer_id=2002)
    assert waiting["waiting_for_me"] is True
    assert waiting["waiting_for_partner"] is False
    assert waiting["asked_by_me"] is False
    assert waiting["answer"] is None
    authored = relationships._question_card_payload(_card_row(), viewer_id=1001)
    assert authored["waiting_for_partner"] is True
    assert authored["waiting_for_me"] is False
    answered = relationships._question_card_payload(
        _card_row(status="answered", answer="Очень близко", answered_at=dt.datetime(2026, 5, 1, 13, 0, tzinfo=dt.timezone.utc)),
        viewer_id=1001,
    )
    assert answered["status"] == "answered"
    assert answered["answer"] == "Очень близко"
    assert answered["waiting_for_me"] is False
    assert answered["waiting_for_partner"] is False
    assert answered["answered_at"].startswith("2026-05-01T13:00")


def test_date_helpers_repeat_and_leap_day():
    today = dt.date(2026, 5, 1)
    assert relationships._next_occurrence("2026-05-01", True, today) == dt.date(2026, 5, 1)
    assert relationships._next_occurrence("2020-05-10", True, today) == dt.date(2026, 5, 10)
    assert relationships._next_occurrence("2020-05-10", True, today) == dt.date(2026, 5, 10)
    assert relationships._next_occurrence("2020-04-10", True, today) == dt.date(2027, 4, 10)
    assert relationships._next_occurrence("2020-04-10", False, today) is None
    # 29 февраля в невисокосный год — 28-е.
    assert relationships._next_occurrence("2024-02-29", True, today) == dt.date(2027, 2, 28)
    assert relationships._date_days_left("2026-05-06", False, today) == 5
    assert relationships._date_days_left("2020-05-10", True, today) == 9
    assert relationships._date_days_left("не дата", True, today) is None
    payload = relationships._date_payload(
        {"id": 1, "title": "Годовщина", "date_value": dt.date(2024, 5, 10), "repeat_yearly": True, "author_id": 1},
        today,
    )
    assert payload["date"] == "2024-05-10"
    assert payload["next_date"] == "2026-05-10"
    assert payload["days_left"] == 9
    assert payload["passed"] is False
    old_payload = relationships._date_payload(
        {"id": 2, "title": "Старое", "date_value": dt.date(2020, 1, 1), "repeat_yearly": False},
        today,
    )
    assert old_payload["passed"] is True
    assert old_payload["days_left"] is None


def test_pick_photo_size_uses_smallest():
    sizes = [
        {"file_id": "big", "width": 640, "height": 640},
        {"file_id": "small", "width": 160, "height": 160},
        {"file_id": "mid", "width": 320, "height": 320},
        {"file_id": "", "width": 10, "height": 10},
    ]
    assert relationships._pick_photo_size(sizes)["file_id"] == "small"
    assert relationships._pick_photo_size([]) is None


class _QueuedCursor:
    """Курсор с заранее заданной очередью fetchone-ответов."""

    def __init__(self, rows):
        self.rows = list(rows)
        self.queries = []

    def execute(self, query, params=None):
        self.queries.append(query)
        return None

    def fetchone(self):
        return self.rows.pop(0) if self.rows else None

    def fetchall(self):
        return []


def _client_with_pair(monkeypatch, cursor_factory, uid=1001, pair=None) -> TestClient:
    app = FastAPI()
    app.include_router(relationships.router)
    app.dependency_overrides[relationships.require_identity] = lambda: (uid, "tester")

    @contextmanager
    def fake_cursor():
        yield cursor_factory()

    monkeypatch.setattr(relationships, "_cursor", fake_cursor)
    monkeypatch.setattr(
        relationships,
        "_active_pair",
        lambda cur, telegram_id: pair
        if pair is not None
        else {"id": 1, "user1_id": 1001, "user2_id": 2002, "notifications_on": False},
    )
    return TestClient(app)


def test_answer_only_target_partner_can_answer(monkeypatch):
    client = _client_with_pair(monkeypatch, lambda: _QueuedCursor([_card_row()]), uid=1001)
    response = client.post("/relationships/questions/answer", json={"card_id": 7, "answer": "ответ"})
    assert response.status_code == 403


def test_answer_marks_answered_and_is_idempotent(monkeypatch):
    updated = _card_row(status="answered", answer="Мой ответ", answered_at=dt.datetime(2026, 5, 1, 13, 0, tzinfo=dt.timezone.utc))
    client = _client_with_pair(
        monkeypatch, lambda: _QueuedCursor([_card_row(target_id=1001), updated]), uid=1001
    )
    response = client.post("/relationships/questions/answer", json={"card_id": 7, "answer": "Мой ответ"})
    assert response.status_code == 200
    body = response.json()
    assert body["idempotent"] is False
    assert body["card"]["status"] == "answered"
    assert body["card"]["answer"] == "Мой ответ"

    answered = _card_row(target_id=1001, status="answered", answer="Мой ответ")
    client = _client_with_pair(
        monkeypatch, lambda: _QueuedCursor([answered]), uid=1001
    )
    response = client.post("/relationships/questions/answer", json={"card_id": 7, "answer": "Мой ответ"})
    assert response.status_code == 200
    assert response.json()["idempotent"] is True
    assert response.json()["card"]["answer"] == "Мой ответ"


def test_answer_missing_card_404(monkeypatch):
    client = _client_with_pair(monkeypatch, lambda: _QueuedCursor([None]))
    response = client.post("/relationships/questions/answer", json={"card_id": 999, "answer": "x"})
    assert response.status_code == 404


def test_ask_question_is_idempotent_for_waiting_card(monkeypatch):
    client = _client_with_pair(monkeypatch, lambda: _QueuedCursor([_card_row()]))
    response = client.post("/relationships/questions/ask", json={"question_id": "q35"})
    assert response.status_code == 200
    body = response.json()
    assert body["idempotent"] is True
    assert body["card"]["status"] == "waiting"
    assert body["question"]["id"] == "q35"
    assert body["question"]["category"] == "closeness"


def test_ask_unknown_question_404(monkeypatch):
    client = _client_with_pair(monkeypatch, lambda: _QueuedCursor([None]))
    response = client.post("/relationships/questions/ask", json={"question_id": "nope"})
    assert response.status_code == 404


def test_cares_endpoint_lists_actions(monkeypatch):
    client = _client_with_identity(monkeypatch)
    response = client.get("/relationships/cares")
    assert response.status_code == 200
    body = response.json()
    assert len(body["cares"]) >= 15
    assert body["stats"] == {"today": 0, "my_today": 0, "partner_today": 0, "total": 0}


def test_care_without_pair_404(monkeypatch):
    client = _client_with_identity(monkeypatch)
    response = client.post("/relationships/cares", json={"care_id": "hug"})
    assert response.status_code == 404


def test_care_unknown_404(monkeypatch):
    client = _client_with_identity(monkeypatch)
    response = client.post("/relationships/cares", json={"care_id": "nope"})
    assert response.status_code == 404


def test_dates_endpoints_require_pair_and_validate(monkeypatch):
    client = _client_with_identity(monkeypatch)
    assert client.get("/relationships/dates").status_code == 404
    assert client.post("/relationships/dates", json={"title": "Дата", "date": "2026-05-10"}).status_code == 404
    assert client.post("/relationships/dates", json={"title": "Дата", "date": "2026-13-99"}).status_code == 400
    assert client.post("/relationships/dates/delete", json={"id": 1}).status_code == 404


def test_questions_endpoint_has_v2_shape(monkeypatch):
    client = _client_with_identity(monkeypatch)
    response = client.get("/relationships/questions")
    assert response.status_code == 200
    body = response.json()
    assert len(body["questions"]) >= 99
    assert len(body["categories"]) == 14
    assert body["custom"] == []
    assert body["cards"] == {"inbox": [], "outgoing": [], "answered": []}


# ---------------------------------------------------------------------------
# Банка: вытащенная записка сохраняется, XP пары и уровень
# ---------------------------------------------------------------------------

class _ScriptedCursor:
    """Курсор с очередями fetchone/fetchall и логом запросов."""

    def __init__(self, ones=None, alls=None):
        self.ones = list(ones or [])
        self.alls = list(alls or [])
        self.queries = []

    def execute(self, query, params=None):
        self.queries.append((query, params))
        return None

    def fetchone(self):
        return self.ones.pop(0) if self.ones else None

    def fetchall(self):
        return self.alls.pop(0) if self.alls else []


def _drawn_note_row():
    fixed = dt.datetime(2026, 12, 16, 12, 0, tzinfo=dt.timezone.utc)
    return {
        "id": 11,
        "pair_id": 1,
        "author_id": 2002,
        "author_name": "Саша",
        "text": "Помню, как ты смеялась",
        "unlock_evening": False,
        "created_at": dt.datetime(2026, 12, 10, 9, 0, tzinfo=dt.timezone.utc),
        "drawn_at": fixed,
        "drawn_by": 1001,
        "drawn_by_name": "Ты",
    }


def _note_row():
    return {
        "id": 11,
        "pair_id": 1,
        "author_id": 2002,
        "author_name": "Саша",
        "text": "Помню, как ты смеялась",
        "unlock_evening": False,
        "created_at": dt.datetime(2026, 12, 10, 9, 0, tzinfo=dt.timezone.utc),
        "drawn_at": None,
        "drawn_by": None,
    }


def test_pair_level_info_formula_and_progress():
    assert relationships.pair_level_info(0) == {
        "pair_xp": 0,
        "pair_level": 1,
        "xp_into_level": 0,
        "xp_to_next": 300,
        "xp_per_level": 300,
    }
    assert relationships.pair_level_info(120) == {
        "pair_xp": 120,
        "pair_level": 1,
        "xp_into_level": 120,
        "xp_to_next": 180,
        "xp_per_level": 300,
    }
    assert relationships.pair_level_info(300)["pair_level"] == 2
    assert relationships.pair_level_info(300)["xp_into_level"] == 0
    assert relationships.pair_level_info(620) == {
        "pair_xp": 620,
        "pair_level": 3,
        "xp_into_level": 20,
        "xp_to_next": 280,
        "xp_per_level": 300,
    }
    assert relationships.PAIR_XP_REWARDS["note_created"] == 10
    assert relationships.PAIR_XP_REWARDS["note_drawn"] == 5
    assert relationships.PAIR_XP_REWARDS["impulse"] == 2
    assert relationships.PAIR_XP_REWARDS["mood"] == 1
    assert relationships.PAIR_XP_REWARDS["task_done"] == relationships.PAIR_XP_PER_TASK
    assert relationships.PAIR_XP_REWARDS["question_answered"] == 5


def test_award_pair_xp_is_atomic_and_idempotent():
    cur = _ScriptedCursor(ones=[{"id": 1}, {"pair_xp": 15}])
    assert relationships._award_pair_xp(cur, 1, "note_drawn", 42) == 15
    first_query, first_params = cur.queries[0]
    assert "INSERT INTO pair_xp_events" in first_query
    assert "ON CONFLICT (pair_id, action, source_id) DO NOTHING" in first_query
    assert first_params == (1, "note_drawn", "42", 5)
    assert "UPDATE pairs SET pair_xp" in cur.queries[1][0]

    # Повтор того же события: INSERT ... ON CONFLICT DO NOTHING не вернул id.
    repeat = _ScriptedCursor(ones=[None])
    assert relationships._award_pair_xp(repeat, 1, "note_drawn", 42) is None
    assert len(repeat.queries) == 1


def test_note_payload_keeps_drawn_note_text_and_author():
    fixed = dt.datetime(2026, 12, 16, 12, 0, tzinfo=dt.timezone.utc)
    secret_drawn = {
        "id": 12,
        "author_id": 2002,
        "author_name": "Саша",
        "text": "Откроюсь только тебе",
        "unlock_evening": True,
        "unlocked_at": None,
        "created_at": dt.datetime(2026, 12, 10, 9, 0, tzinfo=dt.timezone.utc),
        "drawn_at": fixed,
        "drawn_by": 1001,
        "drawn_by_name": "Ты",
    }
    assert relationships.is_note_unlocked(secret_drawn, fixed) is True
    payload = relationships._note_payload(secret_drawn, viewer_id=1001, now=fixed)
    assert payload["text"] == "Откроюсь только тебе"
    assert payload["author_name"] == "Саша"
    assert payload["author"] == 2002
    assert payload["created_at"].startswith("2026-12-10T09:00")
    assert payload["drawn"] is True
    assert payload["drawn_at"].startswith("2026-12-16T12:00")
    assert payload["drawn_by"] == 1001
    assert payload["drawn_by_name"] == "Ты"
    assert payload["unlocked"] is True


def test_draw_note_returns_text_saves_drawn_and_awards_xp(monkeypatch):
    fixed = dt.datetime(2026, 12, 16, 12, 0, tzinfo=dt.timezone.utc)
    monkeypatch.setattr(relationships, "_now", lambda: fixed)
    note = _note_row()

    class DrawCursor(_ScriptedCursor):
        def fetchall(self):
            # Первый fetchall — выборка доступных записок партнёра,
            # второй — все записки пары для счётчиков банки.
            if not self.alls:
                self.alls.append(
                    [dict(note, drawn_at=fixed, drawn_by=1001, drawn_by_name="Ты")]
                )
            return super().fetchall()

    cursor = DrawCursor(
        ones=[
            dict(note, drawn_at=fixed, drawn_by=1001),
            {"id": 1},
            {"pair_xp": 15},
        ],
        alls=[[note]],
    )
    client = _client_with_pair(
        monkeypatch,
        lambda: cursor,
        uid=1001,
        pair={"id": 1, "user1_id": 1001, "user2_id": 2002, "notifications_on": False},
    )
    response = client.post("/relationships/notes/draw")
    assert response.status_code == 200
    body = response.json()
    assert body["note"]["text"] == "Помню, как ты смеялась"
    assert body["note"]["author_name"] == "Саша"
    assert body["note"]["author"] == 2002
    assert body["note"]["created_at"].startswith("2026-12-10T09:00")
    assert body["note"]["drawn"] is True
    assert body["note"]["drawn_at"].startswith("2026-12-16T12:00")
    assert body["note"]["drawn_by"] == 1001
    assert body["pair_xp"] == 15
    assert body["pair_level"] == 1
    assert body["xp_into_level"] == 15
    assert body["xp_to_next"] == 285
    assert body["notes"] == {"total": 0, "available": 0, "secret_pending": 0}
    update_query, update_params = next(
        (q, p) for q, p in cursor.queries if "UPDATE warm_notes SET drawn_at" in q
    )
    assert "drawn_by" in update_query
    assert update_params == (fixed, 1001, 11)
    assert any("INSERT INTO pair_xp_events" in q for q, _ in cursor.queries)


def test_list_notes_returns_drawn_history_with_text(monkeypatch):
    client = _client_with_pair(
        monkeypatch,
        lambda: _ScriptedCursor(alls=[[], [_drawn_note_row()]]),
        uid=1001,
        pair={"id": 1, "user1_id": 1001, "user2_id": 2002, "notifications_on": False},
    )
    response = client.get("/relationships/notes")
    assert response.status_code == 200
    body = response.json()
    assert body["notes"] == []
    assert len(body["drawn_notes"]) == 1
    drawn = body["drawn_notes"][0]
    assert drawn["text"] == "Помню, как ты смеялась"
    assert drawn["author_name"] == "Саша"
    assert drawn["created_at"].startswith("2026-12-10T09:00")
    assert drawn["drawn"] is True
    assert drawn["drawn_at"].startswith("2026-12-16T12:00")

    # Повторный вызов после перезагрузки/синхронизации не теряет историю.
    response2 = client.get("/relationships/notes")
    assert response2.status_code == 200
    assert response2.json()["drawn_notes"][0]["text"] == "Помню, как ты смеялась"


def test_state_returns_drawn_notes_and_level_progress(monkeypatch):
    pair = {
        "id": 1,
        "user1_id": 1001,
        "user2_id": 2002,
        "pair_xp": 320,
        "notifications_on": False,
        "relationship_start_date": None,
    }
    monkeypatch.setattr(relationships, "_ensure_user", lambda *a, **k: None)
    monkeypatch.setattr(relationships, "_safe_refresh_avatar", lambda *a, **k: None)
    monkeypatch.setattr(
        relationships,
        "_public_user",
        lambda cur, tid, username=None: {
            "telegram_id": tid,
            "name": username or "tester",
            "username": username or "tester",
            "avatar_url": None,
        },
    )
    monkeypatch.setattr(
        relationships,
        "_pair_payload",
        lambda cur, p, viewer: {
            "id": p["id"],
            **relationships.pair_level_info(p["pair_xp"]),
            "cares": {"today": 0, "my_today": 0, "partner_today": 0, "total": 0},
        },
    )
    client = _client_with_pair(
        monkeypatch,
        lambda: _ScriptedCursor(alls=[[_drawn_note_row()]]),
        uid=1001,
        pair=pair,
    )
    response = client.get("/relationships/state")
    assert response.status_code == 200
    body = response.json()
    assert body["drawn_notes"][0]["text"] == "Помню, как ты смеялась"
    assert body["drawn_notes"][0]["drawn"] is True
    assert body["pair"]["pair_xp"] == 320
    assert body["pair"]["pair_level"] == 2
    assert body["pair"]["xp_into_level"] == 20
    assert body["pair"]["xp_to_next"] == 280
    assert body["xp_rewards"]["note_created"] == 10


def test_create_note_awards_xp(monkeypatch):
    note = _note_row()

    class CreateCursor(_ScriptedCursor):
        def execute(self, query, params=None):
            super().execute(query, params)
            if query.strip().startswith("INSERT INTO warm_notes"):
                self.ones.insert(0, dict(note))

    cursor = CreateCursor(
        ones=[{"id": 1}, {"pair_xp": 10}],
        alls=[[note]],
    )
    client = _client_with_pair(
        monkeypatch,
        lambda: cursor,
        uid=2002,
        pair={"id": 1, "user1_id": 1001, "user2_id": 2002, "notifications_on": False},
    )
    response = client.post(
        "/relationships/notes", json={"text": "Помню, как ты смеялась"}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["note"]["text"] == "Помню, как ты смеялась"
    assert body["pair_xp"] == 10
    assert body["xp_into_level"] == 10
    assert any("INSERT INTO pair_xp_events" in q for q, _ in cursor.queries)


def test_impulse_awards_xp(monkeypatch):
    pair = {"id": 1, "user1_id": 1001, "user2_id": 2002, "notifications_on": False}
    cursor = _ScriptedCursor(
        ones=[
            pair,
            None,              # нет прошлых импульсов — кулдаун свободен
            {"id": 9},         # вставленный импульс
            {"id": 1},         # событие XP
            {"pair_xp": 2},    # обновлённая пара
            {"total": 1},      # импульсов сегодня
        ]
    )
    client = _client_with_pair(monkeypatch, lambda: cursor, uid=1001, pair=pair)
    response = client.post("/relationships/impulse")
    assert response.status_code == 200
    body = response.json()
    assert body["pair_xp"] == 2
    assert body["xp_into_level"] == 2
    assert body["impulse_today"] == 1
    insert_query, insert_params = next(
        (q, p) for q, p in cursor.queries if "INSERT INTO pair_xp_events" in q
    )
    assert insert_params[1] == "impulse"
    assert insert_params[3] == 2


def test_mood_awards_xp_once_per_day(monkeypatch):
    pair = {"id": 1, "user1_id": 1001, "user2_id": 2002, "notifications_on": False}
    changed = dict(pair, user1_mood="hug")
    cursor = _ScriptedCursor(ones=[changed, {"id": 1}, {"pair_xp": 1}])
    client = _client_with_pair(monkeypatch, lambda: cursor, uid=1001, pair=pair)
    response = client.post("/relationships/mood", json={"mood": "hug"})
    assert response.status_code == 200
    body = response.json()
    assert body["mood"] == "hug"
    assert body["pair_xp"] == 1
    insert_query, insert_params = next(
        (q, p) for q, p in cursor.queries if "INSERT INTO pair_xp_events" in q
    )
    assert insert_params[1] == "mood"
    assert insert_params[3] == 1

    # Та же настройка повторно — награда не начисляется, XP не растёт.
    same = dict(pair, user1_mood="hug")
    repeat = _ScriptedCursor(ones=[same])
    client2 = _client_with_pair(monkeypatch, lambda: repeat, uid=1001, pair=same)
    response2 = client2.post("/relationships/mood", json={"mood": "hug"})
    assert response2.status_code == 200
    assert not any("INSERT INTO pair_xp_events" in q for q, _ in repeat.queries)


def test_task_confirm_awards_xp_and_grows_level(monkeypatch):
    pair = {
        "id": 1,
        "user1_id": 1001,
        "user2_id": 2002,
        "notifications_on": False,
        "pair_xp": 300,
    }
    pending = {
        "id": 5,
        "task_id": "t01",
        "title": "Обняться",
        "category": "cute",
        "kind": "cute",
        "status": "pending_confirm",
        "initiator_id": 1001,
        "completed_by": 1001,
        "created_at": dt.datetime(2026, 12, 1, tzinfo=dt.timezone.utc),
    }
    done = dict(pending, status="done", done_at=dt.datetime(2026, 12, 16, tzinfo=dt.timezone.utc))
    cursor = _ScriptedCursor(
        ones=[
            pending,
            done,
            {"id": 1},
            {"pair_xp": 380},
        ]
    )
    client = _client_with_pair(monkeypatch, lambda: cursor, uid=2002, pair=pair)
    response = client.post("/relationships/tasks/confirm", json={"task_id": "t01"})
    assert response.status_code == 200
    body = response.json()
    assert body["task"]["status"] == "done"
    assert body["pair_xp"] == 380
    assert body["pair_level"] == 2
    assert body["xp_into_level"] == 80
    assert body["xp_to_next"] == 220
    insert_query, insert_params = next(
        (q, p) for q, p in cursor.queries if "INSERT INTO pair_xp_events" in q
    )
    assert insert_params == (1, "task_done", "5", 80)


# ---------------------------------------------------------------------------
# Регрессия: у users нет колонки name — имя берём из username
# ---------------------------------------------------------------------------

#: Запросы к users не должны ссылаться на несуществующую колонку users.name
#: (на проде это давало 500: column au.name does not exist).
_USERS_NAME_SQL = re.compile(r"\b(?:au|du)\.name\b")
_AUTHOR_NAME_SQL = re.compile(
    r"COALESCE\(\s*NULLIF\(au\.username,\s*''\),\s*'Партнёр'\)\s+AS\s+author_name"
)
_DRAWN_BY_NAME_SQL = re.compile(
    r"COALESCE\(\s*NULLIF\(du\.username,\s*''\),\s*'Партнёр'\)\s+AS\s+drawn_by_name"
)


def _warm_note_queries(cursor):
    return [q for q, _ in cursor.queries if "FROM warm_notes n" in q]


def test_relationships_source_never_selects_users_name():
    source = Path(relationships.__file__).read_text(encoding="utf-8")
    assert not _USERS_NAME_SQL.search(source)
    # state + notes x2 + notes/draw — по одному author_name в каждом запросе.
    assert len(_AUTHOR_NAME_SQL.findall(source)) == 4
    assert len(_DRAWN_BY_NAME_SQL.findall(source)) == 3


def test_state_notes_and_draw_queries_use_username_not_missing_name(monkeypatch):
    pair = {
        "id": 1,
        "user1_id": 1001,
        "user2_id": 2002,
        "pair_xp": 0,
        "notifications_on": False,
        "relationship_start_date": None,
    }
    fixed = dt.datetime(2026, 12, 16, 12, 0, tzinfo=dt.timezone.utc)

    # /state
    monkeypatch.setattr(relationships, "_ensure_user", lambda *a, **k: None)
    monkeypatch.setattr(relationships, "_safe_refresh_avatar", lambda *a, **k: None)
    monkeypatch.setattr(
        relationships,
        "_public_user",
        lambda cur, tid, username=None: {
            "telegram_id": tid,
            "name": username or "tester",
            "username": username or "tester",
            "avatar_url": None,
        },
    )
    monkeypatch.setattr(
        relationships,
        "_pair_payload",
        lambda cur, p, viewer: {
            "id": p["id"],
            "cares": {"today": 0, "my_today": 0, "partner_today": 0, "total": 0},
        },
    )
    state_cursor = _ScriptedCursor(alls=[[_drawn_note_row()]])
    state_client = _client_with_pair(monkeypatch, lambda: state_cursor, uid=1001, pair=pair)
    state_response = state_client.get("/relationships/state")
    assert state_response.status_code == 200
    assert state_response.json()["drawn_notes"][0]["author_name"] == "Саша"
    state_queries = _warm_note_queries(state_cursor)
    assert len(state_queries) == 1

    # /notes: банка и история вытянутых
    notes_cursor = _ScriptedCursor(alls=[[_note_row()], [_drawn_note_row()]])
    notes_client = _client_with_pair(monkeypatch, lambda: notes_cursor, uid=1001, pair=pair)
    notes_response = notes_client.get("/relationships/notes")
    assert notes_response.status_code == 200
    assert notes_response.json()["drawn_notes"][0]["author_name"] == "Саша"
    notes_queries = _warm_note_queries(notes_cursor)
    assert len(notes_queries) == 2

    # /notes/draw
    note = _note_row()

    class DrawCursor(_ScriptedCursor):
        def fetchall(self):
            if not self.alls:
                self.alls.append(
                    [dict(note, drawn_at=fixed, drawn_by=1001, drawn_by_name="Ты")]
                )
            return super().fetchall()

    draw_cursor = DrawCursor(
        ones=[
            dict(note, drawn_at=fixed, drawn_by=1001),
            {"id": 1},
            {"pair_xp": 5},
        ],
        alls=[[note]],
    )
    draw_client = _client_with_pair(monkeypatch, lambda: draw_cursor, uid=1001, pair=pair)
    draw_response = draw_client.post("/relationships/notes/draw")
    assert draw_response.status_code == 200
    assert draw_response.json()["note"]["author_name"] == "Саша"
    draw_queries = _warm_note_queries(draw_cursor)
    assert len(draw_queries) == 1

    all_queries = state_queries + notes_queries + draw_queries
    for query in all_queries:
        assert not _USERS_NAME_SQL.search(query), query
        assert _AUTHOR_NAME_SQL.search(query), query
    assert sum(bool(_DRAWN_BY_NAME_SQL.search(q)) for q in all_queries) == 3


def test_warm_notes_sql_falls_back_to_partner_when_username_blank_or_missing(monkeypatch):
    """Боевой SQL должен работать без users.name и не отдавать пустое имя."""
    import sqlite3

    pair = {"id": 1, "user1_id": 1001, "user2_id": 2002, "notifications_on": False}
    cursor = _ScriptedCursor(alls=[[], []])
    client = _client_with_pair(monkeypatch, lambda: cursor, uid=1001, pair=pair)
    assert client.get("/relationships/notes").status_code == 200
    queries = _warm_note_queries(cursor)
    assert len(queries) == 2

    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.execute(
        "CREATE TABLE users (telegram_id INTEGER PRIMARY KEY, "
        "username TEXT NOT NULL DEFAULT 'ОПЕРАТОР_01')"
    )
    db.execute(
        """CREATE TABLE warm_notes (
            id INTEGER PRIMARY KEY,
            pair_id INTEGER NOT NULL,
            author_id INTEGER NOT NULL,
            text TEXT NOT NULL,
            unlock_evening INTEGER NOT NULL DEFAULT 0,
            created_at TEXT,
            unlocked_at TEXT,
            drawn_at TEXT,
            drawn_by INTEGER
        )"""
    )
    db.execute("INSERT INTO users (telegram_id, username) VALUES (2002, 'sasha')")
    db.execute("INSERT INTO users (telegram_id, username) VALUES (1001, '')")
    db.executemany(
        "INSERT INTO warm_notes VALUES (?,?,?,?,?,?,?,?,?)",
        [
            (10, 1, 1001, "автор с пустым username", 0, "2026-12-10 08:00:00", None, None, None),
            (11, 1, 2002, "обычная записка", 0, "2026-12-10 09:00:00", None, None, None),
            (12, 1, 2002, "вытянул пользователь с пустым username", 0, "2026-12-10 10:00:00", None, "2026-12-16 12:00:00", 1001),
            (13, 1, 9999, "автора нет в users", 0, "2026-12-10 11:00:00", None, "2026-12-16 12:01:00", 1001),
            (14, 1, 9999, "нет обоих", 0, "2026-12-10 12:00:00", None, "2026-12-16 12:02:00", 8888),
        ],
    )

    in_jar = db.execute(queries[0].replace("%s", "?"), (1, 1001)).fetchall()
    assert [row["id"] for row in in_jar] == [10]
    assert in_jar[0]["author_name"] == "Партнёр"

    drawn = db.execute(queries[1].replace("%s", "?"), (1,)).fetchall()
    by_id = {row["id"]: row for row in drawn}
    assert set(by_id) == {12, 13, 14}
    assert by_id[12]["author_name"] == "sasha"
    assert by_id[12]["drawn_by_name"] == "Партнёр"
    assert by_id[13]["author_name"] == "Партнёр"
    assert by_id[13]["drawn_by_name"] == "Партнёр"
    assert by_id[14]["author_name"] == "Партнёр"
    assert by_id[14]["drawn_by_name"] == "Партнёр"


def test_pair_payload_reads_partner_username_and_xp():
    pair = {
        "id": 1,
        "user1_id": 1001,
        "user2_id": 2002,
        "pair_xp": 320,
        "notifications_on": False,
    }
    cursor = _ScriptedCursor(
        ones=[
            {"username": "Саша", "avatar_url": None},
            None,
            {"total": 1},
            {"today": 0, "my_today": 0, "partner_today": 0, "total": 0},
        ]
    )
    payload = relationships._pair_payload(cursor, pair, 1001)
    assert payload["partner"] == {
        "telegram_id": 2002,
        "name": "Саша",
        "username": "Саша",
        "avatar_url": None,
    }
    assert payload["pair_xp"] == 320
    assert payload["pair_level"] == 2
    assert payload["cares"] == {"today": 0, "my_today": 0, "partner_today": 0, "total": 0}
    partner_query = cursor.queries[0][0]
    assert "SELECT username, avatar_url FROM users" in partner_query
    assert not _USERS_NAME_SQL.search(partner_query)


def test_questions_cares_dates_with_pair_return_200(monkeypatch):
    pair = {"id": 1, "user1_id": 1001, "user2_id": 2002, "notifications_on": False}

    questions_client = _client_with_pair(
        monkeypatch, lambda: _QueuedCursor([]), uid=1001, pair=pair
    )
    questions_response = questions_client.get("/relationships/questions")
    assert questions_response.status_code == 200
    assert questions_response.json()["cards"] == {
        "inbox": [],
        "outgoing": [],
        "answered": [],
    }

    cares_stats = {"today": 1, "my_today": 1, "partner_today": 0, "total": 2}
    cares_client = _client_with_pair(
        monkeypatch, lambda: _QueuedCursor([cares_stats]), uid=1001, pair=pair
    )
    cares_response = cares_client.get("/relationships/cares")
    assert cares_response.status_code == 200
    assert cares_response.json()["stats"] == cares_stats

    dates_client = _client_with_pair(
        monkeypatch, lambda: _QueuedCursor([]), uid=1001, pair=pair
    )
    dates_response = dates_client.get("/relationships/dates")
    assert dates_response.status_code == 200
    assert dates_response.json()["dates"] == []
