/* =====================================================================
   «Речь» — вкладки: Слова · Скороговорки · Дикция · Тексты · Голос власти
   Словарь + ситуации употребления внутри карточек слов.
   Голосовой тренажёр (features/voice/voice_trainer.js) монтируется
   в постоянную «сцену» #vr-voice-pane, которую этот модуль показывает
   только на вкладке «Голос власти».
   ===================================================================== */
(function () {
    "use strict";

    /* ============================================================
       1. Данные
       ============================================================ */
    function safeArr(x) { return Array.isArray(x) ? x : []; }

    function buildData() {
        var rawBase = (typeof VOCAB_BASE !== "undefined" && VOCAB_BASE) ? VOCAB_BASE : null;
        var base = {};
        if (rawBase) {
            if (typeof rawBase.CO1 === "function") {
                try { base = rawBase.CO1() || {}; } catch (e) { base = {}; }
            } else if (typeof rawBase === "object") {
                base = rawBase;
            }
        }
        var extra = (typeof VOCAB_EXTRA !== "undefined" && VOCAB_EXTRA) ? VOCAB_EXTRA : null;
        var topics = {}, levels = {};
        var bt = base.topics || {}, bl = base.levels || {};
        Object.keys(bt).forEach(function (k) { topics[k] = bt[k]; });
        Object.keys(bl).forEach(function (k) { levels[k] = bl[k]; });
        if (extra && extra.topics) Object.keys(extra.topics).forEach(function (k) { if (!topics[k]) topics[k] = extra.topics[k]; });
        if (extra && extra.levels) Object.keys(extra.levels).forEach(function (k) { if (!levels[k]) levels[k] = extra.levels[k]; });

        function combine(key) {
            var out = [], seen = {};
            function add(arr, tag) {
                safeArr(arr).forEach(function (item, i) {
                    if (!item || typeof item !== "object") return;
                    var k = (item.id !== null && item.id !== undefined && item.id !== "")
                        ? String(item.id) : (tag + "|i" + i);
                    if (seen[k]) return;
                    seen[k] = 1;
                    out.push(item);
                });
            }
            add(base[key], "b");
            if (extra) add(extra[key], "e");
            return out;
        }
        return {
            words: combine("words"), situations: combine("situations"), twisters: combine("twisters"),
            exercises: combine("exercises"), texts: combine("texts"), topics: topics, levels: levels
        };
    }

    var DATA = buildData();
    var WORDS = DATA.words;
    var SITS = DATA.situations;
    var TWISTERS = DATA.twisters;
    var EXES = DATA.exercises;
    var TEXTS = DATA.texts;
    var TOPICS = DATA.topics || {};
    var LEVELS = DATA.levels || {};

    var MOD_KEY = "vocab";
    var ST = {
        GOAL: 5,
        TW_MAX: 45,
        MAX_BOX: 5,
        GOOD_MS: 4 * 3600000,
        AGAIN_MS: 45 * 60000,
        WPAGE: 10,
        TWPAGE: 14,
        VOICE_LS: "synapse_voice_history_v1"
    };
    var TABS = [
        { id: "words", label: "Слова", ic: "book" },
        { id: "twisters", label: "Скороговорки", ic: "chat" },
        { id: "diction", label: "Дикция", ic: "mic" },
        { id: "texts", label: "Тексты", ic: "doc" },
        { id: "voice", label: "Голос власти", ic: "voice" }
    ];
    var LEVEL_SHORT = { b: "база", a: "продв.", r: "редкое" };

    var UI = {
        tab: "words",
        q: "",
        topic: "all",
        wlvl: "all",
        wpage: 1,
        openWord: "",
        wtip: "",
        wordSit: "",
        sitOpen: false,
        twSound: "all",
        twLvl: 0,
        tw: "",
        twpage: 1,
        twTime: 0,
        twTiming: false,
        twStart: 0,
        twTimer: null,
        ex: "",
        tex: "",
        texSize: 1,
        para: -1,
        voiceOpen: false,
        toastTimer: null
    };

    var D = normalizeState({ modules: {} });

    /* ============================================================
       2. Состояние, SRS, прогресс
       ============================================================ */
    function pad2(n) {
        n = Number(n);
        if (!isFinite(n) || n < 0) n = 0;
        return n < 10 ? "0" + Math.floor(n) : String(Math.floor(n));
    }

    function today() {
        var d = new Date();
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    function dayDiff(a) {
        try {
            var pa = String(a).split("-");
            var da = new Date(Number(pa[0]), Number(pa[1]) - 1, Number(pa[2]));
            var pb = today().split("-");
            var db = new Date(Number(pb[0]), Number(pb[1]) - 1, Number(pb[2]));
            var dd = Math.round((db.getTime() - da.getTime()) / 86400000);
            return isFinite(dd) ? dd : 0;
        } catch (e) { return 0; }
    }

    function seedOf(s) {
        var str = String(s || "");
        var h = 2166136261;
        for (var i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = (h * 16777619) >>> 0;
        }
        return h >>> 0;
    }

    function getStateObj() {
        try {
            if (typeof state !== "undefined" && state && typeof state === "object") return state;
        } catch (e) { /* нет глобального состояния */ }
        try {
            if (window.state && typeof window.state === "object") return window.state;
        } catch (e) { /* ignore */ }
        return null;
    }

    function normalizeState(st) {
        if (!st || typeof st !== "object") return null;
        if (!st.modules || typeof st.modules !== "object") st.modules = {};
        var v = st.modules[MOD_KEY];
        if (!v || typeof v !== "object" || Array.isArray(v)) v = {};
        st.modules[MOD_KEY] = v;
        if (!v.cards || typeof v.cards !== "object" || Array.isArray(v.cards)) v.cards = {};
        if (!v.said || typeof v.said !== "object" || Array.isArray(v.said)) v.said = {};
        if (!v.ex || typeof v.ex !== "object" || Array.isArray(v.ex)) v.ex = {};
        if (!v.texts || typeof v.texts !== "object" || Array.isArray(v.texts)) v.texts = {};
        if (!v.totals || typeof v.totals !== "object" || Array.isArray(v.totals)) v.totals = {};
        ["words", "twisters", "exercises", "texts", "focus", "days", "sits"].forEach(function (k) {
            v.totals[k] = Math.max(0, Number(v.totals[k]) || 0);
        });
        if (!v.best || typeof v.best !== "object" || Array.isArray(v.best)) v.best = {};
        var bt = Number(v.best.twTime);
        v.best.twTime = isFinite(bt) && bt > 0 ? Math.min(36000, Math.round(bt)) : 0;
        if (!v.streak || typeof v.streak !== "object" || Array.isArray(v.streak)) v.streak = { last: "", count: 0 };
        if (!v.streak.last) v.streak.last = "";
        v.streak.count = Math.max(0, Math.round(Number(v.streak.count) || 0));
        if (!v.day || typeof v.day !== "string") v.day = "";
        if (!v.seenToday || typeof v.seenToday !== "object" || Array.isArray(v.seenToday)) v.seenToday = {};
        if (!v.sitAnswers || typeof v.sitAnswers !== "object" || Array.isArray(v.sitAnswers)) v.sitAnswers = {};
        if (!v.sitDrafts || typeof v.sitDrafts !== "object" || Array.isArray(v.sitDrafts)) v.sitDrafts = {};
        v.focusM = Math.max(0, Number(v.focusM) || 0);
        if (!v.tt || typeof v.tt !== "object" || Array.isArray(v.tt)) v.tt = {};
        Object.keys(v.tt).forEach(function (k) {
            var arr = v.tt[k];
            if (!Array.isArray(arr)) { delete v.tt[k]; return; }
            var out = [];
            arr.forEach(function (n) {
                n = Number(n);
                if (isFinite(n) && n >= 0 && Math.floor(n) === n && out.indexOf(n) < 0) out.push(n);
            });
            v.tt[k] = out;
        });
        v.v = 1;
        return v;
    }

    function loadD() {
        var st = getStateObj();
        D = normalizeState(st || { modules: {} });
        return D;
    }

    function saveD() {
        try {
            if (typeof window.saveState === "function") { window.saveState(); return; }
        } catch (e) { /* ignore */ }
        try {
            if (typeof saveState === "function") saveState();
        } catch (e) { /* ignore */ }
    }

    function bump(key, n) {
        loadD();
        if (!D.totals) D.totals = {};
        D.totals[key] = Math.max(0, Number(D.totals[key]) || 0) + (n === undefined ? 1 : n);
        if (!D.day) D.day = today();
        if (D.day !== today()) {
            D.day = today();
            D.seenToday = {};
        }
        if (!D.seenToday) D.seenToday = {};
        D.seenToday[key] = (Number(D.seenToday[key]) || 0) + 1;
        var t = today();
        if (!D.streak) D.streak = { last: "", count: 0 };
        if (D.streak.last !== t) {
            D.streak.count = D.streak.last ? Number(D.streak.count) + (dayDiff(D.streak.last) === 1 ? 1 : 0) : 1;
            if (!D.streak.last) D.streak.count = 1;
            if (dayDiff(D.streak.last) !== 1 && D.streak.last) D.streak.count = 1;
            D.streak.last = t;
        }
        D.v = 1;
        saveD();
    }

    function cardOf(id) {
        var c = D.cards ? D.cards[id] : null;
        if (!c || typeof c !== "object") return { box: 0, seen: 0, right: 0, wrong: 0, due: 0 };
        return c;
    }

    function wordById(id) {
        for (var i = 0; i < WORDS.length; i++) if (WORDS[i].id === id) return WORDS[i];
        return null;
    }
    function sitById(id) {
        for (var i = 0; i < SITS.length; i++) if (SITS[i].id === id) return SITS[i];
        return null;
    }
    function textById(id) {
        for (var i = 0; i < TEXTS.length; i++) if (TEXTS[i].id === id) return TEXTS[i];
        return null;
    }
    function wordOfDayPick() {
        if (!WORDS.length) return null;
        return WORDS[seedOf(today()) % WORDS.length] || null;
    }
    function learnedCount() {
        var n = 0;
        for (var i = 0; i < WORDS.length; i++) if (Number(cardOf(WORDS[i].id).box) > 0) n++;
        return n;
    }
    function twDoneCount() {
        var n = 0;
        TWISTERS.forEach(function (t) { var s = D.said && D.said[t.id]; if (s && Number(s.count) > 0) n++; });
        return n;
    }
    function exDoneCount() {
        var n = 0; EXES.forEach(function (e) { if (D.ex && D.ex[e.id]) n++; }); return n;
    }
    function txDoneCount() {
        var n = 0; TEXTS.forEach(function (t) { if (D.texts && D.texts[t.id]) n++; }); return n;
    }
    function todayDone() {
        if (!D.day || D.day !== today()) return 0;
        var n = 0;
        Object.keys(D.seenToday || {}).forEach(function (k) { n += Math.max(0, Number(D.seenToday[k]) || 0); });
        return n;
    }
    function streakCount() {
        if (!D.streak || !D.streak.last) return 0;
        var diff = dayDiff(D.streak.last);
        if (diff > 1) return 0;
        return Math.max(0, Number(D.streak.count) || 0);
    }

    /* ============================================================
       3. Текст и утилиты
       ============================================================ */
    function esc(s) {
        try {
            if (typeof window !== "undefined" && typeof window.escHtml === "function") {
                var r = window.escHtml(s);
                if (typeof r === "string") return r;
            }
        } catch (e) { /* ignore */ }
        return String(s === null || s === undefined ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/`/g, "&#96;");
    }

    /* ударение: апостроф перед гласной → комбинируемый акцент */
    function acc(s) {
        return String(s === null || s === undefined ? "" : s).replace(/'([а-яёa-z])/gi, "$1\u0301");
    }

    /* нормализация для поиска/сравнения */
    function norm(s) {
        return String(s === null || s === undefined ? "" : s).toLowerCase()
            .replace(/ё/g, "е").replace(/['’`\u0301]/g, "").replace(/\s+/g, " ").trim();
    }

    function stemOf(base) {
        var b = norm(base);
        if (!b) return "";
        if (b.length > 3 && /[аяоеыиьюй]$/.test(b)) return b.slice(0, -1);
        return b;
    }

    function termOfWord(w) {
        if (!w) return "";
        var st = stemOf(w.base || w.w);
        return st.length >= 3 ? st : norm(w.base || w.w);
    }

    function plural(n, forms) {
        n = Math.abs(Number(n) || 0);
        var n10 = n % 10, n100 = n % 100;
        if (n10 === 1 && n100 !== 11) return forms[0];
        if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return forms[1];
        return forms[2];
    }

    function fmtSec(t) {
        return (Number(t) || 0).toFixed(1).replace(".", ",");
    }

    function reEsc(s) {
        return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    /* подсветка термина (регистр не важен) в экранированном HTML */
    function hl(text, term) {
        var t = String(text === null || text === undefined ? "" : text);
        var q = String(term || "");
        if (!q) return esc(t);
        var re;
        try { re = new RegExp(reEsc(q), "gi"); } catch (e) { return esc(t); }
        var out = "", last = 0, m, guard = 0;
        while ((m = re.exec(t)) && guard < 200) {
            guard++;
            if (!m[0]) { re.lastIndex++; continue; }
            out += esc(t.slice(last, m.index)) + '<mark class="vr-hit">' + esc(m[0]) + '</mark>';
            last = m.index + m[0].length;
        }
        out += esc(t.slice(last));
        return out;
    }

    /* подсветка целевых звуков в скороговорке */
    function hlSounds(text, sounds) {
        var set = {};
        safeArr(sounds).forEach(function (s) { set[String(s).toUpperCase()] = 1; });
        var out = "";
        var str = String(text || "");
        for (var i = 0; i < str.length; i++) {
            var ch = str.charAt(i), up = ch.toUpperCase();
            if (set[up] && up !== ch.toLowerCase()) out += '<mark class="vr-hit">' + esc(ch) + '</mark>';
            else out += esc(ch);
        }
        return out;
    }

    function countWords(s) {
        var m = String(s || "").match(/[А-Яа-яЁёA-Za-z0-9-]+/g);
        return m ? m.length : 0;
    }

    function byId(id) {
        try {
            if (typeof document === "undefined" || !document) return null;
            return document.getElementById(id) || null;
        } catch (e) { return null; }
    }

    function fxOn() {
        try { var st = getStateObj(); if (st && st.fxEnabled === false) return false; } catch (e) { /* ignore */ }
        return true;
    }

    function click(freq) {
        if (!fxOn()) return;
        try {
            if (typeof window.playSoftClick === "function") { window.playSoftClick(freq || 523.25); return; }
        } catch (e) { /* ignore */ }
    }

    function toast(msg) {
        try {
            if (typeof window.showToast === "function") { window.showToast(msg); return; }
        } catch (e) { /* ignore */ }
        try {
            var el = byId("vr-toast");
            if (!el) {
                el = document.createElement("div");
                el.id = "vr-toast";
                el.className = "vr-toast";
                el.setAttribute("role", "status");
                document.body.appendChild(el);
            }
            el.textContent = String(msg || "");
            el.classList.add("is-on");
            try { clearTimeout(UI.toastTimer); } catch (e) { /* ignore */ }
            UI.toastTimer = setTimeout(function () { try { el.classList.remove("is-on"); } catch (e) { /* ignore */ } }, 2400);
        } catch (e) { /* ignore */ }
    }

    function readVoiceHistory() {
        try {
            var raw = (window.localStorage && typeof window.localStorage.getItem === "function")
                ? window.localStorage.getItem(ST.VOICE_LS) : null;
            var arr = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(arr)) return [];
            return arr.filter(function (x) { return x && typeof x === "object" && isFinite(Number(x.overall)); });
        } catch (e) { return []; }
    }

    /* ============================================================
       4. Иконки
       ============================================================ */
    var ICONS = {
        book: '<path d="M4 5.5c2.8-.9 5.5-.6 8 1v12c-2.5-1.6-5.2-1.9-8-1V5.5Z"/><path d="M20 5.5c-2.8-.9-5.5-.6-8 1v12c2.5-1.6 5.2-1.9 8-1V5.5Z"/>',
        chat: '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v6.5a2.5 2.5 0 0 1-2.5 2.5H14v4l-4.5-4H6.5A2.5 2.5 0 0 1 4 13z"/><path d="M8 8.5h8M8 11.4h5"/>',
        mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3M8.5 21h7"/>',
        doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10.5 12.5h6M10.5 15.5h6M10.5 18.5h3.5"/>',
        voice: '<path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4"/>',
        check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
        search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
        chevron: '<path d="M7 10l5 5 5-5"/>',
        flame: '<path d="M12 3c1 3.5 5 5.2 5 10a5 5 0 0 1-10 0c0-2 1-3.2 1.8-4.2.6 1 1.2 1.4 1.7 1.7C10.8 8 11 5.5 12 3z"/>',
        speaker: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.3 6.3a8 8 0 0 1 0 11.4"/>',
        clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
        shuffle: '<path d="M4 7h3.2c4.2 0 5.4 10 9.6 10H20M4 17h3.2c1.5 0 2.6-1.2 3.6-2.8M13.8 8.8C14.7 7.7 15.6 7 16.8 7H20"/><path d="M17.5 4.5L20 7l-2.5 2.5M17.5 14.5L20 17l-2.5 2.5"/>',
        arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
        arrowL: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
        timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 1.7M9.5 2.5h5M12 2.5V6"/>',
        wind: '<path d="M3 8h10.5a2.8 2.8 0 1 0-2.6-3.8M3 12h15a3 3 0 1 1-2.7 4.2M3 16h6.5a2.4 2.4 0 1 1-2.2 3.2"/>',
        wave: '<path d="M3 12c2-4 4-4 6 0s4 4 6 0 4-4 6 0"/>',
        spark: '<path d="M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6z"/><path d="M18.5 15.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
        shield: '<path d="M12 3l7 2.5v6c0 4.2-2.8 7-7 9.5-4.2-2.5-7-5.3-7-9.5v-6z"/><path d="M9 12l2.2 2.2L15.5 9.7"/>',
        info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.8v.4"/>',
        repeat: '<path d="M4 11a7 7 0 0 1 12-4.5L19 9.5M19 5v4.5h-4.5M20 13a7 7 0 0 1-12 4.5L5 14.5M5 19v-4.5h4.5"/>',
        play: '<path d="M8 5.5v13l10-6.5z"/>',
        x: '<path d="M6 6l12 12M18 6L6 18"/>',
        quote: '<path d="M10 11H6V7h4v4c0 2.5-1.5 3.8-3.2 4.3M19 11h-4V7h4v4c0 2.5-1.5 3.8-3.2 4.3"/>',
        stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>'
    };

    function ic(name, size) {
        var d = ICONS[name] || ICONS.spark;
        var s = size || 16;
        return '<svg class="vr-ic" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + '</svg>';
    }

    /* ============================================================
       5. Ситуации: индексация и нормализация
       ============================================================ */
    function sitDialogue(s) {
        return safeArr(s && s.dialogue).map(function (x) {
            if (Array.isArray(x)) return { who: String(x[0] || ""), text: String(x[1] || "") };
            if (x && typeof x === "object") return { who: String(x.who || x.name || x.role || ""), text: String(x.text || x.say || "") };
            return { who: "", text: String(x || "") };
        }).filter(function (x) { return x.text; });
    }

    function sitAvoid(s) {
        var a = s && s.avoid;
        if (Array.isArray(a)) return a.filter(function (x) { return x && String(x).trim(); }).map(String);
        if (typeof a === "string" && a.trim()) return [a.trim()];
        return [];
    }

    function sitSearchText(s) {
        var parts = [s.title, s.goal];
        safeArr(s.phrases).forEach(function (p) { parts.push(p); });
        sitAvoid(s).forEach(function (p) { parts.push(p); });
        sitDialogue(s).forEach(function (d) { parts.push(d.who); parts.push(d.text); });
        safeArr(s.words).forEach(function (x) { parts.push(x); });
        return parts.join(" ");
    }

    var SIT_LINKS = {};
    var SIT_TEXT = {};
    (function buildSitLinks() {
        try {
            SITS.forEach(function (s) { SIT_TEXT[s.id] = norm(sitSearchText(s)); });
            WORDS.forEach(function (w) {
                var base = norm(w.base || w.w || "");
                if (!base) return;
                var out = [];
                SITS.forEach(function (s) {
                    var hit = false;
                    var ws = safeArr(s.words);
                    for (var i = 0; i < ws.length && !hit; i++) {
                        var sw = norm(ws[i]);
                        if (!sw) continue;
                        if (sw === base || sw.indexOf(base) >= 0 || base.indexOf(sw) >= 0) hit = true;
                    }
                    if (!hit) {
                        var txt = SIT_TEXT[s.id] || "";
                        if (base.length <= 3) {
                            try {
                                if (new RegExp("(^|[^а-яa-z])" + reEsc(base) + "($|[^а-яa-z])").test(txt)) hit = true;
                            } catch (e) { /* ignore */ }
                        } else if (txt.indexOf(base) >= 0) hit = true;
                    }
                    if (hit) out.push(s.id);
                });
                if (out.length) SIT_LINKS[w.id] = out;
            });
        } catch (e) { /* индекс не должен ломать загрузку */ }
    })();

    /* ============================================================
       6. Шапка: герой + вкладки
       ============================================================ */
    function ringHtml(pct, label, sub) {
        var r = 30, c = 2 * Math.PI * r;
        var p = Math.max(0, Math.min(100, Number(pct) || 0));
        var off = c * (1 - p / 100);
        return '<div class="vr-ring" role="img" aria-label="' + esc(sub + ": " + label) + '">' +
            '<svg viewBox="0 0 76 76" width="76" height="76" aria-hidden="true">' +
            '<defs><linearGradient id="vrGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f7e3b6"/><stop offset="1" stop-color="#c49a57"/></linearGradient></defs>' +
            '<circle cx="38" cy="38" r="' + r + '" fill="none" stroke="rgba(232,226,213,.09)" stroke-width="5"/>' +
            '<circle class="vr-ring-arc" cx="38" cy="38" r="' + r + '" fill="none" stroke="url(#vrGold)" stroke-width="5" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" transform="rotate(-90 38 38)"/>' +
            '</svg><div class="vr-ring-c"><b>' + esc(label) + '</b><small>' + esc(sub) + '</small></div></div>';
    }

    function heroHtml() {
        var done = todayDone();
        var pct = Math.min(100, Math.round(done / ST.GOAL * 100));
        var streak = streakCount();
        var learned = learnedCount();
        return '<section class="vr-hero" aria-label="Речь">' +
            '<div class="vr-hero-glow" aria-hidden="true"></div>' +
            '<div class="vr-hero-copy">' +
                '<div class="vr-kicker"><span class="vr-kicker-dot"></span>РЕЧЬ · СЛОВАРЬ И ГОЛОС</div>' +
                '<h2 class="vr-hero-title">Слово имеет <em>вес</em>.</h2>' +
                '<p class="vr-hero-sub">Точная мысль. Ясный голос. Каждый день — на одну ступень ближе к тому, чтобы говорить убедительно.</p>' +
                '<div class="vr-hero-pills">' +
                    '<span class="vr-pill">' + ic('flame', 13) + (streak > 0 ? ('серия ' + streak + ' ' + plural(streak, ['день', 'дня', 'дней'])) : 'начните серию сегодня') + '</span>' +
                    '<span class="vr-pill">' + ic('book', 13) + 'освоено ' + learned + ' из ' + WORDS.length + '</span>' +
                '</div>' +
            '</div>' +
            '<div class="vr-hero-side"><div class="vr-hero-aura" aria-hidden="true"><i></i><i></i><i></i></div>' + ringHtml(pct, done + '/' + ST.GOAL, 'цель дня') + '</div>' +
        '</section>';
    }

    function tabsHtml(active) {
        var out = '<nav class="vr-tabs" role="tablist" aria-label="Разделы речи">';
        TABS.forEach(function (t) {
            var on = t.id === active;
            out += '<button type="button" role="tab" class="vr-tab vr-tab--' + t.id + (on ? ' is-on' : '') + '" data-vra="tab" data-id="' + t.id + '" aria-selected="' + (on ? 'true' : 'false') + '" tabindex="' + (on ? '0' : '-1') + '">' + ic(t.ic, 15) + '<span>' + esc(t.label) + '</span></button>';
        });
        return out + '</nav>';
    }

    /* ============================================================
       7. Слова
       ============================================================ */
    function sitPhrases(s, w) {
        var all = safeArr(s.phrases);
        if (!w) return all;
        var term = termOfWord(w);
        if (!term) return all;
        var out = all.filter(function (p) { return norm(p).indexOf(term) >= 0; });
        return out.length ? out : all.slice(0, 2);
    }

    function sitDetailHtml(s, w, inline) {
        var term = w ? termOfWord(w) : "";
        var all = safeArr(s.phrases);
        var rel = inline ? sitPhrases(s, w) : all;
        var open = !inline || UI.sitOpen;
        var phrases = open ? all : rel.slice(0, 2);
        var html = '<div class="vr-sit-body">';
        html += '<div class="vr-sit-head"><span class="vr-sit-icon">' + esc(s.icon || '◆') + '</span><div class="vr-sit-ht"><b>' + esc(s.title) + '</b>' + (s.goal ? '<span>' + esc(s.goal) + '</span>' : '') + '</div></div>';
        if (phrases.length) {
            html += '<ul class="vr-sit-phrases">' + phrases.map(function (p) { return '<li>' + hl(p, term) + '</li>'; }).join('') + '</ul>';
        }
        if (!open && inline) {
            var more = (all.length > phrases.length) || sitDialogue(s).length > 0 || sitAvoid(s).length > 0;
            if (more) html += '<button type="button" class="vr-sit-toggle" data-vra="sit-toggle">' + ic('chat', 13) + '<span>Диалог, все фразы и антипримеры</span>' + ic('chevron', 14) + '</button>';
        }
        if (open) {
            var dlg = sitDialogue(s);
            if (dlg.length) {
                html += '<div class="vr-dialog" aria-label="Пример диалога">' + dlg.map(function (d) {
                    return '<div class="vr-bubble"><span class="vr-bubble-who">' + esc(d.who) + '</span><p>' + hl(d.text, term) + '</p></div>';
                }).join('') + '</div>';
            }
            var av = sitAvoid(s);
            if (av.length) {
                html += '<div class="vr-avoid"><div class="vr-avoid-h">' + ic('info', 13) + ' Чего избегать</div>' +
                    (av.length === 1 ? '<p>' + esc(av[0]) + '</p>' : '<ul>' + av.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>') + '</div>';
            }
            if (safeArr(s.words).length) html += '<div class="vr-sit-words">' + safeArr(s.words).map(function (x) { return '<span class="vr-sitw">' + esc(x) + '</span>'; }).join('') + '</div>';
            if (inline) html += '<button type="button" class="vr-sit-toggle vr-sit-toggle--close" data-vra="sit-toggle">' + ic('chevron', 14) + '<span>Свернуть ситуацию</span></button>';
        }
        return html + '</div>';
    }

    function sitBlockHtml(w) {
        var ids = SIT_LINKS[w.id] || [];
        if (!ids.length) {
            return '<div class="vr-nosit">' + ic('info', 14) + '<span>Прямой ситуации для этого слова пока нет — составьте свою фразу с ним, опираясь на пример и пропуск выше.</span></div>';
        }
        var list = ids.map(sitById).filter(Boolean);
        if (!list.length) return "";
        var activeId = (UI.wordSit && ids.indexOf(UI.wordSit) >= 0) ? UI.wordSit : ids[0];
        var s = sitById(activeId) || list[0];
        var chips = '';
        if (list.length > 1) {
            chips = '<div class="vr-sit-chips vr-scrollx">' + list.map(function (x) {
                return '<button type="button" class="vr-sitchip' + (x.id === activeId ? ' is-on' : '') + '" data-vra="word-sit" data-id="' + esc(x.id) + '">' + esc(x.title) + '</button>';
            }).join('') + '</div>';
        }
        return '<section class="vr-wsit" aria-label="Ситуация употребления">' +
            '<div class="vr-wsit-h"><span class="vr-wsit-k">' + ic('chat', 13) + ' В живой ситуации</span>' + (ids.length > 1 ? '<span class="vr-wsit-n">' + ids.length + ' ' + plural(ids.length, ['ситуация', 'ситуации', 'ситуаций']) + '</span>' : '') + '</div>' +
            chips + sitDetailHtml(s, w, true) + '</section>';
    }

    function wordMoreHtml(w) {
        var c = cardOf(w.id);
        var box = Math.max(0, Math.min(ST.MAX_BOX, Number(c.box) || 0));
        var dots = '';
        for (var i = 1; i <= ST.MAX_BOX; i++) dots += '<i class="' + (i <= box ? 'is-on' : '') + '"></i>';
        var html = '<div class="vr-wmore">';
        html += '<div class="vr-wactions">' +
            '<button type="button" class="vr-btn vr-btn--amber vr-btn--sm" data-vra="word-know" data-id="' + esc(w.id) + '">' + ic('check', 14) + 'Знаю</button>' +
            '<button type="button" class="vr-btn vr-btn--ghost vr-btn--sm" data-vra="word-again" data-id="' + esc(w.id) + '">Ещё учу</button>' +
            '<button type="button" class="vr-iconbtn" data-vra="word-say" data-id="' + esc(w.id) + '" aria-label="Произнести слово" title="Произнести слово">' + ic('speaker', 16) + '</button>' +
            '<span class="vr-box" title="Уровень запоминания">' + dots + '<em>' + (box > 0 ? ('ур. ' + box + ' / ' + ST.MAX_BOX) : 'новое') + '</em></span>' +
        '</div>';
        if (w.gap) html += '<div class="vr-gap"><span class="vr-gap-k">' + ic('spark', 12) + ' Вставьте слово</span><p class="vr-gap-t">' + esc(w.gap) + '</p></div>';
        if (UI.wtip) html += '<div class="vr-wtip">' + ic('spark', 13) + '<span>' + esc(UI.wtip) + '</span></div>';
        html += sitBlockHtml(w);
        return html + '</div>';
    }

    function wordCardHtml(w, idx) {
        var open = UI.openWord === w.id;
        var box = Number(cardOf(w.id).box) || 0;
        var lvl = LEVEL_SHORT[w.lvl] || LEVELS[w.lvl] || w.lvl || "";
        var topic = TOPICS[w.t] || w.t || "";
        var syn = safeArr(w.syn);
        var st = ' style="--i:' + Math.min(idx, 10) + '"';
        return '<article class="vr-wcard' + (open ? ' is-open' : '') + (box > 0 ? ' is-done' : '') + '"' + st + '>' +
            '<button type="button" class="vr-wcard-head" data-vra="word" data-id="' + esc(w.id) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
                '<span class="vr-wcard-main">' +
                    '<span class="vr-wcard-word">' + esc(acc(w.w)) + '</span>' +
                    '<span class="vr-wcard-tags">' +
                        (lvl ? '<span class="vr-tag vr-tag--' + esc(w.lvl) + '">' + esc(lvl) + '</span>' : '') +
                        (topic ? '<span class="vr-tag vr-tag--topic">' + esc(topic) + '</span>' : '') +
                        (w.pos ? '<span class="vr-tag vr-tag--pos">' + esc(w.pos) + '</span>' : '') +
                        (SIT_LINKS[w.id] ? '<span class="vr-tag vr-tag--sit">' + ic('chat', 10) + ' ' + SIT_LINKS[w.id].length + '</span>' : '') +
                    '</span>' +
                '</span>' +
                '<span class="vr-wcard-state">' +
                    (box > 0 ? '<span class="vr-wdone" title="Освоено">' + ic('check', 11) + '</span>' : '') +
                    '<span class="vr-chev">' + ic('chevron', 16) + '</span>' +
                '</span>' +
            '</button>' +
            '<p class="vr-wmean">' + esc(w.m) + '</p>' +
            (w.ex ? '<p class="vr-wex"><span class="vr-wex-q">«</span>' + esc(w.ex) + '<span class="vr-wex-q">»</span></p>' : '') +
            (syn.length ? '<div class="vr-wsyn">' + syn.map(function (s) { return '<span class="vr-syn">' + esc(s) + '</span>'; }).join('') + '</div>' : '') +
            (open ? wordMoreHtml(w) : '') +
        '</article>';
    }

    function wordFiltered() {
        var q = norm(UI.q || "");
        var out = [];
        for (var i = 0; i < WORDS.length; i++) {
            var w = WORDS[i];
            if (!w) continue;
            if (UI.topic !== "all" && w.t !== UI.topic) continue;
            if (UI.wlvl !== "all" && w.lvl !== UI.wlvl) continue;
            if (q) {
                var hay = norm([w.w, w.base, w.m, w.ex, w.gap, w.pos, safeArr(w.syn).join(" "), TOPICS[w.t] || ""].join(" "));
                if (hay.indexOf(q) < 0) {
                    var hit = false;
                    safeArr(SIT_LINKS[w.id]).forEach(function (sid) {
                        var s = sitById(sid);
                        if (s && !hit && norm(s.title).indexOf(q) >= 0) hit = true;
                    });
                    if (!hit) continue;
                }
            }
            out.push(w);
        }
        return out;
    }

    function renderWordList() {
        var list = wordFiltered();
        var total = list.length;
        var per = ST.WPAGE;
        var page = Math.max(1, Number(UI.wpage) || 1);
        var shown = Math.min(total, page * per);
        var head = '<div class="vr-listmeta"><span class="vr-listcount">' + (total ? ('Найдено ' + total + ' ' + plural(total, ['слово', 'слова', 'слов'])) : 'Ничего не найдено') + '</span>' +
            (total > per ? '<span class="vr-listpage">страница ' + page + ' из ' + Math.ceil(total / per) + '</span>' : '') + '</div>';
        if (!total) {
            return head + '<div class="vr-empty"><div class="vr-empty-ic">' + ic('search', 26) + '</div><b>Такого слова пока нет в подборке</b><p>Попробуйте другое слово или сбросьте фильтры — в словаре ' + WORDS.length + ' ' + plural(WORDS.length, ['слово', 'слова', 'слов']) + '.</p><button type="button" class="vr-btn vr-btn--ghost vr-btn--sm" data-vra="wreset">Сбросить фильтры</button></div>';
        }
        var html = head + '<div class="vr-wgrid">' + list.slice(0, shown).map(function (w, i) { return wordCardHtml(w, i); }).join('') + '</div>';
        if (shown < total) html += '<button type="button" class="vr-more" data-vra="wmore">Показать ещё ' + Math.min(per, total - shown) + ' ' + ic('chevron', 16) + '</button>';
        return html;
    }

    function wordOfDayHtml() {
        var w = wordOfDayPick();
        if (!w) return "";
        return '<button type="button" class="vr-wod" data-vra="word-open" data-id="' + esc(w.id) + '" aria-label="Открыть слово дня">' +
            '<span class="vr-wod-k">' + ic('spark', 13) + ' Слово дня</span>' +
            '<span class="vr-wod-w">' + esc(acc(w.w)) + '</span>' +
            '<span class="vr-wod-m">' + esc(w.m) + '</span>' +
            '<span class="vr-wod-go">' + ic('arrow', 15) + '</span>' +
        '</button>';
    }

    function topicChips() {
        var out = '<button type="button" class="vr-chip' + (UI.topic === 'all' ? ' is-on' : '') + '" data-vra="wtopic" data-id="all">Все темы</button>';
        Object.keys(TOPICS).forEach(function (k) {
            out += '<button type="button" class="vr-chip' + (UI.topic === k ? ' is-on' : '') + '" data-vra="wtopic" data-id="' + esc(k) + '">' + esc(TOPICS[k]) + '</button>';
        });
        return out;
    }

    function levelSegs() {
        var opts = [['all', 'Все'], ['b', 'База'], ['a', 'Продв.'], ['r', 'Редкие']];
        return opts.map(function (o) {
            var on = UI.wlvl === o[0];
            return '<button type="button" class="vr-seg-b' + (on ? ' is-on' : '') + '" data-vra="wlevel" data-id="' + o[0] + '" aria-pressed="' + on + '">' + o[1] + '</button>';
        }).join('');
    }

    function renderWords() {
        var learned = learnedCount();
        var pct = WORDS.length ? Math.round(learned / WORDS.length * 100) : 0;
        var html = '<div class="vr-prog">' +
            '<div class="vr-prog-top"><span class="vr-prog-l">' + ic('book', 14) + 'Словарь</span><span class="vr-prog-r">освоено <b>' + learned + '</b> из ' + WORDS.length + '</span></div>' +
            '<div class="vr-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="Освоено слов"><i style="width:' + pct + '%"></i></div>' +
        '</div>';
        html += wordOfDayHtml();
        html += '<div class="vr-wtool">' +
            '<div class="vr-search">' + ic('search', 16) +
                '<input id="vr-q" class="vr-input" type="text" inputmode="search" autocomplete="off" spellcheck="false" placeholder="Найти слово или значение…" aria-label="Поиск по словарю" value="' + esc(UI.q) + '">' +
                '<button type="button" id="vr-qx" class="vr-search-x" data-vra="wclear" aria-label="Очистить поиск"' + (UI.q ? '' : ' hidden') + '>' + ic('x', 14) + '</button>' +
            '</div>' +
            '<div class="vr-scrollx vr-topics" role="group" aria-label="Тема словаря">' + topicChips() + '</div>' +
            '<div class="vr-segrow"><div class="vr-seg" role="group" aria-label="Уровень слова">' + levelSegs() + '</div></div>' +
        '</div>';
        html += '<div id="vr-wordlist" class="vr-wordlist">' + renderWordList() + '</div>';
        return html;
    }

    function paintWordList() {
        var host = byId("vr-wordlist");
        if (!host) return;
        host.innerHTML = renderWordList();
        fixAccentWordDay();
    }

    function fixAccentWordDay() { /* зарезервировано для будущих точечных обновлений */ }

    function onKnow(id, right) {
        var w = wordById(id);
        if (!w) return;
        loadD();
        var now = Date.now();
        var c = D.cards[id] && typeof D.cards[id] === "object" ? D.cards[id] : {};
        c.seen = (Number(c.seen) || 0) + 1;
        if (right) {
            c.box = Math.min(ST.MAX_BOX, (Number(c.box) || 0) + 1);
            c.right = (Number(c.right) || 0) + 1;
            c.due = now + (c.box >= 4 ? ST.GOOD_MS * 4 : ST.GOOD_MS);
            c.last = now;
            D.cards[id] = c;
            bump("words", 1);
            click(784);
            UI.wtip = "Отлично. Слово записано и вернётся позже — уже легче.";
        } else {
            c.box = Math.max(0, (Number(c.box) || 0) - 1);
            c.wrong = (Number(c.wrong) || 0) + 1;
            c.due = now + ST.AGAIN_MS;
            c.last = now;
            D.cards[id] = c;
            click(392);
            UI.wtip = "Не страшно. Слово вернётся скоро — повторите пример вслух.";
        }
        saveD();
        UI.openWord = id;
        paint();
    }

    function onWordSay(id) {
        var w = wordById(id);
        if (!w) return;
        var text = String(w.base || w.w || "").replace(/'/g, "");
        try {
            var syn = window.speechSynthesis;
            var Utt = window.SpeechSynthesisUtterance;
            if (syn && Utt) {
                syn.cancel();
                var u = new Utt(text);
                u.lang = "ru-RU";
                u.rate = 0.9;
                syn.speak(u);
            } else {
                toast("Синтез речи недоступен в этом браузере");
            }
        } catch (e) { toast("Синтез речи недоступен"); }
    }

    function paintWordDay() {
        try {
            var w = wordOfDayPick();
            if (!w) return;
            var text = "Слово дня: " + String(w.w).replace(/'/g, "\u02C8") + ": " + String(w.m);
            ["vocab-word-day", "home-word-day"].forEach(function (id) {
                var host = byId(id);
                if (host) {
                    host.textContent = text;
                    try { host.setAttribute("data-vocab", w.id); } catch (e) { /* ignore */ }
                }
            });
            var hook = byId("vocab-word-day-hook");
            if (hook) hook.textContent = text;
        } catch (e) { /* ignore */ }
    }

    /* ============================================================
       8. Скороговорки
       ============================================================ */
    var SOUNDS = (function () {
        var seen = {}, out = [];
        TWISTERS.forEach(function (t) {
            safeArr(t.sounds).forEach(function (s) {
                s = String(s).toUpperCase();
                if (s && !seen[s]) { seen[s] = 1; out.push(s); }
            });
        });
        return out;
    })();

    function lvlDots(level) {
        var out = '<span class="vr-dots" aria-hidden="true">';
        for (var i = 1; i <= 3; i++) out += '<i class="' + (i <= Number(level) ? 'is-on' : '') + '"></i>';
        return out + '</span>';
    }

    function levelLabel(level) {
        return Number(level) === 1 ? 'легко' : Number(level) === 2 ? 'средне' : 'сложно';
    }

    function twFiltered() {
        return TWISTERS.filter(function (t) {
            if (UI.twSound !== "all") {
                var snd = safeArr(t.sounds).map(function (s) { return String(s).toUpperCase(); });
                if (snd.indexOf(UI.twSound) < 0) return false;
            }
            if (UI.twLvl && Number(t.level) !== Number(UI.twLvl)) return false;
            return true;
        });
    }

    function ensureTw(list) {
        list = list || twFiltered();
        if (!list.length) return null;
        for (var i = 0; i < list.length; i++) if (list[i].id === UI.tw) return list[i];
        UI.tw = list[0].id;
        UI.twTime = 0;
        UI.twTiming = false;
        return list[0];
    }

    function clearTwTimer() {
        if (UI.twTimer) {
            try { clearInterval(UI.twTimer); } catch (e) { /* ignore */ }
            UI.twTimer = null;
        }
    }

    function paintTwClock() {
        var el = byId("vr-tw-clock");
        if (el) el.textContent = fmtSec(UI.twTime);
        var bar = byId("vr-tw-clockbar");
        if (bar) {
            var pct = Math.max(0, Math.min(100, 100 - UI.twTime / ST.TW_MAX * 100));
            bar.style.width = pct.toFixed(1) + "%";
        }
    }

    function startTw() {
        clearTwTimer();
        UI.twTiming = true;
        UI.twStart = Date.now();
        UI.twTime = 0;
        paint();
        try {
            UI.twTimer = setInterval(function () {
                UI.twTime = Math.min(ST.TW_MAX, Math.round((Date.now() - UI.twStart) / 100) / 10);
                paintTwClock();
                if (UI.twTime >= ST.TW_MAX) stopTw(true);
            }, 100);
        } catch (e) { /* ignore */ }
    }

    function stopTw(record) {
        clearTwTimer();
        if (!UI.twTiming) return;
        UI.twTiming = false;
        var elapsed = Math.min(ST.TW_MAX, Math.round((Date.now() - UI.twStart) / 100) / 10);
        UI.twTime = elapsed;
        if (record !== false && elapsed >= 0.8) {
            var cur = ensureTw(twFiltered());
            if (cur) {
                var tenths = Math.round(elapsed * 10);
                if (!D.best || typeof D.best !== "object") D.best = {};
                if (!D.best.twTime || tenths < Number(D.best.twTime)) D.best.twTime = tenths;
                var rec = (D.said && D.said[cur.id]) || { count: 0, last: 0, best: 0 };
                rec.count = (Number(rec.count) || 0) + 1;
                rec.last = Date.now();
                D.said[cur.id] = rec;
                bump("twisters");
                click(784);
                toast("Записано: " + fmtSec(elapsed) + " с");
            }
        }
        paint();
    }

    function revealEl(el, offset) {
        if (!el) return;
        try {
            var top = el.getBoundingClientRect().top + (window.pageYOffset || document.documentElement.scrollTop || 0) - (offset || 64);
            window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
        } catch (e) {
            try { el.scrollIntoView(); } catch (e2) { /* ignore */ }
        }
    }

    function twListHtml(list) {
        if (!list.length) return '';
        var per = ST.TWPAGE;
        var page = Math.max(1, Number(UI.twpage) || 1);
        var shown = Math.min(list.length, page * per);
        var html = '<div class="vr-col">' + list.slice(0, shown).map(function (t) {
            var gidx = TWISTERS.indexOf(t) + 1;
            var on = t.id === UI.tw;
            var rec = D.said && D.said[t.id];
            var done = rec && Number(rec.count) > 0;
            return '<button type="button" class="vr-twrow' + (on ? ' is-on' : '') + (done ? ' is-done' : '') + '" data-vra="tw-pick" data-id="' + esc(t.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
                '<span class="vr-twrow-n">' + pad2(gidx) + '</span>' +
                '<span class="vr-twrow-t">' + esc(t.text) + '</span>' +
                '<span class="vr-twrow-m">' + lvlDots(t.level) + (done ? ic('check', 11) : '') + '</span>' +
            '</button>';
        }).join('') + '</div>';
        if (shown < list.length) html += '<button type="button" class="vr-more" data-vra="tw-more">Показать ещё ' + Math.min(per, list.length - shown) + ' ' + ic('chevron', 16) + '</button>';
        return html;
    }

    function renderTwisters() {
        var list = twFiltered();
        var cur = ensureTw(list);
        var done = twDoneCount();
        var pct = TWISTERS.length ? Math.round(done / TWISTERS.length * 100) : 0;
        var html = '<div class="vr-prog">' +
            '<div class="vr-prog-top"><span class="vr-prog-l">' + ic('chat', 14) + 'Скороговорки</span><span class="vr-prog-r">проговорено <b>' + done + '</b> из ' + TWISTERS.length + '</span></div>' +
            '<div class="vr-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="Проговорено скороговорок"><i style="width:' + pct + '%"></i></div>' +
        '</div>';
        html += '<div class="vr-twtool">';
        html += '<div class="vr-scrollx vr-sounds" role="group" aria-label="Целевой звук">' +
            '<button type="button" class="vr-sndchip' + (UI.twSound === 'all' ? ' is-on' : '') + '" data-vra="tw-sound" data-id="all">Все звуки</button>' +
            SOUNDS.map(function (s) {
                return '<button type="button" class="vr-sndchip' + (UI.twSound === s ? ' is-on' : '') + '" data-vra="tw-sound" data-id="' + esc(s) + '" aria-label="Звук ' + esc(s) + '">' + esc(s) + '</button>';
            }).join('') + '</div>';
        html += '<div class="vr-segrow vr-segrow--tw"><div class="vr-seg" role="group" aria-label="Сложность скороговорки">' +
            [[0, 'Все'], [1, 'Легко'], [2, 'Средне'], [3, 'Сложно']].map(function (o) {
                var on = Number(UI.twLvl) === Number(o[0]);
                return '<button type="button" class="vr-seg-b' + (on ? ' is-on' : '') + '" data-vra="tw-level" data-id="' + o[0] + '" aria-pressed="' + on + '">' + o[1] + '</button>';
            }).join('') + '</div><span class="vr-twtotal">' + list.length + ' из ' + TWISTERS.length + '</span></div>';
        html += '</div>';
        if (!cur) {
            return html + '<div class="vr-empty"><div class="vr-empty-ic">' + ic('chat', 26) + '</div><b>Под этот набор фильтров ничего не попало</b><p>Снимите фильтр звука или выберите другую сложность.</p><button type="button" class="vr-btn vr-btn--ghost vr-btn--sm" data-vra="twreset">Сбросить фильтры</button></div>';
        }
        var sounds = safeArr(cur.sounds);
        var rec = (D.said && D.said[cur.id]) || { count: 0 };
        var count = Number(rec.count) || 0;
        var best = Number(D.best && D.best.twTime) || 0;
        html += '<section class="vr-stage' + (UI.twTiming ? ' is-timing' : '') + '" id="vr-stage" aria-label="Текущая скороговорка">' +
            '<div class="vr-stage-aur" aria-hidden="true"></div>' +
            '<div class="vr-stage-top"><span class="vr-stage-k">' + ic('quote', 12) + 'СКОРОГОВОРКА</span><span class="vr-stage-lvl">' + lvlDots(cur.level) + levelLabel(cur.level) + '</span></div>' +
            '<div class="vr-stage-quote" aria-hidden="true">«</div>' +
            '<p class="vr-stage-text" lang="ru">' + hlSounds(cur.text, sounds) + '</p>' +
            '<div class="vr-stage-tags">' + sounds.map(function (s) { return '<span class="vr-snd">' + esc(s) + '</span>'; }).join('') + '</div>' +
            '<div class="vr-stage-acts">' +
                '<button type="button" class="vr-btn vr-btn--amber vr-btn--lg vr-stage-main" data-vra="tw-timer">' + (UI.twTiming ? ic('stop', 14) + 'Остановить' : ic('timer', 15) + 'Засечь время') + '</button>' +
                '<button type="button" class="vr-btn vr-btn--ghost vr-btn--lg" data-vra="tw-say">' + ic('check', 15) + 'Проговорил</button>' +
                '<button type="button" class="vr-iconbtn vr-iconbtn--round" data-vra="tw-next" aria-label="Другая скороговорка" title="Другая скороговорка">' + ic('shuffle', 16) + '</button>' +
            '</div>' +
            (UI.twTiming ? '<div class="vr-clockwrap"><div class="vr-clock"><span id="vr-tw-clock">' + fmtSec(UI.twTime) + '</span><small>с</small></div><div class="vr-timerbar"><i id="vr-tw-clockbar" style="width:' + Math.max(0, 100 - UI.twTime / ST.TW_MAX * 100).toFixed(1) + '%"></i></div><span class="vr-clocknote">до ' + ST.TW_MAX + ' секунд — держите ровный темп</span></div>' : '') +
            '<div class="vr-stage-meta">' +
                '<span>' + ic('repeat', 13) + 'Проговорено: <b>' + count + '</b></span>' +
                (best ? '<span>' + ic('timer', 13) + 'Лучшее время: <b>' + fmtSec(best / 10) + ' с</b></span>' : '<span>' + ic('timer', 13) + 'Время пока не записано</span>') +
            '</div>' +
        '</section>';
        html += '<div class="vr-sec-h"><span class="vr-sec-t">' + ic('book', 13) + 'Коллекция</span><span class="vr-sec-n">листайте и выбирайте</span></div>';
        html += '<div id="vr-tw-listwrap">' + twListHtml(list) + '</div>';
        return html;
    }

    function twRePaintList() {
        var host = byId("vr-tw-listwrap");
        if (host) host.innerHTML = twListHtml(twFiltered());
    }

    function twResetFilter() {
        clearTwTimer();
        UI.twSound = "all"; UI.twLvl = 0; UI.tw = ""; UI.twpage = 1; UI.twTiming = false; UI.twTime = 0;
        paint();
    }

    function twPick(id, reveal) {
        clearTwTimer();
        UI.tw = id; UI.twTiming = false; UI.twTime = 0;
        paint();
        if (reveal) {
            var st = byId("vr-stage");
            revealEl(st, 132);
        }
    }

    function twNext() {
        var list = twFiltered();
        if (list.length <= 1) { toast("Под этим фильтром одна скороговорка — попробуйте другой звук"); return; }
        var pool = list.filter(function (t) { return t.id !== UI.tw; });
        var pick = pool[Math.floor(Math.random() * pool.length)] || list[0];
        twPick(pick.id, true);
    }

    function twSay() {
        var cur = ensureTw(twFiltered());
        if (!cur) return;
        loadD();
        var rec = D.said[cur.id] && typeof D.said[cur.id] === "object" ? D.said[cur.id] : { count: 0, last: 0 };
        rec.count = (Number(rec.count) || 0) + 1;
        rec.last = Date.now();
        D.said[cur.id] = rec;
        bump("twisters");
        click(784);
        toast("Записано: проговорено " + rec.count + " " + plural(rec.count, ["раз", "раза", "раз"]));
        paint();
    }

    /* ============================================================
       9. Дикция
       ============================================================ */
    var EX_ICONS = ['wind', 'mic', 'wave', 'spark', 'voice', 'timer', 'chat', 'doc'];

    function exCardHtml(e, idx) {
        var open = UI.ex === e.id;
        var done = !!(D.ex && D.ex[e.id]);
        var steps = safeArr(e.steps);
        var mins = Number(e.minutes) || 3;
        return '<article class="vr-excard' + (open ? ' is-open' : '') + (done ? ' is-done' : '') + '" style="--i:' + Math.min(idx, 8) + '">' +
            '<button type="button" class="vr-exhead" data-vra="ex" data-id="' + esc(e.id) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
                '<span class="vr-exnum">' + ic(EX_ICONS[idx % EX_ICONS.length], 18) + '</span>' +
                '<span class="vr-exmain"><span class="vr-extitle">' + esc(e.title) + '</span>' +
                    '<span class="vr-exmeta">' + ic('clock', 11) + ' ' + mins + ' мин · ' + steps.length + ' ' + plural(steps.length, ['шаг', 'шага', 'шагов']) + (done ? ' · выполнено' : '') + '</span></span>' +
                '<span class="vr-exstate">' + (done ? '<span class="vr-wdone">' + ic('check', 11) + '</span>' : '') + '<span class="vr-chev">' + ic('chevron', 16) + '</span></span>' +
            '</button>' +
            (open ?
                '<div class="vr-exbody">' +
                    (e.goal ? '<p class="vr-exgoal">' + esc(e.goal) + '</p>' : '') +
                    '<ol class="vr-steps">' + steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
                    '<button type="button" class="vr-btn ' + (done ? 'vr-btn--ghost' : 'vr-btn--amber') + ' vr-btn--sm vr-btn--full" data-vra="ex-done" data-id="' + esc(e.id) + '">' +
                        ic('check', 14) + (done ? 'Снять отметку о выполнении' : 'Готово — отметить выполненным') + '</button>' +
                '</div>' : '') +
        '</article>';
    }

    function renderDiction() {
        var done = exDoneCount();
        var pct = EXES.length ? Math.round(done / EXES.length * 100) : 0;
        var html = '<div class="vr-prog">' +
            '<div class="vr-prog-top"><span class="vr-prog-l">' + ic('mic', 14) + 'Дикция</span><span class="vr-prog-r">выполнено <b>' + done + '</b> из ' + EXES.length + '</span></div>' +
            '<div class="vr-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="Выполнено упражнений"><i style="width:' + pct + '%"></i></div>' +
        '</div>';
        html += '<div class="vr-intro"><p>Короткие практики для артикуляции, дыхания и интонации. Начните с одного упражнения — и возвращайтесь к нему, пока оно не станет привычкой.</p></div>';
        html += '<div class="vr-exgrid">' + EXES.map(function (e, i) { return exCardHtml(e, i); }).join('') + '</div>';
        return html;
    }

    /* ============================================================
       10. Тексты
       ============================================================ */
    var TX_LEVELS = { r: 'Сложный', a: 'Продвинутый' };

    function txLevelLabel(t) { return TX_LEVELS[t.level] || 'Сложный'; }

    function txTaskState(id) {
        return (D.tt && Array.isArray(D.tt[id])) ? D.tt[id] : [];
    }

    function textReaderHtml(t, idx) {
        var ps = safeArr(t.paragraphs);
        var tasks = safeArr(t.tasks);
        var totalWords = countWords(ps.join(" "));
        var mins = Math.max(1, Math.round(totalWords / 110));
        var done = !!(D.texts && D.texts[t.id]);
        var ticked = txTaskState(t.id);
        var sizeIdx = Math.max(0, Math.min(2, Number(UI.texSize) || 1));
        var sizeCls = ["vr-fs-s", "vr-fs-m", "vr-fs-l"][sizeIdx];
        var html = '<div class="vr-readerbar">' +
            '<button type="button" class="vr-back" data-vra="tex-back">' + ic('arrowL', 15) + 'Все тексты</button>' +
            '<div class="vr-fs" role="group" aria-label="Размер шрифта">' +
                '<button type="button" class="vr-fs-b' + (sizeIdx <= 0 ? ' is-off' : '') + '" data-vra="tex-font" data-id="-1" aria-label="Уменьшить шрифт">A−</button>' +
                '<button type="button" class="vr-fs-b' + (sizeIdx >= 2 ? ' is-off' : '') + '" data-vra="tex-font" data-id="1" aria-label="Увеличить шрифт">A+</button>' +
            '</div>' +
        '</div>';
        html += '<div class="vr-readprog" aria-hidden="true"><i id="vr-readbar"></i></div>';
        html += '<article class="vr-reader ' + sizeCls + '" id="vr-reader" lang="ru">' +
            '<div class="vr-reader-k">' + ic('book', 13) + 'СЛОЖНОЕ ЧТЕНИЕ · ' + esc(txLevelLabel(t)) + '</div>' +
            '<h3 class="vr-reader-title">' + esc(t.title) + '</h3>' +
            '<div class="vr-reader-meta"><span>' + ic('clock', 12) + ' ' + mins + ' мин</span><span>' + totalWords + ' ' + plural(totalWords, ['слово', 'слова', 'слов']) + '</span><span>' + ps.length + ' ' + plural(ps.length, ['абзац', 'абзаца', 'абзацев']) + '</span></div>' +
            (t.purpose ? '<p class="vr-reader-purpose">' + esc(t.purpose) + '</p>' : '') +
            '<div class="vr-reader-text">' + ps.map(function (p, i) {
                return '<p class="vr-readp' + (UI.para === i ? ' is-mark' : '') + '" data-vra="tex-para" data-id="' + i + '" title="Нажмите, чтобы отметить абзац для выразительного чтения">' + esc(p) + '</p>';
            }).join('') + '</div>' +
        '</article>';
        if (tasks.length) {
            html += '<section class="vr-tasks" aria-label="Задания и разбор">' +
                '<div class="vr-tasks-h"><span class="vr-tasks-t">' + ic('spark', 14) + 'Задания и разбор</span><span class="vr-tasks-n">' + ticked.length + ' / ' + tasks.length + '</span></div>' +
                tasks.map(function (task, i) {
                    var on = ticked.indexOf(i) >= 0;
                    return '<button type="button" class="vr-task' + (on ? ' is-on' : '') + '" data-vra="tex-task" data-id="' + i + '" aria-pressed="' + (on ? 'true' : 'false') + '"><span class="vr-task-box">' + (on ? ic('check', 12) : '') + '</span><span class="vr-task-t">' + esc(task) + '</span></button>';
                }).join('') +
            '</section>';
        }
        html += '<div class="vr-reader-foot"><button type="button" class="vr-btn ' + (done ? 'vr-btn--ghost' : 'vr-btn--amber') + ' vr-btn--full" data-vra="tex-done" data-id="' + esc(t.id) + '">' + ic('check', 15) + (done ? 'Прочитано · снять отметку' : 'Отметить текст прочитанным') + '</button><p>Совет: читайте вслух, делайте паузу на точке с запятой и не теряйте подлежащее.</p></div>';
        return html;
    }

    function renderTexts() {
        if (UI.tex) {
            var cur = textById(UI.tex);
            if (cur) return textReaderHtml(cur);
            UI.tex = "";
        }
        var done = txDoneCount();
        var pct = TEXTS.length ? Math.round(done / TEXTS.length * 100) : 0;
        var html = '<div class="vr-prog">' +
            '<div class="vr-prog-top"><span class="vr-prog-l">' + ic('doc', 14) + 'Сложные тексты</span><span class="vr-prog-r">прочитано <b>' + done + '</b> из ' + TEXTS.length + '</span></div>' +
            '<div class="vr-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="Прочитано текстов"><i style="width:' + pct + '%"></i></div>' +
        '</div>';
        html += '<div class="vr-txintro"><div class="vr-txintro-k">' + ic('book', 14) + 'Интеллектуальная разминка для речи</div><p>Научно-философские тексты с длинными периодами и точной терминологией. Читайте вслух, удерживая паузами границы мысли, а затем отвечайте на задания — вслух или письменно.</p></div>';
        html += '<div class="vr-txlist">' + TEXTS.map(function (t, i) {
            var ps = safeArr(t.paragraphs);
            var words = countWords(ps.join(" "));
            var mins = Math.max(1, Math.round(words / 110));
            var isDone = !!(D.texts && D.texts[t.id]);
            var tasks = safeArr(t.tasks).length;
            return '<button type="button" class="vr-txcard' + (isDone ? ' is-done' : '') + '" data-vra="tex-open" data-id="' + esc(t.id) + '" style="--i:' + Math.min(i, 10) + '">' +
                '<span class="vr-txnum">' + pad2(i + 1) + '</span>' +
                '<span class="vr-txmain">' +
                    '<span class="vr-txtags"><span class="vr-tag vr-tag--' + esc(t.level || 'r') + '">' + esc(txLevelLabel(t)) + '</span>' + (isDone ? '<span class="vr-tag vr-tag--done">' + ic('check', 10) + ' прочитано</span>' : '') + '</span>' +
                    '<span class="vr-txtitle">' + esc(t.title) + '</span>' +
                    '<span class="vr-txdur">' + ps.length + ' ' + plural(ps.length, ['абзац', 'абзаца', 'абзацев']) + ' · ' + mins + ' мин чтения · ' + tasks + ' ' + plural(tasks, ['задание', 'задания', 'заданий']) + '</span>' +
                '</span>' +
                '<span class="vr-txarrow">' + ic('arrow', 18) + '</span>' +
            '</button>';
        }).join('') + '</div>';
        return html;
    }

    function updateReadProgress() {
        var bar = byId("vr-readbar");
        if (!bar) return;
        try {
            var r = byId("vr-reader");
            if (!r) { bar.style.width = "0%"; return; }
            var rect = r.getBoundingClientRect();
            var vh = window.innerHeight || 800;
            var total = rect.height - vh * 0.45;
            var passed = (vh * 0.55 - rect.top);
            var pct = total > 60 ? Math.max(0, Math.min(1, passed / total)) : 1;
            bar.style.width = Math.round(pct * 100) + "%";
        } catch (e) { /* ignore */ }
    }

    /* ============================================================
       11. Голос власти — витрина вкладки + постоянная сцена тренажёра
       ============================================================ */
    function voiceStats() {
        var hist = readVoiceHistory();
        var best = 0;
        hist.forEach(function (h) { var v = Number(h.overall) || 0; if (v > best) best = v; });
        return { sessions: hist.length, best: best };
    }

    function renderVoice() {
        var open = !!UI.voiceOpen;
        var st = voiceStats();
        var vt = window.VoicePowerTrainer;
        var exCount = (vt && vt._exercises && vt._exercises.length) ? vt._exercises.length : 10;
        var html = '<section class="vr-voice">' +
            '<div class="vr-voice-hero">' +
                '<div class="vr-voice-copy">' +
                    '<div class="vr-kicker"><span class="vr-kicker-dot"></span>ЛОКАЛЬНЫЙ АНАЛИЗ · ГОЛОС</div>' +
                    '<h2 class="vr-voice-title">Голос <em>власти</em></h2>' +
                    '<p class="vr-voice-sub">Тридцать секунд речи — и вы увидите, как звучит ваш голос: темп, паузы, энергетика и уверенность.</p>' +
                    '<div class="vr-hero-pills"><span class="vr-pill">' + ic('timer', 13) + '30 секунд</span><span class="vr-pill">' + ic('shield', 13) + 'аудио не уходит с устройства</span></div>' +
                    '<button type="button" class="vr-btn vr-btn--amber vr-btn--lg vr-voice-go" data-vra="' + (open ? 'voice-close' : 'voice-open') + '">' + ic(open ? 'chevron' : 'mic', 16) + (open ? 'Свернуть тренажёр' : 'Открыть тренажёр') + '</button>' +
                '</div>' +
                '<div class="vr-voice-art" aria-hidden="true"><i class="vr-va vr-va-1"></i><i class="vr-va vr-va-2"></i><i class="vr-va vr-va-3"></i><span class="vr-va-core">' + ic('voice', 30) + '</span></div>' +
            '</div>';
        if (open) html += '<div class="vr-voice-hint">' + ic('arrow', 14) + '<span>Тренажёр открыт ниже: выберите упражнение, нажмите «Начать 30 секунд» и говорите.</span></div>';
        html += '<div class="vr-vstats">' +
            '<div class="vr-vstat"><b>' + st.sessions + '</b><span>' + plural(st.sessions, ['сессия', 'сессии', 'сессий']) + '</span></div>' +
            '<div class="vr-vstat"><b>' + (st.best ? st.best : '—') + '</b><span>лучший балл</span></div>' +
            '<div class="vr-vstat"><b>' + exCount + '</b><span>сценариев речи</span></div>' +
        '</div>';
        html += '<div class="vr-vhow">' +
            '<div class="vr-vhow-row"><span class="vr-vhow-n">01</span><div><b>Выберите сценарий</b><span>Объяснить идею за 30 секунд, убедительный аргумент, публичная речь, чёткая дикция.</span></div></div>' +
            '<div class="vr-vhow-row"><span class="vr-vhow-n">02</span><div><b>Говорите тридцать секунд</b><span>Микрофон анализируется прямо в браузере: запись никуда не отправляется.</span></div></div>' +
            '<div class="vr-vhow-row"><span class="vr-vhow-n">03</span><div><b>Получите разбор</b><span>Темп, паузы, энергетика, чёткость речи — и конкретные советы для следующего дубля.</span></div></div>' +
        '</div></section>';
        return html;
    }

    /* ---------- DOM: оболочка панели ---------- */
    var eventsHooked = false;

    function ensurePanel() { return byId("vocab-panel"); }

    function ensureRoot() {
        var p = ensurePanel();
        if (!p) return null;
        var root = byId("vr-root");
        if (!root) {
            root = document.createElement("div");
            root.id = "vr-root";
            root.className = "vr-root";
            var body = document.createElement("div");
            body.id = "vr-body";
            body.className = "vr-body";
            var pane = document.createElement("div");
            pane.id = "vr-voice-pane";
            pane.className = "vr-voice-pane";
            pane.hidden = true;
            var slot = byId("hardware-speech-slot");
            if (!slot) {
                slot = document.createElement("div");
                slot.id = "hardware-speech-slot";
                slot.className = "vr-voice-slot";
            }
            pane.appendChild(slot);
            root.appendChild(body);
            root.appendChild(pane);
            try { p.innerHTML = ""; } catch (e) { /* ignore */ }
            p.appendChild(root);
            return root;
        }
        if (root.parentNode !== p) {
            try { p.appendChild(root); } catch (e) { /* ignore */ }
        }
        return root;
    }

    function adoptVoiceSlot() {
        var pane = byId("vr-voice-pane");
        if (!pane) return null;
        var slot = byId("hardware-speech-slot");
        if (!slot) {
            slot = document.createElement("div");
            slot.id = "hardware-speech-slot";
            slot.className = "vr-voice-slot";
            pane.appendChild(slot);
        } else if (slot.parentNode !== pane) {
            try { pane.appendChild(slot); } catch (e) { /* ignore */ }
        }
        return slot;
    }

    function syncVoice() {
        var pane = byId("vr-voice-pane");
        if (!pane) return;
        var open = UI.tab === "voice" && !!UI.voiceOpen;
        try { pane.hidden = !open; } catch (e) { /* ignore */ }
        var vt = window.VoicePowerTrainer;
        try {
            if (open) {
                if (vt && typeof vt.mount === "function") vt.mount();
            } else if (vt && typeof vt._stop === "function" && vt._state && vt._state.recording) {
                vt._stop();
            }
        } catch (e) { /* тренажёр не должен ломать вкладку */ }
    }

    function isActive() {
        try {
            var v = byId("view-vocab");
            return !!(v && v.classList && v.classList.contains("active"));
        } catch (e) { return false; }
    }

    /* ---------- рендер ---------- */
    function html(tab) {
        var t = (typeof tab === "string" && tab) ? tab : UI.tab;
        var content;
        try {
            if (t === "twisters") content = renderTwisters();
            else if (t === "diction") content = renderDiction();
            else if (t === "texts") content = renderTexts();
            else if (t === "voice") content = renderVoice();
            else content = renderWords();
        } catch (e) {
            content = '<div class="vr-empty"><b>Не удалось собрать раздел</b><p>Попробуйте переключить вкладку ещё раз.</p></div>';
        }
        return heroHtml() + tabsHtml(t) + '<div class="vr-panel" id="vr-panel" role="tabpanel">' + content + '</div>';
    }

    function paint() {
        var p = ensurePanel();
        if (!p) return;
        loadD();
        ensureRoot();
        adoptVoiceSlot();
        var body = byId("vr-body");
        if (body) {
            try {
                body.innerHTML = html();
                // каскад карточек проигрываем только при входе на вкладку, а не на каждый клик
                var fresh = UI._paintedTab !== UI.tab;
                UI._paintedTab = UI.tab;
                body.classList.toggle("vr-enter", fresh);
            } catch (e) {
                try { body.innerHTML = '<div class="vr-empty"><b>Раздел «Речь» временно недоступен</b><p>Обновите страницу.</p></div>'; } catch (e2) { /* ignore */ }
            }
        }
        syncVoice();
        updateReadProgress();
        paintWordDay();
    }

    function render() {
        var p = ensurePanel();
        if (!p) return;
        if (isActive() || !byId("vr-root")) paint();
        else { try { adoptVoiceSlot(); paintWordDay(); } catch (e) { /* ignore */ } }
    }

    function onEnter() { UI._paintedTab = ""; paint(); }

    /* ---------- действия ---------- */
    function selectTab(id) {
        if (id !== "twisters" && UI.twTiming) {
            clearTwTimer();
            UI.twTiming = false;
            UI.twTime = 0;
        }
        if (id === "texts" && UI.tab !== "texts") { UI.tex = ""; UI.para = -1; }
        UI.tab = id || "words";
        paint();
    }

    function openWordFromDay(id) {
        var w = wordById(id);
        if (!w) return;
        for (var i = 0; i < WORDS.length; i++) if (WORDS[i].id === id) { UI.wpage = Math.ceil((i + 1) / ST.WPAGE); break; }
        UI.q = ""; UI.topic = "all"; UI.wlvl = "all";
        UI.openWord = id; UI.wtip = ""; UI.wordSit = ""; UI.sitOpen = false;
        paint();
        try {
            var card = document.querySelector(".vr-wcard.is-open");
            revealEl(card, 132);
        } catch (e) { /* ignore */ }
    }

    function onExDone(id) {
        var ex = null;
        EXES.forEach(function (e) { if (e.id === id) ex = e; });
        if (!ex) return;
        loadD();
        if (D.ex[id]) {
            delete D.ex[id];
            toast("Отметка снята");
        } else {
            D.ex[id] = 1;
            bump("exercises");
            click(784);
            toast("Упражнение выполнено. Отличная работа!");
        }
        saveD();
        paint();
    }

    function onTaskToggle(idxRaw) {
        var t = textById(UI.tex);
        if (!t) return;
        var idx = Number(idxRaw);
        if (!isFinite(idx)) return;
        loadD();
        if (!D.tt) D.tt = {};
        var arr = Array.isArray(D.tt[t.id]) ? D.tt[t.id].slice() : [];
        var pos = arr.indexOf(idx);
        if (pos >= 0) arr.splice(pos, 1);
        else { arr.push(idx); arr.sort(function (a, b) { return a - b; }); }
        D.tt[t.id] = arr;
        saveD();
        click(pos >= 0 ? 494 : 660);
        if (pos < 0) toast("Пункт отмечен. " + arr.length + " из " + safeArr(t.tasks).length);
        paint();
        updateReadProgress();
    }

    function onTexDone(id) {
        if (!id) id = UI.tex;
        var t = textById(id);
        if (!t) return;
        loadD();
        if (D.texts[id]) {
            delete D.texts[id];
            toast("Отметка снята");
        } else {
            D.texts[id] = 1;
            bump("texts");
            click(784);
            toast("Текст прочитан. Отличная работа!");
        }
        saveD();
        paint();
        updateReadProgress();
    }

    function onDocClick(ev) {
        try {
            var view = byId("view-vocab");
            if (!view || !view.classList || !view.classList.contains("active")) return;
            var el = ev.target;
            var hit = null;
            while (el && el !== document && el.nodeType === 1) {
                if (el.getAttribute && el.getAttribute("data-vra")) { hit = el; break; }
                el = el.parentNode;
            }
            if (!hit) return;
            var act = hit.getAttribute("data-vra");
            var id = hit.getAttribute("data-id") || "";
            if (!act) return;
            switch (act) {
                case "tab": selectTab(id); break;
                case "wtopic": UI.topic = id; UI.wpage = 1; UI.openWord = ""; paint(); break;
                case "wlevel": UI.wlvl = id; UI.wpage = 1; paint(); break;
                case "wmore": UI.wpage = Math.min(999, (Number(UI.wpage) || 1) + 1); paintWordList(); break;
                case "wreset": UI.q = ""; UI.topic = "all"; UI.wlvl = "all"; UI.wpage = 1; paint(); break;
                case "wclear": UI.q = ""; UI.wpage = 1; paint(); break;
                case "word": UI.openWord = (UI.openWord === id) ? "" : id; UI.wtip = ""; UI.wordSit = ""; UI.sitOpen = false; paint(); break;
                case "word-open": openWordFromDay(id); break;
                case "word-sit": UI.wordSit = id; UI.sitOpen = false; paint(); break;
                case "sit-toggle": UI.sitOpen = !UI.sitOpen; paint(); break;
                case "word-know": onKnow(id, true); break;
                case "word-again": onKnow(id, false); break;
                case "word-say": onWordSay(id); break;
                case "tw-sound": clearTwTimer(); UI.twSound = id || "all"; UI.tw = ""; UI.twpage = 1; UI.twTiming = false; UI.twTime = 0; paint(); break;
                case "tw-level": clearTwTimer(); UI.twLvl = Number(id) || 0; UI.tw = ""; UI.twpage = 1; UI.twTiming = false; UI.twTime = 0; paint(); break;
                case "twreset": twResetFilter(); break;
                case "tw-pick": if (id) twPick(id, true); break;
                case "tw-next": twNext(); break;
                case "tw-say": twSay(); break;
                case "tw-timer": if (UI.twTiming) stopTw(true); else startTw(); break;
                case "tw-more": UI.twpage = Math.min(999, (Number(UI.twpage) || 1) + 1); twRePaintList(); break;
                case "ex": UI.ex = (UI.ex === id) ? "" : id; paint(); break;
                case "ex-done": onExDone(id); break;
                case "tex-open": UI.tex = id; UI.para = -1; paint(); updateReadProgress(); try { window.scrollTo(0, 0); } catch (e) { /* ignore */ } break;
                case "tex-back": UI.tex = ""; UI.para = -1; paint(); break;
                case "tex-font": UI.texSize = Math.max(0, Math.min(2, (Number(UI.texSize) || 1) + (Number(id) || 0))); paint(); updateReadProgress(); break;
                case "tex-para": UI.para = (UI.para === Number(id)) ? -1 : Number(id); paint(); updateReadProgress(); break;
                case "tex-task": onTaskToggle(id); break;
                case "tex-done": onTexDone(id); break;
                case "voice-open": UI.tab = "voice"; UI.voiceOpen = true; paint(); revealEl(byId("vr-voice-pane"), 132); break;
                case "voice-close": UI.voiceOpen = false; paint(); break;
                default: break;
            }
        } catch (e) { /* ignore */ }
    }

    function onDocInput(ev) {
        try {
            var t = ev.target;
            if (!t || t.id !== "vr-q") return;
            UI.q = String(t.value || "");
            UI.wpage = 1;
            var x = byId("vr-qx");
            if (x) { try { x.hidden = !UI.q; } catch (e) { /* ignore */ } }
            paintWordList();
        } catch (e) { /* ignore */ }
    }

    function hookEvents() {
        if (eventsHooked) return;
        eventsHooked = true;
        try { document.addEventListener("click", onDocClick, true); } catch (e) { /* ignore */ }
        try { document.addEventListener("input", onDocInput, true); } catch (e) { /* ignore */ }
        try {
            window.addEventListener("scroll", function () { if (UI.tab === "texts" && UI.tex) updateReadProgress(); }, { passive: true });
        } catch (e) {
            try { window.addEventListener("scroll", function () { if (UI.tab === "texts" && UI.tex) updateReadProgress(); }); } catch (e2) { /* ignore */ }
        }
    }

    function hookSwitchView() {
        if (window.__vocabHooked || typeof window.switchView !== "function") return;
        var orig = window.switchView;
        var wrapped = function () {
            var r = orig.apply(this, arguments);
            try {
                if (isActive()) {
                    setTimeout(function () { if (isActive()) onEnter(); }, 30);
                } else {
                    if (UI.twTiming) { clearTwTimer(); UI.twTiming = false; UI.twTime = 0; }
                    var vt = window.VoicePowerTrainer;
                    if (vt && typeof vt._stop === "function" && vt._state && vt._state.recording) vt._stop();
                }
            } catch (e) { /* ignore */ }
            return r;
        };
        try {
            wrapped.__vocabOrig = orig;
            wrapped.__vocabWrapped = true;
            window.switchView = wrapped;
            window.__vocabHooked = true;
        } catch (e) { /* ignore */ }
    }

    function injectCss() {
        try {
            if (typeof document === "undefined" || !document.head) return;
            if (document.getElementById("vr-style")) return;
            var l = document.createElement("link");
            l.id = "vr-style";
            l.rel = "stylesheet";
            l.href = "css/vocab_pro.css";
            document.head.appendChild(l);
        } catch (e) { /* ignore */ }
    }

    function startWatch() {
        if (window.__vrWatch) return;
        try {
            window.__vrWatch = setInterval(function () {
                try {
                    var p = byId("vocab-panel");
                    if (!p) return;
                    if (!byId("vr-root")) {
                        ensureRoot();
                        adoptVoiceSlot();
                        if (isActive()) paint();
                        return;
                    }
                    var pane = byId("vr-voice-pane");
                    var slot = byId("hardware-speech-slot");
                    if (pane && slot && slot.parentNode !== pane) pane.appendChild(slot);
                    if (isActive() && UI.tab === "voice" && UI.voiceOpen) syncVoice();
                } catch (e) { /* ignore */ }
            }, 700);
        } catch (e) { /* ignore */ }
    }

    function stopAll() {
        clearTwTimer();
        if (UI.twTiming) { UI.twTiming = false; UI.twTime = 0; }
        try {
            var vt = window.VoicePowerTrainer;
            if (vt && typeof vt._stop === "function" && vt._state && vt._state.recording) vt._stop();
        } catch (e) { /* ignore */ }
    }

    function init() {
        try { loadD(); } catch (e) { /* ignore */ }
        try { injectCss(); } catch (e) { /* ignore */ }
        try { if (ensurePanel()) { ensureRoot(); adoptVoiceSlot(); } } catch (e) { /* ignore */ }
        try { hookEvents(); } catch (e) { /* ignore */ }
        try { hookSwitchView(); } catch (e) { /* ignore */ }
        try {
            if (isActive() || !byId("vr-root")) render();
            paintWordDay();
        } catch (e) { /* ignore */ }
        try { startWatch(); } catch (e) { /* ignore */ }
        try {
            if (typeof document !== "undefined" && document.addEventListener) {
                document.addEventListener("DOMContentLoaded", function () {
                    try { hookSwitchView(); if (ensurePanel() && isActive()) render(); } catch (e) { /* ignore */ }
                });
            }
        } catch (e) { /* ignore */ }
    }

    window.VocabModule = {
        render: render,
        onEnter: onEnter,
        normalizeState: normalizeState,
        html: html,
        data: DATA,
        _ui: UI,
        _data: DATA,
        _stop: stopAll
    };
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["vocab"] = true;

    try { init(); } catch (e) { /* модуль не должен ломать загрузку приложения */ }
})();
