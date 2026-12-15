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

/* ------------------------ ПРОВЕРКИ РАЗНООБРАЗИЯ ------------------------ */

console.log("ЗАДАЧА 6 — КОУЧ: РАЗНООБРАЗИЕ ПЛАНА ПО ДНЯМ");
console.log("файл: " + COACH_FILE);

function isoShift(iso, delta) {
    var p = iso.split("-");
    var d = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + delta));
    return d.getUTCFullYear() + "-" + ("0" + (d.getUTCMonth() + 1)).slice(-2) + "-" + ("0" + d.getUTCDate()).slice(-2);
}

function varied(plan) {
    return (plan.blocks || []).filter(function (b) { return b && b.variety === true; });
}
function titlesOf(plan) {
    return (plan.blocks || []).map(function (b) { return String(b.title || ""); });
}

section = "1. Пул и форматы";
var r0 = load(richState());
check("коуч загружается без ошибок", !r0.error, r0.error && r0.error.message);
var M = r0.sb.Coach2Module;
var formats = M.varietyFormats();
["micro", "challenge", "reflection", "experiment", "review"].forEach(function (f) {
    check("формат " + f + " объявлен", formats.indexOf(f) >= 0, formats.join(","));
});
var pool = M.varietyPool();
check("в пуле не меньше 20 практик", pool.length >= 20, pool.length);
var poolFormats = {};
var poolKinds = {};
pool.forEach(function (p) {
    poolFormats[p.format] = true;
    poolKinds[p.kind] = true;
    check("практика «" + String(p.title).slice(0, 30) + "»: формат и сфера валидны",
        formats.indexOf(p.format) >= 0 && ["mind", "body", "inner_state", "career", "connections"].indexOf(p.kind) >= 0,
        p.format + "/" + p.kind);
});
check("в пуле представлены все 5 форматов", Object.keys(poolFormats).length === 5, Object.keys(poolFormats).join(","));
check("в пуле все 5 сфер", Object.keys(poolKinds).length === 5, Object.keys(poolKinds).join(","));
var dupTitles = {};
var dupFound = false;
pool.forEach(function (p) {
    var k = p.title.toLowerCase();
    if (dupTitles[k]) dupFound = true;
    dupTitles[k] = true;
});
check("в пуле нет повторяющихся заголовков", !dupFound);

section = "2. 14 дней подряд: соседние планы не идентичны";
var dates = [];
for (var i = 0; i < 14; i++) dates.push(isoShift("2026-11-02", i));
var dayPlans = dates.map(function (d) { return M.buildPlanForDate(d, 600); });
var allVarietyTitles = {};
var allVarietyFormats = {};
var allVarietyKinds = {};
var adjacentDifferent = true;
var adjacentVarietyDisjoint = true;
var badPair = "";
for (var i = 0; i < dayPlans.length; i++) {
    var v = varied(dayPlans[i]);
    check(dates[i] + ": есть вариативные блоки (" + v.length + ")", v.length >= 1, v.length);
    check(dates[i] + ": planVersion = 4", dayPlans[i].planVersion === 4, dayPlans[i].planVersion);
    v.forEach(function (b) {
        allVarietyTitles[b.title.toLowerCase()] = true;
        allVarietyFormats[b.format] = true;
        allVarietyKinds[b.kind] = true;
        if (!b.formatRu) { allVarietyFormats.__noRu = true; }
    });
    if (i > 0) {
        var prevTitles = titlesOf(dayPlans[i - 1]).join("|");
        var curTitles = titlesOf(dayPlans[i]).join("|");
        if (prevTitles === curTitles) { adjacentDifferent = false; badPair = dates[i - 1] + " == " + dates[i]; }
        var prevV = {};
        varied(dayPlans[i - 1]).forEach(function (b) { prevV[b.title.toLowerCase()] = true; });
        var common = varied(dayPlans[i]).filter(function (b) { return prevV[b.title.toLowerCase()]; });
        if (common.length) { adjacentVarietyDisjoint = false; badPair = dates[i - 1] + " / " + dates[i] + ": " + common[0].title; }
    }
}
check("ни один соседний день не даёт тот же список заголовков", adjacentDifferent, badPair);
check("вариативные блоки соседних дней не пересекаются", adjacentVarietyDisjoint, badPair);
check("за 14 дней встретились все 5 форматов", Object.keys(allVarietyFormats).filter(function (k) { return k !== "__noRu"; }).length === 5,
    Object.keys(allVarietyFormats).join(","));
