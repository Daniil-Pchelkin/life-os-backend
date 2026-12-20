"""Synapse AI insights — детерминированные наблюдения по реальным данным.

Модуль намеренно чистый: никаких сетевых вызовов, БД и LLM. На вход —
state пользователя (тот же словарь, что хранит userstate и отдаёт /api/state),
на выход — до трёх коротких наблюдений с фактами и мягким предложением
следующего шага.

Принципы:
  * только реальные записи пользователя: каждое число берётся из state,
    ничего не придумываем и не округляем «в красивую сторону»;
  * никаких диагнозов и медицинских ярлыков — только «замечаю», «ниже, чем
    раньше», «короче ориентира»;
  * при нехватке данных детектор молчит, а не угадывает;
  * любой мусор в state не роняет вызов: build_insights вернёт [].
"""
from __future__ import annotations

import logging
import re
from datetime import date, timedelta
from typing import Any, Dict, List, Optional, Tuple

import daily_brief as db

logger = logging.getLogger("axiom.ai_insights")

MAX_INSIGHTS = 3
INSIGHT_LIMIT = 140          # знаков в короткой фразе наблюдения
REASON_LIMIT = 420           # знаков в объяснении «почему я так думаю»
ACTION_LIMIT = 240
PROMPT_LIMIT = 300

# Сон: несколько ночей подряд короче ориентира.
SLEEP_TARGET_HOURS = 7.0
SLEEP_STREAK_DAYS = 3

# Настроение: последние три отметки ниже трёх предыдущих.
MOOD_WINDOW = 3
MOOD_MIN_DROP = 1.5
MOOD_MAX_LAST_AGE = 2        # последняя отметка не старше двух дней
MOOD_MAX_GROUP_GAP = 10      # пауза между сравниваемыми группами, дней

# Привычки: хорошая привычка перестала отмечаться после истории.
HABIT_SKIP_DAYS = 3
HABIT_HISTORY_DAYS = 14
HABIT_MIN_HISTORY_MARKS = 2
HABIT_NAME_LIMIT = 40

# Расходы: последние 7 полных дней против предыдущих трёх недель.
SPEND_RECENT_DAYS = 7
SPEND_BASELINE_DAYS = 21
SPEND_MIN_BASELINE_DAYS = 4
SPEND_MIN_BASELINE_SPAN = 14
SPEND_RATIO = 1.5
SPEND_MIN_EXCESS = 500.0

EMPTY_TEXT = (
    "Пока мало данных для наблюдений: записывай сон, настроение, привычки "
    "и расходы несколько дней — и я смогу заметить закономерности."
)
INTRO_TEXT = "Вот что я замечаю в твоих данных:"
DISCLAIMER = "Это наблюдения по твоим записям, а не диагноз. Решение всегда за тобой."

_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_SPACE_RE = re.compile(r"\s+")


# ---------------------------------------------------------------------------
# ФОРМАТИРОВАНИЕ
# ---------------------------------------------------------------------------

def _clean_text(value: Any, limit: int = 0) -> str:
    """Убрать управляющие символы и лишние пробелы, при необходимости обрезать."""
    if not isinstance(value, str):
        return ""
    text = _CTRL_RE.sub(" ", value)
    text = _SPACE_RE.sub(" ", text).strip()
    if limit and len(text) > limit:
        text = text[: max(0, limit - 1)].rstrip() + "…"
    return text


def _one(value: float) -> str:
    """Число с одним знаком после запятой по-русски: 6,2."""
    return ("%.1f" % float(value)).replace(".", ",")


def _target() -> str:
    return ("%g" % SLEEP_TARGET_HOURS).replace(".", ",")


def _date_range(a: date, b: date) -> str:
    if a == b:
        return db._hhmm(a)
    if a.year == b.year and a.month == b.month:
        return "%d–%d %s" % (a.day, b.day, db.MONTH_GEN[a.month - 1])
    return "%s — %s" % (db._hhmm(a), db._hhmm(b))


def _short_dates(days: List[date]) -> str:
    return ", ".join("%02d.%02d" % (d.day, d.month) for d in days)


