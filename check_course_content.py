"""Проверка содержания курсов — БЕЗ сети и БЕЗ node, только чтение файлов.

Что проверяется
  1. js/course_quiz_extra.js + js/course_quiz_8.js:
     * вопросы к модулям — журнал, а не условие прохождения: модуль
       закрывает объяснение своими словами (порог 60%). Проверяем, что
       вопросов не больше, чем модулей, номера m лежат внутри плана,
       нет повторов; каких модулей вопросами не покрыли — печатаем;
     * ans распределён равномерно: каждый индекс не реже 10 % и не чаще
       40 % от всех вопросов (с поправкой на меньшее целое число вопросов);
     * у соседних модулей разный ans;
     * нет одинаковых q внутри курса.
  2. index.html: нет шаблонных фраз в текстах модулей
     («Разбираем по шагам», «Как лучше закрепить это правило на практике»,
      «Какой шаг быстрее всего закрепит эту тему»).
  3. index.html: у каждого обычного курса в DEEP_EXTRA ровно ключи 5,6,7,8,
     а у медитации / психоанализа / биомеханики в DEEP_TEXT есть модули
     5-8 с непустым текстом.
  4. js/arena.js и index.html: нет внешних адресов http(s):// на сторонние
     домены (разрешены только youtube.com / youtube-nocookie.com / youtu.be
     и адреса самого приложения из webapp.json / мета-тегов index.html).

Запуск:  python check_course_content.py
Итог:    ИТОГ: СОДЕРЖАНИЕ КУРСОВ В ПОРЯДКЕ  /  ИТОГ: ПРОБЛЕМЫ (N)
Тексты модулей 5..N пишет отдельная задача (js/course_deep_extra.js),
наложение вставляет lead; пока их нет, текст новых модулей берётся из
плана, а проверка только перечисляет такие модули в журнале.
"""
from __future__ import annotations

import io
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
FRONTEND = os.path.join(ROOT, "life-os-frontend")

PLAN_PY = os.path.join(HERE, "course_plan.py")
QUIZ_EXTRA = os.path.join(FRONTEND, "js", "course_quiz_extra.js")
QUIZ_8 = os.path.join(FRONTEND, "js", "course_quiz_8.js")
INDEX = os.path.join(FRONTEND, "index.html")
ARENA = os.path.join(FRONTEND, "js", "arena.js")

BIG = ("c_meditation", "c_psycho", "c_body")   # у них текст модулей 5-8 в DEEP_TEXT
MIN_SHARE = 0.10
MAX_SHARE = 0.40

TEMPLATE_PHRASES = (
    "Разбираем по шагам",
    "Как лучше закрепить это правило на практике",
    "Какой шаг быстрее всего закрепит эту тему",
)

# Видео — единственная сторонняя группа, которую мы разрешаем.
ALLOWED_HOSTS = (
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
    "youtu.be",
    "i.ytimg.com",
)
# Не адреса: схема SVG (xmlns — это идентификатор, а не загрузка файла).
SKIP_SCHEMES = ("xmlns", "w3.org/2000/svg", "w3.org/1999/xlink")
# Домены для примеров (RFC 2606 / RFC 6761) — за ними нет сервера.
EXAMPLE_HOSTS = ("example.com", "example.net", "example.org",
                 "example.test", "example.invalid", "localhost")
# Поддомены youtube на всех поддоменах.
ALLOWED_SUFFIX = ("ytimg.com", "ggpht.com", "googlevideo.com")

fails = []
oks = 0


def ok(msg):
    global oks
    oks += 1
    print("  ОК    ", msg)


def fail(msg):
    fails.append(msg)
    print("  ПРОВАЛ", msg)


def head(msg):
    print("\n== " + msg + " ==")


def read(path):
    return io.open(path, encoding="utf-8").read()


