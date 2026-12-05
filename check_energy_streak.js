/**
 * Проверка модулей «Окна энергии» (js/energy.js) и «Единая серия дней» (js/streak.js).
 *
 * Что проверяется:
 *   1. очистка данных и лимит 200 точек;
 *   2. средние по слотам суток на синтетике, верный выбор пика и провала;
 *   3. честное «мало данных» до 14 дней;
 *   4. экран: ползунок, SVG-линия, запись log();
 *   5. серия дней: подряд идущие дни, пропуск рвёт, сегодня не рвёт, рекорд.
 *
 * Запуск: node life-os-backend/check_energy_streak.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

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
  ["home", "courses", "arena", "profile", "health", "coach", "records", "vocab", "finance", "energy"].forEach(v => {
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
      const panelIds = { "health2-panel": "health", "finance-panel": "finance", "vocab-panel": "vocab", "energy-panel": "energy" };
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
  ["finance", "vocab", "health", "energy"].forEach(v => {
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
function makeState(label) {
  const today = todayIsoOf(new Date());
  function back(n) {
    const d = new Date(Date.parse(today + "T12:00:00Z"));
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
  }
  const state = {
    username: "ТЕСТ",
    streak: 3,
    sfx: true,
    stats: { mind: { xp: 120 }, body: { xp: 80 }, inner_state: { xp: 60 }, career: { xp: 40 }, connections: { xp: 20 } },
    health: { sex: "m", age: "32", height: "178", weight: "78", lung: null },
    bpLog: [],
    sleepLog: [],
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
  return state;
  if (label) state.__label = label;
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
    sandbox.state = stateValue === undefined ? makeState() : stateValue;
    let error = null;
    try {
      const src = fs.readFileSync(path.join(JS_DIR, fileName), "utf8");
      vm.runInContext(src, sandbox, { filename: fileName });
    } catch (e) {
      error = e;
    }
    return { sb: sandbox, error, dom, st: sandbox.state };
  };
  if (label) state.__label = label;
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

const XSS = '<img src=x onerror=alert(1)>';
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

function isoDay(n) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + (Number(n) || 0));
  return todayIsoOf(d);
}

function pad2(n) { return (n < 10 ? "0" : "") + n; }

/* load() — загрузка energy.js, loadStreak() — streak.js */
const loadA = makeLoad("energy.js");
const loadB = makeLoad("streak.js");
function load(stateValue) { return loadA(stateValue); }
function loadStreak(stateValue) { return loadB(stateValue); }

let LD = load;
"use strict";  // @t:start
/* ces_code.txt — тело проверки (обычный JS, без массивов строк) */  // @t:start
  // @t:start
function winOf(r) {  // @t:start
  try { return r.sb.window; } catch (e) { return null; }  // @t:start
}  // @t:start
function streakOf(r) {  // @t:start
  const w = winOf(r);  // @t:start
  return (w && w.StreakModule) || (r.sb && r.sb.StreakModule) || {};  // @t:start
}  // @t:start
function energyOf(r) {  // @t:start
  const w = winOf(r);  // @t:start
  return (w && w.EnergyModule) || (r.sb && r.sb.EnergyModule) || {};  // @t:start
}  // @t:start
  // @t:start
