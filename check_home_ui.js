/**
 * Проверка модуля главной страницы js/home.js в песочнице.
 *
 * Что проверяем:
 *   1. загрузка модуля и регистрация в __MODULES;
 *   2. render() не бросает исключение и не оставляет мусор в разметке на
 *      мусорных состояниях: {}, {modules:null}, {modules:{home:"мусор"}},
 *      {modules:[...]}, {modules:{home:{}}}, null, undefined, а также когда
 *      window.state отсутствует ВООБЩЕ;
 *   3. все шесть блоков присутствуют в HTML;
 *   4. в HTML нет NaN и undefined;
 *   5. XSS: данные с <script>alert(1)</script> не дают сырых тегов;
 *   6. пустое состояние честно пишет «пока нет данных»;
 *   7. панель #home-panel вставлена ПЕРВОЙ в #view-home (перед #assistant-panel);
 *   8. клики по плиткам не падают и вызывают switchView;
 *   9. фраза дня детерминирована в пределах дня и меняется между днями;
 *  10. «СЛЕДУЮЩИЙ ШАГ» — ровно одна рекомендация и правила срабатывают.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HOME = 'C:/Users/Daniil/Games/TelegramProject/life-os-frontend/js/home.js';

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name + (detail !== undefined ? ' -> ' + JSON.stringify(detail) : '')); failures++; }
}

/* ---------------------------------------------------------------- DOM */
function makeDom() {
  function makeEl(tag) {
    const el = {
      tagName: (tag || 'div').toUpperCase(),
      id: '',
      className: '',
      children: [],
      style: {},
      dataset: {},
      classList: {
        _s: new Set(),
        add(c) { this._s.add(c); },
        remove(c) { this._s.delete(c); },
        toggle(c, on) { if (on === undefined) { this._s.has(c) ? this._s.delete(c) : this._s.add(c); } else if (on) this._s.add(c); else this._s.delete(c); },
        contains(c) { return this._s.has(c); },
      },
      attributes: {},
      _html: '',
      _listeners: {},
      get innerHTML() { return this._html; },
      set innerHTML(v) { this._html = String(v); },
      textContent: '',
      value: '',
      checked: false,
      firstChild: null,
      parentNode: null,
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
      removeAttribute(k) { delete this.attributes[k]; },
      appendChild(c) { this.children.push(c); c.parentNode = this; if (this.children.length === 1) this.firstChild = c; return c; },
      insertBefore(c, ref) {
        c.parentNode = this;
        if (ref === null || ref === undefined) { this.children.push(c); }
        else {
          const i = this.children.indexOf(ref);
          if (i < 0) this.children.push(c); else this.children.splice(i, 0, c);
        }
        this.firstChild = this.children[0] || null;
        return c;
      },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
      remove() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
      removeEventListener() {},
      dispatch(t, ev) { (this._listeners[t] || []).forEach(fn => fn(ev)); },
      focus() {},
      closest() { return null; },
      insertAdjacentHTML() {},
    };
    return el;
  }

  // $("...")
  const head = makeEl('head');
  const body = makeEl('body');
  // #view-home повторяет index.html: внутри уже стоят панель помощника и .hud-grid
  const home = makeEl('section');
  home.id = 'view-home';
  home.classList.add('active');
  const dock = makeEl('nav');
  dock.className = 'bottom-dock';
  const sections = { home };
  ['courses', 'arena', 'profile', 'health', 'coach', 'records',
   'vocab', 'finance', 'goals', 'habits', 'diary'].forEach(v => {
    const s = makeEl('section');
    s.id = 'view-' + v;
    sections[v] = s;
    body.appendChild(s);
  });
  // панель голосового помощника уже стоит в #view-home первой
  const assistant = makeEl('div');
  assistant.id = 'assistant-panel';
  home.appendChild(assistant);
  const hud = makeEl('div');
  hud.className = 'hud-grid';
  home.appendChild(hud);

  const byId = {};
  function index(el) {
    if (!el) return;
    if (el.id) byId[el.id] = el;
    (el.children || []).forEach(index);
  }
  body.children.slice().forEach(index);
  head.children.slice().forEach(index);

  const document = {
    head, body,
    documentElement: makeEl('html'),
    createElement(tag) {
      const el = makeEl(tag);
      // стили и панели регистрируемся через appendChild: индексируем лениво
      return el;
    },
    createTextNode: (t) => ({ textContent: t }),
    getElementById(id) {
      if (byId[id]) return byId[id];
      if (id === 'modal-settings') return null;
      if (id.startsWith('view-')) return sections[id.slice(5)] || null;
      return null;
    },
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

  // appendChild в head/body должен попадать в индекс getElementById
  function wrapAppend(target) {
    const orig = target.appendChild.bind(target);
    target.appendChild = function (c) { orig(c); if (c && c.id) byId[c.id] = c; return c; };
  }
  wrapAppend(head);
  wrapAppend(body);
  wrapAppend(home);
  // Панель модуля вставляется через insertBefore(p, host.firstChild) — в
  // отличие от createElement она НЕ попадает в byId, поэтому ищем её в детях.
  document.getElementById = function (id) {
    if (id === 'home-panel') {
      for (const c of home.children) if (c && c.id === 'home-panel') return c;
    }
    const found = byId[id];
    if (found) return found;
    if (id === 'modal-settings') return null;
    if (id.startsWith('view-')) return sections[id.slice(5)] || null;
    return null;
  };
  return { document, window: {}, head, body, dock, sections, byId, hud,
    getPanel() {
      for (const c of home.children) if (c && c.id === 'home-panel') return c;
      return null;
    } };
}

/* ------------------------------------------------------------ sandbox */
function makeSandbox(dom) {
  const calls = { switchView: [], renderAll: 0 };
  const sandbox = {
    document: dom.document,
    console: { log() {}, warn() { sandbox.__warned = (sandbox.__warned || 0) + 1; }, error() {}, info() {} },
    setTimeout: (fn) => { try { fn(); } catch (e) {} return 0; },
    clearTimeout() {},
    setInterval() { throw new Error('setInterval запрещён'); },
    clearInterval() {},
    requestAnimationFrame(fn) { return 0; },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { userAgent: 'node', language: 'ru' },
    location: { origin: 'https://example.test', href: 'https://example.test/' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error,
    parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
    Set, Map,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  sandbox.window.__MODULES = {};

  sandbox.escHtml = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  sandbox.todayIso = function () { return '2026-12-04'; };
  sandbox.todayKey = function () { return '04.12.2026'; };
  sandbox.switchView = function (v) { calls.switchView.push(v); };
  sandbox.renderAll = function () { calls.renderAll++; };
  sandbox.saveState = function () {};
  sandbox.showToast = function () {};
  sandbox.playSoftClick = function () {};
  sandbox.COURSES = [
    { id: 'c_sleep', title: 'Сон и восстановление', pillar: 'body', xp: 300, duration: '12 дней', lessons: [{}, {}, {}, {}] },
    { id: 'c_english', title: 'Английский язык: 30 дней', pillar: 'mind', xp: 400, duration: '30 дней', hasDayPlan: true, days: [{}, {}] }
  ];

  vm.createContext(sandbox);
  sandbox.__calls = calls;
  return sandbox;
}

function loadHome(sandbox) {
  const src = fs.readFileSync(HOME, 'utf8');
  vm.runInContext(src, sandbox, { filename: 'home.js' });
}

function panelEl(dom) {
  return (dom.getPanel && dom.getPanel()) || dom.byId['home-panel'] || null;
}

function panelHtml(dom) {
  const p = panelEl(dom);
  return p ? String(p.innerHTML) : null;
}

/* -------------------------------------------------------- мусорные state */
const GARBAGE = [
  ['{}', {}],
  ['{modules:null}', { modules: null }],
  ['{modules:{home:"мусор"}}', { modules: { home: 'мусор' } }],
  ['{modules:[1,2,3]}', { modules: [1, 2, 3] }],
  ['{modules:{home:{}}}', { modules: { home: {} } }],
  ['{goals:"x", habits:5, habitLog:{}, diary:"", moodLog:[null], sleepLog:"", bpLog:[1,2], streak:"abc"}',
    { goals: 'x', habits: 5, habitLog: {}, diary: '', moodLog: [null, 3, { date: '2026-13-45', score: 99 }], sleepLog: '', bpLog: [1, 2], streak: 'abc' }],
  ['null', null],
  ['undefined', undefined],
];

console.log('=== 1. загрузка модуля ===');
const dom0 = makeDom();
const sb0 = makeSandbox(dom0);
let loadError = null;
try { loadHome(sb0); } catch (e) { loadError = e; }
check('home.js загрузился без исключения', loadError === null, loadError && loadError.message);
check('window.__MODULES.home === true', sb0.window.__MODULES.home === true, sb0.window.__MODULES);
check('window.HomeModule есть', !!(sb0.window.HomeModule && typeof sb0.window.HomeModule.render === 'function'));
check('панель #home-panel существует', !!dom0.document.getElementById('home-panel'));
check('панель вставлена ПЕРВОЙ в #view-home',
  dom0.sections.home.children[0] === dom0.document.getElementById('home-panel'),
  dom0.sections.home.children.map(c => c.className || c.id));
check('панель помощника не тронута (сразу после главной)',
  !!dom0.sections.home.children[2] && dom0.sections.home.children[2].id === 'assistant-panel',
  dom0.sections.home.children.map(c => c.className || c.id));
check('старый контент (.hud-grid) сохранён и идёт следом',
  dom0.sections.home.children[3] === dom0.hud,
  dom0.sections.home.children.map(c => c.className || c.id));

/* Двойная загрузка — идемпотентность */
let load2 = null;
try { loadHome(sb0); } catch (e) { load2 = e; }
check('двойная загрузка не падает', load2 === null, load2 && load2.message);
check('двойная загрузка не дублирует панель',
  dom0.sections.home.children.filter(c => c.id === 'home-panel').length === 1);

console.log('\n=== 2. render() на мусорных состояниях ===');
GARBAGE.forEach(([label, st]) => {
  const dom = makeDom();
  const sb = makeSandbox(dom);
  sb.state = st;
  let err = null, res;
  try { loadHome(sb); res = sb.window.HomeModule.render(); } catch (e) { err = e; }
  res = sb.window.HomeModule.render();   // повторный render тоже не должен падать
  check(label + ': render() вернул true', res === true, res);
  const html = panelHtml(dom) || '';
  check(label + ': панель заполнена', html.length > 200, html.length);
  check(label + ': нет NaN', html.indexOf('NaN') < 0, (html.match(/.{0,30}NaN.{0,30}/) || [''])[0]);
  check(label + ': нет undefined', html.indexOf('undefined') < 0, (html.match(/.{0,30}undefined.{0,30}/) || [''])[0]);
});

console.log('\n=== 3. render() без window.state вовсе ===');
{
  const dom = makeDom();
  const sb = makeSandbox(dom);
  delete sb.state;
  sb.window.state = undefined;
  let err = null, res;
  try { loadHome(sb); res = sb.window.HomeModule.render(); } catch (e) { err = e; }
  check('нет state: render() не бросил', err === null, err && err.message);
  check('нет state: render() === true', res === true, res);
  const html = panelHtml(dom) || '';
  check('нет state: панель заполнена', html.length > 200, html.length);
  check('нет state: нет NaN/undefined', html.indexOf('NaN') < 0 && html.indexOf('undefined') < 0);
  // state появился позже — render сразу подхватывает
  sb.state = { streak: 7, habits: [{ id: 'h1', name: 'Вода', kind: 'good' }], habitLog: [] };
  let res2 = null; let err2 = null;
  try { res2 = sb.window.HomeModule.render(); res2 = sb.window.HomeModule.render(); } catch (e) { err2 = e; }
  check('state появился позже: render() работает', err2 === null && res2 === true, err2 && err2.message);
  const html2 = panelHtml(dom) || '';
  check('state появился позже: серия видна в строке статуса', html2.indexOf('7') >= 0);
}

console.log('\n=== 4. все шесть блоков в разметке ===');
{
  const dom = makeDom();
  const sb = makeSandbox(dom);
  sb.state = {};
  loadHome(sb);
  check('первый render() при загрузке', sb.window.HomeModule.render() === true);
  const html = panelHtml(dom) || '';
  const blocks = ['СЕГОДНЯ', 'ТРИ КОЛЬЦА БАЛАНСА', 'СИЛА ДНЯ', 'ПУЛЬС', 'СЛЕДУЮЩИЙ ШАГ'];
  blocks.forEach(b => check('блок «' + b + '» есть', html.indexOf(b) >= 0));
  check('кольца: три svg', (html.match(/class="hm-ring/g) || []).length >= 3);
  check('пульс: семь столбиков', (html.match(/hm-bar-col/g) || []).length === 7);
  /* «БЫСТРЫЕ ДЕЙСТВИЯ» убраны по просьбе пользователя: на главной остались
     скелетон, помощник, пульс (фокус) и дневные блоки. Плитки действий
     переехали в док — проверяем, что их нет и нет «система в сети». */
  check('нет «БЫСТРЫЕ ДЕЙСТВИЯ» (убраны)', html.indexOf('БЫСТРЫЕ ДЕЙСТВИЯ') < 0);
  check('нет строки «система в сети»', !/систем\w*\s+в\s+сети/i.test(html));
  check('кольца: подписи ТЕЛО / РАЗУМ / ДУХ',
    html.indexOf('ТЕЛО') >= 0 && html.indexOf('РАЗУМ') >= 0 && html.indexOf('ДУХ') >= 0);
}

console.log('\n=== 5. пустое состояние — честные «пока нет данных» ===');
{
  const dom = makeDom();
  const sb = makeSandbox(dom);
  sb.state = {};
  loadHome(sb);
  sb.window.HomeModule.render();
  const html = panelHtml(dom) || '';
  check('есть «пока нет данных»', (html.match(/пока нет данных/g) || []).length >= 2,
    (html.match(/пока нет данных/g) || []).length);
  check('нет выдуманных процентов на пустом state', html.indexOf('0%') >= 0);
  check('серия честно «не начата»', html.indexOf('не начата') >= 0);
  check('нет «NaN» / «undefined»', html.indexOf('NaN') < 0 && html.indexOf('undefined') < 0);
}

console.log('\n=== 6. XSS: пользовательские данные экранируются ===');
{
  const dom = makeDom();
  const sb = makeSandbox(dom);
  const PAYLOAD = '<script>alert(1)</script>';
  sb.state = {
    streak: 3,
    habits: [{ id: 'h1', name: PAYLOAD, kind: 'good' }],
    habitLog: [{ date: '2026-12-04', habitId: 'h1', count: 1 }],
    goals: [
      { id: 'g1', title: PAYLOAD, horizon: 'month', done: false, due: '2026-12-01' },
      { id: 'g2', title: PAYLOAD, horizon: 'day', done: false, due: '2026-12-04' }
    ],
    diary: [{ date: '2026-12-03', text: PAYLOAD }],
    moodLog: [{ date: '2026-12-02', score: 9 }, { date: '2026-12-03', score: 7 }, { date: '2026-12-04', score: 5 }],
    courseProgress: { c_sleep: { done: [0], cur: 1 } },
    coachPlanCache: { date: '2026-12-04', plan: { blocks: [{ title: PAYLOAD, time: PAYLOAD, passed: false }] } }
  };
  loadHome(sb);
  sb.window.HomeModule.render();
  const html = panelHtml(dom) || '';
  check('нет сырого <script>', html.indexOf('<script') < 0,
    (html.match(/.{0,40}<script.{0,40}/) || [''])[0]);
  check('payload экранирован (&lt;script&gt;)', html.indexOf('&lt;script&gt;') >= 0);
  check('нет сырого onerror/onload-атрибута', !/\son\w+\s*=/.test(html));
  check('нет javascript: в разметке', html.toLowerCase().indexOf('javascript:') < 0);
}

console.log('\n=== 7. реальные данные: счётчики и рекомендации ===');
{
  const dom = makeDom();
  const sb = makeSandbox(dom);
  sb.todayIso = () => '2026-12-04';            // «сегодня» фиксируем явно
  sb.state = {
    streak: 12,
    habits: [{ id: 'h1', name: 'Вода', kind: 'good' }, { id: 'h2', name: 'Чтение', kind: 'good' }],
    habitLog: [
      { date: '2026-12-04', habitId: 'h1', count: 3 },
      { date: '2026-12-03', habitId: 'h1', count: 2 },
      { date: '2026-12-03', habitId: 'h2', count: 1 },
      { date: '2026-12-01', habitId: 'h2', count: 1 }
    ],
    diary: [{ date: '2026-12-04', text: 'день', mood: 7 }],
    moodLog: [{ date: '2026-12-04', score: 8 }, { date: '2026-12-03', score: 6 }],
    sleepLog: [{ date: '2026-12-04', bed: '23:30', wake: '07:30', quality: 4, hours: 8 }],
    bpLog: [{ date: '2026-12-03', time: '09:00', sys: 120, dia: 80, pulse: 66 }],
    goals: [
      { id: 'g1', title: 'Сдать сессию', horizon: 'year', done: false, due: '' },
      { id: 'g2', title: 'Дочитать книгу', horizon: 'month', done: false, due: '2026-12-31' }
    ],
    courseProgress: { c_sleep: { done: [0, 1], cur: 2 } }
  };
  loadHome(sb);
  check('следующий шаг сразу после загрузки',
    (() => { const s = sb.window.HomeModule.nextStep(); return !!s && /Продолжить курс/.test(s.title); })());
  sb.window.HomeModule.render();
  sb.window.HomeModule.render();
  const html = panelHtml(dom) || '';
  check('нет NaN/undefined', html.indexOf('NaN') < 0 && html.indexOf('undefined') < 0);
  check('серия 12 дней в строке статуса', html.indexOf('12 дней') >= 0);
  check('день недели (пятница по сегодня 04.12.2026)', html.indexOf('Пятница') >= 0,
    (html.match(/<b>[^<]*<\/b>/) || [''])[0]);
  check('название цели видно', html.indexOf('Дочитать книгу') >= 0);
  check('название курса видно', html.indexOf('Сон и восстановление') >= 0);
  check('сон 8 ч учтён в теле', /сон\s*8/.test(html), (html.match(/сон[^<·]{0,14}/) || [''])[0]);
  check('настроение в сводке', /настроение\s+\d/.test(html), (html.match(/настроение[^<·]{0,26}/) || [''])[0]);
  const step = sb.window.HomeModule.nextStep();
  check('следующий шаг есть и он один', !!step && typeof step.title === 'string' && step.title.length > 0, step);
  check('следующий шаг: курс не закончен → продолжить курс',
    step && /Продолжить курс/.test(step.title) && step.action === 'courses', step);
  const htmlSteps = (html.match(/class="hm-next-t"/g) || []).length;
  check('ровно одна карточка «СЛЕДУЮЩИЙ ШАГ»', htmlSteps === 1, htmlSteps);
}

console.log('\n=== 8. правила «следующего шага» ===');
function stepFor(st) {
  const dom = makeDom();
  const sb = makeSandbox(dom);
  sb.state = st;
  loadHome(sb);
  return sb.window.HomeModule.nextStep();
}
{
  let s = stepFor({ goals: [{ id: 'g', title: 'X', horizon: 'year', done: false }] });
  check('нет цели месяца → к целям', s && s.action === 'goals', s);
  s = stepFor({ goals: [{ id: 'g', title: 'X', horizon: 'month', done: false, due: '2026-12-31' }] });
  check('нет привычек → к привычкам', s && s.action === 'habits', s);
  s = stepFor({ goals: [{ id: 'g', title: 'X', horizon: 'month', done: false }], streak: 0, habits: [] });
  check('нет ни одной привычки → к привычкам', s && s.action === 'habits', s);
  s = stepFor({
    goals: [{ id: 'g', title: 'X', horizon: 'month', done: false }],
    habits: [{ id: 'h', name: 'Вода' }],
    habitLog: [{ date: '2026-12-04', habitId: 'h', count: 1 }, { date: '2026-12-03', habitId: 'h', count: 1 }],
    moodLog: [{ date: '2026-12-02', score: 9 }, { date: '2026-12-03', score: 7 }, { date: '2026-12-04', score: 5 }]
  });
  check('настроение падает 3 дня → здоровье', s && s.action === 'health', s);
  s = stepFor(null);
  check('state=null → шаг всё равно есть', !!s && typeof s.title === 'string' && s.title.length > 0, s);
}

console.log('\n=== 9. фраза дня детерминирована и меняется по дням ===');
{
  const dom = makeDom();
  const sb = makeSandbox(dom);
  sb.state = {};
  loadHome(sb);
  const M = sb.window.HomeModule;
  check('фраз не меньше 60', M.LINES.length >= 60, M.LINES.length);
  const themes = {};
  M.LINES.forEach(l => { themes[l[0]] = (themes[l[0]] || 0) + 1; });
  check('темы: дисциплина, отдых, страх, деньги, люди, тело',
    ['дисциплина', 'отдых', 'страх', 'деньги', 'люди', 'тело'].every(t => themes[t] > 0), themes);
  const a1 = M.lineOfDay(Date.UTC(2026, 11, 4));
  const a2 = M.lineOfDay(Date.UTC(2026, 11, 4));
  const b = M.lineOfDay(Date.UTC(2026, 11, 5));
  check('в пределах дня фраза одна и та же', a1 && a2 && a1.index === a2.index && a1.text === a2.text);
  check('на следующий день — другая фраза', b && a1 && a1.index !== b.index);
  check('фраза без мусора', a1 && a1.text.indexOf('undefined') < 0 && a1.text.length > 10);
  // повторные render не меняют разметку (фраза не «прыгает»)
  M.render();
  const h1 = panelHtml(dom);
  M.render(); M.render();
  check('повторный render не меняет разметку', panelHtml(dom) === h1);
  check('фраза дня есть в разметке', (h1 || '').indexOf(a1.text) >= 0);
}

console.log('\n=== 10. клики по плиткам ведут в разделы ===');
{
  const dom = makeDom();
  const sb = makeSandbox(dom);
  sb.state = {};
  loadHome(sb);
  sb.window.HomeModule.render();
  const panel = panelEl(dom);
  check('на панели есть обработчик click', !!(panel && panel._listeners && panel._listeners.click && panel._listeners.click.length));
  // эмулируем клик по плитке «Записать трату» (data-act="go", data-view="finance")
  const btn = {
    getAttribute(k) {
      if (k === 'data-act') return 'go';
      if (k === 'data-view') return 'finance';
      return null;
    },
    parentNode: panel,
  };
  let err = null;
  try { panel.dispatch('click', { target: btn, preventDefault() {} }); } catch (e) { err = e; }
  check('клик не бросил исключение', err === null, err && err.message);
  check('клик вызвал switchView("finance")', sb.__calls.switchView.indexOf('finance') >= 0, sb.__calls.switchView);
  // клик по разделу, которого нет — не падает и не переключает
  const before = sb.__calls.switchView.length;
  const bad = { getAttribute: (k) => (k === 'data-act' ? 'go' : (k === 'data-view' ? 'nosuchview' : null)), parentNode: panel };
  err = null;
  try { panel.dispatch('click', { target: bad, preventDefault() {} }); } catch (e) { err = e; }
  check('клик по несуществующему разделу безопасен', err === null && sb.__calls.switchView.length === before);

  // все плитки и кнопки действий ведут в существующие разделы
  const html = panelHtml(dom) || '';
  const views = [];
  const re = /data-view="([a-z_]+)"/g;
  let m;
  while ((m = re.exec(html)) !== null) views.push(m[1]);
  check('есть кнопки-переходы', views.length >= 4, views);
  const known = ['home', 'courses', 'arena', 'vocab', 'finance', 'profile', 'health', 'records', 'coach', 'goals', 'habits', 'diary'];
  check('все data-view — существующие разделы', views.every(v => known.indexOf(v) >= 0), views.filter(v => known.indexOf(v) < 0));
}

console.log('\n=== 11. запрещённые конструкции в home.js ===');
{
  const src = fs.readFileSync(HOME, 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  check('нет eval(', !/\beval\s*\(/.test(code));
  check('нет new Function(', !/new\s+Function\s*\(/.test(code));
  check('нет document.write', code.indexOf('document.write') < 0);
  check('нет setInterval', code.indexOf('setInterval') < 0);
  check('нет внешних http(s)-адресов в коде', !/["'`]https?:\/\//.test(code));
  check('нет inline-onclick в разметке', !/\sonclick\s*=/.test(code));
}

console.log('\n' + '-'.repeat(56));
if (failures) {
  console.log('ПРОБЛЕМ: ' + failures);
  process.exit(1);
}
console.log('МОДУЛЬ ГЛАВНОЙ РАБОТАЕТ КОРРЕКТНО');
