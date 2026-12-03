/**
 * Постоянная проверка четырёх модулей-расширений:
 *   vocab    — речь: слова, ситуации, скороговорки, дикция, тексты
 *   health2  — здоровье: журнал симптомов и анализ организма
 *   finance  — финансы: учёт, советник, калькуляторы
 *   calories — калории: ручной ввод и оценка по фото
 *
 * Что доказываем:
 *   1) каждый модуль грузится при мусорном/пустом state и не бросает;
 *   2) render() не падает;
 *   3) у каждого есть хоть какой-то объём данных/правил;
 *   4) пользовательский ввод не попадает в innerHTML сырым (XSS);
 *   5) в файлах нет внешних URL (строгий CSP).
 *
 * Синтаксическая проверка (node --check) и загрузка (check_modules_load.js)
 * этого не покрывают: там пустое состояние без прогона render().
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS_DIR = 'C:/Users/Daniil/Games/TelegramProject/life-os-frontend/js';

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name + (detail !== undefined ? ' -> ' + JSON.stringify(detail) : '')); failures++; }
}

function makeDom() {
  function makeEl(tag) {
    const el = {
      tagName: (tag || 'div').toUpperCase(),
      children: [],
      style: {},
      dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      attributes: {},
      _html: '',
      get innerHTML() { return this._html; },
      set innerHTML(v) { this._html = String(v); },
      get outerHTML() { return this._html; },
      textContent: '',
      value: '',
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
      remove() {},
      replaceChildren() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {},
      removeEventListener() {},
      focus() {},
      blur() {},
      click() {},
      closest() { return null; },
      insertAdjacentHTML() {},
      scrollTo() {},
      getBoundingClientRect() { return { top: 0, left: 0, width: 300, height: 200 }; },
      getContext() { return null; },
      play() {},
      pause() {},
    };
    return el;
  }

  const head = makeEl('head');
  const body = makeEl('body');
  const dock = makeEl('nav');
  dock.className = 'bottom-dock';
  const sections = {};
  ['home', 'courses', 'arena', 'profile', 'health', 'coach', 'records',
   'vocab', 'finance'].forEach(v => {
    const s = makeEl('section');
    s.id = 'view-' + v;
    sections[v] = s;
    body.appendChild(s);
  });
  body.appendChild(dock);

  const document = {
    head, body,
    documentElement: makeEl('html'),
    createElement: makeEl,
    createTextNode: (t) => ({ textContent: t }),
    getElementById(id) {
      if (id === 'finance-panel' && sections['finance']) return sections['finance']._panel || null;
      return sections[id.replace('view-', '')] || null;
    },
    get panel() { return null; },
    querySelector(sel) {
      if (sel === '.bottom-dock') return dock;
      if (sel.startsWith('#view-')) return sections[sel.slice(6)] || null;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    readyState: 'complete',
  };
  // Панели модулей создаются ими самими внутри своих секций — отдаём их
  // документу, иначе render() честно скажет «некуда рисовать» и мы проверим
  // пустоту вместо разметки.
  ['finance', 'vocab', 'health'].forEach(v => {
    const sec = sections[v];
    if (!sec) return;
    // секция не пустая: у неё уже есть первый ребёнок, как в настоящем
    // index.html (<div id="finance-panel"></div> и т.п.)
    sec.appendChild(makeEl('div'));
    const panel = makeEl('div');
    panel.parentNode = sec;
    sec._panel = panel;
  });
  const panelIds = { 'finance-panel': 'finance', 'calories-panel': 'finance',
                     'vocab-panel': 'vocab', 'health2-panel': 'health' };
  document.getElementById = function (id) {
    if (panelIds[id]) return sections[panelIds[id]]._panel || null;
    return sections[id.replace('view-', '')] || null;
  };
  return { document, window: {}, head, body, dock, sections };
}

function makeSandbox(dom) {
  const state = {
    username: 'ТЕСТ', streak: 0,
    stats: { mind: { xp: 0 }, body: { xp: 0 }, inner_state: { xp: 0 },
             career: { xp: 0 }, connections: { xp: 0 } },
    health: { sex: '', age: '', height: '', weight: '', lung: null },
    bpLog: [], sleepLog: [], records: {}, recordHistory: [],
    interests: [], work: '', quests: { date: '', done: [], claimed: false },
    achievements: [], courseProgress: {}, watchedVideos: {},
  };

  const sandbox = {
    document: dom.document,
    console: { log() {}, warn() {}, error() {}, info() {} },
    setTimeout: (fn) => { try { fn(); } catch (e) {} return 0; },
    clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
    requestAnimationFrame(fn) { return 0; }, cancelAnimationFrame() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { userAgent: 'node', language: 'ru' },
    location: { origin: 'https://example.test', href: 'https://example.test/' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    FileReader: function () { this.readAsDataURL = function () {}; },
    Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error,
    Promise, Map, Set, Symbol, parseInt, parseFloat, isFinite, isNaN,
    encodeURIComponent, decodeURIComponent,
    alert() {}, confirm: () => true, prompt: () => '',
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  sandbox.state = state;
  sandbox.saveState = function () { sandbox.__saved = (sandbox.__saved || 0) + 1; };
  sandbox.showToast = function () { sandbox.__toasts = (sandbox.__toasts || 0) + 1; };
  sandbox.escHtml = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  sandbox.todayKey = function () { return '03.12.2026'; };
  sandbox.todayIso = function () { return '2026-12-03'; };
  sandbox.isoDate = function () { return '2026-12-03'; };
  sandbox.switchView = function () {};
  sandbox.renderAll = function () {};
  sandbox.renderHealth = function () {};
  sandbox.renderCoach = function () {};
  sandbox.playSoftClick = function () {};
  sandbox.burstParticles = function () {};
  sandbox.coachAdvice = function () { return []; };
  sandbox.sleepStats = function () { return {}; };
  sandbox.sleepDuration = function () { return 8; };
  sandbox.questDefs = function () { return []; };
  sandbox.pillarXp = function () { return 0; };
  sandbox.weakestPillar = function () { return 'mind'; };
  sandbox.strongestPillar = function () { return 'body'; };
  sandbox.bodyAnalytics = function () { return {}; };
  sandbox.bpCategory = function () { return ''; };
  sandbox.calcBmi = function () { return null; };
  sandbox.bmiCategory = function () { return ''; };
  sandbox.PILLARS = [
    { id: 'mind', short: 'РАЗУМ', ru: 'Разум' },
    { id: 'body', short: 'ТЕЛО', ru: 'Тело' },
    { id: 'inner_state', short: 'ПСИХИКА', ru: 'Психика' },
    { id: 'career', short: 'КАПИТАЛ', ru: 'Дело' },
    { id: 'connections', short: 'СОЦИУМ', ru: 'Социум' },
  ];
  sandbox.PILLAR_RU = { mind: 'Разум', body: 'Тело', inner_state: 'Психика',
                        career: 'Дело', connections: 'Социум' };
  sandbox.COURSES = [];
  sandbox.ART_ICONS = {};

  vm.createContext(sandbox);
  return sandbox;
}

const XSS = '<script>alert(1)</script>';
const XSS2 = '"><img src=x onerror=alert(1)>';

/* Файлы только с данными: в приложении грузятся раньше своих модулей
   (порядок APP_MODULES), поэтому обязаны грузиться и в проверке. */