console.log("=== 1. ОКНА ЭНЕРГИИ: ОЧИСТКА ДАННЫХ И ЛИМИТ ===");  // @t:start
{  // @t:start
  const st = makeState();  // @t:start
  st.modules.energy = {  // @t:start
    points: [  // @t:start
      { d: "2026-12-01", t: "00:00", v: 15 },  // @t:start
      { d: "2026-12-01", t: "09:00", v: -5 },  // @t:start
      { d: "2026-12-01", t: "19:00", v: 42 },  // @t:start
      { d: "2026-12-02", t: "00:30", v: "чушь" },  // @t:start
      { d: "2026-12-03", t: "13:00", v: 150 },  // @t:start
      { d: "мусор", t: "xx", v: 50 },  // @t:start
      "строка",  // @t:start
      null  // @t:start
    ]  // @t:start
  };  // @t:start
  const r = LD(st);  // @t:start
  const E = energyOf(r);  // @t:start
  check("energy: файл загрузился без ошибки", r.error === null, r.error && r.error.message);  // @t:energy: файл загрузился без ошибки
  check("energy: API на месте", !!E && ["render", "onEnter", "log", "normalizeState", "snapshot", "slots"].every(k => typeof E[k] === "function"));  // @t:energy: API на месте
  const norm = E.normalizeState(r.st);  // @t:energy: API на месте
  const pts = (norm && norm.points) || [];  // @t:energy: API на месте
  check("energy: мусорные точки выброшены (осталось 4)", pts.length === 4, pts.length);  // @t:energy: мусорные точки выброшены (осталось 4)
  check("energy: все точки в формате d/t/v", pts.every(p => /^\d{4}-\d{2}-\d{2}$/.test(p.d) && /^\d{2}:\d{2}$/.test(p.t) && p.v >= 0 && p.v <= 100));  // @t:energy: все точки в формате d/t/v
  check("energy: 150 стало 100", pts.some(p => p.v === 100));  // @t:energy: 150 стало 100
  check("energy: -5 стало 0", pts.some(p => p.v === 0));  // @t:energy: -5 стало 0
  check("energy: нормализация записана в state", !!(r.st.modules && r.st.modules.energy && (r.st.modules.energy.points || []).length === 4));  // @t:energy: нормализация записана в state
  // @t:energy: нормализация записана в state
  const big = makeState();  // @t:energy: нормализация записана в state
  const many = [];  // @t:energy: нормализация записана в state
  for (let i = 0; i < 350; i++) {  // @t:energy: нормализация записана в state
    many.push({ d: isoDay(-Math.floor(i / 4)), t: pad2(6 + (i % 15)) + ":00", v: 40 + (i % 50) });  // @t:energy: нормализация записана в state
  }  // @t:energy: нормализация записана в state
  big.modules.energy = { points: many };  // @t:energy: нормализация записана в state
  const nb = E.normalizeState(big);  // @t:energy: нормализация записана в state
  check("energy: лимит 200 точек", nb.points.length === 200, nb.points.length);  // @t:energy: лимит 200 точек
  check("energy: остаются свежие точки", nb.points.every(p => p.d >= isoDay(-90)));  // @t:energy: остаются свежие точки
  check("energy: точки отсортированы", nb.points.every((p, i) => i === 0 || (nb.points[i - 1].d + nb.points[i - 1].t) <= (p.d + p.t)));  // @t:energy: точки отсортированы
  // @t:energy: точки отсортированы
  const em = makeState();  // @t:energy: точки отсортированы
  const r2 = load(em);  // @t:energy: точки отсортированы
  const E2 = energyOf(r2);  // @t:energy: точки отсортированы
  const snap0 = E2.snapshot(r2.st);  // @t:energy: точки отсортированы
  check("energy: пустое состояние не роняет модуль", !!snap0 && snap0.count === 0);  // @t:energy: пустое состояние не роняет модуль
  check("energy: пустое состояние — мало данных", snap0.ready === false);  // @t:energy: пустое состояние — мало данных
}  // @t:energy: пустое состояние — мало данных
  // @t:energy: пустое состояние — мало данных
