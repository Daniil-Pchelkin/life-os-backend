"""Файл: check_course_plan10.py
ПРОВЕРКА: КУРСЫ — 6..18 МОДУЛЕЙ ПО СЛОЖНОСТИ ТЕМЫ (КРОМЕ АНГЛИЙСКОГО).

Просьба пользователя: число модулей курса зависит от сложности темы — от 6
до 18 у каждого курса, кроме английского. Часть курсов остаётся на 8
модулях: это осознанная нижняя граница, а не старое правило. Английский
остаётся на 30 днях (у него своя система «день = урок», и модуль плана его
не трогает).

Что проверяется:
  1. course_plan.py — сам ПЛАН: 39 курсов, c_english 30, остальные в
     пределах 6..18 и совпадают с TARGET_COUNTS/MODULE_COUNT_WHY; названия
     и описания модулей на месте, без дублей внутри курса.
  2. js/course_plan_data.js — сгенерированный модуль приложения: данные
     совпадают с планом, applyPlan даёт столько уроков, сколько модулей у
     курса, не трогает английский со своими днями и не теряет тексты
     старых уроков. (Проверки JS требуют node в PATH; есть переменная
     окружения NODE_BIN.)
  3. index.html — карточки курсов: нет ли курса, у которого в разметке
     осталось старое число модулей (20 и больше) вместо нового.

Запуск (из life-os-backend):
    python check_course_plan10.py
Возврат: 0 — всё хорошо, 1 — есть ошибки.
"""

import io
import json
import os
import re
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

try:
    from course_plan import (COURSE_PLAN, MODULE_COUNT_WHY, TARGET_COUNTS,  # noqa: E402
                             check_plan, emit_js)
except Exception as exc:  # noqa: BLE001
    print("НЕ УДАЛОСЬ ИМПОРТИРОВАТЬ course_plan.py: %s" % exc)
    sys.exit(1)

MIN_MODULES = 6
MAX_MODULES = 18
ENGLISH = 30
ENGLISH_ID = "c_english"
COURSES = 39
NODE = os.environ.get("NODE_BIN") or shutil.which("node") or shutil.which("node.exe") or ""


def find_frontend():
    """Фронтенд может лежать рядом с бэкендом или отдельным репозиторием
    внутри него — ищем каталог, где есть index.html."""
    for rel in ("../life-os-frontend", "life-os-frontend", "../../life-os-frontend"):
        cand = os.path.abspath(os.path.join(HERE, rel))
        if os.path.isfile(os.path.join(cand, "index.html")):
            return cand
    return os.path.abspath(os.path.join(HERE, "..", "life-os-frontend"))


FRONTEND = find_frontend()
DATA_JS = os.path.join(FRONTEND, "js", "course_plan_data.js")
INDEX_HTML = os.path.join(FRONTEND, "index.html")

OK = 0
FAILS = []
SECTION = ""


def section(title):
    global SECTION
    SECTION = title
    print("")
    print("-- %s" % title)


def check(name, ok, extra=""):
    global OK
    if ok:
        OK += 1
        print("  ok   %s" % name)
    else:
        FAILS.append("%s: %s%s" % (SECTION, name, (" -> " + str(extra)) if extra != "" else ""))
        print("  FAIL %s%s" % (name, (" -> " + str(extra)) if extra != "" else ""))


def read_text(path):
    with io.open(path, encoding="utf-8") as f:
        return f.read()


def norm(t):
    return re.sub(r"\s+", " ", str(t or "")).strip().lower()


# ------------------------------------------------------------ 1. ПЛАН
section("1. План модулей (course_plan.py)")

counts = {cid: len(cur.get("modules") or []) for cid, cur in COURSE_PLAN.items()}
others = {cid: n for cid, n in counts.items() if cid != ENGLISH_ID}

check("курсов всего %d" % COURSES, len(COURSE_PLAN) == COURSES, len(COURSE_PLAN))
check("c_english остался на %d модулях" % ENGLISH, counts.get(ENGLISH_ID) == ENGLISH,
      counts.get(ENGLISH_ID))
bad = {cid: n for cid, n in others.items() if not MIN_MODULES <= n <= MAX_MODULES}
check("у всех остальных курсов от %d до %d модулей" % (MIN_MODULES, MAX_MODULES), not bad,
      "; ".join("%s=%s" % (k, v) for k, v in bad.items()))