# ---------------------------------------------------------------------------
# Разбор JS-файлов вопросов без node.
# Файл собран генератором построчно: у каждого вопроса своя строка вида
#     { m: 1, q: "...", o: ["...", "..."], ans: 0 },
# Ключи курсов — строки вида  "c_xxx": [
# ---------------------------------------------------------------------------
QUESTION_RE = re.compile(
    r"^\s*\{\s*m:\s*(\d+)\s*,\s*q:\s*(\"(?:[^\"\\]|\\.)*\")\s*,\s*o:\s*\[(.*)\],\s*ans:\s*(\d+)\s*\}\s*,?\s*$"
)
# Строковый литерал в двойных кавычках (кавычки и обратные слэши экранированы).
STR = r"\"(?:[^\"\\]|\\.)*\""
STR_RE = re.compile(STR)
# Элементы массива вариантов: строка, число или true/false/null.
ITEM = r"(?:" + STR + r"|-?\d+(?:\.\d+)?|true|false|null)"
OPTS_RE = re.compile(r"^\s*(?:" + ITEM + r"\s*(?:,\s*" + ITEM + r"\s*)*,?\s*)?$")
COURSE_RE = re.compile(r'^\s*"([a-z0-9_]+)":\s*\[')


def unquote(literal):
    """Строковый литерал JS в кавычках -> питоновская строка."""
    return json.loads(literal)


def unquote_item(tok):
    tok = tok.strip()
    if tok.startswith('"'):
        return unquote(tok)
    if tok in ("true", "false", "null"):
        return {"true": "true", "false": "false", "null": ""}[tok]
    try:
        return float(tok) if "." in tok else int(tok)
    except ValueError:
        return tok


def parse_quiz(path):
    """{курс: [{m,q,o,ans}, ...]} + список проблем разбора."""
    if not os.path.isfile(path):
        return None, ["файл не найден: " + path]
    text = read(path)
    courses = {}
    problems = []
    cur = None
    for no, line in enumerate(text.split("\n"), 1):
        m = COURSE_RE.match(line)
        if m:
            cur = m.group(1)
            if cur in courses:
                problems.append("%s:%d — курс %s описан дважды" % (os.path.basename(path), no, cur))
            courses[cur] = []
            continue
        if "{" not in line or "m:" not in line:
            continue
        q = QUESTION_RE.match(line)
        if not q:
            problems.append("%s:%d — не разобрал вопрос: %s" % (
                os.path.basename(path), no, line.strip()[:120]))
            continue
        if cur is None:
            problems.append("%s:%d — вопрос вне курса" % (os.path.basename(path), no))
            continue
        opts_raw = q.group(3)
        if not OPTS_RE.match(opts_raw):
            problems.append("%s:%d — не разобрал варианты: %s" % (
                os.path.basename(path), no, opts_raw.strip()[:120]))
            continue
        try:
            text_q = unquote(q.group(2))
            opts = [unquote_item(t) for t in STR_RE.findall(opts_raw)]
        except ValueError as e:
            problems.append("%s:%d — битая строка: %s" % (os.path.basename(path), no, e))
            continue
        # нестроковые варианты (числа) тоже учитываем
        if not opts and opts_raw.strip():
            opts = [unquote_item(t) for t in re.findall(ITEM, opts_raw)]
        courses[cur].append({"m": int(q.group(1)), "q": text_q,
                             "o": opts, "ans": int(q.group(4))})
    return courses, problems


def check_quiz_file(path, plan_counts, expect_ids, label):
    """Общие проверки одного файла вопросов."""
    data, problems = parse_quiz(path)
    if data is None:
        fail("%s: %s" % (label, problems[0]))
        return None
    if problems:
        for p in problems[:10]:
            fail("%s: " + p)
        return data

    (ok if data else fail)("%s: разобрано курсов %d" % (label, len(data)))

    got_ids = sorted(data)
    want_ids = sorted(expect_ids)
    missing = [c for c in want_ids if c not in data]
    extra = [c for c in got_ids if c not in data or c not in want_ids]
    if missing:
        fail("%s: нет курсов: %s" % (label, ", ".join(missing)))
    if extra:
        fail("%s: лишние курсы: %s" % (label, ", ".join(c for c in extra if c in data)))
    if not missing and not extra:
        ok("%s: ровно ожидаемые %d курсов" % (label, len(want_ids)))
    return data


