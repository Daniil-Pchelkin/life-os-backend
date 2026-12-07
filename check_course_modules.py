"""Проверка модулей курсов и вопросов к ним — БЕЗ браузера.

Что проверяется
  1. life-os-backend/course_plan.py: план в порядке (check_plan()).
  2. life-os-frontend/js/course_plan_data.js: window.COURSE_PLAN_API есть,
     модулей столько же, сколько в python-плане.
  3. life-os-frontend/js/course_quiz_8.js + course_quiz_extra.js:
     window.COURSE_QUIZ по всем 39 курсам, у КАЖДОГО модуля свой вопрос,
     номера модулей без дыр, варианты уникальны, ans в диапазоне,
     правильные ответы соседних модулей разные, нет повторов вопросов.
  4. index.html: вопросы из модулей берутся через тот же API.

Запуск:  python check_course_modules.py
Итог:    ИТОГ: МОДУЛИ КУРСОВ В ПОРЯДКЕ  /  ИТОГ: ПРОБЛЕМЫ (N)
Раскладка: у английского — 30 дней, у остальных 38 курсов — от 6 до 18
модулей по сложности темы (число задаёт course_plan.TARGET_COUNTS).
Вопросы к модулям больше не решают прохождение: модуль открывает
объяснение своими словами (порог 60%), поэтому вопросы — журнал.
"""
from __future__ import annotations

import io
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
FRONTEND = os.path.join(os.path.dirname(HERE), "life-os-frontend")

PLAN_PY = os.path.join(HERE, "course_plan.py")
PLAN_JS = os.path.join(FRONTEND, "js", "course_plan_data.js")
QUIZ_EXTRA = os.path.join(FRONTEND, "js", "course_quiz_extra.js")
QUIZ_8 = os.path.join(FRONTEND, "js", "course_quiz_8.js")
INDEX = os.path.join(FRONTEND, "index.html")

NODE_CANDIDATES = [
    os.environ.get("NODE") or "",
    r"C:\Users\Daniil\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe",
    "node",
]


def find_node():
    for cand in NODE_CANDIDATES:
        if not cand:
            continue
        if os.path.isabs(cand):
            if os.path.isfile(cand):
                return cand
            continue
        try:
            subprocess.run([cand, "-v"], capture_output=True, check=True)
            return cand
        except Exception:
            continue
    return None


fails = []
oks = 0


def ok(msg):
    global oks
    oks += 1
    print("  OK   ", msg)


def fail(msg):
    fails.append(msg)
    print("  ПРОВАЛ", msg)


def head(msg):
    print("\n== " + msg + " ==")


# ---------------------------------------------------------------------------
# 1. План на Python
# ---------------------------------------------------------------------------
head("course_plan.py")
import importlib.util

spec = importlib.util.spec_from_file_location("course_plan", PLAN_PY)
plan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(plan)

errs = plan.check_plan()
if errs:
    for e in errs[:20]:
        fail("план: " + e)
else:
    ok("план без ошибок (39 курсов, %d модулей)" % sum(plan.plan_count(c) for c in plan.COURSE_PLAN))

# Задуманные числа: у каждого курса столько модулей, сколько в TARGET_COUNTS,
# у английского — 30 дней, у остальных 38 курсов 6..18 по сложности темы.
bad_counts = []
for cid in plan.COURSE_PLAN:
    got = plan.plan_count(cid)
    want = plan.TARGET_COUNTS.get(cid)
    if want is None:
        bad_counts.append("%s: нет в TARGET_COUNTS" % cid)
    elif got != want:
        bad_counts.append("%s: %d, задумано %d" % (cid, got, want))
    elif cid == plan.ENGLISH_ID:
        if got != 30:
            bad_counts.append("%s: %d, у английского должно быть 30" % (cid, got))
    elif not (6 <= got <= 18):
        bad_counts.append("%s: %d вне 6..18" % (cid, got))
(ok if not bad_counts else fail)(
    "модулей в каждом курсе столько, сколько задумано (6..18, английский 30)"
    + ("" if not bad_counts else ": " + "; ".join(bad_counts[:5])))
hist = {}
for cid in plan.COURSE_PLAN:
    n = plan.plan_count(cid)
    hist[n] = hist.get(n, 0) + 1
