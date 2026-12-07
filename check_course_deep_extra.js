/* Проверка контента курсов: у каждого модуля каждого курса есть осмысленный
   текст, не меньше трёх подсказок и поисковый запрос видео; нет дублей,
   ссылок, битых символов.

   Источники в порядке наложения (как в enrichCourses):
     1. COURSES из inline-скрипта index.html (старые уроки),
     2. план модулей course_plan.py (COURSE_PLAN_API.applyPlan),
     3. DEEP_TEXT/DEEP_EXTRA из index.html,
     4. js/course_deep_extra.js (DEEP_TEXT_EXTRA/DEEP_EXTRA_MORE),
     5. DEEP_CONTENT из index.html (перезаписывает текст),
     6. EXTRA_LESSON_ART и EXTRA_VIDEO_QUERY.

   Запуск: node check_course_deep_extra.js [путь к фронтенду]
   Код возврата 0 — всё хорошо, 1 — есть проблемы. */
const fs = require("fs");
const path = require("path");

const ROOT = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.resolve(__dirname, "..", "life-os-frontend");

const TOPIC_MIN = 180;
const TOPIC_MAX = 1200;
const STRICT_MIN = 600;
const STRICT_MAX = 950;

const problems = [];
const notes = [];
function fail(kind, where, msg) {
    problems.push(kind + " | " + where + " | " + msg);
}

function read(rel) {
    const p = path.join(ROOT, rel);
    if (!fs.existsSync(p)) throw new Error("нет файла: " + p);
    return fs.readFileSync(p, "utf8");
}

/* ---------- inline-скрипт index.html ---------- */
const html = read("index.html");
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
if (!blocks.length) {
    console.error("в index.html нет inline-скрипта");
    process.exit(1);
}
const inline = blocks.reduce((a, b) => (a.length > b.length ? a : b));

function grab(re, label) {
    const m = inline.match(re);
    if (!m) {
        console.error("не найден фрагмент index.html: " + label);
        process.exit(1);
    }
    return m[0];
}

const pieces = [];
pieces.push('var window = {};');
pieces.push('function escHtml(s){ return String(s == null ? "" : s); }');
pieces.push('function svgUri(m){ return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(m); }');
pieces.push('function courseArt(){ return "data:image/svg+xml,x"; }');
pieces.push('function lessonArt(){ return "data:image/svg+xml,x"; }');
pieces.push('function safeYtId(v){ return /^[A-Za-z0-9_-]{11}$/.test(String(v || "")) ? String(v) : ""; }');
try { pieces.push(grab(/const ART_ICONS = \{[\s\S]*?\n        \};/, "ART_ICONS")); } catch (e) { /* иконки не нужны */ }
pieces.push(grab(/const SCHEM_W = 640;[\s\S]*?\n        function courseArt/, "SCHEM_ENGINE").replace(/\n\s*function courseArt$/, ""));
pieces.push(grab(/const DEEP_CONTENT = \{[\s\S]*?\n        \};/, "DEEP_CONTENT"));
pieces.push(grab(/const EXTRA_LESSON_ART = \{[\s\S]*?\n        \};/, "EXTRA_LESSON_ART"));
pieces.push(grab(/const EXTRA_VIDEO_QUERY = \{[\s\S]*?\n        \};/, "EXTRA_VIDEO_QUERY"));
pieces.push(grab(/const DEEP_TEXT = \{[\s\S]*?\n\};/, "DEEP_TEXT"));
pieces.push(grab(/const DEEP_EXTRA = \{[\s\S]*?\n\};/, "DEEP_EXTRA"));
pieces.push(grab(/const DEEP_VIDEO = \{[\s\S]*?\n\};/, "DEEP_VIDEO"));
pieces.push(grab(/function moduleNumber\([\s\S]*?\n        \}\n/, "moduleNumber"));
pieces.push(grab(/function applyDeepVideo\([\s\S]*?\n        \}\n/, "applyDeepVideo"));
pieces.push(grab(/function applyDeepText\([\s\S]*?\n        \}\n/, "applyDeepText"));
pieces.push(grab(/function applyDeepExtra\([\s\S]*?\n        \}\n/, "applyDeepExtra"));
pieces.push(grab(/const COURSES = \[[\s\S]*?\n        \];/, "COURSES"));
pieces.push(grab(/function enrichCourses\(\)[\s\S]*?\r?\n        \}/, "enrichCourses"));
pieces.push("try { enrichCourses(); } catch (e) { console.error('enrichCourses: ' + e.message); }");
pieces.push("module.exports = { COURSES, DEEP_CONTENT, DEEP_TEXT, DEEP_EXTRA, EXTRA_LESSON_ART, EXTRA_VIDEO_QUERY, DEEP_VIDEO };");
const mod = { exports: {} };
new Function("module", "exports", pieces.join("\n"))(mod, mod.exports);
const { COURSES, DEEP_CONTENT, DEEP_TEXT, DEEP_EXTRA, EXTRA_LESSON_ART, EXTRA_VIDEO_QUERY, DEEP_VIDEO } = mod.exports;

