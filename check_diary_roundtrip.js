/**
 * Сквозная проверка дневника: текст с абзацами проходит через
 * sanitize_state (сервер) и decodeDiary (клиент) без потерь.
 */
const fs = require('fs');
const vm = require('vm');
const { execFileSync } = require('child_process');

const JS_DIR = 'C:/Users/Daniil/Games/TelegramProject/life-os-frontend/js';
const BACKEND = 'C:/Users/Daniil/Games/TelegramProject/life-os-backend';

// 1) Клиентская часть: достаём decodeDiary и normalizeDiary из модуля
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
const document = {
  head: makeEl('head'), body: makeEl('body'), documentElement: makeEl('html'),
  createElement: makeEl, createTextNode: (t) => ({ textContent: t }),
  getElementById: (id) => views[id.replace('view-', '')] || null,
  querySelector: (s) => s.startsWith('#view-') ? views[s.slice(6)] : null,
  querySelectorAll: () => [], addEventListener() {}, readyState: 'complete',
};
['home', 'courses', 'arena', 'profile', 'health', 'coach', 'records'].forEach(v => {
  const s = makeEl('section'); s.id = 'view-' + v; views[v] = s;
});

const sandbox = {
  document, console: { log() {}, warn() {}, error() {} },
  setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  navigator: { userAgent: 'node' }, location: { origin: 'https://x.test' },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
  alert() {}, confirm: () => true,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.self = sandbox;
sandbox.state = { diary: [] };
sandbox.saveState = function () {};
sandbox.showToast = function () {};
sandbox.escHtml = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
sandbox.todayIso = () => '2026-12-03';
sandbox.switchView = function () {};
sandbox.renderAll = function () {};
sandbox.playSoftClick = function () {};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(JS_DIR + '/diary.js', 'utf8'), sandbox, { filename: 'diary.js' });

const diary = sandbox.window.__DIARY;
if (!diary) { console.error('НЕТ публичного API __DIARY'); process.exit(2); }

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name + (detail !== undefined ? ' -> ' + JSON.stringify(detail) : '')); failures++; }
}

// 2) Серверная часть: гоняем через настоящий sanitize_state
function serverRoundtrip(text) {
  const py = `
import json, sys
sys.path.insert(0, r"${BACKEND.replace(/\\/g, '\\\\')}")
import userstate
raw = json.loads(sys.stdin.read())
out = userstate.sanitize_state(raw)
print(json.dumps(out, ensure_ascii=False))
`;
  const res = execFileSync('python', ['-c', py], {
    input: JSON.stringify({ diary: [{ date: '2026-12-03', text }] }),
    encoding: 'utf-8',
    env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }),
  });
  return JSON.parse(res.trim()).diary[0].text;
}

console.log('=== дневник: абзацы проходят через сервер и обратно ===\n');

const cases = [
  ['одна строка', 'Сегодня было хорошо.'],
  ['две строки', 'Утро: пробежка.\nВечер: чтение.'],
  ['абзацы', 'Первый абзац о работе.\n\nВторой абзац о семье.\n\nТретий.'],
  ['много абзацев', Array.from({ length: 6 }, (_, i) => `Пункт ${i + 1}`).join('\n\n')],
];

for (const [name, original] of cases) {
  const afterServer = serverRoundtrip(original);
  // клиент при чтении прогоняет через decodeDiary
  const afterClient = diary.decode ? diary.decode(afterServer) : afterServer;
  check(name + ': сервер сохранил переносы', afterServer.includes('\n') || !original.includes('\n'),
        afterServer);
  check(name + ': клиент читает без потерь', afterClient === original,
        { got: afterClient, want: original });
}

console.log('\n=== XSS при этом не проходит ===\n');
const evil = '<img src=x onerror=alert(1)>\n<script>alert(2)</script>\nтекст';
const safe = serverRoundtrip(evil);
check('разметка вырезана', !/[<>]/.test(safe), safe);
check('текст сохранён', safe.includes('текст'), safe);

console.log('\n' + '-'.repeat(50));
if (failures) { console.log('ПРОБЛЕМ: ' + failures); process.exit(1); }
console.log('ДНЕВНИК: ТЕКСТ С АБЗАЦАМИ СОХРАНЯЕТСЯ КОРРЕКТНО');