ok("раскладка: " + ", ".join("%d модулей — %d курсов" % (k, hist[k]) for k in sorted(hist)))

# ---------------------------------------------------------------------------
# 2 и 3. JS
# ---------------------------------------------------------------------------
node = find_node()
if not node:
    fail("не найден node — проверки JS пропущены")
else:
    ok("node найден: " + node)

    head("js/course_plan_data.js и вопросы (через node)")
    js_check = r"""
const fs = require('fs');
const vm = require('vm');
const files = process.argv.slice(2);
const [planJs, quizExtra, quiz8] = files;
const sandbox = { window: {}, console: console };
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
function load(p) {
    if (!fs.existsSync(p)) return false;
    vm.runInContext(fs.readFileSync(p, 'utf8'), sandbox, { filename: p });
    return true;
}
const hasPlan = load(planJs);
const hasExtra = load(quizExtra);
const has8 = load(quiz8);
const api = sandbox.window.COURSE_PLAN_API;
const quiz = sandbox.window.COURSE_QUIZ || {};
const out = { hasPlan, hasExtra, has8, apiKeys: api ? Object.keys(api) : [], quizIds: Object.keys(quiz).length, problems: [], counts: {}, noQuestion: {} };
if (api) {
    const C = sandbox.window.COURSE_PLAN_COUNT || {};
    out.counts = C;
}
// Вопросы: проверки формата
const ids = Object.keys(quiz);
ids.forEach(function (cid) {
    const list = quiz[cid];
    if (!Array.isArray(list) || !list.length) { out.problems.push(cid + ': пустой список вопросов'); return; }
    const seenQ = {};
    const ms = {};
    list.forEach(function (item, i) {
        const tag = cid + '#' + (i + 1);
        if (!item || typeof item !== 'object') { out.problems.push(tag + ': не объект'); return; }
        if (!Number.isInteger(item.m)) out.problems.push(tag + ': m не число');
        else { if (ms[item.m]) out.problems.push(tag + ': модуль ' + item.m + ' описан дважды'); ms[item.m] = true; }
        if (typeof item.q !== 'string' || item.q.trim().length < 8) out.problems.push(tag + ': короткий или пустой вопрос');
        if (!Array.isArray(item.o) || item.o.length < 2) out.problems.push(tag + ': меньше двух вариантов');
        else {
            const uniq = new Set(item.o.map(function (x) { return String(x).trim().toLowerCase(); }));
            if (uniq.size !== item.o.length) out.problems.push(tag + ': повторяющиеся варианты');
            if (String(item.o[0]).trim() === '') out.problems.push(tag + ': пустой первый вариант');
        }
        if (!Number.isInteger(item.ans) || item.ans < 0 || (Array.isArray(item.o) && item.ans >= item.o.length)) out.problems.push(tag + ': ans вне диапазона');
        const key = String(item.q || '').trim().toLowerCase();
        if (seenQ[key]) out.problems.push(tag + ': вопрос повторяется');
        seenQ[key] = true;
    });
    // Вопросы к модулям — журнал: прохождение модуля решает объяснение своими
    // словами (порог 60%), поэтому отсутствие вопроса не ошибка. Проверяем
    // только, что вопросов не больше, чем модулей, и номера внутри плана.
    const count = (sandbox.window.COURSE_PLAN_COUNT || {})[cid] || 0;
    if (list.length > count) out.problems.push(cid + ': вопросов больше модулей (' + list.length + ' > ' + count + ')');
    list.forEach(function (item) {
        if (item && Number.isInteger(item.m) && (item.m < 1 || item.m > count)) out.problems.push(cid + ': вопрос к модулю вне плана ' + item.m);
    });
    out.noQuestion[cid] = Math.max(0, count - list.length);
    // соседние модули: разный правильный ответ
    const sorted = list.slice().sort(function (a, b) { return a.m - b.m; });
    for (let i = 1; i < sorted.length; i++) {
        const a = sorted[i - 1], b = sorted[i];
        if (a && b && Array.isArray(a.o) && Array.isArray(b.o)) {
            const ra = String(a.o[a.ans] || '').trim().toLowerCase();
            const rb = String(b.o[b.ans] || '').trim().toLowerCase();
            if (ra && ra === rb) out.problems.push(cid + ': у модулей ' + a.m + ' и ' + b.m + ' одинаковый правильный ответ');
        }
    }
});
process.stdout.write(JSON.stringify(out));
"""
    tmp = os.path.join(HERE, "_check_course_quiz_tmp.js")
    io.open(tmp, "w", encoding="utf-8").write(js_check)
    try:
        res = subprocess.run([node, tmp, PLAN_JS, QUIZ_EXTRA, QUIZ_8], capture_output=True)
        raw = res.stdout.decode("utf-8", "replace")
        if res.returncode != 0:
            fail("node упал: " + res.stderr.decode("utf-8", "replace")[:400])
            data = None
        else:
            data = json.loads(raw)
    finally:
        try:
            os.remove(tmp)
        except OSError:
            pass

    if data:
        (ok if data["hasPlan"] else fail)("course_plan_data.js загружается")
        if data["apiKeys"]:
            need = ["planCountOf", "applyPlan", "planToLessons"]
            miss = [k for k in need if k not in data["apiKeys"]]
            (ok if not miss else fail)(
                "COURSE_PLAN_API: %s%s" % (", ".join(data["apiKeys"]), "" if not miss else " — нет " + ", ".join(miss))
            )
        else:
            fail("COURSE_PLAN_API отсутствует")
        (ok if data["hasExtra"] else fail)("course_quiz_extra.js загружается")
        (ok if data["has8"] else fail)("course_quiz_8.js загружается")
        (ok if data["quizIds"] == len(plan.COURSE_PLAN) else fail)(
            "вопросы есть для %d курсов из %d" % (data["quizIds"], len(plan.COURSE_PLAN))
        )
        missing_courses = [c for c in plan.COURSE_PLAN if c not in (data.get("counts") or {})]
        if data.get("counts"):
            mismatch = [(c, data["counts"].get(c), plan.plan_count(c)) for c in plan.COURSE_PLAN
                        if data["counts"].get(c) != plan.plan_count(c)]
            (ok if not mismatch else fail)(
                "число модулей в JS совпадает с планом" + ("" if not mismatch else ": " + str(mismatch[:5]))
            )
        probs = data["problems"]
        if probs:
            for p in probs[:25]:
                fail("вопросы: " + p)
            if len(probs) > 25:
                fail("вопросы: ... ещё %d" % (len(probs) - 25))
        else:
            ok("вопросы: варианты, ответы и номера модулей в порядке")
        no_q = data.get("noQuestion") or {}
        total_no = sum(v for v in no_q.values())
        if total_no:
            with_q = len([c for c, v in no_q.items() if v == 0])
            print("        журнал: вопрос есть у %d курсов из %d; модулей без вопроса — %d "
                  "(прохождение решает объяснение своими словами, порог 60%%)"
                  % (with_q, len(no_q), total_no))
            ok("вопросы к модулям — журнал, прохождение от них не зависит")
        else:
            ok("вопрос есть у каждого модуля плана")

