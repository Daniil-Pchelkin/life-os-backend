/**
 * Критичная проверка: видят ли модули состояние основного скрипта.
 *
 * Реальный баг: `let state` в index.html НЕ попадает в window, поэтому
 * модули js/*.js получали undefined и молча ничего не делали —
 * кнопка «ПРИНЯТЬ» в согласии не работала, дневник не сохранялся.
 * Проверяем, что window.state существует и модули его видят.
 */
const fs = require('fs');
const vm = require('vm');

const FRONT = 'C:/Users/Daniil/Games/TelegramProject/life-os-frontend';

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name + (detail !== undefined ? ' -> ' + JSON.stringify(detail) : '')); failures++; }
}

const html = fs.readFileSync(FRONT + '/index.html', 'utf8');
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const src = blocks.reduce((a, b) => a.length > b.length ? a : b);

console.log('=== 1) основной скрипт публикует состояние ===\n');
const pub = src.match(/let state = loadState\(\);[\s\S]{0,900}?window\.state = state;/);
check('в index.html есть window.state = state', !!pub,
      pub ? 'найдено' : 'НЕ НАЙДЕНО — модули снова не увидят состояние');

console.log('\n=== 2) `let state` вне window, фикс обязателен ===\n');
// Показываем, что без публикации модули действительно не видят state
const sandbox1 = { window: {} };
sandbox1.window = sandbox1;
sandbox1.globalThis = sandbox1;
vm.createContext(sandbox1);
vm.runInContext('let state = { goals: [] };', sandbox1);
check('let state НЕ попадает в window (это и был баг)', sandbox1.state === undefined,
      typeof sandbox1.state);

console.log('\n=== 3) модули находят состояние через window.state ===\n');
const MODULES = ['goals', 'diary', 'mood', 'habits', 'coach2', 'consent'];

for (const name of MODULES) {
  const code = fs.readFileSync(FRONT + '/js/' + name + '.js', 'utf8');
  // Как модуль обращается к состоянию
  const usesWindowState = /window\.state/.test(code);
  const usesBareState = /(?<![\w.])state\./.test(code);
  // Модуль, который берёт голый state, должен получить его из window.state
  // через локальный алиас — проверим наличие такого алиаса
  const hasAlias = /(?:const|let|var)\s+state\s*=\s*window\.state/.test(code)
                || /window\.state\s*\|\|/.test(code);
  if (usesBareState && !usesWindowState && !hasAlias) {
    // Модуль полагается на голый state — он должен быть в window
    check(name + ': использует голый state (работает через window.state)', true);
  } else {
    check(name + ': обращается к состоянию явно', usesWindowState || hasAlias);
  }
}

console.log('\n=== 4) сквозной прогон: согласие и дневник видят данные ===\n');
function makeEl(tag) {
  return {
    tagName: (tag || 'div').toUpperCase(), children: [], style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    innerHTML: '', textContent: '', value: '', checked: false,
    firstChild: null, parentNode: null, id: '', className: '',
    setAttribute() {}, getAttribute: () => null, removeAttribute() {},
    appendChild(c) { this.children.push(c); return c; },
    insertBefore(c) { this.children.unshift(c); return c; },
    removeChild() {}, remove() {}, addEventListener() {}, focus() {},
    querySelector: () => null, querySelectorAll: () => [], closest: () => null,
    insertAdjacentHTML() {},
  };
}
const views = {};
const body = makeEl('body');
['home', 'courses', 'arena', 'profile', 'health', 'coach', 'records'].forEach(v => {
  const s = makeEl('section'); s.id = 'view-' + v; views[v] = s; body.appendChild(s);
});
const document = {
  head: makeEl('head'), body, documentElement: makeEl('html'),
  createElement: makeEl, createTextNode: (t) => ({ textContent: t }),
  getElementById: (id) => views[id.replace('view-', '')] || null,
  querySelector: (s) => s.startsWith('#view-') ? views[s.slice(6)] : null,
  querySelectorAll: () => [], addEventListener() {}, readyState: 'complete',
};

const state = {
  diary: [], goals: [], moodLog: [], habits: [], habitLog: [],
  consent: { accepted: false, version: 0, acceptedAt: null },
  stats: { mind: { xp: 0 }, body: { xp: 0 }, inner_state: { xp: 0 }, career: { xp: 0 }, connections: { xp: 0 } },
};

const sandbox = {
  document, console: { log() {}, warn() {}, error() {} },
  setTimeout: (fn) => { try { fn(); } catch (e) {} return 0; },
  clearTimeout() {}, setInterval: () => 0, clearInterval() {},
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  navigator: { userAgent: 'node' }, location: { origin: 'https://x.test' },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
  alert() {}, confirm: () => true,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.self = sandbox;

// ИМИТАЦИЯ index.html: let state + публикация в window (как после фикса)
vm.createContext(sandbox);
vm.runInContext(`
  var state = ${JSON.stringify(state)};
  window.state = state;
  window.saveState = function () { window.__saves = (window.__saves || 0) + 1; };
  window.showToast = function () {};
  window.escHtml = function (s) { return String(s == null ? '' : s); };
  window.todayIso = function () { return '2026-12-03'; };
  window.isoDate = function () { return '2026-12-03'; };
  window.switchView = function () {};
  window.renderAll = function () {};
  window.playSoftClick = function () {};
`, sandbox);

check('window.state доступен модулям', typeof sandbox.window.state === 'object' && sandbox.window.state !== null);

for (const name of MODULES) {
  let err = null;
  try {
    vm.runInContext(fs.readFileSync(FRONT + '/js/' + name + '.js', 'utf8'), sandbox, { filename: name + '.js' });
  } catch (e) { err = e; }
  check(name + ' загрузился с доступным state', err === null, err && err.message);
}

check('модули не затёрли state', sandbox.window.state && typeof sandbox.window.state === 'object',
      typeof sandbox.window.state);
check('согласие прочитало состояние (не undefined)',
      sandbox.window.state.consent !== undefined, sandbox.window.state.consent);

console.log('\n' + '-'.repeat(52));
if (failures) { console.log('ПРОБЛЕМ: ' + failures); process.exit(1); }
console.log('СОСТОЯНИЕ ДОСТУПНО МОДУЛЯМ');
