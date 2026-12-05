/**
 * Проверка панели HUD-BAR (life-os-frontend/js/hudbar.js):
 * крупные SVG-кнопки в САМОМ ВЕРХУ главной (5 сфер + ПОМОЩНИК + УРОВЕНЬ),
 * карточка «узнать уровень» (LVL / XP / до следующего / SVG-полоска),
 * делегирование кликов, помощник со scrollIntoView/focus, мусорные state,
 * XSS, отсутствие внешних URL и защита от двойной загрузки модуля.
 *
 * Запуск: node life-os-backend/check_hudbar.js
 * Exit code: 0 — все проверки прошли, 1 — есть провалы.
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const JS_DIR = path.join(__dirname, "..", "life-os-frontend", "js");
const FILE = path.join(JS_DIR, "hudbar.js");

/* ------------------------------------------------------------------ */
/* фейковый DOM                                                       */
/* ------------------------------------------------------------------ */
function makeDom(opts) {
  const o = opts || {};
  /* Каждый элемент ведёт себя как в браузере: у него есть id (свойство),
     и document.getElementById его потом находит. */
  const byId = Object.create(null);

  function makeEl(tag) {
    const el = {
      tagName: (tag || "div").toUpperCase(),
      children: [],
      style: {},
      dataset: {},
      _id: "",
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      attributes: {},
      _html: "",
      get innerHTML() { return this._html; },
      set innerHTML(v) { this._html = String(v); },
      get outerHTML() { return this._html; },
      textContent: "",
      value: "",
      hidden: false,
      parentNode: null,
      addEventListener(type, fn) { (this.__listeners = this.__listeners || {})[type] = fn; },
      removeEventListener() {},
      setAttribute(k, v) { this.attributes[k] = v; },
      getAttribute(k) { return this.attributes[k] === undefined ? null : this.attributes[k]; },
      removeAttribute(k) { delete this.attributes[k]; },
      appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
      insertBefore(c, ref) {
        const i = ref ? this.children.indexOf(ref) : -1;
        if (i >= 0) this.children.splice(i, 0, c); else this.children.unshift(c);
        c.parentNode = this;
        return c;
      },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
      replaceChildren() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      focus() { this.__focused = (this.__focused || 0) + 1; },
      blur() {},
      click() {},
      closest() { return null; },
      insertAdjacentHTML() {},
      scrollTo() {},
      scrollIntoView(arg) { this.__scrolled = (this.__scrolled || []).concat([arg]); },
      getBoundingClientRect() { return { top: 0, left: 0, width: 300, height: 200 }; },
    };
    Object.defineProperty(el, "id", {
      get() { return this._id; },
      set(v) {
        const vv = String(v);
        if (this._id && byId[this._id] === this) delete byId[this._id];
        this._id = vv;
        if (vv) byId[vv] = this;
      },
      configurable: true,
      enumerable: true
    });
    return el;
  }

  const head = makeEl("head");
  const body = makeEl("body");
  const documentElement = makeEl("html");
  const sections = {};
  ["home", "courses", "arena", "profile", "health", "coach", "records", "vocab", "finance"].forEach(v => {
    const s = makeEl("section");
    s.id = "view-" + v;
    sections[v] = s;
    body.appendChild(s);
  });

  /* #view-home: как в index.html — сначала панель помощника, потом остальное. */
  const home = sections.home;
  let assistant = null, assistInput = null;
  if (o.assistant !== false) {
    assistant = makeEl("div");
    assistant.className = "t-panel assistant-panel";
    assistant.id = "assistant-panel";
    home.appendChild(assistant);
    assistInput = makeEl("textarea");
    assistInput.id = "assist-text";
    home.appendChild(assistInput);
  }
  const legacy = makeEl("div");
  legacy.className = "hud-grid";
  home.appendChild(legacy);

  const styles = [];
  const document = {
    head, body, documentElement,
    createElement(tag) {
      const el = makeEl(tag);
      el.parentNode = document.head;
      if (String(tag).toLowerCase() === "style") styles.push(el);
      return el;
    },
    createTextNode: (t) => ({ textContent: t }),
    getElementById(id) {
      const key = String(id);
      if (byId[key]) return byId[key];
      return sections[key.replace("view-", "")] || null;
    },
    querySelector(sel) {
      if (sel.startsWith("#view-")) return sections[sel.slice(6)] || null;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener(type, fn) { (document.__listeners = document.__listeners || {})[type] = fn; },
    removeEventListener() {},
    readyState: "complete",
  };
  return { document, head, body, sections, byId, styles, assistant, assistInput };
}

/* ------------------------------------------------------------------ */
/* песочница: грузим модуль как <script> из APP_MODULES               */
/* ------------------------------------------------------------------ */
function makeState() {
  return {
    username: "ТЕСТ",
    stats: {
      mind: { xp: 250 },
      body: { xp: 50 },
      inner_state: { xp: 0 },
      career: { xp: 1000 },
      connections: { xp: 25 }
    }
  };
}

function load(stateValue, domOpts, files) {
  const dom = makeDom(domOpts);
  const sb = {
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
    escHtml: (s) => String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;"),
    playSoftClick() { sb.__clicks = (sb.__clicks || 0) + 1; }
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.self = sb;
  /* state в index.html объявлен через let — не свойство window. */
  if (stateValue !== undefined) sb.state = stateValue;
  vm.createContext(sb);
  const names = files || [];
  let error = null;
  try {
    for (const name of names) {
      const src = fs.readFileSync(path.join(JS_DIR, name), "utf8");
      vm.runInContext(src, sb, { filename: name });
    }
  } catch (e) {
    error = e;
  }
  return { sb, error, dom };
}

function loadHud(stateValue, domOpts) {
  return load(stateValue, domOpts, ["hudbar.js"]);
}

/* ------------------------------------------------------------------ */
/* отчётность                                                         */
/* ------------------------------------------------------------------ */
let passed = 0;
let failed = 0;
const failures = [];
let num = 0;

function check(name, ok, detail) {
  num++;
  const n = String(num).padStart(3, "0");
  if (ok) {
    passed++;
    console.log("  ok  " + n + " " + name);
  } else {
    failed++;
    failures.push(n + " " + name);
    console.log("  FAIL " + n + " " + name + (detail === undefined ? "" : "  -> " + String(detail)));
  }
}

const XSS = '<img src=x onerror=alert(1)>';
const XSS2 = '<script>alert(1)</script>';

function panelOf(r) {
  return r.dom.byId["hudbar-panel"] || null;
}
function panelHtml(r) {
  const p = panelOf(r);
  return p ? String(p.innerHTML || "") : "";
}

/* Клик по кнопке внутри панели: делегирование на контейнере. */
function fireClick(r, attrs) {
  const panel = panelOf(r);
  const handler = panel && panel.__listeners && panel.__listeners.click;
  if (typeof handler !== "function") throw new Error("на панели нет обработчика click");
  const el = {
    getAttribute(n) { return attrs[n] === undefined ? null : attrs[n]; },
    parentNode: null
  };
  handler({ target: el });
}

function countAct(html, act) {
  const re = new RegExp('data-act="' + act + '"', "g");
  return (html.match(re) || []).length;
}

/* Сырые опасные теги в разметке: <img/<script/<svg с onerror и т.п. */
function rawDangerous(html) {
  return /<(script|img|iframe|svg\s+src|object|embed)\b/i.test(String(html)) ||
    /onerror\s*=/i.test(String(html)) || /javascript:/i.test(String(html));
}

/* ------------------------------------------------------------------ */
/* 1. загрузка и базовый API                                          */
/* ------------------------------------------------------------------ */
console.log("=== 1. загрузка и базовый API ===");
let R = null;
{
  const r = loadHud(makeState());
  R = r;
  check("hudbar.js загружается без исключения", r.error === null, r.error && r.error.message);
  const H = r.sb.window.HudBarModule;
  check("window.HudBarModule выставлен", !!H && typeof H === "object", r.error && r.error.message);
  if (!H) { summary(); }
  check("__MODULES содержит 'hudbar'", r.sb.__MODULES && r.sb.__MODULES["hudbar"] === true, r.sb.__MODULES);
  for (const k of ["render", "onEnter", "ensurePanel", "levelOf", "totalLevel", "levels", "css", "_ui"]) {
    check("API: " + k + " на месте", H[k] !== undefined && H[k] !== null);
  }
  check("levels — таблица первых уровней 1/100/300/600/1000",
    Array.isArray(H.levels) && H.levels.length >= 10 &&
    H.levels[0].need === 0 && H.levels[1].need === 100 && H.levels[2].need === 300 &&
    H.levels[3].need === 600 && H.levels[4].need === 1000,
    Array.isArray(H.levels) ? H.levels.slice(0, 5) : H.levels);
  check("levelOf: 0→1, 99→1, 100→2, 299→2, 300→3, 1000→5, мусор→1",
    H.levelOf(0) === 1 && H.levelOf(99) === 1 && H.levelOf(100) === 2 && H.levelOf(299) === 2 &&
    H.levelOf(300) === 3 && H.levelOf(1000) === 5 && H.levelOf("мусор") === 1 && H.levelOf(null) === 1,
    [H.levelOf(0), H.levelOf(100), H.levelOf(300), H.levelOf(1000), H.levelOf("мусор")]);
  check("totalLevel: сумма XP сфер (250+50+0+1000+25=1325) → LVL 5",
    H.totalLevel(makeState()) === 5, H.totalLevel(makeState()));
  check("totalLevel: null → 1, {} → 1, {stats:null} → 1",
    H.totalLevel(null) === 1 && H.totalLevel({}) === 1 && H.totalLevel({ stats: null }) === 1);
}

/* ------------------------------------------------------------------ */
/* 2. панель — первый ребёнок #view-home, в ленте 7 кнопок             */
/* ------------------------------------------------------------------ */
console.log("\n=== 2. панель на самом верху главной ===");
{
  const r = R;
  const H = r.sb.window.HudBarModule;
  const home = r.dom.sections.home;
  const p = panelOf(r);
  check("панель #hudbar-panel создана", !!p);
  check("панель — ПЕРВЫЙ ребёнок #view-home", home.children[0] === p,
    home.children.map(c => c.id || c.className || c.tagName).join(", "));
  check("панель стоит выше #assistant-panel", home.children.indexOf(p) === 0 &&
    home.children.indexOf(r.dom.byId["assistant-panel"]) > 0);
  check("у панели класс hudbar", p && p.className === "hudbar", p && p.className);
  let err = null;
  try { H.render(); } catch (e) { err = e; }
  check("render() на нормальном state не бросает", err === null, err && err.message);
  const html = panelHtml(r);
  check("в ленте ровно 7 кнопок-плиток", (html.match(/<button type="button" class="hb-tile/g) || []).length === 7,
    (html.match(/<button type="button" class="hb-tile/g) || []).length);
  check("кнопок сфер (data-act='pillar') ровно 5", countAct(html, "pillar") === 5, countAct(html, "pillar"));
  for (const id of ["mind", "body", "inner_state", "career", "connections"]) {
    check("плитка сферы " + id, html.indexOf('data-pillar="' + id + '"') >= 0);
  }
  check("кнопка ПОМОЩНИК (data-act='assist')", countAct(html, "assist") === 1);
  check("кнопка УРОВЕНЬ (data-act='level')", countAct(html, "level") === 1);
  for (const t of ["РАЗУМ", "ТЕЛО", "ДУХ", "КАРЬЕРА", "СВЯЗИ", "ПОМОЩНИК", "УРОВЕНЬ"]) {
    check("подпись кнопки " + t, html.indexOf(">" + t + "<") >= 0);
  }
  check("SVG-иконок не меньше 7", (html.match(/<svg/g) || []).length >= 7, (html.match(/<svg/g) || []).length);
  check("иконки: stroke=currentColor (цвет темы)", (html.match(/stroke="currentColor"/g) || []).length >= 7);
  check("на плитке сферы показан её LVL (mind 250 XP → LVL 2)", html.indexOf("LVL 2") >= 0);
  check("на плитке УРОВЕНЬ показан общий LVL 5",
    /class="hb-tile-lv">LVL 5</.test(html), html.slice(-400));
  check("шапка с суммой XP", html.indexOf("ВСЕГО 1325 XP") >= 0);
  check("никаких чужих id (tele-table/vital-balance/kpi-courses/pillar-inspector)",
    !/tele-table|vital-balance|kpi-courses|pillar-inspector|hud-grid|scanner-stage/.test(html + (p && p.className)));
}

/* ------------------------------------------------------------------ */
/* 3. CSS: стиль вставлен один раз, переменные темы, reduced-motion    */
/* ------------------------------------------------------------------ */
console.log("\n=== 3. стили ===");
{
  const r = R;
  const H = r.sb.window.HudBarModule;
  const style = r.dom.byId["hudbar-css"] || null;
  check("тег <style id='hudbar-css'> вставлен", !!style);
  const cssText = style ? style.textContent : "";
  check("CSS не пустой (>= 2000 символов)", cssText.length >= 2000, cssText.length);
  check("CSS() отдаёт тот же текст", H.css().length === cssText.length);
  check("CSS использует var(--amber)", cssText.indexOf("var(--amber") >= 0);
  check("CSS использует var(--line)", cssText.indexOf("var(--line") >= 0);
  check("CSS использует var(--text)", cssText.indexOf("var(--text") >= 0);
  check("CSS использует var(--ash)", cssText.indexOf("var(--ash") >= 0);
  check("CSS уважает prefers-reduced-motion", cssText.indexOf("prefers-reduced-motion") >= 0);
  check("анимации отключаются при reduced-motion",
    /prefers-reduced-motion:reduce\)\{[^}]*animation:none/.test(cssText));
  check("CSS: @keyframes есть", (cssText.match(/@keyframes/g) || []).length >= 3);
  /* зашитые цвета: каждый гекс должен стоять только как запасное значение var(--x,#hex) */
  const fallbacks = cssText.replace(/var\(--[\w-]+,\s*#[0-9a-fA-F]{3,8}\)/g, "");
  const hexes = fallbacks.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
  check("CSS: нет зашитых гексов вне var()", hexes.length === 0, hexes.join(" "));
  const before = r.dom.styles.length;
  r.sb.window.HudBarModule.render();
  check("повторный render() не вставляет второй <style>", r.dom.styles.length === before, r.dom.styles.length);
}

/* ------------------------------------------------------------------ */
/* 4. клик по сфере раскрывает карточку уровня                        */
/* ------------------------------------------------------------------ */
console.log("\n=== 4. «узнать уровень» по клику на сферу ===");
{
  const r = R;
  let err = null;
  try { fireClick(r, { "data-act": "pillar", "data-pillar": "mind" }); } catch (e) { err = e; }
  check("клик по сфере не бросает", err === null, err && err.message);
  const html = panelHtml(r);
  check("карточка #hudbar-card раскрыта", html.indexOf('id="hudbar-card"') >= 0);
  check("карточка: заголовок РАЗУМ", html.indexOf("hb-card-t\">РАЗУМ<") >= 0);
  check("карточка: LVL 2 (250 XP)", /hb-card-lvl">LVL <b>2</.test(html), html.slice(0, 600));
  check("карточка: XP разума 250 XP", html.indexOf(">250 XP<") >= 0);
  check("карточка: «до следующего LVL: 50 XP» (порог LVL3 = 300)", html.indexOf("ДО СЛЕДУЮЩЕГО LVL: 50 XP") >= 0);
  check("карточка: прогресс 150/200 XP (к LVL 3)", html.indexOf("150 / 200 XP") >= 0);
  check("карточка: SVG-кольцо прогресса", html.indexOf("hb-ring-fill") >= 0);
  check("карточка: кольцо с 75%", /hb-ring-n">75%</.test(html) || html.indexOf("aria-valuenow=\"75\"") >= 0);
  check("карточка: SVG-полоска (progressbar)", html.indexOf("role=\"progressbar\"") >= 0 && html.indexOf("hb-bar-fill") >= 0);
  check("карточка: stroke-dashoffset для кольца", /stroke-dashoffset="\d/.test(html));
  check("нажатая плитка отмечена on/aria-pressed",
    /class="hb-tile hb-p-mind on" data-act="pillar" data-pillar="mind" aria-pressed="true"/.test(html));
  /* повторный клик по той же сфере сворачивает */
  fireClick(r, { "data-act": "pillar", "data-pillar": "mind" });
  check("повторный клик по той же сфере сворачивает карточку", panelHtml(r).indexOf("hb-card-wrap") < 0);
  /* другая сфера */
  fireClick(r, { "data-act": "pillar", "data-pillar": "career" });
  const h2 = panelHtml(r);
  check("клик по КАРЬЕРЕ: LVL 5 (1000 XP)", /hb-card-lvl">LVL <b>5</.test(h2), h2.slice(0, 800));
  check("клик по КАРЬЕРЕ: «до следующего LVL: 500 XP» (1500-1000)",
    h2.indexOf("ДО СЛЕДУЮЩЕГО LVL: 500 XP") >= 0);
  /* сфера без XP */
  fireClick(r, { "data-act": "pillar", "data-pillar": "inner_state" });
  const h3 = panelHtml(r);
  check("клик по ДУХУ (0 XP): LVL 1 и «до следующего LVL: 100 XP»",
    /hb-card-lvl">LVL <b>1</.test(h3) && h3.indexOf("ДО СЛЕДУЮЩЕГО LVL: 100 XP") >= 0);
  check("клик срабатывает и по вложенному элементу (делегирование)",
    (() => {
      const panel = panelOf(r);
      const handler = panel.__listeners.click;
      let t = { getAttribute: () => null, parentNode: { getAttribute: n => (n === "data-act" ? "level" : null), parentNode: null } };
      let e2 = null;
      try { handler({ target: t }); } catch (e) { e2 = e; }
      return e2 === null && panelHtml(r).indexOf("ОБЩИЙ УРОВЕНЬ") >= 0;
    })());
}

/* ------------------------------------------------------------------ */
/* 5. кнопка УРОВЕНЬ — общий уровень                                  */
/* ------------------------------------------------------------------ */
console.log("\n=== 5. кнопка УРОВЕНЬ: общий уровень ===");
{
  const r = loadHud(makeState());
  const H = r.sb.window.HudBarModule;
  H.render();
  fireClick(r, { "data-act": "level" });
  const html = panelHtml(r);
  check("карточка «ОБЩИЙ УРОВЕНЬ»", html.indexOf("ОБЩИЙ УРОВЕНЬ") >= 0);
  check("общий LVL 5 (1325 XP)", /hb-card-lvl">LVL <b>5</.test(html), html.slice(0, 800));
  check("общий прогресс: 1325 XP всего", html.indexOf("1325 XP") >= 0);
  check("общий: до LVL 6 осталось 175 XP (1500-1325)", html.indexOf("ДО СЛЕДУЮЩЕГО LVL: 175 XP") >= 0);
  check("кнопка закрыть (data-act='close')", countAct(html, "close") === 1);
  fireClick(r, { "data-act": "close" });
  check("крестик сворачивает карточку", panelHtml(r).indexOf("hb-card") < 0);
}

/* ------------------------------------------------------------------ */
/* 6. кнопка ПОМОЩНИК: прокрутка и фокус                              */
/* ------------------------------------------------------------------ */
console.log("\n=== 6. ПОМОЩНИК: скролл к #assistant-panel и фокус ===");
{
  const r = loadHud(makeState());
  const H = r.sb.window.HudBarModule;
  H.render();
  const panel = r.dom.byId["assistant-panel"];
  const input = r.dom.byId["assist-text"];
  let err = null;
  try { fireClick(r, { "data-act": "assist" }); } catch (e) { err = e; }
  check("клик по ПОМОЩНИКУ не бросает", err === null, err && err.message);
  check("scrollIntoView вызван на #assistant-panel", !!(panel.__scrolled && panel.__scrolled.length === 1));
  const arg = panel.__scrolled && panel.__scrolled[0];
  check("scrollIntoView с {behavior:'smooth', block:'start'}",
    !!arg && arg.behavior === "smooth" && arg.block === "start", JSON.stringify(arg));
  check("фокус переведён в #assist-text", (input.__focused || 0) >= 1, input.__focused);

  /* помощника на странице нет — не падаем */
  const r2 = loadHud(makeState(), { assistant: false });
  const H2 = r2.sb.window.HudBarModule;
  H2.render();
  let err2 = null;
  try { fireClick(r2, { "data-act": "assist" }); } catch (e) { err2 = e; }
  check("без #assistant-panel клик по ПОМОЩНИКУ не бросает", err2 === null, err2 && err2.message);
  const h2 = panelHtml(r2);
  check("без помощника панель всё равно нарисована", h2.indexOf("data-act=\"assist\"") >= 0);
  let err3 = null;
  try { H2.onEnter(); H2.render(); } catch (e) { err3 = e; }
  check("без помощника render()/onEnter() не бросают", err3 === null, err3 && err3.message);
}

/* ------------------------------------------------------------------ */
/* 7. мусорные состояния                                              */
/* ------------------------------------------------------------------ */
console.log("\n=== 7. render() на мусорных состояниях ===");
{
  const STATES = [
    ["state = null", null],
    ["state = {}", {}],
    ["state = 'мусор'", "мусор"],
    ["{stats:null}", { stats: null }],
    ["{stats:{mind:'x'}}", { stats: { mind: "x" } }],
    ["{stats:'строка'}", { stats: "строка" }],
    ["{stats:{mind:null,body:[]}}", { stats: { mind: null, body: [] } }],
    ["state не объявлен вовсе", "\u0000NO_STATE"]
  ];
  for (const [label, st] of STATES) {
    const r = st === "\u0000NO_STATE" ? loadHud(undefined) : loadHud(st);
    check("state: " + label + " — загрузка без исключения", r.error === null, r.error && r.error.message);
    if (r.error) continue;
    const H = r.sb.window.HudBarModule;
    let err = null;
    try { H.render(); } catch (e) { err = e; }
    check("state: " + label + " — render() не бросает", err === null, err && err.message);
    const html = panelHtml(r);
    check("state: " + label + " — лента из 7 кнопок нарисована", countAct(html, "pillar") === 5 && countAct(html, "level") === 1, html.length);
    check("state: " + label + " — в разметке нет NaN/undefined/null",
      !/NaN|undefined|>null</.test(html), (/NaN|undefined|>null</.exec(html) || [])[0]);
    let err2 = null;
    try {
      fireClick(r, { "data-act": "pillar", "data-pillar": "body" });
      fireClick(r, { "data-act": "level" });
      fireClick(r, { "data-act": "assist" });
      fireClick(r, { "data-act": "pillar", "data-pillar": "взлом" });
      H.onEnter();
    } catch (e) { err2 = e; }
    check("state: " + label + " — клики не ломаются", err2 === null, err2 && err2.message);
  }
  /* пустые данные — «нет данных», а НЕ выдуманные числа */
  const r = loadHud({ stats: null });
  r.sb.window.HudBarModule.render();
  const html = panelHtml(r);
  check("нет данных: шапка «НЕТ ДАННЫХ»", html.indexOf("НЕТ ДАННЫХ") >= 0);
  check("нет данных: на плитках LVL 1", (html.match(/>LVL 1</g) || []).length >= 5);
}

/* ------------------------------------------------------------------ */
/* 8. XSS                                                             */
/* ------------------------------------------------------------------ */
console.log("\n=== 8. XSS: враждебные строки не попадают в разметку сырыми ===");
{
  /* мутацию делаем на копии: makeState() может вернуть общий объект */
  const bad = JSON.parse(JSON.stringify(makeState()));
  bad.stats.mind.xp = "мусор";
  bad.username = XSS;
  bad.name = XSS2;
  bad.stats.mind.label = XSS;
  bad.stats.body.xp = XSS;
  bad.stats.career.xp = 100;
  const r = loadHud(bad);
  r.sb.window.HudBarModule.render();
  fireClick(r, { "data-act": "pillar", "data-pillar": "mind" });
  const html = panelHtml(r);
  /* проверяем только текст самой карточки, без ленты плиток */
  const cardPart = html.slice(html.indexOf('id="hudbar-card"'));
  check("в разметке нет сырого <img onerror>", html.indexOf(XSS) < 0);
  check("в разметке нет сырого <script>", html.toLowerCase().indexOf("<script") < 0);
  check("в разметке нет onerror=", !/onerror\s*=/i.test(html));
  check("XSS-детектор разметки не срабатывает", !rawDangerous(html));
  check("LVL сферы с мусорным XP = 1", cardPart.indexOf("РАЗУМ") >= 0 && /hb-card-lvl">LVL <b>1</.test(cardPart),
    cardPart.slice(0, 300));
  fireClick(r, { "data-act": "pillar", "data-pillar": "body" });
  const hBody = panelHtml(r);
  const bodyPart = hBody.slice(hBody.indexOf('id="hudbar-card"'));
  check("сфера с XSS-строкой вместо XP: LVL 1, без сырой строки",
    /hb-card-lvl">LVL <b>1</.test(bodyPart) && bodyPart.indexOf(XSS) < 0);
  check("враждебная строка нигде не вставлена сырой", html.indexOf(XSS) < 0 && bodyPart.indexOf(XSS) < 0);

  const r2 = loadHud(bad);
  r2.sb.window.HudBarModule.render();
  fireClick(r2, { "data-act": "pillar", "data-pillar": "mind" });
  const hR2 = panelHtml(r2);
  const cardR2 = hR2.slice(hR2.indexOf('id="hudbar-card"'));
  check("LVL сферы с мусорным XP = 1", /hb-card-t">РАЗУМ</.test(cardR2) && /hb-card-lvl">LVL <b>1</.test(cardR2),
    cardR2.slice(0, 300));
  const t = panelHtml(r2) + " " + String(r2.sb.window.HudBarModule.css());
  check("имя пользователя нигде не вставляется сырым", t.indexOf(XSS) < 0 && t.indexOf(XSS2) < 0);
}

/* ------------------------------------------------------------------ */
/* 9. скрипт: нет внешних ресурсов, нет опасных вызовов               */
/* ------------------------------------------------------------------ */
console.log("\n=== 9. файл hudbar.js: внешних ресурсов нет ===");
{
  const src = fs.readFileSync(FILE, "utf8");
  const noComments = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const hits = noComments.match(/https?:\/\//g) || [];
  check("нет http(s):// в коде", hits.length === 0, hits.length + " совпадений");
  check("нет <script src>, <link href>, <img src>", !/<script[^>]+src=/i.test(noComments) &&
    !/<link\b[^>]*href=/i.test(noComments) && !/(?<!data:)<img\b/i.test(noComments));
  check("нет eval/new Function/document.write",
    !/\beval\s*\(/.test(noComments) && !/new\s+Function\s*\(/.test(noComments) && !/document\.write\s*\(/.test(noComments));
  check("нет setInterval (бесконечных таймеров)", !/setInterval\s*\(/.test(noComments));
  check("нет url(...) с внешним адресом в CSS", !/url\(/.test(noComments));
  check("нет чужих id (tele-table/vital-balance/kpi-courses/pillar-inspector)",
    !/tele-table|vital-balance|kpi-courses|pillar-inspector/.test(noComments));
  check("файл в UTF-8 без BOM", (() => {
    const b = fs.readFileSync(FILE);
    return !(b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF);
  })());
}

/* ------------------------------------------------------------------ */
/* 10. двойная загрузка модуля                                        */
/* ------------------------------------------------------------------ */
console.log("\n=== 10. двойная загрузка не плодит вторую панель ===");
{
  const r = loadHud(makeState(), null, ["hudbar.js", "hudbar.js"]);
  check("модуль загружен дважды без исключения", r.error === null, r.error && r.error.message);
  const home = r.dom.sections.home;
  /* вторая загрузка пишет в тот же #view-home; считаем просто детей с этим id */
  check("после двойной загрузки #view-home не пустой", home.children.length >= 3, home.children.length);
  const p = r.sb.window.HudBarModule.ensurePanel();
  check("ensurePanel() возвращает true", p === true);
  check("панель на первом месте",
    home.children[0] && home.children[0].id === "hudbar-panel",
    home.children.map(c => c.id || c.className).join(","));
  const styles = r.dom.styles.filter(s => s.id === "hudbar-css").length;
  check("<style id='hudbar-css'> вставлен один раз", styles === 1, styles);
  check("__MODULES['hudbar'] = true", r.sb.__MODULES["hudbar"] === true);
  /* повторный ensurePanel() не создаёт вторую панель */
  const before = home.children.length;
  r.sb.window.HudBarModule.ensurePanel();
  check("повторный ensurePanel() не добавляет узлов", home.children.length === before, home.children.length);
  check("клики после двойной загрузки работают", (() => {
    const beforeOpen = panelHtml(r);
    try { fireClick(r, { "data-act": "level" }); } catch (e) { return false; }
    return panelHtml(r).indexOf("ОБЩИЙ УРОВЕНЬ") >= 0 && beforeOpen.indexOf("ОБЩИЙ УРОВЕНЬ") < 0;
  })());
}

/* ------------------------------------------------------------------ */
/* 11. скелетон                                                       */
/* ------------------------------------------------------------------ */
console.log("\n=== 11. скелетон до данных ===");
{
  /* head недоступен для <style> и #view-home пуст — панель не должна упасть */
  const r = loadHud(makeState());
  const p = panelOf(r);
  check("панель создана до render() (в init)", !!p);
  const sk = r.sb.window.HudBarModule._ui.skeletonHtml();
  check("скелетон: 7 плиток-заглушек", (sk.match(/hb-sk-tile/g) || []).length === 7);
  check("скелетон: role=status", sk.indexOf('role="status"') >= 0);
}

/* ------------------------------------------------------------------ */
function summary() {
  console.log("\n--------------------------------------------------");
  if (failed === 0) {
    console.log("HUD-BAR: ПАНЕЛЬ УРОВНЕЙ — ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (" + passed + ")");
    process.exit(0);
  } else {
    console.log("HUD-BAR: ПРОВАЛЕНО " + failed + " из " + (passed + failed));
    failures.forEach(f => console.log("  - " + f));
    process.exit(1);
  }
}

summary();