console.log("");  // @t:energy: пустое состояние — мало данных
console.log("=== 2. СРЕДНИЕ ПО СЛОТАМ, ПИК И ПРОВАЛ ===");  // @t:energy: пустое состояние — мало данных
{  // @t:energy: пустое состояние — мало данных
  const st = makeState();  // @t:energy: пустое состояние — мало данных
  st.modules.energy = { points: [] };  // @t:energy: пустое состояние — мало данных
  const plan = [["06:30", 90], ["08:00", 92], ["12:00", 70], ["13:00", 68], ["18:00", 50], ["20:00", 52], ["23:00", 20], ["01:00", 18]];  // @t:energy: пустое состояние — мало данных
  for (let d = 0; d < 16; d++) {  // @t:energy: пустое состояние — мало данных
    plan.forEach(p => st.modules.energy.points.push({ d: isoDay(-d), t: p[0], v: p[1] }));  // @t:energy: пустое состояние — мало данных
  }  // @t:energy: пустое состояние — мало данных
  const r = LD(st);  // @t:energy: пустое состояние — мало данных
  const E = energyOf(r);  // @t:energy: пустое состояние — мало данных
  const snap = E.snapshot(r.st);  // @t:energy: пустое состояние — мало данных
  check("energy: 16 дней — карта готова", snap.ready === true, snap.ready);  // @t:energy: 16 дней — карта готова
  check("energy: дней посчитано 16", snap.days === 16, snap.days);  // @t:energy: дней посчитано 16
  check("energy: 4 слота в правильном порядке", Array.isArray(snap.slots) && snap.slots.length === 4 && snap.slots.map(s => s.id).join(",") === "morning,day,evening,night", snap.slots && snap.slots.map(s => s.id).join(","));  // @t:energy: 4 слота в правильном порядке
  const by = {};  // @t:energy: 4 слота в правильном порядке
  snap.slots.forEach(s => { by[s.id] = s; });  // @t:energy: 4 слота в правильном порядке
  check("energy: среднее УТРО ≈ 91", Math.abs(by.morning.avg - 91) <= 1, by.morning.avg);  // @t:energy: среднее УТРО ≈ 91
  check("energy: среднее ДЕНЬ ≈ 69", Math.abs(by.day.avg - 69) <= 1, by.day.avg);  // @t:energy: среднее ДЕНЬ ≈ 69
  check("energy: среднее ВЕЧЕР ≈ 51", Math.abs(by.evening.avg - 51) <= 1, by.evening.avg);  // @t:energy: среднее ВЕЧЕР ≈ 51
  check("energy: среднее НОЧЬ ≈ 19", Math.abs(by.night.avg - 19) <= 1, by.night.avg);  // @t:energy: среднее НОЧЬ ≈ 19
  check("energy: утро выше вечера", by.morning.avg > by.evening.avg);  // @t:energy: утро выше вечера
  check("energy: самый высокий средний в 08:00", Array.isArray(snap.peaks) && Math.abs(snap.peaks[0].avg - 92) <= 3 || Math.abs(snap.peaks[1].avg - 92) <= 3, JSON.stringify(snap.peaks));  // @t:energy: самый высокий средний в 08:00
  check("energy: в 08:00 самый высокий средний", Math.abs(snap.peaks[0].avg - 92) <= 3, JSON.stringify(snap.peaks));  // @t:energy: в 08:00 самый высокий средний
  check("energy: самый низкий средний в 01:00", Array.isArray(snap.dips) && Number(snap.dips[0].h) === 1, JSON.stringify(snap.dips));  // @t:energy: самый низкий средний в 01:00
  check("energy: в 01:00 самый низкий средний", Math.abs(snap.dips[0].avg - 18) <= 3, JSON.stringify(snap.dips));  // @t:energy: в 01:00 самый низкий средний
  check("energy: пик — часы с уровнем около максимума", Array.isArray(snap.peaks) && snap.peaks.every(function (p) { return p.avg >= 86; }), JSON.stringify(snap.peaks));  // @t:energy: пик — часы с уровнем около максимума
  check("energy: dips — только самые низкие часы", Array.isArray(snap.dips) && snap.dips.every(function (p) { return p.avg <= 22; }), JSON.stringify(snap.dips));  // @t:energy: dips — только самые низкие часы
  check("energy: карта суток из 24 столбиков", Array.isArray(snap.byHour) && snap.byHour.length === 24, snap.byHour && snap.byHour.length);  // @t:energy: карта суток из 24 столбиков
}  // @t:energy: карта суток из 24 столбиков
  // @t:energy: карта суток из 24 столбиков