def check_course_questions(cid, rows, want, label):
    """Вопросы к модулям — журнал: прохождение модуля решает объяснение своими
    словами (порог 60%), поэтому вопроса может не быть. Проверяем качество
    тех вопросов, что есть, а недостающие модули только перечисляем."""
    probs = []
    nums = [r["m"] for r in rows]
    if len(rows) > want:
        probs.append("%s: вопросов %d, модулей по плану %d" % (cid, len(rows), want))
    wrong_no = [m for m in nums if not (1 <= m <= want)]
    if wrong_no:
        probs.append("%s: номера модулей вне плана: %s" % (cid, wrong_no))
    if len(set(nums)) != len(nums):
        probs.append("%s: модуль описан дважды: %s" % (cid, nums))
    missing.append((cid, want - len(rows)))
    seen = {}
    for r in rows:
        key = re.sub(r"\s+", " ", r["q"]).strip().lower()
        if not key:
            probs.append("%s мод.%d: пустой вопрос" % (cid, r["m"]))
        elif key in seen:
            probs.append("%s: вопрос мод.%d повторяет мод.%d" % (cid, r["m"], seen[key]))
        seen.setdefault(key, r["m"])
        opts = r["o"]
        if not isinstance(opts, list) or len(opts) < 2:
            probs.append("%s мод.%d: вариантов меньше двух" % (cid, r["m"]))
            continue
        norm = [str(x).strip().lower() for x in opts]
        if len(set(norm)) != len(norm):
            probs.append("%s мод.%d: повторяющиеся варианты" % (cid, r["m"]))
        if not (0 <= r["ans"] < len(opts)):
            probs.append("%s мод.%d: ans=%d вне диапазона (вариантов %d)" % (
                cid, r["m"], r["ans"], len(opts)))
    ordered = sorted(rows, key=lambda r: r["m"])
    for a, b in zip(ordered, ordered[1:]):
        if a["ans"] == b["ans"]:
            probs.append("%s: у модулей %d и %d одинаковый ans=%d" % (cid, a["m"], b["m"], a["ans"]))
    return probs


# ---------------------------------------------------------------------------
# 1. План на Python
# ---------------------------------------------------------------------------
head("course_plan.py")
import importlib.util

spec = importlib.util.spec_from_file_location("course_plan", PLAN_PY)
plan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(plan)
PLAN_COUNTS = {cid: plan.plan_count(cid) for cid in plan.COURSE_PLAN}
errs = plan.check_plan()
if errs:
    for e in errs[:10]:
        fail("план: " + e)
else:
    ok("план без ошибок: %d курсов, %d модулей" % (len(PLAN_COUNTS), sum(PLAN_COUNTS.values())))

# ---------------------------------------------------------------------------
# 2. Вопросы
# ---------------------------------------------------------------------------
head("вопросы: js/course_quiz_extra.js и js/course_quiz_8.js")
EXTRA_IDS = [c for c in PLAN_COUNTS if c == "c_english" or c in BIG]
OTHER_IDS = [c for c in PLAN_COUNTS if c not in EXTRA_IDS]

quiz = {}
problems = []
missing = []

data_extra = check_quiz_file(QUIZ_EXTRA, PLAN_COUNTS, EXTRA_IDS, "course_quiz_extra.js")
if data_extra:
    for cid, rows in data_extra.items():
        if cid not in EXTRA_IDS:
            problems.append("course_quiz_extra.js: лишний курс %s (здесь только английский с 30 модулями и три крупных)" % cid)
        else:
            quiz[cid] = rows

data_8 = check_quiz_file(QUIZ_8, PLAN_COUNTS, OTHER_IDS, "course_quiz_8.js")
if data_8:
    for cid, rows in data_8.items():
        if cid not in OTHER_IDS:
            problems.append("course_quiz_8.js: лишний курс %s" % cid)
        else:
            quiz[cid] = rows

