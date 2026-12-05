/* =====================================================================
   ЗАДАЧА 5 — ОНБОРДИНГ ЗА 90 СЕКУНД

   Проверяем life-os-frontend/js/onboarding.js на минимальном фейковом DOM:
   1) в файле нет внешних ресурсов (адресов, <img>, шрифтов, CDN) и нет
      document.write / eval / new Function;
   2) четыре вопроса, у каждого — понятные варианты ответа;
   3) проход по шагам: выбор ответа → следующий вопрос → итог;
   4) итог «персональный старт»: три карточки-перехода, одна привычка,
      рекомендуемое время дня;
   5) ПРОПУСТИТЬ ставит done = true и skipped = true;
   6) после прохождения done = true, ответы сохранены, повторно не показывается;
   7) render не бросает на мусорном state (6 вариантов, включая null);
   8) пользовательские данные экранируются;
   9) рекомендации детерминированы и не противоречат ответам.

   Запуск (из папки life-os-backend):
     node check_onboarding.js
   ===================================================================== */
"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");

var JS_DIR = path.resolve(__dirname, "..", "life-os-frontend", "js");
var ONB_FILE = path.join(JS_DIR, "onboarding.js");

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
        list.forEach(function (fn) { try { fn(ev); } catch (e) { el.__error = e; } });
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
            if (Object.prototype.hasOwnProperty.call(doc._byId, k) && doc._byId[k]) { return doc._byId[k]; }
            return findDeep(doc.body, k);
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
    function findDeep(box, id) {
        var kids = box.children || [];
        for (var i = 0; i < kids.length; i++) {
            if (kids[i].id === id) { return kids[i]; }
            var deep = findDeep(kids[i], id);
            if (deep) { return deep; }
        }
        return null;
    }
    doc._findDeep = findDeep;
    function sectionEl(id) {
        var el = makeEl("section");
        el.id = id;
        el.className = "view";
        doc.body.appendChild(el);
        doc._byId[id] = el;
        return el;
    }
    ["view-home", "view-courses", "view-arena", "view-profile", "view-health",
        "view-coach", "view-records", "view-vocab", "view-finance", "view-habits"].forEach(sectionEl);
    return doc;
}

/* --------------------------- песочница ------------------------------ */

function load(stateValue) {
    var dom = makeDom();
    var sb = {
        console: { log: function () {}, warn: function () {}, error: function () {}, info: function () {} },
        setTimeout: function (fn) { if (typeof fn === "function") { fn(); } return 0; },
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
        switchView: function (v) { sb.__views = (sb.__views || []); sb.__views.push(String(v)); },
        PILLARS: ["mind", "body", "inner_state", "career", "connections"]
    };
    sb.window = sb;
    sb.globalThis = sb;
    sb.self = sb;
    sb.state = stateValue;
    sb.window.__MODULES = {};
    vm.createContext(sb);
    var err = null;
    try {
        var src = fs.readFileSync(ONB_FILE, "utf8");
        vm.runInContext(src, sb, { filename: "onboarding.js" });
    } catch (e) {
        err = e;
    }
    return { sb: sb, dom: dom, error: err };
}

/* Нажатие по кнопке оверлея: ищем обработчик клика на самом оверлее. */
function press(host, attrs) {
    var fake = makeEl("button");
    Object.keys(attrs || {}).forEach(function (k) { fake.setAttribute(k, attrs[k]); });
    fake.parentNode = host;
    host.dispatch("click", { target: fake });
    return fake;
}

/* ------------------------------ прогон ------------------------------ */

console.log("ЗАДАЧА 5 — ОНБОРДИНГ ЗА 90 СЕКУНД");
console.log("файл: " + ONB_FILE);

var src = fs.readFileSync(ONB_FILE, "utf8");

