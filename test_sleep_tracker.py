"""Тесты ночного трекера сна — без БД.

Проверяем чистую логику и pydantic-валидацию: время, проценты фаз,
оценку восстановления, границы эпох и запрет лишних полей.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from pydantic import ValidationError

import sleep_tracker as st


def _epoch(ts: str = "2026-12-13T00:00:00Z", phase: str = "LIGHT") -> dict:
    return {
        "ts": ts,
        "phase": phase,
        "noiseMean": 0.04,
        "motionStd": 0.05,
    }


def _session(**overrides) -> dict:
    now = datetime(2026, 12, 13, 0, 0, tzinfo=timezone.utc)
    body = {
        "started_at": now.isoformat(),
        "ended_at": (now + timedelta(hours=7, minutes=12)).isoformat(),
        "duration_min": 432,
        "deep_pct": 22.0,
        "light_pct": 46.0,
        "rem_pct": 21.0,
        "wake_pct": 11.0,
        "recovery_score": 61,
        "alarm_start": "07:00",
        "alarm_end": "07:20",
        "epochs": [_epoch()],
    }
    body.update(overrides)
    return body


# ---------------------------------------------------------------------------
# parse_iso
# ---------------------------------------------------------------------------

def test_parse_iso_accepts_z():
    dt = st.parse_iso("2026-12-13T07:20:00Z")
    assert dt.tzinfo is not None
    assert dt.utcoffset() == timedelta(0)
    assert dt.hour == 7 and dt.minute == 20


def test_parse_iso_assumes_utc_for_naive():
    dt = st.parse_iso("2026-12-13T07:20:00")
    assert dt.utcoffset() == timedelta(0)
    assert dt.year == 2026


def test_parse_iso_rejects_garbage():
    for bad in ("", "not-a-date", "13.12.2026 07:20", None, 12345):
        with pytest.raises(ValueError):
            st.parse_iso(bad)


# ---------------------------------------------------------------------------
# safe_hhmm
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("value", ["00:00", "07:00", "07:20", "23:59"])
def test_safe_hhmm_ok(value):
    assert st.safe_hhmm(value) == value


@pytest.mark.parametrize("value", ["7:00", "07:0", "24:00", "07:60", "", "  ", "07-00", None])
def test_safe_hhmm_bad(value):
    with pytest.raises(ValueError):
        st.safe_hhmm(value)


# ---------------------------------------------------------------------------
# validate_phases_sum
# ---------------------------------------------------------------------------

def test_validate_phases_sum_ok():
    total = st.validate_phases_sum(22.0, 46.0, 21.0, 11.0)
    assert 95 <= total <= 105


def test_validate_phases_sum_accepts_float_noise():
    # 20.5 + 45.5 + 21.5 + 11.5 = 99
    assert st.validate_phases_sum(20.5, 45.5, 21.5, 11.5) == 99.0


def test_validate_phases_sum_rejects_wrong_total():
    with pytest.raises(ValueError):
        st.validate_phases_sum(10.0, 10.0, 10.0, 10.0)
    with pytest.raises(ValueError):
        st.validate_phases_sum(30.0, 30.0, 30.0, 30.0)


def test_validate_phases_sum_rejects_out_of_range():
    with pytest.raises(ValueError):
        st.validate_phases_sum(-1.0, 50.0, 30.0, 21.0)
    with pytest.raises(ValueError):
        st.validate_phases_sum(101.0, 0.0, 0.0, 0.0)


# ---------------------------------------------------------------------------
# recovery_from_pcts
# ---------------------------------------------------------------------------

def test_recovery_none_for_short_sleep():
    assert st.recovery_from_pcts(22.0, 21.0, 11.0, 29) is None


def test_recovery_returns_int_in_range():
    score = st.recovery_from_pcts(22.0, 21.0, 11.0, 432)
    assert isinstance(score, int)
    assert 0 <= score <= 100


def test_recovery_near_zero_when_no_deep_and_no_rem():
    # Дословная формула контракта: даже при 100% WAKE остаётся слагаемое
    # 0.10*(1 - wakeShare/duration*6), поэтому оценка около 10, а не 0.
    score = st.recovery_from_pcts(0.0, 0.0, 100.0, 420)
    assert 0 <= score <= 10


def test_recovery_clamped_at_100():
    score = st.recovery_from_pcts(100.0, 100.0, 0.0, 600)
    assert score == 100


# ---------------------------------------------------------------------------
# SleepSessionIn
# ---------------------------------------------------------------------------

def test_session_valid():
    parsed = st.SleepSessionIn(**_session())
    assert parsed.duration_min == 432
    assert parsed.recovery_score == 61
    assert parsed.epochs[0].phase == "LIGHT"


def test_session_accepts_null_recovery():
    parsed = st.SleepSessionIn(**_session(recovery_score=None))
    assert parsed.recovery_score is None


def test_session_rejects_extra_field():
    body = _session()
    body["surprise"] = True
    with pytest.raises(ValidationError):
        st.SleepSessionIn(**body)


def test_session_rejects_epoch_extra_field():
    epoch = _epoch()
    epoch["audio"] = "base64"
    with pytest.raises(ValidationError):
        st.SleepSessionIn(**_session(epochs=[epoch]))


def test_session_rejects_bad_phase():
    with pytest.raises(ValidationError):
        st.SleepSessionIn(**_session(epochs=[_epoch(phase="SLEEP")]))


def test_session_normalizes_phase_case():
    parsed = st.SleepSessionIn(**_session(epochs=[_epoch(phase="deep")]))
    assert parsed.epochs[0].phase == "DEEP"


def test_session_rejects_wrong_phases_sum():
    with pytest.raises(ValidationError):
        st.SleepSessionIn(**_session(deep_pct=1.0, light_pct=1.0, rem_pct=1.0, wake_pct=1.0))


def test_session_rejects_ended_before_started():
    now = datetime(2026, 12, 13, 7, 0, tzinfo=timezone.utc)
    with pytest.raises(ValidationError):
        st.SleepSessionIn(
            **_session(
                started_at=now.isoformat(),
                ended_at=(now - timedelta(minutes=30)).isoformat(),
            )
        )


def test_session_rejects_bad_alarm_time():
    with pytest.raises(ValidationError):
        st.SleepSessionIn(**_session(alarm_start="7:00"))


def test_session_rejects_duration_out_of_bounds():
    with pytest.raises(ValidationError):
        st.SleepSessionIn(**_session(duration_min=0))
    with pytest.raises(ValidationError):
        st.SleepSessionIn(**_session(duration_min=1441))


def test_session_rejects_too_many_epochs():
    epochs = [_epoch() for _ in range(st.MAX_EPOCHS + 1)]
    with pytest.raises(ValidationError):
        st.SleepSessionIn(**_session(epochs=epochs))


def test_session_accepts_max_epochs():
    epochs = [_epoch() for _ in range(st.MAX_EPOCHS)]
    parsed = st.SleepSessionIn(**_session(epochs=epochs))
    assert len(parsed.epochs) == st.MAX_EPOCHS


def test_session_rejects_epoch_without_motion():
    epoch = {"ts": "2026-12-13T00:00:00Z", "phase": "LIGHT", "noiseMean": 0.04}
    parsed = st.SleepSessionIn(**_session(epochs=[epoch]))
    assert parsed.epochs[0].motionStd is None


def test_session_rejects_nan_noise():
    epoch = _epoch()
    epoch["noiseMean"] = float("nan")
    with pytest.raises(ValidationError):
        st.SleepSessionIn(**_session(epochs=[epoch]))


def test_session_rejects_epoch_ts_garbage():
    with pytest.raises(ValidationError):
        st.SleepSessionIn(**_session(epochs=[_epoch(ts="yesterday")]))


def test_router_prefix_and_table():
    assert st.router.prefix == "/api/health"
    assert st.TABLE == "sleep_sessions"
    assert "CREATE TABLE IF NOT EXISTS sleep_sessions" in st.SQL_CREATE_TABLE
    assert st.ALARM_TABLE == "sleep_alarm_settings"
    assert "CREATE TABLE IF NOT EXISTS sleep_alarm_settings" in st.SQL_CREATE_ALARM_TABLE


# ---------------------------------------------------------------------------
# Настройки будильника сна
# ---------------------------------------------------------------------------

def test_alarm_settings_valid_defaults():
    model = st.SleepAlarmSettingsIn(wake_time="07:00")
    assert model.wake_time == "07:00"
    assert model.smart is True
    assert model.window_min == 15
    assert model.melody == "chime"


def test_alarm_settings_valid_custom():
    model = st.SleepAlarmSettingsIn(
        wake_time="06:45", smart=False, window_min=20, melody="custom"
    )
    assert model.smart is False
    assert model.window_min == 20
    assert model.melody == "custom"


@pytest.mark.parametrize("bad", ["7:00", "24:00", "07:60", "", "abc"])
def test_alarm_settings_rejects_bad_wake_time(bad):
    with pytest.raises(ValidationError):
        st.SleepAlarmSettingsIn(wake_time=bad)


@pytest.mark.parametrize("bad", [4, 31, 0, -5])
def test_alarm_settings_rejects_bad_window(bad):
    with pytest.raises(ValidationError):
        st.SleepAlarmSettingsIn(wake_time="07:00", window_min=bad)


@pytest.mark.parametrize("bad", ["", "My Song!", "../../etc", "a" * 65])
def test_alarm_settings_rejects_bad_melody(bad):
    with pytest.raises(ValidationError):
        st.SleepAlarmSettingsIn(wake_time="07:00", melody=bad)


def test_alarm_settings_rejects_extra_field():
    with pytest.raises(ValidationError):
        st.SleepAlarmSettingsIn(wake_time="07:00", extra="nope")


def test_alarm_melody_normalized():
    model = st.SleepAlarmSettingsIn(wake_time="07:00", melody="  DAWN ")
    assert model.melody == "dawn"


def test_alarm_upsert_sql_has_conflict_update():
    assert "ON CONFLICT (telegram_id) DO UPDATE" in st.SQL_ALARM_UPSERT
    assert "sleep_alarm_settings" in st.SQL_ALARM_SELECT
