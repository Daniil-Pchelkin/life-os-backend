"""Тесты продуктовой аналитики. Postgres не нужен: БД подменяется заглушками."""

from __future__ import annotations

import datetime as dt
from contextlib import contextmanager

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import analytics
import security

NOW_MS = 1_700_000_000_000
NOW = dt.datetime.fromtimestamp(NOW_MS / 1000.0, tz=dt.timezone.utc)


def _event(**overrides):
    body = {"name": "app_open", "props": None, "ts": NOW_MS, "screen": None,
            "session_id": None, "platform": None, "app_version": None}
    body.update(overrides)
    return body


# ---------------------------------------------------------------------------
# Валидация событий
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("name", ["a", "app_open", "view_open", "a.b_c9", "x" * 64])
def test_valid_names(name):
    event = analytics.normalize_event({"name": name}, now_ms=NOW_MS)
    assert event["name"] == name


@pytest.mark.parametrize(
    "name",
    ["", "App_open", "1abc", "app-open", "app open", "x" * 65, "app\n", None, 123],
)
def test_invalid_names(name):
    with pytest.raises(analytics.EventError) as exc:
        analytics.normalize_event({"name": name}, now_ms=NOW_MS)
    assert "имя события" in str(exc.value)


def test_props_defaults_to_empty_object():
    event = analytics.normalize_event({"name": "app_open"}, now_ms=NOW_MS)
    assert event["props"] == "{}"


def test_props_exactly_2048_bytes_ok():
    props = {"x": "a" * (2048 - len('{"x":""}'))}
    assert len('{"x":"' + "a" * (2048 - 8) + '"}') == 2048
    event = analytics.normalize_event(
        {"name": "app_open", "props": props}, now_ms=NOW_MS
    )
    assert len(event["props"].encode("utf-8")) == 2048


def test_props_over_2048_bytes_rejected():
    props = {"x": "a" * (2048 - 8 + 1)}
    with pytest.raises(analytics.EventError) as exc:
        analytics.normalize_event({"name": "app_open", "props": props}, now_ms=NOW_MS)
    assert "2048" in str(exc.value)


@pytest.mark.parametrize("props", ["строка", [1, 2], 5, True])
def test_props_must_be_dict(props):
    with pytest.raises(analytics.EventError) as exc:
        analytics.normalize_event({"name": "app_open", "props": props}, now_ms=NOW_MS)
    assert "props" in str(exc.value)


def test_ts_within_window_is_kept():
    ts = NOW_MS - 5_000
    event = analytics.normalize_event({"name": "app_open", "ts": ts}, now_ms=NOW_MS)
    assert event["ts_ms"] == ts
    assert event["client_ts"] == dt.datetime.fromtimestamp(ts / 1000.0, tz=dt.timezone.utc)


def test_ts_outside_window_is_replaced_with_now_not_an_error():
    old = NOW_MS - 31 * 24 * 60 * 60 * 1000
    event = analytics.normalize_event({"name": "app_open", "ts": old}, now_ms=NOW_MS)
    assert event["ts_ms"] == NOW_MS
    future = NOW_MS + 40 * 24 * 60 * 60 * 1000
    event = analytics.normalize_event({"name": "app_open", "ts": future}, now_ms=NOW_MS)
    assert event["ts_ms"] == NOW_MS


def test_ts_missing_or_garbage_becomes_now():
    assert analytics.normalize_event({"name": "a"}, now_ms=NOW_MS)["ts_ms"] == NOW_MS
    assert analytics.normalize_event(
        {"name": "a", "ts": "вчера"}, now_ms=NOW_MS
    )["ts_ms"] == NOW_MS
    assert analytics.normalize_event(
        {"name": "a", "ts": True}, now_ms=NOW_MS
    )["ts_ms"] == NOW_MS
    assert analytics.normalize_event(
        {"name": "a", "ts": 1.5}, now_ms=NOW_MS
    )["ts_ms"] == NOW_MS


def test_text_fields_are_truncated():
    event = analytics.normalize_event(
        {
            "name": "app_open",
            "screen": "  " + "s" * 100 + "  ",
            "session_id": "t" * 100,
            "platform": "p" * 100,
            "app_version": "v" * 100,
        },
        now_ms=NOW_MS,
    )
    assert len(event["screen"]) == analytics.MAX_SCREEN_LEN == 48
    assert len(event["session_id"]) == analytics.MAX_SESSION_LEN == 64
    assert len(event["platform"]) == analytics.MAX_PLATFORM_LEN == 20
    assert len(event["app_version"]) == analytics.MAX_APP_VERSION_LEN == 20


