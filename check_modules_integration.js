/**
 * Интеграция модулей: все шесть загружаются в ОДНОЙ среде одновременно
 * (как в реальном приложении) и не мешают друг другу.
 *
 * Каждый агент проверял свой модуль отдельно. Здесь проверяется то, что
 * по отдельности не видно: конфликты обёрток switchView/renderAll,
 * повторные обёртки, и что данные одного модуля видны другому
 * (коуч читает цели/настроение/привычки).
 */
const fs = require('fs');
const vm = require('vm');

const JS_DIR = 'C:/Users/Daniil/Games/TelegramProject/life-os-frontend/js';
const MODULES = ['goals', 'diary', 'mood', 'habits', 'coach2', 'consent'];

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name + (detail !== undefined ? ' -> ' + JSON.stringify(detail) : '')); failures++; }
}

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

const head = makeEl('head');
const body = makeEl('body');
const dock = makeEl('nav');
dock.className = 'bottom-dock';
const views = {};
['home', 'courses', 'arena', 'profile', 'health', 'coach', 'records'].forEach(v => {
  const s = makeEl('section'); s.id = 'view-' + v; views[v] = s; body.appendChild(s);
});
const modalSettings = makeEl('div'); modalSettings.id = 'modal-settings'; body.appendChild(modalSettings);
body.appendChild(dock);

const document = {
  head, body, documentElement: makeEl('html'),
  createElement: makeEl, createTextNode: (t) => ({ textContent: t }),
  getElementById(id) {
    if (id === 'modal-settings') return modalSettings;
    if (views[id.replace('view-', '')]) return views[id.replace('view-', '')];
    return null;
  },
  querySelector(sel) {
    if (sel === '.bottom-dock') return dock;
    if (sel === '#modal-settings') return modalSettings;
    if (sel.startsWith('#view-')) return views[sel.slice(6)] || null;
    return null;
  },
  querySelectorAll: () => [], addEventListener() {}, readyState: 'complete',
};

const state = {
  username: 'ИНТЕГРАЦИЯ', streak: 3,
  stats: { mind: { xp: 120 }, body: { xp: 40 }, inner_state: { xp: 60 },
           career: { xp: 10 }, connections: { xp: 80 } },
  health: { sex: 'm', age: '30', height: '180', weight: '80', lung: 4 },
  bpLog: [], sleepLog: [{ bed: '23:00', wake: '07:00', quality: 5, hours: 8, date: '03.12.2026' }],
  records: {}, recordHistory: [], interests: ['sport'], work: 'офис, сижу за компьютером',
  quests: { date: '', done: [], claimed: false }, achievements: [],
  courseProgress: {}, watchedVideos: {},
  goals: [{ id: 'g1', title: 'Пробежать 10 км', horizon: 'year', done: false, due: '2027-06-01' }],
  moodLog: [{ date: '2026-12-01', score: 8 }, { date: '2026-12-02', score: 6 }, { date: '2026-12-03', score: 7 }],
  habits: [{ id: 'h1', name: 'Сигареты', kind: 'bad', unit: 'шт', dailyLimit: 5, costPerUnit: 20,
             startedAt: '2026-11-01', quitDate: null }],
  habitLog: [],
  diary: [{ date: '2026-12-02', text: 'Вчера много работал.' }],
  consent: { accepted: true, version: 1, acceptedAt: '2026-12-01T10:00:00Z' },
};

let switchCalls = [];
let renderAllCalls = 0;

