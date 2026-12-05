"""Серверный расчёт отчётов за день / месяц / год.

Зачем модуль, если то же самое считает клиент (js/reports.js)?
Чтобы сервер и клиент считали одинаково: этот модуль повторяет формулы
клиента, но на Python. Его используют:
  * POST /reports/summary в main.py — сводка на сервере;
  * check_reports_core.py — проверки чисел на синтетических данных;
  * future: утренний отчёт в боте может брать готовые цифры.

Функции чистые: ни БД, ни сети, ни файлов. Состояние — обычный dict из
клиента (то же, что уходит в PUT /state).

Модуль назван reports_core, а не reports.py, специально: клиентский файл
фронта тоже называется reports.js, а в окружении сервера имя «reports»
может оказаться занято чужим пакетом. Имя с суффиксом _core не пересекается
ни с чем.
"""

from __future__ import annotations

import calendar
import re
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

PERIODS = ("day", "month", "year")
PERIOD_RU = {"day": "день", "month": "месяц", "year": "год"}

_ISO_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})")
_DOT_RE = re.compile(r"^(\d{2})\.(\d{2})\.(\d{4})")
_TS_MIN = 946_684_800      # 2000-01-01
_TS_MAX = 4_102_444_800    # 2100-01-01


# ---------------------------------------------------------------------------
# базовые хелперы
# ---------------------------------------------------------------------------

def arr(value: Any) -> List[Any]:
    return value if isinstance(value, list) else []


def obj(value: Any) -> Dict[str, Any]:
    return value if isinstance(value, dict) else {}


def text(value: Any) -> str:
    return value if isinstance(value, str) else ""


def num(value: Any, lo: float = -10 ** 15, hi: float = 10 ** 15) -> Optional[float]:
    """Безопасное число. bool и мусор — None."""
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        n = float(value)
    elif isinstance(value, str) and value.strip():
        try:
            n = float(value.strip().replace(",", "."))
        except ValueError:
            return None
    else:
        return None
    if n != n:               # NaN
        return None
    return max(lo, min(hi, n))


def clamp_int(value: Any, lo: int, hi: int) -> Optional[int]:
    n = num(value)
    if n is None:
        return None
    return max(lo, min(hi, int(round(n))))


def to_date(value: Any) -> Optional[date]:
    """Разобрать дату из чего угодно: ISO, ДД.ММ.ГГГГ, datetime, timestamp."""
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        n = float(value)
        if n != n:
            return None
        if n > 1e12:          # миллисекунды
            n = n / 1000.0
        if not (_TS_MIN <= n <= _TS_MAX):
            return None
        try:
            return datetime.utcfromtimestamp(n).date()
        except (OverflowError, OSError, ValueError):
            return None
    if not isinstance(value, str):
        return None
    s = value.strip()
    m = _ISO_RE.match(s)
    if m:
        try:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None
    m = _DOT_RE.match(s)
    if m:
        try:
            return date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
        except ValueError:
            return None
    return None


def iso(d: date) -> str:
    return "%04d-%02d-%02d" % (d.year, d.month, d.day)


def parse_iso(value: Any) -> Optional[date]:
    d = to_date(value)
    return d


def pct_change(now: Optional[float], prev: Optional[float]) -> Optional[float]:
    """Изменение в процентах. None — сравнить не с чем или делить нельзя."""
    if now is None or prev is None:
        return None
    if prev == 0:
        return None
    return (now - prev) / abs(prev) * 100.0


def normalize_state(state: Any) -> Dict[str, Any]:
    """Привести состояние к {'state': {...}} и убедиться, что это словарь."""
    st = obj(state)
    if not st:
        return {"state": {}}
    return {"state": st}


# ---------------------------------------------------------------------------
# границы периодов
# ---------------------------------------------------------------------------

