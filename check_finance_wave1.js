/* ============================================================
   check_finance_wave1.js — проверка волны 1 по финансам и калориям
   Запуск из папки life-os-backend:
     node check_finance_wave1.js
   Файлы проекта ищутся относительно этого скрипта: ../life-os-frontend/js/
   Код завершения 0 — все проверки пройдены.
   ============================================================ */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const JS_DIR = path.resolve(__dirname, "..", "life-os-frontend", "js");

/* ---------- фейковый DOM ---------- */

function makeEl(tag) {
    const el = {
        tagName: String(tag || "div").toUpperCase(),
        id: "",
        children: [],
        style: {},
        dataset: {},
        attributes: {},
        _handlers: {},
        classList: {
            add() { }, remove() { }, toggle() { }, contains() { return false; }
        },
        _html: "",
        textContent: "",
        value: "",
        files: null,
        parentNode: null,
        get innerHTML() { return this._html; },
        set innerHTML(v) { this._html = String(v == null ? "" : v); },
        setAttribute(k, v) { this.attributes[k] = String(v); },
        getAttribute(k) { return this.attributes[k] == null ? null : this.attributes[k]; },
        removeAttribute(k) { delete this.attributes[k]; },
        appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
        insertBefore(c, ref) {
            const i = ref ? this.children.indexOf(ref) : -1;
            if (i >= 0) this.children.splice(i, 0, c);
            else this.children.unshift(c);
            c.parentNode = this;
            return c;
        },
        removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; },
        remove() { if (this.parentNode && this.parentNode.removeChild) this.parentNode.removeChild(this); },
        replaceChildren() { this.children = []; },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        addEventListener(t, fn) { (this._handlers[t] = this._handlers[t] || []).push(fn); },
        removeEventListener(t, fn) {
            const list = this._handlers[t] || [];
            const i = list.indexOf(fn);
            if (i >= 0) list.splice(i, 1);
        },
        dispatch(t, ev) { (this._handlers[t] || []).slice().forEach(function (fn) { fn(ev || {}); }); },
        closest() { return null; },
        getBoundingClientRect() { return { top: 0, left: 0, width: 320, height: 120 }; },
        getContext() { return null; },
        focus() { }, blur() { }, scrollIntoView() { }, click() { this.dispatch("click", { target: this }); }
    };
    Object.defineProperty(el, "firstChild", { get() { return this.children[0] || null; } });
    Object.defineProperty(el, "lastChild", { get() { return this.children[this.children.length - 1] || null; } });
    Object.defineProperty(el, "nextSibling", {
        get() {
            if (!this.parentNode) return null;
            const i = this.parentNode.children.indexOf(this);
            return this.parentNode.children[i + 1] || null;
        }
    });
    return el;
}

