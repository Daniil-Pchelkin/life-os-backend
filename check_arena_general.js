/**
 * Арена: клиентская проверка обычного поиска собеседника (без темы) и
 * подписи темы, победившей на матче.
 *
 * Запуск:  node check_arena_general.js   (код возврата 1 = есть проблемы)
 *
 * arena.js грузится в песочницу Node (vm) с минимальной заглушкой DOM;
 * apiFetch подменяется фейковым сервером, который отвечает как FastAPI:
 *   GET  /arena/debates            -> обзор (active/verification/history)
 *   GET  /arena/debates/{id}       -> карточка дебата
 *   POST /arena/debates/queue      -> {matched, debate}
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.resolve(__dirname, '..', 'life-os-frontend', 'js', 'arena.js'), 'utf8');

let failures = 0;
function check(name, cond, detail) {
    if (cond) {
        process.stdout.write('  ok   ' + name + '\n');
    } else {
        failures++;
        process.stdout.write('  FAIL ' + name + (detail !== undefined ? ' -> ' + String(detail).slice(0, 300) : '') + '\n');
    }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function flush() {
    for (let i = 0; i < 30; i++) {
        await Promise.resolve();
        await sleep(0);
    }
}

function makeEnv(server) {
    const state = { html: '', css: null, listeners: {}, docListeners: {}, timers: new Map(), nextTimer: 1, elements: {} };
    const panel = {
        addEventListener(type, fn) { state.listeners[type] = fn; },
        contains() { return false; },
        setAttribute() {},
        getAttribute() { return null; }
    };
    Object.defineProperty(panel, 'innerHTML', {
        get() { return state.html; },
        set(v) { state.html = String(v); }
    });
    state.elements['arena-panel'] = panel;
    const document = {
        visibilityState: 'visible',
        activeElement: null,
        head: {
            appendChild(el) { state.elements[el.id || 'style'] = el; state.css = el; }
        },
        createElement() { return { id: '', textContent: '', innerHTML: '' }; },
        getElementById(id) { return state.elements[id] || null; },
        addEventListener(type, fn) { state.docListeners[type] = fn; }
    };
    const sandbox = {
        document: document,
        console: { log() {}, warn() {}, error() {}, info() {} },
        setTimeout(fn, ms) { const id = state.nextTimer++; state.timers.set(id, { fn: fn, ms: ms || 0 }); return id; },
        clearTimeout(id) { state.timers.delete(id); },
        setInterval() { return 0; },
        clearInterval() {},
        navigator: { userAgent: 'node', language: 'ru' },
        location: { origin: 'https://example.test', href: 'https://example.test/' },
        localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
        sessionStorage: { getItem() { return '1'; }, setItem() {}, removeItem() {} },
        apiFetch(url, init) {
            state.requests = state.requests || [];
            state.requests.push({ url: String(url), init: init || {} });
            return Promise.resolve(server.handle(String(url), init || {}));
        }
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(SRC, sandbox, { filename: 'arena.js' });
    return { sandbox: sandbox, state: state, panel: panel };
}

/* Фейковый сервер: отвечает по текущему сценарию. */
function makeServer() {
    const s = {
        detail: null,
        activeId: 0,
        queueResponse: null,
        queueCalls: [],
        handle(url, init) {
            const method = String(init.method || 'GET').toUpperCase();
            if (url === '/arena/debates' && method === 'GET') {
                return {
                    ok: true, status: 200,
                    data: {
                        status: 'success', ok: true,
                        stats: { rating: 1250, wins: 1, losses: 0, draws: 0 },
                        rank: 'ОПЕРАТОР', winrate: 100,
                        active: s.activeId ? [s.detail] : [],
                        verification: [], history: [],
                        server_ms: Date.now()
                    }
                };
            }
            if (url === '/arena/debates/queue' && method === 'POST') {
                s.queueCalls.push(JSON.parse(JSON.stringify(init.body)));
                return { ok: true, status: 200, data: s.queueResponse };
            }
            const m = /^\/arena\/debates\/(\d+)$/.exec(url);
            if (m && method === 'GET') {
                return { ok: true, status: 200, data: { status: 'success', ok: true, debate: JSON.parse(JSON.stringify(s.detail)) } };
            }
            return { ok: false, status: 404, data: { ok: false, detail: 'not found' } };
        }
    };
    return s;
}

function click(sb, state, act, extra) {
    const target = {
        getAttribute(name) {
            if (name === 'data-act') return act;
            return extra && Object.prototype.hasOwnProperty.call(extra, name) ? extra[name] : null;
        },
        parentNode: null
    };
    state.listeners.click({ target: target });
}

