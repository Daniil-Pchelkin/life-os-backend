/* ============================================================================
   МОДУЛЬ «ОТЧЁТЫ» — день / месяц / год по реальным данным
   ============================================================================
   Подключается загрузчиком APP_MODULES из index.html. К этому моменту в
   глобальном скоупе уже есть state, saveState(), showToast(), escHtml().
   Значения let/const/function из index.html — НЕ свойства window, поэтому
   берём их через typeof.

   СЧИТАЕМ ТОЛЬКО ПО РЕАЛЬНЫМ ДАННЫМ STATE:
     * настроение           state.moodLog            [{date, score 1..10}]
     * сон                  state.sleepLog / state.modules.assistant.days
                            [{date, hours}]  (assistant.days — {условная дата: часы})
     * привычки             state.habits + state.habitLog [{date, habitId, count}]
     * деньги               state.modules.finance.ops [{kind, amount, cat, date}]
     * калории и вода       state.modules.calories.log [{d, kc}] / .water [{d, ml}]
     * симптомы             state.modules.health2.symptoms [{date, items:[{sid,level}]}]
     * курсы и опыт         state.completedCourses, state.courseProgress,
                            state.stats.{mind,body,inner_state,career,connections}.xp
   Если данных нет — честное пустое состояние с подсказкой. Ни одного
   выдуманного числа: пустой график не рисуется, вместо него подпись.

   UI (инфографика «за всё время»):
     * никаких переключателей периода: охват всегда один — от первой
       записи до сегодняшнего дня;
     * SVG-инфографика без библиотек: KPI-плитки с иконками, кольцевые
       диаграммы, столбики по месяцам, спарклайны, тепловая карта
       активности, полосы прогресса привычек/целей/сфер/книг;
     * главное — короткими строками с маркерами;
     * кнопка «СКАЧАТЬ PDF» — POST /export/pdf, Blob, честные ошибки.

   ПРАВИЛА:
     * render() не бросает ни на каком state (null, {}, "мусор", модули-строки);
     * пользовательские строки в innerHTML — только через esc();
     * никаких внешних ресурсов и динамического кода: всё выполняется как есть;
     * интерактив — через addEventListener (делегирование на панели);
     * анимации отключаются при prefers-reduced-motion.
   ========================================================================== */
