/* SYNAPSE · РЕЧЬ: словарь, ситуации, скороговорки, дикция, тексты, прогресс.
   Базовый материал — js/vocab_data.js (window.VOCAB_BASE), дополнительный —
   js/vocab_extra.js (window.VOCAB_EXTRA). Порядок загрузки важен:
   в APP_MODULES vocab_data идёт раньше vocab. Если дополнения нет или оно
   битое, модуль работает на базе — речь в приложении не отключается. */
(function () {
    "use strict";

    var DATA = (function () {
        var base = (window.VOCAB_BASE && typeof window.VOCAB_BASE.CO1 === "function")
            ? window.VOCAB_BASE.CO1()
            : null;
        if (!base) {
            /* База не загрузилась — пустой каркас, чтобы модуль не падал. */
            base = { topics: {}, levels: {}, words: [], situations: [], twisters: [], exercises: [], texts: [] };
        }
        /* Неизменяемый каркас: при слиянии не портим VOCAB_BASE. */
        var d = {
            topics: base.topics || {},
            levels: base.levels || {},
            words: (base.words || []).slice(),
            situations: (base.situations || []).slice(),
            twisters: (base.twisters || []).slice(),
            exercises: (base.exercises || []).slice(),
            texts: (base.texts || []).slice()
        };
        var extra = window.VOCAB_EXTRA;
        if (extra && typeof extra === "object") {
            var seen = {}, i, list, item, key;
            var merge = function (target, add, keyOf) {
                if (!add || typeof add.length !== "number") return;
                for (i = 0; i < add.length; i++) {
                    item = add[i];
                    if (!item) continue;
                    key = keyOf(item);
                    if (!key) continue;
                    if (seen[key] === undefined) {
                        target.push(item);
                        seen[key] = target.length - 1;
                    } else if (target[seen[key]] === undefined) {
                        target[seen[key]] = item;
                    }
                }
            };
            /* Слова и скороговорки сверяем по содержанию: дубли не нужны. */
            merge(d.words, extra.words, function (w) { return w && w.base ? "w:" + w.base : ""; });
            merge(d.twisters, extra.twisters, function (x) { return x && x.text ? "t:" + x.text : ""; });
            merge(d.situations, extra.situations, function (x) { return x && x.id ? "s:" + x.id : ""; });
            merge(d.exercises, extra.exercises, function (x) { return x && x.id ? "e:" + x.id : ""; });
            merge(d.texts, extra.texts, function (x) { return x && x.id ? "x:" + x.id : ""; });
        }
        return d;
    }());

    var CSS = ".vx-wrap{display:flex;flex-direction:column;gap:12px;padding:2px 0 18px} .vx-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px} .vx-title{font-size:15px;letter-spacing:.22em;color:var(--amber);text-transform:uppercase} .vx-sub{font-size:11px;color:var(--ash);line-height:1.45;margin-top:4px;max-width:640px} .vx-day{flex:0 0 auto;border:1px solid var(--line-bright);padding:8px 10px;min-width:120px;max-width:190px;background:var(--bg-panel-2)} .vx-day-l{font-size:9px;letter-spacing:.2em;color:var(--amber-dim);text-transform:uppercase} .vx-day-w{font-size:14px;color:var(--text);margin-top:3px;word-break:break-word} .vx-day-m{font-size:10px;color:var(--ash);margin-top:3px;line-height:1.35} .vx-tabs{display:flex;gap:6px;flex-wrap:wrap;position:sticky;top:0;z-index:3;padding:6px 0;background:var(--bg)} .vx-tab{flex:1 1 auto;min-height:40px;min-width:78px;padding:8px 10px;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--ash);background:var(--bg-panel);border:1px solid var(--line);cursor:pointer;font-family:inherit;transition:color .15s,border-color .15s} .vx-tab:hover{color:var(--amber-bright);border-color:var(--line-bright)} .vx-tab.on{color:var(--amber);border-color:var(--amber-dim);background:var(--bg-panel-2)} .vx-tab .vx-n{color:var(--amber-dim);margin-left:4px;font-size:10px} .vx-body{display:flex;flex-direction:column;gap:12px} .vx-card{border:1px solid var(--line);background:var(--bg-panel);padding:14px 16px;position:relative} .vx-card-t{font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:var(--amber);margin-bottom:10px;display:flex;justify-content:space-between;gap:8px;align-items:center} .vx-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center} .vx-row.between{justify-content:space-between} .vx-lbl{font-size:10px;letter-spacing:.18em;text-transform:uppercase;color:var(--amber-dim)} .vx-muted{font-size:11px;color:var(--ash);line-height:1.5} .vx-sep{height:1px;background:var(--line);margin:10px 0} .vx-btn{min-height:40px;padding:9px 14px;font-family:inherit;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--amber);background:transparent;border:1px solid var(--line-bright);cursor:pointer;transition:background .15s,color .15s,border-color .15s} .vx-btn:hover{background:var(--bg-panel-2);border-color:var(--amber-dim)} .vx-btn.on,.vx-btn.sel{background:var(--amber);color:var(--bg);border-color:var(--amber)} .vx-btn.soft{color:var(--ash)} .vx-btn.warn{color:var(--danger);border-color:var(--danger)} .vx-btn[disabled]{opacity:.35;cursor:not-allowed} .vx-btn.sm{min-height:34px;padding:6px 10px;font-size:10px} .vx-chips{display:flex;gap:6px;flex-wrap:wrap} .vx-chips.scroll{max-height:132px;overflow:auto;padding-right:2px} .vx-chip{min-height:40px;padding:8px 12px;font-family:inherit;font-size:11px;color:var(--ash);background:var(--bg-panel-2);border:1px solid var(--line);cursor:pointer;white-space:nowrap} .vx-chip:hover{color:var(--amber-bright);border-color:var(--line-bright)} .vx-chip.on{color:var(--amber);border-color:var(--amber-dim);background:var(--bg)} .vx-chip .vx-cn{color:var(--amber-dim);margin-left:5px;font-size:10px} .vx-list{display:flex;flex-direction:column;gap:6px;max-height:62vh;overflow:auto;padding-right:2px} .vx-item{display:flex;gap:10px;align-items:flex-start;justify-content:space-between;border:1px solid var(--line);background:var(--bg-panel);padding:10px 12px} .vx-item-main{min-width:0;flex:1 1 auto} .vx-word{font-size:15px;color:var(--text);word-break:break-word} .vx-word small{font-size:10px;color:var(--ash);margin-left:6px;letter-spacing:.06em} .vx-mean{font-size:12px;color:var(--text);line-height:1.45;margin-top:4px} .vx-ex{font-size:11px;color:var(--ash);line-height:1.45;margin-top:4px;font-style:italic} .vx-syn{font-size:10px;color:var(--amber-dim);margin-top:5px;letter-spacing:.04em} .vx-lvl{font-size:9px;letter-spacing:.14em;text-transform:uppercase;padding:2px 6px;border:1px solid var(--line-bright);color:var(--ash);white-space:nowrap} .vx-lvl.b{color:var(--amber-dim);border-color:var(--line)} .vx-lvl.a{color:var(--amber);border-color:var(--amber-dim)} .vx-lvl.r{color:var(--danger);border-color:var(--danger)} .vx-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(92px,1fr));gap:8px} .vx-stat{border:1px solid var(--line);background:var(--bg-panel-2);padding:10px} .vx-stat .v{font-size:18px;color:var(--amber);line-height:1.1} .vx-stat .k{font-size:9px;letter-spacing:.14em;text-transform:uppercase;color:var(--ash);margin-top:5px} .vx-flash{border:1px solid var(--line-bright);background:var(--bg-panel);padding:18px 16px;text-align:center;min-height:196px;display:flex;flex-direction:column;gap:10px;justify-content:center} .vx-flash .w{font-size:24px;color:var(--text);word-break:break-word} .vx-flash .q{font-size:11px;color:var(--ash);line-height:1.5} .vx-flash .ans{font-size:12px;color:var(--amber-bright);line-height:1.5} .vx-box{display:flex;gap:6px;justify-content:center} .vx-box span{width:9px;height:9px;border:1px solid var(--amber-dim)} .vx-box span.f{background:var(--amber)} .vx-center{text-align:center;padding:14px 6px;color:var(--ash);font-size:12px;line-height:1.6} .vx-para{font-size:13px;line-height:1.65;color:var(--text);margin-bottom:10px} .vx-para.click{cursor:pointer} .vx-para.click:hover{color:var(--amber-bright)} .vx-big{font-size:16px;line-height:1.6;color:var(--text)} .vx-steps{margin:8px 0 0;padding-left:18px;font-size:12px;color:var(--text);line-height:1.6} .vx-steps li{margin-bottom:5px} .vx-who{font-size:9px;letter-spacing:.16em;text-transform:uppercase;color:var(--amber-dim);margin-bottom:2px} .vx-line{padding:8px 10px;border-left:2px solid var(--line-bright);background:var(--bg-panel-2);margin-bottom:6px;font-size:12px;line-height:1.5;color:var(--text)} .vx-timer{font-size:30px;letter-spacing:.06em;color:var(--amber);line-height:1} .vx-bar{height:6px;background:var(--bg-panel-2);border:1px solid var(--line);overflow:hidden} .vx-bar i{display:block;height:100%;background:var(--amber);transition:width .25s} .vx-ok{color:var(--amber-bright)} .vx-bad{color:var(--danger)} .vx-wordmark{letter-spacing:.16em} @media (max-width:420px){.vx-tab{min-width:64px;padding:8px 6px;font-size:10px;letter-spacing:.08em}.vx-tabs{gap:4px}.vx-head{flex-direction:column}.vx-day{max-width:none;width:100%}.vx-flash .w{font-size:20px}.vx-list{max-height:56vh}} .vx-input{width:100%;box-sizing:border-box;min-height:72px;padding:10px 12px;font-family:inherit;font-size:13px;line-height:1.5;color:var(--text);background:var(--bg-panel-2);border:1px solid var(--line-bright);resize:vertical} .vx-input:focus{outline:none;border-color:var(--amber-dim)} .vx-input::placeholder{color:var(--ash-dark)}";

    /* ------------------------------------------------------------------
       SVG-иллюстрации. Рисуются строками, без внешних файлов и картинок.
       Все линии идут через currentColor/переменные темы, поэтому светлая
       тема ничего не ломает. Анимации — только на transform/opacity.
       ------------------------------------------------------------------ */
    var VOCAB_ART = {
        words: '<path d="M4 6 h11 a1 1 0 0 1 1 1 v12 a1 1 0 0 1-1 1 H4 Z"/><path d="M8 9 h5 M8 12 h5 M8 15 h3"/><path d="M16 8 h4 v11 a1 1 0 0 1-1 1 h-3"/>',
        situations: '<path d="M4 5 h9 a1 1 0 0 1 1 1 v8 a1 1 0 0 1-1 1 H8 l-4 3 v-3 H4 Z"/><path d="M17 9 h3 a1 1 0 0 1 1 1 v6 a1 1 0 0 1-1 1 h-1 v2 l-3-2 h-1"/>',
        twisters: '<path d="M3 8 h9 a2.5 2.5 0 1 0-2.5-2.5"/><path d="M3 12 h13 a2.5 2.5 0 1 1-2.5 2.5"/><path d="M3 16 h7"/>',
        diction: '<rect x="3" y="11" width="2.6" height="6" rx="1"/><rect x="7.4" y="7" width="2.6" height="10" rx="1"/><rect x="11.8" y="4" width="2.6" height="13" rx="1"/><rect x="16.2" y="9" width="2.6" height="8" rx="1"/><rect x="20.6" y="12" width="2.6" height="5" rx="1"/>',
        texts: '<path d="M4 5 h7 v14 H4 Z"/><path d="M11 5 h6 v14 h-6"/><path d="M13 9 h2 M13 12 h2 M13 15 h2 M6 9 h3 M6 12 h3 M6 15 h3"/>'
    };

    // Цвет иконки блока: у каждого свой оттенок, чтобы блоки читались.
    var VOCAB_TINT = {
        words: "var(--amber)",
        situations: "var(--amber-bright)",
        twisters: "var(--amber-dim)",
        diction: "var(--amber)",
        texts: "var(--amber-bright)"
    };

    // Крупная иллюстрация блока (шапка раздела).
    function blockArt(key) {
        var art = VOCAB_ART[key];
        if (!art) return "";
        return '<svg class="vi vi-lg" viewBox="0 0 24 24" width="26" height="26"' +
            ' aria-hidden="true" focusable="false" style="color:' + (VOCAB_TINT[key] || "var(--amber)") + '">' +
            '<g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
            art + "</g></svg>";
    }

    // Маленькая иконка блока (15px) — для плотных рядов кнопок.
    function blockGlyph(key) {
        var art = VOCAB_ART[key];
        if (!art) return "";
        return '<svg class="vi vi-sm" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false">' +
            '<g fill="none" stroke="' + (VOCAB_TINT[key] || "var(--amber)") + '" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
            art + "</g></svg>";
    }

    // «Волна звука» для скороговорок: столбики дышат по очереди.
    function soundWave() {
        var bars = "";
        var xs = [3, 6, 9, 12, 15, 18, 21];
        var hs = [6, 11, 16, 20, 16, 11, 6];
        for (var i = 0; i < xs.length; i++) {
            var h = hs[i];
            var why = 24 - h;
            var y1 = why / 2;
            var y2 = 12 + h / 2;
            var when = i * 0.09;
            bars += '<line class="vi-wbar" x1="' + xs[i] + '" y1="' + y1 + '" x2="' + xs[i] + '" y2="' + y2 +
                '" stroke-linecap="round" style="--vi-d:' + when + 's"/>';
        }
        return '<svg class="vi vi-wave" viewBox="0 0 24 24" width="40" height="26" aria-hidden="true" focusable="false">' +
            '<g fill="none" stroke="var(--amber)" stroke-width="2">' + bars + "</g></svg>";
    }

    // Столбики для дикции: заполненные — доля отработанного таймера.
    function dictionBars(done, total) {
        var d = Number(done) || 0;
        var t = Number(total) || 0;
        var pct = 0;
        if (t > 0) pct = Math.round((d / t) * 100);
        if (pct < 0) pct = 0;
        if (pct > 100) pct = 100;
        var on = Math.round(pct / 20);
        var bars = "";
        for (var i = 0; i < 5; i++) {
            var h = 6 + i * 3;
            var cls = i < on ? "vi-dbar on" : "vi-dbar";
            var x = 2 + i * 4.2;
            var y = 22 - h;
            var when = i * 0.12;
            bars += '<rect class="' + cls + '" x="' + x + '" y="' + y + '" width="2.8" height="' + h +
                '" rx="1" style="--vi-d:' + when + 's"/>';
        }
        return '<svg class="vi vi-bars" viewBox="0 0 24 24" width="40" height="26" role="img" aria-label="Отработано ' + pct + '%">' +
            '<g stroke="none">' + bars + "</g></svg>";
    }

    // Кружок уровня владения словом: дуга «освоено box из max».
    function masteryArc(box, max) {
        var m = Number(max) > 0 ? Number(max) : 5;
        var b = Number(box) || 0;
        if (b < 0) b = 0;
        if (b > m) b = m;
        var r = 7;
        var len = 2 * Math.PI * r;
        var off = len * (1 - b / m);
        var pct = Math.round((b / m) * 100);
        return '<svg class="vi vi-arc" viewBox="0 0 20 20" width="20" height="20" role="img" aria-label="Освоено ' + b + ' из ' + m + ' (' + pct + '%)">' +
            '<circle cx="10" cy="10" r="' + r + '" fill="none" stroke="var(--line-bright)" stroke-width="2"/>' +
            '<circle class="vi-arc-fg" cx="10" cy="10" r="' + r + '" fill="none" stroke="var(--amber)" stroke-width="2"' +
            ' stroke-linecap="round" stroke-dasharray="' + len.toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '"' +
            ' transform="rotate(-90 10 10)"/>' +
            '<text x="10" y="13" text-anchor="middle" font-size="7" fill="var(--ash)">' + b + "</text></svg>";
    }

    // CSS иллюстраций — приклеивается к основному стилю модуля.
    var ART_CSS = ".vi{display:inline-block;vertical-align:-4px;flex:0 0 auto;overflow:visible}" +
        ".vi-lg{width:26px;height:26px}.vi-sm{width:15px;height:15px}" +
        ".vx-card-t .vi-lg{margin-right:6px;vertical-align:-7px}" +
        ".vi-tag{display:inline-flex;align-items:center;gap:5px}" +
        ".vi-wave{height:24px;vertical-align:-6px}" +
        ".vi-wbar{animation:viWave 1.8s ease-in-out infinite;animation-delay:var(--vi-d,0s);transform-origin:center}" +
        "@keyframes viWave{0%,100%{transform:scaleY(.55);opacity:.5}50%{transform:scaleY(1);opacity:1}}" +
        ".vi-bars .vi-dbar{fill:var(--bg-panel-2);stroke:none;transition:fill .3s ease}" +
        ".vi-bars .vi-dbar.on{fill:var(--amber);animation:viBar 1.6s ease-in-out infinite;animation-delay:var(--vi-d,0s)}" +
        "@keyframes viBar{0%,100%{opacity:.75}50%{opacity:1}}" +
        ".vi-arc-fg{transition:stroke-dashoffset .5s cubic-bezier(.4,.1,.2,1)}" +
        "@media (prefers-reduced-motion: reduce){.vi-wbar,.vi-bars .vi-dbar.on{animation:none}.vi-arc-fg{transition:none}}" +
        "@media (max-width:420px){.vi-wave,.vi-bars{display:none}}";

    var MOD_KEY = "vocab";
    var ST = {
        FOCUS: 25 * 60,
        EX: 60,
        TW: 45,
        TEXT: 120,
        TICK: 250,
        DAY_MS: 86400000,
        GOOD_MS: 4 * 3600000,
        MID_MS: 12 * 3600000,
        BAD_MS: 45 * 60000,
        MAX_BOX: 5
    };

    var TOPICS = DATA.topics || {};
    var LEVELS = DATA.levels || {};
    var WORDS = DATA.words || [];
    var SITS = DATA.situations || [];
    var TWISTERS = DATA.twisters || [];
    var EXES = DATA.exercises || [];
    var TEXTS = DATA.texts || [];
    var CLS = ["vx-lvl b", "vx-lvl a", "vx-lvl r"];

    var TABS = [
        { id: "words", label: "Слова", num: WORDS.length },
        { id: "situations", label: "Ситуации", num: SITS.length },
        { id: "twisters", label: "Скороговорки", num: TWISTERS.length },
        { id: "diction", label: "Дикция", num: EXES.length },
        { id: "texts", label: "Тексты", num: TEXTS.length },
        { id: "progress", label: "Прогресс", num: 0 }
    ];

    var UI = {
        tab: "words",
        topic: "all",
        learnWord: "",
        flip: false,
        learnTip: "",
        sit: "",
        sitPhrase: "",
        sitAnswer: "",
        sitCheck: null,
        tw: "",
        twTiming: false,
        twTime: 0,
        twStart: 0,
        ex: "",
        tex: "",
        texLine: 0,
        focus: 0,
        focusTimer: null,
        twTimer: null,
        tickTimer: null
    };

    var D = { v: 1, cards: {}, said: {}, ex: {}, texts: {}, streak: { last: "", count: 0 }, totals: {}, best: {}, day: "", seenToday: {}, focusM: 0, sitAnswers: {}, sitDrafts: {} };

    /* ---------- строки дня ---------- */
    function today() {
        var d = new Date();
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    function pad2(n) {
        n = Number(n);
        if (!isFinite(n) || n < 0) n = 0;
        return n < 10 ? "0" + Math.floor(n) : String(Math.floor(n));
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

    function pick(i) {
        var n = WORDS.length;
        if (n <= 0) return null;
        i = Number(i);
        if (!isFinite(i)) i = 0;
        i = Math.floor(Math.abs(i)) % n;
        return WORDS[i] || null;
    }

    function wordOfDay() {
        var w = pick(seedOf(today()));
        if (!w) return null;
        if (D.day !== today()) {
            D.day = today();
            D.seenToday = {};
        }
        if (!D.seenToday[w.id]) {
            D.seenToday[w.id] = 1;
            bump("words");
        }
        return w;
    }

    function cardOf(id) {
        var c = D.cards[id];
        if (!c || typeof c !== "object") return { box: 0, seen: 0, right: 0, wrong: 0, due: 0 };
        return c;
    }

    function nowTs() {
        return Date.now();
    }

    function isDue(id) {
        var c = cardOf(id);
        return !c.due || c.due <= nowTs();
    }

    function dueWords() {
        var out = [];
        for (var i = 0; i < WORDS.length; i++) {
            if (isDue(WORDS[i].id)) out.push(WORDS[i]);
        }
        return out;
    }

    function dueCard() {
        var due = dueWords();
        if (!due.length) return null;
        return due[seedOf(today() + "|" + due.length)] || due[0];
    }

    function learnedCount() {
        var n = 0;
        for (var i = 0; i < WORDS.length; i++) {
            if (cardOf(WORDS[i].id).box > 0) n++;
        }
        return n;
    }

    function repeatCount() {
        var n = 0;
        for (var i = 0; i < WORDS.length; i++) {
            if (cardOf(WORDS[i].id).box > 0) n++;
        }
        return n;
    }

    function saidCount() {
        var n = 0;
        Object.keys(D.said).forEach(function (k) {
            var s = D.said[k];
            if (s && Number(s.count) > 0) n++;
        });
        return n;
    }

    function seenCount() {
        var seen = {};
        Object.keys(D.said).forEach(function (k) { seen[k] = 1; });
        Object.keys(D.ex || {}).forEach(function (k) { if (D.ex[k]) seen["e:" + k] = 1; });
        Object.keys(D.texts || {}).forEach(function (k) { if (D.texts[k]) seen["t:" + k] = 1; });
        return Object.keys(seen).length;
    }

    function allPractices() {
        return TWISTERS.length + EXES.length + TEXTS.length;
    }

    function fmtNum(n) {
        n = Number(n);
        if (!isFinite(n) || n < 0) return "0";
        return String(Math.floor(n));
    }

    function fmtDate(ts) {
        if (!ts) return "нет";
        var d = new Date(ts);
        if (isNaN(d.getTime())) return "нет";
        return pad2(d.getDate()) + "." + pad2(d.getMonth() + 1);
    }

    function fmtLeft(ms) {
        var s = Math.ceil(Math.max(0, Number(ms) || 0) / 1000);
        return Math.floor(s / 60) + ":" + pad2(s % 60);
    }

    /* ---------- состояние модуля ---------- */
    function getState() {
        try {
            if (typeof state !== "undefined" && state && typeof state === "object") return state;
        } catch (e) { /* нет глобального состояния */ }
        try {
            if (typeof window !== "undefined" && window.state && typeof window.state === "object") return window.state;
        } catch (e) { /* ignore */ }
        return null;
    }

    function placeholder() {
        return typeof D === "object" && D ? D : { cards: {}, said: {}, ex: {}, texts: {}, streak: { last: "", count: 0 }, totals: {}, best: {} };
    }

    function normalizeState(st) {
        var root = st && typeof st === "object" && !Array.isArray(st) ? st : { modules: {} };
        var mods = root.modules;
        if (!mods || typeof mods !== "object" || Array.isArray(mods)) {
            mods = {};
            try { root.modules = mods; } catch (e) { return placeholder(); }
        }
        var v = mods[MOD_KEY];
        if (!v || typeof v !== "object" || Array.isArray(v)) {
            v = {};
            try { mods[MOD_KEY] = v; } catch (e) { return placeholder(); }
        }
        if (Number(v.v) < 1) v.v = 1;
        if (!v.cards || typeof v.cards !== "object" || Array.isArray(v.cards)) v.cards = {};
        if (!v.said || typeof v.said !== "object" || Array.isArray(v.said)) v.said = {};
        if (!v.ex || typeof v.ex !== "object" || Array.isArray(v.ex)) v.ex = {};
        if (!v.texts || typeof v.texts !== "object" || Array.isArray(v.texts)) v.texts = {};
        if (!v.totals || typeof v.totals !== "object" || Array.isArray(v.totals)) v.totals = {};
        if (!v.best || typeof v.best !== "object" || Array.isArray(v.best)) v.best = {};
        if (!v.streak || typeof v.streak !== "object" || Array.isArray(v.streak)) v.streak = { last: "", count: 0 };
        if (typeof v.streak.last !== "string") v.streak.last = "";
        if (!Object.prototype.hasOwnProperty.call(v.streak, "count")) v.streak.count = 0;
        if (!v.seenToday || typeof v.seenToday !== "object" || Array.isArray(v.seenToday)) v.seenToday = {};
        if (!v.sitAnswers || typeof v.sitAnswers !== "object" || Array.isArray(v.sitAnswers)) v.sitAnswers = {};
        if (!v.sitDrafts || typeof v.sitDrafts !== "object" || Array.isArray(v.sitDrafts)) v.sitDrafts = {};
        if (typeof v.day !== "string") v.day = "";
        var keep = {};
        Object.keys(v.cards).forEach(function (k) {
            var c = v.cards[k];
            if (!c || typeof c !== "object" || Array.isArray(c)) return;
            var box = Math.max(0, Math.min(ST.MAX_BOX, Math.floor(Number(c.box) || 0)));
            if (box <= 0 && !Number(c.seen)) return;
            keep[k] = {
                box: box,
                seen: Math.max(0, Math.floor(Number(c.seen) || 0)),
                right: Math.max(0, Math.floor(Number(c.right) || 0)),
                wrong: Math.max(0, Math.floor(Number(c.wrong) || 0)),
                due: Math.max(0, Number(c.due) || 0)
            };
        });
        v.cards = keep;
        Object.keys(v.said).forEach(function (k) {
            var s = v.said[k];
            if (!s || typeof s !== "object" || Array.isArray(s)) { delete v.said[k]; return; }
            v.said[k] = { count: Math.max(0, Math.floor(Number(s.count) || 0)), last: Math.max(0, Number(s.last) || 0), best: Math.max(0, Math.floor(Number(s.best) || 0)) };
        });
        Object.keys(v.ex).forEach(function (k) {
            if (!v.ex[k]) delete v.ex[k];
        });
        Object.keys(v.texts).forEach(function (k) {
            if (!v.texts[k]) delete v.texts[k];
        });
        ["words", "twisters", "exercises", "texts", "focus", "days", "sits"].forEach(function (k) {
            var n = Number(v.totals[k]);
            v.totals[k] = isFinite(n) && n > 0 ? Math.floor(n) : 0;
        });
        var b = Number(v.best.twTime);
        v.best.twTime = isFinite(b) && b > 0 ? Math.floor(b) : 0;
        var fm = Number(v.focusM);
        v.focusM = isFinite(fm) && fm > 0 ? Math.floor(fm) : 0;
        return v;
    }

    function loadD() {
        D = normalizeState(getState());
        return D;
    }

    function saveD() {
        try {
            if (typeof window.saveState === "function") window.saveState();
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
        if (D.streak.last !== t) {
            D.streak.count = D.streak.last ? Number(D.streak.count) + (dayDiff(D.streak.last) === 1 ? 1 : 0) : 1;
            if (!D.streak.last) D.streak.count = 1;
            if (dayDiff(D.streak.last) !== 1 && D.streak.last) D.streak.count = 1;
            D.streak.last = t;
        }
        D.v = 1;
        saveD();
    }

    function dayDiff(a) {
        try {
            var pa = String(a).split("-");
            var da = new Date(Number(pa[0]), Number(pa[1]) - 1, Number(pa[2]));
            var pb = today().split("-");
            var db = new Date(Number(pb[0]), Number(pb[1]) - 1, Number(pb[2]));
            var dd = Math.round((db.getTime() - da.getTime()) / ST.DAY_MS);
            return isFinite(dd) ? dd : 0;
        } catch (e) {
            return 0;
        }
    }

    /* ---------- безопасный вывод ---------- */
    function esc(s) {
        try {
            if (typeof window !== "undefined" && typeof window.escHtml === "function") {
                var r = window.escHtml(s);
                if (typeof r === "string") return r;
            }
        } catch (e) { /* ignore */ }
        return String(s === null || s === undefined ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/`/g, "&#96;");
    }

    /* ---------- утилиты среды ---------- */
    function byId(id) {
        try {
            if (typeof document === "undefined" || !document) return null;
            return document.getElementById(id) || null;
        } catch (e) {
            return null;
        }
    }

    function toast(msg) {
        try {
            if (typeof window.showToast === "function") { window.showToast(msg); return; }
        } catch (e) { /* ignore */ }
        try { console.log("[речь] " + msg); } catch (e) { /* ignore */ }
    }

    function fxOn() {
        try {
            var st = getState();
            if (st && st.fxEnabled === false) return false;
        } catch (e) { /* ignore */ }
        return true;
    }

    function click(freq) {
        if (!fxOn()) return;
        try {
            if (typeof window.playSoftClick === "function") window.playSoftClick(freq || 523.25);
        } catch (e) { /* ignore */ }
    }

    function editText(el, value) {
        if (!el) return;
        try {
            if (typeof el.value === "string") el.value = value === undefined || value === null ? "" : String(value);
        } catch (e) { /* ignore */ }
        try { el.textContent = value === undefined || value === null ? "" : String(value); } catch (e) { /* ignore */ }
    }

    function injectCss() {
        try {
            if (typeof document === "undefined" || !document) return;
            var id = "vocab-css";
            if (document.getElementById && document.getElementById(id)) return;
            var elx = document.createElement("style");
            elx.id = id;
            if (typeof CSS === "string") elx.textContent = CSS + (typeof ART_CSS === "string" ? ART_CSS : "");
            if (document.head && typeof document.head.appendChild === "function") document.head.appendChild(elx);
            else if (document.body && typeof document.body.appendChild === "function") document.body.appendChild(elx);
        } catch (e) { /* ignore */ }
    }

    function ensurePanel() {
        var p = byId("vocab-panel");
        if (p) return p;
        try {
            var section = byId("view-vocab");
            if (!section || !document) return null;
            var div = document.createElement("div");
            div.id = "vocab-panel";
            var first = section.firstElementChild || section.firstChild || null;
            section.insertBefore(div, first);
            return div;
        } catch (e) {
            return null;
        }
    }

    function closestDataView(node) {
        var guard = 0;
        while (node && guard < 12) {
            try {
                if (node.getAttribute) {
                    var v = node.getAttribute("data-view");
                    if (v) return String(v);
                }
            } catch (e) { /* ignore */ }
            node = node.parentNode;
            guard++;
        }
        return "";
    }

    /* ---------- рендер ---------- */
    function tabsHtml() {
        var out = ['<div class="vx-tabs">'];
        for (var i = 0; i < TABS.length; i++) {
            var t = TABS[i];
            var label = String(t.label);
            var active = UI.tab === t.id;
            out.push('<button type="button" class="vx-tab' + (active ? " on" : "") + '" data-act="tab" data-id="' + esc(t.id) + '"' + (active ? ' aria-current="page"' : "") + '>' + blockGlyph(t.id) + ' ' + label + (t.num ? '<span class="vx-n">' + t.num + '</span>' : "") + '</button>');
        }
        out.push('</div>');
        return out.join("");
    }

    function dayHtml(w) {
        if (!w) return "";
        var lit = String(w.w).replace(/'/g, "\u02C8");
        var pos = w.pos ? '<small>' + esc(w.pos) + '</small>' : "";
        return '<div class="vx-day" aria-label="Слово дня">' +
            '<div class="vx-day-l">Слово дня</div>' +
            '<div class="vx-day-w vx-wordmark">' + esc(lit) + pos + '</div>' +
            '<div class="vx-day-m">' + esc(w.m) + '</div>' +
            '<button type="button" class="vx-btn sm" data-act="openword" data-id="' + esc(w.id) + '">К слову</button>' +
            '</div>';
    }

    function headHtml() {
        var day = wordOfDay();
        return '<div class="vx-head"><div>' +
            '<div class="vx-title">Речь</div>' +
            '<div class="vx-sub">' + WORDS.length + ' слов с ударениями, ' + SITS.length + ' ситуаций для живых разговоров, ' + TWISTERS.length + ' скороговорок, ' + EXES.length + ' упражнений на дикцию и ' + TEXTS.length + ' текстов для чтения вслух.</div>' +
            '</div>' + dayHtml(day) + '</div>';
    }

    function renderWords() {
        var out = ['<div class="vx-body">'];
        out.push('<div class="vx-card"><div class="vx-card-t"><span>Тренировка</span><span class="vx-lbl">' + (dueWords().length) + ' ждут повторения</span></div>');
        var w = dueCard() || wantWord();
        if (w) {
            var card = cardOf(w.id);
            var theme = TOPICS[w.t] || "Словарь";
            var boxHtml = '<div class="vx-box">';
            for (var b = 1; b <= ST.MAX_BOX; b++) boxHtml += '<span class="' + (b <= card.box ? "f" : "") + '"></span>';
            boxHtml += '</div>';
            out.push('<div class="vx-flash">');
            out.push('<div class="vx-lbl">' + esc(theme) + ' · карточка ' + (card.box + 1) + ' из ' + (ST.MAX_BOX + 1) + '</div>');
            out.push('<div class="w">' + esc(String(w.w).replace(/'/g, "\u02C8")) + '</div>');
            if (!UI.flip) {
                out.push('<div class="q">Вспомни значение, потом открой карточку.</div>');
                out.push('<div class="vx-row" style="justify-content:center"><button type="button" class="vx-btn" data-act="flip">Показать</button></div>');
            } else {
                out.push('<div class="vx-q">' + esc(w.pos) + '</div>');
                out.push('<div class="ans">' + esc(w.m) + '</div>');
                out.push('<div class="vx-muted">' + esc(w.ex) + '</div>');
                out.push('<div class="vx-syn">Синонимы: ' + esc((w.syn || []).join(", ")) + '</div>');
                out.push('<div class="vx-row" style="justify-content:center">');
                out.push('<button type="button" class="vx-btn" data-act="again" data-id="' + esc(w.id) + '">Повторить</button>');
                out.push('<button type="button" class="vx-btn on" data-act="know" data-id="' + esc(w.id) + '">Знаю</button>');
                out.push('</div>');
            }
            out.push(boxHtml);
            if (UI.learnTip) out.push('<div class="vx-muted">' + esc(UI.learnTip) + '</div>');
            out.push('</div>');
        } else {
            out.push('<div class="vx-center">Словарь пуст, повторять нечего.</div>');
        }
        out.push('</div>');

        out.push('<div class="vx-card"><div class="vx-card-t"><span class="vi-tag">' + blockArt("words") + 'Словарь</span><span class="vx-lbl">' + learnedCount() + " из " + WORDS.length + ' изучено</span></div>');
        out.push('<div class="vx-chips scroll">');
        out.push('<button type="button" class="vx-chip' + (UI.topic === "all" ? " on" : "") + '" data-act="topic" data-id="all">Все<span class="vx-cn">' + WORDS.length + '</span></button>');
        Object.keys(TOPICS).forEach(function (k) {
            var n = 0;
            for (var i = 0; i < WORDS.length; i++) if (WORDS[i].t === k) n++;
            out.push('<button type="button" class="vx-chip' + (UI.topic === k ? " on" : "") + '" data-act="topic" data-id="' + esc(k) + '">' + esc(TOPICS[k]) + '<span class="vx-cn">' + n + '</span></button>');
        });
        out.push('</div>');
        var list = [];
        for (var i2 = 0; i2 < WORDS.length; i2++) {
            if (UI.topic === "all" || WORDS[i2].t === UI.topic) list.push(WORDS[i2]);
        }
        out.push('<div class="vx-sep"></div>');
        out.push('<div class="vx-list">');
        for (var j = 0; j < list.length; j++) {
            var it = list[j];
            var cc = cardOf(it.id);
            var lvl = String(it.lvl || "b");
            var cls = CLS[lvl === "r" ? 2 : (lvl === "a" ? 1 : 0)];
            out.push('<div class="vx-item">');
            out.push('<div class="vx-item-main">');
            out.push('<div class="vx-word">' + esc(String(it.w).replace(/'/g, "\u02C8")) + '<small>' + esc(it.pos) + '</small></div>');
            out.push('<div class="vx-mean">' + esc(it.m) + '</div>');
            out.push('<div class="vx-ex">' + esc(it.ex) + '</div>');
            out.push('<div class="vx-syn">' + masteryArc(cc.box, ST.MAX_BOX) + ' ' + esc((it.syn || []).join(", ")) + ' · освоено ' + cc.box + '/' + ST.MAX_BOX + '</div>');
            out.push('</div>');
            out.push('<div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">');
            out.push('<span class="' + cls + '">' + esc(LEVELS[lvl] || "слово") + '</span>');
            out.push('<button type="button" class="vx-btn sm" data-act="learn" data-id="' + esc(it.id) + '">' + (cc.box > 0 ? "Учить снова" : "Учить") + '</button>');
            out.push('</div>');
            out.push('</div>');
        }
        if (!list.length) out.push('<div class="vx-center">Здесь пока нет слов.</div>');
        out.push('</div></div>');
        out.push('</div>');
        return out.join("");
    }

    function wantWord() {
        if (UI.learnWord) {
            for (var i = 0; i < WORDS.length; i++) if (WORDS[i].id === UI.learnWord) return WORDS[i];
        }
        var d = dueCard();
        if (d) return d;
        return pick(seedOf(today() + "|study"));
    }

    function sitWordsHtml(sit) {
        var set = {};
        for (var i = 0; i < WORDS.length; i++) set[WORDS[i].base] = WORDS[i];
        var out = [];
        (sit.words || []).forEach(function (name) {
            var w = set[name];
            if (w) out.push('<div class="vx-word">' + esc(String(w.w).replace(/'/g, "\u02C8")) + '<small>' + esc(w.pos) + '</small></div><div class="vx-mean">' + esc(w.m) + '</div><div class="vx-ex">' + esc(w.ex) + '</div>');
            else out.push('<div class="vx-word">' + esc(name) + '</div>');
        });
        return out.join('<div class="vx-sep"></div>');
    }

    function renderSituations() {
        var out = ['<div class="vx-body">'];
        if (!SITS.length) {
            out.push('<div class="vx-center">Ситуации не загрузились.</div></div>');
            return out.join("");
        }
        var sit = null;
        for (var i = 0; i < SITS.length; i++) if (SITS[i].id === UI.sit) sit = SITS[i];
        out.push('<div class="vx-card"><div class="vx-card-t"><span class="vi-tag">' + blockArt("situations") + 'Ситуации</span><span class="vx-lbl">' + SITS.length + ' сценариев</span></div>');
        out.push('<div class="vx-chips scroll">');
        SITS.forEach(function (s) {
            out.push('<button type="button" class="vx-chip' + (UI.sit === s.id ? " on" : "") + '" data-act="sit" data-id="' + esc(s.id) + '">' + esc(s.title) + '</button>');
        });
        out.push('</div></div>');
        if (!sit) {
            out.push('<div class="vx-card"><div class="vx-center">Выбери ситуацию. Покажу готовые формулировки, чего избегать и как звучит разговор.</div></div></div>');
            return out.join("");
        }
        out.push('<div class="vx-card"><div class="vx-card-t"><span>' + esc(sit.title) + '</span><span class="vx-lbl">Цель</span></div>');
        out.push('<div class="vx-muted">' + esc(sit.goal) + '</div>');
        out.push('<div class="vx-sep"></div><div class="vx-lbl" style="margin-bottom:6px">Готовые фразы</div>');
        (sit.phrases || []).forEach(function (p, idx) {
            var open = UI.sitPhrase === sit.id + ":" + idx;
            out.push('<div class="vx-item" style="margin-bottom:6px"><div class="vx-item-main"><div class="vx-mean">' + esc(p) + '</div>' + (open ? '<div class="vx-syn">Произнеси фразу вслух дважды, потом повтори без подсказки.</div>' : '') + '</div><button type="button" class="vx-btn sm" data-act="phrase" data-id="' + idx + '">' + (open ? "Скрыть" : "Разбор") + '</button></div>');
        });
        out.push('<div class="vx-sep"></div><div class="vx-lbl" style="margin-bottom:4px">Чего избегать</div>');
        out.push('<div class="vx-muted vx-bad">' + esc(sit.avoid) + '</div>');
        out.push('<div class="vx-sep"></div><div class="vx-lbl" style="margin-bottom:6px">Диалог-пример</div>');
        (sit.dialogue || []).forEach(function (d) {
            out.push('<div class="vx-line"><div class="vx-who">' + esc(d.who) + '</div>' + esc(d.text) + '</div>');
        });
        out.push('<div class="vx-sep"></div><div class="vx-lbl" style="margin-bottom:6px">Слова, которые здесь работают</div>');
        out.push(sitWordsHtml(sit));
        out.push('</div>');
        out.push('<div class="vx-card"><div class="vx-card-t"><span>Своя фраза</span><span class="vx-lbl">Практика</span></div>');
        out.push('<div class="vx-muted" style="margin-bottom:8px">Напиши, что сказал бы ты. Готовые фразы спрятаны, так тренировка честнее.</div>');
        out.push('<textarea class="vx-input" id="vocab-sit-input" rows="3" placeholder="Моя реплика для этой ситуации" aria-label="Моя реплика">' + esc(UI.sitAnswer) + '</textarea>');
        out.push('<div class="vx-row" style="margin-top:8px"><button type="button" class="vx-btn on" data-act="sitcheck">Проверить</button><button type="button" class="vx-btn soft" data-act="sitreset">Сбросить</button></div>');
        if (UI.sitCheck) {
            out.push('<div class="vx-sep"></div>');
            if (UI.sitCheck.ok) {
                if (UI.sitCheck.saved) out.push('<div class="vx-muted vx-ok">Записал: ' + fmtNum(UI.sitCheck.words) + ' слов и ' + fmtNum(UI.sitCheck.marks) + ' знаков препинания. Скажи её вслух, потом усложни: добавь конкретики.</div>');
            } else {
                out.push('<div class="vx-muted vx-bad">' + esc(UI.sitCheck.msg) + '</div>');
            }
        }
        out.push('</div>');
        out.push('</div>');
        return out.join("");
    }

    function renderTwisters() {
        var out = ['<div class="vx-body">'];
        var tw = null;
        for (var i = 0; i < TWISTERS.length; i++) if (TWISTERS[i].id === UI.tw) tw = TWISTERS[i];
        out.push('<div class="vx-card"><div class="vx-card-t"><span class="vi-tag">' + blockArt("twisters") + 'Скороговорки</span><span class="vx-lbl">' + TWISTERS.length + ' фраз</span></div>');
        out.push('<div class="vx-muted" style="margin-bottom:8px">60 секунд каждый день дают больше, чем час раз в неделю. Читай сначала шёпотом, потом в среднем темпе, потом быстро, и только потом на время.</div>');
        out.push('<div class="vx-sep"></div>');
        out.push('<div class="vx-lbl" style="margin-bottom:6px">Выбери фразу</div>');
        out.push('<div class="vx-chips scroll">');
        TWISTERS.forEach(function (t) {
            var s = D.said[t.id];
            var cnt = s ? Number(s.count) || 0 : 0;
            out.push('<button type="button" class="vx-chip' + (UI.tw === t.id ? " on" : "") + '" data-act="tw" data-id="' + esc(t.id) + '">' + "№" + esc(t.id.replace("tw-", "")) + ' · ' + esc((t.sounds || []).join("/")) + (cnt ? '<span class="vx-cn">×' + cnt + '</span>' : "") + '</button>');
        });
        out.push('</div></div>');
        if (tw) {
            var st = D.said[tw.id] || { count: 0, best: 0 };
            out.push('<div class="vx-card"><div class="vx-card-t"><span>Фраза №' + esc(String(tw.id).replace("tw-", "")) + '</span><span class="vx-lbl">Сложность ' + fmtNum(tw.level) + '/3</span></div>');
            out.push('<div class="vx-big">' + esc(tw.text) + '</div>');
            out.push('<div class="vx-row" style="align-items:center;gap:8px;margin-top:6px">' + soundWave() + '<span class="vx-lbl">Читай в темпе волны</span></div>');
            out.push('<div class="vx-syn" style="margin-top:8px">Звуки: ' + esc((tw.sounds || []).join(", ")) + ' · повторов ' + fmtNum(st.count) + ' · лучший темп ' + (Number(st.best) > 0 ? fmtNum(st.best) + " с" : "нет") + '</div>');
            out.push('<div class="vx-sep"></div>');
            out.push('<div class="vx-row between"><div class="vx-lbl">Прочитано вслух</div><div class="vx-timer">' + (UI.twTiming ? fmtNum(UI.twTime / 10) + "." + (Math.floor(UI.twTime) % 10) + " с" : "нет") + '</div></div>');
            out.push('<div class="vx-row" style="margin-top:10px">');
            out.push('<button type="button" class="vx-btn" data-act="twsay">Сказал</button>');
            out.push('<button type="button" class="vx-btn' + (UI.twTiming ? " on" : "") + '" data-act="twtime">' + (UI.twTiming ? "Стоп" : "На время") + '</button>');
            out.push('<button type="button" class="vx-btn soft" data-act="twnext">Дальше</button>');
            out.push('</div>');
            out.push('</div>');
        } else {
            out.push('<div class="vx-card"><div class="vx-center">Выбери фразу из списка выше.</div></div>');
        }
        out.push('</div>');
        return out.join("");
    }

    function renderDiction() {
        var out = ['<div class="vx-body">'];
        var ex = null;
        for (var i = 0; i < EXES.length; i++) if (EXES[i].id === UI.ex) ex = EXES[i];
        out.push('<div class="vx-card"><div class="vx-card-t"><span class="vi-tag">' + blockArt("diction") + 'Упражнения для дикции</span><span class="vx-lbl">' + EXES.length + ' упражнений</span></div>');
        out.push('<div class="vx-muted" style="margin-bottom:8px">Занимайся в тихой комнате: 12–15 минут в день. Перед упражнениями разомни артикуляцию.</div>');
        out.push('<div class="vx-sep"></div>');
        out.push('<div class="vx-chips scroll">');
        EXES.forEach(function (e) {
            var done = D.ex[e.id];
            out.push('<button type="button" class="vx-chip' + (UI.ex === e.id ? " on" : "") + '" data-act="ex" data-id="' + esc(e.id) + '">' + esc(e.title) + (done ? '<span class="vx-cn">✓</span>' : "") + '</button>');
        });
        out.push('</div></div>');
        if (ex) {
            out.push('<div class="vx-card"><div class="vx-card-t"><span>' + esc(ex.title) + '</span><span class="vx-lbl">' + fmtNum(ex.minutes) + ' мин</span></div>');
            out.push('<div class="vx-muted">' + esc(ex.goal) + '</div>');
            out.push('<ol class="vx-steps">');
            (ex.steps || []).forEach(function (s) { out.push('<li>' + esc(s) + '</li>'); });
            out.push('</ol>');
            out.push('<div class="vx-sep"></div>');
            out.push('<div class="vx-row between"><div class="vx-lbl">Таймер</div><div class="vx-timer" id="vocab-dic-timer">' + fmtLeft(UI.focus * 1000) + '</div></div>');
            out.push('<div class="vx-row" style="align-items:center;gap:10px;margin-top:8px">' + dictionBars(ST.FOCUS - UI.focus, ST.FOCUS) + '<div class="vx-bar" style="margin-top:0;flex:1 1 auto"><i id="vocab-dic-bar" style="width:' + Math.round((UI.focus / ST.FOCUS) * 100) + '%"></i></div></div>');
            out.push('<div class="vx-row" style="margin-top:10px">');
            out.push('<button type="button" class="vx-btn' + (UI.focusTimer ? " on" : "") + '" data-act="focus">' + (UI.focusTimer ? "Пауза" : "Старт 25 мин") + '</button>');
            out.push('<button type="button" class="vx-btn soft" data-act="focusreset">Сброс</button>');
            out.push('<button type="button" class="vx-btn" data-act="exdone" data-id="' + esc(ex.id) + '">' + (D.ex[ex.id] ? "Уже сделано" : "Сделано") + '</button>');
            out.push('</div>');
            out.push('<div class="vx-muted" style="margin-top:8px">Всего по таймеру: ' + fmtNum(D.focusM) + ' мин.</div>');
            out.push('</div>');
        } else {
            out.push('<div class="vx-card"><div class="vx-center">Выбери упражнение из списка.</div></div>');
        }
        out.push('</div>');
        return out.join("");
    }

    function renderTexts() {
        var out = ['<div class="vx-body">'];
        var tx = null;
        for (var i = 0; i < TEXTS.length; i++) if (TEXTS[i].id === UI.tex) tx = TEXTS[i];
        out.push('<div class="vx-card"><div class="vx-card-t"><span class="vi-tag">' + blockArt("texts") + 'Сложные тексты</span><span class="vx-lbl">' + TEXTS.length + ' текстов</span></div>');
        out.push('<div class="vx-muted" style="margin-bottom:8px">Читай вслух ради смысла. Пауза там, где заканчивается мысль. Нажми на абзац, он подсветится.</div>');
        out.push('<div class="vx-sep"></div>');
        out.push('<div class="vx-chips scroll">');
        TEXTS.forEach(function (t) {
            out.push('<button type="button" class="vx-chip' + (UI.tex === t.id ? " on" : "") + '" data-act="tex" data-id="' + esc(t.id) + '">' + esc(t.title) + (D.texts[t.id] ? '<span class="vx-cn">✓</span>' : "") + '</button>');
        });
        out.push('</div></div>');
        if (tx) {
            out.push('<div class="vx-card"><div class="vx-card-t"><span>' + esc(tx.title) + '</span><span class="vx-lbl">Уровень ' + fmtNum(tx.level) + '/3</span></div>');
            out.push('<div class="vx-muted">' + esc(tx.purpose) + '</div>');
            out.push('<div class="vx-sep"></div>');
            (tx.paragraphs || []).forEach(function (p, idx) {
                out.push('<div class="vx-para' + (UI.texLine === idx + 1 ? " click" : " click") + '" data-act="texline" data-id="' + (idx + 1) + '"' + (UI.texLine === idx + 1 ? ' style="color:var(--amber)"' : "") + '>' + esc(p) + '</div>');
            });
            out.push('<div class="vx-sep"></div><div class="vx-lbl" style="margin-bottom:6px">Задания</div>');
            out.push('<ol class="vx-steps">');
            (tx.tasks || []).forEach(function (t) { out.push('<li>' + esc(t) + '</li>'); });
            out.push('</ol>');
            out.push('<div class="vx-sep"></div>');
            out.push('<div class="vx-row between"><div class="vx-lbl">Прочитано вслух</div><div class="vx-timer" id="vocab-tex-timer">' + fmtLeft(UI.focus * 1000) + '</div></div>');
            out.push('<div class="vx-row" style="margin-top:10px">');
            out.push('<button type="button" class="vx-btn' + (UI.focusTimer ? " on" : "") + '" data-act="focus">' + (UI.focusTimer ? "Пауза" : "Таймер 25 мин") + '</button>');
            out.push('<button type="button" class="vx-btn" data-act="texdone" data-id="' + esc(tx.id) + '">' + (D.texts[tx.id] ? "Уже прочитан" : "Прочитал") + '</button>');
            out.push('</div></div>');
        } else {
            out.push('<div class="vx-card"><div class="vx-center">Выбери текст из списка.</div></div>');
        }
        out.push('</div>');
        return out.join("");
    }

    function renderProgress() {
        var learned = learnedCount();
        var total = WORDS.length;
        var pct = total ? Math.round((learned / total) * 100) : 0;
        var streak = Number(D.streak ? D.streak.count : 0) || 0;
        var practiced = seenCount();
        var all = allPractices();
        var out = ['<div class="vx-body">'];
        out.push('<div class="vx-card"><div class="vx-card-t"><span>Прогресс</span><span class="vx-lbl">День ' + (D.streak && D.streak.last ? "активен" : "не начат") + '</span></div>');
        out.push('<div class="vx-stats">');
        out.push('<div class="vx-stat"><div class="v">' + learned + '</div><div class="k">слов изучено</div></div>');
        out.push('<div class="vx-stat"><div class="v">' + pct + '%</div><div class="k">словаря</div></div>');
        out.push('<div class="vx-stat"><div class="v">' + streak + '</div><div class="k">дней подряд</div></div>');
        out.push('<div class="vx-stat"><div class="v">' + practiced + '</div><div class="k">практик пройдено</div></div>');
        out.push('<div class="vx-stat"><div class="v">' + (D.best && D.best.twTime ? fmtNum(D.best.twTime) + " с" : "нет") + '</div><div class="k">лучший темп</div></div>');
        out.push('<div class="vx-stat"><div class="v">' + fmtNum(D.focusM) + '</div><div class="k">минут по таймеру</div></div>');
        out.push('</div>');
        out.push('<div class="vx-sep"></div>');
        out.push('<div class="vx-lbl" style="margin-bottom:6px">Освоение словаря</div>');
        out.push('<div class="vx-bar"><i style="width:' + pct + '%"></i></div>');
        out.push('<div class="vx-muted" style="margin-top:6px">' + learned + ' из ' + total + ' слов закреплено в тренажёре карточек.</div>');
        out.push('<div class="vx-sep"></div>');
        out.push('<div class="vx-lbl" style="margin-bottom:6px">Практика</div>');
        var st = D.totals || {};
        out.push('<div class="vx-stats">');
        out.push('<div class="vx-stat"><div class="v">' + dueWords().length + '</div><div class="k">к повторению</div></div>');
        out.push('<div class="vx-stat"><div class="v">' + fmtNum(st.twisters) + '</div><div class="k">скороговорок прочитано</div></div>');
        out.push('<div class="vx-stat"><div class="v">' + fmtNum(st.exercises) + '</div><div class="k">разминок сделано</div></div>');
        out.push('<div class="vx-stat"><div class="v">' + fmtNum(st.texts) + '</div><div class="k">текстов прочитано</div></div>');
        out.push('<div class="vx-sep"></div>');
        out.push('<div class="vx-row between"><span class="vx-lbl">Лучший темп скороговорки</span><span class="vx-muted">' + (D.best && D.best.twTime ? fmtNum(D.best.twTime) + " с · " + esc(D.best.twId || "") : "ещё не измерен") + '</span></div>');
        out.push('<div class="vx-row between" style="margin-top:6px"><span class="vx-lbl">Последняя серия</span><span class="vx-muted">' + (D.streak && D.streak.last ? fmtDate(D.streak.last) : "нет") + '</span></div>');
        var sr = D.sitAnswers && typeof D.sitAnswers === "object" ? Object.keys(D.sitAnswers).length : 0;
        if (sr) out.push('<div class="vx-stat"><div class="v">' + sr + '</div><div class="k">ситуаций отработано</div></div>');
        if (!practiced && !learned) {
            out.push('<div class="vx-center">Пока пусто. Начни со слова дня или карточки «Слова», первые отметки появятся здесь.</div>');
        }
        out.push('<div class="vx-sep"></div>');
        out.push('<div class="vx-row"><button type="button" class="vx-btn on" data-act="start">Тренироваться</button></div>');
        out.push('</div>');
        out.push('</div>');
        return out.join("");
    }

    function bodyHtml() {
        if (UI.tab === "situations") return renderSituations();
        if (UI.tab === "twisters") return renderTwisters();
        if (UI.tab === "diction") return renderDiction();
        if (UI.tab === "texts") return renderTexts();
        if (UI.tab === "progress") return renderProgress();
        return renderWords();
    }

    function html() {
        return '<div class="vx-wrap">' + headHtml() + tabsHtml() + bodyHtml() + '</div>';
    }

    function paint() {
        var p = ensurePanel();
        if (!p) return;
        try {
            p.innerHTML = html();
        } catch (e) {
            try {
                p.textContent = "Раздел «Речь» сейчас недоступен.";
            } catch (e2) { /* ignore */ }
        }
        if (UI.sitAnswer) {
            var inp = byId("vocab-sit-input");
            if (inp && typeof inp.value === "string" && !inp.value) editText(inp, UI.sitAnswer);
        }
    }

    function paintWordDay() {
        var targets = ["vocab-word-day", "home-word-day"];
        var host = null;
        for (var i = 0; i < targets.length; i++) {
            host = byId(targets[i]);
            if (host) break;
        }
        if (!host) host = null;
        try {
            var w = wordOfDay();
            if (!w) return;
            var text = "Слово дня: " + String(w.w).replace(/'/g, "\u02C8") + ": " + String(w.m);
            if (host) {
                host.textContent = text;
                host.setAttribute("data-vocab", w.id);
            }
            var hook = byId("vocab-word-day-hook");
            if (hook) hook.textContent = text;
        } catch (e) { /* ignore */ }
    }

    /* ---------- таймеры ---------- */
    function clearFocus() {
        if (UI.focusTimer) {
            try { clearInterval(UI.focusTimer); } catch (e) { /* ignore */ }
            UI.focusTimer = null;
        }
    }

    function clearTw() {
        if (UI.twTimer) {
            try { clearInterval(UI.twTimer); } catch (e) { /* ignore */ }
            UI.twTimer = null;
        }
    }

    function clearTick() {
        if (UI.tickTimer) {
            try { clearInterval(UI.tickTimer); } catch (e) { /* ignore */ }
            UI.tickTimer = null;
        }
    }

    function paintTimer() {
        var t = byId("vocab-dic-timer");
        if (t) editText(t, fmtLeft(UI.focus * 1000));
        var t2 = byId("vocab-tex-timer");
        if (t2) editText(t2, fmtLeft(UI.focus * 1000));
        var bar = byId("vocab-dic-bar");
        if (bar && bar.style) {
            try { bar.style.width = Math.round((UI.focus / ST.FOCUS) * 100) + "%"; } catch (e) { /* ignore */ }
        }
    }

    function startFocus() {
        clearFocus();
        if (UI.focus <= 0) UI.focus = ST.FOCUS;
        UI.focusTimer = setInterval(function () {
            UI.focus = Math.max(0, UI.focus - 1);
            paintTimer();
            if (UI.focus <= 0) {
                clearFocus();
                loadD();
                D.focusM = (Number(D.focusM) || 0) + 25;
                saveD();
                click(660);
                toast("25 минут работы с голосом");
                paint();
            }
        }, 1000);
    }

    function stopFocus() {
        clearFocus();
        paint();
    }

    function startTw() {
        clearTw();
        UI.twTiming = true;
        UI.twTime = 0;
        UI.twStart = Date.now();
        UI.twTimer = setInterval(function () {
            UI.twTime = Math.min(ST.TW * 20, Math.round((Date.now() - UI.twStart) / 100) / 10);
            paint();
            if (UI.twTime >= ST.TW) {
                clearTw();
                UI.twTiming = false;
                toast("Время вышло: " + fmtNum(UI.twTime) + " с");
            }
        }, 200);
    }

    function stopTw() {
        clearTw();
        UI.twTiming = false;
        UI.twTime = Math.round((Date.now() - UI.twStart) / 100) / 10;
        paint();
    }

    /* ---------- действия ---------- */
    function onKnow(id, right) {
        loadD();
        var c = D.cards[id];
        if (!c || typeof c !== "object") c = { box: 0, seen: 0, right: 0, wrong: 0, due: 0 };
        c.seen = (Number(c.seen) || 0) + 1;
        if (right) {
            c.box = Math.min(ST.MAX_BOX, (Number(c.box) || 0) + 1);
            c.right = (Number(c.right) || 0) + 1;
            c.due = Date.now() + (c.box >= 4 ? ST.GOOD_MS * 4 : ST.MID_MS);
            bump("words");
            click(784);
        } else {
            c.box = Math.max(0, (Number(c.box) || 0) - 1);
            c.wrong = (Number(c.wrong) || 0) + 1;
            c.due = Date.now() + ST.BAD_MS;
            click(392);
        }
        D.cards[id] = c;
        UI.flip = false;
        UI.learnWord = "";
        UI.learnTip = right ? "Закреплено. Вернётся позже, уже легче." : "Вернётся через час. Повтори пример вслух.";
        saveD();
        tick();
    }

    function tick() {
        paint();
    }

    function focusApply() {
        loadD();
        var w = wantWord();
        if (!w) return;
        UI.learnWord = w.id;
        UI.flip = false;
        UI.learnTip = "";
        UI.tab = "words";
        paint();
    }

    function practice(kind, id) {
        UI.tab = kind;
        if (kind === "twisters") UI.tw = id || UI.tw;
        if (kind === "diction") UI.ex = id || UI.ex;
        if (kind === "texts") UI.tex = id || UI.tex;
        paint();
    }

    function cycleList(kind) {
        var list = kind === "twisters" ? TWISTERS : EXES;
        if (!list.length) return "";
        var cur = kind === "twisters" ? UI.tw : UI.ex;
        var idx = 0;
        for (var i = 0; i < list.length; i++) if (list[i].id === cur) idx = i;
        return list[(idx + 1) % list.length].id;
    }

    function act(a, el) {
        loadD();
        var id = el && el.getAttribute ? String(el.getAttribute("data-id") || "") : "";
        click();
        if (a === "tab") {
            UI.tab = id || "words";
            UI.sitCheck = null;
            paint();
            return;
        }
        if (a === "topic") {
            UI.topic = id || "all";
            paint();
            return;
        }
        if (a === "openword" || a === "learn") {
            UI.learnWord = id;
            UI.flip = false;
            UI.learnTip = "";
            UI.tab = "words";
            paint();
            return;
        }
        if (a === "flip") {
            UI.flip = true;
            paint();
            return;
        }
        if (a === "know") {
            onKnow(id, true);
            return;
        }
        if (a === "again") {
            onKnow(id, false);
            return;
        }
        if (a === "start") {
            UI.tab = "words";
            focusApply();
            return;
        }
        if (a === "sit") {
            UI.sit = id;
            UI.sitPhrase = "";
            UI.sitCheck = null;
            UI.sitAnswer = "";
            paint();
            return;
        }
        if (a === "phrase") {
            var key = UI.sit + ":" + id;
            UI.sitPhrase = UI.sitPhrase === key ? "" : key;
            paint();
            return;
        }
        if (a === "sitcheck") {
            var inp = byId("vocab-sit-input");
            var val = inp && typeof inp.value === "string" ? inp.value : UI.sitAnswer;
            UI.sitAnswer = String(val || "");
            var words = UI.sitAnswer.split(/\s+/).filter(function (x) { return x && /[а-яёa-z]/i.test(x); }).length;
            var marks = (UI.sitAnswer.match(/[.,;:!?]/g) || []).length;
            if (words < 4) UI.sitCheck = { ok: false, msg: "Маловато: нужно хотя бы 4 слова. Цель: целая реплика из двух частей." };
            else UI.sitCheck = { ok: true, words: words, marks: marks, saved: false };
            try { D.sitDrafts[UI.sit || "sit"] = UI.sitAnswer; } catch (e) { /* ignore */ }
            if (UI.sitCheck.ok) { bump("sits"); click(784); }
            else click(392);
            paint();
            return;
        }
        if (a === "sitreset") {
            UI.sitAnswer = "";
            UI.sitCheck = null;
            paint();
            return;
        }
        if (a === "tw") {
            UI.tw = id;
            UI.twTime = 0;
            UI.twTiming = false;
            paint();
            return;
        }
        if (a === "twnext") {
            UI.tw = cycleList("twisters");
            UI.twTime = 0;
            paint();
            return;
        }
        if (a === "twsay") {
            var s = D.said[UI.tw || ""] || { count: 0, last: 0, best: 0 };
            s.count = (Number(s.count) || 0) + 1;
            s.last = Date.now();
            D.said[UI.tw || "tw"] = s;
            bump("twisters");
            click(784);
            paint();
            return;
        }
        if (a === "twtime") {
            if (UI.twTiming) stopTw(); else startTw();
            return;
        }
        if (a === "ex") {
            UI.ex = id;
            paint();
            return;
        }
        if (a === "tex") {
            UI.tex = id;
            UI.texLine = 0;
            paint();
            return;
        }
        if (a === "texline") {
            UI.texLine = Number(id) === UI.texLine ? 0 : Number(id);
            paint();
            return;
        }
        if (a === "exdone") {
            loadD();
            D.ex[UI.ex || id] = 1;
            bump("exercises");
            click(784);
            paint();
            return;
        }
        if (a === "texdone") {
            loadD();
            D.texts[UI.tex || id] = 1;
            bump("texts");
            click(784);
            paint();
            return;
        }
        if (a === "focus") {
            if (UI.focusTimer) stopFocus(); else startFocus();
            return;
        }
        if (a === "focusreset") {
            clearFocus();
            UI.focus = ST.FOCUS;
            paint();
            return;
        }
        paint();
    }

    function onClick(ev) {
        try {
            var node = ev && (ev.target || ev.srcElement);
            var guard = 0;
            while (node && guard < 8) {
                if (node.getAttribute) {
                    var a = node.getAttribute("data-act");
                    if (a) {
                        act(String(a), node);
                        if (ev && typeof ev.preventDefault === "function" && node.getAttribute("data-view") === null) ev.preventDefault();
                        return;
                    }
                }
                node = node.parentNode;
                guard++;
            }
            var dv = closestDataView(ev && (ev.target || ev.srcElement));
            if (dv === "vocab") onEnter();
        } catch (e) { /* ignore */ }
    }

    function hookEvents() {
        try {
            if (typeof document !== "undefined" && document && typeof document.addEventListener === "function") {
                document.addEventListener("click", onClick, true);
            }
        } catch (e) { /* ignore */ }
    }

    function hookSwitchView() {
        try {
            if (typeof window === "undefined" || typeof window.switchView !== "function") return false;
            if (window.switchView.__vocabHooked) return true;
            var orig = window.switchView;
            var wrapped = function (name) {
                var r = orig.apply(this, arguments);
                try {
                    if (name === "vocab" || document.getElementById("view-vocab").classList.contains("active")) onEnter();
                } catch (e) { /* ignore */ }
                return r;
            };
            wrapped.__vocabHooked = true;
            wrapped.__orig = orig;
            window.switchView = wrapped;
            return true;
        } catch (e) {
            return false;
        }
    }

    /* ---------- публичный интерфейс ---------- */
    function render() {
        loadD();
        injectCss();
        var p = ensurePanel();
        paintWordDay();
        if (!p) return;
        paint();
    }

    function onEnter() {
        loadD();
        injectCss();
        var p = ensurePanel();
        if (p) paint();
        paintWordDay();
        clearTick();
        click(587.33);
    }

    function init() {
        loadD();
        injectCss();
        ensurePanel();
        hookSwitchView();
        hookEvents();
        try {
            if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
                window.addEventListener("load", function () {
                    hookSwitchView();
                    if (byId("vocab-panel")) render();
                });
            }
        } catch (e) { /* ignore */ }
        try {
            if (byId("vocab-panel")) paint();
        } catch (e) { /* ignore */ }
    }

    window.VocabModule = {
        render: render,
        onEnter: onEnter,
        normalizeState: normalizeState,
        _ui: UI,
        _data: DATA,
        _stop: function () { clearFocus(); clearTw(); clearTick(); },
        // html(tab) — готовая разметка раздела; если указать tab, рисуется он.
        // Нужно и хосту, и проверкам: без записи в DOM.
        html: function (tab) {
            var prev = UI.tab;
            if (typeof tab === "string") UI.tab = tab;
            var out = "";
            try {
                out = html();
            } catch (e) {
                out = "";
            }
            UI.tab = prev;
            return out;
        },
        data: { words: WORDS, situations: SITS, twisters: TWISTERS, exercises: EXES, texts: TEXTS, topics: TOPICS, levels: LEVELS }
    };

    try { init(); } catch (e) { /* модуль не должен ломать загрузку */ }

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["vocab"] = true;
})();
