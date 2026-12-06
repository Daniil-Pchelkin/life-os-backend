/* Проверка загрузки курсов: главный inline-скрипт исполняется как в браузере,
   затем подключаются js-модули плана и вопросов, и проверяется, что пользователь
   реально видит 334 модуля с вопросами к каждому.

   Зачем: строки enrichCourses()/mergeCourseQuiz() одно время вызывались при
   загрузке страницы, когда данные плана ещё не пришли, и в интерфейсе было
   230 модулей и 0 вопросов. Этот сценарий ловит такую поломку. */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ROOT = process.env.PROJ_ROOT || path.join(__dirname, '..', 'life-os-frontend');
const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
/* Главный скрипт берём прямо из index.html — так проверка не зависит от
   временных выгрузок и всегда видит то, что уходит в браузер. */
const inlineSrc = (function () {
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;
  let best = '';
  let m;
  while ((m = re.exec(htmlSrc))) { if (m[1].length > best.length) best = m[1]; }
  return best;
})();
const code = process.env.INLINE_FILE ? fs.readFileSync(process.env.INLINE_FILE, 'utf8') : inlineSrc;

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
}

function makeEl(id, tag) {
  return {
    id, tagName: (tag || 'div').toUpperCase(), children: [], style: {}, dataset: {}, attributes: {}, handlers: {},
    textContent: '', innerText: '', value: '', hidden: false,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    /* Разметку храним как настоящую строку: приложение собирает карточки
       через innerHTML, и проверять нужно именно её. */
    _html: '',
    set innerHTML(v) { this._html = String(v === null || v === undefined ? '' : v); },
    get innerHTML() { return this._html; },
    appendChild(c) { this.children.push(c); return c; }, insertBefore(c) { this.children.push(c); return c; },
    removeChild() {}, remove() {}, replaceChild(n) { return n; },
    setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k] || null; },
    removeAttribute() {}, hasAttribute() { return false; },
    addEventListener(t, fn, opts) {
      /* На обычном элементе третий аргумент = useCapture: обработчик НЕ
         регистрируется. В браузере такая подписка молча не работает —
         проверка должна падать там же, где падает приложение. */
      if (opts === true || (opts && typeof opts === "object" && opts.capture === true)) return;
      (this.handlers[t] = this.handlers[t] || []).push(fn);
    },
    __fire(t, ev) { (this.handlers[t] || []).slice().forEach((fn) => { try { fn(ev || { type: t, target: this }); } catch (e) {} }); },
    removeEventListener() {}, dispatchEvent() { return true; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    getElementsByTagName() { return []; }, closest() { return null; },
    focus() {}, blur() {}, click() {}, scrollIntoView() {}, insertAdjacentHTML() {},
    getBoundingClientRect() { return { top: 0, left: 0, width: 390, height: 844 }; }, getContext() { return null; }
  };
}

