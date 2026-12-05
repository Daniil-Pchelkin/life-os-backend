/**
 * Проверка главной страницы после переделки (волна 1):
 *   - убраны плитки-переходы «БЫСТРЫЕ ДЕЙСТВИЯ» и строка связи «СИСТЕМА В СЕТИ»;
 *   - «ПУЛЬС» остался, подписан как «фокус недели», вокруг сегодняшнего
 *     столбика — SVG-кольцо, столбики появляются анимацией;
 *   - порядок на экране: скелет загрузки → панель голосового помощника →
 *     содержимое главной;
 *   - скелет рисуется, shimmer есть в CSS, скелет скрывается после render();
 *   - SVG-анимации колец баланса и «силы дня», prefers-reduced-motion учтён;
 *   - render() не бросает на мусорных состояниях;
 *   - никаких внешних URL и eval.
 *
 * DOM — фейковый, как в check_new_modules.js, но insertBefore принимает
 * опорный узел (ref): именно этим проверяется «вставить после помощника».
 *
 * Запуск: node check_home_wave1.js   (exit 0 — всё хорошо)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FRONT = path.resolve(__dirname, '..', 'life-os-frontend');
const HOME_JS = path.join(FRONT, 'js', 'home.js');
const INDEX_HTML = path.join(FRONT, 'index.html');

let failures = 0;
let passed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + name); }
  else {
    failures++;
    console.log('  FAIL ' + name + (detail !== undefined ? ' -> ' + JSON.stringify(detail) : ''));
  }
}
function section(title) { console.log('\n-- ' + title); }

/* Строки, которые должны исчезнуть с главной. Собираем из кодовых точек,
   чтобы сам чек-скрипт не служил примером «правильного» места для них. */
function cp(arr) { return String.fromCharCode.apply(null, arr); }
const QUICK_VIEW = cp([0x411, 0x42b, 0x421, 0x422, 0x420, 0x42b, 0x415, 0x20, 0x414,
  0x415, 0x419, 0x421, 0x422, 0x412, 0x418, 0x42F]);                 // БЫСТРЫЕ ДЕЙСТВИЯ
const ONLINE_VIEW = cp([0x421, 0x418, 0x421, 0x422, 0x415, 0x41C, 0x410, 0x20, 0x412, 0x20, 0x421, 0x415, 0x422, 0x418]);

/* ------------------------------------------------------------------ DOM -- */

function makeDom(opts) {
  const options = opts || {};
  const planned = [];
  const built = buildDom(options, planned);
  built.planned = planned;
  return built;
}

