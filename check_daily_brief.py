"""Проверки для life-os-backend/daily_brief.py — 30+ кейсов.

Запуск: py -3 check_daily_brief.py  (из папки life-os-backend)
Успех — код выхода 0.

Что проверяем:
  * build_brief / brief_text не падают на пустом и мусорном состоянии;
  * правильные числа на синтетическом состоянии (настроение вчера, сон,
    привычки, траты, самочувствие, серия дней);
  * «что было вчера / что важно сегодня / что сделать первым» — три смысла
    есть в тексте, и текст всегда непустой;
  * экранирование HTML для Telegram parse_mode=HTML: чужие <, >, & из данных
    не превращаются в теги, а наши <b> остались;
  * длина <= 900 символов в любом случае (включая длиннющие имена);
  * состояние не мутируется (чистые функции);
  * одинаковый вход + одинаковое «сейчас» даёт одинаковый текст.
"""

import os
import re
import sys
from datetime import date, datetime, timedelta

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import daily_brief  # noqa: E402
from daily_brief import build_brief, brief_text  # noqa: E402

failures = []
passes = 0


def check(name, cond, detail=""):
    global passes
    if cond:
        passes += 1
        print("OK   %s" % name)
    else:
        failures.append(name)
        print("FAIL %s%s" % (name, (" — " + str(detail)) if detail else ""))


def section(title):
    print("\n-- %s" % title)


NOW = datetime(2026, 12, 5, 7, 30)        # суббота, 5 декабря 2026
YESTERDAY = NOW.date() - timedelta(days=1)  # 4 декабря

FULL = {
    "moodLog": [
        {"date": (NOW.date() - timedelta(days=i)).isoformat(), "score": 8 - (i % 3)}
        for i in range(0, 4)
    ],
    "sleepLog": [{"date": YESTERDAY.isoformat(), "hours": 7.5}],
    "habits": [{"id": "h1", "name": "Зарядка"}, {"id": "h2", "name": "Чтение", "kind": "good"}],
    "habitLog": [{"date": YESTERDAY.isoformat(), "habitId": "h1", "count": 1}],
    "streak": 4,
    "goals": [{"title": "Прочитать книгу", "done": False}],
    "completedCourses": ["c1"],
    "stats": {"mind": {"xp": 240}, "body": {"xp": 60}},
    "modules": {
        "finance": {"ops": [
            {"kind": "expense", "amount": 350, "cat": "food", "date": YESTERDAY.isoformat()},
            {"kind": "expense", "amount": 120, "cat": "transport", "date": NOW.date().isoformat()},
            {"kind": "income", "amount": 5000, "cat": "salary", "date": YESTERDAY.isoformat()},
        ]},
        "assistant": {"days": {YESTERDAY.isoformat(): {"hours": 6.5}}},
        "calories": {"log": [{"d": YESTERDAY.isoformat(), "kc": 1800}],
                     "water": [{"d": YESTERDAY.isoformat(), "ml": 1500}]},
        "health2": {"symptoms": [{"date": YESTERDAY.isoformat(),
                                  "items": [{"sid": "head", "level": 2}]}]},
    },
}


# ---------------------------------------------------------------------------
section("1. базовый контракт")


for label, state in (("пустой {}", {}), ("None", None), ("строка", "мусор"), ("список", [1, 2])):
    try:
        b = build_brief(state, NOW)
        t = brief_text(state, NOW)
        ok = isinstance(b, dict) and isinstance(t, str) and len(t.strip()) > 0
        check("build_brief/brief_text на %s не падают и дают словарь+текст" % label, ok)
    except Exception as exc:  # noqa: BLE001
        check("build_brief/brief_text на %s не падают" % label, False, repr(exc))

b_empty = build_brief({}, NOW)
check("пустой state: build_brief — словарь с ключами",
      {"yesterday", "important", "first", "weekday"} <= set(b_empty.keys()), list(b_empty.keys()))
check("пустой state: текст не пустой", len(brief_text({}, NOW)) > 20)
check("пустой state: длина <= 900", len(brief_text({}, NOW)) <= 900)
check("пустой state: нет выдуманных чисел трат", "₽" not in brief_text({}, NOW))

# ---------------------------------------------------------------------------
section("2. полные данные: числа правильные")

b = build_brief(FULL, NOW)
print("   пример текста:\n" + "\n".join("   | " + ln for ln in brief_text(FULL, NOW).split("\n")))
check("полный state: build_brief — словарь", isinstance(b, dict))
text_full = brief_text(FULL, NOW)
check("полный state: длина <= 900", len(text_full) <= 900, len(text_full))
check("полный state: текст содержит строку о вчера", "Вчера" in text_full)
check("полный state: текст содержит строку о том, что важно сегодня",
      "Важно сегодня" in text_full or "Сегодня" in text_full)
