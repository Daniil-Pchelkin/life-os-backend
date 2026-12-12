"""Тесты health_pulse: чистые функции, pydantic-модель и безопасная схема.

База здесь не нужна: роуты проверяются на уровне модели и констант, а
ensure_table_safe — с подменённым subscriptions, чтобы тест не ходил в сеть.
"""

from __future__ import annotations

import datetime as dt

import pytest
from pydantic import ValidationError

import health_pulse as hp


def make_payload(**overrides):
    payload = {
        "bpm": 68,
        "rmssd": 40.0,
        "stress_index": 50,
        "quality": 91,
    }
    payload.update(overrides)
    return payload


# ---------------------------------------------------------------------
# Пульсовые зоны
# ---------------------------------------------------------------------

@pytest.mark.parametrize("bpm,zone", [
    (30, "low"),
    (45, "low"),
    (59, "low"),
    (60, "normal"),
    (75, "normal"),
    (90, "normal"),
    (91, "high"),
    (150, "high"),
    (220, "high"),
])
def test_pulse_zone_boundaries(bpm, zone):
    assert hp.pulse_zone(bpm) == zone


def test_pulse_zone_tolerates_garbage():
    # None и строки не должны ронять разбор ответа: считаем «норма».
    assert hp.pulse_zone(None) == "normal"
    assert hp.pulse_zone("abc") == "normal"


# ---------------------------------------------------------------------
# Индекс стресса: 100 - clamp(rmssd/80*100, 0, 100)
# ---------------------------------------------------------------------

@pytest.mark.parametrize("rmssd,index", [
    (0, 100),
    (8, 90),
    (40, 50),
    (80, 0),
    (160, 0),      # верхний clamp
    (-10, 100),    # нижний clamp
    (300, 0),
])
def test_stress_index_from_rmssd(rmssd, index):
    assert hp.stress_index_from_rmssd(rmssd) == index


def test_stress_index_keeps_nan_and_none_in_range():
    assert hp.stress_index_from_rmssd(float("nan")) == 100
    assert hp.stress_index_from_rmssd(None) == 100
    assert 0 <= hp.stress_index_from_rmssd(1234) <= 100


def test_quality_grade():
    assert hp.quality_grade(91) == "good"
    assert hp.quality_grade(75) == "good"
    assert hp.quality_grade(60) == "fair"
    assert hp.quality_grade(44) == "poor"
    assert hp.quality_grade(500) == "good"


# ---------------------------------------------------------------------
# pydantic-модель
# ---------------------------------------------------------------------

def test_pulse_in_accepts_valid_payload():
    model = hp.PulseIn(**make_payload())
    assert model.bpm == 68
    assert model.quality == 91
    assert model.measured_at is None
    assert model.measured_at_utc().tzinfo is dt.timezone.utc


def test_pulse_in_parses_iso_zulu_timestamp():
    model = hp.PulseIn(**make_payload(measured_at="2026-12-12T10:30:00Z"))
    moment = model.measured_at_utc()
    assert moment == dt.datetime(2026, 12, 12, 10, 30, tzinfo=dt.timezone.utc)


def test_pulse_in_treats_empty_timestamp_as_now():
    model = hp.PulseIn(**make_payload(measured_at=""))
    assert model.measured_at is None
    delta = dt.datetime.now(dt.timezone.utc) - model.measured_at_utc()
    assert abs(delta.total_seconds()) < 60


@pytest.mark.parametrize("bad_time", ["12.12.2026", "вчера", "2026-13-40T00:00:00"])
def test_pulse_in_rejects_broken_timestamp(bad_time):
    with pytest.raises(ValidationError):
        hp.PulseIn(**make_payload(measured_at=bad_time))


def test_pulse_in_forbids_extra_fields():
    with pytest.raises(ValidationError):
        hp.PulseIn(**make_payload(source="camera"))


@pytest.mark.parametrize("field,value", [
    ("bpm", 29),
    ("bpm", 221),
    ("bpm", 0),
    ("rmssd", -1),
    ("rmssd", 300.5),
    ("stress_index", -1),
    ("stress_index", 101),
    ("quality", -1),
    ("quality", 101),
])
def test_pulse_in_rejects_out_of_range(field, value):
    with pytest.raises(ValidationError):
        hp.PulseIn(**make_payload(**{field: value}))


def test_pulse_in_requires_all_fields():
    with pytest.raises(ValidationError):
        hp.PulseIn(bpm=68, stress_index=50, quality=90)


# ---------------------------------------------------------------------
# Согласованность цифр: предупреждаем, но не падаем
# ---------------------------------------------------------------------

def test_physiology_warnings_quiet_on_consistent_values():
    # rmssd=40 -> stress ~50, ровно как прислали.
    assert hp.physiology_warnings(68, 40.0, 50) == []


def test_physiology_warnings_report_divergence_without_raising():
    warnings = hp.physiology_warnings(68, 40.0, 5)
    assert warnings
    assert "stress_index" in warnings[0]
    assert hp.physiology_warnings(150, 10.0, 95)


# ---------------------------------------------------------------------
# Схема и роутер
# ---------------------------------------------------------------------

def test_ddl_creates_table_and_index():
    assert "CREATE TABLE IF NOT EXISTS health_pulse" in hp.SQL_CREATE_TABLE
    for column in ("telegram_id", "bpm", "rmssd", "stress_index", "quality", "measured_at", "created_at"):
        assert column in hp.SQL_CREATE_TABLE
    assert "CREATE INDEX IF NOT EXISTS idx_health_pulse_user_time" in hp.SQL_CREATE_INDEX
    assert "telegram_id, created_at DESC" in hp.SQL_CREATE_INDEX


def test_router_prefix_and_routes():
    assert hp.router.prefix == "/api/health"
    paths = {(route.path, tuple(sorted(route.methods))) for route in hp.router.routes}
    assert ("/api/health/pulse", ("POST",)) in paths
    assert ("/api/health/pulse/last", ("GET",)) in paths


def test_serialize_pulse_makes_iso_strings():
    row = {
        "id": 7,
        "bpm": 68,
        "rmssd": 40.04,
        "stress_index": 50,
        "quality": 91,
        "measured_at": dt.datetime(2026, 12, 12, 10, 30, tzinfo=dt.timezone.utc),
    }
    data = hp._serialize_pulse(row)
    assert data == {
        "id": 7,
        "bpm": 68,
        "rmssd": 40.0,
        "stress_index": 50,
        "quality": 91,
        "measured_at": "2026-12-12T10:30:00+00:00",
    }


def test_ensure_table_safe_without_database(monkeypatch):
    monkeypatch.setattr(hp.subscriptions, "has_database", lambda: False)
    assert hp.ensure_table_safe() is False


def test_ensure_table_safe_swallows_connection_errors(monkeypatch):
    monkeypatch.setattr(hp.subscriptions, "has_database", lambda: True)

    def boom(*args, **kwargs):
        raise RuntimeError("db is down")

    monkeypatch.setattr(hp.subscriptions, "connection", boom)
    assert hp.ensure_table_safe() is False
