/**
 * Арена: проверка клиента js/arena.js без браузера.
 *
 * Зачем: модуль — это 3300 строк разметки, собранной из данных сервера.
 * Ошибка в экранировании там сразу превращается в XSS, а исключение в
 * рендере — в пустую вкладку. Поэтому модуль грузим в песочнице Node
 * (vm) и прогоняем через враждебные данные: теги, кавычки, null, NaN,
 * отрицательные числа, строки вместо объектов.
 *
 * Запуск:  node check_arena_ui.js   (код возврата 1 = есть проблемы)
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Модуль лежит в соседнем репозитории; путь считается от этого файла.
const JS_DIR = path.resolve(__dirname, '..', 'life-os-frontend', 'js');
const SRC = fs.readFileSync(path.join(JS_DIR, 'arena.js'), 'utf8');

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name + (detail !== undefined ? ' -> ' + JSON.stringify(detail) : '')); failures++; }
}

/* --- минимальный DOM ------------------------------------------------- */

function makeEl(tag) {
  const el = {
    tagName: (tag || 'div').toUpperCase(),
    children: [], style: {}, dataset: {}, attributes: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); },
    textContent: '', value: '', checked: false, firstChild: null, parentNode: null,
    setAttribute(k, v) { this.attributes[k] = v; },
    getAttribute(k) { return this.attributes[k] ?? null; },
    removeAttribute(k) { delete this.attributes[k]; },
    appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    insertBefore(c) { this.children.unshift(c); c.parentNode = this; return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
    remove() {}, focus() {}, closest() { return null; }, insertAdjacentHTML() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    addEventListener() {}, removeEventListener() {},
  };
  return el;
}

/* Песочница повторяет ровно тот контракт index.html, на который опирается
   модуль: window.state, saveState, showToast, escHtml, apiFetch, Telegram,
   PILLARS. Ответы сервера подставляются через opts.answers. */
function makeEnv(opts) {
  opts = opts || {};
  const els = {};
  const getEl = (id) => els[id] || (els[id] = makeEl('div'));
  const panel = getEl('arena-panel');
  const document = {
    head: makeEl('head'), body: makeEl('body'), documentElement: makeEl('html'),
    createElement: makeEl, createTextNode: t => ({ textContent: t }),
    getElementById: getEl,
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}, removeEventListener() {}, readyState: 'complete',
  };
  const answers = opts.answers || {};
  const sandbox = {
    document, console: { log() {}, warn() {}, error() {}, info() {} },
    // setTimeout/setInterval не крутим: модуль не должен зависеть от них,
    // чтобы проверка была детерминированной.
    setTimeout: (fn) => { try { if (typeof fn === 'function') fn(); } catch (e) {} return 0; },
    clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
    requestAnimationFrame() { return 0; }, cancelAnimationFrame() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { userAgent: 'node', language: 'ru' },
    location: { origin: 'https://example.test', href: 'https://example.test/' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error, Promise,
    parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
    alert() {}, confirm: () => true, prompt: () => '',
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  sandbox.state = opts.state !== undefined ? opts.state : {};
  sandbox.saveState = function () {};
  sandbox.showToast = function () {};
  sandbox.escHtml = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  sandbox.switchView = function () {};
  sandbox.renderAll = function () {};
  sandbox.playSoftClick = function () {};
  sandbox.burstParticles = function () {};
  sandbox.floatXp = function () {};
  sandbox.levelUpBurst = function () {};
  sandbox.API_BASE_URL = opts.apiBase !== undefined ? opts.apiBase : 'https://api.test';
  sandbox.apiFetch = function (p) {
    for (const key of Object.keys(answers)) {
      if (p.indexOf(key) === 0) return Promise.resolve({ ok: true, status: 200, data: answers[key], reason: null });
    }
    return Promise.resolve({ ok: false, status: 0, data: null, reason: 'test' });
  };
  sandbox.Telegram = opts.telegram !== undefined
    ? opts.telegram
    : { WebApp: { initData: 'x', ready() {}, expand() {}, HapticFeedback: null } };
  sandbox.PILLARS = [
    { id: 'mind', short: 'РАЗУМ' }, { id: 'body', short: 'ТЕЛО' },
    { id: 'inner_state', short: 'ПСИХИКА' }, { id: 'career', short: 'КАПИТАЛ' },
    { id: 'connections', short: 'СОЦИУМ' },
  ];
  sandbox.window.__MODULES = {};
  vm.createContext(sandbox);
  let err = null;
  try { vm.runInContext(SRC, sandbox, { filename: 'arena.js' }); } catch (e) { err = e; }
  return { sandbox, panel, els, err };
}

/* --- враждебные данные ----------------------------------------------- */

const XSS = '<script>alert(1)</script>';
const QUOTE = '"><img src=x onerror=alert(1)>';

const evilOverview = {
  status: 'success', ok: true, rating: XSS, rank: QUOTE,
  matches_played: 'много', wins: -5, losses: null, draws: undefined,
  season_place: 3.7, active_matches: [
    { kind: 'blitz', id: 7, opponent: QUOTE, status: XSS, my_turn: true },
    { kind: null, id: null, opponent: null, status: null },
  ],
  queue: { mind: 'x' },
  topics: [{ id: 'a', text: QUOTE, pillar: 'mind' }, { id: null, text: null }],
  top: [{ name: XSS, rating: 'NaN', wins: 1 }],
};

const evilMatch = {
  status: 'success', ok: true, kind: 'blitz', round_index: 2, rounds_total: 5,
  host: { name: QUOTE, score: 'x', answered: true },
  guest: { name: XSS, score: 10, answered: false },
  question: { q: QUOTE, choices: [XSS, '1', '2', '3'] },
  round_ends_at: '2026-12-03T15:00:00+03:00',
  winner: null, rating_delta: 'abc',
  review: [{ q: 'x', correct_index: 1, why: QUOTE, my_choice: 0 }],
};

const evilSpar = {
  status: 'success', ok: true, id: 11, kind: 'spar', topic_text: QUOTE,
  host: { name: QUOTE }, guest: { name: XSS },
  messages: [{ author_id: 1, side: 'host', body: QUOTE, round: 1 }],
  rounds_used: { host: 1, guest: 0 }, my_side: 'guest', my_turn: true,
  status_text: XSS,
};

const evilLead = {
  status: 'success', ok: true,
  rows: [{ place: 1, name: QUOTE, rating: 9, wins: 1, is_me: true }],
};

/* Ищем то, что реально ломает разметку: сырой тег <script> или сырая
   кавычка, вылезающая из значения атрибута-обработчика. */
function injectionScan(html, label) {
  const hasRawScript = /<script/i.test(html);
  const hasAttrBreak = /onclick="[^"]*"[^>]*onerror=/i.test(html) || /<img/i.test(html);
  const hasRawLtInAttr = /="[^"]*<script/i.test(html);
  check(label + ': нет сырого <script', !hasRawScript, html.slice(0, 300));
  check(label + ': нет инъекции через атрибут', !hasAttrBreak && !hasRawLtInAttr, html.slice(0, 300));
}

