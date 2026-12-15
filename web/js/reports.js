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
   Если за период данных нет — честное «нет данных за период». Ни одного
   выдуманного числа: пустой график не рисуется, вместо него подпись.

   UI:
     * переключатель ДЕНЬ / МЕСЯЦ / ГОД — выбор хранится в
       state.modules.reports.period и переживает перезапуск;
     * SVG-графики без библиотек: линия настроения, столбики по дням,
       кольца долей трат, тепловая карта дней месяца (CSS-сетка), таблица
       показателей с изменением к прошлому периоду (%, SVG-стрелка);
     * сводка 3–5 строк простым русским языком;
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

    var PERIODS = ["day", "month", "year"];
    var PERIOD_RU = { day: "ДЕНЬ", month: "МЕСЯЦ", year: "ГОД" };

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
       1. ВЫБОР ПЕРИОДА
       ================================================================= */

    /* Текущий период. Хранится в state.modules.reports.period, с проверкой.
       Если модуля нет, смотрим ещё и голую запись state.reportsPeriod —
       состояние могло прийти из старой версии бэкапа. */
    function period() {
        var st = rootState();
        var rep = moduleOf(st, "reports");
        var p = rep ? str(rep.period) : str(st ? st.reportsPeriod : "");
        return PERIODS.indexOf(p) >= 0 ? p : "month";
    }

    /* Сохранить выбор. Пишем ТОЛЬКО в state.modules.reports.period.
       Возвращает фактический период: незнакомое значение (опечатка, старые
       данные) честно превращается в «месяц», а не падает. Экран обновляем
       сразу, не дожидаясь switchView: иначе кнопки показывали бы старый
       выбор до следующего перерисовывания. */
    function setPeriod(p) {
        var raw = str(p);
        var next = PERIODS.indexOf(raw) >= 0 ? raw : "month";
        try {
            var st = rootState();
            if (!st) return next;
            if (!obj(st.modules)) st.modules = {};
            if (!obj(st.modules.reports)) st.modules.reports = { v: 1 };
            st.modules.reports.period = next;
            if (typeof saveState === "function") {
                try { saveState(); } catch (eSave) { /* тихо */ }
            }
        } catch (e) { /* тихо */ }
        try { render(); } catch (eRedraw) { /* тихо */ }
        return next;
    }

    /* Границы периода в ISO. nowIso — «сегодня»; для проверок можно задать. */
    function bounds(p, nowIso) {
        var today = parseIso(nowIso || todayIsoSafe());
        if (today === null) return null;
        var d = new Date(today);
        var y = d.getUTCFullYear(), mo = d.getUTCMonth(), day = d.getUTCDate();
        var fromTs, toTs;
        if (p === "day") {
            fromTs = today; toTs = today;
        } else if (p === "year") {
            fromTs = Date.UTC(y, 0, 1);
            toTs = Date.UTC(y, 11, 31);
        } else {
            fromTs = Date.UTC(y, mo, 1);
            toTs = Date.UTC(y, mo + 1, 0);
        }
        return {
            period: p,
            from: isoFromTs(fromTs),
            to: isoFromTs(toTs),
            fromTs: fromTs,
            toTs: toTs,
            days: Math.round((toTs - fromTs) / 86400000) + 1,
            /* Дней текущего периода, которые уже прошли (год 31.12 не
               засчитывает будущее): по ним считается «активных из N». */
            elapsedDays: Math.max(1, Math.min(
                Math.round((today - fromTs) / 86400000) + 1,
                Math.round((toTs - fromTs) / 86400000) + 1
            )),
            year: y,
            month: mo + 1,
            day: day,
            nowIso: isoFromTs(today)
        };
    }

    /* Предыдущий период той же длины (день → вчера, месяц → прошлый месяц,
       год → прошлый год). Нужен для колонки «изменение». */
    function prevBounds(b) {
        if (!b) return null;
        if (b.period === "day") {
            var a = b.fromTs - 86400000;
            return { from: isoFromTs(a), to: isoFromTs(a), fromTs: a, toTs: a, days: 1 };
        }
        if (b.period === "year") {
            var y = b.year - 1;
            return { from: y + "-01-01", to: y + "-12-31", fromTs: Date.UTC(y, 0, 1), toTs: Date.UTC(y, 11, 31), days: (isLeap(y) ? 366 : 365) };
        }
        var m = b.month - 2, yy = b.year;
        if (m < 0) { m = 11; yy--; }
        var f = Date.UTC(yy, m, 1), t = Date.UTC(yy, m + 1, 0);
        return { from: isoFromTs(f), to: isoFromTs(t), fromTs: f, toTs: t, days: Math.round((t - f) / 86400000) + 1 };
    }

    function isLeap(y) {
        return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    }

    function inRange(iso, from, to) {
        return !!iso && iso >= from && iso <= to;
    }

    function periodLabel(b) {
        if (!b) return "";
        if (b.period === "day") {
            var d = new Date(b.fromTs);
            return d.getUTCDate() + " " + MONTH_GEN[d.getUTCMonth()] + " " + b.year;
        }
        if (b.period === "year") return "весь " + b.year + " год";
        return MONTH_NOM[b.month - 1] + " " + b.year;
    }

    function prevLabel(b) {
        var pb = prevBounds(b);
        if (!pb) return "";
        if (b.period === "day") return "позавчера";
        if (b.period === "year") return String(b.year - 1);
        return "прошлый месяц";
    }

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

    /* Сводка по периоду и сравнение с прошлым. Возвращает плоский объект:
       {range, prevRange, label, days, hasData, mood:{avg,count,series,prev},
        sleep:{avg,count}, habits:{days,total,prevDays}, kcal:{avg,count},
        water:{avgMl,count}, money:{expense,income,byCat,savedPct,prevExpense},
        symptoms:{days}, xp:{total,level,courses,prevCourses}, activeDays,
        bestDay, summary:[строки]} */
    function summarize(st, b) {
        var rows = dailyRows(st, b);
        var prev = prevBounds(b);
        var prevRows = prev ? dailyRows(st, prev) : [];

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
        var prevMood = [], prevHbDays = 0;
        for (i = 0; i < prevRows.length; i++) {
            if (prevRows[i].mood !== null) prevMood.push(prevRows[i].mood);
            if (prevRows[i].habits > 0) prevHbDays++;
        }

        /* --- деньги --- */
        var ops = financeOps(st), expense = 0, income = 0, byCat = {}, prevExpense = 0;
        for (i = 0; i < ops.length; i++) {
            var o = ops[i];
            var inCur = inRange(o.date, b.from, b.to);
            var inPrev = prev && inRange(o.date, prev.from, prev.to);
            if (inCur) {
                if (o.kind === "expense") {
                    expense += o.amount;
                    byCat[o.cat] = (byCat[o.cat] || 0) + o.amount;
                } else {
                    income += o.amount;
                }
            }
            if (inPrev && o.kind === "expense") prevExpense += o.amount;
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
            prevRows: prevRows,
            mood: {
                avg: moodVals.length ? round1(avg(moodVals)) : null,
                count: moodVals.length,
                prevAvg: prevMood.length ? round1(avg(prevMood)) : null,
                prevCount: prevMood.length
            },
            sleep: {
                avg: sleepVals.length ? round1(avg(sleepVals)) : null,
                count: sleepVals.length,
                min: sleepVals.length ? Math.min.apply(null, sleepVals) : null
            },
            habits: {
                days: hbDays,
                total: hbTotal,
                prevDays: prevHbDays,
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
                prevExpense: Math.round(prevExpense * 100) / 100,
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
            return ["Пока пусто: " + periodLabel(b) + ". Ни одной записи.",
                "Отметь настроение, привычку или трату, и отчёт соберётся сам."];
        }
        if (r.mood.avg !== null) {
            var s = "Настроение в среднем " + String(r.mood.avg).replace(".", ",") + " из 10";
            if (r.mood.prevAvg !== null) {
                var dm = round1(r.mood.avg - r.mood.prevAvg);
                if (dm > 0) s += ", лучше на " + String(dm).replace(".", ",");
                else if (dm < 0) s += ", ниже на " + String(Math.abs(dm)).replace(".", ",");
                else s += ", ровно как в прошлом периоде";
            }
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
            if (r.money.prevExpense > 0) {
                var ch = changePct(r.money.expense, r.money.prevExpense);
                if (ch !== null) m += ch > 0 ? ", больше прошлого на " + ch + "%"
                    : (ch < 0 ? ", меньше прошлого на " + Math.abs(ch) + "%" : ", как в прошлом");
            }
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
            out.push("Записи за период есть, но для сводки мало.");
        }
        return out.slice(0, 5);
    }

    /* Публичная чистая функция:
       buildReport(state, periodOrNowIso) → отчёт. Второй аргумент — либо
       «day»/«month»/«year», либо ISO-дата «сегодня» (для проверок). */
    function buildReport(st, periodOrNowIso) {
        var p = periodOrNowIso;
        var nowIso = null;
        if (PERIODS.indexOf(p) < 0) {
            if (typeof p === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p)) nowIso = p;
            p = "month";
        } else {
            var stp = moduleOf(st, "reports");
            if (stp && str(stp.now) && /^\d{4}-\d{2}-\d{2}$/.test(str(stp.now))) nowIso = str(stp.now);
        }
        var b = bounds(p, nowIso || todayIsoSafe());
        if (!b) return { period: p, label: "", hasData: false, summary: ["За этот период записей нет."] };
        var norm = normalizeState(st);
        var rep = summarize(norm, b);
        /* Добавляем сводку прошлого периода — колонка «прошлый период». */
        try {
            var prev = prevBounds(b);
            rep.prev = prev ? summarizeRows(norm, prev, rep.prevRows || []) : null;
        } catch (ePrev) {
            rep.prev = null;
        }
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
    var CAT_COLORS = ["#e2be7d", "#c9a56a", "#a8865a", "#8a6f4d", "#6d5840", "#7a7a7a", "#4a4a4a"];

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
            gifts: "Подарки", other: "Прочее", salary: "Зарплата", side: "Подработка"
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
        var icon = zero
            ? '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2 6h8"></path><path d="M7 3l3 3-3 3"></path></svg>'
            : (up
                ? '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M6 10V2"></path><path d="M3 5l3-3 3 3"></path></svg>'
                : '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M6 2v8"></path><path d="M3 7l3 3 3-3"></path></svg>');
        var txt = zero ? "0%" : (up ? "+" : "") + pct + "%";
        return '<span class="' + cls + '">' + icon + esc(txt) + '</span>';
    }

    /* =================================================================
       5. РАЗМЕТКА ПАНЕЛИ
       ================================================================= */

    /* Переключатель. Выбранная кнопка первой в строке атрибутов, чтобы её
       было просто найти и в вёрстке, и автотестами: data-period="…"
       aria-selected="true" class="rp-sw on". */
    function periodSwitch(cur) {
        var out = '<div class="rp-switch" role="tablist" aria-label="Период отчёта">';
        for (var i = 0; i < PERIODS.length; i++) {
            var p = PERIODS[i], on = (p === cur);
            out += '<button type="button" role="tab" data-period="' + p + '" aria-selected="' + (on ? "true" : "false") +
                '" class="rp-sw' + (on ? " on" : "") + '" aria-current="' + (on ? "true" : "false") +
                '" data-rp-act="period">'
                + esc(PERIOD_RU[p]) + '</button>';
        }
        return out + '</div>';
    }

    function kpiHtml(r) {
        var tiles = [];
        if (r.mood.avg !== null) tiles.push({ k: "НАСТРОЕНИЕ", v: String(r.mood.avg).replace(".", ",") + "/10", note: "отметок " + r.mood.count });
        if (r.sleep.count > 0) tiles.push({ k: "СОН", v: String(r.sleep.avg).replace(".", ",") + " ч", note: "записей " + r.sleep.count });
        if (r.habits.days > 0) tiles.push({ k: "ПРИВЫЧКИ", v: r.habits.days + "/" + r.elapsedDays, note: "дней с отметками" });
        if (r.money.expense > 0) tiles.push({ k: "ТРАТЫ", v: money(r.money.expense), note: r.money.byCat.length + " категорий" });
        if (r.kcal.avg !== null) tiles.push({ k: "КАЛОРИИ", v: String(r.kcal.avg), note: "ккал в день" });
        if (r.water.avgMl !== null) tiles.push({ k: "ВОДА", v: String(r.water.avgMl), note: "мл в день" });
        if (r.activeDays > 0) tiles.push({ k: "АКТИВНЫХ ДНЕЙ", v: String(r.activeDays), note: "из " + r.elapsedDays });
        if (r.xp.total > 0) tiles.push({ k: "ОПЫТ", v: r.xp.total + " XP", note: "уровень " + r.xp.level });
        if (!tiles.length) return "";
        var out = '<div class="rp-kpis">';
        for (var i = 0; i < tiles.length && i < 8; i++) {
            out += '<div class="rp-kpi"><span class="rp-kpi-k">' + esc(tiles[i].k) + '</span>'
                + '<span class="rp-kpi-v">' + esc(tiles[i].v) + '</span>'
                + '<span class="rp-kpi-n">' + esc(tiles[i].note) + '</span></div>';
        }
        return out + '</div>';
    }

    function moodSection(r) {
        if (r.mood.avg === null) {
            return '<div class="rp-empty">Настроение за период не отмечено ни разу.</div>';
        }
        var labels = [], values = [], i;
        for (i = 0; i < r.rows.length; i++) {
            labels.push(shortDay(r.rows[i].iso));
            values.push(r.rows[i].mood);
        }
        return '<div class="rp-chart">' + moodLineSvg(r.rows) + '</div>'
            + '<div class="rp-chart-note">среднее ' + esc(String(r.mood.avg).replace(".", ",")) + ' из 10 · отметок '
            + r.mood.count + '</div>';
    }

    function shortDay(iso) {
        var t = parseIso(iso);
        if (t === null) return "";
        return String(new Date(t).getUTCDate());
    }

    function moneySection(r) {
        if (!r.money.byCat.length && r.money.income <= 0) {
            return '<div class="rp-empty">Трат и приходов за период не записано.</div>';
        }
        var total = 0, i;
        for (i = 0; i < r.money.byCat.length; i++) total += r.money.byCat[i].amount;
        var out = '<div class="rp-money">';
        out += '<div class="rp-money-pie">' + catPieSvg(r.money.byCat, total) + '</div>';
        out += '<div class="rp-legend">';
        for (i = 0; i < r.money.byCat.length; i++) {
            var c = r.money.byCat[i];
            var pct = total > 0 ? Math.round((c.amount / total) * 100) : 0;
            out += '<div class="rp-leg"><i style="background:' + CAT_COLORS[i % CAT_COLORS.length] + '"></i>'
                + '<span class="rp-leg-n">' + esc(catName(c.cat)) + '</span>'
                + '<span class="rp-leg-v">' + esc(money(c.amount)) + '</span>'
                + '<span class="rp-leg-p">' + pct + '%</span></div>';
        }
        out += '</div></div>';
        out += '<div class="rp-chart-note">траты ' + esc(money(r.money.expense))
            + (r.money.income > 0 ? ' · приход ' + esc(money(r.money.income)) : '')
            + (r.money.savedPct !== null ? ' · отложено ' + r.money.savedPct + '%' : '') + '</div>';
        return out;
    }

    function barsSection(r) {
        var p = r.period;
        if (p === "year") {
            /* Год: столбики по месяцам. */
            var months = [], counts = [], i, j;
            var spendBy = [];
            for (i = 0; i < 12; i++) { months.push(String(i + 1)); counts.push(0); spendBy.push(0); }
            var moodBy = [];
            for (i = 0; i < 12; i++) moodBy.push(0);
            for (i = 0; i < r.rows.length; i++) {
                var t = parseIso(r.rows[i].iso);
                if (t === null) continue;
                var m = new Date(t).getUTCMonth();
                if (r.rows[i].habits > 0) counts[m]++;
            }
            if (!counts.some(function (v) { return v > 0; })) {
                return '<div class="rp-empty">Отметок привычек по месяцам нет.</div>';
            }
            return barsSvg(counts, null, "Дней с привычками по месяцам", "дней")
                + '<div class="rp-chart-note">январь → декабрь</div>';
        }
        var vals = [], labels = [], any = false;
        for (i = 0; i < r.rows.length; i++) {
            vals.push(r.rows[i].habits);
            labels.push(shortDay(r.rows[i].iso));
            if (r.rows[i].habits > 0) any = true;
        }
        if (!any) return '<div class="rp-empty">Привычки за период не отмечены.</div>';
        return barsSvg(vals, labels, "Отметки привычек по дням", "отметок");
    }

    function tableHtml(r) {
        var rows = [];
        var cmpMood = changePct(r.mood.avg, r.mood.prevAvg);
        /* Предыдущий период берём из его собственной сводки — так сравнение
           честно стоит ровно под числом «сейчас». */
        var pr = r.prev || {};
        var pm = pr.mood || {}, ps = pr.sleep || {}, ph = pr.habits || {},
            pk = pr.kcal || {}, pw = pr.water || {}, pmo = pr.money || {},
            psy = pr.symptoms || {}, pxp = pr.xp || {};
        rows.push({
            k: "Настроение", v: r.mood.avg === null ? "нет" : String(r.mood.avg).replace(".", ",") + "/10",
            pv: pm.avg === undefined || pm.avg === null ? "нет" : String(pm.avg).replace(".", ","),
            d: r.mood.prevAvg === null ? null : cmpMood, up: true, have: r.mood.avg !== null
        });
        rows.push({
            k: "Сон", v: r.sleep.avg === null ? "нет" : String(r.sleep.avg).replace(".", ",") + " ч",
            pv: ps.avg === undefined || ps.avg === null ? "нет" : String(ps.avg).replace(".", ","),
            d: changePct(r.sleep.avg, ps.avg === undefined ? null : ps.avg), up: true, have: r.sleep.count > 0
        });
        rows.push({
            k: "Дней с привычками",
            v: r.habits.days > 0 ? String(r.habits.days) : "нет",
            pv: (ph.days || 0) > 0 ? String(ph.days) : "нет",
            d: changePct(r.habits.days, r.habits.prevDays), up: true, have: r.habits.days > 0
        });
        rows.push({
            k: "Траты",
            v: r.money.expense > 0 ? money(r.money.expense) : "нет",
            pv: (pmo.expense || 0) > 0 ? money(pmo.expense) : "нет",
            d: changePct(r.money.expense, r.money.prevExpense), up: false, have: r.money.expense > 0
        });
        rows.push({
            k: "Приход", v: r.money.income > 0 ? money(r.money.income) : "нет",
            pv: (pmo.income || 0) > 0 ? money(pmo.income) : "нет",
            d: changePct(r.money.income, pmo.income === undefined ? null : pmo.income), up: true, have: r.money.income > 0
        });
        rows.push({
            k: "Калории в день", v: r.kcal.avg === null ? "нет" : String(r.kcal.avg),
            pv: pk.avg === undefined || pk.avg === null ? "нет" : String(pk.avg),
            d: changePct(r.kcal.avg, pk.avg === undefined ? null : pk.avg), up: true, have: r.kcal.avg !== null
        });
        rows.push({
            k: "Вода в день", v: r.water.avgMl === null ? "нет" : String(r.water.avgMl) + " мл",
            pv: pw.avgMl === undefined || pw.avgMl === null ? "нет" : String(pw.avgMl) + " мл",
            d: changePct(r.water.avgMl, pw.avgMl === undefined ? null : pw.avgMl), up: true, have: r.water.avgMl !== null
        });
        rows.push({
            k: "Дней с симптомами", v: r.symptoms.days > 0 ? String(r.symptoms.days) : "нет",
            pv: (psy.days || 0) > 0 ? String(psy.days) : "нет",
            d: null, up: false, have: r.symptoms.days > 0
        });
        rows.push({
            k: "Курсов пройдено", v: r.xp.courses > 0 ? String(r.xp.courses) : "нет",
            pv: (pxp.courses || 0) > 0 ? String(pxp.courses) : "нет",
            d: changePct(r.xp.courses, pxp.courses === undefined ? null : pxp.courses), up: true, have: r.xp.courses > 0
        });

        /* Три колонки: «сейчас», число за прошлый период, изменение в % со
           SVG-стрелкой. Нечего сравнивать — честное «—», без выдумок. */
        var out = '<table class="rp-table"><thead><tr><th>Показатель</th><th>Сейчас</th><th>'
            + esc(prevLabelFor(r)) + '</th><th>Δ</th></tr></thead><tbody>';
        for (var i = 0; i < rows.length; i++) {
            var row = rows[i];
            out += '<tr' + (row.have ? '' : ' class="rp-tr-empty"') + '><td>' + esc(row.k) + '</td>'
                + '<td>' + esc(row.v) + '</td>'
                + '<td>' + esc(row.pv === undefined || row.pv === null ? "нет" : row.pv) + '</td>'
                + '<td>' + (row.d === null || row.d === undefined
                    ? '<span class="rp-delta rp-delta-na">нет</span>' : changeCell(row.d, row.up))
                + '</td></tr>';
        }
        return out + '</tbody></table>';
    }

    function prevLabelFor(r) {
        if (r.period === "day") return "к вчера";
        if (r.period === "year") return "к прошлому году";
        return "к прошлому";
    }

    function summaryHtml(r) {
        var out = '<div class="rp-summary">';
        for (var i = 0; i < r.summary.length; i++) {
            out += '<p class="rp-sum-p"><span class="rp-sum-n">' + pad2(i + 1) + '</span>'
                + esc(r.summary[i]) + '</p>';
        }
        return out + '</div>';
    }

    /* Основная разметка. Публичная для проверок. */
    function buildHtml(r) {
        var out = ''
            + '<div class="rp-head">'
            + '<span class="rp-brand">ОТЧЁТЫ // ' + esc(PERIOD_RU[r.period] || "МЕСЯЦ") + '</span>'
            + '<span class="rp-brand-r">' + esc(r.label) + '</span>'
            + '</div>'
            + periodSwitch(r.period);

        if (!r.hasData) {
            out += '<div class="rp-empty rp-empty-big">Пусто: ' + esc(r.label)
                + '. Отметь настроение, привычку или трату, и будет о чём рассказать.</div>'
                + summaryHtml(r)
                + '<div class="rp-actions"><button type="button" class="rp-pdf" data-rp-act="pdf">СКАЧАТЬ PDF</button></div>';
            return { html: out, exports: { html: out, text: "" } };
        }

        out += summaryHtml(r);
        out += kpiHtml(r);

        out += '<div class="rp-sec">'
            + '<div class="rp-sec-h"><span>ПОКАЗАТЕЛИ</span><span class="rp-sec-r">прошлый период</span></div>'
            + tableHtml(r)
            + '</div>';

        out += '<div class="rp-sec">'
            + '<div class="rp-sec-h"><span>НАСТРОЕНИЕ</span><span class="rp-sec-r">шкала 1–10</span></div>'
            + moodSection(r)
            + '</div>';

        out += '<div class="rp-sec">'
            + '<div class="rp-sec-h"><span>ДНИ</span><span class="rp-sec-r">отметки привычек</span></div>'
            + barsSection(r)
            + '</div>';

        var heat = r.period === "year" ? "" : heatmapHtml(r.rows, parseIso(r.from) || 0);
        if (heat) {
            out += '<div class="rp-sec">'
                + '<div class="rp-sec-h"><span>КАРТА ДНЕЙ</span><span class="rp-sec-r">насыщенность: активность</span></div>'
                + heat
                + '</div>';
        }

        out += '<div class="rp-sec">'
            + '<div class="rp-sec-h"><span>ДЕНЬГИ</span><span class="rp-sec-r">доли трат</span></div>'
            + moneySection(r)
            + '</div>';

        out += '<div class="rp-actions"><button type="button" class="rp-pdf" data-rp-act="pdf">СКАЧАТЬ PDF</button>'
            + '<div class="rp-pdf-note" id="rp-pdf-note"></div></div>';

        return { html: out };
    }

    /* =================================================================
       6. CSS
       ================================================================= */

    function css() {
        var P = "#" + PANEL_ID;
        return "" +
            P + "{font-family:'JetBrains Mono',monospace;}" +
            P + " .rp-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px;" +
            "font-size:9px;letter-spacing:.12em;color:var(--ash);text-transform:uppercase;margin-bottom:8px;}" +
            P + " .rp-brand{color:var(--amber);}" +
            P + " .rp-brand-r{color:var(--ash-dark);}" +
            P + " .rp-switch{display:grid;grid-template-columns:repeat(3,1fr);gap:0;border:1px solid var(--line);" +
            "margin-bottom:10px;}" +
            P + " .rp-sw{min-height:34px;background:var(--bg-panel-2);border:none;border-right:1px solid var(--line);" +
            "color:var(--ash);font-family:'JetBrains Mono',monospace;font-size:9px;letter-spacing:.12em;cursor:pointer;" +
            "transition:background .15s,color .15s;}" +
            P + " .rp-sw:last-child{border-right:none;}" +
            P + " .rp-sw.on{background:rgba(226,190,125,.14);color:var(--amber-bright);box-shadow:inset 0 -2px 0 var(--amber);}" +
            P + " .rp-sw:active{color:var(--amber);}" +
            P + " .rp-empty{font-size:10px;line-height:1.55;color:var(--ash);border-left:2px solid var(--line-bright);" +
            "padding:6px 0 6px 9px;margin:6px 0;}" +
            P + " .rp-empty-big{border-left-color:var(--amber-dim);color:var(--text);}" +
            P + " .rp-summary{margin-bottom:10px;border:1px solid var(--line);background:var(--bg-panel-2);padding:8px 9px;}" +
            P + " .rp-sum-p{font-size:10px;line-height:1.5;color:var(--text);margin:0 0 4px;display:flex;gap:6px;}" +
            P + " .rp-sum-p:last-child{margin-bottom:0;}" +
            P + " .rp-sum-n{flex:0 0 auto;color:var(--amber-dim);}" +
            P + " .rp-kpis{display:grid;grid-template-columns:repeat(2,1fr);gap:5px;margin-bottom:10px;}" +
            P + " .rp-kpi{display:flex;flex-direction:column;gap:1px;background:var(--bg-panel-2);" +
            "border:1px solid var(--line);padding:6px 7px;min-width:0;}" +
            P + " .rp-kpi-k{font-size:7.5px;letter-spacing:.1em;color:var(--ash-dark);}" +
            P + " .rp-kpi-v{font-size:13px;font-weight:700;color:var(--amber-bright);overflow-wrap:anywhere;}" +
            P + " .rp-kpi-n{font-size:8px;color:var(--ash);}" +
            P + " .rp-sec{padding:9px 0;border-bottom:1px dashed var(--line);}" +
            P + " .rp-sec-h{display:flex;justify-content:space-between;align-items:baseline;font-size:9px;" +
            "font-weight:700;letter-spacing:.12em;color:var(--ash);text-transform:uppercase;margin-bottom:7px;}" +
            P + " .rp-sec-r{color:var(--ash-dark);font-weight:400;letter-spacing:.06em;}" +
            /* --- таблица --- */
            P + " .rp-table{width:100%;border-collapse:collapse;font-size:9.5px;}" +
            P + " .rp-table th{text-align:left;font-weight:400;color:var(--ash-dark);font-size:8px;" +
            "letter-spacing:.08em;text-transform:uppercase;padding:0 0 4px;border-bottom:1px solid var(--line);}" +
            P + " .rp-table th:nth-child(2), " + P + " .rp-table td:nth-child(2){text-align:right;}" +
            P + " .rp-table th:nth-child(3), " + P + " .rp-table td:nth-child(3){text-align:right;width:64px;}" +
            P + " .rp-table td{padding:4px 0;border-bottom:1px solid rgba(255,255,255,.04);color:var(--text);}" +
            P + " .rp-tr-empty td{color:var(--ash-dark);}" +
            P + " .rp-delta{display:inline-flex;align-items:center;gap:3px;font-size:9px;}" +
            P + " .rp-delta svg{width:10px;height:10px;fill:none;stroke:currentColor;stroke-width:1.6;" +
            "stroke-linecap:round;stroke-linejoin:round;}" +
            P + " .rp-good{color:#5ed685;}" +
            P + " .rp-bad{color:#e05c5c;}" +
            P + " .rp-delta-na{color:var(--ash-dark);}" +
            /* --- графики --- */
            P + " .rp-chart{margin:4px 0 2px;}" +
            P + " .rp-line{width:100%;height:84px;display:block;}" +
            P + " .rp-grid{stroke:var(--line);stroke-width:1;stroke-dasharray:2 4;}" +
            P + " .rp-mood-line{fill:none;stroke:var(--amber);stroke-width:2;stroke-linejoin:round;" +
            "stroke-linecap:round;stroke-dasharray:900;stroke-dashoffset:0;animation:rp-draw 1s ease both;}" +
            P + " .rp-dot{fill:var(--amber-bright);}" +
            P + " .rp-bars{width:100%;height:76px;display:block;}" +
            P + " .rp-bar{fill:var(--amber-dim);animation:rp-grow .45s ease both;transform-origin:bottom;}" +
            P + " .rp-bars-x{display:flex;justify-content:space-between;font-size:7.5px;color:var(--ash-dark);margin-top:2px;}" +
            P + " .rp-chart-note{font-size:8.5px;color:var(--ash);margin-top:4px;}" +
            /* --- пирог и легенда --- */
            P + " .rp-money{display:flex;gap:10px;align-items:center;}" +
            P + " .rp-money-pie{flex:0 0 auto;}" +
            P + " .rp-pie{width:92px;height:92px;}" +
            P + " .rp-pie-bg{fill:none;stroke:var(--line);stroke-width:13;}" +
            P + " .rp-pie-t{fill:var(--text);font-size:11px;font-family:'JetBrains Mono',monospace;font-weight:700;}" +
            P + " .rp-legend{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px;}" +
            P + " .rp-leg{display:flex;align-items:center;gap:5px;font-size:8.5px;color:var(--ash);min-width:0;}" +
            P + " .rp-leg i{flex:0 0 auto;width:7px;height:7px;display:block;}" +
            P + " .rp-leg-n{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text);}" +
            P + " .rp-leg-v{flex:0 0 auto;color:var(--amber-dim);}" +
            P + " .rp-leg-p{flex:0 0 auto;width:30px;text-align:right;color:var(--ash-dark);}" +
            /* --- тепловая карта --- */
            P + " .rp-heat{display:grid;grid-template-columns:repeat(7,1fr);gap:3px;}" +
            P + " .rp-hc{display:flex;align-items:center;justify-content:center;aspect-ratio:1/1;" +
            "font-size:8px;background:var(--bg-panel-2);color:var(--ash-dark);border:1px solid var(--line);}" +
            P + " .rp-hc.pad{border:none;background:transparent;}" +
            P + " .rp-hc.lvl-0{color:var(--ash-dark);}" +
            P + " .rp-hc.lvl-1{background:rgba(226,190,125,.14);color:var(--ash);}" +
            P + " .rp-hc.lvl-2{background:rgba(226,190,125,.28);color:var(--text);}" +
            P + " .rp-hc.lvl-3{background:rgba(226,190,125,.44);color:#0b0b0d;}" +
            P + " .rp-hc.lvl-4{background:var(--amber);color:#0b0b0d;border-color:var(--amber-bright);}" +
            P + " .rp-heat-l{display:flex;align-items:center;gap:3px;font-size:7.5px;color:var(--ash-dark);margin-top:5px;}" +
            P + " .rp-heat-l i{width:9px;height:9px;display:block;aspect-ratio:auto;}" +
            /* --- кнопка PDF --- */
            P + " .rp-actions{margin-top:10px;}" +
            P + " .rp-pdf{width:100%;min-height:38px;background:transparent;border:1px solid var(--amber);" +
            "color:var(--amber);font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:.12em;" +
            "cursor:pointer;transition:background .15s,color .15s;}" +
            P + " .rp-pdf:active{background:var(--amber);color:#0b0b0d;}" +
            P + " .rp-pdf[disabled]{opacity:.55;cursor:default;}" +
            P + " .rp-pdf-note{font-size:8.5px;line-height:1.45;color:var(--ash);margin-top:5px;min-height:1px;}" +
            P + " .rp-pdf-note.bad{color:#e05c5c;}" +
            P + " .rp-pdf-note.ok{color:#5ed685;}" +
            "@media (min-width:720px){" +
            P + " .rp-kpis{grid-template-columns:repeat(4,1fr);}" +
            "}" +
            "@keyframes rp-draw{from{stroke-dashoffset:900;}to{stroke-dashoffset:0;}}" +
            "@keyframes rp-grow{from{transform:scaleY(0);}to{transform:scaleY(1);}}" +
            "@media (prefers-reduced-motion:reduce){" +
            P + " .rp-mood-line," + P + " .rp-bar{animation:none !important;}" +
            "}";
    }

    function injectCss() {
        try {
            if (!document.head || typeof document.createElement !== "function") return false;
            if (document.getElementById(STYLE_ID)) return true;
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
                if (!ensurePanel()) return false;
                p = panelEl();
                if (!p) return false;
            }
            var r = buildReport(rootState(), period());
            var built = null;
            try {
                built = buildHtml(r);
            } catch (eBuild) {
                built = { html: '<div class="rp-head"><span class="rp-brand">ОТЧЁТЫ</span></div>'
                    + '<div class="rp-empty">Отчёт по этим данным не собрался. Данные целы.</div>' };
            }
            /* Кэш отдаём, только если на экране всё ещё наш HTML: если панель
               уже была перерисована (например, первый render() прошёл, когда
               #view-reports ещё не было), старый кэш показал бы пустой экран. */
            var content = (typeof built === "string") ? built : (built && built.html) || "";
            /* Подпись под кнопкой PDF переживает перерисовку — иначе статус
               «готовим / ошибка» исчезает ровно тогда, когда нужен. */
            if (PDF_NOTE) {
                content = content.replace('<div class="rp-pdf-note" id="rp-pdf-note"></div>',
                    '<div class="rp-pdf-note" id="rp-pdf-note">' + esc(PDF_NOTE) + '</div>');
            }
            var stale = !!(p.__rpHtml && p.__rpHtml !== content && p.innerHTML !== p.__rpHtml);
            if (p.__rpHtml !== content || stale) {
                p.__rpHtml = content;
                p.innerHTML = content;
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
                            if (act === "period") {
                                setPeriod(t.getAttribute("data-period"));
                                render();
                            } else if (act === "pdf") {
                                downloadPdf();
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
            saveBlob(blob, pdfFileName(todayIsoSafe()));
            return true;
        }
        if (ok && !blob) {
            note("Сервер ответил без файла. Попробуй позже.", "bad");
            return false;
        }
        if (status === 401) {
            note("Вход через Telegram не подтверждён. Закрой приложение и открой его снова из бота.", "bad");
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
        setPeriod: function (p) {
            try { return setPeriod(p); } catch (e) { return "month"; }
        },
        buildReport: function (st, p) {
            try { return buildReport(st === undefined ? rootState() : st, p || period()); }
            catch (e) { return { period: p || "month", hasData: false, summary: ["За этот период записей нет."] }; }
        },
        normalizeState: normalizeState,
        _ui: _ui,
        _buildHtml: function (r) {
            try { return buildHtml(r || buildReport(rootState(), period())); } catch (e) { return { html: "" }; }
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