def test_text_fields_empty_or_control_chars_become_none():
    event = analytics.normalize_event(
        {"name": "app_open", "screen": "   ", "session_id": "\n\t", "platform": 123},
        now_ms=NOW_MS,
    )
    assert event["screen"] is None
    assert event["session_id"] is None
    assert event["platform"] is None


def test_parse_single_event_object():
    events = analytics.parse_events_payload(
        {"name": "view_open", "screen": "home", "platform": "android",
         "app_version": "1.2.3", "ts": NOW_MS},
        now_ms=NOW_MS,
    )
    assert len(events) == 1
    assert events[0]["screen"] == "home"
    assert events[0]["platform"] == "android"
    assert events[0]["app_version"] == "1.2.3"


def test_parse_batch_with_top_level_defaults():
    payload = {
        "platform": "android",
        "app_version": "2.0.0",
        "events": [
            {"name": "app_open"},
            {"name": "view_open", "platform": "ios", "app_version": "2.0.1"},
        ],
    }
    events = analytics.parse_events_payload(payload, now_ms=NOW_MS)
    assert [e["platform"] for e in events] == ["android", "ios"]
    assert [e["app_version"] for e in events] == ["2.0.0", "2.0.1"]


def test_parse_empty_list_rejected():
    with pytest.raises(analytics.EventError):
        analytics.parse_events_payload({"events": []}, now_ms=NOW_MS)
    # это не «слишком много» — код 400, а не 413
    with pytest.raises(analytics.EventError) as exc:
        analytics.parse_events_payload({"events": []}, now_ms=NOW_MS)
    assert not isinstance(exc.value, analytics.EventLimitError)


def test_parse_fifty_events_accepted():
    events = analytics.parse_events_payload(
        {"events": [{"name": "app_open"} for _ in range(50)]}, now_ms=NOW_MS
    )
    assert len(events) == 50


def test_parse_more_than_fifty_events_rejected():
    with pytest.raises(analytics.EventLimitError):
        analytics.parse_events_payload(
            {"events": [{"name": "app_open"} for _ in range(51)]}, now_ms=NOW_MS
        )


def test_parse_events_must_be_list():
    with pytest.raises(analytics.EventError):
        analytics.parse_events_payload({"events": {"name": "a"}}, now_ms=NOW_MS)


def test_parse_non_object_payload_rejected():
    for payload in ("строка", 42, None, True):
        with pytest.raises(analytics.EventError):
            analytics.parse_events_payload(payload, now_ms=NOW_MS)


# ---------------------------------------------------------------------------
# HTTP: POST /api/analytics/events
# ---------------------------------------------------------------------------


class _Cursor:
    def __init__(self, sink):
        self.sink = sink

    def execute(self, sql, params=None):
        self.sink.append((sql, params))

    def fetchone(self):
        return None

    def fetchall(self):
        return []

    def close(self):
        pass


class _Conn:
    def __init__(self, sink):
        self.sink = sink
        self.commits = 0

    def cursor(self, *args, **kwargs):
        return _Cursor(self.sink)

    def commit(self):
        self.commits += 1

    def rollback(self):
        pass

    def close(self):
        pass


@pytest.fixture()
def post_api(monkeypatch):
    """TestClient с подменённой идентичностью, БД и лимитерами."""
    sink = []
    conn = _Conn(sink)

    @contextmanager
    def fake_conn():
        yield conn

    @contextmanager
    def fake_cursor(c):
        yield _Cursor(sink)

    async def fake_identity(request):
        return (777001, "tester")

    monkeypatch.setattr(analytics, "require_identity", fake_identity)
    monkeypatch.setattr(analytics, "_ensure_once", lambda: None)
    monkeypatch.setattr(analytics, "_connection", fake_conn)
    monkeypatch.setattr(analytics, "_cursor", fake_cursor)
    monkeypatch.setattr(
        analytics, "_EVENTS_REQ_LIMITER",
        security.RateLimiter(capacity=30, refill_per_sec=1.0),
    )
    monkeypatch.setattr(
        analytics, "_EVENTS_COUNT_LIMITER",
        security.RateLimiter(capacity=300, refill_per_sec=5.0),
    )

    app = FastAPI()
    app.include_router(analytics.router)
    return TestClient(app), sink


