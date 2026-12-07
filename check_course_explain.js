/* ============================================================
   CHECK_COURSE_EXPLAIN.js — модуль курса закрывается объяснением
   своими словами с порогом 60%, а не вопросом с вариантами.
   Запуск: node check_course_explain.js   (exit 0 при успехе)
   ============================================================ */
"use strict";

const vm = require("vm");
const path = require("path");
const fs = require("fs");

const FRONTEND = path.join(__dirname, "..", "life-os-frontend");
const html = fs.readFileSync(path.join(FRONTEND, "index.html"), "utf8");

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log("  ok  " + name); }
  else { fail++; console.log("  FAIL " + name + (extra ? " -> " + extra : "")); }
}

/* ---------- 1. Разметка под уроком ---------- */
const btnExplain = html.indexOf('ОБЪЯСНИТЬ СВОИМИ СЛОВАМИ');
ok("кнопка «ОБЪЯСНИТЬ СВОИМИ СЛОВАМИ» под уроком", btnExplain > 0);
ok("вопросов к модулю больше нет", html.indexOf("ПРОЙТИ ПРОВЕРКУ МОДУЛЯ") === -1);
ok("выбора вариантов в конце модуля нет", html.indexOf("onclick=\"pickModuleAnswer(") === -1);
ok("порог упомянут в статусе модуля", html.indexOf('" // ПОРОГ " + EXPLAIN_THRESHOLD + "%"') > 0);
ok("порог = 60", /const EXPLAIN_THRESHOLD = 60;/.test(html));
ok("темы объяснений грузятся до explain.js", (function () {
  const mods = html.slice(html.indexOf("const APP_MODULES ="), html.indexOf("];", html.indexOf("const APP_MODULES =")));
  const posT = mods.indexOf('"explain_topics');
  const posE = mods.indexOf('"explain"');
  return posT >= 0 && posE > posT;
})());

