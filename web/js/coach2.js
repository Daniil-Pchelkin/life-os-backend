/* ============================================================================
   js/coach2.js — «ПЛАН ДНЯ» (ручной конструктор плана дня), версия 1.2.1+
   ----------------------------------------------------------------------------
   Раньше здесь был «ИИ-коуч»: он сам собирал план, запускал мини-опросы и
   подсказки. По запросу пользователя автоматика убрана. Теперь раздел —
   ручной конструктор, который работает только от действий человека:
     • фокус дня — пишется руками и сохраняется сам;
     • дела/блоки: название, время, длительность, заметка; отметить, изменить,
       удалить, переставить;
     • 6 готовых сценариев-пресетов (заполняют план, который можно править);
     • экспорт и шеринг: Web Share API, копирование текста, .txt/.json,
       ссылка #dayplan=… и импорт из текста / файла (с предпросмотром);
     • смена суток: прошлый план уходит в «прошлый» (можно открыть вручную),
       новый день начинается с чистого листа.
   Никаких автопланов, авто-интейка и авто-подсказок модуль не запускает.
   Данные: state.modules.coach2 = { date, focus, manual[], last }.
   Публичный API: window.Coach2Module / window.coach2Module.
   ========================================================================== */
(function () {
    "use strict";

    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (window.__COACH2_INSTALLED) return;
    window.__COACH2_INSTALLED = true;

    var VIEW_ID = "view-coach";
    var PANEL_ID = "coach2-panel";
    var MODAL_ID = "dp-modal-root";
    var CSS_ID = "coach2-css";
    var MAX_TASKS = 60;
    var MAX_TITLE = 140;
    var MAX_NOTE = 280;
    var MAX_FOCUS = 120;

    var ui = {
        focusDraft: null,
        focusTimer: 0,
        addDraft: null,
        editDraft: null,
        editing: null,
        confirmDel: null,
        importDraft: "",
        importError: "",
        modal: null,
        linkPlan: null
    };

    var FIELD_KEYS = {
        "dp-add-title": "title", "dp-add-time": "time", "dp-add-dur": "dur", "dp-add-note": "note",
        "dp-edit-title": "title", "dp-edit-time": "time", "dp-edit-dur": "dur", "dp-edit-note": "note"
    };

    /* ------------------------------------------------------------------ *
     *  Мелкие помощники
     * ------------------------------------------------------------------ */

    function p2(n) { return (n < 10 ? "0" : "") + n; }

    function todayIso() {
        var d = new Date();
        return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
    }

    function esc(v) {
        return String(v == null ? "" : v)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/`/g, "&#96;");
    }

    function clean(v) {
        return String(v == null ? "" : v).replace(/\s+/g, " ").trim();
    }

    function cut(v, n) {
        var a = Array.from(String(v == null ? "" : v));
        if (a.length <= n) return a.join("");
        return a.slice(0, Math.max(0, n - 1)).join("").replace(/\s+$/, "") + "…";
    }

    function normTime(v) {
        var m = /^(\d{1,2})[:.](\d{2})$/.exec(String(v == null ? "" : v).trim());
        if (!m) return "";
        var h = parseInt(m[1], 10), mi = parseInt(m[2], 10);
        if (!isFinite(h) || !isFinite(mi) || h < 0 || h > 23 || mi < 0 || mi > 59) return "";
        return p2(h) + ":" + p2(mi);
    }

    function normDur(v) {
        var n = parseInt(v, 10);
        if (!isFinite(n) || n <= 0) return 0;
        return Math.min(600, n);
    }

    function endTime(time, dur) {
        var m = /^(\d{2}):(\d{2})$/.exec(time || "");
        if (!m || !dur) return "";
        var total = (parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + dur) % 1440;
        return p2(Math.floor(total / 60)) + ":" + p2(total % 60);
    }

    function durBetween(start, end) {
        var a = /^(\d{2}):(\d{2})$/.exec(start || ""), b = /^(\d{2}):(\d{2})$/.exec(end || "");
        if (!a || !b) return 0;
        var d = (parseInt(b[1], 10) * 60 + parseInt(b[2], 10)) - (parseInt(a[1], 10) * 60 + parseInt(a[2], 10));
        if (d <= 0) d += 1440;
        return d > 0 && d <= 1440 ? d : 0;
    }

    var idSeq = 0;
    function makeId() {
        idSeq = (idSeq + 1) % 100000;
        return "t" + Date.now().toString(36) + idSeq.toString(36) + Math.floor(Math.random() * 1296).toString(36);
    }

    function plural(n, one, few, many) {
        var m10 = n % 10, m100 = n % 100;
        if (m10 === 1 && m100 !== 11) return one;
        if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
        return many;
    }

    function toast(msg) {
        try {
            if (typeof window.showToast === "function") { window.showToast(String(msg)); return; }
        } catch (e) { /* пробуем запасной вариант */ }
        try {
            var el = document.getElementById("toast");
            if (!el) {
                el = document.createElement("div");
                el.id = "toast";
                el.style.cssText = "position:fixed;left:50%;bottom:92px;transform:translateX(-50%);z-index:2000;background:#1c1b20;color:#f5dfb0;border:1px solid rgba(226,190,125,.4);border-radius:10px;padding:10px 14px;font:600 11px/1.4 'JetBrains Mono',monospace;text-align:center;max-width:86vw;";
                document.body.appendChild(el);
            }
            el.textContent = String(msg);
            el.classList.add("show");
            el.style.display = "block";
            clearTimeout(window.__dpToastTimer);
            window.__dpToastTimer = setTimeout(function () { el.classList.remove("show"); }, 2800);
        } catch (e2) { /* ignore */ }
    }

    /* ------------------------------------------------------------------ *
     *  Даты по-русски
     * ------------------------------------------------------------------ */

    var MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
    var WEEKDAYS = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];

    function fmtDay(key) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
        if (!m) return "";
        var d = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
        if (isNaN(d.getTime())) return "";
        return WEEKDAYS[d.getDay()] + ", " + parseInt(m[3], 10) + " " + MONTHS[parseInt(m[2], 10) - 1] + " " + m[1];
    }

    function fmtShort(key) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
        return m ? m[3] + "." + m[2] + "." + m[1] : "";
    }

    /* ------------------------------------------------------------------ *
     *  Модель и хранилище (state.modules.coach2)
     * ------------------------------------------------------------------ */

    function rootState() {
        try { if (window.state && typeof window.state === "object") return window.state; } catch (e) { /* ignore */ }
        try { if (typeof state === "object" && state !== null) return state; } catch (e2) { /* ignore */ }
        return null;
    }

    function ensureState() {
        var st = rootState();
        if (!st) return null;
        if (!st.modules || typeof st.modules !== "object" || Array.isArray(st.modules)) st.modules = {};
        if (!st.modules.coach2 || typeof st.modules.coach2 !== "object" || Array.isArray(st.modules.coach2)) st.modules.coach2 = {};
        return st.modules.coach2;
    }

    function save() {
        try { if (typeof window.saveState === "function") { window.saveState(); return; } } catch (e) { /* ignore */ }
        try { if (typeof saveState === "function") { saveState(); return; } } catch (e2) { /* ignore */ }
    }

    function refreshHome() {
        try { if (window.HomeModule && typeof window.HomeModule.render === "function") window.HomeModule.render(); } catch (e) { /* ignore */ }
    }

    function normTask(raw) {
        if (!raw || typeof raw !== "object") return null;
        var title = cut(clean(raw.title), MAX_TITLE);
        if (!title) return null;
        return {
            id: typeof raw.id === "string" && raw.id ? raw.id : makeId(),
            title: title,
            time: normTime(raw.time),
            dur: normDur(raw.dur),
            note: cut(clean(raw.note), MAX_NOTE),
            done: raw.done === true,
            doneAt: raw.done === true && typeof raw.doneAt === "number" ? raw.doneAt : null,
            createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now()
        };
    }

    function normalizeList(raw) {
        var out = [], seen = {}, i, t;
        if (!Array.isArray(raw)) return out;
        for (i = 0; i < raw.length && out.length < MAX_TASKS; i++) {
            t = normTask(raw[i]);
            if (!t) continue;
            if (seen[t.id]) t.id = makeId();
            seen[t.id] = true;
            out.push(t);
        }
        return out;
    }

    /* Дело, пришедшее извне (пресет, импорт, ссылка, прошлый план):
       всегда с новым id и без отметки выполнения. */
    function incomingTask(raw) {
        if (!raw || typeof raw !== "object") return null;
        var title = cut(clean(raw.title), MAX_TITLE);
        if (!title) return null;
        return {
            id: makeId(),
            title: title,
            time: normTime(raw.time),
            dur: normDur(raw.dur),
            note: cut(clean(raw.note), MAX_NOTE),
            done: false,
            doneAt: null,
            createdAt: Date.now()
        };
    }

    /* Приводит state.modules.coach2 в актуальный вид. Возвращает true,
       если что-то изменилось и это стоит сохранить. */
    function prepare(box) {
        if (!box || typeof box !== "object") return false;
        var changed = false;
        var today = todayIso();
        var hasDate = typeof box.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(box.date);
        if (!hasDate) {
            box.date = today;
            changed = true;
        } else if (box.date !== today) {
            /* Сменились сутки: вчерашний план (если он был) — в «прошлый»,
               а сегодня начинается с чистого листа. Никакого автопереноса. */
            var oldList = normalizeList(box.manual);
            var oldFocus = cut(clean(box.focus), MAX_FOCUS);
            if (oldList.length || oldFocus) box.last = { date: box.date, focus: oldFocus, tasks: oldList };
            box.date = today;
            box.manual = [];
            box.focus = "";
            changed = true;
        }
        var list = normalizeList(box.manual);
        if (JSON.stringify(list) !== JSON.stringify(box.manual)) { box.manual = list; changed = true; }
        var fc = cut(clean(box.focus), MAX_FOCUS);
        if (box.focus !== fc) { box.focus = fc; changed = true; }
        var last = box.last;
        if (last && typeof last === "object" && !Array.isArray(last)) {
            var lt = normalizeList(last.tasks);
            var lf = cut(clean(last.focus), MAX_FOCUS);
            var ld = typeof last.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(last.date) ? last.date : "";
            if (!ld || (!lt.length && !lf)) {
                if (box.last !== null) { box.last = null; changed = true; }
            } else {
                var nl = { date: ld, focus: lf, tasks: lt };
                if (JSON.stringify(nl) !== JSON.stringify(last)) { box.last = nl; changed = true; }
            }
        } else if (box.last !== undefined && box.last !== null) {
            box.last = null;
            changed = true;
        }
        return changed;
    }

    function findTask(box, id) {
        if (!box || !Array.isArray(box.manual)) return null;
        for (var i = 0; i < box.manual.length; i++) if (box.manual[i].id === id) return box.manual[i];
        return null;
    }

    function taskIndex(box, id) {
        if (!box || !Array.isArray(box.manual)) return -1;
        for (var i = 0; i < box.manual.length; i++) if (box.manual[i].id === id) return i;
        return -1;
    }

    /* Вставка по времени: дело со временем встаёт перед первым более
       поздним делом; дело без времени — в конец списка. */
    function insertSorted(list, task) {
        if (!task.time) { list.push(task); return; }
        var lastTimed = -1;
        for (var i = 0; i < list.length; i++) {
            if (list[i].time) {
                if (list[i].time > task.time) { list.splice(i, 0, task); return; }
                lastTimed = i;
            }
        }
        list.splice(lastTimed + 1, 0, task);
    }

    function statsOf(box) {
        var list = (box && Array.isArray(box.manual)) ? box.manual : [];
        var done = 0, minutes = 0, i;
        for (i = 0; i < list.length; i++) {
            if (list[i].done) done++;
            minutes += list[i].dur || 0;
        }
        return {
            total: list.length, done: done, left: list.length - done,
            minutes: minutes, pct: list.length ? Math.round(done / list.length * 100) : 0
        };
    }

    function statsOfTasks(tasks) {
        var done = 0, minutes = 0, i, t;
        for (i = 0; i < tasks.length; i++) {
            t = tasks[i];
            if (!t) continue;
            if (t.done) done++;
            minutes += normDur(t.dur);
        }
        var total = tasks.length;
        return { total: total, done: done, minutes: minutes, pct: total ? Math.round(done / total * 100) : 0 };
    }

    function fmtDur(total) {
        total = total || 0;
        if (total < 60) return total + " мин";
        var h = Math.floor(total / 60), m = total % 60;
        return h + " ч" + (m ? " " + m + " мин" : "");
    }

    function isPlanEmpty(box) {
        return !box || ((!box.manual || !box.manual.length) && !box.focus);
    }

    /* ------------------------------------------------------------------ *
     *  Пресеты плана дня (шаблоны; применяются только по кнопке)
     * ------------------------------------------------------------------ */

    var PRESETS = [
        {
            id: "study",
            name: "Изучение чего-то",
            hint: "учёба, язык или новый навык",
            icon: "book",
            desc: "Спокойный учебный день: короткий разогрев, два глубоких блока, практика и честное повторение вечером.",
            focus: "Разобраться в теме и применить её на практике",
            tasks: [
                { time: "09:00", dur: 20, title: "Разогрев: вспомнить вчерашнее", note: "5 минут — короткая запись по памяти, потом проверка" },
                { time: "09:30", dur: 50, title: "Блок теории №1: новая тема", note: "Конспект своими словами, без переписывания учебника" },
                { time: "10:30", dur: 15, title: "Перерыв без экрана", note: "Вода, потянуться, посмотреть в окно" },
                { time: "10:45", dur: 50, title: "Практика: первые упражнения", note: "Сначала простые, потом одна задача посложнее" },
                { time: "12:00", dur: 45, title: "Обед и прогулка" },
                { time: "14:00", dur: 60, title: "Блок теории №2: углубить тему", note: "Разобрать то, что не понял утром" },
                { time: "15:15", dur: 45, title: "Мини-проект или задача по теме", note: "Применить знание: написать, сказать или собрать" },
                { time: "18:00", dur: 20, title: "Итог: повторить и записать вопросы", note: "3 главные мысли + что осталось непонятным" }
            ]
        },
        {
            id: "einstein",
            name: "План дня как у Эйнштейна",
            hint: "неспешный день: работа, прогулка, отдых",
            icon: "hourglass",
            desc: "Примерный распорядок по воспоминаниям биографов: поздний подъём, длинная работа, дневной сон, чай и прогулки. Это план по мотивам, а не медицинская или режимная инструкция.",
            focus: "Одна важная мысль и достаточно воздуха вокруг неё",
            tasks: [
                { time: "09:00", dur: 30, title: "Подъём, чай и газеты", note: "Без спешки: утро не должно начинаться со спешки" },
                { time: "10:00", dur: 30, title: "Спокойное утро: почта и бумаги" },
                { time: "10:30", dur: 120, title: "Утренний блок работы", note: "Самое трудное — первым: одна задача, никаких переключений" },
                { time: "12:30", dur: 60, title: "Обед и разговор с близкими" },
                { time: "13:30", dur: 60, title: "Ответы на письма и бумаги", note: "Мелочи, которые не требуют полной головы" },
                { time: "14:30", dur: 90, title: "Второй блок работы", note: "Проверить утреннее, дописать начатое" },
                { time: "16:00", dur: 30, title: "Дневной сон или тишина", note: "Полчаса без телефона и разговоров" },
                { time: "16:45", dur: 40, title: "Чай с печеньем", note: "Небольшой ритуал отдыха" },
                { time: "17:30", dur: 60, title: "Прогулка или скрипка", note: "Час, где голова отдыхает и что-то складывается само" },
                { time: "18:45", dur: 45, title: "Ужин с семьёй" },
                { time: "20:00", dur: 30, title: "Чтение вслух или книги" },
                { time: "22:30", dur: 30, title: "Вечер без экрана", note: "Записать одну мысль дня и лечь вовремя" }
            ]
        },
        {
            id: "deepwork",
            name: "Глубокий рабочий день",
            hint: "три длинных блока и тишина",
            icon: "target",
            desc: "Для дня, когда нужно сделать сложную работу: три защищённых блока, перерывы без переписок и вечерний разбор.",
            focus: "Дожать одну по-настоящему важную задачу",
            tasks: [
                { time: "08:30", dur: 20, title: "Утренний разбор: выбрать главное", note: "Одна задача, ради которой стоит этот день" },
                { time: "09:00", dur: 90, title: "Глубокий блок №1", note: "Телефон в другой комнате, уведомления выключены" },
                { time: "10:45", dur: 40, title: "Прогулка и вода" },
                { time: "11:30", dur: 90, title: "Глубокий блок №2", note: "Продолжить или взяться за вторую по важности задачу" },
                { time: "13:00", dur: 60, title: "Обед и отдых" },
                { time: "15:00", dur: 60, title: "Встречи и ответы на сообщения", note: "Все коммуникации — одним окном" },
                { time: "16:30", dur: 60, title: "Глубокий блок №3: добить хвосты" },
                { time: "18:00", dur: 20, title: "Завершить день", note: "Записать результат, завтрашнюю первую задачу и закрыть ноутбук" }
            ]
        },
        {
            id: "reset",
            name: "День перезагрузки",
            hint: "выдох, порядок и немного движения",
            icon: "leaf",
            desc: "Для дня после перегруза: минимум обязательств, уборка, тело и вечер без экранов.",
            focus: "Восстановиться и вернуть ясность",
            tasks: [
                { time: "09:30", dur: 30, title: "Подъём без будильника и стакан воды" },
                { time: "10:30", dur: 45, title: "Лёгкая прогулка", note: "Без наушников и без цели — просто идти" },
                { time: "11:30", dur: 45, title: "Уборка одного угла", note: "Только стол или только одна полка" },
                { time: "13:00", dur: 60, title: "Нормальный обед" },
                { time: "15:00", dur: 45, title: "Тёплый душ и растяжка" },
                { time: "16:30", dur: 30, title: "Разбор завалов в заметках", note: "Выписать дела на завтра и закрыть список" },
                { time: "19:00", dur: 60, title: "Фильм или книга" },
                { time: "21:30", dur: 30, title: "Вечер без экрана и ранний сон", note: "Телефон — в другую комнату" }
            ]
        },
        {
            id: "care",
            name: "Забота о теле",
            hint: "вода, движение, сон",
            icon: "heart",
            desc: "День, где здоровье — главное дело: вода, зарядка, прогулка, нормальная еда и спокойный вечер.",
            focus: "Дать телу то, что ему нужно",
            tasks: [
                { time: "08:00", dur: 15, title: "Стакан воды и лёгкая зарядка", note: "5–10 минут, без рекордов" },
                { time: "08:45", dur: 20, title: "Завтрак без спешки" },
                { time: "10:30", dur: 40, title: "Прогулка быстрым шагом", note: "Свежий воздух и солнце, если получится" },
                { time: "12:00", dur: 30, title: "Разминка: шея, спина, глаза", note: "Отвлечься от экрана" },
                { time: "13:30", dur: 45, title: "Овощи и белок в обед" },
                { time: "16:30", dur: 50, title: "Тренировка или растяжка по самочувствию" },
                { time: "19:00", dur: 30, title: "Лёгкий ужин" },
                { time: "22:00", dur: 20, title: "Вечерний ритуал сна", note: "Без экрана, проветрить комнату, лечь до 23:00" }
            ]
        },
        {
            id: "home",
            name: "Домашний день",
            hint: "дом, покупки, готовка без гонки",
            icon: "compass",
            desc: "Спокойный бытовой день: покупки, готовка, разбор вещей и время для себя.",
            focus: "Привести дом в порядок и выдохнуть",
            tasks: [
                { time: "10:00", dur: 30, title: "Список покупок и планов на день" },
                { time: "11:00", dur: 60, title: "Покупки или заказ продуктов" },
                { time: "12:30", dur: 40, title: "Разобрать шкаф или ящик", note: "Один небольшой участок, не весь дом" },
                { time: "14:00", dur: 60, title: "Приготовить нормальный обед" },
                { time: "16:00", dur: 30, title: "Полчаса тишины за чаем" },
                { time: "17:00", dur: 50, title: "Домашние дела по мелочи", note: "Стирка, пыль, цветы — что накопилось" },
                { time: "19:30", dur: 45, title: "Ужин и созвон с близкими" },
                { time: "21:00", dur: 30, title: "Чтение или сериал без чувства вины" }
            ]
        }
    ];

    function presetById(id) {
        for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i];
        return null;
    }

    function presetStats(p) {
        var minutes = 0, total = 0;
        for (var i = 0; i < p.tasks.length; i++) {
            if (!p.tasks[i] || !p.tasks[i].title) continue;
            total++;
            minutes += normDur(p.tasks[i].dur);
        }
        return { total: total, minutes: minutes };
    }

    /* ------------------------------------------------------------------ *
     *  Иконки (инлайн-SVG, без внешних шрифтов)
     * ------------------------------------------------------------------ */

    function iconSvg(name) {
        var P = {
            book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5z"/>',
            hourglass: '<path d="M7 3h10M7 21h10M8 3c0 5 4 6 4 9s-4 4-4 9M16 3c0 5-4 6-4 9s4 4 4 9"/>',
            target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',
            leaf: '<path d="M5 19C5 10 11 5 20 5c0 9-5 14-13 14"/><path d="M5 19c3-4 6-7 11-10"/>',
            heart: '<path d="M12 20s-7-4.3-7-9.3A4 4 0 0 1 12 8a4 4 0 0 1 7 2.7c0 5-7 9.3-7 9.3z"/>',
            compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>'
        };
        return '<svg class="dp-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || P.compass) + '</svg>';
    }

    function actSvg(name) {
        var P = {
            check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
            edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
            del: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/><path d="M10 11v6M14 11v6"/>',
            up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
            down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
            close: '<path d="M6 6l12 12M18 6L6 18"/>'
        };
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || "") + '</svg>';
    }

    /* ------------------------------------------------------------------ *
     *  Экспорт / импорт / ссылка
     * ------------------------------------------------------------------ */

    function exportText(box) {
        if (!box) return "";
        var lines = [];
        lines.push("ПЛАН ДНЯ · " + fmtDay(box.date));
        if (box.focus) lines.push("Фокус: " + box.focus);
        lines.push("");
        var list = box.manual || [];
        for (var i = 0; i < list.length; i++) {
            var t = list[i];
            var end = endTime(t.time, t.dur);
            var head = [];
            if (t.time) head.push(t.time + (end ? "–" + end : ""));
            head.push(t.title);
            lines.push((t.done ? "☑" : "☐") + " " + head.join("  "));
            if (t.note) lines.push("   · " + t.note);
        }
        lines.push("");
        lines.push("— — —");
        lines.push("Поделиться планом: Life OS → «План дня» → «Поделиться».");
        return lines.join("\n");
    }

    function exportJson(box) {
        var tasks = [];
        var list = (box && Array.isArray(box.manual)) ? box.manual : [];
        for (var i = 0; i < list.length; i++) {
            var t = list[i];
            tasks.push({ title: t.title, time: t.time || "", dur: t.dur || 0, note: t.note || "", done: t.done === true });
        }
        return JSON.stringify({
            app: "life-os",
            kind: "day-plan",
            version: 1,
            date: box ? box.date : todayIso(),
            focus: box ? (box.focus || "") : "",
            tasks: tasks
        }, null, 2);
    }

    function parsePlanJson(data) {
        var src = data;
        if (Array.isArray(data)) src = { tasks: data };
        if (!src || typeof src !== "object") return { error: "В JSON НЕТ ПЛАНА — ОЖИДАЛСЯ ОБЪЕКТ С ПОЛЕМ TASKS" };
        var rawList = src.tasks;
        if (!Array.isArray(rawList)) rawList = src.manual;
        if (!Array.isArray(rawList)) rawList = src.items;
        if (!Array.isArray(rawList)) rawList = src.blocks;
        var focus = cut(clean(src.focus), MAX_FOCUS);
        var tasks = [];
        if (Array.isArray(rawList)) {
            for (var i = 0; i < rawList.length && tasks.length < MAX_TASKS; i++) {
                var r = rawList[i];
                if (!r || typeof r !== "object") continue;
                var title = cut(clean(r.title != null ? r.title : r.name), MAX_TITLE);
                if (!title) continue;
                var tm = normTime(r.time);
                var dur = normDur(r.dur != null ? r.dur : r.duration);
                if (!dur && r.end) dur = durBetween(tm, normTime(r.end));
                tasks.push({ time: tm, dur: dur, title: title, note: cut(clean(r.note != null ? r.note : r.desc), MAX_NOTE) });
            }
        }
        if (!tasks.length && !focus) return { error: "В JSON НЕ НАЙДЕНО НИ ОДНОГО ДЕЛА С НАЗВАНИЕМ" };
        return { focus: focus, tasks: tasks };
    }

    /* Разбирает план из текста (формат экспорта), JSON-строки или
       простого списка строк «09:00 Название». Возвращает {focus, tasks}
       либо {error: "..."} (сообщение показывается пользователю капсом). */
    function parsePlanText(raw) {
        var text = String(raw == null ? "" : raw).replace(/^\ufeff/, "").replace(/\r\n?/g, "\n").trim();
        if (!text) return { error: "ПОЛЕ ПУСТО — ВСТАВЬТЕ ТЕКСТ ПЛАНА" };
        var first = text.charAt(0);
        if (first === "{" || first === "[") {
            var data;
            try { data = JSON.parse(text); } catch (e) {
                return { error: "НЕ УДАЛОСЬ ПРОЧИТАТЬ JSON — ПРОВЕРЬТЕ, ЧТО ФАЙЛ НЕ ПОВРЕЖДЁН" };
            }
            return parsePlanJson(data);
        }
        var lines = text.split("\n");
        var focus = "";
        var tasks = [];
        var cur = null;
        var timeRe = /^(?:в\s+)?(?:[-*•·]\s*)?(?:\[[ xX✓✔]\]\s*|[☐☑✓✔□◻■]\s*)?(\d{1,2})[:.](\d{2})(?:\s*[–—−\-]\s*(\d{1,2})[:.](\d{2}))?(?:\s*[·•|]\s*(\d{1,3})\s*мин[а-я]*)?[\s:–—−\-·•|]+(.+)$/i;
        for (var i = 0; i < lines.length; i++) {
            var rawLine = lines[i];
            var line = rawLine.replace(/\s+$/, "");
            var trimmed = line.trim();
            if (!trimmed) continue;
            if (/^план дня(?=$|[\s:·—–|])/i.test(trimmed) && !/\d{1,2}[:.]\d{2}/.test(trimmed)) continue;
            if (/^#{1,4}\s+/.test(trimmed)) continue;
            if (/^[-_=—–\s]{3,}$/.test(trimmed)) continue;
            if (/^поделиться планом(?=$|[\s:·—–|])/i.test(trimmed)) continue;
            if (/^итоги дня(?=$|[\s:·—–|])/i.test(trimmed) && trimmed.length < 60) { cur = null; continue; }
            var fm = /^(?:фокус дня|фокус)\s*[:—–-]\s*(.+)$/i.exec(trimmed);
            if (fm) { focus = cut(clean(fm[1]), MAX_FOCUS); continue; }
            if (tasks.length >= MAX_TASKS) break;
            var indent = (line.match(/^\s+/) || [""])[0].length;
            if (cur && (indent >= 3 || /^[·•→]/.test(trimmed))) {
                var ntext = trimmed.replace(/^[·•→]\s*/, "");
                if (ntext) cur.note = cut(clean((cur.note ? cur.note + " " : "") + ntext), MAX_NOTE);
                continue;
            }
            var tm = timeRe.exec(trimmed);
            var hh = 0, mm = 0;
            if (tm) {
                hh = parseInt(tm[1], 10); mm = parseInt(tm[2], 10);
                if (!isFinite(hh) || !isFinite(mm) || hh > 23 || mm > 59) tm = null;
            }
            if (tm) {
                var t = { time: p2(hh) + ":" + p2(mm), dur: 0, title: "", note: "" };
                if (tm[3] !== undefined && tm[4] !== undefined) {
                    var eh = parseInt(tm[3], 10), em = parseInt(tm[4], 10);
                    if (isFinite(eh) && isFinite(em) && eh <= 23 && em <= 59) {
                        var d = durBetween(t.time, p2(eh) + ":" + p2(em));
                        if (d > 0 && d <= 960) t.dur = d;
                    }
                }
                if (tm[5]) t.dur = Math.min(600, parseInt(tm[5], 10));
                var title = clean(tm[6]);
                var dm = /(?:^|\s|[·•|])(\d{1,3})\s*мин[а-я]*\.?\s*$/i.exec(title);
                if (dm) {
                    if (!t.dur) t.dur = Math.min(600, parseInt(dm[1], 10) || 0);
                    title = title.slice(0, dm.index).trim();
                }
                title = title.replace(/\s*[·•|]\s*\d{1,3}\s*мин[а-я]*\.?\s*$/i, "").trim();
                title = title.replace(/^[\s:–—−\-·•|]+/, "").trim();
                if (title) {
                    t.title = cut(title, MAX_TITLE);
                    tasks.push(t);
                    cur = t;
                    continue;
                }
            }
            var u = trimmed
                .replace(/^[-*•·]\s*/, "")
                .replace(/^\[[ xX✓✔]\]\s*/, "")
                .replace(/^[☐☑✓✔□◻■]\s*/, "")
                .replace(/^\d{1,3}[.)]\s+/, "")
                .trim();
            if (!u) continue;
            var ut = { time: "", dur: 0, title: cut(u, MAX_TITLE), note: "" };
            tasks.push(ut);
            cur = ut;
        }
        if (!tasks.length && !focus) {
            return { error: "НЕ УДАЛОСЬ РАЗОБРАТЬ ПЛАН: НУЖНЫ СТРОКИ ВИДА «09:00 Название» ИЛИ СПИСОК ДЕЛ" };
        }
        return { focus: focus, tasks: tasks.slice(0, MAX_TASKS) };
    }

    function b64urlEncode(bytes) {
        var bin = "";
        for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }

    function b64urlDecode(str) {
        var s = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
        while (s.length % 4) s += "=";
        var bin = atob(s);
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    function encodePlanLink(box) {
        try {
            var payload = { v: 1, d: box.date, f: box.focus || "", t: [] };
            var list = box.manual || [];
            for (var i = 0; i < list.length && payload.t.length < MAX_TASKS; i++) {
                var t = list[i];
                if (!t.title) continue;
                payload.t.push([t.time || "", t.dur || 0, t.title, t.note || ""]);
            }
            var json = JSON.stringify(payload);
            if (typeof TextEncoder === "undefined") return "";
            return b64urlEncode(new TextEncoder().encode(json));
        } catch (e) { return ""; }
    }

    function decodePlanLink(str) {
        try {
            var bytes = b64urlDecode(str);
            if (typeof TextDecoder === "undefined") return null;
            var json = new TextDecoder("utf-8").decode(bytes);
            var payload = JSON.parse(json);
            if (!payload || typeof payload !== "object" || !Array.isArray(payload.t)) return null;
            var tasks = [];
            for (var i = 0; i < payload.t.length && tasks.length < MAX_TASKS; i++) {
                var it = payload.t[i];
                if (!Array.isArray(it)) continue;
                var title = cut(clean(it[2]), MAX_TITLE);
                if (!title) continue;
                var dur = parseInt(it[1], 10);
                if (!isFinite(dur) || dur < 0) dur = 0;
                dur = Math.min(600, dur);
                tasks.push({ time: normTime(it[0]), dur: dur, title: title, note: cut(clean(it[3]), MAX_NOTE) });
            }
            var focus = cut(clean(payload.f), MAX_FOCUS);
            if (!tasks.length && !focus) return null;
            return { focus: focus, tasks: tasks };
        } catch (e) { return null; }
    }

    function clearPlanHash() {
        try {
            var h = String(window.location.hash || "");
            if (h.indexOf("dayplan=") === -1) return;
            if (window.history && typeof window.history.replaceState === "function") {
                window.history.replaceState(null, "", window.location.pathname + window.location.search);
            }
        } catch (e) { /* ignore */ }
    }

    function consumeLinkFromHash(announce) {
        try {
            var hash = String(window.location.hash || "");
            if (hash.indexOf("dayplan=") === -1) return;
            var m = /(?:^#|&)dayplan=([^&]*)/.exec(hash);
            if (!m) return;
            var plan = m[1] ? decodePlanLink(m[1]) : null;
            if (!plan) {
                if (announce) toast("ССЫЛКА НА ПЛАН ПОВРЕЖДЕНА");
                return;
            }
            ui.linkPlan = {
                name: "План из ссылки",
                desc: "Получен по ссылке. Проверьте и решите, заменить ли текущий план.",
                focus: plan.focus, tasks: plan.tasks
            };
            render();
            toast("ПЛАН ИЗ ССЫЛКИ ЖДЁТ В РАЗДЕЛЕ «ПЛАН ДНЯ»");
        } catch (e) { /* ignore */ }
    }

    function copyText(text, okMsg, failMsg) {
        function fallback() {
            var ok = false;
            try {
                var ta = document.createElement("textarea");
                ta.value = text;
                ta.setAttribute("readonly", "");
                ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
                document.body.appendChild(ta);
                ta.select();
                ta.setSelectionRange(0, text.length);
                ok = document.execCommand("copy");
                document.body.removeChild(ta);
            } catch (e) { ok = false; }
            if (ok) toast(okMsg); else toast(failMsg);
        }
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
                navigator.clipboard.writeText(text).then(function () { toast(okMsg); }, fallback);
            } else fallback();
        } catch (e) { fallback(); }
    }

    function download(filename, text, mime) {
        try {
            var blob = new Blob([text], { type: mime });
            var url = URL.createObjectURL(blob);
            var a = document.createElement("a");
            a.href = url;
            a.download = filename;
            a.style.display = "none";
            document.body.appendChild(a);
            a.click();
            setTimeout(function () {
                try { if (a.parentNode) a.parentNode.removeChild(a); } catch (e) { /* ignore */ }
                try { URL.revokeObjectURL(url); } catch (e2) { /* ignore */ }
            }, 1200);
            return true;
        } catch (e) { return false; }
    }

    /* ------------------------------------------------------------------ *
     *  Действия с планом
     * ------------------------------------------------------------------ */

    function blankAddDraft() { return { title: "", time: "", dur: "", note: "" }; }
    function ensureAddDraft() {
        if (!ui.addDraft) ui.addDraft = blankAddDraft();
        return ui.addDraft;
    }

    function commitFocus() {
        var box = ensureState();
        if (!box || ui.focusDraft == null) return;
        var v = cut(clean(ui.focusDraft), MAX_FOCUS);
        if (v !== box.focus) { box.focus = v; save(); }
        ui.focusDraft = box.focus;
    }

    function scheduleFocusSave() {
        clearTimeout(ui.focusTimer);
        ui.focusTimer = setTimeout(function () { commitFocus(); }, 450);
    }

    /* Считывает значения из полей панели в черновики — чтобы действия
       (клик по чекбоксу и т.п.) не теряли недопечатанный текст. */
    function captureDom() {
        var p = document.getElementById(PANEL_ID);
        if (!p) return;
        function val(id) { var el = p.querySelector("#" + id); return el ? el.value : null; }
        var v = val("dp-focus");
        if (v !== null) ui.focusDraft = v;
        if (ui.addDraft) {
            if ((v = val("dp-add-title")) !== null) ui.addDraft.title = v;
            if ((v = val("dp-add-time")) !== null) ui.addDraft.time = v;
            if ((v = val("dp-add-dur")) !== null) ui.addDraft.dur = v;
            if ((v = val("dp-add-note")) !== null) ui.addDraft.note = v;
        }
        if (ui.editDraft) {
            if ((v = val("dp-edit-title")) !== null) ui.editDraft.title = v;
            if ((v = val("dp-edit-time")) !== null) ui.editDraft.time = v;
            if ((v = val("dp-edit-dur")) !== null) ui.editDraft.dur = v;
            if ((v = val("dp-edit-note")) !== null) ui.editDraft.note = v;
        }
        if ((v = val("dp-import-text")) !== null) ui.importDraft = v;
        commitFocus();
    }

    function focusEl(id, select) {
        try {
            var el = document.getElementById(id);
            if (!el) return;
            el.focus({ preventScroll: true });
            if (select && typeof el.select === "function") el.select();
        } catch (e) { /* ignore */ }
    }

    function submitAdd() {
        var box = ensureState();
        if (!box) return;
        var d = ensureAddDraft();
        var title = cut(clean(d.title), MAX_TITLE);
        if (!title) {
            toast("НАПИШИТЕ, ЧТО НУЖНО СДЕЛАТЬ");
            focusEl("dp-add-title");
            return;
        }
        if (!Array.isArray(box.manual)) box.manual = [];
        if (box.manual.length >= MAX_TASKS) { toast("В ПЛАНЕ УЖЕ МАКСИМУМ ДЕЛ: " + MAX_TASKS); return; }
        var timeVal = String(d.time == null ? "" : d.time).trim();
        var time = normTime(timeVal);
        if (timeVal && !time) { toast("ВРЕМЯ УКАЖИТЕ КАК ЧЧ:ММ"); return; }
        var durRaw = String(d.dur == null ? "" : d.dur).trim();
        var dur = 30;
        if (durRaw) {
            var n = parseInt(durRaw, 10);
            if (!isFinite(n) || n < 1) { toast("ДЛИТЕЛЬНОСТЬ — ЦЕЛОЕ ЧИСЛО МИНУТ"); return; }
            dur = Math.min(600, Math.max(5, n));
        }
        var t = {
            id: makeId(),
            title: title,
            time: time,
            dur: dur,
            note: cut(clean(d.note), MAX_NOTE),
            done: false,
            doneAt: null,
            createdAt: Date.now()
        };
        insertSorted(box.manual, t);
        ui.addDraft = blankAddDraft();
        ui.editing = null;
        ui.editDraft = null;
        ui.confirmDel = null;
        save();
        render();
        refreshHome();
        toast("ДЕЛО ДОБАВЛЕНО" + (time ? " · " + time : ""));
    }

    function submitEdit() {
        var box = ensureState();
        var id = ui.editing;
        if (!box || !id || !ui.editDraft) return;
        var t = findTask(box, id);
        if (!t) { ui.editing = null; ui.editDraft = null; render(); return; }
        var d = ui.editDraft;
        var title = cut(clean(d.title), MAX_TITLE);
        if (!title) { toast("НАЗВАНИЕ ДЕЛА НЕ МОЖЕТ БЫТЬ ПУСТЫМ"); focusEl("dp-edit-title"); return; }
        var timeVal = String(d.time == null ? "" : d.time).trim();
        var time = normTime(timeVal);
        if (timeVal && !time) { toast("ВРЕМЯ УКАЖИТЕ КАК ЧЧ:ММ"); return; }
        var durRaw = String(d.dur == null ? "" : d.dur).trim();
        var dur = 0;
        if (durRaw) {
            var n = parseInt(durRaw, 10);
            if (!isFinite(n) || n < 1) { toast("ДЛИТЕЛЬНОСТЬ — ЦЕЛОЕ ЧИСЛО МИНУТ"); return; }
            dur = Math.min(600, Math.max(5, n));
        }
        t.title = title;
        t.time = time;
        t.dur = dur;
        t.note = cut(clean(d.note), MAX_NOTE);
        ui.editing = null;
        ui.editDraft = null;
        save();
        render();
        refreshHome();
        toast("ДЕЛО ОБНОВЛЕНО");
    }

    function startEdit(id) {
        var box = ensureState();
        if (!box) return;
        var t = findTask(box, id);
        if (!t) return;
        ui.editDraft = { title: t.title, time: t.time || "", dur: t.dur ? String(t.dur) : "", note: t.note || "" };
        ui.editing = id;
        ui.confirmDel = null;
        render();
        focusEl("dp-edit-title", true);
    }

    function toggleTask(id) {
        var box = ensureState();
        if (!box) return;
        var t = findTask(box, id);
        if (!t) return;
        t.done = !t.done;
        t.doneAt = t.done ? Date.now() : null;
        save();
        render();
        refreshHome();
        toast(t.done ? ("ВЫПОЛНЕНО · " + cut(t.title, 42)) : ("СНОВА В ПЛАНЕ · " + cut(t.title, 42)));
    }

    function removeTaskConfirmed(id) {
        var box = ensureState();
        if (!box) return;
        var idx = taskIndex(box, id);
        if (idx < 0) { ui.confirmDel = null; render(); return; }
        var removed = box.manual.splice(idx, 1)[0];
        if (ui.confirmDel === id) ui.confirmDel = null;
        if (ui.editing === id) { ui.editing = null; ui.editDraft = null; }
        save();
        render();
        refreshHome();
        toast("ДЕЛО УДАЛЕНО · " + cut(removed.title, 42));
    }

    function moveTask(id, dir) {
        var box = ensureState();
        if (!box) return;
        var idx = taskIndex(box, id);
        if (idx < 0) return;
        var j = idx + (dir < 0 ? -1 : 1);
        if (j < 0 || j >= box.manual.length) return;
        var tmp = box.manual[idx];
        box.manual[idx] = box.manual[j];
        box.manual[j] = tmp;
        save();
        render();
        refreshHome();
    }

    function addTaskDirect(title, time, dur, note) {
        var box = ensureState();
        if (!box) return null;
        var tt = cut(clean(title), MAX_TITLE);
        if (!tt) return null;
        if (!Array.isArray(box.manual)) box.manual = [];
        if (box.manual.length >= MAX_TASKS) return null;
        var dd = (dur === "" || dur == null) ? 30 : (normDur(dur) || 30);
        var t = {
            id: makeId(),
            title: tt,
            time: normTime(time),
            dur: dd,
            note: cut(clean(note), MAX_NOTE),
            done: false,
            doneAt: null,
            createdAt: Date.now()
        };
        insertSorted(box.manual, t);
        save();
        return t;
    }

    /* ------------------------------------------------------------------ *
     *  Модальное окно предпросмотра (живёт в body, вне панели)
     * ------------------------------------------------------------------ */

    function openModal(plan) {
        if (!plan) return;
        ui.editing = null;
        ui.editDraft = null;
        ui.confirmDel = null;
        ui.modal = {
            source: plan.source || "import",
            presetId: plan.presetId || null,
            name: plan.name || "План",
            desc: plan.desc || "",
            focus: cut(clean(plan.focus), MAX_FOCUS),
            tasks: Array.isArray(plan.tasks) ? plan.tasks : []
        };
        render();
    }

    function closeModal() {
        if (!ui.modal) return;
        ui.modal = null;
        render();
    }

    function openPreset(id) {
        var p = presetById(id);
        if (!p) return;
        openModal({ source: "preset", presetId: p.id, name: p.name, desc: p.desc, focus: p.focus, tasks: p.tasks });
    }

    function openLast() {
        var box = ensureState();
        if (!box || !box.last) return;
        openModal({
            source: "last",
            name: "План за " + fmtShort(box.last.date),
            desc: "Ваш план из прошлого дня. Отметки выполнения сбрасываются — дела можно снова отметить.",
            focus: box.last.focus,
            tasks: box.last.tasks
        });
    }

    function openLink() {
        if (!ui.linkPlan) return;
        openModal({
            source: "link",
            name: "План из ссылки",
            desc: ui.linkPlan.desc,
            focus: ui.linkPlan.focus,
            tasks: ui.linkPlan.tasks
        });
    }

    function applyModal(mode) {
        var box = ensureState();
        var m = ui.modal;
        if (!box || !m) return;
        var inc = [], i, t;
        for (i = 0; i < m.tasks.length; i++) {
            t = incomingTask(m.tasks[i]);
            if (t) inc.push(t);
        }
        var f = cut(clean(m.focus), MAX_FOCUS);
        var src = m.source;
        if (mode === "add" && !inc.length) { toast("В ЭТОМ ПЛАНЕ НЕТ ДЕЛ ДЛЯ ДОБАВЛЕНИЯ"); return; }
        if (mode === "replace" && !inc.length && !f) { toast("В ЭТОМ ПЛАНЕ НЕТ НИ ОДНОГО ДЕЛА"); return; }
        if (!Array.isArray(box.manual)) box.manual = [];
        var added = 0, dropped = 0, msg;
        if (mode === "replace") {
            box.manual = inc.slice(0, MAX_TASKS);
            if (f) box.focus = f;
            if (src === "preset") msg = "ПРЕСЕТ ПРИМЕНЁН · ДЕЛ: " + box.manual.length + " · МОЖНО ПРАВИТЬ";
            else if (src === "last") msg = "ПРОШЛЫЙ ПЛАН ВОЗВРАЩЁН · ДЕЛ: " + box.manual.length;
            else if (src === "link") msg = "ПЛАН ИЗ ССЫЛКИ ПРИМЕНЁН · ДЕЛ: " + box.manual.length;
            else msg = "ПЛАН ИМПОРТИРОВАН · ДЕЛ: " + box.manual.length;
        } else {
            for (i = 0; i < inc.length; i++) {
                if (box.manual.length >= MAX_TASKS) { dropped++; continue; }
                insertSorted(box.manual, inc[i]);
                added++;
            }
            if (!box.focus && f) box.focus = f;
            msg = "ДЕЛА ДОБАВЛЕНЫ В ПЛАН · +" + added + (dropped ? " · НЕ ВОШЛО: " + dropped : "");
        }
        if (src === "link") { ui.linkPlan = null; clearPlanHash(); }
        ui.modal = null;
        ui.editing = null;
        ui.editDraft = null;
        ui.confirmDel = null;
        if (src === "import") { ui.importDraft = ""; ui.importError = ""; }
        save();
        render();
        refreshHome();
        toast(msg);
    }

    /* ------------------------------------------------------------------ *
     *  Шеринг
     * ------------------------------------------------------------------ */

    function sharePlan() {
        var box = ensureState();
        if (!box) return;
        if (isPlanEmpty(box)) { toast("ПЛАН ПУСТ — ДОБАВЬТЕ ДЕЛА ИЛИ ФОКУС"); return; }
        var text = exportText(box);
        var title = "План дня · " + fmtShort(box.date);
        var failMsg = "НЕ УДАЛОСЬ СКОПИРОВАТЬ — СКАЧАЙТЕ ФАЙЛ .TXT";
        var okMsg = "ПЛАН СКОПИРОВАН — ВСТАВЬТЕ В ЧАТ";
        try {
            if (navigator.share && typeof navigator.share === "function") {
                var p = navigator.share({ title: title, text: text });
                if (p && typeof p.then === "function") {
                    p.then(function () { toast("ПЛАН ОТПРАВЛЕН"); }, function (err) {
                        if (err && err.name === "AbortError") return;
                        copyText(text, okMsg, failMsg);
                    });
                }
                return;
            }
        } catch (e) { /* переходим к копированию */ }
        copyText(text, okMsg, failMsg);
    }

    function copyPlanText() {
        var box = ensureState();
        if (!box) return;
        if (isPlanEmpty(box)) { toast("ПЛАН ПУСТ — ДОБАВЬТЕ ДЕЛА ИЛИ ФОКУС"); return; }
        copyText(exportText(box), "ПЛАН СКОПИРОВАН — ВСТАВЬТЕ В ЧАТ", "НЕ УДАЛОСЬ СКОПИРОВАТЬ — СКАЧАЙТЕ ФАЙЛ .TXT");
    }

    function copyPlanLink() {
        var box = ensureState();
        if (!box) return;
        if (isPlanEmpty(box)) { toast("ПЛАН ПУСТ — ДОБАВЬТЕ ДЕЛА ИЛИ ФОКУС"); return; }
        var payload = encodePlanLink(box);
        if (!payload) { toast("НЕ УДАЛОСЬ СОБРАТЬ ССЫЛКУ — СКАЧАЙТЕ ФАЙЛ .JSON"); return; }
        var url = window.location.href.split("#")[0] + "#dayplan=" + payload;
        if (url.length > 8000) { toast("ПЛАН СЛИШКОМ БОЛЬШОЙ ДЛЯ ССЫЛКИ — СКАЧАЙТЕ ФАЙЛ .JSON"); return; }
        copyText(url, "ССЫЛКА НА ПЛАН СКОПИРОВАНА — ОТПРАВЬТЕ ЕЁ В ЧАТ", "НЕ УДАЛОСЬ СКОПИРОВАТЬ ССЫЛКУ — СКАЧАЙТЕ ФАЙЛ .JSON");
    }

    function downloadPlan(kind) {
        var box = ensureState();
        if (!box) return;
        if (isPlanEmpty(box)) { toast("ПЛАН ПУСТ — ДОБАВЬТЕ ДЕЛА ИЛИ ФОКУС"); return; }
        var name = "plan-dnya-" + (box.date || todayIso());
        if (kind === "json") {
            if (download(name + ".json", exportJson(box), "application/json;charset=utf-8")) toast("ФАЙЛ СОХРАНЁН: " + name + ".json");
            else toast("НЕ УДАЛОСЬ СКАЧАТЬ ФАЙЛ — ПОПРОБУЙТЕ «КОПИРОВАТЬ ТЕКСТ»");
        } else {
            if (download(name + ".txt", "\ufeff" + exportText(box), "text/plain;charset=utf-8")) toast("ФАЙЛ СОХРАНЁН: " + name + ".txt");
            else toast("НЕ УДАЛОСЬ СКАЧАТЬ ФАЙЛ — ПОПРОБУЙТЕ «КОПИРОВАТЬ ТЕКСТ»");
        }
    }

    function applyImportText() {
        var raw = String(ui.importDraft == null ? "" : ui.importDraft);
        var res = parsePlanText(raw);
        if (!res || res.error) {
            ui.importError = (res && res.error) || "НЕ УДАЛОСЬ РАЗОБРАТЬ ПЛАН";
            render();
            toast(ui.importError);
            return;
        }
        ui.importError = "";
        openModal({ source: "import", name: "Импортированный план", desc: "Проверьте дела и решите, заменить ли ими текущий план.", focus: res.focus, tasks: res.tasks });
    }

    function importText(text) {
        ui.importDraft = String(text == null ? "" : text);
        ui.importError = "";
        var res = parsePlanText(ui.importDraft);
        if (res && !res.error) {
            openModal({ source: "import", name: "Импортированный план", desc: "Проверьте дела и решите, заменить ли ими текущий план.", focus: res.focus, tasks: res.tasks });
        } else {
            ui.importError = (res && res.error) || "НЕ УДАЛОСЬ РАЗОБРАТЬ ПЛАН";
            render();
        }
        return res;
    }

    /* ------------------------------------------------------------------ *
     *  Разметка панели
     * ------------------------------------------------------------------ */

    function fieldHtml(id, type, value, placeholder, label, extra) {
        return '<input id="' + id + '" class="dp-input" type="' + type + '" value="' + esc(value || "") + '" placeholder="' + esc(placeholder || "") + '" aria-label="' + esc(label) + '"' + (extra || "") + '>';
    }

    function addCardHtml(box, st) {
        var ad = ui.addDraft || blankAddDraft();
        var h = '<section class="dp-card" aria-label="Добавить дело">';
        h += '<div class="dp-label-row"><span class="dp-label">ДОБАВИТЬ ДЕЛО</span><span class="dp-side">В ПЛАНЕ: ' + st.total + ' ИЗ ' + MAX_TASKS + '</span></div>';
        h += '<form class="dp-form" data-dp-form="add" autocomplete="off" novalidate>';
        h += '<input id="dp-add-title" class="dp-input" type="text" maxlength="140" placeholder="Что сделать? Например: «Повторить 20 слов»" aria-label="Название нового дела" value="' + esc(ad.title || "") + '">';
        h += '<div class="dp-row3">';
        h += '<label class="dp-fld"><span>ВРЕМЯ</span><input id="dp-add-time" class="dp-input" type="time" aria-label="Время начала" value="' + esc(ad.time || "") + '"></label>';
        h += '<label class="dp-fld"><span>МИНУТ</span><input id="dp-add-dur" class="dp-input" type="number" inputmode="numeric" min="5" max="600" step="5" placeholder="30" aria-label="Длительность в минутах" value="' + esc(ad.dur || "") + '"></label>';
        h += '<div class="dp-fld"><span>ДЕЙСТВИЕ</span><button type="submit" class="dp-btn dp-btn-primary dp-add-submit">+ В ПЛАН</button></div>';
        h += '</div>';
        h += '<input id="dp-add-note" class="dp-input" type="text" maxlength="280" placeholder="Детали или подсказка себе (необязательно)" aria-label="Заметка к новому делу" value="' + esc(ad.note || "") + '">';
        h += '</form>';
        h += '<div class="dp-hint">Время можно не указывать — тогда дело встанет в конец списка. Если время не заполнить, длительность по умолчанию — 30 минут.</div>';
        h += '</section>';
        return h;
    }

    function editFormHtml() {
        var d = ui.editDraft || {};
        var h = '<form class="dp-form" data-dp-form="edit" autocomplete="off" novalidate>';
        h += '<div class="dp-label-row"><span class="dp-label">РЕДАКТИРОВАТЬ ДЕЛО</span><span class="dp-side">СОХРАНИТСЯ ПО «СОХРАНИТЬ»</span></div>';
        h += '<input id="dp-edit-title" class="dp-input" type="text" maxlength="140" placeholder="Название дела" aria-label="Название дела" value="' + esc(d.title || "") + '">';
        h += '<div class="dp-row3">';
        h += '<label class="dp-fld"><span>ВРЕМЯ</span><input id="dp-edit-time" class="dp-input" type="time" aria-label="Время начала" value="' + esc(d.time || "") + '"></label>';
        h += '<label class="dp-fld"><span>МИНУТ</span><input id="dp-edit-dur" class="dp-input" type="number" inputmode="numeric" min="5" max="600" step="5" placeholder="0" aria-label="Длительность в минутах" value="' + esc(d.dur || "") + '"></label>';
        h += '<div class="dp-fld"><span>ГОТОВО</span><button type="submit" class="dp-btn dp-btn-primary">Сохранить</button></div>';
        h += '</div>';
        h += '<input id="dp-edit-note" class="dp-input" type="text" maxlength="280" placeholder="Заметка (необязательно)" aria-label="Заметка к делу" value="' + esc(d.note || "") + '">';
        h += '<div class="dp-edit-row"><button type="button" class="dp-btn dp-btn-ghost dp-btn-s" data-dp-act="edit-cancel">Отмена</button></div>';
        h += '</form>';
        return h;
    }

    function taskHtml(t, i, total) {
        var id = esc(t.id);
        if (ui.confirmDel === t.id) {
            return '<li class="dp-item dp-item-confirm" data-dp-id="' + id + '">'
                + '<div class="dp-confirm-text">Удалить дело «' + esc(t.title) + '»? Это действие нельзя отменить.</div>'
                + '<div class="dp-confirm-row"><button type="button" class="dp-btn dp-btn-danger dp-btn-s" data-dp-act="del-yes" data-dp-id="' + id + '">Удалить</button>'
                + '<button type="button" class="dp-btn dp-btn-ghost dp-btn-s" data-dp-act="del-no" data-dp-id="' + id + '">Отмена</button></div></li>';
        }
        if (ui.editing === t.id && ui.editDraft) {
            return '<li class="dp-item dp-item-edit" data-dp-id="' + id + '">' + editFormHtml() + '</li>';
        }
        var end = endTime(t.time, t.dur);
        var when = "";
        if (t.time) when = t.time + (end ? "–" + end : "");
        if (t.dur) when += (when ? " · " : "") + t.dur + " мин";
        var done = t.done === true;
        var h = '<li class="dp-item' + (done ? ' dp-is-done' : '') + '" data-dp-id="' + id + '">';
        h += '<button type="button" class="dp-check' + (done ? ' is-on' : '') + '" data-dp-act="toggle" data-dp-id="' + id + '" role="checkbox" aria-checked="' + (done ? 'true' : 'false') + '" aria-label="' + (done ? 'Снять отметку выполнения: ' : 'Отметить выполненным: ') + esc(t.title) + '">' + actSvg('check') + '</button>';
        h += '<div class="dp-item-body">';
        if (when || done) {
            h += '<div class="dp-when">' + (when ? '<span>' + esc(when) + '</span>' : '') + (done ? '<span class="dp-done-tag">ВЫПОЛНЕНО</span>' : '') + '</div>';
        }
        h += '<div class="dp-title">' + esc(t.title) + '</div>';
        if (t.note) h += '<div class="dp-note">' + esc(t.note) + '</div>';
        h += '</div>';
        h += '<div class="dp-tools">';
        h += '<button type="button" class="dp-tool" data-dp-act="edit" data-dp-id="' + id + '" aria-label="Изменить дело: ' + esc(t.title) + '" title="Изменить">' + actSvg('edit') + '</button>';
        h += '<button type="button" class="dp-tool dp-tool-del" data-dp-act="del" data-dp-id="' + id + '" aria-label="Удалить дело: ' + esc(t.title) + '" title="Удалить">' + actSvg('del') + '</button>';
        h += '<button type="button" class="dp-tool" data-dp-act="up" data-dp-id="' + id + '" aria-label="Переместить выше: ' + esc(t.title) + '" title="Выше"' + (i <= 0 ? ' disabled' : '') + '>' + actSvg('up') + '</button>';
        h += '<button type="button" class="dp-tool" data-dp-act="down" data-dp-id="' + id + '" aria-label="Переместить ниже: ' + esc(t.title) + '" title="Ниже"' + (i >= total - 1 ? ' disabled' : '') + '>' + actSvg('down') + '</button>';
        h += '</div></li>';
        return h;
    }

    function emptyHtml() {
        return '<div class="dp-empty"><b>Пока ни одного дела</b><span>Добавьте своё первое дело в форме выше — или выберите пресет ниже как основу. План появится только после вашего действия: приложение не составляет его за вас.</span></div>';
    }

    function listCardHtml(box, st) {
        var h = '<section class="dp-card dp-list-card" aria-label="Мой план на сегодня">';
        h += '<div class="dp-label-row"><span class="dp-label">МОЙ ПЛАН НА СЕГОДНЯ</span><span class="dp-side">' + (st.total ? ('ВЫПОЛНЕНО ' + st.done + ' ИЗ ' + st.total + ' · ' + esc(fmtDur(st.minutes))) : 'ПОКА ПУСТО') + '</span></div>';
        if (!st.total) {
            h += emptyHtml();
        } else {
            h += '<div class="dp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + st.pct + '"><i style="width:' + st.pct + '%"></i></div>';
            h += '<ul class="dp-list">';
            for (var i = 0; i < box.manual.length; i++) h += taskHtml(box.manual[i], i, box.manual.length);
            h += '</ul>';
        }
        if (box.last) {
            h += '<div class="dp-last"><span>Прошлый план · ' + esc(fmtShort(box.last.date)) + ' · дел: ' + (box.last.tasks ? box.last.tasks.length : 0) + (box.last.focus ? ' · «' + esc(cut(box.last.focus, 48)) + '»' : '') + '</span>';
            h += '<button type="button" class="dp-btn dp-btn-ghost dp-btn-s" data-dp-act="last-open">Открыть прошлый план</button></div>';
        }
        h += '</section>';
        return h;
    }

    function presetsHtml() {
        var h = '<section class="dp-card dp-presets" aria-label="Пресеты плана дня">';
        h += '<div class="dp-label-row"><span class="dp-label">ПРЕСЕТЫ ПЛАНА ДНЯ</span><span class="dp-side">ШАБЛОНЫ · ВЫБОР ЗА ВАМИ</span></div>';
        h += '<div class="dp-hint dp-presets-lead">Готовые сценарии заполняют план, который потом можно свободно править. Сначала вы увидите предпросмотр и сами решите: заменить текущий план или добавить дела к нему.</div>';
        h += '<div class="dp-preset-grid">';
        for (var i = 0; i < PRESETS.length; i++) {
            var p = PRESETS[i], st = presetStats(p);
            h += '<button type="button" class="dp-preset" data-dp-act="preset-open" data-dp-id="' + esc(p.id) + '" aria-label="Открыть пресет: ' + esc(p.name) + '">';
            h += '<span class="dp-preset-top">' + iconSvg(p.icon) + '<span class="dp-preset-name">' + esc(p.name) + '</span></span>';
            h += '<span class="dp-preset-hint">' + esc(p.hint) + '</span>';
            h += '<span class="dp-preset-meta">' + st.total + ' ' + plural(st.total, "блок", "блока", "блоков") + ' · ' + esc(fmtDur(st.minutes)) + '</span>';
            h += '</button>';
        }
        h += '</div></section>';
        return h;
    }

    function shareHtml() {
        var h = '<section class="dp-card dp-share" aria-label="Поделиться планом">';
        h += '<div class="dp-label-row"><span class="dp-label">ПОДЕЛИТЬСЯ ПЛАНОМ</span><span class="dp-side">ТЕКСТ · ФАЙЛ · ССЫЛКА</span></div>';
        h += '<div class="dp-share-grid">';
        h += '<button type="button" class="dp-btn dp-btn-primary dp-share-main" data-dp-act="share">Поделиться</button>';
        h += '<button type="button" class="dp-btn" data-dp-act="copy-text">Копировать текст</button>';
        h += '<button type="button" class="dp-btn" data-dp-act="download-txt">Скачать .txt</button>';
        h += '<button type="button" class="dp-btn" data-dp-act="download-json">Скачать .json</button>';
        h += '<button type="button" class="dp-btn" data-dp-act="copy-link">Ссылка на план</button>';
        h += '</div>';
        h += '<div class="dp-hint">«Поделиться» откроет системное окно отправки, если оно доступно, иначе скопирует текст плана. Получатель может вставить текст или файл в блок импорта ниже — и план появится у него целиком, вместе с фокусом дня.</div>';
        h += '</section>';
        return h;
    }

    function importHtml() {
        var h = '<section class="dp-card dp-import" aria-label="Импорт плана">';
        h += '<div class="dp-label-row"><span class="dp-label">ИМПОРТ ПЛАНА</span><span class="dp-side">ТЕКСТ · .TXT · .JSON</span></div>';
        h += '<textarea id="dp-import-text" class="dp-textarea" rows="4" spellcheck="false" placeholder="Вставьте сюда план, которым с вами поделились:&#10;09:00 Зарядка&#10;09:30 Чтение&#10;… или JSON / содержимое файла .json" aria-label="Текст плана для импорта">' + esc(ui.importDraft || "") + '</textarea>';
        if (ui.importError) h += '<div class="dp-err" role="alert">' + esc(ui.importError) + '</div>';
        h += '<div class="dp-import-row">';
        h += '<button type="button" class="dp-btn" data-dp-act="import-apply">Проверить и импортировать</button>';
        h += '<label class="dp-btn dp-file-btn">Выбрать файл<input type="file" accept=".json,.txt,.plan,application/json,text/plain" data-dp-file="1" class="dp-file-input" aria-label="Выбрать файл плана"></label>';
        h += '</div>';
        h += '<div class="dp-hint">План не применится сразу: сначала откроется предпросмотр, где вы выберете «Заменить» или «Добавить». Импорт не запускает никаких автопланов и опросов.</div>';
        h += '</section>';
        return h;
    }

    function linkBannerHtml(plan) {
        var n = 0;
        for (var i = 0; i < plan.tasks.length; i++) if (incomingTask(plan.tasks[i])) n++;
        return '<section class="dp-banner" aria-label="План из ссылки"><div class="dp-banner-t"><b>По ссылке пришёл план дня</b><span>'
            + (plan.focus ? esc(cut(plan.focus, 70)) + ' · ' : '') + 'дел: ' + n + '</span></div><div class="dp-banner-b">'
            + '<button type="button" class="dp-btn dp-btn-primary dp-btn-s" data-dp-act="link-open">Открыть план</button>'
            + '<button type="button" class="dp-tool" data-dp-act="link-dismiss" aria-label="Убрать план из ссылки" title="Убрать">' + actSvg('close') + '</button></div></section>';
    }

    function buildHtml(box) {
        var st = statsOf(box);
        var h = '<div class="dp-wrap">';
        if (ui.linkPlan) h += linkBannerHtml(ui.linkPlan);
        h += '<header class="dp-head"><div><div class="dp-kicker">ПЛАН ДНЯ · ВАШ КОНСТРУКТОР</div><h2 class="dp-h2">Мой день</h2><div class="dp-sub">' + esc(fmtDay(box.date)) + '</div></div>';
        h += '<div class="dp-ring" style="background:conic-gradient(var(--dp-amber) ' + st.pct + '%, rgba(255,255,255,.07) 0)" role="img" aria-label="Выполнено ' + st.pct + ' процентов"><span><b>' + st.pct + '%</b><i>выполнено</i></span></div></header>';
        h += '<section class="dp-card dp-focus-card" aria-label="Фокус дня">';
        h += '<div class="dp-label-row"><span class="dp-label">ФОКУС ДНЯ</span><span class="dp-side">СОХРАНЯЕТСЯ САМ</span></div>';
        h += '<input id="dp-focus" class="dp-focus-input" type="text" maxlength="120" autocomplete="off" placeholder="Например: спокойно и по делу сделать главное" aria-label="Фокус дня" value="' + esc(box.focus || "") + '">';
        h += '<div class="dp-hint">Одна фраза о том, каким вы хотите видеть этот день. Это ваш план — приложение ничего не придумывает за вас.</div>';
        h += '</section>';
        h += addCardHtml(box, st);
        h += listCardHtml(box, st);
        h += presetsHtml();
        h += shareHtml();
        h += importHtml();
        h += '<div class="dp-foot">План дня — только ваш. Автопланов и автоопросов больше нет. Вечерние «Итоги дня» по-прежнему можно записать только после 18:00 — утром они закрыты.</div>';
        h += '</div>';
        return h;
    }

    function modalHtml(box) {
        var m = ui.modal;
        var cur = (box && Array.isArray(box.manual)) ? box.manual : [];
        var inc = [], i, t;
        for (i = 0; i < m.tasks.length; i++) {
            t = incomingTask(m.tasks[i]);
            if (t) inc.push(t);
        }
        var total = inc.length, sum = 0, pv = "";
        for (i = 0; i < inc.length; i++) {
            t = inc[i];
            sum += t.dur || 0;
            var end = endTime(t.time, t.dur);
            var w = t.time ? (t.time + (end ? "–" + end : "")) : "";
            if (t.dur) w += (w ? " · " : "") + t.dur + " мин";
            pv += '<div class="dp-pv-item"><div class="dp-pv-when">' + esc(w || "БЕЗ ВРЕМЕНИ") + '</div><div class="dp-pv-title">' + esc(t.title) + '</div>'
                + (t.note ? '<div class="dp-pv-note">' + esc(t.note) + '</div>' : '') + '</div>';
        }
        var kinds = { preset: "ПРЕСЕТ · ПРЕДПРОСМОТР", last: "ПРОШЛЫЙ ПЛАН · ПРЕДПРОСМОТР", import: "ИМПОРТ · ПРЕДПРОСМОТР", link: "ССЫЛКА · ПРЕДПРОСМОТР" };
        var can = total > 0 || !!m.focus;
        var h = '<div class="dp-modal-veil" data-dp-veil="1"><div class="dp-modal dp-root" role="dialog" aria-modal="true" aria-label="Предпросмотр плана: ' + esc(m.name) + '">';
        h += '<div class="dp-modal-head"><div><div class="dp-modal-kicker">' + esc(kinds[m.source] || "ПРЕДПРОСМОТР") + '</div><h3 class="dp-modal-title">' + esc(m.name) + '</h3></div>';
        h += '<button type="button" class="dp-tool dp-modal-x" data-dp-act="modal-close" aria-label="Закрыть предпросмотр" title="Закрыть">' + actSvg('close') + '</button></div>';
        if (m.desc) h += '<div class="dp-modal-desc">' + esc(m.desc) + '</div>';
        h += '<div class="dp-modal-focus"><span>ФОКУС ДНЯ</span><b>' + esc(m.focus || "не задан") + '</b></div>';
        h += '<div class="dp-modal-meta">ДЕЛ: ' + total + ' · ' + esc(fmtDur(sum)) + (cur.length ? ' · СЕЙЧАС В ПЛАНЕ: ' + cur.length : ' · ПЛАН ПУСТ') + '</div>';
        if (total) h += '<div class="dp-modal-list">' + pv + '</div>';
        else h += '<div class="dp-modal-list"><div class="dp-pv-item"><div class="dp-pv-title">В этом плане только фокус дня — дел нет.</div></div></div>';
        h += '<div class="dp-modal-acts">';
        h += '<button type="button" class="dp-btn dp-btn-primary" data-dp-act="modal-replace"' + (can ? '' : ' disabled') + '>' + (cur.length ? "Заменить текущий план" : "Заполнить план") + '</button>';
        if (cur.length && total) h += '<button type="button" class="dp-btn" data-dp-act="modal-add">Добавить ' + total + ' ' + plural(total, "дело", "дела", "дел") + ' к плану</button>';
        h += '<button type="button" class="dp-btn dp-btn-ghost" data-dp-act="modal-close">Отмена</button>';
        h += '</div>';
        h += '<div class="dp-modal-note">' + (cur.length
            ? '«Заменить» очистит текущие ' + cur.length + ' ' + plural(cur.length, "дело", "дела", "дел") + ' и поставит выбранный план. «Добавить» оставит ваш план и вставит новые дела по времени.'
            : 'После подтверждения дела появятся в вашем плане — их можно будет отредактировать, отметить или удалить.') + '</div>';
        h += '</div></div>';
        return h;
    }

    function renderModal(box) {
        var root = document.getElementById(MODAL_ID);
        if (!ui.modal || !box) {
            if (root && root.parentNode) root.parentNode.removeChild(root);
            return;
        }
        if (!root) {
            root = document.createElement("div");
            root.id = MODAL_ID;
            document.body.appendChild(root);
        }
        var html = modalHtml(box);
        if (root.__dpHtml !== html) {
            root.__dpHtml = html;
            root.innerHTML = html;
            try {
                var b = root.querySelector('[data-dp-act="modal-replace"]');
                if (b) b.focus({ preventScroll: true });
            } catch (e) { /* ignore */ }
        }
    }

    /* ------------------------------------------------------------------ *
     *  Рендер панели
     * ------------------------------------------------------------------ */

    function injectCss() {
        if (document.getElementById(CSS_ID)) return;
        var st = document.createElement("style");
        st.id = CSS_ID;
        st.textContent = CSS_TEXT;
        (document.head || document.documentElement).appendChild(st);
    }

    function ensurePanel(view) {
        var panel = document.getElementById(PANEL_ID);
        if (!panel) {
            panel = document.createElement("div");
            panel.id = PANEL_ID;
            panel.className = "dp-root";
            view.insertBefore(panel, view.firstChild);
        }
        /* Прячем старую разметку коуча (ищем только прямых детей вью). */
        for (var i = 0; i < view.children.length; i++) {
            var c = view.children[i];
            if (c === panel) continue;
            if (c.getAttribute("data-dp-legacy") === "1") continue;
            c.setAttribute("data-dp-legacy", "1");
            try { c.style.setProperty("display", "none", "important"); } catch (e) { c.style.display = "none"; }
        }
        return panel;
    }

    function render() {
        try {
            injectCss();
            var view = document.getElementById(VIEW_ID);
            if (!view) return false;
            var panel = ensurePanel(view);
            if (!panel) return false;
            var box = ensureState();
            var html;
            if (!box) {
                html = '<div class="dp-wrap"><div class="dp-card"><div class="dp-label-row"><span class="dp-label">ПЛАН ДНЯ</span></div><div class="dp-hint">Загрузка данных плана…</div></div></div>';
            } else {
                if (prepare(box)) save();
                html = buildHtml(box);
            }
            if (panel.__dpHtml !== html) {
                panel.__dpHtml = html;
                panel.innerHTML = html;
            }
            renderModal(box);
            return true;
        } catch (e) {
            try { if (window.console && console.warn) console.warn("[coach2] render:", e); } catch (e2) { /* ignore */ }
            return false;
        }
    }

    /* ------------------------------------------------------------------ *
     *  События
     * ------------------------------------------------------------------ */

    function inUi(node) {
        if (!node || typeof node.closest !== "function") return false;
        return !!(node.closest("#" + PANEL_ID) || node.closest("#" + MODAL_ID));
    }

    function handleAct(act, el) {
        var id = el.getAttribute("data-dp-id") || "";
        switch (act) {
            case "preset-open": openPreset(id); break;
            case "last-open": openLast(); break;
            case "link-open": openLink(); break;
            case "link-dismiss": ui.linkPlan = null; render(); break;
            case "toggle": toggleTask(id); break;
            case "edit": startEdit(id); break;
            case "edit-cancel": ui.editing = null; ui.editDraft = null; render(); break;
            case "del": ui.confirmDel = id; ui.editing = null; ui.editDraft = null; render(); break;
            case "del-yes": removeTaskConfirmed(id); break;
            case "del-no": ui.confirmDel = null; render(); break;
            case "up": moveTask(id, -1); break;
            case "down": moveTask(id, 1); break;
            case "share": sharePlan(); break;
            case "copy-text": copyPlanText(); break;
            case "copy-link": copyPlanLink(); break;
            case "download-txt": downloadPlan("txt"); break;
            case "download-json": downloadPlan("json"); break;
            case "import-apply": applyImportText(); break;
            case "modal-replace": applyModal("replace"); break;
            case "modal-add": applyModal("add"); break;
            case "modal-close": closeModal(); break;
        }
    }

    function onClick(e) {
        var t = e.target;
        if (!t || typeof t.closest !== "function") return;
        if (!inUi(t)) return;
        if (t.classList && t.classList.contains("dp-modal-veil")) { closeModal(); return; }
        var actEl = t.closest("[data-dp-act]");
        if (!actEl) return;
        if (actEl.hasAttribute("disabled")) return;
        captureDom();
        handleAct(actEl.getAttribute("data-dp-act"), actEl);
    }

    function onSubmit(e) {
        var form = e.target;
        if (!form || typeof form.getAttribute !== "function") return;
        var kind = form.getAttribute("data-dp-form");
        if (!kind) return;
        if (typeof form.closest !== "function" || !form.closest("#" + PANEL_ID)) return;
        if (typeof e.preventDefault === "function") e.preventDefault();
        captureDom();
        if (kind === "add") submitAdd();
        else if (kind === "edit") submitEdit();
    }

    function onInput(e) {
        var t = e.target;
        if (!t || typeof t.getAttribute !== "function") return;
        if (typeof t.closest !== "function" || !t.closest("#" + PANEL_ID)) return;
        var id = t.id || "";
        if (id === "dp-focus") {
            ui.focusDraft = t.value;
            scheduleFocusSave();
            return;
        }
        if (id === "dp-import-text") {
            ui.importDraft = t.value;
            if (ui.importError) {
                ui.importError = "";
                try {
                    var er = t.parentNode ? t.parentNode.querySelector(".dp-err") : null;
                    if (er && er.parentNode) er.parentNode.removeChild(er);
                } catch (e2) { /* ignore */ }
            }
            return;
        }
        var key = FIELD_KEYS[id];
        if (!key) return;
        if (id.indexOf("dp-add-") === 0) { ensureAddDraft()[key] = t.value; return; }
        if (ui.editDraft) ui.editDraft[key] = t.value;
    }

    function onFileChosen(input) {
        var file = input.files && input.files[0];
        if (!file) return;
        if (file.size > 1024 * 1024) {
            ui.importError = "ФАЙЛ СЛИШКОМ БОЛЬШОЙ — МАКСИМУМ 1 МБ";
            render();
            toast(ui.importError);
            return;
        }
        if (typeof FileReader === "undefined") {
            ui.importError = "БРАУЗЕР НЕ УМЕЕТ ЧИТАТЬ ФАЙЛЫ";
            render();
            return;
        }
        var reader = new FileReader();
        reader.onload = function () {
            var text = typeof reader.result === "string" ? reader.result : "";
            ui.importDraft = text;
            ui.importError = "";
            render();
            applyImportText();
        };
        reader.onerror = function () {
            ui.importError = "НЕ УДАЛОСЬ ПРОЧИТАТЬ ФАЙЛ";
            render();
            toast(ui.importError);
        };
        reader.readAsText(file);
    }

    function onChange(e) {
        var t = e.target;
        if (!t || typeof t.getAttribute !== "function") return;
        if (t.getAttribute("data-dp-file") === "1") { onFileChosen(t); return; }
        if (typeof t.closest !== "function" || !t.closest("#" + PANEL_ID)) return;
        if (t.id === "dp-focus") { captureDom(); commitFocus(); refreshHome(); return; }
        if (t.id && t.id.indexOf("dp-") === 0) captureDom();
    }

    function onKeydown(e) {
        var key = e.key || "";
        if (key === "Escape" || key === "Esc" || e.keyCode === 27) {
            if (ui.modal) {
                if (typeof e.preventDefault === "function") e.preventDefault();
                closeModal();
                return;
            }
            if (ui.editing) {
                ui.editing = null;
                ui.editDraft = null;
                render();
                return;
            }
        }
    }

    var handlersInstalled = false;
    function installHandlers() {
        if (handlersInstalled) return;
        handlersInstalled = true;
        document.addEventListener("click", onClick, false);
        document.addEventListener("submit", onSubmit, false);
        document.addEventListener("input", onInput, false);
        document.addEventListener("change", onChange, false);
        document.addEventListener("keydown", onKeydown, false);
    }

    /* ------------------------------------------------------------------ *
     *  CSS (всё под .dp-root / #dp-modal-root — не конфликтует с темой)
     * ------------------------------------------------------------------ */

    var CSS_TEXT = [
        ".dp-root{--dp-bg:#121317;--dp-bg2:#17181d;--dp-panel:#15161a;--dp-line:rgba(235,228,214,.08);--dp-line2:rgba(235,228,214,.16);--dp-amber:#e2be7d;--dp-hi:#f7e3b6;--dp-dim:#9a8358;--dp-text:#ece7dc;--dp-muted:#8b857a;--dp-sans:'Segoe UI',system-ui,-apple-system,'Inter',Roboto,sans-serif;--dp-mono:'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',monospace;color-scheme:dark;font-family:var(--dp-sans);color:var(--dp-text);}",
        "#coach2-panel.dp-root{margin:0 2px 20px;padding:0;}",
        "#coach2-panel .dp-wrap{display:flex;flex-direction:column;gap:11px;max-width:560px;margin:0 auto;}",
        "#coach2-panel .dp-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:4px 2px 2px;}",
        "#coach2-panel .dp-kicker{font:700 8.5px/1.3 var(--dp-mono);letter-spacing:.15em;color:var(--dp-amber);text-transform:uppercase;}",
        "#coach2-panel .dp-h2{margin:7px 0 3px;font:600 26px/1.15 var(--dp-sans);letter-spacing:-.015em;color:var(--dp-hi);}",
        "#coach2-panel .dp-sub{font:500 10px/1.4 var(--dp-mono);letter-spacing:.01em;color:var(--dp-muted);}",
        "#coach2-panel .dp-ring{flex:none;width:62px;height:62px;border-radius:50%;display:grid;place-items:center;position:relative;margin-top:2px;}",
        "#coach2-panel .dp-ring>span{width:50px;height:50px;border-radius:50%;background:#121317;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.15;}",
        "#coach2-panel .dp-ring b{font:700 14px/1 var(--dp-mono);color:var(--dp-hi);}",
        "#coach2-panel .dp-ring i{font:600 5.5px/1 var(--dp-mono);font-style:normal;letter-spacing:.09em;color:var(--dp-muted);text-transform:uppercase;margin-top:3px;}",
        "#coach2-panel .dp-card{background:linear-gradient(180deg,rgba(255,255,255,.022),rgba(255,255,255,0) 60%),var(--dp-bg);border:1px solid var(--dp-line);border-radius:16px;padding:14px;}",
        "#coach2-panel .dp-label-row{display:flex;justify-content:space-between;align-items:center;gap:4px 10px;flex-wrap:wrap;margin-bottom:10px;}",
        "#coach2-panel .dp-label{font:700 9.5px/1.3 var(--dp-mono);letter-spacing:.13em;color:var(--dp-amber);text-transform:uppercase;}",
        "#coach2-panel .dp-side{font:600 7.5px/1.3 var(--dp-mono);letter-spacing:.08em;color:var(--dp-dim);text-transform:uppercase;}",
        "#coach2-panel .dp-hint{font:400 10.5px/1.5 var(--dp-sans);color:var(--dp-muted);margin-top:9px;}",
        "#coach2-panel .dp-focus-input{display:block;width:100%;box-sizing:border-box;background:transparent;border:0;border-bottom:1px dashed var(--dp-line2);border-radius:0;padding:4px 2px 8px;font:600 18px/1.35 var(--dp-sans);color:var(--dp-hi);outline:none;margin:0;-webkit-appearance:none;appearance:none;}",
        "#coach2-panel .dp-focus-input::placeholder{color:#6f6857;font-weight:500;}",
        "#coach2-panel .dp-focus-input:focus{border-bottom-color:rgba(226,190,125,.6);}",
        "#coach2-panel .dp-input,#coach2-panel .dp-textarea{display:block;width:100%;box-sizing:border-box;background:var(--dp-bg2);border:1px solid var(--dp-line);border-radius:11px;min-height:42px;padding:10px 11px;color:var(--dp-text);font:500 13px/1.35 var(--dp-sans);outline:none;margin:0;-webkit-appearance:none;appearance:none;box-shadow:none;}",
        "#coach2-panel .dp-input::placeholder,#coach2-panel .dp-textarea::placeholder{color:#6c6659;opacity:1;}",
        "#coach2-panel .dp-input:focus,#coach2-panel .dp-textarea:focus{border-color:rgba(226,190,125,.55);box-shadow:0 0 0 3px rgba(226,190,125,.08);}",
        "#coach2-panel input.dp-input[type=time]{color-scheme:dark;min-width:0;}",
        "#coach2-panel .dp-textarea{resize:vertical;min-height:96px;font:500 12.5px/1.5 var(--dp-sans);}",
        "#coach2-panel .dp-form{display:flex;flex-direction:column;gap:8px;margin:0;}",
        "#coach2-panel .dp-row3{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,.82fr) minmax(0,1.05fr);gap:8px;align-items:end;}",
        "#coach2-panel .dp-fld{display:flex;flex-direction:column;gap:5px;min-width:0;margin:0;}",
        "#coach2-panel .dp-fld>span{font:600 7px/1 var(--dp-mono);letter-spacing:.1em;color:var(--dp-dim);text-transform:uppercase;padding-left:2px;}",
        "#coach2-panel .dp-btn,.dp-root .dp-btn{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:42px;padding:10px 12px;border-radius:11px;border:1px solid var(--dp-line2);background:rgba(255,255,255,.03);color:var(--dp-text);font:700 9.5px/1.25 var(--dp-mono);letter-spacing:.07em;text-transform:uppercase;cursor:pointer;text-align:center;touch-action:manipulation;box-shadow:none;transition:border-color .15s,background .15s,color .15s;margin:0;width:auto;}",
        "#coach2-panel .dp-btn:hover,.dp-root .dp-btn:hover{border-color:rgba(226,190,125,.4);background:rgba(226,190,125,.06);}",
        "#coach2-panel .dp-btn:active,.dp-root .dp-btn:active{transform:translateY(1px);}",
        "#coach2-panel .dp-btn:focus-visible,.dp-root .dp-btn:focus-visible{outline:2px solid var(--dp-amber);outline-offset:2px;}",
        "#coach2-panel .dp-btn[disabled],.dp-root .dp-btn[disabled]{opacity:.4;cursor:not-allowed;}",
        "#coach2-panel .dp-btn-primary,.dp-root .dp-btn-primary{background:rgba(226,190,125,.14);border-color:rgba(226,190,125,.42);color:var(--dp-hi);}",
        "#coach2-panel .dp-btn-primary:hover,.dp-root .dp-btn-primary:hover{background:rgba(226,190,125,.2);}",
        "#coach2-panel .dp-btn-ghost,.dp-root .dp-btn-ghost{background:transparent;border-color:var(--dp-line);color:var(--dp-muted);}",
        "#coach2-panel .dp-btn-danger,.dp-root .dp-btn-danger{background:rgba(217,107,67,.14);border-color:rgba(217,107,67,.42);color:#f3b39f;}",
        "#coach2-panel .dp-btn-s,.dp-root .dp-btn-s{min-height:34px;padding:7px 10px;font-size:8.5px;border-radius:9px;}",
        "#coach2-panel .dp-add-submit{white-space:nowrap;min-height:42px;font-size:9px;padding:10px 5px;width:100%;}",
        "#coach2-panel .dp-bar{height:6px;border-radius:99px;background:rgba(255,255,255,.06);overflow:hidden;margin:2px 0 11px;}",
        "#coach2-panel .dp-bar>i{display:block;height:100%;width:0;border-radius:99px;background:linear-gradient(90deg,#b89556,#f0d49b);transition:width .3s ease;}",
        "#coach2-panel .dp-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:7px;}",
        "#coach2-panel .dp-item{display:flex;align-items:flex-start;gap:10px;background:var(--dp-bg2);border:1px solid var(--dp-line);border-radius:13px;padding:10px 9px 10px 11px;box-sizing:border-box;}",
        "#coach2-panel .dp-item.dp-is-done{opacity:.64;}",
        "#coach2-panel .dp-check{flex:none;width:26px;height:26px;margin-top:1px;border-radius:8px;border:1.5px solid var(--dp-line2);background:rgba(255,255,255,.02);color:transparent;display:grid;place-items:center;cursor:pointer;padding:0;appearance:none;-webkit-appearance:none;box-shadow:none;transition:background .15s,border-color .15s,color .15s;}",
        "#coach2-panel .dp-check svg{width:15px;height:15px;display:block;}",
        "#coach2-panel .dp-check:hover{border-color:rgba(226,190,125,.6);}",
        "#coach2-panel .dp-check.is-on{background:rgba(226,190,125,.18);border-color:var(--dp-amber);color:var(--dp-hi);}",
        "#coach2-panel .dp-check:focus-visible{outline:2px solid var(--dp-amber);outline-offset:2px;}",
        "#coach2-panel .dp-item-body{flex:1;min-width:0;padding-top:1px;}",
        "#coach2-panel .dp-when{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;font:600 8.5px/1.3 var(--dp-mono);letter-spacing:.05em;color:var(--dp-amber);text-transform:uppercase;}",
        "#coach2-panel .dp-is-done .dp-when{color:var(--dp-dim);}",
        "#coach2-panel .dp-done-tag{font-size:7px;letter-spacing:.08em;border:1px solid rgba(226,190,125,.35);border-radius:4px;padding:1px 4px;color:var(--dp-amber);}",
        "#coach2-panel .dp-title{font:600 14px/1.4 var(--dp-sans);color:var(--dp-text);margin-top:3px;overflow-wrap:anywhere;word-break:break-word;}",
        "#coach2-panel .dp-is-done .dp-title{color:var(--dp-muted);text-decoration:line-through;text-decoration-color:rgba(139,133,122,.6);}",
        "#coach2-panel .dp-note{font:400 11px/1.45 var(--dp-sans);color:var(--dp-muted);margin-top:3px;overflow-wrap:anywhere;}",
        "#coach2-panel .dp-tools{flex:none;display:grid;grid-template-columns:repeat(2,26px);gap:3px;}",
        "#coach2-panel .dp-tool,.dp-root .dp-tool{appearance:none;-webkit-appearance:none;width:26px;height:26px;padding:0;display:grid;place-items:center;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--dp-muted);cursor:pointer;box-shadow:none;}",
        "#coach2-panel .dp-tool svg,.dp-root .dp-tool svg{width:13px;height:13px;display:block;}",
        "#coach2-panel .dp-tool:hover,.dp-root .dp-tool:hover{color:var(--dp-hi);border-color:var(--dp-line2);background:rgba(255,255,255,.03);}",
        "#coach2-panel .dp-tool:focus-visible,.dp-root .dp-tool:focus-visible{outline:2px solid var(--dp-amber);outline-offset:1px;}",
        "#coach2-panel .dp-tool[disabled]{opacity:.25;cursor:default;pointer-events:none;}",
        "#coach2-panel .dp-tool.dp-tool-del:hover{color:#f3b39f;border-color:rgba(217,107,67,.4);}",
        "#coach2-panel .dp-empty{border:1px dashed var(--dp-line2);border-radius:13px;padding:18px 14px;text-align:center;background:rgba(255,255,255,.012);}",
        "#coach2-panel .dp-empty b{display:block;font:600 13.5px/1.4 var(--dp-sans);color:var(--dp-text);margin-bottom:4px;}",
        "#coach2-panel .dp-empty span{display:block;font:400 11px/1.5 var(--dp-sans);color:var(--dp-muted);}",
        "#coach2-panel .dp-item-edit{display:block;padding:11px;background:rgba(226,190,125,.045);border-color:rgba(226,190,125,.25);}",
        "#coach2-panel .dp-edit-row{display:flex;justify-content:flex-end;gap:6px;}",
        "#coach2-panel .dp-item-confirm{flex-direction:column;gap:9px;border-color:rgba(217,107,67,.35);background:rgba(217,107,67,.06);}",
        "#coach2-panel .dp-confirm-text{font:500 12.5px/1.5 var(--dp-sans);color:var(--dp-text);overflow-wrap:anywhere;}",
        "#coach2-panel .dp-confirm-row{display:flex;gap:6px;flex-wrap:wrap;}",
        "#coach2-panel .dp-last{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:11px;padding-top:11px;border-top:1px solid var(--dp-line);}",
        "#coach2-panel .dp-last>span{font:500 10.5px/1.45 var(--dp-sans);color:var(--dp-muted);min-width:0;overflow-wrap:anywhere;}",
        "#coach2-panel .dp-presets-lead{margin-top:0;}",
        "#coach2-panel .dp-preset-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px;}",
        "#coach2-panel .dp-preset{appearance:none;-webkit-appearance:none;display:flex;flex-direction:column;align-items:stretch;text-align:left;gap:3px;min-height:102px;padding:11px 11px 10px;border:1px solid var(--dp-line);border-radius:14px;background:linear-gradient(160deg,rgba(255,255,255,.045),rgba(255,255,255,.008));color:var(--dp-text);cursor:pointer;transition:border-color .15s,background .15s;font-family:var(--dp-sans);box-shadow:none;margin:0;width:auto;}",
        "#coach2-panel .dp-preset:hover{border-color:rgba(226,190,125,.42);background:linear-gradient(160deg,rgba(226,190,125,.09),rgba(255,255,255,.008));}",
        "#coach2-panel .dp-preset:focus-visible{outline:2px solid var(--dp-amber);outline-offset:2px;}",
        "#coach2-panel .dp-preset-top{display:flex;align-items:center;gap:7px;}",
        "#coach2-panel .dp-ico{width:19px;height:19px;flex:none;color:var(--dp-amber);opacity:.85;}",
        "#coach2-panel .dp-preset-name{font:600 12.5px/1.3 var(--dp-sans);color:var(--dp-text);letter-spacing:0;text-transform:none;}",
        "#coach2-panel .dp-preset-hint{font:400 10px/1.4 var(--dp-sans);color:var(--dp-muted);flex:1;letter-spacing:0;text-transform:none;}",
        "#coach2-panel .dp-preset-meta{margin-top:4px;font:600 7.5px/1.3 var(--dp-mono);letter-spacing:.07em;color:var(--dp-dim);text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
        "#coach2-panel .dp-share-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}",
        "#coach2-panel .dp-share-main{grid-column:1 / -1;}",
        "#coach2-panel .dp-import-row{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,.8fr);gap:8px;margin-top:8px;}",
        "#coach2-panel .dp-file-btn{position:relative;overflow:hidden;cursor:pointer;}",
        "#coach2-panel .dp-file-input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer;font-size:0;}",
        "#coach2-panel .dp-err{margin-top:8px;font:600 9.5px/1.5 var(--dp-mono);letter-spacing:.04em;color:#f3b39f;background:rgba(217,107,67,.09);border:1px solid rgba(217,107,67,.3);border-radius:10px;padding:8px 10px;}",
        "#coach2-panel .dp-banner{display:flex;flex-direction:column;gap:9px;padding:12px 13px;border:1px solid rgba(226,190,125,.35);border-left:3px solid var(--dp-amber);border-radius:13px;background:rgba(226,190,125,.07);}",
        "#coach2-panel .dp-banner-t b{display:block;font:600 13px/1.4 var(--dp-sans);color:var(--dp-hi);}",
        "#coach2-panel .dp-banner-t span{display:block;font:400 11px/1.5 var(--dp-sans);color:var(--dp-muted);margin-top:2px;}",
        "#coach2-panel .dp-banner-b{display:flex;gap:6px;align-items:center;}",
        "#coach2-panel .dp-foot{font:400 10px/1.55 var(--dp-sans);color:var(--dp-muted);padding:2px 4px 4px;text-align:center;}",
        "@media (max-width:360px){#coach2-panel .dp-row3{grid-template-columns:minmax(0,1fr) minmax(0,1fr);}#coach2-panel .dp-row3 .dp-fld:last-child{grid-column:1 / -1;}}",
        ".dp-modal-veil{position:fixed;inset:0;z-index:1300;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(5,5,7,.74);-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px);box-sizing:border-box;animation:dpFade .16s ease-out both;}",
        ".dp-modal{width:100%;max-width:430px;max-height:88vh;max-height:88dvh;overflow-y:auto;-webkit-overflow-scrolling:touch;background:linear-gradient(180deg,#1b1c22,#111216 70%);border:1px solid rgba(235,228,214,.14);border-radius:20px;padding:18px 16px 16px;box-shadow:0 30px 80px rgba(0,0,0,.65);box-sizing:border-box;animation:dpRise .2s ease-out both;}",
        ".dp-modal .dp-modal-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;}",
        ".dp-modal .dp-modal-kicker{font:700 8.5px/1.2 var(--dp-mono);letter-spacing:.13em;color:var(--dp-amber);text-transform:uppercase;}",
        ".dp-modal .dp-modal-title{margin:7px 0 0;font:600 21px/1.25 var(--dp-sans);color:var(--dp-hi);letter-spacing:-.01em;}",
        ".dp-modal .dp-modal-x{flex:none;width:30px;height:30px;}",
        ".dp-modal .dp-modal-desc{margin:8px 0 0;font:400 12px/1.55 var(--dp-sans);color:var(--dp-muted);}",
        ".dp-modal .dp-modal-focus{margin-top:11px;padding:9px 11px;border:1px solid var(--dp-line);border-radius:11px;background:rgba(255,255,255,.022);}",
        ".dp-modal .dp-modal-focus span{display:block;font:600 7.5px/1.2 var(--dp-mono);letter-spacing:.1em;color:var(--dp-dim);text-transform:uppercase;margin-bottom:4px;}",
        ".dp-modal .dp-modal-focus b{font:600 13px/1.4 var(--dp-sans);color:var(--dp-hi);overflow-wrap:anywhere;}",
        ".dp-modal .dp-modal-meta{margin-top:10px;font:600 8px/1.4 var(--dp-mono);letter-spacing:.06em;color:var(--dp-dim);text-transform:uppercase;}",
        ".dp-modal .dp-modal-list{margin-top:9px;display:flex;flex-direction:column;max-height:36vh;max-height:36dvh;overflow-y:auto;border:1px solid var(--dp-line);border-radius:12px;background:rgba(0,0,0,.18);padding:2px 11px;}",
        ".dp-modal .dp-pv-item{padding:9px 0;border-bottom:1px solid var(--dp-line);}",
        ".dp-modal .dp-pv-item:last-child{border-bottom:0;}",
        ".dp-modal .dp-pv-when{font:600 8px/1.3 var(--dp-mono);letter-spacing:.07em;color:var(--dp-amber);text-transform:uppercase;}",
        ".dp-modal .dp-pv-title{font:600 12.5px/1.4 var(--dp-sans);color:var(--dp-text);margin-top:2px;overflow-wrap:anywhere;}",
        ".dp-modal .dp-pv-note{font:400 10.5px/1.45 var(--dp-sans);color:var(--dp-muted);margin-top:1px;overflow-wrap:anywhere;}",
        ".dp-modal .dp-modal-acts{display:flex;flex-direction:column;gap:7px;margin-top:13px;}",
        ".dp-modal .dp-modal-note{margin-top:9px;font:400 10px/1.5 var(--dp-sans);color:var(--dp-muted);}",
        "@keyframes dpFade{from{opacity:0}to{opacity:1}}",
        "@keyframes dpRise{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:none}}",
        "@media (prefers-reduced-motion:reduce){.dp-root *{transition:none !important;animation:none !important;} .dp-modal-veil,.dp-modal{animation:none !important;}}"
    ].join("\n");

    /* ------------------------------------------------------------------ *
     *  Публичный API и запуск
     * ------------------------------------------------------------------ */

    var api = {
        version: "2.0.0-manual",
        render: render,
        refresh: render,
        presets: PRESETS,
        getState: function () { return ensureState(); },
        exportText: function () { return exportText(ensureState()); },
        exportJson: function () { return exportJson(ensureState()); },
        parseText: parsePlanText,
        importText: importText,
        addTask: function (title, time, dur, note) {
            var t = addTaskDirect(title, time, dur, note);
            if (t) { render(); refreshHome(); }
            return t;
        },
        openPreset: openPreset
    };
    api.manualAdd = api.addTask;
    api.manualList = function () {
        var b = ensureState();
        return b && Array.isArray(b.manual) ? b.manual.slice() : [];
    };
    api.manualToggle = function (id) { toggleTask(id); return api.manualList(); };
    api.manualDelete = function (id) {
        var b = ensureState();
        if (b) { var i = taskIndex(b, id); if (i >= 0) { b.manual.splice(i, 1); save(); render(); refreshHome(); } }
        return api.manualList();
    };
    api.manualMove = function (id, dir) { moveTask(id, dir == null ? 1 : dir); return api.manualList(); };

    window.Coach2Module = api;
    window.coach2Module = api;
    try { window.__MODULES = window.__MODULES || {}; window.__MODULES["coach2"] = true; } catch (e) { /* ignore */ }
    window.renderCoach = render;
    window.refreshCoach = render;

    function boot() {
        try { injectCss(); } catch (e) { /* ignore */ }
        installHandlers();
        try { window.addEventListener("hashchange", function () { consumeLinkFromHash(true); }); } catch (e2) { /* ignore */ }
        consumeLinkFromHash(true);
        render();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
        boot();
    }
})();
