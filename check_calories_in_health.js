/*
 * Проверка: калории и вода переехали из «Финансов» в «Здоровье» (вкладка
 * ДАННЫЕ), панели больше не дублируются на всех вкладках, счётчик воды
 * один. Скрипт поднимает настоящие js/calories.js и js/health2.js в общем
 * фейковом документе, собранном ПО ЖИВОЙ разметке index.html:
 *
 *   #view-finance  → только <div id="finance-panel"></div>
 *   #view-health   → слоты <div hidden data-h2tab-slot="…"> с профилем,
 *                    ЖЁЛ и <div id="calories-panel"></div> в слоте «data»
 *
 * Проверяем:
 *   * калории рисуются в слоте ДАННЫЕ здоровья и их нет в финансах;
 *   * слоты показываются только у активной подвкладки (п.6 — дубли);
 *   * в «Здоровье → ДАННЫЕ» есть плитка «КАЛОРИИ» с нормой и съеденным;
 *   * вода — ОДИН счётчик: state.modules.calories.water [{d, ml}], плитка
 *     и кнопки здоровья и калорий меняют одно и то же значение;
 *   * повторный render() не размножает разметку.
 *
 * Запуск: node check_calories_in_health.js   (из life-os-backend)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS_DIR = path.join(__dirname, '..', 'life-os-frontend', 'js');

let passed = 0;
const failures = [];

function check(name, ok, detail) {
  if (ok) {
    passed++;
    console.log('  ok   ' + name + (detail === undefined ? '' : '  -> ' + JSON.stringify(detail)));
  } else {
    failures.push(name);
    console.log('  FAIL ' + name + (detail === undefined ? '' : '  -> ' + JSON.stringify(detail)));
  }
}

function section(title) {
  console.log('\n-- ' + title + ' ' + '-'.repeat(Math.max(4, 66 - title.length)));
}

/* ------------------------------------------------------------ фейковый DOM */

function makeEl(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    children: [],
    parentNode: null,
    style: { setProperty() {}, removeProperty() {} },
    dataset: {},
    attributes: {},
    _html: '',
    textContent: '',
    value: '',
    id: '',
    title: '',
    hidden: false,
    disabled: false,
    checked: false,
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 0,
    offsetWidth: 0,
    offsetHeight: 0,
    __listeners: {},
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v == null ? '' : v); this.textContent = ''; },
    get firstChild() { return this.children[0] || null; },
    get lastChild() { return this.children[this.children.length - 1] || null; },
    /* classList — настоящий Set, чтобы .on/.h-hidden вели себя как в браузере */
    get classList() {
      if (!el.__cls) {
        const set = new Set();
        el.__cls = {
          add(c) { set.add(String(c)); },
          remove(c) { set.delete(String(c)); },
          toggle(c, force) {
            const on = force === undefined ? !set.has(String(c)) : !!force;
            if (on) set.add(String(c)); else set.delete(String(c));
            return on;
          },
          contains(c) { return set.has(String(c)); },
          item() { return null; },
          get length() { return set.size; },
        };
      }
      return el.__cls;
    },
    getBoundingClientRect() {
      return { top: 0, left: 0, right: 320, bottom: 100, width: 320, height: 100, x: 0, y: 0 };
    },
    appendChild(c) {
      if (!c || typeof c !== 'object') return c;
      if (c.parentNode) c.parentNode.removeChild(c);
      this.children.push(c);
      c.parentNode = this;
      return c;
    },
    insertBefore(c, ref) {
      if (!c || typeof c !== 'object') return c;
      if (c.parentNode) c.parentNode.removeChild(c);
      const at = ref ? this.children.indexOf(ref) : -1;
      if (at < 0) this.children.push(c); else this.children.splice(at, 0, c);
      c.parentNode = this;
      return c;
    },
    removeChild(c) {
      const at = this.children.indexOf(c);
      if (at >= 0) this.children.splice(at, 1);
      if (c && c.parentNode === this) c.parentNode = null;
      return c;
    },
    remove() { if (this.parentNode) this.parentNode.removeChild(this); },
    replaceWith() {},
    setAttribute(k, v) {
      this.attributes[k] = String(v);
      if (k === 'id') this.id = String(v);
      if (k === 'hidden') this.hidden = true;
    },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
    removeAttribute(k) { delete this.attributes[k]; if (k === 'hidden') this.hidden = false; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k); },
    addEventListener(type, fn) { (this.__listeners[type] = this.__listeners[type] || []).push(fn); },
    removeEventListener() {},
    dispatchEvent(ev) {
      const list = this.__listeners[(ev && ev.type) || ''] || [];
      list.forEach((fn) => { try { fn(ev); } catch (e) { /* тихо */ } });
      return true;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    contains(n) { let c = n; while (c) { if (c === el) return true; c = c.parentNode; } return false; },
    focus() {}, blur() {}, click() {}, scrollIntoView() {},
    insertAdjacentHTML(pos, html) { this._html += String(html || ''); },
    getContext() { return null; },
    toDataURL() { return 'data:,'; },
    getElementsByTagName() { return []; },
    cloneNode() { return makeEl(tag); },
  };
  return el;
}

