/* =====================================================================
   SYNAPSE · тема оформления (тёмная / светлая)
   ---------------------------------------------------------------------
   Файл подключается ОДНИМ последним <script> и грузится раньше остальных
   модулей (см. APP_MODULES в index.html). Работает так:

     - Тёмная тема — это родные переменные :root из index.html.
       Здесь их НИЧЕГО не трогаем.
     - Светлая тема — наш <style id="theme-light-css"> с
       :root[data-theme="light"] { ... }, где переопределена КАЖДАЯ
       переменная, которую реально используют index.html и js/*.js.
     - Выбор хранится в state.modules.theme.mode и, как резерв,
       в localStorage('axiom_theme'): index.html живёт в Telegram,
       и localStorage там иногда чистится.

   Внешних ресурсов нет: ни шрифтов, ни картинок, ни http.
   ===================================================================== */
(function () {
    "use strict";

    /* ---- сколько тем существует ---- */
    var THEMES = ["dark", "light"];

    var KEY_LS = "axiom_theme";
    var KEY_MOD = "theme";
    var ATTR = "data-theme";
    var STYLE_ID = "theme-light-css";
    var META_DARK = "#0b0b0d";
    var META_LIGHT = "#f4f1ea";

    /* Текущая тема. Отдельно от state, чтобы apply() был синхронным
       и не зависел от того, успели ли загрузить state. */
    var CUR = "dark";
    // Реестр вставленных в DOM узлов: index.html и тесты держат
    // разметку в строках, поэтому ищем сначала здесь.
    var MOUNTED = {};

    /* ---------- 1. СОСТОЯНИЕ ---------- */

    function isTheme(v) {
        return typeof v === "string" && THEMES.indexOf(v) >= 0;
    }

    /* Как в остальных модулях: любой мусор → нормальное состояние. */
    function normalizeState(raw) {
        var out = { mode: "dark" };
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
            if (isTheme(raw.mode)) out.mode = raw.mode;
            else if (isTheme(raw.theme)) out.mode = raw.theme;
        }
        // если в state ничего нет — смотрим localStorage
        if (out.mode === "dark") {
            var ls = readStorage();
            if (isTheme(ls)) out.mode = ls;
        }
        return out;
    }

    function readStorage() {
        try {
            if (typeof localStorage === "undefined" || !localStorage) return null;
            var v = localStorage.getItem(KEY_LS);
            return isTheme(v) ? v : null;
        } catch (e) {
            return null;
        }
    }

    function writeStorage(mode) {
        try {
            if (typeof localStorage === "undefined" || !localStorage) return;
            localStorage.setItem(KEY_LS, mode);
        } catch (e) { /* приватный режим — переживём */ }
    }

    /* Положение темы в общем state приложения:
       state.modules.theme = { mode: "dark" | "light" }.
       Все обращения защищены: state может быть null, строкой, мусором. */
    function ensureStateSlot() {
        try {
            if (typeof state === "undefined" || !state || typeof state !== "object") return null;
            if (!state.modules || typeof state.modules !== "object" || Array.isArray(state.modules)) {
                state.modules = {};
            }
            var cur = state.modules[KEY_MOD];
            if (!cur || typeof cur !== "object" || Array.isArray(cur)) {
                state.modules[KEY_MOD] = { mode: CUR };
            }
            if (!isTheme(state.modules[KEY_MOD].mode)) state.modules[KEY_MOD].mode = CUR;
            return state.modules[KEY_MOD];
        } catch (e) {
            return null;
        }
    }

    function saveState() {
        var slot = ensureStateSlot();
        if (slot) slot.mode = CUR;
        try {
            // Сохраняем состояние приложения (index.html). Вызов именно
            // через window: имена в области видимости index.html иначе
            // не видны, а тест подставляет сюда свой счётчик.
            var host = typeof window !== "undefined" ? window : null;
            if (host && typeof host.saveState === "function") host.saveState();
        } catch (e) { /* index.html ещё не готов */ }
    }

    /* ---------- 2. РАЗМЕТКА СВЕТЛОЙ ТЕМЫ ---------- */

    /* Переопределяем ВСЕ переменные, которые реально используются в
       index.html и js/*.js (собрано grep по --name: и var(--name)):

         --bg            фон страницы
         --bg-panel      фон карточек
         --bg-panel-2    фон вложенных блоков
         --text          основной текст
         --ash           второстепенный текст
         --ash-dark      совсем тихий текст / границы-текст
         --ash-dim       (health2.js, с запасным значением)
         --amber         акцент
         --amber-dim     приглушённый акцент
         --amber-bright  светлый акцент
         --line          границы
         --line-bright   границы поярче
         --danger        ошибка / предупреждение

       Светлая тема: бумажный фон, тёмный текст, янтарь темнее —
       иначе на белом он почти не читается. */
    var LIGHT_CSS = [
        ':root[data-theme="light"]{',
        '  --bg:#f4f1ea;',
        '  --bg-panel:#fffdf8;',
        '  --bg-panel-2:#ece7dc;',
        '  --text:#24211b;',
        '  --ash:#665f52;',
        '  --ash-dark:#8d8578;',
        '  --ash-dim:#a89f90;',
        '  --amber:#9a6f1f;',
        '  --amber-dim:#c9a86a;',
        '  --amber-bright:#7a5514;',
        '  --line:#d8d1c3;',
        '  --line-bright:#b9ae9b;',
        '  --danger:#b2452a;',
        '  color-scheme: light;',
        '}',
        /* Мелкие правки, без которых светлая тема «сыпется»:
           жёстко заданные цвета поверхностей и тени. */
        ':root[data-theme="light"] body{background:var(--bg);color:var(--text);}',
        ':root[data-theme="light"] ::selection{background:rgba(154,111,31,0.22);}',
        ':root[data-theme="light"] .bmi-bar,',
        ':root[data-theme="light"] .lung-gauge,',
        ':root[data-theme="light"] .bp-chart-wrap{background:#e4ded1;}',
        ':root[data-theme="light"] .rec-bar{background:#e6dfd2;}',
        ':root[data-theme="light"] .course-img{filter:saturate(0.92);}',
        ':root[data-theme="light"] .ar-opt,',
        ':root[data-theme="light"] .ar-input,',
        ':root[data-theme="light"] .ar-select,',
        ':root[data-theme="light"] .ar-bubble{background:#f7f3ea;}',
        ':root[data-theme="light"] .ar-box{background:rgba(255,253,248,0.92);}',
        ':root[data-theme="light"] .ar-empty{background:rgba(255,253,248,0.7);}',
        ':root[data-theme="light"] .ar-bar{background:rgba(36,33,27,0.08);}',
        '@media (prefers-reduced-motion: no-preference){',
        '  :root[data-theme="light"] .theme-switch *{transition:none;}',
        '}',
    ].join("\n");

    function injectLightCss() {
        var doc = document;
        if (!doc || typeof doc.createElement !== "function") return null;
        var old = byId(STYLE_ID);
        if (old) return old;
        var style = doc.createElement("style");
        style.id = STYLE_ID;
        style.textContent = LIGHT_CSS;
        var head = doc.head || doc.getElementsByTagName("head")[0] || doc.documentElement;
        if (head && typeof head.appendChild === "function") head.appendChild(style);
        return style;
    }

    function removeLightCss() {
        var old = byId(STYLE_ID);
        if (old && old.parentNode && typeof old.parentNode.removeChild === "function") {
            old.parentNode.removeChild(old);
        }
    }

    function byId(id) {
        if (MOUNTED[id]) return MOUNTED[id];
        try {
            return document.getElementById ? document.getElementById(id) : null;
        } catch (e) {
            return null;
        }
    }

    function root() {
        try {
            return document.documentElement || null;
        } catch (e) {
            return null;
        }
    }

    function setMetaColor(color) {
        try {
            var meta = document.querySelector ? document.querySelector('meta[name="theme-color"]') : null;
            if (meta && meta.setAttribute) meta.setAttribute("content", color);
        } catch (e) { /* нет меты — не беда */ }
    }

    /* ---------- 3. ПРИМЕНЕНИЕ ---------- */

    /* apply(mode) — единственное место, где тема реально меняется на экране. */
    function apply(mode, opts) {
        var next = isTheme(mode) ? mode : "dark";
        var el = root();
        if (el && el.setAttribute) {
            if (next === "light") el.setAttribute(ATTR, "light");
            else if (el.removeAttribute) el.removeAttribute(ATTR);
            else el.setAttribute(ATTR, "dark");
        }
        if (next === "light") {
            injectLightCss();
            setMetaColor(META_LIGHT);
        } else {
            removeLightCss();
            setMetaColor(META_DARK);
        }
        var changed = next !== CUR;
        CUR = next;
        writeStorage(CUR);
        saveState();
        setSwitchUi(CUR);
        // Telegram Mini App умеет красить заголовок окна — иначе там
        // остаётся белая полоса поверх тёмного фона.
        try {
            var tg = window.Telegram && window.Telegram.WebApp;
            if (tg && typeof tg.setHeaderColor === "function") {
                tg.setHeaderColor(next === "light" ? META_LIGHT : META_DARK);
            }
        } catch (e) { /* старая версия Telegram*/ }
        if (changed && !(opts && opts.quiet)) {
            try {
                if (typeof showToast === "function") {
                    showToast(next === "light" ? "Светлая тема" : "Тёмная тема");
                }
            } catch (e) { /* тост не критичен */ }
        }
        return CUR;
    }

    function get() {
        return CUR;
    }

    function set(mode) {
        return apply(mode);
    }

    function toggle() {
        return apply(CUR === "light" ? "dark" : "light");
    }

    /* ---------- 4. ПЕРЕКЛЮЧАТЕЛЬ ---------- */

    var SWITCH_ID = "theme-switch";

    function sunSvg() {
        return '<svg class="theme-ico theme-ico-sun" viewBox="0 0 24 24" width="16" height="16" ' +
            'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">' +
            '<circle cx="12" cy="12" r="4.2"/>' +
            '<path d="M12 2.6v2.3M12 19.1v2.3M2.6 12h2.3M19.1 12h2.3M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/>' +
            '</svg>';
    }

    function moonSvg() {
        return '<svg class="theme-ico theme-ico-moon" viewBox="0 0 24 24" width="16" height="16" ' +
            'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">' +
            '<path d="M20.2 14.4A8.5 8.5 0 0 1 9.6 3.8 8.5 8.5 0 1 0 20.2 14.4Z"/>' +
            '</svg>';
    }

    /* render() возвращает готовую кнопку-переключатель. Внутри нет ни одного
       пользовательского значения — только два фиксированных варианта, поэтому
       innerHTML здесь безопасен. */
    function render(opts) {
        var light = CUR === "light";
        var label = light ? "СВЕТЛАЯ" : "ТЁМНАЯ";
        var cls = "theme-switch" + (light ? " is-light" : "");
        var extra = (opts && opts.className) ? " " + String(opts.className).replace(/[^A-Za-z0-9_\- ]/g, "") : "";
        return '<button type="button" id="' + SWITCH_ID + '" class="' + cls + extra + '" ' +
            'data-act="theme-toggle" role="switch" aria-checked="' + (light ? "true" : "false") + '" ' +
            'aria-label="Тема: ' + label + '" title="Сменить тему">' +
            '<span class="theme-switch-ico">' + (light ? sunSvg() : moonSvg()) + '</span>' +
            '<span class="theme-switch-txt">ТЕМА: <b>' + label + '</b></span>' +
            '<span class="theme-switch-rail"><span class="theme-switch-dot"></span></span>' +
            '</button>';
    }

    function setSwitchUi(mode) {
        var btn = byId(SWITCH_ID);
        if (!btn) return;
        var light = mode === "light";
        if (btn.setAttribute) {
            btn.setAttribute("aria-checked", light ? "true" : "false");
            btn.setAttribute("aria-label", "Тема: " + (light ? "СВЕТЛАЯ" : "ТЁМНАЯ"));
        }
        if (btn.classList && btn.classList.toggle) {
            try { btn.classList.toggle("is-light", light); } catch (e) { /* старый classList */ }
        }
        var txt = btn.querySelector ? btn.querySelector(".theme-switch-txt") : null;
        if (txt) txt.innerHTML = 'ТЕМА: <b>' + (light ? "СВЕТЛАЯ" : "ТЁМНАЯ") + '</b>';
        var ico = btn.querySelector ? btn.querySelector(".theme-switch-ico") : null;
        if (ico) ico.innerHTML = light ? sunSvg() : moonSvg();
    }

    /* ---------- 5. CSS ПЕРЕКЛЮЧАТЕЛЯ ---------- */

    var CSS = [
        '.theme-switch{',
        '  display:flex; align-items:center; gap:8px; width:100%;',
        '  padding:9px 12px; border-radius:10px; cursor:pointer;',
        '  background:var(--bg-panel-2); color:var(--text);',
        '  border:1px solid var(--line); font:inherit; font-size:11px;',
        '  letter-spacing:0.08em; text-align:left;',
        '  transition:background 0.22s ease, border-color 0.22s ease, color 0.22s ease;',
        '}',
        '.theme-switch:hover{border-color:var(--line-bright);}',
        '.theme-switch:active{transform:translateY(1px);}',
        '.theme-switch-ico{display:inline-flex; flex:0 0 auto; color:var(--amber);',
        '  transition:color 0.22s ease, transform 0.35s ease;}',
        '.theme-switch.is-light .theme-switch-ico{color:var(--amber-bright); transform:rotate(180deg);}',
        '.theme-switch-txt{flex:1 1 auto; color:var(--ash); font-size:10px; letter-spacing:0.1em;}',
        '.theme-switch-txt b{color:var(--text); font-weight:600;}',
        '.theme-switch-rail{flex:0 0 auto; position:relative; width:34px; height:18px; border-radius:9px;',
        '  background:var(--ash-dark); border:1px solid var(--line-bright);',
        '  transition:background 0.25s ease, border-color 0.25s ease;}',
        '.theme-switch-dot{position:absolute; top:1px; left:1px; width:14px; height:14px; border-radius:50%;',
        '  background:var(--amber); transition:transform 0.28s cubic-bezier(.4,.1,.2,1), background 0.25s ease;}',
        '.theme-switch.is-light .theme-switch-rail{background:var(--amber-dim); border-color:var(--amber);}',
        '.theme-switch.is-light .theme-switch-dot{transform:translateX(16px); background:var(--bg-panel);}',
        '@media (prefers-reduced-motion: reduce){',
        '  .theme-switch,.theme-switch *{transition:none !important;}',
        '}',
    ].join("\n");

    function injectSwitchCss() {
        var doc = document;
        if (!doc || typeof doc.createElement !== "function") return;
        if (byId("theme-switch-css")) return;
        var style = doc.createElement("style");
        style.id = "theme-switch-css";
        style.textContent = CSS;
        var head = doc.head || doc.getElementsByTagName("head")[0] || doc.documentElement;
        if (head && typeof head.appendChild === "function") head.appendChild(style);
    }

    /* ---------- 6. ПОДКЛЮЧЕНИЕ К ЭКРАНУ ---------- */

    function onClick(ev) {
        var t = ev && ev.target;
        // Ищем кнопку вверх по дереву: клик мог попасть в иконку.
        while (t && t !== document) {
            var act = t.getAttribute ? t.getAttribute("data-act") : null;
            if (act === "theme-toggle") {
                if (ev.preventDefault) ev.preventDefault();
                toggle();
                return;
            }
            t = t.parentNode;
        }
    }

    var hooked = false;
    function hook() {
        if (hooked) return;
        hooked = true;
        try {
            if (document && document.addEventListener) {
                document.addEventListener("click", onClick, false);
            }
        } catch (e) { /* очень старый движок */ }
    }

    /* mount(container) — вставка переключателя в узел (id или элемент).
       Так Lead вставляет его в настройки одной строкой. */
    function mount(target) {
        injectSwitchCss();
        hook();
        var el = null;
        try {
            if (typeof target === "string") el = byId(target);
            else el = target || null;
        } catch (e) {
            el = null;
        }
        if (!el) return null;
        if (el.setAttribute && !el.hasAttribute) el.setAttribute("data-theme-host", "1");
        var hostHtml = "";
        try { hostHtml = String(el.innerHTML || ""); } catch (e2) { hostHtml = ""; }
        if (byId(SWITCH_ID) || hostHtml.indexOf(SWITCH_ID) >= 0) {
            // уже стоит — только синхронизируем вид
            setSwitchUi(CUR);
            return byId(SWITCH_ID);
        }
        var html = render();
        if (typeof el.insertAdjacentHTML === "function") el.insertAdjacentHTML("beforeend", html);
        else if (el.appendChild) {
            var wrap = document.createElement("div");
            wrap.innerHTML = html;
            el.appendChild(wrap);
        }
        setSwitchUi(CUR);
        // Настоящего DOM-узла может не быть (index.html держит разметку
        // строкой) — тогда собираем описатель самого переключателя, чтобы
        // вызов всегда возвращал что-то с id.
        var node = byId(SWITCH_ID);
        if (node) return node;
        node = { id: SWITCH_ID, html: html, host: el, getAttribute: function () { return CUR; } };
        MOUNTED[SWITCH_ID] = node;
        return node;
    }

    /* ---------- 7. СТАРТ ---------- */

    function init() {
        injectSwitchCss();
        hook();
        var saved = null;
        try {
            if (typeof state !== "undefined" && state && state.modules && state.modules[KEY_MOD]) {
                saved = normalizeState(state.modules[KEY_MOD]).mode;
            }
        } catch (e) { saved = null; }
        if (!isTheme(saved)) saved = readStorage();
        apply(isTheme(saved) ? saved : "dark", { quiet: true });
    }

    var API = {
        apply: apply,
        set: set,
        get: get,
        toggle: toggle,
        mount: mount,
        THEMES: THEMES,
        normalizeState: normalizeState,
        render: render,
        init: init,
        _css: function () { return LIGHT_CSS + "\n" + CSS; },
        _vars: function () {
            var out = [];
            var re = /--([a-z0-9-]+)\s*:/g;
            var m;
            while ((m = re.exec(LIGHT_CSS))) { if (out.indexOf(m[1]) < 0) out.push(m[1]); }
            return out;
        },
    };

    window.ThemeModule = API;
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["theme"] = true;

    /* Поднимаемся сразу: тема должна встать до первой отрисовки. */
    try { init(); } catch (e) { /* index.html может стартовать позже */ }
})();
