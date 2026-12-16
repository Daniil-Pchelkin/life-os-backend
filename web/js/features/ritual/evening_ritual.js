/* ============================================================
   Вечерний ритуал — короткий разбор дня перед сном.

   Что делает:
   - плавающая кнопка «Итоги дня» на главной (в вечернее время
     подсвечивается сама, днём — тихая иконка-луна);
   - раз в день вечером мягко открывает модалку «Итоги дня»;
   - записать итоги можно только вечером: с 18:00 до 04:00 следующего
     дня (00:00–03:59 считаются «поздним вечером» прошлого дня, запись
     сохраняется на вчерашнюю дату). Днём модалка открывается, но поля
     заблокированы и показывают понятное сообщение до 18:00;
   - три шага: что получилось → что мешало и что унести в завтра →
     настроение 1–5 и энергия 1–5;
   - сохраняет запись в дневник (state.diary, формат js/diary.js)
     и настроение в state.moodLog (формат js/mood.js), помечает
     день выполненным в state.home.evening_ritual.

   Состояние (внутри существующего state, сервер хранит home как JSON):
     state.home.evening_ritual = {
       done_dates: ["YYYY-MM-DD", ...],   // до 90 последних, для isDoneToday()
       last_done_at: "ISO-строка",
       auto_opened_for: "YYYY-MM-DD",     // чтобы авто-показ был не чаще раза в день
       today: { date, good, hard, mood, energy }  // последние ответы за сегодня
     }
   Все поля — snake_case, в home (глубина 3), чтобы пережить серверную
   валидацию userstate.sanitize_state.

   Публичный API:
     window.EveningRitual = {
       open(), close(), isDoneToday(), isOpen(), __demo(), __ready
     }
   ============================================================ */