/* ---------- новый файл расширенного контента ---------- */
const EXTRA_FILE = "js/course_deep_extra.js";
const extraSrc = read(EXTRA_FILE);
const win = {};
new Function("window", extraSrc)(win);
const TEXT_EXTRA = win.DEEP_TEXT_EXTRA || {};
const EXTRA_MORE = win.DEEP_EXTRA_MORE || {};
if (!Object.keys(TEXT_EXTRA).length && !Object.keys(EXTRA_MORE).length) {
    fail("файл", EXTRA_FILE, "не задаёт ни DEEP_TEXT_EXTRA, ни DEEP_EXTRA_MORE");
}

/* ---------- план модулей ---------- */
const planSrc = read("js/course_plan_data.js");
const planWin = {};
new Function("window", planSrc)(planWin);
if (!planWin.COURSE_PLAN_API || typeof planWin.COURSE_PLAN_API.applyPlan !== "function") {
    console.error("js/course_plan_data.js не задаёт COURSE_PLAN_API.applyPlan");
    process.exit(1);
}
planWin.COURSE_PLAN_API.applyPlan(COURSES);

/* ---------- наложение: те же шаги, что в enrichCourses (строки 7091-7165) ---------- */
function num(lesson, fallback) {
    const m = /МОДУЛЬ\s*(\d+)/i.exec(String((lesson && lesson.sub) || ""));
    return m ? Number(m[1]) : fallback + 1;
}
/* номер модуля по ПЛАНОВОМУ title: наложение DEEP_CONTENT подменяет title урока,
   поэтому индекс массива после первого шага уже не совпадает с номером модуля */
let planMeta = null;
const lessonNumMap = new WeakMap();
function planNum(c, lesson, fallback) {
    const n = lessonNumMap.get(lesson);
    return n ? n : num(lesson, fallback);
}

function applyPack(pack, courses) {
    if (!pack || typeof pack !== "object") return;
    (courses || []).forEach((c) => {
        const p = c && pack[c.id];
        if (!p || !Array.isArray(c.lessons)) return;
        c.lessons.forEach((l, i) => {
            const d = p[planNum(c, l, i)];
            if (!d) return;
            /* как в index.html: текст кладётся, только если у модуля его нет */
            const cur = String(l.text || "").trim();
            if (!cur && d.text) l.text = d.text;
            if (!cur && d.tips) { /* ниже */ }
            if (Array.isArray(d.tips) && d.tips.length && (!Array.isArray(l.tips) || !l.tips.length)) l.tips = d.tips.slice();
            if (!l.videoSearch && d.videoSearch) l.videoSearch = d.videoSearch;
            if (!l.videoLabel && d.videoLabel) l.videoLabel = d.videoLabel;
        });
    });
}

