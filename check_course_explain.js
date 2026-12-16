/* ============================================================
   CHECK_COURSE_EXPLAIN.js — модуль курса закрывается ответом
   своими словами. Содержание не оценивается: любой осмысленный
   ответ засчитывается, даже если движок вернул pct=0/passed=false.
   Порогов, процентов, «сервер посчитал иначе» и старых кнопок
   «ПРОВЕРИТЬ» больше нет. Сервер получает текст только в фоне.
   Запуск: node check_course_explain.js   (exit 0 при успехе)
   ============================================================ */
"use strict";

const vm = require("vm");
const path = require("path");
const fs = require("fs");

const FRONTEND = path.join(__dirname, "..", "life-os-frontend");
const html = fs.readFileSync(path.join(FRONTEND, "index.html"), "utf8");
const rendererJs = fs.readFileSync(path.join(FRONTEND, "js", "courses", "lesson_block_renderer.js"), "utf8");

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log("  ok  " + name); }
  else { fail++; console.log("  FAIL " + name + (extra ? " -> " + extra : "")); }
}

/* ---------- 1. Разметка ---------- */
const btnExplain = rendererJs.indexOf("ОБЪЯСНИТЬ СВОИМИ СЛОВАМИ");
ok("кнопка «ОБЪЯСНИТЬ СВОИМИ СЛОВАМИ» под уроком есть в рендерере", btnExplain > 0);
ok("вопросов к модулю больше нет", html.indexOf("ПРОЙТИ ПРОВЕРКУ МОДУЛЯ") === -1);
ok("выбора вариантов в конце модуля нет", html.indexOf('onclick="pickModuleAnswer(') === -1);
ok("порог 60% удалён из inline-кода", !/EXPLAIN_THRESHOLD\s*=\s*60/.test(html));
ok("в статусе модуля нет порога и процентов", !/" \/\/ ПОРОГ "/.test(rendererJs) && !/" \/\/ ПОРОГ "/.test(html));
ok("старые тексты порога и проверки удалены", !/ЧТОБЫ ОТКРЫТЬ СЛЕДУЮЩИЙ МОДУЛЬ|НУЖНО 60%|СЕРВЕР ПОСЧИТАЛ ИНАЧЕ|ПРОВЕРИТЬ ОБЪЯСНЕНИЕ|ЛУЧШИЙ РЕЗУЛЬТАТ МОДУЛЯ/.test(html));
ok("текст согласия «любой ответ» без процента понимания", html.indexOf("Ты сам решаешь, как сказать") > 0 && !/возвращается с процентом понимания/.test(html));
ok("кнопка формы — «ЗАСЧИТАТЬ ОТВЕТ»", html.indexOf(">ЗАСЧИТАТЬ ОТВЕТ</button>") > 0);
ok("темы объяснений грузятся до explain.js", (function () {
  const mods = html.slice(html.indexOf("const APP_MODULES ="), html.indexOf("];", html.indexOf("const APP_MODULES =")));
  const posT = mods.indexOf('"explain_topics');
  const posE = mods.indexOf('"explain"');
  return posT >= 0 && posE > posT;
})());

