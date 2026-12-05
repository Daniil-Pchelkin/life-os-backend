'use strict';
/* =====================================================================
   check_course_svg.js — проверка js/course_icons.js
   -------------------------------------------------
   Что проверяем:
     1. Все курсы из index.html (COURSES) получают свою иконку.
     2. SVG в иконках валидный (парный тег, замкнутые атрибуты, viewBox).
     3. Нет внешних ресурсов: ни http(s)://, ни <img>, ни url(), ни @import.
     4. В CSS есть @keyframes и уважение к prefers-reduced-motion.
     5. Публичный API CourseIcons на месте, css() стабилен, injectCss() вставляет <style>.
     6. Мусорные id/статусы/проценты не роняют модуль.
     7. Файл в UTF-8 без BOM, переводы строк LF.
   Запуск: node check_course_svg.js (из папки life-os-backend)
   ===================================================================== */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FRONT_DIR = 'C:/Users/Daniil/Games/TelegramProject/life-os-frontend';
const JS_DIR = path.join(FRONT_DIR, 'js');
const ICONS_FILE = path.join(JS_DIR, 'course_icons.js');
const INDEX_FILE = path.join(FRONT_DIR, 'index.html');

let failures = 0;
let passes = 0;

function check(name, cond, detail) {
  if (cond) {
    passes++;
    console.log('  ok   ' + name);
  } else {
    failures++;
    console.log('  FAIL ' + name + (detail === undefined ? '' : ' -> ' + JSON.stringify(detail)));
  }
}

function section(title) {
  console.log('\n=== ' + title + ' ===');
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
    insertAdjacentHTML(pos, html) { this._html += String(html); },
    replaceChildren() { this.children.length = 0; this._html = ''; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
  };
  return el;
}

function makeDom() {
  const head = makeEl('head');
  const body = makeEl('body');
  const html = makeEl('html');
  const doc = {
    head,
    body,
    documentElement: html,
    readyState: 'complete',
    createElement: makeEl,
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    getElementById(id) {
      const find = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (let i = 0; i < (node.children || []).length; i++) {
          const r = find(node.children[i]);
          if (r) return r;
        }
        return null;
      };
      return find(head) || find(body);
    },
    getElementsByTagName(tag) {
      const t = String(tag).toLowerCase();
      if (t === 'head') return [head];
      if (t === 'body') return [body];
      return [];
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
  };
  return { document: doc, head, body, html };
}