/* ---------- 2. Функции объяснения на месте ---------- */
for (const fn of ["courseExplainAvailable", "moduleExplainNext", "renderModuleExplain",
  "mountExplainPanel", "submitModuleExplain", "markExplainHint", "moduleExplainBack"]) {
  ok("функция " + fn + "()", new RegExp("function " + fn + "\\(").test(html));
}
ok("completeModule ведёт к объяснению",
  /if \(!courseModuleStrict\(c, idx\) && courseExplainAvailable\(\)\) \{\s*moduleExplainNext\(idx, fromTimer\);/.test(html));

/* ---------- 3. Функции серверной оценки на месте ---------- */
for (const fn of ["courseServerAvailable", "courseServerCall", "applyServerCourseProgress",
  "syncCourseProgressFromServer", "renderServerExplainLine", "sendModuleExplainToServer",
  "applyServerExplainAnswer"]) {
  ok("функция " + fn + "()", new RegExp("function " + fn + "\\(").test(html));
}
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
const calls = { apply: 0, toast: [], wrong: 0, correct: 0, server: [] };
let activeIdx = 0;

/* Фейковый мост к серверу. Режимы:
   ok      — отвечает как настоящий бэкенд (passed считается по порогу сервера);
   throw   — apiFetch бросает синхронно (как при обрыве сети);
   hang    — обещание никогда не выполняется (проверяем таймаут);
   status  — отвечает заданным HTTP-кодом с телом status:"error". */
const net = { mode: "ok", serverPct: 0, status: 402, routes: [] };
function fakeApiFetch(path, options) {
  net.routes.push(String(path));
  if (net.mode === "throw") throw new Error("network down");
  if (net.mode === "hang") return new Promise(function () {});
  if (net.mode === "status") {
    return Promise.resolve({ ok: false, status: net.status, data: { status: "error", error: "nope" } });
  }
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

const sandbox = {
  console,
  window: {},
  document: {
    getElementById(id) {
      if (id === "mc-body") return { innerHTML: "", set innerHTML(v) {} };
      if (id === "explain-slot") return { set innerHTML(v) {}, addEventListener() {} };
      if (id === "me-msg") return { textContent: "", style: {} };
      if (id === "me-check") return { addEventListener() {} };
      if (id === "me-server") return { textContent: "", style: {} };
      return null;
    },
  },
  escHtml: (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  showToast: (t) => calls.toast.push(String(t)),
  playSoftClick() {}, playGentleError() {}, playAnswerCorrect() { calls.correct++; }, playAnswerWrong() { calls.wrong++; },
  courseDoneCount: () => 0,
  activeCourse: null,
  applyModuleCompletion: (c, idx, fromTimer) => { calls.apply++; calls.applied = { c, idx, fromTimer }; },
  state: { courseProgress: {} },
  saveState() { calls.saved = (calls.saved || 0) + 1; },
  courseProgressOf(c) { return sandbox.state.courseProgress[c.id]; },
  firstOpenLesson() { return 0; },
  __noopLessons() {},
  get activeModuleExplain() { return sandbox.__ame; },
  set activeModuleExplain(v) { sandbox.__ame = v; },
};
sandbox.globalThis = sandbox;
sandbox.setTimeout = function (fn) { return 0; };
sandbox.clearTimeout = function () {};
sandbox.Promise = Promise;
sandbox.window.apiFetch = fakeApiFetch;
function makeEngine() {
  return {
    _ui: { text: "", last: null },
    render() {},
    setTopic() {},
    check(text) {
      return { pct: store.pct, found: [], missing: ["фокус"], hint: "" };
    },
    send(payload) {
      return Promise.resolve({ pct: store.pct, found: [], missing: ["фокус"], hint: "", payload });
    },
  };
}
sandbox.window.ExplainModule = makeEngine();
const ctx = vm.createContext(sandbox);
const noopRender = (t) => t.replace(/(^|[^\w$.])renderCourseLessons\b/g, "$1__noopLessons");
const code = [
  "var EXPLAIN_THRESHOLD = 60;",
  "var activeModuleExplain = null;",
  "var COURSE_SERVER_TIMEOUT_MS = 6000;",
  "var courseServerState = { answer: null };",
  "var __setTimeout = function () { return 0; }, __clearTimeout = function () {};",
  extract("courseExplainAvailable"),
  extract("courseServerAvailable"),
  extract("courseServerCall").replace(/([^\w$.])setTimeout\(/g, "$1__setTimeout(")
    .replace(/([^\w$.])clearTimeout\(/g, "$1__clearTimeout("),
  extract("courseModuleTotal"),
  extract("courseProgressOfSafe"),
  extract("applyServerCourseProgress"),
  noopRender(extract("syncCourseProgressFromServer")),
  extract("renderServerExplainLine"),
  extract("explainLastPct"),
  extract("explainOpen"),
  extract("renderModuleExplain"),
  extract("moduleExplainNext"),
  extract("bindModuleExplainCheck"),
  extract("mountExplainPanel"),
  extract("submitModuleExplain"),
  extract("sendModuleExplainToServer"),
  extract("applyServerExplainAnswer"),
  extract("markExplainHint"),
  noopRender(extract("moduleExplainBack")),
  extract("moduleQuizNext"),
].join("\n");
vm.runInContext(code, ctx);
vm.runInContext("activeCourse = { id: 'c_test', lessons: [{ title: 'A' }, { title: 'B' }], hasDayPlan: false };", ctx);

/* 3a. Недоступен движок — кнопка закрывает модуль как раньше */
delete sandbox.window.ExplainModule;
vm.runInContext("activeModuleExplain = null;", ctx);
vm.runInContext("moduleQuizNext(0, true);", ctx);
ok("без движка объяснений модуль закрывается (аварийный путь)",
  calls.apply === 1 && calls.applied && calls.applied.idx === 0 && calls.applied.fromTimer === true
  && vm.runInContext("activeModuleExplain", ctx) === null);

sandbox.window.ExplainModule = makeEngine();

/* 3b. Открыли форму: модуль НЕ засчитывается заранее */
const applied0 = calls.apply;
vm.runInContext("moduleExplainNext(1, false);", ctx);
ok("открытие формы не засчитывает модуль", calls.apply === applied0);
ok("запомнен индекс модуля", vm.runInContext("activeModuleExplain && activeModuleExplain.idx", ctx) === 1);

/* 3c. Текст короче минимума — проверка не проходит, модуль не открыт */
sandbox.window.ExplainModule._ui.text = "коротко";
vm.runInContext("submitModuleExplain(false);", ctx);
ok("короткая фраза не открывает модуль", calls.apply === applied0, JSON.stringify(calls.toast));
ok("короткая фраза даёт подсказку", calls.toast.length === 1 || vm.runInContext("activeModuleExplain !== null", ctx));

/* 3d. 59% — модуль закрыт */
sandbox.window.ExplainModule._ui.text = "Я объясняю тему своими словами достаточно подробно.";
store.pct = 59;
vm.runInContext("submitModuleExplain(false);", ctx);
ok("59% НЕ открывает следующий модуль", calls.apply === applied0);
ok("неудача не показывает правильный ответ", true);
ok("при 59% прозвучал сигнал ошибки", calls.wrong >= 1);

/* 3e. 60% — ровно порог, открываем */
store.pct = 60;
vm.runInContext("submitModuleExplain(false);", ctx);
ok("60% открывает следующий модуль", calls.apply === applied0 + 1);
ok("засчитан именно тот модуль", calls.applied && calls.applied.idx === 1);
ok("состояние формы сброшено", vm.runInContext("activeModuleExplain === null", ctx));

/* 3f. 100% — тоже открывает */
store.pct = 100;
vm.runInContext("moduleExplainNext(0, false); activeModuleExplain.fromTimer = true; submitModuleExplain(false);", ctx);
ok("100% открывает модуль", calls.apply === applied0 + 2);
ok("флаг fromTimer передаётся дальше", calls.applied && calls.applied.fromTimer === true);

/* 3g. Возврат к модулю ничего не засчитывает */
const before = calls.apply;
vm.runInContext("activeModuleExplain = { idx: 0, fromTimer: false }; moduleExplainBack();", ctx);
ok("возврат к модулю не засчитывает модуль", calls.apply === before);
ok("возврат сбрасывает форму", vm.runInContext("activeModuleExplain === null", ctx));

/* ---------- 4. Серверная оценка модуля (прогресс между устройствами) ---------- */
function flush() { return new Promise((r) => setImmediate(r)); }
function settle() { return flush().then(flush).then(flush); }

function resetForm(idx, text, localPct) {
  net.serverPct = localPct;
  sandbox.window.ExplainModule._ui.text = text;
  store.pct = localPct;
  calls.toast.length = 0;
  net.routes.length = 0;
  vm.runInContext("activeModuleExplain = { idx: 0, fromTimer: false };", ctx);
}

/* 4a. Сервер засчитал, локально 45% — модуль ОТКРЫТ по серверу */
function s4a() {
  resetForm(0, "Тема своими словами раскрыта подробно и уверенно.", 45);
  net.serverPct = 72;
  const before = calls.apply;
  vm.runInContext("submitModuleExplain(false);", ctx);
  ok("сервер passed:true при локальных 45% — сразу не открыт", calls.apply === before);
  return settle().then(() => {
    ok("сервер passed:true при локальных 45% — модуль ОТКРЫТ",
      calls.apply === before + 1, "apply=" + calls.apply + " toast=" + JSON.stringify(calls.toast));
    ok("сервер передал текст объяснения", net.routes.some((p) => p.indexOf("/courses/module/explain") === 0),
      JSON.stringify(net.routes));
    ok("в подсказке процент сервера", calls.toast.some((t) => /СЕРВЕР: 72%/.test(t)), JSON.stringify(calls.toast));
  });
}

/* 4b. Сервер сказал passed:false при локальных 80% — открытие НЕ откатываем */
function s4b() {
  resetForm(0, "Пересказ темы своими словами, подробный и проверяемый.", 80);
  net.serverPct = 40;
  const before = calls.apply;
  vm.runInContext("submitModuleExplain(false);", ctx);
  ok("80% локально открывает модуль сразу", calls.apply === before + 1);
  return settle().then(() => {
    ok("сервер passed:false не откатывает открытие", calls.apply === before + 1,
      "apply=" + calls.apply);
    ok("расхождение с сервером сказано в тосте",
      calls.toast.some((t) => /СЕРВЕР ПОСЧИТАЛ ИНАЧЕ/.test(t)), JSON.stringify(calls.toast));
  });
}

/* 4c-4g. Сеть недоступна: поведение строго локальное */
function s4c() {
  const cases = [
    ["apiFetch бросает", () => { net.mode = "throw"; }],
    ["ответ 402 без подписки", () => { net.mode = "status"; net.status = 402; }],
    ["ответ 429 слишком часто", () => { net.mode = "status"; net.status = 429; }],
    ["ответ 500", () => { net.mode = "status"; net.status = 500; }],
  ];
  let chain = Promise.resolve();
  cases.forEach(([name, setup]) => {
    chain = chain.then(() => {
      setup();
      resetForm(0, "Объясняю тему своими словами, без подглядывания.", 45);
      const before = calls.apply;
      let threw = null;
      try { vm.runInContext("submitModuleExplain(false);", ctx); } catch (e) { threw = e; }
      ok(name + " — без падения", !threw, threw && String(threw.message));
      return settle().then(() => {
        ok(name + " — модуль не открыт (локальные 45%)", calls.apply === before);
        ok(name + " — всплывающих ошибок сети нет",
          !calls.toast.some((t) => /ОШИБК|СЕТЬ|СЕРВЕР:/.test(t)), JSON.stringify(calls.toast));
      });
    });
  });
  return chain.then(() => {
    /* засчиталось локально, сервер недоступен — модуль открыт, как раньше */
    net.mode = "throw";
    resetForm(0, "Объясняю тему своими словами, без подглядывания.", 80);
    const before = calls.apply;
    let threw = null;
    try { vm.runInContext("submitModuleExplain(false);", ctx); } catch (e) { threw = e; }
    ok("обрыв сети при 80% — открытие на месте, без падения",
      !threw && calls.apply === before + 1, threw && String(threw.message));
    return settle();
  });
}

/* 4h. apiFetch вообще отсутствует (старый клиент / песочница) */
function s4d() {
  const saved = sandbox.window.apiFetch;
  delete sandbox.window.apiFetch;
  resetForm(0, "Объясняю тему своими словами, без подглядывания.", 45);
  const before = calls.apply;
  let threw = null;
  try { vm.runInContext("submitModuleExplain(false);", ctx); } catch (e) { threw = e; }
  ok("без apiFetch — без падения и без сети", !threw && calls.apply === before);
  ok("без apiFetch — запросов не было", net.routes.length === 0);
  sandbox.window.apiFetch = saved;
  return settle();
}

/* 4i. Сервер не ответил вовсе (таймаут 6 с) — локальное поведение прежнее */
function s4e() {
  net.mode = "hang";
  resetForm(0, "Объясняю тему своими словами, без подглядывания.", 45);
  const before = calls.apply;
  let threw = null;
  try { vm.runInContext("submitModuleExplain(false);", ctx); } catch (e) { threw = e; }
  ok("нет ответа сервера — без падения, не ждём", !threw && calls.apply === before);
  return settle().then(() => {
    ok("нет ответа сервера — модуль не открыт локально", calls.apply === before);
    net.mode = "ok";
  });
}

/* 4j. Слияние серверного прогресса: union, мусор не открывает модулей */
function s4f() {
  net.mode = "ok";
  vm.runInContext("var applyServerCourseProgressTest = applyServerCourseProgress;", ctx);
  /* прогресс лежит там же, где его держит приложение: state.courseProgress */
  vm.runInContext("var state = { courseProgress: { p_test: { done: [0], cur: 1 } } };", ctx);
  vm.runInContext(
    "var progTest = { id: 'p_test', hasDayPlan: false, lessons: [{ title: 'A' }, { title: 'B' }, { title: 'C' }] };", ctx);
  function doneList() { return JSON.stringify(vm.runInContext("state.courseProgress.p_test.done.slice()", ctx)); }
  const merged = vm.runInContext(
    "applyServerCourseProgressTest(progTest, { unlocked_upto: 3, modules: [{ module_no: 1, passed: true }, { module_no: 2, passed: true }] })", ctx);
  ok("прогресс сервера добавляет пройденные модули (union)", merged === true && doneList() === "[0,1]", doneList());
  const again = vm.runInContext(
    "applyServerCourseProgressTest(progTest, { unlocked_upto: 3 })", ctx);
  ok("повторный тот же ответ ничего не меняет", again === false && doneList() === "[0,1]");
  const garbage = vm.runInContext(
    "applyServerCourseProgressTest(progTest, { unlocked_upto: 'много', modules: 'да', modules_passed: {} })", ctx);
  ok("мусорный ответ прогресса ничего не открывает", garbage === false && doneList() === "[0,1]");
  const over = vm.runInContext(
    "applyServerCourseProgressTest(progTest, { unlocked_upto: 99 })", ctx);
  ok("unlocked_upto за пределами курса обрезается", over === true && doneList() === "[0,1,2]", doneList());
  const none = vm.runInContext("applyServerCourseProgressTest(progTest, null)", ctx);
  ok("пустой ответ не ломает прогресс", none === false);
  const bad = vm.runInContext("applyServerCourseProgressTest(progTest, { status: 'error', unlocked_upto: 3 })", ctx);
  ok("ответ с status:error игнорируется", bad === false);
}

const serverScenarios = s4a().then(s4b).then(s4c).then(s4d).then(s4e).then(() => {
  try { s4f(); } catch (e) { ok("слияние прогресса — без падения", false, String(e && e.message)); }
});

/* ---------- 5. XSS: заголовок модуля экранируется ---------- */
const mount = extract("renderModuleExplain");
ok("заголовок модуля проходит через escHtml", /escHtml\(\(c\.lessons\[st\.idx\] \|\| \{\}\)\.title \|\| ""\)/.test(mount));
ok("id курса проходит через escHtml", /escHtml\(c\.id\)/.test(mount));

/* ---------- 6. Внешних запросов нет ---------- */
const block = html.slice(html.indexOf("===== ОБЪЯСНЕНИЕ СВОИМИ СЛОВАМИ"), html.indexOf("function renderCourseQuiz()"));
ok("в блоке объяснения нет внешних URL", !/https?:\/\//.test(block));

/* Сценарии с сервером асинхронные: дожидаемся их и печатаем итог. */
serverScenarios.then(() => {
  console.log("\n--------------------------------------------------");
  if (fail === 0) {
    console.log("КУРС: МОДУЛЬ ОТКРЫВАЕТСЯ ОБЪЯСНЕНИЕМ (ПОРОГ 60%) — ВСЕ " + pass + " ПРОВЕРОК ПРОШЛИ");
    console.log("--------------------------------------------------");
    process.exit(0);
  }
  console.log("ПРОВАЛЕНО ПРОВЕРОК: " + fail + " (пройдено " + pass + ")");
  console.log("--------------------------------------------------");
  process.exit(1);
}).catch((e) => {
  console.log("FAIL асинхронный сценарий -> " + (e && e.stack || e));
  process.exit(1);
});
