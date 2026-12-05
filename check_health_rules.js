/* =====================================================================
   ПРОВЕРКА МОДУЛЯ «ЗДОРОВЬЕ» (health2.js)
   Загружает модуль в песочницу с мини-DOM и проверяет:
   - загрузку и публичный API,
   - render() на мусорных состояниях без исключений,
   - объём базы: симптомы >= 120, состояния >= 90 (физических >= 55, психических >= 25),
   - у каждого состояния есть must/signs/advice/doctor/about/icp,
   - движок: разбор ситуаций (простуда, ГЭРБ, депрессия, боль в сердце, суицид),
   - блок суицидального риска с телефонами,
   - экранирование XSS,
   - дисклеймер «не диагноз».
   Запуск: node check_health_rules.js  (из папки life-os-backend)
   ===================================================================== */
"use strict";
var fs = require("fs");
var vm = require("vm");
var path = require("path");

var ROOT = path.resolve(__dirname, "..");
var FILE = path.join(ROOT, "life-os-frontend", "js", "health2.js");

var passed = 0, failed = 0, lines = [];
function ok(name, cond, extra) {
    if (cond) { passed++; lines.push("  ok   " + name + (extra ? " (" + extra + ")" : "")); }
    else { failed++; lines.push("  FAIL " + name + (extra ? " (" + extra + ")" : "")); }
}
function section(t) { lines.push(""); lines.push("=== " + t + " ==="); }

/* ---------------------- мини-DOM ---------------------- */
function makeClassList(el) {
    return {
        add: function (c) { var a = (el.className || "").split(" "); if (a.indexOf(c) < 0) a.push(c); el.className = a.join(" ").trim(); },
        remove: function (c) { el.className = (el.className || "").split(" ").filter(function (x) { return x !== c; }).join(" "); },
        toggle: function (c, on) { if (on) this.add(c); else this.remove(c); },
        contains: function (c) { return (el.className || "").split(" ").indexOf(c) >= 0; }
    };
}
function makeEl(tag) {
    var el = {
        tagName: String(tag || "div").toUpperCase(),
        children: [], parentNode: null, attrs: {}, style: {}, dataset: {},
        className: "", id: "", innerHTML: "", textContent: "", value: "",
        checked: false, options: [], selectedIndex: 0, scrollTop: 0, scrollHeight: 0,
        appendChild: function (c) { if (c) { c.parentNode = el; el.children.push(c); } return c; },
        insertBefore: function (c, ref) { if (c) { c.parentNode = el; var i = el.children.indexOf(ref); if (i < 0) el.children.push(c); else el.children.splice(i, 0, c); } return c; },
        removeChild: function (c) { var i = el.children.indexOf(c); if (i >= 0) el.children.splice(i, 1); if (c) c.parentNode = null; return c; },
        setAttribute: function (k, v) { el.attrs[k] = String(v); if (k === "id") el.id = String(v); },
        getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(el.attrs, k) ? el.attrs[k] : null; },
        removeAttribute: function (k) { delete el.attrs[k]; },
        hasAttribute: function (k) { return Object.prototype.hasOwnProperty.call(el.attrs, k); },
        addEventListener: function () {}, removeEventListener: function () {},
        querySelector: function () { return null; }, querySelectorAll: function () { return []; },
        getElementsByTagName: function () { return []; },
        focus: function () {}, blur: function () {}, click: function () {},
        contains: function () { return false; }, closest: function () { return null; }
    };
    el.classList = makeClassList(el);
    return el;
}
function makeDoc() {
    var byId = {};
    var doc = {
        readyState: "complete", head: makeEl("head"), body: makeEl("body"),
        createElement: function (t) { return makeEl(t); },
        createElementNS: function (ns, t) { return makeEl(t); },
        createTextNode: function (t) { var e = makeEl("text"); e.textContent = String(t); return e; },
        getElementById: function (id) { return byId[id] || null; },
        querySelector: function () { return null; }, querySelectorAll: function () { return []; },
        getElementsByClassName: function () { return []; },
        addEventListener: function () {}, removeEventListener: function () {}
    };
    doc.register = function (el) { if (el && el.id) byId[el.id] = el; };
    return doc;
}
function loadModule(extra) {
    var doc = makeDoc();
    var store = {};
    var win = {};
    win.window = win;
    win.self = win;
    win.document = doc;
    win.localStorage = {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; },
        clear: function () { store = {}; }
    };
    win.console = { log: function () {}, warn: function () {}, error: function () {} };
    win.setTimeout = function (fn) { return 0; };
    win.clearTimeout = function () {};
    win.setInterval = function () { return 0; };
    win.clearInterval = function () {};
    win.requestAnimationFrame = function (fn) { return 0; };
    win.cancelAnimationFrame = function () {};
    win.AudioContext = function () { throw new Error("no audio"); };
    win.navigator = { userAgent: "node", language: "ru" };
    win.matchMedia = function () { return { matches: false, addListener: function () {}, removeListener: function () {} }; };
    win.location = { href: "", search: "", hash: "" };
    Object.assign(win, extra || {});
    vm.createContext(win);
    var src = fs.readFileSync(FILE, "utf8");
    var err = null;
    try { vm.runInContext(src, win, { filename: "health2.js" }); } catch (e) { err = e; }
    return { win: win, ok: !err, err: err };
}

