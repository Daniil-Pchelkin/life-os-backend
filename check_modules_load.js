/**
 * Загрузка модулей в песочнице: проверяем, что каждый файл реально
 * исполняется, регистрируется в window.__MODULES и не падает на пустом state.
 *
 * Синтаксическая проверка (node --check) этого не доказывает: модуль может
 * быть синтаксически корректным и падать при первом же обращении к state.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS_DIR = 'C:/Users/Daniil/Games/TelegramProject/life-os-frontend/js';
/* Модули с window.__MODULES и их порядок загрузки — как в APP_MODULES. */
const MODULES = ['theme', 'fin_ui', 'streak', 'goals', 'diary', 'mood', 'habits',
                 'course_deep_extra', 'course_plan_data',
                 'course_quiz_extra', 'course_quiz_8', 'coach2',
                 'consent', 'nav', 'hudbar', 'home', 'arena', 'course_icons',
                 'vocab_data', 'vocab_extra', 'vocab',
                 'health2', 'energy', 'explain_topics', 'explain', 'finance', 'calories',
                 'reports', 'onboarding'];
/* Файлы только с данными: регистрации не делают, но обязаны грузиться. */
const DATA_FILES = ['vocab_data', 'vocab_extra', 'course_plan_data',
                   'course_quiz_extra', 'course_quiz_8', 'explain_topics',
                   'course_deep_extra'];
/* Что именно обязан опубликовать каждый файл с данными. */
const DATA_GLOBALS = {
  vocab_data: ['VOCAB_BASE'],
  vocab_extra: ['VOCAB_EXTRA'],
  course_plan_data: ['COURSE_PLAN', 'COURSE_PLAN_API'],
  course_quiz_extra: ['COURSE_QUIZ'],
  course_quiz_8: ['COURSE_QUIZ'],
  explain_topics: ['EXPLAIN_TOPICS_EXTRA'],
  course_deep_extra: ['DEEP_TEXT_EXTRA', 'DEEP_EXTRA_MORE'],
};

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name + (detail !== undefined ? ' -> ' + JSON.stringify(detail) : '')); failures++; }
}

/** Минимальный DOM, достаточный для модулей. */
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
      textContent: '',
      value: '',
      checked: false,
      firstChild: null,
      parentNode: null,
      setAttribute(k, v) { this.attributes[k] = v; },
      getAttribute(k) { return this.attributes[k] ?? null; },
      removeAttribute(k) { delete this.attributes[k]; },
      appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
      insertBefore(c, ref) { this.children.unshift(c); c.parentNode = this; return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
      remove() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {},
      removeEventListener() {},
      focus() {},
      closest() { return null; },
      insertAdjacentHTML() {},
    };
    return el;
  }

  const head = makeEl('head');
  const body = makeEl('body');
  const dock = makeEl('nav');
  dock.className = 'bottom-dock';
  const sections = {};
  ['home', 'courses', 'arena', 'profile', 'health', 'coach', 'records',
   'vocab', 'finance', 'reports', 'energy'].forEach(v => {
    const s = makeEl('section');
    s.id = 'view-' + v;
    sections[v] = s;
    body.appendChild(s);
  });
  // панели модулей: каждый модуль ищет свой контейнер и рисует в него
  const panels = {};
  ['home', 'vocab', 'finance', 'calories', 'health2', 'reports', 'energy', 'streak', 'hudbar']
    .forEach(name => {
      const p = makeEl('div');
      p.id = name + '-panel';
      panels[name] = p;
      const owner = { home: 'home', vocab: 'vocab', finance: 'finance',
                      calories: 'health', health2: 'health', reports: 'reports',
                      energy: 'energy', streak: 'profile', hudbar: 'home' }[name];
      (sections[owner] || body).appendChild(p);
    });
  const settingsModal = makeEl('div');
  settingsModal.id = 'modal-settings';
  body.appendChild(settingsModal);
  body.appendChild(dock);
  // панель модуля «home»: js/home.js вставляет её в #view-home ПЕРВОЙ
  const homePanel = panels.home;

  const document = {
    head, body,
    documentElement: makeEl('html'),
    createElement: makeEl,
    createTextNode: (t) => ({ textContent: t }),
    getElementById(id) {
      if (id === 'modal-settings') return settingsModal;
      if (panels[id.replace(/-panel$/, '')]) return panels[id.replace(/-panel$/, '')];
      if (sections[id.replace('view-', '')]) return sections[id.replace('view-', '')];
      return null;
    },
    querySelector(sel) {
      if (sel === '.bottom-dock') return dock;
      if (sel.startsWith('#view-')) return sections[sel.slice(6)] || null;
      if (sel === '#modal-settings') return settingsModal;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    readyState: 'complete',
  };
  return { document, window: {}, head, body, dock, sections, panels };
}