def test_post_events_writes_batch(post_api):
    client, sink = post_api
    resp = client.post(
        "/api/analytics/events",
        json={
            "events": [
                {"name": "app_open", "ts": NOW_MS, "screen": "home"},
                {"name": "view_open", "screen": "home", "session_id": "s1",
                 "platform": "android", "app_version": "1.2.3", "ts": NOW_MS},
            ]
        },
    )
    assert resp.status_code == 200
    assert resp.json() == {"ok": True, "accepted": 2}
    assert len(sink) == 1
    sql, params = sink[0]
    assert sql.startswith("INSERT INTO analytics_events")
    assert len(params) == 2 * 8
    first = params[:8]
    assert first[0] == 777001
    assert first[1] == "app_open"
    assert first[2] == "{}"
    assert first[3] == "home"
    assert first[4] is None
    second = params[8:]
    assert second[0] == 777001
    assert second[1] == "view_open"
    assert second[4] == "s1"
    assert second[5] == "android"
    assert second[6] == "1.2.3"


def test_post_events_accepts_single_object(post_api):
    client, sink = post_api
    resp = client.post(
        "/api/analytics/events",
        json={"name": "app_open", "ts": NOW_MS, "platform": "android"},
    )
    assert resp.status_code == 200
    assert resp.json() == {"ok": True, "accepted": 1}
    sql, params = sink[0]
    assert sql.startswith("INSERT INTO analytics_events")
    assert params[5] == "android"


def test_post_events_bad_name_is_400(post_api):
    client, sink = post_api
    resp = client.post("/api/analytics/events", json={"events": [{"name": "Bad Name"}]})
    assert resp.status_code == 400
    assert "имя события" in resp.json()["detail"]
    assert sink == []


def test_post_events_bad_props_is_400(post_api):
    client, sink = post_api
    resp = client.post(
        "/api/analytics/events",
        json={"events": [{"name": "app_open", "props": {"x": "a" * 3000}}]},
    )
    assert resp.status_code == 400
    assert "2048" in resp.json()["detail"]
    assert sink == []


def test_post_events_empty_batch_is_400(post_api):
    client, _ = post_api
    resp = client.post("/api/analytics/events", json={"events": []})
    assert resp.status_code == 400


def test_post_events_too_many_is_413(post_api):
    client, _ = post_api
    resp = client.post(
        "/api/analytics/events",
        json={"events": [{"name": "app_open"} for _ in range(51)]},
    )
    assert resp.status_code == 413


def test_post_events_rate_limited_429(post_api, monkeypatch):
    client, _ = post_api
    monkeypatch.setattr(
        analytics, "_EVENTS_REQ_LIMITER",
        security.RateLimiter(capacity=1, refill_per_sec=0.0),
    )
    first = client.post("/api/analytics/events", json={"name": "app_open"})
    assert first.status_code == 200
    second = client.post("/api/analytics/events", json={"name": "app_open"})
    assert second.status_code == 429
    assert second.json()["detail"] == "Too many requests"


def test_post_events_event_budget_429(post_api, monkeypatch):
    client, _ = post_api
    monkeypatch.setattr(
        analytics, "_EVENTS_COUNT_LIMITER",
        security.RateLimiter(capacity=1, refill_per_sec=0.0),
    )
    resp = client.post(
        "/api/analytics/events",
        json={"events": [{"name": "app_open"}, {"name": "view_open"}]},
    )
    assert resp.status_code == 429


def test_post_events_storage_failure_is_503(post_api, monkeypatch):
    client, _ = post_api

    @contextmanager
    def broken_conn():
        raise RuntimeError("db down")
        yield  # pragma: no cover

    monkeypatch.setattr(analytics, "_connection", broken_conn)
    resp = client.post("/api/analytics/events", json={"name": "app_open"})
    assert resp.status_code == 503
    assert resp.json()["detail"] == "Analytics storage is unavailable"


# ---------------------------------------------------------------------------
# Сводка: чистые функции
# ---------------------------------------------------------------------------