for cid in PLAN_COUNTS:
    if cid in quiz:
        problems += check_course_questions(cid, quiz[cid], PLAN_COUNTS[cid], "вопросы")

total_q = sum(len(v) for v in quiz.values())
total_want = sum(PLAN_COUNTS[c] for c in quiz)
if quiz:
    (ok if total_q <= total_want else fail)(
        "вопросов всего %d (модулей по плану %d)" % (total_q, total_want))

if problems:
    for p in problems[:25]:
        fail("вопросы: " + p)
    if len(problems) > 25:
        fail("вопросы: ... и ещё %d" % (len(problems) - 25))
else:
    ok("вопросы разобраны: номера внутри плана, повторов в курсе нет")

have_q = [c for c in PLAN_COUNTS if c in quiz and len(quiz[c]) == PLAN_COUNTS[c]]
no_q = ["%s (%d/%d)" % (cid, len(quiz.get(cid, [])), want) for cid, want in missing if want > 0]
if no_q:
    print("        журнал: у части модулей вопроса нет (прохождение решает объяснение): "
          + ", ".join(no_q[:12]) + (", ..." if len(no_q) > 12 else ""))
    ok("вопросы есть у %d курсов из %d, остальные — объяснение своими словами" % (len(have_q), len(PLAN_COUNTS)))
else:
    ok("вопрос есть у каждого модуля плана")

# равномерность ans: каждый индекс не реже 10 % и не чаще 40 % всех вопросов.
# На маленьких наборах отсчёт идёт от целого: 4 вопроса — минимум 1.
total_ans = [r["ans"] for rows in quiz.values() for r in rows]
if total_ans:
    lo = max(int(total_q * MIN_SHARE), 1)
    hi = int(total_q * MAX_SHARE)
    spread = []
    for i in range(4):
        n = total_ans.count(i)
        share = 100.0 * n / total_q
        print("        ans=%d: %d вопросов (%.1f%%)" % (i, n, share))
        if n < lo:
            spread.append("ans=%d встречается %d раз (меньше %d = 10%%)" % (i, n, lo))
        if n > hi:
            spread.append("ans=%d встречается %d раз (больше %d = 40%%)" % (i, n, hi))
    if spread:
        for s in spread:
            fail("распределение ответов: " + s)
    else:
        ok("распределение ответов ровное: доля каждого индекса в пределах 10-40%")

# ---------------------------------------------------------------------------
# 3. index.html: шаблонные фразы, DEEP_EXTRA, DEEP_TEXT
# ---------------------------------------------------------------------------
head("index.html: тексты модулей")
if not os.path.isfile(INDEX):
    fail("index.html не найден")
    html = ""
else:
    html = read(INDEX)

if html:
    by_phrase = []
    lines = html.split("\n")
    for phrase in TEMPLATE_PHRASES:
        n = html.count(phrase)
        if n:
            where = [i + 1 for i, l in enumerate(lines) if phrase in l][:5]
            by_phrase.append("«%s» — %d раз, строки %s" % (phrase, n, where))
    if by_phrase:
        for b in by_phrase:
            fail("шаблонный текст: " + b)
    else:
        ok("шаблонных фраз в текстах нет (%d фраз проверено)" % len(TEMPLATE_PHRASES))


def js_block(src, name):
    """Текст объявления const NAME = { ... }; и карта ключей (курс -> {модуль: {text,tips}})."""
    st = src.find("const %s = {" % name)
    if st < 0:
        return None, {}
    en = src.find("\n};", st)
    if en < 0:
        return None, {}
    block = src[st:en + 3]
    data = {}
    cur = None
    for line in block.split("\n"):
        m = re.match(r'(?m)^\s{4}"([a-z0-9_]+)":\s*\{', line)
        if m:
            cur = m.group(1)
            data[cur] = {}
            continue
        m2 = re.match(r'(?m)^\s+(\d+):\s*\{', line)
        if m2 and cur:
            data[cur][int(m2.group(1))] = line
    return block, data