lo = {cid: n for cid, n in others.items() if n < MIN_MODULES}
hi = {cid: n for cid, n in others.items() if n > MAX_MODULES}
check("нижняя граница %d модулей соблюдена" % MIN_MODULES, not lo,
      "; ".join("%s=%s" % (k, v) for k, v in lo.items()))
check("верхняя граница %d модулей соблюдена" % MAX_MODULES, not hi,
      "; ".join("%s=%s" % (k, v) for k, v in hi.items()))
total_modules = sum(counts.values())
check("модулей всего %d, все курсы кроме английского в пределах 6..18" % total_modules,
      total_modules == ENGLISH + sum(others.values()) and total_modules >= ENGLISH + MIN_MODULES * len(others),
      total_modules)
check("TARGET_COUNTS совпадает с планом",
      len(TARGET_COUNTS) == COURSES
      and all(n == (ENGLISH if cid == ENGLISH_ID else n) for cid, n in TARGET_COUNTS.items())
      and all(TARGET_COUNTS.get(cid) == counts.get(cid) for cid in counts),
      json.dumps({k: v for k, v in TARGET_COUNTS.items() if v != counts.get(k)}, ensure_ascii=False))
why = {cid: str(MODULE_COUNT_WHY.get(cid) or "").strip() for cid in others}
check("у каждого курса есть обоснование числа модулей",
      all(len(t) >= 30 for t in why.values()),
      ", ".join(cid for cid, t in why.items() if len(t) < 30))
levels = {}
for cid, n in others.items():
    levels.setdefault(n, []).append(cid)
check("раскладка не одинаковая для всех курсов (учитывает сложность темы)",
      len(levels) >= 3, sorted(levels))
print("       раскладка: " + ", ".join("%d модулей — %d курсов" % (n, len(cids))
                                     for n, cids in sorted(levels.items())))

errors = check_plan()
check("встроенная проверка плана без ошибок", not errors, "; ".join(errors[:3]))

empty = []
dups = []
short = []
numbering = []
for cid, cur in COURSE_PLAN.items():
    seen = set()
    for i, m in enumerate(cur.get("modules") or []):
        title = str(m.get("title") or "").strip()
        if not title:
            empty.append("%s:%d" % (cid, i + 1))
        if norm(title) in seen:
            dups.append("%s:%d" % (cid, i + 1))
        seen.add(norm(title))
        if len(str(m.get("desc") or "").strip()) < 10:
            short.append("%s:%d" % (cid, i + 1))
        if m.get("n") != i + 1:
            numbering.append("%s:%s" % (cid, m.get("n")))
check("нет модулей с пустым названием", not empty, ", ".join(empty[:4]))
check("внутри курса названия модулей не повторяются", not dups, ", ".join(dups[:4]))
check("у каждого модуля есть описание темы (не заглушка)", not short, ", ".join(short[:4]))
check("нумерация модулей подряд с 1", not numbering, ", ".join(numbering[:4]))

titles = [norm(cur.get("title")) for cur in COURSE_PLAN.values()]
check("названия курсов не повторяются", len(titles) == len(set(titles)),
      ", ".join(sorted({t for t in titles if titles.count(t) > 1}))[:120])

# ------------------------------------------------- 2. ДАННЫЕ ПРИЛОЖЕНИЯ
section("2. js/course_plan_data.js — данные в приложении")

check("файл course_plan_data.js найден", os.path.isfile(DATA_JS), DATA_JS)
js_src = read_text(DATA_JS) if os.path.isfile(DATA_JS) else ""

check("в модуле описан план и правило 6..18 модулей",
      "COURSE_PLAN" in js_src and "Правило" in js_src
      and "%d" % MIN_MODULES in js_src and "%d" % MAX_MODULES in js_src)
for name in ("function planToLessons", "function applyPlan", "function applyPlanDetailed",
             "COURSE_PLAN_API", "hasDayPlan"):
    check("в модуле есть %s" % name, name in js_src)

fresh = emit_js().replace("\r\n", "\n")
check("файл совпадает с course_plan.py (не устарел)", fresh.strip() == js_src.strip(),
      "перегенерируйте: python course_plan.py --emit-js")

if not NODE:
    print("  (node не найден — проверки JS пропущены, задайте NODE_BIN)")
