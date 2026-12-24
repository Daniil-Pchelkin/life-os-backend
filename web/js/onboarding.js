/* =====================================================================
   ONBOARDING.JS — первый запуск за 90 секунд
   ---------------------------------------------------------------------
   4 вопроса → «персональный старт»: три перехода в подходящие разделы,
   одна привычка с понятным названием и рекомендуемое время дня.

   Правила модуля:
   • никаких внешних ресурсов — только inline SVG и CSS @keyframes;
   • пользовательские данные в innerHTML — только через esc();
   • работает без state (typeof state !== "undefined") и не падает на
     мусоре в state.modules.onboarding;
   • окно показывает сам модуль: оверлей добавляется в body и снимается
     после прохождения или «ПРОПУСТИТЬ».
   ===================================================================== */
(function () {
    "use strict";

    window.__MODULES = window.__MODULES || {};

    var VERSION = 1;
    var STYLE_ID = "onb-css";
    var OVERLAY_ID = "onb-overlay";
    var MAX_ANSWERS = 4;

    /* ---------------- ВОПРОСЫ ----------------
       Каждый вариант несёт интерпретацию: разделы, привычку и время.
       Тексты — простые, без интерактивных жаргонов. */
    var QUESTIONS = [
        {
            id: "goal",
            n: "01",
            title: "Зачем ты здесь?",
            hint: "Выбери, что важнее прямо сейчас. От этого зависит маршрут.",
            options: [
                {
                    id: "body",
                    label: "Тело и сон",
                    share: "хочу высыпаться и чувствовать себя бодро",
                    icon: "body",
                    sections: ["health"],
                    habit: "Ложиться спать до 23:30",
                    habitHow: "5 дней в неделю. Отмечай честно: во сколько лёг на самом деле.",
                    time: "22:30",
                    timeWhy: "час до сна: так уснуть раньше проще всего"
                },
                {
                    id: "mind",
                    label: "Разум и обучение",
                    share: "хочу учиться регулярно, без рывков",
                    icon: "mind",
                    sections: ["courses"],
                    habit: "20 минут учёбы в день",
                    habitHow: "Один модуль курса это ~15–20 минут. Не больше: главное каждый день.",
                    time: "19:00",
                    timeWhy: "после работы, но до вечера, когда внимание ещё есть"
                },
                {
                    id: "money",
                    label: "Деньги и работа",
                    share: "хочу понимать, куда уходят деньги",
                    icon: "money",
                    sections: ["finance"],
                    habit: "Записать все траты за день",
                    habitHow: "Одна минута вечером: загляни в банк и вбей суммы как есть.",
                    time: "21:00",
                    timeWhy: "перед сном всегда рядом телефон, а память к утру подводит"
                },
                {
                    id: "people",
                    label: "Отношения и общение",
                    share: "хочу не терять связь с близкими",
                    icon: "people",
                    sections: ["records"],
                    habit: "Один честный разговор в день",
                    habitHow: "Позвонить или написать тому, кому давно не писал. Достаточно пяти минут.",
                    time: "18:30",
                    timeWhy: "по дороге домой есть свободные пять минут"
                },
                {
                    id: "meaning",
                    label: "Смысл и дисциплина",
                    share: "хочу делать то, что решил, и не срываться",
                    icon: "meaning",
                    sections: ["habits"],
                    habit: "Отметить выполненное за день",
                    habitHow: "Три пункта максимум. Отметка ничего не требует, просто фиксирует.",
                    time: "21:30",
                    timeWhy: "вечером видно весь день целиком"
                }
            ]
        },
        {
            id: "time",
            n: "02",
            title: "Сколько времени в день ты готов выделять?",
            hint: "Выбери честное число. План на пять минут обычно выполняется, на час уже нет.",
            options: [
                { id: "t10", label: "10 минут", share: "маленький, но каждый день", time: "07:30", slot: 10 },
                { id: "t20", label: "20 минут", share: "уже заметный шаг", time: "08:00", slot: 20 },
                { id: "t40", label: "40 минут", share: "серьёзный настрой", time: "19:30", slot: 40 },
                { id: "t60", label: "60+ минут", share: "готов вкладываться по-крупному", time: "20:00", slot: 60 }
            ]
        },
        {
            id: "block",
            n: "03",
            title: "Что мешает чаще всего?",
            hint: "Не для оценки: подберём обход вместо силы воли.",
            options: [
                {
                    id: "energy", label: "Нет сил", share: "прихожу домой выжатый",
                    tip: "Тогда план должен быть коротким: 10 минут вместо часа. Начинай с самого лёгкого блока: он вернёт силы лучше, чем отдых.",
                    habitShort: "Пятнадцатиминутная прогулка после работы",
                    habitHow: "Пешком от остановки или вокруг дома. Не для «спорта»: чтобы разгрузить голову."
                },
                {
                    id: "memory", label: "Не помню", share: "приду домой, и всё вылетает",
                    tip: "Память тут ни при чём. В дне просто нет места. Поставь напоминание на конкретное время и привяжи дело к привычному действию.",
                    habitShort: "Назвать завтрашнее дело вслух перед сном",
                    habitHow: "Одно дело, конкретное и с временем. Скажешь вслух, не забудешь."
                },
                {
                    id: "scroll", label: "Застреваю в соцсетях", share: "пять минут стали часом",
                    tip: "С телефоном не воюй. Убери один часовой слот. Начни с одного раза в день, не со всех сразу.",
                    habitShort: "Один час в день без ленты",
                    habitHow: "Тот же час каждый день. Телефон на это время в другой комнате."
                },
                {
                    id: "meaning", label: "Не вижу смысла", share: "не понимаю, зачем всё это",
                    tip: "Смысл появляется, когда что-то делаешь. Начни с одной вещи, которая реально изменит неделю, и проверь через 7 дней.",
                    habitShort: "Записать одну вещь, которая стала лучше за день",
                    habitHow: "Одна строка в день вечером. Через неделю станет видно, есть ли смысл."
                },
                {
                    id: "other", label: "Другое", share: "своя причина",
                    tip: "Раз причина не названа, начнём с малого: одна привычка и одно конкретное время. Остальное уточним по дневнику.",
                    habitShort: "Три минуты на одну выбранную привычку",
                    habitHow: "Начни по-малому и смотри, что получится через неделю."
                }
            ]
        },
        {
            id: "start",
            n: "04",
            title: "Готов начать сегодня?",
            hint: "От этого зависит только одно: когда появится первый шаг.",
            options: [
                {
                    id: "today", label: "Да, сегодня",
                    share: "стартую сейчас",
                    tip: "Первый шаг на сегодня. Лучше сделать его пораньше, не откладывай на завтра.",
                    dayWord: "ПЕРВЫЙ ШАГ: СЕГОДНЯ"
                },
                {
                    id: "tomorrow", label: "Завтра",
                    share: "с понедельника, с завтрашнего утра",
                    tip: "Ок. Сегодня только настройка, первый шаг завтра утром. Сделай его.",
                    dayWord: "ПЕРВЫЙ ШАГ: ЗАВТРА"
                },
                {
                    id: "look", label: "Только посмотрю",
                    share: "сначала хочу разобраться",
                    tip: "Ничего не запускаем. Посмотри разделы, а решишь, вернёшься к настройке из профиля.",
                    dayWord: "РЕЖИМ ПРОСМОТРА"
                }
            ]
        }
    ];

    /* Раздел → подпись и иконка. Индексы sections — из опций вопросов. */
    var SECTIONS = {
        health: { ru: "ЗДОРОВЬЕ", sub: "сон, давление, самочувствие", icon: "body", view: "health" },
        courses: { ru: "КУРСЫ", sub: "обучение по модулям", icon: "mind", view: "courses" },
        finance: { ru: "ФИНАНСЫ", sub: "баланс, траты, цели", icon: "money", view: "finance" },
        habits: { ru: "ПРИВЫЧКИ", sub: "то, что делаешь каждый день", icon: "meaning", view: "habits" },
        records: { ru: "ЛИЧНОЕ", sub: "дневник и записи о себе", icon: "people", view: "records" },
        home: { ru: "ГЛАВНАЯ", sub: "план дня и прогресс", icon: "meaning", view: "home" }
    };

    /* Цель → запасные разделы, если основного в приложении нет. */
    var GOAL_FALLBACK = {
        body: ["health", "habits", "home"],
        mind: ["courses", "health", "home"],
        money: ["finance", "home", "habits"],
        people: ["records", "home", "habits"],
        meaning: ["habits", "home", "courses"]
    };

    var UI = {
        step: 0,
        answers: {},
        shownAt: 0,
        open: false,
        closing: false
    };

    /* ---------------- УТИЛИТЫ ---------------- */

    function esc(s) {
        try {
            var f = window.escHtml;
            if (typeof f === "function") return String(f(s == null ? "" : s));
        } catch (e) { /* ниже — своя копия */ }
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function byId(id) {
        try {
            return (typeof document !== "undefined" && document && typeof document.getElementById === "function") ? document.getElementById(id) : null;
        } catch (e) { return null; }
    }

    function obj(v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }

    function st() {
        try { return (typeof window.state !== "undefined" && obj(window.state)) ? window.state : null; } catch (e) { return null; }
    }

    function save() {
        try { if (typeof window.saveState === "function") window.saveState(); } catch (e) { /* нет сохранения — не критично */ }
    }

    function toast(msg) {
        try { if (typeof window.showToast === "function") window.showToast(msg); } catch (e) { /* тихо */ }
    }

    /* Контейнер модуля в state: всё, что испорчено снаружи, заменяем. */
    function ensureBox() {
        try {
            if (!window.state || typeof window.state !== "object" || Array.isArray(window.state)) window.state = {};
            var s = window.state;
            if (!s.modules || typeof s.modules !== "object" || Array.isArray(s.modules)) s.modules = {};
            var m = s.modules;
            var o = m.onboarding;
            if (!o || typeof o !== "object" || Array.isArray(o)) { o = {}; m.onboarding = o; }
            if (o.done !== true && o.done !== false) o.done = false;
            if (o.skipped !== true && o.skipped !== false) o.skipped = false;
            if (!o.answers || typeof o.answers !== "object" || Array.isArray(o.answers)) o.answers = {};
            if (!o.rec || typeof o.rec !== "object" || Array.isArray(o.rec)) o.rec = null;
            return o;
        } catch (e) { return null; }
    }

    /* Состояние модуля для чтения (без записи в state). */
    function read(normalized) {
        var s = st();
        var raw = s ? obj(obj(s.modules).onboarding) : {};
        return {
            done: raw.done === true,
            skipped: raw.skipped === true,
            answers: obj((normalized && normalized.answers) || raw.answers),
            rec: obj((normalized && normalized.rec) || raw.rec),
            version: raw.version === VERSION ? VERSION : 0
        };
    }

    /* Приводим вход к безопасной форме и возвращаем. Всё мусорное — в null. */
    function normalizeState(v) {
        try {
            if (!obj(v)) return v;                       // null/число/строка — не массив state
            if (!obj(v.modules)) v.modules = {};
            var o = v.modules.onboarding;
            if (!obj(o)) { o = {}; v.modules.onboarding = o; }
            if (o.done !== true) o.done = false;
            if (o.skipped !== true) o.skipped = false;
            if (!obj(o.answers)) o.answers = {};
            if (!obj(o.rec)) o.rec = null;
            o.version = VERSION;
            return v;
        } catch (e) {
            return v;
        }
    }

    /* ---------------- НАВИГАЦИЯ ---------------- */

    function knownViews() {
        var out = {};
        Object.keys(SECTIONS).forEach(function (k) { out[SECTIONS[k].view] = true; });
        return out;
    }

    function hasView(name) {
        try {
            if (byId("view-" + name)) return true;
            var s = st();
            var nav = obj(s && obj(s.modules).nav);
            if (obj(nav.views) && nav.views[name]) return true;
            if (Array.isArray(s && s.views)) return s.views.indexOf(name) >= 0;
        } catch (e) { /* нет данных — считаем, что нет */ }
        return false;
    }

    function go(view) {
        var v = String(view || "").replace(/[^a-z0-9_]/gi, "");
        if (!v) return false;
        try {
            if (typeof window.switchView === "function") { window.switchView(v); return true; }
        } catch (e) { /* кнопка всё равно нажмётся */ }
        return false;
    }

    /* ---------------- РЕКОМЕНДАЦИИ ---------------- */

    function findOption(qid, oid) {
        for (var i = 0; i < QUESTIONS.length; i++) {
            if (QUESTIONS[i].id !== qid) continue;
            var opts = QUESTIONS[i].options;
            for (var j = 0; j < opts.length; j++) if (opts[j].id === oid) return opts[j];
        }
        return null;
    }

    function minutesOf(opt) {
        var n = (opt && opt.slot) || 10;
        return Math.max(10, Math.min(60, Number(n) || 10));
    }
    /* у времени «60+ минут» ответ дня — 60 минут, но хранить «+» всё равно надо */
    QUESTIONS[1].options.forEach(function (o) { o.minutes = minutesOf(o); });

    /* Ключевая функция: ответы → персональный старт.
       Чистая и детерминированная: одинаковые ответы дают один и тот же итог. */
    function recs(answers) {
        var a = obj(answers);
        var goal = findOption("goal", a.goal) || QUESTIONS[0].options[0];
        var time = findOption("time", a.time) || QUESTIONS[1].options[1];
        var block = findOption("block", a.block) || QUESTIONS[2].options[0];
        var start = findOption("start", a.start) || QUESTIONS[3].options[0];

        var minutes = minutesOf(time);

        /* Три раздела: основной маршрут → вторичный по цели → «Главная». */
        var picks = [];
        var chain = (GOAL_FALLBACK[goal.id] || ["home"]).slice();
        for (var i = 0; i < chain.length && picks.length < 3; i++) if (picks.indexOf(chain[i]) === -1) picks.push(chain[i]);
        var extra = ["habits", "home", "courses", "health", "finance", "records"];
        for (var j = 0; j < extra.length && picks.length < 3; j++) if (picks.indexOf(extra[j]) === -1) picks.push(extra[j]);

        var cards = picks.map(function (key) {
            var s = SECTIONS[key] || SECTIONS.home;
            var isMain = key === chain[0];
            return {
                key: key,
                view: s.view,
                title: s.ru,
                sub: isMain ? "главный план под твою цель" : s.sub,
                main: isMain,
                icon: s.icon,
                available: hasView(s.view)
            };
        });

        /* Привычка: при «не вижу смысла» — своя, при нехватке сил — короткая. */
        var blockId = block.id;
        var h = null;
        if (minutes <= 10 || blockId === "energy") {
            if (minutes <= 10) {
                h = {
                    title: "10 минут на выбранное дело",
                    how: "Один и тот же маленький слот каждый день. Время удобное именно тебе.",
                    why: "при " + minutes + " минутах в день важнее регулярность, чем объём"
                };
            } else {
                h = { title: block.habitShort || goal.habit, how: block.habitHow || goal.habitHow, why: "в обход главной помехи: " + String(block.share || "") };
            }
        } else {
            h = { title: goal.habit, how: goal.habitHow, why: "растёт из твоей цели: " + String(goal.share || "") };
        }

        /* Время дня: у короткого слота — своё, иначе — из цели. */
        var timeOfDay = minutes <= 10 ? time.time : goal.time;
        var timeWhy = minutes <= 10 ? "короткий слот лучше встаёт в утро или в обед" : goal.timeWhy;
        if (blockId === "scroll") timeWhy = "тот же час каждый день: так проще выключиться";

        return {
            goal: goal.id,
            goalLabel: goal.label,
            time: time.id,
            minutes: minutes,
            block: blockId,
            start: start.id,
            cards: cards,
            habit: h,
            planTime: timeOfDay,
            planTimeWhy: timeWhy,
            dayWord: start.dayWord || "ПЕРВЫЙ ШАГ",
            tip: start.tip || "",
            blockTip: block.tip || ""
        };
    }

    function shouldShow(normalized) {
        var r = read(normalized);
        if (r.done || r.skipped) return false;
        return true;
    }

    /* ---------------- ИЛЛЮСТРАЦИЯ ----------------
       Четыре узла и соединяющая линия — рисунок «сколько шагов до старта».
       Анимация чисто CSS: линия «рисуется» через stroke-dasharray. */
    function artSvg() {
        return '<svg class="onb-art" viewBox="0 0 240 64" role="img" aria-label="Четыре шага к старту">' +
            '<path class="onb-art-line" d="M14 38 H54 L74 20 H116 L136 44 H178 L198 26 H226" ' +
            'fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>' +
            '<g class="onb-node n1"><circle cx="14" cy="38" r="4"/></g>' +
            '<g class="onb-node n2"><circle cx="74" cy="20" r="4"/></g>' +
            '<g class="onb-node n3"><circle cx="136" cy="44" r="4"/></g>' +
            '<g class="onb-node n4"><circle cx="198" cy="26" r="4"/></g>' +
            '<g class="onb-node n5"><circle cx="226" cy="26" r="2.4"/></g>' +
            '</svg>';
    }

    function iconSvg(name) {
        var B = 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
        if (name === "body") return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM5 20c0-4 3-7 7-7s7 3 7 7" ' + B + '/></svg>';
        if (name === "mind") return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M4 6h7a2 2 0 0 1 2 2v10a2 2 0 0 0-2-2H4zM20 6h-7a2 2 0 0 0-2 2v10a2 2 0 0 1 2-2h7z" ' + B + '/></svg>';
        if (name === "money") return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><rect x="3" y="7" width="18" height="11" rx="1.5" ' + B + '/><path d="M3 11h18M7 15h3" ' + B + '/></svg>';
        if (name === "people") return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><circle cx="9" cy="9" r="3" ' + B + '/><path d="M3 19c0-3 2.7-5 6-5s6 2 6 5" ' + B + '/><path d="M17 7a2.6 2.6 0 0 1 0 5M18 19c0-2 -.6-3.4-1.8-4.4" ' + B + '/></svg>';
        if (name === "meaning") return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M12 2.5l2.6 6.1 6.4.6-4.9 4.3 1.5 6.3L12 16.4l-5.6 3.4 1.5-6.3-4.9-4.3 6.4-.6z" ' + B + '/></svg>';
        return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8" ' + B + '/></svg>';
    }

    function checkSvg() {
        return '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">' +
            '<path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    }

    /* ---------------- РАЗМЕТКА ---------------- */

    function stepDots(step) {
        var out = "";
        for (var i = 0; i < QUESTIONS.length; i++) {
            out += '<i class="onb-dot' + (i === step ? " on" : (i < step ? " past" : "")) + '" data-onb-act="step" data-i="' + i + '"></i>';
        }
        return '<div class="onb-dots" aria-hidden="true">' + out + '</div>';
    }

    function questionHtml() {
        var step = Math.max(0, Math.min(QUESTIONS.length - 1, UI.step | 0));
        var q = QUESTIONS[step];
        var picked = UI.answers[q.id];
        var opts = q.options.map(function (o, i) {
            var on = picked === o.id;
            return '<button type="button" class="onb-opt' + (on ? " on" : "") + '" data-onb-act="pick" data-q="' + esc(q.id) + '" data-v="' + esc(o.id) + '" style="animation-delay:' + (i * 45) + 'ms">' +
                '<span class="onb-opt-ic">' + iconSvg(o.icon || "") + '</span>' +
                '<span class="onb-opt-t">' + esc(o.label) + '</span>' +
                (o.share ? '<span class="onb-opt-s">' + esc(o.share) + '</span>' : '') +
                '<span class="onb-opt-k">' + checkSvg() + '</span>' +
                '</button>';
        }).join("");
        return '<div class="onb-q" data-step="' + step + '">' +
            '<div class="onb-q-n">ВОПРОС ' + esc(q.n) + ' / 04</div>' +
            '<div class="onb-q-t">' + esc(q.title) + '</div>' +
            '<div class="onb-q-h">' + esc(q.hint) + '</div>' +
            '<div class="onb-opts">' + opts + '</div>' +
            '</div>';
    }

    function resultHtml() {
        var rec = recs(UI.answers);
        var cards = rec.cards.map(function (c, i) {
            return '<button type="button" class="onb-card' + (c.main ? " main" : "") + '" data-onb-act="go" data-view="' + esc(c.view) + '" style="animation-delay:' + (i * 70) + 'ms">' +
                '<span class="onb-card-ic">' + iconSvg(c.icon) + '</span>' +
                '<span class="onb-card-t">' + esc(c.title) + '</span>' +
                '<span class="onb-card-s">' + esc(c.sub) + '</span>' +
                (c.available ? '' : '<span class="onb-card-w">раздел ещё не открыт, начнём с главной</span>') +
                '</button>';
        }).join("");
        return '<div class="onb-res">' +
            '<div class="onb-res-h">' + esc(rec.dayWord) + '</div>' +
            '<div class="onb-res-t">Твой первый день</div>' +
            '<div class="onb-res-s">' + esc(rec.goalLabel) + ' · ' + rec.minutes + ' мин в день · ' + esc(rec.planTime) + '</div>' +
            '<div class="onb-hab">' +
            '<div class="onb-hab-k">ГЛАВНОЕ НА СЕГОДНЯ</div>' +
            '<div class="onb-hab-t">' + esc(rec.habit.title) + '</div>' +
            '<div class="onb-hab-s">' + esc(rec.habit.how) + '</div>' +
            '<div class="onb-hab-w">почему именно она: ' + esc(rec.habit.why) + '</div>' +
            '</div>' +
            '<div class="onb-time"><span class="onb-time-k">ВРЕМЯ ДНЯ</span><span class="onb-time-v">' + esc(rec.planTime) + '</span></div>' +
            '<div class="onb-time-w">' + esc(rec.planTimeWhy) + '</div>' +
            (rec.tip ? '<div class="onb-tip">' + esc(rec.tip) + '</div>' : '') +
            (rec.blockTip ? '<div class="onb-tip">' + esc(rec.blockTip) + '</div>' : '') +
            '<div class="onb-hab-k" style="margin-top:12px;">ЕСЛИ ЗАХОЧЕТСЯ ЗАГЛЯНУТЬ</div>' +
            '<div class="onb-cards" style="margin-top:6px;">' + cards + '</div>' +
            '<div class="onb-res-done">Первый шаг уже будет ждать на экране «Сегодня» — в карточке «Главное на сегодня». Всё можно поменять в любой момент.</div>' +
            '</div>';
    }

    function buildHtml() {
        var last = UI.step >= QUESTIONS.length;
        return '<div class="onb-wrap">' +
            '<div class="onb-top">' +
            '<div class="onb-brand">' + artSvg() + '<span>SYNAPSE // ПЕРВЫЙ ДЕНЬ · 4 ВОПРОСА</span></div>' +
            '<button type="button" class="onb-skip" data-onb-act="skip">ПРОПУСТИТЬ</button>' +
            '</div>' +
            (last ? "" : stepDots(UI.step)) +
            '<div class="onb-body">' + (last ? resultHtml() : questionHtml()) + '</div>' +
            (last ?
                '<div class="onb-nav"><button type="button" class="onb-btn ghost" data-onb-act="back">НАЗАД</button>' +
                '<button type="button" class="onb-btn pri" data-onb-act="finish">НАЧАТЬ ПЕРВЫЙ ДЕНЬ</button></div>' :
                '<div class="onb-nav"><button type="button" class="onb-btn ghost" data-onb-act="back"' + (UI.step === 0 ? ' disabled' : '') + '>НАЗАД</button>' +
                '<button type="button" class="onb-btn pri" data-onb-act="next"' + (UI.answers[QUESTIONS[UI.step].id] ? '' : ' disabled') + '>ДАЛЬШЕ</button></div>') +
            '</div>';
    }

    /* ---------------- РЕНДЕР ---------------- */

    function injectCss() {
        try {
            if (typeof document === "undefined" || !document.head) return;
            if (document.getElementById(STYLE_ID)) return;
            var css = [
                '#onb-overlay { position:fixed; inset:0; z-index:9000; display:flex; align-items:flex-start; justify-content:center;',
                '  background:rgba(248,244,235,0.94); backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px); overflow-y:auto; padding:18px 12px; }',
                '.onb-wrap { width:100%; max-width:460px; color:var(--text); font-size:12px; line-height:1.5; overflow-wrap:anywhere; }',
                '.onb-wrap * { box-sizing:border-box; }',
                '.onb-top { display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:10px; }',
                '.onb-brand { display:flex; align-items:center; gap:8px; font-size:8.5px; letter-spacing:0.12em; color:var(--ash); }',
                '.onb-art { width:96px; height:26px; color:var(--amber); flex:none; }',
                '.onb-art-line { stroke-dasharray:420; stroke-dashoffset:420; animation:onbDraw 1.1s ease-out forwards; }',
                '.onb-node circle { fill:var(--bg); stroke:var(--amber-bright); stroke-width:1.6; opacity:0; animation:onbNode 0.35s ease-out forwards; }',
                '.onb-node.n1 circle { animation-delay:0.05s; }',
                '.onb-node.n2 circle { animation-delay:0.25s; }',
                '.onb-node.n3 circle { animation-delay:0.45s; }',
                '.onb-node.n4 circle { animation-delay:0.65s; }',
                '.onb-node.n5 circle { animation-delay:0.85s; fill:var(--amber); stroke:none; }',
                '@keyframes onbDraw { to { stroke-dashoffset:0; } }',
                '@keyframes onbNode { from { opacity:0; transform:scale(0.6); } to { opacity:1; transform:none; } }',
                '@keyframes onbIn { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:none; } }',
                '.onb-skip { background:none; border:1px solid var(--line); color:var(--ash); font-size:8.5px; letter-spacing:0.12em; padding:6px 9px; }',
                '.onb-skip:hover { color:var(--amber-bright); border-color:var(--line-bright); }',
                '.onb-dots { display:flex; gap:6px; margin-bottom:12px; }',
                '.onb-dot { display:block; width:100%; height:2px; background:var(--line); animation:none; }',
                '.onb-dot.past { background:var(--amber-dim); }',
                '.onb-dot.on { background:var(--amber-bright); box-shadow:0 0 6px var(--amber-dim); }',
                '.onb-body { animation:onbIn 0.28s ease-out; }',
                '.onb-q-n { font-size:8.5px; letter-spacing:0.14em; color:var(--ash); }',
                '.onb-q-t { font-family:"Literata", system-ui, sans-serif; font-size:22px; font-weight:700; letter-spacing:0.02em; color:var(--amber-bright); margin:4px 0 4px; line-height:1.2; }',
                '.onb-q-h { font-size:10px; color:var(--ash); margin-bottom:12px; }',
                '.onb-opts { display:flex; flex-direction:column; gap:7px; }',
                '.onb-opt { display:grid; grid-template-columns:24px 1fr auto; grid-template-rows:auto auto; column-gap:9px; align-items:center;',
                '  text-align:left; background:var(--bg-panel); border:1px solid var(--line); color:var(--text); padding:10px 11px;',
                '  font:inherit; cursor:pointer; animation:onbIn 0.25s ease-out both; }',
                '.onb-opt:hover { border-color:var(--line-bright); }',
                '.onb-opt.on { border-color:var(--amber); background:rgba(166,58,36,0.08); }',
                '.onb-opt-ic { grid-row:1 / span 2; color:var(--amber-dim); display:flex; }',
                '.onb-opt.on .onb-opt-ic { color:var(--amber-bright); }',
                '.onb-opt-t { font-size:12.5px; color:var(--text); }',
                '.onb-opt-s { grid-column:2; font-size:9px; color:var(--ash); }',
                '.onb-opt-k { grid-row:1 / span 2; grid-column:3; color:var(--amber-bright); display:flex; opacity:0; transition:opacity 0.15s; }',
                '.onb-opt.on .onb-opt-k { opacity:1; }',
                '.onb-nav { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:14px; }',
                '.onb-btn { font:inherit; font-size:9.5px; letter-spacing:0.12em; padding:11px 10px; border:1px solid var(--line); background:var(--bg-panel-2); color:var(--text); cursor:pointer; }',
                '.onb-btn.pri { background:var(--amber); border-color:var(--amber-bright); color:#f8f4eb; font-weight:700; }',
                '.onb-btn.ghost { color:var(--ash); }',
                '.onb-btn[disabled] { opacity:0.35; cursor:default; }',
                '.onb-res-h { display:inline-block; font-size:8.5px; letter-spacing:0.14em; color:#f8f4eb; background:var(--amber); padding:2px 7px; }',
                '.onb-res-t { font-family:"Literata", system-ui, sans-serif; font-size:22px; font-weight:700; color:var(--amber-bright); margin:7px 0 2px; }',
                '.onb-res-s { font-size:9.5px; color:var(--ash); margin-bottom:12px; }',
                '.onb-cards { display:flex; flex-direction:column; gap:7px; margin-bottom:12px; }',
                '.onb-card { display:grid; grid-template-columns:24px 1fr; grid-template-rows:auto auto; column-gap:9px; text-align:left;',
                '  background:var(--bg-panel); border:1px solid var(--line); color:var(--text); padding:10px 11px; font:inherit; cursor:pointer;',
                '  animation:onbIn 0.25s ease-out both; }',
                '.onb-card.main { border-color:var(--line-bright); }',
                '.onb-card:hover { border-color:var(--amber); }',
                '.onb-card-ic { grid-row:1 / span 2; color:var(--amber); display:flex; }',
                '.onb-card-t { font-size:11px; letter-spacing:0.08em; color:var(--amber-bright); }',
                '.onb-card-s { grid-column:2; font-size:9px; color:var(--ash); }',
                '.onb-card-w { grid-column:2; font-size:8.5px; color:var(--danger); margin-top:2px; }',
                '.onb-hab { border:1px solid var(--line-bright); background:var(--bg-panel); padding:10px 11px; margin-bottom:10px; }',
                '.onb-hab-k, .onb-time-k { font-size:8.5px; letter-spacing:0.14em; color:var(--ash); }',
                '.onb-hab-t { font-size:13px; color:var(--text); margin:3px 0; }',
                '.onb-hab-s { font-size:10px; color:var(--ash); }',
                '.onb-hab-w { font-size:9px; color:var(--amber-dim); margin-top:4px; }',
                '.onb-time { display:flex; align-items:baseline; gap:8px; border-top:1px solid var(--line); padding-top:8px; }',
                '.onb-time-v { font-family:"Literata", system-ui, sans-serif; font-size:18px; color:var(--amber-bright); font-variant-numeric:tabular-nums; }',
                '.onb-time-w { font-size:9px; color:var(--ash); margin-bottom:10px; }',
                '.onb-tip { font-size:9.5px; color:var(--ash); line-height:1.55; border-left:2px solid var(--amber-dim); padding:2px 0 2px 8px; margin-bottom:7px; }',
                '.onb-res-done { font-size:8.5px; color:var(--ash); margin-top:6px; letter-spacing:0.04em; }',
                '@media (prefers-reduced-motion: reduce) {',
                '  #onb-overlay * { animation:none !important; transition:none !important; }',
                '  .onb-art-line { stroke-dashoffset:0 !important; }',
                '  .onb-node circle { opacity:1 !important; }',
                '}'
            ].join("\n");
            var el = document.createElement("style");
            el.id = STYLE_ID;
            el.textContent = css;
            document.head.appendChild(el);
        } catch (e) { /* без стилей тоже работает */ }
    }

    function overlayEl() {
        var el = byId(OVERLAY_ID);
        if (el) return el;
        try {
            if (typeof document === "undefined" || !document.body || typeof document.createElement !== "function") return null;
            el = document.createElement("div");
            el.id = OVERLAY_ID;
            el.setAttribute("role", "dialog");
            el.setAttribute("aria-modal", "true");
            el.setAttribute("aria-label", "Настройка за 90 секунд");
            document.body.appendChild(el);
            UI.open = true;
            UI.shownAt = Date.now();
            return el;
        } catch (e) { return null; }
    }

    function closeOverlay() {
        try {
            var el = byId(OVERLAY_ID);
            if (el && el.parentNode && typeof el.parentNode.removeChild === "function") el.parentNode.removeChild(el);
            else if (el && typeof el.remove === "function") el.remove();
        } catch (e) { /* останется до перезагрузки — не критично */ }
        UI.open = false;
    }

    function render(normalized) {
        try {
            injectCss();
            var show = shouldShow(normalized);
            if (!show) { closeOverlay(); return false; }
            var host = overlayEl();
            if (!host) return false;
            var html = buildHtml();
            try { host.innerHTML = html; } catch (e) { return false; }
            bind(host);
            return true;
        } catch (e) {
            try { if (window.console && window.console.warn) window.console.warn("[onboarding] render", e); } catch (e2) {}
            return false;
        }
    }

    /* ---------------- ОБРАБОТЧИКИ ----------------
       Один обработчик на оверлей: кнопки пересоздаются, подписка выживает. */
    function bind(host) {
        try {
            if (!host || host.__onbBound === true) return;
            host.__onbBound = true;
            host.addEventListener("click", onClick, false);
        } catch (e) { /* узел без событий */ }
    }

    function attrOf(el, name) {
        try { return el && el.getAttribute ? el.getAttribute(name) : null; } catch (e) { return null; }
    }

    function closestAct(el) {
        var cur = el, guard = 0;
        while (cur && guard < 8) {
            if (attrOf(cur, "data-onb-act")) return cur;
            cur = cur.parentNode;
            guard++;
        }
        return null;
    }

    function onClick(ev) {
        try {
            var t = closestAct(ev && ev.target);
            if (!t) return;
            var act = attrOf(t, "data-onb-act");
            if (act === "pick") {
                var q = attrOf(t, "data-q") || "";
                var v = attrOf(t, "data-v") || "";
                if (!findOption(q, v)) return;
                UI.answers[q] = v;
                var isLast = UI.step >= QUESTIONS.length - 1;
                render();
                if (isLast) {
                    /* последний ответ — сразу к итогу */
                    setTimeout(function () { UI.step = QUESTIONS.length; render(); }, 120);
                }
                return;
            }
            if (act === "next") {
                if (!UI.answers[QUESTIONS[UI.step].id]) { toast("ВЫБЕРИ ВАРИАНТ"); return; }
                UI.step = Math.min(QUESTIONS.length, UI.step + 1);
                render();
                return;
            }
            if (act === "back") {
                UI.step = Math.max(0, Math.min(QUESTIONS.length, UI.step) - 1);
                render();
                return;
            }
            if (act === "step") {
                var i = parseInt(attrOf(t, "data-i"), 10);
                if (!isFinite(i) || i < 0 || i >= QUESTIONS.length) return;
                UI.step = i;
                render();
                return;
            }
            if (act === "skip") { skip(); return; }
            if (act === "finish") { complete(); return; }
            if (act === "go") {
                var view = attrOf(t, "data-view") || "";
                complete();
                go(view);
                return;
            }
        } catch (e) {
            try { if (window.console && window.console.warn) window.console.warn("[onboarding] click", e); } catch (e2) {}
        }
    }

    /* ---------------- СОХРАНЕНИЕ ---------------- */

    function cleanAnswers(src) {
        var out = {};
        var a = obj(src);
        for (var i = 0; i < QUESTIONS.length; i++) {
            var q = QUESTIONS[i];
            var v = a[q.id];
            if (typeof v !== "string") continue;
            if (!findOption(q.id, v)) continue;
            out[q.id] = v;
        }
        return out;
    }

    /* Прохождение: done=true, ответы и итог. Возвращает true при успехе. */
    function complete(answers) {
        try {
            var box = ensureBox();
            var ans = cleanAnswers(answers || UI.answers);
            var r = recs(ans);
            var ok = true;
            if (box) {
                box.done = true;
                box.skipped = false;
                box.answers = ans;
                box.rec = {
                    goal: r.goal,
                    minutes: r.minutes,
                    block: r.block,
                    start: r.start,
                    habit: r.habit.title,
                    time: r.planTime,
                    cards: r.cards.map(function (c) { return c.view; })
                };
                box.version = VERSION;
                box.completedAt = new Date().toISOString();
                save();
            } else {
                ok = false;
            }
            closeOverlay();
            toast("ПЕРВЫЙ ДЕНЬ НАЧАЛСЯ");
            return ok;
        } catch (e) { return false; }
    }

    window.__onb_skip = function () { skip(); };
    function skip() {
        try {
            var box = ensureBox();
            if (box) { box.done = true; box.skipped = true; box.version = VERSION; save(); }
        } catch (e) { /* всё равно закроем */ }
        closeOverlay();
        toast("ОК. МОЖНО ВОЙТИ БЕЗ НАСТРОЙКИ");
        return true;
    }

    /* Пройти знакомство заново по кнопке из настроек. */
    function reopen() {
        try {
            var box = ensureBox();
            if (!box) return false;
            box.done = false;
            box.skipped = false;
            box.answers = {};
            box.rec = null;
            box.version = VERSION;
            try { delete box.completedAt; } catch (e) { box.completedAt = ""; }
            UI.step = 0;
            UI.answers = {};
            UI.open = false;
            UI.closing = false;
            save();
            return render(window.state);
        } catch (e) { return false; }
    }

    function onEnter(normalized) {
        try {
            var shown = render(normalized);
            return shown;
        } catch (e) { return false; }
    }

    /* ---------------- ЭКСПОРТ ---------------- */

    window.OnboardingModule = {
        version: VERSION,
        render: function (normalized) { return render(normalized); },
        onEnter: function (normalized) { return onEnter(normalized); },
        shouldShow: function (normalized) { try { return shouldShow(normalized); } catch (e) { return false; } },
        complete: function (answers) { return complete(answers); },
        skip: function () { return skip(); },
        reopen: function () { return reopen(); },
        normalizeState: function (v) { return normalizeState(v); },
        recs: function (answers) { return recs(answers); },
        questions: function () { return QUESTIONS; },
        QUESTIONS: QUESTIONS,
        _ui: function () { return UI; },
        _uiState: UI,
        _buildHtml: function () { try { return buildHtml(); } catch (e) { return ""; } },
        _artSvg: artSvg,
        _css: function () { return true; }
    };

    window.__MODULES["onboarding"] = true;
})();