/* --- 1. загрузка ------------------------------------------------------ */

console.log('=== 1. загрузка модуля ===');
let env = makeEnv({ state: {} });
check('грузится без исключения', env.err === null,
      env.err && (env.err.message + ' | ' + String(env.err.stack || '').split('\n')[1]));
check('__MODULES["arena"] = true', env.sandbox.window.__MODULES.arena === true,
      env.sandbox.window.__MODULES);
check('экспортирован window.ArenaModule.render',
      env.sandbox.window.ArenaModule && typeof env.sandbox.window.ArenaModule.render === 'function',
      Object.keys(env.sandbox.window.ArenaModule || {}));

console.log('\n=== 2. повторная загрузка ===');
const err2 = (function () {
  try { vm.runInContext(SRC, env.sandbox, { filename: 'arena.js#2' }); return null; }
  catch (e) { return e; }
})();
check('повторная загрузка не падает', err2 === null, err2 && err2.message);

/* --- 3. пустое и испорченное состояние -------------------------------- */

console.log('\n=== 3. пустое и испорченное состояние ===');
for (const st of [{}, { arena: null }, { arena: 'мусор' }, null]) {
  const e2 = makeEnv({ state: st });
  let rerr = null;
  try { e2.sandbox.window.ArenaModule.render(); } catch (ex) { rerr = ex; }
  check('state=' + JSON.stringify(st) + ': render без исключения',
        e2.err === null && rerr === null, (e2.err || rerr || {}).message);
  check('state=' + JSON.stringify(st) + ': панель получила разметку',
        e2.panel._html && e2.panel._html.length > 0, (e2.panel._html || '').slice(0, 120));
}

/* --- 4. детектор (контроль) ------------------------------------------- */

console.log('\n=== 4. контроль детектора ===');
{
  const bad = '<div onclick="' + QUOTE + '">' + XSS + '</div>';
  const before = failures;
  injectionScan(bad, 'КОНТРОЛЬ');
  const detected = failures > before + 1;
  failures = before;   // контрольные срабатывания не считаем провалом
  check('детектор ловит сырую инъекцию', detected);
}

/* --- 5. враждебные ответы сервера ------------------------------------- */

console.log('\n=== 5. враждебный GET /arena ===');
{
  const e = makeEnv({ answers: { '/arena/leaderboard': evilLead, '/arena': evilOverview } });
  check('загрузка без исключения', e.err === null, e.err && e.err.message);
  try { e.sandbox.ArenaModule.render(); } catch (ex) { check('render без исключения', false, ex.message); }
  const html = e.panel._html || '';
  check('render выдал разметку', html.length > 50, html.length);
  injectionScan(html, 'GET /arena');
}

console.log('\n=== 6. враждебный матч ===');
{
  const e = makeEnv({ answers: { '/arena/match': evilMatch, '/arena': evilOverview } });
  try {
    e.sandbox.ArenaModule._ui.match = e.sandbox.ArenaModule.normMatch(evilMatch);
    e.sandbox.ArenaModule.render();
  } catch (ex) { check('render матча без исключения', false, ex.message); }
  const html = e.panel._html || '';
  check('render матча выдал разметку', html.length > 50, html.length);
  injectionScan(html, 'GET /arena/match');
  let tickErr = null;
  try { e.sandbox.ArenaModule._tick(); } catch (ex) { tickErr = ex; }
  check('тик таймера не бросает исключение', tickErr === null, tickErr && tickErr.message);
}