/** Среда: state + минимальный API приложения. */
function makeSandbox(dom) {
  const state = {
    username: 'ТЕСТ',
    streak: 0,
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
    clearTimeout() {},
    setInterval() { return 0; },
    clearInterval() {},
    requestAnimationFrame(fn) { return 0; },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { userAgent: 'node', language: 'ru' },
    location: { origin: 'https://example.test', href: 'https://example.test/' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error,
    parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
    alert() {}, confirm: () => true, prompt: () => '',
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  // API приложения, на которое опираются модули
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
    { id: 'connections', short: 'СОЦИУМ', ru: 'Отношения' },
  ];
  sandbox.PILLAR_RU = { mind: 'Разум', body: 'Тело', inner_state: 'Психика',
                        career: 'Дело', connections: 'Отношения' };
  sandbox.COURSES = [];
  sandbox.ART_ICONS = {};

  vm.createContext(sandbox);
  return sandbox;
}

console.log('=== загрузка модулей на пустом состоянии ===');
const dom = makeDom();
const sandbox = makeSandbox(dom);
sandbox.window.__MODULES = {};

for (const name of MODULES) {
  const file = path.join(JS_DIR, name + '.js');
  const src = fs.readFileSync(file, 'utf8');
  let error = null;
  try {
    vm.runInContext(src, sandbox, { filename: name + '.js' });
  } catch (e) {
    error = e;
  }
  check(name + ': загрузился без исключения', error === null,
        error && (error.message + ' | ' + String(error.stack || '').split('\n')[1]));
  if (!error) {
    if (DATA_FILES.indexOf(name) >= 0) {
      const want = DATA_GLOBALS[name] || [];
      const missing = want.filter(k => !sandbox.window[k]);
      check(name + ': данные выставились (' + want.join(', ') + ')', want.length > 0 && !missing.length,
            missing.length ? missing : Object.keys(sandbox.window).slice(0, 40));
    } else {
      check(name + ': зарегистрировался в __MODULES', sandbox.window.__MODULES[name] === true,
            sandbox.window.__MODULES);
    }
  }
}

console.log('\n=== повторная загрузка (идемпотентность) ===');
for (const name of MODULES) {
  const src = fs.readFileSync(path.join(JS_DIR, name + '.js'), 'utf8');
  let err = null;
  try { vm.runInContext(src, sandbox, { filename: name + '.js#2' }); }
  catch (e) { err = e; }
  check(name + ': двойная загрузка не падает', err === null, err && err.message);
}

console.log('\n=== state после загрузки ===');
check('state не заменён на мусор', typeof sandbox.state === 'object' && sandbox.state !== null);
const CODE_MODULES = MODULES.filter(m => DATA_FILES.indexOf(m) < 0);
/* vocab_data и vocab_extra — только данные: флага в __MODULES у них нет,
   но грузиться без исключения они обязаны (это проверили выше). */
check('__MODULES содержит все ' + CODE_MODULES.length,
      CODE_MODULES.every(m => sandbox.window.__MODULES[m] === true),
      Object.keys(sandbox.window.__MODULES));

console.log('\n' + '-'.repeat(50));
if (failures) {
  console.log('ПРОБЛЕМ: ' + failures);
  process.exit(1);
}
console.log('ВСЕ МОДУЛИ ЗАГРУЖАЮТСЯ КОРРЕКТНО');
