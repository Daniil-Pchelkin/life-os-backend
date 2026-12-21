/* =====================================================================
   SYNAPSE · ТЕМА ОФОРМЛЕНИЯ — ЕДИНАЯ ТЁМНАЯ
   ---------------------------------------------------------------------
   Оформление приложения зафиксировано: глубокая тёмная тема с золотым
   акцентом и единым нейронным фоном (css/graph_bg.css). Переключателя
   темы и пресетов курса в настройках больше нет.

   Модуль оставлен как совместимый API (его вызывает загрузчик модулей
   и renderAll). Любой вызов set/apply/toggle/init оставляет только
   тёмную тему: снимает data-theme, удаляет старый <style> светлой темы,
   чистит устаревший выбор в localStorage и state. Никакой светлой темы,
   никаких исключений при мусорных аргументах и старых сохранениях.
   ===================================================================== */
(function () {
    "use strict";

    var MODE = "dark";
    var KEY_LS = "axiom_theme";
    var LIGHT_ATTR = "data-theme";
    var LIGHT_STYLE_ID = "theme-light-css";
    var META_COLOR = "#0b0a0e";

    function byId(id) {
        try { return document.getElementById(id); } catch (e) { return null; }
    }

    /* Убираем всё, что могло остаться от прежней светлой темы. */
    function cleanDocument() {
        try {
            var root = document.documentElement;
            if (root && root.removeAttribute) root.removeAttribute(LIGHT_ATTR);
        } catch (e) { }
        try {
            var style = byId(LIGHT_STYLE_ID);
            if (style && style.parentNode) style.parentNode.removeChild(style);
        } catch (e) { }
        try {
            var meta = document.querySelector ? document.querySelector('meta[name="theme-color"]') : null;
            if (meta && meta.setAttribute) meta.setAttribute("content", META_COLOR);
        } catch (e) { }
    }

    /* Старый выбор «light» в хранилище и state больше не действует. */
    function cleanState() {
        try {
            if (window.localStorage && localStorage.removeItem) localStorage.removeItem(KEY_LS);
        } catch (e) { }
        try {
            if (typeof state !== "undefined" && state && typeof state === "object" && state.modules && state.modules[ "theme" ]) {
                state.modules[ "theme" ].mode = MODE;
            }
        } catch (e) { }
    }

    /* Всегда тёмная. Аргумент принимается и игнорируется. */
    function apply(mode, opts) {
        cleanDocument();
        cleanState();
        try {
            if (typeof Telegram !== "undefined" && Telegram && Telegram.WebApp &&
                typeof Telegram.WebApp.setHeaderColor === "function") {
                Telegram.WebApp.setHeaderColor(META_COLOR);
            }
        } catch (e) { }
        return MODE;
    }

    function set(mode, opts) { return apply(mode, opts); }
    function toggle() { return apply(MODE); }
    function get() { return MODE; }
    function normalizeState(raw) { return { mode: MODE }; }
    function render() { return ""; }
    function mount() { return null; }
    function init() { return apply(MODE, { quiet: true }); }

    var API = {
        apply: apply,
        set: set,
        get: get,
        toggle: toggle,
        mount: mount,
        THEMES: [MODE],
        normalizeState: normalizeState,
        render: render,
        init: init,
        _css: function () { return ""; },
        _vars: function () { return []; }
    };

    window.ThemeModule = API;
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["theme"] = true;

    try { init(); } catch (e) { /* index.html может стартовать позже */ }
})();
