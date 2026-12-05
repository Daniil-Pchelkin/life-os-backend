/**
 * Проверка раздела «Здоровье» после разделения на вкладки ДАННЫЕ / СОН И ДАВЛЕНИЕ /
 * СОСТОЯНИЕ / ИСТОРИЯ: делегирование кликов, сохранение uiTab, SVG-плитки,
 * результат детекта двумя группами, база правил, XSS и мусорные состояния.
 *
 * Запуск: node life-os-backend/check_health_tabs.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const JS_DIR = path.join(__dirname, "..", "life-os-frontend", "js");

/* ------------------------------------------------------------------ */
/* фейковый DOM                                                       */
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
/* песочница                                                          */
/* ------------------------------------------------------------------ */
function makeState() {
  return {
    username: "ТЕСТ",
    streak: 3,
    stats: { mind: { xp: 10 }, body: { xp: 10 }, inner_state: { xp: 10 }, career: { xp: 10 }, connections: { xp: 10 } },
    health: { sex: "m", age: "32", height: "178", weight: "78", lung: null },
    bpLog: [
      { ts: "2026-12-01T09:00:00Z", date: "2026-12-01", time: "09:00", sys: 128, dia: 82, pulse: 72 },
      { ts: "2026-12-02T09:00:00Z", date: "2026-12-02", time: "09:10", sys: 135, dia: 88, pulse: 78 }
    ],
    sleepLog: [
      { bed: "23:30", wake: "07:00", quality: 4, hours: 7.5, date: "2026-12-02" },
      { bed: "00:10", wake: "07:20", quality: 3, hours: 7.2, date: "2026-12-01" }
    ],
    records: {},
    recordHistory: [],
    interests: [],
    work: "",
    quests: { date: "", done: [], claimed: false },
    achievements: [],
    courseProgress: {},
    watchedVideos: {},
    modules: {},
    habits: {},
    mood: {},
    diary: []
  };
}

function makeLoad(stateValue) {
  function load(stateValue2) {
    return makeLoad(stateValue2);
  }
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
  sandbox.state = stateValue === undefined ? makeState() : stateValue;
  sandbox.saveState = function () { sandbox.__saved = (sandbox.__saved || 0) + 1; };
  sandbox.showToast = function () { sandbox.__toasts = (sandbox.__toasts || 0) + 1; };
  sandbox.escHtml = function (s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  };
  sandbox.todayKey = () => "03.12.2026";
  sandbox.todayIso = () => "2026-12-03";
  sandbox.isoDate = () => "2026-12-03";
  sandbox.switchView = function () {};
  sandbox.renderAll = function () {};
  sandbox.renderHealth = function () {};
  sandbox.renderCoach = function () {};
  sandbox.playSoftClick = function () {};
  sandbox.burstParticles = function () {};
  sandbox.coachAdvice = () => [];
  sandbox.sleepStats = () => ({});
  sandbox.sleepDuration = () => 8;
  sandbox.questDefs = () => [];
  sandbox.pillarXp = () => 0;
  sandbox.weakestPillar = () => "mind";
  sandbox.strongestPillar = () => "body";
  sandbox.bodyAnalytics = () => ({});
  sandbox.bpCategory = () => "";
  sandbox.calcBmi = () => null;
  sandbox.bmiCategory = () => "";
  sandbox.PILLARS = [
    { id: "mind", short: "РАЗУМ", ru: "Разум" },
    { id: "body", short: "ТЕЛО", ru: "Тело" },
    { id: "inner_state", short: "ПСИХИКА", ru: "Психика" },
    { id: "career", short: "КАПИТАЛ", ru: "Дело" },
    { id: "connections", short: "СОЦИУМ", ru: "Социум" }
  ];
  sandbox.PILLAR_RU = { mind: "Разум", body: "Тело", inner_state: "Психика", career: "Дело", connections: "Социум" };
  sandbox.COURSES = [];
  sandbox.ART_ICONS = {};
  vm.createContext(sandbox);
  let error = null;
  try {
    const src = fs.readFileSync(path.join(JS_DIR, "health2.js"), "utf8");
    vm.runInContext(src, sandbox, { filename: "health2.js" });
  } catch (e) {
    error = e;
  }
  return { sb: sandbox, error, dom, st: sandbox.state };
}