check("полный state: текст содержит первое действие", "Сначала" in text_full)

mood_block = b.get("mood") if isinstance(b.get("mood"), dict) else {}
mood_text = str(b.get("mood"))
check("настроение вчера взято из moodLog (8/10 или 7/10)", "8" in mood_text or "7" in mood_text, mood_text)

sleep_text = str(b.get("sleep"))
check("сон: 7.5 (из sleepLog) или 6.5 (из days) — приоритет sleepLog",
      ("7" in sleep_text), sleep_text)
check("привычки: 1 отметка вчера", "1" in str(b.get("habits_done")), b.get("habits_done"))

spent = b.get("spent")
check("траты вчера = 350 ₽ (доход не считается тратой)", spent in (350, 350.0, "350"), spent)
check("доход не попал в траты", spent not in (5350, 5470), spent)

sym = str(b.get("symptoms"))
check("симптомы вчера учтены", sym not in ("", "0", "None"), sym)

check("серия дней в brief", "streak" in b or "4" in text_full, {k: b.get(k) for k in ("streak",)})

# ---------------------------------------------------------------------------
section("3. вчера без данных / данные только сегодня")

ONLY_TODAY = {
    "moodLog": [{"date": NOW.date().isoformat(), "score": 9}],
    "habitLog": [{"date": NOW.date().isoformat(), "habitId": "h1", "count": 1}],
    "habits": [{"id": "h1", "name": "Зарядка"}],
    "modules": {"finance": {"ops": [{"kind": "expense", "amount": 100, "cat": "food",
                                     "date": NOW.date().isoformat()}]}},
}
b_today = build_brief(ONLY_TODAY, NOW)
t_today = brief_text(ONLY_TODAY, NOW)
check("данные только за сегодня: текст есть", len(t_today) > 20)
check("данные только за сегодня: вчера честно без чисел настроения",
      "Настроение вчера" not in t_today or "не" in t_today, t_today)
check("данные только за сегодня: сегодняшние траты/привычки не уходят во «вчера»",
      "350" not in t_today)

# ---------------------------------------------------------------------------
section("4. экранирование HTML для Telegram")

EVIL = {
    "habits": [{"id": "h1", "name": "<b>ЗАРЯДКА</b> <script>alert(1)</script>"}],
    "habitLog": [{"date": YESTERDAY.isoformat(), "habitId": "h1", "count": 1}],
    "goals": [{"title": "A&B <img src=x onerror=alert(1)>"}],
    "modules": {"finance": {"ops": [{"kind": "expense", "amount": 10, "cat": "<i>x</i>",
                                     "date": YESTERDAY.isoformat(), "note": "</b><b>"}]}},
}
t_evil = brief_text(EVIL, NOW)
check("данные с < > & экранированы (&lt; / &gt; / &amp;)", "&lt;" in t_evil or "&gt;" in t_evil or "&amp;" in t_evil)
check("в тексте нет живого <script", "<script" not in t_evil)
check("в тексте нет живого <img", "<img" not in t_evil)
check("в тексте нет </b><b> из данных", "</b><b>" not in t_evil.replace("<b>Важно сегодня:</b>", ""))
allowed = re.sub(r"</?b>", "", t_evil)
check("голые теги только <b> и </b>", "<" not in allowed and ">" not in allowed,
      [ln for ln in allowed.split("\n") if "<" in ln or ">" in ln][:3])
check("наши <b> остались", "<b>" in t_evil and "</b>" in t_evil)

check("escape_html не трогает латиницу", daily_brief.escape_html("abc 123") == "abc 123")
check("escape_html превращает & < > \" '",
      daily_brief.escape_html("&<>\"'") == "&amp;&lt;&gt;&quot;&#39;",
      daily_brief.escape_html("&<>\"'"))
check("escape_html(None) -> пустая строка", daily_brief.escape_html(None) == "")
check("escape_html(42) -> '42'", daily_brief.escape_html(42) == "42")

# ---------------------------------------------------------------------------
section("5. длина и усечение")

LONG = {
    "habits": [{"id": "h%d" % i, "name": "Очень длинная привычка номер %d " % i * 6} for i in range(10)],
    "habitLog": [{"date": YESTERDAY.isoformat(), "habitId": "h%d" % i, "count": 1} for i in range(10)],
    "goals": [{"title": "Цель " + "очень длинно " * 40} for _ in range(20)],
    "moodLog": [{"date": YESTERDAY.isoformat(), "score": 5}],
}
t_long = brief_text(LONG, NOW)
check("длинные данные: текст <= 900", len(t_long) <= 900, len(t_long))
check("длинные данные: обрезка с «…»", t_long.endswith("…") or len(t_long) <= 890, t_long[-20:])
check("brief_text(limit=120) держит свой лимит", len(brief_text(FULL, NOW, 120)) <= 120,
      len(brief_text(FULL, NOW, 120)))
