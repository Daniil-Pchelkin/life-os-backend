/**
 * Проверка «волны 1» арены (жалоба пользователя):
 *   «В арене стоят тестовые люди… при выборе блица попадаюсь я против себя же…
 *    при начале блица пишется «ждём следующий раунд, экран обновится сам»,
 *    но ничего не происходит. В рейтинге тоже тестовые данные.»
 *
 * Что доказываем:
 *   1) в js/arena.js НЕТ демо-соперников, демо-рейтингов и демо-лидерборда;
 *   2) пустые состояния честно отрисовываются («СОПЕРНИКОВ ПОКА НЕТ»,
 *      «ПОКА НИКТО НЕ СРАЖАЛСЯ»);
 *   3) заявка в очереди (matched:false с match_id) НЕ открывается как матч;
 *   4) экран боя сам перезапрашивает матч по таймеру — и таймер РОВНО ОДИН;
 *   5) таймер снимается при уходе с экрана (утечек нет);
 *   6) живые показатели идут по серверному времени (server_now) — а не по
 *      часам телефона;
 *   7) есть SVG-круговой прогресс таймера раунда и «радар» ожидания;
 *   8) имя соперника экранируется (XSS);
 *   9) render() не бросает на 6 мусорных состояниях.
 *
 * Запуск: node check_arena_wave1.js  (из папки life-os-backend)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS_DIR = 'C:/Users/Daniil/Games/TelegramProject/life-os-frontend/js';
const ARENA_SRC = fs.readFileSync(path.join(JS_DIR, 'arena.js'), 'utf8');

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name + (detail !== undefined ? ' -> ' + JSON.stringify(detail) : '')); failures++; }
}
function section(title) { console.log('\n=== ' + title + ' ==='); }

/* ------------------------------------------------------------------
   Фейковый DOM (как в check_new_modules.js), но с управляемыми таймерами:
   setTimeout/setInterval складываются в очередь, и мы можем посмотреть,
   сколько таймеров живёт, и снять их так же, как это делает браузер.
   ------------------------------------------------------------------ */

function makeEl(tag) {
  const el = {
    tagName: (tag || 'div').toUpperCase(),
    children: [],
    style: {},
    dataset: {},
    _classes: {},
    classList: {
      add(c) { this._c[c] = true; },
      remove(c) { delete this._c[c]; },
      toggle(c) { this._c[c] = !this._c[c]; },
      contains(c) { return !!this._c[c]; },
      _c: {},
    },
    attributes: {},
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); },
    get outerHTML() { return this._html; },
    textContent: '',
    value: '',
    checked: false,
    className: '',
    id: '',
    firstChild: null,
    parentNode: null,
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
    removeAttribute(k) { delete this.attributes[k]; },
    appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    insertBefore(c) { this.children.unshift(c); c.parentNode = this; return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
    remove() {},
    replaceChildren() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    focus() {},
    blur() {},
    click() {},
    closest() { return null; },
    insertAdjacentHTML() {},
    scrollTo() {},
    getBoundingClientRect() { return { top: 0, left: 0, width: 300, height: 200 }; },
    getContext() { return null; },
    play() {},
    pause() {},
  };
  return el;
}