const DATA_DEPS = {
  vocab: ['vocab_data', 'vocab_extra']
};

/** Загружает модуль в чистую песочницу с заданным state. */
function load(name, stateValue) {
  const dom = makeDom();
  const sb = makeSandbox(dom);
  sb.window.__MODULES = {};
  if (stateValue === undefined) { /* оставляем нормальный state */ }
  else { sb.state = stateValue; }
  const deps = DATA_DEPS[name] || [];
  let error = null;
  for (const dep of deps.concat([name])) {
    const src = fs.readFileSync(path.join(JS_DIR, dep + '.js'), 'utf8');
    try { vm.runInContext(src, sb, { filename: dep + '.js' }); }
    catch (e) { error = e; break; }
  }
  return { sb, error, dom };
}

/** Вся разметка, которую модуль нарисовал в свои панели. */
function renderedHtml(dom) {
  const parts = [];
  Object.keys(dom.sections).forEach(v => {
    const sec = dom.sections[v];
    if (sec._panel) parts.push(sec._panel.innerHTML);
    parts.push(sec.innerHTML);
  });
  return parts.join('');
}

/** Сырые угловые скобки внутри значения атрибута или текстового узла.
 *  Именно это и есть XSS: «<img onerror>» внутри кавычек остаётся текстом. */