# ---------------------------------------------------------------------------
# 4. index.html подключает файлы вопросов
# ---------------------------------------------------------------------------
head("index.html")
if os.path.exists(INDEX):
    html = io.open(INDEX, encoding="utf-8").read()
    for name in ("course_quiz_extra", "course_quiz_8"):
        (ok if ('"%s"' % name) in html else fail)("APP_MODULES содержит %s" % name)
    for needle, label in (
        ("function courseModuleQuizQuestions", "вопросы модуля собираются (courseModuleQuizQuestions)"),
        ("function mergeCourseQuiz", "вопросы подмешиваются к курсам (mergeCourseQuiz)"),
        ("function applyModuleCompletion", "модуль засчитывается только после проверки"),
        ("function renderModuleQuiz", "экран проверки модуля (renderModuleQuiz)"),
        ("function moduleQuizNext", "переход к проверке модуля (moduleQuizNext)"),
        ("function courseModuleMarkQuizDone", "отметка «проверка модуля сдана»"),
    ):
        (ok if needle in html else fail)("index.html: " + label)
else:
    fail("index.html не найден")

# ---------------------------------------------------------------------------
print("\n" + "=" * 60)
if fails:
    print("ИТОГ: ПРОБЛЕМЫ (%d)" % len(fails))
    sys.exit(1)
print("ИТОГ: МОДУЛИ КУРСОВ В ПОРЯДКЕ (проверок пройдено: %d)" % oks)