# ---------------------------------------------------------------------------
# ДЕТЕКТОРЫ
# ---------------------------------------------------------------------------

def _sleep_insight(state: Any, today: date) -> Optional[Dict[str, Any]]:
    sleep = db._sleep_by_day(state)
    days = sorted(d for d in sleep if d <= today)
    if len(days) < SLEEP_STREAK_DAYS:
        return None
    if (today - days[-1]).days > 1:
        return None
    last = days[-1]
    if sleep[last] >= SLEEP_TARGET_HOURS:
        return None
    run: List[date] = [last]
    i = len(days) - 2
    while i >= 0 and len(run) < 60:
        nxt = run[-1]
        d = days[i]
        if (nxt - d).days != 1 or sleep[d] >= SLEEP_TARGET_HOURS:
            break
        run.append(d)
        i -= 1
    if len(run) < SLEEP_STREAK_DAYS:
        return None
    run.reverse()
    hours = [sleep[d] for d in run]
    n = len(run)
    avg = sum(hours) / n
    nights_word = db._plural(n, "ночь", "ночи", "ночей")
    text = "Сон короче ориентира %s ч — %d %s подряд (в среднем %s ч)." % (
        _target(), n, nights_word, _one(avg),
    )
    shown = list(zip(run, hours))[-10:]
    detail = ", ".join("%02d.%02d — %s ч" % (d.day, d.month, _one(h)) for d, h in shown)
    if len(run) > len(shown):
        detail = "…, " + detail
    reason = "Записи сна за %s: %s. Каждая ночь ниже ориентира %s ч, среднее — %s ч." % (
        _date_range(run[0], run[-1]), detail, _target(), _one(avg),
    )
    action = (
        "Попробуй сегодня лечь спать на 20–30 минут раньше — "
        "и отметь, как прошла ночь."
    )
    prompt = "Почему у меня короткий сон несколько ночей подряд и что можно сделать сегодня?"
    return {
        "kind": "sleep_deficit",
        "text": text,
        "reason": reason,
        "action": action,
        "prompt": prompt,
        "evidence": {
            "kind": "sleep_deficit",
            "nights": n,
            "average_hours": round(avg, 2),
            "target_hours": SLEEP_TARGET_HOURS,
            "dates": [d.isoformat() for d in run],
            "hours": [round(h, 2) for h in hours],
        },
    }


def _mood_insight(state: Any, today: date) -> Optional[Dict[str, Any]]:
    mood = db._mood_by_day(state)
    days = sorted(d for d in mood if d <= today)
    if len(days) < MOOD_WINDOW * 2:
        return None
    if (today - days[-1]).days > MOOD_MAX_LAST_AGE:
        return None
    recent_days = days[-MOOD_WINDOW:]
    prev_days = days[-MOOD_WINDOW * 2:-MOOD_WINDOW]
    if (recent_days[0] - prev_days[-1]).days > MOOD_MAX_GROUP_GAP:
        return None
    recent = [mood[d] for d in recent_days]
    previous = [mood[d] for d in prev_days]
    recent_avg = sum(recent) / len(recent)
    prev_avg = sum(previous) / len(previous)
    drop = prev_avg - recent_avg
    if drop < MOOD_MIN_DROP - 1e-9:
        return None
    marks_word = db._plural(MOOD_WINDOW, "отметка", "отметки", "отметок")
    text = (
        "Настроение ниже, чем раньше: последние %d %s — в среднем %s из 10 "
        "против %s до этого." % (MOOD_WINDOW, marks_word, _one(recent_avg), _one(prev_avg))
    )
    marks_dat = db._plural(MOOD_WINDOW, "отметке", "отметкам", "отметкам")
    reason = (
        "Среднее по последним %d %s (%s): %s из 10. "
        "Среднее по %d %s до них (%s): %s из 10. Разница — %s."
        % (
            MOOD_WINDOW, marks_dat, _short_dates(recent_days), _one(recent_avg),
            MOOD_WINDOW, marks_dat, _short_dates(prev_days), _one(prev_avg), _one(drop),
        )
    )
    action = "Оглянись, что изменилось за эти дни, и запиши одну заметку в дневник."
    prompt = "Настроение снизилось за последние дни — что могло повлиять и что стоит учесть сегодня?"
    return {
        "kind": "mood_decline",
        "text": text,
        "reason": reason,
        "action": action,
        "prompt": prompt,
        "evidence": {
            "kind": "mood_decline",
            "recent_average": round(recent_avg, 2),
            "previous_average": round(prev_avg, 2),
            "drop": round(drop, 2),
            "recent": [{"date": d.isoformat(), "score": mood[d]} for d in recent_days],
            "previous": [{"date": d.isoformat(), "score": mood[d]} for d in prev_days],
        },
    }


