/* =====================================================================
   МОДУЛЬ planner/schedule — РАБОЧИЙ ГРАФИК.
   Учитывает работу в плане коуча и в «Сегодня» на главной.
   Хранит данные в state.schedule (синхронизируется с сервером как JSON):
     state.schedule = {
       enabled:    boolean,            — учитывать ли работу
       workDays:   [1,2,3,4,5],        — дни недели как Date#getDay: 0=вс, 1=пн, ... 6=сб
       start:      "09:00",            — начало смены
       end:        "18:00",            — конец смены
       commuteMin: 30,                 — дорога в одну сторону, минут (0–120)
        shift:      "fixed" | "flex" | "free"  — тип графика
        cycle: {                        — циклический график «N рабочих / M выходных»
            enabled: boolean,
            workDays: 2, restDays: 2,
            anchor: "YYYY-MM-DD"        — первый рабочий день цикла
        }
      }
   Если cycle.enabled, дни недели (workDays) не используются: рабочий/выходной
   день считается по (дата − anchor) mod (workDays + restDays), цикл продолжается
   и до якоря (отрицательная разница берётся по модулю).
   Публичный API: window.SynapseSchedule = { get, set, isWorkingDay, workWindow,
     freeHours, isWorkingNow, summary, onChange }.
   Секция «Рабочий график» добавляется в #modal-settings .modal-box
   идемпотентно при открытии настроек (обёртка открытия + рендер секции).
   ===================================================================== */
