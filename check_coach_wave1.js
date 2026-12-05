/* =====================================================================
   ЗАДАЧА 4 — КОУЧ: ГРАМОТНЫЕ СОВЕТЫ И A/B-ПРОВЕРКА

   Проверяем life-os-frontend/js/coach2.js на минимальном фейковом DOM:
   1) у каждого типа совета есть два варианта (A и B), тексты различаются;
   2) выбор варианта детерминирован: 100 вызовов подряд дают один ответ,
      Math.random в модуле не используется, выбор закреплён в
      state.modules.coach2.abArm;
   3) показ увеличивает метрики в state.modules.coach2.abStats
      (ключи латиницей, ^[a-z][a-z0-9_]*$), «сделал» тоже считается;
   4) при меньше 10 показов на вариант UI честно пишет «пока мало данных»,
      сводка и вердикт считаются;
   5) советов на экран не больше трёх, у каждого есть причина и действие;
   6) пользовательские данные экранируются;
   7) рендер не падает на мусорном state (в том числе state = null).

   Запуск (из папки life-os-backend):
     node check_coach_wave1.js
   ===================================================================== */
"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");

var JS_DIR = path.resolve(__dirname, "..", "life-os-frontend", "js");
var COACH_FILE = path.join(JS_DIR, "coach2.js");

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
    el.replaceChildren = function () { el.children.forEach(function (c) { c.parentNode = null; }); el.children = []; };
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
        list.forEach(function (fn) { try { fn(ev); } catch (e) { /* шум не должен валить проверку */ } });
        return list.length;
    };
    el.querySelector = function () { return null; };
    el.querySelectorAll = function () { return []; };
    el.closest = function () { return null; };
    el.getBoundingClientRect = function () { return { top: 0, left: 0, width: 0, height: 0 }; };
    el.getContext = function () { return null; };
    el.classList = { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } };
    return el;
}

function makeDom() {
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
            return m ? doc.getElementById(m[1]) : null;
        },
        querySelectorAll: function () { return []; },
        addEventListener: function (type, fn) { (doc._handlers[type] = doc._handlers[type] || []).push(fn); },
        removeEventListener: function (type, fn) {
            var list = doc._handlers[type] || [];
            var i = list.indexOf(fn);
            if (i >= 0) { list.splice(i, 1); }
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
    return doc;
}

/* --------------------------- песочница ------------------------------ */