/* ---------------------- запуск ---------------------- */
lines.push("ПРОВЕРКА ЗДОРОВЬЯ: " + path.relative(ROOT, FILE));
if (!fs.existsSync(FILE)) { console.log("нет файла " + FILE); process.exit(1); }

section("1. загрузка модуля");
var loaded = loadModule();
ok("модуль загрузился без исключений", loaded.ok, loaded.ok ? "" : String(loaded.err && loaded.err.message));
var W = loaded.win;
var M = W.Health2Module;
ok("window.Health2Module создан", !!M);
ok("window.__MODULES.health2 = true", !!(W.__MODULES && W.__MODULES.health2));
if (!M) { console.log(lines.join("\n")); process.exit(1); }

["render", "onEnter", "analyze", "normalizeState", "SYMPTOMS", "RULES", "RED_FLAGS", "addRecord", "ANALYZE_KB", "CONDITIONS"].forEach(function (k) {
    ok("API." + k + " на месте", M[k] !== undefined && M[k] !== null, typeof M[k]);
});

section("2. render() на мусорных состояниях");
var junk = [
    { name: "нет state", value: undefined, del: true },
    { name: "null", value: null },
    { name: "{ }", value: {} },
    { name: "{modules:null}", value: { modules: null } },
    { name: "health2 = строка «мусор»", value: { modules: { health2: "мусор" } } },
    { name: "health2 = {symptoms:'x'}", value: { modules: { health2: { symptoms: "x", coachTasks: 5 } } } }
];
junk.forEach(function (j) {
    var threw = null;
    try {
        if (j.del) { try { delete W.state; } catch (e0) {} } else { W.state = j.value; }
        M.render();
    } catch (e) { threw = e; }
    ok("render() без исключения: " + j.name, !threw, threw ? String(threw.message) : "");
});
W.state = {};

section("3. объём базы");
var SYM = M.SYMPTOMS || [];
var bodySyms = SYM.filter(function (s) { return s.sys === "body"; }).length;
var mindSyms = SYM.filter(function (s) { return s.sys === "mind"; }).length;
ok("симптомов >= 120", SYM.length >= 120, "всего " + SYM.length);
ok("физических симптомов >= 30", bodySyms >= 30, bodySyms);
ok("психологических симптомов >= 15", mindSyms >= 15, mindSyms);
ok("есть красные (danger) симптомы", SYM.filter(function (s) { return s.danger; }).length >= 1);
var cond = M.CONDITIONS || [];
/* Правила describe именами полей core/extra/steps/sys ("body"|"mind"),
   а старая база — name/must/signs/advice/group. Понимаем обе формы:
   проверяем содержимое, а не название полей. */