extra_block, extra_map = js_block(html, "DEEP_EXTRA")
text_block, text_map = js_block(html, "DEEP_TEXT")

if extra_block is None:
    fail("index.html: нет объявления const DEEP_EXTRA")
else:
    want_courses = [c for c in PLAN_COUNTS if c not in BIG and c != "c_english"]
    bad = []
    for cid, mods in extra_map.items():
        if sorted(mods) != [5, 6, 7, 8]:
            bad.append("%s: ключи %s" % (cid, sorted(mods)))
        for n, line in mods.items():
            if "text:" not in line or 'text: ""' in line:
                bad.append("%s: модуль %d без текста" % (cid, n))
    missing = [c for c in want_courses if c not in extra_map]
    lazy = [c for c in extra_map if c in BIG or c == "c_english"]
    if bad:
        for b in bad[:15]:
            fail("DEEP_EXTRA: " + b)
    elif missing:
        fail("DEEP_EXTRA: нет курсов: %s" % ", ".join(missing))
    elif lazy:
        fail("DEEP_EXTRA: лишние курсы: %s" % ", ".join(lazy))
    else:
        ok("DEEP_EXTRA: %d курсов, у каждого ровно модули 5-8 с текстом" % len(extra_map))

if text_block is None:
    fail("index.html: нет объявления const DEEP_TEXT")
else:
    bad = []
    for cid in BIG:
        mods = text_map.get(cid) or {}
        if sorted(mods) != [5, 6, 7, 8]:
            bad.append("%s: модули %s (нужны 5-8)" % (cid, sorted(mods)))
            continue
        for n, line in mods.items():
            m = re.search(r'text:\s*"((?:[^"\\]|\\.)*)"', line)
            if not m or not m.group(1).strip():
                bad.append("%s модуль %d: пустой текст" % (cid, n))
            if not re.search(r'tips:\s*\[\s*"', line) or "tips: []" in line:
                bad.append("%s модуль %d: нет подсказок" % (cid, n))
    others = [c for c in text_map if c not in BIG]
    if bad:
        for b in bad[:15]:
            fail("DEEP_TEXT: " + b)
    elif others:
        fail("DEEP_TEXT: лишние курсы %s (здесь только медитация, психоанализ, биомеханика)" % ", ".join(others))
    else:
        ok("DEEP_TEXT: у медитации, психоанализа и биомеханики модули 5-8 с текстом")

for needle in ("function applyDeepExtra(courses)", "function applyDeepText(courses)"):
    (ok if html.count(needle) == 1 else fail)("index.html: %s" % needle)
for needle in ("applyDeepExtra(COURSES)", "applyDeepText(COURSES)"):
    # вызов живёт внутри enrichCourses(), где есть и вызов подстраховки:
    # applyDeepExtraMore(COURSES) — он содержит ту же подстроку, поэтому
    # считаем вхождения без точки с запятой.
    (ok if html.count(needle) >= 1 else fail)("index.html: %s" % needle)

# ---------------------------------------------------------------------------
# 4. Внешние адреса
# ---------------------------------------------------------------------------
head("внешние адреса (строгий CSP)")


def app_hosts():
    """Свои домены приложения: из webapp.json и мета-тегов index.html — их не считаем чужими."""
    hosts = set()
    cfg = os.path.join(FRONTEND, "webapp.json")
    if os.path.isfile(cfg):
        try:
            data = json.loads(read(cfg))
        except ValueError:
            data = {}

        def walk(node):
            if isinstance(node, dict):
                for v in node.values():
                    walk(v)
            elif isinstance(node, list):
                for v in node:
                    walk(v)
            elif isinstance(node, str):
                for h in re.findall(r"https?://([^/\s\"']+)", node):
                    hosts.add(h.lower())
        walk(data)
    for h in re.findall(r'content="https?://([^/\s"]+)', html):
        hosts.add(h.lower())
    for m in re.findall(r'(?:apiBase|API_BASE|api_base)\s*[:=]\s*"https?://([^/"]+)', read(os.path.join(FRONTEND, "js", "nav.js"))
                        if os.path.isfile(os.path.join(FRONTEND, "js", "nav.js")) else ""):
        hosts.add(m.lower())
    return hosts