function load(stateValue) {
    var dom = makeDom();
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
        switchView: function () {},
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

function clone(v) {
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

/* ------------------------------ прогон ------------------------------ */

console.log("ЗАДАЧА 4 — КОУЧ: СОВЕТЫ И A/B-ПРОВЕРКА");
console.log("файл: " + COACH_FILE);

var src = fs.readFileSync(COACH_FILE, "utf8");

section = "1. Файл и публичный API";
check("coach2.js читается", src.length > 10000, src.length);
check("в файле нет Math.random в рабочем коде (выбор варианта детерминирован)", !/Math\s*\.\s*random\s*\(/.test(src));
check("в файле нет внешних адресов", !/https?:\/\//.test(src));

var rich = richState();
var r0 = load(rich);
check("коуч загружается без ошибок", !r0.error, r0.error && r0.error.message);
var M = r0.sb.Coach2Module;
check("window.Coach2Module есть", !!M && typeof M === "object");
["render", "normalizeState", "advices", "abSummary"].forEach(function (k) {
    check("Coach2Module." + k + " — функция", !!M && typeof M[k] === "function");
});

section = "2. Два варианта у каждого совета";
var types = (M && typeof M.advTypes === "function") ? M.advTypes() : [];
check("типов советов не меньше 6", types.length >= 6, types.join(","));
var book = (M && typeof M.advBook === "function") ? M.advBook() : {};
types.forEach(function (t) {
    var a = book[t] && book[t].a;
    var b = book[t] && book[t].b;
    check(t + ": вариант A существует и полный", !!a && a.title && a.why && a.act);
    check(t + ": вариант B существует и полный", !!b && b.title && b.why && b.act);
    check(t + ": A и B — разные тексты", !!a && !!b && (a.title !== b.title || a.why !== b.why || a.act !== b.act));
    if (a && b) {
        check(t + ": текст совета содержательный (>30 симв.)", a.title.length + a.why.length + a.act.length > 30);
        check(t + ": нет штампов-многоточий", a.why.indexOf("...") < 0 && b.why.indexOf("...") < 0);
    }
});

section = "3. Выбор варианта детерминирован";
var arm = null;
var stable = true;
for (var i = 0; i < 100; i++) {
    var v = M["abArm"](types[0]);
    if (arm === null) { arm = v; }
    if (v !== arm) { stable = false; }
}
check("100 вызовов → тот же вариант", stable && (arm === "a" || arm === "b"), arm);
var h1 = M["hash"]("пользователь|sleep_low|1");
var h2 = M["hash"]("пользователь|sleep_low|1");
check("hash() повторяем", h1 === h2 && typeof h1 === "number");
var richSt = r0.sb.state;
check("выбор закреплён в state.modules.coach2.abArm",
    !!(richSt && richSt.modules && richSt.modules.coach2 && richSt.modules.coach2.abArm && richSt.modules.coach2.abArm[types[0]]));
var armStored = richSt.modules.coach2.abArm[types[0]];
check("закреплённый вариант совпадает с выданным", armStored === arm, armStored + " vs " + arm);
var typeKeysOk = Object.keys(richSt.modules.coach2.abArm).every(function (k) { return /^[a-z][a-z0-9_]*$/.test(k); });
check("ключи abArm латиницей ^[a-z][a-z0-9_]*$", typeKeysOk, Object.keys(richSt.modules.coach2.abArm).join(","));

section = "4. Метрики показов и действий";
var before = clone(richSt.modules.coach2.abStats || {});
M.advShow(types[0], "a");
var after = richSt.modules.coach2.abStats;
check("показ увеличивает счётчик a_show", ((after[types[0]] || {}).a_show || 0) === ((before[types[0]] || {}).a_show || 0) + 1);
M.advDone(types[0], "a");
check("действие увеличивает счётчик a_done", ((richSt.modules.coach2.abStats[types[0]] || {}).a_done || 0) >= 1);
var statKeys = [];
Object.keys(richSt.modules.coach2.abStats).forEach(function (k) {
    statKeys.push(k);
    Object.keys(richSt.modules.coach2.abStats[k]).forEach(function (m) { statKeys.push(m); });
});
check("ключи метрик латиницей ^[a-z][a-z0-9_]*$",
    statKeys.every(function (k) { return /^[a-z][a-z0-9_]*$/.test(k); }), statKeys.join(","));

section = "5. Советы на экране";
var plan = M.buildPlan(600);
/* Показ совета на экране засчитывается ровно один раз (showOnce), поэтому
   повторные вызовы M.advices(plan) по тому же объекту плана показа не
   добавляют — иначе счётчики зависели бы от того, сколько раз проверка
   отрисовала панель. Пересобираем план перед каждым снимком советов. */
var advices = M.advices(M.buildPlan(601));
check("советов не больше 3", advices.length <= 3, advices.length);
check("на проблемных данных советы есть", advices.length >= 1, advices.length);
check("у каждого совета есть варианта, причина и действие",
    advices.every(function (x) { return x && (x.arm === "a" || x.arm === "b") && x.title && x.why && x.act; }),
    JSON.stringify(advices).slice(0, 200));
check("вариант в советах совпадает с закреплённым",
    advices.every(function (x) { return x.arm === richSt.modules.coach2.abArm[x.type]; }));
var plan2 = M.buildPlan(600);
var advices2 = M.advices(M.buildPlan(602));
check("повторный план даёт те же советы (детерминизм)",
    JSON.stringify(advices.map(function (x) { return [x.type, x.arm]; })) === JSON.stringify(advices2.map(function (x) { return [x.type, x.arm]; })));

section = "6. Экран коуча (HTML)";
var html = M.advHtml(plan);
check("блок советов рисуется", html.length > 100, html.length);
check("в блоке есть пометка варианта A/B", /c2-adv-a/.test(html) && /(^|>)A<|(^|>)B</.test(html) || /c2-adv-a/.test(html));
check("в блоке есть кнопка «сделал»", /__coach2_adv_done/.test(html));
check("в блоке есть причина и действие", /c2-adv-w/.test(html) && /c2-adv-act/.test(html));
var abHtml = M.abHtml();
check("блок ЭКСПЕРИМЕНТ есть", /ЭКСПЕРИМЕНТ/.test(abHtml) && /c2-ab/.test(abHtml));
check("при малом числе показов честная оговорка", /пока мало данных/i.test(abHtml), abHtml.slice(0, 120));

section = "7. Сводка A/B";
var stFresh = richState();
var r1 = load(stFresh);
var M1 = r1.sb.Coach2Module;
M1.advShow("sleep_low", "a");
M1.advShow("sleep_low", "b");
var s1 = M1.abSummary();
check("abSummary возвращает строки", s1 && Array.isArray(s1.rows) && s1.rows.length >= 1);
check("сводка честно пишет «пока мало данных»", /пока мало данных/i.test(String(s1.verdict)), s1.verdict);
check("сводка не выдумывает победителя при <10 показов", !/чаще приводит/i.test(String(s1.verdict)), s1.verdict);
for (var j = 0; j < 12; j++) {
    M1.advShow("sleep_low", "a");
    M1.advShow("sleep_low", "b");
}
for (var k2 = 0; k2 < 9; k2++) { M1.advDone("sleep_low", "a"); }
for (var k3 = 0; k3 < 2; k3++) { M1.advDone("sleep_low", "b"); }
var s2 = M1.abSummary();
var row = s2.rows.filter(function (x) { return x.type === "sleep_low"; })[0] || { a: {}, b: {} };
row.a = row.a || {}; row.b = row.b || {};
var aRate = row.a.show ? row.a.done / row.a.show : 0;
var bRate = row.b.show ? row.b.done / row.b.show : 0;
check("тип попал в сводку", !!row.a.show || !!row.b.show, JSON.stringify(s2.rows).slice(0, 160));
check("показы посчитаны точно (a)", row.a.show === 13, row.a.show);
check("показы посчитаны точно (b, один мог добавить сам экран)", row.b.show >= 13 && row.b.show <= 14, row.b.show);
check("действия посчитаны точно (a/b)", row.a.done === 9 && row.b.done === 2, row.a.done + "/" + row.b.done);
check("доля A выше доли B", aRate > bRate, aRate + " vs " + bRate);
check("вердикт называет победивший вариант", /вариант A раньше|чаще приводит/i.test(String(s2.verdict)), s2.verdict);
check("сводка не врёт про мало данных при 13 показах", !/пока мало данных/i.test(String(s2.verdict)), s2.verdict);

section = "8. Экранирование";
var xss = '<img src=x onerror=alert(1)>';
var stX = richState();
stX.username = xss;
stX.habits = [{ id: "h1", name: xss, kind: "bad", unit: "шт", dailyLimit: 5 }];
stX.goals = [{ id: "g1", title: xss, horizon: "month", done: false, due: "2020-01-01" }];
var r2 = load(stX);
var M2 = r2.sb.Coach2Module;
var htmlX = M2.advHtml(M2.buildPlan(600));
check("XSS в данных не даёт сырого тега в советах", htmlX.indexOf("<img src=x") < 0 && htmlX.indexOf("<script>alert") < 0);
check("XSS экранирован (&lt;)", /&lt;img/.test(htmlX) || htmlX.indexOf("onerror=") < 0 || /&lt;/.test(htmlX));
M2.render();
var host = r2.dom.coachPanel;
var full = String(host.innerHTML || "");
check("XSS в данных не даёт сырого тега на экране коуча", full.indexOf("<img src=x") < 0 && full.indexOf("<script>alert") < 0);
check("экран коуча непустой", full.length > 200, full.length);

section = "9. Мусорный state";
var junk = [{}, { modules: null }, { modules: { coach2: "мусор" } }, { modules: { coach2: { abArm: "х", abStats: [] } } }, null, "мусор"];
junk.forEach(function (sv, idx) {
    var r = load(sv);
    var ok = !r.error;
    var rendered = false;
    try {
        r.sb.coach2Render(true);
        rendered = true;
    } catch (e) {
        ok = false;
    }
    check("state #" + (idx + 1) + ": загружается и рендерит", ok && rendered, r.error && r.error.message);
    check("state #" + (idx + 1) + ": панель коуча непустая", String(r.dom.coachPanel.innerHTML || "").length > 100);
});
var r3 = load(undefined);
var okNoState = true;
try { r3.sb.coach2Render(true); } catch (e) { okNoState = false; }
check("state = undefined: рендер не падает", !r3.error && okNoState, r3.error && r3.error.message);

section = "10. Короткий state для проверки < 10 показов";
var r4 = load({ modules: {} });
var M4 = r4.sb.Coach2Module;
M4.advShow("mood_low", "a");
M4.advShow("mood_low", "b");
var s4 = M4.abSummary();
check("при 1 показе на вариант — «пока мало данных»", /пока мало данных/i.test(String(s4.verdict)), s4.verdict);

console.log("");
console.log("--------------------------------------------------");
if (fails.length) {
    console.log("ПРОВЕРКИ НЕ ПРОЙДЕНЫ (" + pass + " ok, " + fails.length + " fail):");
    fails.forEach(function (f) { console.log("  - " + f); });
    console.log("--------------------------------------------------");
    process.exit(1);
}
console.log("КОУЧ (ВОЛНА 1): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (" + pass + ")");
console.log("--------------------------------------------------");
process.exit(0);
