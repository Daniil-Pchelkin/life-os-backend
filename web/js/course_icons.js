/* =====================================================================
   course_icons.js — SVG-иконки курсов и состояний, без внешних ресурсов.

   Зачем: в списке курсов у каждого курса уже есть картинка, но маленькой
   иконки, которая читается в строке, в шапке урока и в фильтрах нет.
   Здесь один рисунок на курс + анимированное кольцо прогресса.

   Публичный API (единственное, что должно использоваться снаружи):
     window.CourseIcons = {
       forCourse(id),        // строка SVG для курса по его id
       forStatus(status),    // «done» | «current» | «locked» | «new»
       progressRing(pct),    // кольцо прогресса 0..100
       css(),                // CSS с @keyframes (вставляется один раз)
       injectCss(),          // вставить стили в <head>
       colorOf(id),          // акцентный цвет курса
       ids()                 // список известных id курсов
     };
   ===================================================================== */

(function () {
    "use strict";

    var NS = 24;

    /* ---------- 1. АКЦЕНТЫ КУРСОВ ---------- */

    // Тянем акцент из статьи/сферы: глаза, речь, голова (мышление), сердце
    // (внутреннее состояние), тело, карьера, деньги, люди. Так иконки в
    // списке читаются группой, а не «все одного цвета».
    var ACCENT = {
        speech: "#e2be7d",
        mind: "#9fb8d6",
        body: "#8fd6b4",
        inner: "#c7a3e0",
        career: "#d9a06a",
        money: "#8fd6b4",
        people: "#e8a87c"
    };

    // id курса → [акцент, рисунок]. Курсы приходят из index.html (COURSES).
    var COURSE = {
        c_english: [ACCENT.speech, "speech"],
        c_meditation: [ACCENT.inner, "leaf"],
        c_psycho: [ACCENT.mind, "brain"],
        c_body: [ACCENT.body, "activity"],
        c_mnemonics: [ACCENT.mind, "puzzle"],
        c_memory_palace: [ACCENT.mind, "building"],
        c_reading: [ACCENT.speech, "book"],
        c_deep_focus: [ACCENT.mind, "target"],
        c_logic: [ACCENT.mind, "grid"],
        c_learning: [ACCENT.mind, "ladder"],
        c_notes: [ACCENT.mind, "note"],
        c_posture: [ACCENT.body, "spine"],
        c_strength: [ACCENT.body, "dumbbell"],
        c_mobility: [ACCENT.body, "stretch"],
        c_running: [ACCENT.body, "run"],
        c_nutrition: [ACCENT.body, "apple"],
        c_breath: [ACCENT.body, "wind"],
        c_stress: [ACCENT.inner, "storm"],
        c_anxiety: [ACCENT.inner, "cloud"],
        c_emotions: [ACCENT.inner, "heart"],
        c_habits: [ACCENT.inner, "loop"],
        c_sleep_hygiene: [ACCENT.inner, "moon"],
        c_meditation_skeptic: [ACCENT.inner, "breathe"],
        c_boundaries: [ACCENT.people, "fence"],
        c_vision: [ACCENT.body, "eye"],
        c_time: [ACCENT.mind, "clock"],
        c_finance: [ACCENT.money, "coin"],
        c_invest: [ACCENT.money, "chart"],
        c_negotiation: [ACCENT.career, "handshake"],
        c_writing: [ACCENT.speech, "pen"],
        c_career_growth: [ACCENT.career, "steps"],
        c_personal_brand: [ACCENT.career, "star"],
        c_smalltalk: [ACCENT.people, "chat"],
        c_listening: [ACCENT.people, "ear"],
        c_conflict: [ACCENT.people, "shield"],
        c_networking: [ACCENT.people, "nodes"],
        c_public: [ACCENT.speech, "mic"],
        c_requests: [ACCENT.people, "ask"],
        c_trust: [ACCENT.people, "keyhole"]
    };

    /* ---------- 2. РИСУНКИ ---------- */

    // Все фигуры — stroke-only. stroke="currentColor" наследует цвет,
    // поэтому одна и та же иконка работает и в тёмной, и в светлой теме.
    var ART = {
        speech: '<path d="M4 18 V9 a2 2 0 0 1 2-2 h8 a2 2 0 0 1 2 2 v5 a2 2 0 0 1-2 2 H8 Z"/><path d="M16 14 l4 4"/><circle cx="8" cy="12" r="0.9"/>',
        leaf: '<path d="M5 19 C6 10 11 5 19 5 C19 14 14 19 5 19 Z"/><path d="M5 19 C9 14 12 12 17 10"/>',
        brain: '<path d="M9 5 a3 3 0 0 0-3 3 a3 3 0 0 0-1 5 a3 3 0 0 0 2 4 a3 3 0 0 0 5 2"/><path d="M15 5 a3 3 0 0 1 3 3 a3 3 0 0 1 1 5 a3 3 0 0 1-2 4 a3 3 0 0 1-5 2"/><path d="M12 5 v15"/>',
        activity: '<path d="M3 12 h4 l2-5 l3 10 l2-5 h7"/>',
        puzzle: '<path d="M9 4 h6 v3 a2 2 0 1 0 0 4 v3 h-6 v-3 a2 2 0 1 1 0-4 Z"/><path d="M6 14 h12 v6 H6 Z"/>',
        building: '<path d="M5 20 V9 l7-5 l7 5 v11"/><path d="M9 20 v-6 h6 v6"/><path d="M9 11 h.5 M14 11 h.5"/>',
        book: '<path d="M4 6 a2 2 0 0 1 2-2 h12 v14 H6 a2 2 0 0 0-2 2 Z"/><path d="M8 8 h8 M8 11 h6"/>',
        target: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="0.8"/>',
        grid: '<path d="M4 4 h16 v16 H4 Z"/><path d="M9.3 4 v16 M14.6 4 v16 M4 9.3 h16 M4 14.6 h16"/>',
        ladder: '<path d="M7 21 V4 M17 21 V4"/><path d="M7 8 h10 M7 13 h10 M7 18 h10"/>',
        note: '<path d="M6 4 h9 l4 4 v12 H6 Z"/><path d="M15 4 v4 h4"/><path d="M9 12 h7 M9 15 h5"/>',
        spine: '<path d="M12 3 v18"/><path d="M9 7 h6 M9 11 h6 M9 15 h6 M10 19 h4"/>',
        dumbbell: '<path d="M6 8 v8 M3 10 v4 M18 8 v8 M21 10 v4"/><path d="M6 12 h12"/>',
        stretch: '<circle cx="8" cy="6" r="2"/><path d="M8 8 v6 l-3 6 M8 14 l4 2 l1 4"/><path d="M8 10 l5-3"/>',
        run: '<circle cx="15" cy="5.5" r="1.8"/><path d="M13 9 l-3 4 l4 2 l-2 5"/><path d="M10 13 l-4 1 M13 15 l5 3"/>',
        apple: '<path d="M12 7 c-3-2-7 0-7 5 c0 5 4 9 7 9 c3 0 7-4 7-9 c0-5-4-7-7-5 Z"/><path d="M12 7 c0-2 1-3 3-4"/>',
        wind: '<path d="M3 8 h10 a2.5 2.5 0 1 0-2.5-2.5"/><path d="M3 12 h14 a2.5 2.5 0 1 1-2.5 2.5"/><path d="M3 16 h7"/>',
        cloud: '<path d="M7 18 a4 4 0 0 1 0-8 a5 5 0 0 1 9.5-1 a3.5 3.5 0 0 1 1.5 6.8 A4 4 0 0 1 17 18 Z"/>',
        storm: '<path d="M6 16 a4 4 0 0 1 0.5-8 a5 5 0 0 1 9.5-1 a3.5 3.5 0 0 1 1.5 6.8"/><path d="M13 12 l-2.5 4 h3 l-2 4"/>',
        breathe: '<path d="M12 21 c-4-3-7-6-7-10 a3.5 3.5 0 0 1 7-1 a3.5 3.5 0 0 1 7 1 c0 4-3 7-7 10 Z"/><path d="M9 11 c1 1 2 1 3 0"/>',
        steps: '<path d="M4 20 h5 v-4 h4 v-4 h4 v-4 h3"/><path d="M4 16 h5 M9 12 h4"/>',
        keyhole: '<circle cx="12" cy="10" r="4"/><path d="M12 14 v6 M10 20 h4"/>',
        heart: '<path d="M12 20 C5 15 3 12 3 9 a4.5 4.5 0 0 1 9-1.5 A4.5 4.5 0 0 1 21 9 c0 3-2 6-9 11 Z"/>',
        loop: '<path d="M4 12 a8 8 0 0 1 5-7.4"/><path d="M4 6 v4 h4"/><path d="M20 12 a8 8 0 0 1-5 7.4"/><path d="M20 18 v-4 h-4"/>',
        moon: '<path d="M16 4 a8 8 0 1 0 4 11 a7 7 0 0 1-4-11 Z"/><path d="M18 4 v2 M17 5 h2"/>',
        fence: '<path d="M5 6 l1.5 2 v12 M9.5 6 l1.5 2 v12 M14 6 l1.5 2 v12 M18.5 6 l1.5 2 v12"/><path d="M4 12 h16"/>',
        eye: '<path d="M2 12 s4-6 10-6 s10 6 10 6 s-4 6-10 6 S2 12 2 12 Z"/><circle cx="12" cy="12" r="2.6"/>',
        clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7 v5 l3.5 2"/>',
        coin: '<circle cx="12" cy="12" r="8"/><path d="M12 8 v8 M9.5 10 h5 M9.5 14 h5"/>',
        chart: '<path d="M4 20 h16"/><path d="M6 20 V13 M11 20 V8 M16 20 V5"/><path d="M14 5 h4 v4"/>',
        handshake: '<path d="M3 11 l4-4 l4 3 l-3 3 Z"/><path d="M21 11 l-4-4 l-4 3 l3 3 Z"/><path d="M11 13 l2 2 l3-3"/>',
        pen: '<path d="M4 20 l1-4 L16 5 l3 3 L8 19 Z"/><path d="M14 7 l3 3"/>',
        star: '<path d="M12 3.5 l2.6 5.3 l5.9 0.9 l-4.2 4.2 l1 5.8 l-5.3-2.8 l-5.3 2.8 l1-5.8 l-4.2-4.2 l5.9-0.9 Z"/>',
        chat: '<path d="M4 6 h12 a2 2 0 0 1 2 2 v5 a2 2 0 0 1-2 2 H9 l-4 3 v-3 H4 Z"/><path d="M8 10 h6"/>',
        ear: '<path d="M8 9 a4 4 0 1 1 8 0 c0 3-4 3-4 6 a2.5 2.5 0 0 0 5 0"/><path d="M10 9 a2 2 0 1 1 4 0"/>',
        shield: '<path d="M12 3 l7 3 v6 c0 5-4 8-7 9 c-3-1-7-4-7-9 V6 Z"/><path d="M9 12 l2 2 l4-4"/>',
        nodes: '<circle cx="6" cy="7" r="2"/><circle cx="18" cy="7" r="2"/><circle cx="12" cy="17" r="2"/><path d="M8 7 h8 M7 9 l4 6 M17 9 l-4 6"/>',
        mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11 a6 6 0 0 0 12 0"/><path d="M12 17 v4 M9 21 h6"/>',
        ask: '<circle cx="12" cy="12" r="8"/><path d="M10 9.5 a2 2 0 1 1 2.5 1.9 c-.5.2-.5.7-.5 1.1"/><circle cx="12" cy="16" r="0.7"/>',
        check: '<path d="M5 12.5 l4.5 4.5 L19 7"/>',
        lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11 V8 a4 4 0 0 1 8 0 v3"/>',
        play: '<path d="M8 5 l11 7 l-11 7 Z"/>',
        flag: '<path d="M6 21 V4"/><path d="M6 4 h11 l-2 4 l2 4 H6"/>'
    };

    /* ---------- 3. УТИЛИТЫ ---------- */

    function escText(v) {
        if (typeof window !== "undefined" && typeof window.escHtml === "function") {
            return window.escHtml(v);
        }
        return String(v == null ? "" : v)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function isNum(v) {
        var t = typeof v;
        return t === "number" || t === "string";
    }

    // Ограничение без Math.min: в некоторых сборках он ведёт себя странно,
    // да и схема тут совсем простая.
    function clampPct(v) {
        var t = typeof v;
        // Процент — только число или числовая строка.
        if (t !== "number" && t !== "string") return 0;
        var n = Number(v);
        // NaN и бесконечность отсекаем через Number.isFinite:
        // проверка «n - n !== 0» на Infinity ведёт себя непредсказуемо.
        var finite = typeof Number.isFinite === "function" ? Number.isFinite(n) : (n === n && n !== Infinity && n !== -Infinity);
        if (finite !== true) return n > 0 ? 100 : 0;
        if (n < 0) return 0;
        if (n > 100) return 100;
        return Math.round(n);
    }

    function safeColor(c) {
        var s = String(c == null ? "" : c).trim();
        if (/^#[0-9a-fA-F]{3}$/.test(s)) return s;
        if (/^#[0-9a-fA-F]{6}$/.test(s)) return s;
        return ACCENT.speech;
    }

    /* ---------- 4. ИКОНКИ ---------- */

    function lookup(id) {
        var key = String(id == null ? "" : id).trim();
        if (!key) return null;
        if (Object.prototype.hasOwnProperty.call(COURSE, key)) return COURSE[key];
        return null;
    }

    // Иконка курса. Если id неизвестен — берём по смыслу из названия
    // (english → речь, money → деньги), иначе речь как нейтральная.
    function forCourse(id) {
        var hit = lookup(id);
        var color = ACCENT.speech;
        var art = "book";
        if (hit) {
            color = hit[0];
            art = hit[1];
        } else {
            var low = String(id == null ? "" : id).toLowerCase();
            if (low.indexOf("english") >= 0 || low.indexOf("speech") >= 0) { art = "speech"; }
            else if (low.indexOf("money") >= 0 || low.indexOf("finance") >= 0) { color = ACCENT.money; art = "coin"; }
            else if (low.indexOf("body") >= 0 || low.indexOf("run") >= 0) { color = ACCENT.body; art = "activity"; }
        }
        var shape = ART[art] || ART.book;
        return (
            '<svg class="ci ci-course" viewBox="0 0 ' + NS + " " + NS + '" width="18" height="18" ' +
            'aria-hidden="true" focusable="false" style="color:' + safeColor(color) + '">' +
            '<g fill="none" stroke="currentColor" stroke-width="1.6" ' +
            'stroke-linecap="round" stroke-linejoin="round">' + shape + "</g></svg>"
        );
    }

    // Значок состояния: пройдено / текущее / закрыто / новое.
    // Галочка «печатается» анимацией — это единственное место, где
    // анимация несёт смысл, поэтому у неё есть stroke-dasharray.
    function forStatus(status) {
        var s = String(status == null ? "" : status).toLowerCase();
        var art = "play";
        var cls = "ci ci-status ci-status-new";
        var color = "var(--ash)";
        if (s === "done" || s === "complete" || s === "completed") {
            art = "check";
            cls = "ci ci-status ci-status-done";
            color = "var(--ok, #8fd6b4)";
        } else if (s === "current" || s === "active" || s === "now") {
            art = "play";
            cls = "ci ci-status ci-status-current";
            color = "var(--amber)";
        } else if (s === "locked" || s === "lock") {
            art = "lock";
            cls = "ci ci-status ci-status-locked";
            color = "var(--ash-dark)";
        } else if (s === "new" || s === "open" || s === "available") {
            art = "flag";
            cls = "ci ci-status ci-status-new";
            color = "var(--amber-dim)";
        }
        var shape = ART[art] || ART.play;
        return (
            '<svg class="' + cls + '" viewBox="0 0 ' + NS + " " + NS + '" width="16" height="16" ' +
            'aria-hidden="true" focusable="false" style="color:' + color + '">' +
            '<g class="ci-ink" fill="none" stroke="currentColor" stroke-width="1.8" ' +
            'stroke-linecap="round" stroke-linejoin="round">' + shape + "</g></svg>"
        );
    }

    // Кольцо прогресса. Радиус 10 при viewBox 24: длина окружности 2πr ≈ 62.8.
    // stroke-dashoffset рисуем через CSS-переменную --ci-off, чтобы
    // анимация могла плавно доехать при перерисовке.
    function progressRing(pct) {
        var p = clampPct(pct);
        var r = 10;
        var len = 2 * Math.PI * r;
        var off = len * (1 - p / 100);
        return (
            '<svg class="ci ci-ring" viewBox="0 0 ' + NS + " " + NS + '" width="22" height="22" ' +
            'role="img" aria-label="Готово на ' + p + '%">' +
            '<circle class="ci-ring-bg" cx="12" cy="12" r="' + r + '" fill="none" ' +
            'stroke="var(--line-bright)" stroke-width="2.4"/>' +
            '<circle class="ci-ring-fg" cx="12" cy="12" r="' + r + '" fill="none" ' +
            'stroke="var(--amber)" stroke-width="2.4" stroke-linecap="round" ' +
            'stroke-dasharray="' + len.toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '" ' +
            'style="--ci-off:' + off.toFixed(2) + '" transform="rotate(-90 12 12)"/>' +
            "</svg>"
        );
    }

    /* ---------- 5. CSS ---------- */

    var CSS_TEXT = [
        "/* SVG-иконки курсов. Цвета — только переменные темы. */",
        ".ci{display:inline-block;vertical-align:-3px;flex:0 0 auto;overflow:visible}",
        ".ci-course{width:18px;height:18px}",
        ".ci-status{width:16px;height:16px}",
        ".ci-ring{width:22px;height:22px}",
        ".ci-ring-fg{stroke-dashoffset:var(--ci-off,0);transition:stroke-dashoffset .55s cubic-bezier(.4,.1,.2,1),stroke .3s ease}",
        "/* пройденный курс — кольцо крутится один раз при появлении */",
        ".ci-ring.is-spin{animation:ciRingSpin .9s ease-out 1}",
        "@keyframes ciRingSpin{from{transform:rotate(-90deg) scale(.82);opacity:.4}to{transform:rotate(-90deg) scale(1);opacity:1}}",
        "/* галочка «печатается»: линия дорисовывается слева направо */",
        ".ci-status-done .ci-ink{stroke-dasharray:26;stroke-dashoffset:26;animation:ciStamp .5s cubic-bezier(.3,.9,.3,1) .05s forwards}",
        "@keyframes ciStamp{to{stroke-dashoffset:0}}",
        "/* текущий шаг — мягкая пульсация с кольцом вокруг */",
        ".ci-status-current{animation:ciPulse 1.8s ease-in-out infinite}",
        "@keyframes ciPulse{0%,100%{opacity:.95;transform:scale(1)}50%{opacity:.55;transform:scale(.92)}}",
        "/* запертый модуль — простая неподвижность, но с подсветкой */",
        ".ci-status-locked{opacity:.55}",
        "/* строка курса: иконка слева от названия */",
        ".course-title-row{display:flex;align-items:center;gap:6px;min-width:0}",
        ".course-title-row .ci-course{margin-top:-1px}",
        "/* шапка урока */",
        ".lesson-icon-row{display:flex;align-items:center;gap:7px;margin-bottom:6px}",
        "/* уважение к системной настройке «меньше движения» */",
        "@media (prefers-reduced-motion: reduce){",
        "  .ci-ring-fg{transition:none}",
        "  .ci-ring.is-spin,.ci-status-current{animation:none}",
        "  .ci-status-done .ci-ink{animation:none;stroke-dashoffset:0}",
        "}"
    ].join("\n");

    function css() {
        return CSS_TEXT;
    }

    function injectCss() {
        try {
            if (typeof document === "undefined" || !document) return false;
            var id = "course-icons-css";
            if (document.getElementById && document.getElementById(id)) return true;
            var head = document.head || document.getElementsByTagName("head")[0];
            if (!head || typeof document.createElement !== "function") return false;
            var style = document.createElement("style");
            style.id = id;
            style.textContent = CSS_TEXT;
            head.appendChild(style);
            return true;
        } catch (e) {
            return false;
        }
    }

    function colorOf(id) {
        var hit = lookup(id);
        return safeColor(hit ? hit[0] : ACCENT.speech);
    }

    function ids() {
        return Object.keys(COURSE);
    }

    /* ---------- 6. ЭКСПОРТ ---------- */

    window.CourseIcons = {
        forCourse: forCourse,
        forStatus: forStatus,
        progressRing: progressRing,
        css: css,
        injectCss: injectCss,
        colorOf: colorOf,
        ids: ids
    };

    try {
        if (!window.__MODULES || typeof window.__MODULES !== "object") window.__MODULES = {};
        window.__MODULES["course_icons"] = true;
    } catch (e) { /* без реестра тоже работает */ }

    // Стили нужны сразу: их читает и список курсов, и шапка урока.
    try { injectCss(); } catch (e2) { /* index.html может быть не готов */ }
})();
