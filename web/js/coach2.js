/* =====================================================================
   МОДУЛЬ coach2 — УМНЫЙ КОУЧ: ПЕРСОНАЛЬНЫЙ ПЛАН ДНЯ.

   Коуч смотрит на реальные данные пользователя и собирает из них план:
   сон, давление (ЖЁЛ/пульс), настроение, цели, привычки, интерес
   по курсам (state.courseProgress), интересы, работа, рекорды силы,
   серии дней и задания.

   ГЛАВНЫЕ ПРИНЦИПЫ:
   1. Детерминизм: никакой случайности и никаких сетевых запросов.
      Одинаковые данные + одинаковое время → одинаковый план.
   2. Объяснимость: каждый блок несёт массив reasons, «на что смотрел»,
      почему этот блок решил поставить на это время.
   3. Конкретность: у каждого блока время начала И начала следующего,
      длительность и критерий «готово» (writeDone).
   4. Честность: чего не хватает в данных, прямо пишем в «ЧТО УЧТЕНО»
      (строки kind:'missing'), а не выдумываем числа.
   5. Бережность в здоровье: никаких диагнозов и лекарств, только
      «измерьте повторно», «снизьте нагрузку», «обратитесь к врачу, если…».

   АРХИТЕКТУРА: index.html не трогаем.
   * вставляем #coach2-panel первым элементом внутрь #view-coach;
   * renderCoach оборачиваем: сохраняем оригинал (__coach2_prevRender),
     рисуем свой план СВЕРХУ, затем вызываем оригинал, старый «краткий»
     коуч остаётся ниже.
   * coachAdvice НЕ переопределяем (его вызывает старый рендер).
   ===================================================================== */
