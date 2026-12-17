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
            return ["Пока нет данных: " + periodLabel(b) + ". Ни одной записи.",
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
        var icon = zero
            ? '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2 6h8"></path><path d="M7 3l3 3-3 3"></path></svg>'
            : (up
                ? '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M6 10V2"></path><path d="M3 5l3-3 3 3"></path></svg>'
                : '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M6 2v8"></path><path d="M3 7l3 3 3-3"></path></svg>');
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
        return '<svg class="rp-tab-ic" viewBox="0 0 12 12" aria-hidden="true" focusable="false">' + (paths[name] || paths.grid) + '</svg>';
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

    var RP_ICON_PATHS = {
        grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
        star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z"/>',
        flame: '<path d="M12 3c1.5 3 .5 4.8-.5 6.2C10 11 9 12.4 9 14.4a3 3 0 0 0 6 0c0-1.6-.6-2.9-1.4-4 2.6.8 4.4 2.9 4.4 5.6a6 6 0 0 1-12 0c0-4 3-6.7 6-13Z"/>',
        pulse: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
        smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>',
        moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5c0-.6.1-1.2.2-1.7A8.2 8.2 0 1 0 20.2 16c-.6.2-1.2.2-1.7.1Z"/>',
        check: '<path d="m4 12.5 5 5L20 6.5"/>',
        scale: '<rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M12 7v4"/><path d="M8.5 17h7"/>',
        heart: '<path d="M20.5 8.5c0 5-8.5 10.5-8.5 10.5S3.5 13.5 3.5 8.5A4.5 4.5 0 0 1 12 6.4a4.5 4.5 0 0 1 8.5 2.1Z"/>',
        drop: '<path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11Z"/>',
        steps: '<path d="M8 4.5c1.7 0 2.6 1.4 2.4 3.2-.2 1.6-.7 3-2.6 3S5 9.6 5 7.6c0-1.8 1.2-3.1 3-3.1Z"/><path d="M6.6 13.2h3.1v2.9H6.6z"/><path d="M16 11c1.6 0 2.4 1.3 2.2 3-.2 1.4-.6 2.7-2.4 2.7s-2.7-1-2.7-2.8c0-1.6 1.2-2.9 2.9-2.9Z"/><path d="M14.7 19.3h2.9v1.7h-2.9z"/>',
        apple: '<path d="M12 7c2.8-1 5.8.8 5.8 4.9 0 4-2.8 8.1-5.8 8.1s-5.8-4.1-5.8-8.1C6.2 7.8 9.2 6 12 7Z"/><path d="M12 7c0-2 1.4-3.5 3.5-3.5"/>',
        book: '<path d="M5 4.5h11a2.5 2.5 0 0 1 2.5 2.5v12.5H7.5A2.5 2.5 0 0 1 5 17V4.5Z"/><path d="M5 17a2.5 2.5 0 0 1 2.5-2.5h11"/>',
        bolt: '<path d="M13 2.5 5 13.5h5.5L9.5 21.5 19 10h-5.7Z"/>',
        wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5Z"/><path d="M4 9h16"/><circle cx="16.5" cy="13.5" r="1"/>'
    };
    function rpIconSvg(name) {
        return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (RP_ICON_PATHS[name] || RP_ICON_PATHS.grid) + '</svg>';
    }
    function kpiIconName(key) {
        var k = String(key || "").toUpperCase();
        if (/УРОВ|ОПЫТ|XP/.test(k)) return "star";
        if (/СЕР|STREAK/.test(k)) return "flame";
        if (/АКТИВ/.test(k)) return "pulse";
        if (/НАСТР/.test(k)) return "smile";
        if (/СОН|SLEEP/.test(k)) return "moon";
        if (/ПРИВЫЧ/.test(k)) return "check";
        if (/ВЕС|BMI|ИМТ/.test(k)) return "scale";
        if (/ДАВЛ/.test(k)) return "heart";
        if (/ВОД/.test(k)) return "drop";
        if (/ШАГ/.test(k)) return "steps";
        if (/КАЛОР|ПИТАН/.test(k)) return "apple";
        if (/КУРС|УЧЁБ|УЧЕБ|ПРОГРЕСС|ТЕМ/.test(k)) return "book";
        if (/ЭНЕРГ/.test(k)) return "bolt";
        if (/ДЕНЬГ|БАЛАНС|ДОХОД|РАСХОД|ТРАТ|ФИНАНС|БЮДЖЕТ/.test(k)) return "wallet";
        if (/ОТНОШ|ПАР/.test(k)) return "heart";
        return "grid";
    }
    function cardIconName(title) {
        var t = String(title || "").toLowerCase();
        if (/настроен/.test(t)) return "smile";
        if (/сон/.test(t)) return "moon";
        if (/активн|карта/.test(t)) return "pulse";
        if (/трет|трат|расход|категор/.test(t)) return "wallet";
        if (/доход|баланс|финанс/.test(t)) return "wallet";
        if (/привыч/.test(t)) return "check";
        if (/вес|_body|тело|имт/.test(t)) return "scale";
        if (/давлен/.test(t)) return "heart";
        if (/вод/.test(t)) return "drop";
        if (/шаг/.test(t)) return "steps";
        if (/калор|питан/.test(t)) return "apple";
        if (/курс|учеб|учёб|урок|тема/.test(t)) return "book";
        if (/энерг/.test(t)) return "bolt";
        if (/отнош|парт/.test(t)) return "heart";
        return "grid";
    }

    function kpiGrid(tiles) {
        if (!tiles || !tiles.length) return "";
        var out = '<div class="rp-kpis">';
        for (var i = 0; i < tiles.length && i < 8; i++) {
            var t = tiles[i];
            out += '<div class="rp-kpi"><span class="rp-kpi-h"><span class="rp-kpi-ic">' + rpIconSvg(kpiIconName(t.k)) + '</span><span class="rp-kpi-k">' + esc(tx(t.k)) + '</span></span>'
                + '<span class="rp-kpi-v">' + esc(tx(t.v)) + '</span>'
                + '<span class="rp-kpi-n">' + (t.delta ? t.delta : esc(tx(t.note))) + '</span></div>';
        }
        return out + '</div>';
    }

    function emptyBox(text, hint) {
        return '<div class="rp-empty"><span class="rp-empty-ic" aria-hidden="true">◌</span>'
            + '<span class="rp-empty-t">' + esc(tx(text)) + '</span>'
            + (hint ? '<span class="rp-empty-h">' + esc(tx(hint)) + '</span>' : '')
            + '</div>';
    }

    function card(title, body, cls) {
        return '<div class="rp-card' + (cls ? " " + cls : "") + '">'
            + '<div class="rp-card-h"><span class="rp-card-t"><span class="rp-card-ic">' + rpIconSvg(cardIconName(title)) + '</span>' + esc(tx(title)) + '</span></div>'
            + '<div class="rp-card-b">' + (body || emptyBox("Пока мало данных…")) + '</div></div>';
    }

    /* ---------- SVG-графики (без библиотек) ---------- */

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
        var W = 320, H = opts.h || 96, padL = 5, padR = 5, padT = 9, padB = 9;
        var dLo = Infinity, dHi = -Infinity;
        for (i = 0; i < pts.length; i++) { if (pts[i].v < dLo) dLo = pts[i].v; if (pts[i].v > dHi) dHi = pts[i].v; }
        var yLo = (opts.min !== undefined) ? opts.min : (opts.floorZero ? Math.min(0, dLo) : dLo);
        var yHi = (opts.max !== undefined) ? opts.max : dHi;
        if (opts.min === undefined && !opts.floorZero) yLo = dLo - (dHi - dLo || 1) * 0.12;
        if (opts.max === undefined) yHi = dHi + (dHi - dLo || 1) * 0.12;
        if (yHi <= yLo) yHi = yLo + 1;
        function x(ix) { return pts.length <= 1 ? W / 2 : padL + (ix / (pts.length - 1)) * (W - padL - padR); }
        function y(val) { return padT + (1 - (val - yLo) / (yHi - yLo)) * (H - padT - padB); }
        var d = "", parts = [];
        for (i = 0; i < pts.length; i++) parts.push((i ? "L" : "M") + x(i).toFixed(1) + " " + y(pts[i].v).toFixed(1));
        d = parts.join(" ");
        var out = '<svg class="rp-line' + (opts.cls ? " " + opts.cls : "") + '" viewBox="0 0 ' + W + ' ' + H +
            '" preserveAspectRatio="none" role="img" aria-label="' + esc(tx(opts.aria || "График")) + '">';
        for (i = 1; i <= 2; i++) {
            var gy = (padT + (H - padT - padB) * (i / 3)).toFixed(1);
            out += '<line class="rp-grid-line" x1="' + padL + '" y1="' + gy + '" x2="' + (W - padR) + '" y2="' + gy + '"></line>';
        }
        if (opts.fill) {
            out += '<path class="rp-area" d="' + d + ' L' + x(pts.length - 1).toFixed(1) + ' ' + (H - padB) +
                ' L' + x(0).toFixed(1) + ' ' + (H - padB) + ' Z"></path>';
        }
        out += '<path class="rp-line-path' + (opts.pathCls ? " " + opts.pathCls : "") + '" d="' + d + '"></path>';
        for (i = 0; i < pts.length; i++) {
            var tip = (pts[i].label ? pts[i].label + ": " : "") + fmt1(pts[i].v) + (opts.unit ? " " + opts.unit : "");
            out += '<circle class="rp-pt" cx="' + x(i).toFixed(1) + '" cy="' + y(pts[i].v).toFixed(1) +
                '" r="' + (pts.length > 40 ? 1.4 : 2.2) + '"><title>' + esc(tip) + '</title></circle>';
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
        var W = 320, H = opts.h || 92, padL = 5, padR = 5, padT = 9, padB = 9;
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
        var out = '<svg class="rp-line rp-multi" viewBox="0 0 ' + W + ' ' + H +
            '" preserveAspectRatio="none" role="img" aria-label="' + esc(tx(opts.aria || "График")) + '">';
        for (i = 1; i <= 2; i++) {
            var gy = (padT + (H - padT - padB) * (i / 3)).toFixed(1);
            out += '<line class="rp-grid-line" x1="' + padL + '" y1="' + gy + '" x2="' + (W - padR) + '" y2="' + gy + '"></line>';
        }
        for (s = 0; s < series.length; s++) {
            var pts = series[s].points || [], d = "", started = false;
            for (i = 0; i < pts.length; i++) {
                var v = num((pts[i] || {}).v, -1e12, 1e12);
                if (v === null) { started = false; continue; }
                d += (started ? " L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1);
                started = true;
            }
            if (d) out += '<path class="rp-line-path ' + esc(tx(series[s].cls)) + '" d="' + d + '"></path>';
        }
        out += '</svg>';
        return out;
    }

    function barChart(points, opts) {
        opts = opts || {};
        var n = points.length;
        if (!n) return "";
        var W = 320, H = opts.h || 84, padL = 2, padR = 2, padT = 8, padB = 4;
        var vals = [], max = 0, any = false, i;
        for (i = 0; i < n; i++) {
            var v = num((points[i] || {}).v, 0, 1e12);
            vals.push(v);
            if (v !== null && v > max) { max = v; any = true; }
        }
        if (opts.target !== undefined && opts.target > max) max = opts.target;
        if (max <= 0 || !any) return "";
        var gap = n > 20 ? 1 : 2;
        var bw = (W - padL - padR - gap * (n - 1)) / n;
        function x(ix) { return padL + ix * (bw + gap); }
        function yH(v) { return Math.max(0, (v / max)) * (H - padT - padB); }
        var out = '<svg class="rp-bars" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(tx(opts.aria || "Столбцы")) + '">';
        for (i = 0; i < n; i++) {
            var val = vals[i];
            if (val === null || val <= 0) continue;
            var h = Math.max(1.2, yH(val));
            var tip = (tx(points[i].label) ? tx(points[i].label) + ": " : "") + fmt1(val) + (opts.unit ? " " + opts.unit : "");
            out += '<rect class="rp-bar" x="' + x(i).toFixed(1) + '" y="' + (H - padB - h).toFixed(1) +
                '" width="' + Math.max(0.8, bw).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1"><title>' + esc(tip) + '</title></rect>';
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

    /* ---------- Вкладка «Обзор» ---------- */

    function overviewHtml(r, d) {
        var tiles = [], i;
        tiles.push({ k: "УРОВЕНЬ", v: String(r.xp.level), note: "опыт " + r.xp.total + " XP" });
        tiles.push({ k: "СЕРИЯ", v: d.streak + " " + plural(d.streak, "день", "дня", "дней"), note: "дней подряд" });
        tiles.push({ k: "АКТИВНОСТЬ", v: r.activeDays + "/" + r.elapsedDays, note: "дней с записями" });
        if (r.mood.avg !== null) {
            tiles.push({ k: "НАСТРОЕНИЕ", v: fmt1(r.mood.avg) + "/10", note: "отметок " + r.mood.count,
                delta: changeCell(changePct(r.mood.avg, r.mood.prevAvg), true) });
        }
        if (r.sleep.avg !== null) tiles.push({ k: "СОН", v: fmt1(r.sleep.avg) + " ч", note: "записей " + r.sleep.count });
        if (r.habits.days > 0) tiles.push({ k: "ПРИВЫЧКИ", v: r.habits.days + "/" + r.elapsedDays, note: "дней с отметками" });

        var moodPts = [], sleepPts = [];
        for (i = 0; i < r.rows.length; i++) {
            moodPts.push({ v: r.rows[i].mood, label: fmtDate(r.rows[i].iso) });
            sleepPts.push({ v: r.rows[i].sleep, label: fmtDate(r.rows[i].iso) });
        }
        var moodBody = r.mood.avg !== null
            ? lineChart(moodPts, { cls: "rp-mood-line", aria: "Настроение по дням", unit: "из 10", min: 1, max: 10, fill: true, labels: chartLabels(r) })
                + '<div class="rp-chart-note">среднее ' + fmt1(r.mood.avg) + ' из 10 · отметок ' + r.mood.count + '</div>'
            : emptyBox("Пока мало данных о настроении…", "Отметь настроение — здесь появится линия.");
        var sleepBody = r.sleep.count > 0
            ? barChart(sleepPts, { unit: "ч", aria: "Сон по дням", target: 8, labels: chartLabels(r) })
                + '<div class="rp-chart-note">в среднем ' + fmt1(r.sleep.avg) + ' ч · записей ' + r.sleep.count + '</div>'
            : emptyBox("Пока мало данных о сне…", "Добавь сон в разделе Здоровье.");
        var heat = heatmapHtml(r.rows, parseIso(r.from) || 0);
        var heatBody = heat
            ? heat + '<div class="rp-chart-note">чем ярче клетка, тем больше отметок в этот день.</div>'
            : emptyBox("Карта активности пока пустая…", "Отмечай привычки, сон, настроение или траты.");

        var out = kpiGrid(tiles);
        out += '<div class="rp-grid2">';
        out += card("Настроение", moodBody, "rp-wide");
        out += card("Сон", sleepBody);
        out += card("Карта активности", heatBody, "rp-wide");
        out += '</div>';
        return out;
    }

    /* ---------- Вкладка «Здоровье» ---------- */

    function bmiWord(bmi) {
        if (bmi === null) return "";
        if (bmi < 18.5) return "недостаточный вес";
        if (bmi < 25) return "норма";
        if (bmi < 30) return "избыточный вес";
        return "ожирение";
    }

    function healthHtml(r, d) {
        var tiles = [], i;
        if (r.sleep.avg !== null) tiles.push({ k: "СОН", v: fmt1(r.sleep.avg) + " ч", note: "записей " + r.sleep.count });
        var qual = [];
        for (i = 0; i < d.sleeps.length; i++) if (d.sleeps[i].quality !== null) qual.push(d.sleeps[i].quality);
        var qavg = mean(qual);
        if (qavg !== null) tiles.push({ k: "КАЧЕСТВО СНА", v: fmt1(qavg) + "/5", note: "оценок " + qual.length });
        if (r.water.avgMl !== null) tiles.push({ k: "ВОДА", v: r.water.avgMl + " мл", note: "в день" });
        if (r.kcal.avg !== null) tiles.push({ k: "КАЛОРИИ", v: r.kcal.avg + " ккал", note: "в день" });
        if (d.weight !== null) tiles.push({ k: "ВЕС", v: fmt1(d.weight) + " кг", note: d.bmi !== null ? "ИМТ " + fmt1(d.bmi) : "" });
        if (d.bp.length) {
            var lastBp = d.bp[d.bp.length - 1];
            tiles.push({ k: "ДАВЛЕНИЕ", v: (lastBp.sys !== null ? lastBp.sys : "—") + "/" + (lastBp.dia !== null ? lastBp.dia : "—"),
                note: lastBp.pulse !== null ? "пульс " + lastBp.pulse : "последний замер" });
        }
        if (r.symptoms.days > 0) tiles.push({ k: "СИМПТОМЫ", v: r.symptoms.days + " дн.", note: "дней с жалобами" });

        var out = kpiGrid(tiles);
        out += '<div class="rp-grid2">';

        /* Сон */
        var sleepPts = [], sleepLabels = [];
        for (i = 0; i < r.rows.length; i++) sleepPts.push({ v: r.rows[i].sleep, label: fmtDate(r.rows[i].iso) });
        var sleepBody;
        if (r.sleep.count > 0) {
            sleepBody = barChart(sleepPts, { unit: "ч", aria: "Сон по дням", target: 8, labels: chartLabels(r) })
                + '<div class="rp-chart-note">в среднем ' + fmt1(r.sleep.avg) + ' ч · записей ' + r.sleep.count;
            if (qavg !== null) sleepBody += ' · качество ' + fmt1(qavg) + '/5';
            sleepBody += '</div>';
        } else {
            sleepBody = emptyBox("Пока мало данных о сне…", "Запиши сон в разделе Здоровье.");
        }
        out += card("Сон по дням", sleepBody, "rp-wide");

        /* Пульс и давление */
        var pulsePts = [];
        for (i = 0; i < d.bp.length; i++) {
            if (d.bp[i].pulse !== null) pulsePts.push({ v: d.bp[i].pulse, label: fmtDate(d.bp[i].iso) });
        }
        var bpBody;
        if (pulsePts.length) {
            bpBody = lineChart(pulsePts, { unit: "уд/мин", aria: "Пульс", fill: false, labels: [fmtDate(d.bp[0].iso), fmtDate(d.bp[d.bp.length - 1].iso)] })
                + '<div class="rp-chart-note">последнее давление: ' + (lastBp.sys !== null ? lastBp.sys : "—") + "/" + (lastBp.dia !== null ? lastBp.dia : "—") + '</div>';
        } else {
            bpBody = emptyBox("Пока нет замеров пульса и давления…", "Добавь замер в разделе Здоровье.");
        }
        out += card("Пульс и давление", bpBody);

        /* Вода */
        var waterPts = [];
        for (i = 0; i < r.rows.length; i++) waterPts.push({ v: r.rows[i].water, label: fmtDate(r.rows[i].iso) });
        var waterBody = r.water.count > 0
            ? barChart(waterPts, { unit: "мл", aria: "Вода по дням", labels: chartLabels(r) })
                + '<div class="rp-chart-note">в среднем ' + r.water.avgMl + ' мл в день</div>'
            : emptyBox("Пока мало данных о воде…", "Отмечай воду в разделе Здоровье.");
        out += card("Вода", waterBody);

        /* Калории */
        var kcalPts = [];
        for (i = 0; i < r.rows.length; i++) kcalPts.push({ v: r.rows[i].kcal, label: fmtDate(r.rows[i].iso) });
        var kcalBody = r.kcal.count > 0
            ? barChart(kcalPts, { unit: "ккал", aria: "Калории по дням", labels: chartLabels(r) })
                + '<div class="rp-chart-note">в среднем ' + r.kcal.avg + ' ккал в день</div>'
            : emptyBox("Пока мало данных о питании…", "Записывай приёмы пищи в разделе Здоровье.");
        out += card("Калории", kcalBody);

        /* Вес и ИМТ */
        var weightBody, wl = d.weightLog || [];
        var curW = d.weight !== null ? d.weight : (wl.length ? wl[wl.length - 1].kg : null);
        if (curW !== null) {
            weightBody = '<div class="rp-big">' + esc(fmt1(curW)) + ' кг</div>'
                + (d.bmi !== null ? '<div class="rp-chart-note">ИМТ ' + esc(fmt1(d.bmi)) + ' — ' + esc(bmiWord(d.bmi)) + '. Данные из профиля здоровья.</div>' : '<div class="rp-chart-note">Укажи рост в профиле, чтобы посчитать ИМТ.</div>');
            if (wl.length > 1) {
                var wPts = [], wStart = wl[0].kg, wDelta = Math.round((curW - wStart) * 10) / 10;
                for (i = 0; i < wl.length; i++) wPts.push({ v: wl[i].kg, label: fmtDate(wl[i].iso) });
                var wDeltaTxt = (wDelta > 0 ? "+" : (wDelta < 0 ? "−" : "")) + fmt1(Math.abs(wDelta)) + " кг";
                weightBody += lineChart(wPts, { unit: "кг", aria: "Динамика веса", fill: true, h: 88 })
                    + '<div class="rp-chart-note">старт ' + esc(fmt1(wStart)) + ' кг (' + esc(fmtDate(wl[0].iso)) + ') · изменение ' + esc(wDeltaTxt)
                    + (d.weightGoal !== null ? ' · цель ' + esc(fmt1(d.weightGoal)) + ' кг' : '') + '</div>';
            } else if (wl.length === 1) {
                weightBody += '<div class="rp-chart-note">Пока один замер веса (' + esc(fmt1(wl[0].kg)) + ' кг, ' + esc(fmtDate(wl[0].iso)) + '). Записывай новые — здесь появится динамика.</div>';
            } else {
                weightBody += '<div class="rp-chart-note">Журнал замеров пока пуст — запиши вес в разделе Здоровье, и здесь появится динамика.</div>';
            }
        } else {
            weightBody = emptyBox("Вес пока не указан…", "Заполни рост и вес в профиле здоровья.");
        }
        out += card("Вес и ИМТ", weightBody);

        /* Настроение, энергия и тревога */
        var moodPts = [], energyPts = [], anxietyPts = [], anyMood = false, anyWb = false;
        for (i = 0; i < r.rows.length; i++) {
            var iso = r.rows[i].iso;
            var me = d.moodByIso[iso] || null;
            moodPts.push({ v: r.rows[i].mood, label: fmtDate(iso) });
            energyPts.push({ v: me ? me.energy : null });
            anxietyPts.push({ v: me ? me.anxiety : null });
            if (r.rows[i].mood !== null) anyMood = true;
            if (me && (me.energy !== null || me.anxiety !== null)) anyWb = true;
        }
        var moodBody2 = "", moodChart = "", wbChart = "";
        moodChart = lineChart(moodPts, { cls: "rp-mood-line", aria: "Настроение", unit: "из 10", min: 1, max: 10, fill: true });
        wbChart = multiLineChart([
            { cls: "rp-s-energy", points: energyPts },
            { cls: "rp-s-anxiety", points: anxietyPts }
        ], { min: 1, max: 5, aria: "Энергия и тревога" });
        if (moodChart) moodBody2 += '<div class="rp-chart-note">Настроение · шкала 1–10</div>' + moodChart;
        if (wbChart) {
            moodBody2 += '<div class="rp-legend2"><span><i class="rp-dot rp-c-energy"></i>Энергия</span>'
                + '<span><i class="rp-dot rp-c-anxiety"></i>Тревога</span><span>шкала 1–5</span></div>' + wbChart;
        }
        if (!moodChart && !wbChart) {
            moodBody2 = emptyBox("Пока мало данных о самочувствии…", "Отмечай настроение, энергию и тревогу в разделе Настроение.");
        }
        out += card("Настроение и самочувствие", moodBody2, "rp-wide");

        out += '</div>';
        return out;
    }

    /* ---------- Вкладка «Учёба» ---------- */

    function studyHtml(r, d) {
        var tiles = [], i;
        tiles.push({ k: "КУРСЫ", v: String(r.xp.courses), note: "пройдено всего" });
        tiles.push({ k: "В ПРОЦЕССЕ", v: String(d.courses.inProgress), note: "курсов начато" });
        if (r.xp.total > 0) tiles.push({ k: "ОПЫТ", v: r.xp.total + " XP", note: "уровень " + r.xp.level });
        if (d.vocab.learned > 0) tiles.push({ k: "СЛОВ", v: String(d.vocab.learned), note: "выучено" });
        if (d.vocab.streak > 0) tiles.push({ k: "СЕРИЯ РЕЧИ", v: d.vocab.streak + " " + plural(d.vocab.streak, "день", "дня", "дней"), note: "подряд" });
        if (d.arena && d.arena.total > 0) tiles.push({ k: "ВИНРЕЙТ", v: Math.round(d.arena.winrate) + "%", note: "дуэлей " + d.arena.total });

        var out = kpiGrid(tiles);
        out += '<div class="rp-grid2">';

        /* Курсы */
        var courseBody = "";
        if (d.courses.rows.length) {
            var top = d.courses.rows.slice(0, 8);
            for (i = 0; i < top.length; i++) {
                courseBody += '<div class="rp-row"><span class="rp-row-n">' + esc(top[i].title) + '</span>'
                    + '<span class="rp-row-v">' + top[i].pct + '%</span></div>'
                    + '<div class="rp-meter"><i style="width:' + top[i].pct + '%"></i></div>';
            }
            courseBody += '<div class="rp-chart-note">пройдено курсов: ' + r.xp.courses + ' · в процессе: ' + d.courses.inProgress + '</div>';
        } else {
            courseBody = emptyBox("Курсы ещё не начаты…", "Прогресс появится после первого урока.");
        }
        out += card("Курсы", courseBody, "rp-wide");

        /* Опыт по сферам */
        var maxXp = 0;
        for (i = 0; i < d.spheres.length; i++) if (d.spheres[i].xp > maxXp) maxXp = d.spheres[i].xp;
        var sphereBody = "";
        if (maxXp > 0) {
            for (i = 0; i < d.spheres.length; i++) {
                var pct = Math.round((d.spheres[i].xp / maxXp) * 100);
                sphereBody += '<div class="rp-row"><span class="rp-row-n">' + esc(d.spheres[i].label) + '</span>'
                    + '<span class="rp-row-v">' + d.spheres[i].xp + ' XP</span></div>'
                    + '<div class="rp-meter"><i style="width:' + pct + '%"></i></div>';
            }
        } else {
            sphereBody = emptyBox("Опыт по сферам пока пуст…", "Выполняй практики и уроки — опыт появится.");
        }
        out += card("Опыт по сферам", sphereBody);

        /* Слова и речь */
        var vocabBody = (d.vocab.learned > 0 || d.vocab.said > 0 || d.vocab.total > 0)
            ? '<div class="rp-mini-3"><div><b>' + d.vocab.learned + '</b><span>слов выучено</span></div>'
                + '<div><b>' + d.vocab.said + '</b><span>слов в речи</span></div>'
                + '<div><b>' + d.vocab.streak + '</b><span>серия дней</span></div></div>'
                + '<div class="rp-chart-note">всего карточек: ' + d.vocab.total + '</div>'
            : emptyBox("Словарь пока пуст…", "Начни учить слова в разделе «Речь».");
        out += card("Слова и речь", vocabBody);

        /* Арена */
        var arenaBody;
        if (d.arena && d.arena.total > 0) {
            arenaBody = '<div class="rp-mini-3"><div><b>' + d.arena.wins + '</b><span>побед</span></div>'
                + '<div><b>' + d.arena.losses + '</b><span>поражений</span></div>'
                + '<div><b>' + d.arena.draws + '</b><span>ничьих</span></div></div>'
                + '<div class="rp-chart-note">винрейт ' + Math.round(d.arena.winrate) + '% · дуэлей ' + d.arena.total
                + (d.arena.rating !== null ? ' · рейтинг ' + Math.round(d.arena.rating) : '')
                + (d.arena.rank ? ' · ' + esc(d.arena.rank) : '') + '</div>';
        } else {
            arenaBody = emptyBox("Данных арены пока нет…", "Они появятся после первых дуэлей.");
        }
        out += card("Арена", arenaBody);

        /* Книги */
        var booksBody;
        if (d.books) {
            booksBody = '<div class="rp-mini-3"><div><b>' + d.books.read + '</b><span>прочитано</span></div>'
                + '<div><b>' + d.books.notes + '</b><span>заметок</span></div>'
                + '<div><b>' + (d.books.goal !== null ? d.books.goal : "—") + '</b><span>цель, книг</span></div></div>'
                + '<div class="rp-chart-note">всего книг: ' + d.books.total + ' · записей чтения: ' + d.books.logs + '</div>';
        } else {
            booksBody = emptyBox("Полка книг пока пуста…", "Добавь книги в разделе «Книги».");
        }
        out += card("Книги", booksBody);

        /* Граф заметок */
        var graphBody = d.graphNotes > 0
            ? '<div class="rp-big">' + d.graphNotes + '</div><div class="rp-chart-note">заметок в графе</div>'
            : emptyBox("Заметок в графе пока нет…", "Создай первую заметку в разделе «Граф».");
        out += card("Граф заметок", graphBody);

        out += '</div>';
        return out;
    }

    /* ---------- Вкладка «Деньги» ---------- */

    function moneyHtml(r, d, st) {
        var tiles = [], i, k;
        tiles.push({ k: "РАСХОДЫ", v: money(r.money.expense), note: "за период",
            delta: changeCell(changePct(r.money.expense, r.money.prevExpense), false) });
        tiles.push({ k: "ДОХОДЫ", v: money(r.money.income), note: "за период" });
        if (r.money.income > 0 || r.money.expense > 0) {
            tiles.push({ k: "БАЛАНС", v: money(r.money.income - r.money.expense), note: "доходы минус расходы" });
        }
        if (r.money.savedPct !== null) tiles.push({ k: "ОТЛОЖЕНО", v: r.money.savedPct + "%", note: "от дохода" });

        var out = kpiGrid(tiles);
        out += '<div class="rp-grid2">';

        /* Расходы по категориям */
        var total = 0;
        for (i = 0; i < r.money.byCat.length; i++) total += r.money.byCat[i].amount;
        var moneyBody;
        if (r.money.byCat.length && total > 0) {
            var pie = catPieSvg(r.money.byCat, total);
            if (pie) {
                moneyBody = '<div class="rp-money"><div class="rp-money-pie">' + pie + '</div><div class="rp-legend">';
                for (i = 0; i < r.money.byCat.length; i++) {
                    var c = r.money.byCat[i];
                    var pct = total > 0 ? Math.round((c.amount / total) * 100) : 0;
                    moneyBody += '<div class="rp-leg"><i style="background:' + CAT_COLORS[i % CAT_COLORS.length] + '"></i>'
                        + '<span class="rp-leg-n">' + esc(catName(c.cat)) + '</span>'
                        + '<span class="rp-leg-v">' + esc(money(c.amount)) + '</span>'
                        + '<span class="rp-leg-p">' + pct + '%</span></div>';
                }
                moneyBody += '</div></div><div class="rp-chart-note">траты ' + esc(money(r.money.expense))
                    + (r.money.income > 0 ? ' · приход ' + esc(money(r.money.income)) : '') + '</div>';
            } else {
                moneyBody = emptyBox("Трат за период нет…", "Категории появятся после первой операции.");
            }
        } else {
            moneyBody = emptyBox("Трат за период нет…", "Категории появятся после первой операции.");
        }
        out += card("Расходы по категориям", moneyBody, "rp-wide");

        /* Расходы по дням / месяцам */
        var chartBody = "";
        if (r.period === "year") {
            var months = [], mi;
            for (mi = 0; mi < 12; mi++) months.push({ v: 0, label: MONTH_SHORT[mi] });
            for (i = 0; i < r.rows.length; i++) {
                var mm = parseInt(r.rows[i].iso.substr(5, 2), 10) - 1;
                if (mm >= 0 && mm < 12) months[mm].v += (num(r.rows[i].spent, 0, 1e12) || 0);
            }
            var anyM = false;
            for (mi = 0; mi < 12; mi++) if (months[mi].v > 0) anyM = true;
            if (anyM) {
                chartBody = barChart(months, { unit: "₽", aria: "Расходы по месяцам", labels: [MONTH_SHORT[0], MONTH_SHORT[5], MONTH_SHORT[11]] })
                    + '<div class="rp-chart-note">расходы по месяцам года</div>';
            }
        } else {
            var dayPts = [];
            for (i = 0; i < r.rows.length; i++) dayPts.push({ v: r.rows[i].spent, label: fmtDate(r.rows[i].iso) });
            chartBody = barChart(dayPts, { unit: "₽", aria: "Расходы по дням", labels: chartLabels(r) });
            if (chartBody) chartBody += '<div class="rp-chart-note">расходы по дням</div>';
        }
        if (!chartBody) chartBody = emptyBox("Расходов в этом периоде нет…", "Добавь трату в разделе «Деньги».");
        out += card(r.period === "year" ? "Расходы по месяцам" : "Расходы по дням", chartBody);

        /* Последние операции (по данным раздела «Деньги») */
        var ops = [];
        try {
            var fin = (st && typeof st === "object") ? oobj(oobj(st.modules).finance) : {};
            var rawOps = oarr(fin.ops);
            for (i = 0; i < rawOps.length; i++) {
                var op = rawOps[i];
                if (!op || typeof op !== "object") continue;
                var oiso = toIso(op.date);
                if (!oiso || !inRange(oiso, r.from, r.to)) continue;
                ops.push({ iso: oiso, kind: tx(op.kind), amount: num(op.amount, 0, 1e12), cat: tx(op.cat), label: tx(op.note) || tx(op.label) });
            }
            ops.sort(function (a, b) { return a.iso < b.iso ? 1 : (a.iso > b.iso ? -1 : 0); });
        } catch (e) { ops = []; }
        var opsBody;
        if (ops.length) {
            opsBody = "";
            for (i = 0; i < ops.length && i < 6; i++) {
                var o = ops[i];
                if (o.amount === null) continue;
                var sign = o.kind === "income" ? "+" : "−";
                opsBody += '<div class="rp-item"><span class="rp-item-m">' + esc(fmtDate(o.iso)) + '</span>'
                    + '<span class="rp-item-t">' + esc(catName(o.cat)) + (o.label ? ' · ' + esc(cut(o.label, 30)) : '')
                    + ' <b>' + sign + esc(money(o.amount)) + '</b></span></div>';
            }
            opsBody += '<div class="rp-chart-note">показаны последние операции периода</div>';
        } else {
            opsBody = emptyBox("Операций за период нет…", "Добавь доход или трату в разделе «Деньги».");
        }
        out += card("Последние операции", opsBody);

        /* Бюджет */
        var budgetBody = '<div class="rp-mini-3"><div><b>' + esc(money(r.money.income)) + '</b><span>доходы</span></div>'
            + '<div><b>' + esc(money(r.money.expense)) + '</b><span>расходы</span></div>'
            + '<div><b>' + esc(money(r.money.income - r.money.expense)) + '</b><span>остаток</span></div></div>'
            + '<div class="rp-chart-note">Бюджет пока не задан — в разделе «Деньги» ведутся только операции.</div>';
        out += card("Бюджет и остаток", budgetBody);

        out += '</div>';
        return out;
    }

    /* ---------- Вкладка «Ритуалы» ---------- */

    function ritualsHtml(r, d) {
        var tiles = [], i;
        tiles.push({ k: "ПРИВЫЧКИ", v: r.habits.days + "/" + r.elapsedDays, note: "дней с отметками" });
        tiles.push({ k: "ОТМЕТОК", v: String(r.habits.total), note: "за период" });
        var rate = r.elapsedDays > 0 ? Math.round((r.habits.days / r.elapsedDays) * 100) : 0;
        tiles.push({ k: "ВЫПОЛНЕНИЕ", v: rate + "%", note: "дней с привычками" });
        tiles.push({ k: "ЦЕЛИ", v: d.goals.done + "/" + d.goals.total, note: "выполнено" });
        if (d.diary.count > 0) tiles.push({ k: "ДНЕВНИК", v: String(d.diary.count), note: "записей за период" });
        tiles.push({ k: "СЕРИЯ", v: d.streak + " " + plural(d.streak, "день", "дня", "дней"), note: "дней подряд" });
        tiles.push({ k: "УРОВЕНЬ", v: String(r.xp.level), note: "опыт " + r.xp.total + " XP" });

        var out = kpiGrid(tiles);
        out += '<div class="rp-grid2">';

        /* Привычки по выполнению */
        var habBody = "";
        if (d.habits.length) {
            var maxCnt = 0;
            for (i = 0; i < d.habits.length; i++) if (d.habits[i].count > maxCnt) maxCnt = d.habits[i].count;
            for (i = 0; i < d.habits.length && i < 8; i++) {
                var hb = d.habits[i];
                var hpct = maxCnt > 0 ? Math.round((hb.count / maxCnt) * 100) : 0;
                habBody += '<div class="rp-row"><span class="rp-row-n">' + esc(hb.name) + '</span>'
                    + '<span class="rp-row-v">' + hb.count + ' раз · ' + hb.days + ' ' + plural(hb.days, "день", "дня", "дней") + '</span></div>'
                    + '<div class="rp-meter"><i style="width:' + hpct + '%"></i></div>';
            }
            habBody += '<div class="rp-chart-note">дней с привычками: ' + r.habits.days + ' из ' + r.elapsedDays + '</div>';
        } else {
            habBody = emptyBox("Привычки пока не отмечены…", "Отмечай привычки — здесь появятся серии.");
        }
        out += card("Привычки", habBody, "rp-wide");

        /* Отметки по дням */
        var dayPts = [], anyH = false;
        for (i = 0; i < r.rows.length; i++) {
            dayPts.push({ v: r.rows[i].habits, label: fmtDate(r.rows[i].iso) });
            if (r.rows[i].habits > 0) anyH = true;
        }
        var trackerBody = anyH
            ? barChart(dayPts, { unit: "отметок", aria: "Отметки привычек по дням", labels: chartLabels(r) })
                + '<div class="rp-chart-note">отметки привычек по дням</div>'
            : emptyBox("Отметок привычек за период нет…", "Первая отметка появится здесь.");
        out += card("Отметки по дням", trackerBody);

        /* Цели */
        var goalsBody = "";
        if (d.goals.list.length) {
            for (i = 0; i < d.goals.list.length && i < 6; i++) {
                var g = d.goals.list[i];
                goalsBody += '<div class="rp-item"><span class="rp-item-m">' + (g.done ? '✓' : '•') + '</span>'
                    + '<span class="rp-item-t">' + esc(g.title) + (g.horizon ? ' <span class="rp-item-m">' + esc(g.horizon) + '</span>' : '') + '</span></div>';
            }
            goalsBody += '<div class="rp-chart-note">выполнено ' + d.goals.done + ' из ' + d.goals.total + '</div>';
        } else {
            goalsBody = emptyBox("Целей пока нет…", "Добавь цель в разделе «Цели».");
        }
        out += card("Цели", goalsBody);

        /* Дневник */
        var diaryBody = "";
        if (d.diary.count > 0) {
            diaryBody = '<div class="rp-big">' + d.diary.count + '</div><div class="rp-chart-note">записей в дневнике за период</div>';
            for (i = 0; i < d.diary.recent.length; i++) {
                var de = d.diary.recent[i];
                diaryBody += '<div class="rp-item"><span class="rp-item-m">' + esc(fmtDate(de.iso)) + '</span>'
                    + '<span class="rp-item-t">' + esc(de.text || "запись") + (de.mood !== null ? ' · настроение ' + de.mood + '/10' : '') + '</span></div>';
            }
        } else {
            diaryBody = emptyBox("Дневник за период пуст…", "Запиши мысли в разделе «Дневник».");
        }
        out += card("Дневник", diaryBody);

        /* Рекорды */
        var recordsBody = (d.records.filled > 0 || d.records.history > 0)
            ? '<div class="rp-mini-3"><div><b>' + d.records.filled + '</b><span>рекордов заполнено</span></div>'
                + '<div><b>' + d.records.history + '</b><span>записей истории</span></div></div>'
            : emptyBox("Рекорды ещё не заполнены…", "Добавь рекорды в разделе «Рекорды».");
        out += card("Рекорды", recordsBody);

        out += '</div>';
        return out;
    }

    /* ---------- Вкладка «Отношения» ---------- */

    function relationsHtml(d) {
        var rel = d.rel || relData();
        var tiles = [];
        if (rel.paired) {
            tiles.push({ k: "УРОВЕНЬ ПАРЫ", v: String(rel.level), note: "совместный опыт" });
            tiles.push({ k: "XP ПАРЫ", v: String(rel.xp), note: "до следующего: " + rel.toNext });
        }
        if (rel.tasksTotal > 0) tiles.push({ k: "ЗАДАНИЯ", v: rel.tasksDone + "/" + rel.tasksTotal, note: "выполнено" });
        if (rel.notes > 0) tiles.push({ k: "ЗАПИСКИ", v: String(rel.notes), note: "создано" });
        if (rel.cares > 0) tiles.push({ k: "ТЕПЛО", v: String(rel.cares), note: "знаков заботы" });
        if (rel.impulses > 0) tiles.push({ k: "ИМПУЛЬСЫ", v: String(rel.impulses), note: "отправлено" });

        var hasAny = rel.paired || rel.tasksTotal > 0 || rel.notes > 0 || rel.cares > 0 || rel.impulses > 0 || rel.dates > 0 || rel.mood;
        if (!hasAny) {
            return emptyBox("Пока нет данных о паре.", "Открой раздел «Отношения» и пригласи партнёра — статистика появится здесь.");
        }

        var out = kpiGrid(tiles);
        out += '<div class="rp-grid2">';

        if (rel.paired) {
            var pct = rel.per > 0 ? Math.round(Math.min(1, rel.into / rel.per) * 100) : 0;
            out += card("Уровень пары",
                '<div class="rp-big">' + esc(tx(rel.level)) + '</div>'
                + '<div class="rp-chart-note">до уровня ' + (Number(rel.level) + 1) + ' — ' + Number(rel.toNext) + ' XP</div>'
                + '<div class="rp-meter"><i style="width:' + pct + '%"></i></div>', "rp-wide");
        } else {
            out += card("Уровень пары", emptyBox("Пара пока не связана…", "Связь появится после подключения партнёра."));
        }
        out += card("Совместные задания", rel.tasksTotal > 0
            ? '<div class="rp-big">' + rel.tasksDone + ' из ' + rel.tasksTotal + '</div><div class="rp-chart-note">выполнено заданий</div>'
            : emptyBox("Общих заданий пока нет…", "Выберите задание в разделе «Отношения»."));
        out += card("Записки и даты", (rel.notes > 0 || rel.drawn > 0 || rel.dates > 0)
            ? '<div class="rp-mini-3"><div><b>' + rel.notes + '</b><span>записок</span></div>'
                + '<div><b>' + rel.drawn + '</b><span>открыто</span></div>'
                + '<div><b>' + rel.dates + '</b><span>свиданий</span></div></div>'
            : emptyBox("Записок и свиданий пока нет…"));
        out += card("Тепло и импульсы", (rel.cares > 0 || rel.impulses > 0)
            ? '<div class="rp-mini-3"><div><b>' + rel.cares + '</b><span>тепла</span></div>'
                + '<div><b>' + rel.impulses + '</b><span>импульсов</span></div></div>'
            : emptyBox("Знаков заботы пока нет…"));
        out += card("Настроение пары", rel.mood
            ? '<div class="rp-big rp-big-sm">' + esc(rel.mood) + '</div>'
            : emptyBox("Настроение пары не отмечено…"));
        if (rel.start) {
            var startIso = toIso(rel.start);
            var startTxt = startIso ? fmtDate(startIso) : cut(rel.start, 20);
            out += card("Вместе с", '<div class="rp-chart-note">' + esc(startTxt) + '</div>');
        }

        out += '</div>';
        return out;
    }

    /* ---------- Главная разметка ---------- */

    function summaryHtml(r) {
        var list = oarr(r.summary);
        var out = '<div class="rp-summary">';
        for (var i = 0; i < list.length; i++) {
            out += '<p class="rp-sum-p"><span class="rp-sum-n">' + pad2(i + 1) + '</span>'
                + esc(tx(list[i])) + '</p>';
        }
        return out + '</div>';
    }

    /* Основная разметка. Публичная для проверок. */
    function buildHtml(r, st) {
        if (!r || typeof r !== "object") {
            r = { period: "month", label: "", hasData: false, summary: [], rows: [],
                mood: { avg: null, count: 0, prevAvg: null }, sleep: { avg: null, count: 0 },
                habits: { days: 0, total: 0, prevDays: 0, avgPerDay: 0 }, kcal: { avg: null, count: 0 },
                water: { avgMl: null, count: 0 }, money: { expense: 0, income: 0, prevExpense: 0, byCat: [], savedPct: null },
                symptoms: { days: 0 }, xp: { total: 0, level: 1, courses: 0 }, activeDays: 0, elapsedDays: 1, from: "", to: "" };
        }
        var root = (st && typeof st === "object") ? st : rootState();
        if (!root || typeof root !== "object") root = {};
        var d = hubData(root, r);
        var tab = TAB_IDS.indexOf(CUR_TAB) >= 0 ? CUR_TAB : "overview";
        var panels = {
            overview: overviewHtml(r, d),
            health: healthHtml(r, d),
            study: studyHtml(r, d),
            money: moneyHtml(r, d, root),
            rituals: ritualsHtml(r, d),
            relations: relationsHtml(d)
        };
        var i, p;
        var out = ''
            + '<div class="rp-head">'
            + '<div><span class="rp-brand">АНАЛИТИКА</span><span class="rp-sub">все сферы на одном экране</span></div>'
            + '<span class="rp-brand-r">' + esc(tx(r.label)) + '</span>'
            + '</div>'
            + periodSwitch(r.period);
        out += '<div class="rp-tabs" role="tablist" aria-label="Разделы отчёта">';
        for (i = 0; i < TABS.length; i++) {
            var on = TABS[i].id === tab;
            out += '<button type="button" role="tab" data-tab="' + TABS[i].id + '" aria-selected="' + (on ? "true" : "false") +
                '" class="rp-tab' + (on ? " on" : "") + '" aria-current="' + (on ? "true" : "false") +
                '" data-rp-act="tab">' + tabIcon(TABS[i].icon) + '<span>' + esc(TABS[i].label) + '</span></button>';
        }
        out += '</div>';
        out += summaryHtml(r);
        if (!r.hasData) {
            out += '<div class="rp-empty rp-empty-big">За этот период нет данных. Отметь настроение, привычку или трату — и отчёт оживёт.</div>';
        }
        out += '<div class="rp-panel">';
        for (i = 0; i < TABS.length; i++) {
            p = TABS[i].id;
            out += '<div class="rp-pane' + (p === tab ? " on" : "") + '" data-pane="' + p + '"' + (p === tab ? '' : ' hidden') + '>'
                + tx(panels[p]) + '</div>';
        }
        out += '</div>';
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
            P + "{font-family:inherit;color:var(--text);padding-bottom:8px;}" +
            P + " *{box-sizing:border-box;}" +
            P + " .rp-head{display:flex;justify-content:space-between;align-items:flex-end;gap:10px;margin-bottom:10px;}" +
            P + " .rp-brand{display:block;font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:.14em;color:var(--amber);text-transform:uppercase;}" +
            P + " .rp-sub{display:block;font-size:10px;color:var(--ash);margin-top:2px;}" +
            P + " .rp-brand-r{font-family:'JetBrains Mono',monospace;font-size:9px;color:var(--ash-dark);text-align:right;}" +
            P + " .rp-switch{display:grid;grid-template-columns:repeat(3,1fr);gap:0;border:1px solid var(--line);border-radius:12px;overflow:hidden;margin-bottom:10px;background:var(--bg-panel-2);}" +
            P + " .rp-sw{min-height:36px;background:transparent;border:none;border-right:1px solid var(--line);color:var(--ash);font-family:'JetBrains Mono',monospace;font-size:9.5px;letter-spacing:.1em;cursor:pointer;transition:background .18s,color .18s;}" +
            P + " .rp-sw:last-child{border-right:none;}" +
            P + " .rp-sw.on{background:rgba(226,190,125,.14);color:var(--amber-bright);box-shadow:inset 0 -2px 0 var(--amber);}" +
            P + " .rp-tabs{display:flex;flex-wrap:nowrap;overflow-x:auto;gap:6px;padding:4px 1px 8px;margin-bottom:10px;scrollbar-width:none;-webkit-overflow-scrolling:touch;position:sticky;top:0;z-index:6;background:linear-gradient(180deg,rgba(10,10,12,.98) 70%,rgba(10,10,12,0));}" +
            P + " .rp-tabs::-webkit-scrollbar{display:none;}" +
            P + " .rp-tab{min-width:0;}" +
            P + " .rp-tab{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:34px;padding:0 12px;border-radius:10px;border:1px solid var(--line);background:rgba(255,255,255,.015);color:var(--ash);font-family:inherit;font-size:11px;cursor:pointer;transition:background .18s,color .18s,border-color .18s,transform .18s;white-space:nowrap;}" +
            P + " .rp-tab:hover{border-color:var(--line-bright);color:var(--text);transform:translateY(-1px);}" +
            P + " .rp-tab:focus-visible,.rp-sw:focus-visible,.rp-pdf:focus-visible{outline:2px solid var(--amber);outline-offset:2px;}" +
            P + " .rp-tab.on{background:linear-gradient(135deg,rgba(226,190,125,.2),rgba(226,190,125,.08));border-color:var(--amber-dim);color:var(--amber-bright);box-shadow:0 5px 16px rgba(0,0,0,.16);}" +
            P + " .rp-tab-ic{width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:1.15;stroke-linecap:round;stroke-linejoin:round;opacity:.8;flex:0 0 auto;}" +
            P + " .rp-tab.on .rp-tab-ic{opacity:1;}" +
            P + " .rp-summary{border:1px solid var(--line);background:var(--bg-panel-2);border-radius:14px;padding:10px 12px;margin-bottom:10px;}" +
            P + " .rp-sum-p{font-size:11px;line-height:1.5;color:var(--text);margin:0 0 4px;display:flex;gap:7px;}" +
            P + " .rp-sum-p:last-child{margin-bottom:0;}" +
            P + " .rp-sum-n{flex:0 0 auto;color:var(--amber-dim);font-family:'JetBrains Mono',monospace;font-size:9px;padding-top:2px;}" +
            P + " .rp-pane{animation:rp-fade .35s ease both;}" +
            P + " .rp-pane[hidden]{display:none;}" +
            P + " .rp-kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-bottom:10px;}" +
            P + " .rp-kpi{display:flex;flex-direction:column;gap:3px;background:linear-gradient(145deg,rgba(255,255,255,.045),rgba(255,255,255,.012));border:1px solid var(--line);border-radius:14px;padding:11px 12px;min-width:0;box-shadow:0 8px 22px rgba(0,0,0,.12);}" +
            P + " .rp-kpi-h{display:flex;align-items:center;gap:6px;min-width:0;}" +
            P + " .rp-kpi-ic{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;flex:0 0 22px;border-radius:7px;border:1px solid rgba(226,190,125,.2);background:rgba(226,190,125,.07);color:var(--amber);}" +
            P + " .rp-kpi-ic svg,.rp-card-ic svg{width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:1.55;stroke-linecap:round;stroke-linejoin:round;}" +
            P + " .rp-kpi-k{font-family:'JetBrains Mono',monospace;font-size:8px;letter-spacing:.1em;color:var(--ash);text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}" +
            P + " .rp-kpi-v{font-family:'JetBrains Mono',monospace;font-size:17px;font-weight:700;color:var(--amber-bright);overflow-wrap:anywhere;line-height:1.15;}" +
            P + " .rp-kpi-n{font-size:9px;color:var(--ash);display:flex;align-items:center;gap:5px;flex-wrap:wrap;}" +
            P + " .rp-grid2{display:grid;grid-template-columns:1fr;gap:8px;}" +
            P + " .rp-card{position:relative;overflow:hidden;background:linear-gradient(150deg,rgba(255,255,255,.04),rgba(255,255,255,.012) 52%,rgba(226,190,125,.025));border:1px solid var(--line);border-radius:16px;padding:13px 13px 14px;min-width:0;box-shadow:0 12px 28px rgba(0,0,0,.14);}" +
            P + " .rp-card:before{content:\"\";position:absolute;inset:0 0 auto;height:1px;background:linear-gradient(90deg,transparent,rgba(226,190,125,.32),transparent);pointer-events:none;}" +
            P + " .rp-card-h{display:flex;justify-content:space-between;align-items:center;font-size:9px;font-weight:600;letter-spacing:.1em;color:var(--ash);text-transform:uppercase;margin-bottom:8px;}" +
            P + " .rp-card-t{display:inline-flex;align-items:center;gap:7px;min-width:0;}" +
            P + " .rp-card-ic{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;flex:0 0 22px;border-radius:7px;border:1px solid rgba(226,190,125,.2);background:rgba(226,190,125,.07);color:var(--amber);}" +
            P + " .rp-card-b{min-width:0;}" +
            P + " .rp-empty{display:flex;flex-direction:column;align-items:flex-start;gap:3px;font-size:10.5px;line-height:1.5;color:var(--ash);border:1px dashed var(--line);border-radius:12px;padding:10px 11px;margin:2px 0;}" +
            P + " .rp-empty-ic{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9px;border:1px dashed var(--line-bright);font-size:15px;color:var(--amber-dim);line-height:1;}" +
            P + " .rp-empty-t{color:var(--text);}" +
            P + " .rp-empty-h{color:var(--ash-dark);font-size:9.5px;}" +
            P + " .rp-empty-big{margin-bottom:10px;}" +
            P + " .rp-chart-note{font-size:9.5px;color:var(--ash);margin-top:6px;line-height:1.4;}" +
            P + " .rp-line{width:100%;height:96px;display:block;overflow:visible;}" +
            P + " .rp-grid-line{stroke:var(--line);stroke-width:1;stroke-dasharray:2 4;}" +
            P + " .rp-line-path{fill:none;stroke:var(--amber);stroke-width:2;stroke-linejoin:round;stroke-linecap:round;stroke-dasharray:900;stroke-dashoffset:900;animation:rp-draw 1.1s ease forwards;}" +
            P + " .rp-area{fill:rgba(226,190,125,.10);stroke:none;}" +
            P + " .rp-pt{fill:var(--amber-bright);stroke:var(--bg-panel-2);stroke-width:1;}" +
            P + " .rp-bars{width:100%;height:84px;display:block;}" +
            P + " .rp-bar{fill:var(--amber);animation:rp-grow .5s ease both;transform-origin:bottom;transform-box:fill-box;}" +
            P + " .rp-target{stroke:var(--ash-dark);stroke-width:1;stroke-dasharray:3 3;}" +
            P + " .rp-bars-x{display:flex;justify-content:space-between;font-family:'JetBrains Mono',monospace;font-size:8px;color:var(--ash-dark);margin-top:3px;}" +
            P + " .rp-money{display:flex;gap:12px;align-items:center;flex-wrap:wrap;}" +
            P + " .rp-money-pie{flex:0 0 auto;}" +
            P + " .rp-pie{width:104px;height:104px;}" +
            P + " .rp-pie-bg{fill:none;stroke:var(--line);stroke-width:12;}" +
            P + " .rp-pie-t{fill:var(--text);font-size:11px;font-family:'JetBrains Mono',monospace;font-weight:700;}" +
            P + " .rp-legend{flex:1 1 140px;min-width:0;display:flex;flex-direction:column;gap:4px;}" +
            P + " .rp-leg{display:flex;align-items:center;gap:6px;font-size:10px;color:var(--ash);min-width:0;}" +
            P + " .rp-leg i{flex:0 0 auto;width:8px;height:8px;border-radius:2px;display:block;}" +
            P + " .rp-leg-n{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text);}" +
            P + " .rp-leg-v{flex:0 0 auto;color:var(--amber-dim);font-family:'JetBrains Mono',monospace;font-size:9.5px;}" +
            P + " .rp-leg-p{flex:0 0 auto;width:32px;text-align:right;color:var(--ash-dark);font-family:'JetBrains Mono',monospace;font-size:9px;}" +
            P + " .rp-heat{display:grid;grid-template-columns:repeat(7,1fr);gap:3px;}" +
            P + " .rp-hc{display:flex;align-items:center;justify-content:center;aspect-ratio:1/1;font-family:'JetBrains Mono',monospace;font-size:7px;background:var(--bg-panel-2);color:var(--ash-dark);border:1px solid var(--line);border-radius:4px;}" +
            P + " .rp-hc.pad{border:none;background:transparent;}" +
            P + " .rp-hc.lvl-0{color:var(--ash-dark);}" +
            P + " .rp-hc.lvl-1{background:rgba(226,190,125,.14);color:var(--ash);}" +
            P + " .rp-hc.lvl-2{background:rgba(226,190,125,.28);color:var(--text);}" +
            P + " .rp-hc.lvl-3{background:rgba(226,190,125,.5);color:#0b0b0d;}" +
            P + " .rp-hc.lvl-4{background:var(--amber);color:#0b0b0d;border-color:var(--amber-bright);}" +
            P + " .rp-heat-l{display:flex;align-items:center;gap:4px;font-size:8px;color:var(--ash-dark);margin-top:6px;}" +
            P + " .rp-heat-l i{width:10px;height:10px;display:block;border-radius:3px;}" +
            P + " .rp-row{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:10.5px;color:var(--text);margin-top:7px;}" +
            P + " .rp-row:first-child{margin-top:0;}" +
            P + " .rp-row-n{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}" +
            P + " .rp-row-v{flex:0 0 auto;font-family:'JetBrains Mono',monospace;font-size:9.5px;color:var(--amber-dim);}" +
            P + " .rp-meter{height:6px;border-radius:999px;background:var(--bg-panel-2);border:1px solid var(--line);margin-top:4px;overflow:hidden;}" +
            P + " .rp-meter i{display:block;height:100%;background:linear-gradient(90deg,var(--amber-dim),var(--amber));border-radius:999px;transform-origin:left;animation:rp-meter .7s ease both;}" +
            P + " .rp-big{font-family:'JetBrains Mono',monospace;font-size:26px;font-weight:700;color:var(--amber-bright);line-height:1.1;}" +
            P + " .rp-big-sm{font-size:18px;}" +
            P + " .rp-mini-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;}" +
            P + " .rp-mini-3>div{display:flex;flex-direction:column;gap:1px;background:rgba(255,255,255,.02);border:1px solid var(--line);border-radius:12px;padding:8px 9px;min-width:0;}" +
            P + " .rp-mini-3 b{font-family:'JetBrains Mono',monospace;font-size:15px;color:var(--amber-bright);overflow-wrap:anywhere;}" +
            P + " .rp-mini-3 span{font-size:9px;color:var(--ash);}" +
            P + " .rp-item{display:flex;gap:8px;align-items:flex-start;font-size:10.5px;line-height:1.45;padding:6px 0;border-bottom:1px dashed var(--line);}" +
            P + " .rp-item:last-child{border-bottom:none;padding-bottom:0;}" +
            P + " .rp-item-m{flex:0 0 auto;font-family:'JetBrains Mono',monospace;font-size:9px;color:var(--ash-dark);padding-top:1px;}" +
            P + " .rp-item-t{min-width:0;overflow-wrap:anywhere;color:var(--text);}" +
            P + " .rp-delta{display:inline-flex;align-items:center;gap:3px;font-family:'JetBrains Mono',monospace;font-size:9px;}" +
            P + " .rp-delta svg{width:10px;height:10px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;}" +
            P + " .rp-good{color:#5ed685;}" +
            P + " .rp-bad{color:#e05c5c;}" +
            P + " .rp-delta-na{color:var(--ash-dark);}" +
            P + " .rp-dot{display:inline-block;width:7px;height:7px;border-radius:50%;vertical-align:middle;}" +
            P + " .rp-legend2{display:flex;gap:12px;font-size:9.5px;color:var(--ash);margin:2px 0 6px;flex-wrap:wrap;}" +
            P + " .rp-legend2 span{display:inline-flex;align-items:center;gap:5px;}" +
            P + " .rp-c-energy{background:#8fbf8f;}" +
            P + " .rp-c-anxiety{background:#d08a8a;}" +
            P + " .rp-line-path.rp-s-energy{stroke:#8fbf8f;}" +
            P + " .rp-line-path.rp-s-anxiety{stroke:#d08a8a;}" +
            P + " .rp-actions{margin-top:12px;}" +
            P + " .rp-pdf{width:100%;min-height:42px;background:transparent;border:1px solid var(--amber);border-radius:14px;color:var(--amber);font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:.12em;cursor:pointer;transition:background .18s,color .18s;}" +
            P + " .rp-pdf:active{background:var(--amber);color:#0b0b0d;}" +
            P + " .rp-pdf[disabled]{opacity:.55;cursor:default;}" +
            P + " .rp-pdf-note{font-size:9.5px;line-height:1.45;color:var(--ash);margin-top:6px;min-height:1px;}" +
            P + " .rp-pdf-note.bad{color:#e05c5c;}" +
            P + " .rp-pdf-note.ok{color:#5ed685;}" +
            "@media (min-width:720px){" +
            P + " .rp-kpis{grid-template-columns:repeat(4,minmax(0,1fr));}" +
            P + " .rp-grid2{grid-template-columns:repeat(2,minmax(0,1fr));}" +
            P + " .rp-card.rp-wide{grid-column:1/-1;}" +
            "}" +
            "@keyframes rp-draw{from{stroke-dashoffset:900;}to{stroke-dashoffset:0;}}" +
            "@keyframes rp-grow{from{transform:scaleY(0);}to{transform:scaleY(1);}}" +
            "@keyframes rp-meter{from{transform:scaleX(0);}to{transform:scaleX(1);}}" +
            "@keyframes rp-fade{from{opacity:0;transform:translateY(6px);}to{opacity:1;transform:none;}}" +
            "@media (prefers-reduced-motion:reduce){" +
            P + " .rp-line-path," + P + " .rp-bar," + P + " .rp-pane," + P + " .rp-meter i{animation:none !important;}" +
            "}";
    }

    function injectCss() {
        try {
            if (!document.head || typeof document.createElement !== "function") return false;
            if (document.getElementById(STYLE_ID)) return true;
            try {
                /* В приложении css/reports.css подключён ссылкой — второй стиль не нужен. */
                if (typeof document.querySelector === "function" && document.querySelector('link[href*="reports.css"]')) return true;
            } catch (eL) { /* тихо */ }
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
            var r = buildReport(root, period());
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
                            if (act === "period") {
                                setPeriod(t.getAttribute("data-period"));
                                render();
                            } else if (act === "tab") {
                                if (setTab(t.getAttribute("data-tab"))) render();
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
        setPeriod: function (p) {
            try { return setPeriod(p); } catch (e) { return "month"; }
        },
        buildReport: function (st, p) {
            try { return buildReport(st === undefined ? rootState() : st, p || period()); }
            catch (e) { return { period: p || "month", hasData: false, summary: ["За этот период записей нет."] }; }
        },
        normalizeState: normalizeState,
        setTab: function (id) { return setTab(id); },
        currentTab: function () { return CUR_TAB; },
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