(function () {
    "use strict";

    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (window.EveningRitual && window.EveningRitual.__ready) return;

    var FAB_ID = "ritual-fab";
    var MODAL_ID = "ritual-modal";
    var TEXT_MAX = 500;          /* сколько символов берём из каждого ответа */
    var DIARY_MAX = 2000;        /* MAX_TEXT в js/diary.js */
    var DONE_KEEP = 90;          /* сколько дней помним в done_dates */
    var EVENING_FROM = 18;       /* итоги дня доступны с 18:00 */
    var LATE_UNTIL = 4;          /* 00:00–03:59 — «поздний вечер» прошлого дня */
    var AUTO_DELAY = 2400;       /* первый мягкий авто-показ */
    var AUTO_RETRY = 2500;       /* как часто пробуем, если что-то мешает */
    var AUTO_TRIES = 8;
    var CONFIRM_MS = 1100;       /* сколько держим «Итоги сохранены» */

    var MOON_SVG = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.4 14.3A8.6 8.6 0 1 1 9.7 3.6a7 7 0 0 0 10.7 10.7Z"/></svg>';
    var CHECK_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12.6l4.9 4.9L19.6 6.7"/></svg>';
    var CLOSE_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';

    var WEEKDAYS = ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"];
    var MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

    var MOOD_ITEMS = [
        { v: 1, e: "😞", l: "Тяжело" },
        { v: 2, e: "😕", l: "Так себе" },
        { v: 3, e: "😐", l: "Ровно" },
        { v: 4, e: "🙂", l: "Хорошо" },
        { v: 5, e: "😄", l: "Отлично" }
    ];
    var ENERGY_ITEMS = [
        { v: 1, l: "На нуле" },
        { v: 2, l: "Мало" },
        { v: 3, l: "Средне" },
        { v: 4, l: "Бодро" },
        { v: 5, l: "Полон сил" }
    ];

    var ui = {
        booted: false,
        open: false,
        view: "form",        /* form | done */
        step: 1,
        mood: null,
        energy: null,
        good: "",
        hard: "",
        saving: false,
        autoTimer: null,
        autoLeft: 0,
        dayTimer: null,
        confirmTimer: null,
        lockTimer: null,
        locked: false,
        lastFocus: null
    };

    /* ---------------- мелкие утилиты ---------------- */

    function obj(v) { return (v && typeof v === "object" && !Array.isArray(v)) ? v : null; }
    function str(v) { return typeof v === "string" ? v : ""; }
    function pickInt(v, lo, hi) {
        var n = typeof v === "number" ? v : parseInt(v, 10);
        if (!isFinite(n)) return null;
        n = Math.round(n);
        if (n < lo || n > hi) return null;
        return n;
    }
    function pad2(n) { n = Number(n) || 0; return (n < 10 ? "0" : "") + n; }
    function isoOf(d) {
        if (!(d instanceof Date) || !isFinite(d.getTime())) d = new Date();
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }
    function todayIsoSafe() {
        try {
            if (typeof todayIso === "function") {
                var t = todayIso();
                if (typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
            }
        } catch (e) { /* используем локальную дату */ }
        return isoOf(new Date());
    }
    /* «Ритуальный день»: с 00:00 до 03:59 он ещё вчерашний — человек
       дописывает итоги только что закончившегося дня. */
    function ritualDayDate(d) {
        d = d || new Date();
        var c = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
        if (c.getHours() < LATE_UNTIL) c.setDate(c.getDate() - 1);
        return c;
    }
    function ritualIsoSafe() {
        return isoOf(ritualDayDate(new Date()));
    }
    function rootState() {
        try {
            return (window.state && typeof window.state === "object") ? window.state : null;
        } catch (e) { return null; }
    }
    function saveNow() {
        try { if (typeof saveState === "function") saveState(); } catch (e) { /* тихо */ }
    }
    function isEvening(d) {
        d = d || new Date();
        var h = d.getHours();
        return h >= EVENING_FROM || h < LATE_UNTIL;   /* 18:00–23:59 и 00:00–03:59 */
    }
    /* Мягкий авто-показ — только вечером (18:00–23:59), чтобы не всплывать
       поверх ночной работы в 00:00–04:00. Вручную в это время открыть можно. */
    function isAutoOpenTime(d) {
        d = d || new Date();
        return d.getHours() >= EVENING_FROM;
    }
    function msUntilEvening(d) {
        d = d || new Date();
        if (isEvening(d)) return 0;
        var target = new Date(d.getFullYear(), d.getMonth(), d.getDate(), EVENING_FROM, 0, 5, 0);
        var ms = target.getTime() - d.getTime();
        return ms > 0 ? ms : 0;
    }
    function lockNote(d) {
        var mins = Math.ceil(msUntilEvening(d) / 60000);
        if (mins <= 0) return "Скоро поля откроются — можно будет записать итоги.";
        if (mins <= 1) return "Совсем скоро поля откроются — можно будет записать итоги.";
        var h = Math.floor(mins / 60), m = mins % 60;
        var left = h > 0
            ? (h + " " + plural(h, "час", "часа", "часов") + (m ? " " + m + " мин" : ""))
            : (m + " " + plural(m, "минута", "минуты", "минут"));
        return "Поля откроются сами в 18:00. До вечера осталось " + left + ". Записи за прошлые вечера сохранены.";
    }
    function dateLine(d) {
        d = d || new Date();
        return WEEKDAYS[d.getDay()] + ", " + d.getDate() + " " + MONTHS[d.getMonth()];
    }
    function plural(n, one, few, many) {
        n = Math.abs(Number(n) || 0) % 100;
        var d = n % 10;
        if (n > 10 && n < 20) return many;
        if (d === 1) return one;
        if (d >= 2 && d <= 4) return few;
        return many;
    }

    /* ---------------- состояние ритуала ---------------- */

    function ritualOf(st) {
        var home = st ? obj(st.home) : null;
        return home ? obj(home.evening_ritual) : null;
    }
    function ensureRitual(st) {
        if (!st) return null;
        var home = obj(st.home);
        if (!home) { home = {}; st.home = home; }
        var er = obj(home.evening_ritual);
        if (!er) { er = {}; home.evening_ritual = er; }
        return er;
    }
    function doneDates(st) {
        var er = ritualOf(st) || {};
        var raw = Array.isArray(er.done_dates) ? er.done_dates : [];
        var seen = {}, out = [];
        for (var i = 0; i < raw.length; i++) {
            var d = typeof raw[i] === "string" ? raw[i] : "";
            if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || seen[d]) continue;
            seen[d] = true;
            out.push(d);
        }
        out.sort();
        if (out.length > DONE_KEEP) out = out.slice(out.length - DONE_KEEP);
        return out;
    }
    function isDoneToday() {
        return doneDates(rootState()).indexOf(ritualIsoSafe()) >= 0;
    }
    function autoOpenedToday() {
        var er = ritualOf(rootState());
        var t = er ? str(er.auto_opened_for) : "";
        return t === ritualIsoSafe();
    }
    function savedToday(st, today) {
        var er = ritualOf(st) || {};
        var t = obj(er.today);
        if (t && t.date === today) {
            return {
                good: str(t.good).slice(0, TEXT_MAX),
                hard: str(t.hard).slice(0, TEXT_MAX),
                mood: pickInt(t.mood, 1, 5),
                energy: pickInt(t.energy, 1, 5)
            };
        }
        return { good: "", hard: "", mood: null, energy: null };
    }

    /* ---------------- окружение: можно ли открывать авто ---------------- */

    function isHomeActive() {
        var v = document.getElementById("view-home");
        return !!(v && v.classList && v.classList.contains("active"));
    }
    function isTyping() {
        var a = document.activeElement;
        if (!a || !a.tagName) return false;
        var tag = a.tagName.toUpperCase();
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
        return !!a.isContentEditable;
    }
    /* Другие оверлеи приложения: онбординг, согласие, доступ, логин,
       обновление, шторки и модалки разделов. Свою модалку не считаем. */
    var OVERLAY_SELECTOR = [
        "#onb-overlay",
        "#consent-gate.open",
        "#consent-reader.open",
        "#consent-settings.open",
        ".modal-backdrop.open",
        "#access-gate:not([hidden])",
        "#app-login:not([hidden])",
        ".upd-back",
        ".nav-sheet-veil.open",
        ".bk-modal",
        ".gr-modal.open",
        ".h2-sheet",
        "#fr-modal:not(.is-hidden)"
    ].join(", ");

    function hasOverlay() {
        try {
            if (document.querySelector(OVERLAY_SELECTOR)) return true;
        } catch (e) { /* старый браузер — просто не блокируем */ }
        if (document.querySelector("#onb-overlay")) return true;
        return false;
    }
    function canAutoOpen() {
        if (ui.open) return false;
        if (!isAutoOpenTime()) return false;
        if (isDoneToday()) return false;
        if (autoOpenedToday()) return false;
        if (!rootState()) return false;
        if (!isHomeActive()) return false;
        if (hasOverlay()) return false;
        if (isTyping()) return false;
        return true;
    }

    var els = {};
    function el(id) { return document.getElementById(id); }

    /* ---------------- FAB «Итоги дня» ---------------- */

    function fabState() {
        if (isDoneToday()) return "done";
        return isEvening() ? "due" : "day";
    }
    function fabHtml(state) {
        if (state === "done") {
            return '<span class="ritual-fab-ico" aria-hidden="true">' + CHECK_SVG + '</span>'
                + '<span class="ritual-fab-text">Итоги подведены</span>';
        }
        if (state === "due") {
            return '<span class="ritual-fab-ico" aria-hidden="true">' + MOON_SVG + '</span>'
                + '<span class="ritual-fab-text">Итоги дня</span>'
                + '<span class="ritual-fab-dot" aria-hidden="true"></span>';
        }
        return '<span class="ritual-fab-ico" aria-hidden="true">' + MOON_SVG + '</span>'
            + '<span class="ritual-fab-text">Ритуал</span>';
    }
    function mountFab() {
        if (document.getElementById(FAB_ID)) return true;
        var view = document.getElementById("view-home");
        if (!view) return false;
        var b = document.createElement("button");
        b.type = "button";
        b.id = FAB_ID;
        b.className = "ritual-fab";
        b.setAttribute("aria-haspopup", "dialog");
        b.setAttribute("data-state", "day");
        b.innerHTML = fabHtml("day");
        b.addEventListener("click", function (ev) {
            if (ev && ev.preventDefault) ev.preventDefault();
            open();
        });
        view.appendChild(b);
        document.body.classList.add("ritual-fab-on");
        refreshFab();
        return true;
    }
    function refreshFab() {
        var fab = document.getElementById(FAB_ID);
        if (!fab) {
            mountFab();
            fab = document.getElementById(FAB_ID);
            if (!fab) return;
        }
        var state = fabState();
        var prev = fab.getAttribute("data-state");
        if (prev !== state || !fab.firstChild) {
            fab.setAttribute("data-state", state);
            fab.innerHTML = fabHtml(state);
            fab.className = "ritual-fab ritual-fab-" + state;
        }
        var label = state === "due"
            ? "Итоги дня — открыть вечерний ритуал"
            : (state === "done" ? "Итоги дня подведены — открыть вечерний ритуал" : "Вечерний ритуал");
        fab.setAttribute("aria-label", label);
        fab.setAttribute("aria-expanded", ui.open ? "true" : "false");
        document.body.classList.add("ritual-fab-on");
    }

    /* ---------------- модалка ---------------- */

    function chipsHtml(attr, items) {
        var out = "";
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            out += '<button type="button" class="ritual-chip" data-' + attr + '="' + it.v + '" aria-pressed="false">'
                + (it.e ? '<span class="ritual-chip-emoji" aria-hidden="true">' + it.e + '</span>'
                    : '<span class="ritual-chip-num" aria-hidden="true">' + it.v + '</span>')
                + '<span class="ritual-chip-label">' + it.l + '</span>'
                + '</button>';
        }
        return out;
    }

    function buildModal() {
        var existing = document.getElementById(MODAL_ID);
        if (existing) { els.veil = existing; return existing; }
        var veil = document.createElement("div");
        veil.id = MODAL_ID;
        veil.className = "ritual-veil";
        veil.setAttribute("hidden", "");
        veil.innerHTML =
            '<div class="ritual-backdrop" data-ritual-close="1"></div>'
            + '<section class="ritual-card" role="dialog" aria-modal="true" aria-labelledby="ritual-title" aria-describedby="ritual-sub" tabindex="-1">'
            +   '<div class="ritual-glow" aria-hidden="true"></div>'
            +   '<header class="ritual-head">'
            +       '<div class="ritual-head-main">'
            +           '<div class="ritual-kicker"><span class="ritual-kicker-dot" aria-hidden="true"></span>Вечерний ритуал</div>'
            +           '<h2 class="ritual-title" id="ritual-title">Итоги дня</h2>'
            +           '<p class="ritual-sub" id="ritual-sub">' + dateLine(new Date()) + '</p>'
            +       '</div>'
            +       '<button type="button" class="ritual-close" id="ritual-close" data-ritual-close="1" aria-label="Закрыть ритуал">' + CLOSE_SVG + '</button>'
            +   '</header>'
            +   '<div class="ritual-steps" id="ritual-steps" aria-hidden="true">'
            +       '<i class="ritual-step-dot is-on"></i><i class="ritual-step-dot"></i><i class="ritual-step-dot"></i>'
            +   '</div>'
            +   '<div class="ritual-body" id="ritual-body">'
            +       '<div class="ritual-lock" id="ritual-lock" hidden>'
            +           '<div class="ritual-lock-ico" aria-hidden="true">' + MOON_SVG + '</div>'
            +           '<p class="ritual-lock-text" id="ritual-lock-text">Итоги дня можно подвести вечером, после 18:00</p>'
            +           '<p class="ritual-lock-note" id="ritual-lock-note"></p>'
            +           '<p class="ritual-lock-last" id="ritual-lock-last" hidden></p>'
            +       '</div>'
            +       '<div class="ritual-step" data-step="1">'
            +           '<h3 class="ritual-q">Что получилось сегодня?</h3>'
            +           '<p class="ritual-hint">Пусть даже мелочь — она тоже считается.</p>'
            +           '<div class="ritual-field">'
            +               '<textarea id="ritual-good" class="ritual-ta" rows="3" maxlength="' + TEXT_MAX + '" placeholder="Например: дочитал главу, выспался, сказал «нет» лишнему…" autocomplete="off" spellcheck="false"></textarea>'
            +               '<span class="ritual-count" id="ritual-good-count">0 / ' + TEXT_MAX + '</span>'
            +           '</div>'
            +       '</div>'
            +       '<div class="ritual-step" data-step="2" hidden>'
            +           '<h3 class="ritual-q">Что мешало и что унести в завтра?</h3>'
            +           '<p class="ritual-hint">Без самокритики: просто честно, что сбило ритм.</p>'
            +           '<div class="ritual-field">'
            +               '<textarea id="ritual-hard" class="ritual-ta" rows="3" maxlength="' + TEXT_MAX + '" placeholder="Например: поздно лёг, залип в телефоне; завтра — лечь до 23:30…" autocomplete="off" spellcheck="false"></textarea>'
            +               '<span class="ritual-count" id="ritual-hard-count">0 / ' + TEXT_MAX + '</span>'
            +           '</div>'
            +       '</div>'
            +       '<div class="ritual-step" data-step="3" hidden>'
            +           '<h3 class="ritual-q">С каким настроением заканчиваешь день?</h3>'
            +           '<p class="ritual-hint">Первое, что откликается, — обычно самое честное.</p>'
            +           '<div class="ritual-chips" id="ritual-mood" role="group" aria-label="Настроение от 1 до 5">' + chipsHtml("mood", MOOD_ITEMS) + '</div>'
            +           '<h3 class="ritual-q ritual-q-2">Сколько сил осталось?</h3>'
            +           '<div class="ritual-chips ritual-chips-energy" id="ritual-energy" role="group" aria-label="Энергия от 1 до 5">' + chipsHtml("energy", ENERGY_ITEMS) + '</div>'
            +           '<p class="ritual-save-hint" id="ritual-save-hint">Выбери настроение — и можно сохранять.</p>'
            +       '</div>'
            +       '<div class="ritual-done" id="ritual-done" hidden>'
            +           '<div class="ritual-done-ico" aria-hidden="true">' + CHECK_SVG + '</div>'
            +           '<h3 class="ritual-done-title">Итоги сохранены</h3>'
            +           '<p class="ritual-done-text">Запись уже в дневнике, настроение — в графике. Спокойного вечера.</p>'
            +           '<p class="ritual-done-meta" id="ritual-done-meta"></p>'
            +       '</div>'
            +   '</div>'
            +   '<footer class="ritual-foot" id="ritual-foot">'
            +       '<button type="button" class="ritual-btn ritual-btn-ghost" data-ritual-act="back" hidden>Назад</button>'
            +       '<button type="button" class="ritual-btn ritual-btn-main" data-ritual-act="next">Далее</button>'
            +       '<button type="button" class="ritual-btn ritual-btn-main" data-ritual-act="save" hidden disabled>Сохранить итоги</button>'
            +   '</footer>'
            + '</section>';
        document.body.appendChild(veil);
        els.veil = veil;
        return veil;
    }

    function collectEls() {
        var veil = els.veil || document.getElementById(MODAL_ID);
        if (!veil) return;
        els.veil = veil;
        els.card = veil.querySelector(".ritual-card");
        els.backdrop = veil.querySelector(".ritual-backdrop");
        els.stepsBox = el("ritual-steps");
        els.good = el("ritual-good");
        els.hard = el("ritual-hard");
        els.goodCount = el("ritual-good-count");
        els.hardCount = el("ritual-hard-count");
        els.moodBox = el("ritual-mood");
        els.energyBox = el("ritual-energy");
        els.hint = el("ritual-save-hint");
        els.lock = el("ritual-lock");
        els.lockText = el("ritual-lock-text");
        els.lockNote = el("ritual-lock-note");
        els.lockLast = el("ritual-lock-last");
        els.done = el("ritual-done");
        els.doneMeta = el("ritual-done-meta");
        els.foot = el("ritual-foot");
        els.back = veil.querySelector('[data-ritual-act="back"]');
        els.next = veil.querySelector('[data-ritual-act="next"]');
        els.save = veil.querySelector('[data-ritual-act="save"]');
    }

    function bindModal() {
        var veil = els.veil;
        if (!veil || veil.__ritualBound) return;
        veil.__ritualBound = true;
        collectEls();
        veil.addEventListener("click", function (ev) {
            var t = ev.target;
            var guard = 0;
            while (t && t !== veil && guard < 8) {
                if (t.getAttribute && t.getAttribute("data-ritual-close") === "1") {
                    if (ev.preventDefault) ev.preventDefault();
                    close(true);
                    return;
                }
                t = t.parentNode;
                guard++;
            }
        });
        els.card.addEventListener("click", function (ev) {
            var t = ev.target;
            var guard = 0;
            while (t && t !== els.card && guard < 8) {
                var act = t.getAttribute ? t.getAttribute("data-ritual-act") : null;
                if (act) {
                    if (ev.preventDefault) ev.preventDefault();
                    if (act === "back") { if (ui.step > 1) setStep(ui.step - 1); }
                    else if (act === "next") { if (ui.step < 3) setStep(ui.step + 1); }
                    else if (act === "save") { saveRitual(); }
                    return;
                }
                t = t.parentNode;
                guard++;
            }
        });
        if (els.moodBox) els.moodBox.addEventListener("click", onChipClick);
        if (els.energyBox) els.energyBox.addEventListener("click", onChipClick);
        if (els.good) els.good.addEventListener("input", updateCounts);
        if (els.hard) els.hard.addEventListener("input", updateCounts);
    }

    function onChipClick(ev) {
        var t = ev.target;
        var guard = 0;
        while (t && t !== ev.currentTarget && guard < 6) {
            if (t.getAttribute && (t.getAttribute("data-mood") !== null || t.getAttribute("data-energy") !== null)) break;
            t = t.parentNode;
            guard++;
        }
        if (!t || t === ev.currentTarget || !t.getAttribute) return;
        var mv = t.getAttribute("data-mood");
        var evv = t.getAttribute("data-energy");
        if (mv !== null) {
            var m = parseInt(mv, 10);
            if (!isFinite(m)) return;
            ui.mood = (ui.mood === m) ? null : m;
            updateChips();
        } else if (evv !== null) {
            var e = parseInt(evv, 10);
            if (!isFinite(e)) return;
            ui.energy = (ui.energy === e) ? null : e;
            updateChips();
        }
    }

    function updateCounts() {
        if (els.goodCount && els.good) els.goodCount.textContent = els.good.value.length + " / " + TEXT_MAX;
        if (els.hardCount && els.hard) els.hardCount.textContent = els.hard.value.length + " / " + TEXT_MAX;
    }

    function updateChips() {
        var veil = els.veil;
        if (!veil) return;
        var i, btns, v, on;
        btns = veil.querySelectorAll("#ritual-mood .ritual-chip");
        for (i = 0; i < btns.length; i++) {
            v = parseInt(btns[i].getAttribute("data-mood"), 10);
            on = ui.mood === v;
            btns[i].classList.toggle("is-on", on);
            btns[i].setAttribute("aria-pressed", on ? "true" : "false");
        }
        btns = veil.querySelectorAll("#ritual-energy .ritual-chip");
        for (i = 0; i < btns.length; i++) {
            v = parseInt(btns[i].getAttribute("data-energy"), 10);
            on = ui.energy === v;
            btns[i].classList.toggle("is-on", on);
            btns[i].setAttribute("aria-pressed", on ? "true" : "false");
        }
        updateStepUi();
    }

    function updateDots() {
        var veil = els.veil;
        if (!veil) return;
        var dots = veil.querySelectorAll(".ritual-step-dot");
        for (var i = 0; i < dots.length; i++) {
            var n = i + 1;
            dots[i].classList.toggle("is-on", n === ui.step);
            dots[i].classList.toggle("is-pass", n < ui.step);
        }
    }

    function updateStepUi() {
        if (!els.veil) return;
        var form = ui.view === "form";
        var showFoot = form;
        if (els.foot) els.foot.style.display = showFoot ? "" : "none";
        if (els.stepsBox) els.stepsBox.style.display = showFoot ? "" : "none";
        if (els.back) {
            if (form && ui.step > 1) els.back.removeAttribute("hidden");
            else els.back.setAttribute("hidden", "");
        }
        if (els.next) {
            if (form && ui.step < 3) els.next.removeAttribute("hidden");
            else els.next.setAttribute("hidden", "");
        }
        if (els.save) {
            if (form && ui.step === 3) els.save.removeAttribute("hidden");
            else els.save.setAttribute("hidden", "");
            if (ui.mood === null) els.save.setAttribute("disabled", "");
            else els.save.removeAttribute("disabled");
            els.save.textContent = ui.saving ? "Сохраняю…" : "Сохранить итоги";
        }
        if (els.hint) {
            if (ui.mood === null) els.hint.textContent = "Выбери настроение — и можно сохранять.";
            else if (ui.energy === null) els.hint.textContent = "Энергию можно не указывать — но с ней динамика точнее.";
            else els.hint.textContent = "Готово — сохрани итоги, и день закрыт.";
        }
    }

    function setStep(n) {
        n = Math.max(1, Math.min(3, n | 0));
        ui.step = n;
        if (els.veil) {
            var steps = els.veil.querySelectorAll(".ritual-step");
            for (var i = 0; i < steps.length; i++) {
                var sn = parseInt(steps[i].getAttribute("data-step"), 10);
                if (sn === n) steps[i].removeAttribute("hidden");
                else steps[i].setAttribute("hidden", "");
            }
        }
        updateDots();
        updateStepUi();
    }

    function setView(v) {
        ui.view = (v === "done") ? "done" : "form";
        if (els.veil) {
            var steps = els.veil.querySelectorAll(".ritual-step");
            for (var i = 0; i < steps.length; i++) {
                if (ui.view === "done") steps[i].setAttribute("hidden", "");
                else if (parseInt(steps[i].getAttribute("data-step"), 10) === ui.step) steps[i].removeAttribute("hidden");
                else steps[i].setAttribute("hidden", "");
            }
        }
        if (els.done) {
            if (ui.view === "done") els.done.removeAttribute("hidden");
            else els.done.setAttribute("hidden", "");
        }
        updateStepUi();
    }

    function prefillForm(st, today) {
        var saved = savedToday(st, today);
        ui.good = saved.good;
        ui.hard = saved.hard;
        ui.mood = saved.mood;
        ui.energy = saved.energy;
        if (els.good) els.good.value = saved.good;
        if (els.hard) els.hard.value = saved.hard;
        updateCounts();
        updateChips();
        updateStepUi();
    }

    function setFormDisabled(disabled) {
        if (els.good) els.good.disabled = !!disabled;
        if (els.hard) els.hard.disabled = !!disabled;
        var veil = els.veil;
        if (!veil) return;
        var chips = veil.querySelectorAll(".ritual-chip");
        for (var i = 0; i < chips.length; i++) chips[i].disabled = !!disabled;
    }

    /* Днём запись закрыта: показываем сообщение, поля/кнопки недоступны,
       последняя сохранённая запись остаётся на месте. Вечером (18:00)
       модалка сама переключается в форму. */
    function refreshLock(now) {
        now = now || new Date();
        var evening = isEvening(now);
        var wasLocked = ui.locked;
        ui.locked = !evening;
        if (ui.lockTimer) { clearTimeout(ui.lockTimer); ui.lockTimer = null; }
        var veil = els.veil;
        if (!evening && ui.open) {
            var ms = msUntilEvening(now);
            if (ms > 0) {
                ui.lockTimer = setTimeout(function () {
                    ui.lockTimer = null;
                    if (ui.open) refreshLock();
                }, Math.min(ms + 300, 2147483000));
            }
        }
        if (!veil) return;
        if (evening) {
            if (els.lock) els.lock.setAttribute("hidden", "");
            setFormDisabled(false);
            if (wasLocked) {
                var stU = rootState();
                if (stU) {
                    ui.step = 1;
                    prefillForm(stU, ritualIsoSafe());
                }
                setView("form");
                setStep(1);
                var subU = el("ritual-sub");
                if (subU) subU.textContent = dateLine(ritualDayDate(now));
            }
            updateStepUi();
            return;
        }
        /* утро/день — заблокировано */
        setFormDisabled(true);
        if (els.lock) els.lock.removeAttribute("hidden");
        if (els.lockText) els.lockText.textContent = "Итоги дня можно подвести вечером, после 18:00";
        if (els.lockNote) els.lockNote.textContent = lockNote(now);
        var steps = veil.querySelectorAll(".ritual-step");
        for (var i = 0; i < steps.length; i++) steps[i].setAttribute("hidden", "");
        if (els.done) els.done.setAttribute("hidden", "");
        if (els.stepsBox) els.stepsBox.style.display = "none";
        if (els.foot) els.foot.style.display = "none";
        /* Не теряем уже заполненное: последняя запись (за прошлый вечер)
           остаётся в полях (disabled) и показывается в замке. */
        var st = rootState();
        var er = ritualOf(st);
        var last = er ? obj(er.today) : null;
        if (last) {
            if (els.good) els.good.value = str(last.good).slice(0, TEXT_MAX);
            if (els.hard) els.hard.value = str(last.hard).slice(0, TEXT_MAX);
            if (els.goodCount) els.goodCount.textContent = els.good.value.length + " / " + TEXT_MAX;
            if (els.hardCount) els.hardCount.textContent = els.hard.value.length + " / " + TEXT_MAX;
            var parts = [];
            if (last.good) parts.push("Что получилось: " + str(last.good).slice(0, 140));
            if (last.hard) parts.push("Что мешало: " + str(last.hard).slice(0, 140));
            if (els.lockLast) {
                var ld = str(last.date);
                var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ld);
                els.lockLast.textContent = "Последняя запись" + (m ? " (" + m[3] + "." + m[2] + ")" : "")
                    + (parts.length ? ":\n" + parts.join("\n") : " сохранена.");
                els.lockLast.removeAttribute("hidden");
            }
        } else if (els.lockLast) {
            els.lockLast.setAttribute("hidden", "");
        }
    }

    function clearConfirm() {
        if (ui.confirmTimer) {
            clearTimeout(ui.confirmTimer);
            ui.confirmTimer = null;
        }
    }

    function onDocKey(ev) {
        if (!ui.open || !ev) return;
        var key = ev.key || "";
        var code = ev.keyCode || 0;
        if (key === "Escape" || key === "Esc" || code === 27) {
            if (ev.preventDefault) ev.preventDefault();
            if (ev.stopPropagation) ev.stopPropagation();
            close(true);
            return;
        }
        if (key === "Tab" || code === 9) {
            var card = els.card;
            if (!card) return;
            var all = card.querySelectorAll('button, textarea, [href], [tabindex]:not([tabindex="-1"])');
            var list = [];
            for (var i = 0; i < all.length; i++) {
                var node = all[i];
                if (node.disabled || node.getAttribute("hidden") !== null) continue;
                if (!node.getClientRects || node.getClientRects().length === 0) continue;
                list.push(node);
            }
            if (!list.length) return;
            var first = list[0], last = list[list.length - 1];
            var active = document.activeElement;
            var inside = !!(active && card.contains(active));
            if (ev.shiftKey) {
                if (!inside || active === first) { if (ev.preventDefault) ev.preventDefault(); last.focus(); }
            } else {
                if (!inside || active === last) { if (ev.preventDefault) ev.preventDefault(); first.focus(); }
            }
        }
    }

    /* ---------------- сохранение ---------------- */

    function cleanAnswer(v) {
        return String(v == null ? "" : v)
            .replace(/\r\n?/g, "\n")
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
            .replace(/[ \t]+\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim()
            .slice(0, TEXT_MAX);
    }

    function composeBlock(good, hard) {
        return "Итоги дня\n\nЧто получилось:\n" + (good || "—")
            + "\n\nЧто мешало и что унести в завтра:\n" + (hard || "—");
    }

    /* Вливает блок итогов в текст дневника: старую версию блока заменяет,
       чужой текст пользователя сохраняет, длинный текст подрезает,
       чтобы уложиться в DIARY_MAX (2000) символов дневника. */
    function mergeDiaryText(base, block, prev, today) {
        var text = String(base == null ? "" : base);
        var prevBlock = "";
        if (prev && prev.date === today) prevBlock = composeBlock(prev.good, prev.hard);
        if (prevBlock && text.indexOf(prevBlock) >= 0) {
            var replaced = text.replace(prevBlock, function () { return block; });
            if (replaced.length <= DIARY_MAX) return replaced;
            /* старый текст вокруг блока слишком длинный — режем его начало */
            return replaced.slice(replaced.length - DIARY_MAX);
        }
        if (text.indexOf(block) >= 0) {
            return text.length <= DIARY_MAX ? text : text.slice(text.length - DIARY_MAX);
        }
        var rest = text.replace(/\s+$/, "");
        if (!rest) return block.slice(0, DIARY_MAX);
        var merged = rest + "\n\n" + block;
        if (merged.length <= DIARY_MAX) return merged;
        var room = DIARY_MAX - block.length - 2;
        if (room < 20) return block.slice(0, DIARY_MAX);
        var cut = rest.slice(0, room).replace(/\s+$/, "");
        return (cut ? cut + "\n\n" : "") + block;
    }

    function mergeTags(existingTags) {
        var out = [], seen = {};
        var raw = Array.isArray(existingTags) ? existingTags : [];
        var i, t;
        for (i = 0; i < raw.length; i++) {
            t = String(raw[i] == null ? "" : raw[i]).replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, 24);
            if (!t || seen[t.toLowerCase()]) continue;
            seen[t.toLowerCase()] = true;
            out.push(t);
        }
        if (!seen["итоги дня"]) {
            if (out.length >= 8) out = out.slice(0, 7);
            out.push("итоги дня");
        }
        return out;
    }

    function diaryEntryFor(st, date) {
        var list = (st && Array.isArray(st.diary)) ? st.diary : [];
        for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].date === date) return list[i];
        }
        return null;
    }

    function flushDiaryIfLoaded() {
        try {
            if (window.__DIARY && typeof window.__DIARY.flush === "function") window.__DIARY.flush();
        } catch (e) { /* не критично */ }
    }

    /* Пишем в state.diary через diary.js, если он уже загружен, иначе —
       напрямую в том же формате {date, text, mood, tags, createdAt}. */
    function writeDiaryEntry(st, today, merged, tags) {
        var api = window.__DIARY;
        if (api && typeof api.upsertEntry === "function") {
            try {
                var e = api.upsertEntry(today, { text: merged, tags: tags });
                if (e) return e;
            } catch (e1) { /* падаём в прямую запись */ }
        }
        if (!Array.isArray(st.diary)) st.diary = [];
        var list = st.diary, entry = null, i;
        for (i = 0; i < list.length; i++) {
            if (list[i] && list[i].date === today) { entry = list[i]; break; }
        }
        if (!entry) {
            entry = { date: today, text: "", mood: null, tags: [], createdAt: new Date().toISOString().slice(0, 19) };
            list.push(entry);
        }
        entry.text = merged.slice(0, DIARY_MAX);
        entry.tags = tags;
        if (!entry.createdAt) entry.createdAt = new Date().toISOString().slice(0, 19);
        if (typeof entry.mood !== "number" || !isFinite(entry.mood)) entry.mood = null;
        list.sort(function (a, b) { return String(a.date) < String(b.date) ? -1 : (String(a.date) > String(b.date) ? 1 : 0); });
        return entry;
    }

    /* Настроение 1–5 → score 1–10 (mood.js), энергия 1–5 как есть.
       Чужую заметку/тревожность за сегодня сохраняем, если они уже были. */
    function writeMoodEntry(st, today, mood, energy) {
        var score = Math.max(1, Math.min(10, Math.round(Number(mood) * 2)));
        var en = (energy == null) ? null : Math.max(1, Math.min(5, Math.round(Number(energy))));
        var existing = null, i;
        var api = window.__MOOD;
        if (api && typeof api.entries === "function") {
            try {
                var list = api.entries() || [];
                for (i = 0; i < list.length; i++) {
                    if (list[i] && list[i].date === today) { existing = list[i]; break; }
                }
            } catch (e0) { /* читаем из state */ }
        }
        if (!existing) {
            var log = (st && Array.isArray(st.moodLog)) ? st.moodLog : [];
            for (i = 0; i < log.length; i++) {
                if (log[i] && log[i].date === today) { existing = log[i]; break; }
            }
        }
        var note = (existing && typeof existing.note === "string" && existing.note) ? existing.note : "Итоги дня";
        var anxiety = (existing && typeof existing.anxiety === "number" && isFinite(existing.anxiety)) ? existing.anxiety : null;
        if (api && typeof api.addForDate === "function") {
            try {
                api.addForDate(today, score, note, en, anxiety);
                return true;
            } catch (e1) { /* падаем в прямую запись */ }
        }
        if (!Array.isArray(st.moodLog)) st.moodLog = [];
        var arr = st.moodLog, idx = -1;
        for (i = 0; i < arr.length; i++) {
            if (arr[i] && arr[i].date === today) { idx = i; break; }
        }
        var rec = { date: today, score: score, note: note.slice(0, 200), energy: en, anxiety: anxiety };
        if (idx >= 0) arr[idx] = rec;
        else arr.push(rec);
        arr.sort(function (a, b) { return String(a.date) < String(b.date) ? -1 : (String(a.date) > String(b.date) ? 1 : 0); });
        if (arr.length > 1000) st.moodLog = arr.slice(arr.length - 1000);
        return true;
    }

    function refreshAfterSave() {
        try {
            if (window.__DIARY && typeof window.__DIARY.refresh === "function") window.__DIARY.refresh();
        } catch (e1) { /* тихо */ }
        try {
            if (window.__MOOD && typeof window.__MOOD.render === "function") window.__MOOD.render();
        } catch (e2) { /* тихо */ }
        try {
            if (typeof window.renderAll === "function") window.renderAll();
            else if (window.HomeModule && typeof window.HomeModule.render === "function") window.HomeModule.render();
        } catch (e3) { /* тихо */ }
        refreshFab();
    }

    function showToastSafe(msg) {
        try {
            if (typeof window.showToast === "function") { window.showToast(msg); return; }
        } catch (e) { /* тихо */ }
    }

    function showDone(mood, energy) {
        setView("done");
        var parts = [];
        if (mood != null) parts.push("Настроение " + mood + "/5");
        if (energy != null) parts.push("Энергия " + energy + "/5");
        if (els.doneMeta) els.doneMeta.textContent = parts.join(" · ");
        clearConfirm();
        ui.confirmTimer = setTimeout(function () {
            ui.confirmTimer = null;
            if (ui.open && ui.view === "done") close(false);
        }, CONFIRM_MS);
    }

    function saveRitual() {
        if (ui.saving || ui.view !== "form") return false;
        if (!isEvening()) {
            refreshLock();
            showToastSafe("Итоги дня можно подвести вечером, после 18:00");
            return false;
        }
        if (ui.mood == null) {
            if (els.save) els.save.setAttribute("disabled", "");
            return false;
        }
        var st = rootState();
        if (!st) {
            showToastSafe("Не получилось сохранить итоги. Попробуй ещё раз.");
            return false;
        }
        ui.saving = true;
        updateStepUi();
        try {
            var today = ritualIsoSafe();
            var good = cleanAnswer(els.good ? els.good.value : ui.good);
            var hard = cleanAnswer(els.hard ? els.hard.value : ui.hard);
            var mood = ui.mood;
            var energy = ui.energy;
            var prev = savedToday(st, today);

            flushDiaryIfLoaded();
            var existing = diaryEntryFor(st, today);
            var baseText = (existing && typeof existing.text === "string") ? existing.text : "";
            var block = composeBlock(good, hard);
            var merged = mergeDiaryText(baseText, block, prev, today);
            var tags = mergeTags(existing ? existing.tags : []);
            writeDiaryEntry(st, today, merged, tags);
            writeMoodEntry(st, today, mood, energy);

            var er = ensureRitual(st);
            var dates = doneDates(st);
            if (dates.indexOf(today) < 0) { dates.push(today); dates.sort(); }
            er.done_dates = dates.slice(-DONE_KEEP);
            er.last_done_at = new Date().toISOString();
            er.auto_opened_for = today;
            er.today = { date: today, good: good, hard: hard, mood: mood, energy: energy };

            saveNow();

            ui.good = good;
            ui.hard = hard;
            ui.saving = false;

            refreshAfterSave();
            showDone(mood, energy);
            return true;
        } catch (e) {
            ui.saving = false;
            updateStepUi();
            var msg = (e && e.message) ? String(e.message) : "";
            if (window.console && console.warn) { try { console.warn("[ritual] save:", msg); } catch (e2) { /* тихо */ } }
            showToastSafe("Не получилось сохранить итоги. Попробуй ещё раз.");
            return false;
        }
    }

    /* ---------------- открытие / закрытие ---------------- */

    function open() {
        if (ui.open) return true;
        var st = rootState();
        if (!st) return false;
        if (!window.state) window.state = st;
        var veil = buildModal();
        collectEls();
        bindModal();
        var now = new Date();
        var today = ritualIsoSafe();
        var evening = isEvening(now);

        /* Помечаем «сегодня уже показывали» — и при ручном открытии тоже,
           чтобы авто-показ не сработал поверх уже открытого ритуала.
           Днём ритуал не показываем (только сообщение), поэтому метку не
           ставим — вечером мягкий авто-показ сработает как обычно. */
        var er = ensureRitual(st);
        if (evening && er.auto_opened_for !== today) {
            er.auto_opened_for = today;
            saveNow();
        }

        clearConfirm();
        ui.open = true;
        ui.saving = false;
        ui.lastFocus = document.activeElement || null;
        ui.step = 1;
        ui.view = "form";
        ui.locked = !evening;
        if (evening) {
            prefillForm(st, today);
            setView("form");
            setStep(1);
        }

        var sub = el("ritual-sub");
        if (sub) sub.textContent = dateLine(ritualDayDate(now));

        if (veil) {
            veil.removeAttribute("hidden");
            veil.classList.add("is-open");
            veil.setAttribute("data-view", "form");
        }
        document.body.classList.add("ritual-open");
        document.addEventListener("keydown", onDocKey, true);
        refreshLock(now);
        refreshFab();

        if (evening) {
            setTimeout(function () {
                if (!ui.open || ui.locked || !els.good) return;
                try { els.good.focus({ preventScroll: true }); }
                catch (e1) { try { els.good.focus(); } catch (e2) { /* тихо */ } }
            }, 90);
        }
        return true;
    }

    function close(restoreFocus) {
        clearConfirm();
        if (ui.lockTimer) { clearTimeout(ui.lockTimer); ui.lockTimer = null; }
        if (!ui.open) return false;
        ui.open = false;
        ui.saving = false;
        ui.locked = false;
        ui.view = "form";
        var veil = els.veil || document.getElementById(MODAL_ID);
        if (veil) {
            veil.classList.remove("is-open");
            veil.setAttribute("hidden", "");
        }
        document.body.classList.remove("ritual-open");
        document.removeEventListener("keydown", onDocKey, true);
        if (restoreFocus !== false) {
            var f = ui.lastFocus;
            ui.lastFocus = null;
            if (f && typeof f.focus === "function" && document.contains(f)) {
                try { f.focus({ preventScroll: true }); } catch (e) { /* тихо */ }
            }
        }
        refreshFab();
        return true;
    }

    /* ---------------- авто-показ ---------------- */

    function autoTick() {
        ui.autoTimer = null;
        if (ui.open) return;
        if (canAutoOpen()) {
            ui.autoLeft = 0;
            open();
            return;
        }
        if (ui.autoLeft > 1 && !document.hidden) {
            ui.autoLeft--;
            ui.autoTimer = setTimeout(autoTick, AUTO_RETRY);
        } else {
            ui.autoLeft = 0;
        }
    }

    function registerAuto() {
        if (ui.autoTimer) { clearTimeout(ui.autoTimer); ui.autoTimer = null; }
        ui.autoLeft = 0;
        if (ui.open) return;
        if (document.hidden) return;
        if (autoOpenedToday() || isDoneToday() || !isAutoOpenTime()) return;
        if (!rootState()) return;
        ui.autoLeft = AUTO_TRIES;
        ui.autoTimer = setTimeout(autoTick, AUTO_DELAY);
    }

    /* Таймер на ближайшую границу: 04:00 (конец «позднего вечера»),
       18:00 (начало вечера) или полночь. */
    function scheduleTicks() {
        if (ui.dayTimer) { clearTimeout(ui.dayTimer); ui.dayTimer = null; }
        var now = new Date();
        var target;
        if (now.getHours() < LATE_UNTIL) {
            target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), LATE_UNTIL, 0, 5, 0);
        } else if (now.getHours() < EVENING_FROM) {
            target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), EVENING_FROM, 0, 5, 0);
        } else {
            target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5, 0);
        }
        var ms = target.getTime() - now.getTime();
        if (!isFinite(ms) || ms < 1000) ms = 1000;
        if (ms > 2147483000) ms = 2147483000;
        ui.dayTimer = setTimeout(function () {
            ui.dayTimer = null;
            refreshFab();
            registerAuto();
            scheduleTicks();
        }, ms);
    }

    function onVisibility() {
        if (document.hidden) {
            if (ui.autoTimer) { clearTimeout(ui.autoTimer); ui.autoTimer = null; }
            ui.autoLeft = 0;
            return;
        }
        refreshFab();
        if (ui.open) refreshLock();
        registerAuto();
        scheduleTicks();
    }

    function onWindowFocus() {
        refreshFab();
        if (ui.open) refreshLock();
        if (!ui.open && !document.hidden) registerAuto();
        scheduleTicks();
    }

    /* ---------------- инициализация ---------------- */

    function boot() {
        if (ui.booted) return;
        ui.booted = true;
        buildModal();
        bindModal();
        mountFab();
        refreshFab();
        scheduleTicks();
        registerAuto();
        document.addEventListener("visibilitychange", onVisibility);
        window.addEventListener("focus", onWindowFocus);
        /* Страховка: если #view-home появляется позже (или home.js
           перерисовывает hero) — FAB и состояние догоняют. */
        var delays = [0, 200, 500, 1000, 2000, 3500, 5500];
        for (var i = 0; i < delays.length; i++) {
            (function (delay) {
                setTimeout(function () {
                    if (!document.getElementById(FAB_ID)) mountFab();
                    refreshFab();
                }, delay);
            })(delays[i]);
        }
    }

    /* ---------------- публичный API ---------------- */

    function demo() {
        var st = rootState();
        if (st) {
            var er = ensureRitual(st);
            var today = ritualIsoSafe();
            var dates = doneDates(st);
            var out = [];
            for (var i = 0; i < dates.length; i++) if (dates[i] !== today) out.push(dates[i]);
            er.done_dates = out;
            er.auto_opened_for = "";
            if (er.today && er.today.date === today) { try { delete er.today; } catch (eD) { er.today = null; } }
            saveNow();
        }
        refreshFab();
        return open();
    }

    window.EveningRitual = {
        __ready: true,
        open: open,
        close: function () { return close(true); },
        isDoneToday: isDoneToday,
        isOpen: function () { return ui.open; },
        __demo: demo
    };

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
})();
