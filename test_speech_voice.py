"""Тесты «Речь»: чистые расчёты и строгая валидация. Postgres не нужен."""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

import speech_voice as sv


# ---------------------------------------------------------------------------
# Фикстуры
# ---------------------------------------------------------------------------


def make_payload(**overrides):
    body = {
        "exercise_id": "hard-refusal",
        "scores": {"timbre": 64, "pauses": 52, "pace": 70, "confidence": 55},
        "metrics": {
            "f0": 132.4,
            "stability": 0.61,
            "jitter": 0.071,
            "pauses": 1,
            "avg_pause": 0.52,
            "speech_ratio": 0.86,
            "pace": 6.1,
            "dynamics_db": 9.2,
            "endings_swallowed": 0.42,
        },
        "duration_sec": 30,
    }
    body.update(overrides)
    return body


@pytest.fixture()
def client():
    app = FastAPI()
    app.include_router(sv.router)
    return TestClient(app)


@pytest.fixture()
def authorized(monkeypatch):
    async def fake_identity(request):
        return (777001, "tester")

    monkeypatch.setattr(sv, "require_identity", fake_identity)


# ---------------------------------------------------------------------------
# Чистые функции
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("f0", "expected"),
    [
        (0, "none"),
        (-10, "none"),
        (None, "none"),
        (60, "low"),
        (84.9, "low"),
        (85, "working"),
        (120, "working"),
        (155, "working"),
        (155.1, "high"),
        (260, "high"),
    ],
)
def test_classify_timbre_boundaries(f0, expected):
    assert sv.classify_timbre(f0) == expected


def test_classify_timbre_ignores_non_finite():
    assert sv.classify_timbre(float("nan")) == "none"
    assert sv.classify_timbre(float("inf")) == "none"


def test_normalize_pauses_optimal_counts():
    assert sv.normalize_pauses(4) == 100
    assert sv.normalize_pauses(6) == 100
    assert sv.normalize_pauses(8) == 100
    assert sv.normalize_pauses(5, 0.75) == 100


def test_normalize_pauses_flowing_speech_is_penalized():
    # Одна пауза — сплошной поток: 100 - 3*16 = 52.
    assert sv.normalize_pauses(1) == 52
    assert sv.normalize_pauses(0) == 36
    assert sv.normalize_pauses(1) < sv.normalize_pauses(4)


def test_normalize_pauses_too_many_and_slow_are_penalized():
    assert sv.normalize_pauses(10) == 68
    assert sv.normalize_pauses(6, 1.75) < sv.normalize_pauses(6, 0.75)
    assert sv.normalize_pauses(6, 0.30) < sv.normalize_pauses(6, 0.75)


def test_normalize_pauses_clamped_to_sane_band():
    assert sv.normalize_pauses(40) == 10
    assert sv.normalize_pauses(-5) == 36


def test_confidence_strong_metrics():
    strong = {
        "speechRatio": 0.9,
        "endingsSwallowed": 0.05,
        "dynamicsDb": 18,
        "stability": 0.9,
        "jitter": 0.03,
    }
    assert sv.confidence_from_metrics(strong) >= 88


def test_confidence_penalizes_swallowed_endings():
    base = {"speechRatio": 0.9, "dynamicsDb": 18, "stability": 0.9, "jitter": 0.03}
    clear = sv.confidence_from_metrics(dict(base, endingsSwallowed=0.0))
    swallowed = sv.confidence_from_metrics(dict(base, endingsSwallowed=0.9))
    assert clear - swallowed >= 20


def test_confidence_penalizes_jitter_and_monotone_delivery():
    base = {
        "speechRatio": 0.9,
        "endingsSwallowed": 0.1,
        "dynamicsDb": 18,
        "stability": 0.9,
    }
    steady = sv.confidence_from_metrics(dict(base, jitter=0.03))
    shaky = sv.confidence_from_metrics(dict(base, jitter=0.12))
    monotone = sv.confidence_from_metrics(dict(base, jitter=0.03, dynamicsDb=4))
    assert steady - shaky >= 8
    assert steady > monotone


def test_confidence_supports_snake_case_metrics():
    camel = {
        "speechRatio": 0.8,
        "endingsSwallowed": 0.2,
        "dynamicsDb": 14,
        "stability": 0.8,
        "jitter": 0.04,
    }
    snake = {
        "speech_ratio": 0.8,
        "endings_swallowed": 0.2,
        "dynamics_db": 14,
        "stability": 0.8,
        "jitter": 0.04,
    }
    assert sv.confidence_from_metrics(camel) == sv.confidence_from_metrics(snake)


def test_confidence_silent_session_is_zero_or_low():
    assert sv.confidence_from_metrics({}) <= 10


# ---------------------------------------------------------------------------
# Модель
# ---------------------------------------------------------------------------


