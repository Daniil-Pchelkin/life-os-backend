"""Утренняя сводка AXIOM — чистые функции без БД и без сети.

Что это: короткое сообщение, которое бот отправляет в 7:30 —
  * что было вчера,
  * что важно сегодня,
  * что сделать первым.

Почему чистая функция:
  * модуль не импортирует aiogram/psycopg2 и ничего не знает про БД —
    достаточно передать снимок состояния пользователя;
  * вывод детерминирован: при одинаковых (state, now) получается
    одинаковый текст, поэтому на нём можно писать проверки;
  * рассылку/роутер оформляет Lead в bot.py — здесь её нет.

Точки входа:
    build_brief(state, now) -> dict   — разобранные факты сводки;
    brief_text(state, now)  -> str    — готовый HTML для parse_mode="HTML",
                                        длина ≤ 900 символов.

Данные берём только реальные; если в state ничего нет — честно
«пока мало данных», без придуманных чисел.

Безопасность текста: всех, кто может прийти из состояния (имя привычки,
цель,Memo симптома, план тренера), пропускаем через escape_html — иначе
<или > в названии ломают parse_mode=HTML у Telegram.
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

# Жёсткий потолок длины сообщения (Telegram режет на 4096, но краткость —
# часть замысла: утренний отчёт должен читаться за 10 секунд).
MAX_TEXT = 900

DEFAULT_LINES = ["Отметь дело — и день пойдёт в плюс."]

_ISO_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
_DOT_RE = re.compile(r"^(\d{2})\.(\d{2})\.(\d{4})$")

DAY_NAMES = ["понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"]
DAY_SHORT = ["ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ", "ВС"]
MONTH_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня",
             "июля", "августа", "сентября", "октября", "ноября", "декабря"]


# ---------------------------------------------------------------------------
# ХЕЛПЕРЫ
# ---------------------------------------------------------------------------

def escape_html(value: Any) -> str:
    """Экранирование под Telegram parse_mode=HTML.

    Telegram понимает &lt; &gt; &amp; и &quot; — остальные символы
    оставляем как есть, а & экранируем первым, чтобы не получить двойное.
    Апостроф тоже уводим в &#39;: он не ломает разметку Telegram (там нет
    сущности &apos;), но так строка безопасна для любой HTML-вставки —
    например, когда текст показывается в превью на клиенте.
    """
    if value is None:
        return ""
    if not isinstance(value, str):
        value = str(value)
    return (value.replace("&", "&amp;")
                 .replace("<", "&lt;")
                 .replace(">", "&gt;")
                 .replace('"', "&quot;")
                 .replace("'", "&#39;"))


def _num(value: Any, lo: float, hi: float) -> Optional[float]:
    if isinstance(value, bool):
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
    if n != n or n in (float("inf"), float("-inf")):
        return None
    if n < lo:
        n = lo
    if n > hi:
        n = hi
    return n


def _int(value: Any, lo: int, hi: int) -> Optional[int]:
    n = _num(value, lo, hi)
    return None if n is None else int(round(n))


def _arr(value: Any) -> List[Any]:
    return value if isinstance(value, list) else []


def _obj(value: Any) -> Dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _str(value: Any) -> str:
    return value if isinstance(value, str) else ""


def _cut(text: str, limit: int) -> str:
    text = _str(text)
    if len(text) <= limit:
        return text
    return text[: max(0, limit - 1)].rstrip() + "…"


def _plural(n: int, one: str, few: str, many: str) -> str:
    k = abs(int(n)) % 100
    k1 = k % 10
    if 10 < k < 20:
        return many
    if 1 < k1 < 5:
        return few
    if k1 == 1:
        return one
    return many


def to_date(value: Any) -> Optional[date]:
    """Любой известный формат → date (ISO, ДД.ММ.ГГГГ, datetime, timestamp)."""
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        # Секунды Unix; миллисекунды отбрасываем.
        ts = float(value)
        if ts > 1e12:
            ts = ts / 1000.0
        try:
            return datetime.utcfromtimestamp(ts).date()
        except (OverflowError, OSError, ValueError):
            return None
    s = _str(value).strip()
    if not s:
        return None
    m = _ISO_RE.match(s[:10])
    if m:
        try:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None
    m = _DOT_RE.match(s[:10])
    if m:
        try:
            return date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
        except ValueError:
            return None
    return None


def _now_date(now: Any) -> date:
    d = to_date(now) if not isinstance(now, datetime) else now.date()
    if d is None:
        d = date.today()
    return d


def _hhmm(d: date) -> str:
    return "%d %s" % (d.day, MONTH_GEN[d.month - 1])


def _weekday(d: date) -> str:
    return DAY_NAMES[d.weekday()]


# ---------------------------------------------------------------------------
# ЧТЕНИЕ STATE
# ---------------------------------------------------------------------------

def _modules(state: Any) -> Dict[str, Any]:
    return _obj(_obj(state).get("modules"))


def _module(state: Any, key: str) -> Dict[str, Any]:
    return _obj(_modules(state).get(key))


def _mood_by_day(state: Any) -> Dict[date, int]:
    out: Dict[date, int] = {}
    for raw in _arr(_obj(state).get("moodLog")):
        e = _obj(raw)
        d = to_date(e.get("date"))
        score = _int(e.get("score"), 1, 10)
        if d is None or score is None:
            continue
        out[d] = score
    return out


def _sleep_by_day(state: Any) -> Dict[date, float]:
    out: Dict[date, float] = {}
    for raw in _arr(_obj(state).get("sleepLog")):
        e = _obj(raw)
        d = to_date(e.get("date"))
        h = _num(e.get("hours"), 0.5, 24)
        if d is None or h is None:
            continue
        out[d] = h
    days = _obj(_module(state, "assistant").get("days"))
    for key, val in days.items():
        d = to_date(key)
        if d is None:
            continue
        hv = _num(_obj(val).get("hours") if isinstance(val, dict) else val, 0.5, 24)
        if hv is not None and d not in out:
            # явная запись sleepLog главнее косвенной из дней ассистента
            out[d] = hv
    return out


def _habits_by_day(state: Any) -> Dict[date, int]:
    seen = set()
    out: Dict[date, int] = {}
    for raw in _arr(_obj(state).get("habitLog")):
        e = _obj(raw)
        d = to_date(e.get("date"))
        hid = _str(e.get("habitId"))[:64]
        count = _int(e.get("count"), 0, 1000)
        if d is None or not hid or not count:
            continue
        key = (d, hid)
        if key in seen:
            continue
        seen.add(key)
        out[d] = out.get(d, 0) + 1
    return out


def _spent_by_day(state: Any) -> Dict[date, float]:
    out: Dict[date, float] = {}
    for raw in _arr(_module(state, "finance").get("ops")):
        e = _obj(raw)
        if _str(e.get("kind")) != "expense":
            continue
        d = to_date(e.get("date"))
        amount = _num(e.get("amount"), 0, 10 ** 12)
        if d is None or not amount:
            continue
        out[d] = out.get(d, 0.0) + amount
    return out


def _symptom_level_by_day(state: Any) -> Dict[date, int]:
    out: Dict[date, int] = {}
    for raw in _arr(_module(state, "health2").get("symptoms")):
        e = _obj(raw)
        d = to_date(e.get("date"))
        if d is None:
            continue
        level = 0
        for item in _arr(e.get("items")):
            lv = _int(_obj(item).get("level"), 1, 5)
            if lv is not None:
                level += lv
        if level > 0:
            out[d] = out.get(d, 0) + level
    return out


def _kcal_by_day(state: Any) -> Dict[date, float]:
    out: Dict[date, float] = {}
    for raw in _arr(_module(state, "calories").get("log")):
        e = _obj(raw)
        d = to_date(e.get("d"))
        kc = _num(e.get("kc"), 0, 20000)
        if d is None or not kc:
            continue
        out[d] = out.get(d, 0.0) + kc
    return out


def _goals_open(state: Any) -> List[str]:
    """Открытые цели — только названия, без выдуманных сроков."""
    out: List[str] = []
    for raw in _arr(_obj(state).get("goals")):
        g = _obj(raw)
        if not g:
            continue
        title = _str(g.get("title")) or _str(g.get("name")) or _str(g.get("text"))
        if not title:
            continue
        done = g.get("done") is True or _str(g.get("status")) in ("done", "closed", "completed")
        if done:
            continue
        out.append(title)
    return out


def _coach_tasks(state: Any) -> List[str]:
    tasks: List[str] = []
    for raw in _arr(_module(state, "health2").get("coachTasks")):
        t = _obj(raw) if isinstance(raw, dict) else {"title": raw}
        title = _str(t.get("title")) or _str(t.get("text"))
        if not title:
            continue
        if t.get("done") is True:
            continue
        tasks.append(title)
    if not tasks:
        plan = _obj(_module(state, "coachPlanCache").get("plan"))
        for raw in _arr(plan.get("blocks")):
            b = _obj(raw)
            title = _str(b.get("title")) or _str(b.get("name"))
            if title:
                tasks.append(title)
    return tasks


def _habit_list(state: Any) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    for raw in _arr(_obj(state).get("habits")):
        h = _obj(raw)
        if not h:
            continue
        name = _str(h.get("name")) or _str(h.get("title"))
        if not name:
            continue
        out.append({
            "id": _str(h.get("id"))[:64],
            "name": name,
            "kind": "bad" if _str(h.get("kind")) == "bad" else "good",
        })
    return out


# ---------------------------------------------------------------------------
# СБОРКА
# ---------------------------------------------------------------------------

def build_brief(state: Any, now: Any = None) -> Dict[str, Any]:
    """Разобрать состояние и собрать факты утренней сводки.

    Возвращает словарь:
        ok          — удалось ли хоть что-то найти;
        today, yesterday — даты;
        mood        — вчерашнее настроение 1..10 (или None);
        sleep       — часы сна прошлой ночью (или None);
        habits_done — сколько привычек отмечено вчера;
        habits_total — сколько привычек всего;
        spent       — траты вчера, ₽ (или None);
        symptoms    — уровень жалоб вчера (0 — не было);
        streak      — серия дней подряд (можно 0);
        first       — что сделать первым (строка, эмодзи-префикс без HTML);
        important   — список «что важно сегодня» (чистые строки);
        yesterday_lines — список «что было вчера» (чистые строки);
        weekday     — «среда» и т. п.
    """
    today = _now_date(now)
    yesterday = today - timedelta(days=1)
    st = _obj(state)

    mood_map = _mood_by_day(st)
    sleep_map = _sleep_by_day(st)
    habits_map = _habits_by_day(st)
    spent_map = _spent_by_day(st)
    symptom_map = _symptom_level_by_day(st)
    habit_list = _habit_list(st)

    mood = mood_map.get(yesterday)
    sleep = sleep_map.get(yesterday)
    if sleep is None:
        sleep = sleep_map.get(today)
    habits_done = habits_map.get(yesterday, 0)
    spent = spent_map.get(yesterday)
    symptoms = symptom_map.get(yesterday, 0)
    streak = _int(st.get("streak"), 0, 100000) or 0

    # «Что было вчера» — только то, что реально известно.
    yesterday_lines: List[str] = []
    if mood is not None:
        word = "хорошо" if mood >= 7 else ("ровно" if mood >= 4 else "тяжело")
        yesterday_lines.append("настроение %d/10 — %s" % (mood, word))
    if sleep is not None:
        yesterday_lines.append("сон %s ч" % ("%.1f" % sleep).replace(".", ","))
    if habits_done > 0:
        yesterday_lines.append("привычки: %d %s" % (habits_done, _plural(habits_done, "отметка", "отметки", "отметок")))
    if spent:
        yesterday_lines.append("траты %s ₽" % _money_plain(spent))
    if symptoms > 0:
        yesterday_lines.append("жалобы на самочувствие были")

    # «Что важно сегодня»: открытые цели, задачи тренера, что не отмечено.
    important: List[str] = []
    goals = _goals_open(st)
    if goals:
        important.append("цель: «%s»" % _cut(goals[0], 48))
    tasks = _coach_tasks(st)
    if tasks:
        important.append("план: %s" % _cut(tasks[0], 48))
    pending = [h["name"] for h in habit_list if habits_map.get(today, 0) == 0]
    if pending and habit_list and habits_map.get(today, 0) < len(habit_list):
        important.append("сегодня отметить привычки: %s" % _cut(", ".join(pending[:3]), 60))
    if not important:
        important.append("хватит одного дела, чтобы день не был пустым")

    # «Что сделать первым» — первая невыполненная вещь, иначе самое лёгкое.
    first = ""
    if tasks:
        first = "сделать: %s" % _cut(tasks[0], 60)
    elif pending:
        first = "отметить привычку: %s" % _cut(pending[0], 48)
    elif goals:
        first = "один шаг к цели: %s" % _cut(goals[0], 48)
    else:
        first = "отметить настроение — 10 секунд"

    ok = bool(yesterday_lines or important or goals or tasks or habit_list or mood is not None)

    return {
        "ok": ok,
        "today": today.isoformat(),
        "yesterday": yesterday.isoformat(),
        "weekday": _weekday(today),
        "mood": mood,
        "sleep": sleep,
        "habits_done": habits_done,
        "habits_total": len(habit_list),
        "spent": spent,
        "symptoms": symptoms,
        "streak": streak,
        "first": first,
        "important": important,
        "yesterday_lines": yesterday_lines,
    }


def _money_plain(value: float) -> str:
    n = int(round(float(value)))
    return "{:,}".format(n).replace(",", " ")


def brief_text(state: Any, now: Any = None, limit: int = MAX_TEXT) -> str:
    """Готовый текст для Telegram parse_mode="HTML". Всегда непустой.

    Все динамические строки экранированы; длина — не больше limit
    (по умолчанию 900 символов), при обрезке добавляется «…».
    """
    try:
        brief = build_brief(state, now)
    except Exception:  # никакой мусор в state не должен ронять рассылку
        brief = {"ok": False}
    try:
        text = _render(brief, now)
    except Exception:
        text = "Доброе утро. Открой AXIOM — там ждёт одно дело."
    text = escape_html(text).replace("&lt;b&gt;", "<b>").replace("&lt;/b&gt;", "</b>")
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", text).strip()
    text = re.sub(r"[^\S\n]+", " ", text)          # табы и лишние пробелы -> один пробел
    text = re.sub(r" *\n *", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    if not text:
        text = "Доброе утро. Даже если оно не очень."
    limit = max(120, min(int(limit or MAX_TEXT), MAX_TEXT))
    if len(text) > limit:
        text = text[: limit - 1].rstrip() + "…"
    return text


def _render(brief: Dict[str, Any], now: Any) -> str:
    """Собрать разметку с <b> для заголовков; экранирование уже внутри."""
    today = _now_date(now)
    head = "Доброе утро, %s. Сегодня %s." % (_weekday(today).capitalize(), _hhmm(today))
    parts = [head]

    yesterday = brief.get("yesterday_lines") or []
    if yesterday:
        parts.append("<b>Вчера:</b> " + " · ".join(yesterday))
    else:
        parts.append("<b>Вчера:</b> пусто. Начнём с сегодня — там ещё не поздно.")

    important = brief.get("important") or []
    if important:
        parts.append("<b>Важно сегодня:</b>")
        for item in important[:3]:
            parts.append("• " + item)

    first = brief.get("first")
    if first:
        parts.append("<b>Сначала:</b> " + first)

    streak = brief.get("streak") or 0
    if streak > 0:
        parts.append("Серия: %d %s. Не рви её из-за ерунды." % (
            streak, _plural(streak, "день", "дня", "дней")))
    return "\n".join(parts)


# ---------------------------------------------------------------------------
# УТИЛИТА ДЛЯ БОТА (без роутера): удобный словарь параметров
# ---------------------------------------------------------------------------

def telegram_params(state: Any, now: Any = None) -> Dict[str, Any]:
    """Готовые kwargs для send_message: {"text": ..., "parse_mode": "HTML"}."""
    return {"text": brief_text(state, now), "parse_mode": "HTML"}


if __name__ == "__main__":  # ручной запуск для проверки глазами
    import sys

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    print(brief_text({}, None))
    print("---")
    print(brief_text({
        "moodLog": [{"date": "2026-12-04", "score": 8}],
        "sleepLog": [{"date": "2026-12-04", "hours": 7.5}],
        "habits": [{"id": "h1", "name": "Зарядка <утром>"}],
        "habitLog": [{"date": "2026-12-04", "habitId": "h1", "count": 1}],
        "modules": {"finance": {"ops": [{"kind": "expense", "amount": 350, "date": "2026-12-04", "cat": "food"}]}},
    }, datetime(2026, 12, 5, 7, 30)))