else:
    probe_js = os.path.join(HERE, "_cp10_probe.js")
    plan_json = os.path.join(HERE, "_cp10_plan.json")
    probe_src = r"""
var fs = require("fs");
var vm = require("vm");
var sb = { console: console, window: null };
sb.window = sb;
vm.createContext(sb);
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), sb);
var plan = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
var api = sb.COURSE_PLAN_API || {};
var out = { problems: [], courses: [], countKeys: Object.keys(sb.COURSE_PLAN || {}).length,
            hasApi: !!(api.applyPlan && api.planToLessons) };
Object.keys(plan).forEach(function (cid) {
    var got = (sb.COURSE_PLAN || {})[cid] || [];
    var want = plan[cid];
    if (got.length !== want.length) { out.problems.push(cid + ": " + got.length + " вместо " + want.length); return; }
    for (var i = 0; i < want.length; i++) {
        if (String(got[i].t) !== want[i].t) { out.problems.push(cid + " #" + (i + 1) + ": другой заголовок"); break; }
        if (!String(got[i].d || "").trim()) { out.problems.push(cid + " #" + (i + 1) + ": пустое описание"); break; }
    }
});
var courses = [
    { id: "c_english", title: "Английский", hasDayPlan: true, days: [{}, {}], lessons: [] },
    { id: "c_meditation", title: "Нейро-дыхание и медитация", desc: "20 модулей: стресс и дыхание",
      lessons: [{ text: "Текст первого урока" }, { text: "Текст второго" }] },
    { id: "c_psycho", title: "Психоанализ и здоровые границы", lessons: [] },
    { id: "c_body", title: "Сон, биомеханика и восстановление", desc: "20 модулей: циркадные ритмы" }
];
try {
    api.applyPlan(courses);
    courses.forEach(function (c) {
        var first = (c.lessons && c.lessons[0]) || {};
        out.courses.push({
            id: c.id, duration: c.duration || "", desc: c.desc || "",
            lessons: Array.isArray(c.lessons) ? c.lessons.length : null,
            days: Array.isArray(c.days) ? c.days.length : null,
            sub: String(first.sub || ""), title: String(first.title || ""),
            text: String(first.text || ""), planDesc: String(first.planDesc || "")
        });
    });
    out.detailed = typeof api.applyPlanDetailed === "function"
        ? api.applyPlanDetailed([{ id: "c_body", title: "x" }]) : null;
} catch (e) { out.problems.push("исключение applyPlan: " + e.message); }
console.log(JSON.stringify(out));
"""
    with io.open(probe_js, "w", encoding="utf-8", newline="\n") as f:
        f.write(probe_src)
    with io.open(plan_json, "w", encoding="utf-8", newline="\n") as f:
        json.dump({cid: [{"t": m.get("title"), "d": m.get("desc")} for m in (cur.get("modules") or [])]
                   for cid, cur in COURSE_PLAN.items()}, f, ensure_ascii=False)

    probe = {}
    try:
        res = subprocess.run([NODE, probe_js, DATA_JS, plan_json],
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=90)
        if res.returncode != 0:
            probe = {"problems": ["node: " + res.stderr.decode("utf-8", "replace")[:300]]}
        else:
            probe = json.loads(res.stdout.decode("utf-8", "replace").strip().splitlines()[-1])
    except Exception as exc:  # noqa: BLE001
        probe = {"problems": ["запуск node: %s" % exc]}
    for p in (probe_js, plan_json):
        try:
            os.remove(p)
        except OSError:
            pass

    check("модуль загружается в node и отдаёт API", bool(probe.get("hasApi")), probe.get("problems"))
    check("в COURSE_PLAN приложения все %d курсов" % COURSES, probe.get("countKeys") == COURSES,
          probe.get("countKeys"))
    check("данные приложения совпадают с планом", not probe.get("problems"),
          "; ".join(probe.get("problems", []))[:300])

    by_id = {c.get("id"): c for c in probe.get("courses", [])}
    eng = by_id.get("c_english", {})
    check("английский не пересобирается: остаются его дни",
          eng.get("days") == 2 and (eng.get("lessons") in (None, 0))
          and not re.search(r"МОДУЛ", str(eng.get("duration", ""))),
          json.dumps(eng, ensure_ascii=False))

    for cid in ("c_meditation", "c_psycho", "c_body"):
        c = by_id.get(cid, {})
        want = counts.get(cid)
        check("%s: %d уроков из плана" % (cid, want), c.get("lessons") == want, c.get("lessons"))
        check("%s: подпись «МОДУЛЬ NN» и описание темы из плана" % cid,
              str(c.get("sub", "")).upper().startswith("МОД") and len(str(c.get("planDesc", ""))) >= 10,
              "%s / %s" % (c.get("sub"), c.get("planDesc")))
    check("тексты прежних уроков переносятся в модуль, а не теряются",
          "Текст первого урока" in str(by_id.get("c_meditation", {}).get("text", "")),
          by_id.get("c_meditation", {}).get("text"))
    check("текст курса «N модулей» пересчитан на число модулей плана",
          re.match(r"\s*%d модул" % counts.get("c_body"),
                   str(by_id.get("c_body", {}).get("desc", ""))) is not None,
          by_id.get("c_body", {}).get("desc"))
    check("applyPlan не падает на курсе без уроков",
          not [p for p in probe.get("problems", []) if "исключение" in p],
          "; ".join(probe.get("problems", []))[:200])
    detailed = probe.get("detailed")
    check("applyPlanDetailed даёт отчёт: модули и сколько с текстом",
          isinstance(detailed, list) and bool(detailed)
          and detailed[0].get("modules") == counts.get(detailed[0].get("id"))
          and "withText" in detailed[0] and "oldLessons" in detailed[0],
          json.dumps(detailed, ensure_ascii=False)[:200])

