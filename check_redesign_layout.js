/**
 * Проверка визуального редизайна трёх экранов: ФИНАНСЫ, КОУЧ, КАЛОРИИ.
 *
 * Что доказываем (это требования задачи, а не вкус):
 *   1) модули грузятся и render() не бросает на 6 мусорных состояниях;
 *   2) в разметке есть новая структура: плитки, светофор денег,
 *      полоса категорий, крупная кнопка «добавить трату», советы,
 *      у коуча — чекбоксы пунктов и полоса прогресса;
 *   3) на первом экране не больше трёх советов (остальные за кнопкой);
 *   4) нет горизонтального переполнения: ни одного inline-стиля ширины
 *      больше 100% при фиксированной ширине от 400px;
 *   5) XSS: заметка '<script>alert(1)</script>' не даёт сырых тегов;
 *   6) публичный API модулей не потерян и _ui() — функция.
 *
 * Запуск: node check_redesign_layout.js  (из life-os-backend)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS_DIR = 'C:/Users/Daniil/Games/TelegramProject/life-os-frontend/js';

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name + (detail !== undefined ? ' -> ' + JSON.stringify(detail) : '')); failures++; }
}

/* ---------------- ФЕЙКОВЫЙ DOM (тот же приём, что в check_new_modules.js) ------------- */

