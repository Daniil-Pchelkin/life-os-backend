/* ==========================================================================
   social_composer.js — редактор поста для ленты сообщества «Лента» (v2)
   --------------------------------------------------------------------------
   Публичный API:  window.SynapsePostComposer = { open, close, isOpen }
   open(opts) — opts = { onSubmit(payload) -> Promise|boolean, onClose() }.

   Возможности v2:
     • contenteditable-редактор с богатым текстом (жирный/курсив/подчёркнутый/
       зачёркнутый/8 цветов/4 шрифта/3 размера) — разметка применяется ТОЛЬКО
       к выделенному фрагменту;
     • плавающая панель форматирования у выделения (mousedown/touchstart
       preventDefault, чтобы выделение не терялось);
     • панель вложений у редактора: «Ссылка», «Фото», «GIF», «Видео» —
       файлы уходят на POST /social/assets/upload и вставляются в текст;
     • ссылки: всплывающая форма, валидация только http/https;
     • вставка из буфера: только plain text; картинки из буфера загружаются;
     • сериализация в content = {v:1, blocks:[...]} + legacy-поля
       title/body(plain ≤4000)/tags/style;
     • теги, живой предпросмотр, фокус-трап, Esc/backdrop, скролл-лок.
   Без innerHTML для пользовательского текста: только textContent/узлы DOM.
   ========================================================================== */