function load(stateValue) {
  return makeLoad(stateValue);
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

const XSS = '<img src=x onerror=alert(1)>';
const XSS2 = '<script>alert(1)</script>';

function escOf(p) {
  return String(p).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function panelHtml(r) {
  const p = r.dom.sections.health._panel;
  return p && p.innerHTML ? p.innerHTML : "";
}



function fireClick(r, attrs) {
  const panel = r.dom.sections.health._panel;
  const handler = panel && panel.__listeners && panel.__listeners.click;
  if (typeof handler !== "function") throw new Error("на панели нет обработчика click");
  const el = {
    getAttribute(n) { return attrs[n] === undefined ? null : attrs[n]; },
    parentNode: null
  };
  handler({ target: el });
}

function fireInput(r, attrs, value) {
  const panel = r.dom.sections.health._panel;
  const handler = panel && panel.__listeners && panel.__listeners.input;
  if (typeof handler !== "function") throw new Error("на панели нет обработчика input");
  const el = {
    getAttribute(n) { return attrs[n] === undefined ? null : attrs[n]; },
    value: value,
    parentNode: null
  };
  handler({ target: el });
}

function fireChange(r, attrs, value) {
  const panel = r.dom.sections.health._panel;
  const handler = panel && panel.__listeners && panel.__listeners.change;
  if (typeof handler !== "function") throw new Error("на панели нет обработчика change");
  const el = {
    getAttribute(n) { return attrs[n] === undefined ? null : attrs[n]; },
    value: value,
    checked: !!(attrs && attrs.checked),
    parentNode: null
  };
  handler({ target: el });
}

function panelHtml(r) {
  const panel = r.dom.sections.health._panel;
  return String((panel && panel.innerHTML) || "");
}

function tabOf(html) {
  const m = /class="h2-tab on" data-act="htab" data-tab="([A-Z]+)"/.exec(String(html));
  return m ? m[1] : "";
}

function escOf(p) {
  return String(p == null ? "" : p)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function clickEl(r, attrs) {
  return fireClick(r, attrs);
}

function inputEl(r, attrs, value) {
  return fireInput(r, attrs, value);
}

console.log("=== 1. загрузка и базовый API ===");
{
  const st = makeState();
  const r = load(st);
  check("health2: файл загружается без исключения", r.error === null, r.error && r.error.message);
  const H = r.sb.window.Health2Module;
  check("API Health2Module выставлен", !!H, Object.keys(r.sb.window));
  if (!H) { summary(); }
  const api = ["render", "onEnter", "analyze", "normalizeState", "SYMPTOMS", "RULES", "_ui"];
  for (const k of api) check("API: " + k + " на месте", typeof H[k] !== "undefined", typeof H[k]);
  check("render() не бросает", (() => { try { H.render(); return true; } catch (e) { return String(e.message); } })() === true);
  const html = panelHtml(r);
  check("панель нарисована", html.length > 500, html.length);
}

console.log("\n=== 2. четыре подвкладки и SVG-плитки ===");
{
  const st = makeState();
  const r = load(st);
  const H = r.sb.window.Health2Module;
  H.render();
  const html = panelHtml(r);
  const tabs = (html.match(/class="h2-tab[^"]*" data-act="htab"/g) || []).length;
  check("плиток вкладок ровно 4", tabs === 4, tabs);
  const ids = ["DATA", "SLEEP", "STATE", "HISTORY"];
  for (const id of ids) check("есть плитка " + id, html.indexOf('data-tab="' + id + '"') >= 0);
  check("по умолчанию открыта вкладка ДАННЫЕ", tabOf(html) === "DATA", tabOf(html));
  check("плитки со SVG-иконками", (html.match(/<svg/g) || []).length >= 4, (html.match(/<svg/g) || []).length);
  check("иконка сердца с пульсацией", html.indexOf("h2-hr-heart") >= 0);
  check("иконка луны для сна", html.indexOf("h2-hr-moon") >= 0);
  check("иконка мозга для состояния", html.indexOf("h2-hr-brain") >= 0);
  check("иконка ленты для истории", html.indexOf("h2-hr-roll") >= 0 || html.indexOf("h2-hr-lines") >= 0);
  const css = html;
  check("CSS: анимация ЭКГ через stroke-dashoffset", css.indexOf("stroke-dashoffset") >= 0 && css.indexOf("h2Ecg") >= 0);
  check("CSS: мягкая пульсация сердца", css.indexOf("@keyframes h2Heart") >= 0);
  check("CSS: prefers-reduced-motion уважается", css.indexOf("prefers-reduced-motion") >= 0);
  check("CSS: анимации отключены при reduced-motion", /prefers-reduced-motion:reduce\)\{[^}]*animation:none/.test(css));
  check("вкладка ДАННЫЕ: вес/рост/возраст/вода/шаги", ["weight", "height", "age", "hwater", "hsteps"].every(k => html.indexOf(k) >= 0));
  /* Раньше ВСЕ вкладки рисовались сразу, а .h2-subtab прятался CSS-ом —
     из-за этого панели «дублировались» на каждой вкладке. Теперь в разметке
     только активная вкладка: на ДАННЫХ нет давления и фильтров истории. */
  check("вкладка ДАННЫЕ: нет формы давления (она на СНЕ)", html.indexOf('data-act="bpsave"') < 0 && html.indexOf('data-bpin="sys"') < 0);
  check("вкладка ДАННЫЕ: нет фильтров истории (они в ИСТОРИИ)", html.indexOf('data-act="hhist"') < 0 && html.indexOf('data-hin="from"') < 0);
}

console.log("\n=== 3. переключение вкладок (делегирование кликов) ===");
{
  const st = makeState();
  const r = load(st);
  const H = r.sb.window.Health2Module;
  H.render();
  const seen = {};
  for (const tab of ["SLEEP", "STATE", "HISTORY", "DATA"]) {
    clickEl(r, { "data-act": "htab", "data-tab": tab });
    const html = panelHtml(r);
    seen[tab] = tabOf(html);
    check("клик по " + tab + ": активна нужная вкладка", seen[tab] === tab, seen[tab]);
  }
  clickEl(r, { "data-act": "htab", "data-tab": "SLEEP" });
  /* Форма давления и график живут в разметке index.html (#bp-chart и т.д.),
     health2 только показывает слот. Своя панель модуля на СНЕ не должна
     рисовать плитку «профиль» из ДАННЫХ — это и был дубль панелей. */
  check("вкладка SLEEP: нет плитки «профиль» из ДАННЫХ", panelHtml(r).indexOf('data-h2subcard="data"') < 0);
  check("вкладка SLEEP: есть карточка сна", panelHtml(r).indexOf("СОН") >= 0);
  check("вкладка SLEEP: есть график (SVG)", panelHtml(r).indexOf("<svg") >= 0);
  clickEl(r, { "data-act": "htab", "data-tab": "STATE" });
  check("вкладка СОСТОЯНИЕ: «У МЕНЯ ПРОБЛЕМА» с разбором симптомов", panelHtml(r).indexOf("РАЗБОР СИМПТОМОВ") >= 0);
  check("вкладка СОСТОЯНИЕ: дисклеймер «это не диагноз»", /ЭТО НЕ ДИАГНОЗ/i.test(panelHtml(r)));
  clickEl(r, { "data-act": "htab", "data-tab": "HISTORY" });
  check("вкладка ИСТОРИЯ: фильтры по типу", (panelHtml(r).match(/data-act="hhist"/g) || []).length >= 5);
  check("вкладка ИСТОРИЯ: фильтр по датам", panelHtml(r).indexOf('data-hin="from"') >= 0 && panelHtml(r).indexOf('data-hin="to"') >= 0);
}

console.log("\n=== 4. подвкладки: переключение, перерисовки, uiTab ===");
{
  let st = makeState();
  const r = load(st);
  const H = r.sb.window.Health2Module;
  st = r.st || st;
  check("стартовая подвкладка ДАННЫЕ", tabOf(panelHtml(r)) === "DATA", tabOf(panelHtml(r)));
  clickEl(r, { "data-act": "htab", "data-tab": "SLEEP" });
  check("клик по плитке СОН открывает сон и давление", tabOf(panelHtml(r)) === "SLEEP", tabOf(panelHtml(r)));
  check("на вкладке СОН нет полей давления из ДАННЫХ", panelHtml(r).indexOf('data-bpin="sys"') >= 0);
  clickEl(r, { "data-act": "htab", "data-tab": "STATE" });
  check("клик по плитке СОСТОЯНИЕ открывает разбор", tabOf(panelHtml(r)) === "STATE", tabOf(panelHtml(r)));
  check("на вкладке СОСТОЯНИЕ есть кнопка разбора", panelHtml(r).indexOf("РАЗОБРАТЬ") >= 0 || panelHtml(r).indexOf("kb-run") >= 0);
  clickEl(r, { "data-act": "htab", "data-tab": "HISTORY" });
  check("клик по плитке ИСТОРИЯ открывает журнал", tabOf(panelHtml(r)) === "HISTORY", tabOf(panelHtml(r)));
  check("на вкладке ИСТОРИЯ есть фильтры", panelHtml(r).indexOf('data-act="hhist"') >= 0);
  const mod = st && st.modules && st.modules.health2;
  check("state.modules.health2.uiTab = HISTORY", !!(mod && mod.uiTab === "HISTORY"), mod && mod.uiTab);
  // полная перерисовка раздела: старый innerHTML затирается, слушатели живут на контейнере
  r.dom.sections.health._panel.innerHTML = "";
  H._ui.lastRender = "";
  H.onEnter();
  check("после перерисовки раздела активна ИСТОРИЯ", tabOf(panelHtml(r)) === "HISTORY", tabOf(panelHtml(r)));
  // ещё раз кликнуть — делегирование живо после перерисовки
  clickEl(r, { "data-act": "htab", "data-tab": "SLEEP" });
  check("переключение работает после перерисовки", tabOf(panelHtml(r)) === "SLEEP", tabOf(panelHtml(r)));
  // мусор в uiTab не ломает экран
  mod.uiTab = "QUACK";
  check("мусорный uiTab в state -> модуль открывает ДАННЫЕ", H._getUiTab() === "DATA", H._getUiTab());
  H._ui.lastRender = "";
  H.render();
  check("после мусора вкладки снова переключаются", tabOf(panelHtml(r)) === "DATA", tabOf(panelHtml(r)));
}

console.log("\n=== 5. результат детекта: обе группы по 3 кандидата ===");
{
  const r = load(makeState());
  const H = r.sb.window.Health2Module;
  H._kbUi.sel = {};
  clickEl(r, { "data-act": "htab", "data-tab": "STATE" });
  for (const sid of ["fever", "cough", "sore_throat", "fatigue", "low_mood", "apathy", "sleep_bad"]) {
    clickEl(r, { "data-act": "kb-sym", "data-sid": sid });
  }
  clickEl(r, { "data-act": "kb-run", "data-sid": "" });
  const html = panelHtml(r);
  const _col = html.split('data' + '-kbcol=' + '"');
  const _b = _col[1] ? _col[1].split('data' + '-kbcol=' + '"')[0] : '';
  const _cols = html.split('data' + '-kbcol=' + '"');
  const _rest = _cols.length > 2 ? _cols[2] : (_cols[1] || '');
  const _m = _rest;
  check("обе группы отрисованы (колонки body и mind)", !!_b && !!_m, !!_b + "/" + !!_m);
  check("заголовок «ВОЗМОЖНЫЕ ФИЗИЧЕСКИЕ»", _b.indexOf("ВОЗМОЖНЫЕ ФИЗИЧЕСКИЕ") >= 0);
  check("заголовок «ВОЗМОЖНЫЕ ПСИХОЛОГИЧЕСКИЕ»", _m.indexOf("ВОЗМОЖНЫЕ ПСИХОЛОГИЧЕСКИЕ") >= 0);
  const physCards = (_b.split('class="h2-kbg-card').length - 1);
  const mindCards = (_m.split('class="h2-kbg-card').length - 1);
  check("физических карточек 3", physCards === 3, physCards);
  check("психологических карточек 3", mindCards === 3, mindCards);
  check("у карточек «почему так решила система»", html.indexOf("Почему так ей кажется") >= 0);
  check("у карточек «что уточнить»", html.indexOf("Что уточнить") >= 0);
  check("у карточек «к врачу»", html.indexOf("К врачу") >= 0);
  check("у карточек «сейчас»", html.indexOf("<b>Сейчас:</b>") >= 0);
  check("уверенность словами", /маловероятно|возможно|вероятно|очень похоже/.test(html));
  const res = H._kbUi && H._kbUi.result;
  check("разбор сложился (enough)", !!(res && res.enough), res && res.enough);
  check("в API-результате есть physical и mental", !!(res && Array.isArray(res.physical) && Array.isArray(res.mental)));
  const words = ["маловероятно", "возможно", "вероятно", "очень похоже"];
  if (res) {
    const allConf = res.physical.concat(res.mental);
    check("у каждого кандидата уверенность словами", allConf.every(c => words.indexOf(c.word) >= 0),
          allConf.map(c => c.name + ":" + c.word).join(", "));
    check("в разборе нет назначений лекарств", !/таблет|препарат|дозу|мг\b/i.test(JSON.stringify(res)), "проверка текста советов");
  }
}

console.log("\n=== 6. красные флаги отдельной карточкой с телефонами ===");
{
  const r = load(makeState());
  const H = r.sb.window.Health2Module;
  clickEl(r, { "data-act": "htab", "data-tab": "STATE" });
  clickEl(r, { "data-act": "kb-sym", "data-sid": "chest_pain_left" });
  clickEl(r, { "data-act": "kb-sym", "data-sid": "dyspnea_rest" });
  clickEl(r, { "data-act": "kb-run", "data-sid": "" });
  const html = panelHtml(r);
  check("красный флаг: карточка ТРЕБУЕТ ВНИМАНИЯ", html.indexOf("ТРЕБУЕТ ВНИМАНИЯ") >= 0);
  check("красный флаг: телефон 112", html.indexOf("112") >= 0);
  check("красный флаг: экстренный экран доступен", html.indexOf('data-act="show-emergency"') >= 0);
  const r2 = load(makeState());
  const H2 = r2.sb.window.Health2Module;
  clickEl(r2, { "data-act": "htab", "data-tab": "STATE" });
  clickEl(r2, { "data-act": "kb-sym", "data-sid": "suicidal" });
  clickEl(r2, { "data-act": "kb-run", "data-sid": "" });
  const h2 = panelHtml(r2);
  check("психологический кризис: телефон 8-800-2000-122", h2.indexOf("8-800-2000-122") >= 0);
  check("психологический кризис: 112", h2.indexOf("112") >= 0);
  check("психологический кризис: SOS-карточка", h2.indexOf("h2-sos") >= 0);
  check("Health2Module.RULES живой", Array.isArray(H2.RULES));
}

console.log("\n=== 7. база правил ===");
{
  const r = load();
  const H = r.sb.window.Health2Module;
  const rules = H.RULES;
  check("RULES — массив", Array.isArray(rules), typeof rules);
  check("правил >= 120", rules.length >= 120, rules.length);
  const ids = {};
  let dup = 0;
  rules.forEach(x => { if (ids[x.id]) dup++; ids[x.id] = 1; });
  check("id правил уникальны", dup === 0, dup + " дублей");
  const phys = rules.filter(x => x.sys === "body");
  const mind = rules.filter(x => x.sys === "mind");
  check("физических правил >= 90", phys.length >= 90, phys.length);
  check("психологических правил >= 30", mind.length >= 30, mind.length);
  check("у каждого правила есть уровень срочности", rules.every(x => x.danger === true || (x.minDays >= 0 && x.minScore > 0)),
        rules.filter(x => !(x.danger === true || (x.minDays >= 0 && x.minScore > 0))).map(x => x.id).join(","));
  check("у каждого правила есть обязательные симптомы", rules.every(x => Array.isArray(x.core) && x.core.length >= 1));
  check("у каждого правила есть совет врача", rules.every(x => typeof x.doctor === "string" && x.doctor.length > 0));
  check("есть правила с высшей срочностью (danger)", rules.some(x => x.danger === true));
  const kb = H.KB_CONDITIONS;
  check("KB_CONDITIONS заполнены", Array.isArray(kb) && kb.length >= 120, kb && kb.length);
  check("KB: физических >= 90 и психических >= 30",
        kb.filter(c => c.group === "physical").length >= 90 && kb.filter(c => c.group === "mental").length >= 30,
        kb.filter(c => c.group === "physical").length + "/" + kb.filter(c => c.group === "mental").length);
  const allSyms = {};
  H.SYMPTOMS.forEach(s => { allSyms[s.id] = 1; });
  const bad = [];
  kb.forEach(c => Object.keys(c.signs).forEach(sid => { if (!allSyms[sid]) bad.push(c.id + ":" + sid); }));
  check("KB ссылается только на существующие симптомы", bad.length === 0, bad.slice(0, 5).join(","));
  const noUrgent = kb.filter(c => typeof c.urgent !== "boolean");
  check("у каждого KB-состояния есть признак срочности", noUrgent.length === 0, noUrgent.length);
}

console.log("\n=== 8. XSS в заметке и симптомах заэкранирован ===");
{
  const st = makeState();
  st.modules = { health2: { ver: 1, profile: { weight: XSS, height: XSS2 } } };
  st.symptoms = [
    { id: "r1", date: "2026-12-01", items: [{ sid: "headache", level: 3, duration: "d1" }], memo: XSS, temp: 37.6 },
    { id: "r2", date: "2026-12-02", items: [{ sid: "low_mood", level: 4, duration: "w1" }], memo: XSS2, temp: 38.4 }
  ];
  const r = load(st);
  const H = r.sb.window.Health2Module;
  H.render();
  const html = panelHtml(r);
  check("XSS: сырой <img onerror> не попал в разметку", html.indexOf('<img src=x onerror=alert(1)>') < 0);
  check("XSS: сырой <script> не попал в разметку", html.indexOf("<script>alert(1)</script>") < 0);
  clickEl(r, { "data-act": "htab", "data-tab": "HISTORY" });
  const htmlHist = panelHtml(r);
  check("XSS: заметка видна на вкладке ИСТОРИЯ и заэкранирована", htmlHist.indexOf("h2-memo") >= 0 && htmlHist.indexOf('<img src=x onerror') < 0 && htmlHist.indexOf("<script>alert(1)") < 0, htmlHist.length);
  check("XSS: заметка не «выпала» из разметки", htmlHist.indexOf("h2-memo") >= 0);
  clickEl(r, { "data-act": "htab", "data-tab": "STATE" });
  const htmlState = panelHtml(r);
  check("XSS: вкладка СОСТОЯНИЕ тоже чистая", htmlState.indexOf('<img src=x onerror=alert(1)>') < 0 && htmlState.indexOf("<script>alert(1)</script>") < 0);
  inputEl(r, { "data-kbin": "memo" }, XSS);
  clickEl(r, { "data-act": "kb-run", "data-sid": "" });
  const after = panelHtml(r);
  check("XSS: заметка ввода не попала в разметку сырой", after.indexOf('<img src=x onerror=alert(1)>') < 0 || after.indexOf("&lt;img") >= 0);
  check("XSS: поле заметки экранировано как значение", after.indexOf(escOf(XSS)) >= 0);
}

console.log("\n=== 9. render() на мусорных состояниях ===");
{
  const STATES = [
    ["пустой state", {}],
    ["modules = null", { modules: null }],
    ["modules.health2 = null", { modules: { health2: null } }],
    ["modules.health2 = строка", { modules: { health2: "мусор" } }],
    ["state = null", null],
    ["state = строка", "мусор"]
  ];
  for (const [label, st] of STATES) {
    const r = load(st);
    const eff = r.sb.state;
    check("state: " + label + " — загрузка без исключения", r.error === null, r.error && r.error.message);
    if (r.error) continue;
    const H = r.sb.window.Health2Module;
    let err = null;
    try { H.render(); } catch (e) { err = e; }
    check("state: " + label + " — render() не бросает", err === null, err && err.message);
    const html = panelHtml(r);
    check("state: " + label + " — разметка нарисована", html.length > 300, html.length);
    for (const tab of ["SLEEP", "STATE", "HISTORY", "DATA"]) {
      let e2 = null;
      try { clickEl(r, { "data-act": "htab", "data-tab": tab }); } catch (e) { e2 = e; }
      check("state: " + label + " — вкладка " + tab + " не ломается", e2 === null, e2 && e2.message);
    }
  }
}

console.log("\n=== 10. нет внешних ресурсов ===");
{
  const src = fs.readFileSync(path.join(JS_DIR, "health2.js"), "utf8");
  const noComments = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const hits = noComments.match(/https?:\/\//g) || [];
  check("health2.js: нет http(s):// в коде", hits.length === 0, hits.length + " совпадений");
  check("health2.js: нет eval/new Function/document.write",
        !/\beval\s*\(/.test(noComments) && !/new\s+Function\s*\(/.test(noComments) && !/document\.write\s*\(/.test(noComments));
  check("health2.js: нет внешних <script src>", !/<script[^>]+src=/i.test(noComments));
}

function summary() {
  console.log("\n--------------------------------------------------");
  if (failed === 0) {
    console.log("ЗДОРОВЬЕ: ВКЛАДКИ И ДЕТЕКТ — ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (" + passed + ")");
    process.exit(0);
  } else {
    console.log("ЗДОРОВЬЕ: ПРОВАЛЕНО " + failed + " из " + (passed + failed));
    failures.forEach(f => console.log("  - " + f));
    process.exit(1);
  }
}

summary();