def bounds(period: str = "month", now: Any = None) -> Dict[str, Any]:
    """Границы периода: from..to включительно, плюс номер месяца/год."""
    p = period if period in PERIODS else "month"
    d = to_date(now) or date.today()
    if p == "day":
        start = d
        end = d
    elif p == "year":
        start = date(d.year, 1, 1)
        end = date(d.year, 12, 31)
    else:
        start = date(d.year, d.month, 1)
        end = date(d.year, d.month, calendar.monthrange(d.year, d.month)[1])
    days = (end - start).days + 1
    return {
        "period": p,
        "label": period_label(p, start),
        "from": iso(start),
        "to": iso(end),
        "fromDate": start,
        "toDate": end,
        "days": days,
        "year": start.year,
        "month": start.month,
    }


def prev_bounds(b: Dict[str, Any]) -> Dict[str, Any]:
    """Границы предыдущего такого же периода."""
    start = b["fromDate"]
    if b["period"] == "day":
        ps = start - timedelta(days=1)
        pe = ps
    elif b["period"] == "year":
        ps = date(start.year - 1, 1, 1)
        pe = date(start.year - 1, 12, 31)
    else:
        py, pm = (start.year, start.month - 1) if start.month > 1 else (start.year - 1, 12)
        ps = date(py, pm, 1)
        pe = date(py, pm, calendar.monthrange(py, pm)[1])
    return {
        "period": b["period"],
        "label": period_label(b["period"], ps),
        "from": iso(ps),
        "to": iso(pe),
        "fromDate": ps,
        "toDate": pe,
        "days": (pe - ps).days + 1,
        "year": ps.year,
        "month": ps.month,
    }


MONTH_NOM = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
             "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"]


def period_label(period: str, d: date) -> str:
    if period == "day":
        return "%02d.%02d.%04d" % (d.day, d.month, d.year)
    if period == "year":
        return str(d.year)
    return "%s %d" % (MONTH_NOM[d.month - 1], d.year)


def in_range(d: Optional[date], b: Dict[str, Any]) -> bool:
    return d is not None and b["fromDate"] <= d <= b["toDate"]


# ---------------------------------------------------------------------------
# чтение источников состояния
# ---------------------------------------------------------------------------

def mood_map(st: Dict[str, Any]) -> Dict[date, int]:
    out: Dict[date, int] = {}
    for raw in arr(st.get("moodLog")):
        e = obj(raw)
        d = to_date(e.get("date"))
        s = clamp_int(e.get("score"), 1, 10)
        if d and s is not None:
            out[d] = s
    return out


def sleep_map(st: Dict[str, Any]) -> Dict[date, float]:
    out: Dict[date, float] = {}
    assistant = obj(obj(st.get("modules")).get("assistant"))
    days = obj(assistant.get("days"))
    for raw in arr(st.get("sleepLog")):
        e = obj(raw)
        d = to_date(e.get("date"))
        h = num(e.get("hours"), 0.5, 24.0)
        if d and h:
            out[d] = h
    for key, val in days.items():
        d = to_date(key)
        h = num(obj(val).get("hours") if isinstance(val, dict) else val, 0.5, 24.0)
        if d and h and d not in out:
            out[d] = h
    return out


def habits_map(st: Dict[str, Any]) -> Dict[str, str]:
    out: Dict[str, str] = {}
    for raw in arr(st.get("habits")):
        h = obj(raw)
        hid = text(h.get("id"))[:64]
        if hid:
            out[hid] = text(h.get("name"))[:60] or hid
    return out


def habit_days(st: Dict[str, Any]) -> Dict[date, set]:
    out: Dict[date, set] = {}
    for raw in arr(st.get("habitLog")):
        e = obj(raw)
        d = to_date(e.get("date"))
        hid = text(e.get("habitId"))[:64]
        c = num(e.get("count"), 0, 1000)
        if d and hid and c:
            out.setdefault(d, set()).add(hid)
    return out


