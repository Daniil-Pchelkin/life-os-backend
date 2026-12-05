/* =====================================================================
   Проверка светлой темы (js/theme.js)
   Запуск: node check_theme.js   (из папки life-os-backend)
   ===================================================================== */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const JS_DIR = path.join(__dirname, '..', 'life-os-frontend', 'js');
const FRONT_DIR = path.join(__dirname, '..', 'life-os-frontend');

let failures = 0;
let passes = 0;
function check(name, cond, detail) {
  if (cond) {
    passes++;
    console.log('  ok   ' + name);
  } else {
    failures++;
    console.log('  FAIL ' + name + (detail === undefined ? '' : ' -> ' + JSON.stringify(detail).slice(0, 300)));
  }
}

function section(title) {
  console.log('\n=== ' + title + ' ===');
}

function readSrc(name) {
  return fs.readFileSync(path.join(JS_DIR, name), 'utf8');
}

/* ---------------- фейковый DOM ---------------- */

function makeEl(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    nodeType: 1,
    id: '',
    className: '',
    _html: '',
    textContent: '',
    parentNode: null,
    children: [],
    attrs: {},
    style: { setProperty() {}, getPropertyValue() { return ''; } },
    classList: {
      _list: [],
      add(c) { if (this._list.indexOf(c) < 0) this._list.push(c); },
      remove(c) { const i = this._list.indexOf(c); if (i >= 0) this._list.splice(i, 1); },
      toggle(c, on) { const has = this._list.indexOf(c) >= 0; const want = on === undefined ? !has : !!on; if (want) this.add(c); else this.remove(c); return want; },
      contains(c) { return this._list.indexOf(c) >= 0; },
    },
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); child.parentNode = null; return child; },
    insertBefore(child) { return this.appendChild(child); },
    insertAdjacentHTML(pos, html) {
      const chunk = String(html);
      this._html += chunk;
      // Запоминаем узлы с id, появившиеся из разметки: в настоящем DOM
      // getElementById находит их, и mount() не вставляет второй раз.
      const ids = chunk.match(/id="([A-Za-z0-9_\-]+)"/g) || [];
      for (const raw of ids) {
        const id = raw.slice(4, -1);
        if (!this.__nodes) this.__nodes = {};
        if (!this.__nodes[id]) {
          const node = makeEl('div');
          node.id = id;
          node.parentNode = this;
          this.__nodes[id] = node;
        }
      }
    },
    replaceChildren() { this.children.length = 0; this._html = ''; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    scrollTo() {},
    focus() {},
    blur() {},
    click() {},
    getBoundingClientRect() { return { top: 0, left: 0, width: 300, height: 200 }; },
    getContext() { return null; },
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._html; },
    set(v) {
      this._html = String(v);
      // грубая эмуляция: id="..." внутри разметки регистрируем в document
      const re = /id="([A-Za-z0-9_\-]+)"/g;
      let m;
      while ((m = re.exec(this._html))) {
        if (!el._doc) continue;
        el._doc.__index[m[1]] = el._doc.__index[m[1]] || { id: m[1], innerHTML: '', attrs: {}, classList: el.classList, setAttribute() {}, getAttribute() { return null; }, querySelector() { return null; } };
      }
    },
  });
  Object.defineProperty(el, 'outerHTML', { get() { return this._html; } });
  return el;
}

function makeDom() {
  const head = makeEl('head');
  const body = makeEl('body');
  const html = makeEl('html');
  const index = {};
  const doc = {
    head,
    body,
    documentElement: html,
    __index: index,
    readyState: 'complete',
    createElement: makeEl,
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    getElementById(id) {
      if (index[id]) return index[id];
      // элементы, созданные через appendChild (style и т.п.)
      const find = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        if (node.__nodes && node.__nodes[id]) return node.__nodes[id];
        for (const c of node.children || []) {
          const r = find(c);
          if (r) return r;
        }
        return null;
      };
      const own = find(head) || find(body) || find(html);
      if (own) return own;
      // Виртуальный узел создаём ТОЛЬКО когда его действительно ещё нет.
      // Раньше здесь выдумывался пустой элемент для любого id на «theme-»,
      // и mount() видел «уже вставленный» переключатель раньше времени.
      if (index[id]) return index[id];
      return null;
    },
    getElementsByTagName(tag) {
      const t = String(tag).toLowerCase();
      if (t === 'head') return [head];
      if (t === 'body') return [body];
      return [];
    },
    querySelector(sel) {
      if (sel === 'meta[name="theme-color"]') return doc.__meta;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
  };
  doc.__meta = makeEl('meta');
  doc.__meta.setAttribute('name', 'theme-color');
  return { document: doc, head, body, html };
}