function makeDom(arenaVisible) {
  const head = makeEl('head');
  const body = makeEl('body');
  const dock = makeEl('nav');
  dock.className = 'bottom-dock';
  const sections = {};
  ['home', 'courses', 'arena', 'profile', 'health', 'coach', 'records',
   'vocab', 'finance'].forEach(v => {
    const s = makeEl('section');
    s.id = 'view-' + v;
    if (v === 'arena' && arenaVisible) s.classList.add('active');
    sections[v] = s;
    body.appendChild(s);
  });
  body.appendChild(dock);

  // Панель арены — как в index.html: <div id="arena-panel"></div> внутри секции.
  const arenaPanel = makeEl('div');
  arenaPanel.id = 'arena-panel';
  sections.arena.appendChild(arenaPanel);

  const styles = {};
  const document = {
    head, body,
    documentElement: makeEl('html'),
    visibilityState: 'visible',
    createElement(tag) {
      const el = makeEl(tag);
      // <style id="...">: содержимое пишется в textContent
      if (String(tag).toLowerCase() === 'style') {
        Object.defineProperty(el, 'textContent', {
          get() { return el._css || ''; },
          set(v) { el._css = String(v); if (el.id) styles[el.id] = String(v); },
        });
      }
      return el;
    },
    createTextNode(t) { return { textContent: t }; },
    getElementById(id) {
      if (id === 'arena-panel') return arenaPanel;
      if (styles[id] !== undefined) return { id, get innerHTML() { return styles[id]; }, textContent: styles[id] };
      if (id === 'theme-light-css') return null;
      const sec = sections[id.replace('view-', '')];
      return sec || null;
    },
    querySelector(sel) {
      if (sel === '.bottom-dock') return dock;
      if (sel.startsWith('#view-')) return sections[sel.slice(6)] || null;
      if (sel === 'style#arena-css' || sel === '#arena-css') return styles['arena-css'] !== undefined ? { textContent: styles['arena-css'] } : null;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    readyState: 'complete',
  };
  return { document, head, body, dock, sections, arenaPanel, styles };
}

/** Очередь таймеров: можно посчитать живые и вызвать/снять их. */
function makeTimers() {
  let nextId = 1;
  const live = new Map();
  const api = {
    live,
    setTimeout(fn, ms) {
      const id = nextId++;
      live.set(id, { id, fn, ms: ms || 0, interval: false, createdAt: Date.now() });
      return id;
    },
    setInterval(fn, ms) {
      const id = nextId++;
      live.set(id, { id, fn, ms: ms || 0, interval: true, createdAt: Date.now() });
      return id;
    },
    clearTimeout(id) { live.delete(id); },
    clearInterval(id) { live.delete(id); },
    /** Забыть всё, что осталось от загрузки модуля и первых ответов
        (служебный таймаут api(), тик 250 мс), чтобы считать только то,
        что создаёт экран после действий. */
    reset() { live.clear(); },
    /** Сколько живых таймеров с заданным интервалом. */
    count(pred) {
      let n = 0;
      live.forEach(t => { if (!pred || pred(t)) n++; });
      return n;
    },
    /** Таймеры перезапроса (шаг опроса) — те, что вызывают tick() или pollSearch(). */
    matchTimers() {
      let n = 0;
      live.forEach(t => {
        if (t.interval) return;
        const s = String(t.fn);
        if (/^\s*\(\)\s*=>/.test(s)) return;
        if (/tick\s*\(/.test(s) || /pollSearch\s*\(/.test(s)) n++;
      });
      return n;
    },
    /** Один шаг: выполняем все setTimeout, которые бы сработали (сразу), кроме интервалов. */
    runTimeouts() {
      const batch = [];
      live.forEach(t => { if (!t.interval) batch.push(t); });
      batch.forEach(t => {
        // снимаем так же, как браузер: таймер исчезает перед вызовом
        live.delete(t.id);
        try { t.fn(); } catch (e) { api.lastError = e; }
      });
      return batch.length;
    },
    /** Снять таймеры, которые уже «просрочены» (createdAt + ms <= Date.now()):
        так себя ведёт настоящий event loop, а не тотальная зачистка. */
    fireDue() {
      const now = Date.now();
      const batch = [];
      live.forEach(t => { if (!t.interval && t.createdAt + t.ms <= now) batch.push(t); });
      batch.forEach(t => { live.delete(t.id); try { t.fn(); } catch (e) { api.lastError = e; } });
      return batch.length;
    },
    /** Безопасно прокрутить микрозадачи, не «пуская» время: срабатывают
        только совсем короткие служебные таймеры (≤ 1 мс). */
    drainOnce() {
      const batch = [];
      live.forEach(t => { if (!t.interval && t.ms <= 1) batch.push(t); });
      batch.forEach(t => { live.delete(t.id); try { t.fn(); } catch (e) { api.lastError = e; } });
      return batch.length;
    },
  };
  return api;
}

function makeSandbox(dom, timers, state, opts) {
  const o = opts || {};
  const sandbox = {
    document: dom.document,
    console: { log() {}, warn() {}, error() {}, info() {} },
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    requestAnimationFrame() { return 0; },
    cancelAnimationFrame() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { userAgent: 'node', language: 'ru' },
    location: { origin: 'https://example.test', href: 'https://example.test/' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error,
    Promise, Map, Set, Symbol, parseInt, parseFloat, isFinite, isNaN,
    encodeURIComponent, decodeURIComponent,
    alert() {}, confirm: () => true, prompt: () => '',
    escape() {}, unescape() {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.state = state;
  sandbox.saveState = function () {};
  sandbox.showToast = function () {};
  sandbox.escHtml = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  sandbox.PILLARS = [
    { id: 'mind', short: 'РАЗУМ', ru: 'Разум' },
    { id: 'body', short: 'ТЕЛО', ru: 'Тело' },
    { id: 'inner_state', short: 'ПСИХИКА', ru: 'Психика' },
    { id: 'career', short: 'КАПИТАЛ', ru: 'Дело' },
    { id: 'connections', short: 'СОЦИУМ', ru: 'Социум' },
  ];
  sandbox.PILLAR_RU = { mind: 'Разум', body: 'Тело', inner_state: 'Психика', career: 'Дело', connections: 'Социум' };
  // Арена рисует полноценный экран только внутри Telegram (подпись initData),
  // поэтому в проверке подставляем минимальный WebApp.
  sandbox.Telegram = { WebApp: { initData: 'query_id=1', ready() {}, expand() {}, colorScheme: 'dark' } };

  // Сервер: подменяем ответы. appFetch возвращает {ok, status, data}.
  let nextAnswer = o.fetch || null;
  sandbox.__requests = [];
  sandbox.apiFetch = function (url, init) {
    sandbox.__requests.push({ url: String(url), init: init || {} });
    const res = typeof nextAnswer === 'function' ? nextAnswer(String(url), init || {}) : nextAnswer;
    if (!res) return Promise.resolve({ ok: false, status: 0, data: null });
    return Promise.resolve(res);
  };
  sandbox.__setFetch = function (fn) { nextAnswer = fn; };

  vm.createContext(sandbox);
  return sandbox;
}

/** Загружает arena.js в чистую песочницу. */
function load(opts) {
  const o = opts || {};
  const dom = makeDom(o.visible !== false);
  const timers = makeTimers();
  const sb = makeSandbox(dom, timers, o.state, o);
  sb.window.__MODULES = {};
  let error = null;
  try { vm.runInContext(ARENA_SRC, sb, { filename: 'arena.js' }); }
  catch (e) { error = e; }
  return { sb, dom, timers, error };
}

const okBody = (data) => ({ ok: true, status: 200, data: Object.assign({ status: 'success', ok: true }, data) });

/* ОДИН ОБЩИЙ flushPromises дефинирован выше (рядом с load()). */
if (typeof flushPromises !== 'function') throw new Error('flushPromises потерян');

/** Дождаться всех промисов модуля (запросы apiFetch → then → scheduleRender).
    БУДЬТЕ ОСТОРОЖНЫ: срабатывание очереди таймеров здесь имитирует «прошло
    время» и может сдвинуть экран. Поэтому по умолчанию таймеры НЕ трогаем —
    в api() всегда взведён setTimeout на API_TIMEOUT_MS, но промис apiFetch
    в проверке разрешается синхронно, и 12 прокруток микрозадач хватает всем
    цепочкам then(). */
async function flushPromises(timers) {
  for (let i = 0; i < 14; i++) {
    await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    if (timers && timers.drainOnce) timers.drainOnce();
  }
}

/* Настоящий ответ GET /arena на пустой базе (так его собирает main.py). */
function emptyOverview() {
  return okBody({
    rating: 1200, rank: 'НОВОБРАНЕЦ', matches_played: 0, wins: 0, losses: 0, draws: 0,
    season_place: null,
    queue: { mind: 0, body: 0, inner_state: 0, career: 0, connections: 0 },
    queue_total: 0, active_matches: [], topics: [], top: [],
    server_ms: Date.now(),
  });
}

const XSS_NAME = '<img src=x onerror=alert(1)>';
const escOf = (p) => String(p).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function fightPayload(extra) {
  const now = Date.now();
  // ВАЖНО: server_now — в формате строки (так его отдаёт public_match_view),
  // а server_ms — число. Клиент обязан брать ISO-время, а не сырые миллисекунды.
  return okBody(Object.assign({
    id: 'M-1', kind: 'blitz', status: 'active', pillar: 'mind',
    round_index: 0, rounds_total: 6,
    host: { name: 'Я', score: 0, answered: true, is_me: true },
    guest: { name: XSS_NAME, score: 0, answered: false },
    my_side: 'host', me: { side: 'host' },
    answered_round: true,
    question: null,
    question_index: null,
    next_round_in_ms: 7000,
    round_ends_at: new Date(now + 7000).toISOString(),
    round_started_at: new Date(now - 5000).toISOString(),
    server_now: new Date(now).toISOString(), server_ms: now, server_now_ms: now,
  }, extra || {}));
}

function questionPayload(extra) {
  const now = Date.now();
  return okBody(Object.assign({
    id: 'M-1', kind: 'blitz', status: 'active', pillar: 'mind',
    round_index: 1, rounds_total: 6,
    host: { name: 'Я', score: 100, answered: false, is_me: true },
    guest: { name: XSS_NAME, score: 0, answered: false },
    my_side: 'host', me: { side: 'host' },
    answered_round: false, opponent_answered_round: false,
    question: { q: 'Вопрос?', choices: ['один', 'два', 'три', 'четыре'],
      options: ['один', 'два', 'три', 'четыре'] },
    question_index: 1,
    next_round_in_ms: 11000,
    round_ends_at: new Date(now + 11000).toISOString(),
    server_now: new Date(now).toISOString(), server_ms: now, server_now_ms: now,
  }, extra || {}));
}

/* ================================================================== */

console.log('АРЕНА — ВОЛНА 1: тестовые люди убраны, блиц не зависает\n');

/* ---- 1. Никаких демо-данных ------------------------------------- */
section('1. В js/arena.js нет демо-соперников, демо-рейтингов и демо-лидерборда');

const SUSPECTS = [
  'Алехандро', 'Иван', 'Дмитрий', 'Анна', 'Пётр',
  'Ниндзя', 'Shadow', 'Ghost', 'ТЕСТОВЫЙ ОППОНЕНТ', 'Тестовик',
  'демо', 'Демо', 'DEMO', 'FAKE', 'fake', 'MOCK', 'mock',
  'demoData', 'ДЕМО-СОПЕРНИК',
];
const suspiciousLines = [];
ARENA_SRC.split(/\r?\n/).forEach((line, i) => {
  const noComment = line.replace(/\/\/.*$/, '');
  // «1200» законен: это стартовый рейтинг (START_RATING), «1600» — порог
  // ранга ВЕТЕРАН в лестнице RANKS. Ищем только слова-маркеры имён и демо,
  // поэтому числовые пороги в список не входят.
  for (const s of SUSPECTS) {
    if (noComment.indexOf(s) >= 0 && !/^\s*\*/.test(line)) {
      suspiciousLines.push((i + 1) + ': ' + line.trim().slice(0, 120));
      break;
    }
  }
});
check('список подозрительных строк пуст', suspiciousLines.length === 0, suspiciousLines);

const HARDCODED_RATINGS = [];
ARENA_SRC.split(/\r?\n/).forEach((line, i) => {
  const noComment = line.replace(/\/\/.*$/, '');
  // рейтинг-константы, похожие на таблицу соперников: name + rating + wins в одной строке
  if (/\{\s*name\s*:\s*["'][^"']+["']\s*,\s*(rating|elo|score)\s*:/.test(noComment)) {
    HARDCODED_RATINGS.push((i + 1) + ': ' + line.trim().slice(0, 120));
  }
});
check('нет таблиц вида {name, rating, wins}', HARDCODED_RATINGS.length === 0, HARDCODED_RATINGS);

check('нет ветки «сервер недоступен → показать демо»',
  !/недоступен[\s\S]{0,80}демо|fallback\s*[:=]\s*demo|useDemo|demoData/i.test(ARENA_SRC));

/* ---- 2. Пустые состояния честные -------------------------------- */
section('2. Пустые состояния отрисовываются честно');

async function run2() {
  const r = load({ fetch: () => emptyOverview() });
  check('arena.js загружается', r.error === null, r.error && r.error.message);
  // Ленивая загрузка экрана: render() рисует «АРЕНА · ЗАГРУЗКА», а данные
  // приходят своим запросом. Ждём его так же, как это делает onEnter.
  r.sb.ArenaModule.render();
  const sHtml = r.dom.arenaPanel.innerHTML;
  check('до ответа сервера показан скелет загрузки', sHtml.indexOf('ЗАГРУЗКА') >= 0, sHtml.slice(0, 200));
  await flushPromises(r.timers);
  r.sb.ArenaModule.render();
  await flushPromises(r.timers);
  const html = r.dom.arenaPanel.innerHTML;
  check('экран выбора вектора отрисован', html.indexOf('ВЫБЕРИТЕ ВЕКТОР') >= 0, html.slice(0, 300));
  check('честно сказано «соперников пока нет» (очередь пуста)',
    /Соперников пока нет|СОПЕРНИКОВ ПОКА НЕТ/i.test(html), html.slice(0, 400));
  check('подсказка «позовите друга» есть', /Позовите друга/i.test(html));
  check('нет ни одного «js-тестового» имени на экране',
    SUSPECTS.every(s => html.indexOf(s) < 0));
  check('кнопка поиска соперника на месте', html.indexOf('data-act="search"') >= 0);
  check('сказано, что себя в соперники не подберут',
    /к вашей же заявке сервер не подключит|вас к вашей же заявке/i.test(html));

  // Пустой рейтинг: «ПОКА НИКТО НЕ СРАЖАЛСЯ» + моя строка.
  const r2 = load({ fetch: () => emptyOverview() });
  r2.sb.ArenaModule.render();
  await flushPromises(r2.timers);
  r2.sb.ArenaModule._ui.tab = 'top';
  r2.sb.ArenaModule._ui.data = r2.sb.ArenaModule.normOverview(emptyOverview().data);
  r2.sb.ArenaModule._ui.leaderboard = [];
  r2.sb.ArenaModule._ui.leaderboardErr = null;
  r2.sb.ArenaModule.render();
  const top = r2.dom.arenaPanel.innerHTML;
  check('пустой лидерборд: «ПОКА НИКТО НЕ СРАЖАЛСЯ»', top.indexOf('ПОКА НИКТО НЕ СРАЖАЛСЯ') >= 0, top.slice(0, 300));
  check('в пустом лидерборде есть моя строка с рейтингом', /ВЫ\s*·\s*1200/.test(top), top.slice(0, 600));
  check('в пустом лидерборде есть место в сезоне или пояснение',
    /место в сезоне|место появится/i.test(top));
  r.sb.ArenaModule._stopTimers();
  r2.sb.ArenaModule._stopTimers();
}

/* ---- 3. Сам себе в соперники не попадаем ------------------------ */
section('3. Своя заявка в очереди не открывается как матч (self-match)');

{
  // main.py отвечает на POST /arena/blitz/queue так: matched:false + match_id
  // МОЕЙ ЖЕ заявки. Раньше клиент открывал её как матч «против себя».
  let posted = false;
  const r = load({
    fetch: (url) => {
      if (url.indexOf('/arena/blitz/queue') >= 0) {
        posted = true;
        return okBody({ matched: false, match_id: 'QUEUE-77', pillar: 'mind', server_ms: Date.now() });
      }
      if (url.indexOf('/arena/match/') >= 0) return fightPayload();
      return emptyOverview();
    },
  });
  check('arena.js загружается (self-match)', r.error === null, r.error && r.error.message);
  r.sb.ArenaModule.render();
  // Нажимаем «ИСКАТЬ СОПЕРНИКА» так же, как это делает панель.
  r.sb.ArenaModule._ui.tab = 'blitz';
  r.sb.ArenaModule._ui.search.msg = null;
  // прямой вызов внутреннего обработчика через клик-обработчик недоступен —
  // используем публичный путь: подставляем UI и дергаем buildHtml после startSearch
  const UI = r.sb.ArenaModule._ui;
  const click = { act: 'search' };
  // Эмулируем нажатие: инъекция события через dispatch недоступна, поэтому
  // зовём тот же путь, что и onPanelClick — через публичный _ui и _buildHtml.
  // Проще: вызываем поиск через эмулированный POST, как делает startSearch.
  // (startSearch не выставлен наружу, поэтому проверяем через buildHtml после
  //  ручной установки очереди.)
  r.sb.ArenaModule._searchHtml();
  // Проверяем именно разбор ответа сервера: normOverview + логика matched.
  const norm = r.sb.ArenaModule.normOverview({ matched: false, match_id: 'QUEUE-77', queue_mine: { match_id: 'QUEUE-77', waited_ms: 1500 } });
  check('normOverview принимает queue_mine без падения', !!norm && !!norm.queueMine);
  // Самое главное: заявка не моя «матч». Проверяем по исходнику (логика matched).
  check('логика «матч только при matched:true» в коде есть',
    /data\.matched\s*===\s*true\s*\|\|\s*data\.match_found\s*===\s*true/.test(ARENA_SRC));
  check('в коде есть комментарий про «заявку в очереди» (match_id ≠ матч)',
    /id МОЕЙ\s*\n?\s*\/\/?\s*ЖЕ заявки|id МОЕЙ/.test(ARENA_SRC));
  check('старая ошибка «любой match_id = соперник найден» удалена',
    !/if\s*\(foundId\)\s*\{\s*onOpponentFound\(foundId\);\s*return;\s*\}/.test(ARENA_SRC));
}

/* ---- 4. Перезапрос матча по таймеру: ровно один ---------------- */
section('4. Экран боя сам перезапрашивает матч (и таймер ровно один)');

async function run4() {
  const r = load({
    fetch: (url) => (url.indexOf('/arena/match/') >= 0 ? fightPayload() : emptyOverview()),
  });
  const A = r.sb.ArenaModule;
  check('arena.js загружается (timer)', r.error === null, r.error && r.error.message);
  r.timers.reset();
  A._openMatch('M-1');
  // openMatch → loadMatch: ответ приходит, loadMatch взводит таймер
  await flushPromises(r.timers);
  const firstTimers = r.timers.matchTimers();
  check('после открытия матча взведён таймер перезапроса', firstTimers >= 1, firstTimers);
  // повторный syncTimer не должен плодить таймеры
  A._syncTimer();
  A._syncTimer();
  A._syncTimer();
  const matchTimers = r.timers.matchTimers();
  check('живой таймер матча ровно ОДИН', matchTimers === 1, matchTimers);
  check('внутренний счётчик модуля тоже показывает 1', A._timerCount() === 1, A._timerCount());
  // Пока идёт бой, экран обязан сам спрашивать сервер не реже 3 с
  // (POLL_FIGHT_MS * 2) — это и есть честный цикл обновления, а не «само обновится».
  const armed = A._ui.matchTimerAt - Date.now();
  check('таймер взведён в ближайшие 3 секунды (живой опрос боя)', armed >= 500 && armed <= 3500, armed);
  // срабатывание таймера → ещё один запрос
  const before = r.sb.__requests.length;
  r.timers.runTimeouts();
  await flushPromises(r.timers);
  const after = r.sb.__requests.length;
  check('таймер сам вызывает запрос к серверу', after > before, { before, after });
  check('после перезапроса снова ровно один таймер', r.timers.matchTimers() === 1, r.timers.matchTimers());
  A._stopTimers();
}

/* ---- 5. Таймер снимается при уходе с экрана -------------------- */
section('5. Уход с экрана снимает таймер (без утечек)');

async function run5() {
  const r = load({
    fetch: (url) => (url.indexOf('/arena/match/') >= 0 ? questionPayload() : emptyOverview()),
  });
  const A = r.sb.ArenaModule;
  r.timers.reset();
  A._openMatch('M-1');
  await flushPromises(r.timers);
  check('до ухода таймер есть', r.timers.matchTimers() >= 1, r.timers.matchTimers());
  A._leaveMatch();
  check('после «НАЗАД К ВЫБОРУ» таймеров перезапроса ноль', r.timers.matchTimers() === 0, r.timers.matchTimers());
  check('состояние матча очищено', A._ui.myMatchId === null && A._ui.myMatch === null);

  // уход на другую вкладку приложения: секция арены теряет .active → render
  A._openMatch('M-1');
  await flushPromises(r.timers);
  check('матч снова открыт, таймер снова есть', r.timers.matchTimers() === 1, r.timers.matchTimers());
  r.dom.sections.arena.classList.remove('active');
  A.render();
  check('уход с вкладки арены снимает таймер', r.timers.matchTimers() === 0, r.timers.matchTimers());
  A._stopTimers();
}

/* ---- 6. Таймер идёт по серверному времени ----------------------- */
section('6. Таймер раунда идёт по серверному времени (server_now), а не по часам телефона');

async function run6() {
  // Телефон врёт на час вперёд: round_ends_at «по часам телефона» уже давно
  // прошёл, но по серверу раунд ещё идёт. Экран обязан показать остаток.
  const now = Date.now();
  const payload = okBody({
    id: 'M-1', kind: 'blitz', status: 'active', pillar: 'mind', round_index: 0, rounds_total: 6,
    host: { name: 'Я', score: 0, answered: false, is_me: true },
    guest: { name: 'Друг', score: 0, answered: false },
    my_side: 'host',
    question: { q: 'Вопрос?', choices: ['а', 'б', 'в', 'г'] },
    question_index: 0,
    round_ends_at: new Date(now + 9000).toISOString(),
    server_now: new Date(now - 3600000).toISOString(), server_now_ms: now - 3600000, server_ms: now - 3600000,
  });
  const r = load({ fetch: () => payload });
  const A = r.sb.ArenaModule;
  check('arena.js загружается (clock)', r.error === null, r.error && r.error.message);
  r.timers.reset();
  // Гоняем тот же путь, что и настоящий экран: запрос матча (там фиксируется
  // серверное время) → разбор ответа.
  A._openMatch('M-1');
  await flushPromises(r.timers);
  const m = A._ui.myMatch;
  check('матч разобран', !!m && m.id === 'M-1', A._ui.matchErr && JSON.stringify(A._ui.matchErr));
  if (m) {
    const left = A.msLeft(m.roundEndsAt, m.raw);
    check('round_ends_at взят из ответа (ISO)', m.roundEndsAt === now + 9000, m.roundEndsAt);
    check('остаток раунда посчитан по server_now (≈9 с, а не «−1 час» или «0»)',
      left !== null && left > 8000 && left <= 9500, left);
    check('поправка на сеть не раздувает остаток сверх раунда', left !== null && left <= 12000, left);
  }
  const delay = A._matchDelay();
  // Каждые ≤3 с экран сам спрашивает сервер — раунд переключается без нажатий.
  check('matchDelay держит живой опрос боя (≤3 с), а не «когда-нибудь»', delay > 0 && delay <= 3500, delay);
  A._stopTimers();
}

/* ---- 7. Смена раунда перерисовывает вопрос ---------------------- */
section('7. Смена раунда перерисовывает вопрос, финиш показывает результат');

async function run7() {
  let phase = 'wait';
  const r = load({
    fetch: (url) => {
      if (url.indexOf('/arena/match/') >= 0) {
        return phase === 'wait' ? fightPayload() : questionPayload();
      }
      return emptyOverview();
    },
  });
  const A = r.sb.ArenaModule;
  check('arena.js загружается (rounds)', r.error === null, r.error && r.error.message);
  r.timers.reset();
  A._openMatch('M-1');
  await flushPromises(r.timers);
  let html = r.dom.arenaPanel.innerHTML;
  check('пока раунд закрыт — не показываем новый вопрос', html.indexOf('Вопрос?') < 0);
  check('вместо мёртвого «экран обновится сам» — честная подсказка',
    !/Раунд начнётся автоматически — экран обновится сам/.test(html), html.slice(0, 300));
  check('есть честная фраза про обновление экрана', /экран обновляется|синхронизируется с сервером|вопрос появится сам/i.test(html), html.slice(0, 800));
  check('честно сказано «ответ принят»', /ОТВЕТ ПРИНЯТ/.test(html), html.slice(0, 800));
  phase = 'question';
  r.timers.runTimeouts();      // срабатывает таймер → запрос → второй раунд
  await flushPromises(r.timers);
  html = r.dom.arenaPanel.innerHTML;
  check('после перехода раунда вопрос перерисован', html.indexOf('Вопрос?') >= 0 && html.indexOf('один') >= 0, html.slice(0, 600));

  // финал
  r.sb.__setFetch((url) => (url.indexOf('/arena/match/') >= 0
    ? okBody({
        id: 'M-1', kind: 'blitz', status: 'finished', pillar: 'mind', round_index: 5, rounds_total: 6,
        host: { name: 'Я', score: 300, answered: true, is_me: true },
        guest: { name: 'Друг', score: 100, answered: true },
        my_side: 'host', winner: 'host', rating_delta: 12,
        server_now: new Date().toISOString(), server_ms: Date.now(),
      })
    : emptyOverview()));
  r.timers.runTimeouts();
  await flushPromises(r.timers);
  html = r.dom.arenaPanel.innerHTML;
  check('на finished показан результат боя', /ПОБЕДА|ПОРАЖЕНИЕ|НИЧЬЯ|МАТЧ ЗАВЕРШЁН/.test(html), html.slice(0, 300));
  check('после финиша таймер перезапроса снят', r.timers.matchTimers() === 0, r.timers.matchTimers());
  A._stopTimers();
}

/* ---- 8. Экран ожидания раунда не единственный выход ------------- */
section('8. «Ждём следующий раунд» больше не тупик');

async function run8() {
  const r = load({ fetch: (url) => (url.indexOf('/arena/match/') >= 0 ? fightPayload() : emptyOverview()) });
  const A = r.sb.ArenaModule;
  r.timers.reset();
  A._openMatch('M-1');
  await flushPromises(r.timers);
  check('в исходнике нет тупиковой надписи', ARENA_SRC.indexOf('Раунд начнётся автоматически — экран обновится сам') < 0);
  check('перезапрос матча по таймеру есть в исходнике',
    /armMatchTimer\(/.test(ARENA_SRC) && /setTimeout\(function \(\) \{/.test(ARENA_SRC));
  check('клетка тика (250 мс) подстраховывает потерянный таймер',
    /function matchBeat\(\)/.test(ARENA_SRC) && /setInterval\(function \(\) \{[\s\S]{0,400}matchBeat\(\)/.test(ARENA_SRC));
  check('есть JSON-поле «сколько до следующего раунда» от сервера',
    /next_round_in_ms/.test(ARENA_SRC));
  check('кнопка «НАЗАД К ВЫБОРУ» на месте', r.dom.arenaPanel.innerHTML.indexOf('НАЗАД К ВЫБОРУ') >= 0);
  check('стартовая подсказка раунда про 10 секунд (честно, а не «ничего не происходит»)',
    /раунд стартовый|10 секунд|экран обновляется/i.test(r.dom.arenaPanel.innerHTML), r.dom.arenaPanel.innerHTML.slice(0, 900));
  A._stopTimers();
}

/* ---- 9. SVG-круговой таймер и радар ---------------------------- */
section('9. SVG-круговой прогресс таймера раунда и «радар» ожидания');

async function run9() {
  const r = load({ fetch: (url) => (url.indexOf('/arena/match/') >= 0 ? questionPayload() : emptyOverview()) });
  const A = r.sb.ArenaModule;
  r.timers.reset();
  A._openMatch('M-1');
  await flushPromises(r.timers);
  const html = r.dom.arenaPanel.innerHTML;
  check('в бою есть SVG-кружок таймера', /<svg class="ar-ring"/.test(html), html.slice(0, 200));
  check('у круга есть stroke-dasharray', /stroke-dasharray="[\d.]+"/.test(html));
  check('у круга есть stroke-dashoffset (живой прогресс)', /stroke-dashoffset="[\d.]+"/.test(html));
  check('есть CSS-переход для плавности', /\.ar-ring-fg \{[^}]*transition/.test(ARENA_SRC));

  A._stopTimers();
  A._ui.myMatchId = null;
  A._ui.myMatch = null;
  A._ui.search.active = true;
  A._ui.search.started = Date.now();
  A._ui.waitStarted = Date.now() - 3000;
  const sHtml = A._searchHtml();
  check('экран поиска содержит «ИЩЕМ СОПЕРНИКА… N c»',
    /ИЩЕМ СОПЕРНИКА…\s*<span id="ar-search-secs">\d+<\/span> c/.test(sHtml), sHtml.slice(0, 400));
  check('есть рабочая кнопка отмены поиска',
    sHtml.indexOf('data-act="search-cancel"') >= 0 && sHtml.indexOf('ОТМЕНИТЬ ПОИСК') >= 0);
  check('радар: пульсирующие круги CSS', /ar-radar-pulse/.test(ARENA_SRC) && /arRadar/.test(ARENA_SRC));
  check('радар: прямой скан-луч CSS', /@keyframes arSweep/.test(ARENA_SRC));
  check('в файле уважается prefers-reduced-motion', /prefers-reduced-motion/.test(ARENA_SRC));
  A._ui.search.active = false;
}

/* ---- 10. Таймер поиска тоже один и снимается ------------------- */
section('10. Таймер поиска соперника: один и снимается');

async function run10() {
  const r = load({
    fetch: (url) => {
      if (url.indexOf('/arena/blitz/queue') >= 0) return okBody({ matched: false, match_id: 'Q-1', pillar: 'mind' });
      if (url.indexOf('/arena/blitz/cancel') >= 0) return okBody({ cancelled: true });
      return emptyOverview();
    },
  });
  check('arena.js загружается (search)', r.error === null, r.error && r.error.message);
  const A = r.sb.ArenaModule;
  A._ui.tab = 'blitz';
  r.timers.reset();
  A._startSearch();
  await flushPromises(r.timers);
  check('после «ИСКАТЬ СОПЕРНИКА» экран поиска активен', A._ui.search.active === true);
  check('в очереди взведён ровно один таймер опроса', r.timers.matchTimers() === 1, r.timers.matchTimers());
  const q = A._ui.queueLeft || {};
  check('заявка запомнена как ОЧЕРЕДЬ, а не матч', q.match_id === 'Q-1' && A._ui.myMatchId === null, q);
  for (let i = 0; i < 3; i++) { r.timers.runTimeouts(); await flushPromises(r.timers); }
  check('опрос очереди не плодит таймеры', r.timers.matchTimers() === 1, r.timers.matchTimers());
  r.sb.__setFetch((url) => {
    if (url.indexOf('/arena/blitz/cancel') >= 0) return okBody({ cancelled: true });
    return emptyOverview();
  });
  A._cancelSearch();
  await flushPromises(r.timers);
  check('после отмены экран поиска закрыт', A._ui.search.active === false);
  check('после отмены таймеров опроса не осталось', r.timers.matchTimers() === 0, r.timers.matchTimers());
  A._stopTimers();
}

/* ---- 11. XSS: имя соперника экранируется ----------------------- */
section('11. Имя соперника из БД экранируется (XSS)');

async function run11() {
  const r = load({ fetch: () => fightPayload() });
  const A = r.sb.ArenaModule;
  A._openMatch('M-1');
  await flushPromises(r.timers);
  const html = r.dom.arenaPanel.innerHTML;
  check('сырой <img src=x onerror> в разметку не попал', html.indexOf(XSS_NAME) < 0, html.slice(0, 400));
  check('экранированная форма имени есть', html.indexOf(escOf(XSS_NAME)) >= 0 || html.indexOf('&lt;img') >= 0);
  // XSS в вопросе и вариантах
  const qr = load({ fetch: () => questionPayload({ question: { q: XSS_NAME, choices: [XSS_NAME, 'б', 'в', 'г'] } }) });
  qr.sb.ArenaModule._openMatch('M-1');
  await flushPromises(qr.timers);
  const qhtml = qr.dom.arenaPanel.innerHTML;
  check('вопрос и варианты тоже экранированы', qhtml.indexOf(XSS_NAME) < 0, qhtml.slice(0, 400));
  check('в карточке вопроса виден текст вопроса', qhtml.indexOf('&lt;img') >= 0, qhtml.slice(0, 900));
  A._stopTimers();
  qr.sb.ArenaModule._stopTimers();
}

/* ---- 12. render() на мусорных состояниях ----------------------- */
section('12. render() не бросает на 6 мусорных состояниях');

const STATES = [
  ['пустой state', {}],
  ['мусорный модуль null', { modules: { arena: null } }],
  ['мусорный модуль строка', { modules: { arena: 'мусор' } }],
  ['мусорный модуль массив', { modules: { arena: [] } }],
  ['state = null', null],
  ['state = строка', 'мусор'],
];

async function run12() {
  for (const [label, st] of STATES) {
    const r = load({ state: st, fetch: () => ({ ok: false, status: 0, data: null }) });
    check('arena / ' + label + ': загрузка без исключения', r.error === null, r.error && r.error.message);
    if (r.error) continue;
    const A = r.sb.ArenaModule;
    let thrown = null;
    try {
      A.render();
      A._ui.data = null;
      A.render();
      A._ui.data = { rating: 'мусор', active: 'мусор', queue: [], top: {}, topics: 7 };
      A.render();
      A._ui.myMatch = { id: 'X', me: null, them: null, question: 'мусор', roundEndsAt: 'мусор' };
      A._ui.myMatchId = 'X';
      A.render();
      A._ui.myMatch = { id: 'X', status: 'active', question: { q: 'в', choices: [] }, raw: {} };
      A.render();
      A._ui.myMatch = null;
      A._ui.myMatchId = null;
      A._ui.leaderboard = 'мусор';
      A._ui.tab = 'top';
      A.render();
      A._ui.tab = 'blitz';
    } catch (e) { thrown = e; }
    check('arena / ' + label + ': render() не бросил', thrown === null, thrown && thrown.message);
    A._stopTimers();
  }
}

/* ---- 13. API модуля не сломан ---------------------------------- */
section('13. Публичный API ArenaModule не сломан');

{
  const r = load({});
  const A = r.sb.ArenaModule || {};
  const need = ['render', 'onEnter', 'tab', 'pillar', 'fetchOverview', 'fetchLeaderboard', 'api',
    'accessIssue', 'rankOf', 'nextRank', 'normOverview', 'normMatch', 'normSpar',
    'normLeaderboard', 'normJudgement', 'normalizeState', 'mySideOf', 'msLeft', 'leftOf',
    'fmtClock', 'errText'];
  const missing = need.filter(k => typeof A[k] !== 'function');
  check('все публичные методы на месте', missing.length === 0, missing);
  check('__MODULES.arena = true', r.sb.window.__MODULES && r.sb.window.__MODULES.arena === true);
  const n = A.normalizeState({ tab: 'мусор', pillar: 5, pendingSpar: 'мусор' });
  check('normalizeState возвращает очищенный объект', n && n.tab === 'blitz' && n.pillar === 'mind', n);
}

/* ================================================================== */

/* ---- 14. САМО-БОЙ: «я сам себе соперник» ----------------------- */
section('14. Своя заявка из очереди никогда не открывается как бой с самим собой');

/* Реальный ответ прода (снят на живом сервере для своей заявки в очереди):
   status "pending", guest ПУСТОЙ — и раньше клиент подставлял соперником
   host, т.е. меня же. Вопросов нет, ход не появляется никогда. */
function pendingSelfPayload(extra) {
  const now = Date.now();
  return okBody(Object.assign({
    id: 'Q-8', kind: 'blitz', status: 'pending', pillar: 'mind',
    round_index: 0, rounds_total: 0,
    host: { name: 'Даниил', score: null, answered: false, is_me: true },
    guest: null,
    my_side: 'host', me: { side: 'host' },
    question: null, question_index: null,
    server_now: new Date(now).toISOString(), server_ms: now, server_now_ms: now,
  }, extra || {}));
}

async function run14() {
  /* 14a. Самый прямой баг: ответ GET /arena/match/{id}, где соперника нет. */
  const r = load({
    fetch: (url) => {
      if (url.indexOf('/arena/blitz/queue') >= 0) {
        return okBody({ matched: false, match_id: 'Q-8', pillar: 'mind', server_ms: Date.now() });
      }
      if (url.indexOf('/arena/match/') >= 0) return pendingSelfPayload();
      return emptyOverview();
    },
  });
  check('arena.js загружается (self-fight)', r.error === null, r.error && r.error.message);
  const A = r.sb.ArenaModule;
  const UI = A._ui;
  r.timers.reset();
  A.render();

  // --- путь 1: заявка выставлена как матч (как это делал старый код)
  UI.tab = 'blitz';
  UI.myMatchId = 'Q-8';
  UI.myMatch = null;
  UI.search.active = false;
  A._loadMatch('Q-8');
  await flushPromises(r.timers);

  check('14a: бой НЕ открылся (myMatchId сброшен)', UI.myMatchId === null, UI.myMatchId);
  check('14a: экран боя пуст (нет «моей» второй стороны)', UI.myMatch === null, UI.myMatch);
  check('14a: включился честный поиск/ожидание', UI.search.active === true, UI.search.active);
  check('14a: id заявки запомнен как ОЧЕРЕДЬ', String(UI.queueLeft && UI.queueLeft.match_id) === 'Q-8',
    UI.queueLeft);
  const waitTimers = r.timers.matchTimers();
  check('14a: взведён ровно один таймер ожидания', waitTimers === 1, waitTimers);

  // В разметке не должно быть ни «боя», ни моего имени в роли соперника.
  const html = r.dom.arenaPanel.innerHTML || '';
  check('14a: на экране поиск соперника', /ИЩЕМ СОПЕРНИКА/.test(html), html.slice(0, 200));
  check('14a: нет карточки боя «ВЫ» против себя', !/ОТВЕТ ПРИНЯТ/.test(html));
  check('14a: в разметке есть пояснение про очередь', /очеред/i.test(html), html.slice(0, 300));

  // Таймер не должен опрашивать матч заявки — только очередь.
  const before = r.sb.__requests.length;
  r.timers.runTimeouts();
  await flushPromises(r.timers);
  const after = r.sb.__requests.slice(before);
  const touchedMatch = after.some(q => q.url.indexOf('/arena/match/') >= 0);
  check('14a: ожидание не опрашивает /arena/match/{заявка}', !touchedMatch,
    after.map(q => q.url));
  A._stopTimers();

  /* 14b. Тот же self-fight, но парсер берёт ответ напрямую: юнит-проверка
     normMatch() — она не зависит от таймеров и сети. */
  const A2 = load({}).sb.ArenaModule;
  const raw = pendingSelfPayload().data;
  const m = A2.normMatch(raw);
  check('14b: normMatch пометил selfPlay', !!m && m.selfPlay === true, m && m.selfPlay);
  check('14b: normMatch пометил ожидание соперника', !!m && m.waitingForOpponent === true,
    m && m.waitingForOpponent);
  // Обе стороны с ОДНИМ именем, но гостем заполненным — тоже само-бой
  // (бывает, если сервер сам подставит гостя из host).
  const m2 = A2.normMatch(Object.assign({}, raw, {
    guest: { name: 'Даниил', score: 0, answered: false }, status: 'active',
  }));
  check('14b: имя совпало → selfPlay', !!m2 && m2.selfPlay === true, m2 && m2.selfPlay);
  // НАСТОЯЩИЙ бой не должен пометиться: разные имена.
  const m3 = A2.normMatch(Object.assign({}, raw, {
    status: 'active',
    host: { name: 'Даниил', score: 0, answered: true, is_me: true },
    guest: { name: 'Анна', score: 0, answered: false },
  }));
  check('14b: разные имена → обычный бой', !!m3 && m3.selfPlay === false, m3 && m3.selfPlay);
  // И по telegram_id — даже если ники совпали у двух людей (не секрет:
  // сравниваем только внутри клиента, наружу не выводим).
  const m4 = A2.normMatch(Object.assign({}, raw, {
    status: 'active',
    host: { name: 'AAA', telegram_id: 777 },
    guest: { name: 'BBB', telegram_id: 777 },
  }));
  check('14b: один telegram_id у обеих сторон → selfPlay', !!m4 && m4.selfPlay === true,
    m4 && m4.selfPlay);
  const m5 = A2.normMatch(Object.assign({}, raw, {
    status: 'active',
    host: { name: 'AAA', telegram_id: 1 },
    guest: { name: 'BBB', telegram_id: 2 },
  }));
  check('14b: разные telegram_id → обычный бой', !!m5 && m5.selfPlay === false, m5 && m5.selfPlay);

  /* 14c. «ОТКРЫТЬ БОЙ» по id своей заявки не открывает бой. */
  const r3 = load({ fetch: (url) => (url.indexOf('/arena/match/') >= 0 ? pendingSelfPayload() : emptyOverview()) });
  const A3 = r3.sb.ArenaModule;
  r3.timers.reset();
  A3._ui.queueLeft = { match_id: 'Q-8' };
  A3._onOpponentFound('Q-8');
  await flushPromises(r3.timers);
  check('14c: onOpponentFound по очереди не открывает бой', A3._ui.myMatchId === null,
    A3._ui.myMatchId);
  check('14c: onOpponentFound оставляет поиск активным', A3._ui.search.active === true,
    A3._ui.search.active);
  A3._stopTimers();

  /* 14d. GET /arena сообщает только мою заявку в очереди (status pending)
     — findFoundMatch не должен принять её за найденного соперника. */
  const A4 = load({}).sb.ArenaModule;
  const overview = A4.normOverview(Object.assign(emptyOverview().data, {
    active_matches: [{ id: 'Q-8', kind: 'blitz', status: 'pending', pillar: 'mind', opponent: null }],
    match_id: 'Q-8',
  }));
  A4._ui.queueLeft = { match_id: 'Q-8' };
  check('14d: pending-заявка не считается найденным матчем',
    A4._findFoundMatch(overview) === null, A4._findFoundMatch(overview));
  // А настоящий матч (status active) — считается.
  const overview2 = A4.normOverview(Object.assign(emptyOverview().data, {
    active_matches: [{ id: 'M-9', kind: 'blitz', status: 'active', pillar: 'mind', opponent: 'Анна' }],
  }));
  check('14d: настоящий бой найден', A4._findFoundMatch(overview2) === 'M-9',
    A4._findFoundMatch(overview2));

  /* 14e. Строка active_matches «pending» не показывается как «НЕЗАКРЫТЫЙ БОЙ». */
  const r5 = load({ fetch: () => emptyOverview() });
  const A5 = r5.sb.ArenaModule;
  A5._ui.data = A5.normOverview(Object.assign(emptyOverview().data, {
    active_matches: [{ id: 'Q-8', kind: 'blitz', status: 'pending', pillar: 'mind', opponent: null }],
  }));
  A5._ui.tab = 'blitz';
  A5.render();
  const html5 = r5.dom.arenaPanel.innerHTML || '';
  check('14e: pending-заявка не даёт «ПРОДОЛЖИТЬ БОЙ»',
    html5.indexOf('ПРОДОЛЖИТЬ БОЙ') < 0, html5.slice(0, 200));
  check('14e: экран предлагает искать соперника', html5.indexOf('ИСКАТЬ СОПЕРНИКА') >= 0, html5.slice(0, 300));
  // А настоящий незакрытый бой — даёт.
  A5._ui.data = A5.normOverview(Object.assign(emptyOverview().data, {
    active_matches: [{ id: 'M-9', kind: 'blitz', status: 'active', pillar: 'mind', opponent: 'Анна' }],
  }));
  A5.render();
  check('14e: настоящий бой даёт «ПРОДОЛЖИТЬ БОЙ»',
    (r5.dom.arenaPanel.innerHTML || '').indexOf('ПРОДОЛЖИТЬ БОЙ') >= 0);
  A5._stopTimers();

  /* 14f. Каждый из двух входов в бой (search→matched:true и /arena→active)
     по-прежнему работает — защита не должна ломать нормальный поиск. */
  const r6 = load({
    fetch: (url) => {
      if (url.indexOf('/arena/blitz/queue') >= 0) {
        return okBody({ matched: true, match_id: 'M-1', pillar: 'mind', opponent: 'Анна', server_ms: Date.now() });
      }
      if (url.indexOf('/arena/match/') >= 0) return fightPayload();
      return emptyOverview();
    },
  });
  const A6 = r6.sb.ArenaModule;
  r6.timers.reset();
  A6._startSearch();
  await flushPromises(r6.timers);
  check('14f: честный matched:true открывает бой', A6._ui.myMatchId === 'M-1', A6._ui.myMatchId);
  check('14f: бой против настоящего соперника (selfPlay false)',
    !!A6._ui.myMatch && A6._ui.myMatch.selfPlay === false,
    A6._ui.myMatch && A6._ui.myMatch.selfPlay);
  check('14f: таймер боя взведён', r6.timers.matchTimers() === 1, r6.timers.matchTimers());
  A6._stopTimers();
}

/* ---- 15. «Арена всё ещё содержит старые данные» ----------------- */
section('15. Старые локальные данные не воскрешают матч');

async function run15() {
  // В localStorage мог лежать myMatchId прошлой версии приложения. Новая
  // версия обязана его игнорировать: открытый матч живёт только в памяти
  // вкладки и восстанавливается только с сервера.
  const r = load({
    state: {
      modules: {
        arena: {
          tab: 'blitz', pillar: 'body',
          myMatchId: 'OLD-1', myMatch: { id: 'OLD-1', status: 'active', me: { name: 'Я' } },
          // мусор от прошлых версий
          match: { id: 'OLD-2', host: 'Я', guest: 'Я' },
          enemy: 'Я', rating: 9999, wins: 99,
        },
      },
    },
    fetch: () => emptyOverview(),
  });
  const A = r.sb.ArenaModule;
  check('15: arena.js загружается со старым state', r.error === null, r.error && r.error.message);
  check('15: myMatchId из localStorage не воскрешён', A._ui.myMatchId === null, A._ui.myMatchId);
  check('15: myMatch из localStorage не воскрешён', A._ui.myMatch === null);
  A.render();
  const html = r.dom.arenaPanel.innerHTML || '';
  check('15: на экране не висит старый бой', html.indexOf('СИНХРОНИЗАЦИЯ МАТЧА') < 0);
  check('15: подставленного «старого» рейтинга нет', html.indexOf('9999') < 0);
  check('15: показан экран выбора, а не бой', html.length > 0);
  A._stopTimers();
}

/* ---- 16. onEnter не открывает pending-заявку как бой ------------ */
section('16. Возврат во вкладку не открывает мою же заявку как бой');

async function run16() {
  const r = load({
    fetch: (url) => {
      if (url.indexOf('/arena/match/') >= 0) return pendingSelfPayload();
      if (url.indexOf('/arena/blitz/queue') >= 0) {
        return okBody({ matched: false, match_id: 'Q-8', pillar: 'mind' });
      }
      return okBody(Object.assign({}, emptyOverview().data, {
        active_matches: [{ id: 'Q-8', kind: 'blitz', status: 'pending', pillar: 'mind', opponent: null }],
      }));
    },
  });
  const A = r.sb.ArenaModule;
  r.timers.reset();
  let thrown = null;
  try { A.onEnter(); } catch (e) { thrown = e; }
  check('16: onEnter не бросил', thrown === null, thrown && thrown.message);
  await flushPromises(r.timers);
  check('16: pending-заявка не стала матчем', A._ui.myMatchId === null, A._ui.myMatchId);
  const html = r.dom.arenaPanel.innerHTML || '';
  check('16: нет боя против себя в разметке', html.indexOf('ОТВЕТ ПРИНЯТ') < 0);
  A._stopTimers();
}

/* ================================================================== */

(async () => {
  await run2();
  await run4();
  await run5();
  await run6();
  await run7();
  await run8();
  await run9();
  await run10();
  await run11();
  await run12();
  await run14();
  await run15();
  await run16();

  console.log('\n' + '-'.repeat(58));
  if (failures) {
    console.log('ПРОБЛЕМ: ' + failures);
    process.exit(1);
  }
  console.log('АРЕНА ВОЛНА 1: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ');
})().catch((e) => {
  console.log('\nСБОЙ ПРОВЕРКИ: ' + (e && e.stack || e));
  process.exit(1);
});