def _habit_marks(state: Any) -> Dict[str, set]:
    marks: Dict[str, set] = {}
    for raw in db._arr(db._obj(state).get("habitLog")):
        e = db._obj(raw)
        d = db.to_date(e.get("date"))
        hid = db._str(e.get("habitId"))[:64]
        count = db._int(e.get("count"), 0, 1000)
        if d is None or not hid or not count:
            continue
        marks.setdefault(hid, set()).add(d)
    return marks


def _habit_started(state: Any) -> Dict[str, date]:
    out: Dict[str, date] = {}
    for raw in db._arr(db._obj(state).get("habits")):
        h = db._obj(raw)
        hid = db._str(h.get("id"))[:64]
        d = db.to_date(h.get("startedAt"))
        if hid and d is not None:
            out[hid] = d
    return out


def _habit_insight(state: Any, today: date) -> Optional[Dict[str, Any]]:
    habits = db._habit_list(state)
    if not habits:
        return None
    marks = _habit_marks(state)
    started = _habit_started(state)
    yesterday = today - timedelta(days=1)
    best: Optional[Tuple[Tuple[int, int, str], str, int, date, int]] = None
    for h in habits:
        if h.get("kind") == "bad":
            continue
        hid = db._str(h.get("id"))[:64]
        name = _clean_text(h.get("name"), HABIT_NAME_LIMIT)
        if not hid or not name:
            continue
        marked = marks.get(hid) or set()
        if today in marked:
            # Сегодня уже отмечено — не ворчим.
            continue
        d = yesterday
        gap = 0
        while gap < 60 and d not in marked:
            gap += 1
            d -= timedelta(days=1)
        if gap < HABIT_SKIP_DAYS or d not in marked:
            continue
        last_marked = d
        start = started.get(hid)
        if start is not None and start > last_marked:
            continue
        hist_start = last_marked - timedelta(days=HABIT_HISTORY_DAYS - 1)
        prior_count = sum(1 for m in marked if hist_start <= m <= last_marked)
        if prior_count < HABIT_MIN_HISTORY_MARKS:
            continue
        key = (gap, prior_count, name)
        if best is None or key > best[0]:
            best = (key, name, gap, last_marked, prior_count)
    if best is None:
        return None
    _, name, gap, last_marked, prior_count = best
    days_word = db._plural(gap, "день", "дня", "дней")
    marks_word = db._plural(prior_count, "отметка", "отметки", "отметок")
    text = "Привычка «%s»: %d %s без отметок — до этого было %d %s за две недели." % (
        name, gap, days_word, prior_count, marks_word,
    )
    missed_from = last_marked + timedelta(days=1)
    reason = (
        "Последняя отметка — %s. После неё — %d %s подряд без отметок (%s). "
        "За %d дней до этого — %d %s."
        % (
            db._hhmm(last_marked), gap, days_word,
            _date_range(missed_from, yesterday),
            HABIT_HISTORY_DAYS, prior_count, marks_word,
        )
    )
    action = "Сделай сегодня один маленький шаг и отметь его — даже если это меньше обычного."
    prompt = "Привычка «%s» несколько дней без отметок — с чего проще начать сегодня?" % name
    return {
        "kind": "habit_skipped",
        "text": text,
        "reason": reason,
        "action": action,
        "prompt": prompt,
        "evidence": {
            "kind": "habit_skipped",
            "habit": name,
            "days_without_marks": gap,
            "last_marked": last_marked.isoformat(),
            "missed_dates": [(missed_from + timedelta(days=i)).isoformat() for i in range(gap)],
            "marks_previous_two_weeks": prior_count,
        },
    }