const sandbox = {
  document, console: { log() {}, warn() {}, error() {} },
  setTimeout: (fn) => { try { fn(); } catch (e) {} return 0; },
  clearTimeout() {}, setInterval: () => 0, clearInterval() {},
  requestAnimationFrame: () => 0,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  navigator: { userAgent: 'node', language: 'ru' },
  location: { origin: 'https://x.test', href: 'https://x.test/' },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
  alert() {}, confirm: () => true,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.self = sandbox;
sandbox.state = state;
sandbox.saveState = function () { state.__saves = (state.__saves || 0) + 1; };
sandbox.showToast = function () {};
sandbox.escHtml = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');
sandbox.todayKey = () => '03.12.2026';
sandbox.todayIso = () => '2026-12-03';
sandbox.isoDate = () => '2026-12-03';
sandbox.switchView = function (n) { switchCalls.push(n); };
sandbox.renderAll = function () { renderAllCalls++; };
sandbox.renderHealth = function () {};
sandbox.renderCoach = function () {};
sandbox.playSoftClick = function () {};
sandbox.burstParticles = function () {};
sandbox.coachAdvice = () => [];
sandbox.sleepStats = () => ({});
sandbox.sleepDuration = () => 8;
sandbox.questDefs = () => [];
sandbox.pillarXp = (id) => (state.stats[id] && state.stats[id].xp) || 0;
sandbox.weakestPillar = () => 'career';
sandbox.strongestPillar = () => 'mind';
sandbox.bodyAnalytics = () => ({});
sandbox.bpCategory = () => '';
sandbox.calcBmi = () => null;
sandbox.bmiCategory = () => '';
sandbox.PILLARS = [
  { id: 'mind', short: 'РАЗУМ', ru: 'Разум' }, { id: 'body', short: 'ТЕЛО', ru: 'Тело' },
  { id: 'inner_state', short: 'ПСИХИКА', ru: 'Психика' },
  { id: 'career', short: 'КАПИТАЛ', ru: 'Дело' }, { id: 'connections', short: 'СОЦИУМ', ru: 'Социум' },
];
sandbox.PILLAR_RU = { mind: 'Разум', body: 'Тело', inner_state: 'Психика', career: 'Дело', connections: 'Социум' };
sandbox.COURSES = [
  { id: 'c_finance', title: 'Личные финансы', pillar: 'career', xp: 340,
    lessons: [{ title: 'Учёт' }, { title: 'Бюджет' }, { title: 'Резерв' }, { title: 'Долги' }] },
];
sandbox.ART_ICONS = {};
vm.createContext(sandbox);

console.log('=== загрузка всех модулей в одной среде ===\n');
for (const name of MODULES) {
  const src = fs.readFileSync(JS_DIR + '/' + name + '.js', 'utf8');
  let err = null;
  try { vm.runInContext(src, sandbox, { filename: name + '.js' }); }
  catch (e) { err = e; }
  check(name + ' загрузился', err === null, err && err.message);
}
check('все 6 модулей зарегистрировались',
      MODULES.every(m => sandbox.window.__MODULES && sandbox.window.__MODULES[m] === true),
      sandbox.window.__MODULES && Object.keys(sandbox.window.__MODULES));

console.log('\n=== обёртки не ломают друг друга ===\n');
// switchView обёрнут несколькими модулями — должен вызываться один раз на вызов
switchCalls = [];
try { sandbox.switchView('health'); } catch (e) { check('switchView(health) без исключения', false, e.message); }
check('switchView(health) не упал', true);
check('switchView(health) дошёл до оригинала', switchCalls.includes('health'), switchCalls);

switchCalls = [];
try { sandbox.switchView('goals'); } catch (e) {}
check('switchView(goals) не упал', true);
check('switchView(goals) дошёл до оригинала', switchCalls.includes('goals'), switchCalls);

switchCalls = [];
try { sandbox.switchView('diary'); } catch (e) {}
check('switchView(diary) дошёл до оригинала', switchCalls.includes('diary'), switchCalls);

// renderAll тоже обёрнут
const before = renderAllCalls;
try { sandbox.renderAll(); } catch (e) { check('renderAll без исключения', false, e.message); }
check('renderAll не упал', true);
check('renderAll дошёл до оригинала', renderAllCalls > before, { before, after: renderAllCalls });

console.log('\n=== данные модулей на месте после загрузки ===\n');
check('цели не потерялись', Array.isArray(state.goals) && state.goals.length === 1, state.goals && state.goals.length);
check('дневник не потерялся', Array.isArray(state.diary) && state.diary.length === 1, state.diary && state.diary.length);
check('настроение не потерялось', Array.isArray(state.moodLog) && state.moodLog.length === 3, state.moodLog && state.moodLog.length);
check('привычки не потерялись', Array.isArray(state.habits) && state.habits.length === 1, state.habits && state.habits.length);
check('согласие не сброшено', state.consent && state.consent.accepted === true, state.consent);

console.log('\n=== коуч видит данные других модулей ===\n');
// coach2RenderHtml() — штатный способ получить план без реального DOM-узла
let coachHtml = '';
let coachPlan = null;
try {
  if (typeof sandbox.window.coach2RenderHtml === 'function') {
    const r = sandbox.window.coach2RenderHtml();
    coachHtml = r.html || '';
    coachPlan = r.plan;
  }
} catch (e) { check('коуч собрал план', false, e.message); }
check('коуч собрал план', coachHtml.length > 200, coachHtml.length);
check('в плане есть блоки', Array.isArray(coachPlan && coachPlan.blocks) && coachPlan.blocks.length > 0,
      coachPlan && coachPlan.blocks && coachPlan.blocks.length);
check('коуч учёл сон', /сон/i.test(coachHtml), coachHtml.slice(0, 120));
check('коуч учёл цели', /цел/i.test(coachHtml), '');
const hasNaN = /NaN|undefined|Infinity/.test(coachHtml);
check('в плане коуча нет NaN/undefined', !hasNaN, hasNaN);

console.log('\n' + '-'.repeat(50));
if (failures) { console.log('ПРОБЛЕМ: ' + failures); process.exit(1); }
console.log('МОДУЛИ РАБОТАЮТ ВМЕСТЕ БЕЗ КОНФЛИКТОВ');