function makeSandbox(dom) {
  const sandbox = {
    document: dom.document,
    console: { log() {}, warn() {}, error() {} },
    setTimeout(fn) { return 0; },
    clearTimeout() {},
    navigator: { userAgent: 'check' },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  return sandbox;
}

function loadIcons() {
  const dom = makeDom();
  const sb = makeSandbox(dom);
  let error = null;
  try {
    vm.runInContext(fs.readFileSync(ICONS_FILE, 'utf8'), sb, { filename: 'course_icons.js' });
  } catch (e) {
    error = e;
  }
  return { sb, dom, error };
}

/* ---------------- 1. id курсов из index.html ---------------- */

section('1. Курсы из index.html и иконки');

const htmlSrc = fs.readFileSync(INDEX_FILE, 'utf8');

// COURSES объявлен как массив объектов; id у курсов вида c_xxx — вытаскиваем
// все id внутри блока COURSES, не полагаясь на полный парсинг 2.8 МБ.
const coursesStart = htmlSrc.indexOf('const COURSES = [');
check('блок COURSES найден в index.html', coursesStart > 0);
const coursesBlock = htmlSrc.slice(coursesStart, coursesStart + 400000);
const idRe = /\bid:\s*"(c_[a-z0-9_]+)"/g;
const courseIds = [];
let m;
while ((m = idRe.exec(coursesBlock))) {
  if (courseIds.indexOf(m[1]) < 0) courseIds.push(m[1]);
}
check('курсы найдены (>= 30)', courseIds.length >= 30, courseIds.length);
console.log('       курсов: ' + courseIds.length);

const r = loadIcons();
check('course_icons.js загружается без ошибки', r.error === null, r.error && r.error.message);
const CI = r.sb.CourseIcons;

/* ---------------- 2. API ---------------- */

section('2. window.CourseIcons и его API');

check('window.CourseIcons объявлен', !!CI);
check('есть forCourse', !!CI && typeof CI.forCourse === 'function');
check('есть forStatus', !!CI && typeof CI.forStatus === 'function');
check('есть progressRing', !!CI && typeof CI.progressRing === 'function');
check('есть css', !!CI && typeof CI.css === 'function');
check('есть injectCss', !!CI && typeof CI.injectCss === 'function');
check('window.__MODULES.course_icons = true', r.sb.__MODULES && r.sb.__MODULES.course_icons === true);

/* ---------------- 3. У всех курсов есть иконка ---------------- */

section('3. У каждого курса из index.html есть иконка');

const missing = [];
const badSvg = [];
const seenArt = {};

for (const id of courseIds) {
  let svg = '';
  try {
    svg = CI.forCourse(id);
  } catch (e) {
    badSvg.push(id + ': исключение ' + e.message);
    continue;
  }
  if (typeof svg !== 'string' || svg.length < 40) {
    missing.push(id);
    continue;
  }
  if (svg.indexOf('<svg') < 0 || svg.indexOf('</svg>') < 0) {
    badSvg.push(id + ': нет svg-тегов');
    continue;
  }
  if (svg.indexOf('<path') < 0 && svg.indexOf('<circle') < 0 && svg.indexOf('<rect') < 0) {
    badSvg.push(id + ': нет фигур');
    continue;
  }
  if (svg.indexOf('id="' + id + '"') >= 0) {
    badSvg.push(id + ': id курса не должен попадать в разметку');
  }
  seenArt[svg] = (seenArt[svg] || 0) + 1;
}
check('иконка есть у всех курсов', missing.length === 0, missing);
check('все иконки — корректный SVG с фигурами', badSvg.length === 0, badSvg);

const distinct = Object.keys(seenArt).length;
check('иконки не одинаковые (уникальных ' + distinct + ')', distinct >= courseIds.length - 1, distinct);

/* ---------------- 4. Валидность SVG ---------------- */

section('4. Валидность SVG-разметки');

function svgProblems(html, label) {
  const problems = [];
  const opens = (html.match(/<svg\b/g) || []).length;
  const closes = (html.match(/<\/svg>/g) || []).length;
  if (opens !== closes) problems.push(label + ': <svg> ' + opens + ' против </svg> ' + closes);
  if (html.indexOf('viewBox="0 0 24 24"') < 0) problems.push(label + ': нет viewBox');
  // Каждый атрибут должен быть в кавычках: ="..." с правой кавычкой.
  const attrRe = /\s([a-zA-Z-]+)="([^"]*)"/g;
  let a;
  let attrs = 0;
  while ((a = attrRe.exec(html))) attrs++;
  const strayQuotes = (html.match(/="/g) || []).length;
  if (attrs !== strayQuotes) problems.push(label + ': незакрытые кавычки в атрибутах');
  // У самозакрывающихся тегов нет лишних пробелов перед ?>
  if (/<[a-z]+\s+\/>/.test(html)) problems.push(label + ': пробел перед />');
  return problems;
}

const allProblems = [];
for (const id of courseIds) allProblems.push.apply(allProblems, svgProblems(CI.forCourse(id), id));
for (const st of ['done', 'current', 'locked', 'new']) {
  allProblems.push.apply(allProblems, svgProblems(CI.forStatus(st), 'status:' + st));
}
for (const pct of [0, 12.5, 50, 99, 100]) {
  allProblems.push.apply(allProblems, svgProblems(CI.progressRing(pct), 'ring:' + pct));
}
check('в SVG нет структурных ошибок', allProblems.length === 0, allProblems.slice(0, 5));

const ring = CI.progressRing(50);
check('кольцо прогресса использует stroke-dasharray', ring.indexOf('stroke-dasharray') >= 0);
check('кольцо прогресса использует stroke-dashoffset', ring.indexOf('stroke-dashoffset') >= 0);
check('кольцо прогресса повёрнуто на -90°', ring.indexOf('rotate(-90') >= 0);
const ringFull = CI.progressRing(100);
const ringZero = CI.progressRing(0);
check('при 100% смещение около нуля', /stroke-dashoffset="0(\.0+)?(0)?"/.test(ringFull), ringFull.slice(ringFull.indexOf('stroke-dashoffset'), ringFull.indexOf('stroke-dashoffset') + 40));
check('при 0% смещение равно длине окружности', /stroke-dashoffset="62\.8/.test(ringZero), ringZero.slice(ringZero.indexOf('stroke-dashoffset'), ringZero.indexOf('stroke-dashoffset') + 40));

/* ---------------- 5. Статусы ---------------- */

section('5. Иконки состояний');

const stDone = CI.forStatus('done');
const stCur = CI.forStatus('current');
const stLock = CI.forStatus('locked');
check('done — галочка с анимацией «печати»', stDone.indexOf('ci-status-done') >= 0 && stDone.indexOf('<path d="M5 12.5') >= 0);
check('current — играет и пульсирует', stCur.indexOf('ci-status-current') >= 0);
check('locked — замок', stLock.indexOf('ci-status-locked') >= 0 && stLock.indexOf('<rect') >= 0);
check('статусы различаются', stDone !== stCur && stCur !== stLock);

/* ---------------- 6. CSS ---------------- */

section('6. CSS: @keyframes и prefers-reduced-motion');

const cssText = CI.css();
check('css() возвращает строку', typeof cssText === 'string' && cssText.length > 300);
check('есть @keyframes', cssText.indexOf('@keyframes') >= 0);
check('есть анимация печати галочки', cssText.indexOf('ciStamp') >= 0);
check('есть анимация кольца', cssText.indexOf('ciRingSpin') >= 0);
check('есть prefers-reduced-motion', cssText.indexOf('prefers-reduced-motion') >= 0);
check('css() стабилен между вызовами', CI.css() === CI.css());
check('инъекция стилей вернула true', CI.injectCss() === true);
const styleEl = r.dom.document.getElementById('course-icons-css');
check('в <head> появился <style id="course-icons-css">', !!styleEl);
check('в <style> лежит тот же CSS', !!styleEl && styleEl.textContent === cssText);
check('повторная инъекция не дублирует', CI.injectCss() === true && r.dom.head.children.length === 1, r.dom.head.children.length);

/* ---------------- 7. Нет внешних ресурсов ---------------- */

section('7. Без внешних ресурсов');

const src = fs.readFileSync(ICONS_FILE, 'utf8');
check('нет http:// и https://', src.indexOf('http://') < 0 && src.indexOf('https://') < 0);
check('нет <img', src.toLowerCase().indexOf('<img') < 0);
check('нет url( в CSS', cssText.indexOf('url(') < 0);
check('нет @import', cssText.indexOf('@import') < 0);
check('нет eval / new Function / document.write', src.indexOf('eval(') < 0 && src.indexOf('new Function') < 0 && src.indexOf('document.write') < 0);
check('есть "use strict"', src.indexOf('"use strict"') >= 0);
check('это IIFE', /\(function\s*\(\s*\)\s*\{/.test(src));
check('нет <foreignObject>', src.indexOf('foreignObject') < 0);

/* ---------------- 8. Мусор на входе ---------------- */

section('8. Мусор на входе не роняет модуль');

const junkIds = [null, undefined, '', '   ', 'xxx', 42, {}, [], 'c_<script>', 'c_english"onload="x'];
const junkErrors = [];
for (const j of junkIds) {
  try {
    const out = CI.forCourse(j);
    if (typeof out !== 'string' || out.indexOf('<svg') < 0) junkErrors.push(String(j) + ': не строка svg');
  } catch (e) {
    junkErrors.push(String(j) + ': ' + e.message);
  }
}
check('forCourse(мусор) возвращает валидный запасной вариант', junkErrors.length === 0, junkErrors);

const junkStatus = [null, undefined, '', 'чепуха', 0, {}, []];
const statusErrors = [];
for (const j of junkStatus) {
  try {
    const out = CI.forStatus(j);
    if (typeof out !== 'string' || out.indexOf('<svg') < 0) statusErrors.push(String(j));
  } catch (e) {
    statusErrors.push(String(j) + ': ' + e.message);
  }
}
check('forStatus(мусор) не бросает', statusErrors.length === 0, statusErrors);

const junkPct = [null, undefined, '', 'abc', NaN, -50, 500, {}, [], Infinity];
const pctErrors = [];
for (const j of junkPct) {
  try {
    const out = CI.progressRing(j);
    if (typeof out !== 'string' || out.indexOf('<svg') < 0) pctErrors.push(String(j));
  } catch (e) {
    pctErrors.push(String(j) + ': ' + e.message);
  }
}
check('progressRing(мусор) не бросает', pctErrors.length === 0, pctErrors);
check('progressRing(500) ограничен 100%', CI.progressRing(500).indexOf('Пройдено 100%') >= 0);
check('progressRing(-5) ограничен 0%', CI.progressRing(-5).indexOf('Пройдено 0%') >= 0);
check('progressRing(Infinity) ограничен 100%', CI.progressRing(Infinity).indexOf('Пройдено 100%') >= 0, CI.progressRing(Infinity).slice(0, 120));

/* ---------------- 9. Экранирование ---------------- */

section('9. Ничего чужого не попадает в разметку');

const evil = CI.forCourse('c_evil"><script>alert(1)</script>');
check('id с кавычками не ломает разметку', evil.indexOf('<script>') < 0 && evil.indexOf('alert(1)') < 0, evil.slice(0, 160));
check('полученная разметка по-прежнему валидна', svgProblems(evil, 'evil').length === 0, svgProblems(evil, 'evil'));

/* ---------------- 10. Файл ---------------- */

section('10. Файл в UTF-8 без BOM, переводы строк LF');

const buf = fs.readFileSync(ICONS_FILE);
check('нет BOM', !(buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF));
check('нет CRLF', src.indexOf('\r\n') < 0);
check('файл непустой', src.length > 2000);
check('CSS-переменные темы используются (нет жестких фонов)', cssText.indexOf('var(--') >= 0);

/* ---------------- итог ---------------- */

console.log('\n' + '-'.repeat(58));
console.log('проверок пройдено: ' + passes + ', провалено: ' + failures);
if (failures) {
  console.log('ПРОБЛЕМ: ' + failures);
  process.exit(1);
}
console.log('ИКОНКИ КУРСОВ (check_course_svg.js): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ');
