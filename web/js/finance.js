/**
 * SYNAPSE // ФИНАНСЫ — модуль трекера денег.
 *
 * Что делает:
 *   - учёт доходов и трат по категориям (сумма, дата, заметка);
 *   - баланс, «осталось до конца месяца», безопасный дневной лимит;
 *   - регулярные платежи (аренда, подписки) с напоминаниями в панели;
 *   - статистика: кольцо по категориям, график по месяцам, сравнение
 *     «этот месяц против прошлого», средний чек, трата в день;
 *   - калькуляторы: хватит ли до зарплаты, копилка цели, кредит/рассрочка,
 *     стоимость привычки, инфляция;
 *   - СОВЕТНИК «как потратить остаток с умом»: разбивка суммы на нужды /
 *     сбережения / свободные расходы + советы с цифрой, причиной и действием.
 *
 * Принципы (как в arena.js):
 *   - IIFE, strict, всё оборонительно: window.state может не быть, а внутри
 *     него может лежать что угодно — модуль от этого не падает;
 *   - любой пользовательский текст проходит через escHtml перед innerHTML;
 *   - все числа — через Number() с проверкой isFinite; NaN/Infinity/строки
 *     не доходят до расчётов;
 *   - никаких внешних ресурсов, весь SVG рисуется вручную;
 *   - данные — только state.modules.finance, ничего не сохраняется на сервер
 *     сверх обычного saveState().
 */