def _summary_data():
    return {
        "total_users": 120,
        "new_users": 14,
        "paid_users": 9,
        "activity": {"active_users": 33, "events": 512, "sessions": 88},
        "daily": [
            {"day": dt.date(2026, 12, 14), "events": 100, "users": 10},
            {"day": dt.date(2026, 12, 15), "events": 200, "users": 20},
        ],
        "events": [
            {"name": "app_open", "count": 50},
            {"name": "view_open", "count": 40},
        ],
        "views": [
            {"screen": "home", "count": 30},
            {"screen": "progress", "count": 12},
        ],
        "funnel": [
            {"name": "app_open", "count": 10},
            {"name": "payment_paid", "count": 3},
        ],
        "user_days": [
            (1, dt.date(2026, 12, 13)),
            (1, dt.date(2026, 12, 14)),
            (1, dt.date(2026, 12, 20)),
            (2, dt.date(2026, 12, 13)),
            (2, dt.date(2026, 12, 20)),
            (3, dt.date(2026, 12, 15)),
            (3, dt.date(2026, 12, 16)),
            (4, dt.date(2026, 12, 13)),
            # первый вход до периода — не в когорте
            (5, dt.date(2026, 12, 1)),
            (5, dt.date(2026, 12, 20)),
            # первый вход после периода — не в когорте
            (6, dt.date(2026, 12, 16)),
            (6, dt.date(2026, 12, 17)),
        ],
        "platforms": [
            {"platform": "android", "count": 70},
            {"platform": "ios", "count": 12},
        ],
        "versions": [{"version": "1.4.0", "count": 58}],
    }


def test_build_summary_exact_shape_and_values():
    now = dt.datetime(2026, 12, 15, 12, 0, tzinfo=dt.timezone.utc)
    summary = analytics.build_summary(3, now, _summary_data())

    assert summary["days"] == 3
    assert summary["generated_at"] == "2026-12-15T12:00:00Z"
    assert summary["totals"] == {
        "users": 120,
        "new_users": 14,
        "active_users": 33,
        "events": 512,
        "sessions": 88,
        "paid_users": 9,
    }
    # все дни периода подряд, пустой день — нули
    assert summary["daily"] == [
        {"date": "2026-12-13", "users": 0, "events": 0},
        {"date": "2026-12-14", "users": 10, "events": 100},
        {"date": "2026-12-15", "users": 20, "events": 200},
    ]
    assert summary["events"] == [
        {"name": "app_open", "count": 50},
        {"name": "view_open", "count": 40},
    ]
    assert summary["views"] == [
        {"screen": "home", "count": 30},
        {"screen": "progress", "count": 12},
    ]
    # все шесть шагов воронки, отсутствующие = 0
    assert summary["funnel"] == {
        "app_open": 10,
        "onboarding_start": 0,
        "onboarding_done": 0,
        "paywall_shown": 0,
        "checkout_open": 0,
        "payment_paid": 3,
    }
    # когорта: 1,2,3,4 (у 5 и 6 первый вход вне периода).
    # D1: 1 (13->14) и 3 (15->16) = 2/4 = 50%.
    # D7: 1 и 2 (20-е >= first+7) = 2/4 = 50%.
    assert summary["retention"] == {"d1": 50.0, "d7": 50.0}
    assert summary["platforms"] == [
        {"platform": "android", "count": 70},
        {"platform": "ios", "count": 12},
    ]
    assert summary["versions"] == [{"version": "1.4.0", "count": 58}]


def test_build_summary_empty_data_gives_zeros():
    now = dt.datetime(2026, 12, 15, 12, 0, tzinfo=dt.timezone.utc)
    summary = analytics.build_summary(2, now, {})
    assert summary["totals"] == {
        "users": 0, "new_users": 0, "active_users": 0,
        "events": 0, "sessions": 0, "paid_users": 0,
    }
    assert summary["daily"] == [
        {"date": "2026-12-14", "users": 0, "events": 0},
        {"date": "2026-12-15", "users": 0, "events": 0},
    ]
    assert summary["events"] == []
    assert summary["views"] == []
    assert summary["platforms"] == []
    assert summary["versions"] == []
    assert summary["retention"] == {"d1": 0, "d7": 0}
    assert set(summary["funnel"]) == set(analytics.FUNNEL_STEPS)
    assert all(v == 0 for v in summary["funnel"].values())


def test_build_summary_handles_tuple_rows():
    now = dt.datetime(2026, 12, 15, 12, 0, tzinfo=dt.timezone.utc)
    data = {
        "total_users": 1,
        "new_users": 1,
        "paid_users": 0,
        "activity": {"active_users": 1, "events": 2, "sessions": 1},
        "daily": [(dt.date(2026, 12, 15), 2, 1)],
        "events": [("app_open", 2)],
        "views": [("home", 2)],
        "funnel": [("app_open", 1)],
        "user_days": [(1, dt.date(2026, 12, 15))],
        "platforms": [("android", 2)],
        "versions": [("1.0.0", 2)],
    }
    summary = analytics.build_summary(1, now, data)
    assert summary["daily"] == [{"date": "2026-12-15", "users": 1, "events": 2}]
    assert summary["events"] == [{"name": "app_open", "count": 2}]
    assert summary["platforms"] == [{"platform": "android", "count": 2}]
    assert summary["versions"] == [{"version": "1.0.0", "count": 2}]