function makeSandbox(dom, stateValue) {
  const store = {};
  const sandbox = {
    document: dom.document,
    console: { log() {}, warn() {}, error() {} },
    setTimeout: (fn) => { try { fn(); } catch (e) {} return 0; },
    clearTimeout() {},
    setInterval() { return 0; },
    clearInterval() {},
    requestAnimationFrame() { return 0; },
    cancelAnimationFrame() {},
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem(k, v) { store[k] = String(v); },
      removeItem(k) { delete store[k]; },
      __store: store,
    },
    navigator: { userAgent: 'check' },
    location: { origin: 'https://example.test', href: 'https://example.test/' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error, Promise, Map, Set, Symbol,
    parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
    alert() {}, confirm: () => true, prompt: () => '',
    showToast() { sandbox.__toasts = (sandbox.__toasts || 0) + 1; },
    saveState() { sandbox.__saved = (sandbox.__saved || 0) + 1; },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.state = stateValue === undefined ? {} : stateValue;
  sandbox.Telegram = { WebApp: { setHeaderColor() {}, colorScheme: 'dark' } };
  vm.createContext(sandbox);
  return sandbox;
}

function loadTheme(stateValue) {
  const dom = makeDom();
  const sb = makeSandbox(dom, stateValue);
  try {
    vm.runInContext(readSrc('theme.js'), sb, { filename: 'theme.js' });
  } catch (e) {
    return { sb, dom, error: e };
  }
  return { sb, dom, error: null };
}

/* =====================================================================
   1. СОБИРАЕМ ПЕРЕМЕННЫЕ, КОТОРЫЕ РЕАЛЬНО ИСПОЛЬЗУЮТСЯ
   ===================================================================== */
section('1. Сбор переменных темы (grep по index.html и js/*.js)');

const htmlSrc = fs.readFileSync(path.join(FRONT_DIR, 'index.html'), 'utf8');
const jsFiles = fs.readdirSync(JS_DIR).filter((f) => /\.js$/.test(f) && f !== 'theme.js');

const used = new Set();
const addMatches = (src, re) => {
  let m;
  while ((m = re.exec(src))) used.add(m[1]);
};
addMatches(htmlSrc, /var\(\s*--([a-z0-9-]+)/g);
addMatches(htmlSrc, /--([a-z0-9-]+)\s*:/g);
for (const f of jsFiles) {
  const src = fs.readFileSync(path.join(JS_DIR, f), 'utf8');
  addMatches(src, /var\(\s*--([a-z0-9-]+)/g);
  addMatches(src, /--([a-z0-9-]+)\s*:/g);
}

// CSS-переменные, которые пишутся инлайново на конкретный элемент
// (style="--x:…") — это значения «на элемент», а не токены темы.
const SCOPED = new Set([
  'c2c', 'ex-off', 'fu-i', 'fu-len', 'fu-per', 'hm-circ', 'mood-len', 'name',
  // добавлено на волне 1: инлайн-значения новых SVG (кружок курса, волна речи)
  'ci-off', 'vi-d',
  // --ok используется только как запасное значение var(--ok, #8fd6b4)
  'ok',
  // панель уровней (js/hudbar.js): --hb-off — инлайновое смещение
  // dashoffset кольца прогресса конкретной плитки, не токен темы
  'hb-off',
]);
const themeVars = [...used].filter((v) => !SCOPED.has(v)).sort();

check('переменные собраны', themeVars.length >= 12, themeVars);
console.log('       переменные темы: ' + themeVars.join(', '));
console.log('       пофигурно (на элемент): ' + [...SCOPED].join(', '));

/* =====================================================================
   2. МОДУЛЬ СУЩЕСТВУЕТ И API НА МЕСТЕ
   ===================================================================== */
section('2. window.ThemeModule и его API');

const r0 = loadTheme({});
check('theme.js загружается (state = {})', r0.error === null, r0.error && r0.error.message);
const T = r0.sb.ThemeModule;
check('window.ThemeModule объявлен', !!T);
check('есть все методы API',
  !!T && ['apply', 'set', 'get', 'toggle', 'mount', 'THEMES', 'normalizeState', 'render'].every((k) => k in T),
  T && Object.keys(T));
check('THEMES = ["dark","light"]', !!T && Array.isArray(T.THEMES) && T.THEMES.join(',') === 'dark,light', T && T.THEMES);
check('window.__MODULES.theme = true', r0.sb.__MODULES && r0.sb.__MODULES.theme === true);
check('по умолчанию тёмная', T && T.get() === 'dark', T && T.get());

/* =====================================================================
   3. ПЕРЕКЛЮЧЕНИЕ ТЕМ
   ===================================================================== */
section('3. Переключение тёмная ↔ светлая');

const r1 = loadTheme({});
const T1 = r1.sb.ThemeModule;
const html1 = r1.dom.document.documentElement;
const doc1 = r1.dom.document;

check('в тёмной теме data-theme не стоит', html1.getAttribute('data-theme') === null, html1.getAttribute('data-theme'));
check('в тёмной теме светлый <style> не вставлен', !doc1.getElementById('theme-light-css') || doc1.getElementById('theme-light-css').parentNode === null);

T1.apply('light');
check('apply("light") ставит data-theme="light"', html1.getAttribute('data-theme') === 'light', html1.getAttribute('data-theme'));
check('get() = light', T1.get() === 'light', T1.get());

const styleEl = doc1.getElementById('theme-light-css');
check('добавлен <style id="theme-light-css">', !!styleEl);
const cssText = styleEl ? styleEl.textContent : '';
check('в стиле есть селектор :root[data-theme="light"]', cssText.indexOf(':root[data-theme="light"]') >= 0);

T1.apply('dark');
check('apply("dark") снимает data-theme', html1.getAttribute('data-theme') === null, html1.getAttribute('data-theme'));
check('style светлой темы удалён', !doc1.getElementById('theme-light-css') || doc1.getElementById('theme-light-css').parentNode === null);
check('get() = dark', T1.get() === 'dark', T1.get());

T1.toggle();
check('toggle() включает светлую', T1.get() === 'light' && html1.getAttribute('data-theme') === 'light');
T1.toggle();
check('toggle() возвращает тёмную', T1.get() === 'dark' && html1.getAttribute('data-theme') === null);

T1.set('светлая');
check('мусор в set() → тёмная', T1.get() === 'dark', T1.get());
T1.set(null);
check('set(null) не роняет модуль', T1.get() === 'dark');

/* =====================================================================
   4. CSS ПЕРЕОПРЕДЕЛЯЕТ КАЖДУЮ ПЕРЕМЕННУЮ
   ===================================================================== */
section('4. Светлая тема переопределяет КАЖДУЮ переменную темы');

T1.apply('light');
const lightCss = T1._css();
const missing = themeVars.filter((v) => !new RegExp('--' + v + '\\s*:').test(lightCss));
check('все ' + themeVars.length + ' переменных переопределены', missing.length === 0, missing);

const defined = T1._vars();
const extra = defined.filter((v) => themeVars.indexOf(v) < 0);
check('модуль объявляет те же имена', defined.length >= themeVars.length, { defined, extra });

// Контраст: светлый фон, тёмный текст
check('--bg светлый', /--bg\s*:\s*#[ef]/i.test(lightCss), (lightCss.match(/--bg\s*:[^;]+/) || [''])[0]);
check('--text тёмный', /--text\s*:\s*#[0-3]/i.test(lightCss), (lightCss.match(/--text\s*:[^;]+/) || [''])[0]);
check('--amber сохранён (янтарь, но темнее)', /--amber\s*:\s*#[89a-f][0-9a-f]/i.test(lightCss), (lightCss.match(/--amber\s*:[^;]+/) || [''])[0]);
check('границы видны (--line не белый)', /--line\s*:\s*#[c-f]/i.test(lightCss), (lightCss.match(/--line\s*:[^;]+/) || [''])[0]);

/* =====================================================================
   5. ХРАНЕНИЕ
   ===================================================================== */
section('5. Выбор сохраняется (state.modules.theme.mode и localStorage)');

const r2 = loadTheme({});
const T2 = r2.sb.ThemeModule;
T2.apply('light');
check('state.modules.theme.mode = light', r2.sb.state && r2.sb.state.modules && r2.sb.state.modules.theme && r2.sb.state.modules.theme.mode === 'light',
  r2.sb.state && r2.sb.state.modules);
check('в localStorage записан выбор', r2.sb.localStorage.getItem('axiom_theme') === 'light', r2.sb.localStorage.getItem('axiom_theme'));
check('вызван saveState()', (r2.sb.__saved || 0) >= 1, r2.sb.__saved);

// Перезагрузка приложения: state пришёл с сервера/из памяти — тема встаёт сама
const r3 = loadTheme({ modules: { theme: { mode: 'light' } } });
check('после перезагрузки тема берётся из state',
  r3.sb.ThemeModule.get() === 'light' && r3.dom.document.documentElement.getAttribute('data-theme') === 'light',
  r3.sb.ThemeModule.get());

const r4 = loadTheme({ modules: { theme: { mode: 'мусор' } } });
check('мусор в state.modules.theme → тёмная без падения', r4.sb.ThemeModule.get() === 'dark' && r4.error === null);

check('normalizeState({mode:"light"})', T.normalizeState({ mode: 'light' }).mode === 'light');
check('normalizeState(null) → dark', T.normalizeState(null).mode === 'dark');
check('normalizeState("мусор") → dark', T.normalizeState('мусор').mode === 'dark');
check('normalizeState([]) → dark', T.normalizeState([]).mode === 'dark');

/* =====================================================================
   6. ПЕРЕКЛЮЧАТЕЛЬ
   ===================================================================== */
section('6. render() и монтирование переключателя');

const html = T2.render();
check('render() возвращает непустую разметку', typeof html === 'string' && html.length > 40);
check('в переключателе написано «ТЕМА»', html.indexOf('ТЕМА') >= 0);
check('есть SVG-иконка', html.indexOf('<svg') >= 0 && html.indexOf('</svg>') > 0);
check('есть role="switch"', html.indexOf('role="switch"') >= 0);
check('есть data-act="theme-toggle" (клик ловится)', html.indexOf('data-act="theme-toggle"') >= 0);

T2.apply('light');
const htmlLight = T2.render();
check('в светлой теме подпись «СВЕТЛАЯ»', htmlLight.indexOf('СВЕТЛАЯ') >= 0);
T2.apply('dark');
const htmlDark = T2.render();
check('в тёмной теме подпись «ТЁМНАЯ»', htmlDark.indexOf('ТЁМНАЯ') >= 0);

const r5 = loadTheme({});
const host = makeEl('div');
const mounted = r5.sb.ThemeModule.mount(host);
check('mount(host) возвращает элемент переключателя', !!mounted, mounted && mounted.id);
check('переключатель вставлен в host', host._html.indexOf('theme-switch') >= 0, host._html.slice(0, 120));

/* =====================================================================
   7. МУСОРНЫЙ STATE — render() НЕ БРОСАЕТ
   ===================================================================== */
section('7. render() не бросает на мусорном state');

const STATES = [
  ['пустой state', {}],
  ['modules: null', { modules: null }],
  ['modules: строка', { modules: 'мусор' }],
  ['modules.theme: null', { modules: { theme: null } }],
  ['state = null', null],
  ['state = строка', 'мусор'],
];
for (const [name, st] of STATES) {
  const r = loadTheme(st);
  let threw = null;
  let out = '';
  try {
    out = r.sb.ThemeModule.render();
    r.sb.ThemeModule.apply('light');
    r.sb.ThemeModule.toggle();
    r.sb.ThemeModule.toggle();
    r.sb.ThemeModule.normalizeState(st);
  } catch (e) {
    threw = e && e.message;
  }
  check('state ' + name + ': загрузка без ошибки', r.error === null, r.error && r.error.message);
  check('state ' + name + ': render+apply не бросили', threw === null && typeof out === 'string' && out.length > 0, threw);
}

/* =====================================================================
   8. НЕТ ВНЕШНИХ РЕСУРСОВ
   ===================================================================== */
section('8. Без внешних ресурсов');

const src = readSrc('theme.js');
check('нет http:// и https://', !/https?:\/\//.test(src), (src.match(/https?:\/\/[^\s"']*/g) || []).slice(0, 3));
check('нет <img src', src.indexOf('<img') < 0);
check('нет eval / new Function / document.write', !/\beval\s*\(/.test(src) && !/new\s+Function\s*\(/.test(src) && !/document\.write/.test(src));
check('есть "use strict"', /"use strict";/.test(src));
check('это IIFE', /^\(function\s*\(\)\s*\{/m.test(src) && /}\)\(\);\s*$/.test(src));
check('нет @import и url( в CSS', !/@import/.test(src) && !/url\(/.test(src));
check('react/prefers-reduced-motion учтён', /prefers-reduced-motion/.test(src));

/* =====================================================================
   9. ЧИСТОТА ФАЙЛА
   ===================================================================== */
section('9. Файл в UTF-8 без BOM, переводы строк LF');

const raw = fs.readFileSync(path.join(JS_DIR, 'theme.js'));
check('нет BOM', !(raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf));
check('нет CRLF', raw.indexOf(0x0d) < 0);
check('файл непустой', raw.length > 5000, raw.length);

/* =====================================================================
   ИТОГ
   ===================================================================== */
console.log('\n' + '-'.repeat(58));
console.log('проверок пройдено: ' + passes + ', провалено: ' + failures);
if (failures) {
  console.log('ПРОБЛЕМ: ' + failures);
  process.exit(1);
}
console.log('СВЕТЛАЯ ТЕМА (check_theme.js): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ');
