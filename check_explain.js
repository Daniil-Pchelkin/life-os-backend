/* ============================================================
   CHECK_EXPLAIN.JS — проверка модуля «Объясни как ребёнку»
   Запуск: node check_explain.js   (exit 0 при успехе)
   Что проверяем: любой осмысленный ответ своими словами засчитывается
   (pct=100, ok=true) без сверки с ключевыми словами урока; пустой текст
   и набор знаков не засчитываются; в интерфейсе нет проверки/оценки,
   колец и списков понятий; экранирование введённого текста, отсутствие
   внешних URL, устойчивость к мусору.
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
check("API: isMeaningful", E1 && typeof E1.isMeaningful === "function");
const QN = E1 && E1.QUESTIONS && typeof E1.QUESTIONS === "object" ? Object.keys(E1.QUESTIONS).length : 0;
check("API: QUESTIONS (>= 10 вопросов)", QN >= 10, QN);
check("вопрос для урока — непустая строка", E1 && typeof E1.QUESTIONS["c_meditation"] === "string" && E1.QUESTIONS["c_meditation"].length > 20);
check("API: normalizeState", E1 && typeof E1.normalizeState === "function");
check("API: _ui", E1 && !!E1._ui);
check("render() не бросает", (function () { try { E1.render(); return true; } catch (e) { return false; } })());

/* ---------- 2. тема: вопрос без проверки понятий ---------- */
console.log("");
console.log("=== 2. тема: вопрос без проверки понятий ===");
const T1 = { courseId: "c_meditation", lessonId: 1, title: "Медитация: что это на самом деле" };
const T2 = { courseId: "c_habits", lessonId: 1, title: "Как устроена привычка" };
const T3 = { courseId: "c_habits", lessonId: 2, title: "Минимальный шаг" };
const T4 = { courseId: "c_english", lessonId: 1, title: "Алфавит и звуки" };
[T1, T2, T3, T4].forEach(function (t, i) {
    const topic = E1.setTopic(t);
    check("тема " + (i + 1) + ": setTopic принимает курс и урок",
        topic && topic.courseId === t.courseId && String(topic.lessonId) === String(t.lessonId),
        topic && (topic.courseId + "/" + topic.lessonId));
    check("тема " + (i + 1) + ": вопрос называет тему", typeof topic.question === "string" && topic.question.indexOf(t.title) >= 0, topic.question);
    check("тема " + (i + 1) + ": в вопросе нет понятий/проверки/ключевых слов",
        !/поняти|ключев|проверк|оценк|ошиб|верн/i.test(topic.question), topic.question);
});
const TG = E1.setTopic({});
check("тема без курса: вопрос всё равно про свои слова", typeof TG.question === "string" && /своими словами/i.test(TG.question) && !/поняти|ключев/i.test(TG.question), TG.question);

/* ---------- 3. осмысленность ответа ---------- */
console.log("");
console.log("=== 3. осмысленность ответа (без содержательной оценки) ===");
const YES = [
    "коротко",
    "да",
    "Медитация — это внимание и фокус.",
    "Сегодня я испёк пирог с яблоками и посыпал его корицей.",
    "<b>я так думаю</b>",
    "  ну   не знаю  ",
    "ok",
    "Ответ 42"
];
YES.forEach(function (text, i) {
    check("осмысленный текст #" + (i + 1) + " принимается", E1.isMeaningful(text) === true, JSON.stringify(text));
});
const NO = ["", "   ", "\n\t  ", "... --- !!!", "🙂🙂", "—", "я", null, undefined];
NO.forEach(function (text, i) {
    check("пустой/без букв текст #" + (i + 1) + " не принимается", E1.isMeaningful(text) === false, JSON.stringify(text));
});
check("очень длинный ответ не роняет check", (function () {
    try { return E1.check("а".repeat(10000), T1).ok === true; } catch (e) { return false; }
})());