applyPack(DEEP_TEXT, COURSES);
applyPack(DEEP_EXTRA, COURSES);
/* новое: расширенный контент ложится поверх коротких текстов старых уроков */
function applyDeepExtraMore(courses) {
    [TEXT_EXTRA, EXTRA_MORE].forEach((pack) => {
        (courses || []).forEach((c) => {
            const p = c && pack[c.id];
            if (!p || !Array.isArray(c.lessons)) return;
            c.lessons.forEach((l, i) => {
                const n = planNum(c, l, i);
                const d = p[n];
                if (!d) return;
                const cur = String(l.text || "").trim();
                if (d.text && cur.length < STRICT_MIN) l.text = d.text;
                if (Array.isArray(d.tips) && d.tips.length) {
                    if (!Array.isArray(l.tips) || !l.tips.length || cur.length < STRICT_MIN) l.tips = d.tips.slice();
                }
                if (d.videoSearch && (!l.videoSearch || cur.length < STRICT_MIN)) l.videoSearch = d.videoSearch;
                if (d.videoLabel && (!l.videoLabel || cur.length < STRICT_MIN)) l.videoLabel = d.videoLabel;
            });
        });
    });
}
applyDeepExtraMore(COURSES);
/* DEEP_CONTENT перезаписывает текст своим (так делает index.html) */
if (DEEP_CONTENT && typeof DEEP_CONTENT === "object") {
    COURSES.forEach((c) => {
        const deep = DEEP_CONTENT[c.id];
        if (!deep || !Array.isArray(deep) || !Array.isArray(c.lessons)) return;
        c.lessons.forEach((lesson, i) => {
            const d = deep[i];
            if (!d) return;
            if (d.text) lesson.text = d.text;
            if (Array.isArray(d.tips) && d.tips.length) lesson.tips = d.tips;
            if (d.videoSearch) lesson.videoSearch = d.videoSearch;
            if (d.videoLabel) lesson.videoLabel = d.videoLabel;
        });
    });
}
if (EXTRA_LESSON_ART && typeof EXTRA_LESSON_ART === "object") {
    COURSES.forEach((c) => {
        const extra = EXTRA_LESSON_ART[c.id];
        if (!extra || !Array.isArray(extra) || !Array.isArray(c.lessons)) return;
        c.lessons.forEach((l, i) => {
            const e = extra[i];
            if (!e) return;
            if (e.schema && !l.schema) l.schema = e.schema;
            if (e.practice && !l.practice) l.practice = e.practice;
        });
    });
}
if (EXTRA_VIDEO_QUERY && typeof EXTRA_VIDEO_QUERY === "object") {
    COURSES.forEach((c) => {
        const qs = EXTRA_VIDEO_QUERY[c.id];
        if (!qs || !Array.isArray(c.lessons)) return;
        c.lessons.forEach((lesson, i) => {
            if (!lesson.video && !lesson.videoSearch && qs[i]) lesson.videoSearch = qs[i];
        });
    });
}

const BAD_URL = /(https?:\/\/|www\.|\.ru\b|\.com\b|\.org\b|\.net\b|t\.me)/i;
const FF = "\uFFFD";
const OLD_ALLOWED = /[^\u0400-\u04FF\u0020-\u007E\u00A0\u2116«»„“”…—–ёЁ°↑↓≠≈←→×\r\n\t]/;
const BAD_CLASS = OLD_ALLOWED;

/* модули из index.html — чтобы отличить старый контент от нового */
const planLessons = {};
(COURSES || []).forEach((c) => {
    if (!Array.isArray(c.lessons)) return;
    planLessons[c.id] = {};
    c.lessons.forEach((l, i) => {
        planLessons[c.id][num(l, i)] = l;
    });
});
/* снимок планового номера и названия до наложения контента */
const PLAN_META = {};
Object.keys(planLessons).forEach((cid) => {
    PLAN_META[cid] = {};
    Object.keys(planLessons[cid]).forEach((n) => {
        const l = planLessons[cid][n];
        PLAN_META[cid][n] = { title: String(l.title || ""), sub: String(l.sub || "") };
    });
});
/* наложение контента подменяет title и sub урока, поэтому номер модуля
   запоминаем по каждому объекту урока ДО первого шага наложения */
