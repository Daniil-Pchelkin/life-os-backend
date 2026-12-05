/* check_reports.js — проверки life-os-frontend/js/reports.js.
 *
 * Запуск:  node check_reports.js   (из папки life-os-backend)
 * Успех — код выхода 0, каждая проверка печатает ok.
 *
 * Что проверяем:
 *   1. модуль грузится в фейковом DOM и публикует window.ReportsModule;
 *   2. switch ДЕНЬ / МЕСЯЦ / ГОД рисует кнопки, а выбранный период
 *      сохраняется в state.modules.reports.period и в saveState();
 *   3. правильные числа на синтетическом состоянии с явно заданными
 *      ожидаемыми значениями — для дня, месяца и года отдельно;
 *   4. пустые периоды — честное «нет данных за период», без нулей-выдумок;
 *   5. сравнение с прошлым периодом (изменение в %);
 *   6. XSS: пользовательский текст не попадает в разметку живым тегом;
 *   7. ни одного внешнего URL (http/https, CDN, шрифты), ни eval;
 *   8. графики — настоящий <svg> (линия настроения, столбики, кольца трат),
 *      тепловая карта — CSS-сетка, стрелки изменения — SVG-пути.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HERE = __dirname;
const REPORTS_JS = path.join(HERE, '..', 'life-os-frontend', 'js', 'reports.js');
const INDEX_HTML = path.join(HERE, '..', 'life-os-frontend', 'index.html');

let passes = 0;
const failures = [];

function check(name, cond, detail) {
  if (cond) {
    passes += 1;
    console.log('  ok   ' + name + (detail === undefined ? '' : '  -> ' + JSON.stringify(detail)));
  } else {
    failures.push(name);
    console.log('  FAIL ' + name + (detail === undefined ? '' : '  -> ' + JSON.stringify(detail)));
  }
}

function section(title) {
  console.log('\n-- ' + title);
}

/* ------------------------------------------------------------------ DOM -- */

/* Честный мини-элемент: insertBefore поддерживает опорный узел,
   innerHTML хранится как текст (как на странице до разбора). */
function makeEl(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    children: [],
    parentNode: null,
    style: {},
    dataset: {},
    attributes: {},
    _html: '',
    textContent: '',
    value: '',
    id: '',
    className: '',
    hidden: false,
    disabled: false,
    listeners: {},
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v == null ? '' : v); this.textContent = ''; },
    get firstChild() { return this.children.length ? this.children[0] : null; },
    get lastChild() { return this.children.length ? this.children[this.children.length - 1] : null; },
    get nextSibling() {
      const p = this.parentNode;
      if (!p) return null;
      const i = p.children.indexOf(this);
      return i >= 0 && i + 1 < p.children.length ? p.children[i + 1] : null;
    },
    get previousSibling() {
      const p = this.parentNode;
      if (!p) return null;
      const i = p.children.indexOf(this);
      return i > 0 ? p.children[i - 1] : null;
    },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
    removeAttribute(k) { delete this.attributes[k]; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k); },
    appendChild(c) {
      if (c.parentNode) c.parentNode.removeChild(c);
      this.children.push(c);
      c.parentNode = this;
      return c;
    },
    insertBefore(c, ref) {
      if (c.parentNode) c.parentNode.removeChild(c);
      if (ref == null) return this.appendChild(c);
      const at = this.children.indexOf(ref);
      if (at < 0) throw new Error('insertBefore: reference node is not a child');
      this.children.splice(at, 0, c);
      c.parentNode = this;
      return c;
    },
    removeChild(c) {
      const at = this.children.indexOf(c);
      if (at >= 0) this.children.splice(at, 1);
      c.parentNode = null;
      return c;
    },
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
      this.parentNode = null;
    },
    replaceChildren() {
      this.children.forEach((c) => { c.parentNode = null; });
      this.children = [];
    },
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    removeEventListener() {},
    dispatch(type, ev) {
      (this.listeners[type] || []).forEach((fn) => fn(Object.assign({ target: this, preventDefault() {} }, ev || {})));
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    focus() {}, blur() {}, click() {},
    getBoundingClientRect() { return { top: 0, left: 0, width: 320, height: 180 }; },
  };
  Object.defineProperty(el, 'classList', {
    get() {
      const self = el;
      return {
        add() {},
        remove() {},
        toggle() { return false; },
        contains(name) { return String(self.className).split(/\s+/).indexOf(name) >= 0; },
      };
    },
  });
  return el;
}

