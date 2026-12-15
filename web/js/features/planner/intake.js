/* =====================================================================
   МОДУЛЬ planner/intake — МИНИ-ТЕСТ ПЕРЕД ПЛАНОМ КОУЧА.
   4 коротких шага: что улучшить → уровень → минут в день → время суток.
   Сохраняет ответы в state.coachIntake:
     state.coachIntake = {
       focus:       ["speech","english", ...],   — до 3 направлений
       level:       "novice" | "middle" | "pro",
       minutesPerDay: 30,                         — 15..90
       timeOfDay:   "morning" | "day" | "evening",
       completedAt: "ISO-строка",
       version:     1
     }
   Оверлей открывается по window.CoachIntake.open() (кнопка коуча / авто-показ
   при первом входе в раздел «Коуч»). После сохранения пересобирает план
   коуча (coach2Render(true)) и главную (HomeModule.render()).
   ===================================================================== */
(function () {
    "use strict";

    var OVERLAY_ID = "ci-overlay";
    var CACHE_KEY = "synapse_intake_v1";
    var AREAS = [
        { id: "speech", ru: "Речь и голос", hint: "дикция, темп, уверенность" },
        { id: "english", ru: "Английский", hint: "слова, аудирование, разговор" },
        { id: "health", ru: "Здоровье и сон", hint: "вода, движение, режим" },
        { id: "money", ru: "Деньги и финансы", hint: "траты, подписки, накопления" },
        { id: "relations", ru: "Отношения", hint: "близкие, друзья, пара" },
        { id: "focus", ru: "Фокус и дисциплина", hint: "глубокая работа без телефона" },
        { id: "career", ru: "Карьера и учёба", hint: "цель, навык, проект" }
    ];
    var LEVELS = [
        { id: "novice", ru: "НОВИЧОК", hint: "только начинаю" },
        { id: "middle", ru: "СРЕДНИЙ", hint: "что-то уже делаю" },
        { id: "pro", ru: "ПРОДВИНУТЫЙ", hint: "хочу глубже и системнее" }
    ];
    var MINUTES = [15, 30, 45, 60, 90];
    var TIMES = [
        { id: "morning", ru: "УТРО", hint: "до 12:00" },
        { id: "day", ru: "ДЕНЬ", hint: "12:00–17:00" },
        { id: "evening", ru: "ВЕЧЕР", hint: "после 17:00" }
    ];
    var STEPS = 4;

    var draft = null;
    var step = 0;
    var err = "";
    var keyBound = false;

    function safe(fn, dflt) { try { return fn(); } catch (e) { return dflt; } }
    function esc(s) {
        return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }
    function clampInt(v, lo, hi, def) {
        v = Number(v);
        if (!isFinite(v)) return def;
        v = Math.round(v);
        return v < lo ? lo : v > hi ? hi : v;
    }
    function areaById(id) {
        for (var i = 0; i < AREAS.length; i++) if (AREAS[i].id === id) return AREAS[i];
        return null;
    }
    function levelById(id) {
        for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i].id === id) return LEVELS[i];
        return null;
    }
    function timeById(id) {
        for (var i = 0; i < TIMES.length; i++) if (TIMES[i].id === id) return TIMES[i];
        return null;
    }
    function rootState() {
        try {
            if (window.state && typeof window.state === "object") return window.state;
            if (typeof state !== "undefined" && state && typeof state === "object") return state;
        } catch (e) {}
        return null;
    }

    /* ------------------------------ чтение/запись state ------------------------------ */

    function get() {
        var s = rootState();
        var c = (s && s.coachIntake && typeof s.coachIntake === "object") ? s.coachIntake : {};
        var focus = [];
        if (Object.prototype.toString.call(c.focus) === "[object Array]") {
            for (var i = 0; i < c.focus.length && focus.length < 3; i++) {
                var id = String(c.focus[i]);
                if (areaById(id) && focus.indexOf(id) < 0) focus.push(id);
            }
        }
        var level = (c.level === "novice" || c.level === "middle" || c.level === "pro") ? c.level : "";
        var minutes = clampInt(c.minutesPerDay == null ? 30 : c.minutesPerDay, 5, 90, 30);
        var tod = (c.timeOfDay === "morning" || c.timeOfDay === "day" || c.timeOfDay === "evening") ? c.timeOfDay : "evening";
        var completedAt = typeof c.completedAt === "string" ? c.completedAt : "";
        return { focus: focus, level: level, minutesPerDay: minutes, timeOfDay: tod, completedAt: completedAt, version: 1 };
    }
    function isDone() {
        var c = get();
        return !!(c.completedAt && c.focus.length);
    }
    function write(draftData) {
        var data = {
            focus: draftData.focus.slice(0, 3),
            level: draftData.level,
            minutesPerDay: clampInt(draftData.minutesPerDay, 5, 90, 30),
            timeOfDay: draftData.timeOfDay || "evening",
            completedAt: new Date().toISOString(),
            version: 1
        };
        var s = rootState();
        if (s) s.coachIntake = data;
        safe(function () { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); });
        safe(function () { if (typeof window.saveState === "function") window.saveState(); });
        return data;
    }

    /* ------------------------------ подписи ------------------------------ */

    function labelOf(id) {
        var a = areaById(id);
        return a ? a.ru : String(id || "");
    }
    function levelLabel(id) {
        var l = levelById(id);
        return l ? l.ru : "";
    }
    function minutesLabel(n) {
        return clampInt(n, 5, 90, 30) + " мин/день";
    }
    function timeLabel(id) {
        var t = timeById(id);
        return t ? t.ru : "ВЕЧЕР";
    }
    function focusLabel(focus) {
        var arr = focus || [];
        var out = [];
        for (var i = 0; i < arr.length; i++) out.push(labelOf(arr[i]));
        return out.join(" · ");
    }

    /* ------------------------------ оверлей ------------------------------ */

    function findEl(node, attr, val) {
        var el = node;
        var steps = 0;
        while (el && steps < 8) {
            if (el.getAttribute) {
                var a = el.getAttribute(attr);
                if (a != null && (val == null || a === val)) return el;
            }
            el = el.parentNode;
            steps++;
        }
        return null;
    }

    function dotsHtml() {
        var h = '<div class="ci-dots">';
        for (var i = 0; i < STEPS; i++) h += '<span class="ci-dot' + (i <= step ? " on" : "") + '"></span>';
        h += '</div>';
        return h;
    }
    function headHtml() {
        var h = '';
        h += '<div class="ci-top">';
        h += '<span class="ci-kicker">МИНИ-ТЕСТ · ШАГ ' + (step + 1) + ' ИЗ ' + STEPS + '</span>';
        h += '<div class="ci-top-r"><button type="button" class="ci-x" data-ci-act="close" aria-label="Закрыть">×</button></div>';
        h += '</div>';
        h += dotsHtml();
        return h;
    }
    function focusChipsHtml() {
        var h = '<div class="ci-chips">';
        for (var i = 0; i < AREAS.length; i++) {
            var a = AREAS[i];
            var on = draft.focus.indexOf(a.id) >= 0;
            h += '<button type="button" class="ci-chip' + (on ? " on" : "") + '" data-ci-focus="' + a.id + '" aria-pressed="' + (on ? "true" : "false") + '">' +
                '<span class="ci-chip-n">' + esc(a.ru) + '</span><span class="ci-chip-h">' + esc(a.hint) + '</span></button>';
        }
        h += '</div>';
        return h;
    }
    function levelCardsHtml() {
        var h = '<div class="ci-cards">';
        for (var i = 0; i < LEVELS.length; i++) {
            var l = LEVELS[i];
            var on = draft.level === l.id;
            h += '<button type="button" class="ci-card' + (on ? " on" : "") + '" data-ci-level="' + l.id + '" aria-pressed="' + (on ? "true" : "false") + '">' +
                '<span class="ci-card-t">' + esc(l.ru) + '</span><span class="ci-card-h">' + esc(l.hint) + '</span></button>';
        }
        h += '</div>';
        return h;
    }
    function minutesHtml() {
        var h = '<div class="ci-chips ci-chips-row">';
        for (var i = 0; i < MINUTES.length; i++) {
            var m = MINUTES[i];
            var on = Number(draft.minutesPerDay) === m;
            h += '<button type="button" class="ci-chip ci-chip-min' + (on ? " on" : "") + '" data-ci-min="' + m + '" aria-pressed="' + (on ? "true" : "false") + '">' + m + ' мин</button>';
        }
        h += '</div>';
        return h;
    }
    function timeCardsHtml() {
        var h = '<div class="ci-cards">';
        for (var i = 0; i < TIMES.length; i++) {
            var t = TIMES[i];
            var on = draft.timeOfDay === t.id;
            h += '<button type="button" class="ci-card' + (on ? " on" : "") + '" data-ci-time="' + t.id + '" aria-pressed="' + (on ? "true" : "false") + '">' +
                '<span class="ci-card-t">' + esc(t.ru) + '</span><span class="ci-card-h">' + esc(t.hint) + '</span></button>';
        }
        h += '</div>';
        return h;
    }

    function stepHtml() {
        var h = '';
        h += '<div class="ci-box">';
        h += headHtml();
        if (step === 0) {
            h += '<div class="ci-title">Что хочешь улучшить?</div>';
            h += '<div class="ci-sub">Выбери до трёх направлений — план дня соберётся вокруг них.</div>';
            h += focusChipsHtml();
            h += '<div class="ci-err">' + esc(err) + '</div>';
            h += '<div class="ci-foot"><button type="button" class="ci-btn" data-ci-act="close">ПОЗЖЕ</button>' +
                '<button type="button" class="ci-btn ci-btn-amber" data-ci-act="next">ДАЛЬШЕ →</button></div>';
        } else if (step === 1) {
            h += '<div class="ci-title">Какой у тебя сейчас уровень?</div>';
            h += '<div class="ci-sub">Это определит сложность задач по выбранным целям.</div>';
            h += levelCardsHtml();
            h += '<div class="ci-err">' + esc(err) + '</div>';
            h += '<div class="ci-foot"><button type="button" class="ci-btn" data-ci-act="back">← НАЗАД</button>' +
                '<button type="button" class="ci-btn ci-btn-amber" data-ci-act="next">ДАЛЬШЕ →</button></div>';
        } else if (step === 2) {
            h += '<div class="ci-title">Сколько минут в день готов(а) уделять?</div>';
            h += '<div class="ci-sub">План не будет перегружен: задачи подстроятся под это время.</div>';
            h += minutesHtml();
            h += '<div class="ci-err">' + esc(err) + '</div>';
            h += '<div class="ci-foot"><button type="button" class="ci-btn" data-ci-act="back">← НАЗАД</button>' +
                '<button type="button" class="ci-btn ci-btn-amber" data-ci-act="next">ДАЛЬШЕ →</button></div>';
        } else {
            h += '<div class="ci-title">Когда удобнее заниматься?</div>';
            h += '<div class="ci-sub">Порядок задач в плане выстроится под это время. Если указан рабочий график, свободные окна учтутся.</div>';
            h += timeCardsHtml();
            h += '<div class="ci-err">' + esc(err) + '</div>';
            h += '<div class="ci-foot"><button type="button" class="ci-btn" data-ci-act="back">← НАЗАД</button>' +
                '<button type="button" class="ci-btn ci-btn-amber" data-ci-act="finish">СОБРАТЬ ПЛАН</button></div>';
        }
        h += '</div>';
        return h;
    }

    function render() {
        var ov = document.getElementById(OVERLAY_ID);
        if (!ov || !draft) return;
        ov.innerHTML = stepHtml();
    }

    function onOverlayClick(e) {
        var t = e && e.target;
        if (!t) return;
        if (t.id === OVERLAY_ID) { close(); return; }
        var f = findEl(t, "data-ci-focus", null);
        if (f) {
            var id = f.getAttribute("data-ci-focus");
            var i = draft.focus.indexOf(id);
            if (i >= 0) draft.focus.splice(i, 1);
            else if (draft.focus.length >= 3) { err = "Можно выбрать до 3 направлений"; render(); return; }
            else draft.focus.push(id);
            err = "";
            render();
            return;
        }
        var l = findEl(t, "data-ci-level", null);
        if (l) { draft.level = l.getAttribute("data-ci-level"); err = ""; render(); return; }
        var m = findEl(t, "data-ci-min", null);
        if (m) { draft.minutesPerDay = clampInt(m.getAttribute("data-ci-min"), 5, 90, 30); err = ""; render(); return; }
        var tm = findEl(t, "data-ci-time", null);
        if (tm) { draft.timeOfDay = tm.getAttribute("data-ci-time"); err = ""; render(); return; }
        var actEl = findEl(t, "data-ci-act", null);
        if (actEl) {
            var act = actEl.getAttribute("data-ci-act");
            if (act === "close") { close(); return; }
            if (act === "back") { if (step > 0) { step--; err = ""; render(); } return; }
            if (act === "next") {
                if (step === 0 && !draft.focus.length) { err = "Выбери хотя бы одно направление"; render(); return; }
                if (step === 1 && !draft.level) { err = "Выбери уровень — можно честно «новичок»"; render(); return; }
                if (step < STEPS - 1) { step++; err = ""; render(); }
                return;
            }
            if (act === "finish") { finish(); return; }
        }
    }

    function onKey(e) {
        if (e && e.key === "Escape") {
            var ov = document.getElementById(OVERLAY_ID);
            if (ov && ov.classList && ov.classList.contains("open")) close();
        }
    }

    function ensureOverlay() {
        var ov = document.getElementById(OVERLAY_ID);
        if (ov) return ov;
        ov = document.createElement("div");
        ov.id = OVERLAY_ID;
        ov.className = "ci-overlay";
        ov.setAttribute("role", "dialog");
        ov.setAttribute("aria-modal", "true");
        ov.setAttribute("aria-label", "Мини-тест для плана дня");
        (document.body || document.documentElement).appendChild(ov);
        ov.addEventListener("click", onOverlayClick, false);
        if (!keyBound) {
            keyBound = true;
            document.addEventListener("keydown", onKey, false);
        }
        return ov;
    }

    function open() {
        var c = get();
        draft = { focus: c.focus.slice(), level: c.level, minutesPerDay: c.minutesPerDay, timeOfDay: c.timeOfDay };
        step = 0;
        err = "";
        var ov = ensureOverlay();
        render();
        ov.classList.add("open");
        safe(function () {
            var first = ov.querySelector(".ci-chip, .ci-card");
            if (first && typeof first.focus === "function") first.focus();
        });
    }
    function close() {
        var ov = document.getElementById(OVERLAY_ID);
        if (ov && ov.classList && ov.classList.remove) ov.classList.remove("open");
        draft = null;
        step = 0;
        err = "";
    }

    function finish() {
        if (!draft) return;
        if (!draft.focus.length) { step = 0; err = "Выбери хотя бы одно направление"; render(); return; }
        if (!draft.level) { step = 1; err = "Выбери уровень"; render(); return; }
        var saved = draft;
        write(saved);
        close();
        safe(function () {
            if (typeof window.coach2Render === "function") window.coach2Render(true);
            else if (window.Coach2Module && typeof window.Coach2Module.render === "function") window.Coach2Module.render();
        });
        safe(function () { if (window.HomeModule && typeof window.HomeModule.render === "function") window.HomeModule.render(); });
        safe(function () { if (typeof window.showToast === "function") window.showToast("ПЛАН СОБРАН ПОД ТВОИ ЦЕЛИ"); });
    }

    window.CoachIntake = {
        areas: function () { return AREAS.slice(); },
        levels: function () { return LEVELS.slice(); },
        minutes: function () { return MINUTES.slice(); },
        times: function () { return TIMES.slice(); },
        get: get,
        isDone: isDone,
        open: open,
        close: close,
        labelOf: labelOf,
        levelLabel: levelLabel,
        minutesLabel: minutesLabel,
        timeLabel: timeLabel,
        focusLabel: focusLabel
    };
})();
