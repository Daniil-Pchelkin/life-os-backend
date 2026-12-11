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
    children: [], hidden: false, disabled: false, _html: '',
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
// Мета-теги: код читает api-base и bot-url через querySelector.
const META = {
  'meta[name="api-base"]': 'https://smoke-test.onrender.com',
  'meta[name="bot-url"]': 'https://t.me/smoke_test_bot',
};
function metaEl(sel) {
  return { getAttribute: () => META[sel] || null };
}
globalThis.document = {
  getElementById(id) { if (!els[id]) els[id] = makeEl(id); return els[id]; },
  querySelector(sel) {
    if (sel in META) return metaEl(sel);
    if (sel === '.access-gate-btn') return els['__gate_btn'] || (els['__gate_btn'] = makeEl('__gate_btn'));
    return null;
  },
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
// confirm() в приложении используется при сбросе прогресса
globalThis.confirm = () => true;
globalThis.AudioContext = function () { return { createGain: () => ({ gain: { value: 0, setTargetAtTime() {} }, connect() {} }), currentTime: 0, destination: {} }; };

// Режим ответа сервера задаётся переменной SMOKE_MODE:
//   denied   — сервер ответил: доступа нет (должен появиться экран блокировки)
//   error    — сервер недоступен (тоже должен заблокировать — fail-closed)
//   allowed  — доступ есть (экрана быть не должно)
const MODE = process.env.SMOKE_MODE || 'allowed';

globalThis.fetch = async (url) => {
  const body = String(url);
  const json = (o) => ({ ok: true, status: 200, json: async () => o });
  if (MODE === 'error') throw new Error('network down');
  if (body.includes('/access')) {
    if (MODE === 'denied') {
      return json({ status: 'success', available: true, allowed: false,
                    reason: 'trial_expired', trial_days: 3 });
    }
    return json({ status: 'success', available: true, allowed: true,
                  reason: 'trial', trial_days: 3, trial_days_left: 3 });
  }
  if (body.includes('/plans')) {
    return json({ status: 'success', currency: 'RUB', payment: 'sbp', plans: [
      { plan_id: 'm1', title: '1 месяц', price_kop: 14900, price: '149 ₽',
        base_kop: 19900, discount_percent: 25, monthly: true, featured: false },
    ]});
  }
  return { ok: false, status: 404, json: async () => ({}) };
};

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

// ---- помощник на главной ---------------------------------------------------
// Проверяем, что кнопки навешены (иначе поле выглядит рабочим, но молчит —
// именно так было с кнопкой дневника) и что микрофонная кнопка не падает
// там, где браузерного распознавания речи нет (типичный случай в Telegram).
if (!window.__assistBound) {
  console.log('FAIL: помощник на главной не инициализирован (initAssistant не вызван)');
  process.exit(1);
}
const assistIds = ['assist-text', 'assist-understand', 'assist-save', 'assist-mic', 'assist-examples'];
for (const id of assistIds) {
  const el = document.getElementById(id);
  if (!el) { console.log('FAIL: нет элемента помощника #' + id); process.exit(1); }
}
if (typeof document.getElementById('assist-understand').onclick !== 'function') {
  console.log('FAIL: кнопка ПОНЯТЬ без обработчика');
  process.exit(1);
}
if (typeof document.getElementById('assist-save').onclick !== 'function') {
  console.log('FAIL: кнопка СОХРАНИТЬ без обработчика');
  process.exit(1);
}
// Состояние «до разбора» проверяем не по свойству hidden, а по тому,
// что именно делает наш код: СОХРАНИТЬ должна быть спрятана вызовом
// assistShowSave(false). Атрибут hidden в разметке шима не моделируется.
try {
  assistShowSave(true);
  if (document.getElementById('assist-save').hidden !== false) {
    console.log('FAIL: assistShowSave(true) не показала кнопку');
    process.exit(1);
  }
  assistShowSave(false);
  if (document.getElementById('assist-save').hidden !== true) {
    console.log('FAIL: assistShowSave(false) не спрятала кнопку');
    process.exit(1);
  }
} catch (e) {
  console.log('FAIL: assistShowSave падает: ' + e.message);
  process.exit(1);
}
try {
  assistListen();   // в шиме SpeechRecognition нет — должен быть мягкий отказ
  assistResult('<b>x</b>', 'warn');
} catch (e) {
  console.log('FAIL: помощник падает без SpeechRecognition: ' + e.message);
  process.exit(1);
}
console.log('помощник на главной: обработчики навешены, без микрофона не падает — OK');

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

// Проверка сохранения здоровья и рекордов.
// Баг, который это ловит: loadState() восстанавливал только часть полей,
// поэтому возраст/рост/вес/ЖЁЛ, дневник давления и рекорды исчезали
// после каждого перезапуска, хотя записывались в localStorage.
try {
  const persisted = {
    username: "ТЕСТ",
    health: { sex: "m", age: "31", height: "182", weight: "78",
              lung: 4.8, lungHeld: 45, lungDoneAt: "01.12",
              lungHistory: [{ liters: 4.8, held: 45, date: "01.12" }] },
    bpLog: [{ sys: 125, dia: 82, pulse: 68, date: "01.12", time: "09:30" }],
    records: { pushups: 42, plank: 120 },
    recordHistory: [{ id: "pushups", value: 42, unit: "РАЗ", ts: "01.12.26, 09:30" }],
  };
  localStorage.setItem('so939_life_os_v5', JSON.stringify(persisted));
  const restored = loadState();

  const problems = [];
  const h = restored.health || {};
  if (h.age !== "31") problems.push('возраст = ' + JSON.stringify(h.age));
  if (h.height !== "182") problems.push('рост = ' + JSON.stringify(h.height));
  if (h.weight !== "78") problems.push('вес = ' + JSON.stringify(h.weight));
  if (h.sex !== "m") problems.push('пол = ' + JSON.stringify(h.sex));
  if (Math.abs((h.lung || 0) - 4.8) > 0.01) problems.push('ЖЁЛ = ' + h.lung);
  if (!Array.isArray(h.lungHistory) || !h.lungHistory.length) problems.push('история ЖЁЛ пуста');
  if (!Array.isArray(restored.bpLog) || !restored.bpLog.length) problems.push('дневник давления пуст');
  else if (restored.bpLog[0].sys !== 125) problems.push('сист. = ' + restored.bpLog[0].sys);
  if (!restored.records || restored.records.pushups !== 42) problems.push('рекорд отжиманий = ' + (restored.records || {}).pushups);
  if (!Array.isArray(restored.recordHistory) || !restored.recordHistory.length) problems.push('история рекордов пуста');

  if (problems.length) {
    console.log('FAIL: данные здоровья/рекордов не восстановились: ' + problems.join('; '));
    process.exit(1);
  }
  console.log('здоровье и рекорды восстанавливаются из сохранения — OK');
} catch (e) {
  console.error('FAIL during persistence check: ' + e.message);
  process.exit(1);
}

// Проверка сброса прогресса: XP и уровень должны обнулиться.
// Раньше сброс восстанавливал DEFAULT_STATE с демо-значениями (240 XP),
// поэтому «уровни и опыт не сбрасывались».
//
// Переменная `state` объявлена через `let` внутри eval и снаружи не видна,
// поэтому проверяем двумя способами: через buildEmptyState() и через
// localStorage, куда сброс записывает результат.
try {
  const empty = buildEmptyState();
  const problems = [];

  const sumEmpty = Object.values(empty.stats).reduce((a, b) => a + b.xp, 0);
  if (sumEmpty !== 0) problems.push('buildEmptyState: XP = ' + sumEmpty);
  for (const p of ['mind', 'body', 'inner_state', 'career', 'connections']) {
    if (!empty.stats[p] || empty.stats[p].xp !== 0) problems.push('XP ' + p + ' не 0');
  }
  if (empty.streak !== 0) problems.push('серия = ' + empty.streak);
  if (empty.completedCourses.length) problems.push('курсы не пусты');
  if (empty.skills.length) problems.push('навыки не пусты');

  // Теперь сам сброс: результат должен попасть в localStorage
  resetProgress();
  const raw = localStorage.getItem('so939_life_os_v5');
  if (!raw) {
    problems.push('после сброса состояние не записалось');
  } else {
    const after = JSON.parse(raw);
    const sumAfter = Object.values(after.stats || {}).reduce((a, b) => a + (b.xp || 0), 0);
    if (sumAfter !== 0) problems.push('после сброса суммарный XP = ' + sumAfter);
    if ((after.streak || 0) !== 0) problems.push('после сброса серия = ' + after.streak);
    if ((after.completedCourses || []).length) problems.push('курсы остались');
    if ((after.skills || []).length) problems.push('навыки остались');
    if (Object.keys(after.records || {}).length) problems.push('рекорды остались');
  }

  if (problems.length) {
    console.log('FAIL: сброс неполный: ' + problems.join('; '));
    process.exit(1);
  }
  console.log('сброс прогресса: XP обнулён, серия 0, списки очищены — OK');
} catch (e) {
  console.error('FAIL during resetProgress: ' + e.message);
  process.exit(1);
}

// Проверка контроля доступа. checkAccess() вызывается в init и работает
// асинхронно на промисах. Наш шим заменил setTimeout на заглушку, поэтому
// таймером здесь не обойтись — дожидаемся опустошения очереди микрозадач.
Promise.resolve()
  .then(() => Promise.resolve())
  .then(() => Promise.resolve())
  .then(() => {
    const gate = document.getElementById('access-gate');
    const gateShown = gate.hidden === false;

    if (MODE === 'denied' || MODE === 'error') {
      if (!gateShown) {
        console.log('FAIL: доступ должен быть ЗАКРЫТ (режим ' + MODE + '), но экран не показан');
        process.exit(1);
      }
      console.log('режим ' + MODE + ': экран блокировки показан — OK');
    } else {
      if (gateShown) {
        console.log('FAIL: доступ должен быть открыт, но показан экран блокировки');
        process.exit(1);
      }
      console.log('режим allowed: экран блокировки не показан — OK');
    }

    console.log('SMOKE TEST PASSED');
  });
"""

h = work / "shim.js"
h.write_text(shim, encoding="utf-8")


def run_mode(mode: str):
    import os
    env = dict(os.environ, SMOKE_MODE=mode)
    return subprocess.run(
        [NODE, str(h), str(app_js)],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
        env=env,
    )


# Гоняем все три сценария: доступ есть, доступа нет, сервер недоступен.
# Третий — ключевой: раньше при недоступном сервере приложение
# открывалось БЕСПЛАТНО ВСЕМ. Теперь должно блокировать.
failed = False
for mode in ("allowed", "denied", "error"):
    r = run_mode(mode)
    print(f"--- режим {mode} ---")
    print(r.stdout.rstrip())
    if r.returncode != 0:
        failed = True
        print(r.stderr[:2000])

sys.exit(1 if failed else 0)