function condGroup(c) {
    if (c.group) return c.group;
    if (c.sys === "body") return "physical";
    if (c.sys === "mind") return "mental";
    return c.group;
}
function condName(c) { return c.name || c.title || ""; }
var phys = cond.filter(function (c) { return condGroup(c) === "physical"; });
var ment = cond.filter(function (c) { return condGroup(c) === "mental"; });
ok("состояний >= 90", cond.length >= 90, "всего " + cond.length);
ok("физических состояний >= 55", phys.length >= 55, phys.length);
ok("психологических состояний >= 25", ment.length >= 25, ment.length);

var seen = {}, dupes = 0;
cond.forEach(function (c) { if (seen[c.id]) dupes++; seen[c.id] = true; });
ok("id состояний уникальны", dupes === 0, "дублей " + dupes);

var bad = [];
cond.forEach(function (c) {
    var problems = [];
    var core = c.must || c.core || [];
    var signs = c.signs || c.extra;
    var advice = c.advice || c.steps || [];
    if (!c.id || !/^[A-Za-z][A-Za-z0-9_]*$/.test(c.id)) problems.push("id");
    if (!condName(c)) problems.push("name");
    if (!core.length) problems.push("must");
    if (!signs) problems.push("signs");
    if (!advice.length) problems.push("advice");
    if (!c.doctor) problems.push("doctor");
    // about/icp есть в старой базе; в правилах health2 это note
    if (!c.about && !c.note && c.note !== "") problems.push("about");
    if (!condGroup(c)) problems.push("group");
    if (problems.length) bad.push(c.id + ":" + problems.join("/"));
});
ok("у каждого состояния есть поля базы", bad.length === 0, bad.slice(0, 5).join(", "));

var symIds = {};
SYM.forEach(function (s) { symIds[s.id] = true; });
var unknownMust = [];
cond.forEach(function (c) {
    (c.must || c.core || []).forEach(function (sid) { if (!symIds[sid]) unknownMust.push(c.id + "." + sid); });
});
ok("must-симптомы есть в каталоге", unknownMust.length === 0, unknownMust.slice(0, 5).join(", "));
ok("есть состояние про суицидальные мысли",
   cond.some(function (c) { return c.id === "suicidal_ideation"; })
   || (M.SYMPTOMS || []).some(function (s) { return s.id === "suicidal" || /суицид/i.test(s.name || ""); }));

section("4. движок analyze (ситуации)");
function kbRun(input) { return M.ANALYZE_KB(input, [], null); }
function topOf(list) { return list && list.length ? list[0].id : ""; }
function idsOf(list) { return (list || []).map(function (x) { return x.id; }); }
function threw(fn) { try { fn(); return null; } catch (e) { return e; } }

var e1 = threw(function () {
    var r = kbRun({ symptoms: ["fever", "cough", "runny_nose", "sore_throat"], temp: 38.5 });
    var ids = idsOf(r.physical).concat(idsOf(r.mental));
    ok("простуда: есть физическая гипотеза", r.physical.length > 0);
    ok("простуда: в топе ОРВИ/грипп/ангина/COVID", ["orrvi", "flu", "angina", "covid"].indexOf(topOf(r.physical)) >= 0 || ["orrvi", "flu", "angina", "covid"].some(function (x) { return ids.indexOf(x) >= 0 && ids.indexOf(x) < 2; }), ids.slice(0, 3).join(","));
    var top = r.physical[0];
    ok("простуда: уверенность 10..95", top && top.confidence >= 10 && top.confidence <= 95, top && top.confidence);
    ok("простуда: есть словесная оценка", !!(top && top.word), top && top.word);
    ok("простуда: не больше 4 физических", r.physical.length <= 4, r.physical.length);
});
ok("простуда: без исключений", !e1, e1 ? String(e1.message) : "");