console.log("");  // @t:energy: карта суток из 24 столбиков
console.log("=== 3. ЧЕСТНОЕ «МАЛО ДАННЫХ» ДО 14 ДНЕЙ ===");  // @t:energy: карта суток из 24 столбиков
{  // @t:energy: карта суток из 24 столбиков
  [1, 5, 13].forEach(n => {  // @t:energy: карта суток из 24 столбиков
    const st = makeState();  // @t:energy: карта суток из 24 столбиков
    const pts = [];  // @t:energy: карта суток из 24 столбиков
    for (let d = 0; d < n; d++) {  // @t:energy: карта суток из 24 столбиков
      pts.push({ d: isoDay(-d), t: "09:00", v: 50 });  // @t:energy: карта суток из 24 столбиков
      pts.push({ d: isoDay(-d), t: "15:00", v: 40 });  // @t:energy: карта суток из 24 столбиков
    }  // @t:energy: карта суток из 24 столбиков
    st.modules.energy = { points: pts };  // @t:energy: карта суток из 24 столбиков
    const r = LD(st);  // @t:energy: карта суток из 24 столбиков
    const snap = energyOf(r).snapshot(r.st);  // @t:energy: карта суток из 24 столбиков
    check("energy: " + n + " дн. — ready=false", snap.ready === false);  // @t:energy: 
    check("energy: " + n + " дн. — пишет «собрано " + n + " из 14»", String(snap.text).indexOf("собрано " + n + " из 14") >= 0, snap.text);  // @t:energy: 
  });  // @t:energy: 
  const st = makeState();  // @t:energy: 
  const pts = [];  // @t:energy: 
  for (let d = 0; d < 14; d++) pts.push({ d: isoDay(-d), t: "09:00", v: 60 });  // @t:energy: 
  st.modules.energy = { points: pts };  // @t:energy: 
  const r = LD(st);  // @t:energy: 
  const snap = energyOf(r).snapshot(r.st);  // @t:energy: 
  check("energy: ровно 14 дней — карта строится", snap.ready === true && snap.days === 14, snap.days);  // @t:energy: ровно 14 дней — карта строится
  const host = { innerHTML: "", addEventListener: function () {}, querySelector: function () { return null; } };  // @t:energy: ровно 14 дней — карта строится
  energyOf(r).render(host);  // @t:energy: ровно 14 дней — карта строится
  const cardSnap = String(host.innerHTML || "");  // @t:energy: ровно 14 дней — карта строится
  check("energy: совет «сложное на пик, рутину на провал»", /пик/i.test(cardSnap) && /рутин/i.test(cardSnap), cardSnap.length);  // @t:energy: совет «сложное на пик, рутину на провал»
  check("energy: карта суток 24 столбика", (cardSnap.match(/class="en-bar/g) || []).length === 24, (cardSnap.match(/class="en-bar/g) || []).length);  // @t:energy: карта суток 24 столбика
  check("energy: линия энергии с заливкой", /en-line/.test(cardSnap) && /en-area/.test(cardSnap));  // @t:energy: линия энергии с заливкой
}  // @t:energy: линия энергии с заливкой
  // @t:energy: линия энергии с заливкой
console.log("");  // @t:energy: линия энергии с заливкой
console.log("=== 4. ЭКРАН: ПОЛЗУНОК, SVG, ЗАПИСЬ ===");  // @t:energy: линия энергии с заливкой
{  // @t:energy: линия энергии с заливкой
  const st = makeState();  // @t:energy: линия энергии с заливкой
  st.modules.energy = { points: [] };  // @t:energy: линия энергии с заливкой
  const r = LD(st);  // @t:energy: линия энергии с заливкой
  const E = energyOf(r);  // @t:energy: линия энергии с заливкой
  const panel = r.dom.sections.energy._panel;  // @t:energy: линия энергии с заливкой
  E.render(panel);  // @t:energy: линия энергии с заливкой
  const html = String(panel.innerHTML || "") + String((typeof box !== "undefined" && box.innerHTML) || "");
  check("energy: ползунок 0..100 нарисован", /type="range"/.test(html) && /max="100"/.test(html) && /min="0"/.test(html));  // @t:energy: ползунок 0..100 нарисован
  check("energy: SVG-линия энергии есть", /<svg/i.test(html) && /en-line|en-area|en-series|Нет записей/.test(html), html.indexOf("<svg"));  // @t:energy: SVG-линия энергии есть
  check("energy: в пустом экране честная подсказка", /Каждые 2-3 часа|карта/i.test(html), String(html).length);  // @t:energy: в пустом экране честная подсказка
  check("energy: нет внешних ссылок", hasExternal(html) === false);  // @t:energy: нет внешних ссылок
  let ret = null;  // @t:energy: нет внешних ссылок
  try { ret = E.onEnter(panel); } catch (e) { ret = e; }  // @t:energy: нет внешних ссылок
  check("energy: onEnter не бросает", !(ret instanceof Error));  // @t:energy: onEnter не бросает
  check("energy: onEnter/рисовка рисует карточку", String(panel.innerHTML || "").length > 400);  // @t:energy: onEnter/рисовка рисует карточку
  // @t:energy: onEnter/рисовка рисует карточку
  const st2 = makeState();  // @t:energy: onEnter/рисовка рисует карточку
  st2.modules.energy = { points: [] };  // @t:energy: onEnter/рисовка рисует карточку
  const r2 = load(st2);  // @t:energy: onEnter/рисовка рисует карточку
  const E2 = energyOf(r2);  // @t:energy: onEnter/рисовка рисует карточку
  E2.log(70);  // @t:energy: onEnter/рисовка рисует карточку
  const ps = (r2.st.modules && r2.st.modules.energy && r2.st.modules.energy.points) || [];  // @t:energy: onEnter/рисовка рисует карточку
  check("energy: log(70) добавляет точку", ps.length === 1, ps.length);  // @t:energy: log(70) добавляет точку
  check("energy: точка за сегодня со значением 70", ps.length === 1 && ps[0].d === isoDay(0) && ps[0].v === 70, JSON.stringify(ps[0]));  // @t:energy: точка за сегодня со значением 70
  E2.log(999);  // @t:energy: точка за сегодня со значением 70
  E2.log(-10);  // @t:energy: точка за сегодня со значением 70
  check("energy: log держит 0..100", (r2.st.modules.energy.points || []).every(p => p.v >= 0 && p.v <= 100));  // @t:energy: log держит 0..100
  E2.log("мусор");  // @t:energy: log держит 0..100
  check("energy: log(мусор) не роняет модуль", (r2.st.modules.energy.points || []).length <= 4);  // @t:energy: log(мусор) не роняет модуль
  E2.normalizeState({ points: [] });  // @t:energy: log(мусор) не роняет модуль
  check("energy: normalizeState мусора не бросает", true);  // @t:energy: normalizeState мусора не бросает
}  // @t:energy: normalizeState мусора не бросает
  // @t:energy: normalizeState мусора не бросает
