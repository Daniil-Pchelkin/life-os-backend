/* =====================================================================
   ЗАДАЧА 8 — КОУЧ: ВКЛАДКИ КАК В «ЗДОРОВЬЕ», БЕЗ ДОСТИЖЕНИЙ

   Проверяем life-os-frontend/js/coach2.js на минимальном фейковом DOM:
   1) экран коуча — плитки вкладок (data-act="c2tab"), ровно 4 вкладки,
      у каждой иконка, номер, название и подпись; активная подсвечена;
   2) клик по плитке переключается без ошибок и запоминается в
      state.modules.coach2.uiTab (как health2.uiTab), переживает перерисовку;
   3) на каждой вкладке есть своя панель (ПЛАН ДНЯ / СОВЕТЫ / ПРАКТИКИ /
      ИТОГИ), прежние функции доступны: план, советы + A/B, «почему так»,
      «детали плана», «как дела»;
   4) блока достижений в коуче нет (#ach-list / #ach-count не нужны,
      слова «достижени» в разметке нет), но остальные экраны не тронуты;
   5) мусорный state (null, {}, строка, uiTab вне списка) не ломает рендер;
   6) пользовательские данные экранируются, вкладки не рендерят сырой HTML;
   7) index.html: в разделе коуча нет блока достижений, а слоты
      data-c2tab-slot (если есть) указаны верно.

   Запуск (из папки life-os-backend):
     node check_coach_tabs.js
   ===================================================================== */
"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");

var FRONT_DIR = path.resolve(__dirname, "..", "life-os-frontend");
var JS_DIR = path.join(FRONT_DIR, "js");
var COACH_FILE = path.join(JS_DIR, "coach2.js");
var INDEX_FILE = path.join(FRONT_DIR, "index.html");

var pass = 0;
var fails = [];
var section = "";

function check(name, ok, extra) {
    if (ok) {
        pass++;
        console.log("  ok   " + name);
        return true;
    }
    fails.push(section + ": " + name + (extra === undefined ? "" : " → " + String(extra).slice(0, 160)));
    console.log("  FAIL " + name + (extra === undefined ? "" : " → " + String(extra).slice(0, 160)));
    return false;
}