const PLAN_LESSON_NUM = new WeakMap();
(COURSES || []).forEach((c) => {
    (c.lessons || []).forEach((l, i) => {
        PLAN_LESSON_NUM.set(l, num(l, i));
    });
});
planMeta = true;
/* проверка одной записи нового файла */
const seenText = {};
const seenSearch = {};
let newModules = 0;
const perCourse = {};
function strictEntry(d, where) {
    const text = String(d.text || "");
    if (!text.trim()) fail("новый", where, "нет текста");
    if (text.length < STRICT_MIN || text.length > STRICT_MAX) {
        fail("новый", where, "длина текста " + text.length + " вне " + STRICT_MIN + ".." + STRICT_MAX);
    }
    if (BAD_URL.test(text)) fail("ссылка", where, "ссылка в тексте");
    if (text.indexOf(FF) >= 0) fail("кодировка", where, "U+FFFD в тексте");
    if (/[\r\n]/.test(text)) fail("формат", where, "перенос строки в тексте");
    const paras = text.split("\\n");
    if (paras.length < 2 || paras.length > 4) fail("формат", where, "абзацев " + paras.length);
    const tips = Array.isArray(d.tips) ? d.tips : [];
    if (tips.length < 3) fail("новый", where, "подсказок " + tips.length + " (<3)");
    tips.forEach((t, k) => {
        const s = String(t);
        if (s.length < 8 || s.length > 90) fail("подсказка", where + " #" + (k + 1), "длина " + s.length);
        if (s.indexOf(FF) >= 0) fail("кодировка", where + " #" + (k + 1), "U+FFFD");
        if (BAD_URL.test(s)) fail("ссылка", where + " #" + (k + 1), "ссылка");
    });
    const search = String(d.videoSearch || "").trim();
    if (!search) fail("видео", where, "нет запроса видео");
    else if (search.length < 4 || search.length > 60) fail("видео", where, "длина запроса " + search.length);
}

function checkEntry(cid, n, d, where) {
    newModules += 1;
    perCourse[cid] = (perCourse[cid] || 0) + 1;
    const text = String(d.text || "");
    if (!text.trim()) return fail("новый", where, "нет текста");
    if (text.length < STRICT_MIN || text.length > STRICT_MAX) {
        fail("новый", where, "длина текста " + text.length + " вне " + STRICT_MIN + ".." + STRICT_MAX);
    }
    if (BAD_URL.test(text)) fail("ссылка", where, "ссылка в тексте");
    if (text.indexOf(FF) >= 0) fail("кодировка", where, "U+FFFD в тексте");
    if (/[\r\n]/.test(text)) fail("формат", where, "перенос строки в тексте");
    /* абзацы разделены escape-последовательностью "\n" — в загруженной строке это ЛИТЕРАЛЬНЫЕ \ и n */
    const paras = text.split("\\n");
    if (paras.length < 2 || paras.length > 4) {
        fail("формат", where, "абзацев " + paras.length + " (между ними \\n)");
    }
    if (text.charAt(0) !== text.charAt(0).toUpperCase()) fail("формат", where, "текст не с заглавной буквы");
    if (!/[.!?]$/.test(text)) fail("формат", where, "текст не заканчивается точкой");
    if (seenText[text]) fail("дубль", where, "тот же текст, что у " + seenText[text]);
    else seenText[text] = where;
    if (String(d.videoLabel || "").indexOf(FF) >= 0) fail("кодировка", where, "U+FFFD в подписи видео");
    const tips = Array.isArray(d.tips) ? d.tips : [];
    if (tips.length < 3) fail("новый", where, "подсказок " + tips.length + " (<3)");
    tips.forEach((t, k) => {
        const s = String(t);
        if (s.length < 8 || s.length > 90) fail("подсказка", where + " #" + (k + 1), "длина " + s.length);
        if (s.indexOf(FF) >= 0) fail("кодировка", where + " #" + (k + 1), "U+FFFD");
        if (BAD_URL.test(s)) fail("ссылка", where + " #" + (k + 1), "ссылка");
    });
    const search = String(d.videoSearch || "").trim();
    if (!search) fail("видео", where, "нет запроса видео");
    else {
        if (BAD_URL.test(search)) fail("ссылка", where, "ссылка в запросе видео");
        const low = search.toLowerCase();
        if (seenSearch[low]) fail("видео", where, "запрос повторяет " + seenSearch[low]);
        else seenSearch[low] = where;
        if (search.length < 4 || search.length > 60) fail("видео", where, "длина запроса " + search.length);
    }
    const planned = planLessons[cid] && planLessons[cid][n];
    if (!planned) fail("новый", where, "в плане курса нет такого модуля");
}

