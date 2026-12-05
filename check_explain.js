/* ============================================================
   CHECK_EXPLAIN.JS — проверка модуля «Объясни как ребёнку»
   Запуск: node check_explain.js   (exit 0 при успехе)
   Что проверяем: 10+ кейсов покрытия понятий, честные пороги
   <30% «мало похоже» / 30-70% «частично» / >70% «хорошо»,
   экранирование введённого текста, отсутствие внешних URL, устойчивость к мусору.
   Фейковый DOM — тот же, что в check_new_modules.js.
   ============================================================ */
"use strict";

const vm = require("vm");
const path = require("path");
const fs = require("fs");
const JS_DIR = path.join(__dirname, "..", "life-os-frontend", "js");

/* ------------------------------------------------------------------ */
/* фейковый DOM (тот же приём, что в check_new_modules.js)             */
/* ------------------------------------------------------------------ */
function makeDom() {
  function makeEl(tag) {
    const el = {
      tagName: (tag || "div").toUpperCase(),
      children: [],
      style: {},
      dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      attributes: {},
      _html: "",
      get innerHTML() { return this._html; },
      set innerHTML(v) { this._html = String(v); },
      get outerHTML() { return this._html; },
      textContent: "",
      value: "",
      checked: false,
      files: [],
      firstChild: null,
      parentNode: null,
      setAttribute(k, v) { this.attributes[k] = v; },
      getAttribute(k) { return this.attributes[k] ?? null; },
      removeAttribute(k) { delete this.attributes[k]; },
      appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
      insertBefore(c) { this.children.unshift(c); c.parentNode = this; return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
      replaceChildren() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener(type, fn) { (this.__listeners = this.__listeners || {})[type] = fn; },
      removeEventListener() {},
      focus() {},
      blur() {},
      click() {},
      closest() { return null; },
      insertAdjacentHTML() {},
      scrollTo() {},
      scrollIntoView() {},
      getBoundingClientRect() { return { top: 0, left: 0, width: 300, height: 200 }; },
      getContext() { return null; },
      play() {},
      pause() {},
    };
    return el;
  }

  const head = makeEl("head");
  const body = makeEl("body");
  const sections = {};
  ["home", "courses", "arena", "profile", "health", "coach", "records", "vocab", "finance"].forEach(v => {
    const s = makeEl("section");
    s.id = "view-" + v;
    sections[v] = s;
    body.appendChild(s);
  });

  const document = {
    head,
    body,
    documentElement: makeEl("html"),
    createElement: makeEl,
    createTextNode: (t) => ({ textContent: t }),
    getElementById(id) {
      const panelIds = { "health2-panel": "health", "finance-panel": "finance", "vocab-panel": "vocab" };
      if (panelIds[id]) return sections[panelIds[id]]._panel || null;
      return sections[String(id).replace("view-", "")] || null;
    },
    querySelector(sel) {
      if (sel.startsWith("#view-")) return sections[sel.slice(6)] || null;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    readyState: "complete",
  };
  ["finance", "vocab", "health"].forEach(v => {
    const sec = sections[v];
    sec.appendChild(makeEl("div"));
    const panel = makeEl("div");
    panel.parentNode = sec;
    sec._panel = panel;
  });
  return { document, window: {}, head, body, sections };
}

/* ------------------------------------------------------------------ */
/* состояние приложения                                               */
/* ------------------------------------------------------------------ */
function makeState() {
  const today = todayIsoOf(new Date());
  function back(n) {
    const d = new Date(Date.parse(today + "T12:00:00Z"));
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
  }
  return {
    username: "ТЕСТ",
    streak: 3,
    sfx: true,
    stats: { mind: { xp: 120 }, body: { xp: 80 }, inner_state: { xp: 60 }, career: { xp: 40 }, connections: { xp: 20 } },
    health: { sex: "m", age: "32", height: "178", weight: "78", lung: null },
    bpLog: [],
    sleepLog: [{ bed: "23:30", wake: "07:00", quality: 4, hours: 7.5, date: back(1) }],
    records: {},
    recordHistory: [],
    interests: [],
    work: "",
    quests: { date: "", done: [], claimed: false },
    achievements: [],
    courseProgress: {},
    watchedVideos: {},
    completedCourses: [],
    skills: [],
    habitLog: [],
    habits: [],
    moodLog: [],
    diary: [],
    modules: {},
  };
}

function todayIsoOf(d) {
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return y + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
}

/* ------------------------------------------------------------------ */
/* песочница: один JS-модуль фронтенда                                */
/* ------------------------------------------------------------------ */
function makeLoad(fileName) {
  return function load(stateValue) {
    const dom = makeDom();
    const sandbox = {
      document: dom.document,
      console: { log() {}, warn() {}, error() {}, info() {} },
      setTimeout: (fn) => { try { fn(); } catch (e) {} return 0; },
      clearTimeout() {},
      setInterval() { return 0; },
      clearInterval() {},
      requestAnimationFrame() { return 0; },
      cancelAnimationFrame() {},
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      navigator: { userAgent: "node", language: "ru" },
      location: { origin: "https://example.test", href: "https://example.test/" },
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error,
      Promise, Map, Set, Symbol, parseInt, parseFloat, isFinite, isNaN,
      encodeURIComponent, decodeURIComponent,
      alert() {},
      confirm: () => true,
      prompt: () => ""
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.self = sandbox;
    sandbox.__MODULES = {};
    sandbox.state = stateValue === undefined ? makeState() : stateValue;
    sandbox.saveState = function () { sandbox.__saved = (sandbox.__saved || 0) + 1; };
    sandbox.showToast = function () { sandbox.__toasts = (sandbox.__toasts || 0) + 1; };
    sandbox.escHtml = function (s) {
      return String(s == null ? "" : s)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    };
    sandbox.todayKey = () => todayIsoOf(new Date());
    sandbox.switchView = function () {};
    sandbox.renderAll = function () {};
    sandbox.switchToTab = function () {};
    vm.createContext(sandbox);
    let error = null;
    try {
      const src = fs.readFileSync(path.join(JS_DIR, fileName), "utf8");
      vm.runInContext(src, sandbox, { filename: fileName });
    } catch (e) {
      error = e;
    }
    return { sb: sandbox, error, dom, st: sandbox.state };
  };
}

function hasExternal(html) {
  const h = String(html || "");
  if (/https?:\/\//i.test(h)) return true;
  if (/<script\s+[^>]*src=/i.test(h)) return true;
  if (/\bnew\s+Function\b|\beval\s*\(/.test(h)) return true;
  if (/@import/i.test(h)) return true;
  return false;
}

/* ------------------------------------------------------------------ */
/* отчётность                                                         */
/* ------------------------------------------------------------------ */
let passed = 0;
let failed = 0;
const failures = [];

function check(name, ok, detail) {
  if (ok) {
    passed++;
    console.log("  ok   " + name);
  } else {
    failed++;
    failures.push(name);
    console.log("  FAIL " + name + (detail === undefined ? "" : "  -> " + String(detail)));
  }
}

const XSS2 = '<script>alert(1)</script>';

function summary(title) {
  console.log("");
  console.log("--------------------------------------------------");
  if (failed === 0) {
    console.log(title + " — ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (" + passed + ")");
    process.exit(0);
  } else {
    console.log(title + ": ПРОВАЛЕНО " + failed + " из " + (passed + failed));
    failures.forEach(f => console.log("  - " + f));
    process.exit(1);
  }
}

const loadExplain = makeLoad("explain.js");

function val(key) {
    const E = loadExplain().sb.ExplainModule;
    return E && E._ui ? E._ui[key] : null;
}
const XSS = "<img src=\"x\" onerror=\"alert(1)\">";

/* ---------- 1. загрузка и API ---------- */
console.log("=== 1. загрузка и API ===");
const r1 = loadExplain();
check("explain.js загружается без исключения", !r1.error, r1.error);
let E1 = r1.sb.ExplainModule;
check("window.ExplainModule выставлен", !!E1);
check("API: render", E1 && typeof E1.render === "function");
check("API: onEnter", E1 && typeof E1.onEnter === "function");
check("API: check", E1 && typeof E1.check === "function");
const QN = E1 && E1.QUESTIONS && typeof E1.QUESTIONS === "object" ? Object.keys(E1.QUESTIONS).length : 0;
check("API: QUESTIONS (>= 10 вопросов)", QN >= 10, QN);
check("вопрос для урока — непустая строка", E1 && typeof E1.QUESTIONS["c_meditation"] === "string" && E1.QUESTIONS["c_meditation"].length > 20);
check("API: normalizeState", E1 && typeof E1.normalizeState === "function");
check("API: _ui", E1 && !!E1._ui);
check("render() не бросает", (function () { try { E1.render(); return true; } catch (e) { return false; } })());

/* ---------- 2. тема: ключевые понятия ---------- */
console.log("");
console.log("=== 2. ключевые понятия темы ===");
E1.setTopic({ courseId: "c_meditation", lessonId: 1, title: "Медитация: что это на самом деле" });
const T1 = { courseId: "c_meditation", lessonId: 1, title: "Медитация: что это на самом деле" };
const T2 = { courseId: "c_habits", lessonId: 1, title: "Как устроена привычка" };
const T3 = { courseId: "c_habits", lessonId: 2, title: "Минимальный шаг" };
const T4 = { courseId: "c_english", lessonId: 1, title: "Алфавит и звуки" };
[T1, T2, T3, T4].forEach(function (t, i) {
    const topic = E1.setTopic(t);
    const keys = (topic && topic.keys) || [];
    check("тема " + (i + 1) + " даёт 3+ ключевых понятия", keys.length >= 3, keys.join(","));
    check("тема " + (i + 1) + ": понятия уникальны", (function () {
        const seen = {};
        for (let k = 0; k < keys.length; k++) {
            if (seen[keys[k]]) return false;
            seen[keys[k]] = 1;
        }
        return true;
    })());
    check("тема " + (i + 1) + ": есть наводящий вопрос", typeof topic.question === "string" && topic.question.length > 10);
});

/* ---------- 3. нормализация и основы слов ---------- */
console.log("");
console.log("=== 3. нормализация текста и основы слов ===");
const words = E1.norm("Ёжик, ВНИМАНИЕМ! Мысль — это не факт.");
check("ё -> е: в тексте нет буквы ё", words.indexOf("ёжик") < 0, words.join(","));
check("нижний регистр и без пунктуации", words.join(",") === "ежик,вниманием,мысль,это,не,факт", words.join(","));
check("основа «вниманием» = основа «внимание»", E1.stem("вниманием") === E1.stem("внимание"), E1.stem("вниманием") + "/" + E1.stem("внимание"));
check("основа «привычки» = основа «привычка»", E1.stem("привычки") === E1.stem("привычка"));
check("основа «фокуса» = основа «фокус»", E1.stem("фокуса") === E1.stem("фокус"));
check("основа «мыслями» = основа «мысль»", E1.stem("мыслями") === E1.stem("мысль"), E1.stem("мыслями") + "/" + E1.stem("мысль"));

/* ---------- 4. 10+ кейсов покрытия ---------- */
console.log("");
console.log("=== 4. кейсы покрытия (10+) ===");
const CASE = [
    { name: "пустой текст", topic: T1, text: "", min: 0, max: 0, verdict: "мало" },
    { name: "только пробелы и знаки", topic: T1, text: "   ... ,, !!!   ", min: 0, max: 0, verdict: "мало" },
    { name: "чужие слова (кулинария)", topic: T1, text: "Сегодня я испёк пирог с яблоками и посыпал его корицей.", min: 0, max: 0, verdict: "мало" },
    { name: "одно понятие из трёх", topic: T1, text: "Медитация помогает держать внимание.", min: 30, max: 40, verdict: "частично" },
    { name: "два понятия из трёх", topic: T1, text: "Медитация - это работа с вниманием, замечаешь мысли.", min: 60, max: 70, verdict: "частично" },
    { name: "точное объяснение", topic: T1, text: "Медитация - это тренировка фокуса и внимания: ты замечаешь, что ушёл в мысли, и возвращаешь внимание.", min: 95, max: 100, verdict: "хорошо" },
    { name: "другие формы слов", topic: T1, text: "Медитацией называют тренировку внимания и фокуса: мыслями мы отвлекаемся, а вниманием возвращаемся.", min: 95, max: 100, verdict: "хорошо" },
    { name: "одно слово — не объяснение", topic: T1, text: "Внимание", min: 0, max: 40, verdict: "мало" },
    { name: "тема привычки, точное", topic: T2, text: "Привычка состоит из сигнала, действия и награды: это петля, которая закрепляет поведение.", min: 90, max: 100, verdict: "хорошо" },
    { name: "тема привычки, чужие слова", topic: T2, text: "Мне нравится гулять по парку и смотреть на птиц.", min: 0, max: 34, verdict: "мало" },
    { name: "тема минимального шага, точное", topic: T3, text: "Минимальный шаг — это маленькая привычка на две минуты.", min: 45, max: 70, verdict: "частично" },
    { name: "тема английского, точное", topic: T4, text: "В английском алфавите есть звуки и буквы, которые часто пишутся не так, как звучат.", min: 80, max: 100, verdict: "хорошо" },
    { name: "ё/е не мешает", topic: T1, text: "Медитация — ёмкое слово: фокус, внимание, мысли.", min: 95, max: 100, verdict: "хорошо" }
];
let caseFail = 0;
CASE.forEach(function (c) {
    const res = E1.check(c.text, c.topic);
    const pct = res && typeof res.pct === "number" ? res.pct : -1;
    const v = String(res && res.verdict || "").toLowerCase();
    const want = c.verdict === "мало" ? "мало похоже" : (c.verdict === "частично" ? "частично" : "хорошо");
    const ok = pct >= c.min && pct <= c.max && v.indexOf(want) === 0;
    if (!ok) caseFail++;
    check("кейс «" + c.name + "»: " + pct + "% «" + (res && res.verdict) + "»", ok, "ждали " + c.min + "-" + c.max + "% «" + want + "»");
});
check("все 13 кейсов отработали", CASE.length >= 13, CASE.length);

/* ---------- 5. честные пороги ---------- */
console.log("");
console.log("=== 5. честные пороги ===");
const TH = E1.THRESHOLDS || {};
check("порог «мало похоже» = 30", TH.low === 30, TH.low);
check("порог «хорошо» = 70", TH.good === 70, TH.good);
function verdictFor(pct) {
    const res = E1._verdict ? E1._verdict(pct) : null;
    return res && res.word ? res.word : String(res);
}
check("verdict(29) = мало похоже", verdictFor(29) === "Мало похоже", verdictFor(29));
check("verdict(30) = частично", verdictFor(30) === "Частично", verdictFor(30));
check("verdict(70) = частично", verdictFor(70) === "Частично", verdictFor(70));
check("verdict(71) = хорошо", verdictFor(71) === "Хорошо", verdictFor(71));
check("check возвращает honest flag (не хватает слов)", (function () {
    const res = E1.check("внимание", T1);
    return res && res.pct <= 40 && res.ok === false;
})());

/* ---------- 6. что показать пользователю ---------- */
console.log("");
console.log("=== 6. подсказки: пропущенные понятия и образец ===");
const mid = E1.check("Медитация помогает держать внимание.", T1);
check("есть список найденных понятий", Array.isArray(mid.found) && mid.found.length >= 1, mid.found);
check("есть список пропущенных понятий", Array.isArray(mid.missing) && mid.missing.length >= 1, mid.missing);
check("найденные + пропущенные = все понятия", (mid.found.length + mid.missing.length) >= 3, mid.found.length + "+" + mid.missing.length);
check("есть образец хорошего объяснения", typeof mid.sample === "string" && mid.sample.length > 20, mid.sample && mid.sample.slice(0, 40));
check("образец содержит пропущенные понятия", (function () {
    const low = mid.sample.toLowerCase();
    return mid.missing.every(function (k) { return low.indexOf(k.toLowerCase()) >= 0; });
})());
check("есть наводящий вопрос", typeof mid.question === "string" && mid.question.length > 10);
const good = E1.check("Медитация - это тренировка фокуса и внимания: ты замечаешь, что ушёл в мысли, и возвращаешь внимание.", T1);
check("при хорошем ответе пропущенных нет", good.missing.length === 0, good.missing);
check("при хорошем ответе ok = true", good.ok === true);
check("похвала за хорошее объяснение", typeof good.praise === "string" && good.praise.length > 10, good.praise);

/* ---------- 7. экранирование ---------- */
console.log("");
console.log("=== 7. экранирование пользовательского текста ===");
const rX = loadExplain();
const EX = rX.sb.ExplainModule;
const ER = E1;
check("сам текст с тегом модуль не ломает", (function () { try { EX.check(XSS + " внимание фокус", T1); return true; } catch (e) { return false; } })());
EX._ui.text = XSS + " внимание фокус";
EX.normalizeState({ modules: { explain: { text: EX._ui.text, courseId: "c_habits", lessonId: 2 } } });
const hostX = { innerHTML: "" };
EX.render(hostX);
const htmlX = String(hostX.innerHTML || "");
check("сырой <img onerror> не попал в html", htmlX.indexOf("onerror=\"alert(1)\"") < 0);
check("текст экранирован (&lt;img)", /&lt;img/i.test(htmlX), String(htmlX).slice(0, 120));
check("мусор в bestBy не роняет normalizeState", (function () { try { EX.normalizeState({ modules: { explain: { bestBy: { "<b>": -5 } } } }); return true; } catch (e) { return false; } })());

/* ---------- 8. render ---------- */
console.log("");
console.log("=== 8. экран модуля ===");
const hostR = { innerHTML: "" };
try { ER.render(hostR); } catch (e) { hostR.__err = e; }
const htmlR = String(hostR.innerHTML || "");
check("render() даёт html", htmlR.length > 200, htmlR.length);
check("есть SVG-кольцо покрытия", /<svg/.test(htmlR) && /circle/.test(htmlR));
check("есть анимация кольца", /exring|dashoffset|stroke-dasharray/i.test(htmlR));
check("есть textarea для объяснения", /<textarea/.test(htmlR));
check("есть кнопка «проверить»", /data-exact="check"/.test(htmlR));
check("есть поле ввода текста data-exin", /data-exin="text"/.test(htmlR));
check("уважается prefers-reduced-motion", /prefers-reduced-motion/.test(htmlR));


/* ---------- 9. мусорные состояния ---------- */
console.log("");
console.log("=== 9. мусорные state ===");
const GARBAGE = [null, undefined, {}, { modules: null }, { modules: { explain: null } }, { modules: { explain: { text: 42, courseId: {}, lessonId: "abc", bestBy: [] } } }];
GARBAGE.forEach(function (g, i) {
    const res = loadExplain(g);
    const okLoad = !res.error;
    let okDraw = true;
    try {
        if (res.sb.ExplainModule && typeof res.sb.ExplainModule.onEnter === "function") res.sb.ExplainModule.onEnter();
        if (res.sb.ExplainModule && typeof res.sb.ExplainModule.render === "function") res.sb.ExplainModule.render();
    } catch (e) { okDraw = false; }
    check("мусорный state #" + i + " не роняет модуль", okLoad && okDraw, res.error && String(res.error));
});

/* ---------- 10. без внешних ресурсов ---------- */
console.log("");
console.log("=== 10. без внешних ресурсов ===");
const src = fs.readFileSync(path.join(JS_DIR, "explain.js"), "utf8");
check("в explain.js нет http(s)://", src.indexOf("http://") < 0 && src.indexOf("https://") < 0);
check("в explain.js нет <script src>", !/<script[^>]+src=/i.test(src));
check("в explain.js нет eval/new Function/document.write", !/\beval\s*\(/.test(src) && !/new\s+Function\s*\(/.test(src) && !/document\.write/.test(src));
check("в html нет внешних ссылок", !/https?:\/\//.test(htmlR));
check("модуль читается в UTF-8 без мусора", src.indexOf("\uFFFD") < 0);

summary("ОБЪЯСНИ КАК РЕБЁНКУ");