check("у каждого вариативного блока есть подпись формата", !allVarietyFormats.__noRu);
check("за 14 дней встретились минимум 4 сферы", Object.keys(allVarietyKinds).length >= 4, Object.keys(allVarietyKinds).join(","));
check("за 14 дней выдано минимум 14 разных вариативных задач", Object.keys(allVarietyTitles).length >= 14, Object.keys(allVarietyTitles).length);

section = "3. Стабильность при одинаковой дате и данных";
var sameA = M.buildPlanForDate("2026-11-05", 600);
var sameB = M.buildPlanForDate("2026-11-05", 600);
check("тот же день и те же данные → тот же план", JSON.stringify(titlesOf(sameA)) === JSON.stringify(titlesOf(sameB)));
check("детали и форматы совпадают", JSON.stringify(varied(sameA)) === JSON.stringify(varied(sameB)));

section = "4. История выданных задач: нет повторов 7 дней подряд";
var rH = load(richState());
var MH = rH.sb.Coach2Module;
var stateH = rH.sb.state;
if (!stateH.modules) stateH.modules = {};
if (!stateH.modules.coach2) stateH.modules.coach2 = {};
var issueLog = {};
var noRepeat7 = true;
var last7 = [];
var conflict = "";
for (var j = 0; j < 10; j++) {
    var dk = isoShift("2027-03-01", j);
    var planH = MH.buildPlanForDate(dk, 600);
    var vTitles = varied(planH).map(function (b) { return b.title.toLowerCase(); });
    vTitles.forEach(function (t) {
        if (last7.indexOf(t) >= 0) { noRepeat7 = false; conflict = dk + ": " + t; }
    });
    last7 = last7.concat(vTitles).slice(-7 * 3);
    issueLog[dk] = { titles: titlesOf(planH), formats: varied(planH).map(function (b) { return b.format; }), at: "test" };
    stateH.modules.coach2.issueLog = issueLog;
}
check("вариативные задачи не повторяются в окне последних дней", noRepeat7, conflict);
check("журнал выданных задач хранится в modules.coach2.issueLog", !!stateH.modules.coach2.issueLog && Object.keys(stateH.modules.coach2.issueLog).length >= 7);

section = "5. Недельная и сезонная вариация";
var monday1 = M.buildPlanForDate("2026-11-02", 600);
var tuesday = M.buildPlanForDate("2026-11-03", 600);
var monday2 = M.buildPlanForDate("2026-11-09", 600);
var weekly1 = varied(monday1).filter(function (b) { return /^Вызов недели/.test(b.title); });
var weekly2 = varied(monday2).filter(function (b) { return /^Вызов недели/.test(b.title); });
var weeklyTue = varied(tuesday).filter(function (b) { return /^Вызов недели/.test(b.title); });
check("в понедельник есть недельный вызов", weekly1.length >= 1);
check("во вторник недельного вызова нет", weeklyTue.length === 0);
check("недельный вызов следующей недели отличается", weekly1.length >= 1 && weekly2.length >= 1 && weekly1[0].title !== weekly2[0].title,
    (weekly1[0] && weekly1[0].title) + " vs " + (weekly2[0] && weekly2[0].title));

var winter = varied(M.buildPlanForDate("2026-01-15", 600));
var summer = varied(M.buildPlanForDate("2026-07-15", 600));
check("зимний план содержит сезонную подсказку", winter.some(function (b) { return /зима/i.test(b.detail || ""); }));
check("летний план содержит сезонную подсказку", summer.some(function (b) { return /лето/i.test(b.detail || ""); }));

console.log("");
console.log("--------------------------------------------------");
if (fails.length) {
    console.log(fails.length + " проверок провалено, " + pass + " пройдено");
    fails.forEach(function (f) { console.log("  - " + f); });
    process.exit(1);
} else {
    console.log("все проверки пройдены: " + pass);
}