(function () {
    "use strict";

    var existing = window.SynapsePostComposer;
    if (existing && existing.__ready) return;

    /* ------------------------------- константы ------------------------------- */

    var MAX_TITLE = 120;
    var MAX_BODY = 4000;              /* legacy-поле body */
    var MAX_TAGS = 8;
    var MAX_TAG_LEN = 24;
    var MAX_TEXT_TOTAL = 12000;       /* суммарный текст content-блоков */
    var MAX_BLOCKS = 80;              /* максимум блоков content */
    var MAX_LINK_LEN = 2048;
    var MAX_IMAGE_BYTES = 3 * 1024 * 1024;
    var IMAGE_COMPRESS_OVER = Math.floor(2.5 * 1024 * 1024);
    var MAX_VIDEO_BYTES = 12 * 1024 * 1024;

    var DEFAULT_STYLE = { font: "sans", color: "#dbd7dd", size: "m", align: "left", bold: false, italic: false };
    var FONTS = [
        { value: "sans", label: "Golos Text" },
        { value: "serif", label: "Literata" },
        { value: "mono", label: "JetBrains Mono" },
        { value: "display", label: "Literata Display" }
    ];
    var SIZES = [
        { value: "s", label: "S", title: "Мелкий" },
        { value: "m", label: "M", title: "Средний" },
        { value: "l", label: "L", title: "Крупный" }
    ];
    var COLORS = [
        { value: "#dbd7dd", name: "Терракота" },
        { value: "#1e1b16", name: "Чернила" },
        { value: "#8a5a12", name: "Охра" },
        { value: "#6b2e3f", name: "Бордо" },
        { value: "#4b3f72", name: "Индиго" },
        { value: "#2f5d63", name: "Пруссия" },
        { value: "#3f6038", name: "Мох" },
        { value: "#5a5246", name: "Графит" }
    ];
    var IMAGE_MIME_BY_EXT = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
    var IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";
    var GIF_ACCEPT = "image/gif,.gif";
    var VIDEO_MIME_BY_EXT = { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/x-m4v" };
    var ALLOWED_VIDEO_MIMES = { "video/mp4": 1, "video/webm": 1, "video/quicktime": 1, "video/x-m4v": 1, "video/m4v": 1 };
    var VIDEO_ACCEPT = "video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v";
    var ASSET_RE = /^\/social\/assets\/[A-Za-z0-9_-]+$/;
    var HEX_RE = /^#[0-9a-f]{6}$/;

    /* ------------------------------- иконки ---------------------------------- */

    var SVG_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
    var ICONS = {
        plus: '<path d="M12 5v14M5 12h14"/>',
        close: '<path d="M6 6l12 12M18 6L6 18"/>',
        check: '<path d="M4 12.5l5 5L20 6.5"/>',
        bold: '<path d="M7 5h5.5a3.5 3.5 0 0 1 0 7H7zM7 12h6.5a3.5 3.5 0 0 1 0 7H7z"/>',
        italic: '<path d="M19 4h-8M13 20H5M15 4L9 20"/>',
        underline: '<path d="M6 4v7a6 6 0 0 0 12 0V4M4 21h16"/>',
        strike: '<path d="M4 12h16M16.5 6.5C16 5 14.3 4 12 4c-2.6 0-4.5 1.2-4.5 3 0 1 .5 1.8 1.3 2.4M7.5 17.5C8 19 9.7 20 12 20c2.6 0 4.5-1.2 4.5-3 0-1-.5-1.8-1.2-2.4"/>',
        link: '<path d="M10 13a5 5 0 0 0 7.1 0l2-2A5 5 0 0 0 12 4l-1.1 1.1M14 11a5 5 0 0 0-7.1 0l-2 2A5 5 0 0 0 12 20l1.1-1.1"/>',
        image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5L5 20"/>',
        gif: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10.5 9.5H7.8a1.3 1.3 0 0 0-1.3 1.3v2.4a1.3 1.3 0 0 0 1.3 1.3h2.2v-2.3H8.6M13 9.5v5M17.8 9.5h-2.3v5M15.5 12h2.3"/>',
        video: '<rect x="3" y="5" width="13" height="14" rx="2.5"/><path d="M16 10l5-3v10l-5-3z"/>',
        eraser: '<path d="M4 16l8.5-8.5a1.5 1.5 0 0 1 2.1 0l3.9 3.9a1.5 1.5 0 0 1 0 2.1L12 20H7zM9 20h11"/>'
    };

    /* ------------------------------- утилиты --------------------------------- */

    function cloneStyle(st) {
        return { font: st.font, color: st.color, size: st.size, align: st.align, bold: !!st.bold, italic: !!st.italic };
    }
    function make(tag, className, text) {
        var el = document.createElement(tag);
        if (className) el.className = className;
        if (text !== undefined && text !== null) el.textContent = String(text);
        return el;
    }
    function clearNode(node) {
        if (!node) return;
        while (node.firstChild) node.removeChild(node.firstChild);
    }
    function icon(name, size, extraClass) {
        var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("class", "spc-ico" + (extraClass ? " " + extraClass : ""));
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "1.9");
        svg.setAttribute("stroke-linecap", "round");
        svg.setAttribute("stroke-linejoin", "round");
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("focusable", "false");
        svg.style.width = (size || 16) + "px";
        svg.style.height = (size || 16) + "px";
        svg.innerHTML = ICONS[name] || ""; /* только статические константы */
        return svg;
    }
    function button(className, label, iconName, iconSize) {
        var b = make("button", className);
        b.type = "button";
        if (iconName) b.appendChild(icon(iconName, iconSize || 16));
        if (label) b.appendChild(make("span", "spc-btn-label", label));
        return b;
    }
    function valueIn(list, value) {
        for (var i = 0; i < list.length; i++) if (list[i].value === value) return true;
        return false;
    }
    function focusEl(node, preventScroll) {
        if (!node || typeof node.focus !== "function") return;
        try { node.focus({ preventScroll: !!preventScroll }); } catch (e) { try { node.focus(); } catch (e2) { /* тихо */ } }
    }
    function formatSize(bytes) {
        var n = Number(bytes) || 0;
        if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1).replace(".", ",") + " МБ";
        if (n >= 1024) return Math.round(n / 1024) + " КБ";
        return n + " Б";
    }
    function fileExt(name) {
        var m = /\.([A-Za-z0-9]+)$/.exec(String(name || ""));
        return m ? m[1].toLowerCase() : "";
    }
    function resolveVideoMime(type, ext) {
        var t = String(type || "").toLowerCase();
        if (ALLOWED_VIDEO_MIMES[t]) return t === "video/m4v" ? "video/x-m4v" : t;
        return VIDEO_MIME_BY_EXT[ext] || "";
    }
    function isAssetUrl(url) { return typeof url === "string" && ASSET_RE.test(url); }
    function assetSrc(url) { return (window.API_BASE_URL || "") + url; }
    function plural(n, one, few, many) {
        var m10 = n % 10, m100 = n % 100;
        if (m10 === 1 && m100 !== 11) return one;
        if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
        return many;
    }
    function errorText(err) {
        if (err && typeof err === "object") {
            if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
            if (typeof err.error === "string" && err.error.trim()) return err.error.trim();
            if (typeof err.detail === "string" && err.detail.trim()) return err.detail.trim();
            if (typeof err.msg === "string" && err.msg.trim()) return err.msg.trim();
        }
        if (typeof err === "string" && err.trim()) return err.trim();
        return "Не удалось выполнить действие. Попробуйте ещё раз.";
    }

    /* --------------------------- API-хелпер (apiFetch) ------------------------ */

    function describeResponseError(res) {
        var data = res && res.data;
        var msg = "";
        if (data && typeof data === "object") {
            if (typeof data.message === "string") msg = data.message;
            else if (typeof data.detail === "string") msg = data.detail;
            else if (typeof data.error === "string") msg = data.error;
        }
        if (msg) return msg;
        var status = res && res.status;
        if (status === 401) return "Сессия истекла — перезапустите приложение.";
        if (status === 403) return "Недостаточно прав для этого действия.";
        if (status === 404) return "Сервис недоступен. Попробуйте позже.";
        if (status === 413) return "Файл слишком большой.";
        if (status === 415) return "Неподдерживаемый формат файла.";
        if (status === 422) return "Сервер отклонил данные. Проверьте файл и попробуйте ещё раз.";
        if (status === 429) return "Слишком часто. Попробуйте чуть позже.";
        if (status === 503 || status === 502 || status === 500) return "Сервис временно недоступен. Попробуйте ещё раз.";
        if (res && res.reason === "timeout") return "Сервер не ответил вовремя. Попробуйте ещё раз.";
        if (res && res.reason === "network") return "Нет соединения с сервером. Проверьте интернет и повторите.";
        return "Не удалось выполнить запрос. Попробуйте ещё раз.";
    }

    function requestJson(path, options) {
        if (typeof window.apiFetch !== "function") {
            return Promise.reject(new Error("Сервер недоступен. Попробуйте ещё раз."));
        }
        var res;
        try {
            res = window.apiFetch(path, options || {});
        } catch (e) {
            return Promise.reject(new Error(errorText(e)));
        }
        return Promise.resolve(res).then(function (r) {
            if (!r || typeof r !== "object") throw new Error("Сервер вернул пустой ответ. Попробуйте ещё раз.");
            if (r.ok === false) throw new Error(describeResponseError(r));
            if (r.ok === true) {
                if (r.data !== undefined && r.data !== null && typeof r.data === "object") return r.data;
                return r;
            }
            /* Плоский ответ без обёртки {ok,...}. */
            if (typeof r.detail === "string" || typeof r.error === "string") throw new Error(errorText(r));
            return r;
        });
    }

    /* -------------------------- состояние и ссылки на DOM -------------------- */

    var state = {
        open: false,
        busy: false,
        opts: null,
        session: 0,
        tags: [],
        style: cloneStyle(DEFAULT_STYLE),
        errors: { title: "", body: "", tags: "", form: "" },
        prevFocus: null,
        scrollPrev: null,
        waitDom: false,
        savedRange: null,
        caretOffset: null,
        uploads: 0,
        uploadNote: "",
        attachError: "",
        toolbar: { visible: false, lastRange: null },
        link: { open: false, offsets: null, range: null, rect: null },
        touchBtn: null,
        lastTouchAt: 0
    };
    var els = null;

    /* ==========================================================================
       МОДЕЛЬ КОНТЕНТА

       Токены (плоский канонический список):
         { kind:"text",  text, marks }
         { kind:"link",  text, marks, url }   url — только http/https
         { kind:"image", url }                url — только /social/assets/<token>
         { kind:"video", url }
       marks = { bold, italic, underline, strike, color:"#rrggbb"|"", font:"", size:"" }
       ========================================================================== */

    function emptyMarks() {
        return { bold: false, italic: false, underline: false, strike: false, color: "", font: "", size: "" };
    }
    function cloneMarks(m) {
        var s = m || emptyMarks();
        return {
            bold: !!s.bold, italic: !!s.italic, underline: !!s.underline, strike: !!s.strike,
            color: s.color && HEX_RE.test(s.color) ? s.color : "",
            font: s.font && valueIn(FONTS, s.font) ? s.font : "",
            size: s.size && valueIn(SIZES, s.size) ? s.size : ""
        };
    }
    function sameMarks(a, b) {
        return !!a.bold === !!b.bold && !!a.italic === !!b.italic && !!a.underline === !!b.underline &&
            !!a.strike === !!b.strike && (a.color || "") === (b.color || "") &&
            (a.font || "") === (b.font || "") && (a.size || "") === (b.size || "");
    }
    function hasAnyMark(m) {
        return !!(m.bold || m.italic || m.underline || m.strike || m.color || m.font || m.size);
    }
    function withMark(m, key, value) {
        var c = cloneMarks(m);
        if (value === true) { c[key] = true; return c; }
        if (key === "color") { c.color = (typeof value === "string" && HEX_RE.test(value.toLowerCase())) ? value.toLowerCase() : ""; return c; }
        if (key === "font") { c.font = valueIn(FONTS, value) ? value : ""; return c; }
        if (key === "size") { c.size = valueIn(SIZES, value) ? value : ""; return c; }
        return c;
    }

    function hexFromCssColor(value) {
        if (typeof value !== "string") return "";
        var v = value.trim().toLowerCase();
        if (!v) return "";
        if (/^#[0-9a-f]{6}$/.test(v)) return v;
        if (/^#[0-9a-f]{3}$/.test(v)) return "#" + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
        var m = /^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)/.exec(v);
        if (m) {
            function hx(x) { var n = Math.max(0, Math.min(255, Math.round(Number(x)))); var s = n.toString(16); return s.length < 2 ? "0" + s : s; }
            return "#" + hx(m[1]) + hx(m[2]) + hx(m[3]);
        }
        return "";
    }

    /* --------- цвет при показе в «Чёрной ночи» ---------
       В постах хранится бумажная палитра (тёмные чернила, терракота, охра…).
       На графите такие цвета не читаются, поэтому для показа поднимаем их
       светлоту в HSL до контраста ≥ 4.5 к карточке #111215, сохраняя оттенок.
       Сохраняемое значение не меняется: в токенах/разметке остаётся оригинал
       (см. data-spc-ink и marksWithElement), так что paper-тема и бэкенд
       получают те же цвета, что и раньше. */
    var SPC_NIGHT_FALLBACK = "#dbd7dd";
    function spcNightTheme() {
        try { return document.documentElement.getAttribute("data-theme") === "black"; } catch (e) { return false; }
    }
    function spcChannel(c) {
        c = c / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }
    function spcLum(r, g, b) {
        return 0.2126 * spcChannel(r) + 0.7152 * spcChannel(g) + 0.0722 * spcChannel(b);
    }
    var SPC_NIGHT_LUM = spcLum(17, 18, 21); /* #111215 — карточка ночи */
    function spcHex2(n) {
        var v = Math.max(0, Math.min(255, Math.round(n)));
        return (v < 16 ? "0" : "") + v.toString(16);
    }
    function spcRgbToHsl(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        var max = Math.max(r, g, b), min = Math.min(r, g, b);
        var h = 0, s = 0, l = (max + min) / 2;
        if (max !== min) {
            var d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
            else if (max === g) h = (b - r) / d + 2;
            else h = (r - g) / d + 4;
            h /= 6;
        }
        return [h, s, l];
    }
    function spcHslToRgb(h, s, l) {
        if (s === 0) { var v = Math.round(l * 255); return [v, v, v]; }
        function hue(p, q, t) {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1 / 6) return p + (q - p) * 6 * t;
            if (t < 1 / 2) return q;
            if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
            return p;
        }
        var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        var p = 2 * l - q;
        return [
            Math.round(hue(p, q, h + 1 / 3) * 255),
            Math.round(hue(p, q, h) * 255),
            Math.round(hue(p, q, h - 1 / 3) * 255)
        ];
    }
    function spcNightInk(hex) {
        var r = parseInt(hex.substr(1, 2), 16);
        var g = parseInt(hex.substr(3, 2), 16);
        var b = parseInt(hex.substr(5, 2), 16);
        function contrast(rr, gg, bb) {
            return (spcLum(rr, gg, bb) + 0.05) / (SPC_NIGHT_LUM + 0.05);
        }
        if (contrast(r, g, b) >= 4.5) return hex.toLowerCase();
        var hsl = spcRgbToHsl(r, g, b);
        var l = hsl[2];
        var out = [r, g, b];
        for (var i = 0; i < 40 && l < 0.96; i++) {
            l = Math.min(0.96, l + 0.03);
            out = spcHslToRgb(hsl[0], hsl[1], l);
            if (contrast(out[0], out[1], out[2]) >= 4.5) break;
        }
        return "#" + spcHex2(out[0]) + spcHex2(out[1]) + spcHex2(out[2]);
    }
    /* hex (бумажный оригинал) → цвет для показа в текущей теме */
    function displayInk(hex) {
        var v = String(hex == null ? "" : hex).trim().toLowerCase();
        if (!/^#[0-9a-f]{6}$/.test(v)) return spcNightTheme() ? SPC_NIGHT_FALLBACK : "#dbd7dd";
        if (!spcNightTheme()) return v;
        return spcNightInk(v);
    }

    function safeLinkUrl(raw) {
        if (typeof raw !== "string") return "";
        var url = raw.trim();
        if (!url || url.length > MAX_LINK_LEN) return "";
        if (/[\u0000-\u0020\u007f]/.test(url)) return "";
        if (!/^https?:\/\//i.test(url)) return "";
        try {
            var u = new URL(url);
            if (u.protocol !== "http:" && u.protocol !== "https:") return "";
            if (!u.hostname) return "";
            return u.href;
        } catch (e) { return ""; }
    }

    /* Чтение элементов форматирования с узла (для «чужих» узлов браузера тоже). */
    function marksWithElement(marks, el) {
        var tag = el.tagName ? el.tagName.toLowerCase() : "";
        var m = marks;
        if (tag === "b" || tag === "strong") m = withMark(m, "bold", true);
        else if (tag === "i" || tag === "em") m = withMark(m, "italic", true);
        else if (tag === "u" || tag === "ins") m = withMark(m, "underline", true);
        else if (tag === "s" || tag === "strike" || tag === "del") m = withMark(m, "strike", true);
        var cl = el.classList;
        if (cl) {
            if (cl.contains("spc-b")) m = withMark(m, "bold", true);
            if (cl.contains("spc-i")) m = withMark(m, "italic", true);
            if (cl.contains("spc-u")) m = withMark(m, "underline", true);
            if (cl.contains("spc-s")) m = withMark(m, "strike", true);
            if (cl.contains("spc-font-sans")) m = withMark(m, "font", "sans");
            else if (cl.contains("spc-font-serif")) m = withMark(m, "font", "serif");
            else if (cl.contains("spc-font-mono")) m = withMark(m, "font", "mono");
            else if (cl.contains("spc-font-display")) m = withMark(m, "font", "display");
            if (cl.contains("spc-size-s")) m = withMark(m, "size", "s");
            else if (cl.contains("spc-size-m")) m = withMark(m, "size", "m");
            else if (cl.contains("spc-size-l")) m = withMark(m, "size", "l");
        }
        if (el.style) {
            /* В «Чёрной ночи» inline-цвет показан осветлённым; оригинал
               хранится в data-spc-ink — при чтении из редактора берём его. */
            var storedInk = (el.getAttribute && el.getAttribute("data-spc-ink")) || "";
            var color = hexFromCssColor(storedInk || el.style.color);
            if (color) m = withMark(m, "color", color);
            if (el.style.fontFamily) {
                var ff = el.style.fontFamily.toLowerCase();
                if (ff.indexOf("georgia") !== -1 || ff.indexOf("serif") !== -1 && ff.indexOf("sans") === -1) m = withMark(m, "font", "serif");
                else if (ff.indexOf("mono") !== -1 || ff.indexOf("consolas") !== -1) m = withMark(m, "font", "mono");
                else if (ff.indexOf("rajdhani") !== -1 || ff.indexOf("display") !== -1) m = withMark(m, "font", "display");
                else if (ff.indexOf("inter") !== -1 || ff.indexOf("sans") !== -1) m = withMark(m, "font", "sans");
            }
            if (el.style.fontWeight) {
                var fw = String(el.style.fontWeight).toLowerCase();
                if (fw === "bold" || fw === "bolder" || Number(fw) >= 600) m = withMark(m, "bold", true);
            }
            if (el.style.fontStyle === "italic" || el.style.fontStyle === "oblique") m = withMark(m, "italic", true);
            var td = String(el.style.textDecorationLine || el.style.textDecoration || "").toLowerCase();
            if (td.indexOf("underline") !== -1) m = withMark(m, "underline", true);
            if (td.indexOf("line-through") !== -1) m = withMark(m, "strike", true);
        }
        if (tag === "font") {
            var fc = hexFromCssColor(el.getAttribute("color") || "");
            if (fc) m = withMark(m, "color", fc);
            var face = String(el.getAttribute("face") || "").toLowerCase();
            if (face.indexOf("georgia") !== -1 || face.indexOf("times") !== -1) m = withMark(m, "font", "serif");
            else if (face.indexOf("mono") !== -1 || face.indexOf("consolas") !== -1 || face.indexOf("courier") !== -1) m = withMark(m, "font", "mono");
            else if (face.indexOf("rajdhani") !== -1) m = withMark(m, "font", "display");
        }
        return m;
    }

    function canonicalize() {
        var tokens = [];
        var root = els && els.editor;
        if (!root) return tokens;

        function pushText(text, marks, linkUrl) {
            if (!text) return;
            var t = String(text).replace(/\u00a0/g, " ").replace(/\r\n?/g, "\n");
            if (!t) return;
            if (linkUrl) tokens.push({ kind: "link", text: t, marks: cloneMarks(marks), url: linkUrl });
            else tokens.push({ kind: "text", text: t, marks: cloneMarks(marks) });
        }
        function ensureLineBreak() {
            if (!tokens.length) return;
            var last = tokens[tokens.length - 1];
            if ((last.kind === "text" || last.kind === "link") && /\n$/.test(last.text)) return;
            tokens.push({ kind: "text", text: "\n", marks: emptyMarks() });
        }
        function walk(node, marks, linkUrl) {
            var kids = node.childNodes;
            for (var i = 0; i < kids.length; i++) {
                var n = kids[i];
                if (n.nodeType === 3) { pushText(n.nodeValue || "", marks, linkUrl); continue; }
                if (n.nodeType !== 1) continue;
                var tag = n.tagName.toLowerCase();
                if (tag === "br") { pushText("\n", marks, linkUrl); continue; }
                if (tag === "img") {
                    if (!n.classList.contains("spc-img")) continue;
                    var isrc = n.getAttribute("data-asset-url") || n.getAttribute("src") || "";
                    if (!isAssetUrl(isrc)) continue;
                    tokens.push({ kind: "image", url: isrc });
                    continue;
                }
                if (tag === "video") {
                    if (!n.classList.contains("spc-video")) continue;
                    var vsrc = n.getAttribute("data-asset-url") || n.getAttribute("src") || "";
                    if (!isAssetUrl(vsrc)) continue;
                    tokens.push({ kind: "video", url: vsrc });
                    continue;
                }
                if (n.getAttribute && n.getAttribute("contenteditable") === "false" && !n.classList.contains("spc-tx")) continue;
                if (tag === "script" || tag === "style" || tag === "template") continue;
                var cm = marksWithElement(marks, n);
                var cl = linkUrl;
                if (tag === "a") {
                    var href = safeLinkUrl(n.getAttribute("href") || "");
                    if (href) cl = href;
                }
                var isBlock = /^(div|p|li|ul|ol|h[1-6]|blockquote|pre|section|article|header|footer|table|tr|td|th)$/.test(tag);
                if (isBlock) ensureLineBreak();
                walk(n, cm, cl);
            }
        }
        if (root.tagName === "DIV") ensureLineBreak();
        walk(root, emptyMarks(), null);
        return tokens;
    }

    function textLengthOfTokens(tokens) {
        var total = 0;
        for (var i = 0; i < tokens.length; i++) {
            var t = tokens[i];
            if (t.kind === "text" || t.kind === "link") total += t.text.length;
        }
        return total;
    }
    function mediaCountOfTokens(tokens) {
        var n = 0;
        for (var i = 0; i < tokens.length; i++) if (tokens[i].kind === "image" || tokens[i].kind === "video") n += 1;
        return n;
    }
    function tokensCount(tokens) { return tokens.length; }

    /* --------- отрисовка токенов (редактор и предпросмотр используют одни классы) --------- */

    function buildTextNode(token) {
        var m = token.marks || emptyMarks();
        var span = null;
        if (hasAnyMark(m)) {
            span = document.createElement("span");
            var cls = ["spc-tx"];
            if (m.bold) cls.push("spc-b");
            if (m.italic) cls.push("spc-i");
            if (m.underline) cls.push("spc-u");
            if (m.strike) cls.push("spc-s");
            if (m.font) cls.push("spc-font-" + m.font);
            if (m.size) cls.push("spc-size-" + m.size);
            span.className = cls.join(" ");
            if (m.color && HEX_RE.test(m.color)) {
                span.style.color = displayInk(m.color);
                span.setAttribute("data-spc-ink", m.color);
            }
        }
        var textNode = document.createTextNode(token.text);
        if (span) { span.appendChild(textNode); return span; }
        return textNode;
    }

    function buildMediaNode(token, mode) {
        var url = token.url;
        if (token.kind === "image") {
            var img = document.createElement("img");
            img.className = "spc-img";
            img.setAttribute("data-asset-url", url);
            img.src = assetSrc(url);
            img.alt = "";
            img.draggable = false;
            img.setAttribute("draggable", "false");
            if (mode === "editor") img.setAttribute("contenteditable", "false");
            return img;
        }
        var video = document.createElement("video");
        video.className = "spc-video";
        video.setAttribute("data-asset-url", url);
        video.src = assetSrc(url);
        video.controls = true;
        video.setAttribute("controls", "");
        video.setAttribute("playsinline", "");
        video.setAttribute("preload", "metadata");
        if (mode === "editor") video.setAttribute("contenteditable", "false");
        return video;
    }

    function renderTokens(container, tokens, mode) {
        clearNode(container);
        var frag = document.createDocumentFragment();
        for (var i = 0; i < tokens.length; i++) {
            var t = tokens[i];
            if (t.kind === "text") {
                frag.appendChild(buildTextNode(t));
            } else if (t.kind === "link") {
                var a = document.createElement("a");
                a.className = "spc-link";
                a.setAttribute("href", t.url);
                a.setAttribute("target", "_blank");
                a.setAttribute("rel", "noopener noreferrer nofollow");
                if (hasAnyMark(t.marks)) {
                    var span = buildTextNode(t);
                    /* buildTextNode вернёт span.spc-tx — вставляем как есть */
                    a.appendChild(span);
                } else {
                    a.appendChild(document.createTextNode(t.text));
                }
                frag.appendChild(a);
            } else if (t.kind === "image" || t.kind === "video") {
                frag.appendChild(buildMediaNode(t, mode));
            }
        }
        container.appendChild(frag);
    }

    /* ----------------------------- сериализация ----------------------------- */

    function serializeMarks(m) {
        var out = { bold: !!m.bold, italic: !!m.italic, underline: !!m.underline, strike: !!m.strike };
        if (m.color && HEX_RE.test(m.color)) out.color = m.color;
        if (m.font && valueIn(FONTS, m.font)) out.font = m.font;
        if (m.size && valueIn(SIZES, m.size)) out.size = m.size;
        return out;
    }

    function splitLongText(text) {
        /* Режет слишком длинный текст на блоки ≤ MAX_BODY, предпочитая переносы строк. */
        var chunks = [];
        var rest = text;
        while (rest.length > MAX_BODY) {
            var cut = rest.lastIndexOf("\n", MAX_BODY);
            if (cut < Math.floor(MAX_BODY * 0.5)) cut = MAX_BODY;
            var piece = rest.slice(0, cut);
            rest = rest.slice(cut + (rest.charAt(cut) === "\n" ? 1 : 0));
            if (!piece.trim()) continue;
            chunks.push(piece);
        }
        if (rest.length) chunks.push(rest);
        return chunks;
    }

    /* tokens -> {v:1, blocks:[...]}
       ВАЖНО: бекенд отбрасывает text-блоки, состоящие только из пробелов/переносов.
       Поэтому «пробельные» текстовые токены (пробел между различно оформленными
       словами, перевод строки и т.п.) приклеиваем к предыдущему текстовому блоку,
       чтобы сохранённый текст не склеивал слова. К ссылке пробел не приклеиваем —
       откладываем его как префикс следующего текстового блока. */
    function buildContentFromTokens(tokens) {
        var blocks = [];
        var pending = null; /* {type:"text"|"link", text, marks?, url?} */
        var leadWs = "";
        function flush() {
            if (!pending) return;
            var p = pending;
            pending = null;
            if (!p.text.trim()) return;
            if (p.type === "text") {
                var parts = splitLongText(p.text);
                for (var i = 0; i < parts.length; i++) {
                    if (!parts[i].trim()) continue;
                    blocks.push({ type: "text", text: parts[i], marks: serializeMarks(p.marks) });
                }
            } else {
                blocks.push({ type: "link", text: p.text, url: p.url });
            }
        }
        for (var i = 0; i < tokens.length; i++) {
            var t = tokens[i];
            if (t.kind === "text") {
                if (!t.text) continue;
                if (!t.text.trim()) {
                    if (pending && pending.type === "text") pending.text += t.text;
                    else leadWs += t.text;
                    continue;
                }
                if (pending && pending.type === "text" && sameMarks(pending.marks, t.marks)) {
                    pending.text += t.text;
                } else {
                    flush();
                    pending = { type: "text", text: leadWs + t.text, marks: cloneMarks(t.marks) };
                    leadWs = "";
                }
            } else if (t.kind === "link") {
                if (pending && pending.type === "link" && pending.url === t.url) {
                    pending.text += leadWs + t.text;
                    leadWs = "";
                } else {
                    flush();
                    pending = { type: "link", text: leadWs + t.text, url: t.url };
                    leadWs = "";
                }
            } else if (t.kind === "image") {
                flush();
                leadWs = "";
                blocks.push({ type: "image", url: t.url, alt: "" });
            } else if (t.kind === "video") {
                flush();
                leadWs = "";
                blocks.push({ type: "video", url: t.url });
            }
        }
        flush();
        return { v: 1, blocks: blocks };
    }

    function plainTextFromTokens(tokens) {
        var out = "";
        for (var i = 0; i < tokens.length; i++) {
            var t = tokens[i];
            if (t.kind === "text" || t.kind === "link") out += t.text;
        }
        return out;
    }

    /* ==========================================================================
       ВЫДЕЛЕНИЕ / ПОЗИЦИОНИРОВАНИЕ ПАНЕЛЕЙ
       ========================================================================== */

    function rangeInsideEditor(range) {
        if (!range || !els || !els.editor) return false;
        var root = els.editor;
        var sc = range.startContainer, ec = range.endContainer;
        if (!sc || !ec) return false;
        return (sc === root || root.contains(sc)) && (ec === root || root.contains(ec));
    }

    /* Абсолютное смещение в тексте редактора (число символов до точки). */
    function absTextOffset(container, offset) {
        if (!els || !els.editor) return 0;
        var root = els.editor;
        if (container !== root && !root.contains(container)) return 0;
        var pre = document.createRange();
        /* Считаем «плоский» текст так же, как canonicalize: <br> — это один символ "\n".
           Range.toString() не учитывает <br>, поэтому измеряем клон содержимого обхода. */
        try { pre.setStart(root, 0); pre.setEnd(container, offset); } catch (e) { return 0; }
        try { return plainLengthOfFragment(pre.cloneContents()); } catch (e2) { return 0; }
    }
    function plainLengthOfFragment(node) {
        if (node.nodeType === 3) return (node.nodeValue || "").length;
        if (node.nodeType !== 1 && node.nodeType !== 11) return 0;
        if (node.nodeType === 1) {
            var tg = node.tagName.toLowerCase();
            if (tg === "br") return 1;
            if (tg === "img" || tg === "video") return 0;
        }
        var total = 0;
        for (var i = 0; i < node.childNodes.length; i++) total += plainLengthOfFragment(node.childNodes[i]);
        return total;
    }
    function safeAbsOffset(container, offset) {
        try { return absTextOffset(container, offset); } catch (e) { return null; }
    }
    function collectOffsetsFromRange(range) {
        if (!range) return null;
        try {
            var start = absTextOffset(range.startContainer, range.startOffset);
            var end = absTextOffset(range.endContainer, range.endOffset);
            if (end < start) { var tmp = start; start = end; end = tmp; }
            return { start: start, end: end };
        } catch (e) { return null; }
    }

    function setSelectionOffsets(start, end) {
        if (!els || !els.editor) return false;
        var root = els.editor;
        var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
        var acc = 0, node;
        var startNode = null, startOff = 0, endNode = null, endOff = 0;
        while ((node = walker.nextNode())) {
            var len = node.nodeValue ? node.nodeValue.length : 0;
            if (!startNode && start <= acc + len) { startNode = node; startOff = Math.max(0, Math.min(len, start - acc)); }
            if (!endNode && end <= acc + len) { endNode = node; endOff = Math.max(0, Math.min(len, end - acc)); }
            acc += len;
        }
        var sel = window.getSelection ? window.getSelection() : null;
        if (!sel) return false;
        var range = document.createRange();
        if (startNode && endNode) {
            range.setStart(startNode, startOff);
            range.setEnd(endNode, endOff);
        } else {
            range.selectNodeContents(root);
            range.collapse(false);
        }
        try { sel.removeAllRanges(); sel.addRange(range); } catch (e) { return false; }
        return true;
    }

    function rangeRect(range) {
        var rect = null;
        try {
            var rects = range.getClientRects ? range.getClientRects() : null;
            if (rects && rects.length) {
                rect = rects[0];
            }
            var box = range.getBoundingClientRect ? range.getBoundingClientRect() : null;
            if (box && (box.width > 0 || box.height > 0)) {
                /* Для многострочного выделения берём верхнюю грань и центрируем по середине первой строки/объединения. */
                if (!rect || rect.width === 0) rect = box;
                return { top: box.top, left: box.left, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
            }
        } catch (e) { /* тихо */ }
        if (rect) return { top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
        return null;
    }

    function positionFloating(el, rect) {
        if (!el || !rect) return;
        var vw = window.innerWidth || document.documentElement.clientWidth || 360;
        var vh = window.innerHeight || document.documentElement.clientHeight || 640;
        var tw = el.offsetWidth, th = el.offsetHeight;
        var gap = 10, margin = 8;
        var left = rect.left + rect.width / 2 - tw / 2;
        if (left < margin) left = margin;
        if (left + tw > vw - margin) left = vw - margin - tw;
        if (left < margin) left = margin;
        var top = rect.top - th - gap;
        if (top < margin) top = rect.bottom + gap;
        if (top + th > vh - margin) top = vh - margin - th;
        if (top < margin) top = margin;
        el.style.left = Math.round(left) + "px";
        el.style.top = Math.round(top) + "px";
    }

    /* ==========================================================================
       ПОСТРОЕНИЕ DOM КОМПОЗЕРА
       ========================================================================== */

    function buildDom() {
        var root = make("div", "spc-root");
        root.id = "spc-root";
        root.hidden = true;
        var backdrop = make("div", "spc-backdrop");
        backdrop.setAttribute("aria-hidden", "true");

        var sheet = make("div", "spc-sheet");
        sheet.setAttribute("role", "dialog");
        sheet.setAttribute("aria-modal", "true");
        sheet.setAttribute("aria-labelledby", "spc-heading");
        sheet.setAttribute("tabindex", "-1");

        /* ----- шапка ----- */
        var head = make("div", "spc-head");
        var headText = make("div", "spc-head-text");
        headText.appendChild(make("span", "spc-kicker", "Лента сообщества"));
        var heading = make("h2", "spc-heading", "Новый пост");
        heading.id = "spc-heading";
        headText.appendChild(heading);
        var closeBtn = button("spc-icon-btn spc-close", "", "close", 20);
        closeBtn.id = "spc-close";
        closeBtn.setAttribute("aria-label", "Закрыть редактор");
        closeBtn.title = "Закрыть";
        head.appendChild(headText);
        head.appendChild(closeBtn);

        /* ----- форма ----- */
        var form = make("form", "spc-form");
        form.setAttribute("novalidate", "");
        form.setAttribute("autocomplete", "off");

        var bodyGrid = make("div", "spc-body");
        var fields = make("div", "spc-fields");

        /* Название */
        var titleField = make("div", "spc-field");
        var titleRow = make("div", "spc-label-row");
        var titleLabel = make("label", "spc-label", "Название");
        titleLabel.htmlFor = "spc-title";
        var titleReq = make("span", "spc-req", "*");
        titleReq.setAttribute("aria-hidden", "true");
        titleLabel.appendChild(titleReq);
        titleLabel.appendChild(make("span", "spc-sr-only", " (обязательно)"));
        var titleCount = make("span", "spc-counter", "0 / " + MAX_TITLE);
        titleCount.id = "spc-title-count";
        titleCount.setAttribute("aria-hidden", "true");
        titleRow.appendChild(titleLabel);
        titleRow.appendChild(titleCount);
        var titleInput = make("input", "spc-input");
        titleInput.id = "spc-title";
        titleInput.type = "text";
        titleInput.maxLength = MAX_TITLE;
        titleInput.required = true;
        titleInput.setAttribute("aria-required", "true");
        titleInput.setAttribute("autocomplete", "off");
        titleInput.setAttribute("enterkeyhint", "next");
        titleInput.placeholder = "О чём ваш пост?";
        titleInput.setAttribute("aria-describedby", "spc-title-err spc-title-count");
        var titleErr = make("p", "spc-field-err");
        titleErr.id = "spc-title-err";
        titleErr.hidden = true;
        titleField.appendChild(titleRow);
        titleField.appendChild(titleInput);
        titleField.appendChild(titleErr);
        fields.appendChild(titleField);

        /* Описание — contenteditable-редактор */
        var bodyField = make("div", "spc-field spc-editor-field");
        var bodyRow = make("div", "spc-label-row");
        var bodyLabel = make("label", "spc-label", "Описание");
        bodyLabel.htmlFor = "spc-body";
        var bodyCount = make("span", "spc-counter", "0 / " + MAX_TEXT_TOTAL);
        bodyCount.id = "spc-body-count";
        bodyCount.setAttribute("aria-hidden", "true");
        bodyRow.appendChild(bodyLabel);
        bodyRow.appendChild(bodyCount);

        var editorWrap = make("div", "spc-editor-wrap");
        var editor = make("div", "spc-editor");
        editor.id = "spc-body";
        editor.setAttribute("contenteditable", "true");
        editor.setAttribute("role", "textbox");
        editor.setAttribute("aria-multiline", "true");
        editor.setAttribute("aria-labelledby", "spc-body-label");
        editor.setAttribute("aria-describedby", "spc-body-err spc-body-count");
        editor.setAttribute("spellcheck", "true");
        editor.setAttribute("autocorrect", "off");
        editor.setAttribute("autocapitalize", "sentences");
        editor.setAttribute("data-placeholder", "Поделитесь мыслью, опытом или историей…");
        var editorPh = make("span", "spc-editor-ph", "Поделитесь мыслью, опытом или историей…");
        editorPh.setAttribute("aria-hidden", "true");
        editorPh.id = "spc-editor-ph";
        var editorHiddenLabel = make("span", "spc-sr-only", "Описание");
        editorHiddenLabel.id = "spc-body-label";

        var attachRow = make("div", "spc-attach-row");
        attachRow.setAttribute("role", "group");
        attachRow.setAttribute("aria-label", "Прикрепить к посту");
        var attachLink = button("spc-attach-btn", "Ссылка", "link", 15);
        attachLink.id = "spc-attach-link";
        attachLink.setAttribute("data-spc-attach", "link");
        attachLink.title = "Вставить ссылку";
        var attachImage = button("spc-attach-btn", "Фото", "image", 15);
        attachImage.id = "spc-attach-image";
        attachImage.setAttribute("data-spc-attach", "image");
        attachImage.title = "Добавить фото (JPEG, PNG, WebP, GIF · до 3 МБ)";
        var attachGif = button("spc-attach-btn", "GIF", "gif", 15);
        attachGif.id = "spc-attach-gif";
        attachGif.setAttribute("data-spc-attach", "gif");
        attachGif.title = "Добавить GIF (до 3 МБ)";
        var attachVideo = button("spc-attach-btn", "Видео", "video", 15);
        attachVideo.id = "spc-attach-video";
        attachVideo.setAttribute("data-spc-attach", "video");
        attachVideo.title = "Добавить видео (MP4, WebM, MOV, M4V · до 12 МБ)";
        attachRow.appendChild(attachLink);
        attachRow.appendChild(attachImage);
        attachRow.appendChild(attachGif);
        attachRow.appendChild(attachVideo);

        var imageInput = make("input", "spc-file");
        imageInput.id = "spc-image-input";
        imageInput.type = "file";
        imageInput.accept = IMAGE_ACCEPT;
        imageInput.setAttribute("aria-label", "Выбрать изображение");
        imageInput.tabIndex = -1;
        var gifInput = make("input", "spc-file");
        gifInput.id = "spc-gif-input";
        gifInput.type = "file";
        gifInput.accept = GIF_ACCEPT;
        gifInput.setAttribute("aria-label", "Выбрать GIF");
        gifInput.tabIndex = -1;
        var videoInput = make("input", "spc-file");
        videoInput.id = "spc-video-input";
        videoInput.type = "file";
        videoInput.accept = VIDEO_ACCEPT;
        videoInput.setAttribute("aria-label", "Выбрать видео");
        videoInput.tabIndex = -1;

        var uploadLine = make("div", "spc-upload-line");
        uploadLine.id = "spc-upload-line";
        uploadLine.hidden = true;
        var uploadSpin = make("span", "spc-spinner spc-upload-spin");
        uploadSpin.setAttribute("aria-hidden", "true");
        var uploadNote = make("span", "spc-upload-note");
        uploadNote.id = "spc-upload-note";
        uploadNote.setAttribute("role", "status");
        uploadNote.setAttribute("aria-live", "polite");
        uploadLine.appendChild(uploadSpin);
        uploadLine.appendChild(uploadNote);

        var attachErr = make("p", "spc-attach-err");
        attachErr.id = "spc-attach-err";
        attachErr.setAttribute("role", "alert");
        attachErr.hidden = true;

        editorWrap.appendChild(editor);
        editorWrap.appendChild(editorPh);

        var bodyErr = make("p", "spc-field-err");
        bodyErr.id = "spc-body-err";
        bodyErr.hidden = true;
        var editorHint = make("p", "spc-hint", "Выделите текст — появится панель форматирования. Ссылки, фото, GIF и видео вставляются в текст по курсору.");

        bodyField.appendChild(bodyRow);
        bodyField.appendChild(editorWrap);
        bodyField.appendChild(editorHiddenLabel);
        bodyField.appendChild(attachRow);
        bodyField.appendChild(imageInput);
        bodyField.appendChild(gifInput);
        bodyField.appendChild(videoInput);
        bodyField.appendChild(uploadLine);
        bodyField.appendChild(attachErr);
        bodyField.appendChild(editorHint);
        bodyField.appendChild(bodyErr);
        fields.appendChild(bodyField);

        /* Теги */
        var tagsField = make("div", "spc-field");
        var tagsRow = make("div", "spc-label-row");
        var tagsLabel = make("label", "spc-label", "Теги");
        tagsLabel.htmlFor = "spc-tag-input";
        var tagsCount = make("span", "spc-counter", "0 / " + MAX_TAGS);
        tagsCount.id = "spc-tags-count";
        tagsCount.setAttribute("aria-hidden", "true");
        tagsRow.appendChild(tagsLabel);
        tagsRow.appendChild(tagsCount);
        var tagBox = make("div", "spc-tag-box");
        var tagList = make("span", "spc-tag-list");
        tagList.id = "spc-tag-list";
        var tagInput = make("input", "spc-tag-input");
        tagInput.id = "spc-tag-input";
        tagInput.type = "text";
        tagInput.setAttribute("autocomplete", "off");
        tagInput.setAttribute("autocapitalize", "off");
        tagInput.setAttribute("spellcheck", "false");
        tagInput.setAttribute("enterkeyhint", "done");
        tagInput.placeholder = "Введите тег и нажмите Enter";
        tagInput.setAttribute("aria-describedby", "spc-tags-hint spc-tags-err");
        var tagAdd = button("spc-tag-add", "Добавить", "plus", 13);
        tagBox.appendChild(tagList);
        tagBox.appendChild(tagInput);
        tagBox.appendChild(tagAdd);
        var tagsHint = make("p", "spc-hint", "До " + MAX_TAGS + " тегов, каждый до " + MAX_TAG_LEN + " символов. Разделяйте запятой или Enter.");
        tagsHint.id = "spc-tags-hint";
        var tagsErr = make("p", "spc-field-err");
        tagsErr.id = "spc-tags-err";
        tagsErr.hidden = true;
        tagsField.appendChild(tagsRow);
        tagsField.appendChild(tagBox);
        tagsField.appendChild(tagsHint);
        tagsField.appendChild(tagsErr);
        fields.appendChild(tagsField);

        /* ===== живой предпросмотр ===== */
        var previewWrap = make("div", "spc-preview-wrap");
        var previewHead = make("div", "spc-preview-head");
        previewHead.appendChild(make("h3", "spc-section-title", "Предпросмотр"));
        var previewMeta = make("span", "spc-preview-meta");
        previewMeta.id = "spc-preview-meta";
        previewHead.appendChild(previewMeta);
        var previewCard = make("div", "spc-preview-card");
        previewCard.id = "spc-preview-card";
        previewCard.setAttribute("data-font", "sans");
        previewCard.setAttribute("data-size", "m");
        previewCard.setAttribute("data-align", "left");
        previewCard.setAttribute("data-bold", "false");
        previewCard.setAttribute("data-italic", "false");
        var pvTop = make("div", "spc-pv-top");
        var pvAvatar = make("span", "spc-pv-avatar", "Вы");
        pvAvatar.setAttribute("aria-hidden", "true");
        var pvWho = make("div", "spc-pv-who");
        pvWho.appendChild(make("span", "spc-pv-name", "Ваш пост"));
        pvWho.appendChild(make("span", "spc-pv-when", "Лента сообщества · сейчас"));
        pvTop.appendChild(pvAvatar);
        pvTop.appendChild(pvWho);
        var pvTitle = make("div", "spc-pv-title");
        pvTitle.id = "spc-pv-title";
        var pvBody = make("div", "spc-pv-body");
        pvBody.id = "spc-pv-body";
        var pvTags = make("div", "spc-pv-tags");
        pvTags.id = "spc-pv-tags";
        previewCard.appendChild(pvTop);
        previewCard.appendChild(pvTitle);
        previewCard.appendChild(pvBody);
        previewCard.appendChild(pvTags);
        previewWrap.appendChild(previewHead);
        previewWrap.appendChild(previewCard);

        /* ===== подвал ===== */
        var foot = make("div", "spc-foot");
        var formError = make("p", "spc-form-error");
        formError.id = "spc-form-error";
        formError.setAttribute("role", "alert");
        formError.hidden = true;
        var actions = make("div", "spc-foot-actions");
        var cancelBtn = button("spc-cancel", "Отмена");
        cancelBtn.id = "spc-cancel";
        var submitBtn = make("button", "spc-submit");
        submitBtn.type = "submit";
        submitBtn.id = "spc-submit";
        var submitSpin = make("span", "spc-spinner spc-submit-spin");
        submitSpin.setAttribute("aria-hidden", "true");
        var submitLabel = make("span", "spc-submit-label", "Опубликовать");
        submitBtn.appendChild(submitSpin);
        submitBtn.appendChild(submitLabel);
        actions.appendChild(cancelBtn);
        actions.appendChild(submitBtn);
        foot.appendChild(formError);
        foot.appendChild(actions);

        /* ----- сборка ----- */
        bodyGrid.appendChild(fields);
        bodyGrid.appendChild(previewWrap);
        form.appendChild(bodyGrid);
        form.appendChild(foot);
        sheet.appendChild(head);
        sheet.appendChild(form);
        root.appendChild(backdrop);
        root.appendChild(sheet);
        document.body.appendChild(root);

        els = {
            root: root, backdrop: backdrop, sheet: sheet, form: form, head: head,
            closeBtn: closeBtn, heading: heading, bodyGrid: bodyGrid, fields: fields,
            title: titleInput, titleCount: titleCount, titleErr: titleErr,
            editor: editor, editorWrap: editorWrap, editorPh: editorPh,
            bodyCount: bodyCount, bodyErr: bodyErr,
            attachRow: attachRow, attachLink: attachLink, attachImage: attachImage, attachGif: attachGif, attachVideo: attachVideo,
            imageInput: imageInput, gifInput: gifInput, videoInput: videoInput,
            uploadLine: uploadLine, uploadNote: uploadNote, attachErr: attachErr,
            tagBox: tagBox, tagList: tagList, tagInput: tagInput, tagAdd: tagAdd, tagsCount: tagsCount, tagsErr: tagsErr,
            previewCard: previewCard, previewMeta: previewMeta, pvTitle: pvTitle, pvBody: pvBody, pvTags: pvTags,
            foot: foot, formError: formError, cancel: cancelBtn, submit: submitBtn, submitLabel: submitLabel,
            selbar: null, linkpop: null, linkInput: null, linkErr: null, linkApply: null, linkCancel: null
        };
    }

    /* ==========================================================================
       ПАНЕЛИ: панель форматирования и форма ссылки (создаются лениво)
       ========================================================================== */

    function makeTbBtn(attrs, iconName, text, extraClass) {
        var b = make("button", "spc-tb" + (extraClass ? " " + extraClass : ""));
        b.type = "button";
        b.tabIndex = -1;
        for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) b.setAttribute(k, attrs[k]);
        if (iconName) b.appendChild(icon(iconName, 16));
        if (text) b.appendChild(make("span", "spc-tb-txt", text));
        return b;
    }

    function ensureSelectionUi() {
        if (!els || els.selbar) return;
        var bar = make("div", "spc-selbar");
        bar.id = "spc-selbar";
        bar.setAttribute("role", "toolbar");
        bar.setAttribute("aria-label", "Форматирование текста");
        bar.hidden = true;
        bar.setAttribute("data-spc-ui", "1");

        var row1 = make("div", "spc-selbar-row");
        var marks = [
            { key: "bold", iconName: "bold", label: "Жирный", title: "Жирный (Ctrl+B)" },
            { key: "italic", iconName: "italic", label: "Курсив", title: "Курсив (Ctrl+I)" },
            { key: "underline", iconName: "underline", label: "Подчёркнутый", title: "Подчёркнутый (Ctrl+U)" },
            { key: "strike", iconName: "strike", label: "Зачёркнутый", title: "Зачёркнутый" }
        ];
        for (var i = 0; i < marks.length; i++) {
            var mb = makeTbBtn({ "data-spc-mark": marks[i].key, "aria-label": marks[i].label, "aria-pressed": "false", title: marks[i].title }, marks[i].iconName, "", "spc-tb-" + marks[i].key);
            row1.appendChild(mb);
        }
        row1.appendChild(make("span", "spc-selbar-sep"));
        for (var c = 0; c < COLORS.length; c++) {
            var sw = make("button", "spc-tb-sw");
            sw.type = "button";
            sw.tabIndex = -1;
            sw.setAttribute("data-spc-color", COLORS[c].value);
            sw.setAttribute("aria-label", "Цвет: " + COLORS[c].name);
            sw.setAttribute("aria-pressed", "false");
            sw.title = "Цвет: " + COLORS[c].name;
            sw.style.setProperty("--spc-tb-sw", displayInk(COLORS[c].value));
            sw.appendChild(make("span", "spc-tb-sw-dot"));
            row1.appendChild(sw);
        }
        row1.appendChild(make("span", "spc-selbar-sep"));
        row1.appendChild(makeTbBtn({ "data-spc-link": "1", "aria-label": "Вставить ссылку", title: "Ссылка" }, "link", "", "spc-tb-link"));
        row1.appendChild(makeTbBtn({ "data-spc-clear": "1", "aria-label": "Очистить форматирование", title: "Очистить форматирование" }, "eraser", "", "spc-tb-clear"));
        bar.appendChild(row1);

        var row2 = make("div", "spc-selbar-row");
        row2.appendChild(make("span", "spc-tb-cap", "Шрифт"));
        var fontGroup = make("div", "spc-tb-group");
        fontGroup.setAttribute("role", "group");
        fontGroup.setAttribute("aria-label", "Шрифт");
        for (var f = 0; f < FONTS.length; f++) {
            var fb = makeTbBtn({ "data-spc-font": FONTS[f].value, "aria-label": "Шрифт: " + FONTS[f].label, "aria-pressed": "false", title: "Шрифт: " + FONTS[f].label }, "", "Aa", "spc-tb-font spc-tb-font-" + FONTS[f].value);
            fontGroup.appendChild(fb);
        }
        row2.appendChild(fontGroup);
        row2.appendChild(make("span", "spc-selbar-sep"));
        row2.appendChild(make("span", "spc-tb-cap", "Размер"));
        var sizeGroup = make("div", "spc-tb-group");
        sizeGroup.setAttribute("role", "group");
        sizeGroup.setAttribute("aria-label", "Размер");
        for (var s = 0; s < SIZES.length; s++) {
            var sb = makeTbBtn({ "data-spc-size": SIZES[s].value, "aria-label": "Размер: " + SIZES[s].label, "aria-pressed": "false", title: "Размер: " + SIZES[s].title }, "", SIZES[s].label, "spc-tb-size");
            sizeGroup.appendChild(sb);
        }
        row2.appendChild(sizeGroup);
        bar.appendChild(row2);
        els.root.appendChild(bar);
        els.selbar = bar;

        /* --- форма ссылки --- */
        var pop = make("div", "spc-linkpop");
        pop.id = "spc-linkpop";
        pop.setAttribute("role", "dialog");
        pop.setAttribute("aria-label", "Вставка ссылки");
        pop.hidden = true;
        pop.setAttribute("data-spc-ui", "1");
        pop.appendChild(make("div", "spc-linkpop-title", "Ссылка"));
        var popRow = make("div", "spc-linkpop-row");
        var linkInput = make("input", "spc-link-input");
        linkInput.id = "spc-link-input";
        linkInput.type = "text";
        linkInput.setAttribute("inputmode", "url");
        linkInput.setAttribute("enterkeyhint", "go");
        linkInput.setAttribute("autocomplete", "off");
        linkInput.setAttribute("autocapitalize", "off");
        linkInput.setAttribute("spellcheck", "false");
        linkInput.setAttribute("placeholder", "https://example.com");
        linkInput.setAttribute("aria-label", "Адрес ссылки");
        linkInput.setAttribute("aria-describedby", "spc-link-err");
        var linkCancel = make("button", "spc-link-cancel", "Отмена");
        linkCancel.id = "spc-link-cancel";
        linkCancel.type = "button";
        var linkApply = make("button", "spc-link-apply", "Вставить");
        linkApply.id = "spc-link-apply";
        linkApply.type = "button";
        popRow.appendChild(linkInput);
        popRow.appendChild(linkCancel);
        popRow.appendChild(linkApply);
        pop.appendChild(popRow);
        var linkErr = make("p", "spc-link-err");
        linkErr.id = "spc-link-err";
        linkErr.setAttribute("role", "alert");
        linkErr.hidden = true;
        pop.appendChild(linkErr);
        els.root.appendChild(pop);
        els.linkpop = pop;
        els.linkInput = linkInput;
        els.linkErr = linkErr;
        els.linkApply = linkApply;
        els.linkCancel = linkCancel;

        /* --- удержание выделения при нажатии на панель --- */
        bar.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
        bar.addEventListener("touchstart", function (ev) {
            /* preventDefault на touchstart сохраняет выделение (иначе тап свернёт каретку) */
            if (ev.cancelable) ev.preventDefault();
            var b = ev.target && ev.target.closest ? ev.target.closest("button") : null;
            state.touchBtn = b || null;
        }, { passive: false });
        bar.addEventListener("touchend", function (ev) {
            if (ev.cancelable) ev.preventDefault();
            var b = state.touchBtn;
            state.touchBtn = null;
            state.lastTouchAt = Date.now();
            if (b) toolbarAction(b);
        }, { passive: false });
        bar.addEventListener("touchcancel", function () { state.touchBtn = null; });
        bar.addEventListener("click", function (ev) {
            /* после touch-обработки синтетический click пропускаем */
            if (Date.now() - state.lastTouchAt < 700) { ev.preventDefault(); return; }
            var b = ev.target && ev.target.closest ? ev.target.closest("button") : null;
            if (b) toolbarAction(b);
        });
        pop.addEventListener("mousedown", function (ev) {
            /* клик по фону формы ссылки не должен уводить фокус из инпута; кнопки работают как обычно */
            if (ev.target === pop) ev.preventDefault();
        });
    }

    function hideToolbar() {
        if (els && els.selbar) els.selbar.hidden = true;
        state.toolbar.visible = false;
        state.toolbar.lastRange = null;
    }

    function tokensInRange(tokens, s, e) {
        var out = [];
        var acc = 0;
        for (var i = 0; i < tokens.length; i++) {
            var t = tokens[i];
            if (t.kind !== "text" && t.kind !== "link") continue;
            var len = t.text.length;
            if (acc < e && acc + len > s) out.push(t);
            acc += len;
        }
        return out;
    }

    /* Разрезает текстовые/ссылочные токены на границах [s, e], чтобы применять
       форматирование ровно к выделенной части, а не к целому токену. */
    function splitTokensAt(tokens, s, e) {
        var out = [];
        var acc = 0;
        for (var i = 0; i < tokens.length; i++) {
            var t = tokens[i];
            if (t.kind !== "text" && t.kind !== "link") { out.push(t); continue; }
            var len = t.text.length;
            var a = acc, b = acc + len;
            acc = b;
            var cuts = [];
            if (s > a && s < b) cuts.push(s - a);
            if (e > a && e < b && e !== s) cuts.push(e - a);
            cuts.sort(function (x, y) { return x - y; });
            if (!cuts.length) { out.push(t); continue; }
            var prev = 0;
            for (var c = 0; c <= cuts.length; c++) {
                var upto = c < cuts.length ? cuts[c] : len;
                if (upto > prev) out.push(tokenPart(t, prev, upto));
                prev = upto;
            }
        }
        return out;
    }

    function marksSummary(tokens, offs) {
        var sel = tokensInRange(tokens, offs.start, offs.end);
        var res = { any: sel.length > 0, bold: false, italic: false, underline: false, strike: false, color: "", font: "", size: "" };
        if (!sel.length) return res;
        res.bold = sel.every(function (t) { return !!t.marks.bold; });
        res.italic = sel.every(function (t) { return !!t.marks.italic; });
        res.underline = sel.every(function (t) { return !!t.marks.underline; });
        res.strike = sel.every(function (t) { return !!t.marks.strike; });
        var col = sel[0].marks.color;
        res.color = col && sel.every(function (t) { return t.marks.color === col; }) ? col : "";
        var font = sel[0].marks.font;
        res.font = font && sel.every(function (t) { return t.marks.font === font; }) ? font : "";
        var size = sel[0].marks.size;
        res.size = size && sel.every(function (t) { return t.marks.size === size; }) ? size : "";
        return res;
    }

    function updateToolbarState(offs) {
        if (!els || !els.selbar) return;
        var tokens = canonicalize();
        var summary = marksSummary(tokens, offs);
        var btns = els.selbar.querySelectorAll("[data-spc-mark]");
        for (var i = 0; i < btns.length; i++) {
            var key = btns[i].getAttribute("data-spc-mark");
            btns[i].setAttribute("aria-pressed", summary[key] ? "true" : "false");
        }
        var sws = els.selbar.querySelectorAll("[data-spc-color]");
        for (var j = 0; j < sws.length; j++) {
            sws[j].setAttribute("aria-pressed", sws[j].getAttribute("data-spc-color") === summary.color ? "true" : "false");
        }
        var fbs = els.selbar.querySelectorAll("[data-spc-font]");
        for (var k = 0; k < fbs.length; k++) {
            fbs[k].setAttribute("aria-pressed", fbs[k].getAttribute("data-spc-font") === summary.font ? "true" : "false");
        }
        var sbs = els.selbar.querySelectorAll("[data-spc-size]");
        for (var q = 0; q < sbs.length; q++) {
            sbs[q].setAttribute("aria-pressed", sbs[q].getAttribute("data-spc-size") === summary.size ? "true" : "false");
        }
    }

    function showToolbarForRange(range, offs) {
        ensureSelectionUi();
        if (state.link.open) return; /* пока открыта форма ссылки, панель не показываем */
        state.toolbar.lastRange = range.cloneRange();
        els.selbar.hidden = false;
        state.toolbar.visible = true;
        updateToolbarState(offs);
        var rect = rangeRect(range);
        if (rect) positionFloating(els.selbar, rect);
    }

    /* Пересчёт панели по текущему выделению (вызывается из selectionchange). */
    function syncSelectionUi() {
        if (!state.open || !els || state.busy) { hideToolbar(); return; }
        if (state.link.open) return;
        var sel = window.getSelection ? window.getSelection() : null;
        if (!sel || !sel.rangeCount) { hideToolbar(); return; }
        var range = sel.getRangeAt(0);
        if (!rangeInsideEditor(range)) { hideToolbar(); return; }
        state.savedRange = range.cloneRange();
        if (range.collapsed) {
            state.caretOffset = safeAbsOffset(range.startContainer, range.startOffset);
            hideToolbar();
            return;
        }
        var offs = collectOffsetsFromRange(range);
        if (!offs || offs.end <= offs.start) { hideToolbar(); return; }
        state.caretOffset = offs.end;
        showToolbarForRange(range, offs);
    }

    function refreshToolbarFromSelection() {
        syncSelectionUi();
    }

    function repositionToolbar() {
        if (!els || !els.selbar || els.selbar.hidden) return;
        var sel = window.getSelection ? window.getSelection() : null;
        if (!sel || !sel.rangeCount) return;
        var range = sel.getRangeAt(0);
        if (range.collapsed || !rangeInsideEditor(range)) return;
        var rect = rangeRect(range);
        if (rect) positionFloating(els.selbar, rect);
    }

    /* ==========================================================================
       ОПЕРАЦИИ ФОРМАТИРОВАНИЯ (только по выделению)
       ========================================================================== */

    function applyMarkCommand(cmd, value) {
        if (!els || state.busy || state.link.open) return;
        var range = state.toolbar.lastRange;
        if (!range || !rangeInsideEditor(range) || range.collapsed) return;
        var offs = collectOffsetsFromRange(range);
        if (!offs) return;
        var tokens = canonicalize();
        var total = textLengthOfTokens(tokens);
        var s = Math.max(0, Math.min(total, offs.start));
        var e = Math.max(0, Math.min(total, offs.end));
        if (e <= s) return;
        tokens = splitTokensAt(tokens, s, e);
        var selTokens = tokensInRange(tokens, s, e);
        if (!selTokens.length) return;
        if (cmd === "toggle") {
            var all = selTokens.every(function (t) { return !!t.marks[value]; });
            var target = !all;
            selTokens.forEach(function (t) { t.marks[value] = target; });
        } else if (cmd === "color") {
            selTokens.forEach(function (t) { t.marks.color = value; });
        } else if (cmd === "font") {
            selTokens.forEach(function (t) { t.marks.font = value; });
        } else if (cmd === "size") {
            selTokens.forEach(function (t) { t.marks.size = value; });
        } else if (cmd === "clear") {
            selTokens.forEach(function (t) { t.marks = emptyMarks(); });
        } else {
            return;
        }
        rebuildEditor(tokens);
        if (state.errors.body) setError("body", "");
        if (state.errors.form) setError("form", "");
        focusEditorAndSelect(s, e);
    }

    function rebuildEditor(tokens) {
        renderTokens(els.editor, tokens, "editor");
        runEditorAfterChange();
    }

    function runEditorAfterChange() {
        toggleEditorEmpty();
        renderCounters();
        renderPreview();
    }

    function toggleEditorEmpty() {
        if (!els) return;
        var empty = textLengthOfTokens(canonicalize()) === 0 && mediaCountOfTokens(canonicalize()) === 0;
        els.editor.classList.toggle("is-empty", empty);
        els.editorWrap.classList.toggle("is-empty", empty);
    }

    function focusEditorAndSelect(s, e) {
        if (!els) return;
        focusEl(els.editor, true);
        setSelectionOffsets(s, e);
        var sel = window.getSelection ? window.getSelection() : null;
        if (sel && sel.rangeCount && rangeInsideEditor(sel.getRangeAt(0))) {
            state.savedRange = sel.getRangeAt(0).cloneRange();
            state.caretOffset = e;
        }
        syncSelectionUi();
    }

    function toolbarAction(btn) {
        if (!btn || !els || state.busy) return;
        if (btn.hasAttribute("data-spc-mark")) {
            applyMarkCommand("toggle", btn.getAttribute("data-spc-mark"));
        } else if (btn.hasAttribute("data-spc-color")) {
            applyMarkCommand("color", btn.getAttribute("data-spc-color"));
        } else if (btn.hasAttribute("data-spc-font")) {
            applyMarkCommand("font", btn.getAttribute("data-spc-font"));
        } else if (btn.hasAttribute("data-spc-size")) {
            applyMarkCommand("size", btn.getAttribute("data-spc-size"));
        } else if (btn.hasAttribute("data-spc-clear")) {
            applyMarkCommand("clear", "");
        } else if (btn.hasAttribute("data-spc-link")) {
            openLinkPopover("selection");
        }
    }

    /* ==========================================================================
       ФОРМА ССЫЛКИ
       ========================================================================== */

    function setLinkError(msg) {
        if (!els || !els.linkErr) return;
        els.linkErr.textContent = msg || "";
        els.linkErr.hidden = !msg;
        if (msg) els.linkInput.setAttribute("aria-invalid", "true"); else els.linkInput.removeAttribute("aria-invalid");
    }

    function normalizeLinkInput(raw) {
        var value = String(raw == null ? "" : raw).trim();
        if (!value) return { url: "", error: "Введите адрес ссылки." };
        if (value.length > MAX_LINK_LEN) return { url: "", error: "Ссылка не должна быть длиннее " + MAX_LINK_LEN + " символов." };
        if (/\s/.test(value)) return { url: "", error: "Адрес ссылки не должен содержать пробелы." };
        if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
            /* Голый домен — считаем, что имелся в виду https. */
            if (/^[\w-]+(\.[\w-]+)+(:\d+)?([/?#].*)?$/i.test(value)) value = "https://" + value;
        }
        var url = safeLinkUrl(value);
        if (!url) return { url: "", error: "Ссылка должна начинаться с http:// или https:// и быть корректным адресом." };
        return { url: url, error: "" };
    }

    function openLinkPopover() {
        if (!els || state.busy) return;
        ensureSelectionUi();
        var range = state.toolbar.lastRange;
        if ((!range || !rangeInsideEditor(range)) && state.savedRange && rangeInsideEditor(state.savedRange)) {
            range = state.savedRange;
        }
        var offs = range ? collectOffsetsFromRange(range) : null;
        if (!offs) return;
        var total = textLengthOfTokens(canonicalize());
        offs.start = Math.max(0, Math.min(total, offs.start));
        offs.end = Math.max(0, Math.min(total, offs.end));
        if (offs.end < offs.start) { var tmp = offs.start; offs.start = offs.end; offs.end = tmp; }
        state.link.open = true;
        state.link.offsets = offs;
        state.link.range = range ? range.cloneRange() : null;
        var rect = range ? rangeRect(range) : null;
        state.link.rect = rect;
        hideToolbar();
        els.linkpop.hidden = false;
        els.linkInput.value = "";
        setLinkError("");
        /* Если выделение целиком внутри существующей ссылки — подставим её адрес для правки. */
        if (offs.end > offs.start) {
            var selTokens = tokensInRange(canonicalize(), offs.start, offs.end);
            if (selTokens.length && selTokens.every(function (t) { return t.kind === "link" && t.url === selTokens[0].url; })) {
                els.linkInput.value = selTokens[0].url;
            }
        }
        var anchor = rect || { top: (window.innerHeight || 600) / 2, bottom: (window.innerHeight || 600) / 2 + 40, left: 16, width: 40, right: 56, height: 40 };
        positionFloating(els.linkpop, anchor);
        setTimeout(function () {
            if (state.link.open && els && els.linkInput) {
                focusEl(els.linkInput, true);
                try { els.linkInput.select(); } catch (e) { /* тихо */ }
            }
        }, 0);
    }

    function closeLinkPopover(refocus) {
        if (!els) return;
        state.link.open = false;
        if (els.linkpop) els.linkpop.hidden = true;
        var offs = state.link.offsets;
        state.link.offsets = null;
        state.link.range = null;
        state.link.rect = null;
        setLinkError("");
        if (refocus) {
            focusEl(els.editor, true);
            if (offs) {
                setSelectionOffsets(offs.start, offs.end);
                var sel = window.getSelection ? window.getSelection() : null;
                if (sel && sel.rangeCount && rangeInsideEditor(sel.getRangeAt(0))) {
                    state.savedRange = sel.getRangeAt(0).cloneRange();
                    state.caretOffset = offs.end;
                }
            }
            syncSelectionUi();
        }
    }

    function tokenPart(t, from, to) {
        var copy = { kind: t.kind, text: t.text.slice(from, to), marks: cloneMarks(t.marks) };
        if (t.kind === "link") copy.url = t.url;
        return copy;
    }

    function tokensTextTotal(tokens) { return textLengthOfTokens(tokens); }

    /* Превращает выделенный текст [s,e) в ссылки; текст сохраняется. */
    function linkifyTokens(tokens, s, e, url) {
        var out = [];
        var acc = 0;
        for (var i = 0; i < tokens.length; i++) {
            var t = tokens[i];
            if (t.kind !== "text" && t.kind !== "link") { out.push(t); continue; }
            var len = t.text.length;
            var a = acc, b = acc + len;
            acc = b;
            if (b <= s || a >= e) { out.push(t); continue; }
            var localStart = Math.max(0, s - a);
            var localEnd = Math.min(len, e - a);
            if (localStart > 0) out.push(tokenPart(t, 0, localStart));
            var mid = tokenPart(t, localStart, localEnd);
            mid.kind = "link";
            mid.url = url;
            out.push(mid);
            if (localEnd < len) out.push(tokenPart(t, localEnd, len));
        }
        return out;
    }

    function applyLink() {
        if (!els || !state.link.open || state.busy) return;
        var checked = normalizeLinkInput(els.linkInput.value);
        if (!checked.url) { setLinkError(checked.error); focusEl(els.linkInput, true); return; }
        var url = checked.url;
        var offs = state.link.offsets;
        if (!offs) { closeLinkPopover(true); return; }
        var tokens = canonicalize();
        var total = tokensTextTotal(tokens);
        var s = Math.max(0, Math.min(total, offs.start));
        var e = Math.max(0, Math.min(total, offs.end));
        var savedRange = state.link.range;
        if (e > s) {
            tokens = linkifyTokens(tokens, s, e, url);
            state.link.open = false;
            els.linkpop.hidden = true;
            state.link.offsets = null;
            state.link.range = null;
            state.link.rect = null;
            setLinkError("");
            rebuildEditor(tokens);
            if (state.errors.body) setError("body", "");
            if (state.errors.form) setError("form", "");
            focusEditorAndSelect(s, e);
        } else {
            /* Вставка новой ссылки в каретку: текст ссылки = сам адрес. */
            var newToken = { kind: "link", text: url, marks: emptyMarks(), url: url };
            var insertOffset = s;
            state.link.open = false;
            els.linkpop.hidden = true;
            state.link.offsets = null;
            state.link.range = null;
            state.link.rect = null;
            setLinkError("");
            /* Восстанавливаем каретку в редакторе и вставляем через модель. */
            focusEl(els.editor, true);
            if (savedRange && rangeInsideEditor(savedRange)) {
                try {
                    var rr = savedRange.cloneRange();
                    if (!rr.collapsed) { /* форма открыта из каретки — сворачиваем в конец */ }
                    rr.collapse(false);
                    var sel0 = window.getSelection();
                    sel0.removeAllRanges();
                    sel0.addRange(rr);
                    /* Модельная вставка ниже использует offset; для медиа-соседей позиция определяется по смещению. */
                } catch (e0) { /* тихо */ }
            }
            var out = insertTokenAtTextOffset(tokens, insertOffset, newToken);
            rebuildEditor(out.tokens);
            if (state.errors.body) setError("body", "");
            if (state.errors.form) setError("form", "");
            /* Каретку ставим ЗА только что вставленной ссылкой, чтобы дальнейший
               ввод текста/медиа не продолжал её текст. */
            var afterNode = els.editor.childNodes[out.index];
            if (!afterNode || !focusEditorAfterNode(afterNode)) focusEditorAndSelect(out.after, out.after);
        }
    }

    /* Вставка токена по абсолютному текстовому смещению в модель. */
    function insertTokenAtTextOffset(tokens, offset, newToken) {
        var out = [];
        var acc = 0;
        var done = false;
        var after = offset;
        var newIndex = -1;
        for (var i = 0; i < tokens.length; i++) {
            var t = tokens[i];
            if (t.kind !== "text" && t.kind !== "link") { out.push(t); continue; }
            var len = t.text.length;
            var a = acc, b = acc + len;
            acc = b;
            if (done || offset > b || offset < a) { out.push(t); continue; }
            if (offset === a && t.kind === "link" && false) { /* не используется */ }
            var local = offset - a;
            if (local === 0 && a === b) { /* пустой токен невозможен */ }
            if (local > 0) out.push(tokenPart(t, 0, local));
            newIndex = out.length;
            out.push(newToken);
            done = true;
            if (newToken.kind === "link" || newToken.kind === "text") after = offset + newToken.text.length;
            if (local < len) out.push(tokenPart(t, local, len));
        }
        if (!done) { newIndex = out.length; out.push(newToken); after = acc + (newToken.text ? newToken.text.length : 0); }
        return { tokens: out, after: after, index: newIndex };
    }

    /* Ставит каретку сразу ПОСЛЕ узла (например, только что вставленной ссылки),
       чтобы дальнейший ввод не продолжал текст ссылки. */
    function focusEditorAfterNode(node) {
        if (!els || !node) return false;
        focusEl(els.editor, true);
        var sel = window.getSelection ? window.getSelection() : null;
        if (!sel) return false;
        var range = document.createRange();
        range.setStartAfter(node);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        if (rangeInsideEditor(range)) {
            state.savedRange = range.cloneRange();
            state.caretOffset = absTextOffset(range.startContainer, range.startOffset);
        }
        syncSelectionUi();
        return true;
    }

    /* ==========================================================================
       ВСТАВКА МЕДИА В КАРЕТКУ (DOM Range → канонизация → восстановление каретки)
       ========================================================================== */

    function currentEditorRangeClone() {
        var sel = window.getSelection ? window.getSelection() : null;
        if (sel && sel.rangeCount && rangeInsideEditor(sel.getRangeAt(0))) return sel.getRangeAt(0).cloneRange();
        if (state.savedRange && rangeInsideEditor(state.savedRange)) return state.savedRange.cloneRange();
        return null;
    }

    /* Вставляет узел (img/video) в позицию range и оставляет каретку после него. */
    function insertMediaNodeAtRange(node, preferredRange) {
        if (!els) return;
        focusEl(els.editor, true);
        var range = null;
        if (preferredRange && rangeInsideEditor(preferredRange) && preferredRange.startContainer.isConnected !== false) {
            range = preferredRange.cloneRange();
        } else {
            range = currentEditorRangeClone();
        }
        if (!range) {
            range = document.createRange();
            range.selectNodeContents(els.editor);
            range.collapse(false);
        }
        /* Если каретка внутри ссылки — выносим вставку сразу после ссылки. */
        var startEl = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
        var link = startEl && startEl.closest ? startEl.closest("a.spc-link") : null;
        if (link && els.editor.contains(link)) {
            range = document.createRange();
            range.setStartAfter(link);
            range.collapse(true);
        }
        if (!range.collapsed) {
            try { range.deleteContents(); } catch (e) { /* тихо */ }
        }
        var preRange = range.cloneRange();
        var beforeOffset = safeAbsOffset(preRange.startContainer, preRange.startOffset);
        try {
            range.insertNode(node);
        } catch (e2) {
            setAttachError("Не удалось вставить файл в текст. Попробуйте ещё раз.");
            return;
        }
        var afterRange = document.createRange();
        afterRange.setStartAfter(node);
        afterRange.collapse(true);
        var tokens = canonicalize();
        var isVideo = node.tagName === "VIDEO";
        var url = node.getAttribute("data-asset-url") || "";
        /* Индекс вставленного токена: последний медиа-токен нужного типа с тем же url до каретки. */
        var idx = -1, acc = 0;
        for (var i = 0; i < tokens.length; i++) {
            var t = tokens[i];
            if (t.kind === "image" || t.kind === "video") {
                if (beforeOffset !== null && acc === beforeOffset && t.url === url && (t.kind === "video") === isVideo) idx = i;
            } else {
                acc += t.text.length;
            }
        }
        /* Если не нашли по смещению — ищем последний подходящий медиа-токен с тем же url. */
        if (idx < 0) {
            for (var j = 0; j < tokens.length; j++) {
                var tj = tokens[j];
                if ((tj.kind === "image" || tj.kind === "video") && tj.url === url && (tj.kind === "video") === isVideo) idx = j;
            }
        }
        rebuildEditor(tokens);
        if (state.errors.body) setError("body", "");
        if (state.errors.form) setError("form", "");
        if (idx >= 0 && idx < els.editor.childNodes.length) {
            var caret = document.createRange();
            try { caret.setStartAfter(els.editor.childNodes[idx]); } catch (e3) { caret.selectNodeContents(els.editor); caret.collapse(false); }
            caret.collapse(true);
            var sel = window.getSelection ? window.getSelection() : null;
            if (sel) { sel.removeAllRanges(); sel.addRange(caret); }
            state.savedRange = caret.cloneRange();
            state.caretOffset = safeAbsOffset(caret.startContainer, caret.startOffset);
        }
        hideToolbar();
    }

    /* ==========================================================================
       РЕНДЕР СОСТОЯНИЯ (ошибки, счётчики, теги, предпросмотр, загрузки, busy)
       ========================================================================== */

    function setError(kind, msg) {
        if (!els) return;
        var m = msg || "";
        state.errors[kind] = m;
        if (kind === "title") {
            els.titleErr.textContent = m;
            els.titleErr.hidden = !m;
            if (m) els.title.setAttribute("aria-invalid", "true"); else els.title.removeAttribute("aria-invalid");
        } else if (kind === "body") {
            els.bodyErr.textContent = m;
            els.bodyErr.hidden = !m;
            if (m) els.editor.setAttribute("aria-invalid", "true"); else els.editor.removeAttribute("aria-invalid");
        } else if (kind === "tags") {
            els.tagsErr.textContent = m;
            els.tagsErr.hidden = !m;
            els.tagBox.classList.toggle("is-invalid", !!m);
            if (m) els.tagInput.setAttribute("aria-invalid", "true"); else els.tagInput.removeAttribute("aria-invalid");
        } else if (kind === "form") {
            els.formError.textContent = m;
            els.formError.hidden = !m;
        }
    }

    function setAttachError(msg) {
        state.attachError = msg || "";
        if (!els) return;
        els.attachErr.textContent = state.attachError;
        els.attachErr.hidden = !state.attachError;
    }

    function renderCounters() {
        if (!els) return;
        var t = els.title.value.length;
        var tokens = canonicalize();
        var b = textLengthOfTokens(tokens);
        els.titleCount.textContent = t + " / " + MAX_TITLE;
        els.bodyCount.textContent = b + " / " + MAX_TEXT_TOTAL;
        els.titleCount.classList.toggle("is-near", t >= MAX_TITLE - 10);
        els.bodyCount.classList.toggle("is-near", b >= MAX_TEXT_TOTAL - 300);
        els.bodyCount.classList.toggle("is-over", b > MAX_TEXT_TOTAL);
    }

    function renderPreviewTags() {
        if (!els) return;
        clearNode(els.pvTags);
        state.tags.forEach(function (tag) {
            els.pvTags.appendChild(make("span", "spc-pv-tag", "#" + tag));
        });
    }

    function renderTags() {
        if (!els) return;
        clearNode(els.tagList);
        state.tags.forEach(function (tag, index) {
            var chip = make("span", "spc-tag");
            chip.appendChild(make("span", "spc-tag-hash", "#"));
            chip.appendChild(make("span", "spc-tag-text", tag));
            var x = make("button", "spc-tag-x");
            x.type = "button";
            x.setAttribute("aria-label", "Удалить тег #" + tag);
            x.title = "Удалить тег";
            x.appendChild(icon("close", 12));
            x.addEventListener("click", function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                removeTag(index);
            });
            chip.appendChild(x);
            els.tagList.appendChild(chip);
        });
        els.tagsCount.textContent = state.tags.length + " / " + MAX_TAGS;
        els.tagInput.placeholder = state.tags.length >= MAX_TAGS ? "Достигнут лимит — " + MAX_TAGS + " тегов" : "Введите тег и нажмите Enter";
        els.tagBox.classList.toggle("is-full", state.tags.length >= MAX_TAGS);
        renderPreviewTags();
    }

    function renderPreview() {
        if (!els) return;
        var st = state.style;
        var card = els.previewCard;
        card.setAttribute("data-font", st.font);
        card.setAttribute("data-size", st.size);
        card.setAttribute("data-align", st.align);
        card.setAttribute("data-bold", st.bold ? "true" : "false");
        card.setAttribute("data-italic", st.italic ? "true" : "false");
        card.style.setProperty("--spc-pv-color", displayInk(st.color));

        var titleRaw = els.title.value;
        if (titleRaw.trim()) {
            els.pvTitle.textContent = titleRaw;
            els.pvTitle.classList.remove("is-placeholder");
        } else {
            els.pvTitle.textContent = "Название поста";
            els.pvTitle.classList.add("is-placeholder");
        }
        var tokens = canonicalize();
        var total = textLengthOfTokens(tokens);
        var media = mediaCountOfTokens(tokens);
        var pv = els.pvBody;
        if (!tokens.length) {
            clearNode(pv);
            pv.textContent = "Текст поста появится здесь";
            pv.classList.add("is-placeholder");
            pv.classList.remove("is-rich");
        } else {
            renderTokens(pv, tokens, "preview");
            pv.classList.remove("is-placeholder");
            pv.classList.add("is-rich");
        }
        var bits = [];
        if (total) bits.push(total + " " + plural(total, "символ", "символа", "символов"));
        if (media) bits.push(media + " " + plural(media, "файл", "файла", "файлов"));
        els.previewMeta.textContent = bits.length ? bits.join(" · ") : "Пусто";
    }

    function renderUploadUi() {
        if (!els) return;
        var uploading = state.uploads > 0;
        els.uploadLine.hidden = !uploading;
        els.uploadNote.textContent = uploading ? (state.uploadNote || "Загружаем файл…") : "";
        var lock = uploading || state.busy;
        [els.attachLink, els.attachImage, els.attachGif, els.attachVideo].forEach(function (b) {
            b.disabled = lock;
            b.setAttribute("aria-disabled", lock ? "true" : "false");
        });
        els.attachErr.textContent = state.attachError || "";
        els.attachErr.hidden = !state.attachError;
    }

    function updateBusyUi() {
        if (!els) return;
        var busy = !!state.busy;
        els.root.classList.toggle("spc-busy", busy);
        els.submit.disabled = busy;
        els.submit.classList.toggle("is-busy", busy);
        if (busy) els.submit.setAttribute("aria-busy", "true"); else els.submit.removeAttribute("aria-busy");
        els.submitLabel.textContent = busy ? "Публикуем…" : "Опубликовать";
        els.cancel.disabled = busy;
        els.closeBtn.disabled = busy;
        els.tagAdd.disabled = busy;
        if (els.editor.getAttribute("contenteditable") !== (busy ? "false" : "true")) {
            els.editor.setAttribute("contenteditable", busy ? "false" : "true");
        }
        els.editor.classList.toggle("is-busy", busy);
        if (busy) { hideToolbar(); if (state.link.open) closeLinkPopover(false); }
        renderUploadUi();
    }

    function renderAll() {
        if (!els) return;
        renderCounters();
        renderTags();
        renderPreview();
        toggleEditorEmpty();
        updateBusyUi();
        renderUploadUi();
    }

    /* ==========================================================================
       ТЕГИ
       ========================================================================== */

    function normalizeTag(raw) {
        var t = String(raw == null ? "" : raw).replace(/^[\s#]+/, "").replace(/\s+/g, " ").trim();
        if (!t) return "";
        var chars = t.split("");
        if (chars.length > MAX_TAG_LEN) t = chars.slice(0, MAX_TAG_LEN).join("").replace(/\s+$/, "");
        return t;
    }
    function sameTag(a, b) { return a.toLowerCase() === b.toLowerCase(); }

    function addTagFromRaw(raw) {
        var tag = normalizeTag(raw);
        if (!tag) return "empty";
        if (state.tags.length >= MAX_TAGS) return "limit";
        for (var i = 0; i < state.tags.length; i++) if (sameTag(state.tags[i], tag)) return "dup";
        state.tags.push(tag);
        return "ok";
    }

    function commitTagInput() {
        if (!els) return;
        var raw = els.tagInput.value;
        if (!raw || !raw.trim()) { els.tagInput.value = ""; return; }
        var parts = raw.split(/[,，]/);
        var kept = [];
        var changed = false;
        var limitHit = false;
        for (var i = 0; i < parts.length; i++) {
            var part = parts[i];
            if (!part.trim()) continue;
            if (limitHit) { kept.push(part.trim()); continue; }
            var res = addTagFromRaw(part);
            if (res === "limit") { limitHit = true; kept.push(part.trim()); }
            else if (res === "ok" || res === "dup") { changed = true; }
        }
        els.tagInput.value = kept.join(", ");
        if (limitHit) setError("tags", "Можно добавить не больше " + MAX_TAGS + " тегов. Удалите лишние, чтобы добавить новые.");
        else if (changed || !els.tagInput.value) setError("tags", "");
        if (changed) renderTags();
    }

    function onTagInput() {
        if (!els) return;
        var v = els.tagInput.value;
        if (v.indexOf(",") === -1 && v.indexOf("，") === -1) {
            if (!v && state.tags.length < MAX_TAGS && state.errors.tags) setError("tags", "");
            return;
        }
        var parts = v.split(/[,，]/);
        var rest = parts.pop();
        var before = state.tags.length;
        var leftover = [];
        for (var i = 0; i < parts.length; i++) {
            var piece = String(parts[i]);
            if (!piece.trim()) continue;
            if (leftover.length) { leftover.push(piece.trim()); continue; }
            var res = addTagFromRaw(piece);
            if (res === "limit") leftover.push(piece.trim());
        }
        var keepRest = rest.replace(/^\s+/, "");
        var nextValue = leftover.join(", ");
        if (keepRest.trim()) nextValue = nextValue ? nextValue + ", " + keepRest : keepRest;
        els.tagInput.value = nextValue;
        var limitHit = leftover.length > 0;
        if (limitHit) setError("tags", "Можно добавить не больше " + MAX_TAGS + " тегов. Удалите лишние, чтобы добавить новые.");
        else if (state.tags.length !== before) setError("tags", "");
        if (state.tags.length !== before) renderTags();
    }

    function removeTag(index) {
        if (!els || state.busy) return;
        if (index < 0 || index >= state.tags.length) return;
        state.tags.splice(index, 1);
        if (state.errors.tags) setError("tags", "");
        renderTags();
        focusEl(els.tagInput, true);
    }

    /* ==========================================================================
       ВЛОЖЕНИЯ: чтение, сжатие, загрузка, вставка
       ========================================================================== */

    function readFileAsDataURL(file) {
        return new Promise(function (resolve, reject) {
            var reader;
            try { reader = new FileReader(); } catch (e) { reject(new Error("Не удалось прочитать файл.")); return; }
            reader.onload = function () { resolve(String(reader.result || "")); };
            reader.onerror = function () { reject(new Error("Не удалось прочитать файл.")); };
            reader.onabort = function () { reject(new Error("Чтение файла прервано.")); };
            try { reader.readAsDataURL(file); } catch (e2) { reject(new Error("Не удалось прочитать файл.")); }
        });
    }

    function canvasToBlob(canvas, type, quality) {
        return new Promise(function (resolve) {
            try {
                canvas.toBlob(function (blob) { resolve(blob || null); }, type, quality);
            } catch (e) { resolve(null); }
        });
    }

    function loadImageFile(file) {
        return new Promise(function (resolve, reject) {
            var url = "";
            try { url = URL.createObjectURL(file); } catch (e) { reject(new Error("Не удалось открыть изображение.")); return; }
            var img = new Image();
            img.onload = function () {
                try { URL.revokeObjectURL(url); } catch (e) { /* тихо */ }
                resolve(img);
            };
            img.onerror = function () {
                try { URL.revokeObjectURL(url); } catch (e) { /* тихо */ }
                reject(new Error("Не удалось прочитать изображение — файл повреждён или это не картинка."));
            };
            img.src = url;
        });
    }

    /* Сжимает тяжёлое (>2.5 МБ) растровое изображение через canvas до ≤3 МБ (WebP/JPEG). */
    function compressImageFile(file) {
        return loadImageFile(file).then(function (img) {
            var w = img.naturalWidth || img.width || 0;
            var h = img.naturalHeight || img.height || 0;
            if (!w || !h) throw new Error("Не удалось определить размеры изображения.");
            var scale = Math.min(1, 2200 / Math.max(w, h));
            var quality = 0.86;
            var steps = 0;
            function attempt() {
                steps += 1;
                var cw = Math.max(1, Math.round(w * scale));
                var ch = Math.max(1, Math.round(h * scale));
                var canvas = document.createElement("canvas");
                canvas.width = cw; canvas.height = ch;
                var ctx = canvas.getContext("2d");
                if (!ctx) throw new Error("Браузер не поддерживает обработку изображений.");
                ctx.drawImage(img, 0, 0, cw, ch);
                return canvasToBlob(canvas, "image/webp", quality).then(function (blob) {
                    if (blob && blob.type === "image/webp") {
                        if (blob.size <= MAX_IMAGE_BYTES) return blob;
                        return shrink();
                    }
                    /* WebP-кодирование недоступно — пробуем JPEG. */
                    return canvasToBlob(canvas, "image/jpeg", quality).then(function (jb) {
                        if (jb && jb.size <= MAX_IMAGE_BYTES) return jb;
                        return shrink();
                    });
                });
            }
            function shrink() {
                if (steps >= 7) throw new Error("Не удалось сжать изображение до 3 МБ. Выберите файл поменьше.");
                scale *= 0.82;
                quality = Math.max(0.55, quality - 0.07);
                return attempt();
            }
            return attempt();
        });
    }

    function ensureCanAttach() {
        var tokens = canonicalize();
        if (tokensCount(tokens) >= MAX_BLOCKS) {
            setAttachError("В посте уже " + MAX_BLOCKS + " блоков — больше ничего прикрепить нельзя.");
            return false;
        }
        if (tokensTextTotal(tokens) > MAX_TEXT_TOTAL) {
            setAttachError("Текст поста длиннее " + MAX_TEXT_TOTAL + " символов — сократите его, чтобы добавить вложение.");
            return false;
        }
        return true;
    }

    function beginUpload(note) {
        state.uploads += 1;
        state.uploadNote = note || "Загружаем файл…";
        renderUploadUi();
    }

    function finishUpload(session) {
        if (session !== state.session) return;
        state.uploads = Math.max(0, state.uploads - 1);
        state.uploadNote = "";
        renderUploadUi();
    }

    /* Загружает файл и вставляет медиа в сохранённую позицию каретки. */
    function uploadMedia(dataUrl, filename, mediaKind, captureRange) {
        var session = state.session;
        return requestJson("/social/assets/upload", { method: "POST", body: { data_url: dataUrl, filename: filename } })
            .then(function (data) {
                if (session !== state.session || !state.open) return;
                var url = data && typeof data.url === "string" ? data.url : "";
                if (!isAssetUrl(url)) throw new Error("Сервер вернул некорректный адрес файла.");
                var node = buildMediaNode({ kind: mediaKind === "video" ? "video" : "image", url: url }, "editor");
                insertMediaNodeAtRange(node, captureRange);
            })
            .catch(function (err) {
                if (session === state.session && state.open) {
                    setAttachError((mediaKind === "video" ? "Не удалось загрузить видео: " : "Не удалось загрузить изображение: ") + errorText(err));
                }
            })
            .then(function () { finishUpload(session); });
    }

    function processImageFile(file, kind, captureRange) {
        if (!file || state.busy) return Promise.resolve();
        if (state.uploads > 0) return Promise.resolve();
        setAttachError("");
        if (!ensureCanAttach()) return Promise.resolve();
        var range = captureRange || currentEditorRangeClone();
        var name = String(file.name || (kind === "gif" ? "image.gif" : "image"));
        var ext = fileExt(name);
        var mime = String(file.type || "").toLowerCase();
        if (!mime || mime === "application/octet-stream") mime = IMAGE_MIME_BY_EXT[ext] || "";
        var isGif = mime === "image/gif" || ext === "gif";
        if (kind === "gif" && !isGif) { setAttachError("Для GIF выберите файл формата .gif."); return Promise.resolve(); }
        if (!IMAGE_MIME_BY_EXT[ext] && !mime) { setAttachError("Неподдерживаемый формат. Подойдут JPEG, PNG, WebP или GIF."); return Promise.resolve(); }
        if (["image/jpeg", "image/png", "image/webp", "image/gif"].indexOf(mime) === -1 && !IMAGE_MIME_BY_EXT[ext]) {
            setAttachError("Неподдерживаемый формат изображения. Подойдут JPEG, PNG, WebP или GIF.");
            return Promise.resolve();
        }
        if (!file.size) { setAttachError("Файл пустой. Выберите другое изображение."); return Promise.resolve(); }
        if (isGif) {
            if (file.size > MAX_IMAGE_BYTES) {
                setAttachError("GIF больше 3 МБ (" + formatSize(file.size) + "). Выберите файл поменьше.");
                return Promise.resolve();
            }
            beginUpload("Загружаем GIF…");
            return readFileAsDataURL(file).then(function (dataUrl) {
                return uploadMedia(dataUrl, name, "image", range);
            }).catch(function (err) {
                finishUpload(state.session);
                if (state.open) setAttachError("Не удалось загрузить GIF: " + errorText(err));
            });
        }
        if (file.size > IMAGE_COMPRESS_OVER) {
            if (file.size > 30 * 1024 * 1024) {
                setAttachError("Изображение слишком большое (" + formatSize(file.size) + "). Максимум 3 МБ.");
                return Promise.resolve();
            }
            beginUpload("Сжимаем изображение…");
            return compressImageFile(file).then(function (blob) {
                var outExt = blob.type === "image/jpeg" ? "jpg" : "webp";
                var outName = name.replace(/\.[A-Za-z0-9]+$/, "") + "." + outExt;
                return readFileAsDataURL(blob).then(function (dataUrl) {
                    if (state.open) { state.uploadNote = "Загружаем изображение…"; renderUploadUi(); }
                    return uploadMedia(dataUrl, outName, "image", range);
                });
            }).catch(function (err) {
                finishUpload(state.session);
                if (state.open) setAttachError("Не удалось загрузить изображение: " + errorText(err));
            });
        }
        beginUpload("Загружаем изображение…");
        return readFileAsDataURL(file).then(function (dataUrl) {
            return uploadMedia(dataUrl, name, "image", range);
        }).catch(function (err) {
            finishUpload(state.session);
            if (state.open) setAttachError("Не удалось загрузить изображение: " + errorText(err));
        });
    }

    function processVideoFile(file, captureRange) {
        if (!file || state.busy) return Promise.resolve();
        if (state.uploads > 0) return Promise.resolve();
        setAttachError("");
        if (!ensureCanAttach()) return Promise.resolve();
        var range = captureRange || currentEditorRangeClone();
        var name = String(file.name || "video.mp4");
        var ext = fileExt(name);
        var mime = resolveVideoMime(file.type, ext);
        if (!mime) { setAttachError("Неподдерживаемый формат видео. Выберите файл MP4, WebM, MOV или M4V."); return Promise.resolve(); }
        if (file.size > MAX_VIDEO_BYTES) {
            setAttachError("Видео «" + name + "» слишком большое — " + formatSize(file.size) + ". Максимальный размер: 12 МБ.");
            return Promise.resolve();
        }
        if (!file.size) { setAttachError("Файл видео пустой. Выберите другое видео."); return Promise.resolve(); }
        beginUpload("Загружаем видео…");
        return readFileAsDataURL(file).then(function (dataUrl) {
            return uploadMedia(dataUrl, name, "video", range);
        }).catch(function (err) {
            finishUpload(state.session);
            if (state.open) setAttachError("Не удалось загрузить видео: " + errorText(err));
        });
    }

    /* ==========================================================================
       ВСТАВКА ТЕКСТА / PASTE / ENTER
       ========================================================================== */

    function insertPlainTextAtRange(text, range) {
        if (!els) return;
        var r = range;
        if (!r) r = currentEditorRangeClone();
        if (!r) { r = document.createRange(); r.selectNodeContents(els.editor); r.collapse(false); }
        focusEl(els.editor, true);
        if (!r.collapsed) {
            try { r.deleteContents(); } catch (e) { /* тихо */ }
        }
        var str = String(text == null ? "" : text).replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
        var node = document.createTextNode(str);
        r.insertNode(node);
        var after = document.createRange();
        after.setStartAfter(node);
        after.collapse(true);
        var sel = window.getSelection ? window.getSelection() : null;
        if (sel) { sel.removeAllRanges(); sel.addRange(after); }
        state.savedRange = after.cloneRange();
        state.caretOffset = safeAbsOffset(after.startContainer, after.startOffset);
        runEditorAfterChange();
        if (state.errors.body) setError("body", "");
        if (state.errors.form) setError("form", "");
        hideToolbar();
    }

    function onEditorPaste(ev) {
        if (state.busy || !ev.clipboardData) return;
        var cd = ev.clipboardData;
        var images = [];
        var items = cd.items || [];
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            if (it && it.kind === "file" && /^image\//i.test(it.type || "")) {
                var f = null;
                try { f = it.getAsFile(); } catch (e) { f = null; }
                if (f) images.push(f);
            }
        }
        if (!images.length && cd.files && cd.files.length) {
            for (var j = 0; j < cd.files.length; j++) if (/^image\//i.test(cd.files[j].type || "")) images.push(cd.files[j]);
        }
        if (images.length) {
            ev.preventDefault();
            var range = currentEditorRangeClone();
            /* последовательная загрузка, чтобы порядок картинок совпал с порядком вставки */
            var chain = Promise.resolve();
            images.forEach(function (file) {
                chain = chain.then(function () { return processImageFile(file, "image", range); });
            });
            return;
        }
        var text = "";
        try { text = cd.getData("text/plain") || cd.getData("text") || ""; } catch (e2) { text = ""; }
        ev.preventDefault();
        if (text) insertPlainTextAtRange(text, currentEditorRangeClone());
    }

    function onEditorKeydown(ev) {
        if (state.busy) return;
        var key = ev.key;
        if (ev.isComposing) return;
        if (key === "Enter") {
            ev.preventDefault();
            var sel = window.getSelection ? window.getSelection() : null;
            var range = sel && sel.rangeCount && rangeInsideEditor(sel.getRangeAt(0)) ? sel.getRangeAt(0).cloneRange() : null;
            if (!range) {
                range = document.createRange();
                range.selectNodeContents(els.editor);
                range.collapse(false);
            }
            /* Выходим из ссылки, чтобы перенос строки не попадал в её текст. */
            var startEl = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
            var link = startEl && startEl.closest ? startEl.closest("a.spc-link") : null;
            if (link && els.editor.contains(link)) {
                var afterLink = document.createRange();
                afterLink.setStartAfter(link);
                afterLink.collapse(true);
                range = afterLink;
            }
            if (!sel) return;
            sel.removeAllRanges();
            sel.addRange(range);
            /* Нативный перенос строки: браузер сам ставит <br> и корректно переносит каретку.
               В модели он превращается в "\n" (см. canonicalize), поэтому не плодим div/абзацы. */
            var insertedBreak = false;
            try { insertedBreak = document.execCommand("insertLineBreak", false, null); } catch (e) { insertedBreak = false; }
            if (!insertedBreak) {
                if (!range.collapsed) { try { range.deleteContents(); } catch (e) { /* тихо */ } }
                var br = document.createElement("br");
                range.insertNode(br);
                var afterBr = document.createRange();
                afterBr.setStartAfter(br);
                afterBr.collapse(true);
                sel.removeAllRanges();
                sel.addRange(afterBr);
            }
            var caret = sel.rangeCount ? sel.getRangeAt(0) : null;
            if (caret && rangeInsideEditor(caret)) {
                state.savedRange = caret.cloneRange();
                state.caretOffset = safeAbsOffset(caret.startContainer, caret.startOffset);
            }
            runEditorAfterChange();
            if (state.errors.body) setError("body", "");
            if (state.errors.form) setError("form", "");
            hideToolbar();
            return;
        }
        if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
            var k = String(key || "").toLowerCase();
            var mark = k === "b" ? "bold" : k === "i" ? "italic" : k === "u" ? "underline" : "";
            if (mark) {
                ev.preventDefault();
                var live = window.getSelection ? window.getSelection() : null;
                if (live && live.rangeCount && rangeInsideEditor(live.getRangeAt(0)) && !live.getRangeAt(0).collapsed) {
                    state.toolbar.lastRange = live.getRangeAt(0).cloneRange();
                    applyMarkCommand("toggle", mark);
                }
            }
        }
    }

    /* ==========================================================================
       СКРОЛЛ-ЛОК / СБРОС / ОТКРЫТИЕ-ЗАКРЫТИЕ
       ========================================================================== */

    function lockScroll() {
        if (state.scrollPrev || !document.body) return;
        var b = document.body;
        var h = document.documentElement;
        state.scrollPrev = { bOverflow: b.style.overflow, hOverflow: h.style.overflow, bPadRight: b.style.paddingRight };
        var gap = window.innerWidth - h.clientWidth;
        if (gap > 8) {
            var cur = parseFloat(window.getComputedStyle(b).paddingRight) || 0;
            b.style.paddingRight = (cur + gap) + "px";
        }
        b.style.overflow = "hidden";
        h.style.overflow = "hidden";
    }

    function unlockScroll() {
        if (!state.scrollPrev || !document.body) return;
        var b = document.body;
        var h = document.documentElement;
        b.style.overflow = state.scrollPrev.bOverflow;
        h.style.overflow = state.scrollPrev.hOverflow;
        b.style.paddingRight = state.scrollPrev.bPadRight;
        state.scrollPrev = null;
    }

    function resetState() {
        state.tags = [];
        state.style = cloneStyle(DEFAULT_STYLE);
        state.busy = false;
        state.errors = { title: "", body: "", tags: "", form: "" };
        state.uploads = 0;
        state.uploadNote = "";
        state.attachError = "";
        state.savedRange = null;
        state.caretOffset = null;
        state.link.open = false;
        state.link.offsets = null;
        state.link.range = null;
        state.link.rect = null;
        state.touchBtn = null;
        state.toolbar.visible = false;
        state.toolbar.lastRange = null;
        if (!els) return;
        els.title.value = "";
        els.tagInput.value = "";
        clearNode(els.editor);
        els.editor.setAttribute("contenteditable", "true");
        els.imageInput.value = "";
        els.gifInput.value = "";
        els.videoInput.value = "";
        if (els.selbar) els.selbar.hidden = true;
        if (els.linkpop) els.linkpop.hidden = true;
        setError("title", "");
        setError("body", "");
        setError("tags", "");
        setError("form", "");
        setLinkError("");
        renderAll();
    }

    function closeInternal() {
        if (!state.open) return;
        state.session += 1;
        state.open = false;
        state.busy = false;
        var cb = state.opts && state.opts.onClose;
        state.opts = null;
        if (els) {
            els.root.hidden = true;
            els.root.removeAttribute("data-open");
            els.root.classList.remove("spc-busy");
            if (els.selbar) els.selbar.hidden = true;
            if (els.linkpop) els.linkpop.hidden = true;
        }
        unlockScroll();
        resetState();
        var prev = state.prevFocus;
        state.prevFocus = null;
        if (prev && document.contains(prev)) focusEl(prev, true);
        if (typeof cb === "function") {
            try { cb(); } catch (e) { /* обработчик не должен ломать закрытие */ }
        }
    }

    function requestClose() {
        if (!state.open || state.busy) return;
        closeInternal();
    }

    function showComposer() {
        if (!state.open) return;
        ensureDom();
        state.busy = false;
        state.prevFocus = document.activeElement;
        lockScroll();
        renderAll();
        els.root.hidden = false;
        els.root.setAttribute("data-open", "true");
        els.bodyGrid.scrollTop = 0;
        focusEl(els.title, true);
    }

    function open(opts) {
        opts = opts || {};
        var nextOpts = { onSubmit: opts.onSubmit, onClose: opts.onClose };
        if (state.open) {
            state.opts = nextOpts;
            if (els && !state.busy) focusEl(els.title, true);
            return;
        }
        state.session += 1;
        state.opts = nextOpts;
        state.open = true;
        state.busy = false;
        if (!document.body) {
            if (!state.waitDom) {
                state.waitDom = true;
                document.addEventListener("DOMContentLoaded", function () {
                    state.waitDom = false;
                    if (state.open) showComposer();
                }, { once: true });
            }
            return;
        }
        showComposer();
    }

    /* ==========================================================================
       ОТПРАВКА
       ========================================================================== */

    function buildPayload(title, tokens) {
        var st = state.style;
        var content = buildContentFromTokens(tokens);
        var plain = plainTextFromTokens(tokens);
        var body = plain.slice(0, MAX_BODY);
        return {
            title: title,
            body: body,
            tags: state.tags.slice(),
            style: { font: st.font, color: st.color, size: st.size, align: st.align, bold: !!st.bold, italic: !!st.italic },
            content: content
        };
    }

    function setBusy(on) {
        state.busy = !!on;
        updateBusyUi();
    }

    function handleSubmit() {
        if (!state.open || state.busy || !els) return;
        setError("form", "");
        commitTagInput();
        if (state.uploads > 0) {
            setError("form", "Дождитесь окончания загрузки файлов и попробуйте ещё раз.");
            return;
        }
        var title = els.title.value.trim();
        var tokens = canonicalize();
        var content = buildContentFromTokens(tokens);
        var blocks = content.blocks;
        var totalText = textLengthOfTokens(tokens);
        var firstInvalid = null;
        var firstMsg = "";
        var ok = true;

        if (!title) {
            var tMsg = "Введите название поста.";
            setError("title", tMsg);
            ok = false; firstInvalid = els.title; firstMsg = tMsg;
        } else if (title.length > MAX_TITLE) {
            var tLenMsg = "Название не должно быть длиннее " + MAX_TITLE + " символов.";
            setError("title", tLenMsg);
            ok = false; firstInvalid = els.title; firstMsg = tLenMsg;
        } else {
            setError("title", "");
        }

        var bMsg = "";
        if (!blocks.length) {
            bMsg = "Добавьте описание или прикрепите фото и видео — пустой пост опубликовать нельзя.";
        } else if (totalText > MAX_TEXT_TOTAL) {
            bMsg = "Текст поста не должен быть длиннее " + MAX_TEXT_TOTAL + " символов — сократите его на " + (totalText - MAX_TEXT_TOTAL) + ".";
        } else if (blocks.length > MAX_BLOCKS) {
            bMsg = "Слишком много блоков содержимого: максимум " + MAX_BLOCKS + ". Сократите пост или уберите часть форматирования.";
        }
        if (bMsg) {
            setError("body", bMsg);
            ok = false;
            if (!firstInvalid) { firstInvalid = els.editor; firstMsg = bMsg; }
        } else {
            setError("body", "");
        }

        if (!ok) {
            if (firstMsg) setError("form", firstMsg);
            if (firstInvalid) focusEl(firstInvalid, false);
            return;
        }

        var onSubmit = state.opts ? state.opts.onSubmit : null;
        if (typeof onSubmit !== "function") {
            setError("form", "Публикация сейчас недоступна: обработчик отправки не задан.");
            return;
        }

        var payload = buildPayload(title, tokens);
        var session = state.session;
        setBusy(true);

        var result;
        try {
            result = onSubmit(payload);
        } catch (err) {
            if (session === state.session && state.open) {
                setBusy(false);
                setError("form", errorText(err));
            }
            return;
        }

        Promise.resolve(result).then(function (res) {
            if (session !== state.session || !state.open) return;
            if (res === false) {
                setBusy(false);
                setError("form", "Не удалось опубликовать пост. Попробуйте ещё раз.");
                return;
            }
            closeInternal();
        }, function (err) {
            if (session !== state.session || !state.open) return;
            setBusy(false);
            setError("form", errorText(err));
        });
    }

    /* ==========================================================================
       СОБЫТИЯ
       ========================================================================== */

    function trapFocus(ev) {
        var nodes = els.sheet.querySelectorAll('button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]), select:not([disabled]), [href], video[controls], [contenteditable="true"]');
        var list = [];
        for (var i = 0; i < nodes.length; i++) {
            var n = nodes[i];
            if (n.tabIndex < 0 && n.getAttribute("contenteditable") !== "true") continue;
            if (n.closest && n.closest('[hidden]')) continue;
            if (n.closest && n.closest(".spc-editor-wrap") && n.id !== "spc-body") continue;
            var rects = n.getClientRects ? n.getClientRects() : null;
            if (n.offsetParent === null && (!rects || rects.length === 0)) continue;
            list.push(n);
        }
        if (!list.length) return;
        var first = list[0];
        var last = list[list.length - 1];
        var active = document.activeElement;
        if (ev.shiftKey) {
            if (active === first || !els.sheet.contains(active)) { ev.preventDefault(); focusEl(last, false); }
        } else if (active === last || !els.sheet.contains(active)) {
            ev.preventDefault(); focusEl(first, false);
        }
    }

    function onDocKeydown(ev) {
        if (!state.open || !els) return;
        if (ev.key === "Escape" || ev.key === "Esc") {
            if (state.link.open) {
                ev.preventDefault(); ev.stopPropagation();
                closeLinkPopover(true);
                return;
            }
            if (els.selbar && !els.selbar.hidden) {
                ev.preventDefault(); ev.stopPropagation();
                hideToolbar();
                return;
            }
            if (state.busy) return;
            ev.preventDefault(); ev.stopPropagation();
            requestClose();
            return;
        }
        if (ev.key === "Tab") {
            /* Из формы ссылки Tab не должен уводить фокус из диалога. */
            trapFocus(ev);
        }
    }

    function onLinkInputKeydown(ev) {
        if (ev.key === "Enter") { ev.preventDefault(); ev.stopPropagation(); applyLink(); }
        else if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); closeLinkPopover(true); }
        else if (ev.key === "Tab") { ev.stopPropagation(); } /* обработает фокус-трап на документе */
    }

    function onUserSelectionChange() {
        if (!state.open || !els) return;
        /* синхронно обновляем панель: selectionchange приходит после изменения выделения */
        syncSelectionUi();
    }

    function onBodyScroll() {
        if (!state.open || !els) return;
        repositionToolbar();
    }
    function onWindowResize() {
        if (!state.open || !els) return;
        repositionToolbar();
    }

    function captureFileRange() {
        var r = currentEditorRangeClone();
        /* Вложение не должно затирать текст, выделенный для форматирования:
           вставляем медиа сразу после выделения, а не вместо него. */
        if (r && !r.collapsed) { try { r.collapse(false); } catch (e) { /* тихо */ } }
        return r;
    }

    function bindEvents() {
        /* панель форматирования и форма ссылки создаются лениво — но их обработчики
           навешиваем сразу, поэтому гарантируем наличие узлов до привязки событий. */
        ensureSelectionUi();
        els.closeBtn.addEventListener("click", requestClose);
        els.cancel.addEventListener("click", requestClose);
        els.backdrop.addEventListener("click", requestClose);
        els.form.addEventListener("submit", function (ev) { ev.preventDefault(); handleSubmit(); });

        els.title.addEventListener("input", function () {
            renderCounters();
            if (state.errors.title) setError("title", "");
            if (state.errors.form) setError("form", "");
            renderPreview();
        });

        els.editor.addEventListener("input", function () {
            if (state.errors.body) setError("body", "");
            if (state.errors.form) setError("form", "");
            if (state.errors.tags) { /* не трогаем */ }
            runEditorAfterChange();
            /* при вводе выделение обычно свёрнуто → панель прячем */
            var sel = window.getSelection ? window.getSelection() : null;
            if (sel && sel.rangeCount && rangeInsideEditor(sel.getRangeAt(0))) {
                var r = sel.getRangeAt(0);
                if (r.collapsed) { state.savedRange = r.cloneRange(); state.caretOffset = safeAbsOffset(r.startContainer, r.startOffset); hideToolbar(); }
            }
        });
        els.editor.addEventListener("keydown", onEditorKeydown);
        els.editor.addEventListener("paste", onEditorPaste);
        els.editor.addEventListener("drop", function (ev) {
            /* Запрещаем перетаскивание чужих файлов/HTML в редактор (только загрузка через кнопки). */
            ev.preventDefault();
        });
        els.editor.addEventListener("blur", function () {
            /* не прячем панель сразу: клик по панели/форме ссылки не должен её убивать */
        });

        /* панель вложений */
        els.attachRow.addEventListener("mousedown", function (ev) {
            /* не даём кнопкам вложений забрать фокус у редактора (каретка/выделение сохраняются) */
            if (ev.target && ev.target.closest && ev.target.closest("button")) ev.preventDefault();
        });
        els.attachRow.addEventListener("touchstart", function (ev) {
            if (ev.target && ev.target.closest && ev.target.closest("button") && ev.cancelable) ev.preventDefault();
        }, { passive: false });
        els.attachRow.addEventListener("click", function (ev) {
            var b = ev.target && ev.target.closest ? ev.target.closest("button[data-spc-attach]") : null;
            if (!b || state.busy) return;
            var kind = b.getAttribute("data-spc-attach");
            if (state.uploads > 0) return;
            if (kind === "link") { openLinkPopover("caret-or-selection"); return; }
            if (!ensureCanAttach()) return;
            setAttachError("");
            if (kind === "image") els.imageInput.click();
            else if (kind === "gif") els.gifInput.click();
            else if (kind === "video") els.videoInput.click();
        });
        els.imageInput.addEventListener("change", function () {
            var f = els.imageInput.files && els.imageInput.files[0] ? els.imageInput.files[0] : null;
            try { els.imageInput.value = ""; } catch (e) { /* тихо */ }
            if (f) processImageFile(f, "image", captureFileRange());
        });
        els.gifInput.addEventListener("change", function () {
            var f = els.gifInput.files && els.gifInput.files[0] ? els.gifInput.files[0] : null;
            try { els.gifInput.value = ""; } catch (e) { /* тихо */ }
            if (f) processImageFile(f, "gif", captureFileRange());
        });
        els.videoInput.addEventListener("change", function () {
            var f = els.videoInput.files && els.videoInput.files[0] ? els.videoInput.files[0] : null;
            try { els.videoInput.value = ""; } catch (e) { /* тихо */ }
            if (f) processVideoFile(f, captureFileRange());
        });

        /* форма ссылки */
        els.linkApply.addEventListener("click", applyLink);
        els.linkCancel.addEventListener("click", function () { closeLinkPopover(true); });
        els.linkInput.addEventListener("keydown", onLinkInputKeydown);
        els.linkInput.addEventListener("input", function () { if (els.linkErr && !els.linkErr.hidden) setLinkError(""); });

        /* теги */
        els.tagInput.addEventListener("keydown", function (ev) {
            if (ev.isComposing) return;
            if (ev.key === "Enter") { ev.preventDefault(); commitTagInput(); }
            else if (ev.key === "," || ev.key === "，") { ev.preventDefault(); commitTagInput(); }
            else if (ev.key === "Backspace" && els.tagInput.value === "" && state.tags.length && !state.busy) removeTag(state.tags.length - 1);
        });
        els.tagInput.addEventListener("input", onTagInput);
        els.tagAdd.addEventListener("click", function () {
            if (state.busy) return;
            commitTagInput();
            focusEl(els.tagInput, true);
        });
        els.tagBox.addEventListener("click", function (ev) {
            var b = ev.target && ev.target.closest ? ev.target.closest("button") : null;
            if (!b) focusEl(els.tagInput, true);
        });

        els.bodyGrid.addEventListener("scroll", onBodyScroll, { passive: true });
        window.addEventListener("resize", onWindowResize);
        document.addEventListener("selectionchange", onUserSelectionChange);
        document.addEventListener("keydown", onDocKeydown, true);

        /* клик по пустому месту редактора ставит каретку */
        els.editorWrap.addEventListener("click", function (ev) {
            if (ev.target === els.editorWrap || ev.target === els.editorPh) {
                focusEl(els.editor, true);
                var r = document.createRange();
                r.selectNodeContents(els.editor);
                r.collapse(false);
                var sel = window.getSelection();
                if (sel) { sel.removeAllRanges(); sel.addRange(r); }
            }
        });
    }

    function ensureDom() {
        if (els) return;
        buildDom();
        bindEvents();
        renderAll();
    }

    /* Смена темы на лету (setAppTheme): обновляем свотчи палитры и, если
       редактор открыт, перерисовываем его и предпросмотр в новых цветах. */
    try {
        window.addEventListener("synapse-theme-change", function () {
            if (!els) return;
            try {
                var sws = document.querySelectorAll("[data-spc-color]");
                for (var i = 0; i < sws.length; i++) {
                    sws[i].style.setProperty("--spc-tb-sw", displayInk(sws[i].getAttribute("data-spc-color")));
                }
                if (state.open) {
                    rebuildEditor(canonicalize());
                    renderAll();
                }
            } catch (e) { /* тихо */ }
        }, false);
    } catch (e) { /* тихо */ }

    /* ----------------------------- публичный API ----------------------------- */

    window.SynapsePostComposer = {
        __ready: true,
        version: "2.0.0",
        open: open,
        close: function () { closeInternal(); },
        isOpen: function () { return state.open === true; }
    };
    try { window.__MODULES = window.__MODULES || {}; window.__MODULES["social_composer"] = true; } catch (e) { /* тихо */ }
})();