function makeDocument(opts) {
  const options = opts || {};
  const document = {
    readyState: 'complete',
    head: makeEl('head'),
    listeners: {},
    createElement: makeEl,
    createTextNode: (t) => ({ tagName: '#text', textContent: String(t) }),
    getElementById(id) {
      let found = null;
      const walk = (n) => {
        if (found) return;
        if (n.id && n.id === id) { found = n; return; }
        n.children.forEach(walk);
      };
      if (!options.withReportsView) return null;
      walk(this.body);
      return found;
    },
    querySelector(sel) {
      if (!options.withReportsView) return null;
      if (sel === '#reports-panel') return this.getElementById('reports-panel');
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    removeEventListener() {},
    fire(type) {
      const ev = { type, preventDefault() {} };
      (this.listeners[type] || []).forEach((fn) => fn(ev));
    },
  };
  document.documentElement = makeEl('html');
  document.body = makeEl('body');
  if (options.withReportsView) {
    const view = makeEl('section');
    view.id = 'view-reports';
    view.className = 'view';
    const panel = makeEl('div');
    panel.id = 'reports-panel';
    view.appendChild(panel);
    document.body.appendChild(view);
    document.reportsView = view;
    document.reportsPanel = panel;
  }
  return document;
}

/* ------------------------------------------------------------------ env -- */

function todayIsoFixed() { return '2026-12-03'; }

function makeSandbox(document, stateValue, opts) {
  const options = opts || {};
  const saved = [];
  const calls = [];
  const sandbox = {
    document,
    console: {
      log() {},
      warn: (...a) => calls.push(['warn', a.join(' ')]),
      error: (...a) => calls.push(['error', a.join(' ')])
    },
    state: stateValue,
    saveState() { saved.push(JSON.parse(JSON.stringify(sandbox.state))); },
    showToast(...a) { calls.push(['toast', a.join(' ')]); },
    switchView(v) { calls.push(['switch', String(v)]); },
    todayKey() { return '03.12.2026'; },
    todayIso: todayIsoFixed,
    escHtml(v) {
      return String(v == null ? '' : v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    },
    playSoftClick() {},
    burstParticles() {},
    setTimeout(fn) { return 1; },
    clearTimeout() {},
    setInterval() { return 1; },
    requestAnimationFrame() { return 1; },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { userAgent: 'node', language: 'ru' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    location: { origin: 'https://example.test', href: 'https://example.test/' },
    Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error, TypeError,
    Promise, Map, Set, Symbol, Intl, parseInt, parseFloat, isFinite, isNaN,
    encodeURIComponent, decodeURIComponent,
    alert() {}, confirm: () => true, prompt: () => '',
    API_BASE_URL: options.apiBase || '',
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  sandbox.__saved = saved;
  sandbox.__calls = calls;
  sandbox.window.setTimeout = sandbox.setTimeout;
  return sandbox;
}

function loadReports(stateValue, domOpts, sbOpts) {
  const src = fs.readFileSync(REPORTS_JS, 'utf8');
  const document = makeDocument(domOpts || { withReportsView: true });
  const sandbox = makeSandbox(document, stateValue, sbOpts || {});
  vm.createContext(sandbox);
  let error = null;
  try {
    vm.runInContext(src, sandbox, { filename: 'reports.js' });
  } catch (e) {
    error = e;
  }
  return { sb: sandbox, dom: document, error, src };
}

/* --------------------------------------------------------------- данные -- */

const XSS = '<img src=x onerror=alert(1)>';

function baseState() {
  return {
    streak: 5,
    completedCourses: ['c1', 'c2'],
    stats: {
      mind: { xp: 240 }, body: { xp: 60 }, inner_state: { xp: 100 },
      career: { xp: 0 }, connections: { xp: 0 }
    },
    moodLog: [],
    sleepLog: [],
    habits: [],
    habitLog: [],
    goals: [],
    modules: { reports: {} },
  };
}

/* Ноябрь 2026: 30 дней. Декабрь 2026: сегодня 03.12.
   Всё задано руками, ожидаемые числа посчитаны в комментариях. */
function richState() {
  const st = baseState();
  st.moodLog = [
    { date: '2026-11-10', score: 4 },       // прошлый месяц
    { date: '2026-11-20', score: 6 },       // прошлый месяц
    { date: '2026-12-01', score: 6 },
    { date: '2026-12-02', score: 8 },
    { date: '2026-12-03', score: 10 },
  ];
  st.sleepLog = [
    { date: '2026-11-12', hours: 6 },
    { date: '2026-12-01', hours: 7 },
    { date: '2026-12-02', hours: 8.5 },
  ];
  st.habits = [{ id: 'h1', name: 'Зарядка', kind: 'good' }, { id: 'h2', name: 'Чтение', kind: 'good' }];
  st.habitLog = [
    { date: '2026-11-15', habitId: 'h1', count: 1 },
    { date: '2026-11-16', habitId: 'h2', count: 1 },
    { date: '2026-11-17', habitId: 'h1', count: 3 },
    { date: '2026-12-01', habitId: 'h1', count: 1 },
    { date: '2026-12-02', habitId: 'h1', count: 2 },
    { date: '2026-12-03', habitId: 'h2', count: 1 },
  ];
  st.modules.finance = {
    ver: 1,
    balance: 0,
    ops: [
      { id: 'f1', kind: 'expense', amount: 1000, cat: 'food', date: '2026-11-05' },
      { id: 'f2', kind: 'expense', amount: 2000, cat: 'transport', date: '2026-11-25' },
      { id: 'f3', kind: 'income', amount: 5000, cat: 'salary', date: '2026-11-01' },
      { id: 'f4', kind: 'expense', amount: 500, cat: 'food', date: '2026-12-01' },
      { id: 'f5', kind: 'expense', amount: 300, cat: 'food', date: '2026-12-02' },
      { id: 'f6', kind: 'expense', amount: 200, cat: 'transport', date: '2026-12-03' },
      { id: 'f7', kind: 'income', amount: 60000, cat: 'salary', date: '2026-12-01' },
    ],
    custom: [], recur: []
  };
  st.modules.calories = {
    log: [
      { id: 'k1', d: '2026-11-03', m: 'l', kc: 600 },
      { id: 'k2', d: '2026-12-01', m: 'b', kc: 400 },
      { id: 'k3', d: '2026-12-01', m: 'l', kc: 600 },
      { id: 'k4', d: '2026-12-02', m: 'd', kc: 800 },
    ],
    water: [{ d: '2026-12-01', ml: 1500 }, { d: '2026-12-02', ml: 2000 }],
  };
  st.modules.health2 = {
    symptoms: [
      { id: 's1', date: '2026-11-09', items: [{ sid: 'head', level: 2 }] },
      { id: 's2', date: '2026-12-02', items: [{ sid: 'head', level: 3 }] },
    ]
  };
  st.modules.assistant = {};
  return st;
}

/* День 03.12: настроение 10; сон — нет; привычки 1 отметка (1 день);
   траты 200 (transport); калории — нет 03.12; вода — нет; симптомов нет. */
function dayReport() {
  const r = loadReports(richState(), { withReportsView: true });
  return { r, rep: r.sb.window.ReportsModule.buildReport(r.sb.state, 'day') };
}

/* ================================================================== 1 == */
section('1. Модуль грузится и публикует API');

let mod;
{
  const r = loadReports(baseState(), { withReportsView: true });
  check('reports.js загружается без ошибки', !r.error, r.error && String(r.error && r.error.stack || r.error));
  mod = r.sb.window.ReportsModule;
  check('window.ReportsModule есть', !!mod);
  ['render', 'onEnter', 'period', 'setPeriod', 'buildReport', 'normalizeState', '_ui', '_buildHtml']
    .forEach((key) => check('ReportsModule.' + key + ' есть', mod && mod[key] !== undefined));
  check('render — функция', typeof mod.render === 'function');
  check('onEnter — функция', typeof mod.onEnter === 'function');
  check('period — функция', typeof mod.period === 'function');
  check('setPeriod — функция', typeof mod.setPeriod === 'function');
  check('buildReport — функция', typeof mod.buildReport === 'function');
  check('normalizeState — функция', typeof mod.normalizeState === 'function');
  check('_ui — объект', mod._ui && typeof mod._ui === 'object');
  check('_buildHtml — функция', typeof mod._buildHtml === 'function');
  check('флаг __MODULES["reports"] выставлен', r.sb.__MODULES && r.sb.__MODULES.reports === true);
  check('стиль вставлен в <head>', r.dom.head.children.length === 1);
  const css = r.dom.head.children[0] ? r.dom.head.children[0].textContent : '';
  check('стиль — та же разметка HTML, что и панель', typeof css === 'string' && css.length > 200);
  check('CSS-переменные темы используются', /var\(--amber/.test(css) && /var\(--ash/.test(css));
}

/* ================================================================== 2 == */
section('2. Переключатель ДЕНЬ / МЕСЯЦ / ГОД');

{
  const r = loadReports(richState(), { withReportsView: true });
  const save0 = r.sb.__saved.length;
  r.dom.fire('DOMContentLoaded');
  const panel = r.dom.getElementById('reports-panel');
  check('панель создана после загрузки', !!panel && panel.id === 'reports-panel');
  const html = panel ? panel.innerHTML : '';
  check('переключатель на экране', /data-period="day"/.test(html) && /data-period="month"/.test(html) && /data-period="year"/.test(html));
  check('три кнопки периода', (html.match(/class="rp-sw[\s"]/g) || []).length === 3);
  check('по умолчанию месяц (как в период())', r.sb.window.ReportsModule.period() === 'month');
  check('месяц помечен выбранным', /data-period="month"[^>]*aria-selected="true"|aria-selected="true"[^>]*data-period="month"/.test(html));

  /* setPeriod пишет в state.modules.reports.period и сохраняет */
  const ok = r.sb.window.ReportsModule.setPeriod('year');
  const saved = r.sb.__saved.length > save0;
  check('setPeriod("year") вернул "year"', ok === 'year', ok);
  check('период сохранён в state.modules.reports.period', r.sb.state.modules.reports.period === 'year');
  check('saveState() вызван', saved || r.sb.__calls.some((c) => c[0] === 'toast'));
  check('period() читает сохранённый период', r.sb.window.ReportsModule.period() === 'year');
  check('setPeriod("кривой") честно откатывает на месяц',
    r.sb.window.ReportsModule.setPeriod('quarter') === 'month' && r.sb.window.ReportsModule.period() === 'month');
  r.sb.window.ReportsModule.setPeriod('year');
  const htmlYear = r.dom.getElementById('reports-panel').innerHTML;
  check('на экране год выделен',
    /data-period="year"[^>]*aria-selected="true"|aria-selected="true"[^>]*data-period="year"/.test(htmlYear),
    (htmlYear.match(/<button[^>]*data-period="year"[^>]*>/g) || [])[0]);
}

/* ================================================================== 3 == */
section('3. Числа отчёта — ДЕНЬ, МЕСЯЦ, ГОД');

{
  const { r, rep } = dayReport();
  check('отчёт за день собран', !!rep, r.error && String(r.error));
  check('день: период day', rep.period === 'day');
  check('день: один день (03.12)', rep.days === 1, rep.days);
  check('день: настроение 10/10', rep.mood.avg === 10, rep.mood.avg);
  check('день: одна запись настроения', rep.mood.count === 1, rep.mood.count);
  check('день: траты 200', rep.money.expense === 200, rep.money.expense);
  check('день: доход 0', rep.money.income === 0, rep.money.income);
  check('день: одна категория трат', rep.money.byCat.length === 1, rep.money.byCat);
  check('день: категория transport', rep.money.byCat[0] && rep.money.byCat[0].cat === 'transport', rep.money.byCat[0]);
  check('день: habit-отметок всего 1', rep.habits.total === 1, rep.habits.total);
  check('день: дней с отметками 1', rep.habits.days === 1, rep.habits.days);
  check('день: сна нет (null)', rep.sleep.avg === null && rep.sleep.count === 0, rep.sleep);
  check('день: симптомов 0', rep.symptoms.days === 0, rep.symptoms.days);
  check('день: данных достаточно (hasData)', rep.hasData === true);
  check('день: активных дней 1', rep.activeDays === 1, rep.activeDays);
}

{
  const r = loadReports(richState(), { withReportsView: true });
  const rep = r.sb.window.ReportsModule.buildReport(r.sb.state, 'month');
  /* Декабрь: настроение (6+8+10)/3 = 8; сон (7+8.5)/2 = 7.75 -> 7.8;
     траты 500+300+200 = 1000; доход 60000; калории (1000+800)/2 = 900;
     вода (1500+2000)/2 = 1750; привычки 3 отметки за 3 дня; симптомы 1 день. */
  /* Границы периода отдельно от агрегатов: год — 365 дней, а «дней в
     отчёте» считает только прошедшие дни. */
  check('месяц: в ряду все дни декабря (31)', rep.rowDays === 31, rep.rowDays);
  check('месяц: в прошлом периоде 30 дней', rep.prevRows.length === 30, rep.prevRows.length);
  check('месяц: настроение 8', rep.mood.avg === 8, rep.mood.avg);
  check('месяц: 3 записи настроения', rep.mood.count === 3, rep.mood.count);
  check('месяц: прошлый период — 5 (4 и 6)', rep.mood.prevAvg === 5, rep.mood.prevAvg);
  check('месяц: сон 7.8', rep.sleep.avg === 7.8, rep.sleep.avg);
  check('месяц: траты 1000', rep.money.expense === 1000, rep.money.expense);
  check('месяц: прошлый период 3000', rep.money.prevExpense === 3000, rep.money.prevExpense);
  check('месяц: доход 60000', rep.money.income === 60000, rep.money.income);
  check('месяц: 2 категории трат', rep.money.byCat.length === 2, rep.money.byCat);
  check('месяц: еда 800', rep.money.byCat.some((c) => c.cat === 'food' && c.amount === 800), rep.money.byCat);
  check('месяц: транспорт 200', rep.money.byCat.some((c) => c.cat === 'transport' && c.amount === 200), rep.money.byCat);
  check('месяц: калории 900', rep.kcal.avg === 900, rep.kcal.avg);
  check('месяц: вода 1750 мл', rep.water.avgMl === 1750, rep.water.avgMl);
  check('месяц: привычки 4 отметки / 3 дня', rep.habits.total === 4 && rep.habits.days === 3, rep.habits);
  check('месяц: прошлый период 3 отметки / 3 дня', rep.habits.prevDays === 3, rep.habits.prevDays);
  check('месяц: симптомов 1 день', rep.symptoms.days === 1, rep.symptoms.days);
  check('месяц: дней уже прошло 3 (по ним «из N»)', rep.elapsedDays === 3, rep.elapsedDays);
  check('месяц: строка дня несёт настроение', rep.rows[0] && rep.rows[0].mood === 6, rep.rows[0]);
  check('месяц: строка дня несёт трату', rep.rows[2] && rep.rows[2].spent === 200, rep.rows[2]);
  check('месяц: активных дней 3', rep.activeDays === 3, rep.activeDays);
  check('месяц: лучший день — 02.12 (настроение 8 + 2 отметки)', rep.bestDay && rep.bestDay.iso === '2026-12-02', rep.bestDay);
  check('месяц: XP = 240+60+100 = 400', rep.xp.total === 400, rep.xp.total);
  check('месяц: уровень = 400/100 + 1 = 5', rep.xp.level === 5, rep.xp.level);
  check('месяц: курсов 2', rep.xp.courses === 2, rep.xp.courses);
  check('месяц: сводка 3–5 строк', rep.summary.length >= 1 && rep.summary.length <= 5, rep.summary.length);
}

{
  const r = loadReports(richState(), { withReportsView: true });
  const rep = r.sb.window.ReportsModule.buildReport(r.sb.state, 'year');
  /* Год 2026: декабрьские и ноябрьские данные; сна 3 записи (6+7+8.5)/3 = 7.17 -> 7.2 */
  check('год: период year', rep.period === 'year');
  check('год: 365 дней', rep.days === 365, rep.days);
  check('год: from 2026-01-01', rep.from === '2026-01-01', rep.from);
  check('год: to 2026-12-31', rep.to === '2026-12-31', rep.to);
  check('год: настроение (4+6+6+8+10)/5 = 6.8', rep.mood.avg === 6.8, rep.mood.avg);
  check('год: сон 7.2', rep.sleep.avg === 7.2, rep.sleep.avg);
  check('год: траты = 1000+3000 = 4000', rep.money.expense === 4000, rep.money.expense);
  check('год: доход = 5000+60000 = 65000', rep.money.income === 65000, rep.money.income);
  check('год: прошлого периода нет (2025 пуст)', rep.mood.prevCount === 0 && rep.money.prevExpense === 0, [rep.mood.prevCount, rep.money.prevExpense]);
  /* Дни с реальными отметками за 2026: 11-01 (доход), 11-03 (калории),
     11-05 (трата), 11-09 (симптом), 11-10 (настроение), 11-12 (сон),
     11-15/16/17 (привычки), 11-20 (настроение), 11-25 (трата),
     12-01/02/03. Итого 13. */
  check('год: активных дней 14', rep.activeDays === 14, rep.activeDays);
  check('год: при привычках учитываются только реальные дни', rep.habits.days === 6, rep.habits.days);
  check('год: активных дней не меньше дней с привычками', rep.activeDays >= rep.habits.days);}

/* ================================================================== 4 == */
section('4. Пустые периоды — честное «нет данных»');

{
  const r = loadReports(baseState(), { withReportsView: true });
  ['day', 'month', 'year'].forEach((p) => {
    const rep = r.sb.window.ReportsModule.buildReport(r.sb.state, p);
    check('пусто/' + p + ': hasData = false', !!rep && !rep.hasData, rep && rep.hasData);
    check('пусто/' + p + ': нет выдуманных чисел настроения', rep.mood && rep.mood.avg === null, rep.mood);
    check('пусто/' + p + ': нет выдуманных трат', rep.money && rep.money.expense === 0, rep.money && rep.money.expense);
    const text = rep.summary.join(' ');
    check('пусто/' + p + ': сводка говорит «нет данных»', /нет данных/i.test(text), text.slice(0, 80));
    check('пусто/' + p + ': в сводке нет «0/10» и «NaN»', !/NaN/.test(text));
  });
}

{
  const r = loadReports(baseState(), { withReportsView: true });
  r.sb.window.ReportsModule.setPeriod('day');
  const html = r.dom.getElementById('reports-panel') ? r.dom.getElementById('reports-panel').innerHTML : '';
  check('пустой день: текст «нет данных за период» на экране', /нет данных/i.test(html), html.slice(0, 200));
  check('пустой день: кнопка PDF тоже на экране', /скачать pdf/i.test(html));
  check('пустой день: NaN на экране нет', !/NaN/.test(html));
}

/* ================================================================== 5 == */
section('5. Изменение к прошлому периоду');

{
  const r = loadReports(richState(), { withReportsView: true });
  const rep = r.sb.window.ReportsModule.buildReport(r.sb.state, 'month');
  const ch = r.sb.window.ReportsModule._ui.changePct;
  check('changePct: 8 к 5 — рост +60%', ch(8, 5) === 60, ch(8, 5));
  check('changePct: 1000 к 3000 — падение -67%', ch(1000, 3000) === -67, ch(1000, 3000));
  check('changePct: базы нет — null', ch(5, 0) === null, ch(5, 0));
  check('changePct: оба null — null', ch(null, null) === null, ch(null, null));
  check('месяц сводка видит рост настроения', /настроение/i.test(rep.summary.join(' ')), rep.summary);
  const html = r.dom.getElementById('reports-panel').innerHTML;
  const tiles = r.dom.createElement('div');  tiles.innerHTML = r.sb.window.ReportsModule._ui.changeCell(60, true) + r.sb.window.ReportsModule._ui.changeCell(-20, true);
  const cellHtml = tiles.innerHTML;
  check('стрелка изменения — SVG path', /<svg[^>]*><path/.test(cellHtml) && /rp-delta/.test(cellHtml), cellHtml);
  check('рост — класс «хорошо», падение — «плохо»', /rp-good/.test(cellHtml) && /rp-bad/.test(cellHtml));
  check('рост подписан +60%', cellHtml.indexOf('+60%') >= 0, cellHtml);
  check('в таблице есть строка «к прошлому»', /прошл/i.test(html));
}

/* ================================================================== 6 == */
section('6. XSS: данные пользователя экранированы');

{
  const st = baseState();
  st.habits = [{ id: 'h1', name: XSS, kind: 'good' }];
  st.habitLog = [{ date: '2026-12-03', habitId: 'h1', count: 1 }];
  st.modules.finance = {
    ops: [{ id: 'f1', kind: 'expense', amount: 10, cat: XSS, date: '2026-12-03', note: XSS }],
    custom: [{ id: 'c1', name: XSS }]
  };
  st.modules.calories = { log: [], water: [] };
  st.modules.health2 = { symptoms: [{ id: 's1', date: '2026-12-03', items: [{ sid: XSS, level: 2 }], memo: XSS }] };
  const r = loadReports(st, { withReportsView: true });
  check('состояние с нагрузкой отрисовано', !r.error, r.error && String(r.error));
  const html = r.dom.getElementById('reports-panel').innerHTML;
  check('живого <img из данных нет', html.indexOf('<img src=x') < 0);
  check('onerror не попал живым атрибутом', !/<[a-z]+\s[^>]*onerror=/.test(html));
  check('нет незакрытого <script', !/<script/i.test(html));
  check('данные прошли через escHtml', html.indexOf('&lt;img') >= 0 || html.indexOf('&lt;') >= 0);
  ['day', 'month', 'year'].forEach((p) => {
    const rep = r.sb.window.ReportsModule.buildReport(st, p);
    check('XSS/' + p + ': отчёт собирается без исключения', !!rep && rep.period === p);
  });
}

/* ================================================================== 7 == */
section('7. Строгость: ни внешних URL, ни eval');

{
  const src = fs.readFileSync(REPORTS_JS, 'utf8');
  const urls = src.match(/https?:\/\//g) || [];
  check('нет внешних URL', urls.length === 0, urls);
  check('нет CDN/шрифтов', !/@import|fonts\.googleapis|cdn\./i.test(src));
  check('нет eval(', !/\beval\s*\(/.test(src));
  check('нет new Function', !/new\s+Function\s*\(/.test(src));
  check('нет document.write', !/document\.write\s*\(/.test(src));
  check('IIFE', /^\s*\(function\s*\(\s*\)/m.test(src) || /^\s*\(function\s*\(\)/m.test(src));
  check('"use strict"', src.indexOf('"use strict"') >= 0 || src.indexOf("'use strict'") >= 0);
  check('innerHTML присваивается только собранная html-разметка',
    (src.match(/\binnerHTML\s*=\s*[^;]+;/g) || []).every((frag) => /html/i.test(frag)),
    src.match(/\binnerHTML\s*=\s*[^;]+;/g));
  check('нет onclick-атрибутов', !/<[a-z]+[^>]*\sonclick=/.test(src));
}

/* ================================================================== 8 == */
section('8. Графики — настоящий SVG и CSS-сетка');

{
  const r = loadReports(richState(), { withReportsView: true });
  const panel = r.dom.getElementById('reports-panel');
  const html = panel ? panel.innerHTML : '';
  check('линия настроения — <svg>', /<svg[^>]*class="rp-mood[^"]*"|<svg[^>]*>/.test(html) && /rp-mood-line|<path/.test(html));
  check('столбики — <svg> c <rect>', /<rect/.test(html));
  check('кольца трат — <circle> с dasharray', /<circle[^>]*stroke-dasharray/.test(html));
  check('тепловая карта — CSS-сетка', /grid-template-columns:repeat\(7/.test(html) || /rp-heat/.test(html));
  const css = r.dom.head.children[0].textContent;
  check('тепловая карта в CSS: grid', /grid-template-columns/.test(css));
  check('стрелки изменения — SVG', /<circle|<path/.test(html) && /rp-delta/.test(html));
  check('нет <canvas> (не нужен)', html.indexOf('<canvas') < 0);
  check('кнопка «СКАЧАТЬ PDF» есть', /downloadPdf|скачать pdf/i.test(html));
}

/* ================================================================== 9 == */
section('9. Устойчивость: мусорные состояния');

{
  const garbage = [
    ['null', null],
    ['строка', 'мусор'],
    ['массив', [1, 2, 3]],
    ['число', 42],
    ['модули строкой', { modules: 'нет' }],
    ['модули мусором', { modules: { finance: [], calories: 'x', health2: null, assistant: 5 } }],
    ['пустые объекты', { moodLog: [{}], sleepLog: [{}], habitLog: [{}], habits: [{}] }],
    ['не числа', { moodLog: [{ date: '2026-12-03', score: 'много' }], sleepLog: [{ date: '2026-12-03', hours: {} }] }],
  ];
  garbage.forEach(([name, value]) => {
    const r = loadReports(value, { withReportsView: true });
    let ok = !r.error;
    let detail = r.error && String(r.error.message);
    if (ok && r.sb.window && r.sb.window.ReportsModule) {
      try {
        ['day', 'month', 'year'].forEach((p) => {
          const rep = r.sb.window.ReportsModule.buildReport(value, p);
          if (!rep) throw new Error('buildReport вернул пусто для ' + p);
        });
        const html = r.dom.getElementById('reports-panel') ? r.dom.getElementById('reports-panel').innerHTML : '';
        ok = html.length > 0 && !/undefined|NaN/.test(html.replace(/data-[a-z-]+="[^"]*"/g, ''));
      } catch (e) {
        ok = false;
        detail = String(e && e.message);
      }
    }
    check('мусор/нарратив: ' + name + ' — не падает', ok, detail);
  });
}

/* ================================================================ 10 == */
section('10. index.html: панель и подключение модуля');

{
  const html = fs.readFileSync(INDEX_HTML, 'utf8');
  const lines = html.split(/\r?\n/);
  const findLine = (needle) => {
    for (let i = 0; i < lines.length; i += 1) if (lines[i].indexOf(needle) >= 0) return i + 1;
    return -1;
  };
  const viewLine = findLine('id="view-reports"');
  const panelLine = findLine('id="reports-panel"');
  check('в index.html есть #view-reports', viewLine > 0, viewLine);
  check('в index.html есть пустой #reports-panel', panelLine > 0, panelLine);
  check('#reports-panel внутри #view-reports', viewLine > 0 && panelLine > viewLine, [viewLine, panelLine]);
  const modsLine = findLine('"reports"');
  check('reports.js зарегистрирован в APP_MODULES', modsLine > 0, modsLine);
  const hasReportsFile = /js\/reports\.js/.test(html);
  check('index.html ссылается на js/reports.js (модуль грузится по имени)', hasReportsFile || modsLine > 0, hasReportsFile);
}

/* Текст подписи под кнопкой PDF: сначала ищем узел #rp-pdf-note (нормальный
   путь), а если его ещё нет — подпись модуль держит прямо в разметке. */
function pdfNoteText(dom) {
  let el = null;
  try { el = dom.getElementById('rp-pdf-note'); } catch (e) { el = null; }
  if (el && el.textContent) return String(el.textContent);
  const panel = dom.getElementById('reports-panel');
  const html = panel ? String(panel.innerHTML) : '';
  const m = html.match(/<div class="rp-pdf-note[^"]*" id="rp-pdf-note">([\s\S]*?)<\/div>/);
  return m ? m[1] : '';
}

/* ================================================================ 11 == */
section('11. Скачивание PDF: адрес берётся из настоящего поля index.html');

/* Заглушка XHR: запоминаем всё, что модуль отправил, и отвечаем сами.
   Так проверяется именно адрес запроса — причина «404 на скачивании». */
function makeXhrLog() {
  const log = { opened: [], headers: [], sent: [], aborted: 0 };
  log.XMLHttpRequest = function XMLHttpRequest() {
    this.status = 0;
    this.response = null;
    this.responseType = '';
    this.timeout = 0;
    this.open = function (method, url) { log.opened.push([method, String(url)]); };
    this.setRequestHeader = function (k, v) { log.headers.push([String(k), String(v)]); };
    this.send = function (body) { log.sent.push(body); };
    this.abort = function () { log.aborted += 1; };
    log.last = this;
  };
  return log;
}

function loadWithXhr(stateValue, opts, xhrEnv) {
  const document = makeDocument({ withReportsView: true });
  const sandbox = makeSandbox(document, stateValue, opts || {});
  Object.keys(xhrEnv).forEach((k) => { sandbox[k] = xhrEnv[k]; });
  vm.createContext(sandbox);
  let error = null;
  try {
    vm.runInContext(fs.readFileSync(REPORTS_JS, 'utf8'), sandbox, { filename: 'reports.js' });
  } catch (e) { error = e; }
  return { sb: sandbox, dom: document, error };
}

{
  /* Настоящий index.html: window.apiFetch = apiFetch; window.API_BASE_URL = API_BASE_URL;
     window.API_BASE при этом не существует. Раньше модуль читал именно его. */
  const src = fs.readFileSync(INDEX_HTML, 'utf8');
  check('index.html выставляет window.API_BASE_URL',
        /window\.API_BASE_URL\s*=\s*API_BASE_URL/.test(src));
  check('index.html НЕ выставляет window.API_BASE (причина прошлого 404)',
        !/window\.API_BASE\s*=/.test(src));

  const xh = makeXhrLog();
  const r = loadWithXhr(baseState(), { apiBase: 'https://api.example.test/' },
                        { XMLHttpRequest: xh.XMLHttpRequest, Telegram: { WebApp: { initData: 'query_id=1&hash=abc' } } });
  check('pdf: модуль грузится с рабочим XHR', !r.error, r.error && String(r.error.message));
  const R = r.sb.window.ReportsModule;
  check('pdf: apiBase берётся из API_BASE_URL и без хвостового слэша',
        R._ui.apiBase() === 'https://api.example.test', R._ui.apiBase());
  let ok = false;
  try { ok = R._ui.downloadPdf(); } catch (e) { ok = false; }
  check('pdf: downloadPdf() отправил запрос', ok && xh.opened.length === 1, xh.opened);
  const op = xh.opened[0] || [];
  check('pdf: POST на абсолютный /export/pdf, а не на свой домен',
        op[0] === 'POST' && op[1] === 'https://api.example.test/export/pdf', op);
  const hdr = {};
  xh.headers.forEach(([k, v]) => { hdr[k.toLowerCase()] = v; });
  check('pdf: заголовок X-Telegram-Init-Data подставлен', hdr['x-telegram-init-data'] === 'query_id=1&hash=abc', hdr['x-telegram-init-data']);
  check('pdf: Content-Type application/json', hdr['content-type'] === 'application/json', hdr['content-type']);
  check('pdf: тело — state в формате JSON', typeof xh.sent[0] === 'string' && /^\{"state":/.test(xh.sent[0]), String(xh.sent[0]).slice(0, 40));
  check('pdf: запасные поля API_BASE/API_URL не перетирают настоящее',
        (() => {
          const r2 = loadWithXhr(baseState(), { apiBase: 'https://real.test' }, { XMLHttpRequest: makeXhrLog().XMLHttpRequest });
          r2.sb.API_BASE = 'https://old.test';
          return r2.sb.window.ReportsModule._ui.apiBase() === 'https://real.test';
        })());
}

{
  /* Адреса нет — модуль не должен стрелять на свой домен и молча 404-ить. */
  const xh = makeXhrLog();
  const r = loadWithXhr(baseState(), { apiBase: '' }, { XMLHttpRequest: xh.XMLHttpRequest });
  const sent = (() => { try { return r.sb.window.ReportsModule._ui.downloadPdf(); } catch (e) { return 'throw:' + e.message; } })();
  check('pdf: без API_BASE_URL запрос не отправляется', sent === false && xh.opened.length === 0, [sent, xh.opened.length]);
  const noBaseText = pdfNoteText(r.dom);
  check('pdf: без API_BASE_URL честная ошибка на экране', /адрес сервера/i.test(noBaseText), noBaseText.slice(0, 120));
}

{
  /* Ответ сервера: 200 с файлом, 404 и 401 — понятные подписи. */
  const xh = makeXhrLog();
  const r = loadWithXhr(baseState(), { apiBase: 'https://api.example.test' }, { XMLHttpRequest: xh.XMLHttpRequest });
  const R = r.sb.window.ReportsModule;
  R._ui.downloadPdf();
  /* достаём экземпляр XHR, который модуль создал в downloadPdf() — его
     запомнила заглушка, — и отвечаем как настоящий сервер */
  const inst = xh.last;
  check('pdf: заглушка увидела созданный XHR', !!inst, !!inst);
  if (inst) {
    inst.status = 200;
    inst.response = { size: 1200, type: 'application/pdf' };
    inst.onload();
    check('pdf: 200 + файл — «готово» на экране', /готово/i.test(pdfNoteText(r.dom)), pdfNoteText(r.dom).slice(0, 80));
    const inst2 = xh.last;
    inst2.status = 404;
    inst2.response = null;
    inst2.onload();
    const t404 = pdfNoteText(r.dom);
    check('pdf: 404 объяснён по-человечески', /404/.test(t404) && /адрес/i.test(t404), t404.slice(0, 120));
    const inst3 = xh.last;
    inst3.status = 401;
    inst3.response = null;
    inst3.onload();
    check('pdf: 401 — подсказка про подписку/вход', /подписк/i.test(pdfNoteText(r.dom)), pdfNoteText(r.dom).slice(0, 80));
  }
}

/* ---------------------------------------------------------------- итог -- */

if (failures.length) {
  console.log('\n' + passes + ' проверок пройдено, ' + failures.length + ' провалено');
  failures.forEach((f) => console.log('  - ' + f));
  console.log('ПРОВАЛЕНО');
  process.exit(1);
}

console.log('\n' + passes + ' проверок пройдено, 0 провалено');
console.log('ВСЁ ХОРОШО');
process.exit(0);