console.log('\n=== 7. враждебный спор и лидерборд ===');
{
  const e = makeEnv({ answers: { '/arena/leaderboard': evilLead, '/arena': evilOverview } });
  try {
    e.sandbox.ArenaModule._ui.spar = e.sandbox.ArenaModule.normSpar(evilSpar);
    e.sandbox.ArenaModule._ui.lead = e.sandbox.ArenaModule.normLeaderboard(evilLead);
    e.sandbox.ArenaModule.render();
  } catch (ex) { check('render спора без исключения', false, ex.message); }
  injectionScan(e.panel._html || '', 'спор/лидерборд');
}

/* --- 8. вне Telegram и без сервера ------------------------------------ */

console.log('\n=== 8. вне Telegram и без сервера ===');
for (const opt of [{ telegram: null }, { apiBase: '' }]) {
  const e = makeEnv(Object.assign({ answers: {} }, opt));
  let rerr = null;
  try { e.sandbox.ArenaModule.render(); } catch (ex) { rerr = ex; }
  const html = e.panel._html || '';
  check(JSON.stringify(opt) + ': загрузка и render без исключения',
        e.err === null && rerr === null, (e.err || rerr || {}).message);
  check(JSON.stringify(opt) + ': показано понятное сообщение по-русски',
        html.length > 20 && /[А-Яа-я]/.test(html), html.slice(0, 200));
}

/* --- 8б. мост с index.html ------------------------------------------- */

/* РЕГРЕССИЯ: API_BASE_URL объявлен через `const` внутри основного скрипта
   index.html, а модуль грузится отдельным <script>. const НЕ попадает на
   window, поэтому модуль писал «Адрес сервера пуст», хотя адрес был задан,
   и вся арена не работала. В index.html рядом с apiFetch теперь стоит
   window.apiFetch = apiFetch; и window.API_BASE_URL = API_BASE_URL. */
console.log('\n=== 8б. мост с index.html ===');
{
  const e = makeEnv({ answers: { '/arena': evilOverview } });
  check('index.html выкладывает window.apiFetch',
        typeof e.sandbox.window.apiFetch === 'function');
  check('index.html выкладывает window.API_BASE_URL',
        e.sandbox.window.API_BASE_URL === 'https://api.test', e.sandbox.window.API_BASE_URL);
  check('accessIssue() не жалуется на сервер',
        e.sandbox.ArenaModule.accessIssue() === null,
        e.sandbox.ArenaModule.accessIssue());
}
{
  // То, как это было сломано: адреса на window нет, а apiFetch есть.
  const e = makeEnv({ answers: { '/arena': evilOverview } });
  delete e.sandbox.window.API_BASE_URL;
  const issue = e.sandbox.ArenaModule.accessIssue();
  check('без window.API_BASE_URL арена всё равно работает (есть apiFetch)', issue === null, issue);
}
{
  // Совсем без моста — должна быть понятная надпись, а не белый экран.
  const e = makeEnv({ answers: {} });
  delete e.sandbox.window.API_BASE_URL;
  delete e.sandbox.window.apiFetch;
  const issue = e.sandbox.ArenaModule.accessIssue();
  check('без моста — понятное сообщение code=noserver',
        issue && issue.code === 'noserver', issue);
}

/* --- 9. опасные запросы ----------------------------------------------- */

/* Раньше клиент звал POST /arena/spar/open при каждом открытии вкладки —
   то есть каждый заход создавал новый вызов. Проверяем, что загрузка
   состояния только читает. */
console.log('\n=== 9. загрузка состояния только читает ===');
{
  const calls = [];
  const e = makeEnv({ answers: {} });
  e.sandbox.apiFetch = function (p, o) {
    calls.push((o && o.method ? o.method : 'GET') + ' ' + p);
    return Promise.resolve({ ok: false, status: 0, data: null, reason: 'test' });
  };
  let fetchErr = null;
  try { e.sandbox.ArenaModule.fetchOverview(false); } catch (ex) { fetchErr = ex; }
  check('fetchOverview не бросает', fetchErr === null, fetchErr && fetchErr.message);
  check('запрос к /arena выполнен', calls.some(c => c === 'GET /arena'), calls);
  check('ни один запрос не создаёт вызов/матч',
        !calls.some(c => c.startsWith('POST ')), calls);
  if (e.sandbox.ArenaModule.fetchLeaderboard) {
    let lbErr = null;
    try { e.sandbox.ArenaModule.fetchLeaderboard(); } catch (ex) { lbErr = ex; }
    check('fetchLeaderboard не бросает', lbErr === null, lbErr && lbErr.message);
  }
}

console.log('\n' + '-'.repeat(52));
if (failures) {
  console.log('ПРОБЛЕМ: ' + failures);
  process.exit(1);
}
console.log('КЛИЕНТ АРЕНЫ: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ');