/* ---------- 4. check: любой осмысленный ответ засчитывается ---------- */
console.log("");
console.log("=== 4. check: любой осмысленный ответ засчитан ===");
const CASE = [
    { name: "пустой текст", topic: T1, text: "", ok: false },
    { name: "только пробелы и знаки", topic: T1, text: "   ... ,, !!!   ", ok: false },
    { name: "одна буква", topic: T1, text: "я", ok: false },
    { name: "чужое содержание (кулинария)", topic: T1, text: "Сегодня я испёк пирог с яблоками и посыпал его корицей.", ok: true },
    { name: "одно слово", topic: T1, text: "Внимание", ok: true },
    { name: "коротко", topic: T1, text: "коротко", ok: true },
    { name: "два слова", topic: T1, text: "не знаю", ok: true },
    { name: "другие формы слов", topic: T1, text: "Медитацией называют тренировку внимания и фокуса.", ok: true },
    { name: "тема привычки, ответ не по теме", topic: T2, text: "Мне нравится гулять по парку и смотреть на птиц.", ok: true },
    { name: "тема минимального шага", topic: T3, text: "Минимальный шаг — это маленькая привычка на две минуты.", ok: true },
    { name: "тема английского", topic: T4, text: "В английском есть звуки, которые пишутся не так, как звучат.", ok: true },
    { name: "ответ цифрами и буквами", topic: T1, text: "OK 42", ok: true },
    { name: "текст с HTML", topic: T1, text: "<i>так думаю</i>", ok: true }
];
let badVerdicts = [];
CASE.forEach(function (c) {
    let res = null;
    let threw = false;
    try { res = E1.check(c.text, c.topic); } catch (e) { threw = true; }
    const ok = !threw && res && res.ok === c.ok && res.pct === (c.ok ? 100 : 0) && res.accepted === c.ok;
    check("кейс «" + c.name + "»: ok=" + (res && res.ok) + " pct=" + (res && res.pct), ok, threw ? "исключение" : JSON.stringify(res && { ok: res.ok, pct: res.pct, verdict: res.verdict }));
    if (res) {
        const visible = [res.verdict, res.hint, res.praise, res.sample, res.question].join(" ");
        if (/мало\s+похоже|частично|хорошо|формальн|ключев|поняти|не прозвуч|проверк|ошиб/i.test(visible)) badVerdicts.push(c.name + ": " + visible);
        if (c.ok) {
            if (res.verdict !== "Засчитано" || res.hint !== "" || res.praise !== "Ответ записан.") badVerdicts.push(c.name + ": ok-поля " + JSON.stringify(res.verdict + "/" + res.hint + "/" + res.praise));
        } else if (!(typeof res.hint === "string" && /своими словами/i.test(res.hint)) || res.verdict !== "" || res.praise !== "") {
            badVerdicts.push(c.name + ": fail-поля " + JSON.stringify(res.verdict + "/" + res.hint + "/" + res.praise));
        }
        if (!Array.isArray(res.found) || res.found.length !== 0 || !Array.isArray(res.missing) || res.missing.length !== 0 || !Array.isArray(res.keys) || res.keys.length !== 0 || res.sample !== "") {
            badVerdicts.push(c.name + ": остались списки понятий/образец");
        }
    }
});
check("во всех ответах нет оценок, ключевых слов, списков понятий и образцов", badVerdicts.length === 0, badVerdicts.join(" | "));
check("check() без аргументов не роняет модуль и не засчитывает", (function () {
    try { const r = E1.check(); return r && r.ok === false && r.pct === 0; } catch (e) { return false; }
})());
check("check не зависит от темы: осмысленный текст засчитан для любой темы", [T1, T2, T3, T4, {}].every(function (t) {
    return E1.check("совсем не про это, но своими словами", t).ok === true;
}));

