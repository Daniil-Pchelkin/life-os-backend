/* =====================================================================
   UI v2 — базовый слой: токены, фон, компактная шапка, переходы.

   Зачем
   =====
   Владелец попросил разгрузить интерфейс: на каждом экране сверху
   висели три строки служебного текста (ОПОЗНАН / ОБЪЕКТ / МУЗЫКА /
   НАСТРОЙКИ), потом ещё строка с опытом и курсами, потом полоса
   прогресса — и только под ними начинался сам экран. Здесь эта
   «шапка-простыня» заменяется одной компактной строкой, а значения
   (имя, опыт, серия) переносятся в неё теми же элементами с теми же
   id — поэтому renderHeader() продолжает их обновлять.

   Что делает модуль
   =================
   * добавляет токены --u2-* и спокойный фон (свечение, сетка, зерно);
   * строит компактную липкую шапку: аватар, имя/раздел, серия, звук,
     настройки; на внутренних экранах — название раздела и «домой»;
   * включает анимацию появления экранов и мягкий скролл;
   * переживает повторные рендеры: если шапку унесли — соберёт заново.

   Чего здесь нет
   ==============
   Никаких сетевых запросов, картинок по URL и вмешательства в
   состояние приложения: только DOM и CSS.
   ===================================================================== */