/* ---------- 2. Функции объяснения на месте ---------- */
for (const fn of ["courseExplainAvailable", "moduleExplainNext", "renderModuleExplain",
  "mountExplainPanel", "submitModuleExplain", "markExplainHint", "moduleExplainBack", "explainTextMeaningful"]) {
  ok("функция " + fn + "()", new RegExp("function " + fn + "\\(").test(html));
}
ok("completeModule ведёт к объяснению",
  /if \(!courseModuleStrict\(c, idx\) && courseExplainAvailable\(\)\) \{\s*moduleExplainNext\(idx, fromTimer\);/.test(html));

/* ---------- 3. Серверная часть: только фоновая отправка ---------- */
for (const fn of ["courseServerAvailable", "courseServerCall", "applyServerCourseProgress",
  "syncCourseProgressFromServer", "sendModuleExplainToServer"]) {
  ok("функция " + fn + "()", new RegExp("function " + fn + "\\(").test(html));
}
for (const fn of ["renderServerExplainLine", "applyServerExplainAnswer"]) {
  ok("старая серверная оценка " + fn + "() удалена", !new RegExp("function " + fn + "\\(").test(html));
}
ok("courseServerState удалён", html.indexOf("courseServerState") === -1);
ok("таймаут сервера 6 секунд", /COURSE_SERVER_TIMEOUT_MS = 6000;/.test(html));
ok("адрес прогресса модулей", html.indexOf('"/courses/module/progress?course_id="') > 0);
ok("адрес отправки объяснения", html.indexOf('"/courses/module/explain"') > 0);
ok("успех = 200/201 и status != error", /res\.ok === true && codeOk && bodyOk/.test(html));

/* ---------- 4. Исполнение в песочнице ---------- */
function extract(name) {
  const head = "function " + name + "(";
  const at = html.indexOf(head);
  if (at < 0) return "";
  const bodyStart = html.indexOf("{", at + head.length);
  if (bodyStart < 0) return "";
  let depth = 0;
  let i = bodyStart;
  while (i < html.length) {
    const ch = html[i];
    if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) { i++; break; } }
    i++;
  }
  return html.slice(at, i);
}

const store = { pct: 0 };
const calls = { apply: 0, toast: [], wrong: 0, correct: 0, gentle: 0, recorded: [], server: [] };
const net = { serverPct: 0, routes: [], mode: "ok" };

function fakeApiFetch(path, options) {
  net.routes.push(String(path));
  if (net.mode === "throw") throw new Error("network down");
  if (String(path).indexOf("/courses/module/explain") === 0) {
    const body = (options && options.body) || {};
    const pct = Number(net.serverPct) || 0;
    return Promise.resolve({
      ok: true, status: 200,
      data: {
        status: "success", ok: true, course_id: body.course_id, module_no: body.module_no,
        pct: pct, passed: pct >= 60, best_pct: pct, first_pass: pct >= 60, xp_awarded: 0,
        awarded: 0, threshold: 60, found: [], missing: ["фокус"], verdict: "", hint: "",
        keys_used: 0, modules_total: body.modules, next_unlocked: null, next_module: null,
      },
    });
  }
  if (String(path).indexOf("/courses/module/progress") === 0) {
    return Promise.resolve({
      ok: true, status: 200,
      data: { status: "success", ok: true, modules_total: 2, modules_passed: 1, percent: 50, unlocked_upto: 2 },
    });
  }
  return Promise.resolve({ ok: false, status: 404, data: { status: "error" } });
}