section = "1. Файл";
check("onboarding.js существует и читается", src.length > 5000, src.length);
check("нет внешних адресов", !/https?:\/\//.test(src));
check("нет тега картинки", src.indexOf("<img") < 0);
check("нет document.write", src.indexOf("document.write") < 0);
check("нет eval", !/\beval\s*\(/.test(src));
check("нет new Function", src.indexOf("new Function") < 0);
check("IIFE и строгий режим", src.indexOf("(function ()") >= 0 && src.indexOf("\"use strict\"") >= 0);

var r0 = load({});
check("модуль загружается", !r0.error, r0.error && r0.error.message);
var O = r0.sb.OnboardingModule;
check("window.OnboardingModule есть", !!O && typeof O === "object");
["render", "onEnter", "shouldShow", "complete", "normalizeState", "_ui", "_buildHtml"].forEach(function (k) {
    check("OnboardingModule." + k, O && typeof O[k] === "function", typeof (O && O[k]));
});
check("QUESTIONS экспортирован", O && Array.isArray(O.QUESTIONS));
check("recs экспортирован", O && typeof O.recs === "function");

section = "2. Четыре вопроса";
var Q = (O && O.QUESTIONS) || [];
check("вопросов ровно четыре", Q.length === 4, Q.length);
check("у каждого вопроса есть заголовок", Q.every(function (q) { return q && typeof q.title === "string" && q.title.length > 5; }));
check("у каждого вопроса есть подсказка", Q.every(function (q) { return q && typeof q.hint === "string" && q.hint.length > 5; }));
check("у каждого вопроса не меньше 3 вариантов", Q.every(function (q) { return q && Array.isArray(q.options) && q.options.length >= 3; }),
    Q.map(function (q) { return q && q.options && q.options.length; }).join(","));
check("варианты с понятными подписями", Q.every(function (q) {
    return q.options.every(function (o) { return o && typeof o.label === "string" && o.label.length >= 3 && typeof o.id === "string" && o.id; });
}));
check("первый вопрос — зачем пришёл (5 вариантов)", Q[0] && Q[0].options.length === 5, Q[0] && Q[0].options.map(function (o) { return o.id; }).join(","));
check("второй вопрос — время в день (10/20/40/60+)", Q[1] && Q[1].options.map(function (o) { return o.minutes; }).join("|") === "10|20|40|60",
    Q[1] && Q[1].options.map(function (o) { return o.minutes; }).join("|"));
check("третий вопрос — что мешает", Q[2] && Q[2].options.length === 5);
check("четвёртый вопрос — готов начать сегодня", Q[3] && Q[3].options.length === 3);

section = "3. Показ только на первом запуске";
check("на пустом state должен показаться", O.shouldShow(O.normalizeState({})) === true);
check("render на пустом state возвращает true", O.render(O.normalizeState({})) === true);
var overlay = r0.dom._findDeep(r0.dom.body, "onb-overlay");
check("создан полноэкранный оверлей", !!overlay);
check("в оверлее вопрос и варианты", !!overlay && /onb-opt/.test(overlay.innerHTML) && /onb-q|question|ВОПРОС/i.test(overlay.innerHTML));
check("в оверлее есть кнопка ПРОПУСТИТЬ", !!overlay && /ПРОПУСТИТЬ/i.test(overlay.innerHTML) && /data-onb-act="skip"/.test(overlay.innerHTML));
check("иллюстрация — SVG с анимацией", /<svg/i.test(src) && /@keyframes/.test(src) && /stroke-dasharray|onbDraw|animation/.test(src));
check("в CSS есть prefers-reduced-motion", /prefers-reduced-motion/.test(src));

section = "4. Проход по шагам";
var ui = O._ui();
check("UI начинается с первого вопроса", ui && ui.step === 0, ui && ui.step);
press(overlay, { "data-onb-act": "pick", "data-q": "goal", "data-v": "mind" });
check("ответ сохранён в UI", O._ui().answers.goal === "mind", JSON.stringify(O._ui().answers));
press(overlay, { "data-onb-act": "next" });
check("после «дальше» — второй вопрос", O._ui().step === 1, O._ui().step);
press(overlay, { "data-onb-act": "pick", "data-q": "time", "data-v": "t20" });
press(overlay, { "data-onb-act": "next" });
press(overlay, { "data-onb-act": "pick", "data-q": "block", "data-v": "scroll" });
press(overlay, { "data-onb-act": "next" });
check("дошли до последнего вопроса", O._ui().step === 3, O._ui().step);
press(overlay, { "data-onb-act": "pick", "data-q": "start", "data-v": "today" });
check("на последнем ответе показывается итог", O._ui().step === 4, O._ui().step);
check("все четыре ответа собраны", JSON.stringify(O._ui().answers) === JSON.stringify({ goal: "mind", time: "t20", block: "scroll", start: "today" }),
    JSON.stringify(O._ui().answers));

section = "5. Персональный старт";
var plan = O.recs(O._ui().answers);
check("recs() детерминирован", JSON.stringify(plan) === JSON.stringify(O.recs(O._ui().answers)));
check("три карточки-перехода", plan && Array.isArray(plan.cards) && plan.cards.length === 3, plan && plan.cards && plan.cards.length);
check("карточки ведут в разные разделы", plan && plan.cards && new Set(plan.cards.map(function (c) { return c.view; })).size === 3);
check("у каждой карточки есть название и подпись", plan && plan.cards && plan.cards.every(function (c) { return c.title && c.sub && c.view && c.icon; }));
check("одна привычка с названием", plan && plan.habit && typeof plan.habit.title === "string" && plan.habit.title.length > 5);
check("у привычки есть как её делать", plan && plan.habit && typeof plan.habit.how === "string" && plan.habit.how.length > 5);
check("рекомендуемое время дня", plan && typeof plan.planTime === "string" && plan.planTime.length > 3, plan && plan.planTime);
check("койч для разных целей разные", O.recs({ goal: "money", time: "t60", block: "energy", start: "today" }).cards[0].view === "finance",
    O.recs({ goal: "money", time: "t60", block: "energy", start: "today" }).cards[0].view);
check("команда «только посмотрю» меняет подпись дня", plan.dayWord !== O.recs({ goal: "mind", time: "t20", block: "scroll", start: "look" }).dayWord);
var finalHtml = (function () {
    var ovEl = r0.dom._findDeep(r0.dom.body, "onb-overlay");
    return ovEl ? ovEl.innerHTML : "";
})();
check("на экране итога есть три карточки", (finalHtml.match(/onb-card"/g) || []).length >= 3 || (finalHtml.match(/onb-card[ "]/g) || []).length >= 3);
check("на экране итога есть привычка и время", /onb-hab/.test(finalHtml) && /onb-time/.test(finalHtml));
check("карточки кликабельны (data-onb-act=go)", /data-onb-act="go"/.test(finalHtml));

section = "6. Завершение";
var okDone = O.complete(O._ui().answers);
var box = r0.sb.state.modules.onboarding;
check("complete() вернул true", okDone === true);
check("done = true", box && box.done === true);
check("skipped не выставлен", box && box.skipped !== true);
check("ответы сохранены в state", box && JSON.stringify(box.answers) === JSON.stringify({ goal: "mind", time: "t20", block: "scroll", start: "today" }));
check("персональный старт сохранён", box && box.rec && box.rec.habit && String(box.rec.habit).length > 3 && box.rec.time && Array.isArray(box.rec.cards) && box.rec.cards.length === 3,
    box && box.rec && JSON.stringify(box.rec).slice(0, 120));
check("оверлей закрыт", !r0.dom._findDeep(r0.dom.body, "onb-overlay"));
check("повторно не показывается: shouldShow = false", O.shouldShow(O.normalizeState({})) === false);
check("повторный render = false", O.render(O.normalizeState({})) === false);
check("повторный render снова не создал оверлей", !r0.dom._findDeep(r0.dom.body, "onb-overlay"));

section = "7. Пропуск";
var r1 = load({});
var O1 = r1.sb.OnboardingModule;
O1.render(O1.normalizeState({}));
var ov1 = r1.dom._findDeep(r1.dom.body, "onb-overlay");
press(ov1, { "data-onb-act": "skip" });
var box1 = r1.sb.state.modules.onboarding;
check("ПРОПУСТИТЬ → done = true", box1 && box1.done === true);
check("ПРОПУСТИТЬ → skipped = true", box1 && box1.skipped === true);
check("после пропуска оверлей закрыт", !r1.dom._findDeep(r1.dom.body, "onb-overlay"));
check("после пропуска не показывается", O1.shouldShow(O1.normalizeState({})) === false);

section = "8. Мусорный state";
var junk = [{}, { modules: null }, { modules: { onboarding: "мусор" } }, { modules: { onboarding: [] } }, null, "мусор"];
junk.forEach(function (sv, idx) {
    var r = load(sv);
    var ok = !r.error;
    var rendered = false;
    try {
        r.sb.OnboardingModule.render();
        rendered = true;
    } catch (e) {
        ok = false;
        ok = false;
        r.error = r.error || e;
    }
    check("state #" + (idx + 1) + ": render не бросает", ok && rendered, r.error && r.error.message);
    var ov = r.dom._findDeep(r.dom.body, "onb-overlay");
    check("state #" + (idx + 1) + ": оверлей появился", !!ov);
});
var r2 = load(undefined);
var okNoState = true;
try { r2.sb.OnboardingModule.render(); } catch (e) { okNoState = false; }
check("state = undefined: render не бросает", !r2.error && okNoState, r2.error && r2.error.message);
var r3 = load({});
var okNoArg = true;
try { r3.sb.OnboardingModule.render(); } catch (e) { okNoArg = false; }
check("render() без аргумента не бросает", okNoArg);

section = "9. Экранирование";
var r4 = load({});
var O4 = r4.sb.OnboardingModule;
O4.render(O4.normalizeState({}));
var ov4 = r4.dom._findDeep(r4.dom.body, "onb-overlay");
var evil = '<img src=x onerror=alert(1)>';
press(ov4, { "data-onb-act": "pick", "data-q": "goal", "data-v": evil });
var html4 = ov4.innerHTML;
check("мусорный ответ не даёт сырого тега", html4.indexOf("<img src=x") < 0);
check("мусорный ответ не записан как ответ", !JSON.stringify(O4._ui().answers).includes("onerror"), JSON.stringify(O4._ui().answers));
O4._ui().answers.goal = evil;
var html4b = O4._buildHtml();
check("XSS в ответах экранирован в разметке", html4b.indexOf("<img src=x") < 0 && (html4b.indexOf("&lt;img") >= 0 || html4b.indexOf("onerror") < 0));

section = "10. Публичный контракт";
check("нормализация: {modules:null} → не бросает и показывает окно", (function () {
    var r = load({ modules: null });
    try {
        var shown = r.sb.OnboardingModule.render();
        return shown === true && !!r.dom._findDeep(r.dom.body, "onb-overlay");
    } catch (e) { return false; }
})());
check("нормализация: complete() чинит modules:null и сохраняет итог", (function () {
    var r = load({ modules: null });
    try {
        var O2 = r.sb.OnboardingModule;
        O2.complete({ goal: "body", time: "t20", block: "memory", start: "today" });
        var b = r.sb.state.modules && r.sb.state.modules.onboarding;
        return !!b && b.done === true && b.skipped === false;
    } catch (e) { return false; }
})());
check("normalizeState не бросает на мусоре", (function () {
    try {
        O.normalizeState(null); O.normalizeState("мусор"); O.normalizeState({ modules: { onboarding: [] } });
        return true;
    } catch (e) { return false; }
})());
check("_ui() возвращает состояние шагов", typeof O._ui().step === "number" && typeof O._ui().answers === "object");
check("onEnter существует и не бросает", (function () {
    try { O.onEnter({}); return true; } catch (e) { return false; }
})());

console.log("");
console.log("--------------------------------------------------");
if (fails.length) {
    console.log("ПРОВЕРКИ НЕ ПРОЙДЕНЫ (" + pass + " ok, " + fails.length + " fail):");
    fails.forEach(function (f) { console.log("  - " + f); });
    console.log("--------------------------------------------------");
    process.exit(1);
}
console.log("ОНБОРДИНГ (ЗА 90 СЕКУНД): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (" + pass + ")");
console.log("--------------------------------------------------");
process.exit(0);