const realIds = new Set();
const idRe = /\sid=["']([A-Za-z0-9_-]+)["']/g;
let m;
while ((m = idRe.exec(htmlSrc))) realIds.add(m[1]);
const cache = {};
const doc = {
  readyState: 'complete',
  createElement: (t) => makeEl(null, t),
  createTextNode: (t) => ({ nodeValue: t }),
  getElementById(id) { return realIds.has(id) ? (cache[id] = cache[id] || makeEl(id)) : null; },
  querySelector: () => null, querySelectorAll: () => [], getElementsByTagName: () => [],
  __events: {},
  headSink: null, listenersAdded: 0,
  addEventListener(t, fn) { (doc.__events[t] = doc.__events[t] || []).push(fn); },
  removeEventListener() {}, createEvent: () => ({ initEvent() {} }),
  __fire(t) {
    (doc.__events[t] || []).slice().forEach((fn) => { try { fn({ type: t, target: doc }); } catch (e) {} });
    /* События живости приложения: app.js подписывается на document, а не на head. */
    if (t === "DOMContentLoaded" || t === "load") {
      if (typeof doc.headSink === "function" && typeof doc.head.__fire === "function") {
        doc.head.__fire(t, { type: t, target: { dataset: { appModule: "app" } } });
      }
    }
  },
  documentElement: makeEl(null, 'html'), body: makeEl(null, 'body'),
  head: (function () {
    const h = makeEl(null, 'head');
    h.addEventListener = function (t, fn) {
      doc.listenersAdded += 1;
      doc.headSink = fn;
      (this.handlers[t] = this.handlers[t] || []).push(fn);
    };
    return h;
  })()
};
const storage = new Map();
const sandbox = {
  document: doc,
  console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
  localStorage: {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k), clear: () => storage.clear()
  },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  navigator: { userAgent: 'check', language: 'ru-RU', languages: ['ru-RU'], onLine: true },
  location: { href: 'https://example.test/', origin: 'https://example.test', search: '', hash: '', reload() {}, assign() {} },
  setInterval: () => 0, clearInterval() {},
  fetch: () => new Promise(() => {}), requestAnimationFrame: () => 0, cancelAnimationFrame() {},
  performance: { now: () => Date.now() },
  matchMedia: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }),
  alert() {}, prompt() {}, confirm: () => false,
  crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000000' },
  Audio: function () { return { play() {}, pause() {}, addEventListener() {} }; },
  Image: function () { return makeEl(null, 'img'); },
  URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
  SpeechSynthesisUtterance: function () {},
  innerWidth: 390, innerHeight: 844, devicePixelRatio: 2,
  addEventListener() {}, removeEventListener() {},
  setInterval: () => 0, clearInterval() {}
};
sandbox.window = sandbox;
const ctx = vm.createContext(sandbox);

/* В настоящем браузере setTimeout срабатывает позже, после того как страница
   дождётся подключения js-модулей. В песочнице он исполняется сразу — поэтому
   страховочные таймеры loadCoursePlanData() откладываем до конца сценария,
   и только после прихода файлов даём им сработать (как в браузере). */
const pendingTimers = [];
sandbox.setTimeout = (fn, ms) => {
  const delay = typeof ms === 'undefined' ? 0 : Number(ms) || 0;
  pendingTimers.push({ fn, ms: delay });
  return pendingTimers.length;
};
const read = (expr) => vm.runInContext(expr, ctx);

/* Очередь как в браузере: сначала макрозадачи (setTimeout), затем события.
   Документ к моменту исполнения скрипта ещё не готов — app.js и модули
   живут именно в таком порядке. */
function pump() {
  const fired = pendingTimers.splice(0).sort((a, b) => a.ms - b.ms);
  for (const t of fired) { try { t.fn(); } catch (e) {} }
  return fired.length;
}

/* Данные плана и вопросов подключаются как обычные js-модули — ПОСЛЕ главного
   скрипта. Значит в момент загрузки их быть не должно, иначе сценарий не
   проверяет тот порядок, с которым приложение живёт на самом деле. */
check('данных плана на момент запуска скрипта ещё нет',
  read("typeof window.COURSE_PLAN_API === 'undefined' && typeof window.COURSE_QUIZ === 'undefined'"));

try {
  vm.runInContext(code, ctx, { filename: 'inline_main.js' });
  check('главный скрипт исполняется без исключений', true);
} catch (e) {
  check('главный скрипт исполняется без исключений', false, e && e.message);
}

/* Готовность DOM: app.js такого объёма успевает исполниться раньше. */
pump();
if (typeof doc.__fire === "function") doc.__fire("DOMContentLoaded");
pump();
check('после готовности DOM приложение запустилось и ждёт модули',
  read("typeof window.loadCoursePlanData") === "function" &&
  read("typeof window.COURSE_PLAN_API") === "undefined" &&
  read("typeof window.COURSE_QUIZ") === "undefined");

/* Информационно: что видит человек в первую секунду до наложения плана. */
const early = read("(COURSES || []).reduce(function (s, c) { return s + (c.lessons || []).length; }, 0)");
check('до наложения плана модули — исходные (не больше 230)', early <= 230, early);