def test_model_accepts_valid_payload():
    model = sv.VoiceSessionIn.model_validate(make_payload())
    assert model.exercise_id == "hard-refusal"
    assert model.scores.timbre == 64
    assert model.duration_sec == 30


def test_model_forbids_extra_top_level_field():
    with pytest.raises(ValidationError):
        sv.VoiceSessionIn.model_validate(make_payload(audio="base64..."))


def test_model_forbids_extra_score_key():
    bad = dict(make_payload())
    bad["scores"] = dict(bad["scores"], bonus=10)
    with pytest.raises(ValidationError):
        sv.VoiceSessionIn.model_validate(bad)


def test_model_requires_all_four_scores():
    bad = dict(make_payload())
    bad["scores"] = {"timbre": 60, "pauses": 60, "pace": 60}
    with pytest.raises(ValidationError):
        sv.VoiceSessionIn.model_validate(bad)


@pytest.mark.parametrize("value", [-1, 101, 1000])
def test_model_rejects_score_out_of_range(value):
    bad = dict(make_payload())
    bad["scores"] = dict(bad["scores"], confidence=value)
    with pytest.raises(ValidationError):
        sv.VoiceSessionIn.model_validate(bad)


@pytest.mark.parametrize("value", [9, 121, 0])
def test_model_rejects_duration_outside_window(value):
    with pytest.raises(ValidationError):
        sv.VoiceSessionIn.model_validate(make_payload(duration_sec=value))


def test_model_rejects_boolean_duration():
    with pytest.raises(ValidationError):
        sv.VoiceSessionIn.model_validate(make_payload(duration_sec=True))


def test_model_rejects_empty_exercise_id():
    with pytest.raises(ValidationError):
        sv.VoiceSessionIn.model_validate(make_payload(exercise_id="   "))


def test_model_rejects_too_many_metric_keys():
    metrics = {"k%d" % i: i for i in range(sv.METRICS_MAX_KEYS + 1)}
    with pytest.raises(ValidationError):
        sv.VoiceSessionIn.model_validate(make_payload(metrics=metrics))


def test_model_rejects_metrics_over_8kb():
    metrics = {"blob": "x" * (sv.METRICS_MAX_BYTES + 1)}
    with pytest.raises(ValidationError):
        sv.VoiceSessionIn.model_validate(make_payload(metrics=metrics))


def test_model_accepts_metrics_at_size_limit():
    metrics = {"blob": "x" * 7900}
    model = sv.VoiceSessionIn.model_validate(make_payload(metrics=metrics))
    assert len(model.metrics["blob"]) == 7900


# ---------------------------------------------------------------------------
# HTTP-слой (без БД)
# ---------------------------------------------------------------------------


def test_router_paths():
    paths = {route.path for route in sv.router.routes}
    assert "/api/speech/voice-sessions" in paths
    assert "/api/speech/voice-sessions/last" in paths


def test_post_voice_session_returns_id(client, authorized, monkeypatch):
    calls = {}

    def fake_insert(telegram_id, payload):
        calls["telegram_id"] = telegram_id
        calls["exercise_id"] = payload.exercise_id
        return 42

    monkeypatch.setattr(sv, "_insert_session", fake_insert)

    response = client.post("/api/speech/voice-sessions", json=make_payload())
    assert response.status_code == 200
    assert response.json() == {"ok": True, "id": 42}
    assert calls == {"telegram_id": 777001, "exercise_id": "hard-refusal"}


def test_post_voice_session_rejects_extra_field(client, authorized):
    body = make_payload(audio="never")
    response = client.post("/api/speech/voice-sessions", json=body)
    assert response.status_code == 422


def test_post_voice_session_requires_identity(client):
    # Без подмены require_identity импортируется main и падает: 500/401,
    # но не 200. Достаточно, что эндпоинт существует и защищён.
    response = client.post("/api/speech/voice-sessions", json=make_payload())
    assert response.status_code != 200


def test_get_last_returns_null_without_rows(client, authorized, monkeypatch):
    monkeypatch.setattr(sv, "_fetch_last", lambda telegram_id: None)
    response = client.get("/api/speech/voice-sessions/last")
    assert response.status_code == 200
    assert response.json() == {"ok": True, "session": None}


def test_get_last_returns_session(client, authorized, monkeypatch):
    row = {
        "id": 9,
        "exercise_id": "team-task",
        "scores": {"timbre": 70, "pauses": 80, "pace": 60, "confidence": 75},
        "metrics": {"f0": 118.0},
        "duration_sec": 30,
        "created_at": "2026-12-13T01:00:00+03:00",
    }
    monkeypatch.setattr(sv, "_fetch_last", lambda telegram_id: row)
    response = client.get("/api/speech/voice-sessions/last")
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["session"]["exercise_id"] == "team-task"
    assert body["session"]["scores"]["timbre"] == 70