(function () {
    "use strict";

    var VERSION = 1;
    var STORE_KEY = "finance";
    /* Внешних ресурсов модуль не грузит вообще: весь <script>-тег описывает
       index.html. Ниже — единственная ссылка на этот тег в комментарии. */
    var MAX_OPS = 400;          // лимит операций (история обрезается)
    var MAX_OP_AMOUNT = 1e12;   // выше — явно опечатка в сумме
    var MAX_OP_NOTE = 120;
    var MAX_RECUR = 40;
    var MAX_GOAL_NAME = 60;

    /* =================================================================
       0. КАТЕГОРИИ
       ================================================================= */

    var EXPENSE = [
        { id: "food", name: "Еда", kind: "needs" },
        { id: "groceries", name: "Продукты", kind: "needs" },
        { id: "transport", name: "Транспорт", kind: "needs" },
        { id: "housing", name: "Жильё и коммуналка", kind: "needs" },
        { id: "health", name: "Здоровье", kind: "needs" },
        { id: "sport", name: "Спорт", kind: "needs" },
        { id: "study", name: "Учёба", kind: "needs" },
        { id: "clothes", name: "Одежда", kind: "wants" },
        { id: "tech", name: "Техника", kind: "wants" },
        { id: "fun", name: "Развлечения", kind: "wants" },
        { id: "subs", name: "Подписки", kind: "subs" },
        { id: "comm", name: "Связь и интернет", kind: "needs" },
        { id: "gifts", name: "Подарки", kind: "wants" },
        { id: "other", name: "Прочее", kind: "wants" }
    ];

    var INCOME = [
        { id: "salary", name: "Зарплата" },
        { id: "side", name: "Подработка" },
        { id: "gift_in", name: "Подарок" },
        { id: "debt_back", name: "Возврат долга" },
        { id: "other_in", name: "Прочее" }
    ];

    var CAT_OF = {};
    var CAT_ORDER = [];
    (function buildCatMap() {
        var i;
        for (i = 0; i < EXPENSE.length; i++) {
            CAT_OF[EXPENSE[i].id] = EXPENSE[i];
            CAT_ORDER.push(EXPENSE[i].id);
        }
        for (i = 0; i < INCOME.length; i++) {
            CAT_OF[INCOME[i].id] = { id: INCOME[i].id, name: INCOME[i].name, kind: "income" };
        }
    })();

    var NEEDS = { food: 1, groceries: 1, transport: 1, housing: 1, health: 1, sport: 1, study: 1, comm: 1, subs: 1 };

    var CAT_COLOR = {
        food: "#e2be7d", groceries: "#c9a86a", transport: "#9e8a5f",
        housing: "#d96b43", health: "#8fbf9f", sport: "#6fa8a0",
        study: "#a3b8d0", clothes: "#c08a6e", tech: "#8a8fd0",
        fun: "#d08ab0", subs: "#b08ad0", comm: "#7fa0b8",
        gifts: "#d0aa8a", other: "#7c776e", custom: "#a8985f"
    };

    function catMeta(id) {
        if (typeof id === "string" && CAT_OF[id]) return CAT_OF[id];
        return null;
    }

    function catName(id) {
        var m = catMeta(id);
        return m ? m.name : "Прочее";
    }

    function catColor(id) {
        return CAT_COLOR[id] || CAT_COLOR.other;
    }

    /* Пользовательские категории: { id, name } — id только из безопасного
       алфавита, имя уходит в разметку только через esc(). */
    function normCustom(list) {
        var out = [], used = {}, i, o, id, nm;
        if (!Array.isArray(list)) return out;
        for (i = 0; i < list.length && out.length < 20; i++) {
            o = obj(list[i]);
            if (!o) continue;
            id = safeId(o.id);
            if (!id || used[id] || id.charAt(0) !== "c") continue;
            nm = str(o.name, 40).trim();
            if (!nm) continue;
            used[id] = true;
            out.push({ id: id, name: nm });
        }
        return out;
    }

    /* Пользовательская категория, которая ещё не сохранена. */
    var PENDING_CAT = { id: "cpending", name: "Своя категория", kind: "wants", pending: true };

    /* Все траты-категории = встроенные + свои (свои показываются в списке). */
    function expenseCats(custom) {
        var out = [], i;
        for (i = 0; i < EXPENSE.length; i++) out.push(EXPENSE[i]);
        for (i = 0; i < custom.length; i++) {
            out.push({ id: custom[i].id, name: custom[i].name, kind: "wants", own: true });
        }
        out.push(PENDING_CAT);
        return out;
    }

    function catMetaWith(id, custom) {
        var m = catMeta(id);
        if (m) return m;
        for (var i = 0; i < custom.length; i++) {
            if (custom[i].id === id) return { id: id, name: custom[i].name, kind: "wants", own: true };
        }
        return null;
    }

    /* =================================================================
       1. БАЗОВЫЕ УТИЛИТЫ
       ================================================================= */

    function obj(v) { return (v && typeof v === "object" && !Array.isArray(v)) ? v : null; }

    function arr(v) { return Array.isArray(v) ? v : []; }

    function str(v, max) {
        if (typeof v !== "string") return "";
        var s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ");
        var lim = max || 2000;
        return s.length > lim ? s.slice(0, lim) : s;
    }

    /* Число откуда угодно: только Number(), только конечное, в диапазоне. */
    function num(v, fallback) {
        var n;
        if (typeof v === "number") n = v;
        else if (typeof v === "string") n = parseMoneyInput(v.replace(",", "."));
        else n = NaN;
        if (!isFinite(n)) return fallback;
        return n;
    }

    function money(v, fallback) {
        var n = num(v, null);
        if (n === null || n < 0 || n > MAX_OP_AMOUNT) return fallback;
        return Math.round(n * 100) / 100;
    }

    function safeId(v) {
        if (typeof v === "number" && isFinite(v)) return String(Math.round(v));
        if (typeof v !== "string") return "";
        return /^[A-Za-z0-9_\-]{1,40}$/.test(v) ? v : "";
    }

    function esc(s) {
        if (typeof window !== "undefined" && typeof window.escHtml === "function") {
            try { return window.escHtml(s); } catch (e) { /* ниже своя копия */ }
        }
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;")
            .replace(/>/g, "&gt;").replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;").replace(/`/g, "&#96;");
    }

    function click(freq) {
        try { if (typeof window.playSoftClick === "function") window.playSoftClick(freq); } catch (e) {}
    }

    function toast(msg) {
        try {
            if (typeof window.showToast === "function") { window.showToast(msg); return; }
        } catch (e) {}
        try { if (window.console && window.console.log) window.console.log("[finance] " + msg); } catch (e2) {}
    }

    function haptic() {
        try {
            var tg = window.Telegram && window.Telegram.WebApp;
            if (tg && tg.HapticFeedback && typeof tg.HapticFeedback.impactOccurred === "function") {
                tg.HapticFeedback.impactOccurred("light");
            }
        } catch (e) {}
    }

    function byId(id) {
        try {
            return (typeof document !== "undefined" && document && typeof document.getElementById === "function")
                ? document.getElementById(id) : null;
        } catch (e) { return null; }
    }

    /* --- даты без внешних библиотек ---------------------------------- */

    function pad2(n) { return (n < 10 ? "0" : "") + n; }

    function isoOf(d) {
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    function todayIso() { return isoOf(new Date()); }

    /* ISO-дата -> {y,m,d} или null. Строго YYYY-MM-DD, реальная дата. */
    function parseIso(s) {
        if (typeof s !== "string") return null;
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (!m) return null;
        var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
        if (!(y >= 1970 && y <= 2100) || !(mo >= 1 && mo <= 12) || !(d >= 1 && d <= 31)) return null;
        var dt = new Date(y, mo - 1, d, 12, 0, 0, 0);
        if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
        return { y: y, m: mo, d: d, dt: dt, iso: s, key: m[1] + "-" + m[2] };
    }

    function dayDiff(aIso, bIso) {
        var a = parseIso(aIso), b = parseIso(bIso);
        if (!a || !b) return 0;
        return Math.round((a.dt.getTime() - b.dt.getTime()) / 86400000);
    }

    function addDaysIso(iso, n) {
        var p = parseIso(iso);
        if (!p) return todayIso();
        var dt = new Date(p.y, p.m - 1, p.d + n, 12, 0, 0, 0);
        return isoOf(dt);
    }

    function daysInMonth(y, m) { return new Date(y, m, 0).getDate(); }

    function monthName(m) {
        return ["ЯНВ", "ФЕВ", "МАР", "АПР", "МАЙ", "ИЮН", "ИЮЛ", "АВГ", "СЕН", "ОКТ", "НОЯ", "ДЕК"][(m - 1) % 12];
    }

    function pluralRu(n, one, few, many) {
        var a = Math.abs(n) % 100, b = a % 10;
        if (a > 10 && a < 20) return many;
        if (b > 1 && b < 5) return few;
        if (b === 1) return one;
        return many;
    }

    /* --- деньги ------------------------------------------------------ */

    /* Тысячи через пробел, без копеек по умолчанию. */
    function fmt(n, opts) {
        var v = num(n, null);
        if (v === null) return "нет";
        var o = obj(opts) || {};
        var neg = v < 0;
        var a = Math.abs(v);
        var dec = o.dec === true ? 2 : 0;
        var s;
        if (dec) {
            s = a.toFixed(2);
        } else {
            s = String(Math.round(a));
        }
        var parts = s.split(".");
        parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ");
        s = parts.join(",");
        return (neg ? "\u2212" : "") + s;
    }

    function rub(n) { return fmt(n) + " \u20BD"; }

    /* Разбор того, что набрал пользователь: «1 500», «1,5к», «2к», «1.5 lt». */
    function parseMoneyInput(v) {
        if (typeof v === "number") return money(v, null);
        if (typeof v !== "string") return null;
        var s = v.replace(/\s+/g, "").replace(/\u00A0/g, "").replace(",", ".").toLowerCase();
        if (!s) return null;
        var mult = 1;
        if (/к$|k$|тыс$/.test(s)) { mult = 1000; s = s.replace(/к$|k$|тыс$/, ""); }
        else if (/м$|m$|млн$/.test(s)) { mult = 1000000; s = s.replace(/м$|m$|млн$/, ""); }
        if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return null;
        var n = Number(s);
        if (!isFinite(n)) return null;
        return money(n * mult, null);
    }

    /* =================================================================
       2. СОСТОЯНИЕ: нормализация и оборонительный доступ
       ================================================================= */

    function newId() {
        return "o" + Date.now().toString(36) + Math.floor(Math.random() * 1679616).toString(36);
    }

    function normOp(raw) {
        var o = obj(raw);
        if (!o) return null;
        var kind = (o.kind === "income") ? "income" : "expense";
        var amount = money(o.amount, null);
        if (amount === null || amount <= 0) return null;
        var cat = typeof o.cat === "string" ? o.cat : "";
        if (!catMeta(cat) && !(cat.charAt(0) === "c" && /^[A-Za-z0-9_\-]{2,40}$/.test(cat))) cat = "";
        var iso = parseIso(o.date);
        var date = iso ? iso.iso : todayIso();
        var id = safeId(o.id);
        if (!id) id = newId();
        var out = {
            id: id,
            kind: kind,
            amount: amount,
            cat: cat,
            date: date,
            note: str(o.note, MAX_OP_NOTE).trim(),
            at: Math.max(0, Math.round(num(o.at, 0)))
        };
        if (kind === "income") out.cat = catMeta(out.cat) ? out.cat : "other_in";
        else out.cat = out.cat || "other";
        return out;
    }

    function normRecur(raw) {
        var o = obj(raw);
        if (!o) return null;
        var name = str(o.name, 40).trim();
        if (!name) name = "Платёж";
        var amount = money(o.amount, null);
        if (amount === null || amount <= 0) return null;
        var dom = Math.round(num(o.day, 1));
        if (!isFinite(dom)) dom = 1;
        dom = Math.max(1, Math.min(31, dom));
        var id = safeId(o.id) || ("r" + newId());
        return {
            id: id,
            name: name,
            amount: amount,
            day: dom,
            mandatory: o.mandatory !== false,
            lastMonth: typeof o.lastMonth === "string" && /^\d{4}-\d{2}$/.test(o.lastMonth) ? o.lastMonth : ""
        };
    }

    function normGoal(raw) {
        var o = obj(raw);
        if (!o) return { name: "Цель", target: 0 };
        return {
            name: str(o.name, MAX_GOAL_NAME).trim() || "Цель",
            target: money(o.target, 0) || 0
        };
    }

    function blankState() {
        return {
            v: VERSION,
            balance: null,          // null = «не задан» (траты не списываются)
            salaryDay: null,        // день зарплаты 1..31 (null = не задан)
            monthIncome: null,      // 0..31 — «получаешь такую-то сумму такого-то числа»
            ops: [],
            recur: [],
            goal: { name: "Цель", target: 0 },
            custom: [],
            name: "Прочее"
        };
    }

    function normalizeState(v) {
        var s = blankState();
        var o = obj(v);
        if (!o) return s;

        s.balance = (o.balance === null || o.balance === undefined) ? null : (num(o.balance, 0));

        var sd = Math.round(num(o.salaryDay, null));
        s.salaryDay = (sd !== null && sd >= 1 && sd <= 31) ? sd : null;

        var mi = Math.round(num(o.monthIncome, null));
        s.monthIncome = (mi !== null && mi > 0) ? mi : null;

        var nm = str(o.name, 30).trim();
        if (nm) s.name = nm;

        s.custom = normCustom(o.custom);

        var ops = arr(o.ops), i, op;
        for (i = 0; i < ops.length; i++) {
            op = normOp(ops[i]);
            if (op) s.ops.push(op);
        }
        /* История ограничена: сначала свежие, потом по дате. */
        s.ops.sort(function (a, b) {
            if (a.date !== b.date) return a.date < b.date ? 1 : -1;
            return (b.at || 0) - (a.at || 0);
        });
        if (s.ops.length > MAX_OPS) s.ops = s.ops.slice(0, MAX_OPS);

        var rec = arr(o.recur);
        for (i = 0; i < rec.length && s.recur.length < MAX_RECUR; i++) {
            var r = normRecur(rec[i]);
            if (r) s.recur.push(r);
        }

        s.goal = normGoal(o.goal);
        return s;
    }

    function st() {
        try {
            var w = window;
            var s = w && w.state;
            if (!obj(s)) return null;
            return s;
        } catch (e) { return null; }
    }

    /* Модуль хранит нормализованное зеркало; при изменениях state снаружи
       (загрузка с сервера после старта) сверяемся по ссылке. */
    var cached = null;
    var cachedFrom = null;

    function data() {
        var s = st();
        if (!s) {
            if (!cached) { cached = normalizeState(null); cachedFrom = null; }
            return cached;
        }
        var m = obj(s.modules);
        if (!m) {
            try { m = {}; s.modules = m; } catch (e) { return cached || (cached = normalizeState(null)); }
        }
        var raw = m[STORE_KEY];
        if (raw === cachedFrom && cached) return cached;
        var norm = normalizeState(raw);
        cachedFrom = raw;
        cached = norm;
        return norm;
    }

    /* Пишем: держим в state только канонику, чтобы прочие модули и сервер
       видели ровно то же, что и мы. История обрезается до MAX_OPS. */
    function commit() {
        var s = st();
        if (!s || !cached) return;
        try {
            var m = obj(s.modules);
            if (!m) { m = {}; s.modules = m; }
            cachedFrom = cached;
            m[STORE_KEY] = cached;
            if (typeof s.modules !== "undefined") {
                /* ок */
            }
        } catch (e) { return; }
        try { if (typeof window.saveState === "function") window.saveState(); } catch (e2) {}
    }

    function addOp(kind, amount, cat, dateIso, note) {
        var d = data();
        var a = (typeof amount === "string") ? parseMoneyInput(amount) : money(amount, null);
        if (a === null || a <= 0) return { ok: false, why: "Сумма должна быть больше нуля." };
        var iso = parseIso(dateIso);
        if (!iso) return { ok: false, why: "Дата нужна в формате ГГГГ-ММ-ДД, и она должна существовать." };
        if (dayDiff(todayIso(), iso.iso) < -1) return { ok: false, why: "Будущее не записываю: дата только по факту." };
        var date = iso.iso;
        var kindN = (kind === "income") ? "income" : "expense";
        var catN = typeof cat === "string" ? cat : "";
        var meta = catMetaWith(catN, d.custom);
        if (!meta) return { ok: false, why: "Выбери категорию, которая уже была в записях." };
        if (kindN === "expense" && meta.kind === "income") return { ok: false, why: "Это доходная категория. Для траты выбери другую." };
        if (kindN === "income" && meta.kind !== "income") return { ok: false, why: "Это тратная категория. Для дохода выбери другую." };
        if (meta.pending) return { ok: false, why: "Свою категорию сначала создай: впиши название и нажми «Добавить»." };
        var op = normOp({ id: newId(), kind: kindN, amount: a, cat: catN, date: date, note: note, at: Date.now() });
        if (!op) return { ok: false, why: "Сумма должна быть больше нуля." };
        d.ops.unshift(op);
        if (d.ops.length > MAX_OPS) d.ops = d.ops.slice(0, MAX_OPS);
        commit();
        return { ok: true, op: op };
    }

    function removeOp(id) {
        var d = data();
        var sid = safeId(id), i;
        for (i = 0; i < d.ops.length; i++) {
            if (d.ops[i].id === sid) {
                d.ops.splice(i, 1);
                commit();
                return true;
            }
        }
        return false;
    }

    /* =================================================================
       3. АГРЕГАТЫ
       ================================================================= */

    function expensesOf(ops) {
        var out = [], i;
        for (i = 0; i < ops.length; i++) if (ops[i].kind === "expense") out.push(ops[i]);
        return out;
    }

    function sumOf(ops) {
        var t = 0, i;
        for (i = 0; i < ops.length; i++) t += ops[i].amount;
        return Math.round(t * 100) / 100;
    }

    /* Операции за последние n дней от «сегодня». */
    function lastNDays(ops, n) {
        var out = [], today = todayIso(), i;
        for (i = 0; i < ops.length; i++) {
            var diff = dayDiff(today, ops[i].date);
            if (diff >= 0 && diff < n) out.push(ops[i]);
        }
        return out;
    }

    function byCat(ops) {
        var map = {}, order = [], i, o, c;
        for (i = 0; i < ops.length; i++) {
            o = ops[i];
            if (o.kind !== "expense") continue;
            c = o.cat || "other";
            if (!map[c]) { map[c] = { id: c, sum: 0, n: 0 }; order.push(c); }
            map[c].sum += o.amount;
            map[c].n++;
        }
        var list = [];
        for (i = 0; i < order.length; i++) {
            var it = map[order[i]];
            it.sum = Math.round(it.sum * 100) / 100;
            list.push(it);
        }
        list.sort(function (a, b) { return b.sum - a.sum; });
        return list;
    }

    function monthOps(ops, key) {
        var out = [], i;
        for (i = 0; i < ops.length; i++) if (ops[i].date.slice(0, 7) === key) out.push(ops[i]);
        return out;
    }

    function currentKey() {
        var t = todayIso();
        return t.slice(0, 7);
    }

    function prevKey(key) {
        var y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7));
        if (!isFinite(y) || !isFinite(m)) return currentKey();
        m -= 1;
        if (m < 1) { m = 12; y -= 1; }
        return y + "-" + pad2(m);
    }

    function lastKeys(n) {
        var keys = [], key = currentKey(), i;
        for (i = 0; i < n; i++) { keys.unshift(key); key = prevKey(key); }
        return keys;
    }

    /* Личный «обычный» расход по категории в месяц = медиана по полным
       месяцам, где были траты этой категории (минимум один месяц). */
    function baselineByCat(d) {
        var months = {}, i, j, o;
        var keys = lastKeys(6);
        for (i = 0; i < keys.length; i++) months[keys[i]] = {};
        for (i = 0; i < d.ops.length; i++) {
            o = d.ops[i];
            if (o.kind !== "expense") continue;
            var k = o.date.slice(0, 7);
            if (!months[k]) continue;
            months[k][o.cat] = (months[k][o.cat] || 0) + o.amount;
        }
        var res = {};
        for (i = 0; i < CAT_ORDER.length; i++) {
            var cid = CAT_ORDER[i], vals = [], seenMonths = 0;
            for (j = 0; j < keys.length; j++) {
                var v = months[keys[j]][cid];
                if (v === undefined) continue;
                seenMonths++;
                vals.push(v);
            }
            if (seenMonths >= 1) {
                vals.sort(function (a, b) { return a - b; });
                var mid = Math.floor(vals.length / 2);
                var med = vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
                res[cid] = { usual: med, months: seenMonths };
            }
        }
        return res;
    }

    /* =================================================================
       4. РАСЧЁТЫ ФИНАНСОВОЙ КАРТИНЫ
       ================================================================= */

    function todayParts() {
        var d = new Date();
        return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
    }

    function daysLeftInMonth(p) {
        var total = daysInMonth(p.y, p.m);
        /* Включая сегодняшний день: деньги расходуются и сегодня. */
        return Math.max(1, total - p.d + 1);
    }

    function daysToSalary(p, salaryDay) {
        if (!salaryDay) return null;
        var dim = daysInMonth(p.y, p.m);
        var sd = Math.min(salaryDay, dim);
        if (p.d === sd) return 0;
        if (p.d < sd) return sd - p.d;
        var nd = new Date(p.y, p.m, 1, 12, 0, 0, 0); // следующий месяц
        var ndim = daysInMonth(nd.getFullYear(), nd.getMonth() + 1);
        var nsd = Math.min(salaryDay, ndim);
        var daysInCur = dim - p.d;
        return daysInCur + nsd;
    }

    /* Неоплаченные обязательные платежи до конца месяца; помечаем оплатой
       при нажатии «оплатить» (lastMonth). */
    function recurForMonth(d, key, paidOverride) {
        var out = [], i, r;
        for (i = 0; i < d.recur.length; i++) {
            r = d.recur[i];
            var paid = (r.lastMonth === key);
            out.push({ id: r.id, name: r.name, amount: r.amount, day: r.day, mandatory: r.mandatory, paid: paid });
        }
        var ov = obj(paidOverride);
        if (ov) {
            for (i = 0; i < out.length; i++) if (ov[out[i].id]) out[i].paid = true;
        }
        return out;
    }

    /* Сколько денег «есть»: явный баланс, иначе — прогноз.
       Прогноз = средний доход прошлых месяцев − (траты этого месяца + оплаченные
       регулярные платежи этого месяца). Это честнее, чем угадывать баланс:
       деньги, уже ушедшие с начала месяца, из прогноза вычтены. */
    function paidRecurSum(d, key) {
        var total = 0, i;
        for (i = 0; i < d.recur.length; i++) {
            if (d.recur[i].lastMonth === key && d.recur[i].mandatory) total += d.recur[i].amount;
        }
        return Math.round(total * 100) / 100;
    }

    function baseBalance(d) {
        if (d.balance !== null) return { value: d.balance, source: "explicit" };
        var inc = monthlyIncome(d);
        if (!(inc > 0)) return { value: null, source: "none" };
        var key = currentKey();
        var curOps = monthOps(d.ops, key);
        var spent = sumOf(expensesOf(curOps)) + paidRecurSum(d, key);
        return { value: Math.max(0, Math.round((inc - spent) * 100) / 100), source: "forecast" };
    }

    function monthlyIncome(d) {
        var keys = lastKeys(3), i, total = 0, used = 0;
        for (i = 0; i < keys.length; i++) {
            var ops = monthOps(d.ops, keys[i]), inc = 0, k;
            for (k = 0; k < ops.length; k++) if (ops[k].kind === "income") inc += ops[k].amount;
            if (inc > 0) { total += inc; used++; }
        }
        return used ? Math.round(total / used) : 0;
    }

    function overview(d) {
        var p = todayParts();
        var key = currentKey();
        var pk = prevKey(key);
        var cur = monthOps(d.ops, key);
        var prev = monthOps(d.ops, pk);
        var curExp = expensesOf(cur), prevExp = expensesOf(prev);
        var spent = sumOf(curExp), spentPrev = sumOf(prevExp);
        var base = baseBalance(d);

        var left = daysLeftInMonth(p);
        var mandatoryLeft = 0, i, rl = recurForMonth(d, key);
        for (i = 0; i < rl.length; i++) {
            if (!rl[i].paid && rl[i].mandatory) mandatoryLeft += rl[i].amount;
        }
        mandatoryLeft = Math.round(mandatoryLeft * 100) / 100;

        var startAmount = base.value;
        var rest = startAmount === null ? null : Math.round((startAmount - mandatoryLeft) * 100) / 100;
        var perDay = rest === null ? null : Math.max(0, Math.round((rest / left) * 100) / 100);

        var daysObserved = Math.min(p.d, daysInMonth(p.y, p.m));
        var avgDay = daysObserved > 0 ? Math.round((spent / daysObserved) * 100) / 100 : 0;
        var avgCheck = curExp.length ? Math.round((spent / curExp.length) * 100) / 100 : 0;

        /* Дневной темп для советника: по текущему месяцу, а если трат ещё нет —
           по последним 30 дням (чтобы «сегодня 1-е» не обнуляло прогноз). */
        var pace = avgDay;
        var trendDays = null;
        if (!(pace > 0)) {
            var last30 = lastNDays(d.ops, 30);
            var sum30 = sumOf(expensesOf(last30));
            if (sum30 > 0) { pace = Math.round((sum30 / 30) * 100) / 100; trendDays = 30; }
        }

        var cats = byCat(curExp);
        var incomeThis = 0, j;
        for (j = 0; j < cur.length; j++) if (cur[j].kind === "income") incomeThis += cur[j].amount;
        incomeThis = Math.round(incomeThis * 100) / 100;

        var basePlan = planBase(d, { balance: startAmount, avgDay: pace, daysLeft: left, mandatoryLeft: mandatoryLeft });
        var plan = distribution(basePlan.amount, mandatoryLeft, pace, left, left);
        plan.source = basePlan.source;
        plan.basis = basePlan.source === "balance" ? startAmount : (basePlan.source === "runway" ? basePlan.amount : 0);
        plan.basisPerDay = pace;
        plan.basisLeftDays = left;

        return {
            key: key,
            prevKey: pk,
            balance: startAmount,
            balanceSource: base.source,
            spent: spent,
            spentPrev: spentPrev,
            incomeThis: incomeThis,
            incomeMonth: monthlyIncome(d),
            daysLeft: left,
            daysObserved: daysObserved,
            mandatoryLeft: mandatoryLeft,
            rest: rest,
            perDay: perDay,
            avgDay: avgDay,
            pace: pace,
            trendDays: trendDays,
            avgCheck: avgCheck,
            opsThis: cur.length,
            opsAll: d.ops.length,
            cats: cats,
            top: cats.length ? cats[0] : null,
            split: { need: plan.need, save: plan.save, free: plan.free },
            plan: plan,
            salaryIn: daysToSalary(p, d.salaryDay)
        };
    }

    /* =================================================================
       5. РАЗБИВКА «КАК ПОТРАТИТЬ ОСТАТОК»
       ================================================================= */

    /* На какую сумму считаем разбивку:
         явный баланс — берём его (это то, что реально на руках);
         без баланса — на сколько денег хватит при текущем темпе трат до
         конца месяца с учётом обязательных платежей.
       Иначе при указанном балансе одна и та же сумма считалась бы дважды. */
    function planBase(d, ov) {
        if (ov.balance !== null) return { amount: ov.balance, source: "balance" };
        var dailySpend = ov.avgDay;
        var total = Math.round((ov.mandatoryLeft + Math.round((dailySpend * ov.daysLeft) * 100) / 100) * 100) / 100;
        if (!(total > 0)) total = 0;
        return { amount: total, source: "runway", dailySpend: dailySpend };
    }

    /* Остаток делится так:
         НУЖДЫ   — на жизнь до конца месяца по личному дневному темпу
                   (не меньше суммы обязательных платежей);
         СБЕРЕЖЕНИЯ — от 10 до 25% того, что осталось сверх нужд, но только
                   если после нужд остаётся хотя бы 1000 ₽;
         СВОБОДНЫЕ — всё остальное.
       Если нужды съедают всё — честно говорим, что денег «впритык».
       Если истории нет совсем — классика 50/30/20. */
    function distribution(total, mandatoryLeft, dailySpend, daysLeft, dayOverride) {
        var out = {
            total: 0, need: 0, save: 0, free: 0, savePct: 0,
            needReason: "", saveReason: "", freeReason: "", tone: "ok",
            days: 0, dailySpend: 0
        };
        var amt = num(total, null);
        if (amt === null || amt <= 0) {
            out.tone = "none";
            return out;
        }
        var days = Math.round(num(dayOverride, daysLeft));
        if (!isFinite(days) || days < 1) days = 1;
        if (days > 366) days = 366;
        var perDay = Math.max(0, num(dailySpend, 0) || 0);
        var mandatory = Math.max(0, Math.round(num(mandatoryLeft, 0) * 100) / 100);

        out.total = Math.round(amt * 100) / 100;
        out.days = days;
        out.dailySpend = Math.round(perDay * 100) / 100;

        var needsEstimate = Math.round(perDay * days * 100) / 100;
        var need = Math.max(needsEstimate, mandatory);

        if (need <= 0) {
            /* нет истории — классическая разбивка 50/30/20 */
            out.need = Math.round(out.total * 0.5 * 100) / 100;
            out.save = Math.round(out.total * 0.2 * 100) / 100;
            out.free = Math.round((out.total - out.need - out.save) * 100) / 100;
            out.savePct = 20;
            out.needReason = "Истории трат пока нет, беру классику 50/30/20: половина суммы на нужды.";
            out.saveReason = "20% уходят в сбережения, так велит классика.";
            out.freeReason = "30% остаются свободными деньгами.";
            return out;
        }

        out.need = Math.min(out.total, need);
        var after = Math.round((out.total - out.need) * 100) / 100;

        out.needReason = perDay > 0
            ? "Твои обязательные траты в среднем " + rub(perDay) + " в день; на " + days + " " +
              pluralRu(days, "день", "дня", "дней") + " это " + rub(needsEstimate) +
              (mandatory > needsEstimate ? ", а обязательных платежей " + rub(mandatory) : "") + "."
            : "Обязательные платежи до конца срока: " + rub(mandatory) + ".";

        if (after <= 0) {
            out.save = 0;
            out.free = 0;
            out.tone = "tight";
            out.saveReason = "Сбережений нет места: обязательные расходы за " + days + " " +
                pluralRu(days, "день", "дня", "дней") + " (" + rub(need) + ") не меньше суммы " + rub(out.total) + ".";
            out.freeReason = "Свободных денег нет, задача сейчас не «на что потратить», а «дожить без долгов».";
            return out;
        }

        /* Чем больше остаётся после нужд — тем выше доля сбережений (10..25%). */
        var pct = 0.10 + Math.min(0.15, (after / out.total) * 0.25);
        if (!isFinite(pct)) pct = 0.10;
        pct = Math.max(0.10, Math.min(0.25, pct));
        var tiny = after < 1000;
        var save = tiny ? 0 : Math.round(after * pct * 100) / 100;
        out.save = save;
        out.free = Math.round((after - save) * 100) / 100;
        out.savePct = Math.round(pct * 100);
        out.tone = out.free <= 0 ? "tight" : (out.free < 1000 ? "warn" : "ok");

        out.saveReason = tiny
            ? "Сбережения пока не трогаем: после нужд остаётся " + rub(after) + ", слишком мало, чтобы дробить."
            : "Это " + out.savePct + "% от того, что осталось сверх нужд: это начало подушки безопасности.";
        out.freeReason = "Свободные деньги: можно потратить на желания или доложить к цели.";
        return out;
    }

    /* =================================================================
       6. СОВЕТНИК
       ================================================================= */

    function advice(kind) {
        var d = data();
        var out = { items: [], plan: null, ov: null, empty: false, ops: d.ops.length, kind: kind || "expense" };
        try {
            var ov = overview(d);
            out.ov = ov;
            if (d.ops.length < 5) {
                out.empty = true;
                out.plan = null;
                out.items = [{
                    icon: "·",
                    level: "info",
                    title: "Пока мало данных",
                    fig: "Операций: " + d.ops.length + " из 5",
                    why: "Советник опирается на твои реальные траты: категории, средний чек и дневной лимит. Сейчас ему не на что смотреть, поэтому любые «советы» были бы фантазией.",
                    act: "Запиши хотя бы 5 операций, даже мелких: подстроюсь и начну давать точные цифры."
                }];
                /* Опасность видна и без истории: денег меньше, чем обязательных
                   платежей до конца месяца. Молчать об этом нельзя. */
                if (ov.balance !== null && ov.mandatoryLeft > ov.balance) {
                    out.empty = false;
                    out.items.unshift({
                        icon: "!",
                        level: "danger",
                        title: "Денег меньше, чем обязательных платежей",
                        fig: rub(ov.mandatoryLeft - ov.balance) + " не хватает",
                        why: "На руках " + rub(ov.balance) + ", а до конца месяца обязательных платежей " + rub(ov.mandatoryLeft) + ".",
                        act: "Оплати обязательные первыми, остальное ставь на паузу, а на развлечения и подписки ноль."
                    });
                }
                return out;
            }
            var items = [];

            /* --- 0a. денег меньше обязательных: это опасность, её первым --- */
            if (ov.balance !== null && ov.mandatoryLeft > ov.balance) {
                items.push({
                    icon: "!",
                    level: "danger",
                    title: "Денег меньше, чем обязательных платежей",
                    fig: rub(ov.mandatoryLeft - ov.balance) + " не хватает",
                    why: "На руках " + rub(ov.balance) + ", а до конца месяца обязательных платежей " + rub(ov.mandatoryLeft) + ".",
                    act: "Оплати обязательные первыми, развлечения и подписки поставь на паузу."
                });
            }

            /* --- 0. баланс не задан -------------------------------- */
            if (ov.balance === null) {
                items.push({
                    icon: "?",
                    level: "warn",
                    title: "Не знаю, сколько у тебя есть",
                    fig: "Баланс не указан",
                    why: "Без стартового баланса остаток считается прогнозом от доходов, и это неточно.",
                    act: "Открой «ОПЕРАЦИИ» и укажи баланс: советник сразу увидит реальные цифры."
                });
            }

            /* --- 1. план разбивки (главное) ------------------------ */
            var plan = ov.plan;
            out.plan = plan;
            if (plan && plan.tone !== "none") {
                var planSrc = plan.source === "balance" ? "от твоего баланса " + rub(plan.basis)
                    : (plan.source === "runway" ? "сколько нужно, чтобы дожить до конца месяца: " + rub(plan.dailySpend) +
                        " в день \u00D7 " + plan.days + " " + pluralRu(plan.days, "день", "дня", "дней") : "");
                items.push({
                    icon: "\u25A0",
                    level: plan.tone === "tight" ? "danger" : "ok",
                    title: (plan.source === "asked" ? "Разбивка " + rub(plan.total) : "Как потратить остаток: " + rub(plan.total)),
                    fig: (planSrc ? "Это " + planSrc + ". " : "") + "нужды " + fmt(plan.need) + " \u00B7 сбережения " + fmt(plan.save) + " \u00B7 свобода " + fmt(plan.free),
                    why: plan.needReason + " " + plan.saveReason,
                    act: "Начни с нужд: " + rub(plan.need) + "; из оставшегося отложи " + rub(plan.save) + " и живи на " + rub(plan.free) + "."
                });
            }

            /* --- 2. безопасный дневной лимит ---------------------- */
            if (ov.perDay !== null) {
                var actual = ov.pace || 0;
                var over = actual > ov.perDay * 1.15 && actual > 0;
                var limitPer = Math.max(1, ov.perDay);
                items.push({
                    icon: over ? "!" : "\u2192",
                    level: over ? "warn" : "ok",
                    title: "Безопасно тратить в день: " + rub(ov.perDay),
                    fig: "сейчас уходит ~" + rub(actual) + " в день",
                    why: over
                        ? "На " + ov.daysLeft + " " + pluralRu(ov.daysLeft, "день", "дня", "дней") + " до конца месяца остаётся " +
                          rub(ov.rest) + ". По текущему темпу " + rub(actual) + " в день не хватит примерно " +
                          rub(Math.round((actual - ov.perDay) * ov.daysLeft)) + "."
                        : "Формула: (есть " + rub(ov.balance) + " \u2212 обязательные платежи " + rub(ov.mandatoryLeft) + ") \u00F7 " +
                          ov.daysLeft + " " + pluralRu(ov.daysLeft, "день", "дня", "дней") + " = " + rub(ov.perDay) +
                          ". Текущий темп " + rub(actual) + " в день, это в рамках лимита.",
                    act: over
                        ? "Сегодня держись ниже " + rub(ov.perDay) + " вместо обычных " + rub(actual) +
                          ", так вернёшь разницу за " + Math.max(1, Math.ceil((actual - ov.perDay) * 7 / limitPer)) + " " +
                          pluralRu(Math.max(1, Math.ceil((actual - ov.perDay) * 7 / limitPer)), "день", "дня", "дней") + "."
                        : "Записывай каждую трату: пока не упёрся в " + rub(ov.perDay) + " в день, всё в порядке."
                });
            }

            /* --- 3. категория, которая переросла обычную долю ------ */
            var base = baselineByCat(d);
            var curKey = ov.key;
            var curExp = expensesOf(monthOps(d.ops, curKey));
            var cats = byCat(curExp);
            var spent = sumOf(curExp);
            var fastest = null, fastestGrowth = 0;
            var i, c, usual, m;
            for (i = 0; i < cats.length; i++) {
                c = cats[i];
                m = base[c.id];
                if (!m || m.usual <= 0) continue;
                var growth = c.sum / m.usual;
                if (growth > fastestGrowth) { fastestGrowth = growth; fastest = c; }
            }
            if (fastest && fastestGrowth >= 1.3) {
                var fName = catName(fastest.id);
                items.push({
                    icon: "\u25B2",
                    level: fastestGrowth >= 2 ? "warn" : "info",
                    title: fName + " выросла в " + fastestGrowth.toFixed(1).replace(".", ",") + " раза",
                    fig: rub(fastest.sum) + " против обычных " + rub(base[fastest.id].usual),
                    why: "Обычно ты тратишь на «" + fName + "» около " + rub(base[fastest.id].usual) + " в месяц (по " +
                         base[fastest.id].months + " " + pluralRu(base[fastest.id].months, "месяцу", "месяцам", "месяцам") + " истории), а в этом уже " +
                         rub(fastest.sum) + ". Разница: " + rub(fastest.sum - base[fastest.id].usual) + ".",
                    act: "Перед следующей покупкой в «" + fName + "» сделай паузу 24 часа: сэкономленное можно сразу кинуть в цель."
                });
            }
            if (spent > 0) {
                var largest = cats[0];
                items.push({
                    icon: "#",
                    level: "info",
                    title: "Главная тратa: " + catName(largest.id),
                    fig: rub(largest.sum) + " (" + Math.round(largest.sum / spent * 100) + "% всех трат)",
                    why: "Из " + rub(spent) + " за месяц больше всего ушло на «" + catName(largest.id) + "»: " + largest.n +
                         " " + pluralRu(largest.n, "операция", "операции", "операций") + ".",
                    act: "Снизь именно её на 10%, это " + rub(Math.round(largest.sum * 10) / 100) + " в месяц, " + rub(Math.round(largest.sum * 120) / 100) + " в год."
                });
            }

            /* --- 4. скрытые деньги: траты чаще 3 раз в неделю ------- */
            var last30 = lastNDays(d.ops, 30);
            var exp30 = expensesOf(last30);
            var freq = {};
            var order = [];
            for (i = 0; i < exp30.length; i++) {
                var cc = exp30[i].cat || "other";
                if (!freq[cc]) { freq[cc] = { id: cc, n: 0, sum: 0 }; order.push(cc); }
                freq[cc].n++;
                freq[cc].sum += exp30[i].amount;
            }
            var howManyWeeks = Math.max(1, Math.min(4.3, ov.daysObserved / 7));
            var hidden = null, hiddenPerWeek = 0;
            for (i = 0; i < order.length; i++) {
                var f = freq[order[i]];
                var perWeek = f.n / howManyWeeks;
                if (perWeek > 3 && perWeek * f.sum / Math.max(1, f.n) > 0) {
                    if (perWeek > hiddenPerWeek) { hiddenPerWeek = perWeek; hidden = f; }
                }
            }
            if (hidden) {
                var avgOne = hidden.sum / Math.max(1, hidden.n);
                items.push({
                    icon: "\u25CB",
                    level: "warn",
                    title: "Скрытые деньги: " + catName(hidden.id),
                    fig: hidden.n + " " + pluralRu(hidden.n, "трата", "траты", "трат") + " \u2248 " + rub(Math.round(hidden.sum * 100) / 100),
                    why: "Это чаще 3 раз в неделю: такие мелкие, но частые траты не ощущаются, а в месяц складываются в " + rub(hidden.sum) +
                         " (в среднем " + rub(Math.round(avgOne * 100) / 100) + " за раз).",
                    act: "Сократи частоту на треть: " + Math.max(1, Math.round(hidden.n / 3)) + " " + pluralRu(Math.max(1, Math.round(hidden.n / 3)), "трата", "траты", "трат") +
                         " в месяц сэкономят " + rub(Math.round(avgOne * Math.max(1, Math.round(hidden.n / 3)) * 100) / 100) + "."
                });
            }

            /* --- 5. рост трат от месяца к месяцу ------------------- */
            if (ov.spentPrev > 0) {
                var delta = ov.spent - ov.spentPrev;
                var pctDelta = Math.round(delta / ov.spentPrev * 100);
                if (Math.abs(pctDelta) >= 10) {
                    items.push({
                        icon: pctDelta > 0 ? "\u2191" : "\u2193",
                        level: pctDelta > 0 ? "warn" : "ok",
                        title: "Траты " + (pctDelta > 0 ? "выросли" : "снизились") + " на " + Math.abs(pctDelta) + "%",
                        fig: rub(ov.spent) + " против " + rub(ov.spentPrev) + " в прошлом месяце",
                        why: "Сравнение по " + monthName(todayParts().m) + " с прошлым месяцем на ту же дату. Разница: " +
                             rub(Math.abs(delta)) + ".",
                        act: pctDelta > 0
                            ? "Верни хотя бы половину разницы: " + rub(Math.round(delta / 2)) + " останется в кармане до конца месяца."
                            : "Отлично: зафиксируй текущий уровень и переведи сэкономленное в сбережения."
                    });
                }
            }

            /* --- 6. цель и копилка: 10% дохода --------------------- */
            var inc = monthlyIncome(d);
            var goalTarget = (d.goal && d.goal.target > 0) ? d.goal.target : 0;
            if (inc > 0) {
                var ten = inc * 0.10;
                var monthsNeeded = goalTarget > 0 ? Math.ceil(goalTarget / Math.max(1, ten)) : 6;
                items.push({
                    icon: "\u25C6",
                    level: "ok",
                    title: "Откладывай 10% дохода: " + rub(ten) + " в месяц",
                    fig: goalTarget > 0
                        ? "цель «" + d.goal.name + "» на " + rub(goalTarget) + ", это примерно " + monthsNeeded + " " + pluralRu(monthsNeeded, "месяц", "месяца", "месяцев")
                        : "через 6 месяцев это " + rub(ten * 6),
                    why: "Средний доход за последние месяцы: " + rub(inc) + ". 10% от него это " + rub(ten) +
                         ", и без боли: эта сумма не меняет качество жизни." + (goalTarget > 0 ? " Цель «" + d.goal.name + "» на " + rub(goalTarget) + "." : ""),
                    act: goalTarget > 0
                        ? "В день дохода сразу переведи " + rub(ten) + " на цель, и через " + monthsNeeded + " " + pluralRu(monthsNeeded, "месяц", "месяца", "месяцев") + " она наберётся."
                        : "Поставь цель во вкладке «РАСЧЁТЫ»: посчитаю, за сколько месяцев её соберёшь."
                });
            } else if (goalTarget > 0) {
                items.push({
                    icon: "\u25C6",
                    level: "info",
                    title: "Цель «" + d.goal.name + "» на " + rub(goalTarget),
                    fig: "доход пока не записан",
                    why: "В истории нет доходов, поэтому неизвестно, какой процент откладывать.",
                    act: "Запиши зарплату как «доход»: посчитаю срок до цели по твоим цифрам."
                });
            }

            /* --- 7. регулярные платежи ---------------------------- */
            var upcoming = [], j, rr = recurForMonth(d, curKey);
            for (j = 0; j < rr.length; j++) if (!rr[j].paid) upcoming.push(rr[j]);
            if (upcoming.length) {
                var nextPay = upcoming[0];
                for (j = 1; j < upcoming.length; j++) if (upcoming[j].day < nextPay.day) nextPay = upcoming[j];
                var sumUp = 0;
                for (j = 0; j < upcoming.length; j++) sumUp += upcoming[j].amount;
                items.push({
                    icon: "\u25A1",
                    level: ov.rest !== null && sumUp > ov.rest ? "warn" : "info",
                    title: "Регулярно списывается " + rub(sumUp) + " до конца месяца",
                    fig: upcoming.length + " " + pluralRu(upcoming.length, "платёж", "платежа", "платежей") + ", ближайший " + nextPay.day + "-го",
                    why: "Это «" + nextPay.name + "» (" + rub(nextPay.amount) + ") и ещё " + Math.max(0, upcoming.length - 1) +
                         ". Эти деньги уже заняты, свободными их не считаю.",
                    act: "Держи под них резерв; после оплаты нажми «ОПЛАЧЕНО», и лимит на день пересчитается."
                });
            }

            /* --- 8. средний чек и мелкие траты -------------------- */
            if (ov.avgCheck > 0 && curExp.length >= 5) {
                items.push({
                    icon: "\u00B7",
                    level: "info",
                    title: "Средний чек: " + rub(ov.avgCheck),
                    fig: rub(ov.avgCheck) + " за операцию \u00B7 " + rub(ov.avgDay) + " в день",
                    why: "За " + ov.daysObserved + " " + pluralRu(ov.daysObserved, "день", "дня", "дней") + " месяца потрачено " + rub(ov.spent) +
                         " на " + curExp.length + " " + pluralRu(curExp.length, "покупку", "покупки", "покупок") + ".",
                    act: "Каждая покупка дешевле среднего на 20% (+" + rub(Math.round(ov.avgCheck * 0.2)) + " экономии): уже ощутимый результат."
                });
            }

            /* --- 9. если денег на обязательные не хватает --------- */
            if (ov.rest !== null && ov.rest < 0) {
                items.push({
                    icon: "!",
                    level: "danger",
                    title: "Обязательных платежей больше, чем денег",
                    fig: rub(Math.abs(ov.rest)) + " не хватает",
                    why: "Есть " + rub(ov.balance) + ", а обязательных платежей до конца месяца " + rub(ov.mandatoryLeft) +
                         ". Без реакции начнётся долг.",
                    act: "Перенеси необязательные платежи на следующий доход, а платёж «" +
                         (upcoming.length ? nextPay.name : "по графику") + "» оплачивай в срок."
                });
            }

            items.sort(function (a, b) {
                var rank = { danger: 0, warn: 1, ok: 2, info: 3 };
                return (rank[a.level] || 3) - (rank[b.level] || 3);
            });
            out.items = items.slice(0, 6);
            /* Сумму спрашиваем только когда её явно передали (advise(amount)):
               поле формы не должно «подсовывать» старую цифру в общий совет. */
            var q = (kind === "expense") ? null : num(kind, null);
            if (q !== null && q > 0) {
                var r2 = distribution(q, ov.mandatoryLeft, ov.pace, ov.daysLeft, ov.daysLeft);
                r2.source = "asked";
                out.plan = r2;
                out.asked = q;
            }
            return out;
        } catch (e) {
            out.items = [{
                icon: "!",
                level: "warn",
                title: "Не удалось посчитать совет",
                fig: "внутренняя ошибка",
                why: "Данные в состоянии повреждены или неполны.",
                act: "Проверь записи во вкладке «ОПЕРАЦИИ»."
            }];
            return out;
        }
    }

    /* Советник по конкретной сумме — публичный вход. */
    function advise(amount) {
        var q = (typeof amount === "string") ? parseMoneyInput(amount) : money(amount, null);
        if (q !== null && q > 0) {
            UI.form.amount = String(q);
            var a = advice("expense");
            var ov = a.ov || overview(data());
            var r = distribution(q, ov.mandatoryLeft, ov.pace, ov.daysLeft, ov.daysLeft);
            r.source = "asked";
            a.plan = r;
            a.asked = q;
            a.items = [{ icon: "\u25B6", level: r.tone === "tight" ? "danger" : "ok",
                title: "Как потратить " + rub(q),
                fig: "нужды " + fmt(r.need) + " \u00B7 сбережения " + fmt(r.save) + " \u00B7 свобода " + fmt(r.free),
                why: r.needReason + " " + r.saveReason, act: "Нужды: " + rub(r.need) + ", отложи: " + rub(r.save) + ", на себя: " + rub(r.free) + "." }].concat(a.items.filter(function (x) { return x.id !== "plan"; }));
            return a;
        }
        return advice("expense");
    }

    /* =================================================================
       7. КАЛЬКУЛЯТОРЫ
       ================================================================= */

    function calc(name, a) {
        var p = obj(a) || {};
        var r;
        try {
            switch (name) {
                case "runway": r = calcRunway(p); break;
                case "goal": r = calcGoal(p); break;
                case "loan": r = calcLoan(p); break;
                case "habit": r = calcHabit(p); break;
                case "inflation": r = calcInflation(p); break;
                default: r = { ok: false, err: "Неизвестный калькулятор." };
            }
        } catch (e) {
            r = { ok: false, err: "Не удалось посчитать: проверь числа в полях." };
        }
        return r;
    }

    /* «Хватит ли денег до зарплаты». */
    function calcRunway(p) {
        var left = money(p.money, null);
        if (left === null) return { ok: false, err: "Укажи, сколько денег есть (0 или больше)." };
        var days = Math.round(num(p.days, 0));
        if (!isFinite(days) || days < 0 || days > 3660) return { ok: false, err: "Дней до зарплаты: от 0 до 3660." };
        var perDay = money(p.perDay, null);
        if (perDay === null) return { ok: false, err: "Укажи обычные траты в день." };
        var extra = money(p.extra, 0) || 0;
        var daily = days > 0 ? left / days : left;
        var need = Math.round(perDay * days * 100) / 100 + extra;
        var diff = Math.round((left - need) * 100) / 100;
        var ok = diff >= 0;
        return {
            ok: true,
            fits: ok,
            diff: diff,
            need: Math.round(need * 100) / 100,
            perDay: Math.round(daily * 100) / 100,
            maxPerDay: Math.round((left - extra > 0 ? Math.max(0, (left - extra) / Math.max(1, days)) : 0) * 100) / 100,
            verdict: ok
                ? "Хватает с запасом " + rub(diff) + ": можно тратить до " + rub(Math.max(0, (left - extra) / Math.max(1, days))) + " в день."
                : "Не хватает " + rub(Math.abs(diff)) + " (" + days + " " + pluralRu(days, "день", "дня", "дней") + " по " + rub(perDay) + ").",
            advice: ok
                ? "Держи траты не выше " + rub(Math.max(0, (left - extra) / Math.max(1, days))) + " в день, и до зарплаты доедешь."
                : "Надо уложить в " + rub(left / Math.max(1, days)) + " в день, а дома ещё " + rub(extra) + " обязательных: где-то урезать " +
                  rub(Math.abs(diff) / Math.max(1, days)) + " в день."
        };
    }

    /* Копилка цели. */
    function calcGoal(p) {
        var target = money(p.target, null);
        if (target === null || target <= 0) return { ok: false, err: "Цель должна быть больше нуля." };
        var have = money(p.have, 0) || 0;
        var months = Math.round(num(p.months, 0));
        if (!isFinite(months) || months < 1 || months > 600) return { ok: false, err: "Срок: от 1 до 600 месяцев." };
        var rest = Math.round((target - have) * 100) / 100;
        if (rest <= 0) return { ok: true, perMonth: 0, perWeek: 0, perDay: 0, months: 0, verdict: "Цель уже набрана, можно переключаться на следующую." };
        var perMonth = Math.round(rest / months * 100) / 100;
        var perWeek = Math.round(rest / months / 4.345 * 100) / 100;
        var perDay = Math.round(rest / months / 30.44 * 100) / 100;
        var doneShare = target > 0 ? Math.round(have / target * 100) : 0;
        return {
            ok: true,
            rest: rest,
            perMonth: perMonth,
            perWeek: perWeek,
            perDay: perDay,
            months: months,
            doneShare: Math.min(100, doneShare),
            verdict: "Чтобы набрать " + rub(target) + " за " + months + " " + pluralRu(months, "месяц", "месяца", "месяцев") +
                (have > 0 ? " (уже есть " + rub(have) + ")" : "") + ", откладывай " + rub(perMonth) + " в месяц."
        };
    }

    /* Кредит / рассрочка: аннуитет. */
    function calcLoan(p) {
        var amount = money(p.amount, null);
        if (amount === null || amount <= 0) return { ok: false, err: "Сумма кредита должна быть больше нуля." };
        var rate = num(p.rate, null);
        if (rate === null || rate < 0 || rate > 1000) return { ok: false, err: "Ставка: от 0 до 1000% годовых." };
        var months = Math.round(num(p.months, 0));
        if (!isFinite(months) || months < 1 || months > 600) return { ok: false, err: "Срок: от 1 до 600 месяцев." };
        var i = rate / 100 / 12;
        var pay;
        if (i === 0) pay = amount / months;
        else pay = amount * i / (1 - Math.pow(1 + i, -months));
        pay = Math.round(pay * 100) / 100;
        var total = Math.round(pay * months * 100) / 100;
        var over = Math.round((total - amount) * 100) / 100;
        var realCost = Math.round((over / amount) * 1000) / 10;
        return {
            ok: true,
            payment: pay,
            total: total,
            over: over,
            realCostPct: realCost,   // переплата в % от суммы
            aprApprox: Math.round(realCost / Math.max(1, months / 12) * 10) / 10,
            verdict: "Платёж " + rub(pay) + " в месяц. За " + months + (months === 1 ? " месяц" : " месяцев") + " отдашь " + rub(total) +
                ", переплата " + rub(over) + " \u2014 " + realCost.toFixed(1).replace(".", ",") + "% к сумме.",
            advice: over === 0
                ? "Без процентов берёшь ровно столько, сколько стоит вещь."
                : "Переплата " + rub(over) + ": это, например, " + Math.round(over / Math.max(1, pay)) + " лишних платежа. Если срок короче, переплата меньше."
        };
    }

    /* Сколько стоит привычка. */
    function calcHabit(p) {
        var price = money(p.price, null);
        if (price === null || price <= 0) return { ok: false, err: "Цена привычки должна быть больше нуля." };
        var freqId = typeof p.freq === "string" ? p.freq : "daily";
        var perMonth = { daily: 30.44, weekday: 21.7, weekly: 4.345, twice: 2.17, monthly: 1 }[freqId];
        if (!perMonth) perMonth = 30.44;
        var count = num(p.count, 1);
        if (count === null || count < 1 || count > 100) count = 1;
        var month = Math.round(price * perMonth * count * 100) / 100;
        var year = Math.round(month * 12 * 100) / 100;
        var five = Math.round(year * 5 * 100) / 100;
        return {
            ok: true,
            month: month,
            year: year,
            five: five,
            verdict: "Это " + rub(month) + " в месяц и " + rub(year) + " в год.",
            advice: "За 5 лет: " + rub(five) + ". Если реже на треть, в год вернётся " + rub(Math.round(year / 3)) + "."
        };
    }

    /* Деньги под вкладкой: что будет и во что превратится сумма. */
    function calcInflation(p) {
        var amount = money(p.amount, null);
        if (amount === null || amount <= 0) return { ok: false, err: "Сумма должна быть больше нуля." };
        var years = num(p.years, null);
        if (years === null || years < 0 || years > 80) return { ok: false, err: "Срок: от 0 до 80 лет." };
        var infl = num(p.inflation, 8);
        if (infl === null || infl < -50 || infl > 200) return { ok: false, err: "Инфляция: от -50 до 200% в год." };
        var rate = num(p.rate, 0);
        if (rate === null || rate < 0 || rate > 200) return { ok: false, err: "Ставка вклада: от 0 до 200%." };
        var nominal = amount * Math.pow(1 + rate / 100, years);
        var real = amount * Math.pow((1 + rate / 100) / (1 + infl / 100), years);
        var lost = nominal - real;
        nominal = Math.round(nominal * 100) / 100;
        real = Math.round(real * 100) / 100;
        lost = Math.round(lost * 100) / 100;
        return {
            ok: true,
            nominal: nominal,
            real: real,
            lost: lost,
            sameBasket: Math.round(amount * Math.pow(1 + infl / 100, years) * 100) / 100,
            verdict: "Через " + (Math.round(years * 10) / 10) + " " + pluralRu(years, "год", "года", "лет") + ": на счёте " + rub(nominal) +
                ", реальная покупательная способность " + rub(real) + ".",
            advice: rate > infl
                ? "Ставка выше инфляции, деньги реально растут на " + rub(nominal - real) + "."
                : "Ставка ниже инфляции, деньги тают на " + rub(lost) + ". Ищи вклад/актив выше " + fmt(infl) + "%."
        };
    }

    /* =================================================================
       8. SVG-ГРАФИКА (всё руками: без внешних картинок)
       ================================================================= */

    function donut(list, total) {
        var size = 132, r = 52, cx = size / 2, cy = size / 2, sw = 14;
        var C = 2 * Math.PI * r;
        var lim = 6; /* рисуем максимум 6 кусков: остальное схлопывается в «остальное» */
        var top = list.slice(0, lim);
        var rest = 0, i, sumTop = 0;
        for (i = 0; i < list.length; i++) {
            if (i < 6) sumTop += list[i].sum; else rest += list[i].sum;
        }
        if (rest > 0) top.push({ id: "other_rest", sum: rest, n: 0, name: "остальное" });
        var segs = "", offset = 0;
        for (i = 0; i < top.length; i++) {
            var share = total > 0 ? top[i].sum / total : 0;
            var len = Math.max(0, C * share - 2);
            segs += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' +
                catColor(top[i].id) + '" stroke-width="' + sw + '" stroke-dasharray="' + len.toFixed(2) + ' ' + (C - len).toFixed(2) +
                '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 ' + cx + ' ' + cy + ')"><title>' +
                esc(catName(top[i].id)) + ' — ' + esc(rub(top[i].sum)) + '</title></circle>';
            offset += C * share;
        }
        if (!segs) {
            segs = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="var(--line-bright)" stroke-width="' + sw + '"></circle>';
        }
        return '<svg class="fin-donut" viewBox="0 0 ' + size + ' ' + size + '" width="' + size + '" height="' + size + '" role="img" aria-label="Траты по категориям">' +
            segs +
            '<text x="' + cx + '" y="' + (cy - 3) + '" text-anchor="middle" class="fin-donut-lbl">' + esc(monthName(todayParts().m)) + '</text>' +
            '<text x="' + cx + '" y="' + (cy + 14) + '" text-anchor="middle" class="fin-donut-val">' + esc(fmt(total)) + '</text>' +
            '</svg>';
    }

    function bars(keys, values) {
        var W = 300, H = 110, padL = 4, padB = 18, padT = 10;
        var n = keys.length;
        var max = 0, i;
        for (i = 0; i < n; i++) if (values[i] > max) max = values[i];
        if (max <= 0) max = 1;
        var bw = (W - padL * 2) / Math.max(1, n);
        var out = '<svg class="fin-bars" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Траты по месяцам">';
        for (i = 0; i < n; i++) {
            var h = Math.max(1, Math.round((H - padB - padT) * (values[i] / max)));
            var x = padL + i * bw + bw * 0.18;
            var w = bw * 0.64;
            var y = H - padB - h;
            var isLast = i === n - 1;
            out += '<rect x="' + x.toFixed(1) + '" y="' + y + '" width="' + w.toFixed(1) + '" height="' + h +
                '" fill="' + (isLast ? "var(--amber)" : "var(--amber-dim)") + '"><title>' + esc(keys[i]) + ': ' + esc(rub(values[i])) + '</title></rect>';
            out += '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle" class="fin-bar-lbl">' +
                esc(monthName(Number(keys[i].slice(5, 7)))) + '</text>';
        }
        out += '</svg>';
        return out;
    }

    function miniBar(share) {
        var p = Math.max(0, Math.min(100, Math.round(share)));
        return '<div class="fin-mbar"><span style="width:' + p + '%"></span></div>';
    }

    /* =================================================================
       9. CSS
       ================================================================= */

    var CSS = [
        /* --- каркас: одна колонка, ровно 100% ширины, ничего не ездит ------- */
        '#finance-panel { padding: 0; max-width: 100%; overflow-x: hidden; }',
        '.fin-wrap { display: block; width: 100%; max-width: 100%; box-sizing: border-box; }',
        '.fin-wrap *, .fin-wrap *::before, .fin-wrap *::after { box-sizing: border-box; }',
        '.fin-wrap { color: var(--text); font-family: inherit; }',
        '.fin-wrap > .fin-card, .fin-wrap > .fin-tiles, .fin-wrap > .fin-tlight { margin-left: 10px; margin-right: 10px; }',
        '.fin-wrap > .fin-card { margin-bottom: 10px; }',
        /* -- кнопки «показать все» и мелкие действия ----------------------- */
        '.fin-more { display: block; width: 100%; box-sizing: border-box; margin: 8px 0 0; padding: 8px 10px; min-height: 32px; background: transparent; border: 1px dashed var(--line-bright); color: var(--ash); font: inherit; font-size: 9px; letter-spacing: 0.12em; text-transform: uppercase; cursor: pointer; }',
        '.fin-more:active { color: var(--amber); border-color: var(--amber); }',
        '.fin-addbig { display: block; width: 100%; box-sizing: border-box; margin: 2px 0 10px; padding: 13px 10px; min-height: 46px; background: rgba(226,190,125,0.12); border: 1px solid var(--amber); color: var(--amber-bright); font: inherit; font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; font-weight: 700; cursor: pointer; }',
        '.fin-addbig:active { background: rgba(226,190,125,0.24); }',
        /* -- заголовок дня в истории ---------------------------------------- */
        '.fin-day { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin: 10px 0 4px; padding-bottom: 3px; border-bottom: 1px solid var(--line); font-size: 8.5px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--ash); }',
        '.fin-day b { color: var(--text); font-size: 10px; letter-spacing: 0.04em; white-space: nowrap; }',
        /* -- полоса долей и категории --------------------------------------- */
        '.fin-stack { display: flex; width: 100%; height: 10px; border: 1px solid var(--line); overflow: hidden; background: var(--bg-panel-2); }',
        '.fin-stack i { display: block; height: 100%; min-width: 0; }',
        '.fin-cat { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto; grid-template-areas: "d n m" ". bar bar"; gap: 3px 7px; align-items: center; margin-top: 7px; }',
        '.fin-cat .d { grid-area: d; width: 8px; height: 8px; border-radius: 50%; }',
        '.fin-cat .n { grid-area: n; font-size: 11px; color: var(--text); min-width: 0; overflow-wrap: anywhere; }',
        '.fin-cat .n small { margin-left: 6px; font-size: 9px; color: var(--ash); }',
        '.fin-cat .m { grid-area: m; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--amber-bright); white-space: nowrap; }',
        '.fin-cat .bar { grid-area: bar; display: block; width: 100%; height: 3px; background: var(--line); }',
        '.fin-cat .bar i { display: block; height: 100%; }',
        '.fin-cat.big .n { font-size: 13px; font-weight: 700; }',
        '.fin-cat.big .m { font-size: 14px; }',
        /* -- карточка совета ------------------------------------------------ */
        '.fin-act { border: 1px solid var(--line); border-left-width: 2px; background: var(--bg-panel-2); padding: 8px 9px; margin-top: 8px; min-width: 0; }',
        '.fin-act .t { font-size: 11.5px; font-weight: 700; color: var(--text); overflow-wrap: anywhere; }',
        '.fin-act .f { margin-top: 3px; font-size: 10.5px; color: var(--ash); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }',
        '.fin-act .why, .fin-act .a { margin-top: 6px; font-size: 10px; line-height: 1.5; color: var(--text); overflow-wrap: anywhere; }',
        '.fin-act .why b, .fin-act .a b { color: var(--ash); letter-spacing: 0.08em; font-size: 8.5px; }',
        '.fin-act.warn { border-left-color: var(--amber); }',
        '.fin-act.danger { border-left-color: var(--danger); }',
        '.fin-act.ok { border-left-color: #5ed685; }',
        '.fin-act.info { border-left-color: var(--line-bright); }',
        /* -- вкладки --------------------------------------------------------- */
        '.fin-tabs { display: flex; gap: 4px; margin: 0 10px 10px; }',
        '.fin-tab { flex: 1 1 0; min-width: 0; min-height: 38px; padding: 7px 4px; background: transparent; border: 1px solid var(--line); color: var(--ash); font: inherit; font-size: 8.5px; letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.fin-tab.on { color: #0b0b0d; background: var(--amber); border-color: var(--amber); font-weight: 700; }',
        /* -- маленькая печать о приватности ---------------------------------- */
        '.fin-priv { display: flex; align-items: center; gap: 6px; margin: 0 10px 8px; font-size: 8.5px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--ash); }',
        '.fin-priv b { color: #5ed685; font-size: 9px; }',
        /* -- карточка свободных денег и прочее ------------------------------- */
        '.fin-note { margin-top: 8px; font-size: 9.5px; line-height: 1.45; color: var(--ash); overflow-wrap: anywhere; }',
        '.fin-empty { padding: 12px 10px; border: 1px dashed var(--line-bright); font-size: 10.5px; line-height: 1.5; color: var(--ash); overflow-wrap: anywhere; }',
        '.fin-sec { display: flex; align-items: center; gap: 8px; margin: 12px 0 6px; font-size: 9px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--ash); }',
        '.fin-sec::after { content: ""; flex: 1 1 auto; height: 1px; background: var(--line); }',
        '@media (max-width: 360px) { .fin-tiles { gap: 4px; } .fin-tile { padding: 7px 5px; } .fin-tab { font-size: 7.5px; letter-spacing: 0.03em; padding: 6px 3px; } }',
        '@media (max-width: 340px) { .fin-bal { font-size: 32px; } .fin-kv .v { font-size: 17px; } .fin-tab { font-size: 8px; letter-spacing: 0.04em; } .fin-split .v { font-size: 14px; } .fin-tile .v { font-size: 17px; } .fin-tile .k { font-size: 7px; } .fin-cat .m { font-size: 10px; } }',

        /* --- плитки верхнего экрана ---------------------------------------- */
        '.fin-tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin-bottom: 10px; }',
        '.fin-tile { border: 1px solid var(--line-bright); background: linear-gradient(165deg, #131317, #0d0d10); padding: 9px 7px 8px; min-width: 0; position: relative; overflow: hidden; }',
        '.fin-tile .k { font-size: 8px; letter-spacing: 0.12em; color: var(--ash); text-transform: uppercase; line-height: 1.35; min-height: 21px; }',
        '.fin-tile .v { font-family: "Rajdhani", system-ui, sans-serif; font-size: 21px; line-height: 1.1; font-weight: 700; color: var(--text); margin-top: 3px; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }',
        '.fin-tile .s { font-size: 8px; color: var(--ash); letter-spacing: 0.04em; margin-top: 3px; line-height: 1.35; overflow-wrap: anywhere; }',
        '.fin-tile .s.bad { color: var(--danger); }',
        '.fin-tile .s.ok { color: #5ed685; }',
        '.fin-tile.acc { background: linear-gradient(165deg, rgba(226,190,125,0.16), rgba(226,190,125,0.04)); border-color: var(--amber); }',
        '.fin-tile.acc .k { color: var(--amber); }',
        '.fin-tile.acc .v { color: var(--amber-bright); }',
        '.fin-tile.acc::before { content: ""; position: absolute; left: 0; top: 0; width: 100%; height: 2px; background: var(--amber); }',

        /* --- светофор денег ------------------------------------------------ */
        '.fin-tlight { display: flex; align-items: center; gap: 8px; border: 1px solid var(--line); border-left-width: 3px; background: var(--bg-panel-2); padding: 8px 10px; margin-bottom: 10px; }',
        '.fin-tlight .dot { flex: none; width: 9px; height: 9px; border-radius: 50%; background: var(--ash); }',
        '.fin-tlight .tx { font-size: 10px; line-height: 1.45; color: var(--text); overflow-wrap: anywhere; min-width: 0; }',
        '.fin-tlight .tx b { letter-spacing: 0.08em; }',
        '.fin-tlight.good { border-left-color: #5ed685; } .fin-tlight.good .dot { background: #5ed685; } .fin-tlight.good .tx b { color: #5ed685; }',
        '.fin-tlight.mid { border-left-color: var(--amber); } .fin-tlight.mid .dot { background: var(--amber); } .fin-tlight.mid .tx b { color: var(--amber-bright); }',
        '.fin-tlight.bad { border-left-color: var(--danger); } .fin-tlight.bad .dot { background: var(--danger); } .fin-tlight.bad .tx b { color: var(--danger); }',
        '.fin-tlight.na { border-left-color: var(--line-bright); }',

        /* --- полоса категорий ---------------------------------------------- */
        '.fin-stack { display: flex; width: 100%; height: 14px; border: 1px solid var(--line); overflow: hidden; background: #09090b; }',
        '.fin-stack i { display: block; height: 100%; min-width: 2px; }',
        '.fin-cat { display: grid; grid-template-columns: 8px minmax(0, 1fr) auto; gap: 2px 8px; align-items: baseline; padding: 7px 0; border-bottom: 1px solid var(--line); }',
        '.fin-cat:last-child { border-bottom: 0; }',
        '.fin-cat .d { width: 8px; height: 8px; align-self: center; }',
        '.fin-cat .n { font-size: 11px; color: var(--text); min-width: 0; overflow-wrap: anywhere; }',
        '.fin-cat .n small { color: var(--ash); font-size: 9px; margin-left: 5px; }',
        '.fin-cat .m { font-size: 11px; font-weight: 700; color: var(--amber-bright); white-space: nowrap; font-variant-numeric: tabular-nums; }',
        '.fin-cat .bar { grid-column: 2 / span 2; height: 3px; background: #09090b; overflow: hidden; display: flex; }',
        '.fin-cat .bar i { display: block; height: 100%; }',
        '.fin-cat.big .n { font-size: 12px; font-weight: 700; }',
        '.fin-more { display: block; width: 100%; min-height: 34px; margin-top: 6px; background: transparent; border: 1px dashed var(--line-bright); color: var(--ash); font: inherit; font-size: 9px; letter-spacing: 0.1em; cursor: pointer; }',
        '.fin-more:active { color: var(--amber-bright); border-color: var(--amber); }',

        /* --- советы: коротко, остальное за «ещё N советов» ------------------ */
        '.fin-act { border: 1px solid var(--line-bright); border-left: 3px solid var(--amber); background: var(--bg-panel-2); padding: 8px 10px; margin-bottom: 6px; }',
        '.fin-act .t { font-size: 11px; font-weight: 700; color: var(--text); line-height: 1.35; overflow-wrap: anywhere; }',
        '.fin-act .f { font-family: "Rajdhani", system-ui, sans-serif; font-size: 15px; font-weight: 700; color: var(--amber-bright); margin: 2px 0 0; overflow-wrap: anywhere; }',
        '.fin-act .why { font-size: 9px; color: var(--ash); line-height: 1.5; margin-top: 4px; overflow-wrap: anywhere; }',
        '.fin-act .why b { color: var(--amber); }',
        '.fin-act .a { font-size: 9.5px; color: var(--text); line-height: 1.5; margin-top: 4px; border-top: 1px dashed var(--line); padding-top: 4px; overflow-wrap: anywhere; }',
        '.fin-act .a b { color: var(--amber); }',
        '.fin-act.warn { border-left-color: var(--amber); }',
        '.fin-act.danger { border-left-color: var(--danger); } .fin-act.danger .f { color: var(--danger); }',
        '.fin-act.ok { border-left-color: #5ed685; }',
        '.fin-act.info { border-left-color: var(--amber-dim); }',

        /* --- дни в списке операций ----------------------------------------- */
        '.fin-day { display: flex; justify-content: space-between; gap: 8px; font-size: 8px; letter-spacing: 0.12em; color: var(--ash); text-transform: uppercase; padding: 9px 0 3px; border-bottom: 1px solid var(--line-bright); }',
        '.fin-day b { color: var(--amber); font-weight: 700; letter-spacing: 0.04em; }',
        '.fin-addbig { display: block; width: 100%; min-height: 46px; margin-bottom: 8px; background: var(--amber); border: 1px solid var(--amber-bright); color: #0b0b0d; font: inherit; font-size: 11px; font-weight: 700; letter-spacing: 0.12em; cursor: pointer; }',
        '.fin-addbig:active { transform: scale(0.99); }',

        '.fin-priv { display: flex; align-items: center; gap: 6px; font-size: 9px; color: var(--ash); letter-spacing: 0.04em; margin-bottom: 10px; line-height: 1.4; }',
        '.fin-priv { display: flex; align-items: center; gap: 6px; font-size: 9px; color: var(--ash); letter-spacing: 0.04em; margin-bottom: 10px; line-height: 1.4; }',
        '.fin-priv b { color: var(--amber); font-weight: 700; }',
        '.fin-tabs { display: flex; gap: 4px; margin-bottom: 10px; }',
        '.fin-tab { flex: 1 1 0; min-height: 40px; background: var(--bg-panel-2); border: 1px solid var(--line-bright); color: var(--ash); font: inherit; font-size: 9px; font-weight: 700; letter-spacing: 0.1em; cursor: pointer; padding: 0 4px; }',
        '.fin-tab.on { background: rgba(226,190,125,0.16); border-color: var(--amber); color: var(--amber-bright); }',
        '.fin-card { background: linear-gradient(160deg, #131317, #0e0e11); border: 1px solid var(--line-bright); padding: 12px; margin-bottom: 10px; position: relative; }',
        '.fin-card::after { content: ""; position: absolute; left: 0; top: 0; width: 3px; height: 26px; background: var(--amber); }',
        '.fin-bal-lbl { font-size: 9px; color: var(--ash); letter-spacing: 0.14em; text-transform: uppercase; }',
        '.fin-bal { font-family: "Rajdhani", sans-serif; font-size: 40px; line-height: 1.05; font-weight: 700; color: var(--amber-bright); margin: 2px 0 2px; word-break: break-word; }',
        '.fin-bal small { font-size: 16px; color: var(--amber-dim); }',
        '.fin-bal.neg { color: var(--danger); }',
        '.fin-bal-src { font-size: 9px; color: var(--ash); margin-bottom: 8px; line-height: 1.5; }',
        '.fin-kv { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }',
        '.fin-kv > div { border: 1px solid var(--line); background: #0b0b0e; padding: 7px 8px; min-width: 0; }',
        '.fin-kv .k { font-size: 8px; color: var(--ash); letter-spacing: 0.08em; text-transform: uppercase; }',
        '.fin-kv .v { font-family: "Rajdhani", sans-serif; font-size: 20px; font-weight: 700; color: var(--text); line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
        '.fin-kv .v.amb { color: var(--amber-bright); }',
        '.fin-kv .v.bad { color: var(--danger); }',
        '.fin-row { display: flex; justify-content: space-between; gap: 8px; padding: 7px 0; border-bottom: 1px solid var(--line); font-size: 10px; align-items: center; }',
        '.fin-row:last-child { border-bottom: 0; }',
        '.fin-row .l { color: var(--ash); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.fin-row .r { color: var(--text); font-weight: 700; white-space: nowrap; }',
        '.fin-row .r.bad { color: var(--danger); }',
        '.fin-row .r.ok { color: #8fbf9f; }',
        '.fin-dot { display: inline-block; width: 7px; height: 7px; margin-right: 6px; vertical-align: middle; }',
        '.fin-mbar { height: 6px; background: #09090b; border: 1px solid var(--line); margin-top: 4px; overflow: hidden; }',
        '.fin-mbar span { display: block; height: 100%; background: var(--amber-dim); }',
        '.fin-chips { display: flex; gap: 5px; flex-wrap: wrap; margin: 8px 0 4px; }',
        '.fin-chip { min-height: 40px; padding: 0 9px; border: 1px solid var(--line-bright); background: var(--bg-panel-2); color: var(--ash); font: inherit; font-size: 9px; font-weight: 700; cursor: pointer; }',
        '.fin-chip.on { background: var(--amber); border-color: var(--amber-bright); color: #0b0b0d; }',
        '.fin-chip.exp { border-left: 3px solid var(--danger); }',
        '.fin-chip.inc { border-left: 3px solid #8fbf9f; }',
        '.fin-input { width: 100%; min-height: 42px; background: #09090b; border: 1px solid var(--line-bright); color: var(--text); font: inherit; font-size: 13px; padding: 0 10px; outline: none; }',
        '.fin-input:focus { border-color: var(--amber); }',
        '.fin-btn { min-height: 44px; padding: 0 12px; border: 1px solid var(--line-bright); background: var(--bg-panel-2); color: var(--text); font: inherit; font-size: 10px; font-weight: 700; letter-spacing: 0.08em; cursor: pointer; }',
        '.fin-btn:active { transform: scale(0.98); }',
        '.fin-btn.amber { background: var(--amber); border-color: var(--amber); color: #0b0b0d; }',
        '.fin-btn.full { width: 100%; display: block; margin-top: 8px; font-size: 11px; letter-spacing: 0.12em; }',
        '.fin-btn.mini { min-height: 40px; font-size: 9px; padding: 0 8px; }',
        '.fin-btn.danger { color: var(--danger); border-color: rgba(217,107,67,0.5); }',
        '.fin-g2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }',
        '.fin-fld { margin-bottom: 8px; }',
        '.fin-fld label { display: block; font-size: 8px; color: var(--ash); letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 3px; }',
        '.fin-op { display: flex; gap: 8px; align-items: flex-start; padding: 8px 0; border-bottom: 1px solid var(--line); }',
        '.fin-op .body { flex: 1 1 auto; min-width: 0; }',
        '.fin-op .nm { font-size: 11px; color: var(--text); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.fin-op .sub { font-size: 8px; color: var(--ash); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.fin-op .amt { font-weight: 700; font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }',
        '.fin-op .amt.e { color: var(--danger); }',
        '.fin-op .amt.i { color: #8fbf9f; }',
        '.fin-del { min-width: 40px; min-height: 40px; background: transparent; border: 1px solid var(--line); color: var(--ash); font: inherit; cursor: pointer; }',
        '.fin-advice { border: 1px solid var(--line-bright); border-left: 3px solid var(--amber); background: var(--bg-panel-2); padding: 9px 10px; margin-bottom: 7px; }',
        '.fin-advice.warn { border-left-color: var(--amber); }',
        '.fin-advice.danger { border-left-color: var(--danger); }',
        '.fin-advice.ok { border-left-color: #8fbf9f; }',
        '.fin-advice.info { border-left-color: var(--amber-dim); }',
        '.fin-advice .t { font-size: 11px; font-weight: 700; color: var(--text); line-height: 1.35; }',
        '.fin-advice .f { font-family: "Rajdhani", sans-serif; font-size: 16px; font-weight: 700; color: var(--amber-bright); margin: 3px 0; word-break: break-word; }',
        '.fin-advice .w, .fin-advice .a { font-size: 9px; line-height: 1.55; color: var(--ash); margin-top: 4px; }',
        '.fin-advice .a { color: var(--text); } .fin-advice .a b { color: var(--amber); }',
        '.fin-lbl { font-size: 8px; color: var(--ash); letter-spacing: 0.1em; text-transform: uppercase; margin: 8px 0 4px; }',
        '.fin-donut-wrap { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }',
        '.fin-donut { flex: 0 0 auto; }',
        '.fin-donut-lbl { font-size: 9px; fill: var(--ash); font-family: inherit; }',
        '.fin-donut-val { font-size: 15px; fill: var(--amber-bright); font-weight: 700; font-family: "Rajdhani", sans-serif; }',
        '.fin-legend { flex: 1 1 120px; min-width: 0; }',
        '.fin-legend div { font-size: 9px; color: var(--ash); padding: 2px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
        '.fin-legend b { color: var(--text); }',
        '.fin-bars { width: 100%; height: 110px; display: block; }',
        '.fin-bar-lbl { font-size: 8px; fill: var(--ash); font-family: inherit; }',
        '.fin-empty { padding: 14px 10px; border: 1px dashed var(--line-bright); font-size: 10px; color: var(--ash); line-height: 1.6; text-align: center; overflow-wrap: anywhere; }',
        '.fin-sec { font-size: 9px; font-weight: 700; letter-spacing: 0.12em; color: var(--amber); margin: 12px 0 6px; text-transform: uppercase; }',
        '.fin-result { border: 1px solid var(--line-bright); background: #0b0b0e; padding: 9px 10px; margin-top: 8px; font-size: 10px; line-height: 1.6; color: var(--text); overflow-wrap: anywhere; }',
        '.fin-result .big { font-family: "Rajdhani", sans-serif; font-size: 24px; font-weight: 700; color: var(--amber-bright); line-height: 1.1; }',
        '.fin-result .why { color: var(--ash); font-size: 9px; margin-top: 4px; }',
        '.fin-result .err { color: var(--danger); }',
        '.fin-note { font-size: 9px; color: var(--ash); line-height: 1.6; margin-top: 6px; }',
        '.fin-split { display: flex; gap: 6px; margin: 6px 0; }',
        '.fin-split > div { flex: 1 1 0; border: 1px solid var(--line); padding: 6px; min-width: 0; text-align: center; }',
        '.fin-split .k { font-size: 7px; color: var(--ash); letter-spacing: 0.06em; text-transform: uppercase; }',
        '.fin-split .v { font-family: "Rajdhani", sans-serif; font-size: 17px; font-weight: 700; color: var(--amber-bright); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }'
    ].join("\n");

    function injectCss() {
        /* Иконки: подключаем стили FinUI отдельным <style>. Если модуля нет,
           finIconCss() отдаёт запасную копию — SVG всё равно читаются. */
        try {
            var haveIcons = byId("finance-icons-css");
            if (!haveIcons && typeof document !== "undefined" && document &&
                document.head && typeof document.createElement === "function") {
                var ic = document.createElement("style");
                ic.id = "finance-icons-css";
                var ict = finIconCss();
                try { ic.textContent = ict; } catch (e5) { ic.innerHTML = ict; }
                document.head.appendChild(ic);
            }
        } catch (e6) { /* стили иконок не критичны */ }
        try {
            if (typeof document === "undefined" || !document) return;
            if (byId("finance-css")) return;
            if (!document.head || typeof document.createElement !== "function") return;
            var elx = document.createElement("style");
            elx.id = "finance-css";
            try { elx.textContent = CSS; } catch (e) { elx.innerHTML = CSS; }
            document.head.appendChild(elx);
        } catch (e) { /* стили не критичны */ }
    }

    /* =================================================================
       10. ИНТЕРФЕЙС: состояние UI и сборка разметки
       ================================================================= */

    var UI = {
        tab: "ops",           // ops | calc (статистика — в «Отчётах»)
        calc: "runway",       // какой калькулятор открыт
        kind: "expense",      // Что записываем
        cat: "food",
        form: { amount: "", date: "", note: "", askOpen: false },
        lastAdvice: null,
        calcInput: {},
        calcResult: null,
        balanceOpen: false,
        confirmDel: "",
        salaryOpen: false,
        /* -- вид верхнего экрана: что показано сразу, а что за кнопкой ------ */
        openForm: false,      // форма «новая трата» развёрнута
        catsOpen: false,      // «показать все» категории
        adviceOpen: false,    // «показать все» советы
        monthsOpen: false,    // «показать все» месяцы
        listsOpen: false,     // «показать все» операции и регулярные платежи
        advDetails: {}        // какие советы раскрыты («почему так»)
    };

    /* --- вкладка живёт в state -------------------------------------
       Раньше UI.tab сбрасывался при каждой перезагрузке страницы: человек
       открывал «ОПЕРАЦИИ», обновлял экран — и снова оказывался в «ОБЗОРЕ».
       Теперь выбранная вкладка лежит в state.modules.finance.uiTab и
       восстанавливается при рендере. Ключи — латиницей (правило проекта). */
    var TABS = ["ops", "calc"];

    function tabValid(v) {
        return typeof v === "string" && TABS.indexOf(v) >= 0 ? v : null;
    }

    /* Куда сохранять вкладку. Держим прямой доступ к state, чтобы не
       зависеть от того, как normalizeState() хранит поле. */
    function tabStore() {
        try {
            var s = st();
            if (!s) return null;
            var m = obj(s.modules);
            if (!m) { m = {}; s.modules = m; }
            var raw = m[STORE_KEY];
            if (!obj(raw)) { raw = {}; m[STORE_KEY] = raw; }
            return raw;
        } catch (e) { return null; }
    }

    function saveTab() {
        /* Вкладка — это выбор человека: пишем и в UI, и в state, чтобы он
           пережил перезагрузку и перерисовку из renderAll(). */
        var r = tabStore();
        if (!r) return;
        try { r.uiTab = UI.tab; } catch (e) {}
        try {
            var d = data();
            if (obj(d)) d.uiTab = UI.tab;
        } catch (e2) {}
        try { if (typeof window.saveState === "function") window.saveState(); } catch (e3) {}
    }

    function restoreTab() {
        var r = null;
        try {
            var s = st();
            var m = s ? obj(s.modules) : null;
            r = m ? obj(m[STORE_KEY]) : null;
        } catch (e) { r = null; }
        var v = tabValid(r ? r.uiTab : null);
        if (v) UI.tab = v;
        else UI.tab = tabValid(UI.tab) || "ops";
    }

    var DOM = { panel: null, bound: null, listeners: false, stamp: 0 };

    function newCatId() {
        return "c" + Date.now().toString(36) + Math.floor(Math.random() * 4096).toString(36);
    }

    function getPanel() {
        var p = byId("finance-panel");
        return p || null;
    }

    /* Наша панель живёт в секции «ФИНАНСЫ». Если index.html её не дал —
       создаём сами и вкладываем в секцию, как и раньше. */
    function ensurePanel() {
        try {
            if (typeof document === "undefined" || !document) return false;
            var p = byId("finance-panel");
            /* Панель могли пересоздать: тогда старая ссылка ведёт в никуда,
               и подписка на ней означает «клики не работают». */
            if (p) { DOM.panel = p; DOM.bound = null; bind(); return true; }

            var section = byId("view-finance");            if (!section || typeof document.createElement !== "function") return false;
            var el = document.createElement("div");
            try { el.id = "finance-panel"; } catch (e1) {}
            try { section.appendChild(el); } catch (e2) {}
            DOM.panel = el;
            DOM.bound = null;
            bind();
            return true;
        } catch (e) { return false; }
    }

    /* --- экранирование + безопасная разметка --- */

    function h(s) { return esc(s); }

    /* --- иконки ------------------------------------------------------
       fin_ui.js подключается ДО finance.js в APP_MODULES, но модуль должен
       работать и без него: если FinUI нет, все иконки просто пустые
       строки, а текст и цифры на месте. */
    var FU = null;

    function fu() {
        if (FU) return FU;
        try {
            var w = window;
            FU = (w && w.FinUI && typeof w.FinUI.svg === "function") ? w.FinUI : null;
        } catch (e) { FU = null; }
        return FU;
    }

    function finIco(name, cls) {
        var u = fu();
        if (!u) return "";
        try { return u.svg(name, cls || ""); } catch (e) { return ""; }
    }

    function finCatIco(catId, cls) {
        var u = fu();
        if (!u) return "";
        try { return u.catIcon(catId, cls || ""); } catch (e) { return ""; }
    }

    function finCalcIco(calcId, cls) {
        var u = fu();
        if (!u) return "";
        try { return u.calcIcon(calcId, cls || ""); } catch (e) { return ""; }
    }

    function finLevelIco(level, cls) {
        var u = fu();
        if (!u) return "";
        try { return u.levelIcon(level, cls || ""); } catch (e) { return ""; }
    }

    function finLamp(tone) {
        var u = fu();
        if (!u) return "";
        try { return u.lamp(tone, "fin-lamp"); } catch (e) { return ""; }
    }

    function finRing(pct, opts) {
        var u = fu();
        if (!u) return "";
        try { return u.ring(pct, opts); } catch (e) { return ""; }
    }

    /* Стили иконок — либо из FinUI, либо запасная копия: без неё SVG
       занимает место с полем 300×150 и ломает вёрстку. */
    function finIconCss() {
        var u = fu(), txt = "";
        try { txt = u && typeof u.css === "function" ? String(u.css()) : ""; } catch (e) { txt = ""; }
        if (!txt) {
            txt = ".fu-ic{display:inline-block;vertical-align:middle;width:1.35em;height:1.35em;flex:none}" +
                ".fu-ic-xs{width:12px;height:12px}.fu-ic-sm{width:16px;height:16px}.fu-ic-md{width:22px;height:22px}.fu-ic-lg{width:30px;height:30px}" +
                ".fu-draw,.fu-pop,.fu-ring-arc{animation:none}" +
                "@media (prefers-reduced-motion: reduce){.fu-draw,.fu-pop,.fu-ring-arc{animation:none!important}}";
        }
        /* свои правила поверх — размеры иконок в конкретных местах */
        txt += "\n.fin-head{display:flex;flex-direction:column;gap:2px;margin:0 10px 10px;padding:10px 0 8px;border-bottom:1px solid var(--line);}" +
            ".fin-head-k{display:flex;align-items:center;gap:8px;font-family:'Rajdhani',system-ui,sans-serif;font-size:17px;font-weight:700;letter-spacing:0.14em;color:var(--amber-bright);}" +
            ".fin-head-k .fu-ic{width:22px;height:22px;color:var(--amber);}" +
            ".fin-head-s{font-size:9px;letter-spacing:0.06em;color:var(--ash);}" +
            ".fin-tile{position:relative;}" +
            ".fin-tile .ic{position:absolute;right:6px;top:6px;opacity:0.5;display:flex;}" +
            ".fin-tile .ic .fu-ic{width:16px;height:16px;}" +
            ".fin-ring-row{display:flex;align-items:center;gap:12px;padding:10px;border:1px solid var(--line);background:var(--bg-panel-2);margin-bottom:10px;}" +
            ".fin-ring-row .rt{min-width:0;flex:1 1 auto;}" +
            ".fin-ring-row .rk{font-size:8.5px;letter-spacing:0.12em;text-transform:uppercase;color:var(--ash);}" +
            ".fin-ring-row .rv{font-family:'Rajdhani',system-ui,sans-serif;font-size:19px;font-weight:700;color:var(--text);margin-top:2px;font-variant-numeric:tabular-nums;}" +
            ".fin-ring-row .rnote{font-size:9px;color:var(--ash);line-height:1.4;margin-top:3px;}" +
            ".fin-ring-row .rs{flex:none;width:86px;}" +
            ".fin-op .ic{flex:none;width:26px;height:26px;display:flex;align-items:center;justify-content:center;border:1px solid var(--line);background:var(--bg-panel-2);}" +
            ".fin-op .ic .fu-ic{width:15px;height:15px;}" +
            ".fin-op .ic.i{color:#8fbf9f;}.fin-op .ic.e{color:var(--amber-dim);}" +
            ".fin-calc-ic{display:flex;align-items:center;gap:6px;}" +
            ".fin-calc-ic .fu-ic{color:var(--amber);}" +
            ".fin-act .lv{position:absolute;left:6px;top:8px;opacity:0.9;}" +
            ".fin-act .lv .fu-ic{width:15px;height:15px;}" +
            ".fin-act .t{padding-left:20px;}" +
            ".fin-lamp{vertical-align:middle;margin-right:2px;}";
        return txt;
    }

    /* Сколько советов видно на первом экране. Остальные — за одной кнопкой:
       три конкретных действия читаются, девять — нет. */
    var ADVICE_SHOWN = 3;

    /* Совет всегда отвечает на ОДИН вопрос и укладывается в три строки:
       что (заголовок) · цифра · что делать. «Почему» — по кнопке. */
    function adviceItemHtml(it, i, open) {
        var lvl = (it.level === "warn" || it.level === "danger" || it.level === "ok" || it.level === "info") ? it.level : "info";
        var why = String(it.why || "");
        if (why.length > 220) why = why.slice(0, 217) + "…";
        /* Светофор уровня тревоги стоит слева от заголовка: цвет карточки
           читается не только рамкой, а «лампой» — как на приборной панели. */
        var out = '<div class="fin-act ' + lvl + '">' +
            '<span class="lv" aria-hidden="true">' + finLevelIco(lvl) + '</span>' +
            '<div class="t">' + h(it.title) + '</div>';
        if (it.fig) out += '<div class="f">' + h(it.fig) + '</div>';
        if (open) {
            if (why) out += '<div class="why"><b>ПОЧЕМУ:</b> ' + h(why) + '</div>';
            if (it.act) out += '<div class="a"><b>ЧТО ДЕЛАТЬ:</b> ' + h(it.act) + '</div>';
        }
        out += '<button type="button" class="fin-more" data-fin-act="adv-more" data-i="' + i + '">' +
            (open ? "СВЕРНУТЬ" : "ПОЧЕМУ ТАК") + '</button>';
        out += '</div>';
        return out;
    }

    function adviceHtml(a) {
        if (!a || typeof a !== "object") return "";
        var out = "";
        var items = Array.isArray(a.items) ? a.items : [];
        if (!items.length) {
            out += '<div class="fin-empty">Советов нет: запиши пару трат, и советник включится.</div>';
        } else {
            var shown = UI.adviceOpen ? items.length : Math.min(items.length, ADVICE_SHOWN);
            for (var i = 0; i < shown; i++) {
                if (!items[i] || typeof items[i] !== "object") continue;
                out += adviceItemHtml(items[i], i, !!UI.advDetails[i]);
            }
            if (items.length > ADVICE_SHOWN) {
                out += '<button type="button" class="fin-more" data-fin-act="adv-more-all">' +
                    (UI.adviceOpen ? "СВЕРНУТЬ" : "ЕЩЁ " + (items.length - ADVICE_SHOWN) + " СОВЕТА") + '</button>';
            }
        }
        var plan = a.plan;
        if (plan && plan.tone !== "none" && (plan.need > 0 || plan.total > 0)) {
            out += '<div class="fin-sec">' + h(a.asked ? "Разбивка " + rub(a.asked) : "Как потратить остаток") + '</div>';
            out += '<div class="fin-split">' +
                '<div><div class="k">нужды</div><div class="v">' + h(fmt(plan.need)) + '</div></div>' +
                '<div><div class="k">сбережения</div><div class="v">' + h(fmt(plan.save)) + '</div></div>' +
                '<div><div class="k">свободно</div><div class="v">' + h(fmt(plan.free)) + '</div></div>' +
                '</div>';
        }
        return out;
    }

    /* ---- Визуальный слой: hero-карточка и пустое состояние ----
       Иллюстрация — тематический SVG (кошелёк, монеты, спарклайн).
       Анимации живут в css/visuals.css и выключаются при reduced-motion. */
    function finHeroArt() {
        return '<svg viewBox="0 0 96 96" fill="none" aria-hidden="true">' +
            '<defs>' +
            '<radialGradient id="vuFinGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#e2be7d" stop-opacity=".3"/><stop offset="1" stop-color="#e2be7d" stop-opacity="0"/></radialGradient>' +
            '<linearGradient id="vuFinG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f7e3b6"/><stop offset="1" stop-color="#b8945a"/></linearGradient>' +
            '</defs>' +
            '<circle cx="48" cy="48" r="45" fill="url(#vuFinGlow)"/>' +
            '<circle class="vu-fx-pulse" cx="48" cy="48" r="35" stroke="#e2be7d" stroke-opacity=".25" stroke-width="1" stroke-dasharray="3 5"/>' +
            '<rect x="15" y="36" width="50" height="34" rx="9" fill="#14151a" stroke="#e2be7d" stroke-width="1.7"/>' +
            '<path d="M15 45h50" stroke="#e2be7d" stroke-opacity=".45" stroke-width="1.4"/>' +
            '<rect x="51" y="48" width="23" height="11" rx="5.5" fill="#0d0e11" stroke="#e2be7d" stroke-width="1.4"/>' +
            '<circle cx="60" cy="53.5" r="2.2" fill="#f7e3b6"/>' +
            '<g class="vu-fx-float"><circle cx="30" cy="25" r="9" fill="url(#vuFinG)"/>' +
            '<path d="M25.5 25h9M30 20.5v9" stroke="#14151a" stroke-width="1.7" stroke-linecap="round"/></g>' +
            '<g class="vu-fx-float2"><circle cx="72" cy="26" r="6.5" fill="#e2be7d" opacity=".65"/>' +
            '<path d="M69 26h6M72 23v6" stroke="#14151a" stroke-width="1.5" stroke-linecap="round"/></g>' +
            '<path class="vu-fx-draw" d="M22 78c9-6 15-2 22-7 7-4 12-11 22-13" stroke="#7fae87" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' +
            '<circle cx="66" cy="58" r="2.4" fill="#7fae87"/>' +
            '</svg>';
    }

    function finEmptyArt() {
        return '<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">' +
            '<circle cx="32" cy="32" r="27" stroke="#e2be7d" stroke-opacity=".3" stroke-width="1.2" stroke-dasharray="3 5"/>' +
            '<rect x="15" y="23" width="34" height="24" rx="6" stroke="#e2be7d" stroke-width="1.5" opacity=".8"/>' +
            '<path d="M15 30h34" stroke="#e2be7d" stroke-opacity=".45" stroke-width="1.2"/>' +
            '<circle cx="42" cy="38" r="2.4" fill="#f7e3b6" opacity=".8"/>' +
            '<path d="M24 16h16" stroke="#e2be7d" stroke-opacity=".5" stroke-width="1.5" stroke-linecap="round"/>' +
            '</svg>';
    }

    /* Компактный блок аналитики (п.13): расход и доход за месяц и доля
       трат от дохода. Один маленький герой-блок, без таблиц. */
    function heroHtml(ov, d) {
        var spent = num(ov.spent, 0) || 0;
        var income = num(ov.incomeThis, 0) || 0;
        var opsN = num(ov.opsThis, 0) || 0;
        var base = spent + income;
        var pct = base > 0 ? Math.round(spent / base * 100) : 0;
        var has = spent > 0 || income > 0;
        var big = has ? rub(spent) : "—";
        var line = has
            ? 'Доход <b>' + h(rub(income)) + '</b> · ' + opsN + ' ' +
              pluralRu(opsN, "запись", "записи", "записей") + ' за месяц'
            : 'Операций за этот месяц пока нет. Запиши первую трату — цифры появятся здесь.';
        var chips = '';
        if (ov.balance !== null) {
            chips += '<span class="vu-chip">Баланс <b>' + h(rub(ov.balance)) + '</b></span>';
        } else {
            chips += '<span class="vu-chip">Баланс не указан</span>';
        }
        if (income > 0) {
            chips += '<span class="vu-chip' + (pct > 85 ? " is-warn" : " is-ok") + '">Трат от дохода: ' + pct + '%</span>';
        }
        if (d && d.goal && d.goal.target > 0) {
            chips += '<span class="vu-chip">Цель: ' + h(d.goal.name || "копилка") + '</span>';
        }
        return '<div class="vu-hero vu-hero-fin">' +
            '<div class="vu-hero-art">' + finHeroArt() + '</div>' +
            '<div class="vu-hero-main">' +
            '<div class="vu-hero-kicker">Расход за месяц</div>' +
            '<div class="vu-hero-big">' + big + '</div>' +
            '<div class="vu-hero-line">' + line + '</div>' +
            '<div class="vu-hero-chips">' + chips + '</div>' +
            '<div class="vu-meter"><span class="vu-meter-fill' + (pct > 85 ? " is-danger" : "") +
            '" style="width:' + Math.min(100, Math.max(0, pct)) + '%"></span></div>' +
            '</div>' +
            '</div>';
    }

    function tabsHtml() {
        var t = [["ops", "Операции"], ["calc", "Калькуляторы"]], out = "";
        if (tabValid(UI.tab) === null) UI.tab = "ops";
        out += '<div class="fin-tabs" role="tablist" aria-label="Разделы финансов">';
        for (var i = 0; i < t.length; i++) {
            var on = UI.tab === t[i][0];
            /* data-fin-act="tab" — ключ к переключению: обработчик клика
               ищет ближайший элемент с data-fin-act, а не с data-fin-tab. */
            out += '<button type="button" role="tab" aria-selected="' + (on ? "true" : "false") + '"' +
                ' class="fin-tab' + (on ? " on" : "") + '" data-fin-act="tab" data-fin-tab="' + t[i][0] + '">' +
                t[i][1] + "</button>";
        }
        out += '</div>';
        return out;
    }

    /* ----------------------------------------------------------------
       Светофор денег.
         зелёный  — на руках больше 30% месячного дохода;
         жёлтый   — 10…30%;
         красный  — меньше 10%.
       Слова важнее цвета: «ДЕНЬГИ ЕСТЬ / НА ИСХОДЕ / ВПРИТЫК» стоят рядом.
       Сравнивать не с чем (нет дохода или баланса) — честно говорим, что
       нужна цифра, а не красим наугад.
       ---------------------------------------------------------------- */
    function moneyLamp(d, ov) {
        if (ov.balance === null) {
            return { tone: "na", word: "НЕТ ЦИФРЫ", text: "Укажи баланс и зарплату, покажу, на что хватает и почему." };
        }
        var inc = num(ov.incomeMonth, 0) || 0;
        var incNow = num(ov.incomeThis, 0) || 0;
        var base = inc > 0 ? inc : incNow;
        if (!(base > 0)) {
            return { tone: "na", word: "БЕЗ ОПОРЫ", text: "Не знаю месячного дохода: запиши зарплату: светофор загорится и всё объяснит." };
        }
        var share = ov.balance / base;
        var pctTxt = Math.max(0, Math.round(share * 100));
        if (ov.balance < 0) {
            return { tone: "bad", word: "МИНУС", text: "Баланс в минусе. Сначала обязательные платежи, новые траты только по списку." };
        }
        if (share >= 0.3) {
            return { tone: "good", word: "ДЕНЬГИ ЕСТЬ", text: "На руках " + pctTxt + "% дохода, запас есть. Держи темп ниже " + rub(ov.perDay === null ? 0 : ov.perDay) + " в день." };
        }
        if (share >= 0.1) {
            return { tone: "mid", word: "ТУГО", text: "Осталось " + pctTxt + "% дохода. Лимит " + rub(ov.perDay === null ? 0 : ov.perDay) + " в день, крупное покупай после зарплаты." };
        }
        return { tone: "bad", word: "ВПРИТЫК", text: "Осталось " + pctTxt + "% дохода, меньше десятой части. Только необходимое, остальное на паузу." };
    }

    /* Три плитки: Баланс · Расход за месяц · Осталось дней.
       У «осталось дней» подпись меняется: до зарплаты или до конца месяца.
       В углу каждой плитки — своя иконка: кошелёк, стрелка расхода,
       календарь зарплаты. Так плитки различаются с одного взгляда. */
    function tilesHtml(d, ov) {
        var lamp = moneyLamp(d, ov);
        var balCls = ov.balance !== null && ov.balance < 0;
        var tiles = '<div class="fin-tiles">';

        tiles += '<div class="fin-tile acc"><div class="k">БАЛАНС</div>' +
            '<div class="v">' + (ov.balance === null ? "нет" : h(rub(ov.balance))) + '</div>' +
            '<div class="s">' + h(lamp.word) + '</div>' +
            '<span class="ic">' + finIco("wallet") + '</span></div>';

        var delta = "";
        if (ov.spentPrev > 0) {
            var diff = ov.spent - ov.spentPrev;
            var pct = Math.round(diff / ov.spentPrev * 100);
            delta = (diff > 0 ? "+" : "") + pct + "% к прошлому";
        } else {
            delta = ov.opsThis ? ov.opsThis + " " + pluralRu(ov.opsThis, "запись", "записи", "записей") : "пока пусто";
        }
        tiles += '<div class="fin-tile"><div class="k">РАСХОД ЗА МЕСЯЦ</div>' +
            '<div class="v">' + h(rub(ov.spent)) + '</div>' +
            '<div class="s' + (ov.spentPrev > 0 && ov.spent > ov.spentPrev ? " bad" : "") + '">' + h(delta) + '</div>' +
            '<span class="ic">' + finIco("expense") + '</span></div>';

        var daysLbl = "ОСТАЛОСЬ ДНЕЙ";
        var daysNum = ov.salaryIn !== null ? ov.salaryIn : ov.daysLeft;
        var daysSub = ov.salaryIn !== null
            ? (ov.salaryIn === 0 ? "зарплата сегодня" : "до зарплаты")
            : "до конца месяца";
        tiles += '<div class="fin-tile"><div class="k">' + daysLbl + '</div>' +
            '<div class="v">' + daysNum + '</div>' +
            '<div class="s">' + h(daysSub) + '</div>' +
            '<span class="ic">' + finIco(ov.salaryIn !== null ? "calendar" : "bars") + '</span></div>';

        tiles += '</div>';

        tiles += '<div class="fin-tlight ' + lamp.tone + '"><span class="dot"></span>' +
            '<span class="tx"><b>' + h(lamp.word) + '.</b> ' + h(lamp.text) + '</span></div>';
        return tiles;
    }

    /* Кольцо «сколько бюджета уже израсходовано».
       Бюджет = то, что было на старте месяца минус обязательные платежи
       (остаётся в месяце, не ушло разово). Если бюджета не посчитать —
       честное «НЕТ ЦИФР» и серое кольцо, а не красивое вранье. */
    function budgetRing(d, ov) {
        /* Бюджет месяца = то, что было на руках в начале месяца. Если баланс
           не задан, берём прогноз по доходам (baseBalance уже считает его). */
        var budget = num(ov.plan && ov.plan.basis, 0);
        if (!(budget > 0)) budget = num(ov.balance, 0);
        if (!(budget > 0)) budget = num(ov.incomeMonth, 0);
        var spent = num(ov.spent, 0) || 0;
        var note, pctText, tone;
        if (!(budget > 0)) {
            pctText = "нет";
            tone = "na";
            note = "Укажи баланс или зарплату: кольцо покажет, сколько месяца уже потрачено.";
        } else {
            var pct = Math.round(spent / budget * 100);
            pctText = pct + "%";
            tone = pct >= 90 ? "bad" : (pct >= 70 ? "mid" : "good");
            var rest = Math.round((budget - spent) * 100) / 100;
            note = rest >= 0
                ? "Потрачено " + rub(spent) + " из " + rub(budget) + ", осталось " + rub(rest)
                : "Потрачено " + rub(spent) + " из " + rub(budget) + ", перерасход " + rub(-rest);
        }
        var ringHtml = finRing(budget > 0 ? Math.min(100, spent / budget * 100) : 0, {
            size: 84,
            stroke: 8,
            tone: tone,
            pctText: pctText,
            label: ""
        });
        var out = '<div class="fin-ring-row">';
        if (ringHtml) out += '<span class="rs">' + ringHtml + '</span>';
        else out += '<span class="rs">' + finIco("ring", "fu-ic-lg") + '</span>';
        out += '<div class="rt"><div class="rk">Бюджет месяца израсходован</div>' +
            '<div class="rv">' + h(pctText) + '</div>' +
            '<div class="rnote">' + h(note) + '</div></div>';
        out += '</div>';
        return out;
    }

    /* Полоса «куда ушли деньги»: топ-3 крупно, остальное — по кнопке.
       Вся статистика месяца в одну полоску: один взгляд, никакой таблицы. */
    function catsHtml(d, ov, total, cats) {
        var out = '<div class="fin-card"><div class="fin-bal-lbl">Куда ушли деньги · ' + h(monthName(todayParts().m)) + '</div>';
        out += '<div class="fin-stack">';
        for (var i = 0; i < cats.length; i++) {
            var w = total > 0 ? Math.max(1, Math.round(cats[i].sum / total * 1000) / 10) : 0;
            out += '<i style="width:' + w + '%;background:' + catColor(cats[i].id) + '"></i>';
        }
        out += '</div>';

        var shown = UI.catsOpen ? cats.length : Math.min(cats.length, 3);
        for (i = 0; i < shown; i++) {
            var c = cats[i], share = total > 0 ? Math.round(c.sum / total * 100) : 0;
            out += '<div class="fin-cat' + (i === 0 ? " big" : "") + '">' +
                '<span class="d" style="background:' + catColor(c.id) + '"></span>' +
                '<span class="n">' + h(catName(c.id)) + '<small>' + share + '%</small></span>' +
                '<span class="m">' + h(rub(c.sum)) + '</span>' +
                '<span class="bar"><i style="width:' + Math.max(1, share) + '%;background:' + catColor(c.id) + '"></i></span>' +
                '</div>';
        }
        /* «показать все N» — даже когда видны все три: список открывает
           проценты и суммы, а не прячет. Кнопка просто становится
           переключателем «свернуть». */
        out += '<button type="button" class="fin-more" data-fin-act="cats">' +
            (UI.catsOpen ? "СВЕРНУТЬ" : "ПОКАЗАТЬ ВСЕ \u00B7 " + cats.length) + '</button>';
        out += '<div class="fin-note">Средний чек ' + h(rub(ov.avgCheck)) + ' · в день ~' + h(rub(ov.avgDay)) + ' · операций ' + ov.opsThis + '.</div>';
        out += monthTrendHtml(d);
        out += '</div>';
        return out;
    }

    /* Баланс больше не отдельная гора карточек — это три плитки и одна
       строка источника. Баланс и зарплату правим маленькими кнопками. */
    function balanceCard(d, ov) {
        var bal = ov.balance;
        var src = ov.balanceSource === "explicit" ? "баланс указан вручную"
            : (ov.balanceSource === "forecast" ? "прогноз по доходам и тратам"
                : "баланс не задан, траты не списываются");
        var out = tilesHtml(d, ov);
        out += '<div class="fin-row" style="border-bottom:0"><span class="l" style="color:var(--ash)">' + h(src) + '</span>' +
            '<span class="r"><button type="button" class="fin-btn mini" data-fin-act="edit-balance">БАЛАНС</button> ' +
            '<button type="button" class="fin-btn mini" data-fin-act="edit-salary">ЗАРПЛАТА</button></span></div>';
        out += (UI.balanceOpen ? balanceForm(d) : "");
        out += (UI.salaryOpen ? salaryForm(d) : "");
        return out;
    }

    function balanceForm() {
        var d = data();
        return '<div class="fin-card">' +
            '<div class="fin-fld"><label>Сколько денег есть сейчас</label>' +
            '<input class="fin-input" id="fin-bal-input" type="text" inputmode="decimal" placeholder="например, 45000" value="' +
            h(d.balance === null ? "" : String(d.balance)) + '"></div>' +
            '<div class="fin-g2"><button type="button" class="fin-btn amber" data-fin-act="save-balance">СОХРАНИТЬ</button>' +
            '<button type="button" class="fin-btn" data-fin-act="close-balance">ОТМЕНА</button></div>' +
            '<div class="fin-note">Баланс задаёт стартовую точку. Доход прибавляется, трата вычитается, если баланс задан.</div></div>';
    }

    function salaryForm(d) {
        return '<div class="fin-card">' +
            '<div class="fin-note">Зарплата нужна для «дней до зарплаты» и безопасного лимита на день.</div>' +
            '<div class="fin-g2" style="margin-top:6px">' +
            '<div class="fin-fld"><label>Сумма</label><input class="fin-input" id="fin-salary-sum" type="text" inputmode="decimal" placeholder="60000" value="' + h(d.monthIncome === null ? "" : String(d.monthIncome)) + '"></div>' +
            '<div class="fin-fld"><label>День месяца</label><input class="fin-input" id="fin-salary-day" type="text" inputmode="numeric" placeholder="10" value="' + h(d.salaryDay === null ? "" : String(d.salaryDay)) + '"></div>' +
            '</div>' +
            '<div class="fin-g2"><button type="button" class="fin-btn amber" data-fin-act="save-salary">СОХРАНИТЬ</button>' +
            '<button type="button" class="fin-btn" data-fin-act="close-salary">ОТМЕНА</button></div></div>';
    }

    /* Первый экран — ответ на четыре вопроса, по одной карточке на вопрос:
       1) сколько у меня денег (плитки + светофор);
       2) куда ушли деньги (полоса категорий);
       3) что сделать прямо сейчас (до 3 советов);
       4) мои операции (последние дни + кнопка «добавить трату»).
       Всё остальное — за кнопками «показать все», чтобы не громоздить. */
    function summaryHtml(d, ov) {
        var out = "";
        out += balanceCard(d, ov);
        /* Кольцо — сразу под плитками: «сколько бюджета уже съедено» важнее
           любых списков, и видно его с первого взгляда. */
        out += budgetRing(d, ov);

        /* Советы — раньше статистики: вопрос «что делать прямо сейчас»
           важнее ответа «куда ушли», а категории и траты остаются ниже. */
        out += '<div class="fin-card"><div class="fin-bal-lbl" style="color:var(--amber)">ЧТО СДЕЛАТЬ ПРЯМО СЕЙЧАС</div>';
        var adv = advice("expense");
        var amountVal = UI.form.amount || "";
        out += '<div id="fin-advice-box">' + adviceHtml(adv) + '</div>';
        out += '<button type="button" class="fin-more" data-fin-act="ask-toggle">' +
            (UI.form.askOpen ? "СВЕРНУТЬ РАСЧЁТ" : "РАСПРЕДЕЛИТЬ СУММУ") + '</button>';
        if (UI.form.askOpen) {
            out += '<div class="fin-fld"><label>Сколько хочешь распределить</label>' +
                '<input class="fin-input" id="fin-ask-amount" type="text" inputmode="decimal" placeholder="пусто, посчитаю остаток" value="' + h(amountVal) + '"></div>';
            out += '<button type="button" class="fin-btn amber full" id="fin-advice-btn" data-fin-act="advice">РАССЧИТАТЬ</button>';
        }
        out += '<div class="fin-note">Ориентир по твоим записям за 30/90 дней, без инвестсоветов.</div>';
        out += '</div>';

        var curExp = expensesOf(monthOps(d.ops, ov.key));
        var total = sumOf(curExp);
        var cats = curExp.length ? byCat(curExp) : [];
        out += cats.length
            ? catsHtml(d, ov, total, cats)
            : '<div class="fin-card"><div class="fin-bal-lbl">Куда ушли деньги · ' + h(monthName(todayParts().m)) + '</div>' +
              '<div class="fin-empty">Трат за месяц нет. Запиши пару трат: покажу, куда уходит больше всего.</div></div>';

        out += opsPreviewHtml(d);
        out += listsHtml(d, ov);
        return out;
    }

    /* «Мои операции»: крупная кнопка всегда на виду + последние дни.
       Форма открывается по кнопке и не занимает пол-экрана, пока не нужна. */
    function opsPreviewHtml(d) {
        var out = '<div class="fin-card"><div class="fin-bal-lbl">МОИ ОПЕРАЦИИ</div>';
        if (!UI.openForm) {
            out += '<button type="button" class="fin-addbig" data-fin-act="open-form">+ ДОБАВИТЬ ТРАТУ</button>';
        } else {
            out += '<button type="button" class="fin-addbig" data-fin-act="open-form">СВЕРНУТЬ ФОРМУ</button>';
            out += opFormHtml(d);
        }
        if (!d.ops.length) {
            out += '<div class="fin-empty">Пока ни одной траты. Первая включит статистику и советник.</div>';
        } else {
            var list = d.ops.slice().sort(function (a, b) {
                var x = String(a.date) + String(a.id), y = String(b.date) + String(b.id);
                return x < y ? 1 : (x > y ? -1 : 0);
            });
            var limit = UI.listsOpen ? list.length : 6;
            var lastDay = "", shown = 0, i;
            for (i = 0; i < list.length && shown < limit; i++) {
                var o = list[i];
                var mm = catMetaWith(o.cat, d.custom);
                var nm = mm ? mm.name : "Прочее";
                if (o.date !== lastDay) {
                    lastDay = o.date;
                    out += '<div class="fin-day"><span>' + h(dayLabel(o.date)) + '</span>' +
                        '<b>' + h(daySum(list, o.date)) + '</b></div>';
                }
                out += '<div class="fin-op" data-id="' + h(o.id) + '">' +
                    '<span class="ic ' + (o.kind === "income" ? "i" : "e") + '">' + finCatIco(o.cat) + '</span>' +
                    '<div class="body"><div class="nm">' + h(nm) + (o.note ? ' · ' + h(o.note) : '') + '</div>' +
                    '<div class="sub">' + h(o.date) + '</div></div>' +
                    '<div class="amt ' + (o.kind === "income" ? "i" : "e") + '">' + (o.kind === "income" ? "+" : "\u2212") + h(fmt(o.amount)) + '</div>' +
                    (UI.confirmDel === o.id
                        ? '<button type="button" class="fin-del" data-fin-act="del-op-yes" data-id="' + h(o.id) + '" title="Точно удалить">✓</button>' +
                          '<button type="button" class="fin-del" data-fin-act="del-op-no" title="Отмена">×</button>'
                        : '<button type="button" class="fin-del" data-fin-act="del-op" data-id="' + h(o.id) + '" title="Удалить">×</button>') +
                    '</div>';
                shown++;
            }
            if (list.length > 6) {
                out += '<button type="button" class="fin-more" data-fin-act="lists">' +
                    (UI.listsOpen ? "СВЕРНУТЬ" : "ВСЕ ОПЕРАЦИИ · " + list.length) + '</button>';
            }
        }
        out += '</div>';
        return out;
    }

    function dayLabel(iso) {
        var s = String(iso || "");
        if (s === todayIso()) return "Сегодня";
        var y = new Date(Date.now() - 86400000);
        var ys = y.getFullYear() + "-" + pad2(y.getMonth() + 1) + "-" + pad2(y.getDate());
        if (s === ys) return "Вчера";
        return s.slice(8, 10) + "." + s.slice(5, 7) + "." + s.slice(0, 4);
    }

    function daySum(list, date) {
        var sum = 0, i, o;
        for (i = 0; i < list.length; i++) {
            o = list[i];
            if (o.date !== date) continue;
            if (o.kind === "income") sum += o.amount; else sum -= o.amount;
        }
        return (sum >= 0 ? "+" : "\u2212") + rub(Math.abs(Math.round(sum * 100) / 100));
    }

    /* Регулярные платежи и месяцы/статистика — свёрнуты, чтобы обзор
       оставался коротким. Всё «подробнее» живёт здесь. */
    function listsHtml(d, ov) {
        var out = '<button type="button" class="fin-more" data-fin-act="months">' +
            (UI.monthsOpen ? "СВЕРНУТЬ СТАТИСТИКУ" : "ПОДРОБНЕЕ · СТАТИСТИКА И МЕСЯЦЫ") + '</button>';
        if (UI.monthsOpen) {
            out += statsHtml(d, ov);
            out += recurHtml(d);
        }
        return out;
    }

    function statsHtml(d, ov) {
        var out = '<div class="fin-card"><div class="fin-bal-lbl">Статистика</div>';
        var curExp = expensesOf(monthOps(d.ops, ov.key));
        var total = sumOf(curExp);
        if (!curExp.length) {
            out += '<div class="fin-empty">Запиши траты: покажу графики по категориям и месяцам.</div></div>';
            return out;
        }
        var cats = byCat(curExp);
        out += '<div class="fin-row"><span class="l">Самая дорогая категория</span><span class="r">' + h(catName(cats[0].id)) + ' · ' + h(rub(cats[0].sum)) + '</span></div>';
        out += '<div class="fin-row"><span class="l">Средний чек</span><span class="r">' + h(rub(ov.avgCheck)) + '</span></div>';
        out += '<div class="fin-row"><span class="l">В день в среднем</span><span class="r">' + h(rub(ov.avgDay)) + '</span></div>';
        out += '<div class="fin-row"><span class="l">Операций за месяц</span><span class="r">' + ov.opsThis + '</span></div>';
        out += '<div class="fin-row"><span class="l">Доходы за месяц</span><span class="r ok">' + h(rub(ov.incomeThis)) + '</span></div>';
        out += monthTrendHtml(d);

        var keys = lastKeys(6), vals = [], k, ops, sp;
        for (k = 0; k < keys.length; k++) {
            ops = monthOps(d.ops, keys[k]);
            sp = sumOf(expensesOf(ops));
            vals.push(sp);
        }
        out += '<div class="fin-sec">траты по месяцам</div>' + bars(keys, vals);
        out += '<div class="fin-note">Справа текущий месяц, он ещё неполный.</div>';
        out += '</div>';
        return out;
    }

    /* Прирост или падение: текущий месяц vs тот же отрезок прошлого месяца.
       Сравниваем «до сегодняшнего дня», чтобы неполный месяц не выглядел
       дешевле полного. */
    function monthTrendHtml(d) {
        var p = todayParts();
        var key = currentKey(), pk = prevKey(key);
        var until = p.d;
        var cur = 0, prev = 0, i, o;
        for (i = 0; i < d.ops.length; i++) {
            o = d.ops[i];
            if (o.kind !== "expense") continue;
            var day = Number(o.date.slice(8, 10));
            if (!isFinite(day) || day > until) continue;
            var k = o.date.slice(0, 7);
            if (k === key) cur += o.amount;
            else if (k === pk) prev += o.amount;
        }
        cur = Math.round(cur * 100) / 100;
        prev = Math.round(prev * 100) / 100;
        if (!(prev > 0)) {
            return '<div class="fin-row"><span class="l">Рост к прошлому месяцу</span><span class="r">нет данных</span></div>';
        }
        var diff = Math.round((cur - prev) * 100) / 100;
        var pct = Math.round(diff / prev * 100);
        var up = diff > 0;
        return '<div class="fin-row"><span class="l">По эту дату прошлого месяца</span><span class="r">' + h(rub(prev)) + '</span></div>' +
            '<div class="fin-row"><span class="l">Прирост / падение</span><span class="r ' + (up ? "bad" : "ok") + '">' +
            (up ? "+" : "") + h(rub(diff)) + ' · ' + (up ? "+" : "") + pct + '%</span></div>';
    }

    function recurHtml(d) {
        var key = currentKey();
        var list = recurForMonth(d, key);
        var out = '<div class="fin-card"><div class="fin-bal-lbl">Регулярные платежи</div>';
        if (!list.length) {
            out += '<div class="fin-note" style="margin-top:6px">Регулярных платежей нет. Добавь аренду и подписки: они уйдут в «обязательные» и в дневной лимит.</div>';
        }
        for (var i = 0; i < list.length; i++) {
            var r = list[i];
            var soon = !r.paid && r.day <= todayParts().d;
            out += '<div class="fin-row"><span class="l">' +
                '<span class="fin-dot" style="background:' + (r.paid ? "#8fbf9f" : (soon ? "var(--danger)" : "var(--amber-dim)")) + '"></span>' +
                h(r.name) + ' · ' + r.day + '-го' + (r.paid ? " · оплачено" : (soon ? " · срок!" : "")) + '</span>' +
                '<span class="r">' + h(rub(r.amount)) + '</span></div>';
            out += '<div style="display:flex;gap:6px;margin:4px 0 8px">' +
                (r.paid ? '<button type="button" class="fin-btn mini" data-fin-act="unpay-recur" data-id="' + h(r.id) + '">ВЕРНУТЬ</button>'
                    : '<button type="button" class="fin-btn mini" data-fin-act="pay-recur" data-id="' + h(r.id) + '">ОПЛАЧЕНО</button>') +
                '<button type="button" class="fin-btn mini danger" data-fin-act="del-recur" data-id="' + h(r.id) + '">УДАЛИТЬ</button></div>';
        }
        out += '<div class="fin-sec">добавить платёж</div>' +
            '<div class="fin-fld"><input class="fin-input" id="fin-recur-name" type="text" maxlength="40" placeholder="Название: аренда, подписка…"></div>' +
            '<div class="fin-g2">' +
            '<div class="fin-fld"><label>Сумма</label><input class="fin-input" id="fin-recur-sum" type="text" inputmode="decimal" placeholder="15000"></div>' +
            '<div class="fin-fld"><label>День месяца</label><input class="fin-input" id="fin-recur-day" type="text" inputmode="numeric" placeholder="5"></div>' +
            '</div>' +
            '<button type="button" class="fin-btn full" data-fin-act="add-recur">ДОБАВИТЬ ПЛАТЁЖ</button>';
        out += '</div>';
        return out;
    }

    /* Форма «новая трата/доход». Одна и та же на обзоре (по кнопке) и на
       вкладке операций, поэтому вынесена в отдельную функцию. */
    function opFormHtml(d) {
        var out = '';
        var cats = expenseCats(d.custom);
        out += '<div class="fin-chips">' +
            '<button type="button" class="fin-chip exp' + (UI.kind === "expense" ? " on" : "") + '" data-fin-act="kind" data-kind="expense">Трата</button>' +
            '<button type="button" class="fin-chip inc' + (UI.kind === "income" ? " on" : "") + '" data-fin-act="kind" data-kind="income">Доход</button>' +
            '</div>';
        out += '<div class="fin-g2">' +
            '<div class="fin-fld"><label>Сумма</label><input class="fin-input" id="fin-sum" type="text" inputmode="decimal" placeholder="0" value="' + h(UI.form.amount) + '"></div>' +
            '<div class="fin-fld"><label>Дата</label><input class="fin-input" id="fin-date" type="text" inputmode="numeric" placeholder="' + h(todayIso()) + '" value="' + h(UI.form.date || todayIso()) + '"></div>' +
            '</div>';
        out += '<div class="fin-fld"><label>Категория</label><div class="fin-chips" id="fin-cats">';
        var list = UI.kind === "income" ? INCOME : cats;
        for (var i = 0; i < list.length; i++) {
            var cid = list[i].id;
            out += '<button type="button" class="fin-chip' + (UI.cat === cid ? " on" : "") + '" data-fin-act="cat" data-cat="' + h(cid) + '">' + h(list[i].name) + '</button>';
        }
        out += '</div></div>';
        out += '<div class="fin-fld"><label>Заметка</label><input class="fin-input" id="fin-note" type="text" maxlength="120" placeholder="необязательно" value="' + h(UI.form.note) + '"></div>';
        out += '<button type="button" class="fin-btn amber full" data-fin-act="add-op">Записать</button>';
        out += '<div class="fin-note">Сумму пиши как «1 500», «1,5к» или «2к». Минус и буквы не пройдут.</div>';
        return out;
    }

    function opsHtml(d, ov) {
        var out = '';
        var i;

        /* форма "новая операция" — на этой вкладке она главная, поэтому открыта */
        out += '<div class="fin-card"><div class="fin-bal-lbl">' + (UI.kind === "income" ? "Новый доход" : "Новая трата") + '</div>';
        out += opFormHtml(d);
        out += '</div>';

        /* свои категории */
        out += '<div class="fin-card"><div class="fin-bal-lbl">Своя категория трат</div>' +
            '<div class="fin-g2" style="margin-top:6px"><input class="fin-input" id="fin-newcat" type="text" maxlength="40" placeholder="например, Хобби">' +
            '<button type="button" class="fin-btn" data-fin-act="add-cat">Добавить</button></div>';
        if (d.custom.length) {
            out += '<div style="margin-top:8px">';
            for (i = 0; i < d.custom.length; i++) {
                out += '<div class="fin-row"><span class="l">' + h(d.custom[i].name) + '</span>' +
                    '<button type="button" class="fin-del" data-fin-act="del-cat" data-id="' + h(d.custom[i].id) + '">×</button></div>';
            }
            out += '</div>';
        }
        out += '</div>';

        /* история — по дням, компактно */
        out += '<div class="fin-card"><div class="fin-bal-lbl">История · ' + d.ops.length + ' ' + pluralRu(d.ops.length, "запись", "записи", "записей") + '</div>';
        if (!d.ops.length) {
            out += '<div class="vu-empty vu-empty-sm"><span class="vu-empty-art">' + finEmptyArt() +
                '</span><p>Здесь пусто. Запиши первую трату, и начнутся статистика и советник.</p></div>';
        } else {
            var sorted = d.ops.slice().sort(function (a, b) {
                var x = String(a.date) + String(a.id), y = String(b.date) + String(b.id);
                return x < y ? 1 : (x > y ? -1 : 0);
            });
            var shown = sorted.slice(0, 30);
            var lastDay = "";
            for (i = 0; i < shown.length; i++) {
                var o = shown[i];
                var mm = catMetaWith(o.cat, d.custom);
                var nm = mm ? mm.name : "Прочее";
                if (o.date !== lastDay) {
                    lastDay = o.date;
                    out += '<div class="fin-day"><span>' + h(dayLabel(o.date)) + '</span><b>' + h(daySum(sorted, o.date)) + '</b></div>';
                }
                out += '<div class="fin-op" data-id="' + h(o.id) + '">' +
                    '<span class="ic ' + (o.kind === "income" ? "i" : "e") + '">' + finCatIco(o.cat) + '</span>' +
                    '<div class="body"><div class="nm">' + h(nm) + (o.note ? ' · ' + h(o.note) : '') + '</div>' +
                    '<div class="sub">' + h(o.date) + '</div></div>' +
                    '<div class="amt ' + (o.kind === "income" ? "i" : "e") + '">' + (o.kind === "income" ? "+" : "\u2212") + h(fmt(o.amount)) + '</div>' +
                    (UI.confirmDel === o.id
                        ? '<button type="button" class="fin-del" data-fin-act="del-op-yes" data-id="' + h(o.id) + '" title="Точно удалить">✓</button>' +
                          '<button type="button" class="fin-del" data-fin-act="del-op-no" title="Отмена">×</button>'
                        : '<button type="button" class="fin-del" data-fin-act="del-op" data-id="' + h(o.id) + '" title="Удалить">×</button>') +
                    '</div>';
            }
            if (d.ops.length > 30) out += '<div class="fin-note">Показаны последние 30 из ' + d.ops.length + '.</div>';
        }
        out += '</div>';
        return out;
    }

    var CALCS = [
        { id: "runway", name: "Хватит ли до зарплаты" },
        { id: "goal", name: "Копилка цели" },
        { id: "loan", name: "Кредит / рассрочка" },
        { id: "habit", name: "Сколько стоит привычка" },
        { id: "inflation", name: "Инфляция и вклад" }
    ];

    var CALC_DEFS = {
        runway: [
            { k: "money", lbl: "Денег сейчас, ₽", ph: "30000", t: "dec" },
            { k: "days", lbl: "Дней до зарплаты", ph: "12", t: "num" },
            { k: "perDay", lbl: "Трачу в день, ₽", ph: "1200", t: "dec" },
            { k: "extra", lbl: "Обязательные расходы, ₽", ph: "5000", t: "dec" }
        ],
        goal: [
            { k: "target", lbl: "Цель, ₽", ph: "120000", t: "dec" },
            { k: "have", lbl: "Уже отложено, ₽", ph: "20000", t: "dec" },
            { k: "months", lbl: "За сколько месяцев", ph: "12", t: "num" }
        ],
        loan: [
            { k: "amount", lbl: "Сумма, ₽", ph: "80000", t: "dec" },
            { k: "rate", lbl: "Ставка, % годовых", ph: "19", t: "dec" },
            { k: "months", lbl: "Срок, месяцев", ph: "12", t: "num" }
        ],
        habit: [
            { k: "price", lbl: "Цена за раз, ₽", ph: "250", t: "dec" },
            { k: "count", lbl: "Раз за раз", ph: "1", t: "num" },
            { k: "freq", lbl: "Как часто", t: "freq" }
        ],
        inflation: [
            { k: "amount", lbl: "Сумма, ₽", ph: "100000", t: "dec" },
            { k: "years", lbl: "Срок, лет", ph: "5", t: "dec" },
            { k: "rate", lbl: "Ставка вклада, %", ph: "12", t: "dec" },
            { k: "inflation", lbl: "Инфляция, % в год", ph: "8", t: "dec" }
        ]
    };

    var FREQ = [["daily", "Каждый день"], ["weekday", "По будням"], ["weekly", "Раз в неделю"], ["twice", "За неделю 2 раза"], ["monthly", "Раз в месяц"]];

    function calcForm() {
        var defs = CALC_DEFS[UI.calc] || CALC_DEFS.runway;
        var inp = UI.calcInput[UI.calc] || {};
        var out = '<div class="fin-chips" style="margin-bottom:8px">';
        for (var i = 0; i < CALCS.length; i++) {
            out += '<button type="button" class="fin-chip fin-calc-ic' + (UI.calc === CALCS[i].id ? " on" : "") + '" data-fin-act="calc-sel" data-calc="' + CALCS[i].id + '">' +
                finCalcIco(CALCS[i].id) + '<span>' + CALCS[i].name + '</span></button>';
        }
        out += '</div>';
        out += '<div class="fin-card">';
        for (i = 0; i < defs.length; i++) {
            var f = defs[i];
            var v = inp[f.k] === undefined ? "" : String(inp[f.k]);
            if (f.t === "freq") {
                out += '<div class="fin-fld"><label>' + h(f.lbl) + '</label><div class="fin-chips">';
                for (var j = 0; j < FREQ.length; j++) {
                    out += '<button type="button" class="fin-chip' + ((inp.freq || "daily") === FREQ[j][0] ? " on" : "") +
                        '" data-fin-act="calc-freq" data-freq="' + FREQ[j][0] + '">' + FREQ[j][1] + '</button>';
                }
                out += '</div></div>';
            } else {
                out += '<div class="fin-fld"><label>' + h(f.lbl) + '</label><input class="fin-input" id="fin-calc-' + h(f.k) + '" type="text" inputmode="' +
                    (f.t === "num" ? "numeric" : "decimal") + '" data-fin-calc="' + h(f.k) + '" placeholder="' + h(f.ph || "") + '" value="' + h(v) + '"></div>';
            }
        }
        out += '<button type="button" class="fin-btn amber full" data-fin-act="calc-run">Посчитать</button>';
        out += calcResultHtml();
        out += '</div>';

        /* цель с общим состоянием */
        out += '<div class="fin-card"><div class="fin-bal-lbl">Цель для советника</div>' +
            '<div class="fin-g2" style="margin-top:6px">' +
            '<div class="fin-fld"><label>Название</label><input class="fin-input" id="fin-goal-name" type="text" maxlength="60" value="' + h(data().goal.name) + '"></div>' +
            '<div class="fin-fld"><label>Сумма, ₽</label><input class="fin-input" id="fin-goal-sum" type="text" inputmode="decimal" value="' + h(data().goal.target ? String(data().goal.target) : "") + '"></div>' +
            '</div><button type="button" class="fin-btn full" data-fin-act="save-goal">Сохранить цель</button>' +
            '<div class="fin-note">Цель берут калькулятор копилки и советник: «10% дохода → когда наберёшь».</div></div>';
        return out;
    }

    function calcResultHtml() {
        var r = UI.calcResult;
        if (!r) return '';
        if (!r.ok) return '<div class="fin-result"><span class="err">' + h(r.err || "Ошибка расчёта.") + '</span></div>';
        var c = UI.calc;
        if (c === "runway") {
            return '<div class="fin-result"><div class="big">' + (r.fits ? "ХВАТИТ" : "НЕ ХВАТИТ") + '</div>' +
                '<div>' + h(r.verdict) + '</div>' +
                '<div class="why">До зарплаты можно тратить до ' + h(rub(r.maxPerDay)) + ' в день. ' + h(r.advice) + '</div></div>';
        }
        if (c === "goal") {
            return '<div class="fin-result"><div class="big">' + h(rub(r.perMonth)) + ' / мес</div>' +
                '<div>' + h(r.verdict) + '</div>' +
                '<div class="why">Это ' + h(rub(r.perWeek)) + ' в неделю или ' + h(rub(r.perDay)) + ' в день. Осталось собрать ' + h(rub(r.rest)) + '.</div></div>';
        }
        if (c === "loan") {
            return '<div class="fin-result"><div class="big">' + h(rub(r.payment)) + ' / мес</div>' +
                '<div>' + h(r.verdict) + '</div>' +
                '<div class="why">' + h(r.advice) + ' Переплата по формуле аннуитета: ' + h(rub(r.over)) + '.</div></div>';
        }
        if (c === "habit") {
            return '<div class="fin-result"><div class="big">' + h(rub(r.month)) + ' / мес</div>' +
                '<div>' + h(r.verdict) + '</div><div class="why">' + h(r.advice) + '</div></div>';
        }
        if (c === "inflation") {
            return '<div class="fin-result"><div class="big">' + h(rub(r.real)) + '</div>' +
                '<div>' + h(r.verdict) + '</div>' +
                '<div class="why">' + h(r.advice) + ' Чтобы купить то же, что сейчас за эту сумму, через срок нужно будет ' + h(rub(r.sameBasket)) + '.</div></div>';
        }
        return '';
    }

    function buildHtml() {
        /* порядок восстановления важен: сначала вкладка из state, потом
           buildHtml() — тогда первый же кадр совпадает с тем, что человек
           оставил в прошлый раз. */
        restartTab();
        var d = data();
        var ov = overview(d);
        var out = '<div class="fin-wrap">';
        /* Заголовок раздела: деньги — самостоятельный экран, соседняя
           секция про питание к нему отношения не имеет. */
        out += '<div class="fin-head"><div class="fin-head-k">' + finIco("envelope", "fu-ic-lg") +
            '<span>ФИНАНСЫ</span></div>' +
            '<div class="fin-head-s">деньги: баланс, траты, цели и расчёты</div></div>';
        out += '<div class="fin-priv"><b>\u25CF</b><span>Всё хранится только здесь</span></div>';
        out += tabsHtml();
        /* Компактная аналитика (п.13): расход/доход за месяц одной карточкой.
           Стоит над вкладкой, поэтому видна и в «Операциях», и в «Калькуляторах». */
        out += heroHtml(ov, d);
        if (UI.tab === "calc") out += calcHtml();
        else out += opsHtml(d, ov);
        out += '</div>';
        return out;
    }

    /* Синхронизация UI.tab со state. Название нейтральное: вкладка — это
       состояние экрана, а не что-то ещё. */
    function restartTab() {
        restoreTab();
    }

    /* Калькуляторы — отдельная вкладка со своими подписями, чтобы обзор
       оставался коротким. */
    function calcHtml() {
        var out = '<div class="fin-card"><div class="fin-bal-lbl">Калькуляторы</div>' +
            '<div class="fin-note" style="margin-top:4px">Выбери вопрос: посчитаю ответ по твоим цифрам.</div></div>';
        out += calcForm();
        return out;
    }

    /* =================================================================
       11. РЕНДЕР
       ================================================================= */

    /* Рисуем только в СВОЮ панель #finance-panel.

       Раньше здесь была «страховка»: если в секции #view-finance не видно
       fin-wrap, писать разметку в саму секцию. Секция общая со вторым
       блоком той же вкладки, поэтому такая запись стирала его разметку —
       теперь: нет панели — создаём её в секции, но саму секцию никогда
       не перезаписываем. */
    function render() {
        try { injectCss(); } catch (e0) {}
        var html;
        try {
            html = buildHtml();
        } catch (e) {
            html = '<div class="fin-wrap"><div class="fin-card"><div class="fin-empty">Раздел не построился. Данные целы, просто перезагрузи приложение.</div></div></div>';
        }
        var ok = false;
        var p = null;
        try { p = getPanel(); } catch (e0) {}
        if (!p) { try { ok = ensurePanel(); } catch (e1) {} p = DOM.panel || getPanel(); }
        try {
            if (p && typeof p === "object") {
                try { p.innerHTML = html; ok = true; } catch (e2) {}
            }
        } catch (e3) {}
        /* если секция осталась без панели — создаём панель,
           но пишем только в панель, а не в секцию */
        if (!ok) {
            try {
                var sec = byId("view-finance");
                if (sec && typeof document !== "undefined" && document && typeof document.createElement === "function") {
                    var el = document.createElement("div");
                    el.id = "finance-panel";
                    if (typeof sec.appendChild === "function") sec.appendChild(el);
                    try { el.innerHTML = html; ok = true; } catch (e5) {}
                    DOM.panel = el;
                    bind();
                }
            } catch (e4) {}
        }
        /* Подписка на панель восстанавливается после каждой перерисовки:
           если innerHTML заменили на другом контейнере, событие клика всё
           равно дойдёт до самого #finance-panel. */
        try { if (!bind()) hookDocClicks(); } catch (e6) {}
        try { ensureDelegate(); } catch (e7) {}
        return ok;
    }

    /* --- сохранение полей формы перед перерисовкой ------------------- */

    function readField(id) {
        var el = byId(id);
        if (!el) return null;
        try { return el.value === undefined || el.value === null ? "" : String(el.value); } catch (e) { return null; }
    }

    function rememberForm() {
        var v;
        v = readField("fin-sum"); if (v !== null) UI.form.amount = v;
        v = readField("fin-date"); if (v !== null && v) UI.form.date = v;
        v = readField("fin-note"); if (v !== null) UI.form.note = v;
        v = readField("fin-ask-amount"); if (v !== null) UI.form.amount = v;
        var seen = saveCalcInput();
        return seen;
    }

    function saveCalcInput() {
        var defs = CALC_DEFS[UI.calc] || [], i, cur = {}, any = false;
        for (i = 0; i < defs.length; i++) {
            if (defs[i].t === "freq") continue;
            var x = readField("fin-calc-" + defs[i].k);
            if (x !== null) { cur[defs[i].k] = x; any = true; }
        }
        if (any) {
            var prev = UI.calcInput[UI.calc] || {};
            if (prev.freq) cur.freq = prev.freq;
            UI.calcInput[UI.calc] = cur;
        }
    }

    /* =================================================================
       12. ДЕЙСТВИЯ
       ================================================================= */

    function attrOf(t, name) {
        try { return (t && t.getAttribute) ? t.getAttribute(name) : null; } catch (e) { return null; }
    }

    function closest(c) {
        var cur = c.target, guard = 0;
        while (cur && guard < 8) {
            if (cur.getAttribute) {
                var a = attrOf(cur, "data-fin-act");
                if (a) return cur;
            }
            cur = cur.parentNode;
            guard++;
        }
        return null;
    }

    function ensureCatValid() {
        var d = data();
        if (UI.kind === "income") {
            if (!INCOME.some(function (x) { return x.id === UI.cat; })) UI.cat = "salary";
        } else {
            var list = expenseCats(d.custom);
            var ok = false;
            for (var i = 0; i < list.length; i++) if (list[i].id === UI.cat) ok = true;
            if (!ok) UI.cat = "food";
        }
    }

    function onAct(act, t) {
        var d = data(), r;
        switch (act) {
            case "tab":
                rememberForm();
        UI.tab = tabValid(attrOf(t, "data-fin-tab")) || "ops";
                saveTab();
                click(520); break;

            /* --- переключатели «показать все» / «подробнее» ---------------- */
            case "open-form":
                rememberForm();
                UI.openForm = !UI.openForm; click(420); break;
            case "close-form":
                UI.openForm = false; click(400); break;
            case "cats":
                UI.catsOpen = !UI.catsOpen; click(400); break;
            case "adv-more-all":
                rememberForm();
                UI.adviceOpen = !UI.adviceOpen; click(400); break;
            case "adv-more": {
                rememberForm();
                var ai = Math.round(num(attrOf(t, "data-i"), -1));
                if (ai >= 0) UI.advDetails[ai] = !UI.advDetails[ai];
                click(360); break;
            }
            case "months":
                UI.monthsOpen = !UI.monthsOpen; click(400); break;
            case "lists":
                UI.listsOpen = !UI.listsOpen; click(400); break;

            case "kind":
                rememberForm();
                UI.kind = attrOf(t, "data-kind") === "income" ? "income" : "expense";
                UI.cat = UI.kind === "income" ? "salary" : "food";
                click(480); break;
            case "cat":
                UI.cat = safeId(attrOf(t, "data-cat")) || "other";
                click(440); break;

            case "edit-balance": UI.balanceOpen = true; UI.salaryOpen = false; click(460); break;
            case "close-balance": UI.balanceOpen = false; click(400); break;
            case "save-balance":
                d = data();
                var bv = readField("fin-bal-input");
                if (bv === null || bv.trim() === "") {
                    d.balance = null;
                    toast("Баланс сброшен");
                } else {
                    var bn = parseMoneyInput(bv);
                    if (bn === null) { toast("Баланс должен быть числом не меньше нуля"); break; }
                    d.balance = bn;
                    toast("Баланс записан");
                }
                UI.balanceOpen = false; commit(); break;
            case "edit-salary": UI.salaryOpen = true; UI.balanceOpen = false; click(460); break;
            case "close-salary": UI.salaryOpen = false; break;
            case "save-salary":
                d = data();
                var sv = readField("fin-salary-sum"), dv = readField("fin-salary-day");
                var sn = (sv === null || sv.trim() === "") ? null : parseMoneyInput(sv);
                if (sv !== null && sv.trim() !== "" && sn === null) { toast("Сумма должна быть числом"); break; }
                var dn = (dv === null || dv.trim() === "") ? null : Math.round(num(dv, NaN));
                if (dv !== null && dv.trim() !== "" && (!isFinite(dn) || dn < 1 || dn > 31)) { toast("День месяца от 1 до 31"); break; }
                d.monthIncome = sn;
                d.salaryDay = dn;
                UI.salaryOpen = false; commit(); toast("Зарплата записана"); break;

            case "ask-toggle":
                UI.form.askOpen = !UI.form.askOpen;
                break;

            case "advice":
                rememberForm();
                UI.form.askOpen = true;
                var ask = readField("fin-ask-amount");
                var q = (ask === null || ask.trim() === "") ? null : parseMoneyInput(ask);
                if (ask !== null && ask.trim() !== "" && q === null) {
                    toast("Сумма для совета должна быть числом");
                    UI.lastAdvice = advice("expense");
                    break;
                }
                UI.lastAdvice = (q === null) ? advice("expense") : advise(q);
                click(560); haptic();
                break;

            case "add-op":
                rememberForm();
                var amt = UI.form.amount;
                var date = UI.form.date || todayIso();
                ensureCatValid();
                r = addOp(UI.kind, amt, UI.cat, date, UI.form.note);
                if (!r.ok) { toast(r.why); break; }
                UI.form.amount = ""; UI.form.note = ""; UI.form.date = todayIso();
                UI.openForm = false;
                UI.lastAdvice = advice("expense");
                click(600); toast((UI.kind === "income" ? "Записал доход: " : "Записал трату: ") + rub(r.op.amount));
                break;
            case "add-advice":
                rememberForm();
                var av = parseMoneyInput(UI.form.amount);
                UI.lastAdvice = av === null ? advice("expense") : advise(av);
                click(560);
                toast(av === null ? "Введи сумму, и распределю" : "Совет по " + rub(av));
                break;

            case "del-op":
                UI.confirmDel = safeId(attrOf(t, "data-id")); click(400); break;
            case "del-op-no":
                UI.confirmDel = ""; break;
            case "del-op-yes":
                if (removeOp(safeId(attrOf(t, "data-id")))) { toast("Удалил запись"); UI.confirmDel = ""; UI.lastAdvice = null; }
                break;

            case "add-cat":
                var nmv = readField("fin-newcat");
                if (nmv === null || nmv.trim() === "") { toast("Введи название категории"); break; }
                d = data();
                if (d.custom.length >= 20) { toast("Больше 20 своих категорий не завести"); break; }
                d.custom.push({ id: newCatId(), name: str(nmv.trim(), 40) });
                commit(); toast("Добавил категорию"); break;
            case "del-cat":
                d = data();
                var cid = safeId(attrOf(t, "data-id")), j;
                for (j = 0; j < d.custom.length; j++) {
                    if (d.custom[j].id === cid) {
                        for (var k = 0; k < d.ops.length; k++) if (d.ops[k].cat === cid) d.ops[k].cat = "other";
                        d.custom.splice(j, 1);
                        commit(); toast("Категорию удалил, её траты ушли в «Прочее»");
                        break;
                    }
                }
                break;

            case "add-recur":
                d = data();
                var rn = readField("fin-recur-name"), rs = readField("fin-recur-sum"), rd = readField("fin-recur-day");
                var name = str(rn === null ? "" : rn, 40).trim();
                if (!name) { toast("Платежу нужно название"); break; }
                var rsum = parseMoneyInput(rs === null ? "" : rs);
                if (rsum === null || rsum <= 0) { toast("Сумма платежа должна быть больше нуля"); break; }
                var rday = Math.round(num(rd === null ? "" : rd, NaN));
                if (!isFinite(rday) || rday < 1 || rday > 31) { toast("День списания от 1 до 31"); break; }
                d.recur.push({ id: "r" + newId(), name: name, amount: rsum, day: rday, mandatory: true, lastMonth: "" });
                commit(); toast("Добавил платёж"); break;
            case "pay-recur":
                d = data();
                var pid = safeId(attrOf(t, "data-id")), pi;
                for (pi = 0; pi < d.recur.length; pi++) if (d.recur[pi].id === pid) { d.recur[pi].lastMonth = currentKey(); break; }
                commit(); toast("Отметил оплату"); break;
            case "unpay-recur":
                d = data();
                var uid = safeId(attrOf(t, "data-id")), ui2;
                for (ui2 = 0; ui2 < d.recur.length; ui2++) if (d.recur[ui2].id === uid) { d.recur[ui2].lastMonth = ""; break; }
                commit(); break;
            case "del-recur":
                d = data();
                var did = safeId(attrOf(t, "data-id")), di;
                for (di = 0; di < d.recur.length; di++) {
                    if (d.recur[di].id === did) { d.recur.splice(di, 1); toast("Удалил платёж"); break; }
                }
                commit(); break;

            case "calc-sel":
                saveCalcInput();
                UI.calc = CALC_DEFS[attrOf(t, "data-calc")] ? attrOf(t, "data-calc") : "runway";
                UI.calcResult = null; click(480); break;
            case "calc-freq":
                var fq = attrOf(t, "data-freq");
                UI.calcInput[UI.calc] = UI.calcInput[UI.calc] || {};
                UI.calcInput[UI.calc].freq = (fq && /^[a-z]+$/.test(fq)) ? fq : "daily";
                click(440); break;
            case "calc-run":
                saveCalcInput();
                var cur = UI.calcInput[UI.calc] || {};
                var args = {}, defs = CALC_DEFS[UI.calc] || [];
                for (var z = 0; z < defs.length; z++) {
                    if (defs[z].t === "freq") args.freq = cur.freq || "daily";
                    else args[defs[z].k] = cur[defs[z].k] === undefined ? "" : cur[defs[z].k];
                }
                UI.calcResult = calc(UI.calc, args);
                click(560); break;
            case "save-goal":
                d = data();
                var gn = readField("fin-goal-name"), gs = readField("fin-goal-sum");
                d.goal.name = str(gn === null ? "" : gn, MAX_GOAL_NAME).trim() || "Цель";
                var gv = (gs === null || gs.trim() === "") ? 0 : parseMoneyInput(gs);
                if (gv === null) { toast("Сумма цели должна быть числом"); break; }
                d.goal.target = gv;
                UI.lastAdvice = null;
                commit(); toast("Цель записана"); break;
            default:
                break;
        }
    }

    function onClick(ev) {
        try {
            var t = closest(ev);
            if (!t) return;
            var act = attrOf(t, "data-fin-act");
            if (!act) return;
            if (ev && typeof ev.preventDefault === "function") ev.preventDefault();
            onAct(act, t);
            render();
        } catch (e) { /* клик не должен ломать панель */ }
    }

    function onChange(ev) {
        try {
            var t = ev && ev.target;
            if (!t) return;
            var k = attrOf(t, "data-fin-calc");
            if (k) {
                var safeK = safeId(k);
                if (!safeK) return;
                UI.calcInput[UI.calc] = UI.calcInput[UI.calc] || {};
                UI.calcInput[UI.calc][safeK] = String(t.value === undefined ? "" : t.value);
            }
        } catch (e) {}
    }

    /* Одна подписка на контейнер панели. Делегирование, а не обработчики на
       кнопках: разметка переписывается целиком на каждый клик, и любые
       слушатели на кнопках умерли бы вместе с ней. Контейнер живёт всю
       сессию — подписка на нём переживает любые перерисовки. */
    /* Подписка реально висит на узле? document — это не панель, и
       «уже подписан» по флагу DOM.bound недостаточно: узел могли
       пересоздать, а флаг остался. */
    function listenerAttached(p) {
        if (!p || DOM.bound !== p) return false;
        if (typeof document === "undefined" || !document || p === document) return false;
        return true;
    }

    /* Одна подписка на контейнер раздела. Делегирование, а не обработчики
       на кнопках: разметка панели переписывается целиком на каждый клик, и
       любые слушатели на кнопках умерли бы вместе с ней. Контейнер живёт
       всю сессию — подписка на нём переживает любые перерисовки.

       Важно: DOM.bound хранит контейнер, на который мы подписались, и это
       НЕ всегда #finance-panel — если панели нет, подписываемся на секцию
       #view-finance. Сверяем именно контейнер, иначе клик по вкладке после
       перерисовки не обрабатывается (у панели был флаг «уже подписан», а
       подписка в реальности потерялась). */
    /* Одна подписка на контейнер раздела. Делегирование, а не обработчики
       на кнопках: разметка панели переписывается целиком на каждый клик, и
       любые слушатели на кнопках умерли бы вместе с ней. Контейнер живёт
       всю сессию — подписка на нём переживает любые перерисовки.

       DOM.bound — единственный признак «мы подписаны»; сверяем именно
       контейнер, а не наличие #finance-panel, иначе клик по вкладке после
       перерисовки теряется. */
    function container() {
        var p = null;
        try { p = getPanel(); } catch (e) {}
        if (p) return p;
        try { var s = byId("view-finance"); if (s && s !== document) return s; } catch (e2) {}
        return null;
    }

    function bindPanel(p) {
        if (!p || typeof p.addEventListener !== "function") return false;
        if (typeof document !== "undefined" && p === document) return false;
        if (DOM.bound === p) return true;
        try {
            if (DOM.bound && DOM.bound !== p && typeof DOM.bound.removeEventListener === "function") {
                try {
                    DOM.bound.removeEventListener("click", onClick, false);
                    DOM.bound.removeEventListener("input", onChange, false);
                    DOM.bound.removeEventListener("change", onChange, false);
                } catch (e0) {}
            }
            p.addEventListener("click", onClick, false);
            p.addEventListener("input", onChange, false);
            p.addEventListener("change", onChange, false);
            DOM.bound = p;
            DOM.panel = p;
            DOM.listeners = true;
            DOM.stamp = nowStamp();
            DOM.binds = (DOM.binds || 0) + 1;
            return true;
        } catch (e) { return false; }
    }

    function bind() {
        var c = container();
        if (!c) { DOM.bound = null; return false; }
        if (DOM.bound === c && DOM.listeners) return true;
        return bindPanel(c);
    }

    /* Сколько подписок мы сделали и на каком узле — для проверки, что
       подписка не копится при перерисовках. */
    function bindInfo() {
        return { bound: !!DOM.bound, isPanel: !!DOM.bound && (DOM.panel === DOM.bound), binds: DOM.binds || 0 };
    }

    /* Клики могли не дойти до контейнера (событие всплыло иначе, или
       подписка потерялась при пересоздании узла). Обрабатываем на document:
       сначала восстанавливаем подписку, затем — если внутри нашей панели
       есть data-fin-act — действуем прямо здесь. Всё, что уже обработал
       делегированный клик, отсекаем флагом на событии. */
    function hookDocClicks() {
        try {
            if (typeof document === "undefined" || !document || !document.addEventListener) return;
            if (window.__finDocHooked) return;
            window.__finDocHooked = true;
            document.addEventListener("click", function (ev) {
                try {
                    try { bind(); } catch (eBind) {}
                    if (!ev || !ev.target) return;
                    if (ev.__finHandled) return;
                    var p = getPanel();
                    if (!p) return;
                    if (!inPanel(ev.target, p)) return;
                    var t = closest(ev);
                    if (!t) return;
                    var act = attrOf(t, "data-fin-act");
                    if (!act) return;
                    ev.__finHandled = true;
                    if (typeof ev.preventDefault === "function") ev.preventDefault();
                    onAct(act, t);
                    render();
                } catch (e) {}
            }, false);
        } catch (e) {}
    }

    function inPanel(el, panel) {
        var cur = el, guard = 0;
        while (cur && guard < 40) {
            if (cur === panel) return true;
            cur = cur.parentNode;
            guard++;
        }
        return false;
    }

    /* ====       13. ХУКИ И ИНИЦИАЛИЗАЦИЯ
       ================================================================= */

    function onEnter() {
        try {
            injectCss();
            ensurePanel();
            ensureCatValid();
            if (!UI.lastAdvice) UI.lastAdvice = null;
            render();
        } catch (e) { /* открытие вкладки не должно падать */ }
    }

    function hookSwitchView() {
        try {
            if (typeof window.switchView !== "function") return false;
            if (window.switchView.__finHooked) return true;
            var orig = window.switchView;
            var wrapped = function (name) {
                var r;
                var mine = (name === "finance" || name === "money");
                try {
                    r = orig.apply(this, arguments);
                } catch (err) {
                    /* index.html падает на getElementById('view-'+name), если
                       секции нет: рисуем свою панель и не пробрасываем ошибку.
                       Остальные вкладки — падаем как раньше. */
                    if (!mine) throw err;
                    try { onEnter(); } catch (e3) {}
                    try {
                        if (typeof Sound !== "undefined" && Sound && typeof Sound.click === "function") Sound.click();
                    } catch (e4) {}
                    return;
                }
                if (mine) { try { onEnter(); } catch (e2) {} }
                return r;
            };
            if (orig.__orig && typeof orig.__orig === "function") { wrapped.__orig = orig.__orig; } else { wrapped.__orig = orig; }
            wrapped.__finHooked = true;
            try { window.switchView = wrapped; return true; } catch (e) { return false; }
        } catch (e) { return false; }
    }

    function hookDockClick() {
        try {
            if (typeof document === "undefined" || !document || !document.addEventListener) return;
            document.addEventListener("click", function (ev) {
                try {
                    var cur = ev && ev.target, guard = 0, v = "";
                    while (cur && guard < 10) {
                        if (cur.getAttribute) v = cur.getAttribute("data-view");
                        if (v) break;
                        cur = cur.parentNode;
                        guard++;
                    }
                    if (v === "finance") {
                        setTimeout(onEnter, 0);
                    } else if (v) {
                        /* уходим с вкладки — сбрасываем состояние формы, чтобы
                           при возврате советник не показывал старую разбивку */
                        try { setActiveView(v); } catch (e0) {}
                    }
                } catch (e) {}
            }, true);
        } catch (e) {}
    }

    function setActiveView(name) {
        if (name === "finance") return;
        if (DOM.panel && DOM.panel.removeAttribute) { /* панель просто скрыта */ }
        UI.confirmDel = "";
    }

    function coreRenderHook() {
        /* index.html может выставить window.FinanceModule.render() как
           renderFinance(). Добавим безопасный вызов из renderAll, не
           ломая остальные разделы. */
        try {
            if (typeof window.renderAll !== "function") return;
            /* Не оборачиваем renderAll: это сделает index.html. */
        } catch (e) {}
    }

    function init() {
        try { injectCss(); } catch (e) {}
        try { hookDocClicks(); } catch (e) {}
        try { ensureDelegate(); } catch (e) {}
        try { ensurePanel(); } catch (e) {}
        try { hookSwitchView(); } catch (e) {}
        try { hookDockClick(); } catch (e) {}
        try { coreRenderHook(); } catch (e) {}
        try {
            /* Первичный рендер: если панель уже в DOM — нарисуем сразу. */
            if (byId("finance-panel") || byId("view-finance")) render();
        } catch (e) {}
        try {
            if (typeof window.addEventListener === "function") {
                window.addEventListener("load", function () {
                    try { hookSwitchView(); if (byId("finance-panel")) render(); } catch (e) {}
                });
            }
        } catch (e) {}
    }

    window.FinanceModule = {
        version: VERSION,
        render: function () {
            try { return render(); } catch (e) { return false; }
        },
        onEnter: onEnter,
        advise: advise,
        advice: advice,
        normalizeState: normalizeState,
        calc: calc,
        addOp: addOp,
        removeOp: removeOp,
        overview: function () { return overview(data()); },
        state: data,
        commit: commit,
        injectCss: injectCss,
        ensurePanel: ensurePanel,
        CATEGORIES: { expense: EXPENSE, income: INCOME },
        _ui: function () { return UI; },
        _buildHtml: function () { return buildHtml(); },
        _adviceHtml: adviceHtml,
        _fmt: fmt,
        _rub: rub,
        _parseMoneyInput: parseMoneyInput
    };

    try { init(); } catch (e) {
        try { if (window.console && window.console.warn) window.console.warn("[finance] инициализация не завершена", e); } catch (e2) {}
    }

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["finance"] = true;
})();