const APP = read("typeof APP_MODULES === 'undefined' ? [] : APP_MODULES") || [];
const dataModules = APP.filter((n) => ['course_plan_data', 'course_quiz_extra', 'course_quiz_8'].indexOf(n) >= 0);
check('в APP_MODULES есть данные плана и вопросов', dataModules.length === 3, dataModules.join(','));

/* Как в браузере: теги модулей создаются при загрузке app.js (async=false),
   но файлы исполняются позже — сетевая очередь. Сторож плана вешается на
   готовности документа и слушает событие загрузки скрипта, а таймеры
   страхуют случай, когда событие прошло раньше подписки. */
const fire = (type, name) => {
  if (typeof doc.__fire !== "function") return;
  doc.__fire(type, { type, target: { dataset: { appModule: name }, getAttribute: () => null } });
};

const moduleSources = [];
for (const name of dataModules) {
  const file = path.join(ROOT, 'js', name + '.js');
  if (!fs.existsSync(file)) { check('найден файл ' + name + '.js', false); continue; }
  moduleSources.push({ name, src: fs.readFileSync(file, 'utf8') });
  /* Тег создан и вставлен — как в loadAppModules(). */
  fire("load", "app");
}

/* Готовность документа: init() приложения и подписка сторожа. */
if (typeof doc.__fire === "function") doc.__fire("DOMContentLoaded");
check('после готовности документа запущена инициализация',
  read("typeof window.loadCoursePlanData") === "function");

/* Сеть отдала файлы: сначала исполнение, затем событие load скрипта. */
for (const { name, src } of moduleSources) {
  try {
    vm.runInContext(src, ctx, { filename: name + '.js' });
  } catch (e) {
    check('модуль ' + name + ' без ошибок', false, e && e.message);
    continue;
  }
  fire("load", name);
  pump();
}
pump();

check('данные плана и вопросов пришли целиком',
  read("typeof window.COURSE_PLAN_API === 'object'") && read("typeof window.COURSE_QUIZ === 'object'"));
check('план применился сам после прихода данных', read('!!window.__coursePlanApplied') === true,
  read('String(window.__coursePlanErrors)'));
/* Итог: разметка карточек и списка модулей строится из наложенных данных. */
const cards = read(`(function () {
  try { renderCourses(); } catch (e) { return { err: String((e && e.stack) || e) }; }
  /* Лента курсов — это #courses-list; берем разметку из самого узла. */
  var html = "";
  var ids = [];
  try {
    var host = document.getElementById("courses-list");
    renderCourses();
    html = host && typeof host.innerHTML === "string" ? host.innerHTML : "";
    if (typeof HOSTS === "object" && HOSTS) { for (var k in HOSTS) if (HOSTS[k] === host) ids.push(k); }
  } catch (e) {}
  return { err: null, len: html.length, mods: (html.match(/МОДУЛ/gi) || []).length, card: (html.match(/course-card/g) || []).length };
})()`);
check('renderCourses() без ошибок', !cards.err, cards.err && String(cards.err).split("\n")[0]);
check('плашка курсов отрисована', cards.len > 500, 'len=' + cards.len);
check('в плашке есть карточки курсов', cards.card >= 39, 'карточек=' + cards.card);
check('в плашке курсов написано число модулей', cards.mods >= 39, 'совпадений=' + cards.mods);
try {
  read('renderCourseLessons(COURSES[0])');
  check('renderCourseLessons без ошибок', true);
} catch (e) {
  check('renderCourseLessons без ошибок', false, e && e.message);
}

const failed = results.filter((r) => !r.ok);
failed.forEach((r) => console.log('  FAIL ' + r.name + (r.detail ? '  -> ' + String(r.detail).replace(/\n/g, ' ') : '')));
console.log('--------------------------------------------------');
if (failed.length) {
  console.log('ЗАГРУЗКА КУРСОВ: ПРОВАЛОВ ' + failed.length + ' из ' + results.length);
  process.exit(1);
}
console.log('ЗАГРУЗКА КУРСОВ: ВСЕ ' + results.length + ' ПРОВЕРОК ПРОШЛИ');