def _spend_insight(state: Any, today: date) -> Optional[Dict[str, Any]]:
    spent = db._spent_by_day(state)
    recent_end = today - timedelta(days=1)
    recent_start = today - timedelta(days=SPEND_RECENT_DAYS)
    base_end = recent_start - timedelta(days=1)
    base_start = base_end - timedelta(days=SPEND_BASELINE_DAYS - 1)
    recent = sum(v for d, v in spent.items() if recent_start <= d <= recent_end and v > 0)
    base = {d: v for d, v in spent.items() if base_start <= d <= base_end and v > 0}
    if recent <= 0 or len(base) < SPEND_MIN_BASELINE_DAYS:
        return None
    if (base_end - min(base)).days < SPEND_MIN_BASELINE_SPAN:
        return None
    base_total = sum(base.values())
    if base_total <= 0:
        return None
    weekly = base_total * SPEND_RECENT_DAYS / SPEND_BASELINE_DAYS
    ratio = recent / weekly
    excess = recent - weekly
    if ratio < SPEND_RATIO or excess < SPEND_MIN_EXCESS:
        return None
    days_word = db._plural(SPEND_RECENT_DAYS, "день", "дня", "дней")
    base_word = db._plural(SPEND_BASELINE_DAYS, "день", "дня", "дней")
    text = (
        "Расходы за последние %d %s — %s ₽: в %s раза больше обычного (≈%s ₽ в неделю)."
        % (SPEND_RECENT_DAYS, days_word, db._money_plain(recent), _one(ratio), db._money_plain(weekly))
    )
    reason = (
        "За последние %d полных %s (%s) — %s ₽. За %d %s до этого (%s) — %s ₽, "
        "это ≈%s ₽ в неделю. Разница — %s ₽."
        % (
            SPEND_RECENT_DAYS, days_word, _date_range(recent_start, recent_end),
            db._money_plain(recent),
            SPEND_BASELINE_DAYS, base_word, _date_range(base_start, base_end),
            db._money_plain(base_total), db._money_plain(weekly), db._money_plain(excess),
        )
    )
    action = "Загляни в расходы за эти 7 дней: что можно отложить или урезать?"
    prompt = "Расходы за неделю выросли — на что ушли деньги и что можно сократить?"
    return {
        "kind": "spending_spike",
        "text": text,
        "reason": reason,
        "action": action,
        "prompt": prompt,
        "evidence": {
            "kind": "spending_spike",
            "currency": "RUB",
            "recent_total": round(recent, 2),
            "baseline_total": round(base_total, 2),
            "baseline_weekly": round(weekly, 2),
            "ratio": round(ratio, 2),
            "excess": round(excess, 2),
            "recent_period": [recent_start.isoformat(), recent_end.isoformat()],
            "baseline_period": [base_start.isoformat(), base_end.isoformat()],
            "recent_days_with_spending": sum(1 for d, v in spent.items() if recent_start <= d <= recent_end and v > 0),
            "baseline_days_with_spending": len(base),
        },
    }


_DETECTORS = (_sleep_insight, _mood_insight, _habit_insight, _spend_insight)