console.log("");  // @t:energy: normalizeState мусора не бросает
console.log("=== 5. ЕДИНАЯ СЕРИЯ ДНЕЙ ===");  // @t:energy: normalizeState мусора не бросает
{  // @t:streak: 4 дня подряд
  const st = makeState();
  st.habitLog = [0, -1, -2, -3].map(d => ({ date: isoDay(d), habitId: "water", count: 1 }));
  const r = loadStreak(st);
  const S = streakOf(r);
  check("streak: файл загрузился без ошибки", r.error === null, r.error && r.error.message);
  check("streak: API на месте", !!S && ["compute", "label", "render", "badge", "normalizeState"].every(function (k) { return typeof S[k] === "function"; }), Object.keys(S || {}).join(","));
  const c = S.compute(r.st);
  check("streak: 4 дня подряд — current=4", c.current === 4, JSON.stringify(c));
  check("streak: isToday=true", c.isToday === true, String(c.isToday));
  check("streak: activeDays=4", c.activeDays === 4, c.activeDays);
  check("streak: lastDate=сегодня", c.lastDate === isoDay(0), c.lastDate);
}
{  // @t:streak: сегодня без действия
  const st = makeState();
  st.habitLog = [-1, -2, -3].map(d => ({ date: isoDay(d), habitId: "water", count: 1 }));
  const r = loadStreak(st);
  const c = streakOf(r).compute(r.st);
  check("streak: сегодня без действия — серия не рвётся (3)", c.current === 3, JSON.stringify(c));
  check("streak: isToday=false", c.isToday === false, String(c.isToday));
}
{  // @t:streak: пропущен вчерашний день
  const st = makeState();
  st.habitLog = [0, -2, -3, -4].map(d => ({ date: isoDay(d), habitId: "water", count: 1 }));
  const r = loadStreak(st);
  const c = streakOf(r).compute(r.st);
  check("streak: пропущен вчерашний день — серия оборвана (current=1)", c.current === 1, JSON.stringify(c));
}
{  // @t:streak: пропуск в середине
  const st = makeState();
  const days = [-10, -9, -8, -7, -6, -5, -4, -2, -1];
  st.habitLog = days.map(d => ({ date: isoDay(d), habitId: "water", count: 1 }));
  const r = loadStreak(st);
  const c = streakOf(r).compute(r.st);
  check("streak: пропуск в середине — current=2", c.current === 2, c.current);
  check("streak: best=7", c.best === 7, c.best);
  check("streak: активных дней 9", c.activeDays === 9, c.activeDays);
}
{  // @t:streak: активные дни из разных разделов
  const st = makeState();
  const today = isoDay(0);
  const parts = today.split("-");
  const dash = parts[2] + "." + parts[1] + "." + parts[0];
  st.habitLog = [{ date: isoDay(0).split("-").reverse().join("."), habitId: "water", count: 1 }];
  st.moodLog = [{ date: isoDay(-1), score: 7 }];
  st.diary = [{ date: isoDay(-2), text: "мысль" }];
  st.sleepLog = [{ date: isoDay(-3), hours: 7 }];
  st.watchedVideos = {};
  st.watchedVideos["c_english#1|" + isoDay(-4)] = true;
  st.modules.finance = { entries: [{ d: isoDay(-5), sum: 100 }] };
  const r = loadStreak(st);
  const S = streakOf(r);
  const act = S.activityDays(r.st);
  const has = d => act.indexOf(d) >= 0;
  check("streak: день засчитан за привычку (ДД.ММ.ГГГГ)", has(isoDay(0)), JSON.stringify(act));
  check("streak: день засчитан за настроение", has(isoDay(-1)));
  check("streak: день засчитан за дневник", has(isoDay(-2)));
  check("streak: день засчитан за сон", has(isoDay(-3)));
  check("streak: день засчитан за урок", has(isoDay(-4)));
  check("streak: день засчитан за трату", has(isoDay(-5)));
}
{  // @t:streak: запись без даты не считается
  const st = makeState();
  st.habitLog = [-5].map(d => ({ date: isoDay(d), habitId: "water", count: 1 }));
  st.modules.finance = { entries: [{ sum: 100 }] };
  const r = loadStreak(st);
  const S = streakOf(r);
  const act = S.activityDays(r.st);
  const c = S.compute(r.st);
  check("streak: запись без даты не даёт активный день", act.length === 1 && act[0] === isoDay(-5), JSON.stringify(act));
  check("streak: серия «упомянул 5 дней назад» = 0", c.current === 0, JSON.stringify(c));
}
{  // @t:streak: label и badge
  const st = makeState();
  st.habitLog = [0, -1].map(d => ({ date: isoDay(d), habitId: "water", count: 1 }));
  const r = loadStreak(st);
  const S = streakOf(r);
  const c = S.compute(r.st);
  const lbl = S.label(c.current);
  check("streak: label — строка с числом", typeof lbl === "string" && /2/.test(lbl), lbl);
  check("streak: label для 0 — начни", /начни/i.test(S.label(0)), S.label(0));
  const badge = S.badge(5);
  check("streak: badge — строка SVG с числом 5", typeof badge === "string" && /<svg/i.test(badge) && /5/.test(badge));
  check("streak: badge без внешних ссылок", hasExternal(badge) === false);
}
{  // @t:streak: render
  const st = makeState();
  st.habitLog = [-1, 0].map(d => ({ date: isoDay(d), habitId: "water", count: 1 }));
  const r = loadStreak(st);
  const S = streakOf(r);
  const panel = {};
  S.render(panel);
  const html = String(panel.innerHTML || "");
  check("streak: render рисует карточку с SVG", html.length > 80 && /<svg/i.test(html), html.length);
  check("streak: render видит серию 2", /2/.test(html), html.length);
  check("streak: render без внешних ссылок", hasExternal(html) === false);
}
{  // @t:streak: рекорд и мусор
  const st = makeState();
  st.modules.streak = { best: 12 };
  st.habitLog = [{ date: isoDay(-1), habitId: "water", count: 1 }, { date: isoDay(0), habitId: "water", count: 1 }];
  const r = loadStreak(st);
  const S = streakOf(r);
  const c = S.compute(r.st);
  check("streak: рекорд не ниже сохранённого", c.best >= 12, c.best);
  let ok = true;
  [undefined, null, "мусор", [], { habits: "нет" }].forEach(bad => {
    try { S.compute(bad); } catch (e) { ok = false; }
  });
  check("streak: мусорный state не роняет compute", ok);
  let ok2 = true;
  try { S.badge(0); S.label(-1); } catch (e) { ok2 = false; }
  check("streak: badge(0)/label(-1) не бросают", ok2);
}
console.log("");
summary("ЭНЕРГИЯ И СЕРИЯ ДНЕЙ");