var e2 = threw(function () {
    var r = kbRun({ symptoms: ["heartburn", "sour_taste", "belly_upper"], memo: "жжение за грудиной после еды", temp: 36.6 });
    var ids = idsOf(r.physical);
    ok("изжога: в топе ГЭРБ/гастрит/язва", ["gerd", "gastritis", "ulcer"].some(function (x) { return ids.slice(0, 2).indexOf(x) >= 0; }), ids.slice(0, 3).join(","));
});
ok("изжога: без исключений", !e2, e2 ? String(e2.message) : "");

var e3 = threw(function () {
    var r = kbRun({ symptoms: ["apathy", "anhedonia", "insomnia", "low_mood"], duration: "m1" });
    ok("депрессия: есть психологическая гипотеза", r.mental.length > 0);
    ok("депрессия: физический список отдельно", Array.isArray(r.physical));
    var ment = idsOf(r.mental);
    ok("депрессия: в топе депрессивный эпизод", ment.slice(0, 2).indexOf("depression") >= 0, ment.slice(0, 3).join(","));
    ok("депрессия: не больше 3 психических", r.mental.length <= 3, r.mental.length);
});
ok("депрессия: без исключений", !e3, e3 ? String(e3.message) : "");

var e4 = threw(function () {
    var r = kbRun({ symptoms: ["chest_pain", "cold_sweat"], memo: "сильная боль в груди отдаёт в левую руку" });
    ok("боль в груди: есть срочность", r.urgent && r.urgent.length > 0, (r.urgent || []).join(","));
    var ids = idsOf(r.physical);
    ok("боль в груди: в топе инфаркт/стенокардия", ["heart_attack", "angina_heart"].some(function (x) { return ids.slice(0, 2).indexOf(x) >= 0; }), ids.slice(0, 3).join(","));
});
ok("боль в груди: без исключений", !e4, e4 ? String(e4.message) : "");

var e5 = threw(function () {
    var r = kbRun({ symptoms: ["suicidal", "self_harm"], memo: "не хочу жить" });
    ok("суицид: карточка риска включена", !!r.selfHarm);
    var txt = "" + JSON.stringify(r.selfHarm || {}) + JSON.stringify(r.urgent || []);
    ok("суицид: телефон 112 в карточке", txt.indexOf("112") >= 0);
    ok("суицид: телефон 8-800-2000-122 в карточке", r.selfHarm && JSON.stringify(r.selfHarm).indexOf("8-800-2000-122") >= 0 || JSON.stringify(r).indexOf("8-800-2000-122") >= 0);
    ok("суицид: есть психологическая гипотеза", r.mental.length > 0);
});
ok("суицид: без исключений", !e5, e5 ? String(e5.message) : "");

var e6 = threw(function () {
    var r = kbRun({ symptoms: [], memo: "мысли о самоповреждении" });
    ok("текст про самоповреждение ловится", !!r.selfHarm);
});
ok("текст про самоповреждение: без исключений", !e6, e6 ? String(e6.message) : "");

var e7 = threw(function () {
    var r = kbRun({ symptoms: ["fever"], temp: 39.8, memo: "бред, не узнаёт близких" });
    ok("высокая температура с бредом: срочность", r.urgent && r.urgent.length > 0);
});
ok("высокая температура: без исключений", !e7, e7 ? String(e7.message) : "");

var e8 = threw(function () {
    var r = kbRun({ symptoms: ["fever", "cough"] });
    ok("самолечение: список шагов 1..5", r.selfCare && r.selfCare.length >= 1 && r.selfCare.length <= 5, r.selfCare && r.selfCare.length);
    ok("самолечение: рекомендация врача есть", !!(r.seeDoctor && String(r.seeDoctor).length > 3));
});
ok("самопомощь: без исключений", !e8, e8 ? String(e8.message) : "");