(function () {
    "use strict";

    window.__MODULES = window.__MODULES || {};

    /* ---------------- КОНСТАНТЫ РЕШЕНИЙ ----------------
       Вынесены наверх, чтобы правила было видно в одном месте. */

    const SLEEP_BAD = 6.5;        // часов: меньше — восстановление и низкая нагрузка
    const SLEEP_LOW  = 7.0;       // часов: меньше — на ногах, без перегруза
    const SLEEP_HIGH = 9.5;       // часов: больше — плавный старт
    const SLEEP_SPREAD = 45;      // минут: разброс отхода ко сну, после которого режим «скачет»
    const BP_SYS_HIGH = 140;      // давление: систолическое настораживает
    const BP_DIA_HIGH = 90;       // давление: диастолическое настораживает
    const BP_CRISIS_SYS = 180;    // для отдельной формулировки «перепроверьте сразу»
    const BP_CRISIS_DIA = 110;
    const BP_GAP_MIN = 10;        // минут между повторными измерениями давления
    const MOOD_LOW = 4;           // настроение 1..10: «низкий» день
    const MOOD_FALL = 2;          // на сколько упало настроение от первой к последней из 3 записей
    const MOOD_EVENING_FROM = 18; // с этого часа блок психики ставится на ближайшее время, а не «днём»
    const HOUR_LATE = 19;         // после этого часа часть дневных блоков пропускается как устаревшая
    const HOUR_REGIMEN = 22;      // после — режим сна
    const XP_PER_MIN = 4;         // ориентир подписи XP в блоке (карточки в index.html дают +40..+80)

    /* ---------------- ЗАЩИЩЁННЫЙ ДОСТУП К ФУНКЦИЯМ index.html ---------------- */

    function gv(name, fallback) {
        if (typeof window[name] !== "undefined" && window[name] !== null) return window[name];
        try { if (typeof globalThis !== "undefined" && typeof globalThis[name] !== "undefined" && globalThis[name] !== null) return globalThis[name]; }
        catch (e) { /* в браузере globalThis === window */ }
        return fallback;
    }

    function st() {
        const s = gv("state", null);
        return s && typeof s === "object" ? s : {};
    }

    function pills() {
        const p = gv("PILLARS", []);
        return Array.isArray(p) && p.length ? p : [
            { id: "mind", short: "РАЗУМ", ru: "Разум и Интеллект" },
            { id: "inner_state", short: "ПСИХИКА", ru: "Психика и Баланс" },
            { id: "body", short: "ТЕЛО", ru: "Тело и Энергия" },
            { id: "career", short: "КАПИТАЛ", ru: "Дело и Капитал" },
            { id: "connections", short: "СОЦИУМ", ru: "Отношения и Социум" }
        ];
    }

    function pillarRu(id) {
        const m = gv("PILLAR_RU", null);
        if (m && typeof m === "object" && m[id]) return String(m[id]);
        const p = pills().find(x => x.id === id);
        return p ? p.short : "нет";
    }

    /* Значение для onclick="...". Экранировать escHtml нельзя: апостроф в
       openCourse('id') превратился бы в &#39; и вызов в браузере сломался.
       Действия собираем только сами (switchView / openCourse / имена
       window.__coach2_*), а id курса уже прошёл safeCourseId. Здесь —
       запрет на всё, что может выйти из атрибута. */
    function attrJs(code) {
        const s = String(code == null ? "" : code);
        return s.replace(/["<>&\\\r\n]/g, "");
    }

    /* Экранирование: чужая реализация, но модуль обязан работать и без неё */
    function esc(v) {
        const fn = gv("escHtml", null);
        if (typeof fn === "function") {
            try { return String(fn(v)); } catch (e) { /* падаем в свой вариант */ }
        }
        return String(v == null ? "" : v)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/`/g, "&#96;");
    }

    /* ---------------- ЧИСЛА И ДАТЫ (защита от NaN/Infinity) ---------------- */

    function num(v, min, max) {
        const n = (typeof v === "number") ? v : parseFloat(String(v == null ? "" : v).replace(",", "."));
        if (!isFinite(n)) return null;
        if (min != null && n < min) return null;
        if (max != null && n > max) return null;
        return n;
    }

    function r1(n) { return Math.round(n * 10) / 10; }
    function pad2(n) { return String(n).padStart(2, "0"); }
    function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
    function plural(n, one, few, many) {
        const a = Math.abs(n) % 100, b = a % 10;
        if (a > 10 && a < 20) return many;
        if (b > 1 && b < 5) return few;
        if (b === 1) return one;
        return many;
    }
    function hhmm(min) {
        const t = clamp(Math.round(min), 0, 24 * 60 - 1);
        return pad2(Math.floor(t / 60)) + ":" + pad2(t % 60);
    }
    function nowMin() { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }

    function today() {
        const fn = gv("todayKey", null);
        if (typeof fn === "function") {
            try { const v = fn(); if (typeof v === "string" && v) return v; } catch (e) { /* ниже */ }
        }
        const d = new Date();
        return pad2(d.getDate()) + "." + pad2(d.getMonth() + 1) + "." + d.getFullYear();
    }

    /* Ключ даты для сравнения. Поддержаны оба формата проекта:
       'ДД.ММ.ГГГГ' (todayKey) и 'ГГГГ-ММ-ДД' (цели/настроение/привычки).
       Части даты разбираем регуляркой, а НЕ Date.parse: строгий формат
       '03.12' (так пишется дата в bpLog) в некоторых движках разбирается
       как год 2003, и «сегодня» превращалось в «2 дня назад». */
    const MS_DAY = 86400000;
    function dayKeyOf(v) {
        if (!v) return null;
        const s = String(v).trim();
        const pad = (s.length === 8 && s[1] === "." && s[4] === ".") ? "0" + s : s;
        let m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(pad);
        if (m) return m[3] + "-" + m[2] + "-" + m[1];
        m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (m) return m[1] + "-" + m[2] + "-" + m[3];
        return null;
    }

    /* 'YYYY-MM' — так хранится срок месячной цели (модуль целей). */
    function isMonthKey(v) {
        return typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v.trim());
    }

    /* Момент срока в «индексах дня». Для месячной цели срок — конец месяца,
       поэтому просрочена она только после его окончания. */
    function dueDayIndex(v) {
        if (isMonthKey(v)) {
            const k = v.trim();
            const y = +k.slice(0, 4), mo = +k.slice(5, 7);
            return dayIndex(k + "-" + String(new Date(Date.UTC(y, mo, 0)).getUTCDate()));
        }
        return dayIndex(v);
    }

    /* Индекс дня от ЛЮБОЙ даты проекта: ключ 'ГГГГ-ММ-ДД', а также
       'ДД.ММ.ГГГГ' (todayKey) и 'ГГГГ-ММ-ДД' — всё приводится к одному виду.
       Ранее сюда попадал '03.12.2026' напрямую и возвращался null, из-за чего
       «сегодня» сравнивалось с null и просроченные цели не находились. */
    function dayIndex(key) {
        const k = dayKeyOf(key);
        if (!k) return null;
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k);
        if (!m) return null;
        const y = +m[1], mo = +m[2], d = +m[3];
        if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
        const t = Date.UTC(y, mo - 1, d);
        return isFinite(t) ? Math.floor(t / MS_DAY) : null;
    }

    function daysAgoOf(v) {
        const a = dayIndex(v);
        const b = dayIndex(today());
        if (a == null || b == null) return null;
        return b - a;
    }

    function isOverdue(due) {
        const d = dueDayIndex(due), t = dayIndex(today());
        return d != null && t != null && d < t;
    }

    function frDate(v) {
        if (isMonthKey(v)) {
            const k = v.trim();
            return k.slice(5, 7) + "." + k.slice(0, 4);      // 'ММ.ГГГГ'
        }
        const k = dayKeyOf(v);
        if (!k) return "нет";
        return k.slice(8, 10) + "." + k.slice(5, 7);
    }

    /* ---------------- НОРМАЛИЗАЦИЯ ВХОДНЫХ ДАННЫХ ---------------- */

    function list(v) { return Array.isArray(v) ? v : []; }
    function obj(v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }

    /* Единицы привычек: «мл» и «раз» считаем маленькими, остальное — штуки. */
    function habitIsLight(unit) {
        return /^(мл|г|гр|мин|минуты|раз|разы|раз\b)/i.test(String(unit || "").trim());
    }

    /* ---------------- АНАЛИЗ: ВЕКТОРЫ ---------------- */

    function pillarXpSafe(id) {
        const fn = gv("pillarXp", null);
        if (typeof fn === "function") {
            try { const v = num(fn(id), 0); if (v != null) return v; } catch (e) { /* ниже */ }
        }
        const s = st();
        const stat = obj(obj(s.stats)[id]);
        return num(stat.xp, 0) || 0;
    }

    function vectors() {
        const rows = pills().map(p => ({ id: p.id, ru: p.short || pillarRu(p.id), xp: pillarXpSafe(p.id) }));
        const total = rows.reduce((a, r) => a + r.xp, 0);
        const avg = total / rows.length;
        rows.forEach(r => {
            r.gap = Math.max(0, avg - r.xp);
            r.share = total > 0 ? r.xp / total : 0;
        });

        let blocked = false;
        let weak = null, strong = null;
        try {
            const wf = gv("weakestPillar", null), sf = gv("strongestPillar", null);
            if (typeof wf === "function") weak = wf();
            if (typeof sf === "function") strong = sf();
        } catch (e) { blocked = true; /* чужая реализация не должна ломать план */ }

        if (blocked || !rows.some(r => r.id === weak)) {
            // детерминированно: первый по порядку PILLARS среди минимальных XP
            let w = rows[0];
            rows.forEach(r => { if (r.xp < w.xp) w = r; });
            weak = w.id;
        }
        if (blocked || !rows.some(r => r.id === strong)) {
            let b = rows[0];
            rows.forEach(r => { if (r.xp > b.xp) b = r; });
            strong = b.id;
        }
        const wRow = rows.find(r => r.id === weak);
        const sRow = rows.find(r => r.id === strong);
        return {
            rows, total, avg, weak, strong,
            weakGap: wRow ? wRow.gap : 0,
            weakRu: pillarRu(weak),
            strongRu: pillarRu(strong),
            strongXp: sRow ? sRow.xp : 0,
            allZero: total === 0,
            allEven: rows.length > 1 && rows.every(r => r.xp === rows[0].xp)
        };
    }

    /* ---------------- АНАЛИЗ: СОН ---------------- */

    function sleepAnalysis() {
        const log = list(st().sleepLog).map(e => {
            const o = obj(e);
            let h = num(o.hours, 0.5, 20);
            if (h == null) {
                const dfn = gv("sleepDuration", null);
                if (typeof dfn === "function") {
                    try { h = num(dfn(o.bed, o.wake), 0.5, 20); } catch (err) { h = null; }
                }
            }
            return {
                hours: h,
                quality: num(o.quality, 1, 5),
                bed: typeof o.bed === "string" ? o.bed : "",
                wake: typeof o.wake === "string" ? o.wake : "",
                date: dayKeyOf(o.date), ago: daysAgoOf(o.date)
            };
        }).filter(e => e.hours != null);

        // Явная статистика из index.html (14 ночей) — если доступна.
        let stats = null;
        try {
            const sf = gv("sleepStats", null);
            if (typeof sf === "function") stats = sf();
        } catch (e) { stats = null; }
        if (stats && typeof stats === "object") {
            const a = num(stats.avg, 0, 20), sp = num(stats.spread, 0, 600), q = num(stats.quality, 1, 5), ix = num(stats.index, 0, 100);
            stats = a == null ? null : { avg: a, spread: sp, quality: q, index: ix };
        } else {
            stats = null;
        }

        if (!log.length) return { has: false, last: null, stats: null, count: 0 };

        // последняя ночь: вчера (бывают проверки на «вчера сон < 6.5»); если нет — самая свежая
        let last = null;
        const yesterday = log.find(e => e.ago === 1);
        const todayRec = log.find(e => e.ago === 0);     // записали утренний сон сегодня
        if (todayRec) last = todayRec;
        else if (yesterday) last = yesterday;
        else if (log[0]) last = log[0];
        if (!last) return { has: false, last: null, stats: null, count: 0 };

        const lastCandidates = [];
        if (todayRec) lastCandidates.push(todayRec);
        if (yesterday) lastCandidates.push(yesterday);
        if (log[0]) lastCandidates.push(log[0]);
        const coversYesterday = !!(yesterday || todayRec);
        const recent = log.filter(e => e.ago != null && e.ago >= 1 && e.ago <= 7);
        const avgRecent = recent.length ? recent.reduce((a, e) => a + e.hours, 0) / recent.length : null;

        // тренд короче 6 ч в 7 ночах
        const shortNights = log.filter(e => e.ago != null && e.ago >= 1 && e.ago <= 7 && e.hours < SLEEP_BAD).length;

        return {
            has: true,
            last: last,
            lastCandidates: lastCandidates,
            coversYesterday,
            stats,
            count: log.length,
            avgRecent,
            shortNights,
            isOld: last.ago != null && last.ago > 1,
            low: last.hours < SLEEP_BAD,
            soft: last.hours >= SLEEP_BAD && last.hours < SLEEP_LOW,
            high: last.hours > SLEEP_HIGH,
            irregular: !!(stats && stats.spread != null && stats.spread > SLEEP_SPREAD)
        };
    }

    /* ---------------- АНАЛИЗ: ДАВЛЕНИЕ И ПУЛЬС ---------------- */

    function bpAnalysis() {
        const log = list(st().bpLog).map(e => {
            const o = obj(e);
            return {
                sys: num(o.sys, 50, 260), dia: num(o.dia, 30, 160), pulse: num(o.pulse, 30, 220),
                ago: daysAgoOf(o.date)
            };
        }).filter(e => e.sys != null && e.dia != null);
        if (!log.length) return { has: false };

        const last = log[0];
        const prev = log[1] || null;
        const sysHigh = last.sys >= BP_SYS_HIGH || last.dia >= BP_DIA_HIGH;
        const crisis = last.sys >= BP_CRISIS_SYS || last.dia >= BP_CRISIS_DIA;
        const elevated = !sysHigh && (last.sys >= 130 || last.dia >= 85);
        const lastToday = last.ago === 0;
        let cat = null;
        try {
            const f = gv("bpCategory", null);
            if (typeof f === "function") cat = f(last.sys, last.dia);
        } catch (e) { cat = null; }
        return {
            has: true, last, prev, count: log.length,
            sysHigh, crisis, elevated, lastToday,
            catLabel: cat && cat.label ? String(cat.label) : null,
            pulseHigh: last.pulse != null && last.pulse > 90,
            pulseLow: last.pulse != null && last.pulse < 50
        };
    }

    /* ---------------- АНАЛИЗ: НАСТРОЕНИЕ ----------------
       Ожидаемо модуль mood хранит state.moodLog = [{date, score, note, energy, anxiety}].
       Терпим и к score/mood/value и к записям {ts}. */
    function moodValue(o) {
        let v = num(o.score, 1, 10);
        if (v == null) v = num(o.mood, 1, 10);
        if (v == null) v = num(o.value, 1, 10);
        return v;
    }

    /* Первое не-null значение. Обычный `a || b` здесь не годится: 0 (запись
       сделана СЕГОДНЯ), валидное значение, а не «пусто». */
    function firstNum() {
        for (let i = 0; i < arguments.length; i++) {
            const v = arguments[i];
            if (v != null && isFinite(v)) return v;
        }
        return null;
    }

    function daysAgoAny(v1, v2) {
        return firstNum(daysAgoOf(v1), daysAgoOf(v2));
    }

    function moodAnalysis() {
        const log = list(st().moodLog).map(e => {
            const o = obj(e);
            return {
                v: moodValue(o),
                dk: dayKeyOf(o.date) || dayKeyOf(o.ts),
                ago: daysAgoAny(o.date, o.ts),
                energy: num(o.energy, 1, 5),
                anxiety: num(o.anxiety, 1, 5)
            };
        }).filter(e => e.v != null);
        // Форма ответа одинаковая с данными и без них.
        if (!log.length) return { has: false, count: 0, last3: [], last: null, falling: false, streakFall: false, lowToday: false, low: false, avg3: null, delta: 0, energy: null, anxiety: null };

        const sorted = log.slice().sort((a, b) => {
            const aa = a.ago == null ? 9999 : a.ago, bb = b.ago == null ? 9999 : b.ago;
            return bb - aa;      // хронологически: старые → новые
        });
        const last3 = sorted.slice(-3);
        const first = last3[0].v;
        const last = last3[last3.length - 1].v;
        const falling = last3.length >= 3 && (first - last) >= MOOD_FALL;
        const streakFall = sorted.length >= 2 && sorted[sorted.length - 1].v < sorted[sorted.length - 2].v;
        const lowToday = (sorted[sorted.length - 1].ago === 0 && sorted[sorted.length - 1].v <= MOOD_LOW);
        const avg3 = last3.reduce((a, e) => a + e.v, 0) / last3.length;
        const low = Math.min.apply(null, last3.map(e => e.v)) <= MOOD_LOW;
        return {
            has: true, count: log.length, last3, last,
            falling, streakFall, lowToday, low,
            avg3, delta: first - last,
            energy: last3[last3.length - 1].energy,
            anxiety: last3[last3.length - 1].anxiety
        };
    }

    /* ---------------- АНАЛИЗ: ЦЕЛИ ----------------
       Ожидаемо goals.js: {id, title, horizon:'year'|'month'|'day', done, note, parentId, due, createdAt}. */
    function goalsAnalysis() {
        const all = list(st().goals).map(e => {
            const o = obj(e);
            return {
                id: typeof o.id === "string" ? o.id : String(o.id || ""),
                title: typeof o.title === "string" ? o.title.slice(0, 120) : "",
                horizon: ["year", "month", "day"].indexOf(o.horizon) >= 0 ? o.horizon : "day",
                done: o.done === true,
                due: typeof o.due === "string" ? o.due : ""
            };
        }).filter(g => g.title);
        // Форма ответа одинаковая с данными и без них: пустые массивы вместо
        // undefined — иначе вызывающий код ловит TypeError на пустом state.
        if (!all.length) return { has: false, count: 0, open: [], overdue: [], closest: null, dayGoals: [], doneCount: 0 };

        const open = all.filter(g => !g.done);
        const overdue = open.filter(g => isOverdue(g.due)).sort((a, b) => {
            const da = dueDayIndex(a.due) || 0, db = dueDayIndex(b.due) || 0;
            return da - db;    // самая давно просроченная — первой
        });
        const closest = open.filter(g => {
            const d = dueDayIndex(g.due), t = dayIndex(today());
            return d != null && t != null && d >= t;
        }).sort((a, b) => (dueDayIndex(a.due) || 0) - (dueDayIndex(b.due) || 0))[0] || null;
        const dayGoals = open.filter(g => g.horizon === "day");
        return {
            has: true, count: all.length, open, overdue, closest,
            dayGoals, doneCount: all.length - open.length
        };
    }

    /* ---------------- АНАЛИЗ: ПРИВЫЧКИ ----------------
       Ожидаемо habits.js: state.habits = [{id,name,kind,unit,dailyLimit,...}],
       state.habitLog = [{date, habitId, count}].
       Единица «сигарет» в ежедневном лимите, это штуки, их пишут понятным
       числом; «затяжек» в день может быть сотни, их и считаем «мелкими» (habitIsLight). */
    function habitsAnalysis() {
        const defs = list(st().habits).map(h => obj(h)).filter(h => typeof h.name === "string" && h.name);
        const log = list(st().habitLog).map(e => {
            const o = obj(e);
            return {
                id: typeof o.habitId === "string" ? o.habitId : String(o.habitId || ""),
                count: num(o.count, 0, 1000),
                ago: daysAgoOf(o.date)
            };
        }).filter(e => e.count != null && e.ago != null);

        const byDay = {};
        log.forEach(e => { const k = (e.id || "?") + "|" + e.ago; byDay[k] = (byDay[k] || 0) + e.count; });

        const items = [];
        defs.forEach(h => {
            const id = typeof h.id === "string" ? h.id : String(h.id || "");
            const limit = num(h.dailyLimit, 0, 1000);
            const y = byDay[(id || "?") + "|1"];
            const prev = byDay[(id || "?") + "|2"];
            const todayC = byDay[(id || "?") + "|0"];
            const over = limit != null && (limit === 0 ? (y || 0) > 0 : (y || 0) > limit);
            items.push({
                name: String(h.name).slice(0, 60),
                unit: typeof h.unit === "string" ? String(h.unit).slice(0, 16) : "",
                kind: h.kind === "good" ? "good" : "bad",
                limit, y, prev, today: todayC,
                over,
                brokenYesterday: over,
                brokenStreak: over && prev != null && (limit === 0 ? prev > 0 : prev > limit),
                light: habitIsLight(h.unit),
                hasYesterday: y != null || (limit != null && prev != null)
            });
        });

        const broken = items.filter(i => i.over);
        const logsToday = log.some(e => e.ago === 0);
        const defsMissing = !defs.length && log.length > 0;
        return {
            has: !!defs.length, items, broken,
            worst: broken.slice().sort((a, b) => (b.y || 0) - (a.y || 0))[0] || null,
            totalHabits: defs.length,
            logCount: log.length,
            loggedToday: logsToday,
            defsMissing
        };
    }

    /* ---------------- АНАЛИЗ: КУРСЫ (реальные уроки) ---------------- */

    /* Список курсов. В index.html каталог объявлен как `const COURSES` —
       это лексическая привязка, а не свойство window, поэтому gv("COURSES")
       её не видит. Второй источник — сам каталог window.SYNAPSE_COURSES,
       собранный из js/data/courses/catalog.js, плюс порядок из манифеста. */
    function coursesList() {
        const direct = list(gv("COURSES", []));
        if (direct.length) return direct;
        const defs = obj(gv("SYNAPSE_COURSES", null));
        const order = list(gv("SYNAPSE_COURSE_ORDER", [])).map(String);
        const out = [];
        const seen = {};
        const push = function (c) {
            const o = obj(c);
            if (typeof o.id !== "string" || !o.id || seen[o.id]) return;
            seen[o.id] = true;
            out.push(o);
        };
        if (order.length) order.forEach(function (id) { push(defs[id]); });
        else Object.keys(defs).forEach(function (id) { push(defs[id]); });
        return out;
    }

    function courseProgressOf(c) {
        const cp = obj(st().courseProgress);
        const p = obj(cp[c.id]);
        const lessons = list(c.lessons);
        let done = list(p.done).filter(n => Number.isInteger(n) && n >= 0 && n < lessons.length);
        done = done.filter((n, i, a) => a.indexOf(n) === i);
        let cur = Number(p.cur);
        if (!isFinite(cur)) cur = 0;
        cur = clamp(Math.floor(cur), 0, Math.max(0, lessons.length - 1));
        return { done, cur, total: lessons.length, doneCount: done.length };
    }

    /* Незавершённая часть курса: точный следующий модуль + сколько осталось.
       Два вида курсов: обычные (c.lessons, прогресс по модулям) и
       «дневные» (c.hasDayPlan, c.days, прогресс по дням через englishDay/
       englishMax) — у второго lessons нет вообще, поэтому проверку
       c.hasDayPlan делаем ДО проверки lessons. */
    function coursePick(c) {
        if (!c || typeof c.id !== "string" || typeof c.title !== "string") return null;
        const prog = courseProgressOf(c);

        if (c.hasDayPlan === true) {
            const days = list(c.days);
            const totalDays = days.length || 30;
            const dayCur = num(st().englishDay, 1, 400) || 1;
            const dayMax = num(st().englishMax, 1, 400) || 1;
            let dayNo = Math.max(dayCur, dayMax);
            if (dayNo > totalDays) dayNo = totalDays;
            if (dayNo < 1) dayNo = 1;
            const dayRow = days.find(d => num(obj(d).day) === dayNo) || days[dayNo - 1];
            const title = dayRow && typeof obj(dayRow).title === "string" ? obj(dayRow).title : "";
            return {
                id: c.id, title: String(c.title), pillar: c.pillar,
                xp: num(c.xp, 0) || 0,
                moduleNo: dayNo, totalModules: totalDays,
                nextTitle: title,
                remains: Math.max(1, totalDays - dayNo + 1),
                isDayPlan: true, lessonsLength: totalDays
            };
        }

        const lessons = list(c.lessons);
        if (!lessons.length) return null;
        let nextIdx = -1;
        for (let i = 0; i < lessons.length; i++) {
            if (prog.done.indexOf(i) === -1) { nextIdx = i; break; }
        }
        if (nextIdx < 0) return null;    // курс пройден целиком
        const lesson = obj(lessons[nextIdx]);
        return {
            id: c.id, title: String(c.title), pillar: c.pillar,
            xp: num(c.xp, 0) || 0,
            moduleNo: nextIdx + 1, totalModules: lessons.length,
            nextTitle: typeof lesson.title === "string" ? lesson.title : "",
            practice: typeof lesson.practice === "string" ? lesson.practice.slice(0, 160) : "",
            remains: lessons.length - prog.doneCount,
            isDayPlan: false, lessonsLength: lessons.length
        };
    }

    /* Идентификатор курса приходит из собственного COURSES (id задан в коде
       приложения), но в разметку он попадает в onclick. Оставляем только
       [A-Za-z0-9_] — это снимает любую возможность выйти из обработчика,
       даже если COURSES когда-нибудь начнут грузить с сервера.
       Возвращает null, если id небезопасен: такой курс просто не предлагаем. */
    function safeCourseId(id) {
        const s = String(id == null ? "" : id);
        return /^[A-Za-z0-9_]{1,64}$/.test(s) ? s : null;
    }

    function courseSet() {
        const done = new Set(list(st().completedCourses).map(String));
        const out = [];
        coursesList().forEach(c => {
            const o = obj(c);
            if (typeof o.id !== "string" || done.has(o.id)) return;
            if (!safeCourseId(o.id)) return;     // небезопасный id не предлагаем
            const pick = coursePick(o);
            if (pick) out.push(pick);
        });
        return out;
    }

    /* Лучшее совпадение по запросу: точное имя/id, затем подстрока заголовка. */
    function matchCourse(preferredIds, pillars, keyword) {
        const all = courseSet();
        const byId = all.find(c => preferredIds.indexOf(c.id) >= 0);
        if (byId) return byId;
        if (keyword) {
            const re = new RegExp(keyword, "i");
            const byKw = all.find(c => re.test(c.id + " " + c.title));
            if (byKw) return byKw;
        }
        const byPillar = all.find(c => pillars.indexOf(c.pillar) >= 0);
        if (byPillar) return byPillar;
        return all.find(c => c.pillar === vectors().weak) || all[0] || null;
    }

    /* ---------------- АНАЛИЗ: ИНТЕРЕСЫ, РАБОТА, РЕКОРДЫ ---------------- */

    function interestsAnalysis() {
        const catalog = list(gv("INTERESTS", []));
        const ids = list(st().interests).map(String);
        const chosen = ids.map(id => {
            const it = catalog.find(x => obj(x).id === id);
            return { id, label: it && typeof it.label === "string" ? it.label : id.toUpperCase(), pillar: it ? it.pillar : null };
        }).filter(x => x.id);
        const pillarSet = new Set(chosen.map(c => c.pillar).filter(Boolean));
        return {
            has: chosen.length > 0, chosen, pillarSet,
            sport: chosen.some(c => c.id === "sport"),
            labels: chosen.map(c => c.label)
        };
    }

    function workAnalysis() {
        const raw = st().work;
        const work = typeof raw === "string" ? raw.trim().slice(0, 60) : "";
        // «сидячая» работа — явные сидячие профессии. Всё неоднозначное — не считаем
        // сидячим, чтобы не навязывать разминку без основания.
        const reSit = /(разраб|программ|ит-спец|айти|системн|админ|инженер|дизайн|офис|менеджер|бухгалт|аналитик|редактор|диспетчер|оператор|кассир|юрист|переводчик|студент|школ|учеб|студ|учусь|писатель|копирайтер|сео|смм|маркет|библиотек|банк|поддержк|операц|делопроиз|телефон|колл-центр)/i;
        const reActive = /(тренер|фитнес|продав|курьер|монтаж|строит|грузчик|повар|официант|медсестр|массаж|спасател|дворник|кондуктор|такси|водител|груз|кладовщик|парикмахер)/i;
        const sit = !!work && !reActive.test(work) && (reSit.test(work) || /от компьютера|за компьютером|компьютер/i.test(work));
        const active = !!work && reActive.test(work);
        let hint = "";
        if (sit) hint = "работа за компьютером";
        else if (active) hint = "активная работа";
        return { has: !!work, work, sit, active, hint };
    }

    function recordsAnalysis() {
        const recs = obj(st().records);
        const defs = list(gv("RECORD_DEFS", []));
        const filled = defs.filter(d => num(recs[obj(d).id], 0) != null);
        return { has: filled.length > 0, count: filled.length, total: defs.length };
    }

    function healthAnalysis() {
        const h = obj(st().health);
        const w = num(h.weight, 10, 400), ht = num(h.height, 60, 260), age = num(h.age, 5, 120);
        let bmi = null, bmiLabel = null;
        try {
            const f = gv("calcBmi", null), c = gv("bmiCategory", null);
            if (typeof f === "function" && w != null && ht != null) {
                bmi = num(f(w, ht), 5, 80);
                if (bmi != null && typeof c === "function") {
                    const cat = c(bmi);
                    bmiLabel = cat && cat.label ? String(cat.label) : null;
                }
            }
        } catch (e) { bmi = null; }
        const lung = num(h.lung, 0.5, 15);
        return {
            has: !!(w || ht || age || lung || h.sex),
            filled: { w, ht, age, sex: typeof h.sex === "string" && h.sex ? h.sex : null, lung },
            bmi, bmiLabel, lung
        };
    }

    function questsAnalysis() {
        const q = obj(st().quests);
        const done = list(q.done);
        let defs = [];
        try {
            const f = gv("questDefs", null);
            if (typeof f === "function") defs = list(f());
        } catch (e) { defs = []; }
        const total = defs.length || 3;
        const sameDay = (typeof q.date === "string") && (q.date === today());
        return { done: sameDay ? done.length : 0, total, list: defs, claimed: q.claimed === true };
    }

    /* ---------------- СОСТОЯНИЕ ДЛЯ ПАНЕЛИ (переживает перерисовку) ---------------- */
    /* Что раскрыто на экране. По умолчанию — только план на сегодня:
       задачи с галочками по времени суток, до пяти пунктов. Всё остальное
       (почему так, факты, правила, «сколько сделано»), по кнопкам. */
    const UI = {
        explain: false, feedback: null,
        showAll: false,     // показать все пункты дня (а не первые пять)
        done: {},           // ключ блока -> отмечено вручную
        whys: {},           // ключ блока -> «почему так» раскрыто
        more: {},           // ключ блока -> «развернуть» длинный текст
        briefOpen: false,   // подробности плана (факты, победа, завтра)
        doneOpen: false,    // лента уже сделанного
        doneDay: "",        // какой день загружен в UI.done
        times: {},          // ключ блока -> «ЧЧ:ММ», когда отмечен
        manualArch: false,  // ручной режим: показывать архив выполненных
        tab: ""             // активная вкладка коуча (см. C2_TAB ниже)
    };
    /* Мед-напоминания: одно и то же не чаще раза в MED_TTL_DAYS дней,
       и только пока нет свежей записи. Правило живёт в medEligibility(). */
    const MED_TTL_DAYS = 3;
    const MANUAL_MAX = 40;
    const DONE_STORE = "coach2-done-v1";
    let CLICK_HOOK = "";   // страховочный click-обработчик ставится только один раз
    let WRAPPER = null;    // наша обёртка renderCoach — чтобы не навесить её дважды
    let PANEL_LISTENERS = false; // делегирование кликов по вкладкам уже повешено

    /* ---------------- ВКЛАДКИ КОУЧА (как в «Здоровье») ---------------- */
    /* Раньше экран коуча был длинной колонкой: план, интересы, задания и
       прочие блоки подряд. Пользователь попросил вкладки — как в разделе
       «Здоровье». Вкладка = плитка с иконкой; клик ловится делегированием на
       панели (#coach2-panel), поэтому перерисовка через innerHTML его не
       ломает. Названия вкладок и подписи — в C2_TABS ниже. */
    const C2_TAB = {
        PLAN: "PLAN",
        ADVICES: "ADVICES",
        PRACTICES: "PRACTICES",
        HISTORY: "HISTORY"
    };
    const C2_TAB_ORDER = [C2_TAB.PLAN, C2_TAB.ADVICES, C2_TAB.PRACTICES, C2_TAB.HISTORY];

    function c2Icon(kind) {
        const svg = (inner) => '<svg class="c2-tab-ic" width="34" height="34" viewBox="0 0 34 34" aria-hidden="true" focusable="false">' + inner + "</svg>";
        if (kind === "advices") {
            return svg('<circle cx="17" cy="17" r="12.5" fill="none" stroke="currentColor" stroke-width="1.6" opacity=".55"/>'
                + '<path d="M13 15.2c0-2.2 1.8-3.7 4-3.7s4 1.4 4 3.4c0 1.5-1 2.3-2.1 3-.9.6-1.3 1.1-1.3 2.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'
                + '<circle cx="17.6" cy="23.4" r="1.5" fill="currentColor"/>');
        }
        if (kind === "practices") {
            return svg('<path d="M17 4.5v4M17 25.5v4M4.5 17h4M25.5 17h4M8.2 8.2l2.8 2.8M23 23l2.8 2.8M25.8 8.2L23 11M11 23l-2.8 2.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>'
                + '<circle cx="17" cy="17" r="5.2" fill="none" stroke="currentColor" stroke-width="1.8"/>');
        }
        if (kind === "history") {
            return svg('<circle cx="17" cy="17" r="12" fill="none" stroke="currentColor" stroke-width="1.6" opacity=".55"/>'
                + '<path d="M17 10v7.4l5 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>');
        }
        return svg('<rect x="6" y="8.5" width="22" height="19" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.6" opacity=".6"/>'
            + '<path d="M6 14h22" stroke="currentColor" stroke-width="1.6" opacity=".6"/>'
            + '<path d="M11 5.5v5M23 5.5v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'
            + '<path d="M11.5 21l2.6 2.6 5.4-5.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>');
    }

    const C2_TABS = [
        { id: C2_TAB.PLAN, name: "ПЛАН ДНЯ", line: "ЗАДАЧИ · ФОКУС", icon: c2Icon("plan") },
        { id: C2_TAB.ADVICES, name: "СОВЕТЫ", line: "ПО ДАННЫМ · A/B", icon: c2Icon("advices") },
        { id: C2_TAB.PRACTICES, name: "ПРАКТИКИ", line: "ДЫХАНИЕ · ТЕЛО", icon: c2Icon("practices") },
        { id: C2_TAB.HISTORY, name: "ИТОГИ", line: "СДЕЛАНО · ЗАВТРА", icon: c2Icon("history") }
    ];

    /* Слоты в index.html, куда переезжают прежние панели коуча:
         data-c2tab-slot="plan"     , «ИИ-КОУЧ // ПЛАН НА ДЕНЬ» (#coach-plan)
         data-c2tab-slot="interests", «ЧТО ВАЖНО ДЛЯ ВАС» (#coach-interests)
         data-c2tab-slot="quests"   , «ЗАДАНИЯ НА ДЕНЬ» (#quest-list)
       Если слотов нет, панели остаются стоять ниже (мы ничего не ломаем). */
    const C2_SLOTS = { plan: "plan", interests: "interests", quests: "quests" };

    function c2TabNormalize(v) {
        const s = String(v == null ? "" : v).toUpperCase();
        return C2_TAB_ORDER.indexOf(s) >= 0 ? s : "";
    }

    function c2Root() {
        const r = window.state;
        return r && typeof r === "object" ? r : null;
    }

    function c2GetTab() {
        const r = c2Root();
        if (r) {
            const mods = r.modules && typeof r.modules === "object" && !Array.isArray(r.modules) ? r.modules : null;
            const m = mods && mods.coach2 && typeof mods.coach2 === "object" && !Array.isArray(mods.coach2) ? mods.coach2 : null;
            const t = c2TabNormalize(m && m.uiTab);
            if (t) { UI.tab = t; return t; }
        }
        const fallback = c2TabNormalize(UI.tab);
        return fallback || C2_TAB.PLAN;
    }

    function c2SetTab(tab) {
        const t = c2TabNormalize(tab) || C2_TAB.PLAN;
        UI.tab = t;
        try {
            const r = c2Root();
            if (r) {
                if (!r.modules || typeof r.modules !== "object" || Array.isArray(r.modules)) r.modules = {};
                if (!r.modules.coach2 || typeof r.modules.coach2 !== "object" || Array.isArray(r.modules.coach2)) r.modules.coach2 = {};
                r.modules.coach2.uiTab = t;
            }
        } catch (e) { /* состояние недоступно — вкладка живёт в памяти */ }
        try { if (typeof window.saveState === "function") window.saveState(); } catch (e2) { /* не критично */ }
        return t;
    }

    function c2TabOf(html) {
        const src = String(html || "");
        const m1 = /class="c2-tab on"[^>]*data-tab="([A-Z]+)"/.exec(src);
        if (m1) return m1[1];
        const m2 = /data-act="c2tab" data-tab="([A-Z]+)"[^>]*aria-pressed="true"/.exec(src);
        return m2 ? m2[1] : "";
    }

    function c2TileHtml(def, cur) {
        const on = def.id === cur;
        return '<button type="button" class="c2-tab' + (on ? " on" : "") + '" data-act="c2tab" data-tab="'
            + esc(def.id) + '" aria-pressed="' + (on ? "true" : "false") + '" role="tab">'
            + def.icon
            + '<span class="c2-tab-n">' + esc(def.id) + "</span>"
            + '<span class="c2-tab-l">' + esc(def.name) + "</span>"
            + '<span class="c2-tab-d">' + esc(def.line) + "</span>"
            + "</button>";
    }

    function c2TabsHtml(cur) {
        const t = c2TabNormalize(cur) || c2GetTab();
        return '<div class="c2-card c2-hub">'
            + '<div class="c2-hub-head"><span class="c2-sec-h c2-sec-h2">КОУЧ // РАЗДЕЛЫ</span>'
            + '<span class="c2-note">' + esc(plural(C2_TABS.length, "вкладка", "вкладки", "вкладок")) + "</span></div>"
            + '<div class="c2-tabs" role="tablist" aria-label="Разделы коуча">'
            + C2_TABS.map(function (d) { return c2TileHtml(d, t); }).join("")
            + "</div></div>";
    }

    /* Пока панель собирается в строку, «живой» вкладки ещё нет: по умолчанию
       открыт ПЛАН ДНЯ. После innerHTML c2SyncTabs переключает разметку на
       вкладку из состояния — так html для тестов и экран не расходятся. */
    /* Вкладку панели собираем из того же «расчёта», что и плитки: html
       детерминирован (paneOn), а c2SyncTabs потом только сверяет живой экран
       со штампом. */
    let PANE_ON = C2_TAB.PLAN;

    function c2PanelSelect(tab) {
        const t = c2TabNormalize(tab) || C2_TAB.PLAN;
        if (t === C2_TAB.PLAN && UI.explain) { PANE_ON = C2_TAB.ADVICES; return PANE_ON; }
        if (t === C2_TAB.PLAN && UI.briefOpen) { PANE_ON = C2_TAB.HISTORY; return PANE_ON; }
        PANE_ON = t;
        return PANE_ON;
    }

    function c2PaneHtml(tab, body) {
        const on = tab === PANE_ON;
        return '<section class="c2-pane' + (on ? " on" : "") + '" data-c2tab-pane="'
            + esc(tab) + '"><div class="c2-pane-inner">' + body + "</div></section>";
    }

    function c2Kids(node) {
        return node && node.children ? node.children : [];
    }

    /* Штамп экрана: по нему панель понимает, живо ли её прошлое содержимое.
       Сам innerHTML очищает разметку (в браузере), поэтому детей панели
       после перерисовки искать нельзя — сверяемся со штампом. */
    const DOM_STAMP = "__c2stamp";

    function c2PanelLive(host) {
        if (!host) return false;
        try { return host.getAttribute(DOM_STAMP) === String(UI.stamp || ""); } catch (e) { return false; }
    }

    function c2PanelStamp(host) {
        if (!host) return null;
        try { host.setAttribute(DOM_STAMP, String(UI.stamp || "")); } catch (e) { /* старый WebView */ }
        return host;
    }

    function c2Find(node, pred, depth) {
        let d = depth || 0;
        if (d > 12 || !node) return null;
        const kids = c2Kids(node);
        for (let i = 0; i < kids.length; i++) {
            const c = kids[i];
            if (c && pred(c)) return c;
        }
        for (let i = 0; i < kids.length; i++) {
            const r = c2Find(kids[i], pred, d + 1);
            if (r) return r;
        }
        return null;
    }

    function c2Attrs(node) {
        return node && node.getAttribute ? node : null;
    }

    /* Сверяем разметку с живой вкладкой: плитка .on и панель .c2-pane.on.
       Идём по строке html: после innerHTML детей у панели может не быть
       (браузер строит разметку лениво), а строка у нас всегда под рукой. */
    function c2SyncTabs(host) {
        const tab = c2GetTab();
        let html = "";
        try { html = String(host && host.innerHTML || ""); } catch (e) { html = ""; }
        if (html.indexOf("c2-pane") < 0) return tab;

        /* Плитки: снимаем «on» у всех, ставим у нужной, aria-pressed тоже. */
        html = html.replace(/<button([^>]*class="c2-tab[^"]*"[^>]*)>/g, function (all, attrs) {
            const isOn = /data-tab="([A-Z]+)"/.exec(attrs);
            const want = isOn && isOn[1] === tab;
            const cls = (/class="([^"]*)"/.exec(attrs) || [, ""])[1];
            const next = cls.split(/\s+/).filter(x => x && x !== "on").join(" ");
            const clean = "c2-tab" + (want ? " on" : "") + (next ? " " + next : "");
            return "<button" + cleanAttrs(attrs, cls, clean, want) + ">";
        });

        /* Панели: active только у выбранной. */
        html = html.replace(/<section([^>]*class="c2-pane[^"]*"[^>]*)>/g, function (all, attrs) {
            const isPane = /data-c2tab-pane="([A-Z]+)"/.exec(attrs);
            const want = isPane && isPane[1] === tab;
            const cls = (/class="([^"]*)"/.exec(attrs) || [, ""])[1];
            const next = cls.split(/\s+/).filter(x => x && x !== "on").join(" ");
            const clean = "c2-pane" + (want ? " on" : "");
            return "<section" + cleanAttrs(attrs, cls, clean, want) + ">";
        });

        if (html !== String(host.innerHTML || "")) {
            try {
                host.innerHTML = html;
                if (host.children && host.children.length) hydrateChildren(host, html);
            } catch (e) { /* не вышло — ниже всё равно отметим вкладку в UI */ }
        }
        UI.tab = tab;
        return tab;
    }

    function cleanAttrs(attrs, oldCls, newCls, want) {
        let out = attrs
            .replace(/\s*class="[^"]*"/, " class=\"" + newCls + "\"")
            .replace(/\s*aria-pressed="[^"]*"/, "");
        if (/role="tab"/.test(out)) out = out.replace(/role="tab"/, "role=\"tab\" aria-pressed=\"" + (want ? "true" : "false") + "\"");
        return out;
    }

    /* Переносим панели index.html внутрь вкладки: слот в нашей разметке
       или прежнее место панели в разделе. */
    function c2Move(node, target) {
        if (!node || !target || typeof node.parentNode === "undefined") return false;
        if (node.parentNode === target) return false;
        try {
            target.appendChild(node);
            return true;
        } catch (e) { return false; }
    }

    /* Слоты ищем и по живым детям (в тестах), и по строке html: после
       innerHTML дети у узла могут быть ленивые, а строка есть всегда. */
    /* Слот, в который кладём панель index.html. В разметке слот — обычный
       div, его видно по data-c2tab-slot. Узел разметки может быть недоступен
       (браузер разбирает innerHTML лениво) — тогда говорим, что слот есть
       разметкой: рендер index.html кладёт панель по id из data-c2tab-panel
       (window.Coach2Module.panelSlots), а не переносим узел сами. */
    let PANEL_HINTS = null;

    function c2SlotIn(host, name) {
        const sel = '[data-c2tab-slot="' + name + '"]';
        if (host && typeof host.querySelector === "function" && c2Kids(host).length) {
            try {
                const el = host.querySelector(sel);
                if (el) return el;
            } catch (e) { /* поиск по живым детям недоступен */ }
        }
        return null;
    }

    function c2SlotHtml(host, name) {
        const html = String(host && host.innerHTML || "");
        return html.indexOf('data-c2tab-slot="' + name + '"') >= 0;
    }

    /* Подсказка для рендера index.html: слот есть, а разобрать его дети
       нельзя (браузер лениво строит узлы). Пишем id панели не в разметку
       (её уже отдали), а в data-карту; рендер берёт её через
       window.Coach2Module.panelSlots(). */
    function c2SlotHint(host, name, panelId) {
        if (!c2SlotHtml(host, name)) return false;
        if (c2SlotIn(host, name)) return false;
        if (!PANEL_HINTS) PANEL_HINTS = {};
        PANEL_HINTS[panelId] = name;
        return true;
    }

    function c2PanelOf(selId) {
        try {
            if (!document.getElementById) return null;
            const el = document.getElementById(selId);
            return el && el.parentNode ? el : null;
        } catch (e) { return null; }
    }

    /* Панели index.html («ИИ-КОУЧ // ПЛАН НА ДЕНЬ», «ЧТО ВАЖНО ДЛЯ ВАС»,
       «ЗАДАНИЯ НА ДЕНЬ») переносим один раз, при первом рендере: повторять
       после каждой перерисовки не нужно, а лишние перемещения узлов
       сбрасывают фокус в поле «работа». */
    let PANELS_PLACED = false;

    function c2PlacePanels(host) {
        if (!host) return 0;
        const pairs = [
            ["coach-plan", C2_SLOTS.plan],
            ["coach-interests", C2_SLOTS.interests],
            ["quest-list", C2_SLOTS.quests]
        ];
        let moved = 0;
        try {
            pairs.forEach(function (pair) {
                const node = c2PanelOf(pair[0]);
                if (!node) return;
                /* Живой слот (дети настоящие) — переносим узел как есть. */
                if (PANELS_PLACED) {
                    const live = c2SlotIn(host, pair[1]);
                    if (live && c2Move(node, live)) moved++;
                    return;
                }
                /* Первый рендер: слот есть в разметке, но разбор детей после
                   innerHTML может быть ленивым. Подсказку не теряем: в разметку
                   слота пишем id панели, а её кладёт рендер index.html
                   (window.Coach2Module.panelSlots). */
                if (!c2SlotHtml(host, pair[1])) return;
                const live = c2SlotIn(host, pair[1]);
                if (live && c2Move(node, live)) { moved++; return; }
                try {
                    c2SlotHint(host, pair[1], pair[0]);
                } catch (e) { /* разметка недоступна — панели останутся внизу */ }
            });
        } finally {
            PANELS_PLACED = true;
        }
        return moved;
    }

    /* ---------------- ГЛАВНОЕ: СБОРКА ПЛАНА ---------------- */

    function buildDayPlan(opts) {
        const o = opts && typeof opts === "object" ? opts : {};
        const nm = num(o.nowMin, 0, 1439) != null ? num(o.nowMin) : nowMin();
        const hr = Math.floor(nm / 60);
        const A = analyze(nm);
        /* TTL мед-напоминаний проверяем ДО сборки: старый план нужен, чтобы
           не дублировать уже висящее незакрытое напоминание. */
        A.med = medEligibility(A, o.oldPlan || null);
        const plan = assemble(A, nm, hr);
        attachCourseTasks(plan, nm);
        /* Мини-тест целей и рабочий график: задачи под цели и свободные окна. */
        applyIntake(plan, nm);
        const enriched = enrichByHistory(plan, A, { date: o.date });
        applyDayPolicy(enriched, nm);
        enriched.medSig = medSignature();
        return enriched;
    }

    /* ================= МИНИ-ТЕСТ ЦЕЛЕЙ (state.coachIntake) ================= */
    /* Ответы мини-теста хранит js/features/planner/intake.js:
       state.coachIntake = { focus:[ids], level, minutesPerDay, timeOfDay,
       completedAt, version }. Здесь они превращаются в задачи плана дня. */

    const INTAKE_LEVEL_RU = { novice: "новичок", middle: "средний", pro: "продвинутый" };
    /* Направления совпадают с id в intake.js: speech, english, health, money,
       relations, focus, career. */
    const INTAKE_AREAS = {
        speech: {
            ru: "Речь и голос", kind: "mind",
            levels: {
                novice: { title: "Речь: разминка голоса 5 минут", detail: "Проговори скороговорку медленно, затем в обычном темпе. Запиши 20 секунд и послушай себя со стороны.", goal: "голос разогрет" },
                middle: { title: "Речь: дикция и темп", detail: "Прочитай абзац вслух, выделяя паузами смысл. Потом перескажи его своими словами за 60 секунд.", goal: "пересказ записан" },
                pro: { title: "Речь: убедительный мини-спич", detail: "Запиши 60–90 секунд на знакомую тему: структура «тезис — пример — вывод», без слов-паразитов.", goal: "спич записан" }
            }
        },
        english: {
            ru: "Английский", kind: "mind",
            levels: {
                novice: { title: "Английский: 10 слов вслух", detail: "Выучи 10 новых слов и произнеси каждое 3 раза вслух. Одно слово используй в короткой фразе.", goal: "слова повторены" },
                middle: { title: "Английский: аудирование", detail: "Послушай короткий фрагмент и выпиши 3 фразы, которые понял(а). Повтори их вслух.", goal: "3 фразы выписаны" },
                pro: { title: "Английский: разговор без пауз", detail: "Говори по-английски 2 минуты на любую тему без остановок. Запиши и отметь 2 ошибки, которые услышал(а).", goal: "2 минуты речи" }
            }
        },
        health: {
            ru: "Здоровье и сон", kind: "body",
            levels: {
                novice: { title: "Здоровье: вода и разминка", detail: "Выпей стакан воды и сделай 5 минут лёгкой разминки. Тело проснётся, голова станет яснее.", goal: "вода и разминка" },
                middle: { title: "Здоровье: 20 минут движения", detail: "Пройди или позанимайся 20 минут без телефона. Вечером ложись спать на 15 минут раньше.", goal: "движение записано" },
                pro: { title: "Здоровье: тренировка по плану", detail: "Сделай полноценную тренировку или 30 минут быстрой ходьбы. После — белок и стакан воды.", goal: "тренировка сделана" }
            }
        },
        money: {
            ru: "Деньги и финансы", kind: "career",
            levels: {
                novice: { title: "Деньги: учёт трат за день", detail: "Запиши все траты за сегодня одной строкой. Без осуждения — просто чтобы видеть картину.", goal: "траты записаны" },
                middle: { title: "Деньги: проверить подписки", detail: "Просмотри подписки и отмени одну, которой не пользовался(ась) больше месяца. Эти деньги останутся у тебя.", goal: "лишнее отменено" },
                pro: { title: "Деньги: шаг к накоплению", detail: "Переведи небольшую сумму в накопления или составь план трат на неделю с конкретными цифрами.", goal: "план накоплений" }
            }
        },
        relations: {
            ru: "Отношения", kind: "connections",
            levels: {
                novice: { title: "Отношения: тёплое сообщение", detail: "Напиши близкому человеку что-то тёплое без повода. Одно короткое сообщение может поднять настроение вам обоим.", goal: "сообщение отправлено" },
                middle: { title: "Отношения: разговор без экрана", detail: "Проведи 15 минут с близким человеком без телефонов: спроси, как прошёл его день, и слушай.", goal: "время вместе" },
                pro: { title: "Отношения: план на неделю", detail: "Договорись с близким человеком о совместном деле на этой неделе и запиши дату.", goal: "план согласован" }
            }
        },
        focus: {
            ru: "Фокус и дисциплина", kind: "inner_state",
            levels: {
                novice: { title: "Фокус: один вопрос без телефона", detail: "Убери телефон на 10 минут и займись одним делом. Даже короткий фокус — уже победа.", goal: "фокус-сессия" },
                middle: { title: "Фокус: 25 минут глубокой работы", detail: "Одна задача, таймер на 25 минут, телефон в другой комнате. После — 5 минут отдыха.", goal: "помодоро завершён" },
                pro: { title: "Фокус: 45 минут без отвлечений", detail: "Выбери самую важную задачу и работай 45 минут в тишине. Всё остальное — после.", goal: "глубокая работа" }
            }
        },
        career: {
            ru: "Карьера и учёба", kind: "career",
            levels: {
                novice: { title: "Карьера: один конкретный шаг", detail: "Выбери маленький шаг к цели и сделай его сейчас: одно письмо, один раздел, один вопрос.", goal: "первый шаг сделан" },
                middle: { title: "Карьера: блок по цели", detail: "Потрать 30 минут на навык или проект: продвинь один понятный кусок работы.", goal: "блок по цели" },
                pro: { title: "Карьера: рывок в проекте", detail: "Сделай самый важный кусок проекта: 45–60 минут без переключений, затем зафиксируй результат.", goal: "результат зафиксирован" }
            }
        }
    };

    function intakeObj() {
        const s = st();
        const c = obj(s.coachIntake);
        const focus = [];
        const raw = list(c.focus);
        for (let i = 0; i < raw.length && focus.length < 3; i++) {
            const id = String(raw[i] || "");
            if (INTAKE_AREAS[id] && focus.indexOf(id) < 0) focus.push(id);
        }
        const level = (c.level === "novice" || c.level === "middle" || c.level === "pro") ? c.level : "";
        const minutes = num(c.minutesPerDay, 5, 90) != null ? num(c.minutesPerDay) : 30;
        const tod = (c.timeOfDay === "morning" || c.timeOfDay === "day" || c.timeOfDay === "evening") ? c.timeOfDay : "evening";
        const completedAt = typeof c.completedAt === "string" ? c.completedAt : "";
        return { done: !!(completedAt && focus.length), focus: focus, level: level, minutesPerDay: minutes, timeOfDay: tod, completedAt: completedAt };
    }

    function intakeSig() {
        const c = intakeObj();
        return c.done ? JSON.stringify([c.focus, c.level, c.minutesPerDay, c.timeOfDay]) : "none";
    }

    function intakeAreaRu(id) {
        return INTAKE_AREAS[id] ? INTAKE_AREAS[id].ru : String(id || "");
    }

    function intakeFocusText(focus) {
        const arr = list(focus);
        const out = [];
        for (let i = 0; i < arr.length; i++) {
            const r = intakeAreaRu(arr[i]);
            if (r && out.indexOf(r) < 0) out.push(r);
        }
        return out.join(" · ");
    }

    /* Задачи под выбранные цели: равномерно делим minutesPerDay между
       направлениями, длительность кратна 5 минутам, не больше 45 на задачу.
       Время старта — предпочтительное время суток (позже не сейчас). */
    function applyIntake(plan, nm) {
        const c = intakeObj();
        if (!c.done) return;
        const blocks = list(plan.blocks);
        const n = c.focus.length;
        if (!n) return;
        const per = clamp(Math.floor((c.minutesPerDay / n) / 5) * 5 || 5, 5, 45);
        const lvlKey = c.level || "novice";
        const pref = c.timeOfDay === "morning" ? 9 * 60 : (c.timeOfDay === "day" ? 14 * 60 : 19 * 60);
        let cursor = Math.max(num(nm, 0) + 10, pref);
        for (let i = 0; i < n; i++) {
            const id = c.focus[i];
            const a = INTAKE_AREAS[id];
            if (!a) continue;
            const tpl = a.levels[lvlKey] || a.levels.novice;
            if (cursor + per > 24 * 60 - 1) break;
            blocks.push({
                time: hhmm(cursor), min: cursor, duration: per, kind: a.kind,
                title: tpl.title, detail: tpl.detail,
                why: "цель из мини-теста: «" + a.ru + "», уровень: " + (INTAKE_LEVEL_RU[lvlKey] || "новичок") + ", " + per + " мин на задачу",
                goal: tpl.goal,
                xp: lvlKey === "pro" ? 20 : (lvlKey === "middle" ? 15 : 10),
                intake: true, intakeArea: id
            });
            cursor += per + 10;
        }
        plan.intake = { focus: c.focus.slice(), level: lvlKey, minutesPerDay: c.minutesPerDay, timeOfDay: c.timeOfDay, perTask: per };
    }

    /* ================= РАБОЧИЙ ГРАФИК (state.schedule) ================= */
    /* Основной источник — window.SynapseSchedule (js/features/planner/schedule.js).
       Здесь — безопасный запасной расчёт по state.schedule, если модуль не подключён. */

    function schedParseMin(v, def) {
        const m = /^(\d{1,2}):(\d{2})$/.exec(String(v == null ? "" : v).trim());
        if (!m) return def;
        const h = Number(m[1]), mi = Number(m[2]);
        if (!(h >= 0 && h <= 23 && mi >= 0 && mi <= 59)) return def;
        return h * 60 + mi;
    }

    function schedCfg() {
        const S = gv("SynapseSchedule", null);
        if (S && typeof S.get === "function") {
            try { const c = S.get(); if (c && typeof c === "object") return c; } catch (e) { /* запасной расчёт */ }
        }
        const raw = obj(st().schedule);
        const days = list(raw.workDays).map(d => Number(d)).filter(d => isFinite(d) && d >= 0 && d <= 6);
        const rc = obj(raw.cycle);
        return {
            enabled: !!raw.enabled,
            workDays: days.length ? days : [1, 2, 3, 4, 5],
            start: typeof raw.start === "string" ? raw.start : "09:00",
            end: typeof raw.end === "string" ? raw.end : "18:00",
            commuteMin: num(raw.commuteMin, 0, 120) != null ? num(raw.commuteMin) : 30,
            shift: (raw.shift === "flex" || raw.shift === "free") ? raw.shift : "fixed",
            cycle: {
                enabled: !!rc.enabled,
                workDays: num(rc.workDays, 1, 30) != null ? num(rc.workDays) : 2,
                restDays: num(rc.restDays, 0, 30) != null ? num(rc.restDays) : 2,
                anchor: typeof rc.anchor === "string" ? rc.anchor : ""
            }
        };
    }

    function schedLocalDateKey(d) {
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }
    function schedLocalWorkDay(c, date) {
        const cy = c && c.cycle;
        if (cy && cy.enabled) {
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(cy.anchor || ""));
            if (!m) return false;
            const a = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
            const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
            const w = (num(cy.workDays, 1, 30) != null) ? Math.round(num(cy.workDays)) : 2;
            const r = (num(cy.restDays, 0, 30) != null) ? Math.round(num(cy.restDays)) : 2;
            const period = Math.max(1, w + r);
            const diff = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
            const idx = ((diff % period) + period) % period;
            return idx < w;
        }
        return list(c && c.workDays).indexOf(date.getDay()) >= 0;
    }

    function schedSig() {
        const c = schedCfg();
        const now = new Date();
        const cy = c.cycle || {};
        return JSON.stringify([!!c.enabled, list(c.workDays).join(","), c.start, c.end, c.commuteMin, c.shift,
            !!cy.enabled, cy.workDays, cy.restDays, cy.anchor, now.getDay(), schedLocalDateKey(now)]);
    }

    function localFreeHours(c, workDay, shift) {
        if (!workDay || shift === "free") return [{ from: 360, to: 1439 }];
        const sm = schedParseMin(c.start, 540), em = schedParseMin(c.end, 1080);
        const cm = num(c.commuteMin, 0, 120) || 0;
        const out = [];
        if (sm - cm > 360) out.push({ from: 360, to: sm - cm });
        if (em + cm < 1439) out.push({ from: em + cm, to: 1439 });
        if (!out.length) out.push({ from: 0, to: 1439 });
        return out;
    }

    function localScheduleSummary(c, workDay, shift, nm) {
        if (!workDay) return "Сегодня выходной, можно дать себе больше";
        if (shift === "free") return "Сегодня рабочий день со свободным графиком, время выбираешь сам";
        const sm = schedParseMin(c.start, 540), em = schedParseMin(c.end, 1080);
        const cm = num(c.commuteMin, 0, 120) || 0;
        let t = "Сегодня работа " + hhmm(sm) + "–" + hhmm(em);
        if (cm > 0) t += " · дорога " + cm + " мин";
        if (nm >= em) t += " · рабочий день позади, время для плана";
        else if (nm >= sm) t += " · задачи после " + hhmm(Math.min(1439, em + cm));
        else t += " · задачи до " + hhmm(Math.max(0, sm - cm)) + " или после " + hhmm(Math.min(1439, em + cm));
        return t;
    }

    /* Сводка по графику на сегодня: рабочий ли день, сколько задач оставить,
       свободные окна и строка-пояснение. */
    function schedInfo(nm) {
        const c = schedCfg();
        if (!c.enabled) return { enabled: false };
        const now = new Date();
        const shift = (c.shift === "flex" || c.shift === "free") ? c.shift : "fixed";
        let workDay = null;
        const S = gv("SynapseSchedule", null);
        if (S && typeof S.isWorkingDay === "function") { try { workDay = !!S.isWorkingDay(now); } catch (e) { workDay = null; } }
        if (workDay == null) workDay = schedLocalWorkDay(c, now);
        let windows = null;
        if (S && typeof S.freeHours === "function") { try { windows = S.freeHours(now); } catch (e) { windows = null; } }
        if (!windows || !windows.length) windows = localFreeHours(c, workDay, shift);
        const out = [];
        for (let i = 0; i < windows.length; i++) {
            const w = windows[i] || {};
            let from = num(w.from, 0, 1439), to = num(w.to, 0, 1439);
            if (from == null || to == null) continue;
            if (from < num(nm, 0) + 10) from = num(nm, 0) + 10;
            if (to > num(nm, 0) + 5 && to - from >= 5) out.push({ from: from, to: to });
        }
        out.sort((a, b) => a.from - b.from);
        let note = "";
        if (S && typeof S.summary === "function") { try { note = String(S.summary() || ""); } catch (e) { note = ""; } }
        if (!note) note = localScheduleSummary(c, workDay, shift, num(nm, 0));
        return { enabled: true, workDay: workDay, shift: shift, maxActive: workDay ? 3 : 5, windows: out, note: note };
    }

    /* Политика дня по графику: в рабочий день оставляем не больше 3 задач
       (короткие, до/после работы), в выходной — до 5. Задачи расставляем в
       свободные окна, длинные в рабочий день укорачиваем до 30 минут. */
    function applyDayPolicy(plan, nm) {
        plan.intakeSig = intakeSig();
        plan.schedSig = schedSig();
        const info = schedInfo(nm);
        if (!info.enabled) { plan.workNote = ""; plan.schedule = null; return plan; }
        plan.workNote = info.note || "Рабочий график учтён";
        const blocks = list(plan.blocks);
        const active = blocks.filter(b => !b.passed);
        /* приоритет: задачи мини-теста, затем остальные по времени */
        active.sort((a, b) => {
            if (!!a.intake !== !!b.intake) return a.intake ? -1 : 1;
            return (num(a.min, 0) || 0) - (num(b.min, 0) || 0);
        });
        const keep = active.slice(0, info.maxActive);
        const dropped = active.length - keep.length;
        const passedBlocks = blocks.filter(b => b.passed);
        const work = passedBlocks.concat(keep).sort((a, b) => (num(a.min, 0) || 0) - (num(b.min, 0) || 0));
        const windows = info.windows.slice();
        const cursor = windows.map(w => w.from);
        const placed = [];
        for (let i = 0; i < work.length; i++) {
            const b = work[i];
            if (b.passed) { placed.push(b); continue; }
            let dur = num(b.duration, 5, 120);
            if (dur == null) dur = 15;
            dur = clamp(Math.round(dur), 5, 120);
            if (info.workDay && dur > 30) dur = 30;
            const pref = num(b.min, 0, 1439) != null ? num(b.min) : num(nm, 0) + 10;
            let ok = false;
            for (let w = 0; w < windows.length; w++) {
                const win = windows[w];
                let startAt = cursor[w];
                if (pref > win.from && pref < win.to) startAt = Math.max(startAt, pref);
                if (startAt + dur <= win.to) {
                    b.min = startAt; b.time = hhmm(startAt); b.duration = dur;
                    cursor[w] = startAt + dur + 5;
                    ok = true;
                    break;
                }
            }
            if (ok) placed.push(b);
        }
        placed.sort((a, b) => (num(a.min, 0) || 0) - (num(b.min, 0) || 0));
        markPassed(placed, nm);
        placed.forEach((b, i) => { b.next = placed[i + 1] ? placed[i + 1].time : ""; });
        plan.blocks = placed;
        plan.schedule = { enabled: true, workDay: info.workDay, shift: info.shift, maxActive: info.maxActive, dropped: dropped, windows: info.windows };
        plan.window = placed.length
            ? { from: placed[0].time, to: placed[placed.length - 1].time }
            : { from: "нет", to: "нет" };
        plan.forecast = {
            xpNow: placed.filter(b => !b.passed && !b.missed).reduce((a, b) => a + (num(b.xp, 0) || 0), 0),
            xpAll: placed.reduce((a, b) => a + (num(b.xp, 0) || 0), 0),
            passed: placed.filter(b => b.passed).length,
            count: placed.length
        };
        return plan;
    }

    /* Карточка «План под цели: … · Изменить» над вкладками коуча. */
    function c2IntakeCardHtml() {
        const CI = gv("CoachIntake", null);
        const c = intakeObj();
        const openJs = "__c2_intake_open()";
        if (c.done) {
            let labels = "";
            if (CI && typeof CI.focusLabel === "function") { try { labels = CI.focusLabel(c.focus); } catch (e) { labels = ""; } }
            if (!labels) labels = intakeFocusText(c.focus);
            return '<div class="c2-intake c2-intake-ok">'
                + '<div class="c2-intake-l">'
                + '<div class="c2-intake-k">ПЛАН ПОД ЦЕЛИ</div>'
                + '<div class="c2-intake-v">' + esc(labels) + ' · ' + esc(c.minutesPerDay + " мин в день") + '</div>'
                + '</div>'
                + '<button type="button" class="c2-intake-btn" onclick="' + openJs + '">ИЗМЕНИТЬ</button>'
                + '</div>';
        }
        return '<div class="c2-intake c2-intake-empty">'
            + '<div class="c2-intake-l">'
            + '<div class="c2-intake-k">ПЛАН ПОД ТЕБЯ</div>'
            + '<div class="c2-intake-v">Пройди мини-тест, чтобы собрать план под тебя</div>'
            + '</div>'
            + '<button type="button" class="c2-intake-btn c2-intake-btn-a" onclick="' + openJs + '">ПРОЙТИ ТЕСТ</button>'
            + '</div>';
    }

    function c2WorkNoteHtml(plan) {
        const note = plan && plan.workNote ? String(plan.workNote) : "";
        if (!note) return "";
        return '<div class="c2-worknote"><span class="c2-worknote-k">ГРАФИК</span><span class="c2-worknote-t">' + esc(note) + '</span></div>';
    }

    function c2IntakeOpen() {
        const CI = gv("CoachIntake", null);
        if (CI && typeof CI.open === "function") CI.open();
        else toast("Мини-тест недоступен: обнови страницу");
    }
    try { window.__c2_intake_open = c2IntakeOpen; } catch (e) { /* тихо */ }

    /* Первый вход в раздел «Коуч» без пройденного теста — сами показываем
       мини-тест поверх вкладки (один раз за загрузку страницы). */
    let intakeAutoShown = false;
    function maybeAutoIntake() {
        if (intakeAutoShown) return;
        if (intakeObj().done) return;
        const sec = document.getElementById("view-coach");
        if (!sec || !(sec.classList && sec.classList.contains("active"))) return;
        const host = document.getElementById("coach2-panel");
        if (!host || !host.firstChild) return;
        intakeAutoShown = true;
        setTimeout(function () {
            try { if (!intakeObj().done) c2IntakeOpen(); } catch (e) { /* тихо */ }
        }, 550);
    }

    /* ---------- ИСТОРИЯ: переносы, разнообразие, итог вчера ---------- */
    /* Раньше план строился только из сегодняшних данных: при неизменных
       данных он выходил одинаковым изо дня в день, а вчерашние незакрытые
       пункты бесследно исчезали. Здесь коуч оглядывается на журнал отметок. */
    /* Разнообразие: пул практик с форматом. Формат меняет характер задачи
       (микро-шаг, челлендж, рефлексия, эксперимент, разбор), поэтому даже
       одинаковые сферы не звучат изо дня в день одинаково. Форматы в пуле
       идут циклом, чтобы соседние дни гарантированно различались. */
    const VARIETY_FORMAT_RU = {
        micro: "МИКРО",
        challenge: "ЧЕЛЛЕНДЖ",
        reflection: "РЕФЛЕКСИЯ",
        experiment: "ЭКСПЕРИМЕНТ",
        review: "РАЗБОР"
    };
    const ROTATION_POOL = [
        { kind: "mind", format: "review", title: "Один модуль курса без спешки", detail: "Пройди один модуль и запиши три вывода своими словами: так знание закрепляется, а не просто просматривается.", goal: "модуль закреплён", xp: 20 },
        { kind: "body", format: "micro", title: "20 минут ходьбы без телефона", detail: "Без наушников и ленты: ходьба выравнивает пульс и возвращает внимание.", goal: "ходьба записана", xp: 15 },
        { kind: "inner_state", format: "reflection", title: "Вечерняя запись в дневник", detail: "Три строки: что было, что почувствовал, что завтра сделаю иначе.", goal: "запись сделана", xp: 15 },
        { kind: "career", format: "micro", title: "Один маленький шаг по цели", detail: "Самый маленький следующий шаг по месячной цели: 15 минут и стоп.", goal: "шаг по цели", xp: 20 },
        { kind: "connections", format: "experiment", title: "Написать человеку, с которым давно не говорил", detail: "Короткое сообщение без повода: связи поддерживаются действием, а не памятью.", goal: "сообщение отправлено", xp: 15 },
        { kind: "body", format: "challenge", title: "Челлендж: 6000 шагов за день", detail: "Считай шаги с телефона. Если день уже в разгаре, добирай прогулкой после ужина, а не силой воли.", goal: "6000 шагов набрано", xp: 20 },
        { kind: "mind", format: "reflection", title: "20 страниц книги с конспектом", detail: "Прочитай и запиши одну мысль, которую можно применить сегодня.", goal: "конспект готов", xp: 20 },
        { kind: "inner_state", format: "micro", title: "5 минут тишины без экрана", detail: "Просто посиди и подыши ровно. Это не медитация ради галочки, а пауза для нервной системы.", goal: "пауза сделана", xp: 10 },
        { kind: "career", format: "review", title: "Разобрать один финансовый хвост", detail: "Одна запись расходов, один платёж или одна строчка бюджета. Порядок в деньгах собирается по частям.", goal: "финансы в порядке", xp: 15 },
        { kind: "body", format: "micro", title: "Стакан воды и 10 приседаний", detail: "Микродействие, которое легко повторить даже в плохой день.", goal: "микродействие сделано", xp: 10 },
        { kind: "mind", format: "challenge", title: "Челлендж: 25 минут глубокой работы", detail: "Телефон в другой комнате, одна задача, таймер на 25 минут. Перерыв — 5 минут без ленты.", goal: "25 минут без отвлечений", xp: 20 },
        { kind: "connections", format: "micro", title: "Поблагодарить одного человека", detail: "Конкретное спасибо за конкретную вещь. Это дешёвый и честный вклад в отношения.", goal: "спасибо сказано", xp: 10 },
        { kind: "mind", format: "experiment", title: "Эксперимент: учить слова иначе", detail: "Попробуй один новый способ запоминания: карточки, история или проговаривание вслух. 10 минут и вывод, что сработало.", goal: "вывод записан", xp: 15 },
        { kind: "body", format: "challenge", title: "Челлендж: планка 3×30 секунд", detail: "Три подхода с отдыхом 30 секунд. Держи живот и дыши ровно; если тяжело — на коленях.", goal: "планка выполнена", xp: 15 },
        { kind: "inner_state", format: "experiment", title: "Эксперимент: вечер без ленты", detail: "Час перед сном без коротких видео. Замени на книгу, душ или разговор; утром отметь, как спалось.", goal: "час без ленты", xp: 15 },
        { kind: "career", format: "challenge", title: "Челлендж: один отказ от лишнего", detail: "Скажи «нет» одной необязательной просьбе или задаче и освободившееся время потрать на цель.", goal: "отказ сказан", xp: 15 },
        { kind: "connections", format: "reflection", title: "Разбор: кто рядом поддерживает", detail: "Выпиши трёх людей, с кем после общения становится легче, и подумай, кому из них стоит написать первым.", goal: "список готов", xp: 10 },
        { kind: "mind", format: "micro", title: "5 минут повторения вчерашнего", detail: "Интервальное повторение даёт больше, чем новый материал: вернись к вчерашнему и проговори вслух.", goal: "повторение сделано", xp: 10 },
        { kind: "body", format: "reflection", title: "Разбор: как тело отвечает на день", detail: "Отметь, где копится напряжение — шея, плечи, поясница, — и что было до этого. Одна строка наблюдения важнее оценок.", goal: "наблюдение записано", xp: 10 },
        { kind: "inner_state", format: "challenge", title: "Челлендж: 10 минут дыхания 4–6", detail: "Вдох на 4 счёта, выдох на 6. Десять минут подряд; если мысли убегают — просто возвращай внимание к счёту.", goal: "10 минут дыхания", xp: 15 },
        { kind: "career", format: "experiment", title: "Эксперимент: день с записью расходов", detail: "Записывай каждую трату сразу, без итогов вечером. Цель — увидеть, куда уходят мелкие суммы.", goal: "расходы записаны", xp: 15 },
        { kind: "connections", format: "challenge", title: "Челлендж: один честный комплимент", detail: "Скажи человеку конкретный комплимент о его работе или поступке. Не общее «молодец», а за что именно.", goal: "комплимент сказан", xp: 10 },
        { kind: "mind", format: "review", title: "Разбор: что уже получается", detail: "Назови три вещи, которые за последнюю неделю стали проще. Это опора, а не самоуспокоение.", goal: "три вещи названы", xp: 10 },
        { kind: "body", format: "experiment", title: "Эксперимент: другая тренировка", detail: "Замени привычное упражнение на незнакомое: растяжку, плавание, танцы или прогулку в темпе. 20 минут.", goal: "новая тренировка", xp: 15 },
        { kind: "inner_state", format: "review", title: "Разбор недели: что забирало энергию", detail: "Вспомни два момента, после которых стало пусто, и одно, после которого стало легче. Без самокритики.", goal: "вывод записан", xp: 15 },
        { kind: "career", format: "reflection", title: "Разбор: что далось легче всего", detail: "Выбери задачу, которая прошла без сопротивления, и пойми, почему. Это ключ к следующему шагу.", goal: "ключ найден", xp: 10 },
        { kind: "connections", format: "review", title: "Разбор: кому ты давно не писал", detail: "Один человек, с которым связь остыла. Напиши коротко сейчас, пока не передумал.", goal: "сообщение отправлено", xp: 10 }
    ];

    /* Недельные вызовы: обычно появляются в понедельник и держат одну тему
       7 дней, чтобы неделя не была копией предыдущей. */
    const WEEKLY_POOL = [
        { kind: "body", format: "challenge", title: "Вызов недели: 7000 шагов каждый день", detail: "Семь дней подряд проходи минимум 7000 шагов. Отмечай факт вечером, а не планируй заранее.", goal: "неделя шагов", xp: 25 },
        { kind: "mind", format: "experiment", title: "Вызов недели: 20 минут чтения без телефона", detail: "Каждый день 20 минут книги в одно и то же время. Телефон — в другой комнате.", goal: "неделя чтения", xp: 25 },
        { kind: "inner_state", format: "reflection", title: "Вызов недели: 3 строки в дневник каждый вечер", detail: "Что было, что почувствовал, что завтра иначе. Три строки, не больше, чтобы не бросить.", goal: "неделя дневника", xp: 25 },
        { kind: "career", format: "experiment", title: "Вызов недели: один шаг по цели в день", detail: "Каждый день 15 минут по месячной цели. Маленький шаг лучше рывка раз в неделю.", goal: "неделя шагов к цели", xp: 25 },
        { kind: "connections", format: "challenge", title: "Вызов недели: три сообщения близким", detail: "На этой неделе напиши трём людям, с которыми давно не общался. Просто спроси, как дела.", goal: "три сообщения", xp: 20 },
        { kind: "body", format: "challenge", title: "Вызов недели: зарядка каждое утро", detail: "5–7 минут растяжки или зарядки сразу после подъёма, до телефона.", goal: "неделя утренней зарядки", xp: 20 },
        { kind: "mind", format: "experiment", title: "Вызов недели: 10 новых слов в день", detail: "Учи 10 слов или фраз ежедневно и повторяй вчерашние. В конце недели — проверка без подсказок.", goal: "70 новых слов", xp: 25 },
        { kind: "inner_state", format: "challenge", title: "Вызов недели: 10 минут тишины утром", detail: "Начинай день с десяти минут без экрана и новостей. Дыхание или просто тишина.", goal: "неделя тихих утр", xp: 20 }
    ];

    /* Дата плана: 'ГГГГ-ММ-ДД'. В обычной работе — сегодня, в тестах/на
       пересборке можно передать дату явно, чтобы ротация была стабильной. */
    function planDateKey(v) {
        const k = dayKeyOf(v);
        return k || dayKey();
    }
    function dayIndexFromKey(key) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ""));
        if (!m) return 0;
        return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / MS_DAY);
    }
    function seasonNote(key) {
        const m = /^\d{4}-(\d{2})-\d{2}$/.exec(String(key || ""));
        const month = m ? Number(m[1]) : (new Date().getMonth() + 1);
        if (month === 12 || month <= 2) return " Сейчас зима: короткий световой день — делай ставку на короткие шаги, а не на длинные рывки.";
        if (month <= 5) return " Сейчас весна: добавляй движение на улице, пока погода позволяет.";
        if (month <= 8) return " Сейчас лето: вынеси практику на воздух и пей больше воды.";
        return " Сейчас осень: возвращай ритм и вечерние ритуалы, пока темнеет рано.";
    }

    function dayOfYear() {
        const d = new Date();
        const start = new Date(d.getFullYear(), 0, 0);
        return Math.floor((d - start) / 86400000);
    }

    function enrichByHistory(plan, A, ctx) {
        if (!plan || !Array.isArray(plan.blocks)) return plan;
        plan.planVersion = 4;
        const rotKey = planDateKey(ctx && ctx.date);
        const rotDay = dayIndexFromKey(rotKey);
        const blocks = plan.blocks;
        const titles = {};
        blocks.forEach(b => { titles[String(b.title || "").toLowerCase()] = true; });
        const hist = historyLog(7, rotKey);
        const todayRow = todayLog();

        /* 1. Вчерашние незакрытые пункты: переносим 1–2, но не дублируем и
              не возвращаем то, что сегодня уже сделано. */
        const y = hist[0];
        if (y && y.blocks && y.blocks.length) {
            const doneToday = todayRow.ids || {};
            let carried = 0;
            for (let i = 0; i < y.blocks.length && carried < 2; i++) {
                const old = y.blocks[i];
                if (!old || !old.id || y.ids[old.id] === true) continue;
                if (doneToday[old.id] === true) continue;
                const t = String(old.title || "").trim();
                if (!t || titles[t.toLowerCase()]) continue;
                if (/перенос/i.test(t)) continue;
                const dur = num(old.duration, 5, 120) || 15;
                blocks.push({
                    time: hhmm(Math.min(21 * 60, A.nowMin + 30 + carried * 45)),
                    min: Math.min(21 * 60, A.nowMin + 30 + carried * 45),
                    duration: dur,
                    kind: old.kind || "inner_state",
                    title: "ПЕРЕНОС: " + t.slice(0, 70),
                    detail: "Вчера этот пункт остался незакрытым. Переношу его без чувства вины: лучше довести одно, чем начать заново всё.",
                    why: "вчера не успел",
                    goal: "вчерашний хвост закрыт",
                    xp: Math.max(5, Math.round((num(old.xp, 0, 200) || 15) / 2)),
                    carried: true
                });
                titles[t.toLowerCase()] = true;
                carried++;
            }
            if (carried) {
                plan.carryNote = "Из вчерашнего плана перенесено " + carried + " " + plural(carried, "пункт", "пункта", "пунктов") + ".";
            }
        }

        /* 2. Разнообразие: два «вращающихся» блока разных форматов и сфер,
              выбор детерминирован датой плана (один и тот же день при
              одинаковых данных даёт тот же план) и не повторяет заголовки
              последних 7 дней — ни из отметок, ни из журнала выданных задач.
              В понедельник добавляется недельный вызов: неделя не повторяет
              предыдущую. */
        const recent = {};
        hist.forEach(h => (h.blocks || []).forEach(b => { recent[String(b.title || "").toLowerCase()] = true; }));
        const issued = coachIssueLog();
        const fromKey = shiftDayKey(rotKey, -7);
        Object.keys(issued).forEach(k => {
            if (k === rotKey || k < fromKey || k > rotKey) return;
            const row = issued[k];
            (Array.isArray(row && row.titles) ? row.titles : []).forEach(t => { recent[String(t || "").toLowerCase()] = true; });
        });
        const blocked = (title) => {
            const key = String(title || "").toLowerCase();
            return !!titles[key] || !!recent[key];
        };
        const pool = ROTATION_POOL.slice();
        const mod = (n, m) => ((n % m) + m) % m;
        const season = seasonNote(rotKey);

        function pushVariety(cand, at, whyTag, extraFormat) {
            if (!cand) return;
            blocks.push({
                time: hhmm(at), min: at,
                duration: cand.format === "micro" ? 10 : 15,
                kind: cand.kind,
                title: cand.title,
                detail: cand.detail + season,
                why: "разнообразие: формат «" + (VARIETY_FORMAT_RU[cand.format] || "ПРАКТИКА") + "», " + whyTag,
                goal: cand.goal,
                xp: cand.xp,
                variety: true,
                format: cand.format,
                formatRu: extraFormat || VARIETY_FORMAT_RU[cand.format] || ""
            });
            titles[String(cand.title || "").toLowerCase()] = true;
        }

        /* Первый блок: seeded по дате, шаг +1 в сутки меняет кандидата. */
        let picked = null;
        const start = mod(rotDay, pool.length);
        for (let i = 0; i < pool.length; i++) {
            const cand = pool[(start + i) % pool.length];
            if (blocked(cand.title)) continue;
            picked = cand;
            break;
        }
        if (!picked) picked = pool[start];
        if (picked && A.nowMin < 21 * 60) {
            const at = Math.min(20 * 60, Math.max(A.nowMin + 20, 10 * 60));
            pushVariety(picked, at, "не повторяю последние 7 дней");
        }

        /* Второй блок: другой формат и другая сфера. */
        let picked2 = null;
        /* Сдвиг в другую половину пула: без истории выбор на соседних днях
           всё равно не пересекается с первым блоком (диапазоны не налезают
           друг на друга 7 дней подряд). */
        const half = Math.max(1, Math.floor(pool.length / 2));
        const start2 = mod(start + half, pool.length);
        for (let i = 0; i < pool.length; i++) {
            const cand = pool[(start2 + i) % pool.length];
            if (blocked(cand.title)) continue;
            if (picked && cand.format === picked.format) continue;
            picked2 = cand;
            break;
        }
        if (picked2 && A.nowMin < 20 * 60) {
            const at = Math.min(19 * 60 + 30, Math.max(A.nowMin + 45, 15 * 60));
            pushVariety(picked2, at, "другой формат и сфера");
        }

        /* Недельный вызов по понедельникам. */
        const wd = (function () {
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rotKey);
            if (!m) return -1;
            return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
        })();
        if (wd === 1 && A.nowMin < 20 * 60) {
            const weekPool = WEEKLY_POOL;
            const wStart = mod(Math.floor(rotDay / 7), weekPool.length);
            let weekly = null;
            for (let i = 0; i < weekPool.length; i++) {
                const cand = weekPool[(wStart + i) % weekPool.length];
                if (blocked(cand.title)) continue;
                weekly = cand;
                break;
            }
            if (weekly) {
                const at = Math.min(19 * 60 + 45, Math.max(A.nowMin + 60, 18 * 60));
                pushVariety(weekly, at, "недельный вызов");
            }
        }

        /* 3. Порядок, «упущено» и прогноз пересчитываем после вставок. */
        blocks.sort((a, b) => a.min - b.min);
        markPassed(blocks, A.nowMin);
        blocks.forEach((b, i) => { b.next = blocks[i + 1] ? blocks[i + 1].time : ""; });
        plan.window = blocks.length ? { from: blocks[0].time, to: blocks[blocks.length - 1].time } : { from: "нет", to: "нет" };
        plan.forecast = {
            xpNow: blocks.filter(b => !b.passed && !b.missed).reduce((a, b) => a + (b.xp || 0), 0),
            xpAll: blocks.reduce((a, b) => a + (b.xp || 0), 0),
            passed: blocks.filter(b => b.passed).length,
            count: blocks.length
        };
        if (y) {
            const yDone = (y.blocks || []).filter(b => b && y.ids[b.id] === true).length;
            const yTotal = (y.blocks || []).length;
            if (yTotal) {
                plan.facts = (Array.isArray(plan.facts) ? plan.facts : []).concat([{
                    label: "ВЧЕРА",
                    value: yDone + " из " + yTotal,
                    note: yDone >= yTotal ? "закрыто всё, сегодня не повторяю" : "незакрытое перенёс в план"
                }]);
            }
        }
        return plan;
    }

    function analyze(nm) {
        return {
            nowMin: nm,
            vec: vectors(),
            sleep: sleepAnalysis(),
            bp: bpAnalysis(),
            mood: moodAnalysis(),
            goals: goalsAnalysis(),
            habits: habitsAnalysis(),
            courses: courseSet(),
            interests: interestsAnalysis(),
            work: workAnalysis(),
            records: recordsAnalysis(),
            health: healthAnalysis(),
            quests: questsAnalysis()
        };
    }

    /* Состояние тела: считается как в bodyAnalytics, но локально и без чужой точки отказа. */
    function bodyScore(A) {
        const parts = [];
        if (A.health.bmi != null) {
            const b = A.health.bmi;
            parts.push(b < 18.5 ? 45 : b < 25 ? 95 : b < 30 ? 60 : 35);
        }
        if (A.health.lung != null) parts.push(clamp(Math.round(A.health.lung * 20), 20, 100));
        if (A.records.total > 0 && A.records.count > 0) parts.push(clamp(Math.round((A.records.count / A.records.total) * 100), 0, 100));
        if (A.sleep.has && A.sleep.stats && A.sleep.stats.index != null) parts.push(A.sleep.stats.index);
        if (!parts.length) return null;
        return Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
    }

    /* Место блока: слот днём имеет смысл только пока он ещё в будущем.
       Если слот уже прошёл — ставим сразу после текущего блока, а не
       «в прошлое»: иначе у каждого блока появлялась бы пометка «упущено»,
       хотя пользователь только открыл коуча. */
    function placeAfter(cursor, slot, min) {
        let m = Math.max(cursor, min);
        if (num(slot) != null && slot >= min) m = Math.max(m, slot);
        return m;
    }

    function pushBlock(out, b) {
        out.push(b);
    }

    function assemble(A, nm, hr) {
        const V = A.vec;
        const blocks = [];
        const warnings = [];
        const facts = [];
        const why = {};
        const factor = {};
        let cursor = nm + 5;

        /* ---------- 1. СОСТОЯНИЕ ОРГАНИЗМА: ПЕРВОЕ ПРАВИЛО ----------
           Здесь решается восстановительный день и ограничения по нагрузке. */
        const bpHigh = A.bp.has && A.bp.sysHigh;
        const bpCrisis = A.bp.has && A.bp.crisis;
        const sleepLow = A.sleep.has && A.sleep.low;
        const sleepSoft = A.sleep.has && A.sleep.soft;
        const sleepHigh = A.sleep.has && A.sleep.high && !sleepLow;
        const sleepIrregular = A.sleep.has && A.sleep.irregular;
        const bodyLow = (function () { const s = bodyScore(A); return s != null && s < 50; })();

        // предупреждения
        if (sleepLow) {
            const l = A.sleep.last;
            warnings.push({
                kind: "sleep",
                text: "Мало сна: " + r1(l.hours) + " ч" + (A.sleep.coversYesterday ? " в прошлую ночь" : " по последней записи")
                    + ". Снизь нагрузку: тяжёлые тренировки лучше перенести на завтра, а сегодня ходьба и дыхание."
            });
        } else if (sleepSoft) {
            warnings.push({
                kind: "sleep",
                text: "Сон на грани: " + r1(A.sleep.last.hours) + " ч. План переносит нагрузку в первую половину дня и добавляет запас на отдых."
            });
        } else if (sleepHigh) {
            warnings.push({
                kind: "sleep",
                text: "Сон длиннее обычного: " + r1(A.sleep.last.hours) + " ч. Начни спокойно: первые 30 минут без тяжёлых задач."
            });
        }
        if (sleepIrregular) {
            warnings.push({ kind: "sleep", text: "Режим сна скачет: разброс отхода ко сну ±" + Math.round(A.sleep.stats.spread) + " мин. Цель на сегодня, лечь в одно и то же время." });
        }
        if (bpHigh) {
            warnings.push({
                kind: "bp",
                text: A.bp.crisis
                    ? "Давление " + A.bp.last.sys + "/" + A.bp.last.dia + " в последнем замере. Повтори замер через " + BP_GAP_MIN + " минут, обойдись без тяжёлых нагрузок, не делай резких наклонов и не поднимай тяжести."
                    : "Давление " + A.bp.last.sys + "/" + A.bp.last.dia + " в последнем замере: повышено. Перемерь через " + BP_GAP_MIN + " минут и пока без интенсивной нагрузки."
            });
            warnings.push({
                kind: "bp-help",
                text: "Если повышенное значение держится несколько дней или сопровождается головной болью, головокружением или шумом в ушах, обратитесь к врачу. Приложение не ставит диагнозов и не заменяет консультацию."
            });
        } else if (A.bp.elevated) {
            warnings.push({ kind: "bp", text: "Последний замер " + A.bp.last.sys + "/" + A.bp.last.dia + ", чуть выше комфортного. План держит нагрузку в низкой зоне." });
        }
        if (A.bp.pulseHigh) warnings.push({ kind: "bp", text: "Пульс в последнем замере " + A.bp.last.pulse + " уд/мин, выше обычного покоя. Отдохни 5 минут и перемерь." });
        if (A.mood.has && A.mood.lowToday) {
            warnings.push({ kind: "mood", text: "Сегодня настроение " + A.mood.last + "/10. План снял нагрузку и оставил минимальный набор шагов, это нормально." });
        }

        /* ---------- 1.5 МЕД-НАПОМИНАНИЯ ПО TTL (сон/вес/вода) ----------
           Давление обрабатывается отдельным блоком ниже: у него есть
           конкретное время повторного замера. */
        medExtraBlocks(A, blocks).forEach(b => blocks.push(b));

        /* ---------- 2. БЛОК ИЗМЕРЕНИЯ ДАВЛЕНИЯ (если требуется повторный замер) ---------- */
        if (bpHigh && (!A.med || !obj(A.med.bp) || obj(A.med.bp).ok !== false)) {
            const at = placeAfter(cursor, nm, nm + BP_GAP_MIN);
            pushBlock(blocks, {
                time: showTime(at, hr),
                min: at,
                duration: BP_GAP_MIN,
                kind: "body",
                icon: "🩺",
                title: "Повторное измерение давления",
                detail: "Сядь на 5 минут, не разговаривай. Перемерь " + A.bp.last.sys + "/" + A.bp.last.dia
                    + " ещё раз и запиши в журнал давления. Сейчас покой, без интенсивной нагрузки.",
                why: "последний замер " + A.bp.last.sys + "/" + A.bp.last.dia + (bpCrisis ? ", очень высоко" : ", выше " + BP_SYS_HIGH + "/" + BP_DIA_HIGH),
                goal: "запись добавлена в дневник давления",
                action: "switchView('health')",
                actionLabel: "ЖУРНАЛ ДАВЛЕНИЯ",
                xp: 0,
                med: "bp"
            });
            factor.bp = true;
            cursor = at + BP_GAP_MIN;
            why.bp = true;
        }

        /* ---------- 3. ГЛАВНЫЙ БЛОК: СЛАБЕЙШИЙ ВЕКТОР ----------
           Собираем его ДО блока восстановления: если главной задачей дня
           становится сам отдых/движение при слабом ТЕЛЕ, отдельный блок
           «Восстановление» не нужен, он дублировал бы ту же мысль.
           Курс выбирается детерминированно: конкретный курс по смыслу вектора
           → курс по вектору → любой незавершённый по вектору. */
        const weak = V.weak;
        const gapText = V.weakGap > 0
            ? "отставание от среднего " + Math.round(V.weakGap) + " XP"
            : "все векторы равны, начинаем с первого";
        const weakPick = matchCourse(
            weak === "inner_state" ? ["c_meditation"] : [],
            [weak],
            weak === "mind" ? "english|мнемо|памят|эрудит|логик|наук|чтени|скорочт" :
            weak === "inner_state" ? "медитац|стресс|дыхан" :
            weak === "body" ? "сила|тело|сон" :
            weak === "career" ? "время|переговор|деньг|бизнес|финанс" :
            "общени|переговор|речь|эмоц"
        );
        const weakBlock = buildCourseBlock(weakPick, {
            dur: (sleepLow || bpHigh) ? 15 : sleepSoft ? 20 : 25,
            tag: "ГЛАВНАЯ ЗАДАЧА ДНЯ",
            prep: '',
            why: "слабый вектор, " + V.weakRu + " (" + Math.round(pillarXpSafe(weak)) + " XP, " + gapText + ")"
        });
        // Слабый вектор — тело: отдельной тренировки ниже не будет (это был бы дубль),
        // поэтому главным блоком ставим не «модуль курса», а конкретное движение;
        // курс по телу остаётся запасным вариантом на следующий день.
        let mainBlock = weakBlock;
        if (weak === "body") {
            const mv = buildBodyBlock(A, { sleepLow, sleepSoft, bpHigh, sport: A.interests.sport, weakIsBody: true });
            if (mv) {
                mv.why = "слабый вектор, " + V.weakRu + " (" + Math.round(pillarXpSafe(weak)) + " XP, " + gapText + ")";
                mv.icon = "🎯";
                mainBlock = mv;
            }
        }
        // главный блок сам по себе восстановительный — значит отдых уже учтён
        const mainCoversRecovery = !!(mainBlock && sleepLow && weak === "body");

        /* ---------- 4. ВОССТАНОВЛЕНИЕ (мало сна / плохое самочувствие) ---------- */
        if ((sleepLow || bodyLow) && !mainCoversRecovery) {
            const at = showTime(placeAfter(cursor, nm, nm), hr);
            const sameDay = A.sleep.last && A.sleep.last.ago === 0;
            pushBlock(blocks, {
                time: at,
                min: placeAfter(cursor, nm, nm),
                duration: 20,
                kind: "body",
                icon: "🛌",
                title: "Восстановление: 20 минут, без экрана",
                detail: "Вместо тренировки, 20 минут лежать с закрытыми глазами или спокойно походить на воздухе. "
                    + (sameDay
                        ? "Ночью " + r1(A.sleep.last.hours) + " ч, днём 15 минут отдыха дают больше, чем ещё один кофе."
                        : "Вчера " + r1(A.sleep.last.hours) + " ч сна, сегодня 15-20 минут дневного отдыха вернут больше, чем ещё один кофе.")
                    + " Интенсивную тренировку переносим на завтра.",
                why: (sleepLow ? "сон " + r1(A.sleep.last.hours) + " ч (меньше " + SLEEP_BAD + " ч)" : "низкий индекс организма"),
                goal: "20 минут покоя отмечены",
                action: null,
                xp: 0
            });
            factor.recovery = true;
            cursor += 20;
            why.sleep = true;
        }

        /* ---------- 6. СТАВИМ ГЛАВНЫЙ БЛОК В ПЛАН ---------- */
        if (mainBlock) {
            const at = placeAfter(cursor, nm, nm);
            mainBlock.min = at;
            mainBlock.time = showTime(at, hr);
            mainBlock.icon = mainBlock.icon || "🎯";
            blocks.push(mainBlock);
            cursor = at + mainBlock.duration + 5;
            why.weak = true;
            factor.weak = true;
        }

        /* ---------- 7. ТЕЛО ---------- */
        const sport = A.interests.sport;
        const bodyBlock = buildBodyBlock(A, {
            sleepLow, sleepSoft, bpHigh, sport,
            bodyHint: A.work.sit ? "размяться после сидения" : "",
            weakIsBody: weak === "body"
        });
        // Если тело уже получило главный блок дня, отдельную тренировку не дублируем —
        // иначе в плане стоят два силовых блока вместо одного.
        const bodyAlreadyMain = !!(mainBlock && weak === "body");
        if (bodyBlock && !bodyAlreadyMain) {
            const slot = bodyBlock.slot;
            const at = placeAfter(cursor, slot, nm);
            bodyBlock.min = at;
            bodyBlock.time = showTime(at, hr);
            blocks.push(bodyBlock);
            cursor = Math.max(cursor, at + bodyBlock.duration + 5);
            if (A.work.sit) why.work = true;
            if (sport) why.interests = true;
        } else if (bodyBlock && weakBlock && weak === "body") {
            // блок тела «поглощён» главной задачей — интерес к спорту всё равно учтён в ней
            if (sport) why.interests = true;
        }

        /* ---------- 8. РАЗМИНКА (сидячая работа) ---------- */
        if (A.work.sit) {
            const at = placeAfter(cursor, 14 * 60, nm);
            blocks.push({
                time: showTime(at, hr), min: at, duration: 5, kind: "body", icon: "🧍",
                title: "Разминка после обеда: 5 минут",
                detail: "Встань: 10 наклонов головы, 10 вращений плечами, 15 приседаний у стола, 30 секунд «кошки-коровы». "
                    + "Работа «" + A.work.work + "», сидячая, это плата по счёту тела за день у экрана.",
                why: "работа: «" + A.work.work + "» определена как сидячая",
                goal: "5 минут разминки",
                xp: 5,
                action: null
            });
            factor.work = true;
            cursor = Math.max(cursor, at + 5);
            why.work = true;
        } else if (!A.work.has) {
            // нет данных о работе — берём разминку только если тело реально проседает
            if (!sport && (V.weak === "body" || A.records.count === 0)) {
                const at = placeAfter(cursor, 14 * 60, nm);
                blocks.push({
                    time: showTime(at, hr), min: at, duration: 5, kind: "body", icon: "🧍",
                    title: "Разминка: 5 минут",
                    detail: "10 вращений плечами, 15 приседаний, 30 секунд планки. Короткая, без пота, просто разбудить мышцы.",
                    why: "работа не указана, тело, в отстающих или без рекордов",
                    goal: "5 минут разминки",
                    xp: 5,
                    action: null
                });
                cursor = Math.max(cursor, at + 5);
            }
        }

        /* ---------- 9. НАСТРОЕНИЕ (падение или низкий день — мягко) ---------- */
        if (A.mood.has && (A.mood.falling || A.mood.lowToday)) {
            const at = placeAfter(cursor, hr >= MOOD_EVENING_FROM ? nm : 18 * 60, nm);
            const soft = A.mood.lowToday;
            blocks.push({
                time: showTime(at, hr), min: at, duration: 10, kind: "inner_state", icon: "🌿",
                title: soft ? "Тихий блок: 10 минут для психики" : "Блок психики: отметь, что изменилось",
                detail: "5 минут: 4-4-4-4, вдох 4 с, пауза 4 с, выдох 4 с, пауза 4 с. Затем 5 минут записи "
                    + "(что изменилось, что помогло). "
                    + (soft ? "Настроение " + A.mood.last + "/10, план намеренно лёгкий. Это не диагноз, это повод дать себе сойти с высокой передачи."
                            : "Настроение падало: " + A.mood.last3.map(x => x.v).join(" → ") + "/10."),
                why: soft ? "сегодня настроение " + A.mood.last + "/10" : "настроение падает: " + A.mood.last3.map(x => x.v).join(" → "),
                goal: "запись в дневнике",
                xp: 10,
                action: soft ? null : "switchView('diary')",
                actionLabel: soft ? "" : "ДНЕВНИК"
            });
            factor.mood = true;
            cursor = Math.max(cursor, at + 10);
            why.mood = true;
        } else if (A.mood.has && A.mood.count < 3) {
            // настроение есть, но его мало — просим отметить (это данные для завтра)
        }

        /* ---------- 10. ПРОСРОЧЕННЫЕ ЦЕЛИ ---------- */
        if (A.goals.overdue.length) {
            const g = A.goals.overdue[0];
            const at = placeAfter(cursor, hr >= 11 ? nm : 11 * 60, nm);
            blocks.push({
                time: showTime(at, hr), min: at, duration: 15, kind: "career", icon: "📋",
                title: "Разобрать одну просроченную цель",
                detail: "Цель «" + g.title + "» (срок " + frDate(g.due) + ") просрочена. 15 минут: либо новый срок и первый шаг, либо закрыть и убрать. "
                    + "Просрочено " + A.goals.overdue.length + " " + plural(A.goals.overdue.length, "цель", "цели", "целей") + ", на сегодня одна.",
                why: "просроченная цель: «" + g.title + "» (срок " + frDate(g.due) + ")",
                goal: "цель обновлена или закрыта",
                xp: 0,
                action: "switchView('goals')",
                actionLabel: "К ЦЕЛЯМ",
                excerpt: g.title
            });
            factor.goals = true;
            cursor = Math.max(cursor, at + 15);
            why.goals = true;
        } else if (A.goals.has && A.goals.closest && A.goals.closest.horizon !== "day") {
            const g = A.goals.closest;
            const at = placeAfter(cursor, hr >= 11 ? nm : 11 * 60, nm);
            blocks.push({
                time: showTime(at, hr), min: at, duration: 10, kind: "career", icon: "📋",
                title: "Шаг к ближайшей цели",
                detail: "Цель «" + g.title + "», срок " + frDate(g.due) + ". 10 минут: сформулируй один конкретный шаг и сделай его сегодня.",
                why: "ближайшая цель по сроку: «" + g.title + "» (" + frDate(g.due) + ")",
                goal: "шаг по цели сделан",
                xp: 0,
                action: "switchView('goals')",
                actionLabel: "К ЦЕЛЯМ",
                excerpt: g.title
            });
            factor.goals = true;
            cursor = Math.max(cursor, at + 10);
            why.goals = true;
        } else if (!A.goals.has) {
            const at = placeAfter(cursor, 20 * 60, nm);
            blocks.push({
                time: showTime(at, hr), min: at, duration: 5, kind: "career", icon: "📋",
                title: "Поставить одну цель на завтра",
                detail: "Одна конкретная цель с датой, «что случится к пятнице». Начни с маленькой: прогресс будет виден уже через день.",
                why: "целей нет, нечего связывать план с горизонтом",
                goal: "цель добавлена",
                xp: 0,
                action: "switchView('goals')",
                actionLabel: "СОЗДАТЬ ЦЕЛЬ"
            });
            cursor = Math.max(cursor, at + 5);
        }

        /* ---------- 11. ПРИВЫЧКИ: не пропусти два дня подряд ---------- */
        if (A.habits.broken.length) {
            const w = A.habits.worst;
            const at = placeAfter(cursor, hr >= HOUR_LATE - 2 ? nm : HOUR_LATE * 60, nm);
            const streakNote = w.brokenStreak
                ? "Превышение уже два дня подряд (" + (w.prev || 0) + " и " + (w.y || 0) + " " + (w.unit || "раз") + ")."
                : "Вчера " + (w.y || 0) + " " + (w.unit || "раз") + " при лимите " + w.limit + ".";
            blocks.push({
                time: showTime(at, hr), min: at, duration: 5, kind: "inner_state", icon: "🛡",
                title: "Привычка «" + w.name + "»: не пропустить два дня подряд",
                detail: streakNote + " Держим планку: вечером по системе «не сегодня». Отметь, что происходит в момент, когда тянет: так виден настоящий триггер.",
                why: "привычка «" + w.name + "»: " + (w.y || 0) + " " + (w.unit || "раз") + " вчера при лимите " + w.limit,
                goal: "день без превышения лимита",
                xp: 0,
                action: "switchView('habits')",
                actionLabel: "К ПРИВЫЧКАМ",
                excerpt: w.name
            });
            factor.habits = true;
            cursor = Math.max(cursor, at + 5);
            why.habits = true;
        } else if (A.habits.has && !A.habits.loggedToday) {
            const at = placeAfter(cursor, 21 * 60, nm);
            blocks.push({
                time: showTime(at, hr), min: at, duration: 2, kind: "inner_state", icon: "🛡",
                title: "Отметить привычки за сегодня",
                detail: "Один тап, отметить день. Без записи не видно серии, а серия, самый честный вклад в результат.",
                why: "привычки есть, но за сегодня ещё не отмечены",
                goal: "день отмечен",
                xp: 0,
                action: "switchView('habits')",
                actionLabel: "К ПРИВЫЧКАМ"
            });
            cursor = Math.max(cursor, at + 2);
        }

        /* ---------- 12. ГЛАВНЫЙ ВЕКТОР (закрепляем сильное) ---------- */
        const strongPick = matchCourse([], [V.strong], null);
        if (!V.allZero && strongPick && strongPick.id !== (weakPick && weakPick.id) && !factorsFull(factor) && V.strong !== weak) {
            const cb = buildCourseBlock(strongPick, {
                dur: (sleepLow || bpHigh) ? 10 : 15,
                tag: "ЗАКРЕПЛЕНИЕ",
                prep: "",
                why: "сильный вектор, " + V.strongRu + " (" + Math.round(V.strongXp) + " XP): сравняться по числу дней важнее, чем начать заново"
            });
            if (cb && A.courses.length) {
                const at = placeAfter(cursor, 12 * 60, nm);
                cb.min = at; cb.time = showTime(at, hr); cb.icon = "⚡";
                blocks.push(cb);
                cursor = Math.max(cursor, at + cb.duration + 5);
            }
        }

        /* ---------- 13. СОЦИУМ (если он и есть слабый вектор) ---------- */
        if (weak === "connections") {
            const at = placeAfter(cursor, 19 * 60, nm);
            blocks.push({
                time: showTime(at, hr), min: at, duration: 15, kind: "connections", icon: "💬",
                title: "15 минут: одно живое сообщение",
                detail: "Не «напиши другу», а конкретно: ответь на сообщение, которое висит третий день, или предложи созвониться на выходных. Одно сообщение с вопросом, и разговор оживёт.",
                why: "слабый вектор, " + V.weakRu + " (" + Math.round(pillarXpSafe(weak)) + " XP)",
                goal: "сообщение отправлено",
                xp: 10,
                action: "switchView('arena')",
                actionLabel: "К АРЕНЕ"
            });
            cursor = Math.max(cursor, at + 15);
            why.weak = true;
        }

        /* ---------- 14. ЗАДАНИЯ ДНЯ ---------- */
        const q = A.quests;
        if (q.list.length && q.done < q.total) {
            const left = q.list.filter(x => list(st().quests.done).indexOf(String(obj(x).id)) === -1 && today() === (st().quests && st().quests.date));
            const names = left.length ? left.map(x => String(obj(x).text || "")).filter(Boolean) : q.list.map(x => String(obj(x).text || "")).filter(Boolean);
            const at = placeAfter(cursor, 21 * 60 + 30, nm);
            if (at < HOUR_REGIMEN * 60) {
                blocks.push({
                    time: showTime(at, hr), min: at, duration: 10, kind: "quest", icon: "✅",
                    title: "Закрыть задания дня (" + q.done + "/" + q.total + ")",
                    detail: (names.length ? names.slice(0, 3).map((t, i) => (i + 1) + ") " + t).join(" · ") : "Добери оставшиеся задания дня.")
                        + ". Все задания дня дают +1 к серии, сейчас серия " + (num(st().streak, 0) || 0) + " " + plural(num(st().streak, 0) || 0, "день", "дня", "дней") + ".",
                    why: "задания дня выполнены только на " + q.done + " из " + q.total,
                    goal: "задания отмечены",
                    xp: 0,
                    action: "switchView('coach')",
                    actionLabel: "ЗАДАНИЯ"
                });
                cursor = Math.max(cursor, at + 10);
            }
        }

        /* ---------- 15. РЕЖИМ СНА (вечером) ---------- */
        const bedTime = sleepBedTarget(A);
        if (hr >= 18) {
            const at = Math.max(cursor, bedTime);
            blocks.push({
                time: showTime(at, hr), min: at, duration: 15, kind: "body", icon: "🌙",
                title: "Отбой в " + hhmm(bedTime) + ": 15 минут на переход",
                detail: "Экран, в сторону за 30 минут до " + hhmm(bedTime) + ". Затем 4-7-8: вдох 4 с, пауза 7 с, выдох 8 с, 4 цикла, лёжа в постели. "
                    + (sleepLow ? "Сейчас это главный резерв: недосып бьёт по концентрации и самообладанию сильнее любой мотивации." 
                                : sleepIrregular ? "Цель недели, ровное время засыпания: ±" + Math.round(A.sleep.stats.spread) + " мин сейчас, это много." 
                                : "Ровный отбой, то, что потом окупается утренним планом."),
                why: sleepLow ? "сон " + r1(A.sleep.last.hours) + " ч, ночь важнее дел" :
                       sleepIrregular ? "разброс отхода ко сну ±" + Math.round(A.sleep.stats.spread) + " мин" :
                       "вечер: подготовка следующего дня",
                goal: "свет выключен в " + hhmm(bedTime),
                xp: 0,
                action: "switchView('health')",
                actionLabel: "СОН",
                isBedtime: true
            });
            cursor = Math.max(cursor, at + 15);
        } else if (!A.sleep.has) {
            const at = placeAfter(cursor, 20 * 60, nm);
            blocks.push({
                time: showTime(at, hr), min: at, duration: 2, kind: "body", icon: "🌙",
                title: "Записать ночь",
                detail: "Время отбоя и подъёма, 2 минуты. Пока сон не записан, коуч не может отличить «нет сил от недосыпа» от «нет сил вообще», и план получается одинаковым каждый день.",
                why: "данных о сне нет",
                goal: "ночь записана в разделе «Здоровье»",
                xp: 0,
                action: "switchView('health')",
                actionLabel: "ЗАПИСАТЬ СОН"
            });
            cursor = Math.max(cursor, at + 2);
        }

        /* ---------- 14. УПУЩЕННОЕ: раннее утро прошло ---------- */
        blocks.sort((a, b) => a.min - b.min);
        markPassed(blocks, nm);
        blocks.forEach((b, i) => {
            const next = blocks[i + 1];
            b.next = next ? next.time : "";
        });

        /* ---------- 17. ФОКУС, ПРОГНОЗ, ОКНО, ПРАВИЛА ---------- */
        const focusWhy = focusReason(A, { weakPick, sleepLow, bpHigh });
        const win = A.quests.total > A.quests.done ? A.quests.total - A.quests.done : 0;
        const xpNow = blocks.filter(b => !b.passed && !b.missed).reduce((a, b) => a + (b.xp || 0), 0);
        const xpAll = blocks.reduce((a, b) => a + (b.xp || 0), 0);
        const passed = blocks.filter(b => b.passed).length;

        why.focus = focusWhy;
        why.rules = ruleTrace(A, { sleepLow, bpHigh, sleepIrregular, sleepHigh, bodyLow });

        return {
            date: today(),
            generatedAt: hhmm(nm),
            greeting: greeting(A, nm, hr),
            focusOfDay: {
                pillar: weak,
                ru: V.weakRu,
                why: focusWhy,
                xp: Math.round(pillarXpSafe(weak)),
                gap: Math.round(V.weakGap)
            },
            blocks,
            warnings,
            window: blocks.length ? { from: blocks[0].time, to: blocks[blocks.length - 1].time } : { from: "нет", to: "нет" },
            win: win ? ("закроешь задания дня, серия станет " + ((num(st().streak, 0) || 0) + 1) + " " + plural((num(st().streak, 0) || 0) + 1, "день", "дня", "дней") + " подряд")
                     : (A.sleep.has ? "удержи время отбоя, это лучший вклад в завтрашний день" : "запишешь сон и настроение, завтра план станет точнее"),
            tomorrow: tomorrowPreview(A, { sleepLow, weakPick }),
            forecast: { xpNow, xpAll, passed, count: blocks.length },
            facts: buildFacts(A),
            missing: buildMissing(A),
            rules: why.rules,
            explain: why,
            factors: factor
        };
    }

    function factorsFull(f) {
        return !!(f.weak && f.work && f.mood && f.goals && f.habits);
    }

    function focusReason(A, ctx) {
        const V = A.vec;
        if (V.allZero) {
            return "Все векторы пока на нуле, начинаем с «" + V.weakRu + "» по порядку. "
                + "Как только появятся XP, фокус переедет на самый отстающий вектор.";
        }
        let s = "Слабейший вектор, " + V.weakRu + ": " + Math.round(pillarXpSafe(V.weak)) + " XP при среднем " + Math.round(V.avg) + " XP. "
            + (V.weakGap > 0 ? "Отставание " + Math.round(V.weakGap) + " XP. " : "");
        s += "Главный блок дня, по нему.";
        if (ctx.sleepLow) s += " Из-за короткого сна основной блок сокращён и поставлен в спокойное окно.";
        if (ctx.bpHigh) s += " Повышено давление, нагрузка ограничена.";
        return s;
    }

    function greeting(A, nm, hr) {
        const name = (typeof st().username === "string" && st().username.trim()) ? st().username.trim() : "";
        const hello = hr < 5 ? "Доброй ночи" : hr < 12 ? "Доброе утро" : hr < 18 ? "Добрый день" : "Добрый вечер";
        const pre = hello + (name ? ", " + name : "") + ".";
        if (hr < 5 || hr >= 23) return pre + " Время позднее: план на то, что осталось, а отбой важнее любой галочки.";
        const parts = [];
        if (A.sleep.has) parts.push("сон " + r1(A.sleep.last.hours) + " ч");
        if (A.bp.has) parts.push("давление " + A.bp.last.sys + "/" + A.bp.last.dia);
        if (A.mood.has) parts.push("настроение " + A.mood.last + "/10");
        if (!parts.length) {
            return pre + " Данных пока нет, поэтому план собран из общих принципов. Заполни сон, давление и настроение, и он станет персональным.";
        }
        return pre + " По твоим данным: " + parts.join(", ") + "." + (parts.length < 3 ? " Остальное пока не заполнено, план учитывает то, что есть." : "");
    }

    function sleepBedTarget(A) {
        if (!A.sleep.has) return 23 * 60;
        const w = String(A.sleep.last.wake || "");
        const m = /^(\d{1,2}):(\d{2})$/.exec(w);
        let target = 23 * 60;
        if (m) target = (parseInt(m[1], 10) * 60 + parseInt(m[2], 10)) - 8 * 60;
        const avg = A.sleep.avgRecent;
        if (A.sleep.low && avg != null) target = Math.min(target, 22 * 60 + 30);
        if (target < 20 * 60) target += 24 * 60;
        if (target > 25 * 60) target = 23 * 60;
        if (target >= 24 * 60) target = 23 * 60;   // показываем вечером, а не ночью следующего дня
        return Math.round(target / 5) * 5;
    }

    /* Время блока: пропущенное утро превращается в «сделайте сейчас». */
    function showTime(min, hr) {
        if (min < 60 && hr * 60 < min) return "сейчас";
        return hhmm(min);
    }

    /* Утренние блоки, время которых уже прошло, помечаем «упущено». */
    function markPassed(blocks, nm) {
        blocks.forEach(b => {
            b.passed = false;
            b.missed = false;
            b.now = false;
            b.timeLabel = b.time;
            if (b.min >= nm) return;
            // «делайте сейчас» — если опоздание меньше 45 минут, иначе просто «упущено»
            b.passed = true;
            if (nm - b.min <= 45) {
                b.now = !b.isBedtime;
                if (b.now) b.timeLabel = "сейчас";
            }
        });
    }

    /* ---------------- КОНСТРУКТОРЫ КОНКРЕТНЫХ БЛОКОВ ---------------- */

    function buildCourseBlock(pick, opts) {
        if (!pick) return null;
        const cid = safeCourseId(pick.id);
        if (!cid) return null;                   // небезопасный id не попадает в onclick
        const dur = clamp(opts.dur || 20, 5, 60);
        const mods = pick.isDayPlan ? ("день " + pick.moduleNo + " из " + pick.totalModules) : ("модуль " + pick.moduleNo + " из " + pick.totalModules);
        const nextTitle = pick.nextTitle ? " «" + pick.nextTitle + "»" : "";
        let detail;
        if (pick.isDayPlan) {
            const vocab = (function () {
                const c = coursesList().find(x => obj(x).id === pick.id);
                const dayRow = c && list(c.days).find(d => num(obj(d).day) === pick.moduleNo);
                const v = dayRow ? list(obj(dayRow).vocab) : [];
                const words = v.map(p => String(obj(p)[0] || "")).filter(Boolean);
                if (!words.length) return "";
                return " Выпиши слова: " + words.join(", ") + " , а потом вслух повтори каждое 3 раза.";
            })();
            detail = dur + " минут: " + mods + " курса «" + pick.title + "»" + nextTitle
                + ". Прочитай урок, проговори вслух и отметь день." + vocab;
        } else {
            detail = dur + " минут: " + mods + " курса «" + pick.title + "»" + nextTitle + ", прочитай раздел, закрой и объясни своими словами вслух, минуты две. Потом ответь на вопросы теста по этому модулю.";
            if (opts.prep) detail += " " + opts.prep;
        }
        return {
            kind: pick.pillar,
            icon: "📚",
            title: (opts.tag ? opts.tag + ": " : "") + "модуль " + pick.moduleNo + " «" + pick.title + "»",
            detail,
            why: opts.why || "незавершённый курс по нужному вектору",
            goal: "модуль " + pick.moduleNo + " засчитан",
            duration: dur,
            xp: Math.round(dur * XP_PER_MIN),
            action: "openCourse('" + cid + "')",
            actionLabel: "ОТКРЫТЬ КУРС",
            courseId: pick.id,
            excerpt: pick.title
        };
    }

    function buildBodyBlock(A, o) {
        let title, detail, why, goal, dur, xp;
        const spec = [
            A.records.count ? "Твои рекорды: " + A.records.count + " из " + A.records.total + "." : "",
            o.sport ? "Интерес «СПОРТ», тело твой явный приоритет." : "",
            o.bodyHint ? "После сидения особенно важны лёгкие нагрузки." : ""
        ].filter(Boolean).join(" ");

        if (o.sleepLow) {
            if (o.weakIsBody) {
                // Короткий сон + слабое тело: не ставим рядом «отдых» и «ходьбу» —
                // это две версии одного и того же. Один спокойный блок на воздухе.
                title = "ГЛАВНАЯ ЗАДАЧА ДНЯ: восстановление 25 минут на воздухе";
                detail = "Спокойная ходьба 20 минут в комфортном темпе, затем 5 минут лечь и выдохнуть. "
                    + "Никаких ускорений и силовых: после " + r1(A.sleep.last.hours) + " ч сна тело набирает "
                    + "силу через восстановление, а не через перегрузку. " + (spec || "");
                why = "ночь " + r1(A.sleep.last.hours) + " ч, тело восстанавливаем, а не нагружаем";
                goal = "25 минут восстановления";
                dur = 25; xp = 12;
            } else {
                title = "Лёгкое движение: 20 минут на воздухе";
                detail = "Спокойная ходьба 20 минут в комфортном темпе. Никаких ускорений и силовых, после короткого сна это не восстановит, а добьёт. " + (spec || "");
                why = "ночь " + r1(A.sleep.last.hours) + " ч, нагрузка снижена";
                goal = "20 минут ходьбы";
                dur = 20; xp = 10;
            }
        } else if (o.bpHigh) {
            title = "Спокойная ходьба 20 минут, без рывков";
            detail = "Ровный темп, ровное дыхание, без бега и подъёмов по лестнице. " + (spec || "") + " Нагрузку будем наращивать, когда давление вернётся к твоему комфортному.";
            why = "давление " + A.bp.last.sys + "/" + A.bp.last.dia + ", только низкая нагрузка";
            goal = "20 минут ходьбы";
            dur = 20; xp = 10;
        } else if (o.sport) {
            const d = o.sleepSoft ? 12 : 18;
            title = "Тренировка: " + d + " минут по твоему профилю";
            detail = "Разминка 3 мин → 3 подхода отжиманий (или от опоры) / 3 подхода приседаний / планка 3×30 с с отдыхом 45 с. "
                + "Потом запиши лучший результат в рекорды: сегодня есть шанс обновить. " + (spec || "");
            why = "интерес «СПОРТ»" + (o.sleepSoft ? "; сон коротковат, объём урезан" : "");
            goal = "записать хотя бы один рекорд";
            dur = d; xp = 15;
        } else if (o.sleepSoft) {
            title = "Лёгкая тренировка: 15 минут";
            detail = "3 подхода по 10 отжиманий от опоры, 15 приседаний, планка 3×20 с. Умеренно, чтобы потом не пришлось списывать день. " + (spec || "");
            why = "сон " + r1(A.sleep.last.hours) + " ч, объём урезан";
            goal = "15 минут тренировки";
            dur = 15; xp = 12;
        } else {
            title = "Тренировка: 20 минут, 3 подхода";
            detail = "Отжимания 3×10, приседания 3×15, планка 3×30 с, отдых между подходами 60 с. Начни с того, что получается чисто, и записывай лучший подход. " + (spec || "");
            why = "тело, основа всего остального; рекордов пока мало";
            goal = "20 минут тренировки";
            dur = 20; xp = 15;
        }
        return {
            kind: "body", icon: "💪", title, detail, why, goal,
            duration: dur, xp,
            // днём — если ещё есть время; иначе блок встанет сразу после основных дел
            slot: o.sleepLow || o.bpHigh ? 10 * 60 + 30 : 15 * 60,
            action: "switchView('records')",
            actionLabel: "РЕКОРДЫ"
        };
    }

    /* ---------------- ЧТО УЧТЕНО / ЧЕГО НЕ ХВАТАЕТ ---------------- */

    function buildFacts(A) {
        const f = [];
        if (A.sleep.has) {
            const l = A.sleep.last;
            f.push({
                label: "СОН", value: r1(l.hours) + " ч" + (l.quality != null ? " · качество " + l.quality + "/5" : ""),
                note: (A.sleep.coversYesterday ? "прошлая ночь" : "последняя запись " + frDate(l.date)) + (A.sleep.stats ? " · индекс " + A.sleep.stats.index : "")
            });
        }
        if (A.bp.has) {
            const b = A.bp.last;
            f.push({
                label: "ДАВЛЕНИЕ", value: b.sys + "/" + b.dia + (b.pulse != null ? " · " + b.pulse : ""),
                note: (b.ago === 0 ? "сегодня" : b.ago === 1 ? "вчера" : b.ago != null ? b.ago + " дн. назад" : "последний замер")
                    + (A.bp.catLabel ? " · " + A.bp.catLabel : "") + (A.bp.count > 1 ? " · замеров " + A.bp.count : "")
            });
        }
        if (A.health.lung != null) f.push({ label: "ЖЁЛ", value: r1(A.health.lung) + " л", note: "замер из раздела «Здоровье»" });
        if (A.health.bmi != null) f.push({ label: "ИМТ", value: A.health.bmi.toFixed(1), note: A.health.bmiLabel || "расчёт по росту и весу" });
        if (A.mood.has) {
            f.push({
                label: "НАСТРОЕНИЕ", value: A.mood.last3.map(x => x.v).join(" → ") + " /10",
                note: A.mood.falling ? "падает" : A.mood.streakFall ? "снижается второй момент" : A.mood.last3.length < 3 ? "записей " + A.mood.count + ", нужно 3 для тренда" : "стабильно"
            });
        }
        if (A.goals.has) {
            f.push({
                label: "ЦЕЛИ", value: A.goals.open.length + " открыто",
                note: (A.goals.overdue.length ? "просрочено " + A.goals.overdue.length : "просроченных нет") + " · выполнено " + A.goals.doneCount
            });
        }
        if (A.habits.has) {
            f.push({
                label: "ПРИВЫЧКИ", value: A.habits.totalHabits + " " + plural(A.habits.totalHabits, "привычка", "привычки", "привычек"),
                note: A.habits.broken.length
                    ? "вчера превышение: " + A.habits.broken.map(x => x.name).slice(0, 2).join(", ")
                    : (A.habits.loggedToday ? "сегодня отмечено" : "за сегодня не отмечено")
            });
        } else if (A.habits.defsMissing) {
            f.push({ label: "ПРИВЫЧКИ", value: "журнал без названий", note: "есть записи лога, но нет самих привычек, лимиты неизвестны" });
        }
        if (A.interests.has) f.push({ label: "ИНТЕРЕСЫ", value: A.interests.labels.slice(0, 5).join(" · "), note: A.interests.sport ? "спорт учтён в блоке тела" : "влияют на выбор курса" });
        if (A.work.has) f.push({ label: "РАБОТА", value: A.work.work, note: A.work.sit ? "сидячая → добавлена разминка" : A.work.active ? "активная, разминка не нужна" : "тип не определён однозначно" });
        if (A.vec.total > 0) {
            f.push({ label: "ВЕКТОРЫ", value: "слабый, " + A.vec.weakRu, note: Math.round(pillarXpSafe(A.vec.weak)) + " XP · отставание от среднего " + Math.round(A.vec.weakGap) });
        }
        if (A.courses.length) {
            const top = A.courses.filter(c => c.pillar === A.vec.weak)[0] || A.courses[0];
            f.push({ label: "КУРСЫ", value: top.title, note: (top.isDayPlan ? "день " + top.moduleNo : "модуль " + top.moduleNo) + " из " + top.totalModules + " · не завершён" });
        }
        if (A.records.has) f.push({ label: "РЕКОРДЫ", value: A.records.count + " из " + A.records.total, note: "влияют на конкретику блока тела" });
        f.push({ label: "СЕРИЯ", value: (num(st().streak, 0) || 0) + " " + plural(num(st().streak, 0) || 0, "день", "дня", "дней"), note: "задания дня: " + A.quests.done + " из " + A.quests.total });
        if (A.nowMin >= 0) f.push({ label: "ВРЕМЯ", value: hhmm(A.nowMin), note: "блоки стоят только на будущее время" });
        return f;
    }

    function buildMissing(A) {
        const miss = [];
        const push = (key, text) => miss.push({ key, text });
        if (!A.sleep.has) push("sleep", "Сон: ночей не записано, поэтому план не оценит восстановление. Запись ночи занимает 2 минуты в разделе «Здоровье».");
        if (!A.bp.has) push("bp", "Давление: журнал пуст, о нагрузке предупредить нечем. Внеси замер в «Здоровье».");
        if (!A.mood.has) push("mood", "Настроение: ни одной записи, состояние не видно. Отметь по шкале от 1 до 10.");
        if (!A.goals.has) push("goals", "Цели: ни одной, план работает без горизонта. Добавь одну цель на неделю.");
        if (!A.habits.has && !A.habits.defsMissing) push("habits", "Привычки: нет данных, блоки про срывы не строятся.");
        if (!A.interests.has) push("interests", "Интересы: не выбраны, тело и курсы идут по общим правилам. Выбери 2-3 ниже.");
        if (!A.work.has) push("work", "Работа: не указана, разминка не добавлена. Впиши сферу, чтобы план учитывал сидячий режим.");
        if (!A.health.filled.w && !A.health.filled.ht) push("health", "Профиль здоровья: нет роста и веса, поэтому ИМТ в прогрессе тела не считается.");
        if (!A.records.has) push("records", "Рекорды силы: не записано ни одного, блок тела будет общим.");
        if (!A.courses.length) push("courses", "Курсы: все завершены или данных нет, вместо модуля поставили шаг по вектору.");
        return miss;
    }

    /* ---------------- ОБЪЯСНЕНИЕ ПРАВИЛ ---------------- */

    function ruleTrace(A, c) {
        const r = [];
        const V = A.vec;
        r.push({
            on: true,
            rule: "Слабый вектор получает главный блок",
            detail: V.allZero
                ? "Все векторы на нуле, берём первый по порядку (" + V.weakRu + ")."
                : "Меньше всего XP у «" + V.weakRu + "»: " + Math.round(pillarXpSafe(V.weak)) + " против среднего " + Math.round(V.avg) + ". Основной блок оставлен за ним, у него же стоит основная задача дня."
        });
        r.push({
            on: !!A.sleep.has,
            rule: "Сон < " + SLEEP_BAD + " ч → восстановление и снижение нагрузки",
            detail: !A.sleep.has ? "Пропускается: данных о сне нет." : c.sleepLow
                ? "Включено: последняя ночь " + r1(A.sleep.last.hours) + " ч. Добавлен блок восстановления, тренировка переведена в лёгкую ходьбу."
                : "Проверено: последняя ночь " + r1(A.sleep.last.hours) + " ч, ограничение не понадобилось."
        });
        r.push({
            on: !!A.bp.has,
            rule: "Давление ≥ " + BP_SYS_HIGH + "/" + BP_DIA_HIGH + " → повторный замер и низкая нагрузка",
            detail: !A.bp.has ? "Пропускается: нет замеров давления."
                : c.bpHigh ? "Включено: последний замер " + A.bp.last.sys + "/" + A.bp.last.dia + ". Первым блоком идёт повторный замер, нагрузка в безопасной зоне."
                : "Проверено: последний замер " + A.bp.last.sys + "/" + A.bp.last.dia + ", ниже порога."
        });
        r.push({
            on: !!A.mood.has,
            rule: "Настроение падает (последние 3 записи) → мягкий блок психики",
            detail: !A.mood.has ? "Пропускается: нет записей настроения."
                : (A.mood.falling || A.mood.lowToday) ? "Включено: " + A.mood.last3.map(x => x.v).join(" → ") + " из 10. Блок поставлен в тихое окно и сформулирован без давления."
                : "Проверено: " + A.mood.last3.map(x => x.v).join(" → ") + ", выраженного падения нет."
        });
        r.push({
            on: !!A.goals.has,
            rule: "Просроченные цели → разобрать одну",
            detail: !A.goals.has ? "Пропускается: целей нет, вместо этого шаг «поставить одну цель»."
                : A.goals.overdue.length ? "Включено: просрочено " + A.goals.overdue.length + ", беру первую: «" + A.goals.overdue[0].title + "» (срок " + frDate(A.goals.overdue[0].due) + ")."
                : "Проверено: просроченных целей нет."
        });
        r.push({
            on: !!A.habits.has,
            rule: "Привычка превысила лимит → «не пропустить два дня подряд»",
            detail: !A.habits.has ? "Пропускается: нет данных по привычкам."
                : A.habits.broken.length ? "Включено: «" + A.habits.worst.name + "» вчера " + (A.habits.worst.y || 0) + " при лимите " + A.habits.worst.limit + "."
                : "Проверено: превышений вчера нет."
        });
        r.push({
            on: A.work.sit,
            rule: "Сидячая работа → разминка в плане",
            detail: !A.work.has ? "Пропускается: работа не указана (впиши её в «ЧТО ВАЖНО ДЛЯ ТЕБЯ»)."
                : A.work.sit ? "Включено: «" + A.work.work + "», работа сидячая. Разминка в 14:00 и лёгкое движение в блоке тела."
                : A.work.active ? "Пропускается: «" + A.work.work + "», активная работа, отдельная разминка не нужна."
                : "Пропускается: тип работы по «" + A.work.work + "» не определён однозначно, не навязываем."
        });
        r.push({
            on: A.interests.has,
            rule: "Интересы влияют на конкретику блоков",
            detail: !A.interests.has ? "Пропускается: интересы не выбраны."
                : A.interests.sport ? "Включено: «" + A.interests.labels.join(" · ") + "», блок тела получил отдельную программу."
                : "Учтено: «" + A.interests.labels.join(" · ") + "», подбор курсов идёт с приоритетом к ним."
        });
        r.push({
            on: true,
            rule: "Время: только будущие блоки, прошедшие помечаются «упущено»",
            detail: "План строится от текущего времени " + hhmm(A.nowMin) + ". Блоки раньше этого времени помечаются как «упущено», а те, что пропущены меньше чем на 45 минут, помечаются как «сделай сейчас»."
        });
        return r;
    }

    function tomorrowPreview(A, c) {
        if (A.sleep.has && A.sleep.low) return "Ляжешь сегодня вовремя, завтра будет сон 7+ ч и полный блок тела без урезаний.";
        if (A.goals.overdue.length > 1) return "Завтра беру следующую просроченную цель из " + A.goals.overdue.length + ".";
        if (A.habits.broken.length) return "Завтра проверим, удержалась ли серия по «" + A.habits.broken[0].name + "».";
        if (A.vec.weak) return "Завтра основной блок сохранится за «" + A.vec.weakRu + "», пока отставание не закроется.";
        return "Заполни сон и настроение: завтрашний план станет точнее.";
    }

    /* ---------------- РЕЖИМ «ВРУЧНУЮ»: КОУЧ ВЫКЛЮЧЕН ----------------
       Пользователь может полностью отключить коуча и вести план на день сам.
       Ручные задачи живут в state.modules.coach2.manual отдельным списком:
       пересборка коучингового плана их не читает и не перетирает. */
    function c2box() {
        const s = st();
        const mods = (s.modules && typeof s.modules === "object" && !Array.isArray(s.modules)) ? s.modules : (s.modules = {});
        const b = mods.coach2;
        if (b && typeof b === "object" && !Array.isArray(b)) {
            /* Старые сохранения приходят без новых полей: доводим на месте,
               иначе запись в box.med падает на undefined. */
            if (b.off !== true) b.off = false;
            if (!Array.isArray(b.manual)) b.manual = [];
            if (!b.med || typeof b.med !== "object" || Array.isArray(b.med)) b.med = {};
            return b;
        }
        mods.coach2 = { off: false, manual: [], med: {} };
        return mods.coach2;
    }

    function c2save() {
        try {
            const sv = gv("saveState", null);
            if (typeof sv === "function") sv();
        } catch (e) { /* без сохранения не критично */ }
    }

    function coachOff() {
        return c2box().off === true;
    }

    function manualList() {
        const raw = c2box().manual;
        if (!Array.isArray(raw)) return [];
        return raw.filter(t => t && typeof t === "object" && typeof t.title === "string" && t.title.trim())
            .map(t => ({
                id: typeof t.id === "string" ? t.id : "mt" + hash32(String(t.title) + String(t.createdAt || "")),
                title: String(t.title).slice(0, 120),
                done: t.done === true,
                doneAt: typeof t.doneAt === "string" ? t.doneAt : "",
                createdAt: typeof t.createdAt === "string" ? t.createdAt : ""
            }));
    }

    function manualDoneToday() {
        return manualList().filter(t => t.done && dayKeyOf(t.doneAt) === dayKey()).length;
    }

    function hhmmIso(iso) {
        const d = new Date(String(iso || ""));
        if (!isFinite(d.getTime())) return "";
        return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    }

    function dateRuIso(iso) {
        const d = new Date(String(iso || ""));
        if (!isFinite(d.getTime())) return "";
        return pad2(d.getDate()) + "." + pad2(d.getMonth() + 1);
    }

    function manualAdd() {
        const el = document.getElementById("c2-manual-input");
        if (!el) return;
        const t = String(el.value || "").replace(/\s+/g, " ").trim().slice(0, 120);
        if (!t) {
            toast("НАПИШИ ЗАДАЧУ");
            try { el.focus(); } catch (e) { /* ок */ }
            return;
        }
        const box = c2box();
        const arr = manualList();
        if (arr.length >= MANUAL_MAX) { toast("ПРЕДЕЛ " + MANUAL_MAX + " ЗАДАЧ"); return; }
        if (arr.some(x => !x.done && x.title.toLowerCase() === t.toLowerCase())) {
            toast("ТАКАЯ ЗАДАЧА УЖЕ ЕСТЬ");
            return;
        }
        arr.push({
            id: "mt" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
            title: t, done: false, doneAt: "",
            createdAt: new Date().toISOString()
        });
        box.manual = arr;
        click(600);
        c2save();
        renderPanel(false);
        toast("ДОБАВЛЕНО В ПЛАН");
    }

    function manualToggle(id) {
        const box = c2box();
        const arr = manualList();
        const t = arr.find(x => x.id === String(id));
        if (!t) return;
        t.done = !t.done;
        t.doneAt = t.done ? new Date().toISOString() : "";
        box.manual = arr;
        click(t.done ? 680 : 420);
        c2save();
        if (t.done) {
            try { if (typeof burstParticles === "function") burstParticles(); } catch (e) { /* ок */ }
        }
        renderPanel(false);
        toast(t.done ? "СДЕЛАНО · " + manualDoneToday() + " ЗА СЕГОДНЯ" : "ВОЗВРАЩЕНО В ПЛАН");
    }

    function manualDelete(id) {
        const box = c2box();
        const arr = manualList();
        const t = arr.find(x => x.id === String(id));
        if (!t) return;
        box.manual = arr.filter(x => x.id !== t.id);
        click(320);
        c2save();
        renderPanel(false);
        toast("УДАЛЕНО ИЗ ПЛАНА");
    }

    function manualMove(id, delta) {
        const box = c2box();
        const arr = manualList();
        const act = arr.filter(t => !t.done);
        const i = act.findIndex(t => t.id === String(id));
        const j = i + (delta > 0 ? 1 : -1);
        if (i < 0 || j < 0 || j >= act.length) return;
        const a = act[i], b = act[j];
        const ia = arr.indexOf(a), ib = arr.indexOf(b);
        arr[ia] = b;
        arr[ib] = a;
        box.manual = arr;
        click(460);
        c2save();
        renderPanel(false);
    }

    /* ---------------- МЕД-НАПОМИНАНИЯ: TTL И СВЕЖЕСТЬ ----------------
       Старое поведение: если вчера давление было высоким, коуч повторял
       «измерь давление» ещё два дня, даже когда человек уже перемерил.
       Теперь по каждой метрике (давление/сон/вес/вода):
         • повтор не чаще раза в MED_TTL_DAYS дней;
         • свежая запись (замер сегодня) снимает напоминание;
         • незакрытое напоминание не дублируется — оно уже в плане. */
    function waterTodayMl() {
        const mods = obj(st().modules);
        const t = dayKey();
        let ml = 0;
        list(obj(mods.calories).water).forEach(x => {
            const o = obj(x);
            if (String(o.d || "") === t) ml = Math.max(ml, num(o.ml, 0, 20000) || 0);
        });
        if (!ml) {
            const hp = obj(obj(mods.health2).profile);
            if (String(hp.waterDate || "") === t) ml = Math.max(ml, (num(hp.water, 0, 40) || 0) * 250);
        }
        return ml;
    }

    function medShownDays(metric) {
        const box = c2box();
        const shown = dayKeyOf(obj(box.med)[metric]);
        if (!shown) return null;
        const a = dayIndex(shown), b = dayIndex(today());
        if (a == null || b == null) return null;
        return b - a;
    }

    function medMarkShown(metrics) {
        const box = c2box();
        const t = dayKey();
        let changed = false;
        list(metrics).forEach(m => {
            const k = String(m || "");
            if (["bp", "sleep", "weight", "water"].indexOf(k) < 0) return;
            if (obj(box.med)[k] !== t) { box.med[k] = t; changed = true; }
        });
        if (changed) c2save();
    }

    /* Показанные в плане напоминания отмечаем: следующее — не раньше TTL. */
    function markPlanMed(plan) {
        const ids = (plan && Array.isArray(plan.blocks) ? plan.blocks : [])
            .map(b => obj(b).med).filter(Boolean);
        if (ids.length) medMarkShown(ids);
    }

    function medPending(oldPlan, metric) {
        if (!oldPlan || !Array.isArray(oldPlan.blocks)) return false;
        return oldPlan.blocks.some(b => obj(b).med === metric && UI.done[blockId(obj(b))] !== true);
    }

    /* ok: можно показать напоминание сейчас; fresh: запись уже есть сегодня.
       opts.sameDay: разрешить повторный показ в тот же день (нужно разметке,
       которая перерисовывается по нескольку раз: отметка «показано» ставится
       при первом рендере и не должна гасить напоминание до конца дня). */
    function medEligibility(A, oldPlan, opts) {
        const sameDay = !!(opts && opts.sameDay);
        const out = {
            bp: { ok: false, fresh: false, why: "" },
            sleep: { ok: false, fresh: false, why: "" },
            weight: { ok: false, fresh: false, why: "" },
            water: { ok: false, fresh: false, why: "" }
        };
        const box = c2box();
        function allow(metric, fresh) {
            if (fresh) return false;
            if (obj(box.med)[metric] === dayKey()) {
                return sameDay ? true : medPending(oldPlan, metric);
            }
            if (medPending(oldPlan, metric)) return true;
            const d = medShownDays(metric);
            return d == null || d >= MED_TTL_DAYS;
        }

        const bp = obj(A && A.bp);
        const bpFresh = !!(bp.has && bp.last && bp.last.ago === 0);
        out.bp.fresh = bpFresh;
        if (bp.has && (bp.sysHigh || bp.crisis)) {
            out.bp.ok = allow("bp", bpFresh);
            out.bp.why = bpFresh ? "сегодня уже мерил" : "последний замер не сегодня";
        }

        const sl = obj(A && A.sleep);
        if (sl.has && sl.isOld) {
            out.sleep.ok = allow("sleep", false);
            out.sleep.why = "последняя запись сна " + (sl.last && sl.last.ago != null ? sl.last.ago + " дн. назад" : "давно");
        }

        const h = obj(st().health);
        const w = String(h.weight || "").trim();
        if (!w) {
            out.weight.ok = allow("weight", false);
            out.weight.why = "веса в профиле нет";
        }

        const ml = waterTodayMl();
        if (ml > 0) out.water.fresh = true;
        const nm = (A && isFinite(A.nowMin)) ? A.nowMin : nowMin();
        if (!ml && nm >= 11 * 60) {
            out.water.ok = allow("water", false);
            out.water.why = "воды за день нет";
        }
        return out;
    }

    function medSignature() {
        const s = st();
        const bp = obj(list(s.bpLog)[0]);
        const sl = obj(list(s.sleepLog)[0]);
        const h = obj(s.health);
        return [dayKey(), dayKeyOf(bp.date) || "", num(bp.sys, 0, 300) || "",
            num(bp.dia, 0, 300) || "", dayKeyOf(sl.date) || "", waterTodayMl(),
            String(h.weight || "")].join("|");
    }

    /* Дополнительные мед-блоки, которые не входят в основную сборку. */
    function medExtraBlocks(A, blocks) {
        const med = obj(A && A.med);
        const out = [];
        const titles = {};
        list(blocks).forEach(b => { titles[normTitle(obj(b).title)] = true; });
        const nm = (A && isFinite(A.nowMin)) ? A.nowMin : nowMin();
        const hr = Math.floor(nm / 60);
        function add(spec) {
            const t = normTitle(spec.title);
            if (!t || titles[t]) return;
            titles[t] = true;
            const at = Math.min(21 * 60, Math.max(nm + 45, 10 * 60) + out.length * 40);
            out.push(Object.assign({
                time: showTime(at, hr), min: at, duration: 5, kind: "body",
                icon: "◈", xp: 0, why: "мед-напоминание", goal: "запись обновлена"
            }, spec, { time: showTime(at, hr), min: at }));
        }
        if (med.sleep && med.sleep.ok) {
            add({
                med: "sleep", icon: "🌙", duration: 3,
                title: "Записать сон за последнюю ночь",
                detail: "Последняя запись сна старше двух дней. Без неё коуч не видит, откуда упадок сил, и план повторяется.",
                why: med.sleep.why, goal: "сон записан в «Здоровье»",
                action: "switchView('health')", actionLabel: "СОН"
            });
        }
        if (med.weight && med.weight.ok) {
            add({
                med: "weight", icon: "⚖", duration: 3,
                title: "Взвеситься и записать вес",
                detail: "Вес нужен не для оценки, а для тренда: одно измерение в неделю точнее ежедневных колебаний. Запиши в «Здоровье».",
                why: med.weight.why, goal: "вес записан",
                action: "switchView('health')", actionLabel: "ЗДОРОВЬЕ"
            });
        }
        if (med.water && med.water.ok) {
            add({
                med: "water", icon: "💧", duration: 3,
                title: "Допить воды до нормы",
                detail: "За сегодня вода ещё не записана. Стакан каждые 40–60 минут ровнее, чем литр за раз.",
                why: med.water.why, goal: "вода записана",
                action: "switchView('health')", actionLabel: "ВОДА"
            });
        }
        return out;
    }

    /* ---------------- ЗАДАЧИ ИЗ АКТИВНЫХ КУРСОВ ----------------
       Максимум 3 задачи, по одной на курс, без повторов в течение дня.
       Отметка «взято сегодня» — сам план и журнал выполненных: если задача
       уже есть в плане или закрыта сегодня, второй раз её не добавляем. */
    function normTitle(v) {
        return String(v == null ? "" : v).toLowerCase().replace(/\s+/g, " ").trim();
    }

    function courseTaskFor(row) {
        const p = row.pick, raw = row.raw;
        const short = String(p.title || "курс").replace(/\s+/g, " ").trim();
        const kind = ["body", "mind", "inner_state", "career", "connections"].indexOf(p.pillar) >= 0 ? p.pillar : "mind";
        const where = "«" + short + "», " + (p.isDayPlan ? "день " : "модуль ") + p.moduleNo + " из " + p.totalModules;
        if (p.isDayPlan) {
            const days = list(raw && raw.days);
            const dayRow = obj(days.find(d => num(obj(d).day) === num(p.moduleNo)) || days[num(p.moduleNo) - 1]);
            const vocab = list(dayRow.vocab).map(v => list(v)).filter(w => w.length && w[0]);
            if (vocab.length) {
                const words = vocab.slice(0, 10);
                return {
                    key: "words:" + p.id + ":" + p.moduleNo,
                    title: "Повтори " + words.length + " " + plural(words.length, "слово", "слова", "слов") + " · " + short,
                    detail: words.slice(0, 6).map(w => String(w[0]) + (w[1] ? " — " + String(w[1]) : "")).join(" · ")
                        + ". Проговори вслух и придумай по предложению с тремя словами.",
                    kind: kind, courseTask: true, courseId: p.id, duration: 12, xp: 0,
                    why: "курс «" + short + "», день " + p.moduleNo + " из " + p.totalModules,
                    goal: "слова повторены"
                };
            }
            return {
                key: "day:" + p.id + ":" + p.moduleNo,
                title: "День " + p.moduleNo + " · " + short,
                detail: (p.nextTitle ? "Тема: «" + p.nextTitle + "». " : "")
                    + "Пройди день курса и отметь здесь: прогресс курса важнее идеального конспекта.",
                kind: kind, courseTask: true, courseId: p.id, duration: 20, xp: 0,
                why: where, goal: "день курса пройден"
            };
        }
        const lesson = obj(list(raw && raw.lessons)[num(p.moduleNo) - 1]);
        const practice = typeof lesson.practice === "string" ? lesson.practice.replace(/\s+/g, " ").trim() : "";
        if (practice) {
            const pr = practice.length > 52 ? practice.slice(0, 51) + "…" : practice;
            return {
                key: "prac:" + p.id + ":" + p.moduleNo,
                title: "Практика дня: " + pr,
                detail: "Курс " + where + (p.nextTitle ? ", «" + p.nextTitle + "»" : "")
                    + ". Сделай упражнение и отметь здесь.",
                kind: kind, courseTask: true, courseId: p.id, duration: 15, xp: 0,
                why: where, goal: "практика выполнена"
            };
        }
        return {
            key: "mod:" + p.id + ":" + p.moduleNo,
            title: "Модуль " + p.moduleNo + " · " + short,
            detail: (p.nextTitle ? "«" + p.nextTitle + "». " : "")
                + "Пройди модуль курса и запиши одну мысль, которую применишь сегодня.",
            kind: kind, courseTask: true, courseId: p.id, duration: 20, xp: 0,
            why: where, goal: "модуль пройден"
        };
    }

    function courseTaskCandidates() {
        const rawById = {};
        coursesList().forEach(c => {
            const o = obj(c);
            const id = safeCourseId(o.id);
            if (id) rawById[id] = o;
        });
        const rows = [];
        courseSet().forEach(p => {
            const raw = rawById[p.id] || null;
            let started = false;
            if (raw) {
                if (raw.hasDayPlan === true) started = (num(st().englishDay, 1) || 1) > 1;
                else started = courseProgressOf(raw).doneCount > 0;
            }
            rows.push({ pick: p, raw, started, remains: num(p.remains, 1) || 1 });
        });
        /* Сначала начатые курсы, затем те, где ближе финиш. */
        rows.sort((a, b) => (b.started ? 1 : 0) - (a.started ? 1 : 0)
            || a.remains - b.remains || String(a.pick.id).localeCompare(String(b.pick.id)));
        return rows.map(courseTaskFor).filter(Boolean);
    }

    function attachCourseTasks(plan, nmArg) {
        if (!plan || !Array.isArray(plan.blocks)) return;
        let n = plan.blocks.filter(b => b && b.courseTask).length;
        if (n >= 3) return;
        const titles = {};
        plan.blocks.forEach(b => { titles[normTitle(b.title)] = true; });
        const doneIds = todayLog().ids;
        list(todayLog().blocks).forEach(b => {
            const o = obj(b);
            if (doneIds[o.id] === true) titles[normTitle(o.title)] = true;
        });
        const used = {};
        plan.blocks.forEach(b => { if (b && b.courseTask) used[b.courseId] = true; });
        const nm = isFinite(nmArg) ? nmArg : nowMin();
        let at = Math.max(nm + 40, 10 * 60);
        plan.blocks.forEach(b => {
            at = Math.max(at, (num(b.min, 0, 1440) || 0) + (num(b.duration, 5, 90) || 15));
        });
        courseTaskCandidates().forEach(t => {
            if (n >= 3) return;
            if (used[t.courseId]) return;
            const key = normTitle(t.title);
            if (!key || titles[key]) return;
            if (at > 21 * 60) at = 21 * 60;
            plan.blocks.push(Object.assign({}, t, { time: hhmm(at), min: at, next: "" }));
            titles[key] = true;
            used[t.courseId] = true;
            n++;
            at += 30;
        });
    }

    /* ---------------- КЭШ ПЛАНА (весь день стабилен) ---------------- */

    function planCache() {
        const s = st();
        const c = obj(s.coachPlanCache);
        if (c.date !== today() || !c.plan || typeof c.plan !== "object") return null;
        /* планы старого формата не содержали переносов/разнообразия —
           один раз пересобираем, чтобы изменения доехали до пользователя */
        if (c.plan.planVersion !== 4) return null;
        /* новые данные (замер, вода, вес) снимают кэш: намерение «плана на
           весь день» важнее, но напоминание не должно переживать свежую запись */
        if (c.plan.medSig && c.plan.medSig !== medSignature()) return null;
        /* ответы мини-теста и рабочий график меняют состав плана — снимаем кэш */
        if (c.plan.intakeSig !== intakeSig()) return null;
        if (c.plan.schedSig !== schedSig()) return null;
        return c;
    }

    function ensurePlan(force) {
        const s = st();
        const cached = planCache();
        if (!force && cached) return cached.plan;
        /* Даже если кэш снят из-за теста/графика, старый план нужен, чтобы
           перенести отметки «сделано» на пересобранные блоки. */
        let oldPlan = cached ? cached.plan : null;
        if (!oldPlan) {
            const raw = obj(s.coachPlanCache);
            if (raw.date === today() && raw.plan && typeof raw.plan === "object") oldPlan = raw.plan;
        }
        const plan = buildDayPlan({ oldPlan: oldPlan });
        /* Пересборка не должна обнулять отметки: переносим их по смыслу
           блока, а не по позиции в массиве. */
        if (oldPlan) remapDone(oldPlan, plan);
        try {
            s.coachPlanCache = { date: today(), plan };
            recordIssuedPlan(plan, dayKey());
            const sv = gv("saveState", null);
            if (typeof sv === "function") sv();
        } catch (e) { /* кэш не критичен */ }
        return plan;
    }

    /* ---------------- РЕНДЕР ---------------- */

    const KIND_COLOR = {
        body: "#8fd6b4", mind: "#7fb6e2", inner_state: "#8fd6b4",
        career: "#e2be7d", connections: "#b39ddb", quest: "#e8c66a"
    };

    function kindLabel(k) {
        return { body: "ТЕЛО", mind: "РАЗУМ", inner_state: "ПСИХИКА", career: "КАПИТАЛ", connections: "СОЦИУМ", quest: "ЗАДАНИЯ", system: "СИСТЕМА" }[k] || "ПЛАН";
    }

    /* ---------------- СОСТОЯНИЕ «СДЕЛАНО» (только этот день) -------- */

    function dayKey() {
        try {
            const d = new Date();
            return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
        } catch (e) { return "today"; }
    }

    function shiftDayKey(iso, delta) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
        if (!m) return "";
        const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + Number(delta || 0));
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    /* 32-битный FNV-1a: короткий стабильный id блока. Без индекса в массиве —
       именно индекс раньше «съезжал» при пересборке плана и терял отметки. */
    function hash32(str) {
        let h = 2166136261;
        const s = String(str == null ? "" : str);
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
        }
        return ("0000000" + h.toString(36)).slice(-7);
    }

    function blockId(b) {
        const parts = [
            dayKey(),
            String(b.kind || ""),
            String(b.time || b.timeLabel || ""),
            String(b.title || "")
        ];
        return "cb" + hash32(parts.join("|"));
    }

    /* Журнал отметок: state.coachDoneLog[YYYY-MM-DD] = { ids, blocks, total,
       closed, at, xp }. Он переживает перезаход и синхронизируется сервером
       (см. sanitize_state в userstate.py). */
    function coachDoneLog() {
        const s = st();
        const raw = s.coachDoneLog;
        return (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
    }

    function todayLog() {
        const all = coachDoneLog();
        const t = dayKey();
        const row = (all[t] && typeof all[t] === "object" && !Array.isArray(all[t])) ? all[t] : {};
        return { ids: obj(row.ids), blocks: Array.isArray(row.blocks) ? row.blocks : [], total: row.total, closed: row.closed === true, xp: obj(row.xp), at: row.at, times: obj(row.times) };
    }

    function blockSummary(b) {
        return {
            id: blockId(b),
            title: String(b.title || "").slice(0, 90),
            kind: String(b.kind || ""),
            time: String(b.time || ""),
            duration: num(b.duration, 0, 240) || 0,
            xp: num(b.xp, 0, 200) || 0
        };
    }

    /* Отметки других дней читаем для «умного» плана: вчерашние хвосты и
       повторяющиеся изо дня в день задачи. */
    function historyLog(days, baseKey) {
        const all = coachDoneLog();
        const out = [];
        let key = baseKey || dayKey();
        for (let i = 1; i <= (days || 3); i++) {
            key = shiftDayKey(key, -1);
            const row = all[key];
            if (row && typeof row === "object" && !Array.isArray(row)) {
                out.push({ date: key, ids: obj(row.ids), blocks: Array.isArray(row.blocks) ? row.blocks : [] });
            }
        }
        return out;
    }

    /* Журнал выданных задач коуча: state.modules.coach2.issueLog[YYYY-MM-DD]
       = { titles, formats, at }. Нужен, чтобы разнообразие не зависело от
       того, отметил ли пользователь вчерашние пункты: даже если он ничего
       не нажимал, выданное вчера не повторится сегодня. Модуль coach2
       сохраняется на сервере (userstate.sanitize_state пропускает modules). */
    function coachIssueLog() {
        const s = st();
        const mod = s.modules && typeof s.modules === "object" ? s.modules.coach2 : null;
        const raw = mod && typeof mod === "object" ? mod.issueLog : null;
        return (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
    }

    function recordIssuedPlan(plan, key) {
        if (!plan || !Array.isArray(plan.blocks)) return;
        const s = st();
        if (!s.modules || typeof s.modules !== "object") s.modules = {};
        const mod = s.modules.coach2 && typeof s.modules.coach2 === "object" ? s.modules.coach2 : (s.modules.coach2 = {});
        const log = coachIssueLog();
        const titles = [];
        const formats = [];
        plan.blocks.forEach(b => {
            const t = String(b && b.title || "").trim();
            if (t) titles.push(t.slice(0, 90));
            if (b && b.format) formats.push(String(b.format));
        });
        const dk = dayKeyOf(key) || dayKey();
        log[dk] = { titles: titles.slice(0, 40), formats: formats.slice(0, 20), at: new Date().toISOString() };
        Object.keys(log).sort().reverse().slice(21).forEach(k => { delete log[k]; });
        mod.issueLog = log;
    }

    function remapDone(oldPlan, newPlan) {
        if (!oldPlan || !newPlan || !Array.isArray(oldPlan.blocks) || !Array.isArray(newPlan.blocks)) return;
        const oldById = {};
        oldPlan.blocks.forEach(b => { oldById[blockId(b)] = b; });
        const renamed = {};
        const renamedTimes = {};
        Object.keys(UI.done).forEach(k => {
            if (UI.done[k] !== true) return;
            if (newPlan.blocks.some(b => blockId(b) === k)) { renamed[k] = true; if (UI.times[k]) renamedTimes[k] = UI.times[k]; return; }
            const old = oldById[k];
            if (!old) return;
            /* план пересобрали: время/заголовок могли сдвинуться — ищем тот же
               по смыслу блок и переносим отметку на новый id */
            const cand = newPlan.blocks.find(b =>
                String(b.kind || "") === String(old.kind || "") &&
                String(b.title || "") === String(old.title || ""));
            if (cand) {
                const nk = blockId(cand);
                renamed[nk] = true;
                if (UI.times[k]) renamedTimes[nk] = UI.times[k];
            }
        });
        UI.done = renamed;
        UI.times = renamedTimes;
    }

    function loadDone(plan) {
        const row = todayLog();
        UI.done = {};
        UI.times = {};
        Object.keys(row.ids).forEach(k => { if (row.ids[k] === true) UI.done[k] = true; });
        Object.keys(row.times).forEach(k => {
            const t = String(row.times[k] || "");
            if (row.ids[k] === true && /^\d{2}:\d{2}$/.test(t)) UI.times[k] = t;
        });

        /* Старое хранилище: только localStorage, ключи с индексом. Импортируем
           один раз и переводим на стабильные id — иначе отметки терялись. */
        const hadStateLog = Object.prototype.hasOwnProperty.call(coachDoneLog(), dayKey());
        if (!hadStateLog && !Object.keys(UI.done).length) {
            try {
                const raw = gv("localStorage", null);
                const s = raw && typeof raw.getItem === "function" ? raw.getItem(DONE_STORE) : null;
                if (s) {
                    const o = JSON.parse(s);
                    if (o && o.map && (o.day === dayKey() || o.day === today())) {
                        const blocks = plan && Array.isArray(plan.blocks) ? plan.blocks : [];
                        Object.keys(o.map).forEach(k => {
                            if (o.map[k] !== true) return;
                            const m = /^(\d+)\|/.exec(k);
                            const idx = m ? Number(m[1]) : -1;
                            if (idx >= 0 && idx < blocks.length) {
                                UI.done[blockId(blocks[idx])] = true;
                                return;
                            }
                            if (/^cb[a-z0-9]+$/.test(k)) UI.done[k] = true;
                        });
                    }
                }
            } catch (e) { /* нет localStorage — работаем на state */ }
        }
        /* Любые id, которых нет в текущем плане, не удаляем: они могут
           вернуться после пересборки. Но и в прогрессе не учитываем. */
    }

    function saveDone(plan) {
        const s = st();
        const all = coachDoneLog();
        const t = dayKey();
        const prev = all[t] && typeof all[t] === "object" ? all[t] : {};
        const blocks = plan && Array.isArray(plan.blocks) ? plan.blocks : [];
        const ids = {};
        const times = {};
        Object.keys(UI.done).forEach(k => {
            if (UI.done[k] !== true) return;
            ids[k] = true;
            const t = String(UI.times[k] || "");
            if (/^\d{2}:\d{2}$/.test(t)) times[k] = t;
        });
        const total = blocks.length;
        const doneN = blocks.filter(b => ids[blockId(b)] === true).length;
        all[t] = {
            ids: ids,
            blocks: blocks.map(blockSummary),
            total: total,
            closed: total > 0 && doneN === total,
            xp: prev.xp && typeof prev.xp === "object" ? prev.xp : {},
            times: times,
            at: new Date().toISOString()
        };
        /* храним две недели, чтобы не раздувать state */
        Object.keys(all).sort().reverse().slice(14).forEach(k => { delete all[k]; });
        s.coachDoneLog = all;
        /* localStorage зеркало: если сервер ещё не принял state, галочки
           успевают пережить перезаход в том же браузере */
        try {
            const raw = gv("localStorage", null);
            if (raw && typeof raw.setItem === "function") {
                raw.setItem(DONE_STORE, JSON.stringify({ day: t, map: ids, total: total }));
            }
        } catch (e) { /* приватный режим — не страшно */ }
        try {
            const sv = gv("saveState", null);
            if (typeof sv === "function") sv();
        } catch (e2) { /* без сохранения не критично */ }
    }

    function isDone(b) { return UI.done[blockId(b)] === true; }

    /* XP за блок: начисляем один раз на день и снимаем при отмене. Задания
       (kind=quest) не дублируем — за них уже платит раздел «Задания». */
    function awardBlockXp(b, on) {
        const xp = num(b && b.xp, 0, 200) || 0;
        const kind = String(b && b.kind || "");
        if (!xp || ["body", "mind", "inner_state", "career", "connections"].indexOf(kind) < 0) return 0;
        const s = st();
        const row = s.stats && s.stats[kind];
        if (!row) return 0;
        const all = coachDoneLog();
        const t = dayKey();
        if (!all[t] || typeof all[t] !== "object") all[t] = { ids: {}, blocks: [] };
        const xpMap = (all[t].xp && typeof all[t].xp === "object") ? all[t].xp : (all[t].xp = {});
        const id = blockId(b);
        if (on) {
            if (xpMap[id]) return 0;             // уже начисляли этот блок
            xpMap[id] = xp;
            row.xp = Math.max(0, (Number(row.xp) || 0) + xp);
        } else {
            if (!xpMap[id]) return 0;            // снимать нечего
            delete xpMap[id];
            row.xp = Math.max(0, (Number(row.xp) || 0) - xp);
        }
        s.coachDoneLog = all;
        return xp;
    }

    /* Время суток — главная группировка: утро / день / вечер. Ночной отбой
       уходит в «вечер», чтобы список не разрастался лишней группой. */
    function dayPart(b) {
        const m = Number(b.min);
        if (b.isBedtime) return { id: "evening", ru: "ВЕЧЕР", mark: "\u25D1" };
        if (isFinite(m) && m < 12 * 60) return { id: "morning", ru: "УТРО", mark: "\u25D0" };
        if (isFinite(m) && m < 18 * 60) return { id: "day", ru: "ДЕНЬ", mark: "\u25D1" };
        return { id: "evening", ru: "ВЕЧЕР", mark: "\u25D2" };
    }

    /* Моноширинные символы вместо эмодзи-картинок: так экран читается как
       пульт, а не как лента соцсети. */
    const PART_ICON = {
        morning: "\u25D0", day: "\u25D1", evening: "\u25D2",
        mind: "\u25B2", body: "\u25A0", inner_state: "\u25C6",
        career: "\u25A3", connections: "\u25CF"
    };

    function blockIcon(b) {
        const k = String(b.kind || "");
        if (b.isBedtime || /bed|sleep/i.test(k)) return "\u263E";
        if (/mind|study|learn|course/i.test(k)) return "\u25B2";
        if (/body|move|sport|walk/i.test(k)) return "\u25A0";
        if (/inner/i.test(k)) return "\u25C6";
        if (/career|work|quest/i.test(k)) return "\u25A3";
        if (/connection|social/i.test(k)) return "\u25CF";
        return "\u25AA";
    }

    /* Длинный текст — не в лоб, а в две строки с кнопкой «развернуть». */
    function clippedText(text, cls, open, key, limit) {
        const s = String(text == null ? "" : text);
        const max = limit || 120;
        if (s.length <= max) return `<div class="${cls}">${esc(s)}</div>`;
        const shown = open ? s : s.slice(0, max - 1).replace(/\s+\S*$/, "") + "…";
        return `<div class="${cls}">${esc(shown)}</div>` +
            `<button class="t-btn c2-mini" onclick="__coach2_more('${attrJs(key)}')">${open ? "СВЕРНУТЬ" : "РАЗВЕРНУТЬ"}</button>`;
    }

    /* Один пункт плана. Ответов на вопросы — три: что сделать (крупно),
       когда (слева) и отметка «сделано» (чекбокс справа). «Почему так» —
       одна кнопка, раскрывает 1–2 строки объяснения. */
    function blockHtml(b, i) {
        const color = KIND_COLOR[b.kind] || "var(--amber)";
        const key = blockId(b);
        const done = isDone(b);
        const missed = !!b.missed;
        const isNow = !!b.now;
        const status = done
            ? `<span class="c2-st done">СДЕЛАНО</span>`
            : (isNow ? `<span class="c2-st now">СДЕЛАЙ СЕЙЧАС</span>`
                : (missed ? `<span class="c2-st missed">УПУЩЕНО</span>`
                    : `<span class="c2-st dur">${b.duration ? b.duration + " МИН" : ""}</span>`));
        const xp = b.xp ? `<span class="c2-xp">+${b.xp} XP</span>` : "";
        const whyOpen = !!UI.whys[key];
        const moreOpen = !!UI.more[key];
        const act = b.action
            ? `<button class="t-btn c2-act" onclick="${attrJs(b.action)}">${esc(b.actionLabel || "ОТКРЫТЬ")}</button>`
            : "";
        let out = `<div class="c2-block${done ? " done" : ""}${missed ? " missed" : ""}" style="--c2c:${color}; animation-delay:${(i * 60)}ms;">`;
        out += `<button class="c2-check${done ? " on" : ""}" onclick="__coach2_done('${attrJs(key)}')" aria-label="Отметить">${done ? "\u2713" : ""}</button>`;
        out += `<div class="c2-main">`;
        out += `<div class="c2-row1"><span class="c2-time">${esc(b.timeLabel || b.time)}</span>` +
            `<span class="c2-icon">${esc(blockIcon(b))}</span>` +
            `<span class="c2-title">${esc(b.title)}</span></div>`;
        const fmt = b.formatRu ? `<span class="c2-fmt">${esc(b.formatRu)}</span>` : "";
        out += `<div class="c2-meta">${status}${xp}<span class="c2-kind" style="color:${color};">${esc(kindLabel(b.kind))}</span>${fmt}</div>`;
        if (b.detail) out += clippedText(b.detail, "c2-detail", moreOpen, key, 110);
        const whyBtn = b.why
            ? `<button class="t-btn c2-mini" onclick="__coach2_whyone('${attrJs(key)}')">${whyOpen ? "СВЕРНУТЬ" : "ПОЧЕМУ ТАК"}</button>`
            : "";
        if (whyBtn || act) out += `<div class="c2-acts">${whyBtn}${act}</div>`;
        if (whyOpen && b.why) out += `<div class="c2-why"><span class="c2-why-k">ПОЧЕМУ:</span> ${esc(b.why)}</div>`;
        out += `</div></div>`;
        return out;
    }

    /* План дня: полоса прогресса, серия, задачи по времени суток.
       На экране — не больше пяти пунктов, остальные за кнопкой. */
    function planHtml(plan) {
        const blocks = Array.isArray(plan.blocks) ? plan.blocks : [];
        const total = blocks.length;
        const doneBlocks = blocks.filter(b => isDone(b));
        const active = blocks.filter(b => !isDone(b));
        const doneN = doneBlocks.length;
        const pct = total ? Math.round(doneN / total * 100) : 0;
        const streakRaw = st();
        const streakN = num(streakRaw && streakRaw.streak, 0, null);
        const streak = streakN == null ? 0 : Math.floor(streakN);

        let out = `<div class="c2-card c2-progress-card">`;
        out += `<div class="c2-k">ПРОГРЕСС · СЕРИЯ</div>`;
        out += `<div class="c2-big">${doneN} / ${total}</div>`;
        out += `<div class="c2-sub">${total ? "пунктов отмечено" : "на сегодня пунктов нет"} · серия <b>${streak}</b> ${plural(streak, "день", "дня", "дней")} подряд</div>`;
        out += `<div class="c2-progress"><i style="width:${pct}%"></i></div>`;
        out += `</div>`;

        if (!total) {
            return out + `<div class="c2-empty">На сегодня блоков нет. Загляни в задания, там есть что закрыть.</div>`;
        }
        if (doneN === total && total > 0) {
            const f = plan.focusOfDay || {};
            out += `<div class="c2-daydone">
                <div class="c2-daydone-k">ИТОГ ДНЯ · ВСЁ ЗАКРЫТО</div>
                <div class="c2-daydone-v">${doneN} из ${total} пунктов сделано. Фокус дня «${esc(f.ru || "баланс")}» закрыт.</div>
                <div class="c2-daydone-n">Серия: ${streak} ${plural(streak, "день", "дня", "дней")}. Сделанное ушло в историю дня, в плане остались только незакрытые пункты.</div>
            </div>`;
        }

        /* Выполненное больше не висит в «на сегодня»: оно уходит ниже,
           в группу «Сделано сегодня» с временем отметки. */
        const shown = UI.showAll ? active : active.slice(0, 5);
        let lastPart = "";
        for (let i = 0; i < active.length; i++) {
            const b = active[i];
            if (shown.indexOf(b) < 0) continue;
            const part = dayPart(b);
            if (part.id !== lastPart) {
                lastPart = part.id;
                out += `<div class="c2-sec-h">${part.mark} ${part.ru}</div>`;
            }
            out += blockHtml(b, i);
        }
        if (active.length > 5) {
            out += `<button class="t-btn c2-wide" onclick="__coach2_all()">${UI.showAll ? "СВЕРНУТЬ" : "ВСЕ ПУНКТЫ · " + active.length}</button>`;
        }
        if (!active.length) {
            out += `<div class="c2-empty">Активных пунктов нет: всё, что было в плане, уже сделано и лежит в истории ниже.</div>`;
        }

        if (doneBlocks.length) {
            const rows = doneBlocks.slice().sort((a, b) => (num(a.min, 0, 1440) || 0) - (num(b.min, 0, 1440) || 0)).map(b => {
                const k = blockId(b);
                const when = UI.times[k] || (b.time !== "сейчас" ? b.time : "") || "";
                return `<div class="c2-done-row">
                    <button class="c2-done-undo" onclick="__coach2_done('${attrJs(k)}')" aria-label="вернуть в план">↩</button>
                    <span class="c2-done-t">${esc(when || "—")}</span>
                    <span class="c2-done-title">${esc(b.title)}</span>
                    ${b.xp ? `<span class="c2-done-xp">+${b.xp} XP</span>` : ""}
                </div>`;
            }).join("");
            out += `<div class="c2-sec-h c2-sec-h2">СДЕЛАНО СЕГОДНЯ <span class="c2-note">${doneN}</span></div>
                <div class="c2-done-list">${rows}</div>`;
        }
        return out;
    }

    /* ---------------- РУЧНОЙ ПЛАН: РАЗМЕТКА ---------------- */

    function coachToggleHtml(off) {
        return `<button class="c2-switch${off ? " off" : ""}" onclick="__coach2_coach_toggle()" aria-pressed="${off ? "false" : "true"}" title="${off ? "Включить коуча" : "Выключить коуча и вести план вручную"}">
            <span class="c2-switch-dot"></span>${off ? "КОУЧ ВЫКЛ" : "КОУЧ ВКЛ"}</button>`;
    }

    /* В ручном режиме мед-напоминания остаются только подсказкой-строкой:
       свои задачи пользователь ставит сам, коуч их не подмешивает. */
    function medStripHtml() {
        let med;
        try { med = medEligibility(analyze(nowMin()), null, { sameDay: true }); } catch (e) { return ""; }
        const rows = [];
        if (med.bp && med.bp.ok) rows.push({ ic: "♥", metric: "bp", text: "Давление: " + med.bp.why + ". Перемерь в «Здоровье»." });
        if (med.sleep && med.sleep.ok) rows.push({ ic: "☾", metric: "sleep", text: "Сон: " + med.sleep.why + ". Запиши ночь." });
        if (med.weight && med.weight.ok) rows.push({ ic: "⚖", metric: "weight", text: "Вес: " + med.weight.why + "." });
        if (med.water && med.water.ok) rows.push({ ic: "💧", metric: "water", text: "Вода: " + med.water.why + "." });
        if (!rows.length) return "";
        medMarkShown(rows.map(r => r.metric));
        return `<div class="c2-meds">
            <div class="c2-k">НАПОМИНАНИЯ · НЕ ЧАЩЕ РАЗА В ${MED_TTL_DAYS} ДНЯ</div>
            ${rows.map(r => `<div class="c2-med"><span class="c2-med-ic">${r.ic}</span>${esc(r.text)}</div>`).join("")}
            <button class="t-btn c2-med-open" onclick="switchView('health')">ОТКРЫТЬ ЗДОРОВЬЕ</button>
        </div>`;
    }

    function manualHtml() {
        const arr = manualList();
        const active = arr.filter(t => !t.done);
        const doneToday = arr.filter(t => t.done && dayKeyOf(t.doneAt) === dayKey())
            .sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
        const doneOld = arr.filter(t => t.done && dayKeyOf(t.doneAt) !== dayKey())
            .sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
        const coachDone = Object.keys(todayLog().ids).filter(k => todayLog().ids[k] === true).length;
        const todayAll = active.length + doneToday.length;
        const pct = todayAll ? Math.round(doneToday.length / todayAll * 100) : 0;

        const rowActive = active.map((t, i) => `
            <div class="c2-m-task">
                <button class="c2-check" onclick="__c2_manual_done('${attrJs(t.id)}')" aria-label="выполнено"></button>
                <div class="c2-m-main"><div class="c2-m-title">${esc(t.title)}</div></div>
                <div class="c2-m-acts">
                    <button class="c2-m-btn" onclick="__c2_manual_move('${attrJs(t.id)}',-1)" aria-label="выше"${i === 0 ? " disabled" : ""}>▲</button>
                    <button class="c2-m-btn" onclick="__c2_manual_move('${attrJs(t.id)}',1)" aria-label="ниже"${i === active.length - 1 ? " disabled" : ""}>▼</button>
                    <button class="c2-m-del" onclick="__c2_manual_del('${attrJs(t.id)}')" aria-label="удалить">×</button>
                </div>
            </div>`).join("");

        const doneRow = (t, withDate) => `
            <div class="c2-m-task done">
                <button class="c2-check on" onclick="__c2_manual_done('${attrJs(t.id)}')" aria-label="вернуть в план">✓</button>
                <div class="c2-m-main">
                    <div class="c2-m-title">${esc(t.title)}</div>
                    <div class="c2-m-meta">${esc((withDate ? dateRuIso(t.doneAt) + " · " : "") + (hhmmIso(t.doneAt) || "—") + " · СДЕЛАНО")}</div>
                </div>
                <button class="c2-m-del" onclick="__c2_manual_del('${attrJs(t.id)}')" aria-label="удалить">×</button>
            </div>`;

        const doneTodayHtml = doneToday.map(t => doneRow(t, false)).join("");
        const doneOldHtml = doneOld.map(t => doneRow(t, true)).join("");

        return `<div class="c2-manual">
            <div class="c2-manual-head">
                <div class="c2-manual-intro">
                    <div class="c2-k">ПЛАН НА ДЕНЬ // РУЧНОЙ РЕЖИМ</div>
                    <div class="c2-sub">Коуч не добавляет свои пункты. Задачи ниже — только твои: добавь, отметь, переставь или удали.</div>
                </div>
                <div class="c2-manual-big">${active.length}</div>
            </div>
            <div class="c2-progress"><i style="width:${pct}%"></i></div>
            <div class="c2-manual-stat">${doneToday.length} из ${todayAll} сделано сегодня${coachDone ? " · коуч: " + coachDone : ""}</div>

            <div class="c2-form">
                <input id="c2-manual-input" class="t-input c2-input" type="text" maxlength="120" autocomplete="off"
                    placeholder="что сделать сегодня" onkeydown="if(event.key==='Enter'){event.preventDefault();window.__c2_manual_add();}">
                <button class="t-btn t-btn-amber c2-add" onclick="__c2_manual_add()">ДОБАВИТЬ</button>
            </div>

            <div class="c2-sec-h">НА СЕГОДНЯ <span class="c2-note">${active.length}</span></div>
            ${active.length ? rowActive : `<div class="c2-empty">Пока пусто. Добавь первый пункт: одно конкретное действие на сегодня.</div>`}

            ${doneToday.length ? `
                <div class="c2-sec-h c2-sec-h2">СДЕЛАНО СЕГОДНЯ <span class="c2-note">${doneToday.length}</span></div>
                <div class="c2-m-list">${doneTodayHtml}</div>` : ""}

            ${doneOld.length ? `
                <button class="t-btn c2-wide c2-arch-btn" onclick="__c2_manual_arch()">${UI.manualArch ? "СКРЫТЬ ИСТОРИЮ" : "ИСТОРИЯ · " + doneOld.length}</button>
                ${UI.manualArch ? `<div class="c2-m-list">${doneOldHtml}</div>` : ""}` : ""}

            ${medStripHtml()}

            <div class="c2-manual-note">Коуч выключен, но сон, давление, вес и вода продолжают копиться в «Здоровье»: включать его можно в любой момент, история не потеряется.</div>
        </div>`;
    }

    function offScreenHtml() {
        return `<div class="c2-panel c2-panel-manual">
            <div class="c2-head">
                <div class="c2-head-l">
                    <span class="c2-tag">КОУЧ // ВЫКЛЮЧЕН</span>
                    <span class="c2-date">${esc(today())} · ${esc(hhmm(nowMin()))}</span>
                </div>
                <div class="c2-head-r">${coachToggleHtml(true)}</div>
            </div>
            ${manualHtml()}
            <div hidden>
                <div data-c2tab-slot="${C2_SLOTS.plan}" data-c2tab-panel="coach-plan"></div>
                <div data-c2tab-slot="${C2_SLOTS.interests}" data-c2tab-panel="coach-interests"></div>
                <div data-c2tab-slot="${C2_SLOTS.quests}" data-c2tab-panel="quest-list"></div>
            </div>
        </div>`;
    }

    function factsHtml(plan) {
        const rows = plan.facts.map(f => `
            <div class="c2-fact">
                <span class="c2-fact-k">${esc(f.label)}</span>
                <span class="c2-fact-v">${esc(f.value)}</span>
                <span class="c2-fact-n">${esc(f.note)}</span>
            </div>`).join("");
        const miss = plan.missing.map(m => `
            <div class="c2-miss" data-miss="${esc(m.key)}">
                <span class="c2-miss-ic">○</span><span>${esc(m.text)}</span>
            </div>`).join("");
        return `
            <div class="c2-sec-h">ЧТО УЧТЕНО <span class="c2-note">${plan.facts.length} ${plural(plan.facts.length, "факт", "факта", "фактов")}</span></div>
            <div class="c2-facts">${rows}</div>
            ${plan.missing.length ? `
                <div class="c2-sec-h c2-sec-h2">ЧЕГО НЕ ХВАТАЕТ <span class="c2-note">${plan.missing.length} ${plural(plan.missing.length, "пункт", "пункта", "пунктов")}</span></div>
                <div class="c2-miss-list">${miss}</div>` : ""}`;
    }

    function rulesHtml(plan) {
        const rows = plan.rules.map(r => `
            <div class="c2-rule${r.on ? " on" : ""}">
                <span class="c2-rule-mark">${r.on ? "✓" : "·"}</span>
                <div>
                    <div class="c2-rule-t">${esc(r.rule)}</div>
                    <div class="c2-rule-d">${esc(r.detail)}</div>
                </div>
            </div>`).join("");
        return `<div class="c2-sec-h">КАК ПРИНЯТО РЕШЕНИЕ <span class="c2-note">правила без случайности</span></div><div class="c2-rules">${rows}</div>`;
    }

    function feedHtml() {
        if (!UI.feedback) return "";
        const f = UI.feedback;
        const ui = [
            { id: "too_much", label: "СЛИШКОМ МНОГО" },
            { id: "too_little", label: "СЛИШКОМ МАЛО" },
            { id: "off", label: "ПРОШЛО МИМО" }
        ];
        return `<div class="c2-feed">
            <div class="c2-feed-q">БЫЛО ПОЛЕЗНО?</div>
            <div class="c2-feed-row">${ui.map(u => `<button class="t-btn c2-fb${f.picked === u.id ? " on" : ""}" onclick="__coach2_feedback('${u.id}')">${u.label}</button>`).join("")}</div>
            <div class="c2-feed-a">${esc(f.answer)}</div>
        </div>`;
    }

    function warnIcon(kind) {
        const k = String(kind || "");
        if (k === "sleep") return "\u263E";
        if (k === "mood") return "\u25C6";
        if (k === "bp-help") return "\u2139";
        if (k.indexOf("bp") === 0) return "\u2665";
        return "\u25B2";
    }

    /* =================================================================
       СОВЕТЫ: TEXTS + A/B-ЭКСПЕРИМЕНТ
       ================================================================= */

    /* Справочник типов совета. У каждого типа ровно два варианта (A и B):
       вариант A, «цифра и причина», вариант B, «жёсткое одно действие».
       Вариант выбирается по хэшу не нужно — см. advArm(). */
    var ADVICE_BOOK = {
        sleep_low: {
            ru: "мало сна",
            a: {
                by: "A",
                title: "Сон короче 6,5 ч: нагрузка вниз",
                why: "Память закрепляется во сне: после короткой ночи новые уроки усваиваются хуже, а мотивация падает. Поэтому сегодня главное не ещё одно усилие, а нормальный сон.",
                act: "Перенеси последний блок на 20 минут раньше и выключи экран за час до сна."
            },
            b: {
                by: "B",
                title: "Один шаг вместо плана",
                why: "Когда не выспался, длинный список только давит. Один маленький шаг сохраняет серию и возвращает контроль.",
                act: "Выбери самый короткий блок плана (5-10 минут) и сделай только его."
            }
        },
        sleep_irregular: {
            ru: "сбитый режим",
            a: {
                by: "A",
                title: "Время отхода гуляет, стабилизируй",
                why: "Мозгу важна разница «каждую ночь +- час», она заметнее на самочувствие, чем общая длительность.",
                act: "Поставь будильник на «начать собираться спать» и сдвинь его на 15 минут раньше."
            },
            b: {
                by: "B",
                title: "Один общий узел",
                why: "Сложно ложиться раньше, если нет опоры. Одна постоянная отметка в дне заменяет силу воли.",
                act: "Выбери одно время и запиши его в календарь подсказкой на неделю."
            }
        },
        mood_low: {
            ru: "настроение ниже обычного",
            a: {
                by: "A",
                title: "Настроение падает два дня, начни с тела",
                why: "Резкий спад настроения часто вторичен: плохой сон, мало движения, голод или давление. Сначала проверь тело, потом требуй от головы.",
                act: "Сделай 10 минут ходьбы на улице или у окна и запиши настроение ещё раз вечером."
            },
            b: {
                by: "B",
                title: "Отмена проверки",
                why: "Настроение колеблется, это норма. Один день не приговор; вывод делают по трём-четырём дням, а не по одному.",
                act: "Сегодня ничего не меняй в плане, просто продолжи записи в дневнике."
            }
        },
        bp_high: {
            ru: "давление выше нормы",
            a: {
                by: "A",
                title: "Давление повышено, нагрузку снижаем",
                why: "Высокие цифры, не повод тренироваться «до упаду»: силовая и очень интенсивная нагрузка его ещё поднимут.",
                act: "Замени силовые на спокойную ходьбу и перемерь давление через 2 часа."
            },
            b: {
                by: "B",
                title: "Сначала покой, потом план",
                why: "Замер, это снимок в моменте. Важнее серия: высокие цифры повторяются или это разовая история после стресса?",
                act: "Сядь, дыши ровно 5 минут, перемерь и запиши разницу между замерами."
            }
        },
        habits_over: {
            ru: "лимит привычки превышен",
            a: {
                by: "A",
                title: "Лимит превышен, меняем место, а не силу воли",
                why: "Срывы почти всегда привязаны к месту и ритуалу (кухня, перерыв, бессонница). Убрать триггер проще, чем бороться с желанием.",
                act: "Убери предмет привычки из видного места на один день и отметь результат."
            },
            b: {
                by: "B",
                title: "Правило «плюс один день»",
                why: "Цель, не «никогда», а «на день дольше предыдущего». Короткая цель ощущается выполнимой.",
                act: "Сегодня держись до конца дня и завтра утром запиши честный счёт."
            }
        },
        goal_overdue: {
            ru: "просроченная цель",
            a: {
                by: "A",
                title: "Цель висит дольше срока",
                why: "Просроченная цель незаметно тратит внимание: каждый раз, видя её, ты испытываешь вину, но не движешься. Либо срок новый, либо цель вниз.",
                act: "Открой цель и перенеси срок на конкретную дату, или разбей на шаг на 15 минут."
            },
            b: {
                by: "B",
                title: "Один шаг на 15 минут",
                why: "Пока шаг не назван числом и временем, цель остаётся намерением.",
                act: "Назови ближайший шаг, требующий 15 минут, и сразу впиши в план на сегодня."
            }
        },
        vector_weak: {
            ru: "просевший вектор",
            a: {
                by: "A",
                title: "Все силы уходят в одну сферу",
                why: "Один вектор растёт за счёт остальных и тянет общий баланс вниз.",
                act: "Выбери один блок в самом слабом векторе и поставь его первым в дне."
            },
            b: {
                by: "B",
                title: "Пять минут на слабое звено",
                why: "Минимальный шаг легче включается в день, чем полноценный, и через неделю их набирается достаточно.",
                act: "Сделай 5 минут по слабому вектору прямо сейчас, пока помнишь."
            }
        },
        course_next: {
            ru: "следующий модуль курса",
            a: {
                by: "A",
                title: "Курс стоит, верни ритм",
                why: "Пройденные модули забываются: повторение через день дешевле, чем учить заново.",
                act: "Открой следующий модуль курса и пройди первый экран (2-3 минуты)."
            },
            b: {
                by: "B",
                title: "Модуль, в расписание",
                why: "Дело не в желании, а в месте в дне: если времени у модуля нет, его не будет и в жизни.",
                act: "Поставь блок курса на то же время, что и вчерашний, и отметь его галочкой."
            }
        }
    };

    var ADVICE_TYPES = ["sleep_low", "sleep_irregular", "mood_low", "bp_high", "habits_over", "goal_overdue", "vector_weak", "course_next"];

    /* FNV-1a на 32 бита: одинаковый вход всегда даёт одинаковый хэш —
       значит, один и тот же человек стабильно видит свой вариант. */
    function hash32(s) {
        var h = 0x811c9dc5;
        var str = String(s == null ? "" : s);
        for (var i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
        }
        return h >>> 0;
    }

    /* Пользовательский «соль»: username + столпы + число блоков. Без Math.random. */
    function abUserSalt() {
        var s = st();
        var bits = [];
        try {
            if (typeof s.username === "string") bits.push(s.username.slice(0, 40));
            var pl = obj(s.pillarXp);
            Object.keys(pl).sort().forEach(function (k) { bits.push(k + ":" + String(num(pl[k], 0) || 0)); });
            if (s.stats && typeof s.stats === "object") bits.push("streak:" + String(num(s.stats.streak, 0) || 0));
        } catch (e) { /* пустой state — соль по умолчанию */ }
        if (!bits.length) bits.push("default-user");
        return bits.join("|");
    }

    /* Контейнер модуля в state — всегда объект, мусор игнорируем. */
    function abBox() {
        var s = st();
        try {
            if (!s.modules || typeof s.modules !== "object") s.modules = {};
            var m = s.modules;
            if (!m.coach2 || typeof m.coach2 !== "object" || Array.isArray(m.coach2)) m.coach2 = {};
            var box = m.coach2;
            if (!box.abArm || typeof box.abArm !== "object" || Array.isArray(box.abArm)) box.abArm = {};
            if (!box.abStats || typeof box.abStats !== "object" || Array.isArray(box.abStats)) box.abStats = {};
            return box;
        } catch (e) { return null; }
    }

    /* Арм закрепляется в state при первом показе: если пользователь однажды
       увидел вариант B, он остаётся с ним до конца эксперимента. */
    function advArm(type) {
        var t = String(type || "");
        if (ADVICE_TYPES.indexOf(t) === -1) return "a";
        var box = abBox();
        if (!box) return (hash32(abUserSalt() + "|" + t) % 2 === 0) ? "a" : "b";
        var cur = box.abArm[t];
        if (cur === "a" || cur === "b") return cur;
        var arm = (hash32(abUserSalt() + "|" + t + "|1") % 2 === 0) ? "a" : "b";
        box.abArm[t] = arm;
        return arm;
    }

    function advText(type, arm) {
        var t = ADVICE_BOOK[type];
        if (!t) return null;
        return t[arm === "b" ? "b" : "a"] || t.a;
    }

    /* Статистика: show — сколько раз совет показан, done — сколько раз
       после показа человек отметил его сделанным. Ключи строго
       ^[a-z][a-z0-9_]*$, чтобы их можно было хранить и проверять автоматом. */
    function abStat(type, field) {
        var t = String(type || "");
        if (!/^[a-z][a-z0-9_]*$/.test(t)) return null;
        if (!/^[a-z][a-z0-9_]*$/.test(String(field || ""))) return null;
        var box = abBox();
        if (!box) return null;
        var row = box.abStats[t];
        if (!row || typeof row !== "object" || Array.isArray(row)) row = box.abStats[t] = {};
        return row;
    }

    function abInc(type, arm, kind) {
        var row = abStat(type, "x");
        if (!row) return false;
        var a = arm === "b" ? "b" : "a";
        var key = a + "_" + (kind === "done" ? "done" : "show");
        var v = num(row[key], 0, 1e6) || 0;
        row[key] = v + 1;
        try { var f = gv("saveState", null); if (typeof f === "function") f(); } catch (e) { /* без сохранения не критично */ }
        return true;
    }

    function abShow(type, arm) { return abInc(type, arm, "show"); }
    function abDone(type, arm) { return abInc(type, arm, "done"); }

    /* Честная сводка: считаем только типы, где набралось достаточно показов. */
    function abSummary() {
        var box = abBox();
        var out = { rows: [], total: 0, fresh: true, verdict: "" };
        if (!box) return out;
        ADVICE_TYPES.forEach(function (t) {
            var row = box.abStats[t] || {};
            var aS = num(row.a_show, 0, 1e9) || 0, aD = num(row.a_done, 0, 1e9) || 0;
            var bS = num(row.b_show, 0, 1e9) || 0, bD = num(row.b_done, 0, 1e9) || 0;
            if (!aS && !bS) return;
            out.total += aS + bS;
            out.rows.push({
                type: t, ru: (ADVICE_BOOK[t] && ADVICE_BOOK[t].ru) || t,
                a: { show: aS, done: aD }, b: { show: bS, done: bD }
            });
        });
        var ready = out.rows.filter(function (r) { return r.a.show >= 10 && r.b.show >= 10; });
        if (!ready.length) {
            out.fresh = true;
            out.verdict = "пока мало данных: нужно по 10 показов на вариант";
            return out;
        }
        out.fresh = false;
        var aS = 0, aD = 0, bS = 0, bD = 0;
        ready.forEach(function (r) { aS += r.a.show; aD += r.a.done; bS += r.b.show; bD += r.b.done; });
        var ra = aS ? aD / aS : 0, rb = bS ? bD / bS : 0;
        if (Math.abs(ra - rb) < 0.05) out.verdict = "разницы почти нет (" + Math.round(ra * 100) + "% и " + Math.round(rb * 100) + "%)";
        else if (ra > rb) out.verdict = "вариант A чаще приводит к действию (" + Math.round(ra * 100) + "% против " + Math.round(rb * 100) + "%)";
        else out.verdict = "вариант B чаще приводит к действию (" + Math.round(rb * 100) + "% против " + Math.round(ra * 100) + "%)";
        return out;
    }

    /* Какой совет уместен прямо сейчас. Возвращает до трёх — больше
       человек всё равно не выполнит за день, а экран превращается в список. */
    /* Показ засчитываем один раз на построенный план: панель может
       перерисоваться (вкладки, «развернуть», сериалы событий), а метрика
       A/B должна считать реальный показ человеку, а не перерисовку. */
    const SHOWN = typeof WeakSet === "function" ? new WeakSet() : null;
    const SHOWN_IDS = {};

    function advShowOnce(plan, type, arm) {
        if (plan && typeof plan === "object" && SHOWN) {
            if (SHOWN.has(plan)) return false;
            try { SHOWN.add(plan); } catch (e) { /* не объект — уходим к обычному счёту */ }
            return abShow(type, arm);
        }
        var pid = String(plan && plan.generatedAt) + "|" + String(plan && plan.date);
        if (pid && pid !== "||") {
            var key = pid + "|" + type;
            if (SHOWN_IDS[key]) return false;
            SHOWN_IDS[key] = 1;
        }
        return abShow(type, arm);
    }

    function pickAdvices(plan, keepAlways) {
        var A = null;
        try { A = (plan && plan.analysis) ? plan.analysis : analyze(nowMin()); } catch (e) { A = null; }
        var types = [];
        if (A) {
            if (A.sleep && A.sleep.has && A.sleep.low) types.push("sleep_low");
            else if (A.sleep && A.sleep.has && (A.sleep.irregular || A.sleep.soft)) types.push("sleep_irregular");
            if (A.bp && A.bp.has && (A.bp.sysHigh || A.bp.crisis)) types.splice(0, 0, "bp_high");
            if (A.mood && A.mood.has && (A.mood.low || A.mood.falling)) types.push("mood_low");
            if (A.habits && A.habits.has && A.habits.broken.length) types.push("habits_over");
            if (A.goals && A.goals.has && A.goals.overdue.length) types.push("goal_overdue");
            if (A.vec && A.vec.weak && A.vec.allZero !== true && A.vec.allEven !== true && (num(A.vec.weakGap, 0) || 0) >= 1) types.push("vector_weak");
            if (A.courses && A.courses.length) types.push("course_next");
        }
        var seen = {};
        var out = [];
        for (var i = 0; i < types.length && out.length < 3; i++) {
            var t = types[i];
            if (seen[t]) continue;
            seen[t] = true;
            var arm = advArm(t);
            var txt = advText(t, arm);
            if (!txt) continue;
            advShowOnce(plan, t, arm);
            out.push({ type: t, arm: arm, ru: ADVICE_BOOK[t].ru, title: txt.title, why: txt.why, act: txt.act });
        }
        return out;
    }

    /* Разметка блока советов по уже выбранному списку: список готовит
       pickAdvices (с учётом «показан один раз»), поэтому панель может
       отрисовать его сколько нужно раз без двойного счёта в A/B. */
    function renderAdviceHtml(list) {
        var items = list || [];
        if (!items.length) {
            return `<div class="c2-card c2-adv">
                <div class="c2-k">СОВЕТ</div>
                <div class="c2-sub">Пока данных мало: заполни сон, давление и привычки, и здесь появятся советы по твоим цифрам.</div>
            </div>`;
        }
        var rows = items.map(function (it) {
            return `<div class="c2-adv-item">
                <div class="c2-adv-t">${esc(it.title)}<span class="c2-adv-a">${it.arm === "b" ? "B" : "A"}</span></div>
                <div class="c2-adv-w"><b>почему</b> ${esc(it.why)}</div>
                <div class="c2-adv-act"><b>одно действие</b> ${esc(it.act)}</div>
                <button class="t-btn c2-adv-done" onclick="__coach2_adv_done('${esc(attrJs(it.type))}')">СДЕЛАЛ</button>
            </div>`;
        }).join("");
        return `<div class="c2-card c2-adv">
            <div class="c2-k">СОВЕТ · ${items.length} ИЗ 3</div>
            ${rows}
        </div>`;
    }

    function adviceBlockHtml(plan) {
        return renderAdviceHtml(pickAdvices(plan));
    }

    function abBlockHtml() {
        var s = abSummary();
        if (!s.rows.length) return "";
        var rows = s.rows.map(function (r) {
            var pa = r.a.show ? Math.round(r.a.done / r.a.show * 100) : 0;
            var pb = r.b.show ? Math.round(r.b.done / r.b.show * 100) : 0;
            return `<div class="c2-ab-row"><span class="c2-ab-n">${esc(r.ru)}</span>` +
                `<span class="c2-ab-v">A ${r.a.done}/${r.a.show} (${pa}%)</span>` +
                `<span class="c2-ab-v">B ${r.b.done}/${r.b.show} (${pb}%)</span></div>`;
        }).join("");
        return `<div class="c2-card c2-ab">
            <div class="c2-k">ЭКСПЕРИМЕНТ</div>
            <div class="c2-sub">Советы бывают двух формулировок, A и B. Вариант закреплён за тобой и не меняется, чтобы сравнение было честным.</div>
            ${rows}
            <div class="c2-ab-v" style="margin-top:6px;">${esc(s.verdict)}</div>
        </div>`;
    }

    window.__coach2_adv_done = function (type) {
        click(520);
        var t = String(type || "");
        if (ADVICE_TYPES.indexOf(t) === -1) return;
        var arm = advArm(t);
        abDone(t, arm);
        toast("УЧТЕНО: СОВЕТ ОТМЕЧЕН В ЭКСПЕРИМЕНТЕ");
        renderPanel(false);
    };

    /* Ручной режим: статические блоки коуча (план с кнопкой «Собрать заново»,
       интересы, задания) прячем, чтобы остался только план пользователя.
       Возвращаем их обратно, когда коуча включают. */
    function c2OffChrome(host, off) {
        const sec = document.getElementById("view-coach");
        if (!sec || !host) return;
        const kids = sec.children || [];
        for (let i = 0; i < kids.length; i++) {
            const el = kids[i];
            if (!el || el === host) continue;
            if (off) {
                if (el.getAttribute("data-c2-off") === "1") continue;
                el.setAttribute("data-c2-off", "1");
                el.setAttribute("hidden", "");
            } else if (el.getAttribute("data-c2-off") === "1") {
                el.removeAttribute("data-c2-off");
                el.removeAttribute("hidden");
            }
        }
    }

    function renderPanel(forceRebuild) {
        const host = document.getElementById("coach2-panel");
        if (!host) return;
        /* Ручной режим: коуч выключен — панель показывает только план
           пользователя. ensurePlan в этом режиме не зовём: он бы писал
           кэш и XP за блоки, которых на экране нет. */
        if (coachOff()) {
            host.innerHTML = offScreenHtml();
            c2OffChrome(host, true);
            try { c2PlacePanels(host); } catch (ePlace) { /* старый WebView */ }
            try { c2PanelStamp(host); } catch (eStamp) { /* не критично */ }
            return;
        }
        c2OffChrome(host, false);
        let plan;
        try {
            plan = ensurePlan(forceRebuild);
        } catch (e) {
            host.innerHTML = `<div class="c2-err">План не собрался: ${esc(String(e && e.message || e))}</div>`;
            return;
        }
        if (!plan) return;
        const dk = dayKey();
        if (!UI.doneLoaded || UI.doneDay !== dk) {
            UI.doneLoaded = true;
            UI.doneDay = dk;
            loadDone(plan);
        }

        const f = plan.focusOfDay;
        const fcolor = KIND_COLOR[f.pillar] || "var(--amber)";
        const TAB_NOW = c2GetTab();

        /* Вкладку рисуем в разметке по умолчанию, а если панель видна прямо
           сейчас — передумаем по живой вкладке (см. ниже, после innerHTML):
           так вкладка на экране всегда совпадает с той, что мигает в плитке. */
        let paneOn = C2_TAB.PLAN;

        /* Вкладка — производное от состояния и флагов, а не от «что на экране
           сейчас»: так один и тот же state даёт одинаковую разметку, и её
           можно проверить без живого документа. Панель в документе после
           отрисовки только сверяет отметки (c2SyncTabs). */
        paneOn = c2PanelSelect(TAB_NOW);
        /* Мед-напоминания считаются показанными только когда план реально
           виден: раньше отметка ставилась при сборке плана (даже выключенного
           коуча), и это глушило напоминание на TTL. */
        if (paneOn === C2_TAB.PLAN) {
            const secEl = document.getElementById("view-coach");
            if (!secEl || (secEl.classList && secEl.classList.contains("active"))) {
                try { markPlanMed(plan); } catch (eMark) { /* не критично */ }
            }
        }
        /* Вкладка «СОВЕТЫ» — главный экран, и он не должен быть пустым.
           advShowOnce всё равно считает A/B-показы один раз на план. */
        const advList = pickAdvices(plan, true);
        const adviceHtml = renderAdviceHtml(advList);

        const warnHtml = plan.warnings.length ? `
            <div class="c2-warns">
                ${plan.warnings.map(w => `<div class="c2-warn${w.kind.indexOf("bp") === 0 ? " danger" : ""}">
                    <span class="c2-warn-ic">${warnIcon(w.kind)}</span>
                    <span>${esc(w.text)}</span>
                </div>`).join("")}
            </div>` : "";

        /* Советы берём один раз и отдаём уже готовую разметку: повторный
           pickAdvices ничего не показал бы (advShowOnce), но лишний расчёт
           нам не нужен. */

        host.innerHTML = `
            <div class="c2-panel">
                <div class="c2-head">
                    <div class="c2-head-l">
                        <span class="c2-tag">КОУЧ // ПЛАН НА СЕГОДНЯ</span>
                        <span class="c2-date">${esc(plan.date)} · ${esc(plan.generatedAt)}</span>
                    </div>
                    <div class="c2-head-r">
                        ${coachToggleHtml(false)}
                        <span class="c2-forecast">+${plan.forecast.xpNow} XP</span>
                    </div>
                </div>

                ${c2IntakeCardHtml()}
                ${c2WorkNoteHtml(plan)}

                ${c2TabsHtml(paneOn)}

                <div class="c2-body">
                    ${c2PaneHtml(C2_TAB.PLAN, warnHtml + planHtml(plan)
                        + `<div data-c2tab-slot="${C2_SLOTS.plan}" data-c2tab-panel="coach-plan"></div>`
                        + `<div class="c2-focus" style="--c2c:${fcolor};">
                    <div class="c2-focus-k">ФОКУС ДНЯ</div>
                    <div class="c2-focus-v">${esc(f.ru)}</div>
                    ${clippedText(f.why, "c2-focus-w", !!UI.more.focus, "focus", 130)}
                    <div class="c2-focus-m">${f.xp} XP · ${f.gap > 0 ? "отставание от среднего " + Math.round(f.gap) + " XP" : "все векторы равны, любой старт сдвинет баланс"}</div>
                </div>

                <div class="c2-actions">
                    <button class="t-btn t-btn-amber c2-btn" onclick="__coach2_rebuild()">ПЕРЕСТРОИТЬ</button>
                    <button class="t-btn c2-btn" onclick="__coach2_why()">ПОЧЕМУ ТАК</button>
                </div>`)}

                    ${c2PaneHtml(C2_TAB.ADVICES, adviceHtml
                        + `<button class="t-btn c2-wide" onclick="__coach2_why()">${UI.explain ? "СВЕРНУТЬ РАСЧЁТ" : "ПОЧЕМУ ТАК"}</button>`
                        + (UI.explain ? `<div class="c2-explain">${rulesHtml(plan)}</div>` : "")
                        + abBlockHtml()
                        + `<div class="c2-prediction">Считаю по твоим данным, без сети: одинаковые данные, одинаковый план.</div>`)
                    }

                    ${c2PaneHtml(C2_TAB.PRACTICES, `<div class="c2-card c2-prac">
                        <div class="c2-sec-h c2-sec-h2">ЧТО ВАЖНО ДЛЯ ТЕБЯ</div>
                        <div class="c2-note">Сфера работы и интересы влияют на советы: отметь их, вкладка «СОВЕТЫ» подстроится.</div>
                        <div data-c2tab-slot="${C2_SLOTS.interests}" data-c2tab-panel="coach-interests"></div>
                    </div>
                    <div class="c2-card c2-prac">
                        <div class="c2-sec-h c2-sec-h2">ЗАДАНИЯ НА ДЕНЬ</div>
                        <div data-c2tab-slot="${C2_SLOTS.quests}" data-c2tab-panel="quest-list"></div>
                    </div>`)}

                    ${c2PaneHtml(C2_TAB.HISTORY, `<button class="t-btn c2-wide" onclick="__coach2_brief()">${UI.briefOpen ? "СВЕРНУТЬ ДЕТАЛИ" : "ДЕТАЛИ ПЛАНА"}</button>
                        ${UI.briefOpen ? `
                            <div class="c2-brief">
                                <div class="c2-greet">${esc(plan.greeting)}</div>
                                <div class="c2-win">
                                    <span class="c2-win-k">ОКНО ДНЯ</span>
                                    <span class="c2-win-v">${esc(plan.window.from)} → ${esc(plan.window.to)}</span>
                                    <span class="c2-win-k">СЕГОДНЯШНЯЯ ПОБЕДА</span>
                                    <span class="c2-win-v">${esc(plan.win)}</span>
                                </div>
                                ${factsHtml(plan)}
                                <div class="c2-tomorrow"><span class="c2-win-k">ЗАВТРА</span> ${esc(plan.tomorrow)}</div>
                            </div>` : ""}
                        <div class="c2-done-toggle">
                            <button class="t-btn c2-wide" onclick="__coach2_donelog()">${UI.doneOpen ? "СКРЫТЬ" : "КАК ДЕЛА"}</button>
                            ${UI.doneOpen ? `
                                <div class="c2-brief">
                                    <div class="c2-tomorrow"><span class="c2-win-k">ПРОГНОЗ</span> +${plan.forecast.xpNow} XP из +${plan.forecast.xpAll} XP за день</div>
                                    ${feedHtml()}
                                </div>` : ""}
                        </div>`)}
                </div>
            </div>`;

        try { c2PlacePanels(host); } catch (ePlace) { /* старый WebView — панели останутся ниже */ }

        /* Вкладку сверяем с живой только у экрана в документе: html, отданный
           наружу (window.coach2RenderHtml), остаётся на вкладке по умолчанию —
           одинаковые данные дают одинаковую разметку. */
        try { if (c2PanelLive(host)) c2SyncTabs(host); c2PanelStamp(host); } catch (eSync) { /* не критично */ }

        if (typeof window.__coach2_startAnim === "function") {
            try { window.__coach2_startAnim(host); } catch (e) { /* анимация не критична */ }
        }

        try { maybeAutoIntake(); } catch (eIntake) { /* тихо */ }
    }

    /* ---------------- СТИЛИ ---------------- */

    function injectCss() {
        if (!document.head || document.getElementById("coach2-css")) return;
        const css = `
        /* touch-скролл: overflow-x:hidden + overscroll-behavior:contain превращали
           обёртку в невидимый scroll-контейнер, который «съедал» свайп на
           мобильных (страница не листалась). clip не создаёт scroll-контейнер. */
        #view-coach { padding-bottom: 28px; }
        #coach2-panel { margin-bottom: 12px; max-width: 100%; overflow-x: clip; }
        #coach2-panel, #coach2-panel .c2-panel { overscroll-behavior: auto; }
        #coach2-panel, #coach2-panel * { box-sizing: border-box; }
        .c2-panel {
            max-width: 100%; overflow-wrap: anywhere;
            border: 1px solid var(--line-bright);
            background: linear-gradient(180deg, rgba(226,190,125,0.045), rgba(11,11,13,0.2));
            padding: 12px 11px 14px;
            position: relative;
            overflow: visible;
        }
        .c2-panel::before {
            content: ""; position: absolute; left: 0; top: 0; width: 2px; height: 100%;
            background: linear-gradient(180deg, var(--amber-bright), transparent 70%);
            opacity: 0.7;
        }
        .c2-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
        .c2-head-l { display: flex; flex-direction: column; gap: 3px; }
        .c2-tag { font-size: 10px; font-weight: 700; letter-spacing: 0.1em; color: var(--amber-bright); }
        .c2-date { font-size: 9px; color: var(--ash); letter-spacing: 0.05em; }
        .c2-forecast { font-size: 9px; color: var(--ash); border: 1px solid var(--line); padding: 3px 6px; white-space: nowrap; }
        .c2-forecast b { color: var(--amber-bright); font-size: 11px; }
        .c2-greet { font-size: 10px; color: var(--text); line-height: 1.55; margin: 9px 0 10px; }
        .c2-focus {
            border: 1px solid var(--line); border-left: 2px solid var(--c2c, var(--amber));
            background: var(--bg-panel-2); padding: 8px 10px; margin-bottom: 10px;
            animation: c2In 0.4s ease backwards;
        }
        .c2-focus-k { font-size: 8px; letter-spacing: 0.14em; color: var(--ash); }
        .c2-focus-v { font-size: 15px; font-weight: 700; color: var(--amber-bright); letter-spacing: 0.04em; margin: 2px 0 4px; }
        .c2-focus-w { font-size: 10px; color: var(--text); line-height: 1.5; }
        .c2-focus-m { font-size: 9px; color: var(--ash); margin-top: 4px; letter-spacing: 0.04em; }
        .c2-warns { display: flex; flex-direction: column; gap: 5px; margin-bottom: 10px; }
        .c2-warn {
            display: flex; gap: 7px; align-items: flex-start;
            border: 1px solid var(--line); border-left: 2px solid var(--amber);
            background: rgba(226,190,125,0.05); padding: 7px 9px;
            font-size: 10px; color: var(--text); line-height: 1.5;
            animation: c2In 0.35s ease backwards;
        }
        .c2-warn.danger { border-left-color: var(--danger); background: rgba(217,107,67,0.07); }
        .c2-warn-ic { flex: none; opacity: 0.9; }
        .c2-win {
            display: grid; grid-template-columns: auto 1fr; gap: 2px 8px;
            border: 1px dashed var(--line-bright); padding: 7px 9px; margin-bottom: 10px;
            font-size: 9px;
        }
        .c2-win-k { color: var(--ash); letter-spacing: 0.08em; }
        .c2-win-v { color: var(--amber-bright); text-align: right; }
        .c2-win2 { grid-template-columns: auto 1fr; margin-top: 10px; margin-bottom: 6px; }
        .c2-win2 .c2-win-v { text-align: left; font-size: 10px; color: var(--text); }
        .c2-tomorrow { font-size: 9px; color: var(--ash); line-height: 1.5; }
        .c2-tomorrow .c2-win-k { color: var(--amber); margin-right: 5px; }
        .c2-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 12px; }
        .c2-btn { font-size: 9px !important; padding: 9px 4px !important; letter-spacing: 0.05em; }
        /* ---- вкладки коуча: как плитки в «Здоровье» ---- */
        .c2-hub {
            border: 1px solid var(--line); background: var(--bg-panel-2);
            padding: 9px 10px 10px; margin-bottom: 10px;
        }
        .c2-hub-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
        .c2-hub .c2-sec-h2 { margin: 0 0 2px; border-bottom: 0; padding-bottom: 0; }
        .c2-tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 8px; }
        .c2-tab {
            display: flex; flex-direction: column; align-items: flex-start; gap: 5px;
            padding: 9px 9px 10px; border: 1px solid var(--line); border-radius: 10px;
            background: var(--bg-panel); color: var(--ash); cursor: pointer;
            text-align: left; font: inherit; transition: border-color 0.15s, color 0.15s, background 0.15s;
        }
        .c2-tab:hover { border-color: var(--amber-dim, #7d6945); color: var(--text); }
        .c2-tab.on { border-color: var(--amber); color: var(--amber-bright, #f5dfb0); background: rgba(226,190,125,0.08); }
        .c2-tab-ic { display: block; }
        .c2-tab-n { font-size: 8px; letter-spacing: 0.14em; color: var(--ash-dim, #5b564d); }
        .c2-tab-l { font-size: 11px; letter-spacing: 0.1em; line-height: 1.2; text-transform: uppercase; }
        .c2-tab-d { font-size: 8px; line-height: 1.35; color: var(--ash); }
        .c2-tab.on .c2-tab-n { color: var(--amber-dim, #7d6945); }
        .c2-pane { display: none; }
        .c2-pane.on { display: block; }
        .c2-pane-inner > :last-child { margin-bottom: 0; }
        .c2-prac:has([data-c2tab-panel]) { display: none; }
        .c2-prac:has([data-c2tab-panel]) ~ .c2-prac { margin-top: 0; }
        .c2-actions:has([data-c2tab-panel]) { display: none; }
        .c2-prac { border: 1px solid var(--line); background: var(--bg-panel-2); padding: 9px 10px; margin-bottom: 10px; }
        .c2-prac .c2-sec-h2 { margin-top: 0; }
        @media (min-width: 480px) { .c2-tabs { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
        @media (max-width: 360px) { .c2-tab-l { font-size: 10px; } .c2-tab-d { font-size: 7px; } }
        .c2-sec-h {
            font-size: 9px; letter-spacing: 0.12em; color: var(--amber);
            border-bottom: 1px solid var(--line); padding-bottom: 4px; margin: 12px 0 8px;
            display: flex; justify-content: space-between; align-items: baseline; gap: 8px;
        }
        .c2-sec-h2 { margin-top: 14px; color: var(--ash); }
        .c2-note { font-size: 8px; color: var(--ash); letter-spacing: 0.03em; text-align: right; }
        .c2-blocks { display: flex; flex-direction: column; gap: 7px; }
        .c2-block {
            display: grid; grid-template-columns: 22px 1fr; gap: 9px; align-items: start;
            border: 1px solid var(--line); background: var(--bg-panel-2);
            border-left: 2px solid var(--c2c, var(--amber));
            padding: 9px 10px;
            animation: c2BlockIn 0.42s cubic-bezier(0.22, 1, 0.36, 1) backwards;
        }
        .c2-block.passed, .c2-block.done { opacity: 0.6; }
        .c2-block.done .c2-title { text-decoration: line-through; text-decoration-color: var(--line-bright); }
        .c2-block.passed .c2-detail { text-decoration: none; }
        /* чекбокс: единственное действие на строке, крупная зона нажатия */
        .c2-check {
            width: 20px; height: 20px; padding: 0; margin: 0;
            display: flex; align-items: center; justify-content: center;
            font-family: inherit; font-size: 12px; line-height: 1;
            color: #0b0b0d; background: transparent;
            border: 1px solid var(--line-bright); border-radius: 2px;
            cursor: pointer; -webkit-tap-highlight-color: transparent;
            touch-action: manipulation;
        }
        .c2-check.on { background: #5ed685; border-color: #5ed685; color: #0b0b0d; font-weight: 700; }
        .c2-time {
            font-size: 11px; font-weight: 700; color: var(--amber-bright);
            font-variant-numeric: tabular-nums; letter-spacing: -0.02em;
            flex: none;
        }
        .c2-main { min-width: 0; }
        .c2-row1 { display: flex; gap: 6px; align-items: baseline; flex-wrap: wrap; min-width: 0; }
        .c2-icon { font-size: 11px; line-height: 1.2; flex: none; color: var(--ash); }
        .c2-title { font-size: 12.5px; font-weight: 700; color: var(--amber-bright); line-height: 1.35; word-break: break-word; min-width: 0; }
        .c2-meta { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; margin: 4px 0 4px; font-size: 8px; letter-spacing: 0.06em; }
        .c2-st { color: var(--ash); }
        .c2-st.dur { color: var(--amber); }
        .c2-st.now { color: #e8c66a; font-weight: 700; }
        .c2-st.missed { color: var(--danger); }
        .c2-st.done { color: #5ed685; font-weight: 700; }
        .c2-xp { color: #8fd6b4; font-weight: 700; }
        .c2-kind { font-weight: 700; letter-spacing: 0.1em; }
        .c2-next { color: var(--ash); }
        .c2-detail { font-size: 10px; color: var(--text); line-height: 1.55; }
        .c2-mini {
            font-size: 8px !important; padding: 5px 8px !important; margin-top: 5px;
            letter-spacing: 0.08em !important; color: var(--ash) !important;
            min-height: 24px;
        }
        .c2-mini:hover { color: var(--amber) !important; }
        .c2-wide {
            width: 100% !important; margin-top: 8px;
            font-size: 9px !important; padding: 10px 8px !important;
            letter-spacing: 0.1em !important; min-height: 36px;
            border-style: dashed !important;
        }
        /* карточка прогресса: один вопрос — «сколько сделано» */
        .c2-card {
            border: 1px solid var(--line); background: var(--bg-panel-2);
            padding: 10px 11px; margin-bottom: 10px;
            position: relative; animation: c2In 0.35s ease backwards;
        }
        .c2-k { font-size: 9px; letter-spacing: 0.12em; color: var(--ash); }
        .c2-big {
            font-size: 26px; font-weight: 700; color: var(--amber-bright);
            font-variant-numeric: tabular-nums; letter-spacing: -0.02em; line-height: 1.1; margin: 3px 0 2px;
        }
        .c2-sub { font-size: 9px; color: var(--ash); line-height: 1.45; }
        .c2-sub b { color: var(--text); }
        .c2-progress { height: 6px; background: rgba(255,255,255,0.05); margin-top: 8px; overflow: hidden; }
        .c2-daydone {
            border: 1px solid rgba(143,214,180,0.38); background: rgba(143,214,180,0.07);
            padding: 9px 10px; margin: 8px 0 10px; animation: c2In 0.4s ease backwards;
        }
        .c2-daydone-k { font-size: 8px; letter-spacing: 0.14em; color: #8fd6b4; }
        .c2-daydone-v { font-size: 12px; font-weight: 700; color: var(--text); margin: 3px 0; line-height: 1.4; }
        .c2-daydone-n { font-size: 9px; color: var(--ash); line-height: 1.5; }
        .c2-progress i { display: block; height: 100%; width: 0; background: #5ed685; transition: width 0.35s ease; }
        .c2-brief {
            border: 1px dashed var(--line-bright); padding: 10px; margin-top: 8px;
            animation: c2In 0.3s ease backwards;
        }
        .c2-brief .c2-greet { margin-top: 0; }
        .c2-why {
            margin-top: 6px; font-size: 9px; color: var(--ash); line-height: 1.5;
            border-left: 1px solid var(--line-bright); padding-left: 7px;
        }
        .c2-why-k { color: var(--amber); letter-spacing: 0.1em; }
        .c2-acts { margin-top: 7px; }
        .c2-act { font-size: 8px !important; padding: 6px 9px !important; }
        .c2-empty, .c2-err {
            font-size: 10px; color: var(--ash); border: 1px dashed var(--line); padding: 10px;
        }
        .c2-explain {
            border: 1px solid var(--line-bright); background: rgba(0,0,0,0.18);
            padding: 10px; margin-top: 12px; animation: c2In 0.3s ease backwards;
        }
        .c2-rules { display: flex; flex-direction: column; gap: 7px; }
        .c2-rule { display: grid; grid-template-columns: 14px 1fr; gap: 7px; opacity: 0.55; }
        .c2-rule.on { opacity: 1; }
        .c2-rule-mark { color: var(--ash); font-size: 11px; }
        .c2-rule.on .c2-rule-mark { color: #8fd6b4; }
        .c2-rule-t { font-size: 9.5px; color: var(--amber); font-weight: 700; letter-spacing: 0.03em; }
        .c2-rule-d { font-size: 9px; color: var(--text); line-height: 1.5; margin-top: 2px; }
        .c2-facts { display: flex; flex-direction: column; }
        .c2-fact {
            display: grid; grid-template-columns: 78px 1fr; gap: 2px 8px;
            padding: 6px 0; border-bottom: 1px solid var(--line); font-size: 9.5px;
        }
        .c2-fact-k { color: var(--ash); letter-spacing: 0.08em; font-size: 8.5px; }
        .c2-fact-v { color: var(--amber-bright); word-break: break-word; }
        .c2-fact-n { grid-column: 2; color: var(--ash); font-size: 8.5px; line-height: 1.4; }
        .c2-miss-list { display: flex; flex-direction: column; gap: 5px; }
        .c2-miss {
            display: flex; gap: 7px; font-size: 9px; color: var(--ash); line-height: 1.5;
            border-left: 1px solid var(--line); padding: 4px 0 4px 7px;
        }
        .c2-miss-ic { color: var(--danger); flex: none; }
        .c2-feed {
            border: 1px solid var(--line); background: var(--bg-panel-2);
            padding: 9px 10px; margin-top: 12px;
        }
        .c2-feed-q { font-size: 8.5px; color: var(--ash); letter-spacing: 0.1em; margin-bottom: 7px; }
        .c2-feed-row { display: flex; gap: 5px; flex-wrap: wrap; }
        .c2-fb { font-size: 8px !important; padding: 6px 8px !important; }
        .c2-fb.on { color: #0b0b0d !important; background: var(--amber) !important; border-color: var(--amber-bright) !important; }
        .c2-feed-a { font-size: 9.5px; color: var(--text); line-height: 1.5; margin-top: 8px; }
        .c2-prediction { font-size: 8px; color: var(--ash); margin-top: 12px; line-height: 1.5; letter-spacing: 0.03em; }
        /* советы и эксперимент: та же сетка колонки, что у остальных карточек */
        .c2-adv { margin-top: 12px; }
        .c2-adv-item { border-top: 1px solid var(--line); padding: 9px 0 2px; }
        .c2-adv-item:first-of-type { border-top: 0; padding-top: 2px; }
        .c2-adv-t {
            display: flex; align-items: baseline; justify-content: space-between; gap: 8px;
            font-size: 11px; color: var(--text); line-height: 1.4;
        }
        .c2-adv-a {
            flex: none; font-size: 8px; letter-spacing: 0.1em; color: var(--amber);
            border: 1px solid var(--line-bright); padding: 1px 5px;
        }
        .c2-adv-w, .c2-adv-act { font-size: 9px; color: var(--ash); line-height: 1.5; margin-top: 4px; }
        .c2-adv-w b, .c2-adv-act b { color: var(--amber-dim); font-weight: 400; letter-spacing: 0.08em; text-transform: uppercase; font-size: 8px; margin-right: 4px; }
        .c2-adv-act { color: var(--text); }
        .c2-adv-done {
            margin-top: 7px; font-size: 8px !important; padding: 5px 9px !important;
            letter-spacing: 0.1em;
        }
        .c2-ab { margin-top: 12px; }
        .c2-ab-row {
            display: grid; grid-template-columns: 1fr auto auto; gap: 6px;
            font-size: 8.5px; color: var(--ash); padding: 3px 0;
            border-top: 1px solid var(--line); font-variant-numeric: tabular-nums;
        }
        .c2-ab-row:first-of-type { border-top: 0; }
        .c2-ab-n { color: var(--text); overflow-wrap: anywhere; }
        .c2-ab-v { white-space: nowrap; font-variant-numeric: tabular-nums; }
        /* --- выключатель коуча и ручной план --- */
        .c2-head-r { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
        .c2-switch {
            display: inline-flex; align-items: center; gap: 6px; cursor: pointer;
            font-family: inherit; font-size: 8px; font-weight: 700; letter-spacing: 0.1em;
            color: #0b0b0d; background: var(--amber); border: 1px solid var(--amber-bright);
            padding: 5px 7px; line-height: 1; white-space: nowrap;
            transition: background 0.18s ease, color 0.18s ease, border-color 0.18s ease;
        }
        .c2-switch-dot {
            width: 6px; height: 6px; border-radius: 50%; background: #0b0b0d;
            box-shadow: 0 0 0 0 rgba(11,11,13,0.5); transition: background 0.18s ease;
        }
        .c2-switch.off {
            color: var(--ash); background: transparent; border-color: var(--line-bright);
        }
        .c2-switch.off .c2-switch-dot { background: var(--danger); animation: c2Pulse 2.2s ease-in-out infinite; }
        .c2-switch:active { transform: translateY(1px); }
        @keyframes c2Pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
        .c2-panel-manual::before { background: linear-gradient(180deg, var(--danger), transparent 70%); opacity: 0.55; }
        .c2-manual-head {
            display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;
            margin: 10px 0 8px;
        }
        .c2-manual-intro { min-width: 0; }
        .c2-manual-big {
            flex: none; font-size: 26px; font-weight: 700; line-height: 1; color: var(--amber-bright);
            font-variant-numeric: tabular-nums;
        }
        .c2-manual-stat {
            font-size: 8.5px; color: var(--ash); letter-spacing: 0.06em; margin: 5px 0 12px;
        }
        .c2-manual .c2-progress { margin: 8px 0 0; }
        .c2-form { display: flex; gap: 6px; margin: 0 0 12px; }
        .c2-input {
            flex: 1 1 auto; min-width: 0; background: rgba(0,0,0,0.22);
            border: 1px solid var(--line-bright); color: var(--text);
            font-family: inherit; font-size: 11px; padding: 8px 9px;
        }
        .c2-input:focus { outline: none; border-color: var(--amber); }
        .c2-input::placeholder { color: var(--ash); opacity: 0.75; }
        .c2-add { flex: none; font-size: 8px !important; letter-spacing: 0.1em; padding: 8px 10px !important; }
        .c2-m-list { display: flex; flex-direction: column; gap: 4px; margin-top: 7px; }
        .c2-m-task {
            display: flex; align-items: center; gap: 8px;
            border: 1px solid var(--line); background: var(--bg-panel-2);
            padding: 7px 8px; animation: c2In 0.25s ease backwards;
        }
        .c2-m-task.done { opacity: 0.6; }
        .c2-check {
            flex: none; width: 17px; height: 17px; cursor: pointer;
            background: transparent; border: 1px solid var(--line-bright);
            color: #0b0b0d; font-size: 10px; line-height: 1; padding: 0;
            transition: background 0.16s ease, border-color 0.16s ease;
        }
        .c2-check:hover { border-color: var(--amber); }
        .c2-check.on { background: var(--amber); border-color: var(--amber-bright); }
        .c2-m-main { flex: 1 1 auto; min-width: 0; }
        .c2-m-title { font-size: 11px; color: var(--text); line-height: 1.4; overflow-wrap: anywhere; }
        .c2-m-task.done .c2-m-title { text-decoration: line-through; text-decoration-color: var(--line-bright); }
        .c2-m-meta { font-size: 8px; color: var(--ash); letter-spacing: 0.06em; margin-top: 2px; }
        .c2-m-acts { display: flex; align-items: center; gap: 3px; flex: none; }
        .c2-m-btn, .c2-m-del {
            width: 22px; height: 22px; padding: 0; cursor: pointer; font-family: inherit;
            background: transparent; border: 1px solid var(--line); color: var(--ash);
            font-size: 11px; line-height: 1;
        }
        .c2-m-btn:disabled { opacity: 0.3; cursor: default; }
        .c2-m-btn:not(:disabled):hover { border-color: var(--amber); color: var(--amber-bright); }
        .c2-m-del { font-size: 13px; }
        .c2-m-del:hover { border-color: var(--danger); color: var(--danger); }
        .c2-arch-btn { margin-top: 10px; }
        .c2-manual-note {
            font-size: 8.5px; color: var(--ash); line-height: 1.5; margin-top: 12px;
            border-top: 1px dashed var(--line); padding-top: 8px;
        }
        /* --- сделанное сегодня: ушло из активного плана --- */
        .c2-done-list { display: flex; flex-direction: column; gap: 3px; margin-top: 6px; }
        .c2-done-row {
            display: flex; align-items: center; gap: 6px;
            border-left: 2px solid #3d5c48; background: rgba(143,214,180,0.045);
            padding: 5px 7px; font-size: 9px; color: var(--ash);
        }
        .c2-done-undo {
            flex: none; width: 18px; height: 18px; padding: 0; cursor: pointer;
            background: transparent; border: 1px solid var(--line); color: var(--ash);
            font-size: 10px; line-height: 1;
        }
        .c2-done-undo:hover { border-color: var(--amber); color: var(--amber-bright); }
        .c2-done-t { flex: none; font-variant-numeric: tabular-nums; color: #8fd6b4; letter-spacing: 0.05em; }
        .c2-done-title { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; text-decoration: line-through; text-decoration-color: var(--line-bright); }
        .c2-done-xp { flex: none; color: var(--amber); font-size: 8px; }
        /* --- мед-напоминания в ручном режиме --- */
        .c2-meds {
            border: 1px solid var(--line); border-left: 2px solid var(--danger);
            background: rgba(217,107,67,0.05); padding: 8px 9px; margin-top: 12px;
        }
        .c2-meds .c2-k { margin-bottom: 6px; }
        .c2-med {
            display: flex; gap: 7px; font-size: 9px; color: var(--text); line-height: 1.5;
            padding: 3px 0; border-top: 1px solid rgba(255,255,255,0.04);
        }
        .c2-med:first-of-type { border-top: 0; }
        .c2-med-ic { flex: none; opacity: 0.85; }
        .c2-med-open { font-size: 8px !important; padding: 5px 8px !important; margin-top: 7px; letter-spacing: 0.1em; }
        @media (max-width: 430px) {
            .c2-manual-head { gap: 6px; }
            .c2-manual-big { font-size: 22px; }
            .c2-form { flex-wrap: wrap; }
            .c2-add { width: 100%; }
            .c2-switch { font-size: 7.5px; padding: 4px 6px; }
            .c2-m-acts { gap: 2px; }
            .c2-m-btn, .c2-m-del { width: 20px; height: 20px; }
        }
        @keyframes c2In { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
        @keyframes c2BlockIn {
            from { opacity: 0; transform: translateX(-6px); }
            to { opacity: 1; transform: none; }
        }
        .c2-block.c2-noanim { animation: none !important; opacity: 1 !important; transform: none !important; }
        @media (prefers-reduced-motion: reduce) {
            .c2-block { animation: none !important; opacity: 1 !important; transform: none !important; }
            .c2-block, .c2-warn, .c2-focus, .c2-explain { animation-duration: 0.12s !important; }
        }
        @media (max-width: 360px) {
            .c2-actions { grid-template-columns: 1fr; }
            .c2-big { font-size: 22px; }
            .c2-title { font-size: 12px; }
        }
        `;
        const el = document.createElement("style");
        el.id = "coach2-css";
        el.textContent = css;
        document.head.appendChild(el);
    }

    /* ---------------- КНОПКИ И ОБРАТНАЯ СВЯЗЬ ---------------- */

    function toast(msg) {
        const f = gv("showToast", null);
        if (typeof f === "function") { try { f(msg); return; } catch (e) { /* ниже */ } }
    }
    function click(freq) {
        const f = gv("playSoftClick", null);
        if (typeof f === "function") { try { f(freq || 520); } catch (e) { /* звук не важен */ } }
    }

    function composeAnswer(kind, plan) {
        if (kind === "too_much") {
            const keep = plan.blocks.filter(b => !b.passed).slice(0, 1);
            const title = keep.length ? keep[0].title : "один самый короткий блок";
            return "Понял. Оставляю только «" + title + "» на сегодня, остальное, в запас. План, не долг: лучше один стабильный шаг, чем сорванная серия.";
        }
        if (kind === "too_little") {
            const extra = buildExtraBlock(plan);
            if (extra) {
                const fixed = Object.assign({}, plan, { blocks: plan.blocks.concat([extra]) });
                return "Добавил +" + (extra.duration || 10) + " мин: «" + extra.title + "». " + (extra.detail || "");
            }
            return "Запас ниже, признак хороших данных: сон и нагрузка в норме. Можно добить задания дня или записать рекорд.";
        }
        if (kind === "off") {
            return "Ок. Отметь, что было не по плану: если виноват сон, план снизит нагрузку, если сбилось время, переставлю блоки после «ПЕРЕСТРОИТЬ».";
        }
        return "Спасибо, учту.";
    }

    /* Публичный API ручного режима: выключатель коуча и свои задачи.
       Всё пишется в state.modules.coach2 (off/manual) через c2save(). */
    window.__coach2_coach_toggle = function () {
        click(420);
        const box = c2box();
        box.off = !box.off;
        c2save();
        renderPanel(false);
        if (box.off) {
            toast("КОУЧ ВЫКЛЮЧЕН · ПЛАН НА ДЕНЬ ВЕДЁШЬ САМ");
        } else {
            try { ensurePlan(false); } catch (e) { /* соберётся при отрисовке */ }
            toast("КОУЧ ВКЛЮЧЕН · ПЛАН СОБРАН ПО ДАННЫМ");
        }
    };
    window.__c2_manual_add = function () {
        const input = document.getElementById("c2-manual-input");
        const raw = input ? String(input.value || "") : "";
        if (!raw.trim()) { if (input && input.focus) { try { input.focus(); } catch (e) { } } return; }
        click(320);
        if (input) input.value = "";
        const t = manualAdd(raw);
        renderPanel(false);
        if (t) toast("ДОБАВЛЕНО · " + (String(t.title).length > 40 ? String(t.title).slice(0, 40) + "…" : t.title));
    };
    window.__c2_manual_done = function (id) {
        click(420);
        const t = manualToggle(id);
        if (!t) return;
        renderPanel(false);
        if (t.done) toast("СДЕЛАНО · " + (String(t.title).length > 36 ? String(t.title).slice(0, 36) + "…" : t.title) + (t.doneAt ? " · " + hhmmIso(t.doneAt) : ""));
        else toast("ВОЗВРАЩЕНО В ПЛАН");
    };
    window.__c2_manual_del = function (id) {
        click(360);
        const title = manualDelete(id);
        if (!title) return;
        renderPanel(false);
        toast("УДАЛЕНО · " + (String(title).length > 40 ? String(title).slice(0, 40) + "…" : title));
    };
    window.__c2_manual_move = function (id, delta) {
        click(220);
        if (!manualMove(id, delta)) return;
        renderPanel(false);
    };
    window.__c2_manual_arch = function () {
        click(220);
        UI.manualArch = !UI.manualArch;
        renderPanel(false);
    };

    function buildExtraBlock(plan) {
        const A = analyze(nowMin());
        const nb = plan.blocks.filter(b => !b.passed);
        const lastEnd = nb.reduce((m, b) => Math.max(m, b.min + (b.duration || 0)), nowMin());
        const at = lastEnd + 5;
        if (at >= HOUR_REGIMEN * 60) return null;
        if (!A.sleep.has || A.sleep.low) {
            return {
                time: hhmm(at), min: at, timeLabel: hhmm(at), duration: 10, kind: "body", icon: "🚶",
                title: "Ещё 10 минут ходьбы в спокойном темпе",
                detail: "Без ускорений: ровное дыхание, ровный темп. Добор движения, лучший способ, когда час свободен.",
                why: "по обратной связи «мало»",
                goal: "10 минут ходьбы", xp: 8
            };
        }
        return {
            time: hhmm(at), min: at, timeLabel: hhmm(at), duration: 15, kind: A.vec.weak, icon: "📖",
            title: "Дополнительные 15 минут по вектору «" + A.vec.weakRu + "»",
            detail: "Повтори прошлый модуль курса и проговори вслух три вывода, которые стоит запомнить.",
            why: "по обратной связи «мало»",
            goal: "повторение сделано", xp: 15
        };
    }

    /* Публичный API для кнопок (без eval в обработчиках) */
    window.__coach2_rebuild = function () {
        click(600);
        renderPanel(true);
        toast("ПЛАН ПЕРЕСТРОЕН ПО ТЕКУЩИМ ДАННЫМ");
    };
    window.__coach2_why = function () {
        click(480);
        UI.explain = !UI.explain;
        renderPanel(false);
        if (UI.explain) {
            const el = document.querySelector("#coach2-panel .c2-explain");
            if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (e) { /* старый WebView */ } }
        }
    };
    window.__coach2_feedback = function (kind) {
        click(540);
        const plan = ensurePlan(false);
        UI.feedback = { picked: kind, answer: composeAnswer(kind, plan) };
        renderPanel(false);
    };
    /* Отметка пункта плана: пишем в state, показываем прогресс, XP и итог. */
    window.__coach2_done = function (key) {
        click(500);
        const k = String(key || "");
        if (!k) return;
        let plan = null;
        try { plan = ensurePlan(false); } catch (e) { return; }
        const blocks = plan && Array.isArray(plan.blocks) ? plan.blocks : [];
        const b = blocks.find(x => blockId(x) === k) || null;
        const was = UI.done[k] === true;
        if (was) {
            delete UI.done[k];
            delete UI.times[k];
        } else {
            UI.done[k] = true;
            UI.times[k] = hhmm(nowMin());
        }
        const gained = b ? awardBlockXp(b, !was) : 0;
        saveDone(plan);
        const doneN = blocks.filter(x => isDone(x)).length;
        const total = blocks.length;
        renderPanel(false);

        if (gained > 0) {
            const fx = gv("floatXp", null);
            if (typeof fx === "function") {
                try { fx(gained, (window.innerWidth || 0) / 2, (window.innerHeight || 0) / 2); } catch (e) { }
            }
        }
        const left = Math.max(0, total - doneN);
        if (!was) {
            if (total && doneN === total) {
                toast("ИТОГ ДНЯ: ВСЕ " + total + " ПУНКТОВ ЗАКРЫТЫ" + (gained ? " · +" + gained + " XP" : ""));
            } else {
                toast("ГОТОВО · " + doneN + " ИЗ " + total + (gained ? " · +" + gained + " XP" : "") +
                    (left ? " · ОСТАЛОСЬ " + left : ""));
            }
        } else {
            toast("ОТМЕНЕНО · " + doneN + " ИЗ " + total);
        }
    };
    window.__coach2_whyone = function (key) {
        click(380);
        const k = String(key || "");
        if (!k) return;
        UI.whys[k] = !UI.whys[k];
        renderPanel(false);
    };
    window.__coach2_more = function (key) {
        click(380);
        const k = String(key || "");
        if (!k) return;
        UI.more[k] = !UI.more[k];
        renderPanel(false);
    };
    window.__coach2_all = function () {
        click(420);
        UI.showAll = !UI.showAll;
        renderPanel(false);
    };
    window.__coach2_brief = function () {
        click(420);
        UI.briefOpen = !UI.briefOpen;
        renderPanel(false);
    };
    window.__coach2_donelog = function () {
        click(420);
        UI.doneOpen = !UI.doneOpen;
        renderPanel(false);
    };

    /* Подсветка круга внимания: анимация последовательного появления уже в CSS,
       этот хук оставлен для совместимости (например, тесты). */
    window.__coach2_startAnim = function (host) {
        if (!host || !host.querySelectorAll) return;
        const rows = host.querySelectorAll(".c2-block");
        for (let i = 0; i < rows.length; i++) {
            rows[i].style.animationDelay = (i * 60) + "ms";
        }
    };

    /* ---------------- МОНТАЖ ПАНЕЛИ ---------------- */

    function ensurePanel() {
        if (typeof document === "undefined" || !document.getElementById) return null;
        let host = document.getElementById("coach2-panel");
        if (host && host.parentNode) return host;
        const section = document.getElementById("view-coach");
        if (!section) return null;
        host = document.createElement("div");
        host.id = "coach2-panel";
        host.className = "t-panel";
        try {
            section.insertBefore(host, section.firstChild || null);
        } catch (e) {
            try { section.appendChild(host); } catch (e2) { return null; }
        }
        return host;
    }

    function installHook() {
        const g = window;
        // Оригинал запоминаем один раз: повторная инициализация не должна
        // вызывать старый рендер дважды и не должна уходить в рекурсию.
        if (typeof g.renderCoach !== "function") return;
        if (WRAPPER && g.renderCoach === WRAPPER) return;      // уже наш хук
        if (!(typeof g.__coach2_prevRender === "function")) {
            g.__coach2_prevRender = g.renderCoach;
        } else {
            // кто-то переопределил renderCoach уже после нас — запоминаем этот
            // вариант как актуальный оригинал, чтобы не потерять чужой рендер
            g.__coach2_prevRender = g.renderCoach;
        }
        const orig = g.__coach2_prevRender;
        WRAPPER = function () {
            // свой план сверху — со своей защитой от ошибок,
            // затем оригинальный «краткий» коуч ниже (он никуда не делся)
            try {
                c2BindPanel();
                ensurePanel();
                renderPanel(false);
            } catch (e) {
                if (typeof console !== "undefined" && console.warn) console.warn("[coach2] рендер плана:", e);
            }
            try {
                return orig.apply(this, arguments);
            } catch (e) {
                if (typeof console !== "undefined" && console.warn) console.warn("[coach2] исходный рендер коуча:", e);
                return undefined;
            }
        };
        g.renderCoach = WRAPPER;
    }

    function init() {
        if (typeof document === "undefined" || !document.head) return;
        injectCss();
        ensurePanel();
        c2BindPanel();
        installHook();
        // Дополнительный обработчик на клик для старых WebView: только если
        // switchView вообще отсутствует (иначе обёртка вешает это сама).
        if (!CLICK_HOOK && typeof document.addEventListener === "function") {
            CLICK_HOOK = "on";
            document.addEventListener("click", function (ev) {
                const t = ev && ev.target;
                if (!t || !t.closest) return;
                if (t.closest('[data-view="coach"]')) {
                    try { ensurePanel(); renderPanel(false); } catch (e) { /* не мешаем переходу вкладки */ }
                }
            }, { passive: true });
        }
        // Первый рендер, если вкладка коуча уже отрисована
        try { renderPanel(false); } catch (e) { /* не падаем при инициализации */ }
        // Пробуем подхватить рендер, если наш хук поставился раньше renderCoach
        let tries = 0;
        const timer = setInterval(function () {
            tries++;
            installHook();
            const host = ensurePanel();
            if (host && !host.firstChild) { try { renderPanel(false); } catch (e) { /* ждём следующий тик */ } }
            if (host && host.firstChild && typeof window.__coach2_prevRender === "function") clearInterval(timer);
            if (tries > 40) clearInterval(timer);   // ~20 секунд
        }, 500);
    }

    /* Клик по плитке вкладки: делегирование на панели, чтобы перерисовка
       (innerHTML) не теряла обработчик. Родителей обходим сами — в тестовом
       DOM и старых WebView closest может отсутствовать. */
    function c2FindAct(node) {
        let el = node;
        let steps = 0;
        while (el && steps < 8) {
            if (el.getAttribute) {
                const act = el.getAttribute("data-act");
                if (act) return { act: act, el: el };
            }
            el = el.parentNode;
            steps++;
        }
        return null;
    }

    function c2OnPanelClick(ev) {
        const found = c2FindAct(ev && ev.target);
        if (!found) return;
        if (found.act !== "c2tab") return;
        const tab = c2TabNormalize(found.el.getAttribute("data-tab"));
        if (!tab) return;
        c2SetTab(tab);
        click(520);
        try { renderPanel(false); } catch (e) { /* повторная отрисовка не удалась — вкладка уже в state */ }
    }

    /* Переход на вкладку — общий путь для клика и для API. */
    function c2GoTab(name) {
        const tab = c2SetTab(name);
        try { renderPanel(false); } catch (e) { /* вкладка уже в state */ }
        return tab;
    }

    function c2BindPanel() {
        if (PANEL_LISTENERS) return;
        const host = ensurePanel();
        if (!host || typeof host.addEventListener !== "function") return;
        host.addEventListener("click", c2OnPanelClick, false);
        PANEL_LISTENERS = true;
    }

    /* ---------------- ЭКСПОРТ ДЛЯ ПРОВЕРКИ ---------------- */

    window.coach2BuildPlan = function (nowMinOverride) {
        return buildDayPlan({ nowMin: nowMinOverride });
    };
    window.coach2Render = function (force) {
        injectCss();
        ensurePanel();
        c2BindPanel();
        renderPanel(!!force);
    };
    window.coach2RenderHtml = function (nowMinOverride) {
        // для проверок на пустом state без DOM-панели
        const plan = buildDayPlan({ nowMin: nowMinOverride });
        return { plan, html: plan.blocks.map(blockHtml).join("") + factsHtml(plan) + rulesHtml(plan) };
    };

    /* Публичный API модуля советов: нужен и приложению (перерисовать
       экран коуча), и проверкам (советы, статистика эксперимента). */
    function normalizeState(v) {
        // Советы живут производными от state, но контейнер эксперимента
        // держим в форме — чужой мусор в modules.coach2 не должен ломать рендер.
        try { abBox(); } catch (e) { /* пустой state — не повод падать */ }
        return v;
    }

    window.Coach2Module = {
        version: 2,
        render: function () { try { injectCss(); } catch (e) {} try { ensurePanel(); } catch (e) {} renderPanel(false); },
        onEnter: function () { window.Coach2Module.render(); },
        buildPlan: function (nowMinOverride) { return buildDayPlan({ nowMin: nowMinOverride }); },
        /* Для проверок разнообразия: план на конкретную дату (ГГГГ-ММ-ДД или ДД.ММ.ГГГГ). */
        buildPlanForDate: function (dateKey, nowMinOverride) { return buildDayPlan({ nowMin: nowMinOverride, date: dateKey }); },
        varietyFormats: function () { return Object.keys(VARIETY_FORMAT_RU); },
        varietyPool: function () { return ROTATION_POOL.map(function (x) { return { kind: x.kind, format: x.format, title: x.title }; }); },
        renderHtml: function (nowMinOverride) { return window.coach2RenderHtml(nowMinOverride); },
        normalizeState: normalizeState,
        /* Ручной режим и мед-напоминания: доступно и приложению, и проверкам. */
        coachOff: function () { return coachOff(); },
        setCoachOff: function (v) {
            const box = c2box();
            box.off = v === true;
            c2save();
            try { renderPanel(false); } catch (e) { /* DOM не обязателен */ }
            return box.off;
        },
        manualList: function () { return manualList().slice(); },
        manualAdd: function (title) {
            const t = manualAdd(title);
            try { renderPanel(false); } catch (e) { /* DOM не обязателен */ }
            return t;
        },
        manualToggle: function (id) {
            const t = manualToggle(id);
            try { renderPanel(false); } catch (e) { /* DOM не обязателен */ }
            return t;
        },
        manualRemove: function (id) {
            const r = manualDelete(id);
            try { renderPanel(false); } catch (e) { /* DOM не обязателен */ }
            return r;
        },
        manualMove: function (id, delta) { return manualMove(id, delta); },
        manualHtml: function () { return manualHtml(); },
        medEligibility: function (nowMinOverride, oldPlan) {
            return medEligibility(analyze(nowMinOverride == null ? nowMin() : nowMinOverride), oldPlan || null);
        },
        courseTasks: function (nowMinOverride) { return courseTaskCandidates(nowMinOverride == null ? nowMin() : nowMinOverride); },
        advices: function (plan) {
            var p = plan;
            if (!p) { try { p = ensurePlan(false); } catch (e) { p = null; } }
            return pickAdvices(p);
        },
        advTypes: function () { return ADVICE_TYPES.slice(); },
        advBook: function () { return ADVICE_BOOK; },
        abArm: function (t) { return advArm(t); },
        abSummary: function () { return abSummary(); },
        advShow: function (t, a) { return abShow(t, a); },
        advDone: function (t, a) { return abDone(t, a); },
        advHtml: function (plan) { return adviceBlockHtml(plan || ensurePlan(false)); },
        advShowOnce: function (plan, t, a) { return advShowOnce(plan, t, a); },
        panelSlots: function () {
            const out = {};
            const pairs = [["coach-plan", C2_SLOTS.plan], ["coach-interests", C2_SLOTS.interests], ["quest-list", C2_SLOTS.quests]];
            pairs.forEach(function (p) { out[p[0]] = p[1]; });
            return out;
        },
        abHtml: function () { return abBlockHtml(); },
        hash: function (s) { return hash32(s); },
        /* Вкладки (как в «Здоровье»): для проверок и для смены вкладки извне */
        tabs: function () { return C2_TABS.slice(); },
        TAB: C2_TAB,
        getTab: c2GetTab,
        setTab: c2SetTab,
        goTab: c2GoTab,
        tabsHtml: function () { return c2TabsHtml(c2GetTab()); },
        tabOfHtml: c2TabOf,
        icon: c2Icon,
        _ui: UI
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }

    window.__MODULES["coach2"] = true;
})();
