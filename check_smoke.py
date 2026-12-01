"""Smoke-тест: реальный прогон приложения в урезанном DOM-шиме.

Цель — убедиться, что после правок приложение по-прежнему ИНИЦИАЛИЗИРУЕТСЯ
и рендерит все экраны без исключений. Это ловит опечатки вроде обращения
к несуществующей переменной, которые не видны при `node --check`.

Полноценный браузер здесь не нужен: достаточно реализовать те методы DOM,
которые вызывает код.
"""

import re
import subprocess
import sys
import tempfile
from pathlib import Path

NODE = r"C:\Users\Daniil\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
HTML = Path(__file__).parent.parent / "life-os-frontend" / "index.html"
text = HTML.read_text(encoding="utf-8")
blocks = re.findall(r"<script>([\s\S]*?)</script>", text)
script = max(blocks, key=len)

work = Path(tempfile.mkdtemp())
app_js = work / "app.js"
with open(app_js, "w", encoding="utf-8", newline="") as f:
    f.write(script)

shim = r"""
const fs = require('fs');
const src = fs.readFileSync(process.argv[2], 'utf8');

// ---- минимальный DOM -------------------------------------------------------
const rendered = {};
function makeEl(id) {
  const cls = new Set();
  return {
    id, value: '', innerText: '', textContent: '', dataset: {}, style: {},
    children: [],
    classList: {
      add: c => cls.add(c), remove: c => cls.delete(c),
      toggle: (c, on) => { if (on === undefined) { cls.has(c) ? cls.delete(c) : cls.add(c); } else { on ? cls.add(c) : cls.delete(c); } },
      contains: c => cls.has(c),
    },
    set innerHTML(v) { this._html = String(v); rendered[id] = this._html; },
    get innerHTML() { return this._html || ''; },
    addEventListener() {}, removeEventListener() {},
    appendChild(c) { this.children.push(c); return c; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getContext() { return { clearRect() {}, fillRect() {}, set globalAlpha(v) {}, set fillStyle(v) {} }; },
    getAttribute() { return null; },
    setAttribute() {}, focus() {}, closest() { return null; },
  };
}
const els = {};
globalThis.document = {
  getElementById(id) { if (!els[id]) els[id] = makeEl(id); return els[id]; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  createElement(t) { return makeEl('_' + t); },
  body: { classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } },
  activeElement: null,
  addEventListener() {},
};
globalThis.window = {
  innerWidth: 390, innerHeight: 844,
  addEventListener() {}, removeEventListener() {},
  requestAnimationFrame: fn => setTimeout(fn, 0),
  localStorage: {
    _d: {},
    getItem(k) { return k in this._d ? this._d[k] : null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; },
  },
};
globalThis.localStorage = globalThis.window.localStorage;
globalThis.requestAnimationFrame = window.requestAnimationFrame;
globalThis.setTimeout = (fn, ms) => 0;
globalThis.setInterval = () => 0;
globalThis.clearInterval = () => {};
globalThis.clearTimeout = () => {};
globalThis.AudioContext = function () { return { createGain: () => ({ gain: { value: 0, setTargetAtTime() {} }, connect() {} }), currentTime: 0, destination: {} }; };
globalThis.fetch = async () => ({ ok: false, status: 0, json: async () => ({}) });

// Telegram-контекст: даём корректный initData, чтобы проверить путь аутентификации
window.Telegram = { WebApp: {
  ready() {}, expand() {},
  initData: 'auth_date=1&user=%7B%22id%22%3A1%7D&hash=deadbeef',
  initDataUnsafe: { user: { id: 424242, first_name: '<b>Daniil</b>' } },
}};

// ---- прогон ---------------------------------------------------------------
let fatal = null;
try {
  eval(src);
} catch (e) {
  fatal = e;
}
if (fatal) {
  console.error('FATAL during init: ' + fatal.message);
  console.error(fatal.stack.split('\n').slice(0, 6).join('\n'));
  process.exit(1);
}

const required = ['leaderboard-list', 'courses-list', 'tele-table', 'scanner-svg',
                  'pillar-inspector', 'bp-chart', 'records-grid', 'theme-picker'];
let missing = [];
for (const id of required) {
  if (!(id in rendered)) missing.push(id);
}
console.log('rendered containers: ' + Object.keys(rendered).length + '/' + required.length);
if (missing.length) {
  console.log('NOT RENDERED: ' + missing.join(', '));
  process.exit(1);
}
console.log('init OK, all screens rendered without exceptions');

// Пользовательский путь: правка имени с HTML-пейлоадом
try {
  updateUsername('<img src=x onerror=alert(1)>');
  const lb = rendered['leaderboard-list'] || '';
  if (/<img/i.test(lb)) { console.log('FAIL: XSS payload reached leaderboard HTML'); process.exit(1); }
  console.log('username payload neutralised in leaderboard HTML: OK');
} catch (e) {
  console.error('FAIL during updateUsername: ' + e.message);
  process.exit(1);
}
console.log('SMOKE TEST PASSED');
"""

h = work / "shim.js"
h.write_text(shim, encoding="utf-8")
r = subprocess.run(
    [NODE, str(h), str(app_js)],
    capture_output=True, text=True, encoding="utf-8", errors="replace",
)
print(r.stdout)
if r.returncode != 0:
    print(r.stderr[:4000])
    sys.exit(1)