const ISO = new Date().toISOString();

function summaryBase(extra) {
    return Object.assign({
        id: 77, status: 'waiting', my_role: 'host', host_name: 'Я', guest_name: null,
        opponent_name: null, opponent_rating: null, my_pick: null, opponent_pick: null,
        can_pick: false, topic: null, category: '', category_label: '',
        search_mode: 'topic', guest_search_mode: null, topic_source: null,
        topic_owner_name: null, topic_hidden: false, messages: [],
        created_at: ISO, matched_at: null,
        votes_total: 0, votes_needed: 4, my_rank: 1250
    }, extra || {});
}

(async function main() {
    console.log('АРЕНА — ОБЩИЙ ПОИСК СОБЕСЕДНИКА (КЛИЕНТ)');

    console.log('=== 1. Кнопка есть в разметке, обработчик подключён ===');
    check('в исходнике есть кнопка data-act="search-general"', SRC.indexOf('data-act="search-general"') >= 0);
    check('в исходнике есть обработчик search-general', SRC.indexOf('act === "search-general"') >= 0);
    check('есть подпись «НАЙТИ СОБЕДНИКА»', SRC.indexOf('НАЙТИ СОБЕДНИКА') >= 0);
    check('есть функция startGeneralSearch', SRC.indexOf('function startGeneralSearch()') >= 0);

    const server = makeServer();
    const env = makeEnv(server);
    const sb = env.sandbox;
    const state = env.state;

    sb.ArenaModule.render();
    await flush();
    check('настройка отрисована', state.html.indexOf('ar2-setup') >= 0, state.html.slice(0, 120));
    check('кнопка обычного поиска видна', state.html.indexOf('data-act="search-general"') >= 0);
    check('кнопка по теме осталась', state.html.indexOf('data-act="search"') >= 0);
    check('есть пояснение про свободный разговор', state.html.indexOf('свободный разговор') >= 0);

    console.log('=== 2. Клик по «НАЙТИ СОБЕДНИКА»: POST без темы и категории ===');
    const genWaiting = summaryBase({
        id: 77, status: 'waiting', my_role: 'host', topic: null,
        search_mode: 'general', guest_search_mode: null, category: '', category_label: ''
    });
    server.queueResponse = { status: 'success', ok: true, matched: false, mode: 'general', category: '', debate: genWaiting };
    server.detail = genWaiting;
    server.activeId = 77;
    click(sb, state, 'search-general');
    await flush();
    const lastQueue = server.queueCalls[server.queueCalls.length - 1];
    check('POST /arena/debates/queue вызван', server.queueCalls.length === 1, JSON.stringify(server.queueCalls));
    check('payload ровно {mode:"general"}', JSON.stringify(lastQueue) === JSON.stringify({ mode: 'general' }), JSON.stringify(lastQueue));
    check('нет ключей topic/category', lastQueue && !('topic' in lastQueue) && !('category' in lastQueue));

    console.log('=== 3. Экран ожидания общего поиска ===');
    check('заголовок «ОБЩИЙ ПОИСК»', state.html.indexOf('ОБЩИЙ ПОИСК') >= 0);
    check('заголовок «Ищем собеседника без темы»', state.html.indexOf('Ищем собеседника без темы') >= 0);
    check('карточка «ТЕМА НЕ ВЫБРАНА»', state.html.indexOf('ТЕМА НЕ ВЫБРАНА') >= 0);
    check('«БЕЗ КАТЕГОРИИ»', state.html.indexOf('БЕЗ КАТЕГОРИИ') >= 0);
    check('нет чужого ярлыка ПСИХОЛОГИЯ', state.html.indexOf('ПСИХОЛОГИЯ') < 0, state.html.slice(0, 200));
    check('кнопка «ОСТАНОВИТЬ ПОИСК» на месте', state.html.indexOf('data-act="cancel-search"') >= 0);
    check('нет утечки темы (topic_hidden не показываем)', state.html.indexOf('ТВОЯ ТЕМА') < 0);

    console.log('=== 4. Активный матч: general vs general ===');
    const genActive = summaryBase({
        id: 77, status: 'active', my_role: 'host', guest_name: 'Собеседник', opponent_name: 'Собеседник',
        topic: '', topic_hidden: false, search_mode: 'general', guest_search_mode: 'general',
        category: '', category_label: '', topic_source: null, topic_owner_name: null
    });
    server.detail = genActive;
    server.activeId = 77;
    sb.ArenaModule.refresh();
    await flush();
    check('карточка дебатов отрисована', state.html.indexOf('ar2-debate') >= 0, state.html.slice(0, 150));
    check('категория «СВОБОДНЫЙ РАЗГОВОР»', state.html.indexOf('СВОБОДНЫЙ РАЗГОВОР') >= 0);
    check('тема «Свободный разговор»', state.html.indexOf('Свободный разговор') >= 0);
    check('нет ярлыка ПСИХОЛОГИЯ', state.html.indexOf('ПСИХОЛОГИЯ') < 0);
    check('нет бейджа источника темы (темы нет)', state.html.indexOf('ar2-topic-source') < 0);
    check('поле ввода сообщения на месте', state.html.indexOf('data-field="message"') >= 0);

    console.log('=== 5. Матч topic vs topic: победила тема соперника по рейтингу ===');
    const hostWins = summaryBase({
        id: 78, status: 'active', my_role: 'guest', guest_name: 'Я', host_name: 'Хозяин',
        opponent_name: 'Хозяин', topic: 'Хозяин: тема победителя', topic_hidden: false,
        search_mode: 'topic', guest_search_mode: 'topic', category: 'career', category_label: 'КАПИТАЛ',
        topic_source: 'host', topic_owner_name: 'Хозяин', host_topic: 'Хозяин: тема победителя'
    });
    server.detail = hostWins;
    server.activeId = 78;
    sb.ArenaModule.refresh();
    await flush();
    check('тема победителя видна', state.html.indexOf('Хозяин: тема победителя') >= 0);
    check('категория победителя (КАПИТАЛ)', state.html.indexOf('КАПИТАЛ') >= 0);
    check('бейдж «ТЕМА ПО РЕЙТИНГУ»', state.html.indexOf('ТЕМА ПО РЕЙТИНГУ') >= 0);
    check('подпись «СОПЕРНИКА · ХОЗЯИН»', state.html.indexOf('СОПЕРНИКА · ХОЗЯИН') >= 0);

    console.log('=== 6. Матч topic vs topic: победила моя тема ===');
    const meHost = summaryBase({
        id: 79, status: 'active', my_role: 'host', host_name: 'Я', guest_name: 'Соперник',
        opponent_name: 'Соперник', topic: 'Моя тема', topic_hidden: false,
        search_mode: 'topic', guest_search_mode: 'topic', category: 'mind', category_label: 'РАЗУМ',
        topic_source: 'host', topic_owner_name: 'Я'
    });
    server.detail = meHost;
    server.activeId = 79;
    sb.ArenaModule.refresh();
    await flush();
    check('моя тема видна', state.html.indexOf('Моя тема') >= 0);
    check('бейдж «ТЕМА ПО РЕЙТИНГУ» + «ТВОЯ»', state.html.indexOf('ТЕМА ПО РЕЙТИНГУ') >= 0 && state.html.indexOf('>ТВОЯ<') >= 0);
    check('категория РАЗУМ', state.html.indexOf('РАЗУМ') >= 0);

    console.log('=== 7. Матч general (я) vs topic (соперник): тема из поиска соперника ===');
    const mixed = summaryBase({
        id: 80, status: 'active', my_role: 'host', host_name: 'Я', guest_name: 'Соперник',
        opponent_name: 'Соперник', topic: 'Тема соперника', topic_hidden: false,
        search_mode: 'general', guest_search_mode: 'topic', category: 'mind', category_label: 'РАЗУМ',
        topic_source: 'guest', topic_owner_name: 'Соперник'
    });
    server.detail = mixed;
    server.activeId = 80;
    sb.ArenaModule.refresh();
    await flush();
    check('тема соперника видна', state.html.indexOf('Тема соперника') >= 0);
    check('бейдж «ТЕМА ИЗ ПОИСКА СО СВОЕЙ ТЕМОЙ»', state.html.indexOf('ТЕМА ИЗ ПОИСКА СО СВОЕЙ ТЕМОЙ') >= 0);
    check('подпись «СОПЕРНИКА · СОПЕРНИК»', state.html.indexOf('СОПЕРНИКА · СОПЕРНИК') >= 0);
    check('нет подписи «ТЕМА ПО РЕЙТИНГУ»', state.html.indexOf('ТЕМА ПО РЕЙТИНГУ') < 0);

    console.log('=== 8. XSS в теме/имени не проходит ===');
    const evil = summaryBase({
        id: 81, status: 'active', my_role: 'host', host_name: 'Я', guest_name: '<img src=x onerror=1>',
        opponent_name: '<img src=x onerror=1>', topic: '<img src=x onerror=1>', topic_hidden: false,
        search_mode: 'topic', guest_search_mode: 'topic', category: 'mind', category_label: 'РАЗУМ',
        topic_source: 'host', topic_owner_name: 'Я'
    });
    server.detail = evil;
    server.activeId = 81;
    sb.ArenaModule.refresh();
    await flush();
    check('сырого <img в разметке нет', state.html.indexOf('<img src=x') < 0);
    check('тема экранирована', state.html.indexOf('&lt;img src=x onerror=1&gt;') >= 0);

    console.log('=== 9. Завершённый общий матч: итог без темы и категории ===');
    const doneGeneral = summaryBase({
        id: 82, status: 'finished', my_role: 'host', host_name: 'Я', guest_name: 'Соперник',
        opponent_name: 'Соперник', topic: '', topic_hidden: false, search_mode: 'general',
        guest_search_mode: 'general', category: '', category_label: '', topic_source: null,
        my_pick: 'me', opponent_pick: 'me', my_result: 'win', result: 'host', resolution: 'agreement',
        my_delta: 12, picks: { host: 'me', guest: 'me' }, finished_at: ISO
    });
    server.detail = doneGeneral;
    server.activeId = 82;
    sb.ArenaModule.refresh();
    await flush();
    check('итог отрисован', state.html.indexOf('ar2-result') >= 0);
    check('итог: «СВОБОДНЫЙ РАЗГОВОР»', state.html.indexOf('СВОБОДНЫЙ РАЗГОВОР') >= 0);
    check('итог: тема «Свободный разговор»', state.html.indexOf('Свободный разговор') >= 0);
    check('итог: нет ПСИХОЛОГИЯ', state.html.indexOf('ПСИХОЛОГИЯ') < 0);
    check('итог: нет бейджа темы', state.html.indexOf('ar2-topic-source') < 0);
    check('итог: рейтинг +12', state.html.indexOf('+12') >= 0);

    console.log('=== 10. Старый поиск по теме шлёт mode:"topic" и тему/категорию ===');
    server.activeId = 0;
    server.detail = null;
    server.queueCalls.length = 0;
    /* После итога экран возвращается к настройке кнопкой «НОВАЯ ДУЭЛЬ». */
    click(sb, state, 'new');
    await flush();
    check('снова настройка', state.html.indexOf('ar2-setup') >= 0);
    check('после «НОВАЯ ДУЭЛЬ» очередь не вызывалась', server.queueCalls.length === 0);
    sb.ArenaModule.__state.topic = 'Моя тема о рисках';
    sb.ArenaModule.__state.category = 'career';
    const topicWaiting = summaryBase({
        id: 83, status: 'waiting', my_role: 'host', topic: 'Моя тема о рисках', topic_hidden: true,
        search_mode: 'topic', guest_search_mode: null, category: 'career', category_label: 'КАПИТАЛ',
        host_topic: 'Моя тема о рисках'
    });
    server.queueResponse = { status: 'success', ok: true, matched: false, mode: 'topic', category: 'career', debate: topicWaiting };
    server.detail = topicWaiting;
    server.activeId = 83;
    click(sb, state, 'search');
    await flush();
    const topicPayload = server.queueCalls[server.queueCalls.length - 1];
    check('payload темы: mode/category/topic', JSON.stringify(topicPayload) === JSON.stringify({ mode: 'topic', category: 'career', topic: 'Моя тема о рисках' }), JSON.stringify(topicPayload));
    check('экран поиска по теме: «ПОИСК СОПЕРНИКА»', state.html.indexOf('ПОИСК СОПЕРНИКА') >= 0);
    check('экран поиска по теме: заголовок «Ищем того, кто готов спорить»', state.html.indexOf('Ищем того, кто готов спорить') >= 0);
    check('экран поиска по теме: моя тема и категория', state.html.indexOf('Моя тема о рисках') >= 0 && state.html.indexOf('КАПИТАЛ') >= 0);
    check('экран поиска по теме: «ТВОЯ ТЕМА»', state.html.indexOf('ТВОЯ ТЕМА') >= 0);

    console.log('');
    if (failures) {
        console.log('ПРОВАЛЕНО ПРОВЕРОК: ' + failures);
        process.exit(1);
    }
    console.log('ВСЕ ПРОВЕРКИ ОБЩЕГО ПОИСКА ПРОШЛИ');
})().catch(function (e) {
    console.error(e && e.stack ? e.stack : e);
    process.exit(1);
});