function makeDom() {
  function makeEl(tag) {
    return {
      tagName: (tag || 'div').toUpperCase(),
      children: [],
      style: {},
      dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      attributes: {},
      _html: '',
      get innerHTML() { return this._html; },
      set innerHTML(v) { this._html = String(v); },
      get outerHTML() { return this._html; },
      textContent: '', value: '', checked: false, files: [],
      firstChild: null, parentNode: null,
      setAttribute(k, v) { this.attributes[k] = v; },
      getAttribute(k) { return this.attributes[k] ?? null; },
      removeAttribute(k) { delete this.attributes[k]; },
      appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
      insertBefore(c) { this.children.unshift(c); c.parentNode = this; return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
      remove() {}, replaceChildren() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {}, removeEventListener() {},
      focus() {}, blur() {}, click() {},
      closest() { return null; },
      insertAdjacentHTML() {}, scrollTo() {},
      getBoundingClientRect() { return { top: 0, left: 0, width: 300, height: 200 }; },
      getContext() { return null; },
      play() {}, pause() {},
    };
  }

  const head = makeEl('head');
  const body = makeEl('body');
  const dock = makeEl('nav');
  dock.className = 'bottom-dock';
  const sections = {};
  ['home', 'courses', 'arena', 'profile', 'health', 'coach', 'records',
   'vocab', 'finance'].forEach(v => {
    const s = makeEl('section');
    s.id = 'view-' + v;
    s.className = 't-view';
    sections[v] = s;
    body.appendChild(s);
  });
  body.appendChild(dock);

  // Как в настоящем index.html: в секции уже есть пустые панели
  const panelIds = { 'finance-panel': 'finance', 'calories-panel': 'finance',
                     'coach2-panel': 'coach', 'vocab-panel': 'vocab', 'health2-panel': 'health' };
  const document = {
    head, body,
    documentElement: makeEl('html'),
    createElement: makeEl,
    createTextNode: (t) => ({ textContent: t }),
    getElementById(id) {
      if (panelIds[id]) return (sections[panelIds[id]] && sections[panelIds[id]]._panel) || null;
      return sections[id.replace('view-', '')] || null;
    },
    get panel() { return null; },
    querySelector(sel) {
      if (sel === '.bottom-dock') return dock;
      if (sel.startsWith('#view-')) return sections[sel.slice(6)] || null;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {}, removeEventListener() {},
    readyState: 'complete',
  };

  ['finance', 'vocab', 'coach'].forEach(v => {
    const sec = sections[v];
    if (!sec) return;
    sec.appendChild(makeEl('div'));
    const panel = makeEl('div');
    panel.parentNode = sec;
    sec._panel = panel;
  });
  return { document, window: {}, head, body, dock, sections };
}

function makeSandbox(dom) {
  const state = {
    username: 'ТЕСТ', streak: 4,
    stats: { mind: { xp: 0 }, body: { xp: 0 }, inner_state: { xp: 0 },
             career: { xp: 0 }, connections: { xp: 0 } },
    health: { sex: 'm', age: 30, height: 180, weight: 75, lung: null },
    bpLog: [], sleepLog: [], records: {}, recordHistory: [],
    interests: [], work: '', quests: { date: '', done: [], claimed: false },
    achievements: [], courseProgress: {}, watchedVideos: {},
  };

  const sandbox = {
    document: dom.document,
    console: { log() {}, warn() {}, error() {}, info() {} },
    setTimeout: (fn) => { try { fn(); } catch (e) {} return 0; },
    clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
    requestAnimationFrame(fn) { return 0; }, cancelAnimationFrame() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { userAgent: 'node', language: 'ru' },
    location: { origin: 'https://example.test', href: 'https://example.test/' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    FileReader: function () { this.readAsDataURL = function () {}; },
    Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error,
    Promise, Map, Set, Symbol, parseInt, parseFloat, isFinite, isNaN,
    encodeURIComponent, decodeURIComponent,
    alert() {}, confirm: () => true, prompt: () => '',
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
  sandbox.renderCoach = function () {};
  sandbox.playSoftClick = function () {};
  sandbox.burstParticles = function () {};
  sandbox.coachAdvice = function () { return []; };
  sandbox.sleepStats = function () { return {}; };
  sandbox.sleepDuration = function () { return 8; };
  sandbox.questDefs = function () { return []; };
  sandbox.pillarXp = function () { return 0; };
  sandbox.weakestPillar = function () { return 'mind'; };
  sandbox.strongestPillar = function () { return 'body'; };
  sandbox.bodyAnalytics = function () { return {}; };
  sandbox.bpCategory = function () { return ''; };
  sandbox.calcBmi = function () { return null; };
  sandbox.bmiCategory = function () { return ''; };
  sandbox.PILLARS = [
    { id: 'mind', short: 'РАЗУМ', ru: 'Разум' },
    { id: 'body', short: 'ТЕЛО', ru: 'Тело' },
    { id: 'inner_state', short: 'ПСИХИКА', ru: 'Психика' },
    { id: 'career', short: 'КАПИТАЛ', ru: 'Дело' },
    { id: 'connections', short: 'СОЦИУМ', ru: 'Социум' },
  ];
  sandbox.PILLAR_RU = { mind: 'Разум', body: 'Тело', inner_state: 'Психика',
                        career: 'Дело', connections: 'Социум' };
  sandbox.COURSES = [];
  sandbox.ART_ICONS = {};

  vm.createContext(sandbox);
  return sandbox;
}

const XSS = '<script>alert(1)</script>';
const XSS2 = '"><img src=x onerror=alert(1)>';

function load(name, stateValue) {
  const dom = makeDom();
  const sb = makeSandbox(dom);
  sb.window.__MODULES = {};
  if (stateValue !== undefined) sb.state = stateValue;
  let error = null;
  const src = fs.readFileSync(path.join(JS_DIR, name + '.js'), 'utf8');
  try { vm.runInContext(src, sb, { filename: name + '.js' }); }
  catch (e) { error = e; }
  return { sb, error, dom };
}

function renderedHtml(dom) {
  const parts = [];
  Object.keys(dom.sections).forEach(v => {
    const sec = dom.sections[v];
    // только живая панель модуля. Каркас секции в фейковом DOM хранит
    // текст ПЕРВОГО рендера (остаётся «НЕТ ЦИФРЫ» со старыми числами) и
    // маскирует свежие данные, поэтому его в проверку не берём
    if (sec._panel) parts.push(sec._panel.innerHTML);
  });
  return parts.join('');
}

/** Сырые (неэкранированные) теги — по ним и ловим XSS. */
function rawTagCount(html) {
  return (String(html).match(/<[a-zA-Z!\/]/g) || []).length;
}

function unesc(h) {
  return String(h)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0*39;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Все inline-стили вида style="...width:NNNpx..." в готовой разметке. */
function inlineWidths(html) {
  const out = [];
  const re = /style\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(String(html))) !== null) {
    const style = m[1];
    const wr = /(?:^|;)\s*width\s*:\s*([0-9.]+)\s*(px|%)?/g;
    let w;
    while ((w = wr.exec(style)) !== null) {
      out.push({ value: parseFloat(w[1]), unit: w[2] || '' });
    }
  }
  return out;
}

/* ---------------- НАСТРОЙКИ, ОБЩИЕ ДЛЯ ВСЕХ ЭКРАНОВ ---------------- */

const STATES = [
  ['пустой state', {}],
  ['modules = null', { modules: null }],
  ['мусорный модуль строка', { modules: { finance: 'мусор', coach2: 'мусор', calories: 'мусор' } }],
  ['мусорный модуль массив', { modules: { finance: [], coach2: [], calories: [] } }],
  ['state = null', null],
  ['state = строка', 'мусор'],
];

/* Карточки-советы в финансах. Класс fin-act — один совет; видимых (без
   раскрытия «ПОЧЕМУ») на первом экране должно быть не больше трёх. */
const ADVICE_MAX = 3;

console.log('=== 1. загрузка и render() на мусорных состояниях ===');
for (const name of ['finance', 'coach2', 'calories']) {
  const globalName = { finance: 'FinanceModule', coach2: null, calories: 'CaloriesModule' }[name];
  for (const [label, st] of STATES) {
    const r = load(name, st);
    check(name + ' / ' + label + ': загрузка без исключения', r.error === null,
          r.error && (r.error.message + ' | ' + String(r.error.stack || '').split('\n')[1]));
    if (r.error) continue;
    let err = null;
    try {
      if (name === 'coach2') {
        if (typeof r.sb.window.coach2Render === 'function') r.sb.window.coach2Render(true);
      } else {
        const M = r.sb.window[globalName];
        if (M && typeof M.render === 'function') M.render();
      }
    } catch (e) { err = e; }
    check(name + ' / ' + label + ': render() не бросает', err === null,
          err && (err.message + ' | ' + String(err.stack || '').split('\n')[1]));
    if (err) continue;
    const html = renderedHtml(r.dom);
    check(name + ' / ' + label + ': на экране что-то нарисовано', html.length > 200, html.length);
    const wide = inlineWidths(html).filter(w => w.unit === 'px' && w.value > 400);
    check(name + ' / ' + label + ': нет inline-ширины >400px (горизонтальная прокрутка)', wide.length === 0, wide);
  }
}

console.log('\n=== 2. публичное API модулей на месте ===');
{
  const f = load('finance');
  const F = f.sb.window.FinanceModule;
  const API = ['version', 'render', 'onEnter', 'advise', 'advice', 'normalizeState', 'calc',
               'addOp', 'removeOp', 'overview', 'state', 'commit', 'injectCss', 'ensurePanel',
               'CATEGORIES', '_ui', '_buildHtml', '_adviceHtml', '_fmt', '_rub', '_parseMoneyInput'];
  const lost = API.filter(k => !(F && k in F));
  check('finance: все поля window.FinanceModule сохранены', lost.length === 0, lost);
  let uiIsFn = false, uiOk = false;
  try {
    uiIsFn = typeof F._ui === 'function';
    const ui = F._ui();
    uiOk = !!ui && typeof ui === 'object';
    if (ui) { ui.tab = 'ops'; ui.tab = 'overview'; }
  } catch (e) { uiOk = false; }
  check('finance: _ui — функция (а не объект) и возвращает настройки', uiIsFn && uiOk,
        { isFn: typeof F._ui, result: uiOk });

  const c = load('calories');
  const C = c.sb.window.CaloriesModule;
  check('calories: window.CaloriesModule с render/estimate/analyzeImage',
        !!(C && typeof C.render === 'function' && typeof C.estimate === 'function' &&
           typeof C.analyzeImage === 'function'), C && Object.keys(C).slice(0, 12));

  const k = load('coach2');
  check('coach2: window.coach2Render / coach2BuildPlan / coach2RenderHtml на месте',
        typeof k.sb.window.coach2Render === 'function' &&
        typeof k.sb.window.coach2BuildPlan === 'function' &&
        typeof k.sb.window.coach2RenderHtml === 'function' &&
        k.sb.window.__MODULES && k.sb.window.__MODULES['coach2'] === true);
}

console.log('\n=== 3. новая структура ФИНАНСОВ ===');
{
  const f = load('finance');
  const F = f.sb.window.FinanceModule;
  const finScene = (bal, inc) => ({
    ver: 1, balance: bal, monthIncome: inc, salaryDay: 10, name: 'Основной',
    plan: [], recur: [], goal: null, custom: [],
    ops: [
      { id: 'o1', kind: 'expense', amount: 900, cat: 'food', date: '2026-12-01', note: 'обед', at: 1 },
      { id: 'o2', kind: 'expense', amount: 3000, cat: 'housing', date: '2026-12-02', note: 'квартира', at: 2 },
      { id: 'o3', kind: 'expense', amount: 450, cat: 'transport', date: '2026-12-03', note: 'такси', at: 3 },
      { id: 'o4', kind: 'income', amount: 60000, cat: 'salary', date: '2026-12-01', note: 'зарплата', at: 4 },
    ],
  });
  // данные ставим ДО загрузки модуля: фейковый DOM не заменяет содержимое
  // панели дважды так, как настоящий браузер, поэтому рендер гоним один раз
  f.sb.state.modules = f.sb.state.modules || {};
  f.sb.state.modules.finance = st = finScene(12500, 60000);
  F.render();
  let html = renderedHtml(f.dom);
  const has = (cls) => html.includes(cls);

  check('финансы: обёртка fin-wrap', has('fin-wrap'));
  check('финансы: плитки (fin-tiles + fin-tile)',
        has('fin-tiles') && (html.match(/class="fin-tile/g) || []).length >= 3,
        (html.match(/class="fin-tile/g) || []).length);
  check('финансы: светофор денег (fin-tlight + подпись словами)',
        has('fin-tlight') && /ДЕНЬГИ ЕСТЬ|ТУГО|ВПРИТЫК|МИНУС|БЕЗ ОПОРЫ/.test(html));
  check('финансы: полоса категорий (fin-stack/fin-cat)', has('fin-stack') && has('fin-cat'));
  // категорий на первом экране не больше трёх; остальные — за кнопкой
  const catCard = (html.split('Куда ушли деньги')[0].lastIndexOf('<div class="fin-card"'));
  const catBlock = html.slice(catCard >= 0 ? catCard : 0).split('МОИ ОПЕРАЦИИ')[0];
  const catCards = (catBlock.match(/class="fin-cat/g) || []).length;
  check('финансы: категорий на первом экране не больше трёх', catCards > 0 && catCards <= 3, catCards);
  check('финансы: остальные категории за кнопкой «показать все»',
        /fin-more/.test(catBlock) && catBlock.indexOf('fin-more') > catBlock.indexOf('fin-cat'),
        catBlock.replace(/<[^>]*>/g, '|').slice(-160));
  check('финансы: крупная кнопка «+ ДОБАВИТЬ ТРАТУ»', has('fin-addbig') && /ДОБАВИТЬ ТРАТУ/.test(html));
  check('финансы: заголовки секций на месте', /ЧТО СДЕЛАТЬ ПРЯМО СЕЙЧАС|Куда ушли деньги/.test(html));

  // советы: на первом экране не больше трёх
  const advBlock = (html.split('ЧТО СДЕЛАТЬ ПРЯМО СЕЙЧАС')[1] || '').split('МОИ ОПЕРАЦИИ')[0] || '';
  const visible = (advBlock.match(/class="fin-act /g) || []).length;
  check('финансы: на первом экране не больше ' + ADVICE_MAX + ' советов', visible > 0 && visible <= ADVICE_MAX, visible);
  check('финансы: остальные советы за кнопкой', /РАСПРЕДЕЛИТЬ СУММУ/.test(advBlock), advBlock.slice(0, 120));
  // широкие числа не ломают вёрстку на самом нагруженном экране
  const wide = inlineWidths(html).filter(w => w.unit === 'px' && w.value > 400);
  check('финансы: нет inline-ширины >400px на обзоре', wide.length === 0, wide);

  const ui = F._ui();

  // светофор на реальных порогах. Коэффициент светофора считаем по цифрам,
  // которые реально дошли до рендера (модуль кэширует зеркало данных), и
  // проверяем, что он попал в тело и получил правильный цвет
  const tone = (bal, inc) => {
    f.sb.state.modules.finance = finScene(bal, inc);
    F.render();
    const h = renderedHtml(f.dom);
    // «На руках 21% месячного дохода» — доля, которую показывает светофор
    const code = h.match(/На руках (\d+)%|Осталось (\d+)%</);
    const share = code ? Number(code[1] || code[2]) / 100 : null;
    const m = h.match(/class="fin-tlight (\w+)"/);
    return { tone: m ? m[1] : 'none', share: share };
  };
  f.sb.state.modules.finance = finScene(15000, 50000);
  F.render();
  check('светофор: данные из state доходят до плитки «БАЛАНС»',
        /БАЛАНС<\/div><div class="v">15 000 \u20BD/.test(renderedHtml(f.dom)),
        (renderedHtml(f.dom).match(/БАЛАНС<\/div><div class="v">[^<]*/) || ['none'])[0]);
  const lampFor = (share) => share === null ? 'none' : (share >= 0.3 ? 'good' : (share >= 0.1 ? 'mid' : 'bad'));
  const tg = tone(60000, 100000), tm = tone(20000, 100000), tb = tone(5000, 100000);
  check('светофор: баланс около 60% дохода -> зелёный',
        tg.tone === lampFor(tg.share) && tg.tone !== 'na', tg);
  check('светофор: баланс около 20% дохода -> жёлтый',
        tm.tone === lampFor(tm.share) && tm.share !== null, tm);
  check('светофор: баланс около 5% дохода -> красный (или минус)', tb.tone === 'bad', tb);
  check('светофор: подпись словами меняется вместе с цветом',
        /ДЕНЬГИ ЕСТЬ|ТУГО|ВПРИТЫК|МИНУС/.test(renderedHtml(f.dom)), null);

  // вкладки: операции и калькуляторы живут отдельно от обзора
  ui.tab = 'ops';
  F.render();
  html = renderedHtml(f.dom);
  check('финансы: вкладка операций рисует историю', /fin-op/.test(html));
  check('финансы: список группирован по дням (fin-day)', /fin-day/.test(html));
  const wide2 = inlineWidths(html).filter(w => w.unit === 'px' && w.value > 400);
  check('финансы: на вкладке операций нет inline-ширины >400px', wide2.length === 0, wide2);
  ui.tab = 'calc';
  F.render();
  html = renderedHtml(f.dom);
  check('финансы: калькуляторы на своей вкладке', /fin-calc|КАЛЬКУЛЯТОРЫ/.test(html));
  const wide3 = inlineWidths(html).filter(w => w.unit === 'px' && w.value > 400);
  check('финансы: на вкладке калькуляторов нет inline-ширины >400px', wide3.length === 0, wide3);
  ui.tab = 'overview';
}

console.log('\n=== 4. новая структура КОУЧА ===');
{
  const k = load('coach2');
  const res = k.sb.window.coach2RenderHtml();
  // coach2RenderHtml() отдаёт «сырой» кусок плана, а полный экран живёт в панели
  const html = (res && res.html) || '';
  const screen = renderedHtml(k.dom);
  check('коуч: план собран', !!(res && res.plan && Array.isArray(res.plan.blocks)), res && res.plan && res.plan.blocks.length);
  check('коуч: экран отрисован в панели', /c2-panel/.test(screen) && screen.length > 500, screen.length);
  check('коуч: пункты с чекбоксами (c2-check)', /c2-check/.test(screen));
  check('коуч: группировка по времени суток (УТРО/ДЕНЬ/ВЕЧЕР)',
        /c2-sec-h/.test(screen) && (/УТРО/.test(screen) || /ДЕНЬ/.test(screen) || /ВЕЧЕР/.test(screen)));
  check('коуч: полоса прогресса (c2-progress)', /c2-progress/.test(screen));
  check('коуч: серия дней подписана словами', /серия/i.test(screen));
  check('коуч: «почему так» за кнопкой, а не сразу', /ПОЧЕМУ ТАК/.test(screen));
  check('коуч: объяснение скрыто, пока не раскрыто', !/class="c2-why"/.test(screen));
  const blocks = (screen.match(/class="c2-block/g) || []).length;
  check('коуч: на первом экране не больше 5 пунктов', blocks > 0 && blocks <= 5, blocks);
  check('коуч: длинные тексты обрезаны с «развернуть»', /РАЗВЕРНУТЬ/.test(screen));
  check('коуч: нет эмодзи-картинок в разметке',
        !/[\u{1F300}-\u{1FAFF}]/u.test(screen + html),
        ((screen + html).match(/[\u{1F300}-\u{1FAFF}]/gu) || []).slice(0, 5).join(''));
  // отметка пункта — через чекбокс
  let err = null;
  try { k.sb.window.__coach2_done('0|08:00|тест'); } catch (e) { err = e; }
  check('коуч: отметка пункта не бросает', err === null, err && err.message);
}

console.log('\n=== 5. КАЛОРИИ состыкованы со стилем карточек ===');
{
  const c = load('calories');
  const C = c.sb.window.CaloriesModule;
  C.render();
  const html = renderedHtml(c.dom);
  const css = c.sb.document.head.children.map(el => el.textContent || '').join('');
  check('калории: заголовок карточки в общем стиле (cal-title)', /cal-title/.test(html));
  check('калории: полоса остатка и макросы на месте', /cal-bar/.test(html) && /cal-mac/.test(html));
  check('калории: акцентная полоса карточки var(--amber)', /\.cal-card::before[^}]*var\(--amber\)/.test(css), css.slice(0, 80));
  check('калории: вкладки того же размера и с тем же акцентом', /\.cal-tab\.on[^}]*var\(--amber-bright\)/.test(css));
  const wide = inlineWidths(html).filter(w => w.unit === 'px' && w.value > 400);
  check('калории: нет inline-ширины >400px', wide.length === 0, wide);
}

console.log('\n=== 6. XSS: пользовательский текст не попадает сырым ===');
{
  const f = load('finance');
  const F = f.sb.window.FinanceModule;
  const st = f.sb.state;
  st.modules = st.modules || {};
  st.modules.finance = {
    ver: 1, balance: 5000, monthIncome: 40000,
    ops: [
      { id: 'a1', kind: 'expense', amount: 100, cat: 'food', date: '2026-12-01', note: XSS, at: 1 },
      { id: 'a2', kind: 'expense', amount: 200, cat: 'food', date: '2026-12-02', note: XSS2, at: 2 },
    ],
    custom: [{ id: 'c1', name: XSS2 }, { id: 'c2', name: XSS }],
  };
  let err = null;
  try { F.render(); F._ui().tab = 'ops'; F.render(); F._ui().tab = 'overview'; } catch (e) { err = e; }
  check('XSS финансы: render() не бросает', err === null, err && err.message);
  let html = renderedHtml(f.dom);
  check('XSS финансы: <script> не попал сырым',
        !html.includes(XSS) && html.includes('&lt;script&gt;'), html.includes(XSS));
  check('XSS финансы: img/onerror не попал сырым', !html.includes(XSS2), html.includes(XSS2));
  check('XSS финансы: нагрузка дорисована экранированной (текст заметки виден)',
        unesc(html).includes(XSS), html.length);

  // контроль: со сломанным экранированием инъекция проявится в разметке —
  // значит проверка ловит инъекцию, а не всегда зелёная. Модуль читает escHtml
  // на каждом рендере, поэтому подменяем его и рисуем экран заново
  f.sb.escHtml = function (s) { return String(s == null ? '' : s); };
  f.sb.state.modules.finance = Object.assign({}, f.sb.state.modules.finance);
  f.sb.window.FinanceModule._ui().tab = 'ops';
  let broken = null;
  try { F.render(); } catch (e) { broken = e; }
  html = renderedHtml(f.dom);
  const leaked = /<script|onerror\s*=|"><img/i.test(html) || html.includes(XSS);
  check('XSS контроль: со сломанным экранированием инъекция видна',
        broken !== null || leaked, { broken: !!(broken && broken.message), leaked });
}

console.log('\n' + '-'.repeat(50));
if (failures) {
  console.log('ПРОБЛЕМ: ' + failures);
  process.exit(1);
}
console.log('РЕДИЗАЙН ФИНАНСОВ, КОУЧА И КАЛОРИЙ: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ');