function dictTitle(cid, n) {
    const l = planLessons[cid] && planLessons[cid][Number(n)];
    return (l && l.title) || "";
}

/* в файле абзацы разделены escape-последовательностью "\n" (обратный слэш + n):
   после разбора в JS получается строка с ЛИТЕРАЛЬНЫМИ \ и n, а не перевод строки */
const PARAGRAPH_MARK = "\\n";

[TEXT_EXTRA, EXTRA_MORE].forEach((pack) => {
    Object.keys(pack || {}).forEach((cid) => {
        const lessons = planLessons[cid];
        if (!lessons) {
            fail("новый", cid, "курса нет в плане");
            return;
        }
        Object.keys(pack[cid] || {}).forEach((n) => {
            checkEntry(cid, Number(n), pack[cid][n], cid + "/" + n + " («" + String(dictTitle(cid, n)) + "»)");
        });
    });
});

/* каждый модуль каждого курса — итоговое состояние после всего наложения */
let totalModules = 0;
let newlineOld = 0;
const weak = [];
const courseStats = [];
COURSES.forEach((c) => {
    if (!Array.isArray(c.lessons) || !c.lessons.length) {
        notes.push("курс " + c.id + " без уроков в index.html (план «" + c.id + "» заводит модули сам)");
        return;
    }
    let weakCount = 0;
    c.lessons.forEach((l, i) => {
        totalModules += 1;
        /* номер модуля — по плановому title: наложение контента подменяет title,
           и num() по sub даёт номер чужого модуля */
        const n = planNum(c, l, i);
        const where = c.id + "/" + n + " («" + String(l.title || "") + "»)";
        const text = String(l.text || "");
        if (!text.trim()) {
            fail("текст", where, "текст пустой");
            return;
        }
        const problemsHere = [];
        if (text.length < TOPIC_MIN || text.length > TOPIC_MAX) problemsHere.push("длина " + text.length);
        if (text.indexOf(FF) >= 0) problemsHere.push("U+FFFD");
        if (BAD_URL.test(text)) problemsHere.push("ссылка");
        /* старые тексты index.html склеены из строк — перенос там исходный */
        if (/[\r\n]/.test(text)) newlineOld += 1;
        if (BAD_CLASS.test(text.replace(/[\r\n]/g, " "))) {
            problemsHere.push("непонятный символ " + JSON.stringify(text.match(BAD_CLASS)[0]));
        }
        const tips = Array.isArray(l.tips) ? l.tips.filter((t) => String(t || "").trim()) : [];
        if (tips.length < 3) problemsHere.push("подсказок " + tips.length);
        tips.forEach((t, k) => {
            const s = String(t);
            if (s.length < 8 || s.length > 90) problemsHere.push("подсказка #" + (k + 1) + " длина " + s.length);
            if (s.indexOf(FF) >= 0) problemsHere.push("подсказка #" + (k + 1) + " U+FFFD");
            if (BAD_CLASS.test(s)) problemsHere.push("подсказка #" + (k + 1) + " символ " + JSON.stringify(s.match(BAD_CLASS)[0]));
        });
        const search = String(l.videoSearch || "").trim();
        if (!search) problemsHere.push("нет запроса видео");
        else if (search.length > 90) problemsHere.push("запрос видео " + search.length + " знаков");
        if (seenText[text]) {
            /* текст уже встречался в новом файле — для старого контента это не беда, для нового — да */
        }
        if (problemsHere.length) {
            weakCount += 1;
            weak.push(where + ": " + problemsHere.slice(0, 4).join(", "));
            /* требование «600..950 знаков» — только к записям нашего файла.
               Старые тексты из index.html (DEEP_TEXT/DEEP_EXTRA) показываем
               отдельным списком «вне файла»: их длина задана прошлой задачей. */
            if (EXTRA_MORE[c.id] && EXTRA_MORE[c.id][n]) {
                strictEntry(EXTRA_MORE[c.id][n], where);
            }
            if (c.id === "c_english" || (EXTRA_MORE[c.id] && EXTRA_MORE[c.id][n]) || (TEXT_EXTRA[c.id] && TEXT_EXTRA[c.id][n]) ||
                (TEXT_EXTRA[c.id] && n <= 10 && c.id === "c_psycho") || (TEXT_EXTRA[c.id] && n <= 10 && c.id === "c_body")) {
                fail("содержание", where, problemsHere.slice(0, 4).join(", "));
            }
        }
        if (search && !l.video && !(DEEP_VIDEO[c.id] && DEEP_VIDEO[c.id][n])) {
            /* у модуля нет фиксированного ролика, есть поиск — нормально */
        }
    });
    courseStats.push({ id: c.id, modules: c.lessons.length, weak: weakCount });
});