function walk(node, fn) {
  if (!node) return;
  fn(node);
  (node.children || []).forEach((c) => walk(c, fn));
}

function slot(tagSlot, children) {
  const d = makeEl('div');
  d.setAttribute('data-h2tab-slot', tagSlot);
  d.setAttribute('hidden', '');
  (children || []).forEach((c) => d.appendChild(c));
  return d;
}

function byId(id) { const d = makeEl('div'); d.id = id; return d; }

function makeDom() {
  const head = makeEl('head');
  const body = makeEl('body');
  const sections = {};

  /* «Финансы»: только #finance-panel — калорий здесь больше нет */
  const finance = makeEl('section');
  finance.id = 'view-finance';
  finance.className = 'view';
  finance.appendChild(byId('finance-panel'));
  body.appendChild(finance);
  sections.finance = finance;

  /* «Здоровье»: слоты live-разметки, как в index.html */
  const health = makeEl('section');
  health.id = 'view-health';
  health.className = 'view';

  const sleepSlot = slot('sleep', [byId('sleep-readout'), byId('sleep-list')]);
  const sleepSlot2 = slot('sleep', [byId('bp-count'), byId('bp-dashboard'), byId('bp-chart'), byId('bp-list')]);
  const dataSlot = slot('data', [byId('health-status'), byId('h-sex'), byId('h-age'), byId('h-height'), byId('h-weight'), byId('bmi-readout')]);
  const lungSlot = slot('data', [byId('lung-readout')]);
  const calSlot = slot('data', [byId('calories-panel')]);
  /* наша панель health2 — её создаёт/находит модуль */
  const health2Panel = byId('health2-panel');

  health.appendChild(health2Panel);
  health.appendChild(sleepSlot);
  health.appendChild(dataSlot);
  health.appendChild(lungSlot);
  health.appendChild(sleepSlot2);
  health.appendChild(calSlot);
  const historySlot = makeEl('div');
  historySlot.setAttribute('data-h2tab-slot', 'history');
  health.appendChild(historySlot);
  body.appendChild(health);
  sections.health = health;

  ['home', 'vocab', 'reports'].forEach((v) => {
    const sec = makeEl('section');
    sec.id = 'view-' + v;
    sec.className = 'view';
    body.appendChild(sec);
    sections[v] = sec;
  });

  const document = {
    readyState: 'complete',
    head,
    body,
    documentElement: makeEl('html'),
    createElement: makeEl,
    createTextNode: (t) => ({ nodeValue: String(t), textContent: String(t) }),
    createDocumentFragment: () => makeEl('fragment'),
    getElementById(id) {
      let found = null;
      walk(body, (n) => { if (!found && n.id === id) found = n; });
      if (!found) walk(head, (n) => { if (!found && n.id === id) found = n; });
      return found;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener(type, fn) {
      (document.__listeners[type] = document.__listeners[type] || []).push(fn);
    },
    removeEventListener() {},
    dispatchEvent(ev) {
      const list = document.__listeners[(ev && ev.type) || ''] || [];
      list.forEach((fn) => { try { fn(ev); } catch (e) { /* тихо */ } });
      return true;
    },
    __listeners: {},
    execCommand() { return false; },
    getSelection() { return null; },
  };
  return { document, head, body, sections, health2Panel, calSlot, dataSlot, sleepSlot, sleepSlot2 };
}

function makeSandbox(dom, state) {
  const sandbox = {
    document: dom.document,
    console: { log() {}, warn(...a) { (sandbox.__warns = sandbox.__warns || []).push(a.map(String).join(' ')); }, error() {}, info() {}, debug() {} },
    setTimeout: (fn) => { if (typeof fn === 'function') { try { fn(); } catch (e) { /* тихо */ } } return 0; },
    clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
    requestAnimationFrame(fn) { if (typeof fn === 'function') { try { fn(0); } catch (e) { /* тихо */ } } return 0; },
    cancelAnimationFrame() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { userAgent: 'node', language: 'ru' },
    location: { origin: 'https://example.test', href: 'https://example.test/' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(type, fn) { (sandbox.__listeners[type] = sandbox.__listeners[type] || []).push(fn); },
    removeEventListener() {},
    dispatchEvent(ev) {
      const list = sandbox.__listeners[(ev && ev.type) || ''] || [];
      list.forEach((fn) => { try { fn(ev); } catch (e) { /* тихо */ } });
      return true;
    },
    __listeners: {},
    Event: function (type) { this.type = String(type); },
    CustomEvent: function (type, opts) { this.type = String(type); this.detail = opts && opts.detail; },
    Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error, TypeError,
    Promise, Map, Set, Symbol, parseInt, parseFloat, isFinite, isNaN,
    encodeURIComponent, decodeURIComponent, Intl, Uint8Array, ArrayBuffer,
    alert() {}, confirm: () => true, prompt: () => '',
    CSS: { supports: () => false, escape: (s) => String(s) },
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    FileReader: function () { this.readAsDataURL = function () {}; },
    Image: function () { this.onload = null; this.src = ''; },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  sandbox.state = state;
  sandbox.saveState = function () { sandbox.__saved = (sandbox.__saved || 0) + 1; };
  sandbox.showToast = function () { sandbox.__toasts = (sandbox.__toasts || 0) + 1; };
  sandbox.escHtml = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  sandbox.todayKey = function () { return '03.12.2026'; };
  sandbox.todayIso = function () { return '2026-12-03'; };
  sandbox.isoDate = function () { return '2026-12-03'; };
  sandbox.switchView = function () {};
  sandbox.renderAll = function () {};
  sandbox.renderHealth = function () {};
  sandbox.playSoftClick = function () {};
  sandbox.burstParticles = function () {};
  sandbox.sleepStats = function () { return {}; };
  sandbox.sleepDuration = function () { return 8; };
  sandbox.calcBmi = function () { return null; };
  sandbox.bmiCategory = function () { return ''; };
  sandbox.bpCategory = function () { return ''; };
  sandbox.PILLARS = [{ id: 'mind', short: 'РАЗУМ', ru: 'Разум' }];
  vm.createContext(sandbox);
  return sandbox;
}

function loadInto(sb, name) {
  const src = fs.readFileSync(path.join(JS_DIR, name + '.js'), 'utf8');
  vm.runInContext(src, sb, { filename: name + '.js' });
}

function freshState() {
  return {
    username: 'ТЕСТ', streak: 0,
    stats: { mind: { xp: 0 }, body: { xp: 0 }, inner_state: { xp: 0 },
             career: { xp: 0 }, connections: { xp: 0 } },
    health: { sex: 'm', age: '30', height: '180', weight: '80', lung: null },
    bpLog: [], sleepLog: [], records: {}, recordHistory: [],
    interests: [], work: '',
    quests: { date: '', done: [], claimed: false },
    achievements: [], courseProgress: {}, watchedVideos: {},
    modules: {},
  };
}

/* health2 читает даты через dateKey(new Date()), календарь — через todayKey */
function loadBoth(state) {
  const dom = makeDom();
  const sb = makeSandbox(dom, state);
  const errs = [];
  try { loadInto(sb, 'calories'); } catch (e) { errs.push('calories: ' + e.message); }
  try { loadInto(sb, 'health2'); } catch (e) { errs.push('health2: ' + e.message); }
  return { dom, sb, errs, C: sb.window.CaloriesModule, H: sb.window.Health2Module };
}

function panelHtml(dom) {
  const p = dom.document.getElementById('health2-panel');
  return p ? String(p.innerHTML) : '';
}

function calHtml(dom) {
  const p = dom.document.getElementById('calories-panel');
  return p ? String(p.innerHTML) : '';
}

function slotVisible(el) {
  return !el.hidden && el.classList.contains('on');
}

/* ==================================================================== 1 */

section('1. Модули грузятся и рисуют');
const main = loadBoth(freshState());
/* «сегодня» по часам обоих модулей: здоровье берёт dateKey(new Date()),
   калории — window.todayIso(); в проверках фиксируем одну дату. */
const TODAY = main.sb.window.todayIso();
check('калории.js и health2.js грузятся без исключений', main.errs.length === 0, main.errs);
check('API CaloriesModule выставлен', !!(main.C && typeof main.C.render === 'function'));
check('API Health2Module выставлен', !!(main.H && typeof main.H.render === 'function'));
try { main.C.render(); } catch (e) { check('calories render() не бросает', false, e.message); }
try { main.H.render(); } catch (e) { check('health2 render() не бросает', false, e.message); }
check('здоровье нарисовало разметку', panelHtml(main.dom).length > 200, panelHtml(main.dom).length);

/* ==================================================================== 2 */

section('2. Калории живут в «Здоровье», а не в «Финансах»');
{
  const fin = main.dom.document.getElementById('finance-panel');
  check('в #finance-panel нет разметки калорий',
        !/cal-|КАЛОРИИ И ВОДА/.test(String(fin.innerHTML)) && fin.children.length === 0,
        fin.children.length);
  const cp = main.dom.document.getElementById('calories-panel');
  check('#calories-panel внутри слота ДАННЫЕ здоровья',
        !!(cp && cp.parentNode === main.dom.calSlot && main.dom.sections.health.contains(cp)),
        cp && cp.parentNode && cp.parentNode.getAttribute('data-h2tab-slot'));
  check('калории нарисованы в #calories-panel', /cal cal-root/.test(calHtml(main.dom)), calHtml(main.dom).length);
}

/* ==================================================================== 3 */

section('3. «Здоровье → ДАННЫЕ»: плитка калорий и вода');
{
  const html = panelHtml(main.dom);
  check('есть плитка «КАЛОРИИ»', /КАЛОРИИ/.test(html));
  check('на плитке видна норма или съеденное в ккал', /ккал/.test(html));
  check('есть блок воды', /ВОДА/.test(html));
  const cal = main.sb.state.modules && main.sb.state.modules.calories;
  check('вода хранится одной записью state.modules.calories.water',
        !!cal && Array.isArray(cal.water), cal && Object.keys(cal).slice(0, 6));
  check('health2 не завёл второй массив воды в modules.health2',
        !(main.sb.state.modules.health2 && Array.isArray(main.sb.state.modules.health2.water)));
}

section('4. Счётчик воды не дублируется на вкладке');
{
  const html = panelHtml(main.dom);
  const count = (html.match(/ВОДА СЕГОДНЯ/g) || []).length;
  check('блок «ВОДА СЕГОДНЯ» встречается один раз', count === 1, count);
  const add = (html.match(/data-act="hwater"/g) || []).length;
  check('кнопки воды плюс/минус объявлены по одному разу', add === 2, add);
  const calCount = (calHtml(main.dom).match(/data-act="water-add"/g) || []).length;
  check('в калориях кнопок воды нет (они в здоровье)', calCount === 0, calCount);
  const calCard = (calHtml(main.dom).match(/ВОДА · СЕГОДНЯ/g) || []).length +
                  (calHtml(main.dom).match(/ВОДА ЗА СЕГОДНЯ/g) || []).length;
  check('в калориях ровно две строки-сводки о воде (плитка + карточка)', calCard === 2, calCard);
}

/* ==================================================================== 5 */

section('5. Панели не дублируются на вкладках (п.6)');
{
  const r = main;
  const html = panelHtml(r.dom);
  const panes = (html.match(/data-h2-tab="/g) || []).length;
  check('в панели ровно одна подвкладка', panes === 1, panes);
  check('нет четырёх разделов сразу (data-h2tab-pane)', !/data-h2tab-pane=/.test(html));
  check('на ДАННЫХ нет формы давления', html.indexOf('data-bpin="sys"') < 0);
  check('на ДАННЫХ нет фильтров истории', html.indexOf('data-act="hhist"') < 0);
  check('слот ДАННЫЕ виден', slotVisible(r.dom.dataSlot));
  check('слот СОН скрыт', !slotVisible(r.dom.sleepSlot) && !slotVisible(r.dom.sleepSlot2));
  check('слот с калориями виден', slotVisible(r.dom.calSlot));
  try { r.H._live.go('SLEEP'); } catch (e) { check('переключение на СОН не бросает', false, e.message); }
  check('после клика «СОН» скрыт слот калорий', !slotVisible(r.dom.calSlot));
  check('после клика «СОН» виден слот сна', slotVisible(r.dom.sleepSlot));
  const sleepHtml = panelHtml(r.dom);
  check('на СНЕ нет плитки профиля из ДАННЫХ', sleepHtml.indexOf('data-h2subcard="data"') < 0);
  try { r.H._live.go('DATA'); } catch (e) { check('возврат на ДАННЫЕ не бросает', false, e.message); }
  check('вернулись на ДАННЫЕ: слот калорий снова виден', slotVisible(r.dom.calSlot));
}

/* ==================================================================== 6 */

section('6. Повторный render() не размножает разметку');
{
  const before = panelHtml(main.dom).length;
  try { main.H.render(); main.H.render(); } catch (e) { check('повторный render() не бросает', false, e.message); }
  const after = panelHtml(main.dom).length;
  check('размер разметки не вырос после двух render()', after === before, [before, after]);
  const panes = (panelHtml(main.dom).match(/data-h2-tab="/g) || []).length;
  check('подвкладка в разметке по-прежнему одна', panes === 1, panes);
  const ids = (panelHtml(main.dom).match(/id="kb-result"/g) || []).length;
  check('поле результата разбора одно', ids <= 1, ids);
}

/* ==================================================================== 7 */

section('7. Одна вода на два модуля: читаем и пишем оба');
{
  const st = freshState();
  const r = loadBoth(st);
  const cal = r.sb.state.modules.calories;
  r.H.render(); /* модуль сам нормализовал state */
  /* Калории берут день через todayKey() -> window.todayIso(), здоровье —
     через dateKey(new Date()). В жизни оба дают СЕГОДНЯ; в стенде todayIso
     подменён, поэтому для этого блока возвращаем настоящую дату. */
  r.sb.window.todayIso = function () { return realDay; };
  const realDay = (function () {
    const d = new Date();
    const p = (n) => (n < 10 ? '0' : '') + n;
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  })();
  cal.water = [{ d: realDay, ml: 750 }];
  let err = null;
  try { r.H.render(); } catch (e) { err = e; }
  check('health2.render() с водой не бросает', err === null, err && err.message);
  const html = panelHtml(r.dom);
  /* waterOf идёт по дням через сегодняшнюю дату обоих модулей */
  const waterStr = String(cal.water.map((w) => w.d + ':' + w.ml));
  check('вода 750 мл лежит по сегодняшней дате', /:750/.test(waterStr), waterStr);
  check('health2 показывает 3 стакана из 8', /3\s*\/\s*8/.test(html),
        (html.match(/.{0,60}3 \/ 8.{0,60}/) || [''])[0]);
  check('вода осталась массивом [{d, ml}]', Array.isArray(cal.water) && cal.water[0].ml === 750, cal.water);

  /* клик «+ СТАКАН» в здоровье — пишет в общий источник калорий */
  const handler = r.dom.health2Panel.__listeners.click && r.dom.health2Panel.__listeners.click[0];
  if (typeof handler === 'function') {
    handler({ target: { getAttribute(n) { return n === 'data-act' ? 'hwater' : (n === 'data-d' ? '1' : null); }, parentNode: null } });
  }
  const afterAdd = (cal.water.find((w) => w.d === realDay) || {}).ml;
  check('клик в здоровье добавил стакан в общий счётчик (1000 мл)', afterAdd === 1000, afterAdd);

  /* тот же счётчик через API калорий */
  const back = r.C.addWater(realDay, -250);
  check('calories.addWater возвращает объём (750 мл)', back === 750, back);
  check('калории знают тот же объём воды (750 мл)', r.C.waterOf(realDay) === 750, r.C.waterOf(realDay));
  try { r.C.render(); } catch (e) { check('calories.render() не бросает', false, e.message); }
  const html2 = calHtml(r.dom);
  check('калории показывают тот же счётчик (750 мл, 3 из 8)',
        /750/.test(html2) && /3 из 8/.test(html2),
        (html2.match(/.{0,60}(750|стакан).{0,60}/) || [''])[0]);
  check('по-прежнему одна запись воды', cal.water.length === 1, cal.water);
}

/* ==================================================================== итог */

console.log('');
if (process.env.H2DEBUG) {
  const r = loadBoth(freshState());
  r.H.render();
  const p = panelHtml(r.dom);
  const at = p.indexOf('ВОДА СЕГОДНЯ');
  console.log('warns:', JSON.stringify(r.sb.__warns || []));
  console.log('length:', p.length, 'water card at:', at);
  console.log(p.slice(Math.max(0, at - 200), at + 900));
}

if (failures.length) {
  console.log('ПРОВАЛЕНО ' + failures.length + ' из ' + (passed + failures.length));
  failures.forEach((f) => console.log('  - ' + f));
  process.exit(1);
}
console.log('КАЛОРИИ И ВОДА В ЗДОРОВЬЕ: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (' + passed + ')');