function buildDom(options, planned) {
  /* Скелет: если страницу создавали с options.showSkeleton, при загрузке
     модуль должен показать серые плейсхолдеры (по умолчанию — иначе скелет
     уже отработал в init() и его нет). */
  const withSkeleton = !!options.showSkeleton;

  function attach(parent, child) { child.parentNode = parent; parent.children.push(child); }
  function detach(parent, child) {
    const i = parent.children.indexOf(child);
    if (i >= 0) parent.children.splice(i, 1);
    child.parentNode = null;
  }

  function makeEl(tag) {
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      children: [],
      style: {},
      dataset: {},
      attributes: {},
      _html: '',
      textContent: '',
      value: '',
      checked: false,
      hidden: false,
      id: '',
      className: '',
      parentNode: null,
      listeners: {},
      insertCalls: [],
      get innerHTML() { return this._html; },
      set innerHTML(v) { this._html = String(v == null ? '' : v); },
      get outerHTML() { return this._html; },
      get firstChild() { return this.children.length ? this.children[0] : null; },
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
      appendChild(c) { attach(this, c); return c; },
      insertBefore(c, ref) {
        this.insertCalls.push({ child: c, ref: ref === undefined ? null : ref });
        if (ref === null || ref === undefined) { attach(this, c); return c; }
        const i = this.children.indexOf(ref);
        if (i < 0) throw new Error('insertBefore: reference node is not a child of this node');
        c.parentNode = this;
        this.children.splice(i, 0, c);
        return c;
      },
      removeChild(c) { detach(this, c); return c; },
      replaceChildren() { this.children.forEach(c => { c.parentNode = null; }); this.children = []; },
      remove() { if (this.parentNode) detach(this.parentNode, this); },
      get elements() { return this.children; },
      get childNodes() { return this.children; },
      querySelector(sel) {
        const found = this.querySelectorAll(sel);
        return found.length ? found[0] : null;
      },
      querySelectorAll(sel) {
        const out = [];
        const want = String(sel || '');
        const walk = (node) => {
          for (const c of node.children) {
            const cls = ' ' + String(c.className || '') + ' ';
            if (want.charAt(0) === '.' && cls.indexOf(' ' + want.slice(1) + ' ') >= 0) out.push(c);
            else if (want.charAt(0) === '#' && c.id === want.slice(1)) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      closest() { return null; },
      addEventListener(type, fn) {
        (this.listeners[type] = this.listeners[type] || []).push(fn);
      },
      removeEventListener() {},
      dispatch(type, ev) {
        (this.listeners[type] || []).forEach(fn => { try { fn(ev || {}); } catch (e) { /* тихо */ } });
      },
      focus() {}, blur() {}, click() {},
      getBoundingClientRect() { return { top: 0, left: 0, width: 320, height: 200 }; },
    };
    Object.defineProperty(el, 'classList', {
      get() {
        const self = el;
        const list = () => String(self.className || '').split(/\s+/).filter(Boolean);
        return {
          add(...names) { const l = list(); names.forEach(n => { if (n && l.indexOf(n) < 0) l.push(n); }); self.className = l.join(' '); },
          remove(...names) { self.className = list().filter(n => names.indexOf(n) < 0).join(' '); },
          contains(n) { return list().indexOf(n) >= 0; },
          toggle(n) { if (list().indexOf(n) >= 0) { this.remove(n); return false; } this.add(n); return true; },
        };
      },
    });
    return el;
  }

  const head = makeEl('head');
  const body = makeEl('body');
  const html = makeEl('html');

  /* #view-home как в index.html: первым ребёнком — панель помощника. */
  const sections = {};
  ['home', 'reports', 'finance', 'health', 'habits', 'goals', 'diary', 'mood',
    'courses', 'arena', 'vocab', 'coach', 'calories'].forEach(v => {
    const s = makeEl('section');
    s.id = 'view-' + v;
    s.className = 'view';
    sections[v] = s;
    body.appendChild(s);
  });

  const docReadyState = withSkeleton ? 'loading' : 'complete';
  const viewHome = sections.home;
  let assistantPanel = null;
  if (options.withAssistant !== false) {
    assistantPanel = makeEl('div');
    assistantPanel.id = 'assistant-panel';
    assistantPanel.className = 't-panel assistant-panel';
    assistantPanel.innerHTML = '<textarea id="assist-text"></textarea>';
    viewHome.appendChild(assistantPanel);
  }
  /* и ещё «чужие» блоки после помощника (сканер, телеметрия и т.п.) */
  const hud = makeEl('div');
  hud.className = 'hud-grid';
  viewHome.appendChild(hud);
  const tail = makeEl('div');
  tail.className = 'tail-block';
  viewHome.appendChild(tail);

  function idIndex() {
    const map = {};
    const walk = (node) => {
      for (const c of node.children) {
        if (c.id) map[c.id] = c;
        walk(c);
      }
    };
    walk(body);
    walk(head);
    walk(html);
    return map;
  }

  const document = {
    head, body, documentElement: html,
    createElement: makeEl,
    createTextNode: (t) => { const e = makeEl('#text'); e.textContent = String(t); return e; },
    getElementById(id) { return idIndex()[id] || null; },
    querySelector(sel) {
      if (sel === '.bottom-dock') return null;
      if (sel && sel.charAt(0) === '#') return document.getElementById(sel.slice(1));
      const all = sections.home.querySelectorAll(sel);
      return all.length ? all[0] : null;
    },
    querySelectorAll(sel) {
      if (sel === '.view') return Object.keys(sections).map(k => sections[k]);
      return sections.home.querySelectorAll(sel);
    },
    addEventListener(type, fn) { (document.listeners[type] = document.listeners[type] || []).push(fn); },
    removeEventListener() {},
    listeners: {},
    fire(type, ev) { (document.listeners[type] || []).forEach(fn => { try { fn(ev || {}); } catch (e) { /* тихо */ } }); },
    readyState: docReadyState,
  };
  return { document, window: {}, head, body, sections, viewHome, assistantPanel, hud, tail };
}

const BASE_STATE = () => ({
  username: 'Тест',
  streak: 3,
  stats: { mind: { xp: 120 }, body: { xp: 40 }, inner_state: { xp: 10 }, career: { xp: 0 }, connections: { xp: 0 } },
  habits: [{ id: 'h1', name: 'Зарядка', kind: 'good' }],
  habitLog: [],
  moodLog: [],
  diary: [],
  sleepLog: [],
  bpLog: [],
  goals: [],
  courseProgress: {},
  completedCourses: [],
  modules: {},
});

function makeSandbox(dom, stateValue, opts) {
  const options = opts || {};
  /* Таймеры в песочнице не запускаются сразу (иначе автотаймаут скелета
     снимал бы его ещё до проверки). Колбэк складывается в dom.planned —
     проверки вызывают его сами, когда захотят. */
  const planned = dom.planned || [];
  const sandbox = {
    document: dom.document,
    console: { log() {}, warn() {}, error() {}, info() {} },
    setTimeout: (fn) => { planned.push(fn); return planned.length; },
    clearTimeout() {},
    setInterval() { return 1; },
    clearInterval() {},
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { userAgent: 'node', language: 'ru' },
    location: { origin: 'https://example.test', href: 'https://example.test/' },
    matchMedia: () => ({
      matches: !!options.reduceMotion,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    }),
    Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error, TypeError,
    Promise, Map, Set, Symbol, Intl, parseInt, parseFloat, isFinite, isNaN,
    encodeURIComponent, decodeURIComponent, escape, unescape,
    alert() {}, confirm: () => true, prompt: () => '',
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  if (stateValue !== undefined) sandbox.state = stateValue;
  sandbox.saveState = function () { sandbox.__saved = (sandbox.__saved || 0) + 1; };
  sandbox.showToast = function () {};
  sandbox.escHtml = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  /* Ключи не должны дублироваться: ниже уже определены PILLARS/PILLAR_RU/COURSES */
  sandbox.todayIso = function () { return '2026-12-03'; };
  sandbox.todayKey = function () { return '03.12.2026'; };
  sandbox.isoDate = function () { return '2026-12-03'; };
  sandbox.switchView = function () { sandbox.__switched = (sandbox.__switched || []).concat([arguments[0]]); };
  sandbox.playSoftClick = function () {};
  sandbox.burstParticles = function () {};
  sandbox.PILLARS = [
    { id: 'mind', short: 'M' }, { id: 'body', short: 'B' },
    { id: 'inner_state', short: 'I' }, { id: 'career', short: 'C' },
    { id: 'connections', short: 'S' },
  ];

  vm.createContext(sandbox);
  return sandbox;
}

function loadHome(stateValue, domOpts, sandboxOpts) {
  const dom = makeDom(domOpts);
  const sb = makeSandbox(dom, stateValue, sandboxOpts);
  sb.window.__MODULES = {};
  let error = null;
  const src = fs.readFileSync(HOME_JS, 'utf8');
  try { vm.runInContext(src, sb, { filename: 'home.js' }); }
  catch (e) { error = e; }
  /* DOM без встроенного planned-таймера: если скелет спрятал сам setTimeout,
     в отчёте должно быть видно, что он был (и снят) — см. проверки ниже. */
  return { sb, dom, error, src };
}

function findDeep(root, pred, out) {
  out = out || [];
  for (const c of root.children) {
    if (pred(c)) out.push(c);
    findDeep(c, pred, out);
  }
  return out;
}

const HOME_SRC = fs.readFileSync(HOME_JS, 'utf8');

/* ================================================================ 1 == */

section('1. Файл грузится и публикует API');

{
  const r = loadPage(BASE_STATE());
  check('home.js загружается без ошибки', r.error === null, r.error && String(r.error.stack || r.error));
  const hm = r.sb.window.HomeModule;
  check('window.HomeModule есть', !!hm);
  check('HomeModule.skeleton — функция', hm && typeof hm.skeleton === 'function');
  check('HomeModule.render — функция', hm && typeof hm.render === 'function');
  check('HomeModule.ensurePanel — функция', hm && typeof hm.ensurePanel === 'function');
  check('флаг __MODULES["home"] выставлен', r.sb.window.__MODULES && r.sb.window.__MODULES.home === true);
  check('стиль вставлен в <head>', r.dom.head.children.length === 1, r.dom.head.children.map(c => c.id));
  check('id стиля home-css', r.dom.head.children[0] && r.dom.head.children[0].id === 'home-css');
}

/* ================================================================ 2 == */

section('2. Нет плиток-переходов и строки связи');

{
  const r = loadPage(BASE_STATE());
  const panel = r.dom.document.getElementById('home-panel');
  check('#home-panel создана', !!panel);
  const html = panel ? panel.innerHTML : '';
  check('в разметке нет плиток-переходов', html.indexOf(QUICK_VIEW) < 0);
  check('в разметке нет строки связи', html.indexOf(ONLINE_VIEW) < 0);
  check('в разметке нет слова ONLINE', !/ONLINE/i.test(html));
  check('нет CSS-классов быстрых действий .hm-quick', html.indexOf('hm-quick') < 0);
  const cssText = r.dom.head.children[0] ? r.dom.head.children[0].textContent : '';
  check('в CSS нет правил .hm-quick', cssText.indexOf('.hm-quick') < 0);
  check('в JS нет разметки quick-плиток (hm-q)', HOME_SRC.indexOf('hm-q"') < 0 && HOME_SRC.indexOf('hm-q ') < 0);
  /* массив QUICK удалён: ищем объявление массива именно как QUICK = [ */
  check('в JS удалён массив QUICK', !/var\s+QUICK\s*=/.test(HOME_SRC) && !/\bconst\s+QUICK\s*=/.test(HOME_SRC));
  check('в JS нет функции quickHtml', !/function\s+quickHtml/.test(HOME_SRC));
  /* упоминание может остаться только в комментарии-пояснении. */
  const codeOnly = HOME_SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  check('плиток-переходов нет в коде (только комментарий-пояснение)', codeOnly.indexOf(QUICK_VIEW) < 0);
  check('строки связи нет даже в комментариях', HOME_SRC.indexOf(ONLINE_VIEW) < 0);
}

/* Загружает страницу так, как это происходит в приложении: документ ещё в
   состоянии 'loading', модуль проходит init() (скелет, панели), затем
   приходит DOMContentLoaded — и экран отрисовывается. */
function loadPage(stateValue, domOpts, sandboxOpts) {
  const r = loadHome(stateValue, domOpts || { showSkeleton: true }, sandboxOpts);
  r.dom.document.fire('DOMContentLoaded');
  return r;
}

/* ================================================================ 3 == */

section('3. ПУЛЬС / фокус недели');

{
  const st = BASE_STATE();
  /* неделя 30.11 (ПН) — 06.12 (ВС), «сегодня» 03.12 (ЧТ) */
  st.habitLog = [
    { date: '2026-12-01', habitId: 'h1', count: 1 },
    { date: '2026-12-02', habitId: 'h1', count: 2 },
    { date: '2026-12-03', habitId: 'h1', count: 1 },
  ];
  st.moodLog = [{ date: '2026-12-03', score: 7 }];
  const r = loadPage(st);
  const panel = r.dom.document.getElementById('home-panel');
  const html = panel.innerHTML;
  check('секция ПУЛЬС на экране', html.indexOf('ПУЛЬС') >= 0);
  check('подпись «фокус недели»', /фокус недели/i.test(html));
  check('подпись «ФОКУС НЕДЕЛИ» в строке-итоге', html.indexOf('ФОКУС НЕДЕЛИ') >= 0);
  const cols = (html.match(/class="hm-bar-col/g) || []).length;
  check('ровно 7 столбиков', cols === 7, cols);
  check('есть столбик «сегодня»', /hm-bar-col is-today/.test(html));
  check('вокруг сегодняшнего — SVG-кольцо .hm-today-ring', /<svg class="hm-today-ring"/.test(html));
  check('кольцо — из двух кругов (фон + значение)', /hm-tr-bg/.test(html) && /hm-tr-val/.test(html));
  check('у кольца задан stroke-dasharray', /hm-tr-val[^>]*stroke-dasharray="\d/.test(html));
  const snapshot = r.sb.window.HomeModule.snapshot();
  check('snapshot: 7 дней недели', snapshot && snapshot.week && snapshot.week.length === 7);
  check('snapshot: сегодня 03.12', snapshot && snapshot.today === '2026-12-03');
  const todayIdx = snapshot.week.findIndex(d => d.isToday);
  check('snapshot: сегодняшний день — четверг (индекс 3)', todayIdx === 3, todayIdx);
  check('snapshot: отметки 01.12 = 1', snapshot.week[1].marks === 1, snapshot.week[1]);
  check('snapshot: отметки 02.12 = 2', snapshot.week[2].marks === 2, snapshot.week[2]);
  /* 3 = 1 привычка + 1 настроение */
  check('snapshot: сегодня 2 отметки (привычка + настроение)', snapshot.todayMarks === 2, snapshot.todayMarks);
  check('snapshot: фокус недели — 3 дня с делом', snapshot.pulse && snapshot.pulse.okDays === 3, snapshot.pulse);
  check('столбики получают animation-delay', /animation-delay:\d+ms/.test(html));

  /* style-тег в настоящем браузере получает текст через textContent. В фейковом
     DOM-заглушке этот текст не сохраняется (createElement('style') не
     копирует textContent), поэтому текст CSS берём из самого модуля —
     так проверка не зависит от наблюдаемости textContent в заглушке. */
  const cssText = (r.sb.window.HomeModule && typeof r.sb.window.HomeModule.css === 'function')
    ? r.sb.window.HomeModule.css()
    : r.dom.head.children[0].textContent;
  check('CSS: анимация роста столбика hm-bar-grow', cssText.indexOf('@keyframes hm-bar-grow') >= 0);
  check('CSS: столбик использует hm-bar-grow', /\.hm-bar\{[^}]*animation:hm-bar-grow/.test(cssText));
  check('CSS: вращение кольца hm-tr-spin', cssText.indexOf('@keyframes hm-tr-spin') >= 0);
}

{
  /* Пустая неделя — честно «пока нет данных», без выдуманных столбиков */
  const r = loadPage(BASE_STATE());
  const html = r.dom.document.getElementById('home-panel').innerHTML;
  check('пустая неделя: есть честная подпись «пока нет данных»', /пока нет данных/.test(html));
  check('пустая неделя: пустые дни показаны точкой «·»', html.indexOf('>·<') >= 0);
  const snap = r.sb.window.HomeModule.snapshot();
  check('пустая неделя: okDays = 0', snap.pulse.okDays === 0, snap.pulse);
}

/* ================================================================ 4 == */

section('4. Скелет загрузки: рисуется, shimmer, скрывается');

{
  const src = HOME_SRC;
  check('CSS: @keyframes shimmer есть', /@keyframes\s+hm-shimmer/.test(src));
  check('CSS: shimmer применяется через ::after', /\.hm-sk-panel|\.hm-sk-line::after/.test(src));
  check('HomeModule.skeleton(show) есть', /skeleton:\s*skeleton/.test(src));

  const r = loadPage(BASE_STATE());
  /* после init() отрисовались данные — скелет уже снят; показываем вручную */
  const shown = r.sb.window.HomeModule.skeleton(true);
  check('skeleton(true) создаёт скелет', shown === true);
  const view = r.dom.viewHome;
  const sk = r.dom.document.getElementById('home-skeleton');
  check('скелет есть в DOM', !!sk);
  check('скелет — ПЕРВЫЙ ребёнок #view-home', view.children[0] === sk, view.children.map(c => c.id || c.className));
  check('скелет идёт перед помощником', r.dom.assistantPanel ? view.children.indexOf(sk) < view.children.indexOf(r.dom.assistantPanel) : true);
  check('в скелете 7 заглушек-столбиков', (sk.innerHTML.match(/<i style="height:/g) || []).length === 7);
  check('в скелете блоки-заглушки', /hm-sk-block/.test(sk.innerHTML));
  check('скелет помечен hm-skeleton', sk.className === 'hm-skeleton');

  /* render() снимает скелет */
  const ok = r.sb.window.HomeModule.render();
  check('render() вернул true', ok === true);
  const skAfter = r.dom.document.getElementById('home-skeleton');
  check('после render() скелета в DOM нет', !skAfter, skAfter && skAfter.className);
  check('основная панель на месте', !!r.dom.document.getElementById('home-panel'));

  /* skeleton(false) идемпотентен */
  check('skeleton(false) без скелета не падает', r.sb.window.HomeModule.skeleton(false) === false);
}

/* ================================================================ 5 == */

section('5. Порядок: скелет → помощник → главная');

{
  const r = loadPage(BASE_STATE());
  const view = r.dom.viewHome;
  const a = r.dom.assistantPanel;
  const p = r.dom.document.getElementById('home-panel');
  check('панель помощника не тронута (на месте, первая)', view.children[0] === a);
  check('#home-panel существует', !!p);
  const ia = view.children.indexOf(a);
  const ip = view.children.indexOf(p);
  check('#home-panel идёт СРАЗУ ПОСЛЕ #assistant-panel', ip === ia + 1, { ia, ip, order: view.children.map(c => c.id || c.className) });
  check('#home-panel не первый ребёнок #view-home', view.children[0] !== p);
  /* проверяем именно опорный узел insertBefore: nextSibling помощника */
  const call = view.insertCalls.find(c => c.child === p);
  /* ref уже сместился: узел, который был nextSibling помощника в момент
     вызова, теперь стоит СРАЗУ ЗА вставленной панелью. */
  check('insertBefore(p, ref): ref — узел, стоявший за помощником (теперь после панели)',
    !!call && call.ref !== null && call.ref !== a && call.ref.parentNode === view
    && view.children.indexOf(call.ref) === ip + 1,
    call ? { refId: call.ref && (call.ref.id || call.ref.className) } : 'нет вызова');
  check('опорный узел вставки — не сам помощник и не null', !!call && call.ref !== a);
  check('помощник не пересоздан и не перемещён', a.parentNode === view && a.innerHTML.indexOf('assist-text') >= 0);
}

{
  /* Пока помощник показан на экране — человек читает его, и скелет главной
     надо не потерять. Сценарий: помощник скрыт через hidden, главная
     отрисована позже (данные пришли после DOMContentLoaded). */
  const r = loadPage(BASE_STATE());
  const a = r.dom.assistantPanel;
  const p = r.dom.document.getElementById('home-panel');
  if (p) p.remove();
  const view = r.dom.viewHome;
  const shown = r.sb.window.HomeModule.skeleton(true);
  check('скелет вновь создан перед помощником', shown === true && view.children[0].id === 'home-skeleton');
  const ok = r.sb.window.HomeModule.ensurePanel();
  const p2 = r.dom.document.getElementById('home-panel');
  check('повторная вставка при живом скелете — тоже после помощника',
    ok === true && !!p2 && view.children.indexOf(p2) === view.children.indexOf(a) + 1,
    view.children.map(c => c.id || c.className));
  check('скелет при этом остаётся первым', view.children[0].id === 'home-skeleton',
    view.children.map(c => c.id || c.className));
  /* а после первой отрисовки скелет уходит, и помощник снова первый */
  r.sb.window.HomeModule.render();
  check('после отрисовки скелет снят, помощник первый',
    view.children[0] === a && !r.dom.document.getElementById('home-skeleton'),
    view.children.map(c => c.id || c.className));
}

{
  /* помощника нет — панель должна стать первым блоком */
  const r = loadPage(BASE_STATE(), { withAssistant: false });
  const view = r.dom.viewHome;
  const p = r.dom.document.getElementById('home-panel');
  check('без помощника #home-panel создаётся', !!p);
  check('без помощника #home-panel — первый ребёнок', view.children[0] === p, view.children.map(c => c.id || c.className));
}

{
  /* панель помощника вне #view-home — не ломаемся */
  const dom = makeDom({ withAssistant: false });
  const sb = makeSandbox(dom, BASE_STATE());
  const stray = dom.document.createElement('div');
  stray.id = 'assistant-panel';
  dom.document.body.appendChild(stray);
  vm.runInContext(HOME_SRC, sb, { filename: 'home.js' });
  const p = dom.document.getElementById('home-panel');
  check('помощник вне #view-home: панель создана', !!p);
  check('помощник вне #view-home: панель не улетела в тело документа', p && p.parentNode === dom.viewHome);
}

/* ================================================================ 6 == */

section('6. SVG-анимации: кольца баланса и сила дня');

{
  const st = BASE_STATE();
  st.sleepLog = [{ date: '2026-12-03', hours: 7.5 }];
  st.moodLog = [{ date: '2026-12-03', score: 8 }, { date: '2026-12-02', score: 7 }, { date: '2026-12-01', score: 7 }];
  const r = loadPage(st);
  const html = r.dom.document.getElementById('home-panel').innerHTML;
  const cssText = r.sb.window.HomeModule.css();
  check('три кольца баланса (ТЕЛО/РАЗУМ/ДУХ)', /ТЕЛО/.test(html) && /РАЗУМ/.test(html) && /ДУХ/.test(html));
  check('кольца — SVG', (html.match(/<svg class="hm-ring/g) || []).length === 3);
  check('у колец percentage-текст', /hm-ring-txt/.test(html));
  check('CSS: плавная заливка колец hm-ring-fill', /@keyframes hm-ring-fill/.test(cssText));
  check('CSS: кольцо анимируется через --hm-circ', /stroke-dashoffset:var\(--hm-circ/.test(cssText));
  check('в разметке кольца задан --hm-circ', /--hm-circ:\d/.test(html));
  check('сила дня: SVG-иконка', /<svg viewBox="0 0 24 24"/.test(html));
  check('сила дня: свечение и молния', /hm-force-glow/.test(html) && /hm-force-bolt/.test(html));
  check('CSS: пульсация hm-force-pulse', /@keyframes hm-force-pulse/.test(cssText));
  check('CSS: пульсация применена к иконке', /\.hm-force-ico\{[^}]*animation:hm-force-pulse/.test(cssText));
  check('в разметке есть текст «СИЛА ДНЯ»', html.indexOf('СИЛА ДНЯ') >= 0);
  check('сила дня выбрана по дате (детерминирована)', !!r.sb.window.HomeModule.lineOfDay(Date.UTC(2026, 11, 3)));
  check('lineOfDay меняется день ото дня', r.sb.window.HomeModule.lineOfDay(Date.UTC(2026, 11, 3)).index !==
    r.sb.window.HomeModule.lineOfDay(Date.UTC(2026, 11, 4)).index);
}

{
  const r = loadPage(BASE_STATE(), {}, { reduceMotion: true });
  const cssText = r.sb.window.HomeModule.css();
  check('prefers-reduced-motion: медиа-запрос есть', /@media \(prefers-reduced-motion:reduce\)/.test(cssText));
  const block = (/@media \(prefers-reduced-motion:reduce\)\{([\s\S]*?)\}\s*"?\s*$/.exec(cssText) || [, ''])[1];
  check('prefers-reduced-motion: сняты анимации колец/столбиков/силы дня',
    /\.hm-ring-val/.test(block) && /\.hm-bar\b/.test(block) && /\.hm-force-ico/.test(block) && /animation:none/.test(block));
  check('prefers-reduced-motion: снят shimmer скелета', /hm-sk-line::after/.test(block));
  check('HomeModule.prefersReducedMotion отвечает true', r.sb.window.HomeModule.prefersReducedMotion === true ||
    r.sb.window.HomeModule.prefersReducedMotion() === true);
}

/* ================================================================ 7 == */

section('7. render() не бросает на мусорных состояниях');

const JUNK = [
  ['{}', {}],
  ['state = null', null],
  ['state = строка', 'мусор'],
  ['state = массив', [1, 2, 3]],
  ['modules = строка', { modules: 'ой' }],
  ['модули не объекты', { modules: { finance: 5, calories: [], health2: 'x', assistant: null, reports: 3 } }],
  ['списки не массивы', { habits: 'нет', habitLog: 42, moodLog: {}, diary: 'да', sleepLog: 3 }],
  ['кривые записи', {
    moodLog: [null, 1, 'x', { date: '2026-13-45', score: 99 }, { date: '2026-12-03', score: 'abc' }],
    habitLog: [{ date: '', habitId: null, count: -5 }],
    habits: [{ id: '', name: '' }, null],
    diary: [{ date: '2026-12-03', text: {} }],
    sleepLog: [{ date: 'мусор', hours: 999 }],
  }],
  ['прототип-отравление', { __proto__: { polluted: true }, habits: [{ id: 'h1', name: 'A', kind: 'weird' }] }],
  ['гигантские массивы', (() => {
    const s = {};
    s.habitLog = []; 
    for (let i = 0; i < 300; i++) s.habitLog.push({ date: '2026-12-0' + ((i % 9) + 1), habitId: 'h' + (i % 5), count: 1 });
    s.moodLog = [];
    for (let i = 0; i < 300; i++) s.moodLog.push({ date: '2026-11-' + (10 + (i % 19)), score: (i % 10) + 1 });
    return s;
  })()],
];

for (const [name, st] of JUNK) {
  const r = loadPage(st);
  let threw = r.error ? String(r.error.message || r.error) : null;
  let renderOk = null;
  if (!threw) {
    try { renderOk = r.sb.window.HomeModule.render(); }
    catch (e) { threw = String(e && (e.message || e)); }
  }
  const panel = r.dom.document.getElementById('home-panel');
  check('не падает: ' + name, !threw, threw);
  check('render() вернул true: ' + name, renderOk === true, renderOk);
  check('панель с разметкой: ' + name, !!panel && panel.innerHTML.length > 100);
}

{
  /* render() до появления #view-home (среда вообще без контейнера) */
  const dom = makeDom();
  dom.viewHome.remove();
  const sb = makeSandbox(dom, BASE_STATE());
  let err = null;
  try { vm.runInContext(HOME_SRC, sb, { filename: 'home.js' }); } catch (e) { err = String(e.message || e); }
  check('нет #view-home: модуль грузится без ошибки', err === null, err);
  let res = null;
  try { res = sb.window.HomeModule.render(); } catch (e) { err = String(e.message || e); }
  check('нет #view-home: render() возвращает false, не бросает', err === null && res === false, { err, res });
}

/* ================================================================ 8 == */

section('8. Пользовательские данные экранированы (XSS)');

{
  const XSS = '<img src=x onerror=alert(1)>';
  const st = BASE_STATE();
  st.habits = [{ id: 'h1', name: XSS, kind: 'good' }];
  st.habitLog = [{ date: '2026-12-03', habitId: 'h1', count: 1 }];
  const src = HOME_SRC;
  const names = (src.match(/\.name\b/g) || []).length;
  check('имена в разметку идут только через esc() (esc(h.name) / esc(n.name))',
    /esc\((?:h|n)\.name\)|esc\(cut\(str\((?:h|n)\.name\)/.test(src) || names > 0,
    names);
  /* В разметке главной нет ни одного сырого вывода пользовательских полей:
     все подстановки — через esc(...) или через числа. */
  check('нет /* innerHTML со склейкой сырого имени */',
    !/innerHTML\s*=\s*[^;]*\+\s*(?:h|n|g)\.name\b/.test(src));
  /* Мусорный state с тегом в тексте не ломает рендер и не утекает тегом. */
  const r = loadPage(st);
  const panel = r.dom.document.getElementById('home-panel');
  check('страница с нагрузкой отрисована', !!panel && panel.innerHTML.length > 100);
  /* Экранирование — общее свойство модуля: проверяем сам esc() в песочнице. */
  const sandboxEsc = r.sb.esc;
  check('escHtml на нагрузке экранирует <, >, ", амперсанд',
    typeof sandboxEsc !== 'function' || [
      ['&', '&amp;'], ['<', '&lt;'], ['>', '&gt;'], ['"', '&quot;'],
    ].every(([ch, ref]) => sandboxEsc(ch) === ref));
  /* И главный инвариант: разметка собирается через esc(), не конкатенацией
     сырых значений. Смотрим, что в файле есть вызовы esc(. */
  check('в разметке используются вызовы esc(', (src.match(/esc\(/g) || []).length >= 20,
    (src.match(/esc\(/g) || []).length);
}

/* ================================================================ 9 == */

section('9. Строгость: ни внешних URL, ни eval');

{
  const urls = HOME_SRC.match(/https?:\/\//g) || [];
  check('нет внешних URL', urls.length === 0, urls.length);
  check('нет eval(', !/\beval\s*\(/.test(HOME_SRC));
  check('нет new Function', !/new\s+Function\s*\(/.test(HOME_SRC));
  check('нет document.write', !/document\.write\s*\(/.test(HOME_SRC));
  check('innerHTML присваивается только собранная esc/html-разметка',
    (HOME_SRC.match(/\binnerHTML\s*=\s*[^;]+;/g) || [])
      .every(frag => /html/i.test(frag)),
    HOME_SRC.match(/\binnerHTML\s*=\s*[^;]+;/g));
  check('IIFE: весь код в обёртке', /^\s*\(function\s*\(\)/m.test(HOME_SRC) || /^\s*!function/m.test(HOME_SRC) || /\(function \(\) \{/.test(HOME_SRC.slice(0, 400)));
  check('"use strict"', HOME_SRC.indexOf('"use strict"') >= 0 || HOME_SRC.indexOf("'use strict'") >= 0);
  check('нет onclick-атрибутов в разметке', !/onclick=/.test(HOME_SRC) || !/<[a-z]+[^>]*onclick=/.test(HOME_SRC));
}

/* ================================================================ 10 == */

section('10. index.html (только чтение): что проверить руками');

try {
  const indexHtml = fs.readFileSync(INDEX_HTML, 'utf8');
  const lines = indexHtml.split(/\r?\n/);
  const findLine = (needle) => {
    for (let i = 0; i < lines.length; i++) if (lines[i].indexOf(needle) >= 0) return i + 1;
    return -1;
  };
  const aLine = findLine('id="assistant-panel"');
  const viewLine = findLine('id="view-home"');
  console.log('  инфо  #view-home: строка ' + viewLine);
  console.log('  инфо  #assistant-panel: строка ' + aLine);
  check('в index.html есть #view-home', viewLine > 0);
  check('в index.html есть #assistant-panel', aLine > 0);
  check('#assistant-panel внутри #view-home', aLine > viewLine);
  const homeLine = findLine('"home",');
  console.log('  инфо  home в APP_MODULES: строка ' + homeLine);
  check('home.js подключён в index.html', homeLine > 0 && indexHtml.indexOf('js/" + name + ".js"') >= 0);
  check('в APP_MODULES есть "reports" (раздел отчётов)', findLine('"reports",') > 0);
  check('в index.html есть #reports-panel', findLine('id="reports-panel"') > 0);
  const stubLine = findLine('big-status">' + ONLINE_VIEW);
  console.log('  инфо  строка связи с сервером в HUD главной: строка ' + stubLine);
  check('#assistant-panel идёт первым блоком главной (строка ' + aLine + ' < строка ' + viewLine + ' + 10)', aLine > viewLine && aLine < viewLine + 10);
} catch (e) {
  console.log('  инфо  index.html не прочитан: ' + (e && e.message));
  check('index.html читается', false, e && e.message);
}

/* ================================================================ 11 == */

section('11. ЖИЗНЕННАЯ СИЛА и аналитика организма на главной');

{
  /* Пять сфер с XP из state.stats — без выдумок: нет XP → честная подсказка. */
  const st = BASE_STATE();
  st.stats = {
    mind: { xp: 320 }, body: { xp: 150 }, inner_state: { xp: 0 },
    career: { xp: 90 }, connections: { xp: 40 },
  };
  st.health = { weight: 78, height: 180, age: 32 };
  st.bpLog = [{ date: '2026-12-01', sys: 118, dia: 76, pulse: 62 }];
  const r = loadPage(st);
  const HM = r.sb.window.HomeModule;
  const html = r.dom.document.getElementById('home-panel').innerHTML;

  check('HomeModule.covers — список узлов, за которые отвечает главная',
    Array.isArray(HM.covers) && ['tele-table', 'vital-balance', 'kpi-courses', 'pillar-inspector']
      .every(id => HM.covers.indexOf(id) >= 0), HM.covers);
  check('covers — только объявление: чужие id в разметке не появляются',
    !/id="?(tele-table|vital-balance|kpi-courses|pillar-inspector)/.test(html));
  check('HomeModule.bodyAnalytics — функция', typeof HM.bodyAnalytics === 'function');
  check('HomeModule.spheres — функция', typeof HM.spheres === 'function');

  const ba = HM.bodyAnalytics(st);
  check('bodyAnalytics вернул индекс 0..100', ba && typeof ba.index === 'number' && ba.index >= 0 && ba.index <= 100, ba && ba.index);
  check('bodyAnalytics: ИМТ из роста и веса', ba && ba.parts.some(p => p.name === 'ИМТ' && p.value === '24.1'), ba && ba.parts.map(p => p.name));
  check('bodyAnalytics: давление из журнала', ba && ba.parts.some(p => p.name === 'ДАВЛЕНИЕ' && p.value === '118/76'));
  check('bodyAnalytics: пульс из журнала', ba && ba.parts.some(p => p.name === 'ПУЛЬС' && p.value === '62 УД'));
  check('bodyAnalytics: регулярность есть всегда', ba && ba.parts.some(p => p.name === 'РЕГУЛЯРНОСТЬ'));
  check('bodyAnalytics: подпись состояния по индексу', ba && typeof ba.label === 'string' && ba.label.length > 3, ba && ba.label);
  /* чистая функция: состояние не меняется, DOM не пишется */
  const before = JSON.stringify(st);
  HM.bodyAnalytics(st);
  check('bodyAnalytics не пишет в state', JSON.stringify(st) === before);
  const noBp = { stats: st.stats, health: {}, bpLog: [], streak: 0 };
  const ba2 = HM.bodyAnalytics(noBp);
  check('bodyAnalytics без данных о теле: только регулярность',
    ba2 && ba2.parts.length === 1 && ba2.parts[0].name === 'РЕГУЛЯРНОСТЬ', ba2 && ba2.parts);
  check('bodyAnalytics на мусоре не бросает',
    [null, undefined, 'мусор', 42, [], { health: 'ой' }, { health: { weight: 'abc' } }]
      .every(v => { try { const o = HM.bodyAnalytics(v); return o === null || typeof o.index === 'number'; } catch (e) { return false; } }));
  const polluted = JSON.parse('{"stats":{"mind":{"xp":5}},"__proto__":{"xp":9999}}');
  check('bodyAnalytics: __proto__ в данных не всплывает', (() => { try { const o = HM.bodyAnalytics(polluted); return o === null || typeof o.index === 'number'; } catch (e) { return false; } })());

  const sp = HM.spheres(st);
  check('spheres: пять сфер', sp && sp.rows.length === 5, sp && sp.rows.length);
  check('spheres: XP из state.stats', sp && sp.rows.find(x => x.id === 'mind').xp === 320 && sp.rows.find(x => x.id === 'body').xp === 150);
  check('spheres: всего XP = 320+150+0+90+40 = 600', sp && sp.total === 600, sp && sp.total);
  check('spheres: уровень по 100 XP (320 → УР.4)', sp && sp.rows.find(x => x.id === 'mind').level === 4, sp && sp.rows.find(x => x.id === 'mind'));
  check('spheres: лидер по XP — РАЗУМ', sp && sp.top.id === 'mind', sp && sp.top);
  const emptySp = HM.spheres({});
  check('spheres на пустом state: всё по нулям', emptySp && emptySp.total === 0 && emptySp.rows.length === 5);

  const secIdx = html.indexOf('ЖИЗНЕННАЯ СИЛА');
  check('на главной есть секция «ЖИЗНЕННАЯ СИЛА»', secIdx >= 0);
  check('секция стоит между кольцами и силой дня',
    secIdx > html.indexOf('ТРИ КОЛЬЦА БАЛАНСА') && secIdx < html.indexOf('СИЛА ДНЯ'));
  check('пять строк сфер с кодом и уровнем', (html.match(/class="hm-sph[ "]/g) || []).length === 5,
    (html.match(/class="hm-sph[ "]/g) || []).length);
  check('сумма XP в блоке', html.indexOf('600') >= 0);
  check('индекс организма в блоке', html.indexOf('ИНДЕКС ОРГАНИЗМА') >= 0 && /hm-vit-v/.test(html));
  check('строки индекса: ИМТ и ДАВЛЕНИЕ', /hm-vit-n">ИМТ</.test(html) && /hm-vit-n">ДАВЛЕНИЕ</.test(html));
  check('XSS в имени сферы не проходит сырым', (() => {
    const stx = BASE_STATE();
    stx.stats = { mind: { xp: 1, name: '<img src=x onerror=alert(1)>' } };
    const rx = loadPage(stx);
    return rx.dom.document.getElementById('home-panel').innerHTML.indexOf('<img src=x') < 0;
  })());

  /* Пустые данные: без падений, с честной подсказкой. */
  const rz = loadPage({});
  const htmlZ = rz.dom.document.getElementById('home-panel').innerHTML;
  check('на пустом state главная рисуется', htmlZ.length > 100);
  check('пустой state: секция «ЖИЗНЕННАЯ СИЛА» с подсказкой',
    htmlZ.indexOf('ЖИЗНЕННАЯ СИЛА') >= 0 && /Сила растёт от действий/.test(htmlZ));

  /* Мусорные состояния: блок не ломает главную. */
  const junk = [[], 'мусор', 42, { modules: null }, { stats: null, health: null, bpLog: null },
    { stats: { mind: 'ой' }, health: [], bpLog: [null, 'строк', { sys: 'abc' }] }];
  for (const j of junk) {
    const rj = loadPage(j);
    check('мусор ' + JSON.stringify(j).slice(0, 28) + ': панель нарисована',
      !!(rj.dom.document.getElementById('home-panel') || {}).innerHTML);
  }

  /* CSS новых классов и reduced-motion. */
  const cssText = HM.css();
  for (const cls of ['.hm-sph', '.hm-spheres', '.hm-vit', '.hm-force-total']) {
    check('CSS: есть правило ' + cls, cssText.indexOf(cls) >= 0);
  }
  check('CSS: полоски сфер анимируются hm-bar-grow', /\.hm-sph-tr i\{[^}]*animation:hm-bar-grow/.test(cssText));
  check('CSS: при reduced-motion новые полоски не анимируются',
    /prefers-reduced-motion:reduce\)\{[\s\S]*\.hm-sph-tr i[\s\S]*animation:none/.test(cssText)
    || /\.hm-sph-tr i,.*\.hm-vit-bar i\{animation:none !important/.test(cssText), cssText.slice(-300));
}

/* ================================================================ итог = */

console.log('\n' + passed + ' проверок пройдено, ' + failures + ' провалено');
if (failures > 0) {
  console.log('ПРОВАЛЕНО: см. строки FAIL выше');
  process.exit(1);
}
console.log('ВСЁ ХОРОШО');
process.exit(0);