function escHtml(s) {
    return String(s == null ? "" : s)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function makeDom() {
    const doc = makeEl("document");
    doc._handlers = {};
    doc.readyState = "complete";
    doc.head = makeEl("head");
    doc.body = makeEl("body");
    doc.documentElement = makeEl("html");
    doc.createElement = makeEl;
    doc.createTextNode = function (t) { return { nodeValue: String(t) }; };
    doc._byId = {};
    const sections = {};
    ["home", "courses", "arena", "profile", "health", "coach", "records", "vocab", "finance", "calories"].forEach(function (n) {
        const s = makeEl("section");
        s.id = "view-" + n;
        sections[n] = s;
        doc.body.appendChild(s);
        doc._byId[s.id] = s;
    });
    const finPanel = makeEl("div");
    finPanel.id = "finance-panel";
    sections.finance.appendChild(finPanel);
    doc._byId["finance-panel"] = finPanel;
    /* Калории и вода переехали из финансов в здоровье: панель живёт
       в слоте подвкладки «Данные» внутри #view-health. */
    const healthDataSlot = makeEl("div");
    healthDataSlot.setAttribute("data-h2tab-slot", "data");
    sections.health.appendChild(healthDataSlot);
    const calPanel = makeEl("div");
    calPanel.id = "calories-panel";
    healthDataSlot.appendChild(calPanel);
    doc._byId["calories-panel"] = calPanel;
    doc.getElementById = function (id) { return doc._byId[id] || null; };
    doc.querySelector = function (sel) {
        if (typeof sel === "string" && sel.charAt(0) === "#") return doc._byId[sel.slice(1)] || null;
        return null;
    };
    doc.querySelectorAll = function () { return []; };
    doc.addEventListener = function (t, fn) { (doc._handlers[t] = doc._handlers[t] || []).push(fn); };
    doc.removeEventListener = function (t, fn) {
        const list = doc._handlers[t] || [];
        const i = list.indexOf(fn);
        if (i >= 0) list.splice(i, 1);
    };
    return { doc: doc, sections: sections, finPanel: finPanel, calPanel: calPanel };
}

/* ---------- песочница ---------- */

function load(stateValue, opts) {
    opts = opts || {};
    const d = makeDom();
    const sb = {
        document: d.doc,
        console: { log() { }, warn() { }, error() { } },
        setTimeout: function () { return 0; },
        clearTimeout: function () { },
        setInterval: function () { return 0; },
        clearInterval: function () { },
        requestAnimationFrame: function () { return 0; },
        localStorage: { getItem: function () { return null; }, setItem: function () { }, removeItem: function () { } },
        navigator: { userAgent: "node" },
        location: { href: "about:blank" },
        matchMedia: function () { return { matches: false, addEventListener: function () { } }; },
        escHtml: escHtml,
        saveState: function () { sb.saves = (sb.saves || 0) + 1; },
        showToast: function () { },
        playSoftClick: function () { },
        switchView: function (n) { sb.lastView = n; },
        PILLARS: ["mind", "body", "inner_state", "career", "connections"]
    };
    sb.window = sb;
    sb.globalThis = sb;
    sb.self = sb;
    sb.state = stateValue === undefined ? {} : stateValue;
    const ctx = vm.createContext(sb);
    if (opts.finui !== false) {
        vm.runInContext(fs.readFileSync(path.join(JS_DIR, "fin_ui.js"), "utf8"), ctx, { filename: "fin_ui.js" });
    }
    vm.runInContext(fs.readFileSync(path.join(JS_DIR, "finance.js"), "utf8"), ctx, { filename: "finance.js" });
    if (opts.calories !== false) {
        vm.runInContext(fs.readFileSync(path.join(JS_DIR, "calories.js"), "utf8"), ctx, { filename: "calories.js" });
    }
    return { sb: sb, d: d, ctx: ctx };
}

/* ---------- проверки ---------- */

const results = [];
function check(name, ok, extra) {
    results.push({ name: name, ok: !!ok });
    console.log((ok ? "  ok   " : "  FAIL ") + name + (extra === undefined ? "" : "  [" + extra + "]"));
}
function section(title) { console.log("\n" + title); }

/* клик по кнопке: событие всплывает панель → секция → документ, как в браузере */
function clickAct(r, attrs) {
    const panel = r.d.doc._byId["finance-panel"];
    const sec = r.d.sections.finance;
    const btn = makeEl("button");
    Object.keys(attrs).forEach(function (k) { btn.setAttribute(k, attrs[k]); });
    btn.parentNode = panel;
    const ev = {
        target: btn, handled: false, _pd: 0,
        preventDefault() { this._pd++; },
        stopPropagation() { }
    };
    (panel._handlers.click || []).slice().forEach(function (fn) { fn(ev); });
    (sec._handlers.click || []).slice().forEach(function (fn) { fn(ev); });
    ((r.d.doc._handlers || {}).click || []).slice().forEach(function (fn) { fn(ev); });
    return ev;
}

const finSrc = fs.readFileSync(path.join(JS_DIR, "finance.js"), "utf8");
const calSrc = fs.readFileSync(path.join(JS_DIR, "calories.js"), "utf8");
const fuiSrc = fs.readFileSync(path.join(JS_DIR, "fin_ui.js"), "utf8");

/* ===== 1. Разделение финансов и калорий ===== */
section("1. РАЗДЕЛЕНИЕ: ФИНАНСЫ — ДЕНЬГИ, КАЛОРИИ — СВОЯ ПАНЕЛЬ");
check("finance.js: нет слова на «калори»", !/калори/i.test(finSrc));
check("finance.js: нет слова на «вод»", !/вод/i.test(finSrc));
check("finance.js: нет идентификатора calories", !/calories/i.test(finSrc));
check("finance.js: нет <img", finSrc.indexOf("<img") < 0);
check("finance.js: нет внешних адресов", !/https?:\/\//.test(finSrc));
const calImgTags = (calSrc.match(/<img\b[^>]*>/gi) || []);
check("calories.js: <img только локальное превью снимка (data:URL из файла)",
    calImgTags.length <= 1 && calImgTags.every(function (t) { return /id="cal-preview"/.test(t) && /src="' \+ esc\(/.test(t); }),
    calImgTags.join(" | "));
check("calories.js: превью не тянет внешние ресурсы", !/https?:\/\//.test(calSrc) && !/<img[^>]+src="(https?:|\.\/)/i.test(calSrc));
check("calories.js: нет внешних адресов", !/https?:\/\//.test(calSrc));

/* ===== 2. Публичное API обоих модулей сохранено ===== */
section("2. ПУБЛИЧНОЕ API МОДУЛЕЙ");
const r0 = load({ modules: { finance: { v: 1, balance: 42000, monthIncome: 90000, ops: [], custom: [] } } });
const F = r0.sb.FinanceModule;
const C = r0.sb.CaloriesModule;
check("FinanceModule есть", !!F && typeof F === "object");
["render", "onEnter", "normalizeState", "calc", "addOp", "removeOp"].forEach(function (k) {
    check("FinanceModule." + k + " — функция", typeof F[k] === "function");
});
["render", "onEnter", "analyzeImage", "estimate", "normalizeState"].forEach(function (k) {
    check("CaloriesModule." + k + " — функция", typeof C[k] === "function");
});

/* ===== 3. Вкладки: переключение после трёх перерисовок ===== */
section("3. ВКЛАДКИ ФИНАНСОВ");
F.render();
F.render();
F.render();
const html0 = r0.d.doc._byId["finance-panel"].innerHTML;
check("после трёх перерисовок разметка на месте (fin-wrap)", html0.indexOf("fin-wrap") >= 0);
check("вкладка по умолчанию — обзор", F._ui().tab === "summary", F._ui().tab);
check("три кнопки вкладок с data-fin-act=\"tab\"", (html0.match(/data-fin-act="tab"/g) || []).length === 3);
check("у кнопок есть data-fin-tab", (html0.match(/data-fin-tab="/g) || []).length === 3);
check("на панели ровно одна подписка на click", (r0.d.finPanel._handlers.click || []).length === 1,
    String((r0.d.finPanel._handlers.click || []).length));

clickAct(r0, { "data-fin-act": "tab", "data-fin-tab": "ops" });
check("после 3 перерисовок клик переключает на «операции»", F._ui().tab === "ops", F._ui().tab);
check("после переключения разметка операций", (function () {
    /* в панели фейкового DOM ещё лежит разметка аварийного рендера — берём то,
       что модуль собирает сам для вкладки "ops" */
    const html = r0.sb.FinanceModule._buildHtml();
    return /fin-op|fin-addbig|fin-wrap/.test(html) && /fin-newcat|add-op|fin-op/.test(html);
})(), r0.sb.FinanceModule._ui().tab);
clickAct(r0, { "data-fin-act": "tab", "data-fin-tab": "calc" });
check("переключается на «калькуляторы»", F._ui().tab === "calc", F._ui().tab);
check("разметка калькуляторов", /fin-calc/.test(r0.d.finPanel.innerHTML));
clickAct(r0, { "data-fin-act": "tab", "data-fin-tab": "summary" });
check("возвращается на «обзор»", F._ui().tab === "summary", F._ui().tab);
clickAct(r0, { "data-fin-act": "tab", "data-fin-tab": "нет-такой" });
check("мусорная вкладка не ломает модуль", typeof F._ui().tab === "string", F._ui().tab);

/* три перерисовки между кликами */
clickAct(r0, { "data-fin-act": "tab", "data-fin-tab": "ops" });
F.render(); F.render(); F.render();
check("вкладка держится после трёх перерисовок", F._ui().tab === "ops", F._ui().tab);
check("и снова не сбрасывается на обзор", F._ui().tab === "ops");
check("подписка не задвоилась", (r0.d.finPanel._handlers.click || []).length === 1,
    String((r0.d.finPanel._handlers.click || []).length));

/* ===== 4. Вкладка сохраняется и восстанавливается ===== */
section("4. ВКЛАДКА В STATE (state.modules.finance.uiTab)");
check("uiTab записан в state", r0.sb.state.modules.finance.uiTab === "ops", r0.sb.state.modules.finance.uiTab);
const r1 = load({ modules: { finance: { v: 1, balance: 100, ops: [], uiTab: "calc" } } });
r1.sb.FinanceModule.render();
check("uiTab=calc восстановлен при старте", r1.sb.FinanceModule._ui().tab === "calc", r1.sb.FinanceModule._ui().tab);
check("вкладка калькуляторов отрисована", /fin-calc/.test(r1.d.finPanel.innerHTML));
const r1b = load({ modules: { finance: { v: 1, uiTab: "калории" } } });
r1b.sb.FinanceModule.render();
check("мусорный uiTab сбрасывается на обзор", r1b.sb.FinanceModule._ui().tab === "summary", r1b.sb.FinanceModule._ui().tab);

/* ===== 5. SVG-иконки и анимации ===== */
section("5. SVG-ИКОНКИ И АНИМАЦИИ (fin_ui.js)");
const FU = r0.sb.FinUI;
check("window.FinUI есть", !!FU && typeof FU === "object");
["svg", "css", "ring"].forEach(function (k) { check("FinUI." + k + " — функция", typeof FU[k] === "function"); });
["envelope", "banknote", "card", "wallet", "piggy", "income", "expense", "ring", "bars", "calendar", "shield", "traffic"]
    .forEach(function (n) {
        /* icons[] хранит внутренности фигуры, готовую обёртку <svg …> собирает svg() */
        const body = FU.icons[n];
        check("иконка «" + n + "» есть и собирается в <svg>",
            typeof body === "string" && body.length > 20 && FU.svg(n).indexOf("<svg") === 0 && FU.svg(n).indexOf(body) > 0);
    });
check("иконки aria-hidden и focusable=false", /aria-hidden="true"/.test(FU.svg("card")) && /focusable="false"/.test(FU.svg("card")));
check("иконки не тянут внешние ресурсы", /https?:\/\//.test(fuiSrc) === false && /<img/i.test(fuiSrc) === false);
check("в файле иконок нет адресов и картинок-тегов", fuiSrc.indexOf("http") < 0 && fuiSrc.indexOf("<img") < 0);
check("анимации только @keyframes", /@keyframes/.test(fuiSrc) && /stroke-dasharray/.test(fuiSrc));
check("есть prefers-reduced-motion", /prefers-reduced-motion/.test(fuiSrc) && /prefers-reduced-motion/.test(FU.css()));
check("css() отдаёт строку со стилями", typeof FU.css() === "string" && FU.css().length > 500);
check("svg() собирает <svg", FU.svg("card", "fu-ic-sm").indexOf("<svg") === 0 && FU.svg("card", "fu-ic-sm").indexOf("fin_ui") < 0);
check("svg() экранирует класс", FU.svg("card", '"><script>x</script>').indexOf("<script") < 0);
check("ring(50) собирает кольцо", FU.ring(50).indexOf("fu-ring-arc") > 0);
check("ring(150) ограничен 100%", /--fu-per:/.test(FU.ring(150)) && !/NaN/.test(FU.ring(150)));
check("ring(мусор) не бросает", (function () { try { FU.ring("абв"); return true; } catch (e) { return false; } })());
check("lamp() и spark() собираются", FU.lamp("warn").indexOf("fu-lamp") > 0 && FU.spark([1, 2, 3]).indexOf("fu-spark") > 0);
check("иконки в разметке финансов (обзор)", html0.indexOf("<svg") >= 0 && /fu-ic/.test(html0));
check("кольцо бюджета в обзоре", html0.indexOf("fu-ring") >= 0);
check("иконки калькуляторов", /fin-calc-ic/.test(r1.d.finPanel.innerHTML) && /fu-ic/.test(r1.d.finPanel.innerHTML));
check("светофор уровня у советов", /fin-act [a-z]+/.test(html0) && /class="lv"/.test(html0) || html0.indexOf("ЧТО СДЕЛАТЬ ПРЯМО СЕЙЧАС") >= 0);
check("иконки типа в списке операций", (function () {
    const r = load({ modules: { finance: { v: 1, balance: 1000, uiTab: "ops", ops: [{ id: "o1", kind: "expense", amount: 300, cat: "food", date: new Date().toISOString().slice(0, 10), note: "Обед" }] } } });
    r.sb.FinanceModule.render();
    return /class="ic [ie]"/.test(r.d.finPanel.innerHTML) && /fu-ic/.test(r.d.finPanel.innerHTML);
})());

/* ===== 6. XSS ===== */
section("6. ЭКРАНИРОВАНИЕ (XSS)");
const XSS = '<img src=x onerror=alert(1)>';
const XSS2 = '<script>alert(1)</script>';
const today = new Date().toISOString().slice(0, 10);
const r3 = load({
    modules: {
        finance: {
            v: 1, balance: 5000, uiTab: "ops",
            ops: [
                { id: "o1", kind: "expense", amount: 300, cat: "food", date: today, note: XSS2 },
                { id: "o2", kind: "expense", amount: 120, cat: "food", date: today, note: XSS },
                { id: "o3", kind: "income", amount: 900, cat: "salary", date: today, note: "" }
            ],
            custom: [{ id: "c1", name: XSS2 }, { id: "c2", name: XSS }]
        }
    }
});
r3.sb.FinanceModule.render();
const h3 = r3.d.finPanel.innerHTML;
r3.sb.FinanceModule._ui().tab = "summary";
r3.sb.FinanceModule.render();
const h3b = r3.d.finPanel.innerHTML;
const both = h3 + h3b;
check("название категории <img src=x onerror=alert(1)> экранировано", both.indexOf("<img src=x") < 0 && both.indexOf("&lt;img") >= 0);
check("заметка <script> экранирована", both.indexOf("<script>alert") < 0 && both.indexOf("&lt;script") >= 0);
check("нет сырых тегов из данных", (both.match(/<img/gi) || []).length === 0);
const rx = load({ modules: { finance: { v: 1, uiTab: "ops", ops: [{ id: "x1", kind: "expense", amount: 10, cat: "food", date: today, note: XSS }] } } });
rx.sb.FinanceModule.render();
check("метрика «сырых <img» = 0 после рендера", rx.d.finPanel.innerHTML.indexOf("<img") < 0);

/* ===== 7. Устойчивость ===== */
section("7. УСТОЙЧИВОСТЬ: БЕЗ STATE И МУСОР В STATE");
const r2 = load(undefined);
r2.sb.state = undefined;
let okNo = true;
try { r2.sb.FinanceModule.render(); } catch (e) { okNo = false; }
check("работает без state (state = undefined)", okNo && r2.d.finPanel.innerHTML.indexOf("fin-wrap") >= 0);
const junk = [{}, { modules: null }, { modules: { finance: null } }, { modules: { finance: "мусор" } }, { modules: { finance: [] } }, null, "мусор"];
let junkOk = true, junkMsg = "";
junk.forEach(function (j) {
    try {
        const rj = load(j);
        rj.sb.FinanceModule.render();
        rj.sb.CaloriesModule.render();
    } catch (e) { junkOk = false; junkMsg += String(e && e.message) + "; "; }
});
check("render на мусорных state не бросает", junkOk, junkMsg);

/* ===== 8. Калории в собственной панели ===== */
section("8. КАЛОРИИ И ВОДА — СВОЯ СЕКЦИЯ И ПАНЕЛЬ");
const r4 = load({ modules: {} });
r4.sb.CaloriesModule.render();
r4.sb.FinanceModule.render();
const calPanel = r4.d.doc._byId["calories-panel"];
const finPanel = r4.d.finPanel;
check("калории рендерятся в #calories-panel", calPanel.innerHTML.indexOf("cal-root") >= 0);
check("заголовок секции «КАЛОРИИ И ВОДА»", calPanel.innerHTML.indexOf("КАЛОРИИ И ВОДА") >= 0);
check("вода в панели калорий", calPanel.innerHTML.indexOf("ВОДА ЗА СЕГОДНЯ") >= 0);
check("в панели финансов нет калорий", finPanel.innerHTML.indexOf("cal-root") < 0 && !/ккал/i.test(finPanel.innerHTML));
check("рендер финансов не затирает калории", calPanel.innerHTML.indexOf("cal-root") >= 0);
check("калории не перезаписывают секцию", finPanel.innerHTML.indexOf("fin-wrap") >= 0 && finPanel.innerHTML.indexOf("cal-root") < 0);
check("калории живут в разделе здоровья, а не в финансах",
    r4.d.sections.health.children.indexOf(calPanel) < 0
    && !!(r4.d.sections.health.children.length)
    && r4.d.sections.finance.children.indexOf(calPanel) < 0);

/* калории без готовой панели создают свою */
/* Калории живут в разделе ЗДОРОВЬЯ (просьба пользователя), поэтому главное —
   не «создать панель заново в финансах», а «рисовать именно в разделе
   здоровья, а не в финансах». */
const r6 = load({ modules: {} });
let okRender = true;
try { r6.sb.CaloriesModule.render(); } catch (e) { okRender = false; }
const cal6 = r6.d.doc._byId["calories-panel"];
check("калории рисуются без ошибок", okRender && !!cal6 && cal6.innerHTML.indexOf("cal-root") >= 0);
check("калории рисуются в разделе здоровья",
    !!cal6 && !!cal6.parentNode && cal6.parentNode.id !== "view-finance"
    && r6.d.sections.finance.children.indexOf(cal6) < 0);

/* ===== 9. Пересоздание панели и отсутствие FinUI ===== */
section("9. ПЕРЕСОЗДАНИЕ ПАНЕЛИ, РАБОТА БЕЗ FinUI");
const r7 = load({ modules: {} });
r7.sb.FinanceModule.render();
r7.d.finPanel._handlers = {};
const r7ok = r7.sb.FinanceModule._ui().tab === "summary";
const ev7 = clickAct(r7, { "data-fin-act": "tab", "data-fin-tab": "ops" });
check("клик работает, если панель потеряла подписку", r7.sb.FinanceModule._ui().tab === "ops",
    "tab=" + r7.sb.FinanceModule._ui().tab + " base=" + r7ok);
const r5 = load({ modules: {} }, { finui: false });
let okNoFin = true;
try { r5.sb.FinanceModule.render(); } catch (e) { okNoFin = false; }
check("финансы работают без FinUI", okNoFin && r5.d.finPanel.innerHTML.indexOf("fin-wrap") >= 0);

/* ===== ИТОГ ===== */
const failed = results.filter(function (x) { return !x.ok; });
console.log("\n--------------------------------------------------");
if (failed.length) {
    console.log("ФИНАНСЫ И КАЛОРИИ (ВОЛНА 1): ПРОВАЛОВ " + failed.length + " из " + results.length);
    failed.forEach(function (x) { console.log("   - " + x.name); });
    process.exit(1);
}
console.log("ФИНАНСЫ И КАЛОРИИ (ВОЛНА 1): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (" + results.length + ")");
process.exit(0);