def money_map(st: Dict[str, Any]) -> Dict[date, Dict[str, float]]:
    """День → {'expense': сумма, 'income': сумма, 'byCat': {cat: сумма}}."""
    out: Dict[date, Dict[str, Any]] = {}
    for raw in arr(obj(obj(st.get("modules")).get("finance")).get("ops")):
        e = obj(raw)
        d = to_date(e.get("date"))
        amount = num(e.get("amount"), 0, 10 ** 12)
        if not d or not amount:
            continue
        kind = "income" if text(e.get("kind")) == "income" else "expense"
        cat = text(e.get("cat"))[:32] or "other"
        slot = out.setdefault(d, {"expense": 0.0, "income": 0.0, "byCat": {}})
        slot[kind] += amount
        if kind == "expense":
            slot["byCat"][cat] = slot["byCat"].get(cat, 0.0) + amount
    return out


def kcal_map(st: Dict[str, Any]) -> Dict[date, float]:
    calories = obj(obj(st.get("modules")).get("calories"))
    out: Dict[date, float] = {}
    for raw in arr(calories.get("log")):
        e = obj(raw)
        d = to_date(e.get("d")) or to_date(e.get("date"))
        k = num(e.get("kc"), 0, 20000)
        if d and k:
            out[d] = out.get(d, 0.0) + k
    return out


def water_map(st: Dict[str, Any]) -> Dict[date, float]:
    calories = obj(obj(st.get("modules")).get("calories"))
    out: Dict[date, float] = {}
    for raw in arr(calories.get("water")):
        e = obj(raw)
        d = to_date(e.get("d")) or to_date(e.get("date"))
        m = num(e.get("ml"), 0, 50000)
        if d and m:
            out[d] = out.get(d, 0.0) + m
    return out


def symptom_days(st: Dict[str, Any]) -> Dict[date, int]:
    """День → сумма баллов по симптомам (плохое самочувствие — больше)."""
    out: Dict[date, int] = {}
    for raw in arr(obj(obj(st.get("modules")).get("health2")).get("symptoms")):
        e = obj(raw)
        d = to_date(e.get("date"))
        if not d:
            continue
        lvl = 0
        for it in arr(e.get("items")):
            lv = clamp_int(obj(it).get("level"), 1, 5)
            if lv is not None:
                lvl += lv
        out[d] = out.get(d, 0) + lvl
    return out


def xp_total(st: Dict[str, Any]) -> float:
    stats = obj(st.get("stats"))
    total = 0.0
    for key in ("mind", "body", "inner_state", "career", "connections"):
        xp = num(obj(stats.get(key)).get("xp"), 0, 10 ** 9)
        if xp:
            total += xp
    return total