/* ---------- 5. старые поля оценки удалены ---------- */
console.log("");
console.log("=== 5. старые пороги и экспорты удалены ===");
check("THRESHOLDS удалён", E1.THRESHOLDS === undefined, E1.THRESHOLDS);
check("norm/stem/_verdict удалены", E1.norm === undefined && E1.stem === undefined && E1._verdict === undefined);
const srcEx = fs.readFileSync(path.join(JS_DIR, "explain.js"), "utf8");
check("в исходнике нет старых текстов про формальную проверку", !/Проверка формальная|Маловато для проверки|Маловато\. Дай хотя бы|СВЕРКА ПО СЛОВАМ|ПОНЯТИЙ: /.test(srcEx));
check("в исходнике нет старого вердикта «мало похоже/частично/хорошо»", !/Мало похоже|Частично|Хорошо"/.test(srcEx));

/* ---------- 6. подсказка только для пустого ответа ---------- */
console.log("");
console.log("=== 6. подсказка только для пустого ответа ===");
const empty = E1.check("   ", T1);
check("пустой ответ: есть короткая подсказка без оценки", typeof empty.hint === "string" && empty.hint.length > 10 && /своими словами/i.test(empty.hint));
check("пустой ответ: нет похвалы и вердикта", empty.praise === "" && empty.verdict === "");
const good = E1.check("Медитация - это тренировка фокуса и внимания.", T1);
check("осмысленный ответ: подсказки нет", good.hint === "");
check("осмысленный ответ: вердикт только «Засчитано»", good.verdict === "Засчитано");
check("осмысленный ответ: похвала короткая и без оценки", good.praise === "Ответ записан.");
check("осмысленный ответ: вопрос остаётся про тему", typeof good.question === "string" && good.question.indexOf(T1.title) >= 0);

/* ---------- 7. экранирование ---------- */
console.log("");
console.log("=== 7. экранирование пользовательского текста ===");
const rX = loadExplain();
const EX = rX.sb.ExplainModule;
const ER = E1;
check("сам текст с тегом модуль не ломает", (function () { try { EX.check(XSS + " внимание фокус", T1); return true; } catch (e) { return false; } })());
EX.setTopic(T1);
EX._ui.text = XSS;
const hostX = { innerHTML: "" };
EX.render(hostX);
const htmlX = String(hostX.innerHTML || "");
check("сырой <img onerror> не попал в html", htmlX.indexOf("onerror=\"alert(1)\"") < 0);
check("текст экранирован (&lt;img)", /&lt;img/i.test(htmlX), String(htmlX).slice(0, 120));
EX._ui.msg = XSS2;
EX.render(hostX);
check("сообщение под полем экранировано", hostX.innerHTML.indexOf("<script>alert(1)</script>") < 0 && /&lt;script&gt;/i.test(hostX.innerHTML));
EX.setTopic({ courseId: "c_meditation", lessonId: 1, title: XSS });
EX.render(hostX);
const htmlT = String(hostX.innerHTML || "");
check("название темы экранировано в вопросе и подзаголовке", htmlT.indexOf("onerror=\"alert(1)\"") < 0 && /&lt;img/i.test(htmlT));
check("мусор в bestBy не роняет normalizeState", (function () { try { EX.normalizeState({ modules: { explain: { bestBy: { "<b>": -5 } } } }); return true; } catch (e) { return false; } })());

/* ---------- 8. render и нажатие кнопки зачёта ---------- */
console.log("");
console.log("=== 8. экран модуля и кнопка «ЗАСЧИТАТЬ» ===");
ER.setTopic(T1);
ER._ui.text = "";
ER._ui.msg = "";
ER._ui.msgOk = false;
const hostR = { innerHTML: "", __listeners: {}, addEventListener(type, fn) { this.__listeners[type] = fn; } };
try { ER.render(hostR); } catch (e) { hostR.__err = e; }
const htmlR = String(hostR.innerHTML || "");
check("render() даёт html", htmlR.length > 200, htmlR.length);
check("есть textarea для объяснения", /<textarea[^>]*data-exin="text"/.test(htmlR));
check("есть поле ввода текста data-exin", /data-exin="text"/.test(htmlR));
check("есть кнопка «ЗАСЧИТАТЬ» (data-exact=submit)", /data-exact="submit"[^>]*>ЗАСЧИТАТЬ</.test(htmlR));
check("нет кнопки «ПРОВЕРИТЬ»/«ОЧИСТИТЬ»", !/ПРОВЕРИТЬ|ОЧИСТИТЬ|data-exact="check"|data-exact="clear"/.test(htmlR));
const htmlRText = htmlR.replace(/<style>[\s\S]*?<\/style>/gi, "");
check("нет SVG-кольца и процентов", !/<svg/i.test(htmlR) && !/exring|dashoffset|stroke-dasharray/i.test(htmlR) && !/%/.test(htmlRText));
check("нет текстов про проверку, ключевые слова, понятия, ошибки", !/Проверка формальная|ПОНЯТИЙ|СВЕРКА|поняти|ключев|Маловато|Не прозвучало|Как это может звучать|ошибк/i.test(htmlR));
check("есть вопрос про тему", htmlR.indexOf(T1.title) >= 0);
check("у host есть обработчики input и click", typeof hostR.__listeners.input === "function" && typeof hostR.__listeners.click === "function");
function clickSubmit() {
    hostR.__listeners.click({ target: { getAttribute: function (k) { return k === "data-exact" ? "submit" : null; } } });
}
hostR.__listeners.input({ target: { getAttribute: function (k) { return k === "data-exin" ? "text" : null; }, value: "Я объясняю своими словами, как понимаю." } });
check("ввод текста попадает в UI.text", ER._ui.text === "Я объясняю своими словами, как понимаю.", ER._ui.text);
clickSubmit();
check("после нажатия «ЗАСЧИТАТЬ» ответ принят", ER._ui.last && ER._ui.last.ok === true && ER._ui.last.pct === 100);
check("после нажатия показано «ОТВЕТ ЗАСЧИТАН.»", ER._ui.msg === "ОТВЕТ ЗАСЧИТАН." && ER._ui.msgOk === true && /ОТВЕТ ЗАСЧИТАН\./.test(hostR.innerHTML));
check("успех сохраняется в state (best=100)", r1.st.modules && r1.st.modules.explain && r1.st.modules.explain.best === 100 && r1.st.modules.explain.bestBy["c_meditation#1"] === 100, JSON.stringify(r1.st.modules && r1.st.modules.explain));
const savedAfterOk = r1.sb.__saved || 0;
const bestAfterOk = r1.st.modules.explain.best;
ER._ui.text = "   ... !!!   ";
clickSubmit();
check("пустой/знаковый ответ не засчитан: last.ok=false, pct=0", ER._ui.last && ER._ui.last.ok === false && ER._ui.last.pct === 0);
check("пустой ответ показывает короткую подсказку под полем", ER._ui.msgOk === false && /своими словами/i.test(ER._ui.msg) && /ex-tip">/.test(hostR.innerHTML));
check("неудачная попытка не ухудшает сохранённый результат", r1.st.modules.explain.best === bestAfterOk && (r1.sb.__saved || 0) === savedAfterOk);
ER._ui.text = "Ещё один ответ.";
clickSubmit();
check("повторный осмысленный ответ тоже засчитан", ER._ui.last.ok === true && ER._ui.msg === "ОТВЕТ ЗАСЧИТАН.");
ER._ui.msg = "старое сообщение";
ER._ui.msgOk = true;
ER.onEnter(hostR);
check("onEnter очищает сообщение и рисует форму", ER._ui.msg === "" && ER._ui.msgOk === false && /data-exact="submit"/.test(hostR.innerHTML));
ER.setTopic(T2);
check("setTopic сбрасывает текст и прошлый результат", ER._ui.text === "" && ER._ui.last === null && ER._ui.msg === "");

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