(function () {
    "use strict";

    if (window.__UI_BASE && window.__UI_BASE.__installed) return;

    var V = "u2-base";
    var STYLE_ID = "u2-base-css";
    var HEAD_ID = "u2-top";
    var AMB_ID = "u2-ambient";

    var TITLES = {
        home: "",
        courses: "Учёба",
        arena: "Практика",
        vocab: "Речь",
        profile: "Профиль",
        health: "Здоровье",
        reports: "Аналитика",
        finance: "Финансы",
        energy: "Энергия",
        coach: "План дня",
        records: "Рекорды",
        goals: "Цели",
        diary: "Дневник",
        habits: "Привычки",
        books: "Книги",
        games: "Игры",
        graph: "Граф мыслей",
        friends: "Друзья",
        chats: "Чаты",
        relationship: "Отношения"
    };

    /* ---------------- CSS ---------------- */

    var CSS = [
        ":root{",
        "--u2-bg:#0a0a0c;--u2-bg-soft:#0e0f12;--u2-panel:#131418;--u2-panel-2:#17181d;",
        "--u2-line:rgba(232,226,213,.08);--u2-line-2:rgba(232,226,213,.16);",
        "--u2-amber:#e2be7d;--u2-amber-hi:#f7e3b6;--u2-amber-dim:#8a7550;",
        "--u2-text:#ece7dc;--u2-muted:#8b857a;--u2-ok:#7fae87;--u2-danger:#d96b43;",
        "--u2-radius:16px;--u2-ease:cubic-bezier(.22,.61,.36,1);",
        "--u2-sans:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;",
        "--u2-mono:'JetBrains Mono',ui-monospace,Consolas,monospace;",
        "}",

        /* фон: тёплое свечение сверху, решётка, зерно */
        "#u2-ambient{position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;}",
        "#u2-ambient::before{content:'';position:absolute;inset:-20% -10% auto -10%;height:70%;",
        "background:radial-gradient(60% 55% at 20% 8%,rgba(226,190,125,.10),transparent 70%),",
        "radial-gradient(50% 50% at 88% 0%,rgba(226,190,125,.06),transparent 72%),",
        "radial-gradient(70% 60% at 50% 110%,rgba(120,150,160,.05),transparent 70%);",
        "animation:u2-drift 26s ease-in-out infinite alternate;}",
        "#u2-ambient::after{content:'';position:absolute;inset:0;opacity:.5;",
        "background-image:linear-gradient(rgba(232,226,213,.028) 1px,transparent 1px),",
        "linear-gradient(90deg,rgba(232,226,213,.028) 1px,transparent 1px);",
        "background-size:44px 44px;",
        "-webkit-mask-image:radial-gradient(120% 90% at 50% 0%,#000 20%,transparent 78%);",
        "mask-image:radial-gradient(120% 90% at 50% 0%,#000 20%,transparent 78%);}",
        "@keyframes u2-drift{from{transform:translate3d(-2%,-1%,0) scale(1.02)}to{transform:translate3d(2%,2%,0) scale(1.06)}}",

        "body{background:var(--u2-bg);}",
        "body::after{content:'';position:fixed;inset:0;z-index:1;pointer-events:none;opacity:.035;",
        "background-image:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2'/></filter><rect width='120' height='120' filter='url(%23n)' opacity='.6'/></svg>\");}",
        ".hud-shell{position:relative;z-index:2;}",
        ".hud-shell{padding-bottom:calc(132px + env(safe-area-inset-bottom,0px));}",

        /* общая типографика: тело — гуманистический sans, метки — mono */
        "body,.hud-shell{font-family:var(--u2-sans);}",
        ".t-panel{border-radius:var(--u2-radius);border-color:var(--u2-line);",
        "background:linear-gradient(180deg,rgba(255,255,255,.024),rgba(255,255,255,0)) ,var(--u2-panel);",
        "box-shadow:0 10px 30px rgba(0,0,0,.32);}",
        ".view.active{animation:u2-view-in .28s var(--u2-ease) both;}",
        "@keyframes u2-view-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}",

        /* липкая компактная шапка */
        "#u2-top{position:sticky;top:0;z-index:60;display:flex;align-items:center;gap:10px;",
        "padding:10px 14px;margin:0 0 2px;",
        "background:linear-gradient(180deg,rgba(10,10,12,.92),rgba(10,10,12,.66));",
        "backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);",
        "border-bottom:1px solid var(--u2-line);}",
        "#u2-top .u2-ava{width:36px;height:36px;border-radius:12px;border:1px solid var(--u2-line-2);",
        "background:radial-gradient(120% 120% at 25% 0%,rgba(226,190,125,.34),rgba(226,190,125,.06));",
        "color:var(--u2-amber-hi);font:600 14px/1 var(--u2-mono);letter-spacing:.04em;",
        "display:flex;align-items:center;justify-content:center;cursor:pointer;flex:none;",
        "transition:transform .18s var(--u2-ease),border-color .18s;}",
        "#u2-top .u2-ava:active{transform:scale(.94)}",
        "#u2-top .u2-ttl{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px;}",
        "#u2-top .u2-name{font:600 15px/1.2 var(--u2-sans);color:var(--u2-text);",
        "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:.01em;text-transform:none;}",
        "#u2-top .u2-sub{font:10px/1.2 var(--u2-mono);letter-spacing:.08em;color:var(--u2-muted);",
        "text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
        "#u2-top .u2-sub b{color:var(--u2-amber);font-weight:600;}",
        "#u2-top .u2-act{display:flex;align-items:center;gap:6px;flex:none;}",
        "#u2-top .u2-icon{width:36px;height:36px;border-radius:12px;display:flex;align-items:center;",
        "justify-content:center;border:1px solid var(--u2-line);background:rgba(255,255,255,.02);",
        "color:var(--u2-muted);cursor:pointer;transition:color .18s,border-color .18s,transform .18s;}",
        "#u2-top .u2-icon:hover{color:var(--u2-amber);border-color:var(--u2-line-2);}",
        "#u2-top .u2-icon:active{transform:scale(.94)}",
        "#u2-top .u2-icon svg{width:18px;height:18px;}",
        "#u2-top .u2-back{display:none;}",
        "body.u2-inner #u2-top .u2-back{display:flex;}",
        "body.u2-inner #u2-top .u2-ava{display:none;}",

        /* старое «полотно» шапки убираем, но элементы с id остаются живыми */
        ".top-strip,.top-substrip,.top-progress-bar{display:none!important;}",

        "@media (prefers-reduced-motion:reduce){",
        "#u2-ambient::before,.view.active{animation:none!important;}",
        "}",
        /* аккуратный скроллбар */
        "*::-webkit-scrollbar{width:8px;height:8px}",
        "*::-webkit-scrollbar-thumb{background:rgba(232,226,213,.14);border-radius:8px}",
        "*::-webkit-scrollbar-track{background:transparent}",

        /* кнопки и поля: мягче, крупнее тач-зона */
        ".t-btn{border-radius:12px;transition:background .18s var(--u2-ease),color .18s,border-color .18s,transform .12s;}",
        ".t-btn:active{transform:scale(.985);}",
        ".t-btn-amber{border-radius:12px;}",
        ".t-input,textarea,select{border-radius:12px;}",

        /* модалки — единый спокойный вид */
        ".modal-backdrop{background:rgba(5,5,7,.68);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);",
        "animation:u2-fade .2s var(--u2-ease) both;}",
        ".modal-panel{border-radius:20px;border:1px solid var(--u2-line-2);",
        "background:linear-gradient(180deg,rgba(255,255,255,.03),rgba(255,255,255,0)) ,#121317;",
        "box-shadow:0 30px 80px rgba(0,0,0,.55);animation:u2-sheet .26s var(--u2-ease) both;",
        "max-height:86vh;overflow:auto;}",
        "@keyframes u2-fade{from{opacity:0}to{opacity:1}}",
        "@keyframes u2-sheet{from{opacity:0;transform:translateY(14px) scale(.99)}to{opacity:1;transform:none}}",
        ".micro-row{font-family:var(--u2-mono);font-size:9.5px;letter-spacing:.09em;color:var(--u2-muted);",
        "text-transform:uppercase;}"
    ].join("");

    function injectStyle() {
        if (document.getElementById(STYLE_ID)) return;
        var s = document.createElement("style");
        s.id = STYLE_ID;
        s.textContent = CSS;
        document.head.appendChild(s);
    }

    function ambient() {
        if (document.getElementById(AMB_ID)) return;
        var d = document.createElement("div");
        d.id = AMB_ID;
        d.setAttribute("aria-hidden", "true");
        document.body.insertBefore(d, document.body.firstChild);
    }

    var ico = {
        gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6h.09A1.7 1.7 0 0 0 10 3.05V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9v.09A1.7 1.7 0 0 0 20.95 10H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/></svg>',
        music: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg>',
        home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 10.5V20h11v-9.5"/></svg>',
        soundOn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3l4.5 3.5v-12L7 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6"/><path d="M18.2 6.6a7.8 7.8 0 0 1 0 10.8"/></svg>',
        soundOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3l4.5 3.5v-12L7 9.5z"/><path d="m16 9.5 5 5"/><path d="m21 9.5-5 5"/></svg>'
    };

    function el(tag, cls, html) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (html != null) e.innerHTML = html;
        return e;
    }

    function currentView() {
        var s = document.querySelector(".view.active");
        return (s && s.id && s.id.replace("view-", "")) || "home";
    }

    /* Число из текста скрытой шапки: там ru-RU форматирование, поэтому
       вырезаем всё, кроме цифр/знака (пробелы, NBSP, разряды). */
    function numOf(txt, fallback) {
        var s = String(txt === null || txt === undefined ? "" : txt).replace(/[^\d-]/g, "");
        var n = Number(s);
        return isFinite(n) ? n : fallback;
    }

    var headerData = { level: null, xp: null };

    function syncHeader() {
        var head = document.getElementById(HEAD_ID);
        if (!head) return;
        var v = currentView();
        var title = TITLES[v] !== undefined ? TITLES[v] : (v ? v : "");
        var inner = !!(title && v !== "home");

        document.body.classList.toggle("u2-inner", inner);

        var nameEl = head.querySelector("[data-u2-title]");
        var subEl = head.querySelector("[data-u2-sub]");
        if (nameEl) {
            if (inner) nameEl.textContent = title;
            else {
                var un = document.getElementById("ui-username");
                nameEl.textContent = un ? un.textContent : "SYNAPSE";
            }
        }
        var lvlEl = document.getElementById("ui-core-lvl");
        var xpEl = document.getElementById("ui-total-xp");
        var lvlTxt = (lvlEl && lvlEl.textContent) || "1";
        var xpTxt = (xpEl && xpEl.textContent) || "0";
        if (subEl) {
            if (inner) subEl.textContent = "SYNAPSE";
            else {
                subEl.innerHTML = 'УР. <b id="u2-lvl">' + lvlTxt + '</b> · ОПЫТ <b id="u2-xp">' + xpTxt + "</b> XP";
            }
        }
        var back = head.querySelector(".u2-back");
        if (back) back.style.display = inner ? "flex" : "none";

        /* Опыт/уровень — наружу: главная берёт те же цифры для своего блока
           уровня, а CSS/диагностика могут читать data-атрибуты. */
        var nextData = { level: numOf(lvlTxt, 1), xp: numOf(xpTxt, 0) };
        var changed = nextData.level !== headerData.level || nextData.xp !== headerData.xp;
        headerData = nextData;
        try {
            head.setAttribute("data-lvl", String(nextData.level));
            head.setAttribute("data-xp", String(nextData.xp));
        } catch (eAttr) { /* тихо */ }
        if (changed && typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
            try {
                window.dispatchEvent(new CustomEvent("u2:xp", {
                    detail: { level: nextData.level, xp: nextData.xp }
                }));
            } catch (eEv) { /* тихо */ }
        }
    }

    function buildHeader() {
        var shell = document.getElementById("hud-shell");
        if (!shell) return false;
        if (document.getElementById(HEAD_ID)) { syncHeader(); return true; }

        var head = el("header");
        head.id = HEAD_ID;
        head.setAttribute("role", "banner");

        var back = el("button", "u2-icon u2-back", ico.home);
        back.title = "На главную";
        back.onclick = function () { try { switchView("home"); } catch (e) { } };

        var ava = el("button", "u2-ava");
        ava.type = "button";
        ava.title = "Профиль";
        ava.textContent = "A";
        ava.onclick = function () { try { switchView("profile"); } catch (e) { } };

        var ttl = el("div", "u2-ttl");
        var nameEl = el("div", "u2-name");
        nameEl.setAttribute("data-u2-title", "");
        nameEl.textContent = "SYNAPSE";
        var subEl = el("div", "u2-sub");
        subEl.setAttribute("data-u2-sub", "");
        ttl.appendChild(nameEl);
        ttl.appendChild(subEl);

        var act = el("div", "u2-act");
        var music = el("button", "u2-icon", ico.music);
        music.type = "button";
        music.title = "Музыка";
        music.onclick = function () { try { toggleMusic(); } catch (e) { } };
        var gear = el("button", "u2-icon", ico.gear);
        gear.type = "button";
        gear.title = "Настройки";
        gear.onclick = function () { try { openSettings(); } catch (e) { } };

        /* Звук эффектов: отдельно от музыки. Состояние помнит JuiceEngine. */
        var sndBtn = el("button", "u2-icon juice-sound-btn", ico.soundOn);
        sndBtn.type = "button";
        sndBtn.title = "Звук эффектов";
        sndBtn.setAttribute("aria-label", "Звук эффектов");
        function paintSound() {
            var on = true;
            try { on = window.Juice ? window.Juice.isSoundOn() : true; } catch (e) { }
            sndBtn.innerHTML = on ? ico.soundOn : ico.soundOff;
            sndBtn.classList.toggle("is-off", !on);
            sndBtn.setAttribute("aria-pressed", on ? "true" : "false");
        }
        sndBtn.onclick = function () {
            try {
                if (window.Juice) window.Juice.toggleSound();
            } catch (e) { }
            paintSound();
        };
        document.addEventListener("juice:sound", paintSound);
        paintSound();

        act.appendChild(music);
        act.appendChild(sndBtn);
        act.appendChild(gear);

        head.appendChild(back);
        head.appendChild(ava);
        head.appendChild(ttl);
        head.appendChild(act);
        shell.insertBefore(head, shell.firstChild);

        /* Аватар берёт первую букву имени из живого #ui-username */
        var un = document.getElementById("ui-username");
        if (un && un.textContent) ava.textContent = un.textContent.trim().charAt(0).toUpperCase();

        syncHeader();
        return true;
    }

    function onSwitch() {
        syncHeader();
        var v = currentView();
        /* Плата за «прыжок» шапки при смене раздела: обновляем имя/уровень */
        var un = document.getElementById("ui-username");
        var ava = document.querySelector("#u2-top .u2-ava");
        if (un && ava && un.textContent) ava.textContent = un.textContent.trim().charAt(0).toUpperCase();
        if (window.__NAV && typeof window.__NAV.sync === "function") {
            try { window.__NAV.sync(); } catch (e) { }
        }
        try {
            var shell = document.getElementById("hud-shell");
            if (shell && window.__u2LastView !== v) window.scrollTo(0, 0);
        } catch (e) { }
        window.__u2LastView = v;
        if (v) document.title = TITLES[v] ? TITLES[v] + " — SYNAPSE" : document.title;
    }

    function wrapSwitch() {
        if (!window.switchView || window.switchView.__u2wrapped) return;
        var orig = window.switchView;
        var wrapped = function () {
            var r = orig.apply(this, arguments);
            try { onSwitch(); } catch (e) { setTimeout(onSwitch, 0); }
            return r;
        };
        wrapped.__u2wrapped = true;
        window.switchView = wrapped;
    }

    function rememberNav() {
        /* Некоторые панели вызывают nav-навигацию сами: ловим клики по докам */
        document.addEventListener("click", function (ev) {
            var t = ev && ev.target;
            while (t && t.getAttribute) {
                if (t.classList && t.classList.contains("dock-btn")) {
                    setTimeout(onSwitch, 0);
                    return;
                }
                t = t.parentNode;
            }
        }, true);
    }

    /* ------------------------------ фоны приложения ------------------------------
       Настройки → «ФОН»: 6 вариантов (тёмный базовый + 5 тем). Слой #u2-bgfx
       с CSS-градиентами/инлайн-SVG живёт в css/backgrounds.css, выбор —
       в <html data-bg="...">. Не трогает темы: при светлой теме слой скрыт. */
    var BG_KEY = "synapse_bg_v1";
    var BG_OPTIONS = [
        { id: "base", name: "Тёмный базовый", desc: "Как сейчас" },
        { id: "stars", name: "Космос", desc: "Звёзды и туманность" },
        { id: "forest", name: "Лес", desc: "Тихие тёмные ели" },
        { id: "sunset", name: "Закат", desc: "Тёплый горизонт" },
        { id: "neon", name: "Неон", desc: "Холодные блики" },
        { id: "aurora", name: "Северное сияние", desc: "Зелёное свечение" }
    ];
    function bgValid(id) {
        for (var i = 0; i < BG_OPTIONS.length; i++) if (BG_OPTIONS[i].id === id) return true;
        return false;
    }
    function bgRead() {
        var id = null;
        try { id = localStorage.getItem(BG_KEY); } catch (e) { id = null; }
        if (bgValid(id)) return id;
        try {
            var s = window.state;
            if (s) {
                if (s.modules && bgValid(s.modules.background)) return s.modules.background;
                if (s.settings && bgValid(s.settings.background)) return s.settings.background;
                if (bgValid(s.background)) return s.background;
            }
        } catch (e2) { }
        return "base";
    }
    function bgPersist(id, save) {
        try { localStorage.setItem(BG_KEY, id); } catch (e) { }
        try {
            var s = window.state;
            if (s) {
                s.modules = s.modules || {};
                s.modules.background = id;
                s.background = id;
                if (s.settings && typeof s.settings === "object") s.settings.background = id;
                if (save && typeof window.saveState === "function") window.saveState();
            }
        } catch (e2) { }
    }
    function bgEnsureCss() {
        try {
            var links = document.querySelectorAll('link[rel="stylesheet"]');
            for (var i = 0; i < links.length; i++) {
                if (/css\/backgrounds\.css/.test(links[i].getAttribute("href") || "")) return;
            }
            var l = document.createElement("link");
            l.id = "u2-bg-css";
            l.rel = "stylesheet";
            l.href = "css/backgrounds.css";
            (document.head || document.documentElement).appendChild(l);
        } catch (e) { }
    }
    function bgEnsureLayer() {
        try {
            var layer = document.getElementById("u2-bgfx");
            if (layer || !document.body) return layer;
            layer = document.createElement("div");
            layer.id = "u2-bgfx";
            layer.className = "u2-bgfx";
            layer.setAttribute("aria-hidden", "true");
            var amb = document.getElementById(AMB_ID);
            if (amb && amb.parentNode === document.body) document.body.insertBefore(layer, amb);
            else document.body.insertBefore(layer, document.body.firstChild);
            return layer;
        } catch (e) { return null; }
    }
    function bgApply(id, initial) {
        if (!bgValid(id)) id = "base";
        var html = document.documentElement;
        var prev = html.getAttribute("data-bg") || "";
        var layer = document.getElementById("u2-bgfx");
        if (!initial && layer && prev !== id) {
            var reduce = false;
            try { reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { }
            if (reduce) {
                html.setAttribute("data-bg", id);
            } else {
                /* мягкая смена фона: гаснет и проявляется новый за ~0.5с */
                layer.style.transition = "none";
                layer.style.opacity = "0";
                html.setAttribute("data-bg", id);
                try { void layer.offsetWidth; } catch (e2) { }
                var reveal = function () {
                    try { layer.style.transition = ""; layer.style.opacity = ""; } catch (e3) { }
                };
                if (typeof window.requestAnimationFrame === "function") {
                    window.requestAnimationFrame(function () { window.requestAnimationFrame(reveal); });
                } else {
                    setTimeout(reveal, 30);
                }
            }
        } else {
            html.setAttribute("data-bg", id);
            if (layer && !initial) { layer.style.transition = ""; layer.style.opacity = ""; }
        }
    }
    function bgSyncOptions() {
        try {
            var cur = bgRead();
            var opts = document.querySelectorAll("#settings-background .u2-bg-opt");
            for (var i = 0; i < opts.length; i++) {
                var on = opts[i].getAttribute("data-bg-opt") === cur;
                opts[i].classList.toggle("is-sel", on);
                opts[i].setAttribute("aria-pressed", on ? "true" : "false");
            }
        } catch (e) { }
    }
    function bgSet(id) {
        if (!bgValid(id)) id = "base";
        bgApply(id, false);
        bgPersist(id, true);
        bgSyncOptions();
    }
    function bgEnsureSettings() {
        try {
            var box = document.querySelector("#modal-settings .modal-box");
            if (!box) return null;
            var sec = document.getElementById("settings-background");
            if (!sec) {
                sec = document.createElement("div");
                sec.id = "settings-background";
                sec.className = "u2-bg-sec";
                var head = document.createElement("div");
                head.className = "u2-bg-k";
                head.textContent = "ФОН";
                sec.appendChild(head);
                var grid = document.createElement("div");
                grid.className = "u2-bg-grid";
                grid.setAttribute("role", "group");
                grid.setAttribute("aria-label", "Фон приложения");
                for (var i = 0; i < BG_OPTIONS.length; i++) {
                    (function (o) {
                        var b = document.createElement("button");
                        b.type = "button";
                        b.className = "u2-bg-opt";
                        b.setAttribute("data-bg-opt", o.id);
                        b.setAttribute("aria-pressed", "false");
                        b.title = o.desc;
                        var th = document.createElement("span");
                        th.className = "u2-bg-thumb";
                        th.setAttribute("data-bg-prev", o.id);
                        var chk = document.createElement("span");
                        chk.className = "u2-bg-check";
                        chk.setAttribute("aria-hidden", "true");
                        chk.textContent = "✓";
                        th.appendChild(chk);
                        var nm = document.createElement("span");
                        nm.className = "u2-bg-name";
                        nm.textContent = o.name;
                        b.appendChild(th);
                        b.appendChild(nm);
                        b.addEventListener("click", function () { bgSet(o.id); }, false);
                        grid.appendChild(b);
                    })(BG_OPTIONS[i]);
                }
                sec.appendChild(grid);
                var hint = document.createElement("div");
                hint.className = "u2-bg-hint";
                hint.textContent = "Ненавязчивые фоны для тёмной темы. При светлой теме фон остаётся базовым.";
                sec.appendChild(hint);
                var reset = box.querySelector('button[onclick*="resetProgress"]');
                if (reset && reset.parentNode === box) box.insertBefore(sec, reset);
                else box.appendChild(sec);
            }
            bgSyncOptions();
            return sec;
        } catch (e) { return null; }
    }
    function bgWrapSettings() {
        try {
            if (typeof window.openSettings === "function" && !window.openSettings.__u2bgWrapped) {
                var orig = window.openSettings;
                var wrapped = function () {
                    var r = orig.apply(this, arguments);
                    try { bgEnsureSettings(); bgSyncOptions(); } catch (e) { }
                    return r;
                };
                wrapped.__u2bgWrapped = true;
                window.openSettings = wrapped;
            }
        } catch (e) { }
    }
    function installBackgrounds() {
        try {
            bgEnsureCss();
            bgEnsureLayer();
            var id = bgRead();
            bgApply(id, true);
            /* Если выбор пришёл из state (а не из localStorage) — продублируем. */
            try {
                var stored = localStorage.getItem(BG_KEY);
                if (!bgValid(stored)) bgPersist(id, false);
            } catch (e1) { }
            bgEnsureSettings();
            bgWrapSettings();
            /* Модалка настроек может открываться и через сохранённую ссылку —
               на всякий случай следим за её классом. */
            var modal = document.getElementById("modal-settings");
            if (modal && window.MutationObserver) {
                new MutationObserver(function () {
                    if (modal.classList && modal.classList.contains("open")) {
                        bgEnsureSettings();
                        bgSyncOptions();
                    }
                }).observe(modal, { attributes: true, attributeFilter: ["class"] });
            }
        } catch (e) { }
    }

    function boot() {
        try {
            injectStyle();
            ambient();
            installBackgrounds();
            buildHeader();
            wrapSwitch();
            rememberNav();
            /* Если шапку перерисовали/снесли — восстановим */
            if (window.MutationObserver) {
                var shell = document.getElementById("hud-shell");
                if (shell) {
                    new MutationObserver(function () {
                        if (!document.getElementById(HEAD_ID)) buildHeader();
                    }).observe(shell, { childList: true });
                }
            }
            setTimeout(function () {
                if (!document.getElementById(HEAD_ID)) buildHeader();
                syncHeader();
            }, 1200);

            /* Опыт/уровень живут в скрытых элементах старой шапки.
               renderHeader() пишет туда — подхватываем изменения, чтобы
               новые цифры появлялись без переключения экрана. */
            if (window.MutationObserver) {
                var watch = function (id) {
                    var n = document.getElementById(id);
                    if (!n) return;
                    new MutationObserver(function () { syncHeader(); })
                        .observe(n, { childList: true, characterData: true, subtree: true });
                };
                watch("ui-total-xp");
                watch("ui-core-lvl");
                watch("ui-username");
            }
        } catch (e) {
            if (window.console) console.warn("[ui-base]", e);
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }

    window.__UI_BASE = {
        __installed: true,
        sync: syncHeader,
        /* Последние прочитанные опыт/уровень — для других модулей экрана. */
        data: function () {
            return { level: headerData.level, xp: headerData.xp };
        },
        version: V
    };
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["ui_base"] = true;
    window.__U2_BG = {
        list: BG_OPTIONS.map(function (o) { return { id: o.id, name: o.name }; }),
        get: bgRead,
        set: bgSet
    };
})();