def test_compute_retention_empty_cohort_is_zero():
    start = dt.date(2026, 12, 13)
    end = dt.date(2026, 12, 15)
    assert analytics.compute_retention([], start, end) == {"d1": 0, "d7": 0}
    # все первые события до периода — когорта пустая
    rows = [(1, dt.date(2026, 12, 1)), (1, dt.date(2026, 12, 14))]
    assert analytics.compute_retention(rows, start, end) == {"d1": 0, "d7": 0}


def test_compute_retention_d1_and_d7():
    start = dt.date(2026, 12, 13)
    end = dt.date(2026, 12, 15)
    rows = [
        (1, dt.date(2026, 12, 13)),  # первый вход 13-го
        (1, dt.date(2026, 12, 14)),  # вернулся на следующий день
        (1, dt.date(2026, 12, 20)),  # и через 7 дней
        (2, dt.date(2026, 12, 13)),  # только один день
    ]
    assert analytics.compute_retention(rows, start, end) == {"d1": 50.0, "d7": 50.0}


# ---------------------------------------------------------------------------
# HTTP: GET /api/analytics/summary
# ---------------------------------------------------------------------------


@pytest.fixture()
def summary_api(monkeypatch):
    async def fake_moderator(request):
        return (1243113299, "owner")

    monkeypatch.setattr(analytics, "require_moderator", fake_moderator)
    monkeypatch.setattr(
        analytics,
        "get_summary",
        lambda days: {"days": days, "generated_at": "x", "totals": {},
                      "daily": [], "events": [], "views": [], "funnel": {},
                      "retention": {"d1": 0, "d7": 0}, "platforms": [],
                      "versions": []},
    )
    app = FastAPI()
    app.include_router(analytics.router)
    return TestClient(app)


def test_summary_default_days_is_7(summary_api):
    resp = summary_api.get("/api/analytics/summary")
    assert resp.status_code == 200
    assert resp.json()["days"] == 7


def test_summary_days_param_passed(summary_api):
    resp = summary_api.get("/api/analytics/summary?days=30")
    assert resp.status_code == 200
    assert resp.json()["days"] == 30


@pytest.mark.parametrize("days", [0, 91, -1])
def test_summary_days_out_of_range_422(summary_api, days):
    resp = summary_api.get(f"/api/analytics/summary?days={days}")
    assert resp.status_code == 422


def test_summary_requires_moderator(monkeypatch):
    async def forbidden(request):
        raise HTTPException(status_code=403, detail="Forbidden")

    monkeypatch.setattr(analytics, "require_moderator", forbidden)
    app = FastAPI()
    app.include_router(analytics.router)
    resp = TestClient(app).get("/api/analytics/summary")
    assert resp.status_code == 403


def test_summary_storage_failure_is_503(summary_api, monkeypatch):
    def broken(days):
        raise RuntimeError("db down")

    monkeypatch.setattr(analytics, "get_summary", broken)
    resp = summary_api.get("/api/analytics/summary")
    assert resp.status_code == 503


# ---------------------------------------------------------------------------
# Текст для бота
# ---------------------------------------------------------------------------


def _summary_for_text():
    now = dt.datetime(2026, 12, 15, 12, 0, tzinfo=dt.timezone.utc)
    return analytics.build_summary(3, now, _summary_data())


def test_format_summary_text_contains_required_lines():
    text = analytics.format_summary_text(_summary_for_text())
    assert "Пользователи: всего 120, новых за 3 дн: 14, активных: 33" in text
    assert "События: 512, сессий: 88" in text
    assert "Топ экранов:" in text
    assert "home — 30" in text
    assert "progress — 12" in text
    assert (
        "app_open 10 → onboarding_done 0 (0%) → paywall_shown 0 → "
        "checkout_open 0 → payment_paid 3"
    ) in text
    assert "Retention: D1 50%, D7 50%" in text
    assert "android — 70" in text
    assert "1.4.0 — 58" in text
    assert len(text) <= analytics.MAX_SUMMARY_TEXT


def test_format_summary_text_escapes_dynamic_strings():
    summary = _summary_for_text()
    summary["views"] = [{"screen": "<script>alert(1)</script>", "count": 1}]
    summary["platforms"] = [{"platform": "<b>web</b>", "count": 2}]
    summary["versions"] = [{"version": "1.0&2", "count": 3}]
    text = analytics.format_summary_text(summary)
    assert "<script>" not in text
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in text
    assert "&lt;b&gt;web&lt;/b&gt;" in text
    assert "1.0&amp;2" in text