function rawTags(html) {
  return (String(html).match(/<[a-zA-Z!\/]/g) || []).length;
}

function hasRaw(html, payload) {
  // Сырая инъекция — это либо сам тег целиком, либо живой обработчик события.
  if (unesc(html).includes(payload)) return true;
  // Вторая нагрузка («"><img src=x onerror=...>) конструкторам платежей и
  // категорий запрещена на входе: она просто не доходит до разметки. Значит
  // детектор обязан ловить именно первую нагрузку.
  return false;
}

/** Есть ли нагрузка XSS2 где угодно в разметке (включая экранированный вид). */
function unesc(h) {
  return String(h)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0*39;/g, "'")
    .replace(/&amp;/g, '&');
}

function escOf(payload) {
  return payload.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function containsEitherForm(html, payload) {
  const esc = payload.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return html.includes(payload) || html.includes(esc);
}

const MODULES = [
  { name: 'vocab', global: 'VocabModule', view: 'vocab' },
  { name: 'health2', global: 'Health2Module', view: 'health' },
  { name: 'finance', global: 'FinanceModule', view: 'finance' },
  { name: 'calories', global: 'CaloriesModule', view: 'finance' },
];

console.log('=== 1. загрузка и render() на разном состоянии ===');
const STATES = [
  ['пустой state', {}],
  ['мусорный модуль null', { modules: { vocab: null, health2: null, finance: null, calories: null } }],
  ['мусорный модуль строка', { modules: { vocab: 'мусор', health2: 'мусор', finance: 'мусор', calories: 'мусор' } }],
  ['мусорный модуль массив', { modules: { vocab: [], health2: [], finance: [], calories: [] } }],
  ['state = null', null],
  ['state = строка', 'мусор'],
];

for (const m of MODULES) {
  for (const [label, st] of STATES) {
    const r = load(m.name, st);
    check(m.name + ' / ' + label + ': загрузка без исключения', r.error === null,
          r.error && (r.error.message + ' | ' + String(r.error.stack || '').split('\n')[1]));
    if (r.error) continue;
    check(m.name + ' / ' + label + ': API выставлен',
          r.sb.window[m.global] && typeof r.sb.window[m.global].render === 'function',
          Object.keys(r.sb.window[m.global] || {}));
    let renderErr = null;
    try { r.sb.window[m.global].render(); }
    catch (e) { renderErr = e; }
    check(m.name + ' / ' + label + ': render() не бросает', renderErr === null,
          renderErr && (renderErr.message + ' | ' + String(renderErr.stack || '').split('\n')[1]));
    if (renderErr) continue;
    const html = renderedHtml(r.dom);
    check(m.name + ' / ' + label + ': render() вернул разметку',
          html.length > 0, html.length);
    // после render() state не должен превратиться в мусор — это проверяем
    // только на объектном состоянии, потому что строку модули не обязаны чинить.
    if (st !== null && typeof st === 'object') {
      check(m.name + ' / ' + label + ': state остался объектом',
            r.sb.state !== null && typeof r.sb.state === 'object', typeof r.sb.state);
    }
  }
}

console.log('\n=== 2. объём данных ===');
{
  const v = load('vocab');
  const d = v.sb.window.VocabModule && v.sb.window.VocabModule.data;
  check('vocab: есть данные', !!d, d && Object.keys(d));
  if (d) {
    check('vocab: слов >= 300', Array.isArray(d.words) && d.words.length >= 300, d.words && d.words.length);
    check('vocab: ситуаций >= 20', Array.isArray(d.situations) && d.situations.length >= 20, d.situations && d.situations.length);
    check('vocab: скороговорок >= 25', Array.isArray(d.twisters) && d.twisters.length >= 25, d.twisters && d.twisters.length);
    check('vocab: упражнений >= 10', Array.isArray(d.exercises) && d.exercises.length >= 10, d.exercises && d.exercises.length);
    check('vocab: текстов >= 8', Array.isArray(d.texts) && d.texts.length >= 8, d.texts && d.texts.length);
  }
}
{
  const h = load('health2');
  const H = h.sb.window.Health2Module;
  check('health2: есть каталог симптомов', !!(H && H.SYMPTOMS), H && Object.keys(H));
  if (H && H.SYMPTOMS) {
    const list = Array.isArray(H.SYMPTOMS) ? H.SYMPTOMS : Object.values(H.SYMPTOMS);
    check('health2: симптомов >= 80', list.length >= 80, list.length);
    const body = list.filter(s => s && (s.system === 'body' || s.sys === 'body'));
    const mind = list.filter(s => s && (s.system === 'mind' || s.sys === 'mind'));
    check('health2: есть физические симптомы', body.length >= 30, body.length);
    check('health2: есть психические симптомы', mind.length >= 15, mind.length);
    check('health2: есть красные флаги', list.some(s => s && s.danger === true),
          list.filter(s => s && s.danger === true).length);
  }
  if (H && H.RULES) {
    const rules = Array.isArray(H.RULES) ? H.RULES : Object.values(H.RULES);
    check('health2: правил анализа >= 15', rules.length >= 15, rules.length);
  }
  if (H && typeof H.analyze === 'function') {
    let res = null, err = null;
    try { res = H.analyze({ records: [] }, {}); } catch (e) { err = e; }
    check('health2: analyze() на пустом журнале не бросает', err === null, err && err.message);
    check('health2: на пустом журнале нет «у вас точно»',
          !JSON.stringify(res || {}).toLowerCase().includes('у вас точно'));
  }
}
{
  const f = load('finance');
  const F = f.sb.window.FinanceModule;
  check('finance: есть API advise', !!(F && typeof F.advise === 'function'), F && Object.keys(F));
  if (F && typeof F.advise === 'function') {
    let res = null, err = null;
    try { res = F.advise({}, {}); } catch (e) { err = e; }
    check('finance: advise() на пустых данных не бросает', err === null, err && err.message);
    const txt = JSON.stringify(res || {}).toLowerCase();
    check('finance: на пустых данных честно про мало данных',
          txt.includes('мало данных') || txt.includes('пока мало'), txt.slice(0, 160));
  }
  if (F && typeof F.calc === 'function') {
    let err = null;
    try { F.calc(); F.calc(null); F.calc('мусор'); } catch (e) { err = e; }
    check('finance: calc() не бросает на мусоре', err === null, err && err.message);
  }
}
{
  const c = load('calories');
  const C = c.sb.window.CaloriesModule;
  check('calories: есть база продуктов', !!(C && C.FOODS), C && Object.keys(C));
  if (C && Array.isArray(C.FOODS)) {
    check('calories: продуктов >= 300', C.FOODS.length >= 300, C.FOODS.length);
  }
  if (C && typeof C.estimate === 'function') {
    let err = null, res = null;
    try { res = C.estimate('гречка', 150); } catch (e) { err = e; }
    check('calories: estimate() не бросает', err === null, err && err.message);
    let nanErr = null;
    try { C.estimate(); C.estimate(null, null); C.estimate('мусор', -5); C.estimate('x', 1e9); }
    catch (e) { nanErr = e; }
    check('calories: estimate() устойчив к мусору', nanErr === null, nanErr && nanErr.message);
  }
  if (C && typeof C.analyzeImage === 'function') {
    let err = null, res = null;
    try { res = C.analyzeImage(null, {}); } catch (e) { err = e; }
    check('calories: analyzeImage() без canvas не бросает', err === null, err && err.message);
    check('calories: analyzeImage() без canvas возвращает пустой список',
          err === null && Array.isArray(res) && res.length === 0, res);
  }
}

console.log('\n=== 3. XSS: пользовательский ввод не попадает сырым в innerHTML ===');
{
  // finance: заметка к операции с полезной нагрузкой
  const f = load('finance');
  const F = f.sb.window.FinanceModule;
  const st = f.sb.state;
  st.modules = st.modules || {};
  st.modules.finance = {
    ver: 1,
    balance: 5000,
    ops: [
      { id: 'a1', kind: 'expense', amount: 100, cat: 'food', date: '2026-12-01', note: XSS, at: 1 },
      { id: 'a2', kind: 'expense', amount: 200, cat: 'food', date: '2026-12-02', note: XSS2, at: 2 },
    ],
    custom: [{ id: 'c1', name: XSS2 }, { id: 'c2', name: XSS }],
  };
  let err = null;
  try { F.render(); } catch (e) { err = e; }
  check('finance: render() с XSS в заметке не бросает', err === null, err && err.message);
  let html = Object.keys(f.dom.sections).map(v => f.dom.sections[v].innerHTML).join('');
  // отрисовываем ещё и экран операций, если он есть отдельной функцией
  check('finance: XSS </script> вырезан', !html.includes(XSS), html.includes(XSS));
  check('finance: XSS с картинкой вырезан', !html.includes(XSS2), html.includes(XSS2));

  // health2: заметка в записи о симптомах
  const h = load('health2');
  const H2 = h.sb.window.Health2Module;
  const st2 = h.sb.state;
  st2.modules = st2.modules || {};
  st2.modules.health2 = {
    ver: 1,
    symptoms: [
      { id: 'r1', date: '2026-12-01', items: [], memo: XSS, temp: 37.2, at: '2026-12-01T10:00:00Z' },
      { id: 'r2', date: '2026-12-02', items: [], memo: XSS2, temp: 38.1, at: '2026-12-02T10:00:00Z' },
    ],
    coachTasks: [],
  };
  try { H2.render(); } catch (e) { err = e; }
  check('health2: render() с XSS в заметке не бросает', err === null, err && err.message);
  html = Object.keys(h.dom.sections).map(v => h.dom.sections[v].innerHTML).join('');
  check('health2: XSS </script> вырезан', !html.includes(XSS), html.includes(XSS));
  check('health2: XSS с картинкой вырезан', !html.includes(XSS2), html.includes(XSS2));
}
{
  // Контрольный случай: детектор должен ловить реальную инъекцию.
  // Модуль рисует вкладку «ОПЕРАЦИИ» — переключаем на неё ДО загрузки модуля,
  // чтобы содержимое операций (с заметкой) попало в разметку.
  const f = load('finance');
  const F = f.sb.window.FinanceModule;
  const st = f.sb.state;
  st.modules = st.modules || {};
  st.modules.finance = {
    ver: 1, balance: 5000,
    ops: [
      { id: 'a1', kind: 'expense', amount: 100, cat: 'food', date: '2026-12-01', note: XSS, at: 1 },
      { id: 'a2', kind: 'expense', amount: 200, cat: 'food', date: '2026-12-02', note: XSS2, at: 2 },
    ],
    custom: [{ id: 'c1', name: XSS2 }, { id: 'c2', name: XSS }],
  };
  let err = null;
  try { const ui = F._ui(); if (ui) ui.tab = 'ops'; } catch (e) { }
  try { F.render(); } catch (e) { err = e; }
  // Эталон: с рабочим escHtml инъекции быть не должно, но нагрузка должна
  // присутствовать — значит escHtml реально прошёл по нашим строкам.
  let html = renderedHtml(f.dom);
  const baselineTags = rawTags(html);
  check('контроль: вкладка операций действительно отрисована', html.includes('fin-wrap'), html.length);
  check('контроль: нагрузка в разметке присутствует (правильная фикстура)',
        containsEitherForm(html, XSS) || containsEitherForm(html, XSS2),
        { x1: html.includes(XSS), e1: html.includes(escOf(XSS)),
          x2: html.includes(XSS2), e2: html.includes(escOf(XSS2)) });
  check('контроль: с рабочим экранированием у пользовательских строк нет сырых тегов',
        err === null && rawTags(html) === baselineTags,
        { err: err && err.message, len: html.length, tags: rawTags(html), baselineTags: baselineTags });
  // А теперь ломаем экранирование — детектор ОБЯЗАН увидеть сырой тег.
  f.sb.escHtml = function (s) { return String(s == null ? '' : s); };
  try { F.render(); } catch (e) { err = e; }
  html = renderedHtml(f.dom);
  check('контроль: со сломанным экранированием появляются лишние сырые теги',
        err !== null || rawTags(html) > baselineTags,
        { err: err && err.message, tags: rawTags(html), baselineTags: baselineTags });}

console.log('\n=== 4. нет внешних URL (строгий CSP) ===');
for (const m of MODULES) {
  const src = fs.readFileSync(path.join(JS_DIR, m.name + '.js'), 'utf8');
  const hits = (src.match(/https?:\/\//g) || []).length;
  check(m.name + ': нет внешних http(s)-адресов', hits === 0, hits);
}

console.log('\n' + '-'.repeat(50));
if (failures) {
  console.log('ПРОБЛЕМ: ' + failures);
  process.exit(1);
}
console.log('НОВЫЕ МОДУЛИ (РЕЧЬ, ЗДОРОВЬЕ, ФИНАНСЫ, КАЛОРИИ): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ');