const slotStub = { innerHTML: "", addEventListener() {}, querySelector() { return null; } };
const msgStub = { textContent: "", style: {} };
const bodyStub = { innerHTML: "" };
const sandbox = {
  console,
  window: {},
  document: {
    getElementById(id) {
      if (id === "mc-body") return bodyStub;
      if (id === "explain-slot") return slotStub;
      if (id === "me-msg") return msgStub;
      if (id === "me-check") return { __meBound: true, addEventListener() {} };
      return null;
    },
  },
  escHtml: (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  showToast: (t) => calls.toast.push(String(t)),
  playSoftClick() {}, playGentleError() { calls.gentle++; },
  playAnswerCorrect() { calls.correct++; }, playAnswerWrong() { calls.wrong++; },
  courseDoneCount: () => 0,
  activeCourse: null,
  courseProgressInfo: () => ({ pct: 0, partial: 0 }),
  recordCourseExplanation: (c, idx, text, title, kind) => calls.recorded.push({ c: c.id, idx, text, title, kind }),
  applyModuleCompletion: (c, idx, fromTimer) => { calls.apply++; calls.applied = { c: c.id, idx, fromTimer }; },
  state: { courseProgress: {} },
  saveState() { calls.saved = (calls.saved || 0) + 1; },
  courseProgressOf(c) { return sandbox.state.courseProgress[c.id]; },
  firstOpenLesson() { return 0; },
  __noopLessons() {},
  get activeModuleExplain() { return sandbox.__ame; },
  set activeModuleExplain(v) { sandbox.__ame = v; },
};
sandbox.globalThis = sandbox;
sandbox.setTimeout = function () { return 0; };
sandbox.clearTimeout = function () {};
sandbox.Promise = Promise;
sandbox.window.apiFetch = fakeApiFetch;

function makeEngine() {
  return {
    _ui: { text: "", last: null },
    isMeaningful(text) {
      const s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
      return s.length >= 2 && /[0-9A-Za-z\u0400-\u04FF]/.test(s);
    },
    render() {},
    setTopic() {},
    check(text) {
      return { pct: store.pct, ok: store.pct >= 60, found: [], missing: ["фокус"], hint: "старая проверка" };
    },
    send(payload) {
      return Promise.resolve({ pct: store.pct, passed: store.pct >= 60, found: [], missing: ["фокус"], hint: "", payload });
    },
  };
}
sandbox.window.ExplainModule = makeEngine();

const ctx = vm.createContext(sandbox);
const noopRender = (t) => t.replace(/(^|[^\w$.])renderCourseLessons\b/g, "$1__noopLessons");
const code = [
  "var activeModuleExplain = null;",
  "var COURSE_SERVER_TIMEOUT_MS = 6000;",
  "var __setTimeout = function () { return 0; }, __clearTimeout = function () {};",
  extract("courseExplainAvailable"),
  extract("courseServerAvailable"),
  extract("courseServerCall").replace(/([^\w$.])setTimeout\(/g, "$1__setTimeout(")
    .replace(/([^\w$.])clearTimeout\(/g, "$1__clearTimeout("),
  extract("courseModuleTotal"),
  extract("courseProgressOfSafe"),
  extract("applyServerCourseProgress"),
  noopRender(extract("syncCourseProgressFromServer")),
  extract("explainLastPct"),
  extract("explainOpen"),
  extract("renderModuleExplain"),
  extract("moduleExplainNext"),
  extract("bindModuleExplainCheck"),
  extract("mountExplainPanel"),
  extract("explainTextMeaningful"),
  extract("submitModuleExplain"),
  extract("sendModuleExplainToServer"),
  extract("markExplainHint"),
  noopRender(extract("moduleExplainBack")),
  extract("moduleQuizNext"),
].join("\n");
vm.runInContext(code, ctx);
vm.runInContext("activeCourse = { id: 'c_test', lessons: [{ title: 'A' }, { title: 'B' }], hasDayPlan: false };", ctx);

/* 4a. Недоступен движок — кнопка закрывает модуль как раньше */
delete sandbox.window.ExplainModule;
vm.runInContext("activeModuleExplain = null;", ctx);
vm.runInContext("moduleQuizNext(0, true);", ctx);
ok("без движка объяснений модуль закрывается (аварийный путь)",
  calls.apply === 1 && calls.applied && calls.applied.idx === 0 && calls.applied.fromTimer === true
  && vm.runInContext("activeModuleExplain", ctx) === null);
sandbox.window.ExplainModule = makeEngine();

/* 4b. Открыли форму: модуль НЕ засчитывается заранее, разметка без порогов и процентов */
vm.runInContext("moduleExplainNext(1, true);", ctx);
ok("открытие формы не засчитывает модуль", calls.apply === 1);
ok("запомнен индекс модуля", vm.runInContext("activeModuleExplain && activeModuleExplain.idx", ctx) === 1);
ok("на экране объяснение модуля 2 без порога/процентов/старой кнопки",
  bodyStub.innerHTML.indexOf("МОДУЛЬ 2 ИЗ 2 // ОБЪЯСНИ СВОИМИ СЛОВАМИ") >= 0
  && bodyStub.innerHTML.indexOf("ЗАСЧИТАТЬ ОТВЕТ") >= 0
  && !/ПОРОГ|60%|ПРОВЕРИТЬ ОБЪЯСНЕНИЕ|процент понимания|НУЖНО/.test(bodyStub.innerHTML));

/* 4c. Пустой ответ и знаки — не засчитываются */
const applied0 = calls.apply;
sandbox.window.ExplainModule._ui.text = "   ... !!!   ";
vm.runInContext("submitModuleExplain(false);", ctx);
ok("пустой/знаковый ответ не засчитывает модуль", calls.apply === applied0 && vm.runInContext("activeModuleExplain !== null", ctx));
ok("подсказка про ответ своими словами под полем", /своими словами/i.test(msgStub.textContent), msgStub.textContent);

/* 4d. Любой осмысленный ответ засчитывается, даже если движок вернул pct=0/ok=false */
store.pct = 0;
calls.toast.length = 0; net.routes.length = 0; calls.recorded.length = 0;
const wrongBefore = calls.wrong, correctBefore = calls.correct, gentleBefore = calls.gentle;
sandbox.window.ExplainModule._ui.text = "коротко";
vm.runInContext("submitModuleExplain(false);", ctx);
ok("ответ «коротко» засчитан при pct=0 от движка", calls.apply === applied0 + 1 && calls.applied.idx === 1, JSON.stringify(calls.applied));
ok("пользовательский ответ закрывает модуль сразу (fromTimer=false)", calls.applied.fromTimer === false);
ok("текст сохранён в историю объяснений", calls.recorded.length === 1 && calls.recorded[0].text === "коротко" && calls.recorded[0].kind === "module");
ok("сигнал правильного ответа, без сигнала ошибки", calls.correct === correctBefore + 1 && calls.wrong === wrongBefore && calls.gentle === gentleBefore);
ok("тост «МОДУЛЬ 2 ЗАСЧИТАН»", calls.toast.indexOf("МОДУЛЬ 2 ЗАСЧИТАН") >= 0, JSON.stringify(calls.toast));
ok("форма закрыта после зачёта", vm.runInContext("activeModuleExplain === null", ctx));
ok("last от движка сохранён только для статистики", vm.runInContext("window.ExplainModule._ui.last && window.ExplainModule._ui.last.pct", ctx) === 0);
ok("отправка на сервер в фоне идёт после зачёта", net.routes.some((p) => p.indexOf("/courses/module/explain") === 0), JSON.stringify(net.routes));

/* 4e. Сервер ответил pct=0, passed:false — это не откатывает и не показывает ошибок */
function flush() { return new Promise((r) => setImmediate(r)); }
function settle() { return flush().then(flush).then(flush); }
function afterServer() {
  return settle().then(() => {
    ok("ответ сервера passed:false не откатывает зачёт", calls.apply === applied0 + 1 && vm.runInContext("activeModuleExplain === null", ctx));
    ok("сервер не показывает процентов/ошибок/расхождений", !/СЕРВЕР|ПОСЧИТАЛ|%|ОШИБК/i.test(calls.toast.join(" | ")), JSON.stringify(calls.toast));
    ok("сервер не вызвал сигнал ошибки", calls.wrong === wrongBefore);

    /* 4f. Другой осмысленный ответ при pct=5 — снова засчитан */
    store.pct = 5;
    vm.runInContext("moduleExplainNext(0, false);", ctx);
    ok("повторное открытие формы не засчитывает модуль", calls.apply === applied0 + 1);
    sandbox.window.ExplainModule._ui.text = "Сегодня я испёк пирог с яблоками и посыпал корицей.";
    vm.runInContext("submitModuleExplain(false);", ctx);
    ok("ответ не по теме при pct=5 засчитан", calls.apply === applied0 + 2 && calls.applied.idx === 0);

    /* 4g. Возврат к модулю ничего не засчитывает */
    vm.runInContext("moduleExplainNext(1, false);", ctx);
    const before = calls.apply;
    vm.runInContext("moduleExplainBack();", ctx);
    ok("возврат к модулю не засчитывает модуль", calls.apply === before);
    ok("возврат сбрасывает форму", vm.runInContext("activeModuleExplain === null", ctx));

    /* 4h. Обрыв сети при отправке: зачёт уже был локальным, всплывающих ошибок нет */
    net.mode = "throw";
    const toastsBefore = calls.toast.length;
    const applyBefore = calls.apply;
    vm.runInContext("moduleExplainNext(1, false);", ctx);
    sandbox.window.ExplainModule._ui.text = "Ещё один осмысленный ответ своими словами.";
    let threw = null;
    try { vm.runInContext("submitModuleExplain(false);", ctx); } catch (e) { threw = e; }
    ok("обрыв сети при отправке не роняет и не мешает зачёту", !threw && calls.apply === applyBefore + 1, threw && String(threw.message));
    ok("обрыв сети не показывает всплывающих ошибок", calls.toast.slice(toastsBefore).every((t) => !/ОШИБК|СЕТЬ|СЕРВЕР/i.test(t)), JSON.stringify(calls.toast.slice(toastsBefore)));
    net.mode = "ok";

    /* 4i. Слияние серверного прогресса (как было) */
    try {
      vm.runInContext("var state = { courseProgress: { p_test: { done: [0], cur: 1 } } };", ctx);
      vm.runInContext("var progTest = { id: 'p_test', hasDayPlan: false, lessons: [{ title: 'A' }, { title: 'B' }, { title: 'C' }] };", ctx);
      const merged = vm.runInContext("applyServerCourseProgress(progTest, { unlocked_upto: 3, modules: [{ module_no: 1, passed: true }, { module_no: 2, passed: true }] })", ctx);
      const done = vm.runInContext("JSON.stringify(state.courseProgress.p_test.done.slice())", ctx);
      ok("прогресс сервера добавляет пройденные модули (union)", merged === true && done === "[0,1]", done);
      const garbage = vm.runInContext("applyServerCourseProgress(progTest, { unlocked_upto: 'много', modules: 'да', modules_passed: {} })", ctx);
      ok("мусорный ответ прогресса ничего не открывает", garbage === false && vm.runInContext("JSON.stringify(state.courseProgress.p_test.done.slice())", ctx) === "[0,1]");
    } catch (e) { ok("слияние прогресса — без падения", false, String(e && e.stack || e)); }
    finish();
  });
}

/* ---------- 5. XSS: заголовок модуля экранируется ---------- */
const mount = extract("renderModuleExplain");
ok("заголовок модуля проходит через escHtml", /escHtml\(\(c\.lessons\[st\.idx\] \|\| \{\}\)\.title \|\| ""\)/.test(mount));
ok("id курса проходит через escHtml", /escHtml\(c\.id\)/.test(mount));

/* ---------- 6. Внешних запросов в блоке объяснения нет ---------- */
const block = html.slice(html.indexOf("===== ОБЪЯСНЕНИЕ СВОИМИ СЛОВАМИ"), html.indexOf("function renderCourseQuiz()"));
ok("в блоке объяснения нет внешних URL", !/https?:\/\//.test(block));

function finish() {
  console.log("\n--------------------------------------------------");
  if (fail === 0) {
    console.log("КУРС: МОДУЛЬ ОТКРЫВАЕТСЯ ОБЪЯСНЕНИЕМ (БЕЗ ПРОВЕРКИ И ПОРОГА) — ВСЕ " + pass + " ПРОВЕРОК ПРОШЛИ");
    console.log("--------------------------------------------------");
    process.exit(0);
  }
  console.log("ПРОВАЛЕНО ПРОВЕРОК: " + fail + " (пройдено " + pass + ")");
  console.log("--------------------------------------------------");
  process.exit(1);
}

try {
  vm.runInContext("submitModuleExplain(false);", ctx);
  afterServer().catch((e) => { ok("асинхронный сценарий без исключения", false, e && e.stack || e); finish(); });
} catch (e) {
  ok("синхронный сценарий без исключения", false, e && e.stack || e);
  finish();
}