(function () {
    "use strict";

    if (typeof window === "undefined" || typeof document === "undefined") return;

    var PANEL_ID = "reports-panel";
    var VIEW_ID = "view-reports";
    var STYLE_ID = "reports-css";

    var ALL_TIME = "all";

    /* =================================================================
       0. ХЕЛПЕРЫ
       ================================================================= */

    function esc(s) {
        if (typeof escHtml === "function") {
            try { return escHtml(s); } catch (e) { /* падаем на свой вариант */ }
        }
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;")
            .replace(/`/g, "&#96;");
    }

    function num(v, min, max) {
        var n;
        if (typeof v === "number") n = v;
        else if (typeof v === "string" && v.trim() !== "") n = Number(v);
        else n = NaN;
        if (!isFinite(n)) return null;
        if (typeof min === "number" && n < min) n = min;
        if (typeof max === "number" && n > max) n = max;
        return n;
    }

    function int(v, min, max) {
        var n = num(v, min, max);
        return n === null ? null : Math.round(n);
    }

    function arr(v) { return Array.isArray(v) ? v : []; }
    function obj(v) { return (v && typeof v === "object" && !Array.isArray(v)) ? v : null; }
    function str(v) { return typeof v === "string" ? v : ""; }
    function pad2(n) { n = Number(n); if (!isFinite(n)) n = 0; return (n < 10 ? "0" : "") + n; }
    function round1(x) { return Math.round(x * 10) / 10; }

    function cut(s, max) {
        var a = Array.from(String(s == null ? "" : s));
        if (a.length <= max) return a.join("");
        return a.slice(0, Math.max(0, max - 1)).join("") + "…";
    }

    function plural(n, one, few, many) {
        var k = Math.abs(Number(n) || 0) % 100;
        var k1 = k % 10;
        if (k > 10 && k < 20) return many;
        if (k1 > 1 && k1 < 5) return few;
        if (k1 === 1) return one;
        return many;
    }

    /* «1 234,5 ₽» без toLocaleString: он зависит от локали устройства. */
    function money(v) {
        var n = num(v, -1e12, 1e12);
        if (n === null) return "нет";
        var neg = n < 0;
        n = Math.abs(n);
        var whole = Math.floor(n);
        var frac = Math.round((n - whole) * 100);
        if (frac === 100) { whole += 1; frac = 0; }
        var s = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
        if (frac > 0) s += "," + pad2(frac);
        return (neg ? "−" : "") + s + " ₽";
    }

    /* Единственный объект состояния. Порядок: глобальная переменная `state`
       (именно в неё пишет index.html), затем window.state — чтобы выбор
       периода и данные всегда жили в ОДНОМ объекте. */
    function rootState() {
        try {
            if (typeof state === "object" && state !== null && !Array.isArray(state)) return state;
        } catch (e2) { /* тихо */ }
        try {
            if (typeof window.state === "object" && window.state !== null && !Array.isArray(window.state)) {
                return window.state;
            }
        } catch (e) { /* тихо */ }
        return null;
    }

    function modulesOf(st) {
        return st ? obj(st.modules) : null;
    }

    function moduleOf(st, key) {
        var m = modulesOf(st);
        return m ? obj(m[key]) : null;
    }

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
        } catch (e) { /* тихо */ }
        return isoOf(new Date());
    }

    function parseIso(s) {
        if (typeof s !== "string") return null;
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
        if (!m) return null;
        var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
        var ts = Date.UTC(y, mo - 1, d);
        var c = new Date(ts);
        if (c.getUTCFullYear() !== y || c.getUTCMonth() !== mo - 1 || c.getUTCDate() !== d) return null;
        return ts;
    }

    function isoFromTs(ts) {
        var d = new Date(ts);
        return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
    }

    /* Любой известный формат даты → ISO (null, если не разобрать).
       Понимаем и ISO «ГГГГ-ММ-ДД», и привычный «ДД.ММ.ГГГГ» (и с точкой
       на конце), и ISO-время «…T10:00:00» — slice(0, 10) не режет
       «03.12.2026» до девяти символов. */
    function toIso(v) {
        if (v instanceof Date) {
            return isFinite(v.getTime()) ? isoFromTs(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())) : null;
        }
        var s = str(v).trim();
        var mIso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
        if (mIso) {
            var iso0 = mIso[1] + "-" + mIso[2] + "-" + mIso[3];
            return parseIso(iso0) === null ? null : iso0;
        }
        var mRu = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(s);
        if (mRu) {
            var iso = mRu[3] + "-" + mRu[2] + "-" + mRu[1];
            return parseIso(iso) === null ? null : iso;
        }
        return null;
    }

    var MONTH_NOM = ["январь", "февраль", "март", "апрель", "май", "июнь",
        "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
    var MONTH_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня",
        "июля", "августа", "сентября", "октября", "ноября", "декабря"];
    var DAYS_SHORT = ["ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ", "ВС"];

    /* =================================================================
       1. ЕДИНЫЙ ОХВАТ — ВСЁ ВРЕМЯ
       Отчёт всегда строится за всё время: от самой ранней записи в
       состоянии до сегодняшнего дня. Выбора периода больше нет.
       ================================================================= */

    function period() { return "all"; }

    /* Совместимость со старым API: выбор периода ничего не меняет. */
    function setPeriod() { return "all"; }

    function inRange(iso, from, to) {
        return !!iso && iso >= from && iso <= to;
    }

    /* Самая ранняя дата среди реальных записей состояния (не позже today).
       Если записей нет — диапазон схлопывается в сегодняшний день. */
    function earliestDataIso(st, todayIso) {
        var earliest = todayIso;
        function take(v) {
            var iso = toIso(v);
            if (iso && iso <= todayIso && iso < earliest) earliest = iso;
        }
        try {
            var maps = [moodMap(st), sleepMap(st), kcalMap(st), waterMap(st), symptomMap(st), habitDayMap(st)];
            for (var mi = 0; mi < maps.length; mi++) {
                var m = maps[mi];
                for (var k in m) {
                    if (Object.prototype.hasOwnProperty.call(m, k)) {
                        var isoKey = toIso(k);
                        if (isoKey) take(isoKey);
                    }
                }
            }
            var ops = financeOps(st);
            for (var oi = 0; oi < ops.length; oi++) take(ops[oi].date);
            var diary = arr(st ? st.diary : null);
            for (var di = 0; di < diary.length; di++) {
                var de = obj(diary[di]);
                if (!de) continue;
                take(de.date); take(de.ts); take(de.at);
            }
            var hs = arr(st ? st.habits : null);
            for (var hi = 0; hi < hs.length; hi++) {
                var h = obj(hs[hi]);
                if (!h) continue;
                take(h.startDate); take(h.createdAt); take(h.start); take(h.since);
            }
        } catch (e) { /* тихо: диапазон остаётся сегодняшним днём */ }
        return earliest;
    }

    /* Границы отчёта в ISO: [самая ранняя запись … сегодня].
       nowIso — «сегодня» (для проверок можно задать); stForRange — состояние,
       по которому ищем первую запись. */
    function bounds(nowIso, stForRange) {
        var todayIso = todayIsoSafe();
        if (typeof nowIso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(nowIso)) todayIso = nowIso;
        var today = parseIso(todayIso);
        if (today === null) return null;
        var st = stForRange || rootState() || {};
        var from = earliestDataIso(st, isoFromTs(today));
        var fromTs = parseIso(from), toTs = today;
        if (fromTs === null) { from = isoFromTs(today); fromTs = today; }
        var days = Math.round((toTs - fromTs) / 86400000) + 1;
        var d = new Date(toTs);
        return {
            period: "all",
            from: from,
            to: isoFromTs(today),
            fromTs: fromTs,
            toTs: toTs,
            days: days,
            elapsedDays: days,
            year: d.getUTCFullYear(),
            month: d.getUTCMonth() + 1,
            day: d.getUTCDate(),
            nowIso: isoFromTs(today)
        };
    }

    /* Сравнения с прошлым периодом больше нет — функция оставлена для
       совместимости и всегда возвращает null. */
    function prevBounds() { return null; }

    function periodLabel(b) { return "за всё время"; }

    function prevLabel() { return ""; }

    /* =================================================================
       2. ЧТЕНИЕ ДАННЫХ ПО ПЕРИОДУ
       ================================================================= */

    /* Настроение: {дата → балл}, дубликаты — последняя запись. */
    function moodMap(st) {
        var map = {}, raw = arr(st ? st.moodLog : null);
        for (var i = 0; i < raw.length && i < 4000; i++) {
            var e = obj(raw[i]);
            if (!e) continue;
            var date = toIso(e.date);
            var score = int(e.score, 1, 10);
            if (!date || score === null) continue;
            map[date] = score;
        }
        return map;
    }

    /* Сон: {дата → часы}. Берём state.sleepLog, а если там пусто —
       state.modules.assistant.days (голосовой помощник пишет туда сон). */
    function sleepMap(st) {
        var map = {}, i, e;
        var raw = arr(st ? st.sleepLog : null);
        for (i = 0; i < raw.length && i < 4000; i++) {
            e = obj(raw[i]);
            if (!e) continue;
            var date = toIso(e.date);
            var h = num(e.hours, 0, 24);
            if (!date || h === null || h <= 0) continue;
            map[date] = h;
        }
        var asst = moduleOf(st, "assistant");
        var days = asst ? obj(asst.days) : null;
        if (days) {
            for (var k in days) {
                if (!Object.prototype.hasOwnProperty.call(days, k)) continue;
                var dk = toIso(k);
                if (!dk || map[dk] !== undefined) continue;
                var hv = obj(days[k]) ? num(days[k].hours, 0, 24) : num(days[k], 0, 24);
                if (hv !== null && hv > 0) map[dk] = hv;
            }
        }
        return map;
    }

    /* Обзор привычек: {date: {habitId → отметок},
       first: {habitId → первый день с отметкой}}. */
    function habitDayMap(st) {
        var map = {}, first = {};
        var raw = arr(st ? st.habitLog : null);
        var seen = {};
        for (var i = 0; i < raw.length && i < 6000; i++) {
            var e = obj(raw[i]);
            if (!e) continue;
            var date = toIso(e.date);
            var hid = str(e.habitId).slice(0, 64);
            var c = int(e.count, 0, 1000);
            if (!date || !hid || c === null || c <= 0) continue;
            var key = date + "|" + hid;
            if (seen[key]) continue;
            seen[key] = true;
            if (!map[date]) map[date] = {};
            map[date][hid] = c;
            /* Строки могут прийти не по порядку — берём настоящий минимум. */
            if (!first[hid] || date < first[hid]) first[hid] = date;
        }
        map.first = first;
        return map;
    }

    /* Финансы: [{date, kind, amount, cat, label}]. */
    function financeOps(st) {
        var fin = moduleOf(st, "finance");
        var raw = arr(fin ? fin.ops : null), out = [];
        for (var i = 0; i < raw.length && i < 20000; i++) {
            var e = obj(raw[i]);
            if (!e) continue;
            var date = toIso(e.date);
            var amount = num(e.amount, 0, 1e12);
            if (!date || amount === null || amount <= 0) continue;
            out.push({
                date: date,
                kind: e.kind === "income" ? "income" : "expense",
                amount: amount,
                cat: cut(str(e.cat) || "other", 24)
            });
        }
        return out;
    }

    /* Калории: {дата → ккал}. В каждый день может быть несколько приёмов. */
    function kcalMap(st) {
        var cal = moduleOf(st, "calories");
        var raw = arr(cal ? cal.log : null), map = {};
        for (var i = 0; i < raw.length && i < 20000; i++) {
            var e = obj(raw[i]);
            if (!e) continue;
            var date = toIso(e.d);
            var kc = num(e.kc, 0, 20000);
            if (!date || kc === null) continue;
            map[date] = (map[date] || 0) + kc;
        }
        return map;
    }

    /* Вода: {дата → мл}. */
    function waterMap(st) {
        var cal = moduleOf(st, "calories");
        var raw = arr(cal ? cal.water : null), map = {};
        for (var i = 0; i < raw.length && i < 20000; i++) {
            var e = obj(raw[i]);
            if (!e) continue;
            var date = toIso(e.d);
            var ml = num(e.ml, 0, 50000);
            if (!date || ml === null || ml <= 0) continue;
            map[date] = (map[date] || 0) + ml;
        }
        return map;
    }

    /* Симптомы по дням: {дата → суммарный уровень тяжести за день}. */
    function symptomMap(st) {
        var h2 = moduleOf(st, "health2");
        var raw = arr(h2 ? h2.symptoms : null), map = {};
        for (var i = 0; i < raw.length && i < 2000; i++) {
            var e = obj(raw[i]);
            if (!e) continue;
            var date = toIso(e.date);
            if (!date) continue;
            var items = arr(e.items), lvl = 0;
            for (var j = 0; j < items.length && j < 40; j++) {
                var it = obj(items[j]);
                if (!it) continue;
                var l = int(it.level, 1, 5);
                if (l !== null) lvl += l;
            }
            /* Запись симптома считается ДНЁМ СИМПТОМА, даже если уровни
               не выставлены (в health2 уровень можно не трогать). */
            map[date] = (map[date] || 0) + (lvl > 0 ? lvl : 1);
        }
        return map;
    }

    /* XP: сумма по пяти столпам (как getTotalXp() в index.html). */
    function totalXp(st) {
        var stats = st ? obj(st.stats) : null;
        if (!stats) return 0;
        var sum = 0, keys = ["mind", "body", "inner_state", "career", "connections"];
        for (var i = 0; i < keys.length; i++) {
            var s = obj(stats[keys[i]]);
            var xp = s ? num(s.xp, 0, 1e9) : null;
            if (xp !== null) sum += xp;
        }
        return Math.round(sum);
    }

    function levelOf(xp) {
        var x = num(xp, 0, 1e9);
        if (x === null) return 1;
        return Math.floor(x / 100) + 1;
    }

    /* Курсы: сколько пройдено (completedCourses) — только реальные значения. */
    function coursesDone(st) {
        var seen = {}, n = 0, raw = arr(st ? st.completedCourses : null);
        for (var i = 0; i < raw.length; i++) {
            var id = typeof raw[i] === "string" ? raw[i].slice(0, 64) : "";
            if (!id || seen[id]) continue;
            seen[id] = true;
            n++;
        }
        return n;
    }

    /* Дни периода с отметками (любая активность) — для «активных дней».
       Считаем только по тем дням, где человек ДЕЙСТВОВАЛ: настроение, сон,
       привычки, калории, вода, траты, симптомы, дневник. Отметки привычек
       берём с ПЕРВОГО дня привычки: в индексе привычки нулевые дни за всё
       время с 1 января — это ещё не активность. */
    function activeDays(st, from, to) {
        var set = {}, i, k;
        var lists = [
            moodMap(st), sleepMap(st), kcalMap(st), waterMap(st), symptomMap(st)
        ];
        for (i = 0; i < lists.length; i++) {
            for (k in lists[i]) if (Object.prototype.hasOwnProperty.call(lists[i], k)) set[k] = true;
        }
        var hd = habitDayMap(st);
        for (k in hd) {
            if (!Object.prototype.hasOwnProperty.call(hd, k)) continue;
            var marks = hd[k], total = 0;
            if (marks && typeof marks === "object") {
                for (var hid in marks) {
                    if (Object.prototype.hasOwnProperty.call(marks, hid)) total += num(marks[hid], 0) || 0;
                }
            }
            if (total > 0) set[k] = true;
        }
        var ops = financeOps(st);
        for (i = 0; i < ops.length; i++) set[ops[i].date] = true;
        var diary = arr(st ? st.diary : null);
        for (i = 0; i < diary.length; i++) {
            var e = obj(diary[i]);
            if (!e) continue;
            var dd = toIso(e.date);
            if (dd) set[dd] = true;
        }
        var out = 0;
        for (k in set) {
            if (!Object.prototype.hasOwnProperty.call(set, k)) continue;
            if (inRange(k, from, to)) out++;
        }
        return out;
    }

    function daysBetweenIso(from, to) {
        var a = parseIso(from), b = parseIso(to);
        if (a === null || b === null) return 0;
        return Math.round((b - a) / 86400000) + 1;
    }

    /* =================================================================
       3. СБОРКА ОТЧЁТА (чистая функция — удобно проверять в тестах)
       ================================================================= */

    /* Изменение в процентах к прошлому периоду. null, если сравнивать не с
       чем (прошлый период пуст) — тогда в таблице «—», а не выдумка. */
    function changePct(cur, prev) {
        var c = num(cur, 0, 1e12), p = num(prev, 0, 1e12);
        if (c === null || p === null || p <= 0) return null;
        return Math.round(((c - p) / p) * 100);
    }

    function normalizeState(st) {
        /* Только читаем; возвращаем «безопасное» представление состояния,
           чтобы сборка отчёта не зависела от формы мусора. */
        var safe = {
            moodLog: arr(st ? st.moodLog : null),
            sleepLog: arr(st ? st.sleepLog : null),
            habits: arr(st ? st.habits : null),
            habitLog: arr(st ? st.habitLog : null),
            diary: arr(st ? st.diary : null),
            completedCourses: arr(st ? st.completedCourses : null),
            stats: obj(st ? st.stats : null) || {},
            modules: {
                finance: moduleOf(st, "finance") || {},
                calories: moduleOf(st, "calories") || {},
                health2: moduleOf(st, "health2") || {},
                assistant: moduleOf(st, "assistant") || {}
            }
        };
        return safe;
    }

    /* Дневная серия отчёта: [{iso, mood|null, sleep|null, kcal|null, water|null,
       habits, spent|null}] по каждому дню периода (для года — по месяцам). */
    function dailyRows(st, b) {
        var rows = [], mood = moodMap(st), sleep = sleepMap(st), hb = habitDayMap(st),
            kcal = kcalMap(st), water = waterMap(st), sym = symptomMap(st);
        var ops = financeOps(st), spend = {};
        for (var i = 0; i < ops.length; i++) {
            if (ops[i].kind !== "expense") continue;
            spend[ops[i].date] = (spend[ops[i].date] || 0) + ops[i].amount;
        }
        for (var ts = b.fromTs; ts <= b.toTs; ts += 86400000) {
            var iso = isoFromTs(ts);
            /* День считается «с привычкой», только если отметки реальные:
               в карте лежат {habitId → отметок}, а служебное поле first —
               первый день привычки (не число отметок за день). */
            var day = hb[iso], dayMarks = 0;
            if (day) {
                for (var hid in day) {
                    if (Object.prototype.hasOwnProperty.call(day, hid)) dayMarks += num(day[hid], 0) || 0;
                }
            }
            rows.push({
                iso: iso,
                mood: mood[iso] === undefined ? null : mood[iso],
                sleep: sleep[iso] === undefined ? null : round1(sleep[iso]),
                kcal: kcal[iso] === undefined ? null : Math.round(kcal[iso]),
                water: water[iso] === undefined ? null : Math.round(water[iso]),
                habits: dayMarks,
                symptoms: symptomsAt(sym, iso),
                spent: spend[iso] === undefined ? null : Math.round(spend[iso] * 100) / 100
            });
        }
        return rows;
    }

    /* Периоды «день» и «месяц»: «месяц» — реальный календарный месяц от
       первого до последнего дня (03.12 → 01.12..31.12), а days — сколько
       дней прошло от начала до сегодня включительно. Поэтому все дни
       месяца есть в ряду, но пустые не выглядят «активностью». */
    /* Симптомы за день: symptomMap хранит СУММУ уровней тяжести (число),
       поэтому день с симптомом — это число > 0. */
    function symptomsAt(sym, iso) {
        var v = num(sym[iso], 0, 1e6);
        return v !== null && v > 0 ? v : 0;
    }

    /* Привести значения колонки к массиву «как числа» (для усреднения). */
    function avgOf(rows, key) {
        var list = [];
        for (var i = 0; i < rows.length; i++) {
            var v = rows[i] ? rows[i][key] : null;
            if (v !== null && v !== undefined) list.push(v);
        }
        return list;
    }

    function avg(list) {
        var s = 0, n = 0;
        for (var i = 0; i < list.length; i++) {
            var v = num(list[i], -1e12, 1e12);
            if (v === null) continue;
            s += v;
            n++;
        }
        return n ? s / n : null;
    }

    /* Сводка за всё время. Возвращает плоский объект:
       {label, days, hasData, mood:{avg,count}, sleep:{avg,count},
        habits:{days,total,avgPerDay}, kcal:{avg,count}, water:{avgMl,count},
        money:{expense,income,byCat,savedPct}, symptoms:{days},
        xp:{total,level,courses}, activeDays, bestDay, summary:[строки]} */
    function summarize(st, b) {
        var rows = dailyRows(st, b);

        var moodVals = [], sleepVals = [], kcalVals = [], waterVals = [], hbDays = 0, hbTotal = 0;
        var series = [], i;
        for (i = 0; i < rows.length; i++) {
            var r = rows[i];
            if (r.mood !== null) moodVals.push(r.mood);
            if (r.sleep !== null) sleepVals.push(r.sleep);
            if (r.kcal !== null) kcalVals.push(r.kcal);
            if (r.water !== null) waterVals.push(r.water);
            if (r.habits > 0) { hbDays++; hbTotal += r.habits; }
            series.push({ iso: r.iso, mood: r.mood, habits: r.habits, kcal: r.kcal, spent: r.spent });
        }
        /* --- деньги --- */
        var ops = financeOps(st), expense = 0, income = 0, byCat = {};
        for (i = 0; i < ops.length; i++) {
            var o = ops[i];
            var inCur = inRange(o.date, b.from, b.to);
            if (inCur) {
                if (o.kind === "expense") {
                    expense += o.amount;
                    byCat[o.cat] = (byCat[o.cat] || 0) + o.amount;
                } else {
                    income += o.amount;
                }
            }
        }
        var cats = [];
        for (var c in byCat) {
            if (!Object.prototype.hasOwnProperty.call(byCat, c)) continue;
            cats.push({ cat: c, amount: Math.round(byCat[c] * 100) / 100 });
        }
        cats.sort(function (x, y) { return y.amount - x.amount; });
        if (cats.length > 6) {
            var rest = 0;
            for (i = 6; i < cats.length; i++) rest += cats[i].amount;
            cats = cats.slice(0, 6);
            if (rest > 0) cats.push({ cat: "other", amount: Math.round(rest * 100) / 100 });
        }

        /* --- симптомы и курсы --- */
        var symDays = 0;
        var sym = symptomMap(st);
        for (var dk in sym) {
            if (!Object.prototype.hasOwnProperty.call(sym, dk)) continue;
            if (inRange(dk, b.from, b.to) && sym[dk] > 0) symDays++;
        }
        var xp = totalXp(st), courses = coursesDone(st);

        var active = activeDays(st, b.from, b.to);

        /* Лучший день периода — по числу отметок привычек и хорошему
           настроению; пустой — null (ничего не выдумываем). */
        var bestDay = null;
        for (i = 0; i < rows.length; i++) {
            var score = rows[i].habits * 2 + (rows[i].mood === null ? 0 : rows[i].mood);
            if (score <= 0) continue;
            if (!bestDay || score > bestDay.score) bestDay = { iso: rows[i].iso, score: score };
        }

        var hasData = !!(moodVals.length || sleepVals.length || hbDays || kcalVals.length ||
            waterVals.length || cats.length || income > 0 || active > 0 || symDays > 0);

        var out = {
            period: b.period,
            label: periodLabel(b),
            from: b.from,
            to: b.to,
            days: b.days,
            /* Сколько дней периода уже прошло — по ним «X из N». */
            elapsedDays: Math.max(1, b.elapsedDays || b.days),
            rowDays: rows.length,
            toDate: b.to,
            hasData: hasData,
            rows: rows,
            prevRows: [],
            mood: {
                avg: moodVals.length ? round1(avg(moodVals)) : null,
                count: moodVals.length,
                prevAvg: null,
                prevCount: 0
            },
            sleep: {
                avg: sleepVals.length ? round1(avg(sleepVals)) : null,
                count: sleepVals.length,
                min: sleepVals.length ? Math.min.apply(null, sleepVals) : null
            },
            habits: {
                days: hbDays,
                total: hbTotal,
                prevDays: 0,
                avgPerDay: (b.elapsedDays || b.days) > 0 ? round1(hbTotal / (b.elapsedDays || b.days)) : 0
            },
            kcal: {
                avg: kcalVals.length ? Math.round(avg(kcalVals)) : null,
                count: kcalVals.length
            },
            water: {
                avgMl: waterVals.length ? Math.round(avg(waterVals)) : null,
                count: waterVals.length
            },
            money: {
                expense: Math.round(expense * 100) / 100,
                income: Math.round(income * 100) / 100,
                prevExpense: 0,
                byCat: cats,
                savedPct: income > 0 ? Math.round(clamp((income - expense) / income) * 100) : null
            },
            symptoms: { days: symDays },
            xp: { total: xp, level: levelOf(xp), courses: courses },
            activeDays: active,
            bestDay: bestDay
        };
        out.summary = summaryLines(out, b);
        return out;
    }

    /* Сводка УЖЕ посчитанного отчёта — для колонки «прошлый период».
       Отдельная функция, потому что round1/avg и вся тяжёлая работа уже
       сделаны: повторно считаем только агрегаты по готовым рядам. */
    function summarizeRows(st, b, rows) {
        var moodVals = [], sleepVals = [], kcalVals = [], waterVals = [], hbDays = 0, i;
        for (i = 0; i < rows.length; i++) {
            var r = rows[i];
            if (r.mood !== null) moodVals.push(r.mood);
            if (r.sleep !== null) sleepVals.push(r.sleep);
            if (r.kcal !== null) kcalVals.push(r.kcal);
            if (r.water !== null) waterVals.push(r.water);
            if (r.habits > 0) hbDays++;
        }
        var ops = financeOps(st), expense = 0, income = 0;
        for (i = 0; i < ops.length; i++) {
            if (!inRange(ops[i].date, b.from, b.to)) continue;
            if (ops[i].kind === "expense") expense += ops[i].amount;
            else income += ops[i].amount;
        }
        var sym = symptomMap(st), symDays = 0;
        for (var dk in sym) {
            if (!Object.prototype.hasOwnProperty.call(sym, dk)) continue;
            if (inRange(dk, b.from, b.to) && sym[dk] > 0) symDays++;
        }
        return {
            mood: { avg: moodVals.length ? round1(avg(moodVals)) : null, count: moodVals.length },
            sleep: { avg: sleepVals.length ? round1(avg(sleepVals)) : null, count: sleepVals.length },
            habits: { days: hbDays },
            kcal: { avg: kcalVals.length ? Math.round(avg(kcalVals)) : null, count: kcalVals.length },
            water: { avgMl: waterVals.length ? Math.round(avg(waterVals)) : null, count: waterVals.length },
            money: { expense: Math.round(expense * 100) / 100, income: Math.round(income * 100) / 100 },
            symptoms: { days: symDays },
            xp: { courses: coursesDone(st) }
        };
    }

    function clamp(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }

    /* 3–5 строк сводки по-русски. Нет данных блоков — строки об этом
       честно молчат, а не выдумывают цифры. */
    function summaryLines(r, b) {
        var out = [];
        if (!r.hasData) {
            return [];
        }
        if (r.mood.avg !== null) {
            var s = "Настроение в среднем " + String(r.mood.avg).replace(".", ",") + " из 10";
            out.push(s + " (отметок: " + r.mood.count + ").");
        }
        if (r.habits.days > 0) {
            out.push("Привычки отмечены в " + r.habits.days + " " + plural(r.habits.days, "день", "дня", "дней") +
                " из " + r.elapsedDays + ", в среднем " +
                String(round1(r.habits.total / Math.max(1, r.elapsedDays))).replace(".", ",") +
                " отметок в день.");
        }
        if (r.sleep.count > 0) {
            out.push("Сон в среднем " + String(r.sleep.avg).replace(".", ",") + " ч по " +
                r.sleep.count + " " + plural(r.sleep.count, "записи", "записям", "записям") + ".");
        }
        if (r.money.expense > 0 || r.money.income > 0) {
            var m = "Траты " + money(r.money.expense);
            if (r.money.income > 0) m += ", приход " + money(r.money.income);
            if (r.money.savedPct !== null) m += ", отложено " + r.money.savedPct + "%";
            out.push(m + ".");
        }
        if (r.kcal.count > 0 || r.water.count > 0) {
            var k = [];
            if (r.kcal.avg !== null) k.push("калории " + r.kcal.avg + " ккал/день");
            if (r.water.avgMl !== null) k.push("вода " + r.water.avgMl + " мл/день");
            out.push("Питание: " + k.join(", ") + ".");
        }
        if (out.length < 4 && r.xp.total > 0) {
            out.push("Опыт: " + r.xp.total + " XP, уровень " + r.xp.level +
                ", пройдено курсов: " + r.xp.courses + ".");
        }
        if (!out.length) {
            out.push("Записи уже есть — графики оживут, когда накопится больше данных.");
        }
        return out.slice(0, 5);
    }

    /* Публичная чистая функция:
       buildReport(state, nowIsoOrLegacyPeriod) → отчёт за всё время.
       Второй аргумент — ISO-дата «сегодня» для проверок; устаревшие
       «day»/«month»/«year» игнорируются и дают тот же охват. */
    function buildReport(st, nowIsoOrLegacyPeriod) {
        var nowIso = null;
        if (typeof nowIsoOrLegacyPeriod === "string" && /^\d{4}-\d{2}-\d{2}$/.test(nowIsoOrLegacyPeriod)) {
            nowIso = nowIsoOrLegacyPeriod;
        } else if (!nowIso) {
            var stp = moduleOf(st, "reports");
            if (stp && str(stp.now) && /^\d{4}-\d{2}-\d{2}$/.test(str(stp.now))) nowIso = str(stp.now);
        }
        var b = bounds(nowIso || todayIsoSafe(), st || {});
        if (!b) return { period: "all", label: "за всё время", hasData: false, summary: [] };
        var norm = normalizeState(st);
        var rep = summarize(norm, b);
        rep.prev = null;
        return rep;
    }

    /* =================================================================
       4. SVG-ГРАФИКИ
       ================================================================= */

    /* Линия настроения: точки по дням, где есть отметка; соединяем соседние
       точки только если между ними нет пропусков длиннее двух дней. */
    function moodLineSvg(rows) {
        var pts = [], i;
        for (i = 0; i < rows.length; i++) if (rows[i].mood !== null) pts.push(i);
        if (pts.length === 0) return "";
        var W = 300, H = 84, pad = 6;
        var n = rows.length > 1 ? rows.length - 1 : 1;
        var x = function (i2) { return pad + (W - 2 * pad) * (i2 / n); };
        var y = function (v) { return pad + (H - 2 * pad) * (1 - (v - 1) / 9); };
        var d = "", prev = null;
        for (i = 0; i < pts.length; i++) {
            var idx = pts[i], px = x(idx).toFixed(1), py = y(rows[idx].mood).toFixed(1);
            if (prev === null || idx - prev > 2) d += "M" + px + " " + py;
            else d += "L" + px + " " + py;
            prev = idx;
        }
        var dots = "";
        for (i = 0; i < pts.length; i++) {
            dots += '<circle class="rp-dot" cx="' + x(pts[i]).toFixed(1) + '" cy="' +
                y(rows[pts[i]].mood).toFixed(1) + '" r="2.2"></circle>';
        }
        return '<svg class="rp-line" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Настроение по дням">'
            + '<line class="rp-grid" x1="' + pad + '" y1="' + (H - pad) + '" x2="' + (W - pad) + '" y2="' + (H - pad) + '"></line>'
            + '<line class="rp-grid" x1="' + pad + '" y1="' + (H / 2).toFixed(1) + '" x2="' + (W - pad) + '" y2="' + (H / 2).toFixed(1) + '"></line>'
            + '<path class="rp-mood-line" d="' + d + '"></path>'
            + dots
            + '</svg>';
    }

    /* Столбики по дням: значения (число отметок привычек / траты / калории). */
    function barsSvg(values, labels, title, unit) {
        var n = values.length, max = 0, i, any = false;
        for (i = 0; i < n; i++) {
            var v = num(values[i], 0, 1e12);
            if (v !== null && v > 0) any = true;
            if (v !== null && v > max) max = v;
        }
        if (!any || max <= 0) return "";
        var W = 300, H = 76, gap = n > 40 ? 1 : 3;
        var bw = (W - gap * (n - 1)) / n;
        if (bw < 1) { gap = 0; bw = W / n; }
        var out = '<svg class="rp-bars" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(title) + '">';
        for (i = 0; i < n; i++) {
            var val = num(values[i], 0, 1e12) || 0;
            var h = Math.max(0, Math.round((val / max) * (H - 4)));
            if (val > 0 && h < 2) h = 2;
            var x = i * (bw + gap);
            out += '<rect class="rp-bar" x="' + (Math.round(x * 100) / 100) + '" y="' + (H - h) +
                '" width="' + (Math.round(bw * 100) / 100) + '" height="' + h + '"></rect>';
        }
        out += '</svg>';
        if (labels && labels.length) {
            out += '<div class="rp-bars-x">';
            for (i = 0; i < labels.length; i++) out += '<span>' + esc(labels[i]) + '</span>';
            out += '</div>';
        }
        out += '<div class="rp-chart-note">максимум: ' + esc(fmtNum(max)) + (unit ? " " + esc(unit) : "") + '</div>';
        return out;
    }

    function fmtNum(v) {
        var n = num(v, -1e12, 1e12);
        if (n === null) return "нет";
        if (Math.abs(n) >= 1000) return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
        return String(Math.round(n * 10) / 10).replace(".", ",");
    }

    /* Кольца долей трат: SVG-пона. Цвета — оттенки янтаря и серой линии,
       никаких сторонних палитр. */
    /* Цвета категорий трат — CSS-переменные из analytics.css, чтобы палитра
       подстраивалась под тёмную и светлую темы. */
    var CAT_COLORS = ["var(--rp-cat-1, #dbd7dd)", "var(--rp-cat-2, #dbd7dd)", "var(--rp-cat-3, #dbd7dd)", "var(--rp-cat-4, #35332d)", "var(--rp-cat-5, #35332d)", "var(--rp-cat-6, #6b6357)", "var(--rp-cat-7, #6b6357)"];

    function catPieSvg(cats, total) {
        var t = num(total, 0, 1e12);
        if (!cats || !cats.length || !t || t <= 0) return "";
        var cx = 46, cy = 46, r = 30, sw = 13;
        var c = 2 * Math.PI * r;
        var acc = 0, out = '<svg class="rp-pie" viewBox="0 0 92 92" width="92" height="92" role="img" aria-label="Доли трат по категориям">';
        out += '<circle class="rp-pie-bg" cx="' + cx + '" cy="' + cy + '" r="' + r + '"></circle>';
        for (var i = 0; i < cats.length; i++) {
            var part = cats[i].amount / t;
            var len = part * c;
            var dash = (Math.round(len * 100) / 100) + " " + (Math.round((c - len) * 100) / 100);
            out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="'
                + CAT_COLORS[i % CAT_COLORS.length] + '" stroke-width="' + sw + '" stroke-dasharray="' + dash +
                '" stroke-dashoffset="' + (Math.round(-acc * 100) / 100) + '"></circle>';
            acc += len;
        }
        out += '<text class="rp-pie-t" x="' + cx + '" y="' + cy + '" text-anchor="middle" dominant-baseline="central">'
            + esc(fmtNum(t)) + '</text>';
        out += '</svg>';
        return out;
    }

    /* Название категории траты: «other» — «прочее», остальное — как есть. */
    function catName(id) {
        var map = {
            food: "Еда", groceries: "Продукты", transport: "Транспорт", housing: "Жильё",
            health: "Здоровье", sport: "Спорт", study: "Учёба", clothes: "Одежда",
            tech: "Техника", fun: "Развлечения", subs: "Подписки", comm: "Связь",
            gifts: "Подарки", other: "Прочее", salary: "Зарплата", side: "Подработка",
            gift_in: "Подарок", debt_back: "Возврат долга", other_in: "Прочее"
        };
        var k = str(id);
        return map[k] || cut(k || "прочее", 18);
    }

    /* Тепловая карта дней месяца: CSS-сетка, 7 колонок по дням недели.
       Уровень 0…4 — по числу «сигналов» дня (привычки, настроение, сон,
       питание, траты). Форма «тысячи жалоб»: клетка с классом lvl-N. */
    function heatmapHtml(rows, fromTs) {
        if (!rows.length) return "";
        var first = new Date(fromTs).getUTCDay();      // 0 — ВС
        var shift = (first + 6) % 7;                   // пустыми до понедельника
        var max = 0, i;
        for (i = 0; i < rows.length; i++) {
            var lvl = signals(rows[i]);
            if (lvl > max) max = lvl;
        }
        if (max <= 0) return "";
        var out = '<div class="rp-heat" role="img" aria-label="Тепловая карта дней">';
        for (i = 0; i < shift; i++) out += '<span class="rp-hc pad"></span>';
        for (i = 0; i < rows.length; i++) {
            var r = rows[i];
            var n = signals(r);
            var l = max > 0 ? Math.ceil((n / max) * 4) : 0;
            if (n > 0 && l < 1) l = 1;
            var day = parseIso(r.iso) ? new Date(parseIso(r.iso)).getUTCDate() : i + 1;
            out += '<span class="rp-hc lvl-' + l + '" title="' + esc(r.iso + ": сигналов " + n) + '">'
                + esc(day) + '</span>';
        }
        out += '</div>';
        out += '<div class="rp-heat-l"><span>меньше</span><i class="rp-hc lvl-0"></i><i class="rp-hc lvl-2"></i>'
            + '<i class="rp-hc lvl-3"></i><i class="rp-hc lvl-4"></i><span>больше</span></div>';
        return out;
    }

    function signals(r) {
        var n = 0;
        if (r.mood !== null) n++;
        if (r.sleep !== null) n++;
        if (r.habits > 0) n++;
        if (r.kcal !== null) n++;
        if (r.water !== null) n++;
        if (r.spent !== null) n++;
        return n;
    }

    /* SVG-стрелка изменения: ↑ вверх (хорошо), ↓ вниз, → если без изменений.
       good — направление считается улучшением или ухудшением. */
    function changeCell(pct, goodWhenUp) {
        if (pct === null) return '<span class="rp-delta rp-delta-na">нет</span>';
        var up = pct > 0, zero = pct === 0;
        var cls = "rp-delta";
        if (!zero) cls += (up === goodWhenUp) ? " rp-good" : " rp-bad";
        var svgOpen = '<svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
        var icon = zero
            ? svgOpen + '<path d="M2 6h8"></path><path d="M7 3l3 3-3 3"></path></svg>'
            : (up
                ? svgOpen + '<path d="M6 10V2"></path><path d="M3 5l3-3 3 3"></path></svg>'
                : svgOpen + '<path d="M6 2v8"></path><path d="M3 7l3 3 3-3"></path></svg>');
        var txt = zero ? "0%" : (up ? "+" : "") + pct + "%";
        return '<span class="' + cls + '">' + icon + esc(txt) + '</span>';
    }

    /* =================================================================
       5. ХАБ «ОТЧЁТЫ»: ВКЛАДКИ, ГРАФИКИ, ДАННЫЕ
       ================================================================= */

    var TABS = [
        { id: "overview", label: "Обзор", icon: "grid" },
        { id: "health", label: "Здоровье", icon: "heart" },
        { id: "study", label: "Учёба", icon: "book" },
        { id: "money", label: "Деньги", icon: "wallet" },
        { id: "rituals", label: "Ритуалы", icon: "spark" },
        { id: "relations", label: "Отношения", icon: "people" }
    ];
    var TAB_IDS = ["overview", "health", "study", "money", "rituals", "relations"];
    var CUR_TAB = "overview";

    /* Небольшие inline-иконки не требуют внешнего шрифта и сохраняют
       читаемость вкладок даже при узкой ширине экрана. */
    function tabIcon(name) {
        var paths = {
            grid: '<rect x="2" y="2" width="3" height="3" rx=".5"></rect><rect x="7" y="2" width="3" height="3" rx=".5"></rect><rect x="2" y="7" width="3" height="3" rx=".5"></rect><rect x="7" y="7" width="3" height="3" rx=".5"></rect>',
            heart: '<path d="M6 10S1.5 7.4 1.5 4.5A2.5 2.5 0 0 1 6 3.2a2.5 2.5 0 0 1 4.5 1.3C10.5 7.4 6 10 6 10Z"></path>',
            book: '<path d="M2 2.5h2.8A1.7 1.7 0 0 1 6.5 4.2v5.3A1.7 1.7 0 0 0 4.8 7.8H2Z"></path><path d="M10 2.5H7.2a1.7 1.7 0 0 0-1.7 1.7v5.3a1.7 1.7 0 0 1 1.7-1.7H10Z"></path>',
            wallet: '<path d="M2 3.5h7.2A1.8 1.8 0 0 1 11 5.3v4.2A1.5 1.5 0 0 1 9.5 11H2.5A1.5 1.5 0 0 1 1 9.5V4.8a1.3 1.3 0 0 1 1-1.3Z"></path><path d="M8 7h3"></path><circle cx="8" cy="7" r=".6" fill="currentColor" stroke="none"></circle>',
            spark: '<path d="m6 1 1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3Z"></path><path d="m10 7 .5 1.5L12 9l-1.5.5L10 11l-.5-1.5L8 9l1.5-.5L10 7Z"></path>',
            people: '<circle cx="4" cy="4" r="2"></circle><circle cx="9" cy="4.5" r="1.5"></circle><path d="M1.5 10a2.5 2.5 0 0 1 5 0M7.2 10a2 2 0 0 1 3.8 0"></path>'
        };
        return '<svg class="rp-tab-ic rp-ti-' + esc(name) + '" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (paths[name] || paths.grid) + '</svg>';
    }

    var SPHERES = [
        { key: "mind", label: "Разум" },
        { key: "body", label: "Тело" },
        { key: "inner_state", label: "Психика" },
        { key: "career", label: "Карьера" },
        { key: "connections", label: "Связи" }
    ];
    var MONTH_SHORT = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

    function tx(v) { return (v === null || v === undefined) ? "" : String(v); }
    function oarr(v) { return Array.isArray(v) ? v : []; }
    function oobj(v) { return (v && typeof v === "object" && !Array.isArray(v)) ? v : {}; }

    function fmt1(v) {
        var n = num(v, -1e12, 1e12);
        return n === null ? "—" : String(round1(n)).replace(".", ",");
    }
    function mean(vals) {
        var s = 0, c = 0;
        for (var i = 0; i < vals.length; i++) {
            var n = num(vals[i], -1e12, 1e12);
            if (n !== null) { s += n; c++; }
        }
        return c ? round1(s / c) : null;
    }
    function fmtDate(iso) {
        var t = parseIso(iso);
        if (t === null) return "";
        var d = new Date(t);
        return pad2(d.getUTCDate()) + "." + pad2(d.getUTCMonth() + 1);
    }
    function readLocalJson(key) {
        try {
            if (typeof localStorage === "undefined" || !localStorage || typeof localStorage.getItem !== "function") return null;
            var raw = localStorage.getItem(key);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            return (parsed && typeof parsed === "object") ? parsed : null;
        } catch (e) { return null; }
    }
    function chartLabels(r) {
        var n = r.rows.length;
        if (!n) return [];
        if (n === 1) return [fmtDate(r.rows[0].iso)];
        return [fmtDate(r.rows[0].iso), fmtDate(r.rows[Math.floor(n / 2)].iso), fmtDate(r.rows[n - 1].iso)];
    }

    var RP_ICON_PATHS = {
        grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
        star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z"/>',
        flame: '<path d="M12 3c1.5 3 .5 4.8-.5 6.2C10 11 9 12.4 9 14.4a3 3 0 0 0 6 0c0-1.6-.6-2.9-1.4-4 2.6.8 4.4 2.9 4.4 5.6a6 6 0 0 1-12 0c0-4 3-6.7 6-13Z"/><path d="M12 14.5c-.7.8-.7 2 0 2.6.7-.6.7-1.8 0-2.6Z"/>',
        pulse: '<path d="M2.5 12h4l2.2-5.5 4.2 11 2.3-5.5h6.3"/>',
        smile: '<circle cx="12" cy="12" r="9"/><path d="M8.3 14a4.3 4.3 0 0 0 7.4 0M9 9.3h.01M15 9.3h.01"/>',
        moon: '<path d="M20 14.2A8 8 0 0 1 9.8 4 8 8 0 1 0 20 14.2Z"/>',
        check: '<path d="m4 12.5 5 5L20 6.5"/>',
        scale: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8.5 8.5a5 5 0 0 1 7 0"/><path d="M12 11v5M9.5 16h5"/>',
        heart: '<path d="M20.5 8.5c0 5-8.5 10.5-8.5 10.5S3.5 13.5 3.5 8.5A4.5 4.5 0 0 1 12 6.4a4.5 4.5 0 0 1 8.5 2.1Z"/>',
        drop: '<path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11Z"/><path d="M9.2 14.5a2.9 2.9 0 0 0 2 2.6"/>',
        steps: '<path d="M8 4.5c1.7 0 2.6 1.4 2.4 3.2-.2 1.6-.7 3-2.6 3S5 9.6 5 7.6c0-1.8 1.2-3.1 3-3.1Z"/><path d="M6.6 13.2h3.1v2.9H6.6z"/><path d="M16 11c1.6 0 2.4 1.3 2.2 3-.2 1.4-.6 2.7-2.4 2.7s-2.7-1-2.7-2.8c0-1.6 1.2-2.9 2.9-2.9Z"/><path d="M14.7 19.3h2.9v1.7h-2.9z"/>',
        apple: '<path d="M12 7c2.8-1 5.8.8 5.8 4.9 0 4-2.8 8.1-5.8 8.1s-5.8-4.1-5.8-8.1C6.2 7.8 9.2 6 12 7Z"/><path d="M12 7c0-2 1.4-3.5 3.5-3.5"/>',
        book: '<path d="M5 4.5h11a2.5 2.5 0 0 1 2.5 2.5v12.5H7.5A2.5 2.5 0 0 1 5 17V4.5Z"/><path d="M5 17a2.5 2.5 0 0 1 2.5-2.5h11"/><path d="M9 8.5h6"/>',
        bolt: '<path d="M13 2.5 5 13.5h5.5L9.5 21.5 19 10h-5.7Z"/>',
        wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5Z"/><path d="M4 9.5h16"/><path d="M16 13.5h1.2"/>',
        spark: '<path d="m11 3 1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8Z"/><path d="m18.5 15 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z"/>',
        people: '<circle cx="9" cy="8" r="3.2"/><path d="M2.8 20a6.2 6.2 0 0 1 12.4 0"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17 14.2a4.5 4.5 0 0 1 4.2 4.6"/>',
        trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0Z"/><path d="M8 6H5a3 3 0 0 0 3 3M16 6h3a3 3 0 0 1-3 3"/><path d="M12 13v4M8.5 20h7M10 17h4v3h-4z"/>',
        target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8"/><circle cx="12" cy="12" r="1.2"/>',
        coins: '<ellipse cx="12" cy="6.5" rx="7.5" ry="3"/><path d="M4.5 6.5v5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-5"/><path d="M4.5 11.5v5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-5"/>',
        percent: '<path d="M19 5 5 19"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>',
        calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
        notes: '<path d="M5 3.5h10l4 4v13H5Z"/><path d="M15 3.5v4h4M8.5 11.5h7M8.5 15.5h7"/>',
        clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
        chart: '<path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 16v-5M12.5 16V7M17 16v-3"/>',
        sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/>',
        graph: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="8" r="2.5"/><circle cx="9" cy="18" r="2.5"/><path d="M8.2 7.2l7.4.6M7.2 8.2l1.4 7.4M15.7 9.3l-5 6.6"/>',
        leaf: '<path d="M20 4C10 4 4 8.5 4 15.5c0 1.6.4 3 1 4.2C7 13 11 10 20 4Z"/><path d="M5 19.7C8 14 12 11.4 17 9.5"/>'
    };
    /* Иконки рисуются только контуром: без fill="none" глобальные стили
       приложения заливали их чёрным (и растягивали до размера карточки). */
    function rpIconSvg(name) {
        return '<svg class="rp-ic rp-ic-' + esc(name) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (RP_ICON_PATHS[name] || RP_ICON_PATHS.grid) + '</svg>';
    }
    function kpiIconName(key) {
        var k = String(key || "").toUpperCase();
        if (/НАСТР/.test(k)) return "smile";
        if (/СОН|SLEEP/.test(k)) return "moon";
        if (/ВОД/.test(k)) return "drop";
        if (/КАЛОР|ПИТАН/.test(k)) return "apple";
        if (/ВЕС|BMI|ИМТ/.test(k)) return "scale";
        if (/ДАВЛ|ПУЛЬС/.test(k)) return "heart";
        if (/ШАГ/.test(k)) return "steps";
        if (/ЭНЕРГ/.test(k)) return "bolt";
        if (/СЕРИЯ РЕЧИ/.test(k)) return "flame";
        if (/ВИНРЕЙТ/.test(k)) return "trophy";
        if (/В ПРОЦЕССЕ/.test(k)) return "clock";
        if (/ОТЛОЖ/.test(k)) return "percent";
        if (/ДОХОД/.test(k)) return "coins";
        if (/РАСХОД|ТРАТ/.test(k)) return "wallet";
        if (/БАЛАНС|БЮДЖЕТ|ОСТАТОК/.test(k)) return "scale";
        if (/ДЕНЬГ|ФИНАНС/.test(k)) return "wallet";
        if (/ВЫПОЛН/.test(k)) return "percent";
        if (/ОТМЕТОК/.test(k)) return "check";
        if (/ЦЕЛ/.test(k)) return "target";
        if (/ДНЕВНИК/.test(k)) return "notes";
        if (/ЗАДАНИ/.test(k)) return "check";
        if (/ЗАПИСК|ЗАМЕТ/.test(k)) return "notes";
        if (/ТЕПЛ/.test(k)) return "heart";
        if (/ИМПУЛЬС/.test(k)) return "bolt";
        if (/СЛОВ|РЕЧ/.test(k)) return "book";
        if (/УРОВЕНЬ ПАРЫ|ПАРЫ/.test(k)) return "heart";
        if (/КУРС|УЧЁБ|УЧЕБ|ПРОГРЕСС|ТЕМ/.test(k)) return "book";
        if (/СЕР|STREAK/.test(k)) return "flame";
        if (/АКТИВ/.test(k)) return "pulse";
        if (/ПРИВЫЧ/.test(k)) return "check";
        if (/УРОВ|ОПЫТ|XP/.test(k)) return "star";
        if (/ОТНОШ/.test(k)) return "heart";
        return "grid";
    }
    function cardIconName(title) {
        var t = String(title || "").toLowerCase();
        if (/настроен/.test(t)) return "smile";
        if (/сон/.test(t)) return "moon";
        if (/^ритм недел/.test(t)) return "calendar";
        if (/связ|корреляц/.test(t)) return "graph";
        if (/врач|сводк/.test(t)) return "notes";
        if (/активн|карта|баланс дня/.test(t)) return "pulse";
        if (/пульс|давлен|тепл|уровень пар/.test(t)) return "heart";
        if (/вод/.test(t)) return "drop";
        if (/вес/.test(t)) return "scale";
        if (/калор|питан/.test(t)) return "apple";
        if (/слова|речь|курс|книг/.test(t)) return "book";
        if (/сфер/.test(t)) return "spark";
        if (/арен|рекорд/.test(t)) return "trophy";
        if (/граф|дневник|записки|операци/.test(t)) return "notes";
        if (/цел/.test(t)) return "target";
        if (/привыч|задани/.test(t)) return "check";
        if (/отметк|ритм/.test(t)) return "calendar";
        if (/расход|категор|бюджет|доход/.test(t)) return "wallet";
        if (/прогресс|обучен/.test(t)) return "chart";
        if (/опыт/.test(t)) return "star";
        if (/вместе/.test(t)) return "heart";
        return "grid";
    }

    function kpiGrid(tiles) {
        if (!tiles || !tiles.length) return "";
        var out = '<div class="rp-kpis rp-n' + Math.min(tiles.length, 8) + '">';
        for (var i = 0; i < tiles.length && i < 8; i++) {
            var t = tiles[i];
            var kic = kpiIconName(t.k);
            out += '<div class="rp-kpi" data-ic="' + kic + '"><span class="rp-kpi-h"><span class="rp-kpi-ic">' + rpIconSvg(kic) + '</span><span class="rp-kpi-k">' + esc(tx(t.k)) + '</span></span>'
                + '<span class="rp-kpi-v">' + esc(tx(t.v)) + '</span>'
                + '<span class="rp-kpi-n">' + (t.delta ? t.delta : esc(tx(t.note))) + '</span></div>';
        }
        return out + '</div>';
    }

    function emptyBox(text, hint) {
        return '<div class="rp-empty"><span class="rp-empty-ic" aria-hidden="true">' + rpIconSvg("spark") + '</span>'
            + '<span class="rp-empty-t">' + esc(tx(text)) + '</span>'
            + (hint ? '<span class="rp-empty-h">' + esc(tx(hint)) + '</span>' : '')
            + '</div>';
    }

    function card(title, body, cls) {
        var cic = cardIconName(title);
        return '<div class="rp-card' + (cls ? " " + cls : "") + '" data-ic="' + cic + '">'
            + '<div class="rp-card-h"><span class="rp-card-t"><span class="rp-card-ic">' + rpIconSvg(cic) + '</span>' + esc(tx(title)) + '</span></div>'
            + '<div class="rp-card-b">' + (body || emptyBox("Пока мало данных…")) + '</div></div>';
    }

    /* ---------- SVG-графики (без библиотек) ---------- */

    /* Счётчик уникальных id для градиентов. Сбрасывается в начале сборки
       разметки, чтобы одинаковые данные давали одинаковый HTML. */
    var RP_CHART_SEQ = 0;
    function rpChartId(prefix) {
        RP_CHART_SEQ++;
        return prefix + RP_CHART_SEQ;
    }

    /* Плавная кривая по точкам (Catmull-Rom → кубические Безье). */
    function smoothPath(pts) {
        var n = pts.length, i, out = "";
        if (!n) return "";
        out = "M" + pts[0].x.toFixed(1) + " " + pts[0].y.toFixed(1);
        if (n === 1) return out;
        if (n === 2) return out + " L" + pts[1].x.toFixed(1) + " " + pts[1].y.toFixed(1);
        for (i = 0; i < n - 1; i++) {
            var p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
            var t = 0.2;
            var c1x = p1.x + (p2.x - p0.x) * t, c1y = p1.y + (p2.y - p0.y) * t;
            var c2x = p2.x - (p3.x - p1.x) * t, c2y = p2.y - (p3.y - p1.y) * t;
            out += " C" + c1x.toFixed(1) + " " + c1y.toFixed(1) + " " + c2x.toFixed(1) + " " + c2y.toFixed(1) + " " + p2.x.toFixed(1) + " " + p2.y.toFixed(1);
        }
        return out;
    }

    function lineChart(points, opts) {
        opts = opts || {};
        var pts = [], i;
        for (i = 0; i < points.length; i++) {
            var p = points[i] || {};
            var v = num(p.v, -1e12, 1e12);
            if (v === null) continue;
            pts.push({ v: v, label: tx(p.label) });
        }
        if (!pts.length) return "";
        var W = 320, H = opts.h || 124, padL = 6, padR = 6, padT = 14, padB = 10;
        var dLo = Infinity, dHi = -Infinity;
        for (i = 0; i < pts.length; i++) { if (pts[i].v < dLo) dLo = pts[i].v; if (pts[i].v > dHi) dHi = pts[i].v; }
        var yLo = (opts.min !== undefined) ? opts.min : (opts.floorZero ? Math.min(0, dLo) : dLo);
        var yHi = (opts.max !== undefined) ? opts.max : dHi;
        if (opts.min === undefined && !opts.floorZero) yLo = dLo - (dHi - dLo || 1) * 0.12;
        if (opts.max === undefined) yHi = dHi + (dHi - dLo || 1) * 0.12;
        if (yHi <= yLo) yHi = yLo + 1;
        function x(ix) { return pts.length <= 1 ? W / 2 : padL + (ix / (pts.length - 1)) * (W - padL - padR); }
        function y(val) { return padT + (1 - (val - yLo) / (yHi - yLo)) * (H - padT - padB); }
        var xy = [];
        for (i = 0; i < pts.length; i++) xy.push({ x: x(i), y: y(pts[i].v) });
        var d = smoothPath(xy);
        var lcol = tx(opts.color) || "var(--amber,#dbd7dd)";
        var out = '<svg class="rp-line' + (opts.cls ? " " + opts.cls : "") + '" viewBox="0 0 ' + W + ' ' + H +
            '" role="img" aria-label="' + esc(tx(opts.aria || "График")) + '">';
        for (i = 1; i <= 3; i++) {
            var gy = (padT + (H - padT - padB) * (i / 4)).toFixed(1);
            out += '<line class="rp-grid-line" x1="' + padL + '" y1="' + gy + '" x2="' + (W - padR) + '" y2="' + gy + '"></line>';
        }
        if (opts.fill && pts.length > 1) {
            /* Печатная заливка: ровный полупрозрачный тон без градиентной растяжки. */
            out += '<path class="rp-area" style="fill:' + lcol + ';fill-opacity:.09" d="' + d + ' L' + xy[xy.length - 1].x.toFixed(1) + ' ' + (H - padB) +
                ' L' + xy[0].x.toFixed(1) + ' ' + (H - padB) + ' Z"></path>';
        }
        out += '<path class="rp-line-path' + (opts.pathCls ? " " + opts.pathCls : "") + '"' + (opts.color ? ' style="stroke:' + lcol + '"' : '') + ' d="' + d + '"></path>';
        for (i = 0; i < pts.length; i++) {
            var tip = (pts[i].label ? pts[i].label + ": " : "") + fmt1(pts[i].v) + (opts.unit ? " " + opts.unit : "");
            out += '<circle class="rp-pt" cx="' + xy[i].x.toFixed(1) + '" cy="' + xy[i].y.toFixed(1) +
                '" r="' + (pts.length > 40 ? 1.5 : 2.4) + '"' + (opts.color ? ' style="fill:' + lcol + '"' : '') + '><title>' + esc(tip) + '</title></circle>';
        }
        out += '</svg>';
        var labels = opts.labels || [];
        if (labels.length) {
            out += '<div class="rp-bars-x">';
            for (i = 0; i < labels.length; i++) out += '<span>' + esc(tx(labels[i])) + '</span>';
            out += '</div>';
        }
        return out;
    }

    function multiLineChart(series, opts) {
        opts = opts || {};
        var W = 320, H = opts.h || 118, padL = 6, padR = 6, padT = 12, padB = 8;
        var all = [], i, s;
        var maxLen = 0;
        for (s = 0; s < series.length; s++) {
            var sp = series[s].points || [];
            if (sp.length > maxLen) maxLen = sp.length;
            for (i = 0; i < sp.length; i++) {
                var vv = num((sp[i] || {}).v, -1e12, 1e12);
                if (vv !== null) all.push(vv);
            }
        }
        if (!all.length || !maxLen) return "";
        var dLo = Math.min.apply(null, all), dHi = Math.max.apply(null, all);
        var yLo = (opts.min !== undefined) ? opts.min : dLo;
        var yHi = (opts.max !== undefined) ? opts.max : dHi;
        if (yHi <= yLo) yHi = yLo + 1;
        function x(ix) { return maxLen <= 1 ? W / 2 : padL + (ix / (maxLen - 1)) * (W - padL - padR); }
        function y(val) { return padT + (1 - (val - yLo) / (yHi - yLo)) * (H - padT - padB); }
        var out = '<svg class="rp-line rp-multi" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(tx(opts.aria || "График")) + '">';
        for (i = 1; i <= 3; i++) {
            var gy = (padT + (H - padT - padB) * (i / 4)).toFixed(1);
            out += '<line class="rp-grid-line" x1="' + padL + '" y1="' + gy + '" x2="' + (W - padR) + '" y2="' + gy + '"></line>';
        }
        for (s = 0; s < series.length; s++) {
            var pts = series[s].points || [], run = [], dots = "", dAll = "", q;
            for (i = 0; i <= pts.length; i++) {
                var v = i < pts.length ? num((pts[i] || {}).v, -1e12, 1e12) : null;
                if (v !== null) { run.push({ x: x(i), y: y(v) }); continue; }
                if (run.length) {
                    dAll += smoothPath(run) + " ";
                    for (q = 0; q < run.length; q++) {
                        dots += '<circle class="rp-dot-pt ' + esc(tx(series[s].cls)) + '" cx="' + run[q].x.toFixed(1) + '" cy="' + run[q].y.toFixed(1) + '" r="' + (run.length > 30 ? 1.2 : 2) + '"></circle>';
                    }
                    run = [];
                }
            }
            if (dAll) out += '<path class="rp-line-path ' + esc(tx(series[s].cls)) + '" d="' + dAll.trim() + '"></path>' + dots;
        }
        out += '</svg>';
        return out;
    }

    function barChart(points, opts) {
        opts = opts || {};
        var n = points.length;
        if (!n) return "";
        var W = 320, H = opts.h || 104, padL = 3, padR = 3, padT = 10, padB = 6;
        var vals = [], max = 0, any = false, i;
        for (i = 0; i < n; i++) {
            var v = num((points[i] || {}).v, 0, 1e12);
            vals.push(v);
            if (v !== null && v > max) { max = v; any = true; }
        }
        if (opts.target !== undefined && opts.target > max) max = opts.target;
        if (max <= 0 || !any) return "";
        var gap = n > 20 ? 1.4 : (n > 10 ? 3 : 6);
        var bw = (W - padL - padR - gap * (n - 1)) / n;
        function x(ix) { return padL + ix * (bw + gap); }
        function yH(v) { return Math.max(0, (v / max)) * (H - padT - padB); }
        var bcol = tx(opts.color) || "var(--amber,#dbd7dd)";
        var out = '<svg class="rp-bars' + (opts.cls ? " " + opts.cls : "") + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(tx(opts.aria || "Столбцы")) + '">';
        out += '<line class="rp-base" x1="' + padL + '" y1="' + (H - padB) + '" x2="' + (W - padR) + '" y2="' + (H - padB) + '"></line>';
        for (i = 0; i < n; i++) {
            var val = vals[i];
            if (val === null || val <= 0) continue;
            var h = Math.max(1.8, yH(val));
            var tip = (tx(points[i].label) ? tx(points[i].label) + ": " : "") + fmt1(val) + (opts.unit ? " " + opts.unit : "");
            out += '<rect class="rp-bar" x="' + x(i).toFixed(1) + '" y="' + (H - padB - h).toFixed(1) +
                '" width="' + Math.max(0.8, bw).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + Math.min(1.2, bw / 4).toFixed(1) + '" style="fill:' + bcol + '"><title>' + esc(tip) + '</title></rect>';
        }
        if (opts.target !== undefined && opts.target > 0) {
            var ty = (H - padB - yH(opts.target)).toFixed(1);
            out += '<line class="rp-target" x1="' + padL + '" y1="' + ty + '" x2="' + (W - padR) + '" y2="' + ty + '"></line>';
        }
        out += '</svg>';
        var labels = opts.labels || [];
        if (labels.length) {
            out += '<div class="rp-bars-x">';
            for (i = 0; i < labels.length; i++) out += '<span>' + esc(tx(labels[i])) + '</span>';
            out += '</div>';
        }
        return out;
    }

    /* Кольцевой индикатор: рисуется только по реальным процентам. */
    function ringChart(pct, opts) {
        opts = opts || {};
        var p = num(pct, 0, 100);
        if (p === null) return "";
        p = Math.max(0, Math.min(100, p));
        var color = tx(opts.color) || "var(--amber,#dbd7dd)";
        var r = 40, c = 2 * Math.PI * r;
        return '<div class="rp-ring' + (opts.thin ? " rp-ring-thin" : "") + '">'
            + '<svg viewBox="0 0 96 96" role="img" aria-label="' + esc(tx(opts.aria || opts.label || "Показатель")) + '">'
            + '<circle class="rp-ring-bg" cx="48" cy="48" r="' + r + '" fill="none"></circle>'
            + '<circle class="rp-ring-fg" cx="48" cy="48" r="' + r + '" fill="none" style="stroke:' + color + '" stroke-linecap="butt" stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + (c * (1 - p / 100)).toFixed(2) + '" transform="rotate(-90 48 48)"></circle>'
            + '</svg>'
            + '<span class="rp-ring-c"><b>' + esc(tx(opts.value) || (Math.round(p) + "%")) + '</b>'
            + (opts.caption ? '<i>' + esc(tx(opts.caption)) + '</i>' : '')
            + '</span></div>';
    }

    /* Ряд колец с подписями: «Баланс дня», «Прогресс обучения» и т.п. */
    function ringRow(items, cls) {
        var list = [], i;
        for (i = 0; i < (items || []).length; i++) {
            var it = items[i];
            if (!it) continue;
            var ring = ringChart(it.pct, { value: it.value, color: it.color, aria: it.title });
            if (!ring) continue;
            list.push('<div class="rp-ring-cell' + (it.cls ? " " + it.cls : "") + '">' + ring
                + '<span class="rp-ring-t">' + esc(tx(it.title)) + '</span>'
                + (it.sub ? '<span class="rp-ring-s">' + esc(tx(it.sub)) + '</span>' : '') + '</div>');
        }
        if (!list.length) return "";
        return '<div class="rp-rings' + (cls ? " " + cls : "") + '">' + list.join("") + '</div>';
    }

    /* Активность по дням недели: среднее число реальных «сигналов» дня
       (настроение, сон, привычки, калории, вода, траты) по строкам отчёта. */
    function weekdayBars(r) {
        var names = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
        var sums = [0, 0, 0, 0, 0, 0, 0], counts = [0, 0, 0, 0, 0, 0, 0], i;
        for (i = 0; i < r.rows.length; i++) {
            var row = r.rows[i], ts = parseIso(row.iso);
            if (ts === null) continue;
            var wd = (new Date(ts).getUTCDay() + 6) % 7;
            var marks = 0;
            if (row.mood !== null) marks++;
            if (row.sleep !== null) marks++;
            if (row.habits > 0) marks++;
            if (row.kcal !== null) marks++;
            if (row.water !== null) marks++;
            if (row.spent !== null) marks++;
            if (marks > 0) { sums[wd] += marks; counts[wd]++; }
        }
        var pts = [], labels = [], best = -1, bestI = -1, any = false;
        for (i = 0; i < 7; i++) {
            var avg = counts[i] ? Math.round((sums[i] / counts[i]) * 10) / 10 : 0;
            if (avg > 0) any = true;
            pts.push({ v: avg, label: names[i] + " · в среднем " + fmt1(avg) + " сигналов" });
            labels.push(names[i]);
            if (avg > best) { best = avg; bestI = i; }
        }
        return { points: pts, labels: labels, best: bestI, max: best, any: any };
    }

    /* ---------- Сбор данных со всех разделов ---------- */

    function hubData(st, r) {
        st = oobj(st);
        var d = {}, i, j, k;
        var mods = oobj(st.modules);

        d.streak = int(st.streak, 0, 100000) || 0;

        /* Настроение, энергия, тревога за период */
        var moods = [];
        var ml = oarr(st.moodLog);
        for (i = 0; i < ml.length; i++) {
            var e = ml[i];
            if (!e || typeof e !== "object") continue;
            var eiso = toIso(e.date);
            if (!eiso || !inRange(eiso, r.from, r.to)) continue;
            var sc = int(e.score, 1, 10);
            if (sc === null) continue;
            moods.push({ iso: eiso, score: sc, energy: int(e.energy, 1, 5), anxiety: int(e.anxiety, 1, 5) });
        }
        moods.sort(function (a, b) { return a.iso < b.iso ? -1 : (a.iso > b.iso ? 1 : 0); });
        d.moodEntries = moods;
        d.moodByIso = {};
        for (i = 0; i < moods.length; i++) d.moodByIso[moods[i].iso] = moods[i];

        /* Сон */
        var sleeps = [];
        var sl = oarr(st.sleepLog);
        for (i = 0; i < sl.length; i++) {
            var s = sl[i];
            if (!s || typeof s !== "object") continue;
            var siso = toIso(s.date) || toIso(s.wake) || isoFromTs(s.ts);
            if (!siso || !inRange(siso, r.from, r.to)) continue;
            var hrs = num(s.hours, 0, 24);
            if (hrs === null) hrs = num(s.duration, 0, 24);
            sleeps.push({ iso: siso, hours: hrs, quality: int(s.quality, 1, 5) });
        }
        sleeps.sort(function (a, b) { return a.iso < b.iso ? -1 : (a.iso > b.iso ? 1 : 0); });
        d.sleeps = sleeps;

        /* Давление и пульс: журнал лежит в state.bpLog (запасной путь —
           modules.health2.bpLog для старых бэкапов). Дата там бывает в
           формате «ДД.ММ» без года — подставляем год из конца периода. */
        var h2 = oobj(mods.health2);
        var bpl = oarr(st.bpLog);
        if (!bpl.length) bpl = oarr(h2.bpLog);
        var bp = [];
        var byear = str(r.to).slice(0, 4);
        for (i = 0; i < bpl.length; i++) {
            var b = bpl[i];
            if (!b || typeof b !== "object") continue;
            var biso = toIso(b.ts) || toIso(b.date);
            if (!biso && b.date) {
                var mdd = /^(\d{2})\.(\d{2})/.exec(str(b.date));
                if (mdd) {
                    var cand = byear + "-" + mdd[2] + "-" + mdd[1];
                    if (parseIso(cand) !== null) biso = cand;
                }
            }
            if (!biso || !inRange(biso, r.from, r.to)) continue;
            bp.push({ iso: biso, sys: int(b.sys, 50, 300), dia: int(b.dia, 30, 200), pulse: int(b.pulse, 20, 250) });
        }
        bp.sort(function (a, b) { return a.iso < b.iso ? -1 : (a.iso > b.iso ? 1 : 0); });
        d.bp = bp;

        /* Вес и ИМТ из профиля здоровья */
        var hp = oobj(st.health);
        var h2p = oobj(h2 && h2.profile);
        d.weight = num(hp.weight, 1, 500);
        if (d.weight === null) d.weight = num(h2p.weight, 1, 500);
        d.height = num(hp.height, 50, 300);
        if (d.height === null) d.height = num(h2p.height, 50, 300);
        d.bmi = (d.weight !== null && d.height !== null && d.height > 0)
            ? Math.round((d.weight / ((d.height / 100) * (d.height / 100))) * 10) / 10 : null;
        /* Журнал веса из раздела Здоровье (modules.health2.profile.weightLog) */
        var wlRaw = oarr(h2p.weightLog);
        var wlog = [];
        for (i = 0; i < wlRaw.length; i++) {
            var we = wlRaw[i];
            if (!we || typeof we !== "object") continue;
            var wiso = toIso(we.d);
            var wkg = num(we.kg, 1, 500);
            if (!wiso || wkg === null) continue;
            wlog.push({ iso: wiso, kg: wkg });
        }
        wlog.sort(function (a, b) { return a.iso < b.iso ? -1 : (a.iso > b.iso ? 1 : 0); });
        d.weightLog = wlog;
        d.weightGoal = num(h2p.weightGoal, 1, 500);

        /* Привычки */
        var habitMeta = [];
        var hl = oarr(st.habits);
        for (i = 0; i < hl.length; i++) {
            var h = hl[i];
            if (!h || typeof h !== "object") continue;
            var hid = tx(h.id);
            if (!hid) continue;
            habitMeta.push({ id: hid, name: cut(tx(h.name) || hid, 30) });
        }
        /* state.habitLog — массив [{date, habitId, count}], а не карта по датам;
           habitDayMap() умеет только этот формат (и отбрасывает мусор). */
        var habitLogMap = habitDayMap(st);
        var habitCount = {};
        for (i = 0; i < r.rows.length; i++) {
            var day = oobj(habitLogMap[r.rows[i].iso]);
            for (k in day) {
                if (!Object.prototype.hasOwnProperty.call(day, k)) continue;
                var cnt = num(day[k], 0, 100000);
                if (!cnt || cnt <= 0) continue;
                if (!habitCount[k]) habitCount[k] = { count: 0, days: 0 };
                habitCount[k].count += cnt;
                habitCount[k].days++;
            }
        }
        var habitRows = [];
        for (i = 0; i < habitMeta.length; i++) {
            var hc = habitCount[habitMeta[i].id] || { count: 0, days: 0 };
            habitRows.push({ id: habitMeta[i].id, name: habitMeta[i].name, count: hc.count, days: hc.days });
        }
        if (!habitMeta.length) {
            for (k in habitCount) {
                if (Object.prototype.hasOwnProperty.call(habitCount, k)) {
                    habitRows.push({ id: k, name: k, count: habitCount[k].count, days: habitCount[k].days });
                }
            }
        }
        habitRows.sort(function (a, b) { return b.count - a.count; });
        d.habits = habitRows;

        /* Цели */
        var goals = oarr(st.goals), goalList = [], goalsDone = 0;
        for (i = 0; i < goals.length; i++) {
            var g = goals[i];
            if (!g || typeof g !== "object") continue;
            var gtitle = cut(tx(g.title) || "Цель", 60);
            if (g.done === true) goalsDone++;
            goalList.push({ title: gtitle, done: g.done === true, horizon: cut(tx(g.horizon), 16) });
        }
        d.goals = { total: goalList.length, done: goalsDone, list: goalList };

        /* Дневник */
        var diary = oarr(st.diary), diaryRows = [];
        for (i = 0; i < diary.length; i++) {
            var dn = diary[i];
            if (!dn || typeof dn !== "object") continue;
            var diso = toIso(dn.date) || toIso(dn.ts) || toIso(dn.at);
            if (!diso || !inRange(diso, r.from, r.to)) continue;
            diaryRows.push({
                iso: diso,
                mood: int(dn.mood, 1, 10),
                text: cut(tx(dn.text) || tx(dn.note) || tx(dn.body), 90)
            });
        }
        diaryRows.sort(function (a, b) { return a.iso < b.iso ? 1 : (a.iso > b.iso ? -1 : 0); });
        d.diary = { count: diaryRows.length, recent: diaryRows.slice(0, 3) };

        /* Рекорды: state.records — объект {id: число}, а не массив. */
        var recFilled = 0;
        if (Array.isArray(st.records)) {
            for (i = 0; i < st.records.length; i++) {
                var rec = st.records[i];
                if (!rec || typeof rec !== "object") continue;
                for (k in rec) {
                    if (!Object.prototype.hasOwnProperty.call(rec, k)) continue;
                    if (num(rec[k], -1e12, 1e12) !== null) { recFilled++; break; }
                }
            }
        } else if (st.records && typeof st.records === "object") {
            var recMap = st.records;
            var recKeys = Object.keys(recMap);
            for (i = 0; i < recKeys.length; i++) {
                if (num(recMap[recKeys[i]], -1e12, 1e12) !== null) recFilled++;
            }
        }
        d.records = { filled: recFilled, history: oarr(st.recordHistory).length };

        /* Слова и речь */
        var vocab = oobj(mods.vocab);
        var cards = oobj(vocab.cards), learned = 0, cardsTotal = 0;
        for (k in cards) {
            if (!Object.prototype.hasOwnProperty.call(cards, k)) continue;
            cardsTotal++;
            var cardV = oobj(cards[k]);
            if (num(cardV.box, 0, 100) > 0) learned++;
        }
        var saidObj = oobj(vocab.said), said = 0;
        for (k in saidObj) {
            if (!Object.prototype.hasOwnProperty.call(saidObj, k)) continue;
            var sv = oobj(saidObj[k]);
            if (num(sv.count, 0, 1e9) > 0) said++;
        }
        var vstreak = 0;
        if (vocab.streak && typeof vocab.streak === "object") vstreak = int(vocab.streak.count, 0, 100000) || 0;
        else vstreak = int(vocab.streak, 0, 100000) || 0;
        d.vocab = { learned: learned, total: cardsTotal, said: said, streak: vstreak };

        /* Курсы */
        var cp = oobj(st.courseProgress);
        var completed = [];
        var cc = oarr(st.completedCourses);
        for (i = 0; i < cc.length; i++) {
            var cid0 = tx(cc[i]);
            if (cid0 && completed.indexOf(cid0) < 0) completed.push(cid0);
        }
        var catalog = null;
        try { if (typeof COURSES !== "undefined" && Array.isArray(COURSES)) catalog = COURSES; } catch (e) { catalog = null; }
        var courseRows = [], inProgress = 0;
        if (catalog) {
            for (i = 0; i < catalog.length; i++) {
                var c = catalog[i];
                if (!c || typeof c !== "object") continue;
                var cid = tx(c.id);
                if (!cid) continue;
                /* У курсов-дневников (например, английский) уроков нет —
                   длина берётся из days, как в courseProgressOf в index.html. */
                var lessons = oarr(c.lessons);
                var totalLessons = lessons.length || oarr(c.days).length;
                var pr = oobj(cp[cid]);
                var doneArr = oarr(pr.done);
                var doneN = 0, seen = {};
                for (j = 0; j < doneArr.length; j++) {
                    var li = int(doneArr[j], 0, 100000);
                    if (li === null || li < 0) continue;
                    if (totalLessons > 0 && li >= totalLessons) continue;
                    if (seen[li]) continue;
                    seen[li] = true;
                    doneN++;
                }
                var pct = totalLessons > 0 ? Math.round(Math.min(1, doneN / totalLessons) * 100) : 0;
                var isDone = completed.indexOf(cid) >= 0 || (totalLessons > 0 && doneN >= totalLessons && doneN > 0);
                if (isDone) pct = 100;
                if (!isDone && doneN > 0) inProgress++;
                courseRows.push({ id: cid, title: cut(tx(c.title) || cid, 34), pct: pct, isDone: isDone });
            }
        } else {
            for (i = 0; i < completed.length; i++) {
                courseRows.push({ id: completed[i], title: cut(completed[i], 34), pct: 100, isDone: true });
            }
        }
        courseRows.sort(function (a, b) { return b.pct - a.pct; });
        d.courses = { rows: courseRows, inProgress: inProgress };

        /* Опыт по сферам */
        var stats = oobj(st.stats), spheres = [];
        for (i = 0; i < SPHERES.length; i++) {
            var spObj = oobj(stats[SPHERES[i].key]);
            var xp = num(spObj.xp, 0, 1e9);
            spheres.push({ key: SPHERES[i].key, label: SPHERES[i].label, xp: xp !== null ? xp : 0 });
        }
        d.spheres = spheres;

        /* Арена (данные сервера, если раздел уже загружался) */
        d.arena = null;
        try {
            var am = window.ArenaModule;
            var uiState = (am && am.__state && typeof am.__state === "object") ? am.__state : null;
            var adata = (uiState && uiState.data && typeof uiState.data === "object") ? uiState.data : null;
            if (adata) {
                var ast = oobj(adata.stats);
                var wins = int(ast.wins, 0, 1e9) || 0;
                var losses = int(ast.losses, 0, 1e9) || 0;
                var draws = int(ast.draws, 0, 1e9) || 0;
                var totalD = wins + losses + draws;
                var wr = num(adata.winrate, 0, 100);
                d.arena = {
                    rating: num(ast.rating, 0, 100000),
                    wins: wins, losses: losses, draws: draws, total: totalD,
                    rank: cut(tx(adata.rank), 24),
                    winrate: wr !== null ? wr : (totalD > 0 ? Math.round((wins / totalD) * 100) : 0)
                };
            }
        } catch (e) { d.arena = null; }

        /* Книги и граф (локальные хранилища соответствующих разделов) */
        var booksRaw = readLocalJson("so939_books_v1");
        d.books = null;
        if (booksRaw) {
            var bl = oarr(booksRaw.books), readCount = 0, j2;
            for (j2 = 0; j2 < bl.length; j2++) {
                var bk = oobj(bl[j2]);
                if (bk.status === "read" || bk.read === true || bk.done === true) readCount++;
            }
            var goalObj = oobj(booksRaw.goal);
            d.books = {
                total: bl.length, read: readCount,
                notes: oarr(booksRaw.notes).length, logs: oarr(booksRaw.logs).length,
                goal: num(goalObj.targetBooks, 0, 10000)
            };
        }
        var graphRaw = readLocalJson("so939_graph_v1");
        d.graphNotes = 0;
        if (graphRaw) {
            var gList = Array.isArray(graphRaw) ? graphRaw : (oarr(graphRaw.notes).length ? oarr(graphRaw.notes) : oarr(graphRaw.items));
            d.graphNotes = gList.length;
        }

        /* Отношения */
        d.rel = relData();

        return d;
    }

    function relData() {
        var out = {
            paired: false, level: null, xp: 0, per: 300, into: 0, toNext: 300,
            tasksTotal: 0, tasksDone: 0, notes: 0, drawn: 0, cares: 0, impulses: 0,
            dates: 0, mood: "", start: ""
        };
        var local = null, server = null, notesArr = null, drawnArr = null, tasksArr = null;
        try {
            var rv = window.RelationshipView;
            if (rv && rv.state && typeof rv.state === "object") {
                var S = rv.state;
                local = S.local && typeof S.local === "object" ? S.local : null;
                server = S.server && typeof S.server === "object" ? S.server : null;
                if (Array.isArray(S.notes)) notesArr = S.notes;
                if (Array.isArray(S.drawnNotes)) drawnArr = S.drawnNotes;
                if (Array.isArray(S.tasks)) tasksArr = S.tasks;
            }
        } catch (e) { /* тихо */ }
        if (!local) local = readLocalJson("so939_relationship_v1");

        var pair = server ? oobj(server.pair) : {};
        if (pair && typeof pair === "object" && Object.keys(pair).length) {
            out.paired = true;
            var per = int(pair.xp_per_level, 1, 1000000);
            out.per = per !== null ? per : 300;
            var xp = int(pair.pair_xp, 0, 1e9);
            out.xp = xp !== null ? xp : 0;
            var lvl = int(pair.pair_level, 1, 9999);
            out.level = lvl !== null ? Math.max(1, lvl) : Math.floor(out.xp / out.per) + 1;
            var into = int(pair.xp_into_level, 0, out.per);
            out.into = into !== null ? into : (out.xp % out.per);
            var toNext = int(pair.xp_to_next, 0, out.per);
            out.toNext = toNext !== null ? toNext : Math.max(0, out.per - out.into);
        }

        var i, k;
        var usedServerTasks = false;
        if (tasksArr && tasksArr.length) {
            usedServerTasks = true;
            for (i = 0; i < tasksArr.length; i++) {
                var t = tasksArr[i];
                if (!t || typeof t !== "object") continue;
                out.tasksTotal++;
                var tst = tx(t.status || t.state);
                if (tst === "done" || tst === "completed" || tst === "confirmed" || t.done === true) out.tasksDone++;
            }
        }
        if (!usedServerTasks && local) {
            var lt = oobj(local.tasks);
            for (k in lt) {
                if (!Object.prototype.hasOwnProperty.call(lt, k)) continue;
                var ltv = lt[k];
                if (!ltv || typeof ltv !== "object") continue;
                out.tasksTotal++;
                var lst = tx(ltv.status || ltv.state);
                if (lst === "done" || lst === "completed" || ltv.done === true) out.tasksDone++;
            }
        }

        var notes = notesArr || (local && Array.isArray(local.notes) ? local.notes : []);
        out.notes = notes.length;
        var drawn = drawnArr || (local && Array.isArray(local.drawnNotes) ? local.drawnNotes : []);
        out.drawn = drawn.length;

        if (local) {
            out.cares = int(local.cares, 0, 1e9) || 0;
            out.impulses = int(local.impulses, 0, 1e9) || 0;
            out.dates = Array.isArray(local.dates) ? local.dates.length : 0;
            var m = local.mood, mlabel = "";
            if (m && typeof m === "object") {
                mlabel = tx(m.label) || tx(oobj(m.mood).label) || tx(m.id) || tx(m.mood);
            } else {
                mlabel = tx(m);
            }
            out.mood = cut(mlabel, 40);
            out.start = tx(local.start);
        }
        return out;
    }

    function doctorSummary(r, d) {
        var lines = [];
        lines.push("Сводка для врача");
        var range = fmtDateFull(r.from);
        if (r.to && r.to !== r.from) range += "–" + fmtDateFull(r.to);
        lines.push("За всё время" + (range ? " · " + range : ""));
        var missing = [], any = false, i;
        if (r.sleep.avg !== null) { any = true; lines.push("Сон: в среднем " + fmt1(r.sleep.avg) + " ч (записей: " + r.sleep.count + ")"); }
        else missing.push("сон");
        var qual = [];
        for (i = 0; i < d.sleeps.length; i++) if (d.sleeps[i].quality !== null) qual.push(d.sleeps[i].quality);
        var qavg = mean(qual);
        if (qavg !== null) { any = true; lines.push("Качество сна: в среднем " + fmt1(qavg) + " из 5 (оценок: " + qual.length + ")"); }
        else missing.push("качество сна");
        if (r.water.avgMl !== null) { any = true; lines.push("Вода: в среднем " + r.water.avgMl + " мл в день (дней: " + r.water.count + ")"); }
        else missing.push("вода");
        if (r.kcal.avg !== null) { any = true; lines.push("Калории: в среднем " + r.kcal.avg + " ккал в день (дней: " + r.kcal.count + ")"); }
        else missing.push("калории");
        var wl = d.weightLog || [];
        var curW = d.weight !== null ? d.weight : (wl.length ? wl[wl.length - 1].kg : null);
        if (curW !== null) {
            any = true;
            var wLine = "Вес: " + fmt1(curW) + " кг";
            if (d.weight === null && wl.length) wLine += " (последний замер, " + fmtDate(wl[wl.length - 1].iso) + ")";
            if (d.bmi !== null) wLine += " · ИМТ " + fmt1(d.bmi) + " (" + bmiWord(d.bmi) + ")";
            lines.push(wLine);
        } else missing.push("вес");
        var bp = bpStats(d);
        if (bp.bpCount > 0 || bp.pulseCount > 0) {
            any = true;
            if (bp.bpCount > 0) {
                var pLine = "Давление: последнее " + (bp.lastSys !== null ? bp.lastSys : "—") + "/" + (bp.lastDia !== null ? bp.lastDia : "—") + " мм рт. ст. (" + fmtDate(bp.lastBpIso) + ")";
                if (bp.bpCount > 1 && bp.avgSys !== null && bp.avgDia !== null) pLine += " · среднее " + fmt1(bp.avgSys) + "/" + fmt1(bp.avgDia);
                pLine += " · замеров: " + bp.bpCount;
                lines.push(pLine);
            } else missing.push("давление");
            if (bp.pulseCount > 0) {
                var uLine = "Пульс: последний " + bp.lastPulse + " уд/мин (" + fmtDate(bp.lastPulseIso) + ")";
                if (bp.pulseCount > 1 && bp.avgPulse !== null) uLine += " · среднее " + fmt1(bp.avgPulse);
                uLine += " · замеров: " + bp.pulseCount;
                lines.push(uLine);
            } else missing.push("пульс");
        } else missing.push("давление и пульс");
        if (r.mood.avg !== null) { any = true; lines.push("Настроение: в среднем " + fmt1(r.mood.avg) + " из 10 (отметок: " + r.mood.count + ")"); }
        else missing.push("настроение");
        if (r.symptoms.days > 0) { any = true; lines.push("Симптомы: " + r.symptoms.days + " " + plural(r.symptoms.days, "день", "дня", "дней") + " с жалобами"); }
        else missing.push("симптомы");
        if (!any) return { text: "", hasData: false };
        if (missing.length) lines.push("Не отмечено за всё время: " + missing.join(", ") + ".");
        lines.push("Наблюдения по дневниковым записям в приложении Synapse. Не является диагнозом или медицинским заключением.");
        return { text: lines.join("\n"), hasData: true };
    }


    function toastMsg(msg) {
        try {
            if (typeof showToast === "function") { showToast(msg); return true; }
        } catch (e) {}
        try {
            if (window.showToast && typeof window.showToast === "function") { window.showToast(msg); return true; }
        } catch (e2) {}
        return false;
    }

    function setCopyStatus(msg, cls) {
        try {
            var el = document.getElementById("rp-copy-status");
            if (!el) return;
            el.textContent = msg;
            el.className = "rp-copy-hint" + (cls ? " " + cls : "");
        } catch (e) {}
    }

    /* Запасной путь, если Clipboard API недоступен (http, старый WebView). */
    function legacyCopyText(text, cb) {
        var ok = false, ta = null;
        try {
            ta = document.createElement("textarea");
            ta.value = text;
            ta.setAttribute("readonly", "readonly");
            ta.setAttribute("aria-hidden", "true");
            ta.style.position = "fixed";
            ta.style.left = "-9999px";
            ta.style.top = "0";
            ta.style.opacity = "0";
            (document.body || document.documentElement).appendChild(ta);
            try { ta.focus(); ta.select(); } catch (e0) {}
            try { ta.setSelectionRange(0, text.length); } catch (e1) {}
            ok = !!(document.execCommand && document.execCommand("copy"));
        } catch (e) { ok = false; }
        try { if (ta && ta.parentNode) ta.parentNode.removeChild(ta); } catch (e2) {}
        try { cb(!!ok); } catch (e3) {}
    }

    function copyDoctorSummary() {
        var sum;
        try {
            var st = rootState();
            var rr = buildReport(st);
            sum = doctorSummary(rr, hubData(st, rr));
        } catch (e) { sum = { text: "", hasData: false }; }
        if (!sum || !sum.hasData || !sum.text) {
            toastMsg("Пока нечего копировать: в сводке нет данных");
            return;
        }
        var text = sum.text;
        function done(ok) {
            if (ok) {
                setCopyStatus("Скопировано — можно вставлять.", "ok");
                toastMsg("Сводка для врача скопирована");
                return;
            }
            /* Не вышло автоматически — выделяем текст, чтобы человек скопировал сам. */
            var block = null;
            try { block = document.getElementById("rp-doctor-txt"); } catch (e1) {}
            if (block) {
                try {
                    var range = document.createRange();
                    range.selectNodeContents(block);
                    var sel = window.getSelection ? window.getSelection() : null;
                    if (sel) { sel.removeAllRanges(); sel.addRange(range); }
                    try { block.focus(); } catch (e2) {}
                } catch (e3) {}
            }
            setCopyStatus("Не удалось скопировать автоматически — текст выделен, скопируй вручную.", "bad");
            toastMsg("Не удалось скопировать: текст сводки выделен — нажми «Копировать»");
        }
        try {
            if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
                var p = navigator.clipboard.writeText(text);
                if (p && typeof p.then === "function") {
                    p.then(function () { done(true); }, function () { legacyCopyText(text, done); });
                } else {
                    done(true);
                }
                return;
            }
        } catch (e) {}
        legacyCopyText(text, done);
    }

    /* =================================================================
       5.2. ИНФОГРАФИКА ЗА ВСЁ ВРЕМЯ
       Экран аналитики: тёмные карточки с золотым свечением, цветные
       акценты, кольца, столбики, линии и полосы прогресса. Никаких
       переключателей периода — все данные считаются за всё время.
       ================================================================= */

    var IG_COL = {
        gold: "var(--rp-amber)",
        blue: "var(--rp-blue)",
        cyan: "var(--rp-cyan)",
        green: "var(--rp-green)",
        pink: "var(--rp-pink)",
        violet: "var(--rp-violet)",
        orange: "var(--rp-orange)"
    };
    var IG_PIE = [IG_COL.gold, IG_COL.cyan, IG_COL.violet, IG_COL.green, IG_COL.orange, IG_COL.pink, IG_COL.blue];

    /* Полная дата: «12 марта 2026». */
    function fmtDateFull(iso) {
        var t = parseIso(iso);
        if (t === null) return "";
        var dt = new Date(t);
        return dt.getUTCDate() + " " + MONTH_GEN[dt.getUTCMonth()] + " " + dt.getUTCFullYear();
    }

    function bmiWord(bmi) {
        var b = num(bmi, 1, 200);
        if (b === null) return "";
        if (b < 18.5) return "недостаточный вес";
        if (b < 25) return "норма";
        if (b < 30) return "избыточный вес";
        return "ожирение";
    }

    /* Сводка по замерам давления и пульса для «сводки для врача». */
    function bpStats(d) {
        var out = { bpCount: 0, pulseCount: 0, lastSys: null, lastDia: null, lastBpIso: "",
            avgSys: null, avgDia: null, lastPulse: null, lastPulseIso: "", avgPulse: null };
        var bp = (d && d.bp) || [], sys = [], dia = [], pulse = [], i;
        for (i = 0; i < bp.length; i++) {
            var b = bp[i] || {};
            if (b.sys !== null && b.sys !== undefined && b.dia !== null && b.dia !== undefined) {
                out.bpCount++; sys.push(b.sys); dia.push(b.dia);
                out.lastSys = b.sys; out.lastDia = b.dia; out.lastBpIso = b.iso || "";
            }
            if (b.pulse !== null && b.pulse !== undefined) {
                out.pulseCount++; pulse.push(b.pulse);
                out.lastPulse = b.pulse; out.lastPulseIso = b.iso || "";
            }
        }
        if (sys.length) { out.avgSys = mean(sys); out.avgDia = mean(dia); }
        if (pulse.length) out.avgPulse = mean(pulse);
        return out;
    }

    function igPct(part, whole) {
        var p = num(part, -1e12, 1e12), w = num(whole, -1e12, 1e12);
        if (p === null || w === null || w <= 0) return null;
        return Math.max(0, Math.min(100, Math.round((p / w) * 100)));
    }

    /* Кольцо: дорожка + дуга прогресса, в центре крупное значение. */
    function igRing(pct, value, color, size, small) {
        size = size || 88;
        var rr = 46, C = 2 * Math.PI * rr;
        var p = Math.max(0, Math.min(100, Number(pct) || 0));
        var dash = (C * p / 100).toFixed(2);
        var sw = Math.max(5, Math.round(size * 0.082));
        return '<div class="rp-ig-ring" style="width:' + size + 'px;height:' + size + 'px">'
            + '<svg viewBox="0 0 100 100" width="' + size + '" height="' + size + '" aria-hidden="true" focusable="false">'
            + '<circle class="rp-ig-ring-track" cx="50" cy="50" r="' + rr + '" fill="none" stroke-width="' + sw + '"></circle>'
            + '<circle cx="50" cy="50" r="' + rr + '" fill="none" stroke="' + color + '" stroke-width="' + sw + '" stroke-linecap="butt" stroke-dasharray="' + dash + ' ' + C.toFixed(2) + '" transform="rotate(-90 50 50)"></circle>'
            + '</svg>'
            + '<div class="rp-ig-ring-c"><b style="font-size:' + Math.round(size * 0.2) + 'px">' + esc(tx(value)) + '</b>'
            + (small ? '<span>' + esc(small) + '</span>' : '') + '</div></div>';
    }

    function igBar(pct, color) {
        var p = Math.max(0, Math.min(100, Number(pct) || 0));
        return '<span class="rp-ig-bar" style="--acc:' + (color || IG_COL.gold) + '"><i style="width:' + p + '%"></i></span>';
    }

    /* Плитка KPI: иконка, подпись, крупное значение, полоса прогресса. */
    function igTile(o) {
        o = o || {};
        var col = o.color || IG_COL.gold;
        return '<div class="rp-ig-tile" style="--acc:' + col + '">'
            + '<div class="rp-ig-tile-top"><span class="rp-ig-tile-ic">' + rpIconSvg(o.icon || "grid") + '</span>'
            + (o.badge ? '<span class="rp-ig-tile-badge">' + esc(o.badge) + '</span>' : '') + '</div>'
            + '<div class="rp-ig-tile-k">' + esc(tx(o.k)) + '</div>'
            + '<div class="rp-ig-tile-v">' + esc(tx(o.v)) + (o.unit ? '<small>' + esc(tx(o.unit)) + '</small>' : '') + '</div>'
            + (o.pct !== null && o.pct !== undefined ? igBar(o.pct, col) : '')
            + '<div class="rp-ig-tile-n">' + esc(tx(o.note)) + '</div>'
            + '</div>';
    }

    function igKpis(tiles) {
        var out = '<div class="rp-ig-kpis">', i;
        for (i = 0; i < tiles.length; i++) out += igTile(tiles[i]);
        return out + '</div>';
    }

    function igCard(o) {
        o = o || {};
        var col = o.color || IG_COL.gold;
        return '<section class="rp-ig-card' + (o.cls ? " " + o.cls : "") + '" style="--acc:' + col + '">'
            + '<header class="rp-ig-card-h"><span class="rp-ig-card-ic">' + rpIconSvg(o.icon || "chart") + '</span>'
            + '<h3 class="rp-ig-card-t">' + esc(tx(o.title)) + '</h3>'
            + (o.right ? '<span class="rp-ig-card-r">' + o.right + '</span>' : '')
            + '</header>'
            + '<div class="rp-ig-card-b">' + (o.body || '') + '</div></section>';
    }

    function igEmpty(icon, title, hint) {
        return '<div class="rp-ig-empty"><span class="rp-ig-empty-ic">' + rpIconSvg(icon || "spark") + '</span>'
            + '<b>' + esc(tx(title)) + '</b>'
            + (hint ? '<span class="rp-ig-empty-h">' + esc(tx(hint)) + '</span>' : '')
            + '</div>';
    }

    function igEmptyCard(icon, title, hint, color) {
        return '<section class="rp-ig-void" style="--acc:' + (color || IG_COL.gold) + '">'
            + '<div class="rp-ig-zero-art" aria-hidden="true"><span class="rp-ig-zero-ring r1"></span><span class="rp-ig-zero-ring r2"></span>'
            + '<span class="rp-ig-zero-ic">' + rpIconSvg(icon) + '</span></div>'
            + '<div class="rp-ig-zero-h">' + esc(tx(title)) + '</div>'
            + '<p class="rp-ig-zero-t">' + esc(tx(hint)) + '</p></section>';
    }

    function igFact(label, value) {
        return '<span class="rp-ig-fact"><i>' + esc(tx(label)) + '</i><b>' + esc(tx(value)) + '</b></span>';
    }

    function igFacts(list) {
        var out = '<div class="rp-ig-facts">', i;
        for (i = 0; i < (list || []).length; i++) out += igFact(list[i][0], list[i][1]);
        return out + '</div>';
    }

    /* Ряд усреднённых значений по отрезкам времени (чтобы длинный охват
       не превращался в сотни точек). getter(row) → число или null. */
    function igChunkSeries(rows, getter, maxN, mode) {
        var out = [], n = rows ? rows.length : 0;
        if (!n) return out;
        var size = Math.max(1, Math.ceil(n / Math.max(1, maxN)));
        for (var i = 0; i < n; i += size) {
            var s = 0, c = 0, end = Math.min(n, i + size), j;
            for (j = i; j < end; j++) {
                var v = getter(rows[j]);
                if (v === null || v === undefined || !isFinite(v)) continue;
                s += v; c++;
            }
            if (!c) continue;
            var val = mode === "sum" ? s : (s / c);
            out.push({ v: Math.round(val * 100) / 100, label: fmtDate(rows[i].iso) });
        }
        return out;
    }

    function igXLabels(points) {
        if (!points || !points.length) return [];
        if (points.length === 1) return [points[0].label];
        return [points[0].label, points[Math.floor((points.length - 1) / 2)].label, points[points.length - 1].label];
    }

    function igLine(points, color, aria, min, max, unit) {
        if (!points || !points.length) return "";
        return lineChart(points, { fill: true, color: color, min: min, max: max, unit: unit,
            aria: aria, labels: igXLabels(points), h: 118 });
    }

    function igBars(points, color, aria, unit) {
        if (!points || !points.length) return "";
        return barChart(points, { color: color, aria: aria, unit: unit, labels: igXLabels(points), h: 112 });
    }

    function igStatRow(valueHtml, caption, noteHtml, color) {
        return '<div class="rp-ig-stat" style="--acc:' + (color || IG_COL.gold) + '">'
            + '<span class="rp-ig-stat-v">' + valueHtml + '</span>'
            + '<span class="rp-ig-stat-k">' + esc(tx(caption)) + '</span>'
            + (noteHtml ? '<span class="rp-ig-stat-n">' + noteHtml + '</span>' : '')
            + '</div>';
    }

    /* Шапка: заголовок, подпись «ЗА ВСЁ ВРЕМЯ» и золотая hero-плитка. */
    function igHeader(r, d) {
        var has = !!r.hasData;
        var days = r.elapsedDays || r.days || 1;
        var pctAct = has ? (igPct(r.activeDays || 0, days) || 0) : 0;
        var eyebrow = has && r.from ? "ПУТЬ С " + fmtDateFull(r.from).toUpperCase() : "ПЕРВАЯ ЗАПИСЬ — НАЧАЛО ПУТИ";
        var unitTxt = has ? plural(r.activeDays || 0, "день с записями", "дня с записями", "дней с записями") : "дней с записями · старт сегодня";
        var chips = "";
        if ((d && d.streak) > 0) chips += '<span class="rp-ig-chip">' + rpIconSvg("flame") + '<span>Серия ' + d.streak + ' ' + plural(d.streak, "день", "дня", "дней") + '</span></span>';
        chips += '<span class="rp-ig-chip">' + rpIconSvg("star") + '<span>Уровень ' + r.xp.level + '</span></span>';
        chips += '<span class="rp-ig-chip">' + rpIconSvg("bolt") + '<span>' + esc(fmtNum(r.xp.total)) + ' XP</span></span>';
        return ''
            + '<div class="rp-head rp-ig-head">'
            + '<div class="rp-ig-headline">'
            + '<div><span class="rp-ig-kicker">ТВОЯ ЖИЗНЬ В ЦИФРАХ</span><span class="rp-ig-subtitle">все сферы жизни · только факты</span></div>'
            + '<span class="rp-ig-alltime">' + rpIconSvg("spark") + 'ЗА ВСЁ ВРЕМЯ</span>'
            + '</div>'
            + '<div class="rp-ig-hero">'
            + '<span class="rp-ig-hero-orb" aria-hidden="true"></span>'
            + '<div class="rp-ig-hero-row">'
            + '<div class="rp-ig-hero-main">'
            + '<span class="rp-ig-hero-eyebrow">' + esc(eyebrow) + '</span>'
            + '<div class="rp-ig-hero-num">' + esc(String(r.activeDays || 0)) + '<span>' + esc(unitTxt) + '</span></div>'
            + '</div>'
            + '<div class="rp-ig-hero-side">' + igRing(pctAct, pctAct + "%", IG_COL.gold, 78) + '<small>дней в ритме</small></div>'
            + '</div>'
            + '<div class="rp-ig-hero-chips">' + chips + '</div>'
            + '</div>'
            + '</div>';
    }

    function igPulse(r) {
        if (!r.hasData || !r.summary || !r.summary.length) return "";
        var cols = [IG_COL.gold, IG_COL.cyan, IG_COL.violet, IG_COL.green, IG_COL.orange];
        var rows = "", i;
        for (i = 0; i < r.summary.length; i++) rows += '<li style="--dot:' + cols[i % cols.length] + '"><span class="rp-ig-pulse-dot"></span><span>' + esc(r.summary[i]) + '</span></li>';
        return '<section class="rp-ig-pulse"><header class="rp-ig-pulse-h">' + rpIconSvg("spark") + '<span>ГЛАВНОЕ ЗА ВСЁ ВРЕМЯ</span></header><ul>' + rows + '</ul></section>';
    }

    function igRings(items) {
        if (!items || !items.length) return "";
        var out = '<div class="rp-ig-rings rp-n' + items.length + '">', i;
        for (i = 0; i < items.length; i++) {
            var it = items[i];
            out += '<div class="rp-ig-ringcell" style="--acc:' + it.color + '">' + igRing(it.pct, it.val, it.color, 86)
                + '<b>' + esc(it.title) + '</b><small>' + esc(it.sub || "") + '</small></div>';
        }
        return out + '</div>';
    }

    function igBalance(r, d) {
        var items = [];
        if (r.habits.days > 0) {
            var hp = igPct(r.habits.days, r.elapsedDays) || 0;
            items.push({ pct: hp, val: hp + "%", color: IG_COL.green, title: "Привычки", sub: r.habits.days + " из " + r.elapsedDays + " дн." });
        }
        if (d.goals.total > 0) {
            var gp = igPct(d.goals.done, d.goals.total) || 0;
            items.push({ pct: gp, val: gp + "%", color: IG_COL.violet, title: "Цели", sub: d.goals.done + " из " + d.goals.total });
        }
        if (r.money.savedPct !== null) {
            items.push({ pct: r.money.savedPct, val: r.money.savedPct + "%", color: IG_COL.cyan, title: "Сбережения", sub: "доля дохода" });
        }
        if (d.vocab.total > 0) {
            var vp = igPct(d.vocab.learned, d.vocab.total) || 0;
            items.push({ pct: vp, val: vp + "%", color: IG_COL.pink, title: "Слова", sub: d.vocab.learned + " из " + d.vocab.total });
        }
        if (!items.length) return "";
        return igRings(items.slice(0, 4));
    }

    function igDonut(cats, total, size) {
        size = size || 136;
        var rr = 40, C = 2 * Math.PI * rr;
        var out = '<div class="rp-ig-donut" style="width:' + size + 'px;height:' + size + 'px">'
            + '<svg viewBox="0 0 100 100" width="' + size + '" height="' + size + '" role="img" aria-label="Расходы по категориям">'
            + '<circle class="rp-ig-ring-track" cx="50" cy="50" r="' + rr + '" fill="none" stroke-width="11"></circle>';
        var acc = 0, i;
        for (i = 0; i < cats.length; i++) {
            var part = cats[i].amount / total;
            if (!(part > 0)) continue;
            var len = part * C;
            out += '<circle cx="50" cy="50" r="' + rr + '" fill="none" stroke="' + IG_PIE[i % IG_PIE.length] + '" stroke-width="11" stroke-dasharray="' + len.toFixed(2) + ' ' + (C - len).toFixed(2) + '" stroke-dashoffset="' + (-acc).toFixed(2) + '" transform="rotate(-90 50 50)"></circle>';
            acc += len;
        }
        out += '</svg><div class="rp-ig-donut-c"><b>' + esc(fmtNum(total)) + '</b><span>₽ · всего</span></div></div>';
        return out;
    }

    /* ---------- пустые состояния ---------- */

    function igZero() {
        var hints = [
            { icon: "smile", color: IG_COL.gold, t: "Настроение", d: "Линия средних и ритм по дням недели" },
            { icon: "wallet", color: IG_COL.cyan, t: "Финансы", d: "Кольцевая структура трат и динамика" },
            { icon: "heart", color: IG_COL.pink, t: "Здоровье", d: "Сон, вода, давление и вес на одном экране" }
        ];
        var out = '<section class="rp-ig-zero">'
            + '<div class="rp-ig-zero-art" aria-hidden="true"><span class="rp-ig-zero-ring r1"></span><span class="rp-ig-zero-ring r2"></span>'
            + '<span class="rp-ig-zero-ic">' + rpIconSvg("spark") + '</span></div>'
            + '<div class="rp-ig-zero-h">Здесь начнётся твоя история</div>'
            + '<p class="rp-ig-zero-t">Пока нет ни одной записи. Отметь настроение, привычку, сон или трату — и аналитика за всё время оживёт.</p>'
            + '</section><div class="rp-ig-hints">';
        for (var i = 0; i < hints.length; i++) {
            out += '<div class="rp-ig-hint" style="--acc:' + hints[i].color + '"><span class="rp-ig-hint-ic">' + rpIconSvg(hints[i].icon) + '</span>'
                + '<span><b>' + esc(hints[i].t) + '</b><small>' + esc(hints[i].d) + '</small></span></div>';
        }
        return out + '</div>';
    }

    /* ---------- ОБЗОР ---------- */

    function igHabitsCard(r, d) {
        if (!d.habits.length) {
            return igCard({ title: "ПРИВЫЧКИ", icon: "check", color: IG_COL.green,
                body: igEmpty("check", "Привычек пока нет", "Добавь привычку в разделе «Сегодня» — здесь появится, как она растёт.") });
        }
        var max = 0, i;
        for (i = 0; i < d.habits.length; i++) if (d.habits[i].count > max) max = d.habits[i].count;
        if (!max) {
            return igCard({ title: "ПРИВЫЧКИ", icon: "check", color: IG_COL.green,
                body: igEmpty("check", "Пока ни одной отметки", "Отметь привычку в разделе «Сегодня» — и здесь появится полоса её прогресса.") });
        }
        var rows = "";
        for (i = 0; i < d.habits.length && i < 6; i++) {
            var h = d.habits[i];
            var pct = Math.round((h.count / max) * 100);
            rows += '<div class="rp-ig-row"><div class="rp-ig-row-h"><span class="rp-ig-row-t">' + esc(h.name) + '</span><span class="rp-ig-row-v">' + h.count + ' ×</span></div>'
                + igBar(pct, i === 0 ? IG_COL.green : IG_COL.gold)
                + '<div class="rp-ig-row-s">' + esc(h.days + " " + plural(h.days, "день", "дня", "дней") + " с отметками") + '</div></div>';
        }
        var pctDays = igPct(r.habits.days, r.elapsedDays) || 0;
        var body = '<div class="rp-ig-split">'
            + '<div class="rp-ig-split-l">' + igRing(pctDays, pctDays + "%", IG_COL.green, 94) + '<small>дней с привычками</small></div>'
            + '<div class="rp-ig-split-r">' + rows + '</div></div>';
        return igCard({ title: "РИТМ ПРИВЫЧЕК", icon: "check", color: IG_COL.green,
            right: esc(r.habits.total + " " + plural(r.habits.total, "отметка", "отметки", "отметок")), body: body });
    }

    function igWeekdayCard(r) {
        var wb = weekdayBars(r);
        if (!wb.any) {
            return igCard({ title: "РИТМ НЕДЕЛИ", icon: "calendar", color: IG_COL.cyan,
                body: igEmpty("calendar", "Ритм недели пока не виден", "Отмечай настроение, сон или привычки несколько дней — и увидишь свои сильные дни.") });
        }
        var names = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];
        return igCard({ title: "РИТМ НЕДЕЛИ", icon: "calendar", color: IG_COL.cyan,
            body: barChart(wb.points, { color: IG_COL.cyan, aria: "Активность по дням недели", unit: "сигналов", labels: wb.labels, h: 112 })
                + '<div class="rp-ig-cap">Чаще всего записи появляются: <b>' + esc(names[wb.best] || "—") + '</b>. Высота столбика — среднее число отметок в такой день недели.</div>' });
    }

    function igActivityCard(r) {
        var apts = igChunkSeries(r.rows, function (x) { return signals(x); }, 40, "avg");
        var any = false, i;
        for (i = 0; i < apts.length; i++) if (apts[i].v > 0) { any = true; break; }
        if (!any) {
            return igCard({ title: "КАРТА АКТИВНОСТИ", icon: "pulse", color: IG_COL.orange,
                body: igEmpty("pulse", "Карта активности пустует", "Отмечай привычки, сон, настроение или траты — и здесь появятся твои активные дни.") });
        }
        var best = null;
        for (i = 0; i < r.rows.length; i++) {
            var sg = signals(r.rows[i]);
            if (sg > 0 && (!best || sg > best.n)) best = { iso: r.rows[i].iso, n: sg };
        }
        var facts = [];
        if (best) facts.push(["ЛУЧШИЙ ДЕНЬ", fmtDate(best.iso) + " · " + best.n + " " + plural(best.n, "сигнал", "сигнала", "сигналов")]);
        facts.push(["АКТИВНЫХ ДНЕЙ", (r.activeDays || 0) + " из " + r.elapsedDays]);
        return igCard({ title: "КАРТА АКТИВНОСТИ", icon: "pulse", color: IG_COL.orange,
            body: igBars(apts, IG_COL.orange, "Активность по времени", "сигналов") + igFacts(facts) });
    }

    function igSpheresCard(r, d) {
        var smax = 0, i;
        for (i = 0; i < d.spheres.length; i++) if (d.spheres[i].xp > smax) smax = d.spheres[i].xp;
        if (smax <= 0) return "";
        var cols = [IG_COL.gold, IG_COL.green, IG_COL.violet, IG_COL.cyan, IG_COL.pink];
        var rows = "";
        for (i = 0; i < d.spheres.length; i++) {
            var sp = d.spheres[i];
            rows += '<div class="rp-ig-row"><div class="rp-ig-row-h"><span class="rp-ig-row-t">' + esc(sp.label) + '</span><span class="rp-ig-row-v">' + esc(fmtNum(sp.xp)) + ' XP</span></div>'
                + igBar(Math.round((sp.xp / smax) * 100), cols[i % cols.length]) + '</div>';
        }
        return igCard({ title: "ОПЫТ ПО СФЕРАМ", icon: "star", color: IG_COL.violet,
            right: esc(fmtNum(r.xp.total) + " XP · ур. " + r.xp.level),
            body: '<div class="rp-ig-rows">' + rows + '</div>' });
    }

    function igOverview(r, d) {
        if (!r.hasData) return igZero();
        var out = igPulse(r);
        out += igKpis([
            { k: "Настроение", v: r.mood.avg !== null ? fmt1(r.mood.avg) : "—", unit: r.mood.avg !== null ? "из 10" : "", icon: "smile", color: IG_COL.pink,
              pct: r.mood.avg !== null ? r.mood.avg * 10 : null,
              note: r.mood.count ? r.mood.count + " " + plural(r.mood.count, "отметка", "отметки", "отметок") : "пока нет отметок" },
            { k: "Сон", v: r.sleep.avg !== null ? fmt1(r.sleep.avg) : "—", unit: r.sleep.avg !== null ? "ч в среднем" : "", icon: "moon", color: IG_COL.blue,
              pct: r.sleep.avg !== null ? Math.min(100, Math.round((r.sleep.avg / 8) * 100)) : null,
              note: r.sleep.count ? r.sleep.count + " " + plural(r.sleep.count, "ночь", "ночи", "ночей") + " · ориентир 8 ч" : "пока нет записей" },
            { k: "Привычки", v: String(r.habits.total), unit: plural(r.habits.total, "отметка", "отметки", "отметок"), icon: "check", color: IG_COL.green,
              pct: r.habits.days ? igPct(r.habits.days, r.elapsedDays) : null,
              note: r.habits.days ? r.habits.days + " " + plural(r.habits.days, "день", "дня", "дней") + " с отметками" : "пока нет отметок" },
            { k: "Активность", v: String(r.activeDays), unit: plural(r.activeDays, "день", "дня", "дней"), icon: "pulse", color: IG_COL.orange,
              pct: igPct(r.activeDays, r.elapsedDays),
              note: "из " + r.elapsedDays + " " + plural(r.elapsedDays, "дня", "дней", "дней") + " охвата" }
        ]);
        out += igBalance(r, d);
        var mpts = igChunkSeries(r.rows, function (x) { return x.mood; }, 36, "avg");
        out += igCard({ title: "НАСТРОЕНИЕ", icon: "smile", color: IG_COL.gold,
            right: r.mood.count ? esc(r.mood.count + " " + plural(r.mood.count, "отметка", "отметки", "отметок")) : "",
            body: mpts.length
                ? igStatRow(fmt1(r.mood.avg) + '<small>из 10</small>', "средний балл за всё время", "", IG_COL.gold)
                    + igLine(mpts, IG_COL.gold, "Настроение по времени", 1, 10, "из 10")
                : igEmpty("smile", "Настроение пока не отмечено", "Отметь настроение в разделе «Сегодня» — здесь появится линия твоего состояния.") });
        out += igHabitsCard(r, d);
        out += igWeekdayCard(r);
        out += igActivityCard(r);
        out += igSpheresCard(r, d);
        return out;
    }

    /* ---------- ЗДОРОВЬЕ ---------- */

    function igHealth(r, d) {
        var bp = bpStats(d);
        var wlog = d.weightLog || [];
        var curW = d.weight !== null ? d.weight : (wlog.length ? wlog[wlog.length - 1].kg : null);
        var quals = [], en = [], an = [], i;
        for (i = 0; i < d.sleeps.length; i++) if (d.sleeps[i].quality !== null) quals.push(d.sleeps[i].quality);
        for (i = 0; i < d.moodEntries.length; i++) {
            if (d.moodEntries[i].energy !== null) en.push(d.moodEntries[i].energy);
            if (d.moodEntries[i].anxiety !== null) an.push(d.moodEntries[i].anxiety);
        }
        var qavg = mean(quals), enAvg = mean(en), anAvg = mean(an);
        var any = r.mood.count || r.sleep.count || r.water.count || r.kcal.count || curW !== null || bp.bpCount || bp.pulseCount || r.symptoms.days || en.length || an.length;
        if (!any) {
            return igEmptyCard("heart", "Здоровье пока без цифр", "Запиши сон, воду, вес или давление в разделе «Здоровье» — и здесь появится инфографика за всё время.", IG_COL.green);
        }
        var out = igKpis([
            { k: "Сон", v: r.sleep.avg !== null ? fmt1(r.sleep.avg) : "—", unit: "ч в среднем", icon: "moon", color: IG_COL.blue,
              pct: r.sleep.avg !== null ? Math.min(100, Math.round((r.sleep.avg / 8) * 100)) : null,
              note: r.sleep.count ? r.sleep.count + " " + plural(r.sleep.count, "ночь", "ночи", "ночей") + " · ориентир 8 ч" : "пока нет записей" },
            { k: "Вода", v: r.water.avgMl !== null ? fmtNum(r.water.avgMl) : "—", unit: "мл в день", icon: "drop", color: IG_COL.cyan,
              pct: r.water.avgMl !== null ? Math.min(100, Math.round((r.water.avgMl / 2000) * 100)) : null,
              note: r.water.count ? "в среднем · ориентир 2 л" : "пока нет записей" },
            { k: "Калории", v: r.kcal.avg !== null ? fmtNum(r.kcal.avg) : "—", unit: "ккал в день", icon: "apple", color: IG_COL.orange,
              pct: null,
              note: r.kcal.count ? r.kcal.count + " " + plural(r.kcal.count, "день", "дня", "дней") + " с записями" : "пока нет записей" },
            { k: "Вес", v: curW !== null ? fmt1(curW) : "—", unit: curW !== null ? "кг" : "", icon: "scale", color: IG_COL.green,
              pct: null,
              note: d.bmi !== null ? "ИМТ " + fmt1(d.bmi) + " · " + bmiWord(d.bmi) : (curW !== null ? "ИМТ не рассчитан" : "пока нет замеров") }
        ]);

        if (r.sleep.count) {
            var slpts = igChunkSeries(r.rows, function (x) { return x.sleep; }, 36, "avg");
            out += igCard({ title: "СОН", icon: "moon", color: IG_COL.blue,
                body: igStatRow(fmt1(r.sleep.avg) + '<small>ч</small>', "в среднем за ночь", "", IG_COL.blue)
                    + igLine(slpts, IG_COL.blue, "Сон по времени", 0, undefined, "ч")
                    + igFacts([["НОЧЕЙ", String(r.sleep.count)], ["МИНИМУМ", fmt1(r.sleep.min) + " ч"], ["КАЧЕСТВО", qavg !== null ? fmt1(qavg) + " / 5" : "—"]]) });
        } else {
            out += igCard({ title: "СОН", icon: "moon", color: IG_COL.blue,
                body: igEmpty("moon", "Сон пока не отмечен", "Добавь ночной сон в разделе «Здоровье» — увидишь среднее и динамику.") });
        }

        var wpts = igChunkSeries(r.rows, function (x) { return x.water; }, 36, "avg");
        var kpts = igChunkSeries(r.rows, function (x) { return x.kcal; }, 36, "avg");
        if (wpts.length || kpts.length) {
            var fbody = "";
            if (wpts.length) fbody += '<div class="rp-ig-sub"><div class="rp-ig-sub-h"><span class="rp-ig-dot" style="background:var(--rp-cyan)"></span><span>Вода, мл в день</span><span class="rp-ig-sub-v">' + esc(fmtNum(r.water.avgMl)) + ' в среднем</span></div>' + igLine(wpts, IG_COL.cyan, "Вода по времени", 0, undefined, "мл") + '</div>';
            if (kpts.length) fbody += '<div class="rp-ig-sub' + (wpts.length ? " rp-ig-sub-b" : "") + '"><div class="rp-ig-sub-h"><span class="rp-ig-dot" style="background:var(--rp-orange)"></span><span>Калории, ккал в день</span><span class="rp-ig-sub-v">' + esc(fmtNum(r.kcal.avg)) + ' в среднем</span></div>' + igLine(kpts, IG_COL.orange, "Калории по времени", 0, undefined, "ккал") + '</div>';
            out += igCard({ title: "ВОДА И ПИТАНИЕ", icon: "apple", color: IG_COL.cyan, body: fbody });
        } else {
            out += igCard({ title: "ВОДА И ПИТАНИЕ", icon: "apple", color: IG_COL.cyan,
                body: igEmpty("drop", "Вода и калории пока не отмечены", "Записывай воду и питание в разделе «Здоровье» — здесь появятся линии динамики.") });
        }

        if (d.moodEntries.length && (en.length || an.length)) {
            var series = [];
            if (en.length) series.push({ points: d.moodEntries.map(function (e) { return { v: e.energy === null ? null : e.energy }; }), cls: "rp-s-energy" });
            if (an.length) series.push({ points: d.moodEntries.map(function (e) { return { v: e.anxiety === null ? null : e.anxiety }; }), cls: "rp-s-anxiety" });
            out += igCard({ title: "ЭНЕРГИЯ И ТРЕВОГА", icon: "bolt", color: IG_COL.violet,
                body: '<div class="rp-ig-legend"><span><i style="background:var(--rp-green)"></i>Энергия · ' + (enAvg !== null ? fmt1(enAvg) : "—") + ' из 5</span>'
                    + '<span><i style="background:var(--rp-pink)"></i>Тревога · ' + (anAvg !== null ? fmt1(anAvg) : "—") + ' из 5</span></div>'
                    + multiLineChart(series, { h: 118, aria: "Энергия и тревога" })
                    + '<div class="rp-ig-cap">Шкала от 1 до 5 · по ' + esc(d.moodEntries.length + " " + plural(d.moodEntries.length, "отметке", "отметкам", "отметкам")) + ' настроения.</div>' });
        } else if (r.mood.count) {
            out += igCard({ title: "ЭНЕРГИЯ И ТРЕВОГА", icon: "bolt", color: IG_COL.violet,
                body: igEmpty("bolt", "Энергия и тревога не отмечены", "При записи настроения добавь уровень энергии и тревоги — здесь появится их динамика.") });
        }

        if (curW !== null) {
            var wbody = igStatRow(fmt1(curW) + '<small>кг</small>', "текущий вес", d.bmi !== null ? "ИМТ " + fmt1(d.bmi) + " · " + bmiWord(d.bmi) : "", IG_COL.green);
            if (wlog.length) {
                var wpts2 = wlog.map(function (w) { return { v: w.kg, label: fmtDate(w.iso) }; });
                wbody += igLine(wpts2, IG_COL.green, "Вес по замерам", undefined, undefined, "кг");
            }
            if (d.weightGoal !== null) {
                var startW = wlog.length ? wlog[0].kg : curW;
                var gprog;
                if (Math.abs(startW - d.weightGoal) > 0.05) gprog = Math.max(0, Math.min(100, Math.round(((startW - curW) / (startW - d.weightGoal)) * 100)));
                else gprog = 100;
                wbody += '<div class="rp-ig-goal"><div class="rp-ig-row-h"><span class="rp-ig-row-t">Цель по весу</span><span class="rp-ig-row-v">' + esc(fmt1(d.weightGoal)) + ' кг</span></div>'
                    + igBar(gprog, IG_COL.green)
                    + '<div class="rp-ig-row-s">' + (gprog >= 100 ? "Цель достигнута — отличная работа." : "Пройдено " + gprog + "% пути" + (wlog.length ? " · старт " + fmt1(startW) + " кг" : "")) + '</div></div>';
            } else if (wlog.length) {
                wbody += '<div class="rp-ig-cap">Цель по весу не задана — добавь её в разделе «Здоровье».</div>';
            }
            out += igCard({ title: "ВЕС И ИМТ", icon: "scale", color: IG_COL.green, body: wbody });
        }

        if (bp.bpCount || bp.pulseCount) {
            var bpbody = "";
            if (bp.bpCount) {
                bpbody += '<div class="rp-ig-split"><div class="rp-ig-split-l"><div class="rp-ig-bpnum"><b>' + esc(String(bp.lastSys)) + '</b><i>/</i><b>' + esc(String(bp.lastDia)) + '</b><small>мм рт. ст.</small></div>'
                    + '<small>последний замер · ' + esc(fmtDate(bp.lastBpIso)) + '</small></div>'
                    + '<div class="rp-ig-split-r">' + igFacts([["СРЕДНЕЕ", bp.avgSys !== null ? fmt1(bp.avgSys) + "/" + fmt1(bp.avgDia) : "—"], ["ЗАМЕРОВ", String(bp.bpCount)]]) + '</div></div>';
                if (d.bp.length > 1) {
                    bpbody += multiLineChart([
                        { points: d.bp.map(function (b) { return { v: b.sys === null ? null : b.sys }; }), cls: "rp-s-sys" },
                        { points: d.bp.map(function (b) { return { v: b.dia === null ? null : b.dia }; }), cls: "rp-s-dia" }
                    ], { h: 112, aria: "Давление по замерам" });
                    bpbody += '<div class="rp-ig-legend"><span><i style="background:var(--rp-cyan)"></i>Верхнее</span><span><i style="background:var(--rp-violet)"></i>Нижнее</span></div>';
                }
            }
            if (bp.pulseCount) {
                bpbody += '<div class="rp-ig-goal"><div class="rp-ig-row-h"><span class="rp-ig-row-t">Пульс</span><span class="rp-ig-row-v">' + esc(String(bp.lastPulse)) + ' уд/мин</span></div>'
                    + '<div class="rp-ig-row-s">последний замер ' + esc(fmtDate(bp.lastPulseIso)) + (bp.avgPulse !== null ? " · в среднем " + fmt1(bp.avgPulse) : "") + ' · замеров: ' + bp.pulseCount + '</div></div>';
            }
            out += igCard({ title: "ДАВЛЕНИЕ И ПУЛЬС", icon: "heart", color: IG_COL.pink, body: bpbody });
        } else {
            out += igCard({ title: "ДАВЛЕНИЕ И ПУЛЬС", icon: "heart", color: IG_COL.pink,
                body: igEmpty("heart", "Замеров пока нет", "Добавь давление или пульс в разделе «Здоровье» — здесь появится динамика за всё время.") });
        }

        if (r.symptoms.days > 0) {
            var spct = igPct(r.symptoms.days, r.elapsedDays) || 0;
            out += igCard({ title: "СИМПТОМЫ", icon: "pulse", color: IG_COL.orange,
                body: igStatRow(String(r.symptoms.days) + '<small>' + plural(r.symptoms.days, "день", "дня", "дней") + '</small>', "с жалобами за всё время", "", IG_COL.orange)
                    + igBar(spct, IG_COL.orange)
                    + '<div class="rp-ig-cap">' + spct + '% дней охвата. Подробности по симптомам — в разделе «Здоровье».</div>' });
        }
        return out;
    }

    /* ---------- УЧЁБА ---------- */

    function igDiaryCard(d, color, title) {
        var dy = d.diary;
        if (!dy || !dy.count) {
            return igCard({ title: title || "ДНЕВНИК", icon: "notes", color: color || IG_COL.cyan,
                body: igEmpty("notes", "Дневник пока пуст", "Добавь запись в разделе «Дневник» — здесь появятся последние мысли и их настроение.") });
        }
        var dr = "", i;
        for (i = 0; i < dy.recent.length; i++) {
            var de = dy.recent[i];
            dr += '<div class="rp-ig-note"><div class="rp-ig-note-h"><span>' + esc(fmtDateFull(de.iso)) + '</span>'
                + (de.mood !== null ? '<i>настроение ' + de.mood + '/10</i>' : '') + '</div><p>' + esc(de.text || "Без текста") + '</p></div>';
        }
        return igCard({ title: title || "ДНЕВНИК", icon: "notes", color: color || IG_COL.cyan,
            right: esc(dy.count + " " + plural(dy.count, "запись", "записи", "записей")),
            body: '<div class="rp-ig-notes">' + dr + '</div>' + (dy.count > dy.recent.length ? '<div class="rp-ig-cap">Показаны последние ' + dy.recent.length + ' из ' + dy.count + '.</div>' : '') });
    }

    function igStudy(r, d) {
        var crs = d.courses.rows || [], v = d.vocab, rec = d.records, bk = d.books, dy = d.diary;
        var any = crs.length || v.total || v.said || rec.filled || rec.history || bk || dy.count || d.graphNotes || r.xp.total || r.xp.courses;
        if (!any) {
            return igEmptyCard("book", "Учёба ждёт первой отметки", "Пройди урок, добавь слово или запись в дневник — здесь появится учебный путь за всё время.", IG_COL.violet);
        }
        var out = igKpis([
            { k: "Слов выучено", v: v.total ? String(v.learned) : (v.said ? String(v.said) : "—"), unit: v.total ? "из " + v.total : (v.said ? "фраз сказано" : ""), icon: "book", color: IG_COL.violet,
              pct: v.total ? igPct(v.learned, v.total) : null,
              note: v.total ? (v.said ? "Сказано фраз: " + v.said : "Словарь наполняется") : "Словарь пока пуст" },
            { k: "Курсов пройдено", v: String(r.xp.courses), unit: plural(r.xp.courses, "курс", "курса", "курсов"), icon: "trophy", color: IG_COL.gold, pct: null,
              note: crs.length ? (d.courses.inProgress ? "В процессе: " + d.courses.inProgress : "Всего в каталоге: " + crs.length) : "Каталог курсов ещё не загружен" },
            { k: "Записей в дневнике", v: String(dy.count), unit: plural(dy.count, "запись", "записи", "записей"), icon: "notes", color: IG_COL.cyan, pct: null,
              note: dy.count ? "Самая свежая: " + fmtDate(dy.recent[0].iso) : "Дневник пока пуст" },
            { k: "Заметок в графе", v: String(d.graphNotes), unit: plural(d.graphNotes, "заметка", "заметки", "заметок"), icon: "graph", color: IG_COL.green, pct: null,
              note: d.graphNotes ? "Связи и идеи из заметок" : "Пока без заметок" }
        ]);

        var cs;
        if (crs.length) {
            var sum = 0, doneN = 0, i;
            for (i = 0; i < crs.length; i++) { sum += crs[i].pct; if (crs[i].isDone) doneN++; }
            var avgPct = Math.round(sum / crs.length);
            var crows = "", maxShow = 6;
            for (i = 0; i < crs.length && i < maxShow; i++) {
                var c = crs[i];
                crows += '<div class="rp-ig-row"><div class="rp-ig-row-h"><span class="rp-ig-row-t">' + (c.isDone ? "✓ " : "") + esc(c.title) + '</span><span class="rp-ig-row-v">' + c.pct + '%</span></div>'
                    + igBar(c.pct, c.isDone ? IG_COL.green : IG_COL.violet) + '</div>';
            }
            if (crs.length > maxShow) crows += '<div class="rp-ig-cap">…и ещё ' + (crs.length - maxShow) + ' ' + plural(crs.length - maxShow, "курс", "курса", "курсов") + ' в каталоге</div>';
            cs = '<div class="rp-ig-split"><div class="rp-ig-split-l">' + igRing(avgPct, avgPct + "%", IG_COL.violet, 94) + '<small>средний прогресс</small></div>'
                + '<div class="rp-ig-split-r">' + crows + '</div></div>'
                + '<div class="rp-ig-cap">Пройдено курсов: <b>' + doneN + ' из ' + crs.length + '</b>.</div>';
        } else {
            cs = igEmpty("book", "Курсы пока не начаты", "Открой курс в разделе «Учёба» — прогресс по урокам появится здесь.");
        }
        out += igCard({ title: "КУРСЫ И УРОКИ", icon: "book", color: IG_COL.violet, body: cs });

        if (v.total || v.said) {
            var vb = "";
            if (v.total) {
                var vpct = igPct(v.learned, v.total) || 0;
                vb += '<div class="rp-ig-split"><div class="rp-ig-split-l">' + igRing(vpct, vpct + "%", IG_COL.pink, 94) + '<small>словарный запас</small></div>'
                    + '<div class="rp-ig-split-r">' + igFacts([["ВЫУЧЕНО", v.learned + " из " + v.total], ["СКАЗАНО ФРАЗ", String(v.said)], ["СЕРИЯ РЕЧИ", v.streak + " " + plural(v.streak, "день", "дня", "дней")]]) + '</div></div>';
            } else {
                vb += igFacts([["СКАЗАНО ФРАЗ", String(v.said)], ["СЕРИЯ РЕЧИ", v.streak + " " + plural(v.streak, "день", "дня", "дней")]]);
            }
            out += igCard({ title: "СЛОВА И РЕЧЬ", icon: "bolt", color: IG_COL.pink, body: vb });
        }

        if (bk) {
            var bb = "";
            if (bk.total > 0) {
                var bpct = igPct(bk.read, bk.total) || 0;
                bb += '<div class="rp-ig-split"><div class="rp-ig-split-l">' + igRing(bpct, bpct + "%", IG_COL.gold, 94) + '<small>полка прочитана</small></div>'
                    + '<div class="rp-ig-split-r">' + igFacts([["ПРОЧИТАНО", bk.read + " из " + bk.total], ["ЗАМЕТОК", String(bk.notes)], ["ЗАПИСЕЙ", String(bk.logs)]])
                    + (bk.goal !== null && bk.goal > 0 ? '<div class="rp-ig-goal"><div class="rp-ig-row-h"><span class="rp-ig-row-t">Цель по книгам</span><span class="rp-ig-row-v">' + bk.read + ' / ' + bk.goal + '</span></div>' + igBar(igPct(bk.read, bk.goal) || 0, IG_COL.gold) + '</div>' : "")
                    + '</div></div>';
            } else {
                bb += igFacts([["КНИГ", "0"], ["ЗАМЕТОК", String(bk.notes)], ["ЗАПИСЕЙ", String(bk.logs)]])
                    + '<div class="rp-ig-cap">Добавь первую книгу в разделе «Книги» — и здесь появится прогресс чтения.</div>';
            }
            out += igCard({ title: "КНИГИ", icon: "book", color: IG_COL.gold, body: bb });
        } else {
            out += igCard({ title: "КНИГИ", icon: "book", color: IG_COL.gold,
                body: igEmpty("book", "Книжная полка пуста", "Добавь книгу и отмечай прочитанное в разделе «Книги» — увидишь прогресс здесь.") });
        }

        if (dy.count) out += igDiaryCard(d, IG_COL.cyan);

        if (rec.filled || rec.history) {
            out += igCard({ title: "РЕКОРДЫ", icon: "trophy", color: IG_COL.gold,
                body: igFacts([["ЗАПОЛНЕНО ПОКАЗАТЕЛЕЙ", String(rec.filled)], ["ЗАПИСЕЙ В ИСТОРИИ", String(rec.history)]]) });
        }
        return out;
    }

    /* ---------- ДЕНЬГИ ---------- */

    function igMoney(r, d) {
        var m = r.money;
        if (!(m.expense > 0 || m.income > 0)) {
            return igEmptyCard("wallet", "Финансы пока без операций", "Добавь первый расход или доход в разделе «Деньги» — здесь появятся структура трат и динамика за всё время.", IG_COL.cyan);
        }
        var days = r.elapsedDays || 1;
        var perDay = m.expense / days;
        var out = "";
        var totalFlow = m.income + m.expense;
        var inW = totalFlow > 0 ? Math.round((m.income / totalFlow) * 100) : 0;
        var diff = m.income - m.expense;
        var flow = '<div class="rp-ig-flow-cols">'
            + '<div class="rp-ig-flow-col"><i class="rp-ig-flow-dot" style="background:var(--rp-green)"></i><span>ПРИШЛО</span><b>' + esc(money(m.income)) + '</b></div>'
            + '<div class="rp-ig-flow-col"><i class="rp-ig-flow-dot" style="background:var(--rp-orange)"></i><span>УШЛО</span><b>' + esc(money(m.expense)) + '</b></div>'
            + '</div>'
            + '<div class="rp-ig-flowbar"><i style="width:' + inW + '%;background:var(--rp-green)"></i><i style="width:' + (100 - inW) + '%;background:var(--rp-orange)"></i></div>'
            + '<div class="rp-ig-flow-foot"><span>Разница: <b class="' + (diff > 0 ? "rp-ig-up" : (diff < 0 ? "rp-ig-down" : "")) + '">' + esc((diff > 0 ? "+" : "") + money(diff)) + '</b></span>'
            + '<span>Сбережения: <b>' + (m.savedPct !== null ? m.savedPct + "%" : "—") + '</b></span></div>';
        out += igCard({ title: "ДЕНЕЖНЫЙ ПОТОК", icon: "wallet", color: IG_COL.gold, body: flow });
        out += igKpis([
            { k: "Расходы", v: money(m.expense), icon: "wallet", color: IG_COL.orange, pct: null, note: "за всё время · в среднем " + money(Math.round(perDay)) + " в день" },
            { k: "Доходы", v: money(m.income), icon: "coins", color: IG_COL.green, pct: null, note: m.income > 0 ? "за всё время" : "доходы не отмечены" },
            { k: "Отложено", v: m.savedPct !== null ? m.savedPct + "%" : "—", unit: m.savedPct !== null ? "от дохода" : "", icon: "percent", color: IG_COL.cyan,
              pct: m.savedPct !== null ? m.savedPct : null,
              note: m.savedPct !== null ? "доля дохода, которая осталась" : "появится, когда будет доход" },
            { k: "В среднем в день", v: money(Math.round(perDay)), icon: "clock", color: IG_COL.violet, pct: null, note: "траты за " + days + " " + plural(days, "день", "дня", "дней") + " охвата" }
        ]);

        if (m.byCat && m.byCat.length) {
            var legend = "", i;
            for (i = 0; i < m.byCat.length; i++) {
                var ct = m.byCat[i];
                var pc = m.expense > 0 ? Math.round((ct.amount / m.expense) * 100) : 0;
                legend += '<li style="--dot:' + IG_PIE[i % IG_PIE.length] + '"><i></i><span class="rp-ig-lg-n">' + esc(catName(ct.cat)) + '</span>'
                    + '<span class="rp-ig-lg-v">' + esc(money(ct.amount)) + '</span><span class="rp-ig-lg-p">' + pc + '%</span></li>';
            }
            out += igCard({ title: "СТРУКТУРА РАСХОДОВ", icon: "chart", color: IG_COL.violet,
                body: '<div class="rp-ig-donutwrap">' + igDonut(m.byCat, m.expense, 136) + '<ul class="rp-ig-legend-list">' + legend + '</ul></div>' });
        }

        var spts = igChunkSeries(r.rows, function (x) { return x.spent; }, 30, "sum");
        var anySpent = false, j;
        for (j = 0; j < spts.length; j++) if (spts[j].v > 0) { anySpent = true; break; }
        if (anySpent) {
            out += igCard({ title: "ТРАТЫ ПО ВРЕМЕНИ", icon: "chart", color: IG_COL.orange,
                body: igBars(spts, IG_COL.orange, "Траты по времени", "₽")
                    + '<div class="rp-ig-cap">Сумма расходов на каждом отрезке времени. Столбик — сколько потрачено, подсказка с датой — при наведении.</div>' });
        }
        return out;
    }

    /* ---------- РИТУАЛЫ ---------- */

    function igRituals(r, d) {
        var g = d.goals, dy = d.diary, rec = d.records, hb = d.habits;
        var any = r.habits.days || hb.length || g.total || dy.count || rec.filled || rec.history || d.streak;
        if (!any) {
            return igEmptyCard("spark", "Ритуалы ещё не начаты", "Отмечай привычки и цели — здесь появится твой ежедневный ритм и прогресс за всё время.", IG_COL.orange);
        }
        var out = igKpis([
            { k: "Серия", v: String(d.streak), unit: plural(d.streak, "день", "дня", "дней") + " подряд", icon: "flame", color: IG_COL.orange, pct: null,
              note: d.streak > 0 ? "Так держать!" : "Отметь привычку сегодня" },
            { k: "Отметок привычек", v: String(r.habits.total), unit: plural(r.habits.total, "отметка", "отметки", "отметок"), icon: "check", color: IG_COL.green,
              pct: igPct(r.habits.days, r.elapsedDays),
              note: r.habits.days ? r.habits.days + " " + plural(r.habits.days, "день", "дня", "дней") + " с привычками" : "пока ни одной отметки" },
            { k: "Цели", v: g.total ? String(g.done) : "—", unit: g.total ? "из " + g.total + " " + plural(g.total, "цели", "целей", "целей") : "целей нет", icon: "target", color: IG_COL.violet,
              pct: igPct(g.done, g.total),
              note: g.total ? "выполнено " + (igPct(g.done, g.total) || 0) + "%" : "добавь цель в разделе «Цели»" },
            { k: "Записей в дневнике", v: String(dy.count), unit: plural(dy.count, "запись", "записи", "записей"), icon: "notes", color: IG_COL.cyan, pct: null,
              note: dy.count ? "последняя: " + fmtDate(dy.recent[0].iso) : "дневник пока пуст" }
        ]);
        out += igHabitsCard(r, d);

        if (g.total) {
            var gpct = igPct(g.done, g.total) || 0, glist = "", i;
            for (i = 0; i < g.list.length && i < 10; i++) {
                var gg = g.list[i];
                glist += '<div class="rp-ig-goalitem' + (gg.done ? " is-done" : "") + '"><span class="rp-ig-goalmark">' + (gg.done ? rpIconSvg("check") : "") + '</span>'
                    + '<span class="rp-ig-goalt">' + esc(gg.title) + '</span>' + (gg.horizon ? '<i>' + esc(gg.horizon) + '</i>' : '') + '</div>';
            }
            if (g.list.length > 10) glist += '<div class="rp-ig-cap">…и ещё ' + (g.list.length - 10) + ' ' + plural(g.list.length - 10, "цель", "цели", "целей") + '</div>';
            out += igCard({ title: "ЦЕЛИ", icon: "target", color: IG_COL.violet,
                right: esc(g.done + " из " + g.total + " выполнено"),
                body: '<div class="rp-ig-split"><div class="rp-ig-split-l">' + igRing(gpct, gpct + "%", IG_COL.violet, 94) + '<small>целей выполнено</small></div>'
                    + '<div class="rp-ig-split-r rp-ig-goals">' + glist + '</div></div>' });
        } else {
            out += igCard({ title: "ЦЕЛИ", icon: "target", color: IG_COL.violet,
                body: igEmpty("target", "Целей пока нет", "Запиши цель в разделе «Цели» — здесь появится прогресс и полосы выполнения.") });
        }

        if (dy.count) out += igDiaryCard(d, IG_COL.cyan);

        if (rec.filled || rec.history) {
            out += igCard({ title: "РЕКОРДЫ", icon: "trophy", color: IG_COL.gold,
                body: igFacts([["ЗАПОЛНЕНО ПОКАЗАТЕЛЕЙ", String(rec.filled)], ["ЗАПИСЕЙ В ИСТОРИИ", String(rec.history)]]) });
        }
        return out;
    }

    /* ---------- ОТНОШЕНИЯ ---------- */

    function igRelations(r, d) {
        var rel = d.rel || {};
        var any = rel.paired || rel.tasksTotal || rel.notes || rel.drawn || rel.cares || rel.impulses || rel.dates || rel.mood || rel.start;
        if (!any) {
            return igEmptyCard("heart", "Отношения пока только в планах", "Пригласи партнёра в разделе «Отношения» — здесь появится ваш общий уровень, задачи, забота и тёплые моменты.", IG_COL.pink);
        }
        var out = "";
        if (rel.paired) {
            var per = rel.per > 0 ? rel.per : 300;
            var rpct = igPct(rel.into, per) || 0;
            out += igCard({ title: "УРОВЕНЬ ПАРЫ", icon: "heart", color: IG_COL.pink,
                body: '<div class="rp-ig-split"><div class="rp-ig-split-l">' + igRing(rpct, String(rel.level !== null ? rel.level : 1), IG_COL.pink, 100, "уровень") + '<small>общий путь</small></div>'
                    + '<div class="rp-ig-split-r">' + igStatRow(esc(fmtNum(rel.xp)) + '<small>XP</small>', "общий опыт пары", "", IG_COL.pink)
                    + igBar(rpct, IG_COL.pink)
                    + '<div class="rp-ig-cap">До следующего уровня: <b>' + esc(fmtNum(rel.toNext)) + ' XP</b> · ' + esc(fmtNum(rel.into)) + ' из ' + esc(fmtNum(per)) + '</div>'
                    + (rel.start ? '<div class="rp-ig-cap">Вместе с ' + esc(fmtDateFull(rel.start)) + '</div>' : '')
                    + (rel.mood ? '<div class="rp-ig-cap">Настроение пары: <b>' + esc(rel.mood) + '</b></div>' : '')
                    + '</div></div>' });
        } else {
            out += igCard({ title: "ОБЩИЙ ПУТЬ", icon: "people", color: IG_COL.pink,
                body: igEmpty("heart", "Пара пока не связана", "Когда партнёр присоединится, здесь появятся общий уровень, XP и совместные задачи.") });
        }
        var tot = rel.notes + rel.drawn;
        out += igKpis([
            { k: "Задачи пары", v: rel.tasksTotal ? rel.tasksDone + " / " + rel.tasksTotal : "—", unit: rel.tasksTotal ? "выполнено" : "задач нет", icon: "check", color: IG_COL.green,
              pct: igPct(rel.tasksDone, rel.tasksTotal),
              note: rel.tasksTotal ? (igPct(rel.tasksDone, rel.tasksTotal) || 0) + "% выполнения" : "появятся в разделе «Отношения»" },
            { k: "Заметки и рисунки", v: String(tot), unit: plural(tot, "штука", "штуки", "штук"), icon: "notes", color: IG_COL.violet, pct: null,
              note: "Заметок: " + rel.notes + " · рисунков: " + rel.drawn },
            { k: "Забота", v: String(rel.cares), unit: plural(rel.cares, "проявление", "проявления", "проявлений"), icon: "heart", color: IG_COL.pink, pct: null,
              note: rel.impulses ? "Сдержано импульсов: " + rel.impulses : "Тёплые шаги друг к другу" },
            { k: "Свидания", v: String(rel.dates), unit: plural(rel.dates, "встреча", "встречи", "встреч"), icon: "spark", color: IG_COL.orange, pct: null,
              note: rel.dates ? "Тёплые моменты вместе" : "Пора запланировать свидание" }
        ]);
        var bars = [
            { t: "Задачи выполнены", v: rel.tasksDone, c: IG_COL.green, u: "шт." },
            { t: "Заметки", v: rel.notes, c: IG_COL.violet, u: "шт." },
            { t: "Рисунки", v: rel.drawn, c: IG_COL.pink, u: "шт." },
            { t: "Проявления заботы", v: rel.cares, c: IG_COL.gold, u: "раз" },
            { t: "Свидания", v: rel.dates, c: IG_COL.orange, u: "раз" },
            { t: "Сдержанные импульсы", v: rel.impulses, c: IG_COL.cyan, u: "раз" }
        ];
        var bmax = 0, brow = "", i;
        for (i = 0; i < bars.length; i++) if (bars[i].v > bmax) bmax = bars[i].v;
        if (bmax > 0) {
            for (i = 0; i < bars.length; i++) {
                if (!(bars[i].v > 0)) continue;
                brow += '<div class="rp-ig-row"><div class="rp-ig-row-h"><span class="rp-ig-row-t">' + esc(bars[i].t) + '</span><span class="rp-ig-row-v">' + esc(fmtNum(bars[i].v)) + ' ' + bars[i].u + '</span></div>'
                    + igBar(Math.round((bars[i].v / bmax) * 100), bars[i].c) + '</div>';
            }
            out += igCard({ title: "ВАШИ МОМЕНТЫ ВМЕСТЕ", icon: "spark", color: IG_COL.pink, body: '<div class="rp-ig-rows">' + brow + '</div>' });
        }
        return out;
    }

    /* =================================================================
       5.3. CSS ИНФОГРАФИКИ (подключается в конец css())
       ================================================================= */
    var IG_CSS = `
#reports-panel.rp-info{padding-bottom:30px;}
#reports-panel.rp-info .rp-ig-head{margin:2px 2px 12px;display:block;}
#reports-panel.rp-info .rp-ig-headline{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:11px;}
#reports-panel.rp-info .rp-ig-kicker{display:inline-flex;align-items:center;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:11px;font-weight:700;letter-spacing:.14em;line-height:1.2;color:var(--rp-amber);}
#reports-panel.rp-info .rp-ig-kicker::before{content:'';flex:0 0 auto;width:6px;height:6px;margin-right:8px;border-radius:50%;background:var(--rp-amber);box-shadow:0 0 10px rgba(42,38,32,.6);}
#reports-panel.rp-info .rp-ig-subtitle{display:block;margin:4px 0 0 14px;font-size:10px;line-height:1.3;letter-spacing:.02em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-alltime{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:0 11px;border-radius:999px;border:1px solid rgba(42,38,32,.34);background:linear-gradient(180deg,rgba(42,38,32,.18),rgba(42,38,32,.05));color:var(--rp-amber-bright);font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8.5px;font-weight:700;letter-spacing:.12em;line-height:1;white-space:nowrap;box-shadow:0 0 22px rgba(42,38,32,.14),inset 0 1px 0 rgba(28,26,22,.06);}
#reports-panel.rp-info .rp-ig-alltime .rp-ic{width:11px;height:11px;color:var(--rp-amber);filter:drop-shadow(0 0 5px rgba(42,38,32,.6));}
#reports-panel.rp-info .rp-ig-hero{position:relative;overflow:hidden;border-radius:24px;padding:16px 16px 14px;border:1px solid rgba(42,38,32,.28);background:radial-gradient(120% 140% at 100% 0%,rgba(42,38,32,.24),transparent 55%),radial-gradient(90% 120% at 0% 100%,rgba(42,38,32,.14),transparent 60%),linear-gradient(150deg,#e9e2d5 0%,#f1ebe0 48%,#f8f4eb 100%);box-shadow:0 18px 42px rgba(248,244,235,.42),inset 0 1px 0 rgba(28,26,22,.06);}
#reports-panel.rp-info .rp-ig-hero-orb{position:absolute;right:-30px;top:-40px;width:160px;height:160px;border-radius:50%;background:radial-gradient(circle,rgba(42,38,32,.35),rgba(42,38,32,0) 65%);filter:blur(6px);pointer-events:none;}
#reports-panel.rp-info .rp-ig-hero-row{position:relative;display:flex;align-items:center;justify-content:space-between;gap:12px;}
#reports-panel.rp-info .rp-ig-hero-main{flex:1 1 auto;min-width:0;}
#reports-panel.rp-info .rp-ig-hero-eyebrow{display:block;margin-bottom:5px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8.5px;font-weight:600;letter-spacing:.14em;line-height:1.35;text-transform:uppercase;color:rgba(42,38,32,.58);}
#reports-panel.rp-info .rp-ig-hero-num{display:flex;align-items:baseline;flex-wrap:wrap;gap:0 8px;font-size:clamp(40px,12vw,52px);font-weight:800;line-height:.95;letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:var(--ink);text-shadow:0 0 28px rgba(42,38,32,.35);}
#reports-panel.rp-info .rp-ig-hero-num span{font-size:11px;font-weight:600;letter-spacing:.01em;line-height:1.3;color:rgba(42,38,32,.62);text-shadow:none;}
#reports-panel.rp-info .rp-ig-hero-side{position:relative;flex:0 0 auto;display:flex;flex-direction:column;align-items:center;gap:6px;}
#reports-panel.rp-info .rp-ig-hero-side small{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:7.5px;font-weight:600;letter-spacing:.1em;line-height:1.2;text-transform:uppercase;color:rgba(42,38,32,.55);white-space:nowrap;}
#reports-panel.rp-info .rp-ig-hero .rp-ig-ring-track{stroke:rgba(28,26,22,.1);}
#reports-panel.rp-info .rp-ig-hero .rp-ig-ring-c b{color:var(--ink);text-shadow:0 0 16px rgba(42,38,32,.4);}
#reports-panel.rp-info .rp-ig-hero-chips{position:relative;display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;}
#reports-panel.rp-info .rp-ig-chip{display:inline-flex;align-items:center;gap:5px;min-height:24px;padding:0 9px;border-radius:999px;background:rgba(28,26,22,.055);border:1px solid rgba(28,26,22,.075);font-size:9.5px;font-weight:600;line-height:1;color:rgba(42,38,32,.88);white-space:nowrap;}
#reports-panel.rp-info .rp-ig-chip .rp-ic{width:11px;height:11px;color:var(--ink);}
#reports-panel.rp-info .rp-ig-pulse{margin-bottom:12px;padding:12px 13px 11px;border-radius:18px;border:1px solid var(--rp-line);background:linear-gradient(180deg,rgba(42,38,32,.07),rgba(42,38,32,.015)),var(--rp-card-bg);}
#reports-panel.rp-info .rp-ig-pulse-h{display:flex;align-items:center;gap:7px;margin-bottom:8px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8.5px;font-weight:700;letter-spacing:.14em;color:var(--rp-amber);}
#reports-panel.rp-info .rp-ig-pulse-h .rp-ic{width:12px;height:12px;}
#reports-panel.rp-info .rp-ig-pulse ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;}
#reports-panel.rp-info .rp-ig-pulse li{display:flex;align-items:flex-start;gap:8px;font-size:11.5px;line-height:1.45;color:var(--rp-text);}
#reports-panel.rp-info .rp-ig-pulse-dot{flex:0 0 auto;width:5px;height:5px;margin-top:5px;border-radius:50%;background:var(--dot,var(--rp-amber));box-shadow:0 0 8px var(--dot,var(--rp-amber));}
#reports-panel.rp-info .rp-tabs{margin:0 -4px 12px;}
#reports-panel.rp-info .rp-tab{background:var(--rp-chip);border-color:var(--rp-line);}
#reports-panel.rp-info .rp-tab.on{background:linear-gradient(135deg,rgba(42,38,32,.24),rgba(42,38,32,.08));color:var(--rp-amber-bright);border-color:rgba(42,38,32,.5);}
#reports-panel.rp-info .rp-ig-kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin-bottom:12px;}
#reports-panel.rp-info .rp-ig-tile{position:relative;display:flex;flex-direction:column;min-width:0;padding:12px 13px 12px;border-radius:18px;border:1px solid var(--rp-line);background:var(--rp-card-bg);box-shadow:var(--rp-shadow-sm);overflow:hidden;}
#reports-panel.rp-info .rp-ig-tile::before{content:'';position:absolute;right:-26px;top:-34px;width:96px;height:96px;border-radius:50%;background:radial-gradient(circle,rgba(42,38,32,.15),rgba(42,38,32,0) 68%);pointer-events:none;}
#reports-panel.rp-info .rp-ig-tile-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;}
#reports-panel.rp-info .rp-ig-tile-ic{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:10px;background:var(--rp-chip-strong);color:var(--acc,var(--rp-amber));box-shadow:inset 0 0 0 1px var(--rp-line),0 0 16px -4px var(--acc,var(--rp-amber));}
#reports-panel.rp-info .rp-ig-tile-ic .rp-ic{width:15px;height:15px;}
#reports-panel.rp-info .rp-ig-tile-k{margin-bottom:5px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8.5px;font-weight:600;letter-spacing:.11em;line-height:1.3;text-transform:uppercase;color:var(--rp-ash);overflow-wrap:anywhere;}
#reports-panel.rp-info .rp-ig-tile-v{display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 5px;min-width:0;font-size:clamp(19px,5.2vw,25px);font-weight:800;letter-spacing:-.02em;line-height:1.05;color:var(--rp-text);font-variant-numeric:tabular-nums;overflow-wrap:anywhere;}
#reports-panel.rp-info .rp-ig-tile-v small{font-size:10px;font-weight:600;letter-spacing:0;line-height:1.25;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-tile-n{margin-top:7px;font-size:9.5px;line-height:1.4;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-bar{display:block;height:4px;margin-top:8px;border-radius:99px;background:var(--rp-track);overflow:hidden;}
#reports-panel.rp-info .rp-ig-bar > i{display:block;height:100%;min-width:2px;border-radius:inherit;background:var(--acc,var(--rp-amber));box-shadow:0 0 10px -1px var(--acc,var(--rp-amber));}
#reports-panel.rp-info .rp-ig-ring{position:relative;display:inline-block;flex:0 0 auto;line-height:1;}
#reports-panel.rp-info .rp-ig-ring svg{display:block;}
#reports-panel.rp-info .rp-ig-ring-track{stroke:var(--rp-track);}
#reports-panel.rp-info .rp-ig-ring-c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;text-align:center;pointer-events:none;}
#reports-panel.rp-info .rp-ig-ring-c b{font-weight:800;line-height:1.05;letter-spacing:-.01em;color:var(--rp-text);font-variant-numeric:tabular-nums;}
#reports-panel.rp-info .rp-ig-ring-c span{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:7px;font-weight:600;letter-spacing:.06em;line-height:1.2;text-transform:uppercase;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-rings{display:grid;grid-template-columns:repeat(auto-fit,minmax(86px,1fr));gap:10px 6px;margin-bottom:12px;padding:14px 10px 12px;border-radius:20px;border:1px solid var(--rp-line);background:var(--rp-card-bg);box-shadow:var(--rp-shadow-sm);}
#reports-panel.rp-info .rp-ig-rings.rp-n4{grid-template-columns:repeat(2,minmax(0,1fr));}
#reports-panel.rp-info .rp-ig-ringcell{display:flex;flex-direction:column;align-items:center;gap:5px;min-width:0;text-align:center;}
#reports-panel.rp-info .rp-ig-ringcell b{font-size:9.5px;font-weight:700;letter-spacing:.02em;line-height:1.25;color:var(--rp-text);}
#reports-panel.rp-info .rp-ig-ringcell small{font-size:8.5px;line-height:1.3;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-card{position:relative;margin-bottom:11px;border-radius:20px;border:1px solid var(--rp-line);background:var(--rp-card-bg);box-shadow:var(--rp-shadow-sm);overflow:hidden;}
#reports-panel.rp-info .rp-ig-card::before{content:'';position:absolute;left:0;right:0;top:0;height:1px;pointer-events:none;background:linear-gradient(90deg,transparent,rgba(28,26,22,.14) 30%,rgba(28,26,22,.14) 70%,transparent);}
#reports-panel.rp-info .rp-ig-card-h{display:flex;align-items:center;gap:8px;padding:13px 14px 0;}
#reports-panel.rp-info .rp-ig-card-ic{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:9px;background:var(--rp-chip-strong);color:var(--acc,var(--rp-amber));box-shadow:inset 0 0 0 1px var(--rp-line),0 0 14px -6px var(--acc,var(--rp-amber));}
#reports-panel.rp-info .rp-ig-card-ic .rp-ic{width:14px;height:14px;}
#reports-panel.rp-info .rp-ig-card-t{flex:1 1 auto;min-width:0;margin:0;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9.5px;font-weight:700;letter-spacing:.12em;line-height:1.35;text-transform:uppercase;color:var(--rp-amber-bright);}
#reports-panel.rp-info .rp-ig-card-r{flex:0 0 auto;max-width:52%;font-size:9px;line-height:1.3;color:var(--rp-ash);text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
#reports-panel.rp-info .rp-ig-card-b{min-width:0;padding:11px 14px 14px;}
#reports-panel.rp-info .rp-ig-stat{display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 8px;margin-bottom:6px;}
#reports-panel.rp-info .rp-ig-stat-v{font-size:clamp(24px,7vw,32px);font-weight:800;letter-spacing:-.02em;line-height:1.05;color:var(--rp-text);font-variant-numeric:tabular-nums;}
#reports-panel.rp-info .rp-ig-stat-v small{margin-left:3px;font-size:.42em;font-weight:600;letter-spacing:0;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-stat-k{font-size:10.5px;line-height:1.35;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-stat-n{flex:1 1 100%;font-size:10px;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-card .rp-line{width:100%;height:auto;margin-top:2px;}
#reports-panel.rp-info .rp-ig-card .rp-bars{width:100%;height:auto;margin-top:4px;}
#reports-panel.rp-info .rp-ig-card .rp-bars-x{display:flex;justify-content:space-between;gap:4px;margin-top:4px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8px;letter-spacing:.04em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-card .rp-bars-x span{flex:1 1 0;min-width:0;text-align:center;}
#reports-panel.rp-info .rp-ig-card .rp-bars-x span:first-child{text-align:left;}
#reports-panel.rp-info .rp-ig-card .rp-bars-x span:last-child{text-align:right;}
#reports-panel.rp-info .rp-ig-cap{margin-top:8px;font-size:9.5px;line-height:1.5;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-cap b{font-weight:600;color:var(--rp-text);}
#reports-panel.rp-info .rp-ig-legend{display:flex;flex-wrap:wrap;gap:5px 12px;margin-bottom:3px;font-size:9.5px;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-legend span{display:inline-flex;align-items:center;gap:5px;}
#reports-panel.rp-info .rp-ig-legend i{display:inline-block;width:7px;height:7px;border-radius:50%;}
#reports-panel.rp-info .rp-ig-facts{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px;}
#reports-panel.rp-info .rp-ig-fact{display:flex;flex-direction:column;gap:3px;flex:1 1 auto;min-width:74px;padding:7px 9px;border-radius:12px;background:var(--rp-chip);border:1px solid var(--rp-line);}
#reports-panel.rp-info .rp-ig-fact i{font-style:normal;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:7px;font-weight:600;letter-spacing:.1em;line-height:1.3;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-fact b{font-size:11px;font-weight:700;line-height:1.25;color:var(--rp-text);}
#reports-panel.rp-info .rp-ig-split{display:flex;align-items:center;gap:12px;min-width:0;}
#reports-panel.rp-info .rp-ig-split-l{flex:0 0 auto;display:flex;flex-direction:column;align-items:center;gap:5px;text-align:center;}
#reports-panel.rp-info .rp-ig-split-l > small{max-width:104px;font-size:8.5px;line-height:1.3;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-split-r{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:8px;}
#reports-panel.rp-info .rp-ig-rows{display:flex;flex-direction:column;gap:9px;}
#reports-panel.rp-info .rp-ig-guards{display:flex;flex-direction:column;gap:7px;}
#reports-panel.rp-info .rp-ig-goals{display:flex;flex-direction:column;gap:7px;}
#reports-panel.rp-info .rp-ig-row{min-width:0;}
#reports-panel.rp-info .rp-ig-row-h{display:flex;align-items:baseline;justify-content:space-between;gap:8px;min-width:0;}
#reports-panel.rp-info .rp-ig-row-t{flex:1 1 auto;min-width:0;font-size:11px;font-weight:600;line-height:1.35;color:var(--rp-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#reports-panel.rp-info .rp-ig-row-v{flex:0 0 auto;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9.5px;font-weight:600;color:var(--rp-ash);white-space:nowrap;}
#reports-panel.rp-info .rp-ig-row-s{margin-top:4px;font-size:9px;line-height:1.35;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-row .rp-ig-bar{margin-top:5px;height:5px;}
#reports-panel.rp-info .rp-ig-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-height:132px;padding:16px 12px;text-align:center;}
#reports-panel.rp-info .rp-ig-empty-ic{display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;margin-bottom:4px;border-radius:13px;background:var(--rp-chip-strong);color:var(--acc,var(--rp-amber));box-shadow:inset 0 0 0 1px var(--rp-line),0 0 24px -8px var(--acc,var(--rp-amber));}
#reports-panel.rp-info .rp-ig-empty-ic .rp-ic{width:17px;height:17px;}
#reports-panel.rp-info .rp-ig-empty b{font-size:12px;font-weight:700;line-height:1.4;color:var(--rp-text);}
#reports-panel.rp-info .rp-ig-empty-h{max-width:270px;font-size:10.5px;line-height:1.5;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-zero,#reports-panel.rp-info .rp-ig-void{position:relative;overflow:hidden;display:flex;flex-direction:column;align-items:center;text-align:center;margin-bottom:11px;padding:26px 18px 22px;border-radius:22px;border:1px dashed rgba(42,38,32,.28);background:radial-gradient(110% 90% at 50% 0%,rgba(42,38,32,.12),transparent 62%),var(--rp-card-bg);}
#reports-panel.rp-info .rp-ig-void{min-height:330px;justify-content:center;padding:36px 20px;}
#reports-panel.rp-info .rp-ig-zero-art{position:relative;display:flex;align-items:center;justify-content:center;width:104px;height:104px;margin-bottom:12px;}
#reports-panel.rp-info .rp-ig-zero-ring{position:absolute;left:50%;top:50%;border-radius:50%;border:1px solid rgba(42,38,32,.22);transform:translate(-50%,-50%);}
#reports-panel.rp-info .rp-ig-zero-ring.r1{width:104px;height:104px;}
#reports-panel.rp-info .rp-ig-zero-ring.r2{width:78px;height:78px;border-color:rgba(42,38,32,.4);}
#reports-panel.rp-info .rp-ig-zero-ic{position:relative;display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#dbd7dd,#dbd7dd);color:#f1ebe0;box-shadow:0 0 34px rgba(42,38,32,.45),inset 0 1px 0 rgba(28,26,22,.5);}
#reports-panel.rp-info .rp-ig-zero-ic .rp-ic{width:22px;height:22px;}
#reports-panel.rp-info .rp-ig-zero-h{font-size:17px;font-weight:800;letter-spacing:-.01em;line-height:1.25;color:var(--rp-text);}
#reports-panel.rp-info .rp-ig-zero-t{margin:7px 0 0;max-width:300px;font-size:11.5px;line-height:1.55;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-hints{display:grid;grid-template-columns:1fr;gap:8px;}
#reports-panel.rp-info .rp-ig-hint{display:flex;align-items:center;gap:11px;padding:11px 12px;border-radius:16px;border:1px solid var(--rp-line);background:var(--rp-card-bg);box-shadow:var(--rp-shadow-sm);}
#reports-panel.rp-info .rp-ig-hint-ic{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:12px;background:var(--rp-chip-strong);color:var(--acc);box-shadow:inset 0 0 0 1px var(--rp-line);}
#reports-panel.rp-info .rp-ig-hint-ic .rp-ic{width:16px;height:16px;}
#reports-panel.rp-info .rp-ig-hint b{display:block;font-size:12px;font-weight:700;line-height:1.3;color:var(--rp-text);}
#reports-panel.rp-info .rp-ig-hint small{display:block;margin-top:2px;font-size:10px;line-height:1.4;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-sub-h{display:flex;align-items:center;gap:6px;margin-bottom:2px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-sub-h .rp-ig-dot{flex:0 0 auto;width:6px;height:6px;border-radius:50%;}
#reports-panel.rp-info .rp-ig-sub-v{margin-left:auto;letter-spacing:.02em;color:var(--rp-text);white-space:nowrap;}
#reports-panel.rp-info .rp-ig-sub-b{margin-top:14px;padding-top:12px;border-top:1px solid var(--rp-line);}
#reports-panel.rp-info .rp-ig-goal{margin-top:4px;padding:9px 10px;border-radius:12px;background:var(--rp-chip);border:1px solid var(--rp-line);}
#reports-panel.rp-info .rp-ig-goal .rp-ig-row-s{margin-top:5px;}
#reports-panel.rp-info .rp-ig-bpnum{display:flex;align-items:baseline;gap:2px;font-variant-numeric:tabular-nums;}
#reports-panel.rp-info .rp-ig-bpnum b{font-size:26px;font-weight:800;line-height:1.05;letter-spacing:-.02em;color:var(--rp-text);}
#reports-panel.rp-info .rp-ig-bpnum i{font-style:normal;font-size:18px;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-bpnum small{margin-left:4px;font-size:8.5px;font-weight:600;line-height:1.2;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-goalitem{display:flex;align-items:center;gap:7px;min-width:0;font-size:11px;line-height:1.35;color:var(--rp-text);}
#reports-panel.rp-info .rp-ig-goalmark{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;border:1px solid var(--rp-line-2);color:var(--rp-green);}
#reports-panel.rp-info .rp-ig-goalmark .rp-ic{width:9px;height:9px;stroke-width:2.4;}
#reports-panel.rp-info .rp-ig-goalitem.is-done .rp-ig-goalmark{background:rgba(72,106,83,.14);border-color:rgba(72,106,83,.45);}
#reports-panel.rp-info .rp-ig-goalt{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#reports-panel.rp-info .rp-ig-goalitem.is-done .rp-ig-goalt{color:var(--rp-ash);text-decoration:line-through;text-decoration-color:rgba(107,99,87,.5);}
#reports-panel.rp-info .rp-ig-goalitem i{flex:0 0 auto;font-style:normal;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:7.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--rp-ash);padding:2px 5px;border-radius:6px;background:var(--rp-chip);}
#reports-panel.rp-info .rp-ig-notes{display:flex;flex-direction:column;gap:8px;}
#reports-panel.rp-info .rp-ig-note{padding:9px 11px;border-radius:12px;background:var(--rp-chip);border:1px solid var(--rp-line);}
#reports-panel.rp-info .rp-ig-note-h{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:3px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:7.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-note-h i{font-style:normal;color:var(--rp-amber);}
#reports-panel.rp-info .rp-ig-note p{margin:0;font-size:11px;line-height:1.5;color:var(--rp-text);}
#reports-panel.rp-info .rp-ig-flow-cols{display:grid;grid-template-columns:1fr 1fr;gap:10px;}
#reports-panel.rp-info .rp-ig-flow-col{position:relative;display:flex;flex-direction:column;gap:4px;min-width:0;padding:10px 11px 10px 14px;border-radius:14px;background:var(--rp-chip);border:1px solid var(--rp-line);}
#reports-panel.rp-info .rp-ig-flow-col > span{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:7.5px;font-weight:600;letter-spacing:.12em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-flow-col b{font-size:clamp(14px,4.2vw,18px);font-weight:800;letter-spacing:-.01em;line-height:1.15;color:var(--rp-text);font-variant-numeric:tabular-nums;overflow-wrap:anywhere;}
#reports-panel.rp-info .rp-ig-flow-dot{position:absolute;left:0;top:10px;bottom:10px;width:3px;border-radius:99px;}
#reports-panel.rp-info .rp-ig-flowbar{display:flex;gap:2px;height:7px;margin-top:11px;border-radius:99px;overflow:hidden;background:var(--rp-track);}
#reports-panel.rp-info .rp-ig-flowbar i{display:block;height:100%;min-width:0;}
#reports-panel.rp-info .rp-ig-flow-foot{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:9px;font-size:10px;line-height:1.4;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-flow-foot b{font-weight:700;color:var(--rp-text);}
#reports-panel.rp-info .rp-ig-flow-foot b.rp-ig-up{color:var(--rp-good);}
#reports-panel.rp-info .rp-ig-flow-foot b.rp-ig-down{color:var(--rp-bad);}
#reports-panel.rp-info .rp-ig-donutwrap{display:flex;align-items:center;gap:16px;min-width:0;}
#reports-panel.rp-info .rp-ig-donut{position:relative;flex:0 0 auto;display:inline-block;line-height:1;}
#reports-panel.rp-info .rp-ig-donut svg{display:block;}
#reports-panel.rp-info .rp-ig-donut-c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;text-align:center;pointer-events:none;}
#reports-panel.rp-info .rp-ig-donut-c b{font-size:15px;font-weight:800;letter-spacing:-.01em;line-height:1.1;color:var(--rp-text);font-variant-numeric:tabular-nums;}
#reports-panel.rp-info .rp-ig-donut-c span{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:6.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-legend-list{flex:1 1 140px;min-width:0;list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;}
#reports-panel.rp-info .rp-ig-legend-list li{display:flex;align-items:center;gap:7px;min-width:0;font-size:10.5px;line-height:1.3;}
#reports-panel.rp-info .rp-ig-legend-list li > i{flex:0 0 auto;width:7px;height:7px;border-radius:50%;background:var(--dot);box-shadow:0 0 6px var(--dot);}
#reports-panel.rp-info .rp-ig-lg-n{flex:1 1 auto;min-width:0;color:var(--rp-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#reports-panel.rp-info .rp-ig-lg-v{flex:0 0 auto;font-weight:600;color:var(--rp-text);font-variant-numeric:tabular-nums;white-space:nowrap;}
#reports-panel.rp-info .rp-ig-lg-p{flex:0 0 auto;width:30px;text-align:right;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8px;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-actions{margin-top:16px;gap:10px;}
#reports-panel.rp-info .rp-ig-pdf{width:100%;min-height:48px;gap:8px;border-radius:16px;font-size:10.5px;}
#reports-panel.rp-info .rp-ig-pdf .rp-ic{width:15px;height:15px;stroke-width:1.8;}
#reports-panel.rp-info .rp-s-energy{stroke:var(--rp-green);}
#reports-panel.rp-info .rp-dot-pt.rp-s-energy{fill:var(--rp-green);}
#reports-panel.rp-info .rp-s-sys{stroke:var(--rp-cyan);}
#reports-panel.rp-info .rp-dot-pt.rp-s-sys{fill:var(--rp-cyan);}
#reports-panel.rp-info .rp-s-dia{stroke:var(--rp-violet);}
#reports-panel.rp-info .rp-dot-pt.rp-s-dia{fill:var(--rp-violet);}
@media (max-width:420px){
  #reports-panel.rp-info .rp-ig-donutwrap{flex-direction:column;align-items:center;gap:12px;}
  #reports-panel.rp-info .rp-ig-legend-list{width:100%;flex:0 0 auto;}
}
@media (min-width:560px){
  #reports-panel.rp-info .rp-ig-kpis{grid-template-columns:repeat(4,minmax(0,1fr));}
  #reports-panel.rp-info .rp-ig-rings.rp-n4{grid-template-columns:repeat(4,minmax(0,1fr));}
}
@media (max-width:380px){
  #reports-panel.rp-info .rp-ig-card-b{padding:10px 12px 13px;}
  #reports-panel.rp-info .rp-ig-card-h{padding:12px 12px 0;}
  #reports-panel.rp-info .rp-ig-tile{padding:11px 11px 11px;}
  #reports-panel.rp-info .rp-ig-hero{padding:15px 14px 13px;}
  #reports-panel.rp-info .rp-ig-split{gap:10px;}
  #reports-panel.rp-info .rp-ig-rings.rp-n4{gap:10px 4px;}
}

/* =====================================================================
   ПОЛЕВОЙ ЖУРНАЛ · печатная редакционная надстройка
   Плоские листы бумаги, линейки, Literata в наборных числах и
   заголовках, Golos в подписях. Ни градиентов, ни свечений.
   ===================================================================== */
#reports-panel.rp-info{
  --rp-card-bg:#faf7ef;
  --rp-surface:#faf7ef;
  --rp-shadow:none;
  --rp-shadow-sm:none;
  --rp-line:#d3c8b4;
  --rp-line-2:#a4977e;
  --rp-text:#1e1b16;
  --rp-ash:#6f6759;
  --rp-dim:#6f6759;
  --rp-grid-line:rgba(30,27,22,.07);
  --rp-track:rgba(30,27,22,.08);
  --rp-chip:rgba(30,27,22,.03);
  --rp-chip-strong:rgba(30,27,22,.06);
  --rp-amber:var(--ink);
  --rp-amber-bright:#35332d;
  --rp-amber-dim:var(--ink);
  --rp-orange:var(--ink);
  --rp-green:#566b4a;
  --rp-good:#566b4a;
  --rp-cyan:#35332d;
  --rp-blue:#35332d;
  --rp-violet:#72596a;
  --rp-pink:#35332d;
  --rp-bad:#35332d;
}
/* --- зачин страницы --- */
#reports-panel.rp-info .rp-ig-head{margin:2px 2px 14px;}
#reports-panel.rp-info .rp-ig-kicker{font-size:10px;font-weight:600;letter-spacing:.18em;color:var(--rp-amber);}
#reports-panel.rp-info .rp-ig-kicker::before{width:18px;height:1px;margin-right:9px;border-radius:0;background:var(--rp-amber);box-shadow:none;}
#reports-panel.rp-info .rp-ig-subtitle{margin:5px 0 0 27px;font-size:11.5px;letter-spacing:.01em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-alltime{min-height:26px;padding:0 10px;border-radius:2px;border:1px solid var(--rp-line-2);background:#faf7ef;color:#1e1b16;font-size:8.5px;font-weight:600;letter-spacing:.14em;box-shadow:none;}
#reports-panel.rp-info .rp-ig-alltime .rp-ic{color:var(--rp-amber);filter:none;}

/* --- шапка-сводка --- */
#reports-panel.rp-info .rp-ig-hero{border-radius:3px;padding:15px 15px 13px;border:1px solid var(--rp-line);border-top:2px solid var(--rp-amber);background:#faf7ef;box-shadow:none;}
#reports-panel.rp-info .rp-ig-hero-orb{display:none;}
#reports-panel.rp-info .rp-ig-hero-eyebrow{margin-bottom:7px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8px;font-weight:600;letter-spacing:.16em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-hero-num{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:clamp(40px,12vw,52px);font-weight:500;line-height:.92;letter-spacing:-.025em;color:var(--rp-amber);text-shadow:none;font-variant-numeric:lining-nums tabular-nums;}
#reports-panel.rp-info .rp-ig-hero-num span{font-family:'Golos Text',system-ui,sans-serif;font-size:10.5px;font-weight:500;letter-spacing:.06em;line-height:1.35;color:var(--rp-ash);text-transform:uppercase;}
#reports-panel.rp-info .rp-ig-hero-side small{font-family:'Golos Text',system-ui,sans-serif;font-size:8.5px;font-weight:500;letter-spacing:.08em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-hero .rp-ig-ring-track{stroke:rgba(30,27,22,.10);}
#reports-panel.rp-info .rp-ig-hero .rp-ig-ring-c b{color:var(--rp-amber);text-shadow:none;}
#reports-panel.rp-info .rp-ig-hero-chips{gap:6px;margin-top:12px;padding-top:11px;border-top:1px solid var(--rp-line);}
#reports-panel.rp-info .rp-ig-chip{min-height:23px;padding:0 8px;border-radius:2px;background:transparent;border:1px solid var(--rp-line);font-family:'Golos Text',system-ui,sans-serif;font-size:10px;font-weight:500;color:#443e35;}
#reports-panel.rp-info .rp-ig-chip .rp-ic{color:var(--rp-amber);}

/* --- сводка наблюдений --- */
#reports-panel.rp-info .rp-ig-pulse{border-radius:3px;padding:12px 13px 11px;border:1px solid var(--rp-line);border-left:2px solid var(--rp-amber);background:#faf7ef;}
#reports-panel.rp-info .rp-ig-pulse-h{margin-bottom:8px;font-size:8.5px;letter-spacing:.16em;color:var(--rp-amber);font-weight:600;}
#reports-panel.rp-info .rp-ig-pulse li{font-size:12px;line-height:1.5;color:#2c2822;}
#reports-panel.rp-info .rp-ig-pulse-dot{width:4px;height:4px;margin-top:6px;border-radius:0;box-shadow:none;}

/* --- оглавление разделов --- */
#reports-panel.rp-info .rp-tabs{gap:5px;margin:0 -2px 12px;}
#reports-panel.rp-info .rp-tab{border-radius:2px !important;background:transparent;border:1px solid var(--rp-line);color:#443e35;}
#reports-panel.rp-info .rp-tab.on{background:#faf7ef;border-color:var(--rp-line-2);border-bottom:2px solid var(--rp-amber);color:#35332d;font-weight:600;}
#reports-panel.rp-info .rp-tab.on .rp-ic{color:var(--rp-amber);}

/* --- показатели --- */
#reports-panel.rp-info .rp-ig-kpis{gap:8px;margin-bottom:12px;}
#reports-panel.rp-info .rp-ig-tile{padding:12px 13px 11px;border-radius:3px;border:1px solid var(--rp-line);background:#faf7ef;box-shadow:none;}
#reports-panel.rp-info .rp-ig-tile::before{content:none;}
#reports-panel.rp-info .rp-ig-tile-top{margin-bottom:7px;}
#reports-panel.rp-info .rp-ig-tile-ic{width:24px;height:24px;border-radius:2px;background:transparent;box-shadow:none;border:1px solid var(--rp-line);color:var(--acc,var(--rp-amber));}
#reports-panel.rp-info .rp-ig-tile-ic .rp-ic{width:13px;height:13px;}
#reports-panel.rp-info .rp-ig-tile-k{margin-bottom:4px;font-family:'Golos Text',system-ui,sans-serif;font-size:9.5px;font-weight:600;letter-spacing:.1em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-tile-v{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:clamp(21px,5.8vw,27px);font-weight:500;letter-spacing:-.02em;line-height:1.08;color:#1e1b16;font-variant-numeric:lining-nums tabular-nums;}
#reports-panel.rp-info .rp-ig-tile-v small{font-family:'Golos Text',system-ui,sans-serif;font-size:9.5px;font-weight:500;letter-spacing:0;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-tile-n{margin-top:6px;font-size:10px;line-height:1.45;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-bar{height:3px;margin-top:8px;border-radius:0;background:rgba(30,27,22,.09);}
#reports-panel.rp-info .rp-ig-bar > i{border-radius:0;background:var(--acc,var(--rp-amber));box-shadow:none;}

/* --- кольца --- */
#reports-panel.rp-info .rp-ig-rings{padding:15px 10px 12px;border-radius:3px;border:1px solid var(--rp-line);background:#faf7ef;box-shadow:none;}
#reports-panel.rp-info .rp-ig-ring-c b{font-family:'Literata',Georgia,'Times New Roman',serif;font-weight:500;letter-spacing:-.01em;color:#1e1b16;font-variant-numeric:lining-nums tabular-nums;}
#reports-panel.rp-info .rp-ig-ring-c span{font-family:'Golos Text',system-ui,sans-serif;font-size:7.5px;font-weight:500;letter-spacing:.06em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-ringcell b{font-size:10px;font-weight:600;color:#2c2822;}
#reports-panel.rp-info .rp-ig-ringcell small{font-size:9px;color:var(--rp-ash);}

/* --- карточки-наблюдения --- */
#reports-panel.rp-info .rp-ig-card{border-radius:3px;border:1px solid var(--rp-line);background:#faf7ef;box-shadow:none;}
#reports-panel.rp-info .rp-ig-card::before{content:none;}
#reports-panel.rp-info .rp-ig-card-h{align-items:center;gap:8px;padding:12px 14px 9px;border-bottom:1px solid var(--rp-line);margin-bottom:0;}
#reports-panel.rp-info .rp-ig-card-ic{width:auto;height:auto;border-radius:0;background:transparent;box-shadow:none;color:var(--acc,var(--rp-amber));}
#reports-panel.rp-info .rp-ig-card-ic .rp-ic{width:15px;height:15px;}
#reports-panel.rp-info .rp-ig-card-t{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:15.5px;font-weight:600;letter-spacing:-.005em;line-height:1.25;text-transform:none;color:#1e1b16;}
#reports-panel.rp-info .rp-ig-card-r{font-family:'Golos Text',system-ui,sans-serif;font-size:9.5px;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-card-b{padding:11px 14px 14px;}
#reports-panel.rp-info .rp-ig-card .rp-line{width:100%;height:auto;margin-top:4px;}
#reports-panel.rp-info .rp-ig-stat{margin-bottom:6px;gap:2px 7px;}
#reports-panel.rp-info .rp-ig-stat-v{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:clamp(24px,6.8vw,31px);font-weight:500;letter-spacing:-.02em;line-height:1.05;color:#1e1b16;font-variant-numeric:lining-nums tabular-nums;}
#reports-panel.rp-info .rp-ig-stat-v small{font-family:'Golos Text',system-ui,sans-serif;font-size:.4em;font-weight:500;letter-spacing:0;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-stat-k{font-size:11px;line-height:1.4;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-stat-n{font-size:10.5px;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-card .rp-bars-x{margin-top:6px;font-family:'Golos Text',system-ui,sans-serif;font-size:9px;letter-spacing:.02em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-cap{margin-top:9px;font-size:10.5px;line-height:1.55;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-cap b{font-weight:600;color:#2c2822;}
#reports-panel.rp-info .rp-ig-legend{gap:5px 12px;font-size:10px;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-legend i{border-radius:0;width:6px;height:6px;}
#reports-panel.rp-info .rp-ig-facts{gap:6px;margin-top:10px;}
#reports-panel.rp-info .rp-ig-fact{border-radius:2px;padding:7px 9px 8px;background:rgba(30,27,22,.025);border:1px solid var(--rp-line);}
#reports-panel.rp-info .rp-ig-fact i{font-size:7.5px;letter-spacing:.12em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-fact b{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:13px;font-weight:500;color:#1e1b16;}
#reports-panel.rp-info .rp-ig-split-l > small{font-size:9px;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-row-h{gap:8px;}
#reports-panel.rp-info .rp-ig-row-t{font-size:11.5px;font-weight:500;color:#2c2822;}
#reports-panel.rp-info .rp-ig-row-v{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:12px;font-weight:500;color:#2c2822;font-variant-numeric:lining-nums tabular-nums;}
#reports-panel.rp-info .rp-ig-row-s{font-size:9.5px;line-height:1.4;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-row .rp-ig-bar{height:4px;border-radius:0;}
#reports-panel.rp-info .rp-ig-rows{gap:10px;}
#reports-panel.rp-info .rp-ig-empty{min-height:128px;}
#reports-panel.rp-info .rp-ig-empty-ic{width:34px;height:34px;border-radius:2px;background:transparent;border:1px solid var(--rp-line);box-shadow:none;}
#reports-panel.rp-info .rp-ig-empty b{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:15px;font-weight:600;color:#1e1b16;}
#reports-panel.rp-info .rp-ig-empty-h{font-size:11px;line-height:1.55;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-sub-h{font-family:'Golos Text',system-ui,sans-serif;font-size:9px;font-weight:600;letter-spacing:.09em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-sub-v{font-family:'JetBrains Mono',ui-monospace,monospace;font-weight:500;letter-spacing:.02em;color:#2c2822;}
#reports-panel.rp-info .rp-ig-sub-b{border-top-color:var(--rp-line);}
#reports-panel.rp-info .rp-ig-goal{border-radius:2px;background:rgba(30,27,22,.025);border:1px solid var(--rp-line);}
#reports-panel.rp-info .rp-ig-bpnum b{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:28px;font-weight:500;letter-spacing:-.02em;color:#1e1b16;font-variant-numeric:lining-nums tabular-nums;}
#reports-panel.rp-info .rp-ig-bpnum i{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:18px;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-bpnum small{font-family:'Golos Text',system-ui,sans-serif;font-weight:500;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-goalitem{font-size:11.5px;}
#reports-panel.rp-info .rp-ig-goalitem i{font-family:'Golos Text',system-ui,sans-serif;font-size:7.5px;font-weight:600;letter-spacing:.06em;border-radius:2px;background:transparent;border:1px solid var(--rp-line);color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-notes{gap:9px;}
#reports-panel.rp-info .rp-ig-note{padding:2px 0 2px 11px;border-radius:0;background:transparent;border:0;border-left:2px solid var(--rp-line-2);}
#reports-panel.rp-info .rp-ig-note-h{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:7.5px;letter-spacing:.1em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-note-h i{color:var(--rp-amber);}
#reports-panel.rp-info .rp-ig-note p{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:12.5px;line-height:1.55;color:#2c2822;}

/* --- деньги: приход / уход --- */
#reports-panel.rp-info .rp-ig-flow-cols{gap:9px;}
#reports-panel.rp-info .rp-ig-flow-col{border-radius:2px;padding:10px 11px 10px 14px;background:rgba(30,27,22,.025);border:1px solid var(--rp-line);}
#reports-panel.rp-info .rp-ig-flow-col > span{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:7.5px;font-weight:600;letter-spacing:.14em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-flow-col b{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:clamp(14px,4.2vw,18px);font-weight:500;letter-spacing:-.01em;color:#1e1b16;font-variant-numeric:lining-nums tabular-nums;}
#reports-panel.rp-info .rp-ig-flow-dot{left:0;top:10px;bottom:10px;width:3px;border-radius:0;}
#reports-panel.rp-info .rp-ig-flowbar{height:5px;margin-top:11px;border-radius:0;}
#reports-panel.rp-info .rp-ig-flow-foot{margin-top:10px;font-size:10.5px;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-flow-foot b{font-family:'Literata',Georgia,'Times New Roman',serif;font-weight:500;font-size:12px;color:#1e1b16;}
#reports-panel.rp-info .rp-ig-donut-c b{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:16px;font-weight:500;letter-spacing:-.01em;color:#1e1b16;}
#reports-panel.rp-info .rp-ig-donut-c span{font-family:'Golos Text',system-ui,sans-serif;font-size:6.5px;font-weight:500;letter-spacing:.08em;color:var(--rp-ash);}
#reports-panel.rp-info .rp-ig-legend-list{gap:7px;}
#reports-panel.rp-info .rp-ig-legend-list li{font-size:11px;line-height:1.35;}
#reports-panel.rp-info .rp-ig-legend-list li > i{width:7px;height:7px;border-radius:0;box-shadow:none;}
#reports-panel.rp-info .rp-ig-lg-v{font-family:'JetBrains Mono',ui-monospace,monospace;font-weight:500;font-size:10px;color:#1e1b16;}
#reports-panel.rp-info .rp-ig-lg-p{font-family:'Golos Text',system-ui,sans-serif;font-size:8.5px;color:var(--rp-ash);}

/* --- пустые состояния: чистый лист, без круга-кнопки --- */
#reports-panel.rp-info .rp-ig-zero,
#reports-panel.rp-info .rp-ig-void{border:1px solid var(--rp-line);border-top:2px solid var(--rp-amber);border-radius:3px;background:#faf7ef;box-shadow:none;padding:24px 16px 22px;}
#reports-panel.rp-info .rp-ig-zero-art{display:none;}
#reports-panel.rp-info .rp-ig-void{min-height:280px;justify-content:center;padding:34px 22px 30px;}
#reports-panel.rp-info .rp-ig-void::before{content:'ЧИСТЫЙ ЛИСТ';display:block;margin-bottom:11px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8.5px;font-weight:600;letter-spacing:.2em;color:var(--rp-amber);}
#reports-panel.rp-info .rp-ig-zero-h,
#reports-panel.rp-info .rp-ig-void .rp-ig-zero-h{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:18px;font-weight:600;letter-spacing:-.01em;line-height:1.28;color:#1e1b16;}
#reports-panel.rp-info .rp-ig-void .rp-ig-zero-h{font-size:22px;font-weight:500;}
#reports-panel.rp-info .rp-ig-zero-t,
#reports-panel.rp-info .rp-ig-void .rp-ig-zero-t{margin:8px auto 0;max-width:290px;font-size:11.5px;line-height:1.65;color:var(--rp-ash);}

/* --- оглавление-подсказки: нумерованный список --- */
#reports-panel.rp-info .rp-ig-hints{counter-reset:rphint;gap:0;}
#reports-panel.rp-info .rp-ig-hint{counter-increment:rphint;gap:11px;padding:12px 2px;border:0;border-top:1px solid var(--rp-line);border-radius:0;background:transparent;box-shadow:none;}
#reports-panel.rp-info .rp-ig-hint:last-child{border-bottom:1px solid var(--rp-line);}
#reports-panel.rp-info .rp-ig-hint::before{content:counter(rphint,decimal-leading-zero);flex:0 0 auto;width:22px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9px;font-weight:500;line-height:1.6;letter-spacing:.04em;color:var(--rp-amber);}
#reports-panel.rp-info .rp-ig-hint-ic{display:none;}
#reports-panel.rp-info .rp-ig-hint b{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:15px;font-weight:600;line-height:1.3;color:#1e1b16;}
#reports-panel.rp-info .rp-ig-hint small{margin-top:3px;font-size:10.5px;line-height:1.5;color:var(--rp-ash);}

/* --- печатная кнопка PDF --- */
#reports-panel.rp-info .rp-ig-actions{margin-top:16px;gap:10px;}
#reports-panel.rp-info .rp-ig-pdf{width:100%;min-height:46px;gap:8px;border-radius:2px !important;border:1px solid #35332d;background:var(--ink);color:#faf7ef;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10px;font-weight:600;letter-spacing:.14em;box-shadow:none;}
#reports-panel.rp-info .rp-ig-pdf:hover{background:#35332d;}
#reports-panel.rp-info .rp-ig-pdf .rp-ic{width:14px;height:14px;}

@media (max-width:380px){
  #reports-panel.rp-info .rp-ig-card-h{padding:11px 12px 8px;}
  #reports-panel.rp-info .rp-ig-card-b{padding:10px 12px 13px;}
  #reports-panel.rp-info .rp-ig-tile{padding:11px 11px 10px;}
  #reports-panel.rp-info .rp-ig-card-t{font-size:14.5px;}
}
`;

    /* Основная разметка. Публичная для проверок. */
    function buildHtml(r, st) {
        if (!r || typeof r !== "object") {
            r = { period: "all", label: "за всё время", hasData: false, summary: [], rows: [],
                mood: { avg: null, count: 0, prevAvg: null }, sleep: { avg: null, count: 0, min: null },
                habits: { days: 0, total: 0, prevDays: 0, avgPerDay: 0 }, kcal: { avg: null, count: 0 },
                water: { avgMl: null, count: 0 }, money: { expense: 0, income: 0, prevExpense: 0, byCat: [], savedPct: null },
                symptoms: { days: 0 }, xp: { total: 0, level: 1, courses: 0 }, activeDays: 0, elapsedDays: 1, from: "", to: "" };
        }
        var root = (st && typeof st === "object") ? st : rootState();
        if (!root || typeof root !== "object") root = {};
        RP_CHART_SEQ = 0;
        var d = hubData(root, r);
        var tab = TAB_IDS.indexOf(CUR_TAB) >= 0 ? CUR_TAB : "overview";
        var panels = {
            overview: igOverview(r, d),
            health: igHealth(r, d),
            study: igStudy(r, d),
            money: igMoney(r, d),
            rituals: igRituals(r, d),
            relations: igRelations(r, d)
        };
        var i, p;
        var out = igHeader(r, d);
        out += '<div class="rp-tabs rp-ig-tabs" role="tablist" aria-label="Разделы отчёта">';
        for (i = 0; i < TABS.length; i++) {
            var on = TABS[i].id === tab;
            out += '<button type="button" role="tab" data-tab="' + TABS[i].id + '" aria-selected="' + (on ? "true" : "false") +
                '" class="rp-tab' + (on ? " on" : "") + '" aria-current="' + (on ? "true" : "false") +
                '" data-rp-act="tab">' + tabIcon(TABS[i].icon) + '<span>' + esc(TABS[i].label) + '</span></button>';
        }
        out += '</div>';
        out += '<div class="rp-panel rp-ig-panel">';
        for (i = 0; i < TABS.length; i++) {
            p = TABS[i].id;
            out += '<div class="rp-pane rp-ig-pane' + (p === tab ? " on" : "") + '" data-pane="' + p + '"' + (p === tab ? '' : ' hidden') + '>'
                + tx(panels[p]) + '</div>';
        }
        out += '</div>';
        out += '<div class="rp-actions rp-ig-actions"><button type="button" class="rp-pdf rp-ig-pdf" data-rp-act="pdf">' + rpIconSvg("notes") + '<span>СКАЧАТЬ PDF</span></button>'
            + '<div class="rp-pdf-note" id="rp-pdf-note"></div></div>';
        return { html: out };
    }

    /* =================================================================
       6. CSS
       ================================================================= */

    /* =================================================================
       6. CSS
       Полный стиль живёт в css/analytics.css и продублирован здесь,
       чтобы панель выглядела одинаково даже без пересборки статики.
       ================================================================= */

    var CSS_TEXT = null;

    /* =================================================================
       6. CSS
       Полный стиль живёт в css/analytics.css и продублирован здесь,
       чтобы панель выглядела одинаково даже без пересборки статики.
       ================================================================= */

    var CSS_TEXT = null;

    /* =================================================================
       6. CSS
       Полный стиль живёт в css/analytics.css и продублирован здесь,
       чтобы панель выглядела одинаково даже без пересборки статики.
       ================================================================= */

    var CSS_TEXT = null;

    /* =================================================================
       6. CSS
       Полный стиль живёт в css/analytics.css и продублирован здесь,
       чтобы панель выглядела одинаково даже без пересборки статики.
       ================================================================= */

    var CSS_TEXT = null;

    function css() {
        if (CSS_TEXT !== null) return CSS_TEXT;
        CSS_TEXT = [
            "/* =====================================================================",
            "   АНАЛИТИКА (отчёты) · #reports-panel",
            "   Владелец разметки — js/reports.js. Тёмная и светлая темы.",
            "   ===================================================================== */",
            "",
            "#reports-panel{",
            "  --rp-card-bg:linear-gradient(155deg,#f1ebe0 0%,#f1ebe0 46%,#f8f4eb 100%);",
            "  --rp-surface:#f1ebe0;",
            "  --rp-chip:rgba(28,26,22,.045);",
            "  --rp-chip-strong:rgba(28,26,22,.085);",
            "  --rp-track:rgba(28,26,22,.075);",
            "  --rp-grid-line:rgba(28,26,22,.065);",
            "  --rp-shadow:0 16px 38px rgba(248,244,235,.30);",
            "  --rp-shadow-sm:0 6px 18px rgba(248,244,235,.22);",
            "  --rp-text:var(--text,#2c2822);",
            "  --rp-ash:var(--ash,#6b6357);",
            "  --rp-dim:var(--ash-dark,#6b6357);",
            "  --rp-line:var(--line,#e9e2d5);",
            "  --rp-line-2:var(--line-bright,#e0d7c8);",
            "  --rp-amber:var(--amber,#dbd7dd);",
            "  --rp-amber-bright:var(--amber-bright,#dbd7dd);",
            "  --rp-amber-dim:var(--amber-dim,#35332d);",
            "  --rp-glow:rgba(42,38,32,.12);",
            "  --rp-hero:radial-gradient(120% 130% at 0% 0%,rgba(42,38,32,.16),transparent 55%);",
            "  --rp-good:#486a53;",
            "  --rp-bad:var(--ink);",
            "  --rp-blue:#35332d;",
            "  --rp-cyan:#35332d;",
            "  --rp-green:#486a53;",
            "  --rp-pink:var(--ink);",
            "  --rp-violet:#68546e;",
            "  --rp-orange:var(--ink);",
            "  --rp-btn:linear-gradient(180deg,#dbd7dd 0%,#dbd7dd 100%);",
            "  --rp-btn-text:#f1ebe0;",
            "  --rp-stick:rgba(248,244,235,.86);",
            "  --rp-cat-1:var(--ink);",
            "  --rp-cat-2:var(--ink);",
            "  --rp-cat-3:var(--ink);",
            "  --rp-cat-4:#68546e;",
            "  --rp-cat-5:#35332d;",
            "  --rp-cat-6:#6b6357;",
            "  --rp-cat-7:#6b6357;",
            "  position:relative;",
            "  max-width:100%;",
            "  min-width:0;",
            "  color:var(--rp-text);",
            "  font-family:inherit;",
            "  font-size:13px;",
            "  line-height:1.45;",
            "  padding:2px 0 30px;",
            "  -webkit-font-smoothing:antialiased;",
            "  -moz-osx-font-smoothing:grayscale;",
            "}",
            "#reports-panel *,",
            "#reports-panel *::before,",
            "#reports-panel *::after{box-sizing:border-box;}",
            "",
            "/* Светлая тема: бумажные поверхности и более тёмные акценты — иначе на",
            "   кремовом фоне пастель почти не читается. */",
            ":root[data-theme=\"light\"] #reports-panel{",
            "  --rp-card-bg:linear-gradient(155deg,#dbd7dd 0%,#dbd7dd 55%,#1c1a16 100%);",
            "  --rp-surface:var(--ink);",
            "  --rp-chip:rgba(233,226,213,.045);",
            "  --rp-chip-strong:rgba(233,226,213,.085);",
            "  --rp-track:rgba(233,226,213,.09);",
            "  --rp-grid-line:rgba(233,226,213,.09);",
            "  --rp-shadow:0 14px 30px rgba(224,215,200,.12);",
            "  --rp-shadow-sm:0 5px 14px rgba(224,215,200,.10);",
            "  --rp-glow:rgba(122,88,58,.10);",
            "  --rp-hero:radial-gradient(120% 130% at 0% 0%,rgba(122,88,58,.13),transparent 55%);",
            "  --rp-good:#4e6452;",
            "  --rp-bad:#35332d;",
            "  --rp-blue:#35332d;",
            "  --rp-cyan:#35332d;",
            "  --rp-green:#4e6452;",
            "  --rp-pink:#35332d;",
            "  --rp-violet:#654a6c;",
            "  --rp-orange:#35332d;",
            "  --rp-btn:linear-gradient(180deg,#35332d 0%,#35332d 100%);",
            "  --rp-btn-text:var(--ink);",
            "  --rp-stick:rgba(28,26,22,.90);",
            "  --rp-cat-1:var(--ink);",
            "  --rp-cat-2:#35332d;",
            "  --rp-cat-3:#35332d;",
            "  --rp-cat-4:#654a6c;",
            "  --rp-cat-5:#35332d;",
            "  --rp-cat-6:#4e6452;",
            "  --rp-cat-7:#6b6357;",
            "}",
            "",
            "/* ---------- Шапка ---------- */",
            "#reports-panel .rp-head{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin:2px 2px 14px;}",
            "#reports-panel .rp-brand{display:inline-flex;align-items:center;gap:8px;font-family:'JetBrains Mono',ui-monospace,'SFMono-Regular',Consolas,monospace;font-size:10.5px;font-weight:600;letter-spacing:.18em;text-transform:uppercase;color:var(--rp-amber);line-height:1.3;}",
            "#reports-panel .rp-brand::before{content:'';flex:0 0 auto;width:6px;height:6px;border-radius:50%;background:var(--rp-amber);box-shadow:0 0 10px rgba(42,38,32,.6);}",
            "#reports-panel .rp-sub{display:block;margin-top:5px;font-size:11.5px;line-height:1.4;color:var(--rp-ash);}",
            "#reports-panel .rp-brand-r{flex:0 0 auto;max-width:52%;padding:5px 11px;border:1px solid var(--rp-line);border-radius:999px;background:var(--rp-chip);font-family:'JetBrains Mono',ui-monospace,'SFMono-Regular',Consolas,monospace;font-size:9px;letter-spacing:.1em;line-height:1.5;text-transform:uppercase;color:var(--rp-dim);text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
            "",
            "/* ---------- Вкладки разделов ---------- */",
            "#reports-panel .rp-tabs{display:flex;gap:6px;overflow-x:auto;margin:0 -4px 12px;padding:2px 4px 10px;scrollbar-width:none;-webkit-overflow-scrolling:touch;scroll-snap-type:x proximity;position:sticky;top:0;z-index:8;background:var(--rp-stick);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);}",
            "#reports-panel .rp-tabs::-webkit-scrollbar{display:none;}",
            "#reports-panel .rp-tab{flex:0 0 auto;scroll-snap-align:start;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:36px;padding:0 14px;border:1px solid var(--rp-line);border-radius:999px;background:var(--rp-chip);color:var(--rp-ash);font-family:inherit;font-size:12px;font-weight:500;line-height:1;white-space:nowrap;cursor:pointer;transition:background .2s ease,color .2s ease,border-color .2s ease,transform .2s ease,box-shadow .2s ease;}",
            "#reports-panel .rp-tab:hover{color:var(--rp-text);border-color:var(--rp-line-2);transform:translateY(-1px);}",
            "#reports-panel .rp-tab:active{transform:translateY(0) scale(.985);}",
            "#reports-panel .rp-tab.on{background:linear-gradient(135deg,rgba(42,38,32,.22),rgba(42,38,32,.07));border-color:rgba(42,38,32,.5);color:var(--rp-amber-bright);box-shadow:0 6px 18px rgba(248,244,235,.18);font-weight:600;}",
            "#reports-panel .rp-tab:focus-visible,",
            "#reports-panel .rp-pdf:focus-visible{outline:2px solid var(--rp-amber);outline-offset:2px;}",
            "",
            "/* ---------- Иконки: только контур, цвет — currentColor ----------",
            "   Без fill:none/stroke:currentColor глобальные стили приложения заливали",
            "   SVG чёрным и растягивали их на всю карточку. */",
            "#reports-panel .rp-ic{display:block;flex:0 0 auto;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round;overflow:visible;}",
            "#reports-panel .rp-ic *{fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round;}",
            "#reports-panel .rp-tab-ic{display:block;flex:0 0 auto;width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.15;stroke-linecap:round;stroke-linejoin:round;opacity:.82;transition:opacity .2s ease;}",
            "#reports-panel .rp-tab-ic *{fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round;}",
            "#reports-panel .rp-tab.on .rp-tab-ic{opacity:1;}",
            "/* Цвета иконок по разделам */",
            "#reports-panel .rp-tab[data-tab=\"overview\"] .rp-tab-ic{color:var(--rp-amber);}",
            "#reports-panel .rp-tab[data-tab=\"health\"] .rp-tab-ic{color:var(--rp-green);}",
            "#reports-panel .rp-tab[data-tab=\"study\"] .rp-tab-ic{color:var(--rp-violet);}",
            "#reports-panel .rp-tab[data-tab=\"money\"] .rp-tab-ic{color:var(--rp-cyan);}",
            "#reports-panel .rp-tab[data-tab=\"rituals\"] .rp-tab-ic{color:var(--rp-orange);}",
            "#reports-panel .rp-tab[data-tab=\"relations\"] .rp-tab-ic{color:var(--rp-pink);}",
            "/* Цвета иконок KPI и карточек (data-ic проставляет reports.js) */",
            "#reports-panel [data-ic=\"smile\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"smile\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"check\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"check\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"apple\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"apple\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"leaf\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"leaf\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"coins\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"coins\"] .rp-kpi-ic{color:var(--rp-green);}",
            "#reports-panel [data-ic=\"moon\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"moon\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"calendar\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"calendar\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"clock\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"clock\"] .rp-kpi-ic{color:var(--rp-blue);}",
            "#reports-panel [data-ic=\"pulse\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"pulse\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"drop\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"drop\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"scale\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"scale\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"steps\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"steps\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"percent\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"percent\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"chart\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"chart\"] .rp-kpi-ic{color:var(--rp-cyan);}",
            "#reports-panel [data-ic=\"flame\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"flame\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"wallet\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"wallet\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"sun\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"sun\"] .rp-kpi-ic{color:var(--rp-orange);}",
            "#reports-panel [data-ic=\"heart\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"heart\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"people\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"people\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"target\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"target\"] .rp-kpi-ic{color:var(--rp-pink);}",
            "#reports-panel [data-ic=\"book\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"book\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"spark\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"spark\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"notes\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"notes\"] .rp-kpi-ic,",
            "#reports-panel [data-ic=\"graph\"] > .rp-card-h .rp-card-ic,",
            "#reports-panel [data-ic=\"graph\"] .rp-kpi-ic{color:var(--rp-violet);}",
            "",
            "/* ---------- Сводка «Главное за период» ---------- */",
            "#reports-panel .rp-summary{position:relative;margin-bottom:14px;padding:16px 16px 14px;border:1px solid var(--rp-line);border-radius:20px;background:var(--rp-card-bg);box-shadow:var(--rp-shadow);overflow:hidden;}",
            "#reports-panel .rp-summary::before{content:'';position:absolute;inset:0;pointer-events:none;background:var(--rp-hero);}",
            "#reports-panel .rp-summary.rp-sum-empty{display:none;}",
            "#reports-panel .rp-sum-head{position:relative;display:flex;align-items:center;gap:9px;margin-bottom:8px;}",
            "#reports-panel .rp-sum-ic{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:9px;background:var(--rp-chip-strong);color:var(--rp-amber);}",
            "#reports-panel .rp-sum-ic .rp-ic{width:14px;height:14px;}",
            "#reports-panel .rp-sum-title{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9.5px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:var(--rp-amber);}",
            "#reports-panel .rp-sum-p{position:relative;display:flex;align-items:flex-start;gap:11px;margin:0;padding:9px 0;font-size:12.5px;line-height:1.55;color:var(--rp-text);overflow-wrap:anywhere;}",
            "#reports-panel .rp-sum-p + .rp-sum-p{border-top:1px solid var(--rp-line);}",
            "#reports-panel .rp-sum-n{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:22px;margin-top:0;padding:0 5px;border-radius:7px;background:var(--rp-chip-strong);color:var(--rp-amber);font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9px;font-weight:600;letter-spacing:.04em;line-height:1;}",
            "",
            "/* ---------- Пустые состояния ---------- */",
            "#reports-panel .rp-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;min-height:112px;padding:20px 14px;text-align:center;border:1px dashed var(--rp-line-2);border-radius:16px;background:var(--rp-chip);}",
            "#reports-panel .rp-empty-ic{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;margin-bottom:3px;border-radius:12px;background:var(--rp-chip-strong);color:var(--rp-amber);}",
            "#reports-panel .rp-empty-ic .rp-ic{width:17px;height:17px;}",
            "#reports-panel .rp-empty-t{font-size:12.5px;font-weight:600;line-height:1.4;color:var(--rp-text);}",
            "#reports-panel .rp-empty-h{max-width:300px;font-size:11.5px;line-height:1.5;color:var(--rp-ash);}",
            "#reports-panel .rp-empty-big{display:block;min-height:0;margin-bottom:12px;padding:15px 16px;text-align:left;font-size:12.5px;line-height:1.5;color:var(--rp-ash);border-radius:18px;}",
            "#reports-panel .rp-card-b > .rp-empty{border-color:transparent;background:var(--rp-chip);}",
            "",
            "/* ---------- Панели ---------- */",
            "#reports-panel .rp-panel{min-height:60px;}",
            "#reports-panel .rp-pane{animation:rp-fade .16s ease-out both;}",
            "#reports-panel .rp-pane[hidden]{display:none !important;}",
            "",
            "/* ---------- KPI-плитки ---------- */",
            "#reports-panel .rp-kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:12px;}",
            "#reports-panel .rp-kpi{position:relative;display:flex;flex-direction:column;gap:5px;min-width:0;padding:13px 13px 12px;border:1px solid var(--rp-line);border-radius:18px;background:radial-gradient(130% 100% at 0% 0%,var(--rp-glow),transparent 58%),var(--rp-card-bg);box-shadow:var(--rp-shadow-sm);overflow:hidden;transition:transform .2s ease,border-color .2s ease,box-shadow .2s ease;}",
            "#reports-panel .rp-kpi:hover{transform:translateY(-2px);border-color:var(--rp-line-2);box-shadow:var(--rp-shadow);}",
            "#reports-panel .rp-kpi-h{display:flex;align-items:center;gap:8px;min-width:0;}",
            "#reports-panel .rp-kpi-ic{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9px;background:var(--rp-chip-strong);color:var(--rp-amber);}",
            "#reports-panel .rp-kpi-ic .rp-ic{width:15px;height:15px;}",
            "#reports-panel .rp-kpi-k{min-width:0;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9px;font-weight:600;letter-spacing:.1em;line-height:1.3;text-transform:uppercase;color:var(--rp-ash);overflow-wrap:anywhere;}",
            "#reports-panel .rp-kpi-v{font-size:clamp(20px,5.4vw,26px);font-weight:700;line-height:1.1;letter-spacing:-.02em;color:var(--rp-text);font-variant-numeric:tabular-nums;overflow-wrap:anywhere;}",
            "#reports-panel .rp-kpi-n{display:block;min-height:15px;font-size:10.5px;line-height:1.4;color:var(--rp-ash);overflow-wrap:anywhere;}",
            "#reports-panel .rp-delta{display:inline-flex;align-items:center;gap:4px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10px;font-weight:600;letter-spacing:.02em;}",
            "#reports-panel .rp-delta svg,",
            "#reports-panel .rp-delta svg *{display:block;flex:0 0 auto;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;}",
            "#reports-panel .rp-delta.rp-good{color:var(--rp-good);}",
            "#reports-panel .rp-delta.rp-bad{color:var(--rp-bad);}",
            "#reports-panel .rp-delta.rp-delta-na{color:var(--rp-dim);font-weight:500;}",
            "",
            "/* ---------- Карточки и сетка ---------- */",
            "#reports-panel .rp-grid2{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;align-items:stretch;}",
            "#reports-panel .rp-wide{grid-column:1/-1;}",
            "#reports-panel .rp-card{position:relative;display:flex;flex-direction:column;min-width:0;border:1px solid var(--rp-line);border-radius:20px;background:var(--rp-card-bg);box-shadow:var(--rp-shadow);overflow:hidden;transition:border-color .2s ease;}",
            "#reports-panel .rp-card:hover{border-color:var(--rp-line-2);}",
            "#reports-panel .rp-card::before{content:'';position:absolute;left:0;right:0;top:0;height:1px;pointer-events:none;background:linear-gradient(90deg,transparent,rgba(28,26,22,.16) 30%,rgba(28,26,22,.16) 70%,transparent);}",
            "#reports-panel .rp-card-h{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:15px 15px 0;}",
            "#reports-panel .rp-card-t{display:inline-flex;align-items:center;gap:9px;min-width:0;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10px;font-weight:600;letter-spacing:.12em;line-height:1.4;text-transform:uppercase;color:var(--rp-amber-bright);}",
            "#reports-panel .rp-card-ic{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:27px;height:27px;border-radius:9px;background:var(--rp-chip-strong);color:var(--rp-amber);}",
            "#reports-panel .rp-card-ic .rp-ic{width:14px;height:14px;}",
            "#reports-panel .rp-card-b{flex:1 1 auto;min-width:0;padding:11px 15px 15px;}",
            "",
            "/* ---------- Подписи, числа, мелкие показатели ---------- */",
            "#reports-panel .rp-chart-note{margin-top:9px;font-size:10.5px;line-height:1.5;color:var(--rp-ash);}",
            "#reports-panel .rp-big{font-size:30px;font-weight:700;line-height:1.05;letter-spacing:-.02em;color:var(--rp-text);font-variant-numeric:tabular-nums;}",
            "#reports-panel .rp-big-sm{font-size:22px;}",
            "#reports-panel .rp-mini-3{display:grid;grid-template-columns:repeat(auto-fit,minmax(78px,1fr));gap:8px;}",
            "#reports-panel .rp-mini-3 > div{display:flex;flex-direction:column;gap:3px;min-width:0;padding:10px 10px 9px;border:1px solid var(--rp-line);border-radius:13px;background:var(--rp-chip);}",
            "#reports-panel .rp-mini-3 b{font-size:clamp(14px,4vw,17px);font-weight:700;line-height:1.15;letter-spacing:-.01em;color:var(--rp-text);font-variant-numeric:tabular-nums;overflow-wrap:anywhere;}",
            "#reports-panel .rp-mini-3 span{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9px;line-height:1.3;letter-spacing:.03em;text-transform:uppercase;color:var(--rp-ash);}",
            "",
            "/* ---------- Списки и прогресс-полосы ---------- */",
            "#reports-panel .rp-row{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-top:11px;font-size:12px;line-height:1.4;}",
            "#reports-panel .rp-row:first-child{margin-top:0;}",
            "#reports-panel .rp-row-n{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--rp-text);}",
            "#reports-panel .rp-row-v{flex:0 0 auto;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10.5px;color:var(--rp-ash);font-variant-numeric:tabular-nums;white-space:nowrap;}",
            "#reports-panel .rp-meter{height:6px;margin:5px 0 2px;border-radius:999px;background:var(--rp-track);overflow:hidden;}",
            "#reports-panel .rp-meter i{display:block;height:100%;max-width:100%;border-radius:inherit;background:linear-gradient(90deg,var(--rp-amber-dim),var(--rp-amber));box-shadow:0 0 8px rgba(42,38,32,.28);transform-origin:left center;animation:rp-meter .32s ease-out both;}",
            "#reports-panel .rp-item{display:flex;align-items:flex-start;gap:10px;padding:8px 0;border-bottom:1px dashed var(--rp-line);font-size:12px;line-height:1.45;}",
            "#reports-panel .rp-item:first-child{padding-top:0;}",
            "#reports-panel .rp-item:last-child{padding-bottom:0;border-bottom:none;}",
            "#reports-panel .rp-item-m{flex:0 0 auto;padding-top:2px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9.5px;color:var(--rp-dim);white-space:nowrap;}",
            "#reports-panel .rp-item-t{min-width:0;overflow-wrap:anywhere;color:var(--rp-text);}",
            "#reports-panel .rp-item-t .rp-item-m{display:inline;padding-top:0;}",
            "",
            "/* ---------- Графики ---------- */",
            "#reports-panel .rp-line,",
            "#reports-panel .rp-bars,",
            "#reports-panel .rp-pie{display:block;max-width:100%;height:auto;}",
            "#reports-panel .rp-line{width:100%;margin:2px 0 0;overflow:visible;}",
            "#reports-panel .rp-bars{width:100%;margin:4px 0 0;overflow:visible;}",
            "#reports-panel .rp-grid-line{stroke:var(--rp-grid-line);stroke-width:1;stroke-dasharray:2 4;}",
            "#reports-panel .rp-base{stroke:var(--rp-line-2);stroke-width:1;}",
            "#reports-panel .rp-line-path{fill:none;stroke:var(--rp-amber);stroke-width:2.1;stroke-linecap:round;stroke-linejoin:round;}",
            "#reports-panel .rp-line-path.rp-mood-line,",
            "#reports-panel .rp-line.rp-mood-line .rp-line-path{stroke:var(--rp-amber);}",
            "#reports-panel .rp-area{stroke:none;}",
            "#reports-panel .rp-pt{fill:var(--rp-amber-bright);stroke:var(--rp-surface);stroke-width:1.2;transition:fill .15s ease,r .15s ease;cursor:default;}",
            "#reports-panel .rp-pt:hover{fill:var(--rp-amber);r:4px;}",
            "#reports-panel .rp-line-path.rp-s-energy{stroke:var(--rp-green);}",
            "#reports-panel .rp-line-path.rp-s-anxiety{stroke:var(--rp-pink);}",
            "#reports-panel .rp-dot-pt{fill:var(--rp-amber);stroke:var(--rp-surface);stroke-width:.8;}",
            "#reports-panel .rp-dot-pt.rp-s-energy{fill:var(--rp-green);}",
            "#reports-panel .rp-dot-pt.rp-s-anxiety{fill:var(--rp-pink);}",
            "#reports-panel .rp-legend2{display:flex;flex-wrap:wrap;align-items:center;gap:5px 14px;margin:9px 0 2px;font-size:10.5px;line-height:1.4;color:var(--rp-ash);}",
            "#reports-panel .rp-legend2 span{display:inline-flex;align-items:center;gap:6px;}",
            "#reports-panel .rp-dot{display:inline-block;flex:0 0 auto;width:7px;height:7px;border-radius:50%;vertical-align:middle;}",
            "#reports-panel .rp-c-energy{background:var(--rp-green);}",
            "#reports-panel .rp-c-anxiety{background:var(--rp-pink);}",
            "#reports-panel .rp-bars .rp-bar{transform-box:fill-box;transform-origin:center bottom;animation:rp-grow .28s ease-out both;cursor:default;transition:opacity .15s ease;}",
            "#reports-panel .rp-bars .rp-bar:hover{opacity:.8;}",
            "#reports-panel .rp-target{stroke:var(--rp-ash);stroke-width:1;stroke-dasharray:3 4;opacity:.7;}",
            "#reports-panel .rp-bars-x{display:flex;justify-content:space-between;gap:4px;margin-top:6px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9px;letter-spacing:.02em;color:var(--rp-dim);white-space:nowrap;}",
            "",
            "/* ---------- Кольцевые индикаторы ---------- */",
            "#reports-panel .rp-rings{display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:14px 8px;padding:2px 0 2px;}",
            "#reports-panel .rp-ring-cell{display:flex;flex-direction:column;align-items:center;gap:2px;min-width:0;text-align:center;}",
            "#reports-panel .rp-ring{position:relative;flex:0 0 auto;width:min(100%,108px);aspect-ratio:1/1;}",
            "#reports-panel .rp-ring svg{display:block;width:100%;height:100%;overflow:visible;animation:rp-fade .2s ease-out both;}",
            "#reports-panel .rp-ring-bg{stroke:var(--rp-track);stroke-width:7;}",
            "#reports-panel .rp-ring-fg{stroke-width:7;}",
            "#reports-panel .rp-ring-c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:0 10px;text-align:center;pointer-events:none;}",
            "#reports-panel .rp-ring-c b{max-width:100%;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:clamp(11px,3.2vw,14px);font-weight:700;line-height:1.1;letter-spacing:-.03em;color:var(--rp-text);white-space:nowrap;}",
            "#reports-panel .rp-ring-c i{max-width:100%;font-style:normal;font-size:8px;line-height:1.2;letter-spacing:.01em;color:var(--rp-ash);white-space:nowrap;}",
            "#reports-panel .rp-ring-t{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9.5px;font-weight:600;letter-spacing:.08em;line-height:1.4;text-transform:uppercase;color:var(--rp-text);}",
            "#reports-panel .rp-ring-s{max-width:150px;font-size:10px;line-height:1.35;color:var(--rp-ash);}",
            "#reports-panel .rp-pair{display:flex;align-items:center;gap:16px;}",
            "#reports-panel .rp-pair .rp-ring{width:112px;}",
            "#reports-panel .rp-pair-txt{flex:1 1 auto;min-width:0;}",
            "#reports-panel .rp-pair-txt .rp-big{margin-bottom:4px;}",
            "#reports-panel .rp-pair-txt .rp-chart-note{margin-top:0;}",
            "",
            "/* ---------- Траты: пончик и легенда ---------- */",
            "#reports-panel .rp-money{display:flex;align-items:center;gap:16px;flex-wrap:wrap;}",
            "#reports-panel .rp-money-pie{flex:0 0 auto;}",
            "#reports-panel .rp-pie{width:122px;height:122px;overflow:visible;}",
            "#reports-panel .rp-pie-bg{fill:none;stroke:var(--rp-track);stroke-width:13;}",
            "#reports-panel .rp-pie-t{fill:var(--rp-text);font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10.5px;font-weight:700;}",
            "#reports-panel .rp-legend{display:flex;flex-direction:column;gap:6px;flex:1 1 180px;min-width:0;}",
            "#reports-panel .rp-leg{display:grid;grid-template-columns:8px minmax(0,1fr) auto auto;align-items:center;gap:8px;font-size:11.5px;line-height:1.4;}",
            "#reports-panel .rp-leg i{display:block;width:8px;height:8px;border-radius:3px;}",
            "#reports-panel .rp-leg-n{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--rp-text);}",
            "#reports-panel .rp-leg-v{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10.5px;color:var(--rp-text);font-variant-numeric:tabular-nums;white-space:nowrap;}",
            "#reports-panel .rp-leg-p{min-width:32px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9.5px;color:var(--rp-dim);text-align:right;}",
            "",
            "/* ---------- Тепловая карта ---------- */",
            "#reports-panel .rp-heat{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;}",
            "#reports-panel .rp-hc{display:flex;align-items:center;justify-content:center;aspect-ratio:1/1;min-height:26px;border:1px solid var(--rp-line);border-radius:8px;background:var(--rp-chip);color:var(--rp-dim);font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8px;line-height:1;transition:transform .15s ease,border-color .15s ease;}",
            "#reports-panel .rp-hc:not(.pad):hover{transform:scale(1.08);border-color:var(--rp-amber-dim);}",
            "#reports-panel .rp-hc.pad{border-color:transparent;background:transparent;}",
            "#reports-panel .rp-hc.lvl-1{background:rgba(42,38,32,.15);border-color:rgba(42,38,32,.14);color:var(--rp-ash);}",
            "#reports-panel .rp-hc.lvl-2{background:rgba(42,38,32,.32);border-color:rgba(42,38,32,.22);color:var(--rp-amber-bright);}",
            "#reports-panel .rp-hc.lvl-3{background:rgba(42,38,32,.60);border-color:rgba(42,38,32,.42);color:#f1ebe0;}",
            "#reports-panel .rp-hc.lvl-4{background:linear-gradient(145deg,#dbd7dd,#dbd7dd);border-color:var(--ink);color:#f1ebe0;box-shadow:0 0 14px rgba(42,38,32,.28);}",
            "#reports-panel .rp-heat-l{display:flex;align-items:center;justify-content:flex-end;gap:5px;margin-top:8px;font-size:9px;color:var(--rp-dim);}",
            "#reports-panel .rp-heat-l i{display:block;width:11px;height:11px;min-height:0;aspect-ratio:auto;border-radius:3px;}",
            "",
            "/* ---------- Кнопка PDF ---------- */",
            "#reports-panel .rp-actions{display:flex;align-items:center;flex-wrap:wrap;gap:10px 14px;margin-top:16px;padding-top:2px;}",
            "#reports-panel .rp-pdf{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 22px;border:none;border-radius:14px;background:var(--rp-btn);color:var(--rp-btn-text);font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10.5px;font-weight:700;letter-spacing:.14em;cursor:pointer;box-shadow:0 10px 24px rgba(42,38,32,.20);transition:transform .18s ease,box-shadow .18s ease,filter .18s ease;}",
            "#reports-panel .rp-pdf:hover{transform:translateY(-1px);filter:brightness(1.05);box-shadow:0 14px 28px rgba(42,38,32,.26);}",
            "#reports-panel .rp-pdf:active{transform:translateY(0) scale(.985);}",
            "#reports-panel .rp-pdf-note{flex:1 1 180px;min-width:0;min-height:1px;font-size:11px;line-height:1.45;color:var(--rp-ash);overflow-wrap:anywhere;}",
            "#reports-panel .rp-pdf-note.ok{color:var(--rp-good);}",
            "#reports-panel .rp-pdf-note.bad{color:var(--rp-bad);}",
            "",
            "/* ---------- Здоровье: давление, связи, сводка для врача ---------- */",
            "#reports-panel .rp-line-path.rp-s-sys{stroke:var(--rp-amber);}",
            "#reports-panel .rp-line-path.rp-s-dia{stroke:var(--rp-blue);}",
            "#reports-panel .rp-dot-pt.rp-s-sys{fill:var(--rp-amber);}",
            "#reports-panel .rp-dot-pt.rp-s-dia{fill:var(--rp-blue);}",
            "#reports-panel .rp-c-sys{background:var(--rp-amber);}",
            "#reports-panel .rp-c-dia{background:var(--rp-blue);}",
            "#reports-panel .rp-c-pulse{background:var(--rp-pink);}",
            "#reports-panel .rp-line.rp-pulse-line .rp-pt{fill:var(--rp-pink);}",
            "#reports-panel .rp-subsep{height:1px;margin:13px 0 1px;background:var(--rp-line);}",
            "#reports-panel .rp-corr-list{display:flex;flex-direction:column;gap:10px;}",
            "#reports-panel .rp-corr{display:flex;flex-direction:column;gap:6px;padding:12px;border:1px solid var(--rp-line);border-radius:14px;background:var(--rp-chip);}",
            "#reports-panel .rp-corr-h{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 10px;}",
            "#reports-panel .rp-corr-t{font-size:12.5px;font-weight:600;line-height:1.35;color:var(--rp-text);}",
            "#reports-panel .rp-corr-tag{flex:0 0 auto;padding:2px 8px;border-radius:999px;background:var(--rp-chip-strong);color:var(--rp-amber-bright);font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;line-height:1.5;}",
            "#reports-panel .rp-corr-tag.rp-corr-weak{color:var(--rp-dim);}",
            "#reports-panel .rp-corr-bar-row{display:flex;align-items:center;gap:9px;}",
            "#reports-panel .rp-corr-track{position:relative;flex:1 1 auto;min-width:0;height:8px;border-radius:999px;background:var(--rp-track);overflow:hidden;}",
            "#reports-panel .rp-corr-zero{position:absolute;left:50%;top:0;bottom:0;width:1px;background:var(--rp-line-2);}",
            "#reports-panel .rp-corr-fill{position:absolute;top:0;bottom:0;border-radius:999px;}",
            "#reports-panel .rp-corr-fill.pos{background:linear-gradient(90deg,var(--rp-green),var(--rp-amber-bright));}",
            "#reports-panel .rp-corr-fill.neg{background:linear-gradient(90deg,var(--rp-pink),var(--rp-violet));}",
            "#reports-panel .rp-corr-r{flex:0 0 auto;min-width:72px;text-align:right;white-space:nowrap;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10px;font-weight:600;color:var(--rp-ash);font-variant-numeric:tabular-nums;}",
            "#reports-panel .rp-corr-v{font-size:12px;line-height:1.5;color:var(--rp-text);overflow-wrap:anywhere;}",
            "#reports-panel .rp-corr-legend{margin-top:11px;font-size:10.5px;line-height:1.5;color:var(--rp-ash);}",
            "#reports-panel .rp-corr-legend i{display:inline-block;width:22px;height:6px;margin-right:6px;border-radius:999px;vertical-align:middle;background:linear-gradient(90deg,var(--rp-pink),var(--rp-violet) 30%,var(--rp-amber-bright) 70%,var(--rp-green));opacity:.75;}",
            "#reports-panel .rp-corr-disc{margin-top:8px;}",
            "#reports-panel .rp-doctor-txt{padding:12px 13px;border:1px solid var(--rp-line);border-radius:14px;background:var(--rp-chip);font-size:12px;line-height:1.62;color:var(--rp-text);white-space:pre-wrap;overflow-wrap:anywhere;-webkit-user-select:text;user-select:text;font-variant-numeric:tabular-nums;cursor:text;}",
            "#reports-panel .rp-doctor-txt:focus-visible{outline:2px solid var(--rp-amber-dim);outline-offset:2px;}",
            "#reports-panel .rp-doctor-act{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-top:11px;}",
            "#reports-panel .rp-copy{min-height:42px;padding:0 20px;letter-spacing:.1em;}",
            "#reports-panel .rp-copy-hint{flex:1 1 190px;min-width:0;font-size:10.5px;line-height:1.45;color:var(--rp-ash);overflow-wrap:anywhere;}",
            "#reports-panel .rp-copy-hint.ok{color:var(--rp-good);}",
            "#reports-panel .rp-copy-hint.bad{color:var(--rp-bad);}",
            "",
            "/* ---------- Анимации ---------- */",
            "@keyframes rp-fade{from{opacity:0;transform:translateY(6px);}to{opacity:1;transform:none;}}",
            "@keyframes rp-meter{from{transform:scaleX(0);}to{transform:scaleX(1);}}",
            "@keyframes rp-grow{from{transform:scaleY(0);}to{transform:scaleY(1);}}",
            "",
            "/* ---------- Адаптив ---------- */",
            "#reports-panel .rp-kpis.rp-n5{grid-template-columns:repeat(2,minmax(0,1fr));}",
            "#reports-panel .rp-kpis.rp-n6{grid-template-columns:repeat(2,minmax(0,1fr));}",
            "@media (min-width:560px){",
            "  #reports-panel .rp-kpis{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;}",
            "  #reports-panel .rp-kpi{padding:14px 15px 13px;}",
            "  #reports-panel .rp-kpi-v{font-size:26px;}",
            "}",
            "@media (min-width:760px){",
            "  #reports-panel{padding-bottom:38px;}",
            "  #reports-panel .rp-head{margin:4px 2px 18px;}",
            "  #reports-panel .rp-brand{font-size:11px;}",
            "  #reports-panel .rp-sub{font-size:12px;}",
            "  #reports-panel .rp-tabs{flex-wrap:wrap;overflow:visible;position:static;margin:0 0 16px;padding:0;background:transparent;-webkit-backdrop-filter:none;backdrop-filter:none;}",
            "  #reports-panel .rp-tab{min-height:38px;padding:0 16px;font-size:12.5px;}",
            "  #reports-panel .rp-summary{padding:20px 22px 18px;margin-bottom:16px;border-radius:22px;}",
            "  #reports-panel .rp-sum-head{margin-bottom:10px;}",
            "  #reports-panel .rp-sum-p{font-size:13.5px;padding:10px 0;}",
            "  #reports-panel .rp-kpis{grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px;}",
            "  #reports-panel .rp-kpis.rp-n5{grid-template-columns:repeat(5,minmax(0,1fr));}",
            "  #reports-panel .rp-kpis.rp-n6{grid-template-columns:repeat(3,minmax(0,1fr));}",
            "  #reports-panel .rp-kpi{padding:16px 16px 15px;border-radius:20px;gap:6px;}",
            "  #reports-panel .rp-kpi-ic{width:30px;height:30px;border-radius:10px;}",
            "  #reports-panel .rp-kpi-ic .rp-ic{width:16px;height:16px;}",
            "  #reports-panel .rp-kpi-k{font-size:9.5px;}",
            "  #reports-panel .rp-kpi-v{font-size:27px;}",
            "  #reports-panel .rp-grid2{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;}",
            "  #reports-panel .rp-card{border-radius:22px;}",
            "  #reports-panel .rp-card-h{padding:18px 20px 0;}",
            "  #reports-panel .rp-card-b{padding:13px 20px 19px;}",
            "  #reports-panel .rp-chart-note{font-size:11px;}",
            "  #reports-panel .rp-row{font-size:12.5px;}",
            "  #reports-panel .rp-item{font-size:12.5px;}",
            "  #reports-panel .rp-actions{margin-top:20px;}",
            "  #reports-panel .rp-doctor-txt{font-size:12.5px;padding:14px 16px;}",
            "  #reports-panel .rp-corr-v{font-size:12.5px;}",
            "}",
            "@media (max-width:400px){",
            "  #reports-panel .rp-kpi{padding:12px 11px 11px;border-radius:16px;}",
            "  #reports-panel .rp-kpi-ic{width:25px;height:25px;border-radius:8px;}",
            "  #reports-panel .rp-kpi-k{font-size:8.5px;letter-spacing:.06em;}",
            "  #reports-panel .rp-card-h{padding:14px 13px 0;}",
            "  #reports-panel .rp-card-b{padding:10px 13px 14px;}",
            "  #reports-panel .rp-summary{padding:14px 13px 12px;}",
            "  #reports-panel .rp-sum-p{font-size:12px;gap:9px;}",
            "  #reports-panel .rp-rings{gap:12px 4px;grid-template-columns:repeat(auto-fit,minmax(92px,1fr));}",
            "  #reports-panel .rp-pair{gap:10px;}",
            "  #reports-panel .rp-pair .rp-ring{width:96px;}",
            "  #reports-panel .rp-pie{width:104px;height:104px;}",
            "  #reports-panel .rp-card-t{font-size:9.5px;letter-spacing:.08em;}",
            "  #reports-panel .rp-mini-3{grid-template-columns:repeat(auto-fit,minmax(68px,1fr));gap:6px;}",
            "  #reports-panel .rp-mini-3 > div{padding:8px 8px 7px;}",
            "  #reports-panel .rp-doctor-txt{font-size:11.5px;padding:10px 11px;}",
            "  #reports-panel .rp-copy{flex:1 1 100%;}",
            "  #reports-panel .rp-corr{padding:10px;}",
            "  #reports-panel .rp-corr-legend{font-size:10px;}",
            "}",
            "@media (prefers-reduced-motion:reduce){",
            "  #reports-panel *,",
            "  #reports-panel *::before,",
            "  #reports-panel *::after{animation:none !important;transition:none !important;scroll-behavior:auto !important;}",
            "}"
        ].join("\n");
        CSS_TEXT += "\n" + IG_CSS;
        return CSS_TEXT;
    }

    function injectCss() {
        try {
            if (!document.head || typeof document.createElement !== "function") return false;
            if (document.getElementById(STYLE_ID)) return true;
            /* Встроенный стиль добавляется в конец <head>, поэтому перекрывает
               старый css/reports.css, подключённый ссылкой (он остался от
               прежней версии отчётов и задаёт чёрные заливки SVG). */
            var s = document.createElement("style");
            s.id = STYLE_ID;
            s.textContent = css();
            document.head.appendChild(s);
            return true;
        } catch (e) { return false; }
    }

    /* =================================================================
       7. ПАНЕЛЬ И ОТРИСОВКА
       ================================================================= */

    function panelEl() {
        try { return document.getElementById(PANEL_ID); } catch (e) { return null; }
    }

    function ensurePanel() {
        try {
            if (!document || typeof document.createElement !== "function") return false;
            var p = panelEl();
            if (p) return true;
            var view = document.getElementById(VIEW_ID);
            if (view && typeof view.appendChild === "function") {
                var d = document.createElement("div");
                d.id = PANEL_ID;
                view.appendChild(d);
                return true;
            }
            return false;
        } catch (e) { return false; }
    }

    function render() {
        try {
            var p = panelEl();
            if (!p) {
                injectCss();
                ensurePanel();
                p = panelEl();
                if (!p) return false;
            }
            var root = rootState();
            var r = buildReport(root);
            var built = null;
            try {
                built = buildHtml(r, root);
            } catch (eBuild) {
                built = { html: '<div class="rp-head"><span class="rp-brand">АНАЛИТИКА</span></div>'
                    + '<div class="rp-empty">Отчёт по этим данным не собрался. Данные целы.</div>' };
            }
            var contentHtml = (typeof built === "string") ? built : (built && built.html) || "";
            if (PDF_NOTE) {
                contentHtml = contentHtml.replace('<div class="rp-pdf-note" id="rp-pdf-note"></div>',
                    '<div class="rp-pdf-note' + (PDF_CLASS ? " " + PDF_CLASS : "") + '" id="rp-pdf-note">' + esc(PDF_NOTE) + '</div>');
            }
            try { p.classList.add("rp-info"); } catch (eCls) {}
            var stale = !!(p.__rpHtml && p.__rpHtml !== contentHtml && p.innerHTML !== p.__rpHtml);
            if (p.__rpHtml !== contentHtml || stale) {
                p.__rpHtml = contentHtml;
                p.innerHTML = contentHtml;
            }
            bindDelegation(p);
            return true;
        } catch (e) {
            try { if (window.console && console.warn) console.warn("[reports] render:", e && e.message); } catch (e2) {}
            return false;
        }
    }

    function onEnter() {
        try {
            injectCss();
            ensurePanel();
            return render();
        } catch (e) { return false; }
    }

    function setTab(id) {
        var t = str(id);
        if (TAB_IDS.indexOf(t) < 0) return false;
        CUR_TAB = t;
        return true;
    }

    function bindDelegation(p) {
        try {
            if (!p || typeof p.addEventListener !== "function") return;
            if (p.__rpBound) return;
            p.__rpBound = true;
            p.addEventListener("click", function (ev) {
                try {
                    var t = ev && ev.target;
                    var guard = 0;
                    while (t && guard < 6) {
                        var act = t.getAttribute ? t.getAttribute("data-rp-act") : null;
                        if (act) {
                            if (act === "ask-ai") {
                                try {
                                    if (window.UiHomeModule && typeof window.UiHomeModule.openAssistant === "function") {
                                        window.UiHomeModule.openAssistant("Разбери, что стоит улучшить на этой неделе: сон, настроение, воду и привычки. Опирайся на мои данные в приложении и дай 2 конкретных шага.");
                                    }
                                } catch (eAsk) {}
                            } else if (act === "tab") {
                                if (setTab(t.getAttribute("data-tab"))) render();
                            } else if (act === "pdf") {
                                downloadPdf();
                            } else if (act === "copy-summary") {
                                copyDoctorSummary();
                            }
                            return;
                        }
                        t = t.parentNode;
                        guard++;
                    }
                } catch (e) { /* клик не должен ломать экран */ }
            });
        } catch (e) { /* тихо */ }
    }

    /* Подпись под кнопкой PDF может ещё не быть на экране (кнопку нажали до
       первого рендера, или рендер заменит разметку) — тогда держим её текст
       в последней строке на самом блоке отчётов и вставляем при рендере,
       иначе человек видит пустоту и думает, что загрузка зависла. */
    var PDF_NOTE = "";
    var PDF_CLASS = "";

    function note(msg, cls) {
        var text = str(msg);
        var kind = cls ? str(cls) : "";
        PDF_NOTE = text;
        PDF_CLASS = kind;
        var el = null;
        try { el = document.getElementById("rp-pdf-note"); } catch (e) { el = null; }
        if (!el) {
            try {
                var panel = document.getElementById(PANEL_ID);
                if (!panel) return;
                el = document.createElement("div");
                el.id = "rp-pdf-note";
                el.className = "rp-pdf-note" + (kind ? " " + kind : "");
                if (typeof panel.appendChild === "function") panel.appendChild(el);
                /* В средах без парсинга innerHTML (тесты, фейковый DOM) синхронизируем
                   подпись и в строке разметки, иначе статус PDF не виден. */
                var newHtml = '<div class="rp-pdf-note' + (kind ? " " + kind : "") + '" id="rp-pdf-note">'
                    + esc(text) + '</div>';
                try {
                    var cur = str(panel.innerHTML);
                    var re = /<div class="rp-pdf-note[^"]*" id="rp-pdf-note">[\s\S]*?<\/div>/;
                    if (re.test(cur)) {
                        panel.__rpHtml = cur.replace(re, newHtml);
                        panel.innerHTML = panel.__rpHtml;
                    }
                } catch (eS) { /* тихо */ }
            } catch (e0) { return; }
        }
        try {
            el.textContent = text;
            el.className = "rp-pdf-note" + (kind ? " " + kind : "");
        } catch (e2) { /* тихо */ }
    }

    /* =================================================================
       8. СКАЧИВАНИЕ PDF
       =================================================================
       POST /export/pdf с состоянием; ответ — application/pdf.

       Почему не <a download>: в Telegram WebView (Android/iOS) атрибут
       download игнорируется — ссылка тонет, файл не появляется, а человек
       видит «Готово». Поэтому сохраняем каскадом:
         1) Telegram.WebApp.downloadFile (Bot API 8.0+) — нативная загрузка;
         2) navigator.share({files}) — системный share sheet;
         3) <a download> — только десктоп/обычный браузер;
         4) window.open(blob) — последний шанс.
       Статус пишем по факту: «файл у тебя» не говорим, пока способ реально
       не сработал, а если не сработал ни один — честно отправляем в браузер.

       Причина «404 на скачивании»: главный скрипт index.html держит адрес
       бэкенда в window.API_BASE_URL (его читает apiFetch), а модуль раньше
       искал window.API_BASE / API_BASE / API_URL — их нет ни одного. Прошлый
       список запасных полей на всякий случай сохранён, но порядок честный:
       сначала настоящее поле приложения, потом наследие. */
    function apiBase() {
        var names = ["API_BASE_URL", "API_BASE", "API_URL"];
        for (var i = 0; i < names.length; i++) {
            var v = null;
            try { v = window[names[i]]; } catch (e) { v = null; }
            if (typeof v === "string" && v) return v.replace(/\/+$/, "");
        }
        return "";
    }

    /* Копия authHeaders() из index.html: если её нет (старый кэш главного
       скрипта), собираем заголовок сами из Telegram.WebApp.initData. */
    function tgInitData() {
        try {
            var tg = window.Telegram && window.Telegram.WebApp;
            if (tg && typeof tg.initData === "string" && tg.initData) return tg.initData;
        } catch (e) { /* тихо */ }
        return "";
    }

    function authHeaders() {
        var h = { "Content-Type": "application/json" };
        try {
            if (typeof window.authHeaders === "function") {
                var got = window.authHeaders();
                if (got && typeof got === "object") {
                    for (var k in got) {
                        if (Object.prototype.hasOwnProperty.call(got, k)) h[k] = got[k];
                    }
                    if (h["X-Telegram-Init-Data"]) return h;
                }
            }
        } catch (e) { /* тихо */ }
        var ini = tgInitData();
        if (ini) h["X-Telegram-Init-Data"] = ini;
        return h;
    }

    /* Честная подсказка для человека, если адрес бэкенда не настроен. */
    function baseHint() {
        try {
            var meta = document.querySelector ? document.querySelector('meta[name="api-base"]') : null;
            var raw = (meta && typeof meta.getAttribute === "function") ? meta.getAttribute("content") : "";
            if (!raw) return 'В <meta name="api-base"> в index.html пусто или схема не та, нужен https-адрес сервера.';
        } catch (e) { /* тихо */ }
        return "В <meta name=\"api-base\"> в index.html нужен https-адрес сервера.";
    }

    /* Разбор ответа, который сервер мог отдать не PDF-ом, а JSON-ом ошибки. */
    function readJsonError(blob, cb) {
        try {
            if (typeof window.FileReader !== "function") { cb(null); return; }
            var fr = new window.FileReader();
            fr.onload = function () {
                var data = null;
                try { data = JSON.parse(String(fr.result || "")); } catch (e) { data = null; }
                cb(data);
            };
            fr.onerror = function () { cb(null); };
            fr.readAsText(blob);
        } catch (e) { cb(null); }
    }

    /* Запасной путь: fetch + blob, если XMLHttpRequest недоступен или упал.
       apiFetch() главного скрипта не годится — он ждёт JSON, а здесь PDF. */
    function downloadViaFetch(url, body, done) {
        if (typeof window.fetch !== "function") { done(false, 0, null); return; }
        try {
            window.fetch(url, {
                method: "POST",
                headers: authHeaders(),
                body: body,
                credentials: "omit",
                redirect: "error",
                referrerPolicy: "no-referrer",
                mode: "cors"
            }).then(function (res) {
                var status = res && typeof res.status === "number" ? res.status : 0;
                if (res && res.ok && typeof res.blob === "function") {
                    return res.blob().then(function (blob) { done(true, status, blob); });
                }
                if (res && typeof res.text === "function") {
                    return res.text().then(function () { done(false, status, null); });
                }
                done(false, status, null);
            }).then(function () { /* уже отдали */ }, function () { done(false, 0, null); });
        } catch (e) { done(false, 0, null); }
    }

    /* Общий разбор ответа сервера для обоих путей. */
    function finishPdf(ok, status, blob) {
        if (ok && blob) {
            if (typeof blob.size === "number" && blob.size < 200) {
                /* сервер отдал что-то маленькое — почти наверняка JSON с причиной */
                readJsonError(blob, function (data) {
                    var reason = data && (data.detail || data.error || data.reason);
                    note("Сервер не собрал PDF" + (reason ? ": " + str(reason) : " (пустой файл). Попробуй позже."), "bad");
                });
                return false;
            }
            note("Сохраняю PDF…");
            saveBlob(blob, pdfFileName(todayIsoSafe()), function (res) {
                /* Файл собран сервером, но сохранить его в этом окружении не вышло:
                   честно сообщаем, что PDF готов, и что делать дальше. */
                if (res && res.ok === false && res.message !== SAVE_CANCEL) {
                    note("PDF готово на сервере, но сохранить не удалось: " + str(res.message || SAVE_FAIL) +
                        " Открой приложение в обычном браузере и попробуй снова.", "bad");
                }
            });
            return true;
        }
        if (ok && !blob) {
            note("Сервер ответил без файла. Попробуй позже.", "bad");
            return false;
        }
        if (status === 401) {
            note("Вход через Telegram не подтверждён. Если подписка оформлена, закрой приложение и открой его снова из бота.", "bad");
        } else if (status === 402 || status === 403) {
            note("Экспорт доступен по подписке. Проверь, что подписка активна, или оформи её в боте.", "bad");
        } else if (status === 404) {
            note("Адрес экспорта не найден (404). Похоже, адрес сервера в приложении устарел. Обнови страницу.", "bad");
        } else if (status === 413) {
            note("Слишком много данных для одного PDF. Уменьши объём записей и попробуй снова.", "bad");
        } else if (status === 429) {
            note("Слишком часто качаешь. Подожди минуту и попробуй снова.", "bad");
        } else if (status === 503) {
            note("Сервер перегружен или на обслуживании. Попробуй через минуту.", "bad");
        } else if (!status) {
            note("Сервер недоступен. PDF собрать не получилось. Проверь интернет и попробуй снова.", "bad");
        } else {
            note("Сервер не смог собрать PDF (ответ " + status + "). Попробуй позже.", "bad");
        }
        return false;
    }

    function pdfFileName(todayIsoStr) {
        var iso = toIso(todayIsoStr) || todayIsoSafe();
        return "synapse-history-" + iso + ".pdf";
    }

    /* =================================================================
       8.1. СОХРАНЕНИЕ ФАЙЛА: КАСКАД СПОСОБОВ
       ================================================================= */

    var SAVE_FAIL = "Браузер не дал сохранить. Открой приложение в браузере и попробуй снова.";
    var SAVE_FAIL_NATIVE = "Приложение не смогло сохранить PDF: в этой сборке нет нативного сохранения файлов. " +
        "Попроси бота: отправь ему команду /report — он пришлёт этот же отчёт файлом.";
    var SAVE_CANCEL = "Сохранение отменили — файл не отправлен.";
    var SAVE_MSG = {
        native: "PDF сохранён в «Загрузки» (папка Download).",
        telegram: "PDF передан в Telegram. Смотри «Загрузки» в приложении.",
        share: "PDF открыт в меню «Поделиться» — сохрани его в «Файлы».",
        anchor: "PDF скачивается. Проверь «Загрузки» браузера.",
        open: "PDF открыт в новой вкладке. Если она пустая — открой приложение в обычном браузере и попробуй снова."
    };

    /* Сколько данных готовы развернуть в data:URL для нативной загрузки.
       data:URL самодостаточен (нативный загрузчик WebView не умеет читать
       blob:), но растёт примерно на треть, поэтому большие PDF отдаём
       blob:URL — его хотя бы понимает десктопный клиент. */
    var TG_DATA_URL_MAX_BYTES = 1.5 * 1024 * 1024;

    function tgApp() {
        try {
            var tg = window.Telegram && window.Telegram.WebApp;
            if (tg && typeof tg === "object") return tg;
        } catch (e) { /* тихо */ }
        return null;
    }

    function tgPlatform() {
        var tg = tgApp();
        try { return tg && typeof tg.platform === "string" ? tg.platform : ""; } catch (e) { return ""; }
    }

    /* В мобильном вебвью <a download> бесполезен: атрибут игнорируется. */
    function isMobileTg() {
        var p = tgPlatform();
        return p === "android" || p === "android_x" || p === "ios";
    }

    function makeFile(blob, name) {
        try {
            if (typeof window.File === "function") {
                return new window.File([blob], name, { type: "application/pdf" });
            }
        } catch (e) { /* тихо */ }
        return null;
    }

    function canShareFile(file) {
        if (!file) return false;
        try {
            var nav = window.navigator;
            if (!nav || typeof nav.canShare !== "function" || typeof nav.share !== "function") return false;
            return !!nav.canShare({ files: [file] });
        } catch (e) { return false; }
    }

    /* Нативное приложение (Capacitor). В Android WebView нет рабочего
       скачивания blob:/data: — <a download> и window.open молча теряют файл,
       а раньше мы рапортовали об успехе. Сохраняет только нативный мост:
       window.Capacitor.Plugins.WidgetBridge.savePdf({ filename, data: base64 }). */
    function isNativeCapacitor(env) {
        try {
            if (env && env.nativeShell !== undefined) return !!env.nativeShell;
            var cap = window.Capacitor;
            if (!cap || typeof cap !== "object") return false;
            if (typeof cap.isNativePlatform === "function") return !!cap.isNativePlatform();
            if (typeof cap.getPlatform === "function") return cap.getPlatform() !== "web";
            return cap.platform === "android" || cap.platform === "ios";
        } catch (e) { return false; }
    }

    function nativeSaver() {
        try {
            var cap = window.Capacitor;
            if (!cap) return null;
            var plugins = cap.Plugins || {};
            var wb = plugins.WidgetBridge;
            if (wb && typeof wb.savePdf === "function") return wb;
        } catch (e) { /* тихо */ }
        return null;
    }

    function canAnchorDownload() {
        try {
            if (!document.createElement) return false;
            var a = document.createElement("a");
            return !!(a && "download" in a);
        } catch (e) { return false; }
    }

    /* Порядок способов для текущего окружения. env — только для тестов:
       можно подменить наличие способа и «мобильность», не трогая API. */
    function pickMethod(env, file) {
        env = env || {};
        var tg = tgApp();
        var mobile = env.mobile === undefined ? isMobileTg() : !!env.mobile;
        var probe = file;
        if (!probe) {
            try { probe = makeFile(new window.Blob([""], { type: "application/pdf" }), "probe.pdf"); }
            catch (e0) { probe = null; }
        }
        var nativeShell = isNativeCapacitor(env);
        var caps = {
            native: env.native === undefined ? (nativeShell && !!nativeSaver()) : !!env.native,
            telegram: env.telegram === undefined ? !!(tg && typeof tg.downloadFile === "function") : !!env.telegram,
            share: env.share === undefined ? canShareFile(probe) : !!env.share,
            anchor: env.anchor === undefined ? canAnchorDownload() : !!env.anchor,
            open: env.open === undefined ? typeof window.open === "function" : !!env.open
        };
        var list = [];
        if (caps.native) list.push("native");
        if (caps.telegram) list.push("telegram");
        if (caps.share) list.push("share");
        /* на мобильном внутри Telegram download-атрибут не работает — пропускаем */
        if (caps.anchor && !mobile) list.push("anchor");
        /* в нативном WebView window.open(blob:) показывает пустую страницу и
           врёт об успехе — без нативного моста честно уводим в бота */
        if (caps.open && !nativeShell) list.push("open");
        return list;
    }

    function blobToDataUrl(blob, cb) {
        try {
            if (typeof window.FileReader !== "function") { cb(""); return; }
            var fr = new window.FileReader();
            fr.onload = function () {
                var s = "";
                try { s = String(fr.result || ""); } catch (e) { s = ""; }
                cb(s.indexOf("data:") === 0 ? s : "");
            };
            fr.onerror = function () { cb(""); };
            fr.readAsDataURL(blob);
        } catch (e) { cb(""); }
    }

    /* Каскад сохранения. done({ok, method, message, methods}) — для тестов
       и для того, чтобы вызывающий код не гадал, что произошло. */
    function saveBlob(blob, name, done) {
        done = typeof done === "function" ? done : function () { /* тихо */ };
        var file = makeFile(blob, name);
        var methods = pickMethod(null, file);
        var idx = 0;
        var settled = false;
        var objUrl = null;
        var revokeTimer = null;

        function objectUrl() {
            if (objUrl) return objUrl;
            try {
                if (typeof URL === "undefined" || !URL.createObjectURL) return null;
                objUrl = URL.createObjectURL(blob);
            } catch (e) { objUrl = null; }
            return objUrl;
        }

        function scheduleRevoke(ms) {
            if (!objUrl || typeof setTimeout !== "function") return;
            try {
                if (revokeTimer) clearTimeout(revokeTimer);
                revokeTimer = setTimeout(function () {
                    try { URL.revokeObjectURL(objUrl); } catch (e) { /* тихо */ }
                    objUrl = null;
                }, ms || 60000);
            } catch (e) { /* тихо */ }
        }

        function finish(method, ok, message) {
            if (settled) return;
            settled = true;
            if (!ok) {
                /* отмена пользователем — не ошибка браузера, красим нейтрально */
                note(message || SAVE_FAIL, message === SAVE_CANCEL ? "" : "bad");
            } else {
                note(message || SAVE_MSG[method] || SAVE_MSG.anchor, "ok");
            }
            scheduleRevoke(method === "open" ? 180000 : 60000);
            done({ ok: !!ok, method: ok ? method : null, message: message || (ok ? SAVE_MSG[method] : SAVE_FAIL), methods: methods });
        }

        function next() {
            if (settled) return;
            if (idx >= methods.length) {
                finish(null, false, isNativeCapacitor() && !nativeSaver() ? SAVE_FAIL_NATIVE : SAVE_FAIL);
                return;
            }
            var m = methods[idx++];
            try {
                if (m === "native") tryNative();
                else if (m === "telegram") tryTelegram();
                else if (m === "share") tryShare();
                else if (m === "anchor") tryAnchor();
                else tryOpen();
            } catch (e) { next(); }
        }

        /* Нативное сохранение: base64 отдаём в Capacitor-плагин WidgetBridge.savePdf.
           Успех засчитываем только после resolve промиса. */
        function tryNative() {
            var wb = nativeSaver();
            if (!wb) { next(); return; }
            blobToDataUrl(blob, function (dataUrl) {
                if (settled) return;
                var mark = "base64,";
                var pos = typeof dataUrl === "string" ? dataUrl.indexOf(mark) : -1;
                if (pos < 0) { next(); return; }
                var b64 = dataUrl.slice(pos + mark.length);
                if (!b64) { next(); return; }
                var res;
                try {
                    res = wb.savePdf({ filename: name, data: b64 });
                } catch (e) { next(); return; }
                if (res && typeof res.then === "function") {
                    res.then(function () { finish("native", true); }, function () { next(); });
                } else {
                    finish("native", true);
                }
            });
        }

        function tryTelegram() {
            var tg = tgApp();
            if (!tg || typeof tg.downloadFile !== "function") { next(); return; }

            function attempt(u, hadData) {
                if (settled) return;
                if (!u) { next(); return; }
                try {
                    tg.downloadFile({ url: u, file_name: name });
                    finish("telegram", true);
                } catch (e1) {
                    /* data:URL не приняли — пробуем blob:URL, прежде чем уйти дальше */
                    if (hadData) {
                        var alt = objectUrl();
                        if (alt) {
                            try { tg.downloadFile({ url: alt, file_name: name }); finish("telegram", true); return; } catch (e2) { /* тихо */ }
                        }
                    }
                    next();
                }
            }

            /* большой PDF не разворачиваем в data:URL — это лишняя треть размера */
            if (typeof blob.size === "number" && blob.size > TG_DATA_URL_MAX_BYTES) {
                attempt(objectUrl(), false);
                return;
            }
            blobToDataUrl(blob, function (dataUrl) {
                attempt(dataUrl || objectUrl(), !!dataUrl);
            });
        }

        function tryShare() {
            var nav = window.navigator;
            if (!file || !nav || typeof nav.share !== "function" || !canShareFile(file)) { next(); return; }
            var res;
            try {
                res = nav.share({ files: [file], title: name });
            } catch (e) { next(); return; }
            if (res && typeof res.then === "function") {
                res.then(function () { finish("share", true); }, function (err) {
                    if (settled) return;
                    var nm = err && err.name;
                    if (nm === "AbortError") { finish("share", false, SAVE_CANCEL); return; }
                    next();
                });
            } else {
                /* очень старый вебвью: share без промиса — считаем, что лист открылся */
                finish("share", true);
            }
        }

        function tryAnchor() {
            var u = objectUrl();
            if (!u || !document.body || typeof document.createElement !== "function") { next(); return; }
            try {
                var a = document.createElement("a");
                a.href = u;
                a.download = name;
                a.rel = "noopener";
                try { a.style.display = "none"; } catch (e0) { /* тихо */ }
                document.body.appendChild(a);
                if (typeof a.click !== "function") {
                    try { document.body.removeChild(a); } catch (e1) { /* тихо */ }
                    next();
                    return;
                }
                a.click();
                try { document.body.removeChild(a); } catch (e2) { /* тихо */ }
                finish("anchor", true);
            } catch (e) { next(); }
        }

        function tryOpen() {
            var u = objectUrl();
            if (!u || typeof window.open !== "function") { next(); return; }
            var w = null;
            try { w = window.open(u, "_blank"); } catch (e) { w = null; }
            if (!w) { next(); return; }
            finish("open", true);
        }

        next();
    }

    function downloadPdf() {
        var base = apiBase();
        var url = base + "/export/pdf";
        var st = rootState() || {};
        var body;
        try { body = JSON.stringify({ state: st }); } catch (e) {
            note("Не получилось собрать данные для PDF.", "bad");
            return false;
        }
        /* Без адреса сервера запрос уходит на тот же домен, где открыта
           страница (Vercel) — и получает 404. Честно говорим об этом. */
        if (!base) {
            note(str("Адрес сервера не задан, поэтому скачивание некуда отправить. ") + str(baseHint()), "bad");
            return false;
        }
        note("Собираю PDF…");
        var xhr;
        try { xhr = new XMLHttpRequest(); } catch (e2) {
            /* Telegram-вебвью без XHR: не сдаёмся, идём через fetch */
            downloadViaFetch(url, body, function (ok, status, blob) {
                finishPdf(ok, status, blob);
            });
            return true;
        }
        try {
            xhr.open("POST", url, true);
            xhr.responseType = "blob";
            xhr.timeout = 45000;
            var hdrs = authHeaders();
            for (var hk in hdrs) {
                if (Object.prototype.hasOwnProperty.call(hdrs, hk)) xhr.setRequestHeader(hk, hdrs[hk]);
            }
        } catch (e3) {
            note("Запрос за PDF не ушёл.", "bad");
            return false;
        }
        xhr.onload = function () {
            try {
                var ok = xhr.status === 200 && !!xhr.response;
                finishPdf(ok, xhr.status, xhr.response);
            } catch (e4) { note("PDF не сохранился.", "bad"); }
        };
        xhr.onerror = function () {
            /* сеть/прокси отказали — пробуем fetch, он умеет другое */
            try {
                downloadViaFetch(url, body, function (ok, status, blob) {
                    finishPdf(ok, status, blob);
                });
            } catch (e5) {
                note("Сервер недоступен. PDF собрать не получилось. Проверь интернет и попробуй снова.", "bad");
            }
        };
        xhr.ontimeout = function () { note("Сервер молчит. Попробуй позже.", "bad"); };
        try {
            xhr.send(body);
        } catch (e5) {
            downloadViaFetch(url, body, function (ok, status, blob) {
                finishPdf(ok, status, blob);
            });
            return true;
        }
        return true;
    }

    /* =================================================================
       8.2. ТЕСТОВАЯ ТОЧКА
       =================================================================
       Даёт headless-странице прогнать ветки каскада с заглушками Telegram,
       navigator.share и <a download>. В обычной работе не используется. */
    window.__reportsPdfTest = {
        finishPdf: finishPdf,
        saveBlob: saveBlob,
        pickMethod: pickMethod,
        pdfFileName: pdfFileName,
        note: function (msg, cls) { note(msg, cls); },
        noteText: function () { return PDF_NOTE; },
        noteClass: function () { return PDF_CLASS; },
        messages: SAVE_MSG,
        failMessage: SAVE_FAIL,
        failNativeMessage: SAVE_FAIL_NATIVE,
        cancelMessage: SAVE_CANCEL,
        isNative: function () { return isNativeCapacitor(); },
        hasNativeSaver: function () { return !!nativeSaver(); }
    };

    /* =================================================================
       9. ПУБЛИЧНЫЙ API И ИНИЦИАЛИЗАЦИЯ
       ================================================================= */

    var _ui = {
        esc: esc,
        money: money,
        moneyFmt: money,
        periodLabel: periodLabel,
        bounds: bounds,
        prevBounds: prevBounds,
        changePct: changePct,
        changeCell: changeCell,
        downloadPdf: downloadPdf,
        pdfFileName: pdfFileName,
        apiBase: apiBase,
        note: note
    };

    window.ReportsModule = {
        render: render,
        onEnter: onEnter,
        period: function () { return period(); },
        setPeriod: function () {
            try { return setPeriod("all"); } catch (e) { return "all"; }
        },
        buildReport: function (st, p) {
            try { return buildReport(st === undefined ? rootState() : st, p || period()); }
            catch (e) { return { period: "all", label: "за всё время", hasData: false, summary: [] }; }
        },
        normalizeState: normalizeState,
        setTab: function (id) { return setTab(id); },
        currentTab: function () { return CUR_TAB; },
        _ui: _ui,
        _buildHtml: function (r) {
            try { return buildHtml(r || buildReport(rootState())); } catch (e) { return { html: "" }; }
        }
    };

    function init() {
        try {
            injectCss();
            ensurePanel();
            render();
        } catch (e) { /* тихо */ }
        window.__MODULES = window.__MODULES || {};
        window.__MODULES["reports"] = true;
    }

    if (typeof document !== "undefined" && document.readyState === "loading") {
        try { document.addEventListener("DOMContentLoaded", init); }
        catch (e) { init(); }
    } else {
        init();
    }

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["reports"] = true;
})();
