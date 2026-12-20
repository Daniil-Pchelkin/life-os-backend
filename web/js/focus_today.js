/* ============================================================
   focus_today.js — «Только главное» + карточка «Главное на сегодня»
   ------------------------------------------------------------
   Первый слайс трёх ежедневных контуров:
     • утро  — до 3 главных дел на сегодня прямо на «Сегодня»;
     • день  — быстрая отметка выполнения (тот же manual-план коуча);
     • вечер — переход к существующим «Итогам дня» (EveningRitual).

   Источник данных — только реальное состояние приложения:
     state.modules.coach2.manual  (план дня, тот же, что в коуче),
     state.sleepLog / state.moodLog (сегодняшние записи),
     state.modules.onboarding     (ответы знакомства → первый шаг).
   Никаких демо-данных и дублирующего хранилища задач.

   Режим «Только главное» хранится в localStorage:
     synapse_focus_mode_v1 = "1" | "0"  (по умолчанию выключен).
   «Первый день» после знакомства — в localStorage:
     synapse_first_day_v1 = { src, added, at } (привязка к completedAt).

   Публичный API: window.FocusToday
   Плюс window.focus_todayModule.render() вызывается из renderAll()
   (модуль добавлен в CORE_MODULES в index.html).
   ============================================================ */
(function () {
    "use strict";

    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (window.focus_todayModule && window.focus_todayModule.__ready) return;

    var LS_FOCUS = "synapse_focus_mode_v1";
    var LS_FIRST = "synapse_first_day_v1";
    var STYLE_ID = "ft-css";
    var CARD_ID = "ft-today";
    var SETTINGS_BTN = "sw-focus-mode";
    var MAX_VISIBLE = 3;
    var MAX_TITLE = 140;

    var ui = { pending: false, bound: false, booted: false, retries: 0 };

    /* ---------------- УТИЛИТЫ ---------------- */

    function byId(id) {
        try { return document.getElementById(id); } catch (e) { return null; }
    }

    function obj(v) { return v && typeof v === "object" && !Array.isArray(v); }

    function clean(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }

    function cut(s, n) {
        s = String(s == null ? "" : s);
        if (s.length <= n) return s;
        return s.slice(0, n - 1).replace(/\s+$/, "") + "…";
    }

    function esc(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function st() {
        try { return (typeof window.state !== "undefined" && obj(window.state)) ? window.state : null; } catch (e) { return null; }
    }

    function toast(msg) {
        try { if (typeof window.showToast === "function") window.showToast(msg); } catch (e) { /* тихо */ }
    }

    function pad2(n) { return (n < 10 ? "0" : "") + n; }

    function todayIso() {
        var d = new Date();
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    function todayKey() {
        var d = new Date();
        return pad2(d.getDate()) + "." + pad2(d.getMonth() + 1) + "." + d.getFullYear();
    }

    /* Приводим дату записи к YYYY-MM-DD (сон пишется как ДД.ММ.ГГГГ, настроение — как YYYY-MM-DD). */
    function isoOf(raw) {
        var s = String(raw == null ? "" : raw).trim();
        var m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s);
        if (m) return m[3] + "-" + m[2] + "-" + m[1];
        m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
        if (m) return m[1] + "-" + m[2] + "-" + m[3];
        return "";
    }

    /* ---------------- РЕЖИМ «ТОЛЬКО ГЛАВНОЕ» ---------------- */

    function readFocus() {
        try { return window.localStorage.getItem(LS_FOCUS) === "1"; } catch (e) { return false; }
    }

    function writeFocus(on) {
        try { window.localStorage.setItem(LS_FOCUS, on ? "1" : "0"); } catch (e) { /* приватный режим — живём в памяти до перезагрузки */ }
    }

    function syncRootAttr(on) {
        try {
            var root = document.documentElement;
            if (!root) return;
            if (on) root.setAttribute("data-focus-mode", "1");
            else root.removeAttribute("data-focus-mode");
        } catch (e) { /* тихо */ }
    }

    function syncSettingsButton(on) {
        var b = byId(SETTINGS_BTN);
        if (!b) return;
        var label = on ? "ВКЛ" : "ВЫКЛ";
        if (b.textContent !== label) b.textContent = label;
        try { b.classList.toggle("active", on); } catch (e) { /* тихо */ }
        b.setAttribute("aria-pressed", on ? "true" : "false");
    }

    function applyFocus() {
        var on = readFocus();
        syncRootAttr(on);
        syncSettingsButton(on);
        render();
    }

    function setFocus(on) {
        on = on === true;
        if (readFocus() === on) { applyFocus(); return on; }
        writeFocus(on);
        applyFocus();
        toast(on ? "РЕЖИМ «ТОЛЬКО ГЛАВНОЕ» ВКЛЮЧЁН" : "ОБЫЧНЫЙ ВИД ВКЛЮЧЁН");
        return on;
    }

    function toggleFocus() { return setFocus(!readFocus()); }

    /* ---------------- ДАННЫЕ — ТОЛЬКО РЕАЛЬНОЕ СОСТОЯНИЕ ---------------- */

    /* План дня из state.modules.coach2.manual (тот же список, что в коуче). */
    function planInfo() {
        var out = { total: 0, done: 0, tasks: [], undone: [] };
        var s = st();
        var m = s && s.modules;
        var b = m && obj(m.coach2) ? m.coach2 : null;
        if (!b) return out;
        /* План привязан к дате: вчерашний не показываем как сегодняшний. */
        if (isoOf(b.date) !== todayIso()) return out;
        var list = Array.isArray(b.manual) ? b.manual : [];
        for (var i = 0; i < list.length; i++) {
            var t = list[i];
            if (!obj(t)) continue;
            var title = clean(t.title);
            if (!title) continue;
            var task = {
                id: String(t.id == null ? "" : t.id),
                title: title,
                time: clean(t.time),
                dur: Number(t.dur) > 0 ? Number(t.dur) : 0,
                done: t.done === true
            };
            out.tasks.push(task);
            if (task.done) out.done++;
            else out.undone.push(task);
        }
        out.total = out.tasks.length;
        return out;
    }

    /* Сон за сегодня (запись текущей даты в state.sleepLog). */
    function sleepToday() {
        var s = st();
        var log = s && Array.isArray(s.sleepLog) ? s.sleepLog : [];
        var iso = todayIso();
        for (var i = 0; i < log.length; i++) {
            var e = log[i];
            if (!obj(e)) continue;
            if (isoOf(e.date) !== iso) continue;
            var h = Number(e.hours);
            if (isFinite(h) && h > 0 && h <= 24) {
                return { hours: Math.round(h * 10) / 10, quality: Number(e.quality) || 0 };
            }
            return null;
        }
        return null;
    }

    /* Настроение за сегодня (запись текущей даты в state.moodLog). */
    function moodToday() {
        var s = st();
        var log = s && Array.isArray(s.moodLog) ? s.moodLog : [];
        var iso = todayIso();
        for (var i = 0; i < log.length; i++) {
            var e = log[i];
            if (!obj(e)) continue;
            if (isoOf(e.date) !== iso) continue;
            var sc = Number(e.score);
            if (isFinite(sc) && sc > 0) {
                var en = Number(e.energy);
                return { score: sc, energy: (isFinite(en) && en > 0) ? en : null };
            }
            return null;
        }
        return null;
    }

    /* ---------------- ПЕРВЫЙ ДЕНЬ (после знакомства) ---------------- */

    function readFlag() {
        try {
            var raw = window.localStorage.getItem(LS_FIRST);
            if (!raw) return null;
            var f = JSON.parse(raw);
            return obj(f) ? f : null;
        } catch (e) { return null; }
    }

    function writeFlag(src) {
        try {
            window.localStorage.setItem(LS_FIRST, JSON.stringify({ src: String(src || ""), added: true, at: Date.now() }));
        } catch (e) { /* тихо */ }
    }

    function onboardingInfo() {
        var s = st();
        var m = s && s.modules;
        var ob = m && obj(m.onboarding) ? m.onboarding : null;
        if (!ob || ob.done !== true || ob.skipped === true) return null;
        var rec = obj(ob.rec) ? ob.rec : null;
        if (!rec) return null;
        var full = null;
        try {
            if (window.OnboardingModule && typeof window.OnboardingModule.recs === "function") full = window.OnboardingModule.recs(ob.answers || {});
        } catch (e) { full = null; }
        var habit = (typeof rec.habit === "string") ? clean(rec.habit) : (full && full.habit ? clean(full.habit.title) : "");
        if (!habit) return null;
        var time = clean(rec.time || (full && full.planTime) || "");
        var minutes = Number(rec.minutes) || (full && full.minutes) || 0;
        var start = clean(rec.start || (full && full.start) || "today");
        if (start !== "today" && start !== "tomorrow" && start !== "look") start = "today";
        return {
            src: String(ob.completedAt || ""),
            habit: habit,
            how: (full && full.habit && full.habit.how) || "",
            time: time,
            minutes: minutes,
            start: start,
            goalLabel: (full && full.goalLabel) || ""
        };
    }

    function titleInPlan(title, tasks) {
        var t = clean(title).toLowerCase();
        if (!t) return false;
        for (var i = 0; i < tasks.length; i++) {
            if (clean(tasks[i].title).toLowerCase() === t) return true;
        }
        return false;
    }

    /* Первый шаг показываем, пока он не добавлен в план и пока знакомство не перепройдено. */
    function firstDay(plan) {
        var info = onboardingInfo();
        if (!info) return null;
        var flag = readFlag();
        if (flag && flag.added === true && String(flag.src || "") === info.src) return null;
        if (plan && titleInPlan(info.habit, plan.tasks)) return null;
        return info;
    }

    /* ---------------- РЕКОМЕНДАЦИЯ «СЛЕДУЮЩИЙ ШАГ» ---------------- */

    function fmtHours(h) {
        return (Math.round(h * 10) / 10).toString().replace(".", ",");
    }

    function recommendation(plan, sleep, mood) {
        if (plan.total > 0) {
            if (plan.undone.length) {
                var t = plan.undone[0];
                var text = "Начни с «" + cut(t.title, 56) + "»" + (t.time ? " — в " + t.time : "") + ".";
                var left = plan.undone.length;
                var sub = left === 1 ? "Это последнее главное дело на сегодня." : ("Главных дел осталось: " + left + ". Хватит и одного шага.");
                return { kind: "plan", text: text, sub: sub };
            }
            return {
                kind: "done",
                text: "План на сегодня выполнен.",
                sub: "Можно выдохнуть и подвести итоги дня."
            };
        }
        if (sleep) {
            var hs = fmtHours(sleep.hours);
            if (sleep.hours < 7) {
                return {
                    kind: "sleep",
                    text: "Сон " + hs + " ч — маловато.",
                    sub: "Выбери одно главное дело, без остального. Силы важнее темпа."
                };
            }
            return {
                kind: "sleep",
                text: "Сон " + hs + " ч — хороший запас.",
                sub: "Запиши одно главное дело на сегодня — с него и начнём."
            };
        }
        if (mood) {
            var sc = Math.round(mood.score * 10) / 10;
            var scs = String(sc).replace(".", ",");
            if (sc <= 4) {
                return {
                    kind: "mood",
                    text: "Настроение " + scs + "/10 — сегодня не про подвиги.",
                    sub: "Добавь одно самое простое дело. Начать с малого — уже шаг."
                };
            }
            if (sc >= 7) {
                return {
                    kind: "mood",
                    text: "Настроение " + scs + "/10 — хороший день, чтобы сделать главное.",
                    sub: "Запиши одно дело — этого на сегодня достаточно."
                };
            }
            return {
                kind: "mood",
                text: "Настроение " + scs + "/10.",
                sub: "Запиши одно главное дело — и на сегодня хватит."
            };
        }
        return {
            kind: "empty",
            text: "Пока нет данных о плане, сне и настроении.",
            sub: "Добавь одно главное дело — и я подскажу, с чего начать."
        };
    }

    /* ---------------- РАЗМЕТКА КАРТОЧКИ ---------------- */

    function checkSvg() {
        return '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">' +
            '<path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    }

    function firstDayHtml(fd) {
        if (!fd) return "";
        var kicker = "ПЕРВЫЙ ДЕНЬ · СЕГОДНЯ";
        var meta = "";
        if (fd.start === "tomorrow") {
            kicker = "ПЕРВЫЙ ДЕНЬ · ЗАВТРА";
            meta = "Первый шаг завтра" + (fd.time ? " в " + fd.time : "") + (fd.minutes ? " · " + fd.minutes + " мин" : "") + ". Можно не ждать — добавить в план уже сегодня.";
        } else if (fd.start === "look") {
            kicker = "ПЕРВЫЙ ДЕНЬ · ПРИСМОТРЕТЬСЯ";
            meta = "Ничего не обязано случиться. Если решишь начать — вот с чего: " + (fd.time ? fd.time + " · " : "") + (fd.minutes ? fd.minutes + " мин" : "одна привычка");
            meta = meta.replace(/\s+·\s+$/, "");
        } else {
            meta = (fd.goalLabel ? fd.goalLabel + " · " : "") + (fd.minutes ? fd.minutes + " мин в день" : "") + (fd.time ? " · в " + fd.time : "");
        }
        var h = '<div class="ft-first" data-start="' + esc(fd.start) + '">' +
            '<div class="ft-first-k">' + esc(kicker) + '</div>' +
            '<div class="ft-first-t">' + esc(fd.habit) + '</div>';
        if (meta) h += '<div class="ft-first-m">' + esc(meta) + '</div>';
        if (fd.how) h += '<div class="ft-first-how">' + esc(fd.how) + '</div>';
        h += '<div class="ft-first-act">' +
            '<button type="button" class="ft-first-cta" data-ft-act="first-add">В план на сегодня</button>' +
            '<span class="ft-first-hint">Шаг появится в списке выше</span>' +
            '</div>';
        h += '</div>';
        return h;
    }

    function taskHtml(t) {
        var meta = [];
        if (t.time) meta.push(t.time);
        if (t.dur > 0) meta.push(t.dur + " мин");
        return '<li class="ft-task' + (t.done ? ' is-done' : '') + '">' +
            '<button type="button" class="ft-check' + (t.done ? ' is-on' : '') + '" data-ft-act="toggle" data-ft-id="' + esc(t.id) + '" role="checkbox" aria-checked="' + (t.done ? 'true' : 'false') + '" aria-label="' + (t.done ? 'Снять отметку: ' : 'Отметить выполненным: ') + esc(t.title) + '">' + checkSvg() + '</button>' +
            '<span class="ft-task-t">' + esc(t.title) + '</span>' +
            (meta.length ? '<span class="ft-task-m">' + esc(meta.join(" · ")) + '</span>' : '') +
            '</li>';
    }

    function cardHtml(plan, fd, rec, on) {
        var h = "";
        /* шапка: название + компактный переключатель режима */
        h += '<div class="ft-top">' +
            '<div class="ft-kicker"><span class="ft-kicker-dot" aria-hidden="true"></span>ГЛАВНОЕ НА СЕГОДНЯ</div>' +
            '<button type="button" class="ft-mode' + (on ? ' is-on' : '') + '" data-ft-act="mode" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="Режим «Только главное»">' + (on ? 'Обычный вид' : 'Только главное') + '</button>' +
            '</div>';

        /* первый день после знакомства */
        h += firstDayHtml(fd);

        /* прогресс по главным делам */
        if (plan.total > 0) {
            h += '<div class="ft-progress" role="status" aria-live="polite">' +
                '<span class="ft-progress-n"><b>' + plan.done + '</b><i> / ' + plan.total + '</i></span>' +
                '<span class="ft-progress-cap">' + (plan.done >= plan.total ? "главных дел — готово" : "главных дел сделано") + '</span>' +
                '</div>';
        }

        /* дела: сначала невыполненные (в порядке плана), потом выполненные; максимум 3 */
        var ordered = plan.undone.concat(plan.tasks.filter ? plan.tasks.filter(function (t) { return t.done; }) : []);
        var shown = ordered.slice(0, MAX_VISIBLE);
        if (shown.length) {
            h += '<ul class="ft-tasks" aria-label="Главные дела на сегодня">';
            for (var i = 0; i < shown.length; i++) h += taskHtml(shown[i]);
            h += '</ul>';
            if (plan.total > shown.length) {
                h += '<div class="ft-more">+ ещё ' + (plan.total - shown.length) + ' в плане дня — открой «Весь план дня»</div>';
            }
        } else {
            h += '<div class="ft-empty">На сегодня пока ничего не выбрано. Одно главное дело — уже хороший день.</div>';
        }

        /* быстрое добавление — пишет в тот же manual-план коуча */
        h += '<form class="ft-add" data-ft-form="1" autocomplete="off" novalidate>' +
            '<input class="ft-input" id="ft-add-input" type="text" name="title" maxlength="' + MAX_TITLE + '" placeholder="Добавить главное дело…" autocomplete="off" enterkeyhint="done" aria-label="Новое главное дело">' +
            '<button class="ft-add-btn" type="submit" aria-label="Добавить главное дело" title="Добавить">+</button>' +
            '</form>';

        /* рекомендация следующего шага из реального состояния */
        h += '<div class="ft-rec" data-kind="' + esc(rec.kind) + '">' +
            '<div class="ft-rec-k">СЕЙЧАС</div>' +
            '<div class="ft-rec-t" role="status" aria-live="polite">' + esc(rec.text) + '</div>' +
            '<div class="ft-rec-s">' + esc(rec.sub) + '</div>' +
            '</div>';

        /* вечерний контур — существующие «Итоги дня» */
        var eDone = false;
        try { eDone = !!(window.EveningRitual && typeof window.EveningRitual.isDoneToday === "function" && window.EveningRitual.isDoneToday()); } catch (e) { eDone = false; }
        h += '<div class="ft-foot">' +
            '<button type="button" class="ft-link ft-link-more" data-ft-act="all">Весь план дня ›</button>' +
            '<button type="button" class="ft-link ft-link-eve" data-ft-act="evening">' + (eDone ? 'Итоги дня подведены ✓' : 'Итоги дня →') + '</button>' +
            '</div>';

        return h;
    }

    /* ---------------- ДЕЙСТВИЯ ---------------- */

    function ensureCoach(cb) {
        if (window.Coach2Module) { cb(window.Coach2Module); return; }
        if (typeof window.ensureModules !== "function") { toast("ПЛАН ДНЯ СЕЙЧАС НЕДОСТУПЕН"); return; }
        if (ui.pending) return;
        ui.pending = true;
        var p;
        try { p = window.ensureModules(["coach2"]); } catch (e) { ui.pending = false; toast("ПЛАН ДНЯ СЕЙЧАС НЕДОСТУПЕН"); return; }
        Promise.resolve(p).then(function () {
            ui.pending = false;
            if (window.Coach2Module) { try { cb(window.Coach2Module); } catch (e) { /* тихо */ } }
            else toast("ПЛАН ДНЯ СЕЙЧАС НЕДОСТУПЕН");
            render();
        }, function () { ui.pending = false; toast("ПЛАН ДНЯ СЕЙЧАС НЕДОСТУПЕН"); });
    }

    function toggleTask(id) {
        if (!id || ui.pending) return;
        /* фокус вернём на ту же отметку после перерисовки: запоминаем ДО вызова,
           потому что manualToggle синхронно запускает render() */
        ui.focusId = String(id);
        ensureCoach(function (c) {
            if (typeof c.manualToggle === "function") c.manualToggle(id);
        });
    }

    function addFromInput(form) {
        if (!form || ui.pending) return;
        var input = form.querySelector(".ft-input");
        var title = clean(input && input.value);
        if (!title) { if (input) { try { input.focus(); } catch (e) { /* тихо */ } } return; }
        title = title.slice(0, MAX_TITLE);
        ensureCoach(function (c) {
            var t = null;
            try { t = c.manualAdd(title, "", "", ""); } catch (e) { t = null; }
            if (!t) toast("НЕ ПОЛУЧИЛОСЬ ДОБАВИТЬ. ВОЗМОЖНО, ПЛАН УЖЕ ПЕРЕПОЛНЕН");
        });
    }

    function addFirstDay() {
        if (ui.pending) return;
        var plan = planInfo();
        var info = onboardingInfo();
        if (!info) return;
        var flag = readFlag();
        if (titleInPlan(info.habit, plan.tasks) || (flag && flag.added === true && String(flag.src || "") === info.src)) {
            writeFlag(info.src);
            render();
            return;
        }
        ensureCoach(function (c) {
            var t = null;
            var note = "Первый день" + (info.goalLabel ? " · " + info.goalLabel : "");
            try { t = c.manualAdd(info.habit, info.time || "", info.minutes ? info.minutes : "", note); } catch (e) { t = null; }
            if (t) {
                writeFlag(info.src);
                toast("ПЕРВЫЙ ШАГ — В ПЛАНЕ НА СЕГОДНЯ");
            } else {
                toast("НЕ ПОЛУЧИЛОСЬ ДОБАВИТЬ ШАГ. ВОЗМОЖНО, ПЛАН УЖЕ ПЕРЕПОЛНЕН");
            }
            render();
        });
    }

    function openPlanner() {
        try {
            if (typeof window.switchView === "function") { window.switchView("coach"); return; }
        } catch (e) { /* ниже */ }
        toast("ПЛАН ДНЯ — В РАЗДЕЛЕ «ЕЩЁ»");
    }

    function openEvening() {
        try {
            if (window.EveningRitual && typeof window.EveningRitual.open === "function") { window.EveningRitual.open(); return; }
        } catch (e) { /* ниже */ }
        toast("ИТОГИ ДНЯ СЕЙЧАС НЕДОСТУПНЫ");
    }

    /* ---------------- СОБЫТИЯ КАРТОЧКИ (делегирование, живёт на самом узле) ---------------- */

    function closestAct(el) {
        var cur = el, guard = 0;
        while (cur && cur !== document && guard < 10) {
            if (cur.getAttribute && cur.getAttribute("data-ft-act")) return cur;
            cur = cur.parentNode; guard++;
        }
        return null;
    }

    function onCardClick(ev) {
        try {
            var a = closestAct(ev && ev.target);
            if (!a) return;
            var act = a.getAttribute("data-ft-act");
            if (act === "toggle") {
                ev.preventDefault();
                toggleTask(a.getAttribute("data-ft-id") || "");
            } else if (act === "mode") {
                ev.preventDefault();
                toggleFocus();
            } else if (act === "all") {
                ev.preventDefault();
                openPlanner();
            } else if (act === "evening") {
                ev.preventDefault();
                openEvening();
            } else if (act === "first-add") {
                ev.preventDefault();
                addFirstDay();
            }
        } catch (e) { /* тихо */ }
    }

    function onCardSubmit(ev) {
        try {
            var f = ev && ev.target;
            if (!f || !f.getAttribute || !f.getAttribute("data-ft-form")) return;
            ev.preventDefault();
            addFromInput(f);
        } catch (e) { /* тихо */ }
    }

    /* ---------------- МОНТИРОВАНИЕ И ОТРИСОВКА ---------------- */

    function ensureCard() {
        var host = byId("view-home");
        if (!host) return null;
        var card = byId(CARD_ID);
        if (!card) {
            card = document.createElement("section");
            card.id = CARD_ID;
            card.className = "ft-card";
            card.setAttribute("aria-label", "Главное на сегодня");
        }
        if (card.__ftBound !== true) {
            card.__ftBound = true;
            card.addEventListener("click", onCardClick, false);
            card.addEventListener("submit", onCardSubmit, false);
        }
        /* Карточка живёт сразу после hero/панели дня, до полосы уровней и сфер.
           ui_home.reorder() знает про #ft-today и не выкидывает её из потока. */
        var panel = byId("home-panel");
        var anchor = (panel && panel.parentNode === host) ? panel : byId("u2-hero");
        if (anchor && anchor.parentNode === host) {
            if (anchor.nextSibling !== card || card.parentNode !== host) host.insertBefore(card, anchor.nextSibling);
        } else if (card.parentNode !== host) {
            host.insertBefore(card, host.firstChild || null);
        }
        return card;
    }

    function render() {
        try {
            injectCss();
            var card = ensureCard();
            if (!card) return;
            var on = readFocus();
            syncRootAttr(on);
            syncSettingsButton(on);
            var plan = planInfo();
            var fd = firstDay(plan);
            var rec = recommendation(plan, sleepToday(), moodToday());
            var html = cardHtml(plan, fd, rec, on);
            if (card.__ftHtml !== html) {
                card.innerHTML = html;
                card.__ftHtml = html;
            }
            /* вернуть фокус на перерисованную отметку (клавиатура/скринридер) */
            if (ui.focusId) {
                var fid = String(ui.focusId);
                ui.focusId = "";
                try {
                    var again = card.querySelector('[data-ft-act="toggle"][data-ft-id="' + fid.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"]');
                    if (again && typeof again.focus === "function") again.focus({ preventScroll: true });
                } catch (e) { /* тихо */ }
            }
        } catch (e) {
            try { if (window.console && console.warn) console.warn("[focus_today] render", e); } catch (e2) { /* тихо */ }
        }
    }

    /* ---------------- ХУКИ: ЛЮБОЕ ОБНОВЛЕНИЕ ГЛАВНОЙ/ОНБОРДИНГА → ПЕРЕРИСОВКА КАРТОЧКИ ---------------- */

    function hookHome() {
        var hm = window.HomeModule;
        if (!hm || typeof hm.render !== "function" || hm.__ftHooked) return;
        var orig = hm.render;
        hm.render = function () {
            var r = orig.apply(this, arguments);
            try { render(); } catch (e) { /* тихо */ }
            return r;
        };
        hm.__ftHooked = true;
    }

    function hookOnboarding() {
        var om = window.OnboardingModule;
        if (!om || om.__ftHooked) return;
        var names = ["complete", "skip", "reopen"];
        for (var i = 0; i < names.length; i++) {
            (function (name) {
                var orig = om[name];
                if (typeof orig !== "function") return;
                om[name] = function () {
                    var r = orig.apply(this, arguments);
                    try { render(); } catch (e) { /* тихо */ }
                    return r;
                };
            })(names[i]);
        }
        om.__ftHooked = true;
    }

    /* Кнопки внутри оверлея знакомства зовут ВНУТРЕННИЕ complete()/skip(), а не экспортированные
       обёртки, поэтому о его появлении/закрытии узнаём по DOM: #onb-overlay добавляется в body
       и удаляется из него синхронно. Так карточка сразу обновляет блок «Первый день». */
    function watchOnboarding() {
        if (ui.obWatch || typeof window.MutationObserver !== "function" || !document.body) return;
        ui.obSeen = !!byId("onb-overlay");
        ui.obWatch = new window.MutationObserver(function () {
            try {
                var present = !!byId("onb-overlay");
                if (present === ui.obSeen) return;
                ui.obSeen = present;
                render();
            } catch (e) { /* тихо */ }
        });
        ui.obWatch.observe(document.body, { childList: true });
    }

    /* ---------------- CSS ---------------- */

    function injectCss() {
        try {
            if (byId(STYLE_ID)) return;
            var head = document.head || document.getElementsByTagName("head")[0];
            if (!head) return;
            var style = document.createElement("style");
            style.id = STYLE_ID;
            style.textContent = [
                /* ---- карточка «Главное на сегодня» ---- */
                "#ft-today{position:relative;margin:0 0 10px;padding:16px 16px 12px;border-radius:22px;color:var(--u2-text,#ede8dd);",
                "background:linear-gradient(165deg,rgba(226,190,125,.13),rgba(19,20,24,.97) 40%,rgba(14,15,18,.98));",
                "border:1px solid rgba(226,190,125,.24);box-shadow:0 14px 30px rgba(0,0,0,.32),inset 0 1px 0 rgba(247,227,182,.06);",
                "font-family:var(--u2-sans,'Segoe UI',system-ui,sans-serif);font-size:15px;line-height:1.45;-webkit-font-smoothing:antialiased;box-sizing:border-box}",
                "#ft-today *{box-sizing:border-box}",
                "#ft-today button{font-family:inherit;-webkit-tap-highlight-color:transparent}",
                "#ft-today button:focus-visible{outline:2px solid var(--u2-amber,#e2be7d);outline-offset:2px}",
                ".ft-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px}",
                ".ft-kicker{display:flex;align-items:center;gap:7px;font:600 10px/1.25 var(--u2-mono,ui-monospace,Consolas,monospace);letter-spacing:.13em;color:var(--u2-amber,#e2be7d);text-transform:uppercase}",
                ".ft-kicker-dot{flex:0 0 auto;width:6px;height:6px;border-radius:50%;background:var(--u2-amber,#e2be7d);box-shadow:0 0 8px rgba(226,190,125,.6)}",
                ".ft-mode{flex:0 0 auto;appearance:none;-webkit-appearance:none;margin:0;border:1px solid var(--u2-line-2,rgba(232,226,213,.16));background:rgba(255,255,255,.03);color:var(--u2-muted,#a39c8e);border-radius:999px;padding:7px 11px;min-height:32px;font:11px/1 var(--u2-sans,'Segoe UI',system-ui,sans-serif);letter-spacing:.01em;cursor:pointer;white-space:nowrap;touch-action:manipulation;transition:border-color .2s,color .2s,background .2s}",
                ".ft-mode:hover{border-color:rgba(226,190,125,.42);color:var(--u2-text,#ede8dd)}",
                ".ft-mode.is-on{border-color:rgba(226,190,125,.58);color:var(--u2-amber-hi,#f7e3b6);background:rgba(226,190,125,.14)}",
                /* первый день */
                ".ft-first{margin:10px 0 4px;padding:12px 13px;border-radius:16px;border:1px solid rgba(226,190,125,.3);background:linear-gradient(160deg,rgba(226,190,125,.16),rgba(226,190,125,.04))}",
                ".ft-first-k{font:600 9.5px/1.3 var(--u2-mono,ui-monospace,Consolas,monospace);letter-spacing:.14em;color:var(--u2-amber,#e2be7d)}",
                ".ft-first-t{margin-top:6px;font:600 18px/1.3 var(--u2-sans,'Segoe UI',system-ui,sans-serif);color:#f7f1e4;letter-spacing:-.01em}",
                ".ft-first-m{margin-top:4px;font:12.5px/1.45 var(--u2-sans,'Segoe UI',system-ui,sans-serif);color:var(--u2-text,#ede8dd)}",
                ".ft-first-how{margin-top:4px;font:12px/1.45 var(--u2-sans,'Segoe UI',system-ui,sans-serif);color:var(--u2-muted,#a39c8e)}",
                ".ft-first-act{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px}",
                ".ft-first-cta{appearance:none;-webkit-appearance:none;margin:0;border:1px solid rgba(226,190,125,.55);background:rgba(226,190,125,.18);color:var(--u2-amber-hi,#f7e3b6);border-radius:12px;padding:10px 14px;min-height:42px;font:600 12.5px/1.1 var(--u2-sans,'Segoe UI',system-ui,sans-serif);letter-spacing:.02em;cursor:pointer;touch-action:manipulation;transition:background .2s,border-color .2s}",
                ".ft-first-cta:hover{background:rgba(226,190,125,.26)}",
                ".ft-first-hint{font:11px/1.3 var(--u2-sans,'Segoe UI',system-ui,sans-serif);color:var(--u2-muted,#a39c8e)}",
                /* прогресс */
                ".ft-progress{display:flex;align-items:baseline;gap:9px;margin:4px 0 6px}",
                ".ft-progress-n{font:600 26px/1 var(--u2-mono,ui-monospace,Consolas,monospace);color:var(--u2-amber-hi,#f7e3b6);font-variant-numeric:tabular-nums;white-space:nowrap}",
                ".ft-progress-n b{font-size:34px;font-weight:600}",
                ".ft-progress-n i{font-style:normal;font-size:17px;color:var(--u2-muted,#a39c8e)}",
                ".ft-progress-cap{font:12px/1.3 var(--u2-sans,'Segoe UI',system-ui,sans-serif);color:var(--u2-muted,#a39c8e)}",
                /* дела */
                ".ft-tasks{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column}",
                ".ft-task{display:flex;align-items:center;gap:11px;padding:6px 0;min-height:48px}",
                ".ft-check{flex:0 0 auto;width:40px;height:40px;display:inline-flex;align-items:center;justify-content:center;margin:0;padding:0;border-radius:13px;border:1.5px solid rgba(232,226,213,.28);background:rgba(255,255,255,.02);color:transparent;cursor:pointer;touch-action:manipulation;transition:border-color .2s,background .2s,color .2s}",
                ".ft-check:hover{border-color:rgba(226,190,125,.55)}",
                ".ft-check.is-on{border-color:var(--u2-ok,#7fae87);background:rgba(127,174,135,.2);color:var(--u2-ok,#7fae87)}",
                ".ft-check svg{display:block;width:18px;height:18px}",
                ".ft-task-t{flex:1 1 auto;min-width:0;font:15.5px/1.35 var(--u2-sans,'Segoe UI',system-ui,sans-serif);color:#f3eee3;overflow-wrap:anywhere}",
                ".ft-task.is-done .ft-task-t{color:var(--u2-muted,#a39c8e);text-decoration:line-through;text-decoration-color:rgba(163,156,142,.55)}",
                ".ft-task-m{flex:0 0 auto;font:11px/1.3 var(--u2-mono,ui-monospace,Consolas,monospace);color:var(--u2-muted,#a39c8e);white-space:nowrap}",
                ".ft-more{margin:2px 0 0 51px;font:11.5px/1.45 var(--u2-sans,'Segoe UI',system-ui,sans-serif);color:var(--u2-muted,#a39c8e)}",
                ".ft-empty{margin:6px 0 2px;padding:2px 0 4px;font:13px/1.5 var(--u2-sans,'Segoe UI',system-ui,sans-serif);color:var(--u2-muted,#a39c8e)}",
                /* добавление */
                ".ft-add{display:flex;align-items:center;gap:8px;margin:10px 0 0}",
                ".ft-input{flex:1 1 auto;min-width:0;width:100%;height:46px;margin:0;border-radius:13px;border:1px solid var(--u2-line-2,rgba(232,226,213,.16));background:rgba(0,0,0,.22);color:var(--u2-text,#ede8dd);padding:0 13px;font:14px/1.2 var(--u2-sans,'Segoe UI',system-ui,sans-serif);outline:none;-webkit-appearance:none;appearance:none}",
                ".ft-input::placeholder{color:var(--u2-muted,#a39c8e);opacity:.9}",
                ".ft-input:focus{border-color:rgba(226,190,125,.6)}",
                ".ft-add-btn{flex:0 0 auto;width:46px;height:46px;margin:0;border-radius:13px;border:1px solid rgba(226,190,125,.5);background:rgba(226,190,125,.14);color:var(--u2-amber-hi,#f7e3b6);font:400 25px/1 var(--u2-sans,'Segoe UI',system-ui,sans-serif);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0 0 2px;touch-action:manipulation;transition:background .2s}",
                ".ft-add-btn:hover{background:rgba(226,190,125,.24)}",
                /* рекомендация */
                ".ft-rec{margin-top:12px;padding-top:10px;border-top:1px solid rgba(232,226,213,.08)}",
                ".ft-rec-k{font:600 9.5px/1.3 var(--u2-mono,ui-monospace,Consolas,monospace);letter-spacing:.14em;color:var(--u2-amber-dim,#a8946a)}",
                ".ft-rec-t{margin-top:4px;font:14.5px/1.42 var(--u2-sans,'Segoe UI',system-ui,sans-serif);color:#f3eee3;overflow-wrap:anywhere}",
                ".ft-rec[data-kind='done'] .ft-rec-t{color:var(--u2-ok,#7fae87)}",
                ".ft-rec-s{margin-top:2px;font:12.5px/1.45 var(--u2-sans,'Segoe UI',system-ui,sans-serif);color:var(--u2-muted,#a39c8e)}",
                /* подвал */
                ".ft-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:8px}",
                ".ft-link{appearance:none;-webkit-appearance:none;margin:0;border:0;background:none;padding:9px 2px;min-height:38px;color:var(--u2-amber,#e2be7d);font:12.5px/1.2 var(--u2-sans,'Segoe UI',system-ui,sans-serif);letter-spacing:.01em;cursor:pointer;touch-action:manipulation}",
                ".ft-link:hover{color:var(--u2-amber-hi,#f7e3b6)}",
                ".ft-link-eve{margin-left:auto}",
                "@media (prefers-reduced-motion:reduce){#ft-today *{transition:none !important;animation:none !important}}",
                /* ---- РЕЖИМ «ТОЛЬКО ГЛАВНОЕ»: тише интерфейс, крупнее главное ---- */
                "html[data-focus-mode='1'] #view-home #home-panel,",
                "html[data-focus-mode='1'] #view-home #hudbar-panel,",
                "html[data-focus-mode='1'] #view-home #u2-sph-note,",
                "html[data-focus-mode='1'] #view-home #body-analytics-panel{display:none !important}",
                "html[data-focus-mode='1'] #view-home #u2-hero .u2-level,",
                "html[data-focus-mode='1'] #view-home #u2-hero .u2-focus,",
                "html[data-focus-mode='1'] #view-home #u2-hero .u2-hero-wx,",
                "html[data-focus-mode='1'] #view-home #u2-hero #streak-freeze-card{display:none !important}",
                /* FAB «Итоги дня» — дубль ссылки в карточке; в режиме «Только главное» прячем, чтобы он не накрывал карточку */
                "html[data-focus-mode='1'] #ritual-fab{display:none !important}",
                "html[data-focus-mode='1'] #view-home #u2-hero{padding:22px 18px 20px}",
                "html[data-focus-mode='1'] #view-home #u2-hero .u2-date-num{font-size:42px;line-height:1.02}",
                "html[data-focus-mode='1'] #view-home #u2-hero .u2-date-sub{margin-top:10px;font-size:11.5px}",
                "html[data-focus-mode='1'] #view-home #u2-hero .u2-streak{--u2-ring:92px;width:110px}",
                "html[data-focus-mode='1'] #view-home #u2-hero .u2-ring-num{font-size:32px;top:calc(var(--u2-ring) / 2 + 10px)}",
                "html[data-focus-mode='1'] #view-home #u2-hero .u2-ring-cap{font-size:12.5px}",
                "html[data-focus-mode='1'] #ft-today{padding:18px 18px 14px}",
                "html[data-focus-mode='1'] #ft-today .ft-progress-n{font-size:30px}",
                "html[data-focus-mode='1'] #ft-today .ft-progress-n b{font-size:46px}",
                "html[data-focus-mode='1'] #ft-today .ft-progress-n i{font-size:20px}",
                "html[data-focus-mode='1'] #ft-today .ft-progress-cap{font-size:12.5px}",
                "html[data-focus-mode='1'] #ft-today .ft-task{min-height:54px;padding:7px 0}",
                "html[data-focus-mode='1'] #ft-today .ft-task-t{font-size:17px}",
                "html[data-focus-mode='1'] #ft-today .ft-check{width:44px;height:44px}",
                "html[data-focus-mode='1'] #ft-today .ft-link-more{display:none}",
                "html[data-focus-mode='1'] #ft-today .ft-input{height:50px;font-size:15px}",
                "html[data-focus-mode='1'] #ft-today .ft-add-btn{width:50px;height:50px}",
                "html[data-focus-mode='1'] #ft-today .ft-first-t{font-size:20px}"
            ].join("\n");
            head.appendChild(style);
        } catch (e) { /* без стилей карточка всё равно отрисуется */ }
    }

    /* ---------------- ЗАПУСК ---------------- */

    function bindSettings() {
        var b = byId(SETTINGS_BTN);
        if (!b || b.__ftBound) return;
        b.__ftBound = true;
        b.addEventListener("click", function (ev) {
            try { if (ev && ev.preventDefault) ev.preventDefault(); } catch (e) { /* тихо */ }
            toggleFocus();
        }, false);
        syncSettingsButton(readFocus());
    }

    function boot() {
        injectCss();
        bindSettings();
        hookHome();
        hookOnboarding();
        watchOnboarding();
        syncRootAttr(readFocus());
        syncSettingsButton(readFocus());
        render();
        /* знакомство/коуч могли подгрузиться чуть позже первых кадров — пара мягких повторов */
        if (ui.retries < 4) {
            ui.retries++;
            window.setTimeout(function () {
                try { hookHome(); hookOnboarding(); watchOnboarding(); bindSettings(); render(); } catch (e) { /* тихо */ }
                if (ui.retries >= 4) return;
                window.setTimeout(function () {
                    ui.retries++;
                    try { hookHome(); hookOnboarding(); watchOnboarding(); bindSettings(); render(); } catch (e) { /* тихо */ }
                }, 1500);
            }, 350);
        }
    }

    var api = {
        __ready: true,
        version: "1.0.0",
        render: render,
        refresh: render,
        isFocusOn: readFocus,
        setFocus: setFocus,
        toggleFocus: toggleFocus,
        openPlanner: openPlanner,
        openEvening: openEvening,
        /* для отладки/тестов: только чтение реального состояния */
        _plan: planInfo,
        _recommendation: function () { return recommendation(planInfo(), sleepToday(), moodToday()); },
        _firstDay: function () { return firstDay(planInfo()); }
    };

    window.FocusToday = api;
    window.focus_todayModule = api;
    try { window.__MODULES = window.__MODULES || {}; window.__MODULES["focus_today"] = true; } catch (e) { /* тихо */ }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () { try { boot(); } catch (e) { /* тихо */ } }, { once: true });
    } else {
        boot();
    }
})();
