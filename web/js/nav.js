/* ============================================================================
   НАВИГАЦИЯ v2 — «тихий терминал»
   ----------------------------------------------------------------------------
   Нижний док: плавающая стеклянная панель с 5 равными вкладками
   (Сегодня / Учёба / Здоровье / Аналитика / Ещё), inline-SVG, янтарный
   pill-индикатор с плавным переездом. «Практика» (view-id arena) и
   «План дня» (view-id coach) живут в шторке «Ещё»; внутренний view-id
   «reports» сохранён и показывается как «Аналитика».

   Шторка «Ещё»: сгруппированные плитки 2-в-ряд (Учёба / Ритм / Деньги),
   сверху — Профиль. Выезд снизу, затемнение, свайп вниз / тап / Esc.

   Совместимость: в разметке index.html остаются 11 старых кнопок
   (.dock-btn[data-view] с inline onclick="switchView('...')"). Модуль
   перестраивает док в рантайме: лишние кнопки прячет, главные переодевает,
   «Ещё» добавляет. Inline-обработчики НЕ заменяются — свои слушатели
   навешиваются дополнительно, поэтому switchView из index.html продолжает
   работать (включая его подсветку .dock-btn.active).
   ========================================================================== */
(function () {
    "use strict";

    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (window.__NAV && window.__NAV.__installed) return;

    /* Главные разделы: остаются в доке. Порядок = порядок на экране. */
    var PRIMARY = ["home", "courses", "health", "reports"];

    var TABS = [
        { view: "home",    label: "Сегодня",  icon: "home" },
        { view: "courses", label: "Учёба",    icon: "book" },
        { view: "health",  label: "Здоровье", icon: "heart" },
        { view: "reports", label: "Аналитика", icon: "chart" }
    ];

    /* Шторка: группы плиток. view — data-view существующей кнопки. */
    var GROUPS = [
        {
            title: "Игры",
            items: [
                { view: "games", name: "Игры разума", hint: "память, внимание и скорость", icon: "game" }
            ]
        },
        {
            title: "Учёба",
            items: [
                { view: "vocab", name: "Речь",  hint: "слова и дикция",  icon: "speech" },
                { view: "coach", name: "План дня", hint: "свой план и пресеты", icon: "compass" }
            ]
        },
        {
            title: "Практика",
            items: [
                { view: "arena", name: "Практика", hint: "дуэли и рейтинг", icon: "target" }
            ]
        },
        {
            title: "Чтение",
            items: [
                { view: "books", name: "Книги",       hint: "полка и статистика", icon: "books" },
                { view: "graph", name: "Граф мыслей", hint: "заметки и связи",    icon: "graph" }
            ]
        },
        {
            title: "Люди",
            items: [
                { view: "chats", name: "Чаты", hint: "личные переписки", icon: "chat" },
                { view: "friends", name: "Друзья", hint: "чат и результаты", icon: "people" },
                { view: "relationship", name: "Отношения", hint: "вы вдвоём", icon: "heart" }
            ]
        },
        {
            title: "Ритм",
            items: [
                { view: "goals",  name: "Цели",     hint: "год, месяц, день", icon: "flag" },
                { view: "habits", name: "Привычки", hint: "отметки за день",  icon: "loop" },
                { view: "diary",  name: "Дневник",  hint: "записи для себя",  icon: "pencil" },
                { view: "energy", name: "Энергия",  hint: "пики и провалы",   icon: "bolt" }
            ]
        },
        {
            title: "Деньги",
            items: [
                { view: "finance", name: "Финансы", hint: "траты и бюджет",     icon: "wallet" }
            ]
        }
    ];

    var sheet = null;          /* элемент шторки */
    var veil = null;           /* затемнение */
    var sheetBody = null;
    var isOpen = false;
    var prevBodyOverflow = "";
    var pill = null;

    function log(msg) {
        try { if (window.console && console.warn) console.warn("[nav] " + msg); } catch (e) {}
    }

    function dock() {
        return document.querySelector(".bottom-dock");
    }

    function escapeHtml(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;")
            .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    /* ---------------------------------------------------------------- icons */
    /* Inline-SVG: stroke 1.5, размер 22–24, без внешних ресурсов. */
    function svg(name, size) {
        var s = size || 22;
        var p = "";
        switch (name) {
            case "home":
                p = '<path d="M4 10.6 12 4l8 6.6V19a1.2 1.2 0 0 1-1.2 1.2h-3.9v-5.6H9.1v5.6H5.2A1.2 1.2 0 0 1 4 19z"/>';
                break;
            case "book":
                p = '<path d="M4 5.6A1.6 1.6 0 0 1 5.6 4H9a3 3 0 0 1 3 3v13a3 3 0 0 0-3-3H4z"/>' +
                    '<path d="M20 5.6A1.6 1.6 0 0 0 18.4 4H15a3 3 0 0 0-3 3v13a3 3 0 0 1 3-3h5z"/>';
                break;
            case "target":
                p = '<circle cx="12" cy="12" r="7.6"/>' +
                    '<circle cx="12" cy="12" r="3.2"/>' +
                    '<circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none"/>';
                break;
            case "heart":
                p = '<path d="M12 20.2S4.8 15.6 4.8 10.7A4.1 4.1 0 0 1 12 8a4.1 4.1 0 0 1 7.2 2.7c0 4.9-7.2 9.5-7.2 9.5z"/>';
                break;
            case "more":
                p = '<circle cx="5.5" cy="12" r="1.7" fill="currentColor" stroke="none"/>' +
                    '<circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/>' +
                    '<circle cx="18.5" cy="12" r="1.7" fill="currentColor" stroke="none"/>';
                break;
            case "user":
                p = '<circle cx="12" cy="8" r="3.6"/>' +
                    '<path d="M5 20.2c.7-3.4 3.5-5.2 7-5.2s6.3 1.8 7 5.2"/>';
                break;
            case "speech":
                p = '<path d="M20 12.4c0 3.7-3.6 6.6-8 6.6-1 0-2-.2-2.9-.5L5 20l1.2-3.2C4.8 15.6 4 14.1 4 12.4 4 8.7 7.6 5.8 12 5.8s8 2.9 8 6.6z"/>' +
                    '<path d="M9 11.5h6"/><path d="M9 14h3.6"/>';
                break;
            case "compass":
                p = '<circle cx="12" cy="12" r="8"/>' +
                    '<path d="m15.2 8.8-1.9 4.5-4.5 1.9 1.9-4.5z"/>';
                break;
            case "flag":
                p = '<path d="M6 21V4"/>' +
                    '<path d="M6 4.8h10.8l-2.2 3.9 2.2 3.9H6"/>';
                break;
            case "loop":
                p = '<path d="M4.6 10.2A5.2 5.2 0 0 1 9.8 5h6.4"/>' +
                    '<path d="m13.8 2.8 2.6 2.2-2.6 2.2"/>' +
                    '<path d="M19.4 13.8A5.2 5.2 0 0 1 14.2 19H7.8"/>' +
                    '<path d="m10.2 21.2-2.6-2.2 2.6-2.2"/>';
                break;
            case "pencil":
                p = '<path d="M4 20h4L18.6 9.4a2.2 2.2 0 0 0-3.1-3.1L4.9 17z"/>' +
                    '<path d="m13.8 7.5 3.1 3.1"/>';
                break;
            case "bolt":
                p = '<path d="M13.2 3 5 13.6h5.4L10.8 21l8.2-10.6h-5.4z"/>';
                break;
            case "wallet":
                p = '<rect x="3.5" y="6.5" width="17" height="12.5" rx="2.4"/>' +
                    '<path d="M3.5 10.4h17"/>' +
                    '<circle cx="16.8" cy="15" r="1.2" fill="currentColor" stroke="none"/>';
                break;
            case "chart":
                p = '<path d="M4 20h16"/>' +
                    '<path d="M7.2 20v-5.4"/><path d="M12 20V8.4"/><path d="M16.8 20v-8.6"/>';
                break;
            case "books":
                p = '<path d="M12 6.6C10.6 5.3 8.6 4.7 6 4.7v13.6c2.6 0 4.6.6 6 1.9 1.4-1.3 3.4-1.9 6-1.9V4.7c-2.6 0-4.6.6-6 1.9z"/>' +
                    '<path d="M12 6.6v13.6"/>';
                break;
            case "graph":
                p = '<circle cx="6.2" cy="7.4" r="2.1"/><circle cx="17.8" cy="9.2" r="2.1"/>' +
                    '<circle cx="11.2" cy="17.4" r="2.1"/>' +
                    '<path d="m8.1 8.5 7.6.6M7.2 9.3l3.1 6.1M16.6 11.2l-3.8 4.5"/>';
                break;
            case "star":
                p = '<path d="m12 4 2.35 4.9 5.15.7-3.8 3.6.95 5.2L12 15.9 7.35 18.4l.95-5.2-3.8-3.6 5.15-.7z"/>';
                break;
            case "game":
                p = '<path d="M7.2 8.4h9.6a4.4 4.4 0 0 1 4.3 5.3l-.7 3.2a2.4 2.4 0 0 1-4.1 1.1l-1.7-1.9H9.4l-1.7 1.9a2.4 2.4 0 0 1-4.1-1.1l-.7-3.2a4.4 4.4 0 0 1 4.3-5.3z"/>' +
                    '<path d="M8 11.4v3M6.5 12.9h3"/>' +
                    '<circle cx="15.6" cy="12" r=".9" fill="currentColor" stroke="none"/>' +
                    '<circle cx="17.7" cy="14" r=".9" fill="currentColor" stroke="none"/>';
                break;
            case "people":
                p = '<circle cx="9" cy="8.4" r="3.3"/>' +
                    '<path d="M3.4 19.6c.6-3.2 2.9-4.9 5.6-4.9s5 1.7 5.6 4.9"/>' +
                    '<path d="M15.4 5.6a3.2 3.2 0 0 1 0 6.2"/>' +
                    '<path d="M16.6 14.9c2.2.3 3.7 1.9 4.1 4.7"/>';
                break;
            case "chat":
                p = '<path d="M4.2 5.6h15.6a1.8 1.8 0 0 1 1.8 1.8v8.2a1.8 1.8 0 0 1-1.8 1.8h-7.4L7 20.2v-2.8H4.2a1.8 1.8 0 0 1-1.8-1.8V7.4a1.8 1.8 0 0 1 1.8-1.8z"/>' +
                    '<path d="M7.6 10.2h8.8"/><path d="M7.6 13.4h5.4"/>';
                break;
            case "chev":
                p = '<path d="m9.5 6 6 6-6 6"/>';
                break;
            case "close":
                p = '<path d="m6.5 6.5 11 11"/><path d="m17.5 6.5-11 11"/>';
                break;
            default:
                p = '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>';
        }
        return '<svg class="u2-ico" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" ' +
               'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" ' +
               'stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
    }

    /* ---------------------------------------------------------------- styles */
    function injectStyle() {
        if (!document.head || document.getElementById("nav-css")) return;
        var css = "" +
            /* токены v2 (значения из брифа; lead может объявить их же глобально) */
            ":root{" +
            "--u2-bg:#0a0a0c;--u2-bg-soft:#0e0f12;--u2-panel:#131418;--u2-panel-2:#17181d;" +
            "--u2-line:rgba(232,226,213,0.08);--u2-line-2:rgba(232,226,213,0.16);" +
            "--u2-amber:#e2be7d;--u2-amber-hi:#f7e3b6;--u2-amber-dim:#8a7550;" +
            "--u2-text:#ece7dc;--u2-muted:#8b857a;--u2-ok:#7fae87;--u2-danger:#d96b43;" +
            "--u2-radius:16px;--u2-ease:cubic-bezier(.22,.61,.36,1);" +
            "--u2-dock-h:64px;" +
            "}" +

            /* ---------- док: плавающая стеклянная панель ---------- */
            ".bottom-dock.u2-dock{" +
            "position:fixed;left:10px;right:10px;bottom:calc(8px + env(safe-area-inset-bottom,0px));" +
            "width:auto;max-width:412px;margin:0 auto;padding:6px 6px;" +
            "display:flex;flex-direction:row;align-items:stretch;gap:2px;" +
            "background:linear-gradient(180deg,rgba(26,26,31,.82),rgba(12,12,15,.92));" +
            "-webkit-backdrop-filter:blur(18px) saturate(1.2);backdrop-filter:blur(18px) saturate(1.2);" +
            "border:1px solid rgba(232,226,213,.10);border-top-color:rgba(232,226,213,.16);" +
            "border-radius:20px;" +
            "box-shadow:0 14px 36px rgba(0,0,0,.55),0 2px 8px rgba(0,0,0,.35)," +
            "inset 0 1px 0 rgba(255,255,255,.05);" +
            "z-index:130;overflow:visible;" +
            "-webkit-tap-highlight-color:transparent;" +
            "}" +
            /* тонкая световая линия сверху стекла */
            ".bottom-dock.u2-dock::before{content:'';position:absolute;left:14px;right:14px;top:0;height:1px;" +
            "background:linear-gradient(90deg,transparent,rgba(247,227,182,.22),transparent);" +
            "pointer-events:none;border-radius:1px;}" +

            /* pill-индикатор активной вкладки */
            ".u2-dock-pill{position:absolute;top:6px;bottom:6px;left:0;width:60px;" +
            "border-radius:14px;pointer-events:none;z-index:1;opacity:0;" +
            "background:linear-gradient(180deg,rgba(226,190,125,.22),rgba(226,190,125,.10));" +
            "border:1px solid rgba(226,190,125,.30);" +
            "box-shadow:0 0 20px rgba(226,190,125,.16),inset 0 1px 0 rgba(247,227,182,.18);" +
            "transition:transform .26s var(--u2-ease),width .26s var(--u2-ease),opacity .2s linear;}" +
            ".u2-dock-pill.is-on{opacity:1;}" +
            ".u2-dock-pill.no-anim{transition:none;}" +

            ".bottom-dock.u2-dock .dock-btn{" +
            "position:relative;z-index:2;flex:1 1 0;min-width:0;min-height:52px;height:52px;" +
            "display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;" +
            "background:transparent;border:0;border-radius:14px;padding:5px 2px;" +
            "color:var(--u2-muted);font-family:'JetBrains Mono',ui-monospace,Consolas,monospace;" +
            "font-size:9.5px;font-weight:500;line-height:1;letter-spacing:.01em;" +
            "text-transform:none;white-space:nowrap;overflow:visible;text-overflow:clip;" +
            "cursor:pointer;transition:color .18s var(--u2-ease),transform .18s var(--u2-ease);" +
            "}" +
            ".bottom-dock.u2-dock .dock-btn .u2-tab-label{display:block;max-width:100%;" +
            "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}" +
            ".bottom-dock.u2-dock .dock-btn .u2-ico{display:block;width:22px;height:22px;}" +
            ".bottom-dock.u2-dock .dock-btn .dock-num{display:none!important;}" +
            ".bottom-dock.u2-dock .dock-btn:active{transform:scale(.96);}" +
            ".bottom-dock.u2-dock .dock-btn.active{" +
            "background:transparent;color:var(--u2-amber-hi);font-weight:600;" +
            "box-shadow:none;text-shadow:0 0 12px rgba(226,190,125,.28);" +
            "}" +
            ".bottom-dock.u2-dock .dock-btn.active > *{animation:none;}" +
            ".bottom-dock.u2-dock .dock-btn.active .u2-ico{" +
            "filter:drop-shadow(0 0 6px rgba(226,190,125,.35));}" +
            ".bottom-dock.u2-dock .dock-btn.u2-more.active{color:var(--u2-amber-hi);}" +

            /* на очень узких экранах — чуть компактнее, но без переносов */
            "@media (max-width:374px){" +
            ".bottom-dock.u2-dock{left:8px;right:8px;padding:5px;border-radius:18px;}" +
            ".bottom-dock.u2-dock .dock-btn{font-size:9px;height:50px;min-height:50px;gap:3px;}" +
            ".bottom-dock.u2-dock .dock-btn .u2-ico{width:21px;height:21px;}" +
            "}" +

            /* место под плавающий док внизу страницы */
            "body.u2-nav-on{padding-bottom:calc(84px + env(safe-area-inset-bottom,0px));}" +

            /* ---------- затемнение ---------- */
            ".nav-sheet-veil{position:fixed;inset:0;z-index:120;background:rgba(5,5,7,.62);" +
            "opacity:0;visibility:hidden;transition:opacity .3s var(--u2-ease),visibility 0s linear .3s;" +
            "-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}" +
            ".nav-sheet-veil.open{opacity:1;visibility:visible;transition:opacity .3s var(--u2-ease),visibility 0s;}" +

            /* ---------- шторка «Ещё» ---------- */
            ".nav-sheet{position:fixed;left:8px;right:8px;bottom:0;margin:0 auto;max-width:412px;" +
            "z-index:135;display:flex;flex-direction:column;max-height:70vh;pointer-events:none;" +
            "transform:translateY(calc(100% + 120px));visibility:hidden;" +
            "transition:transform .32s var(--u2-ease),visibility 0s linear .32s;" +
            "background:linear-gradient(180deg,rgba(24,24,29,.97),rgba(13,14,17,.985));" +
            "-webkit-backdrop-filter:blur(22px) saturate(1.15);backdrop-filter:blur(22px) saturate(1.15);" +
            "border:1px solid rgba(232,226,213,.12);border-bottom-color:rgba(232,226,213,.06);" +
            "border-radius:22px;box-shadow:0 -20px 60px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.06);" +
            "font-family:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;" +
            "color:var(--u2-text);" +
            "-webkit-tap-highlight-color:transparent;" +
            "}" +
            ".nav-sheet.open{pointer-events:auto;visibility:visible;" +
            "transform:translateY(0);transition:transform .32s var(--u2-ease),visibility 0s;}" +
            ".nav-sheet.dragging{transition:none;}" +

            ".nav-sheet-grab{flex:0 0 auto;display:flex;justify-content:center;align-items:center;" +
            "padding:8px 0 2px;cursor:grab;touch-action:none;}" +
            ".nav-sheet-grab i{display:block;width:40px;height:4px;border-radius:99px;" +
            "background:rgba(232,226,213,.22);}" +
            ".nav-sheet-grab:active i{background:rgba(232,226,213,.34);}" +

            ".nav-sheet-head{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;" +
            "padding:8px 16px 10px 18px;}" +
            ".nav-sheet-head b{display:block;font-size:17px;font-weight:600;letter-spacing:.01em;color:var(--u2-text);}" +
            ".nav-sheet-head span{display:block;margin-top:2px;font-size:10px;color:var(--u2-muted);" +
            "font-family:'JetBrains Mono',ui-monospace,Consolas,monospace;letter-spacing:.06em;}" +
            ".nav-sheet-close{flex:0 0 auto;width:44px;height:44px;display:flex;align-items:center;" +
            "justify-content:center;background:rgba(232,226,213,.04);border:1px solid var(--u2-line);" +
            "border-radius:12px;color:var(--u2-muted);cursor:pointer;padding:0;" +
            "transition:color .18s,border-color .18s,background .18s;}" +
            ".nav-sheet-close:active{background:rgba(232,226,213,.08);color:var(--u2-text);}" +

            ".nav-sheet-body{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;" +
            "-webkit-overflow-scrolling:touch;padding:0 14px 16px;}" +
            ".nav-sheet-body::-webkit-scrollbar{width:3px;}" +
            ".nav-sheet-body::-webkit-scrollbar-thumb{background:rgba(232,226,213,.16);border-radius:3px;}" +

            /* профиль — отдельным пунктом сверху */
            ".nav-profile{display:flex;align-items:center;gap:12px;width:100%;min-height:56px;" +
            "padding:10px 12px;margin:2px 0 4px;text-align:left;cursor:pointer;" +
            "background:linear-gradient(150deg,rgba(226,190,125,.08),rgba(23,24,29,.9));" +
            "border:1px solid rgba(226,190,125,.16);border-radius:14px;color:var(--u2-text);" +
            "font-family:inherit;transition:border-color .18s,background .18s,transform .18s;}" +
            ".nav-profile:active{transform:scale(.99);border-color:rgba(226,190,125,.3);}" +
            ".nav-profile-ico{flex:0 0 34px;width:34px;height:34px;display:flex;align-items:center;" +
            "justify-content:center;border-radius:50%;color:var(--u2-amber);" +
            "background:rgba(226,190,125,.10);border:1px solid rgba(226,190,125,.22);}" +
            ".nav-profile-body{flex:1 1 auto;min-width:0;}" +
            ".nav-profile-name{display:block;font-size:13px;font-weight:600;line-height:1.25;}" +
            ".nav-profile-hint{display:block;font-size:10px;color:var(--u2-muted);margin-top:2px;" +
            "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}" +
            ".nav-profile-go{flex:0 0 auto;color:var(--u2-amber-dim);display:flex;}" +

            /* группы */
            ".nav-group{margin-top:14px;}" +
            ".nav-group-title{display:block;margin:0 2px 8px;" +
            "font-family:'JetBrains Mono',ui-monospace,Consolas,monospace;" +
            "font-size:9px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;" +
            "color:var(--u2-amber-dim);}" +
            ".nav-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;}" +
            ".nav-grid > .nav-tile:only-child{grid-column:1 / -1;}" +

            /* плитка */
            ".nav-tile{position:relative;display:flex;flex-direction:column;align-items:flex-start;" +
            "min-height:76px;width:100%;padding:11px 12px 12px;text-align:left;cursor:pointer;" +
            "background:linear-gradient(160deg,rgba(30,31,37,.92),rgba(18,19,23,.94));" +
            "border:1px solid var(--u2-line);border-radius:14px;color:var(--u2-text);" +
            "font-family:inherit;overflow:hidden;" +
            "transition:border-color .18s var(--u2-ease),background .18s var(--u2-ease),transform .18s var(--u2-ease);}" +
            ".nav-tile:active{transform:scale(.985);border-color:rgba(226,190,125,.34);}" +
            ".nav-tile-ico{display:flex;align-items:center;justify-content:center;" +
            "width:24px;height:24px;margin-bottom:7px;color:var(--u2-amber-dim);" +
            "transition:color .18s var(--u2-ease);}" +
            ".nav-tile-name{display:block;width:100%;font-size:12.5px;font-weight:500;line-height:1.2;" +
            "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}" +
            ".nav-tile-hint{display:block;width:100%;margin-top:3px;font-size:9.5px;line-height:1.3;" +
            "color:var(--u2-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}" +
            ".nav-tile.active{border-color:rgba(226,190,125,.38);" +
            "background:linear-gradient(160deg,rgba(226,190,125,.12),rgba(20,21,25,.95));}" +
            ".nav-tile.active .nav-tile-ico{color:var(--u2-amber);}" +
            ".nav-tile.active .nav-tile-name{color:var(--u2-amber-hi);}" +

            /* тихая ссылка «Рекорды» — чтобы раздел не потерялся */
            ".nav-quiet{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;" +
            "margin-top:10px;padding:8px 12px;text-align:left;cursor:pointer;" +
            "background:transparent;border:1px solid transparent;border-radius:12px;" +
            "color:var(--u2-muted);font-family:inherit;font-size:11.5px;" +
            "transition:color .18s,border-color .18s;}" +
            ".nav-quiet:active{color:var(--u2-text);border-color:var(--u2-line);}" +
            ".nav-quiet .nav-quiet-ico{display:flex;color:var(--u2-amber-dim);}" +
            ".nav-quiet .nav-quiet-go{margin-left:auto;display:flex;opacity:.7;}" +

            /* ---------- reduced motion: без переездов и выездов ---------- */
            "@media (prefers-reduced-motion: reduce){" +
            ".u2-dock-pill,.bottom-dock.u2-dock .dock-btn,.nav-sheet,.nav-sheet-veil," +
            ".nav-tile,.nav-profile,.nav-quiet,.nav-sheet-grab i{" +
            "transition:none!important;animation:none!important;}" +
            ".bottom-dock.u2-dock .dock-btn:active,.nav-tile:active,.nav-profile:active{transform:none!important;}" +
            "}";

        var st = document.createElement("style");
        st.id = "nav-css";
        st.textContent = css;
        document.head.appendChild(st);
    }

    /* ------------------------------------------------------------ dock build */
    function dockButtons() {
        var d = dock();
        if (!d) return [];
        var out = [];
        var list = d.querySelectorAll(".dock-btn");
        for (var i = 0; i < list.length; i++) {
            var b = list[i];
            var view = b && b.getAttribute && b.getAttribute("data-view");
            if (!view) continue;
            out.push({ el: b, view: view });
        }
        return out;
    }

    function dressTab(btn, view, label, icon) {
        if (!btn) return;
        if (btn.getAttribute("data-u2-dressed") !== view) {
            btn.innerHTML = svg(icon, 22) +
                '<span class="u2-tab-label">' + escapeHtml(label) + '</span>';
            btn.setAttribute("data-u2-dressed", view);
        }
        btn.className = "dock-btn u2-tab" + (view === "__more" ? " u2-more" : "");
        btn.setAttribute("aria-label", label);
        if (!btn.getAttribute("type")) btn.setAttribute("type", "button");
        /* свой слушатель — в дополнение к inline onclick, не вместо него.
           У «Ещё» уже есть собственный обработчик (open/toggle), поэтому
           общий не вешаем: иначе он закроет только что открытую шторку. */
        if (view !== "__more" && btn.getAttribute("data-u2-bound") !== "1") {
            btn.setAttribute("data-u2-bound", "1");
            btn.addEventListener("click", function () {
                if (isOpen) closeSheet();
                setTimeout(syncActive, 0);
            });
        }
    }

    function enhanceDock() {
        var d = dock();
        if (!d) return false;
        var btns = dockButtons();
        if (!btns.length) return false;

        d.classList.add("u2-dock");
        document.body.classList.add("u2-nav-on");

        /* 1) лишние кнопки прячем (они остаются в DOM и рабочими) */
        var byView = {};
        for (var i = 0; i < btns.length; i++) byView[btns[i].view] = btns[i].el;

        for (var j = 0; j < btns.length; j++) {
            var v = btns[j].view;
            var isPrimary = PRIMARY.indexOf(v) !== -1;
            if (!isPrimary && v !== "__more") {
                btns[j].el.style.display = "none";
                btns[j].el.setAttribute("data-nav-hidden", "1");
                btns[j].el.setAttribute("aria-hidden", "true");
            } else if (v !== "__more") {
                btns[j].el.style.display = "";
                btns[j].el.removeAttribute("data-nav-hidden");
                btns[j].el.removeAttribute("aria-hidden");
            }
        }

        /* 2) главные вкладки — в нужном порядке и с иконками */
        var ordered = [];
        TABS.forEach(function (t) {
            var el = byView[t.view];
            if (!el) {
                el = document.createElement("button");
                el.className = "dock-btn";
                el.setAttribute("data-view", t.view);
                el.addEventListener("click", function () { go(t.view); });
            }
            dressTab(el, t.view, t.label, t.icon);
            ordered.push(el);
        });

        /* 3) кнопка «Ещё» */
        var more = byView.__more || d.querySelector('.dock-btn[data-view="__more"]');
        if (!more) {
            more = document.createElement("button");
            more.className = "dock-btn dock-more";
            more.setAttribute("data-view", "__more");
            more.addEventListener("click", function (ev) {
                if (ev && ev.preventDefault) ev.preventDefault();
                if (isOpen) closeSheet(); else openSheet();
            });
        }
        more.style.display = "";
        dressTab(more, "__more", "Ещё", "more");
        ordered.push(more);

        ensureOrder(d, ordered);

        /* 4) pill-индикатор */
        if (!pill) {
            pill = document.createElement("div");
            pill.className = "u2-dock-pill";
            pill.setAttribute("aria-hidden", "true");
            d.insertBefore(pill, d.firstChild);
        }

        measureDock();
        syncActive(true);
        /* первый кадр после вставки: точные offsetWidth/offsetLeft и pill */
        try {
            requestAnimationFrame(function () {
                measureDock();
                syncActive(true);
            });
        } catch (e) {}
        return true;
    }

    /* Переставляем кнопки, только если порядок реально другой: иначе
       MutationObserver на childList зациклится на собственных appendChild. */
    function ensureOrder(d, list) {
        var kids = d.children;
        var visible = [];
        for (var i = 0; i < kids.length; i++) {
            if (kids[i].classList && kids[i].classList.contains("dock-btn") &&
                kids[i].style.display !== "none") {
                visible.push(kids[i]);
            }
        }
        var same = visible.length === list.length;
        if (same) {
            for (var j = 0; j < list.length; j++) {
                if (visible[j] !== list[j]) { same = false; break; }
            }
        }
        if (same) return;
        for (var k = 0; k < list.length; k++) d.appendChild(list[k]);
    }

    function measureDock() {
        var d = dock();
        if (!d) return;
        var h = d.getBoundingClientRect().height || 64;
        try {
            document.documentElement.style.setProperty("--u2-dock-h", Math.round(h) + "px");
        } catch (e) {}
    }

    /* --------------------------------------------------------------- sheet UI */
    function buildSheet() {
        if (sheet && document.body.contains(sheet)) return sheet;
        if (!document.body) return null;

        veil = document.createElement("div");
        veil.className = "nav-sheet-veil";
        veil.id = "nav-sheet-veil";
        veil.addEventListener("click", function () { closeSheet(); });

        sheet = document.createElement("div");
        sheet.className = "nav-sheet";
        sheet.id = "nav-sheet";
        sheet.setAttribute("role", "dialog");
        sheet.setAttribute("aria-modal", "true");
        sheet.setAttribute("aria-label", "Ещё — все разделы");
        sheet.setAttribute("aria-hidden", "true");

        var grab = document.createElement("div");
        grab.className = "nav-sheet-grab";
        grab.innerHTML = "<i></i>";

        var head = document.createElement("div");
        head.className = "nav-sheet-head";
        head.innerHTML = "<div><b>Ещё</b><span>все разделы</span></div>";

        var close = document.createElement("button");
        close.type = "button";
        close.className = "nav-sheet-close";
        close.setAttribute("aria-label", "Закрыть");
        close.innerHTML = svg("close", 18);
        close.addEventListener("click", function () { closeSheet(); });
        head.appendChild(close);

        sheetBody = document.createElement("div");
        sheetBody.className = "nav-sheet-body";
        sheetBody.id = "nav-sheet-body";

        sheet.appendChild(grab);
        sheet.appendChild(head);
        sheet.appendChild(sheetBody);
        attachSwipe(sheet, grab, sheetBody);

        document.body.appendChild(veil);
        document.body.appendChild(sheet);
        return sheet;
    }

    function makeTile(item, activeView) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "nav-tile" + (item.view === activeView ? " active" : "");
        b.setAttribute("data-nav-view", item.view);
        b.innerHTML =
            '<span class="nav-tile-ico">' + svg(item.icon, 22) + '</span>' +
            '<span class="nav-tile-name">' + escapeHtml(item.name) + '</span>' +
            '<span class="nav-tile-hint">' + escapeHtml(item.hint) + '</span>';
        b.addEventListener("click", function () {
            closeSheet();
            go(item.view);
        });
        return b;
    }

    function renderSheet() {
        if (!sheetBody) return;
        var activeView = currentView();
        sheetBody.innerHTML = "";

        /* Профиль — отдельным пунктом сверху */
        var prof = document.createElement("button");
        prof.type = "button";
        prof.className = "nav-profile" + (activeView === "profile" ? " active" : "");
        prof.setAttribute("data-nav-view", "profile");
        prof.innerHTML =
            '<span class="nav-profile-ico">' + svg("user", 19) + '</span>' +
            '<span class="nav-profile-body">' +
                '<span class="nav-profile-name">Профиль</span>' +
                '<span class="nav-profile-hint">аккаунт, серия, настройки</span>' +
            '</span>' +
            '<span class="nav-profile-go">' + svg("chev", 16) + '</span>';
        prof.addEventListener("click", function () {
            closeSheet();
            go("profile");
        });
        sheetBody.appendChild(prof);

        GROUPS.forEach(function (g) {
            var wrap = document.createElement("div");
            wrap.className = "nav-group";
            var t = document.createElement("span");
            t.className = "nav-group-title";
            t.textContent = g.title;
            wrap.appendChild(t);

            var grid = document.createElement("div");
            grid.className = "nav-grid";
            g.items.forEach(function (it) {
                grid.appendChild(makeTile(it, activeView));
            });
            wrap.appendChild(grid);
            sheetBody.appendChild(wrap);
        });

        /* Тихий доступ к «Рекордам»: в группах брифа их нет, но раздел
           не должен стать недостижимым. */
        var quiet = document.createElement("button");
        quiet.type = "button";
        quiet.className = "nav-quiet";
        quiet.setAttribute("data-nav-view", "records");
        quiet.innerHTML =
            '<span class="nav-quiet-ico">' + svg("star", 17) + '</span>' +
            '<span>Рекорды</span>' +
            '<span class="nav-quiet-go">' + svg("chev", 14) + '</span>';
        quiet.addEventListener("click", function () {
            closeSheet();
            go("records");
        });
        sheetBody.appendChild(quiet);

        var act = sheetBody.querySelectorAll("[data-nav-view]");
        for (var i = 0; i < act.length; i++) {
            act[i].classList.toggle("active", act[i].getAttribute("data-nav-view") === activeView);
        }

        placeSheet();
    }

    function placeSheet() {
        if (!sheet) return;
        var d = dock();
        var dockTop = d ? d.getBoundingClientRect().top : (window.innerHeight - 72);
        var gap = 8;
        var bottom = Math.max(0, window.innerHeight - dockTop + gap);
        sheet.style.bottom = bottom + "px";
        var maxH = Math.max(240, dockTop - gap - 18);
        sheet.style.maxHeight = maxH + "px";
    }

    /* свайп вниз: за ручку всегда, за тело — если список прокручен вверх */
    function attachSwipe(sheetEl, handle, body) {
        var startY = 0, startX = 0, delta = 0, dragging = false, decided = false;

        function canStart(target) {
            if (body && body.contains(target) && body.scrollTop > 0) return false;
            return true;
        }
        function down(ev) {
            if (ev.button != null && ev.button !== 0) return;
            var p = ev.touches ? ev.touches[0] : ev;
            if (!canStart(ev.target)) return;
            startY = p.clientY; startX = p.clientX;
            delta = 0; dragging = true; decided = false;
        }
        function move(ev) {
            if (!dragging) return;
            var p = ev.touches ? ev.touches[0] : ev;
            var dy = p.clientY - startY;
            var dx = p.clientX - startX;
            if (!decided) {
                if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10) { dragging = false; return; }
                if (dy <= 0) return;
                decided = true;
                sheetEl.classList.add("dragging");
            }
            delta = Math.max(0, dy);
            sheetEl.style.transform = "translateY(" + delta + "px)";
        }
        function up() {
            if (!dragging) return;
            dragging = false;
            sheetEl.classList.remove("dragging");
            sheetEl.style.transform = "";
            if (delta > 70) closeSheet();
            delta = 0;
        }

        sheetEl.addEventListener("touchstart", down, { passive: true });
        sheetEl.addEventListener("touchmove", move, { passive: true });
        sheetEl.addEventListener("touchend", up);
        sheetEl.addEventListener("touchcancel", up);
        handle.addEventListener("mousedown", down);
        document.addEventListener("mousemove", move);
        document.addEventListener("mouseup", up);
    }

    /* --------------------------------------------------------------- open/close */
    function currentView() {
        var els = document.querySelectorAll(".view.active");
        if (els && els.length) {
            var id = els[0].id || "";
            if (id.indexOf("view-") === 0) return id.slice(5);
        }
        return "";
    }

    function openSheet() {
        buildSheet();
        if (!sheet) return;
        if (isOpen) return;
        isOpen = true;
        renderSheet();
        sheet.setAttribute("aria-hidden", "false");
        veil.classList.add("open");
        sheet.classList.add("open");
        try { prevBodyOverflow = document.body.style.overflow || ""; } catch (e) {}
        document.body.classList.add("u2-sheet-lock");
        try { document.body.style.overflow = "hidden"; } catch (e) {}
        syncActive();
        /* на следующий кадр — плавный выезд */
        try {
            requestAnimationFrame(function () { placeSheet(); });
        } catch (e) {}
    }

    function closeSheet() {
        if (!sheet || !isOpen) return;
        isOpen = false;
        sheet.classList.remove("open");
        sheet.setAttribute("aria-hidden", "true");
        if (veil) veil.classList.remove("open");
        document.body.classList.remove("u2-sheet-lock");
        try { document.body.style.overflow = prevBodyOverflow; } catch (e) {}
        sheet.style.transform = "";
        setTimeout(function () {
            if (!isOpen) syncActive();
        }, 260);
    }

    /* Переключение вкладки через switchView из index.html — чтобы сохранить
       его побочные эффекты (звук, подсветка, renderAll). */
    function go(view) {
        try {
            if (typeof window.switchView === "function") {
                window.switchView(view);
            } else {
                var all = document.querySelectorAll(".view");
                for (var i = 0; i < all.length; i++) all[i].classList.remove("active");
                var target = document.getElementById("view-" + view);
                if (target) target.classList.add("active");
            }
        } catch (e) {
            log("не удалось открыть " + view + ": " + (e && e.message));
        }
        syncActive();
    }

    /* --------------------------------------------------------------- highlight */
    function placePill(animate, attempt) {
        var d = dock();
        if (!d || !pill) return;
        var activeEl = d.querySelector(".dock-btn.is-active");
        if (!activeEl) {
            pill.classList.remove("is-on");
            return;
        }
        var w = activeEl.offsetWidth;
        var x = activeEl.offsetLeft;
        if (!w) {
            /* док ещё не посчитан (шрифты/загрузка) — повторим после кадра */
            if (!attempt) {
                setTimeout(function () { placePill(false, 1); }, 80);
            }
            return;
        }
        if (!animate) pill.classList.add("no-anim");
        pill.style.width = Math.max(0, w - 6) + "px";
        pill.style.transform = "translateX(" + (x + 3) + "px)";
        pill.classList.add("is-on");
        if (!animate) {
            /* снимаем отключение анимации после кадра */
            try {
                requestAnimationFrame(function () { pill.classList.remove("no-anim"); });
            } catch (e) { pill.classList.remove("no-anim"); }
        }
    }

    function syncActive(instant) {
        var view = currentView();
        var d = dock();
        var moreActive = isOpen || (view !== "" && PRIMARY.indexOf(view) === -1);

        if (d) {
            var all = d.querySelectorAll(".dock-btn");
            for (var i = 0; i < all.length; i++) {
                var v = all[i].getAttribute("data-view");
                if (!v) continue;
                var on;
                if (v === "__more") on = moreActive;
                else if (PRIMARY.indexOf(v) !== -1) on = (v === view);
                else on = false;
                all[i].classList.toggle("active", on);
                all[i].classList.toggle("is-active", on);
            }
            placePill(!instant);
        }

        if (sheetBody) {
            var act = sheetBody.querySelectorAll("[data-nav-view]");
            for (var j = 0; j < act.length; j++) {
                act[j].classList.toggle("active",
                    act[j].getAttribute("data-nav-view") === view);
            }
        }
    }

    /* ------------------------------------------------------------------ watch */
    function watchDock() {
        var d = dock();
        if (!d) return;
        enhanceDock();
        try {
            if (window.MutationObserver) {
                var mo = new MutationObserver(function () { enhanceDock(); });
                mo.observe(d, { childList: true });
            }
        } catch (e) {}
        setTimeout(enhanceDock, 600);
        setTimeout(enhanceDock, 1600);
        setTimeout(enhanceDock, 3200);
    }

    /* ------------------------------------------------------------- public API */
    window.__NAV = {
        __installed: true,
        open: openSheet,
        close: closeSheet,
        toggle: function () { if (isOpen) closeSheet(); else openSheet(); },
        enhance: enhanceDock,
        sync: syncActive,
        isOpen: function () { return isOpen; },
        PRIMARY: PRIMARY.slice()
    };

    document.addEventListener("keydown", function (ev) {
        if (ev && (ev.key === "Escape" || ev.keyCode === 27) && isOpen) closeSheet();
    });

    /* Клик по любой док-кнопке обновляет подсветку (switchView мог
       сбросить .active у скрытых кнопок). */
    document.addEventListener("click", function (ev) {
        var t = ev && ev.target;
        while (t && t.getAttribute) {
            if (t.getAttribute("data-view") && t.classList && t.classList.contains("dock-btn")) {
                setTimeout(syncActive, 0);
                return;
            }
            t = t.parentNode;
        }
    }, true);

    /* После инлайн-обработчика (switchView уже переключил вид) сразу
       переставляем подсветку — без кадра ожидания. */
    document.addEventListener("click", function (ev) {
        var t = ev && ev.target;
        while (t && t.getAttribute) {
            if (t.classList && t.classList.contains("dock-btn")) {
                syncActive();
                return;
            }
            if (t.getAttribute("data-nav-view")) {
                syncActive();
                return;
            }
            t = t.parentNode;
        }
    }, false);

    /* Предзагрузка модулей раздела по касанию/наведению на кнопку дока —
       к моменту клика скрипты уже в кэше и вид открывается мгновенно. */
    function prefetchFromEvent(ev) {
        var t = ev && ev.target;
        while (t && t.getAttribute) {
            var v = t.getAttribute && t.getAttribute("data-view");
            if (!v) v = t.getAttribute && t.getAttribute("data-nav-view");
            if (v) {
                if (typeof window.__prefetchView === "function") {
                    try { window.__prefetchView(v); } catch (e) { }
                }
                return;
            }
            t = t.parentNode;
        }
    }
    document.addEventListener("pointerdown", prefetchFromEvent, { passive: true, capture: true });
    document.addEventListener("touchstart", prefetchFromEvent, { passive: true, capture: true });
    document.addEventListener("pointerover", prefetchFromEvent, { passive: true, capture: true });

    window.addEventListener("load", function () {
        measureDock();
        syncActive(true);
    });

    var resizeTimer = null;
    window.addEventListener("resize", function () {
        measureDock();
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            measureDock();
            if (isOpen) placeSheet();
            syncActive(true);
        }, 120);
    });
    window.addEventListener("orientationchange", function () {
        setTimeout(function () {
            measureDock();
            if (isOpen) placeSheet();
            syncActive(true);
        }, 250);
    });

    function boot() {
        injectStyle();
        watchDock();
        /* Шторка строится лениво при первом open, но прогреваем сразу,
           чтобы __NAV.open() из превью работал без задержки. */
        buildSheet();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["nav"] = true;
})();