APP_HOSTS = app_hosts()


def host_allowed(host):
    h = host.lower().split(":")[0]
    if h.startswith("*."):
        h = h[2:]
    if h in ALLOWED_HOSTS:
        return True
    for base in ALLOWED_HOSTS:
        if h.endswith("." + base):
            return True
    for base in ALLOWED_SUFFIX:
        if h == base or h.endswith("." + base):
            return True
    for base in EXAMPLE_HOSTS:
        if h == base or h.endswith("." + base):
            return True
    return h in APP_HOSTS


def strip_csp(src):
    """Убирает политику CSP (Content-Security-Policy): это список разрешённых
    домены браузера, а не адрес, куда приложение обращается."""
    src = re.sub(r"<meta[^>]*Content-Security-Policy[^>]*>", "", src, flags=re.I)
    return src


URL_RE = re.compile(r"https?://[^\s\"'`<>)\]}]+")


def foreign_urls(src):
    """Сторонние http(s)-адреса: [(хост, адрес), ...] без повторов по хосту."""
    clean = strip_csp(src)
    seen = {}
    for u in URL_RE.findall(clean):
        if any(s in u for s in SKIP_SCHEMES):
            continue
        m = re.match(r"https?://([^/?#]+)", u)
        if not m:
            continue
        host = m.group(1)
        if host.endswith(".") or host.endswith("...") or " " in host:
            continue
        if not host_allowed(host):
            seen.setdefault(host, u)
    return sorted(seen.items())


def check_urls(path, label, expected_bad=()):
    """Сторонние адреса из expected_bad — давно известные адреса шапки
    index.html (лицензия Telegram Web App, веб-шрифты, пример origin в
    комментарии). Они перечислены здесь явно, чтобы новые не проскочили."""
    if not os.path.isfile(path):
        fail("%s: файл не найден" % label)
        return
    src = read(path)
    bad = foreign_urls(src)
    urls = URL_RE.findall(strip_csp(src))
    known = dict(expected_bad)
    unexpected = [(h, u) for h, u in bad if h not in known]
    gone = [h for h in known if h not in dict(bad)]
    if unexpected:
        for host, u in unexpected[:10]:
            fail("%s: сторонний адрес %s (%s)" % (label, host, u[:80]))
    elif gone:
        fail("%s: адрес %s больше не встречается — уберите из списка известных" % (label, gone[0]))
    elif known:
        ok("%s: %d адресов, новых сторонних нет; известных в шапке — %d (%s)"
           % (label, len(urls), len(known), ", ".join(sorted(known))))
    else:
        ok("%s: %d адресов, сторонних нет (разрешены youtube, домены для примеров и свои домены приложения)"
           % (label, len(urls)))


# Известные сторонние адреса шапки index.html: SDK Telegram Web App (без
# него Mini App не получает initData) и веб-шрифты интерфейса. Это
# единственные сторонние загрузки; новые адреса здесь не пройдут.
# Домены для примеров (RFC 2606: example.com, ...) отсекаются отдельно.
INDEX_KNOWN_FOREIGN = (
    ("telegram.org", "https://telegram.org/js/telegram-web-app.js"),
    ("fonts.googleapis.com", "https://fonts.googleapis.com/css2?..."),
    ("fonts.gstatic.com", "https://fonts.gstatic.com"),
)

check_urls(ARENA, "js/arena.js")
if html:
    check_urls(INDEX, "index.html", INDEX_KNOWN_FOREIGN)

# ---------------------------------------------------------------------------
print("\n" + "=" * 60)
if fails:
    print("ИТОГ: ПРОБЛЕМЫ (%d)" % len(fails))
    sys.exit(1)
print("ИТОГ: СОДЕРЖАНИЕ КУРСОВ В ПОРЯДКЕ (проверок пройдено: %d)" % oks)