def _finalize(item: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(item, dict):
        return None
    kind = _clean_text(item.get("kind"), 40)
    text = _clean_text(item.get("text"), INSIGHT_LIMIT)
    reason = _clean_text(item.get("reason"), REASON_LIMIT)
    action = _clean_text(item.get("action"), ACTION_LIMIT)
    prompt = _clean_text(item.get("prompt"), PROMPT_LIMIT)
    evidence = item.get("evidence")
    if not kind or not text or not reason or not action or not prompt:
        return None
    return {
        "kind": kind,
        "text": text,
        "reason": reason,
        "action": action,
        "prompt": prompt,
        "evidence": dict(evidence) if isinstance(evidence, dict) else {},
    }


# ---------------------------------------------------------------------------
# ПУБЛИЧНЫЙ API
# ---------------------------------------------------------------------------

def build_insights(state: Any, now: Any = None) -> List[Dict[str, Any]]:
    """До трёх наблюдений по state. Никогда не бросает исключений.

    Каждый элемент: kind, text (короткая фраза), reason (на каких цифрах
    основано), action (мягкое предложение), prompt (готовый вопрос для чата),
    evidence (структурированные факты). Порядок стабилен: сон → настроение →
    привычки → расходы; лишнее сверх MAX_INSIGHTS отбрасывается.
    """
    try:
        today = db._now_date(now)
    except Exception:
        return []
    st = state if isinstance(state, dict) else {}
    out: List[Dict[str, Any]] = []
    for detector in _DETECTORS:
        if len(out) >= MAX_INSIGHTS:
            break
        try:
            raw = detector(st, today)
        except Exception:  # кривой state не должен ломать ни API, ни чат
            logger.exception("ai_insights: detector %s failed", detector.__name__)
            continue
        item = _finalize(raw)
        if item is not None:
            out.append(item)
    return out


_INSIGHT_QUESTION_RE = re.compile(
    r"(?:\bчто\s+ты\s+(?:сейчас\s+|вообще\s+)?(?:замечаешь|заметил(?:а|и)?|видишь|наблюдаешь)\b"
    r"|\bчто\s+(?:интересного|нового|важного)\s+(?:ты\s+)?(?:замечаешь|заметил(?:а|и)?|видишь)\b"
    r"|\bчто\s+(?:(?:интересного|нового|важного)\s+)?(?:можно\s+)?(?:заметить|сказать)\s+(?:по\s+моим\s+данным|в\s+моих\s+данных|обо\s+мне)\b"
    r"|\b(?:покажи|выведи|дай|подскажи|расскажи(?:\s+про)?)\s+(?:мне\s+)?(?:свои\s+|твои\s+|мои\s+)?(?:наблюдения|инсайты|паттерны|закономерности)\b"
    r"|\b(?:какие|что\s+за|есть\s+ли|какова)\s*(?:у\s+меня\s+)?(?:есть\s+)?(?:наблюдения|инсайты|паттерны|закономерности)\b"
    r"|\bнаблюдения\s+(?:synapse|синапса|по\s+моим\s+данным)\b)"
)


def is_insight_question(message: Any) -> bool:
    """Похож ли текст на просьбу показать наблюдения Synapse."""
    if not isinstance(message, str):
        return False
    text = _SPACE_RE.sub(" ", message).strip().lower().replace("ё", "е")
    if not text or len(text) > 400:
        return False
    if re.search(r"\binsights?\b", text):
        return True
    return bool(_INSIGHT_QUESTION_RE.search(text))


def insights_reply(state: Any, now: Any = None) -> str:
    """Обычный текст (для чата/бота без HTML). Всегда непустой."""
    items = build_insights(state, now)
    if not items:
        return EMPTY_TEXT
    lines = [INTRO_TEXT, ""]
    for item in items:
        lines.append("• " + item["text"])
        lines.append("  " + item["action"])
    lines.append("")
    lines.append(DISCLAIMER)
    return "\n".join(lines)


def insights_telegram(state: Any, now: Any = None) -> str:
    """HTML для Telegram parse_mode=HTML. Пустая строка — наблюдений нет.

    Весь текст экранирован; теги <b>/<i> ставит только сам модуль.
    """
    items = build_insights(state, now)
    if not items:
        return ""
    parts = ["<b>Synapse замечает</b>"]
    for item in items:
        parts.append("• <b>%s</b>\n%s" % (
            db.escape_html(item["text"]), db.escape_html(item["action"]),
        ))
    parts.append("<i>%s</i>" % db.escape_html(DISCLAIMER))
    return "\n\n".join(parts)