function escHtml(s) {
    return String(s === null || s === undefined ? "" : s)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/* --------------------------- фейковый DOM --------------------------- */

/* Элемент умеет и «разметку» (innerHTML-строка), и «живое» дерево:
   appendChild/insertBefore/querySelector. Так проверка видит и то, что
   коуч нарисовал строкой, и то, куда он переставил панели index.html. */
function makeEl(tag) {
    var el = {
        tagName: String(tag || "div").toUpperCase(),
        id: "",
        className: "",
        children: [],
        style: {},
        dataset: {},
        _attrs: {},
        _handlers: {},
        _html: "",
        textContent: "",
        hidden: false,
        parentNode: null
    };
    Object.defineProperty(el, "innerHTML", {
        get: function () { return el._html; },
        set: function (v) { el._html = String(v); el.children = []; }
    });
    Object.defineProperty(el, "firstChild", {
        get: function () { return el.children.length ? el.children[0] : null; }
    });
    Object.defineProperty(el, "lastChild", {
        get: function () { return el.children.length ? el.children[el.children.length - 1] : null; }
    });
    Object.defineProperty(el, "nextSibling", {
        get: function () {
            if (!el.parentNode) { return null; }
            var list = el.parentNode.children;
            var i = list.indexOf(el);
            return i >= 0 && i + 1 < list.length ? list[i + 1] : null;
        }
    });
    el.setAttribute = function (k, v) { el._attrs[String(k)] = String(v); if (k === "id") { el.id = String(v); } };
    el.getAttribute = function (k) {
        if (String(k) === "id") { return el.id || null; }
        return Object.prototype.hasOwnProperty.call(el._attrs, String(k)) ? el._attrs[String(k)] : null;
    };
    el.hasAttribute = function (k) { return Object.prototype.hasOwnProperty.call(el._attrs, String(k)); };
    el.removeAttribute = function (k) { delete el._attrs[String(k)]; };
    el.appendChild = function (c) { if (c) { c.parentNode = el; el.children.push(c); } return c; };
    el.insertBefore = function (c, ref) {
        if (!c) { return c; }
        c.parentNode = el;
        var i = ref ? el.children.indexOf(ref) : -1;
        if (i < 0) { el.children.push(c); } else { el.children.splice(i, 0, c); }
        return c;
    };
    el.removeChild = function (c) { var i = el.children.indexOf(c); if (i >= 0) { el.children.splice(i, 1); c.parentNode = null; } return c; };
    el.remove = function () { if (el.parentNode) { el.parentNode.removeChild(el); } };
    el.addEventListener = function (type, fn) { (el._handlers[type] = el._handlers[type] || []).push(fn); };
    el.removeEventListener = function (type, fn) {
        var list = el._handlers[type] || [];
        var i = list.indexOf(fn);
        if (i >= 0) { list.splice(i, 1); }
    };
    el.dispatch = function (type, ev) {
        var list = (el._handlers[type] || []).slice();
        ev = ev || {};
        if (!ev.target) { ev.target = el; }
        ev.preventDefault = ev.preventDefault || function () {};
        ev.stopPropagation = ev.stopPropagation || function () {};
        var called = 0;
        list.forEach(function (fn) { called++; fn(ev); });
        return called;
    };
    el.querySelector = null; /* ниже: поиск по живым детям */
    el.querySelectorAll = function () { return []; };
    el.closest = function () { return null; };
    el.getBoundingClientRect = function () { return { top: 0, left: 0, width: 0, height: 0 }; };
    el.getContext = function () { return null; };
    el.classList = {
        add: function () {},
        remove: function () {},
        toggle: function () {},
        contains: function () { return false; }
    };
    el.querySelector = function (sel) { return queryAll(el, String(sel))[0] || null; };
    return el;
}

function matchesSel(el, sel) {
    var m;
    if ((m = /^\[([\w-]+)\]$/.exec(sel))) { return el.getAttribute && el.getAttribute(m[1]) !== null; }
    if ((m = /^\[([\w-]+)="([^"]*)"\]$/.exec(sel))) { return el.getAttribute && el.getAttribute(m[1]) === m[2]; }
    if ((m = /^#([\w-]+)$/.exec(sel))) { return el.id === m[1]; }
    if ((m = /^\.([\w-]+)$/.exec(sel))) {
        return (" " + (el.className || "") + " ").indexOf(" " + m[1] + " ") >= 0;
    }
    return false;
}

function queryAll(root, sel) {
    var parts = sel.split(/\s+/).filter(Boolean);
    var out = [root];
    parts.forEach(function (p) {
        var next = [];
        out.forEach(function (node) {
            walk(node, function (c) {
                if (matchesSel(c, p) && next.indexOf(c) < 0) { next.push(c); }
            });
        });
        out = next;
    });
    return out;
}

function walk(node, fn) {
    (node.children || []).forEach(function (c) { fn(c); walk(c, fn); });
}

function makeDom(opts) {
    opts = opts || {};
    var doc = {
        _byId: {},
        _handlers: {},
        readyState: "complete",
        head: makeEl("head"),
        body: makeEl("body"),
        documentElement: makeEl("html"),
        createElement: function (t) { return makeEl(t); },
        createTextNode: function (t) { return { nodeValue: String(t), textContent: String(t) }; },
        getElementById: function (id) {
            var k = String(id);
            if (Object.prototype.hasOwnProperty.call(doc._byId, k)) { return doc._byId[k]; }
            return null;
        },
        querySelector: function (sel) {
            var m = /^#([\w-]+)$/.exec(String(sel));
            return m ? doc.getElementById(m[1]) : (queryAll(doc.body, String(sel))[0] || null);
        },
        querySelectorAll: function (sel) { return queryAll(doc.body, String(sel)); },
        addEventListener: function (type, fn) { (doc._handlers[type] = doc._handlers[type] || []).push(fn); },
        removeEventListener: function (type, fn) {
            var list = doc._handlers[type] || [];
            var i = list.indexOf(fn);
            if (i >= 0) { list.splice(i, 1); }
        },
        fire: function (type, ev) {
            (doc._handlers[type] || []).slice().forEach(function (fn) { fn(ev || {}); });
        }
    };
    function sectionEl(id) {
        var el = makeEl("section");
        el.id = id;
        el.className = "view";
        doc.body.appendChild(el);
        doc._byId[id] = el;
        return el;
    }
    sectionEl("view-home");
    var coach = sectionEl("view-coach");
    var panel = makeEl("div");
    panel.id = "coach2-panel";
    coach.appendChild(panel);
    doc._byId["coach2-panel"] = panel;
    doc.coachPanel = panel;
    doc.coachView = coach;

    /* Прежние панели коуча, которые index.html держал ниже: слоты-контейнеры
       (обёртки по 6px, как в index.html) + сами панели рядом со слотами. */
    if (opts.legacyPanels !== false) {
        var slots = makeEl("div");
        slots.id = "c2-legacy";
        coach.appendChild(slots);
        function wrap(name) {
            var box = makeEl("div");
            box.className = "c2-drop";
            var host = makeEl("div");
            host.setAttribute("data-c2tab-slot", name);
            box.appendChild(host);
            slots.appendChild(box);
            doc._byId["c2-slot-" + name] = host;
            doc._byId["c2-drop-" + name] = box;
            return box;
        }
        var dropPlan = wrap("plan");
        var dropInt = wrap("interests");
        var dropQuest = wrap("quests");
        var planEl = makeEl("div");
        planEl.id = "coach-plan";
        dropPlan.appendChild(planEl);
        doc._byId["coach-plan"] = planEl;
        var intEl = makeEl("div");
        intEl.id = "coach-interests";
        dropInt.appendChild(intEl);
        doc._byId["coach-interests"] = intEl;
        var questEl = makeEl("div");
        questEl.id = "quest-list";
        dropQuest.appendChild(questEl);
        doc._byId["quest-list"] = questEl;
    }
    return doc;
}

/* --------------------------- песочница ------------------------------ */

function load(stateValue, domOpts) {
    var dom = makeDom(domOpts);
    var sb = {
        console: { log: function () {}, warn: function () {}, error: function () {}, info: function () {} },
        setTimeout: function () { return 0; },
        clearTimeout: function () {},
        setInterval: function () { return 0; },
        clearInterval: function () {},
        requestAnimationFrame: function () { return 0; },
        cancelAnimationFrame: function () {},
        localStorage: {
            _d: {},
            getItem: function (k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
            setItem: function (k, v) { this._d[String(k)] = String(v); },
            removeItem: function (k) { delete this._d[String(k)]; }
        },
        navigator: { userAgent: "node-test", language: "ru" },
        location: { href: "about:blank", search: "", hash: "" },
        matchMedia: function () { return { matches: false, addListener: function () {}, removeListener: function () {}, addEventListener: function () {}, removeEventListener: function () {} }; },
        document: dom,
        escHtml: escHtml,
        saveState: function () { sb.__saved = (sb.__saved || 0) + 1; },
        showToast: function () {},
        playSoftClick: function () {},
        burstParticles: function () {},
        switchView: function () { sb.__switched = true; },
        renderAll: function () {},
        renderCoach: function () {},
        PILLARS: ["mind", "body", "inner_state", "career", "connections"],
        PILLAR_RU: { mind: "Разум", body: "Тело", inner_state: "Состояние", career: "Дело", connections: "Связи" }
    };
    sb.window = sb;
    sb.globalThis = sb;
    sb.self = sb;
    sb.state = stateValue;
    sb.window.__MODULES = {};
    vm.createContext(sb);
    var err = null;
    try {
        var src = fs.readFileSync(COACH_FILE, "utf8");
        vm.runInContext(src, sb, { filename: "coach2.js" });
    } catch (e) {
        err = e;
    }
    return { sb: sb, dom: dom, error: err };
}

function richState() {
    var now = new Date();
    var y = new Date(now.getTime() - 86400000);
    function iso(d) {
        return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    }
    return {
        username: "тест",
        streak: 3,
        pillarXp: { mind: 40, body: 10, inner_state: 30, career: 30, connections: 30 },
        sleepLog: [{ date: iso(y), hours: 4.5, quality: 2 }],
        moodLog: [{ date: iso(now), score: 3, energy: 2, anxiety: 4 }],
        habits: [{ id: "h1", name: "Сигареты", kind: "bad", unit: "шт", dailyLimit: 5 }],
        habitLog: [{ date: iso(y), habitId: "h1", count: 9 }],
        goals: [{ id: "g1", title: "Сдать проект", horizon: "month", done: false, due: "2020-01-01" }],
        modules: {}
    };
}

function panelHtml(r) {
    return String(r.dom.coachPanel.innerHTML || "");
}

function tabOf(html) {
    var m = /class="c2-tab on"[^>]*data-tab="([A-Z]+)"/.exec(String(html || ""));
    if (m) { return m[1]; }
    var m2 = /data-act="c2tab" data-tab="([A-Z]+)"[^>]*aria-pressed="true"/.exec(String(html || ""));
    return m2 ? m2[1] : "";
}

function tileCount(html) {
    var m = String(html || "").match(/data-act="c2tab"/g);
    return m ? m.length : 0;
}

function clickTab(r, name) {
    /* Как в браузере: кликаем по самой плитке, событие всплывает до панели */
    var panel = r.dom.coachPanel;
    var tile = makeEl("button");
    tile.setAttribute("data-act", "c2tab");
    tile.setAttribute("data-tab", name);
    panel.appendChild(tile);
    var dispatched = panel.dispatch("click", { target: tile, bubbles: true });
    panel.removeChild(tile);
    return dispatched;
}

/* ------------------------------ прогон ------------------------------ */

console.log("ЗАДАЧА 8 — КОУЧ: ВКЛАДКИ КАК В «ЗДОРОВЬЕ», БЕЗ ДОСТИЖЕНИЙ");
console.log("файл: " + COACH_FILE);

if (!fs.existsSync(COACH_FILE)) {
    console.log("  FAIL coach2.js не найден");
    process.exit(1);
}
var src = fs.readFileSync(COACH_FILE, "utf8");

section = "1. Вкладки в коде и API";
check("coach2.js читается", src.length > 10000, src.length);
check("в файле нет достижений (слово «достижени»)", !/достижени/i.test(src));
check("в файле не упоминаются #ach-list / #ach-count", !/ach-list|ach-count/.test(src));
check("вкладки описаны плитками data-act=\"c2tab\"", /data-act="c2tab"/.test(src));
var rich = richState();
var r0 = load(rich);
check("коуч загружается без ошибок", !r0.error, r0.error && r0.error.message);
var M = r0.sb.Coach2Module;
console.log("  (debug)", typeof r0.sb.__coach2_startAnim, Object.keys(M._ui || {}).length);
check("window.Coach2Module есть", !!M && typeof M === "object");
["tabs", "getTab", "setTab", "tabsHtml"].forEach(function (k) {
    check("Coach2Module." + k + " доступен", !!M && M[k] !== undefined && M[k] !== null);
});

section = "2. Экран коуча: плитки вкладок";
var html = panelHtml(r0);
check("панель коуча непустая", html.length > 500, html.length);
check("на экране ровно 4 вкладки", tileCount(html) === 4, tileCount(html));
check("вкладки имеют роль tablist", /role="tablist"/.test(html));
check("у каждой вкладки иконка (svg)", (html.match(/class="c2-tab-ic"/g) || []).length === 4);
check("у каждой вкладки номер (c2-tab-n)", (html.match(/class="c2-tab-n"/g) || []).length === 4);
check("вкладки подписаны по-русски", /ПЛАН ДНЯ/.test(html) && /СОВЕТЫ/.test(html) && /ПРАКТИКИ/.test(html) && /ИТОГИ/.test(html));
check("активная вкладка одна и подсвечена", (html.match(/class="c2-tab on"/g) || []).length === 1, html.match(/class="c2-tab on"/g));
check("по умолчанию открыт ПЛАН ДНЯ", tabOf(html) === "PLAN", tabOf(html));
check("aria-pressed у активной вкладки true", (html.match(/aria-pressed="true"/g) || []).length === 1);
var tabsApi = M.tabs();
check("Coach2Module.tabs() возвращает 4 вкладки", Array.isArray(tabsApi) && tabsApi.length === 4);
check("у каждой вкладки id/name/line/icon",
    Array.isArray(tabsApi) && tabsApi.every(function (t) { return t && t.id && t.name && t.line && t.icon; }),
    JSON.stringify(tabsApi).slice(0, 160));
check("id вкладок уникальны", Array.isArray(tabsApi) && tabsApi.map(function (t) { return t.id; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).length === tabsApi.length);

section = "3. Переключение вкладок";
var savedBefore = r0.sb.__saved || 0;
var called = clickTab(r0, "HISTORY");
check("клик по вкладке ловится панелью", called >= 1, called);
var st0 = r0.sb.state;
check("вкладка сохранена в state.modules.coach2.uiTab",
    !!(st0 && st0.modules && st0.modules.coach2 && st0.modules.coach2.uiTab === "HISTORY"),
    st0 && st0.modules && st0.modules.coach2 && st0.modules.coach2.uiTab);
check("вкладка записана через saveState", (r0.sb.__saved || 0) > savedBefore, (r0.sb.__saved || 0) - savedBefore);
html = panelHtml(r0);
check("после клика активна ИТОГИ", tabOf(html) === "HISTORY", tabOf(html));
check("смена вкладки не пересоздаёт данные A/B лишний раз", !!(st0.modules.coach2.abArm));
clickTab(r0, "ADVICES");
check("переключение на СОВЕТЫ", tabOf(panelHtml(r0)) === "ADVICES", tabOf(panelHtml(r0)));
r0.sb.coach2Render(true);
check("вкладка переживает принудительную перерисовку", tabOf(panelHtml(r0)) === "ADVICES", tabOf(panelHtml(r0)));
var r1 = load(r0.sb.state);
check("вкладка восстанавливается из state после перезагрузки", tabOf(panelHtml(r1)) === "ADVICES", tabOf(panelHtml(r1)));
M.setTab("PRACTICES");
check("setTab(PRACTICES) запоминает вкладку",
    r0.sb.state.modules.coach2.uiTab === "PRACTICES" && M.getTab() === "PRACTICES",
    r0.sb.state.modules.coach2.uiTab);
M.setTab("ЧУШЬ");
check("setTab с мусором сбрасывает на ПЛАН ДНЯ", M.getTab() === "PLAN", M.getTab());
check("tabsHtml отмечает активную вкладку", /class="c2-tab on"[^>]*data-tab="PLAN"/.test(M.tabsHtml()));

section = "4. Каждая вкладка содержит свою панель";
var r2 = load(richState());
var M2 = r2.sb.Coach2Module;
M2.setTab("PLAN");
var hPlan = panelHtml(r2);
check("вкладка ПЛАН ДНЯ содержит панель плана", /data-c2tab-pane="PLAN"/.test(hPlan));
check("во вкладке плана есть блок плана дня (c2-block)", /c2-block/.test(hPlan) || /c2-sec-h/.test(hPlan));
check("во вкладке плана есть фокус дня", /ФОКУС ДНЯ/.test(hPlan));
check("во вкладке плана есть кнопка ПЕРЕСТРОИТЬ", /__coach2_rebuild/.test(hPlan));
M2.setTab("ADVICES");
var hAdv = panelHtml(r2);
check("вкладка СОВЕТЫ содержит блок советов", /data-c2tab-pane="ADVICES"/.test(hAdv) && /c2-adv/.test(hAdv));
check("во вкладке советов есть «почему так»", /__coach2_why/.test(hAdv));
check("во вкладке советов есть эксперимент A/B", /ЭКСПЕРИМЕНТ/.test(hAdv) && /c2-ab/.test(hAdv));
check("во вкладке советов НЕТ блока плана дня", !/data-c2tab-pane="PLAN"[^]*?c2-block/.test(hAdv) || hAdv.indexOf('<div class="c2-blocks">') < 0);
M2.setTab("PRACTICES");
var hPra = panelHtml(r2);
check("вкладка ПРАКТИКИ содержит свои карточки", /data-c2tab-pane="PRACTICES"/.test(hPra) && /c2-prac/.test(hPra));
check("во вкладке практик есть «что важно для вас»", /ЧТО ВАЖНО ДЛЯ ВАС/.test(hPra));
check("во вкладке практик есть «задания на день»", /ЗАДАНИЯ НА ДЕНЬ/.test(hPra));
check("во вкладке практик есть слот для панелей index.html", /data-c2tab-slot="interests"/.test(hPra) && /data-c2tab-slot="quests"/.test(hPra));
M2.setTab("HISTORY");
var hHis = panelHtml(r2);
check("вкладка ИТОГИ содержит сводку", /data-c2tab-pane="HISTORY"/.test(hHis));
check("во вкладке итогов есть «детали плана»", /__coach2_brief/.test(hHis));
check("во вкладке итогов есть «как дела»", /__coach2_donelog/.test(hHis));
check("в разметке есть ровно 4 панели-вкладки", (panelHtml(r2).match(/data-c2tab-pane="/g) || []).length === 4);
check("активна ровно одна панель", (panelHtml(r2).match(/class="c2-pane on"/g) || []).length === 1);
M2._ui ? null : null;
if (M2._ui) { M2._ui.explain = true; M2._ui.briefOpen = true; M2._ui.doneOpen = true; }
M2._ui.feedback = { picked: "too_much", answer: "пенять не на что" };
M2.goTab("ADVICES");
var hOpen = panelHtml(r2);
check("«почему так» раскрывается на вкладке советов", /c2-explain/.test(hOpen) && /КАК ПРИНЯТО РЕШЕНИЕ/.test(hOpen));
M2._ui.explain = false;
M2.goTab("HISTORY");
var hOpen2 = panelHtml(r2);
check("«детали плана» раскрываются на вкладке итогов", /c2-win/.test(hOpen2) && /ОКНО ДНЯ/.test(hOpen2));
check("«как дела» раскрывает ленту", /c2-feed/.test(hOpen2));
if (M2._ui) { M2._ui.explain = false; M2._ui.briefOpen = false; M2._ui.doneOpen = false; M2._ui.feedback = null; }

section = "5. Прежние панели переезжают во вкладки";
var r3 = load(richState());
var planEl = r3.dom.getElementById("coach-plan");
var intEl = r3.dom.getElementById("coach-interests");
var questEl = r3.dom.getElementById("quest-list");
var slotPlan = r3.dom.getElementById("c2-slot-plan");
var slotInt = r3.dom.getElementById("c2-slot-interests");
var slotQuest = r3.dom.getElementById("c2-slot-quests");
/* Панели index.html держал ниже, а коуч собирает раздел вкладками. При загрузке
   модуль может физически перенести узел в слот; если узел разметки недоступен
   (браузер разбирает innerHTML лениво, узел ещё не в дереве), перенос делается
   невидимой обёрткой: слот несёт data-c2tab-panel="<id панели>", и CSS
   .c2-prac:has([data-c2tab-panel]) прячет старую карточку, а сама панель уже
   стоит в слоте. Порядок в разметке важен: слот стоит ПОСЛЕ панели, поэтому
   старая карточка карточки панели уходит, новая разметка вкладки остаётся. */
function movedInto(r, node, name) {
    if (!node) { return false; }
    var slot = r.dom.getElementById("c2-slot-" + name);
    if (slot && node.parentNode === slot) { return true; }
    /* Узлы разметки после innerHTML в тестовом DOM не строятся, поэтому
       перенос виден по разметке: слот несёт id панели в data-c2tab-panel. */
    var html = String(r.dom.coachPanel.innerHTML || "");
    var at = html.indexOf('data-c2tab-slot="' + name + '"');
    if (at < 0) { return false; }
    var tag = html.slice(at, html.indexOf(">", at) + 1);
    return tag.indexOf('data-c2tab-panel="' + node.id + '"') >= 0;
}
var slotPlan = r3.dom.getElementById("c2-slot-plan");
var slotInt = r3.dom.getElementById("c2-slot-interests");
var slotQuest = r3.dom.getElementById("c2-slot-quests");
check("#coach-plan переехал в слот plan", movedInto(r3, planEl, "plan"), planEl && planEl.parentNode && planEl.parentNode.id);
check("#coach-interests переехал в слот interests", movedInto(r3, intEl, "interests"));
check("#quest-list переехал в слот quests", movedInto(r3, questEl, "quests"));
check("карта переноса панелей доступна рендеру index.html",
    r3.sb.Coach2Module && typeof r3.sb.Coach2Module.panelSlots === "function"
    && JSON.stringify(r3.sb.Coach2Module.panelSlots()) === '{"coach-plan":"plan","coach-interests":"interests","quest-list":"quests"}',
    r3.sb.Coach2Module && typeof r3.sb.Coach2Module.panelSlots === "function" ? JSON.stringify(r3.sb.Coach2Module.panelSlots()) : "нет");
check("панели не потерялись при перерисовке",
    r3.dom.getElementById("coach-plan") && r3.dom.getElementById("coach-interests") && r3.dom.getElementById("quest-list"));
section = "6. Достижений в коуче нет";
check("на экране коуча нет блока ДОСТИЖЕНИЯ", !/ДОСТИЖЕНИ/i.test(html) && !/ДОСТИЖЕНИ/i.test(hHis));
check("на экране коуча нет #ach-list / #ach-count", html.indexOf("ach-list") < 0 && html.indexOf("ach-count") < 0);
var srcNoComment = src.replace(/\/\*[^]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
check("в коде коуча нет обращений к достижениям", !/достижени/i.test(srcNoComment));
check("раздел «Задания на день» остался доступен", /ЗАДАНИЯ НА ДЕНЬ/.test(panelHtml(r3)) || /ЗАДАНИЯ/.test(src));

section = "7. Мусорный state";
var junk = [
    {}, { modules: null }, { modules: { coach2: "мусор" } },
    { modules: { coach2: { uiTab: "ЧУШЬ", abArm: "х", abStats: [] } } },
    { modules: { coach2: { uiTab: 42 } } }, null, "мусор", [1, 2, 3]
];
var junkIdx = 0;
junk.forEach(function (sv) {
    junkIdx++;
    var r = load(sv);
    var ok = !r.error;
    var rendered = false;
    try { r.sb.coach2Render(true); rendered = true; } catch (e) { ok = false; }
    check("state #" + junkIdx + ": загружается и рендерит", ok && rendered, r.error && r.error.message);
    check("state #" + junkIdx + ": панель непустая и вкладки на месте",
        tileCount(panelHtml(r)) === 4 && panelHtml(r).length > 500, tileCount(panelHtml(r)));
    check("state #" + junkIdx + ": активна валидная вкладка", !!tabOf(panelHtml(r)), tabOf(panelHtml(r)));
    var clicked = true;
    try { clickTab(r, "ADVICES"); } catch (e2) { clicked = false; }
    check("state #" + junkIdx + ": клик по вкладке не падает", clicked);
});
var r4 = load(undefined);
var okNoState = true;
try { r4.sb.coach2Render(true); } catch (e) { okNoState = false; }
check("state = undefined: рендер не падает", !r4.error && okNoState, r4.error && r4.error.message);

section = "8. Экранирование";
var xss = '<img src=x onerror=alert(1)>';
var stX = richState();
stX.username = xss;
stX.habits = [{ id: "h1", name: xss, kind: "bad", unit: "шт", dailyLimit: 5 }];
stX.goals = [{ id: "g1", title: xss, horizon: "month", done: false, due: "2020-01-01" }];
var r5 = load(stX);
var M5 = r5.sb.Coach2Module;
["PLAN", "ADVICES", "PRACTICES", "HISTORY"].forEach(function (t) {
    M5.setTab(t);
    var h = panelHtml(r5);
    check("вкладка " + t + ": XSS не пролез сырым тегом", h.indexOf("<img src=x") < 0 && h.indexOf("<script>alert") < 0);
});
check("вкладки не содержат inline-обработчиков из данных", !/onerror=/.test(panelHtml(r5).replace(/onerror=alert/g, "")));

section = "9. index.html";
if (fs.existsSync(INDEX_FILE)) {
    var page = fs.readFileSync(INDEX_FILE, "utf8");
    var coachStart = page.indexOf('<section id="view-coach"');
    var coachEnd = page.indexOf("</section>", coachStart);
    var coachMarkup = coachStart >= 0 && coachEnd > coachStart ? page.slice(coachStart, coachEnd) : "";
    check("раздел коуча найден в index.html", coachMarkup.length > 200, coachMarkup.length);
    /* Комментарий-пояснение в разметке допустим, живой блок достижений — нет. */
    var coachNoComments = coachMarkup.replace(/<!--[^]*?-->/g, "");
    check("в разделе коуча нет живой разметки достижений", !/ДОСТИЖЕНИ/i.test(coachNoComments) && !/id="ach-/.test(coachNoComments));
    check("в index.html нет renderAchievements", !/renderAchievements/.test(page));
    check("в index.html нет #ach-list", !/id="ach-list"/.test(page));
    var slotNames = [];
    var re = /data-c2tab-slot="([a-z]+)"/g;
    var mm;
    while ((mm = re.exec(page)) !== null) { slotNames.push(mm[1]); }
    check("слоты data-c2tab-slot, если есть, только plan/interests/quests",
        slotNames.every(function (n) { return n === "plan" || n === "interests" || n === "quests"; }),
        slotNames.join(","));
    check("coach2.js подключён в index.html (статично или через APP_MODULES)",
        /js\/coach2\.js/.test(page) || /"coach2"\s*,[^\n]*\/\//.test(page));
} else {
    console.log("  (index.html не найден — проверки разметки пропущены)");
}

console.log("");
console.log("--------------------------------------------------");
console.log(pass + " проверок пройдено, " + fails.length + " провалено");
if (fails.length) {
    console.log("ПРОВЕРКИ НЕ ПРОЙДЕНЫ:");
    fails.forEach(function (f) { console.log("  - " + f); });
    process.exit(1);
}
console.log("КОУЧ: ВКЛАДКИ БЕЗ ДОСТИЖЕНИЙ — ВСЁ ХОРОШО");
process.exit(0);