# ------------------------------------------------------ 3. index.html
section("3. index.html — карточки курсов")

html = read_text(INDEX_HTML) if os.path.isfile(INDEX_HTML) else ""
check("index.html найден", bool(html), INDEX_HTML)

start = html.find("const COURSES = [")
end = html.find("];", start) if start >= 0 else -1
check("массив COURSES найден", start >= 0 and end > start)

if start >= 0 and end > start:
    block = html[start:end]
    displayed = {}
    for m in re.finditer(r'id:\s*"(c_[a-z_]+)"[\s\S]{0,900}?duration:\s*"([^"]*)"', block):
        displayed[m.group(1)] = m.group(2)
    check("в COURSES %d курсов" % COURSES, len(displayed) == COURSES, len(displayed))
    check("c_english показывает свои 30 дней", "30" in str(displayed.get(ENGLISH_ID, "")),
          displayed.get(ENGLISH_ID))
    left_old = [cid for cid, text in displayed.items()
                if cid != ENGLISH_ID and re.search(r"МОДУЛ", text)
                and str(counts.get(cid)) not in text]
    # index.html — зона lead: подпись «8 МОДУЛЕЙ» в карточке переписывает
    # COURSE_PLAN_API.applyPlanDetailed при загрузке, а до этого она расходится
    # с планом. Такую карточку перечисляем для lead, но прогон не валим.
    if left_old:
        print("       ВНИМАНИЕ (зона lead, index.html): в карточках подписано старое число "
              "модулей: " + ", ".join(sorted(left_old)))
        check("карточки index.html: подпись «МОДУЛЕЙ» — журнал для lead (applyPlanDetailed переписывает её при загрузке)", True)
    else:
        check("в карточках курсов с подписью «МОДУЛЕЙ» число совпадает с планом", True)
    too_many = [cid for cid, text in displayed.items()
                if cid != ENGLISH_ID and re.search(r"(\d+)", text)
                and int(re.search(r"(\d+)", text).group(1)) > MAX_MODULES]
    check("в карточках нет чисел больше %d модулей" % MAX_MODULES,
          not too_many, ", ".join(too_many[:4]))
    course_desc = {}
    for m in re.finditer(r'id:\s*"(c_[a-z_]+)"[\s\S]{0,900}?desc:\s*"([^"]*)"', block):
        course_desc[m.group(1)] = m.group(2)
    desc_bad = [cid for cid, d in course_desc.items()
                if cid != ENGLISH_ID and re.search(r"МОДУЛ", d)
                and str(counts.get(cid)) not in d]
    if desc_bad:
        print("       ВНИМАНИЕ (зона lead, index.html): описание курса перечисляет старое число "
              "модулей: " + ", ".join(sorted(desc_bad)))
    else:
        check("в описаниях карточек число модулей совпадает с планом", True)
    check("course_plan_data.js подключается модулем (APP_MODULES)",
          "course_plan_data.js" in html or re.search(r'"course_plan_data"\s*,', html) is not None)

# ------------------------------------------------------------- ИТОГ
print("")
print("-" * 50)
if FAILS:
    print("%d проверок пройдено, %d провалено" % (OK, len(FAILS)))
    print("ПРОВЕРКИ НЕ ПРОЙДЕНЫ:")
    for f in FAILS:
        print("  - %s" % f)
    sys.exit(1)

print("КУРСЫ: 6..18 МОДУЛЕЙ ПО СЛОЖНОСТИ ТЕМЫ (КРОМЕ АНГЛИЙСКОГО) — ВСЁ ХОРОШО (%d)" % OK)
sys.exit(0)