def test_format_summary_text_respects_length_limit():
    summary = _summary_for_text()
    summary["views"] = [{"screen": "s" * 48, "count": 1} for _ in range(10)]
    summary["platforms"] = [{"platform": "p" * 20, "count": 1} for _ in range(20)]
    summary["versions"] = [{"version": "v" * 20, "count": 1} for _ in range(20)]
    summary["events"] = [{"name": "e" * 64, "count": 1} for _ in range(15)]
    text = analytics.format_summary_text(summary)
    assert len(text) <= analytics.MAX_SUMMARY_TEXT


def test_summary_text_uses_get_summary_and_validates_days(monkeypatch):
    expected = _summary_for_text()
    calls = []

    def fake_get_summary(days):
        calls.append(days)
        return expected

    monkeypatch.setattr(analytics, "get_summary", fake_get_summary)
    assert analytics.summary_text(3) == analytics.format_summary_text(expected)
    assert calls == [3]
    assert analytics.summary_text() == analytics.format_summary_text(expected)
    assert calls[-1] == analytics.DEFAULT_DAYS

    for bad in (0, 91, -5, "abc", None):
        with pytest.raises(ValueError):
            analytics.summary_text(bad)


# ---------------------------------------------------------------------------
# record_event и DDL
# ---------------------------------------------------------------------------


def test_record_event_with_connection_commits(monkeypatch):
    sink = []
    conn = _Conn(sink)
    monkeypatch.setattr(analytics, "_ensure_once", lambda: None)

    analytics.record_event(
        conn, 42, "payment_paid", {"plan": "m1", "amount_kop": 24900}
    )

    assert conn.commits == 1
    assert len(sink) == 1
    sql, params = sink[0]
    assert sql.startswith("INSERT INTO analytics_events")
    assert params[0] == 42
    assert params[1] == "payment_paid"
    assert params[2] == '{"plan":"m1","amount_kop":24900}'
    assert params[3:7] == (None, None, None, None)
    assert isinstance(params[7], dt.datetime)


def test_record_event_with_cursor_does_not_commit(monkeypatch):
    sink = []
    cur = _Cursor(sink)
    monkeypatch.setattr(analytics, "_ensure_once", lambda: None)

    analytics.record_event(cur, 42, "payment_paid", {"plan": "m1", "amount_kop": 1})

    assert len(sink) == 1
    assert sink[0][0].startswith("INSERT INTO analytics_events")


def test_record_event_validates_name_and_props(monkeypatch):
    conn = _Conn([])
    monkeypatch.setattr(analytics, "_ensure_once", lambda: None)
    with pytest.raises(analytics.EventError):
        analytics.record_event(conn, 42, "Bad Name")
    with pytest.raises(analytics.EventError):
        analytics.record_event(conn, 42, "payment_paid", {"x": "a" * 3000})


def test_ensure_table_safe_creates_table_and_indexes(monkeypatch):
    transactions = []

    @contextmanager
    def conn_cm():
        tx = []
        transactions.append(tx)
        yield tx

    @contextmanager
    def cur_cm(conn):
        class Cur:
            def execute(self, sql, params=None):
                conn.append(sql)

        yield Cur()

    monkeypatch.setattr(analytics, "_connection", conn_cm)
    monkeypatch.setattr(analytics, "_cursor", cur_cm)
    monkeypatch.setattr(analytics, "_table_ready", False)

    assert analytics.ensure_table_safe() is True
    assert analytics._table_ready is True
    flat = [sql for tx in transactions for sql in tx]
    assert len(flat) == 4  # таблица + три индекса
    assert any("CREATE TABLE IF NOT EXISTS analytics_events" in s for s in flat)
    assert sum("CREATE INDEX IF NOT EXISTS" in s for s in flat) == 3
    # Neon: не больше двух запросов в одной транзакции
    assert all(len(tx) <= 2 for tx in transactions)


def test_ensure_table_safe_failure_is_swallowed(monkeypatch):
    @contextmanager
    def broken_conn():
        raise RuntimeError("db down")
        yield  # pragma: no cover

    monkeypatch.setattr(analytics, "_connection", broken_conn)
    monkeypatch.setattr(analytics, "_table_ready", False)

    assert analytics.ensure_table_safe() is False
    assert analytics._table_ready is False