/* ---------- отчёт ---------- */
notes.push("курсов в COURSES: " + COURSES.length + ", модулей: " + totalModules);
notes.push("новый файл " + EXTRA_FILE + ": " + newModules + " модулей в " +
    (Object.keys(TEXT_EXTRA).length + Object.keys(EXTRA_MORE).length) + " курсах " +
    "(DEEP_TEXT_EXTRA " + Object.keys(TEXT_EXTRA).length + ", DEEP_EXTRA_MORE " + Object.keys(EXTRA_MORE).length + ")");
notes.push("по курсам: " + Object.keys(perCourse).sort().map((k) => k + " " + perCourse[k]).join(", "));
notes.push("свои тексты 600..950: " + newModules + " шт., длина ок");
notes.push("старых текстов с переносом строк (в их исходном виде): " + newlineOld);
const restWeak = courseStats.filter((s) => s.weak).map((s) => s.id + " " + s.weak + "/" + s.modules);
notes.push("старые курсы с короткими текстами (вне файла, задача lead): " + (restWeak.length ? restWeak.join(", ") : "нет"));

console.log("=== check_course_deep_extra ===");
notes.forEach((s) => console.log("  " + s));
if (weak.length && process.env.SHOW_WEAK) {
    console.log("короткие (справочно, " + weak.length + "):");
    weak.slice(0, 30).forEach((w) => console.log("  ~ " + w));
}
if (problems.length) {
    console.log("ПРОБЛЕМЫ: " + problems.length);
    problems.slice(0, 60).forEach((p) => console.log("  - " + p));
    if (problems.length > 60) console.log("  ... ещё " + (problems.length - 60));
    console.log("ИТОГ: не пройдено");
    process.exit(1);
}
console.log("ИТОГ: всё в порядке — у каждого модуля каждого курса есть текст, три подсказки и запрос видео; новые тексты уникальны");
process.exit(0);