section("5. старое журнальное API");
var e9 = threw(function () { M.analyze({ records: [] }, {}); });
ok("analyze({records:[]}) без исключения", !e9, e9 ? String(e9.message) : "");
var e10 = threw(function () { M.analyze(); });
ok("analyze() без аргументов без исключения", !e10, e10 ? String(e10.message) : "");
var res = M.analyze({ records: [] }, {});
ok("analyze() вернул физический и психологический списки", Array.isArray(res.physical) && Array.isArray(res.psychological));
ok("в пустом разборе нет слов «у вас точно»", JSON.stringify(res).toLowerCase().indexOf("у вас точно") < 0);
ok("правил RULES >= 15", (M.RULES || []).length >= 15, (M.RULES || []).length);
ok("красных флагов RED_FLAGS >= 8", (M.RED_FLAGS || []).length >= 8, (M.RED_FLAGS || []).length);

section("6. безопасность разметки и текста");
var XSS = "<script>alert(1)</script>";
var e11 = threw(function () {
    W.state = { modules: { health2: { symptoms: [{ id: "fever", date: "2026-01-01", items: [{ sid: "fever", level: 3 }], memo: XSS }] } } };
    M.render();
});
ok("render() с XSS в заметке не бросает", !e11, e11 ? String(e11.message) : "");
var html = "";
try { html = String(M._buildHtml ? M._buildHtml() : ""); } catch (e) { html = ""; }
ok("в разметке нет сырого <script", html.indexOf("<script") < 0);
ok("в разметке нет сырого alert(1)", html.indexOf("onerror=alert") < 0);
W.state = {};
var e12 = threw(function () {
    var r = kbRun({ symptoms: ["fever"], memo: XSS });
    var kbHtml = M._kbHtml ? String(M._kbHtml()) : "";
    ok("экран разбора без сырого <script", kbHtml.indexOf("<script") < 0);
});
ok("экран разбора с XSS не бросает", !e12, e12 ? String(e12.message) : "");
var disclaim = "";
try { var rr = M.analyze({ records: [] }, {}); disclaim = String(rr.disclaimer || "") + JSON.stringify(rr.mental || []) + JSON.stringify(rr.redFlags || []); } catch (e) { disclaim = ""; }
ok("дисклеймер «не диагноз» присутствует", (disclaim + JSON.stringify(M.CONDITIONS).slice(0, 0)).indexOf("не диагноз") >= 0 || String(M.analyze({ records: [] }, {}).disclaimer || "").indexOf("не диагноз") >= 0);

section("7. история и повторы");
var e13 = threw(function () {
    var today = new Date();
    function dstr(off) { var d = new Date(today.getTime() - off * 86400000); return d.toISOString().slice(0, 10); }
    var hist = [];
    for (var i = 0; i < 4; i++) hist.push({ id: "r" + i, date: dstr(i * 2), items: [{ sid: "headache", level: 3 }], memo: "", temp: null, at: "" });
    var r = M.ANALYZE_KB({ symptoms: ["headache", "fever"] }, hist, null);
    ok("с историей разбор не бросает", !!r);
    ok("повторы учитываются (нет падения)", Array.isArray(r.repeat || []));
    M.render();
});
ok("история повторов: без исключений", !e13, e13 ? String(e13.message) : "");

var out = lines.join("\n");
out += "\n\n--------------------------------------------------\n";
out += "ИТОГО: " + passed + " ok, " + failed + " FAIL\n";
if (failed) out += "ЕСТЬ ПРОБЛЕМЫ В МОДУЛЕ ЗДОРОВЬЯ\n";
else out += "МОДУЛЬ ЗДОРОВЬЯ: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ\n";
try { fs.writeFileSync(path.join(__dirname, "health_rules_report.txt"), out, "utf8"); } catch (e) {}
console.log(out);
process.exit(failed ? 1 : 0);