def level_of(xp: float) -> int:
    return int(xp // 100) + 1


# ---------------------------------------------------------------------------
# сводка одного периода
# ---------------------------------------------------------------------------

def _avg(values: List[float]) -> Optional[float]:
    return (sum(values) / float(len(values))) if values else None


def summarize(state: Any, b: Dict[str, Any]) -> Dict[str, Any]:
    """Показатели за границы b. Только реальные данные; пусто — None."""
    st = normalize_state(state)["state"]
    moods = mood_map(st)
    sleeps = sleep_map(st)
    hmap = habits_map(st)
    hdays = habit_days(st)
    money = money_map(st)
    kcals = kcal_map(st)
    waters = water_map(st)
    syms = symptom_days(st)

    mood_vals = [moods[d] for d in moods if in_range(d, b)]
    sleep_vals = [sleeps[d] for d in sleeps if in_range(d, b)]
    hday_list = [d for d in hdays if in_range(d, b)]
    money_list = [d for d in money if in_range(d, b)]
    kcal_vals = [kcals[d] for d in kcals if in_range(d, b)]
    water_vals = [waters[d] for d in waters if in_range(d, b)]
    sym_list = [(d, syms[d]) for d in syms if in_range(d, b)]

    expense = sum(money[d]["expense"] for d in money_list)
    income = sum(money[d]["income"] for d in money_list)
    by_cat: Dict[str, float] = {}
    for d in money_list:
        for cat, amt in money[d]["byCat"].items():
            by_cat[cat] = by_cat.get(cat, 0.0) + amt

    active = set()
    for d in moods:
        if in_range(d, b):
            active.add(d)
    for d in hday_list:
        active.add(d)
    for d in kcals:
        if in_range(d, b):
            active.add(d)
    for d in money_list:
        active.add(d)
    for d, _ in sym_list:
        active.add(d)

    best_day = None
    best_score = None
    for d in sorted(moods):
        if not in_range(d, b):
            continue
        score = moods[d]
        if best_score is None or score > best_score:
            best_score = score
            best_day = d

    return {
        "period": b["period"],
        "label": b["label"],
        "from": b["from"],
        "to": b["to"],
        "days": b["days"],
        "mood": {
            "avg": _avg([float(v) for v in mood_vals]),
            "count": len(mood_vals),
            "best": ({"date": iso(best_day), "score": best_score} if best_day else None),
        },
        "sleep": {
            "avg": _avg(sleep_vals),
            "count": len(sleep_vals),
            "min": min(sleep_vals) if sleep_vals else None,
        },
        "habits": {
            "days": len(hday_list),
            "total": len(hmap),
            "avgPerDay": (len(hday_list) / float(b["days"])) if b["days"] else None,
            "top": _top_habit(hday_list, hdays, hmap),
        },
        "kcal": {"avg": _avg(kcal_vals), "count": len(kcal_vals)},
        "water": {"avgMl": _avg(water_vals), "count": len(water_vals)},
        "money": {
            "expense": expense if money_list else None,
            "income": income if money_list else None,
            "byCat": sorted(
                [{"cat": c, "amount": a, "share": (a / expense * 100.0) if expense else 0.0}
                 for c, a in by_cat.items()],
                key=lambda r: -r["amount"]),
            "opsDays": len(money_list),
        },
        "symptoms": {"days": len(sym_list), "level": sum(l for _, l in sym_list)},
        "xp": {"total": xp_total(st), "level": level_of(xp_total(st)),
               "courses": len([c for c in arr(st.get("completedCourses")) if text(c)])},
        "activeDays": len(active),
    }


def _top_habit(days: List[date], hdays: Dict[date, set], hmap: Dict[str, str]) -> Optional[Dict[str, Any]]:
    counts: Dict[str, int] = {}
    for d in days:
        for hid in hdays[d]:
            counts[hid] = counts.get(hid, 0) + 1
    if not counts:
        return None
    hid, n = max(counts.items(), key=lambda kv: (kv[1], kv[0]))
    return {"id": hid, "name": hmap.get(hid, hid), "days": n}


def compare(cur: Dict[str, Any], prev: Dict[str, Any]) -> Dict[str, Any]:
    """Изменения в процентах к прошлому периоду."""
    return {
        "mood": pct_change(cur["mood"]["avg"], prev["mood"]["avg"]),
        "sleep": pct_change(cur["sleep"]["avg"], prev["sleep"]["avg"]),
        "habits": pct_change(float(cur["habits"]["days"]), float(prev["habits"]["days"])),
        "expense": pct_change(cur["money"]["expense"], prev["money"]["expense"]),
        "kcal": pct_change(cur["kcal"]["avg"], prev["kcal"]["avg"]),
        "water": pct_change(cur["water"]["avgMl"], prev["water"]["avgMl"]),
        "symptoms": pct_change(float(cur["symptoms"]["level"]), float(prev["symptoms"]["level"])),
    }


def has_data(s: Dict[str, Any]) -> bool:
    return bool(
        s["mood"]["count"] or s["sleep"]["count"] or s["habits"]["days"]
        or s["money"]["opsDays"] or s["kcal"]["count"] or s["water"]["count"]
        or s["symptoms"]["days"]
    )


def build_report(state: Any, period: str = "month", now: Any = None) -> Dict[str, Any]:
    """Полный отчёт: текущий период, прошлый, изменения, сводка."""
    p = period if period in PERIODS else "month"
    b = bounds(p, now)
    pb = prev_bounds(b)
    cur = summarize(state, b)
    prev = summarize(state, pb)
    changes = compare(cur, prev)
    report = {
        "period": p,
        "label": cur["label"],
        "bounds": {k: v for k, v in b.items() if not k.endswith("Date")},
        "prevBounds": {k: v for k, v in pb.items() if not k.endswith("Date")},
        "cur": cur,
        "prev": prev,
        "changes": changes,
        "hasData": has_data(cur),
    }
    report["summary"] = summary_lines(report)
    return report


def summary_lines(report: Dict[str, Any]) -> List[str]:
    """3–5 строк обычным языком. Честно про отсутствие данных."""
    cur = report["cur"]
    prev = report["prev"]
    ch = report["changes"]
    lines: List[str] = []

    if not report["hasData"]:
        return ["Нет данных за период: %s." % report["label"],
                "Отметьте настроение, привычки или траты — отчёт появится сам."]

    mood = cur["mood"]
    if mood["count"]:
        line = "Настроение: %.1f из 10 (%d дн.)" % (mood["avg"], mood["count"])
        if ch["mood"] is not None:
            line += ", к прошлому %s" % ("выше на %.0f%%" % ch["mood"] if ch["mood"] >= 0
                                         else "ниже на %.0f%%" % abs(ch["mood"]))
        lines.append(line + ".")
    else:
        lines.append("Настроение за период не отмечено.")

    if cur["habits"]["days"]:
        line = "Привычки: %d дн. с отметками" % cur["habits"]["days"]
        if cur["habits"]["top"]:
            line += ", чаще всего — %s (%d дн.)" % (cur["habits"]["top"]["name"],
                                                 cur["habits"]["top"]["days"])
        lines.append(line + ".")
    else:
        lines.append("Привычки за период не отмечены.")

    if cur["money"]["expense"] is not None:
        line = "Траты: %.0f ₽" % cur["money"]["expense"]
        if cur["money"]["byCat"]:
            line += ", больше всего на %s" % cur["money"]["byCat"][0]["cat"]
        if ch["expense"] is not None:
            line += " (к прошлому %s)" % ("+%.0f%%" % ch["expense"] if ch["expense"] >= 0
                                          else "%.0f%%" % ch["expense"])
        lines.append(line + ".")
    else:
        lines.append("Траты за период не записаны.")

    if cur["sleep"]["count"]:        lines.append("Сон: в среднем %.1f ч (%d дн.)." % (cur["sleep"]["avg"], cur["sleep"]["count"]))
    elif cur["kcal"]["count"] or cur["water"]["count"]:
        bits = []
        if cur["kcal"]["count"]:
            bits.append("%.0f ккал" % cur["kcal"]["avg"])
        if cur["water"]["count"]:
            bits.append("%.0f мл воды" % cur["water"]["avgMl"])
        lines.append("Питание: в среднем %s в день." % ", ".join(bits))

    if cur["xp"]["total"]:
        lines.append("Опыт: %d XP, уровень %d, курсов пройдено: %d." % (
            round(cur["xp"]["total"]), cur["xp"]["level"], cur["xp"]["courses"]))

    return lines[:5] or ["Нет данных за период: %s." % report["label"]]


def summary_all(state: Any, now: Any = None) -> Dict[str, Any]:
    """Отчёты за все три периода разом (для /reports/summary)."""
    return {p: build_report(state, p, now) for p in PERIODS}


if __name__ == "__main__":
    import sys
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    demo = {
        "moodLog": [{"date": "2026-12-0%d" % i, "score": 5 + i % 5} for i in range(1, 8)],
        "habits": [{"id": "h1", "name": "Зарядка"}],
        "habitLog": [{"date": "2026-12-03", "habitId": "h1", "count": 1}],
        "modules": {"finance": {"ops": [{"kind": "expense", "amount": 1200, "cat": "food",
                                         "date": "2026-12-03"}]}},
    }
    r = build_report(demo, "month", datetime(2026, 12, 5))
    print(r["label"], r["hasData"], r["changes"])
    for line in r["summary"]:
        print("-", line)
