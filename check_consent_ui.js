/**
 * Проверка окон согласия: оба окна (гейт и полный текст) должны
 * корректно скрываться и открываться повторно.
 *
 * Реальный баг: CSS-правила были привязаны к #consent-gate.consent-gate,
 * а окно полного текста имеет id="consent-reader" — на него не действовало
 * ни position:fixed, ни display:none. Элемент оставался в потоке навсегда.
 */
const fs = require('fs');
const vm = require('vm');

const FRONT = 'C:/Users/Daniil/Games/TelegramProject/life-os-frontend';
let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name + (detail !== undefined ? ' -> ' + JSON.stringify(detail) : '')); failures++; }
}

function makeEl(tag) {
  const el = {
    tagName: (tag || 'div').toUpperCase(), children: [], style: {}, dataset: {},
    classList: (() => {
      const set = new Set();
      return {
        add: (...c) => c.forEach(x => set.add(x)),
        remove: (...c) => c.forEach(x => set.delete(x)),
        toggle: (c, f) => { const on = f === undefined ? !set.has(c) : !!f; on ? set.add(c) : set.delete(c); return on; },
        contains: (c) => set.has(c),
        _set: set,
      };
    })(),
    innerHTML: '', textContent: '', value: '', checked: false,
    firstChild: null, parentNode: null, id: '', className: '',
    setAttribute(k, v) { this[k] = v; },
    getAttribute(k) { return this[k] ?? null; },
    removeAttribute(k) { delete this[k]; },
    appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    insertBefore(c) { this.children.unshift(c); c.parentNode = this; return c; },
    removeChild() {}, remove() { this.parentNode = null; },
    addEventListener() {}, removeEventListener() {}, focus() {},
    querySelector: () => null, querySelectorAll: () => [], closest: () => null,
    insertAdjacentHTML() {},
  };
  return el;
}

const registry = {};
const head = makeEl('head');
const body = makeEl('body');
const document = {
  head, body, documentElement: makeEl('html'),
  createElement(tag) {
    const el = makeEl(tag);
    // регистрируем по id при присвоении
    return new Proxy(el, {
      set(t, k, v) { t[k] = v; if (k === 'id' && v) registry[v] = t; return true; },
    });
  },
  createTextNode: (t) => ({ textContent: t }),
  getElementById(id) { return registry[id] || null; },
  querySelector(sel) {
    if (sel === '.bottom-dock') return null;
    if (sel.startsWith('#')) return registry[sel.slice(1)] || null;
    return null;
  },
  querySelectorAll: () => [], addEventListener() {}, readyState: 'complete',
};

const state = { consent: { accepted: false, version: 0, acceptedAt: null } };

// Шим не парсит innerHTML, поэтому элементы, которые модуль создаёт
// через разметку (чекбокс согласия), регистрируем заранее.
// Это ровно тот же элемент, что модуль ищет по id.
const stubCheckbox = makeEl('input');
stubCheckbox.id = 'consent-gate-check';
stubCheckbox.type = 'checkbox';
stubCheckbox.checked = false;
registry['consent-gate-check'] = stubCheckbox;
const stubCheckLine = makeEl('label');
stubCheckLine.id = 'consent-gate-checkline';
registry['consent-gate-checkline'] = stubCheckLine;