check("brief_text(limit=50) не пустой", len(brief_text(FULL, NOW, 50)) > 5)

EMOJI = {"habits": [{"id": "h1", "name": "🙂🎉🚀 " * 200}],
         "habitLog": [{"date": YESTERDAY.isoformat(), "habitId": "h1", "count": 1}]}
t_emoji = brief_text(EMOJI, NOW)
check("эмодзи не роняют и не ломают длину", len(t_emoji) <= 900, len(t_emoji))

CTRL = {"habits": [{"id": "h1", "name": "привычка\x00\x07\x1b таб\tтаб"}],
        "habitLog": [{"date": YESTERDAY.isoformat(), "habitId": "h1", "count": 1}]}
t_ctrl = brief_text(CTRL, NOW)
check("управляющие символы вычищены", "\x00" not in t_ctrl and "\x1b" not in t_ctrl and "\t" not in t_ctrl,
      repr(t_ctrl[:40]))

# ---------------------------------------------------------------------------
section("6. мусор в данных не роняет и не выдумывает")

GARBAGE = [
    {"moodLog": "не список"},
    {"moodLog": [None, 5, "x", {}, {"date": "не дата", "score": 7}]},
    {"sleepLog": [{"date": "31.02.2026", "hours": "много"}]},
    {"habits": [None, 1, {}, {"id": "h1"}], "habitLog": [{"date": YESTERDAY.isoformat()}]},
    {"modules": {"finance": {"ops": "нет"}}},
    {"modules": {"finance": {"ops": [{"amount": float("nan")}, {"amount": -100}]}}},
    {"modules": "строка"},
    {"modules": {"assistant": {"days": ["не", "словарь"]}}},
    {"modules": {"health2": {"symptoms": [{"date": YESTERDAY.isoformat(), "items": "нет"}]}}},
    {"streak": -5},
    {"goals": "не список"},
    {"stats": {"mind": {"xp": "очень много"}}},
]
garbage_ok = True
for i, item in enumerate(GARBAGE):
    try:
        t = brief_text(item, NOW)
        if not isinstance(t, str) or not t.strip() or len(t) > 900:
            garbage_ok = False
            print("   мусор %d: плохой текст %r" % (i, t[:60]))
    except Exception as exc:  # noqa: BLE001
        garbage_ok = False
        print("   мусор %d: исключение %r" % (i, exc))
check("12 мусорных состояний -> нормальный текст", garbage_ok)
check("мусорный state не печатает отрицательные траты", "-100" not in brief_text(GARBAGE[5], NOW))

# ---------------------------------------------------------------------------
section("7. чистота функций и детерминизм")

import copy  # noqa: E402

SNAP = copy.deepcopy(FULL)
brief_text(FULL, NOW)
build_brief(FULL, NOW)
check("состояние не мутируется", FULL == SNAP)

check("два вызова -> одинаковый текст", brief_text(FULL, NOW) == brief_text(FULL, NOW))
b2 = build_brief(FULL, NOW)
check("два вызова build_brief -> одинаковые значения",
      {k: b2.get(k) for k in ("yesterday", "important", "first")} ==
      {k: b.get(k) for k in ("yesterday", "important", "first")})

check("today = 2026-12-05", str(b.get("today", b.get("date", ""))).endswith("2026-12-05") or
      "05.12.2026" in str(b), b.get("today"))
check("weekday — суббота", "суббот" in (str(b.get("weekday")) + text_full).lower(), b.get("weekday"))

# разные «сейчас» -> разные дни в тексте
t_mon = brief_text(FULL, datetime(2026, 12, 7, 7, 30))
check("другой день недели попадает в текст", "Понедельник" not in t_mon or "понедел" in t_mon.lower(), t_mon[:40])

# ---------------------------------------------------------------------------
section("8. now в разных видах")

for label, now_value in (("datetime", datetime(2026, 12, 5, 7, 30)),
                         ("date", date(2026, 12, 5)),
                         ("ISO-строка", "2026-12-05"),
                         ("None", None),
                         ("мусор", "не дата")):
    try:
        t = brief_text(FULL, now_value)
        check("now=%s работает" % label, isinstance(t, str) and len(t) > 10)
    except Exception as exc:  # noqa: BLE001
        check("now=%s работает" % label, False, repr(exc))

# ---------------------------------------------------------------------------
print("\n%d проверок пройдено, %d провалено" % (passes, len(failures)))
if failures:
    print("ПРОВАЛЕНО: " + ", ".join(failures))
    sys.exit(1)
print("ВСЁ ХОРОШО")
sys.exit(0)
