/* =====================================================================
   SYNAPSE · ТЕМА ОФОРМЛЕНИЯ
   Две темы: «paper» (Полевой журнал — тёплая бумага, терракота) и
   «black» (Чёрная ночь — графит, костяные чернила, терракотовый акцент).
   Выбор хранится в localStorage['axiom_theme'] и state.modules.theme.mode,
   применяется через data-theme на <html> до отрисовки (см. inline-скрипт
   в <head> index.html). Модуль совместим со старым API ThemeModule.
   ===================================================================== */
(function () {
    "use strict";

    var KEY_LS = "axiom_theme";
    var MODES = {
        paper: {
            id: "paper",
            label: "Полевой журнал",
            note: "Тёплая бумага и терракота",
            meta: "#f1eadd",
            telegram: "#f1eadd",
            scheme: "light"
        },
        black: {
            id: "black",
            label: "Чёрная ночь",
            note: "Графит, чернила и костяной свет",
            meta: "#08090b",
            telegram: "#08090b",
            scheme: "dark"
        }
    };

    function byId(id) {
        try { return document.getElementById(id); } catch (e) { return null; }
    }

    function norm(v) {
        var s = String(v == null ? "" : v).toLowerCase().trim();
        if (s === "black" || s === "dark" || s === "night" || s === "obsidian") return "black";
        return "paper";
    }

    function fromStorage() {
        try {
            var v = window.localStorage ? localStorage.getItem(KEY_LS) : null;
            return v ? norm(v) : null;
        } catch (e) { return null; }
    }

    function fromState() {
        try {
            if (typeof state !== "undefined" && state && state.modules && state.modules.theme &&
                state.modules.theme.mode) return norm(state.modules.theme.mode);
        } catch (e) { }
        return null;
    }

    function current() {
        var root = document.documentElement;
        var attr = root && root.getAttribute ? root.getAttribute("data-theme") : null;
        return attr ? norm(attr) : (fromStorage() || fromState() || "paper");
    }

    var MODE = current();

    function updateMeta(mode) {
        var cfg = MODES[mode] || MODES.paper;
        try {
            var metas = document.querySelectorAll ? document.querySelectorAll('meta[name="theme-color"]') : [];
            for (var i = 0; i < metas.length; i++) metas[i].setAttribute("content", cfg.meta);
        } catch (e) { }
        try {
            if (typeof Telegram !== "undefined" && Telegram && Telegram.WebApp) {
                var wa = Telegram.WebApp;
                if (typeof wa.setHeaderColor === "function") wa.setHeaderColor(cfg.telegram);
                if (typeof wa.setBackgroundColor === "function") wa.setBackgroundColor(cfg.meta);
            }
        } catch (e) { }
    }

    function render() {
        var btns = document.querySelectorAll ? document.querySelectorAll("[data-theme-choice]") : [];
        for (var i = 0; i < btns.length; i++) {
            var on = btns[i].getAttribute("data-theme-choice") === MODE;
            btns[i].classList.toggle("is-on", on);
            btns[i].setAttribute("aria-pressed", on ? "true" : "false");
        }
        var lbl = byId("lbl-app-theme");
        if (lbl) lbl.textContent = (MODES[MODE] || MODES.paper).label;
        return "";
    }

    function apply(mode, opts) {
        MODE = norm(mode);
        var cfg = MODES[MODE];
        var root = document.documentElement;
        if (root) {
            root.setAttribute("data-theme", MODE);
            try { root.style.colorScheme = cfg.scheme; } catch (e) { }
        }
        try { if (window.localStorage) localStorage.setItem(KEY_LS, MODE); } catch (e) { }
        try {
            if (typeof state !== "undefined" && state) {
                state.modules = state.modules || {};
                state.modules.theme = state.modules.theme || {};
                state.modules.theme.mode = MODE;
            }
        } catch (e) { }
        updateMeta(MODE);
        render();
        if (!(opts && (opts.quiet || opts.silent))) {
            try { if (typeof saveState === "function") saveState(); } catch (e) { }
            try { if (typeof showToast === "function") showToast("ТЕМА: " + cfg.label.toUpperCase()); } catch (e) { }
        }
        try {
            if (typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
                window.dispatchEvent(new CustomEvent("synapse-theme-change", { detail: { mode: MODE } }));
            }
        } catch (e) { }
        return MODE;
    }

    function set(mode, opts) { return apply(mode, opts); }
    function toggle() { return apply(MODE === "black" ? "paper" : "black"); }
    function get() { return MODE; }
    function normalizeState(raw) {
        var m = norm(raw && raw.mode ? raw.mode : raw);
        return { mode: m };
    }
    function mount() { render(); return null; }
    function init() {
        var saved = fromStorage();
        var st = fromState();
        /* localStorage — источник истины после явного выбора; иначе берём state. */
        MODE = saved || st || current() || "paper";
        return apply(MODE, { quiet: true });
    }

    window.setAppTheme = function (mode) { return apply(mode); };

    var API = {
        apply: apply,
        set: set,
        get: get,
        toggle: toggle,
        mount: mount,
        init: init,
        THEMES: [MODES.paper, MODES.black],
        MODE: MODE,
        normalizeState: normalizeState,
        render: render,
        _css: function () { return ""; },
        _vars: function () { return ["--paper", "--paper-card", "--ink", "--accent", "--rule"]; }
    };

    window.ThemeModule = API;
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["theme"] = true;

    try { init(); } catch (e) { /* index.html может стартовать позже */ }
})();