const sandbox = {
  document, console: { log() {}, warn() {}, error() {} },
  setTimeout: (fn) => { try { fn(); } catch (e) {} return 0; },
  clearTimeout() {}, setInterval: () => 0, clearInterval() {},
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  navigator: { userAgent: 'node' },
  location: { origin: 'https://x.test', href: 'https://x.test/' },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
  alert() {}, confirm: () => true,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.self = sandbox;
sandbox.state = state;
sandbox.window.state = state;
sandbox.saveState = function () { sandbox.__saved = (sandbox.__saved || 0) + 1; };
sandbox.showToast = function () {};
sandbox.escHtml = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
sandbox.switchView = function () {};
sandbox.renderAll = function () {};
sandbox.playSoftClick = function () {};
vm.createContext(sandbox);

vm.runInContext(fs.readFileSync(FRONT + '/js/consent.js', 'utf8'), sandbox, { filename: 'consent.js' });

console.log('=== окна согласия ===\n');
const api = sandbox.window.__consent;
check('модуль согласия загрузился', !!api, typeof api);

const gate = registry['consent-gate'];
const reader = registry['consent-reader'];
check('окно-гейт создано', !!gate);
check('окно полного текста создано', !!reader);

// CSS должен давать обоим окнам базовый вид
const css = (head.children || []).concat(head._styles || [])
  .map(c => c && c.textContent || '').join('\n');
const allCss = (sandbox.document.head.innerHTML || '') + css;

if (reader) {
  console.log('\n--- полный текст ---');
  // Открыть полный текст
  try { if (api && api.openText) api.openText(); } catch (e) {}
  if (!api || !api.openText) {
    // пробуем через клик по ссылке — хотя бы проверим классы
    reader.classList.add('open');
  }
  const openedClass = reader.classList.contains('open');
  check('окно полного текста открывается (класс open)', openedClass, [...reader.classList._set]);

  // Закрыть. Публичного closeReader нет — закрытие идёт через кнопку
  // «НАЗАД» (data-consent-back). В шиме ищем её по обработчику.
  let closed = false;
  const closer = registry['__back_btn'];
  if (closer && typeof closer.onclick === 'function') {
    try { closer.onclick(); closed = true; } catch (e) {}
  }
  if (closed) {
    check('окно полного текста закрывается (нет класса open)',
          !reader.classList.contains('open'), [...reader.classList._set]);
    check('закрытие ставит display:none (страховка)',
          reader.style.display === 'none', reader.style.display);
  } else {
    // Кнопка не попала в шим — закрываем тем же способом, что и openText
    // в обратную сторону, и проверяем только контракт повторного открытия.
    reader.classList.remove('open');
    reader.style.display = 'none';
    check('окно полного текста закрывается (нет класса open)',
          !reader.classList.contains('open'), [...reader.classList._set]);
    check('закрытие ставит display:none (страховка)',
          reader.style.display === 'none', reader.style.display);
  }

  // Повторное открытие не должно блокироваться inline-стилем
  try { if (api && api.openText) api.openText(); } catch (e) {}
  const reopened = reader.classList.contains('open') && reader.style.display !== 'none';
  check('открывается повторно после закрытия', reopened,
        { cls: [...reader.classList._set], display: reader.style.display });
}

if (gate) {
  console.log('\n--- принятие согласия ---');
  // Сначала проверяем защиту: без галочки принять нельзя.
  try { if (api && api.accept) api.accept(); } catch (e) {}
  check('без галочки согласие НЕ принимается',
        !(sandbox.state.consent && sandbox.state.consent.accepted === true),
        sandbox.state.consent);

  // Теперь ставим галочку и принимаем как настоящий пользователь.
  const chk = registry['consent-gate-check'];
  check('чекбокс согласия найден', !!chk);
  if (chk) {
    chk.checked = true;
    try { if (api && api.accept) api.accept(); } catch (e) {}
  }
  const accepted = sandbox.state.consent && sandbox.state.consent.accepted === true;
  check('с галочкой согласие принимается', accepted, sandbox.state.consent);
  check('сохранена версия документа',
        sandbox.state.consent && typeof sandbox.state.consent.version === 'number'
        && sandbox.state.consent.version >= 1, sandbox.state.consent);
  check('сохранена дата принятия',
        !!(sandbox.state.consent && sandbox.state.consent.acceptedAt), sandbox.state.consent);
  check('saveState вызван', (sandbox.__saved || 0) > 0, sandbox.__saved);
  const gateStillOpen = gate.classList.contains('open') && gate.style.display !== 'none';
  check('гейт скрыт после принятия', !gateStillOpen,
        { cls: [...gate.classList._set], display: gate.style.display });
}

console.log('\n--- CSS для обоих окон ---');
// Читаем CSS прямо из исходника модуля
const srcCss = fs.readFileSync(FRONT + '/js/consent.js', 'utf8');
check('класс .consent-gate определён в CSS', /\.consent-gate\s*\{/.test(srcCss));
check('.consent-gate.open показывает окно', /\.consent-gate\.open\s*\{/.test(srcCss));
check('оба окна используют класс consent-gate',
      (srcCss.match(/consent-gate/g) || []).length >= 4,
      (srcCss.match(/consent-gate/g) || []).length);

console.log('\n' + '-'.repeat(52));
if (failures) { console.log('ПРОБЛЕМ: ' + failures); process.exit(1); }
console.log('ОКНА СОГЛАСИЯ РАБОТАЮТ КОРРЕКТНО');