(function () {
    "use strict";

    var CACHE_KEY = "synapse_schedule_v1";
    var SECTION_ID = "schedule-settings-section";
    var DAY_SHORT = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
    var DAY_FULL = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];
    var DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];   /* показ: пн → вс */
    var SHIFTS = [
        { id: "fixed", ru: "ФИКСИРОВАННЫЙ", hint: "одно и то же время каждый рабочий день" },
        { id: "flex", ru: "ГИБКИЙ", hint: "время смены плавающее, план — после работы" },
        { id: "free", ru: "СВОБОДНЫЙ", hint: "рабочий день, время выбираешь сам" }
    ];

    var listeners = [];
    var refreshTimer = 0;
    var hooked = false;
    var settingsObserver = null;

    function safe(fn, dflt) { try { return fn(); } catch (e) { return dflt; } }
    function pad2(n) { n = Math.round(n); return n < 10 ? "0" + n : "" + n; }
    function esc(s) {
        return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }
    function clampInt(v, lo, hi, def) {
        v = Number(v);
        if (!isFinite(v)) return def;
        v = Math.round(v);
        return v < lo ? lo : v > hi ? hi : v;
    }
    function parseMin(v, def) {
        var m = /^(\d{1,2}):(\d{2})$/.exec(String(v == null ? "" : v).trim());
        if (!m) return def;
        var h = Number(m[1]), mi = Number(m[2]);
        if (!(h >= 0 && h <= 23 && mi >= 0 && mi <= 59)) return def;
        return h * 60 + mi;
    }
    function fmtMin(m) {
        m = clampInt(m, 0, 1439, 0);
        return pad2(Math.floor(m / 60)) + ":" + pad2(m % 60);
    }
    function dateKey(d) {
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }
    function parseDateKey(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v == null ? "" : v).trim());
        if (!m) return null;
        var y = Number(m[1]), mo = Number(m[2]), da = Number(m[3]);
        var d = new Date(y, mo - 1, da);
        if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
        return d;
    }
    function dayNumber(d) {
        return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
    }
    function defaultSchedule() {
        return {
            enabled: false, workDays: [1, 2, 3, 4, 5], start: "09:00", end: "18:00", commuteMin: 30, shift: "fixed",
            cycle: { enabled: false, workDays: 2, restDays: 2, anchor: dateKey(new Date()) }
        };
    }
    function normalize(raw) {
        var r = (raw && typeof raw === "object") ? raw : {};
        var days = [];
        var src = r.workDays;
        if (Object.prototype.toString.call(src) === "[object Array]") {
            for (var i = 0; i < src.length; i++) {
                var d = Number(src[i]);
                if (isFinite(d) && d >= 0 && d <= 6) {
                    d = Math.floor(d);
                    if (days.indexOf(d) < 0) days.push(d);
                }
            }
        } else {
            days = [1, 2, 3, 4, 5];
        }
        days.sort(function (a, b) { return a - b; });
        var start = parseMin(r.start, 540);
        var end = parseMin(r.end, 1080);
        if (end <= start) {
            if (start >= 1380) start = Math.max(0, end - 60); else end = Math.min(1439, start + 60);
            if (end <= start) { start = 0; end = 60; }
        }
        var shift = String(r.shift == null ? "fixed" : r.shift);
        if (shift !== "fixed" && shift !== "flex" && shift !== "free") shift = "fixed";
        var cr = (r.cycle && typeof r.cycle === "object") ? r.cycle : {};
        var anchorDate = parseDateKey(cr.anchor);
        var cycle = {
            enabled: !!cr.enabled,
            workDays: clampInt(cr.workDays == null ? 2 : cr.workDays, 1, 30, 2),
            restDays: clampInt(cr.restDays == null ? 2 : cr.restDays, 0, 30, 2),
            anchor: anchorDate ? dateKey(anchorDate) : dateKey(new Date())
        };
        return {
            enabled: !!r.enabled,
            workDays: days,
            start: fmtMin(start),
            end: fmtMin(end),
            commuteMin: clampInt(r.commuteMin == null ? 30 : r.commuteMin, 0, 120, 30),
            shift: shift,
            cycle: cycle
        };
    }
    function rootState() {
        try {
            if (window.state && typeof window.state === "object") return window.state;
            if (typeof state !== "undefined" && state && typeof state === "object") return state;
        } catch (e) {}
        return null;
    }
    function persistLocal() {
        safe(function () { localStorage.setItem(CACHE_KEY, JSON.stringify(get())); });
    }
    function hydrate() {
        var s = rootState();
        if (!s) return;
        if (s.schedule && typeof s.schedule === "object") { s.schedule = normalize(s.schedule); return; }
        var cached = safe(function () {
            var raw = localStorage.getItem(CACHE_KEY);
            return raw ? JSON.parse(raw) : null;
        }, null);
        if (cached && typeof cached === "object") s.schedule = normalize(cached);
    }

    /* ------------------------------ API ------------------------------ */

    function get() {
        var s = rootState();
        return normalize(s ? s.schedule : null);
    }
    function set(patch) {
        var cur = get();
        var p = (patch && typeof patch === "object") ? patch : {};
        var pCycle = (p.cycle && typeof p.cycle === "object") ? p.cycle : {};
        var merged = {
            enabled: ("enabled" in p) ? !!p.enabled : cur.enabled,
            workDays: ("workDays" in p) ? p.workDays : cur.workDays,
            start: ("start" in p) ? p.start : cur.start,
            end: ("end" in p) ? p.end : cur.end,
            commuteMin: ("commuteMin" in p) ? p.commuteMin : cur.commuteMin,
            shift: ("shift" in p) ? p.shift : cur.shift,
            cycle: {
                enabled: ("enabled" in pCycle) ? !!pCycle.enabled : cur.cycle.enabled,
                workDays: ("workDays" in pCycle) ? pCycle.workDays : cur.cycle.workDays,
                restDays: ("restDays" in pCycle) ? pCycle.restDays : cur.cycle.restDays,
                anchor: ("anchor" in pCycle) ? pCycle.anchor : cur.cycle.anchor
            }
        };
        var next = normalize(merged);
        var s = rootState();
        if (s) s.schedule = next;
        persistLocal();
        safe(function () { if (typeof window.saveState === "function") window.saveState(); });
        var sec = document.getElementById(SECTION_ID);
        if (sec) safe(function () { renderSettings(sec); });
        notify(next);
        return next;
    }
    function toDate(date) {
        if (date == null) return new Date();
        if (date instanceof Date) return date;
        if (typeof date === "number") return new Date(date);
        var str = String(date);
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
        if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        var d = new Date(str);
        return isNaN(d.getTime()) ? new Date() : d;
    }
    function isWorkingDay(date) {
        var c = get();
        if (!c.enabled) return false;
        var d = toDate(date);
        return dayIsWorking(c, d);
    }
    function dayIsWorking(c, d) {
        if (c.cycle && c.cycle.enabled) {
            var a = parseDateKey(c.cycle.anchor) || toDate(c.cycle.anchor);
            if (!a) return false;
            var period = c.cycle.workDays + c.cycle.restDays;
            if (period < 1) return true;
            var diff = dayNumber(d) - dayNumber(a);
            var idx = ((diff % period) + period) % period;
            return idx < c.cycle.workDays;
        }
        return c.workDays.indexOf(d.getDay()) >= 0;
    }
    function workWindow(date) {
        var c = get();
        if (!c.enabled) return null;
        var d = toDate(date);
        if (!dayIsWorking(c, d)) return null;
        if (c.shift === "free") return null;
        var startMin = parseMin(c.start, 540);
        var endMin = parseMin(c.end, 1080);
        return {
            start: c.start,
            end: c.end,
            startMin: startMin,
            endMin: endMin,
            commuteMin: c.commuteMin,
            leaveMin: Math.max(0, startMin - c.commuteMin),
            homeMin: Math.min(1439, endMin + c.commuteMin),
            shift: c.shift
        };
    }
    function freeHours(date) {
        var c = get();
        var d = toDate(date);
        if (!c.enabled) return [{ from: 0, to: 1439, label: "весь день" }];
        var win = workWindow(d);
        if (!win) {
            var isWorkFree = c.shift === "free" && dayIsWorking(c, d);
            return [{ from: 360, to: 1439, label: isWorkFree ? "свободный график" : "выходной" }];
        }
        var out = [];
        if (win.leaveMin > 360) out.push({ from: 360, to: win.leaveMin, label: "до работы" });
        if (win.homeMin < 1439) out.push({ from: win.homeMin, to: 1439, label: "после работы" });
        if (!out.length) out.push({ from: 0, to: 1439, label: "весь день" });
        return out;
    }
    function isWorkingNow(date) {
        var c = get();
        if (!c.enabled) return false;
        var d = toDate(date);
        if (!dayIsWorking(c, d)) return false;
        var win = workWindow(d);
        if (!win) return false;
        var nm = d.getHours() * 60 + d.getMinutes();
        return nm >= win.startMin && nm < win.endMin;
    }
    function summary(date) {
        var c = get();
        if (!c.enabled) return "";
        var isToday = date == null;
        var d = toDate(date);
        var pre = isToday ? "Сегодня " : (DAY_FULL[d.getDay()].charAt(0).toUpperCase() + DAY_FULL[d.getDay()].slice(1) + " — ");
        if (!dayIsWorking(c, d)) return pre + "выходной, можно дать себе больше";
        if (c.shift === "free") return pre + "рабочий день со свободным графиком, время выбираешь сам";
        var win = workWindow(d);
        if (!win) return "";
        var out = pre + "работа " + c.start + "–" + c.end;
        if (c.commuteMin > 0) out += " · дорога " + c.commuteMin + " мин";
        if (isToday) {
            var nm = d.getHours() * 60 + d.getMinutes();
            if (nm >= win.endMin) out += " · рабочий день позади, время для плана";
            else if (nm >= win.startMin) out += " · задачи после " + fmtMin(win.homeMin);
            else if (nm >= win.leaveMin) out += " · в пути, задачи после " + fmtMin(win.homeMin);
            else out += " · задачи до " + fmtMin(win.leaveMin) + " или после " + fmtMin(win.homeMin);
        } else {
            out += " · свободно до " + fmtMin(win.leaveMin) + " и после " + fmtMin(win.homeMin);
        }
        return out;
    }
    function onChange(cb) {
        if (typeof cb !== "function") return function () {};
        listeners.push(cb);
        return function () {
            var i = listeners.indexOf(cb);
            if (i >= 0) listeners.splice(i, 1);
        };
    }

    /* ------------------------------ обновление экранов ------------------------------ */

    function refreshNow() {
        safe(function () {
            if (window.Coach2Module && typeof window.Coach2Module.render === "function") window.Coach2Module.render();
        });
        safe(function () {
            if (window.HomeModule && typeof window.HomeModule.render === "function") window.HomeModule.render();
        });
    }
    function scheduleRefresh() {
        if (refreshTimer) return;
        refreshTimer = setTimeout(function () {
            refreshTimer = 0;
            refreshNow();
        }, 150);
    }
    function notify(next) {
        for (var i = 0; i < listeners.length; i++) {
            safe(function () { listeners[i](next); });
        }
        safe(function () {
            var ev;
            if (typeof window.CustomEvent === "function") ev = new CustomEvent("synapse:schedule", { detail: next });
            else { ev = document.createEvent("CustomEvent"); ev.initCustomEvent("synapse:schedule", false, false, next); }
            window.dispatchEvent(ev);
        });
        scheduleRefresh();
    }

    /* ------------------------------ секция в настройках ------------------------------ */

    function cssLink() {
        if (document.getElementById("planner-css")) return;
        var has = false;
        safe(function () {
            var links = document.querySelectorAll('link[rel="stylesheet"]');
            for (var i = 0; i < links.length; i++) {
                if (/css\/planner\.css/.test(links[i].getAttribute("href") || "")) { has = true; break; }
            }
        });
        if (has) return;
        var l = document.createElement("link");
        l.id = "planner-css";
        l.rel = "stylesheet";
        l.href = "css/planner.css";
        (document.head || document.documentElement).appendChild(l);
    }

    function panelHtml(c) {
        var on = !!c.enabled;
        var html = "";
        html += '<div class="sch-head">';
        html += '<span class="sch-title">РАБОЧИЙ ГРАФИК</span>';
        html += '<button type="button" class="sch-toggle' + (on ? " on" : "") + '" id="sch-enabled" aria-pressed="' + (on ? "true" : "false") + '">' + (on ? "ВКЛ" : "ВЫКЛ") + '</button>';
        html += '</div>';
        html += '<div class="sch-sub">Учитывать работу в плане коуча и в «Сегодня» на главной: до и после смены, без перегруза.</div>';
        html += '<div class="sch-body' + (on ? "" : " sch-off") + '">';
        html += '<div class="sch-lbl">ГРАФИК</div><div class="sch-shifts">';
        html += '<button type="button" class="sch-shift' + (!c.cycle.enabled ? " on" : "") + '" data-sch-mode="week">ПО ДНЯМ НЕДЕЛИ</button>';
        html += '<button type="button" class="sch-shift' + (c.cycle.enabled ? " on" : "") + '" data-sch-mode="cycle">ЦИКЛ (N ЧЕРЕЗ M)</button>';
        html += '</div>';
        if (c.cycle.enabled) {
            html += '<div class="sch-grid sch-cycle-grid">';
            html += '<div><div class="sch-lbl">РАБОЧИХ ДНЕЙ ПОДРЯД (N)</div><input type="number" inputmode="numeric" class="sch-time" id="sch-cycle-work" min="1" max="30" step="1" value="' + c.cycle.workDays + '"></div>';
            html += '<div><div class="sch-lbl">ВЫХОДНЫХ ПОДРЯД (M)</div><input type="number" inputmode="numeric" class="sch-time" id="sch-cycle-rest" min="0" max="30" step="1" value="' + c.cycle.restDays + '"></div>';
            html += '</div>';
            html += '<div class="sch-lbl">СТАРТ ЦИКЛА — ПЕРВЫЙ РАБОЧИЙ ДЕНЬ</div>';
            html += '<input type="date" class="sch-time" id="sch-cycle-anchor" value="' + esc(c.cycle.anchor) + '">';
            html += '<div class="sch-cycle-hint">Цикл ' + c.cycle.workDays + ' через ' + c.cycle.restDays + ': дни считаются от даты старта и повторяются. Например, 2/2 — два рабочих дня, затем два выходных.</div>';
        } else {
            html += '<div class="sch-lbl">РАБОЧИЕ ДНИ</div><div class="sch-days">';
            for (var i = 0; i < DAY_ORDER.length; i++) {
                var d = DAY_ORDER[i];
                var sel = c.workDays.indexOf(d) >= 0;
                html += '<button type="button" class="sch-day' + (sel ? " on" : "") + '" data-sch-day="' + d + '" aria-pressed="' + (sel ? "true" : "false") + '">' + DAY_SHORT[d] + '</button>';
            }
            html += '</div>';
        }
        html += '<div class="sch-grid">';
        html += '<div><div class="sch-lbl">НАЧАЛО СМЕНЫ</div><input type="time" class="sch-time" id="sch-start" value="' + esc(c.start) + '"></div>';
        html += '<div><div class="sch-lbl">КОНЕЦ СМЕНЫ</div><input type="time" class="sch-time" id="sch-end" value="' + esc(c.end) + '"></div>';
        html += '</div>';
        html += '<div class="sch-lbl">ДОРОГА В ОДНУ СТОРОНУ, МИН: <span id="sch-commute-v" class="sch-num">' + c.commuteMin + '</span></div>';
        html += '<input type="range" class="sch-range" id="sch-commute" min="0" max="120" step="5" value="' + c.commuteMin + '">';
        html += '<div class="sch-lbl">ТИП ГРАФИКА</div><div class="sch-shifts">';
        for (var j = 0; j < SHIFTS.length; j++) {
            var sh = SHIFTS[j];
            html += '<button type="button" class="sch-shift' + (c.shift === sh.id ? " on" : "") + '" data-sch-shift="' + sh.id + '" title="' + esc(sh.hint) + '">' + sh.ru + '</button>';
        }
        html += '</div>';
        html += '<div class="sch-hint" id="sch-hint">' + esc(summary()) + '</div>';
        html += '</div>';
        return html;
    }

    function renderSettings(sec) {
        if (!sec) return;
        sec.innerHTML = panelHtml(get());
    }

    function onSecClick(e) {
        var t = e && e.target;
        if (!t || typeof t.closest !== "function") return;
        var sec = document.getElementById(SECTION_ID);
        if (!sec) return;
        var en = t.closest("#sch-enabled");
        if (en) {
            var cur = get();
            set({ enabled: !cur.enabled });
            renderSettings(sec);
            return;
        }
        var modeBtn = t.closest("[data-sch-mode]");
        if (modeBtn) {
            var mode = modeBtn.getAttribute("data-sch-mode");
            if (mode === "week" || mode === "cycle") {
                set({ cycle: { enabled: mode === "cycle" } });
                renderSettings(sec);
                return;
            }
        }
        var dayBtn = t.closest("[data-sch-day]");
        if (dayBtn) {
            var day = Number(dayBtn.getAttribute("data-sch-day"));
            var cur2 = get();
            var days = cur2.workDays.slice();
            var i = days.indexOf(day);
            if (i >= 0) days.splice(i, 1); else days.push(day);
            set({ workDays: days });
            renderSettings(sec);
            return;
        }
        var shBtn = t.closest("[data-sch-shift]");
        if (shBtn) {
            var id = shBtn.getAttribute("data-sch-shift");
            if (id === "fixed" || id === "flex" || id === "free") {
                set({ shift: id });
                renderSettings(sec);
            }
        }
    }

    function onSecChange(e) {
        var t = e && e.target;
        if (!t || !t.id) return;
        var sec = document.getElementById(SECTION_ID);
        if (t.id === "sch-start") { set({ start: t.value }); renderSettings(sec); }
        else if (t.id === "sch-end") { set({ end: t.value }); renderSettings(sec); }
        else if (t.id === "sch-commute") { set({ commuteMin: t.value }); renderSettings(sec); }
        else if (t.id === "sch-cycle-work") { set({ cycle: { workDays: clampInt(t.value, 1, 30, 2) } }); renderSettings(sec); }
        else if (t.id === "sch-cycle-rest") { set({ cycle: { restDays: clampInt(t.value, 0, 30, 2) } }); renderSettings(sec); }
        else if (t.id === "sch-cycle-anchor") {
            if (parseDateKey(t.value)) set({ cycle: { anchor: t.value } });
            renderSettings(sec);
        }
    }
    function onSecInput(e) {
        var t = e && e.target;
        if (!t || t.id !== "sch-commute") return;
        var lbl = document.getElementById("sch-commute-v");
        if (lbl) lbl.textContent = String(clampInt(t.value, 0, 120, 30));
    }

    function ensureSettingsSection() {
        var modal = document.getElementById("modal-settings");
        if (!modal) return null;
        var existing = document.getElementById(SECTION_ID);
        if (existing) { renderSettings(existing); return existing; }
        var box = modal.querySelector(".modal-box") || modal;
        var sec = document.createElement("div");
        sec.id = SECTION_ID;
        sec.className = "sch-panel";
        var reset = null;
        safe(function () { reset = box.querySelector('button[onclick*="resetProgress"]'); });
        if (reset && reset.parentNode) reset.parentNode.insertBefore(sec, reset);
        else box.appendChild(sec);
        sec.addEventListener("click", onSecClick, false);
        sec.addEventListener("change", onSecChange, false);
        sec.addEventListener("input", onSecInput, false);
        renderSettings(sec);
        return sec;
    }

    function hookSettings() {
        if (typeof window.openSettings !== "function" || window.openSettings.__plannerWrapped) return;
        var orig = window.openSettings;
        var wrapped = function () {
            var res = orig.apply(this, arguments);
            safe(function () { ensureSettingsSection(); });
            return res;
        };
        wrapped.__plannerWrapped = true;
        window.openSettings = wrapped;
        hooked = true;
    }

    /* ------------------------------ инициализация ------------------------------ */

    function init() {
        cssLink();
        hydrate();
        hookSettings();
        ensureSettingsSection();
        safe(function () {
            var modal = document.getElementById("modal-settings");
            if (modal && typeof MutationObserver === "function" && !settingsObserver) {
                settingsObserver = new MutationObserver(function () {
                    if (modal.classList && modal.classList.contains("open")) safe(function () { ensureSettingsSection(); });
                });
                settingsObserver.observe(modal, { attributes: true, attributeFilter: ["class"] });
            }
        });
        /* Обновить экраны после загрузки, чтобы строка графика появилась сразу. */
        scheduleRefresh();
        safe(function () {
            var arr = window.__APP_MODULES_LIST;
            if (Object.prototype.toString.call(arr) === "[object Array]" && arr.indexOf("schedule") < 0) arr.push("schedule");
        });
        window.scheduleModule = { render: function () { safe(function () { ensureSettingsSection(); }); } };
    }

    window.SynapseSchedule = {
        get: get,
        set: set,
        isWorkingDay: isWorkingDay,
        workWindow: workWindow,
        freeHours: freeHours,
        isWorkingNow: isWorkingNow,
        summary: summary,
        onChange: onChange,
        /* дополнительно: без записи в state */
        normalize: normalize,
        days: function () { return { short: DAY_SHORT.slice(), full: DAY_FULL.slice(), order: DAY_ORDER.slice() }; },
        enabled: function () { return !!get().enabled; }
    };

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();
