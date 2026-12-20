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
    /* Цвета категорий трат — CSS-переменные из analytics.css, чтобы палитра
       подстраивалась под тёмную и светлую темы. */
    var CAT_COLORS = ["var(--rp-cat-1, #e2be7d)", "var(--rp-cat-2, #c9a56a)", "var(--rp-cat-3, #a8865a)", "var(--rp-cat-4, #8a6f4d)", "var(--rp-cat-5, #6d5840)", "var(--rp-cat-6, #7a7a7a)", "var(--rp-cat-7, #4a4a4a)"];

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
        var uid = rpChartId("rp-line-grad-");
        var out = '<svg class="rp-line' + (opts.cls ? " " + opts.cls : "") + '" viewBox="0 0 ' + W + ' ' + H +
            '" role="img" aria-label="' + esc(tx(opts.aria || "График")) + '">';
        out += '<defs><linearGradient id="' + uid + '" x1="0" y1="0" x2="0" y2="1">'
            + '<stop offset="0" style="stop-color:var(--amber,#e2be7d);stop-opacity:.34"></stop>'
            + '<stop offset=".6" style="stop-color:var(--amber,#e2be7d);stop-opacity:.09"></stop>'
            + '<stop offset="1" style="stop-color:var(--amber,#e2be7d);stop-opacity:0"></stop></linearGradient></defs>';
        for (i = 1; i <= 3; i++) {
            var gy = (padT + (H - padT - padB) * (i / 4)).toFixed(1);
            out += '<line class="rp-grid-line" x1="' + padL + '" y1="' + gy + '" x2="' + (W - padR) + '" y2="' + gy + '"></line>';
        }
        if (opts.fill && pts.length > 1) {
            out += '<path class="rp-area" fill="url(#' + uid + ')" d="' + d + ' L' + xy[xy.length - 1].x.toFixed(1) + ' ' + (H - padB) +
                ' L' + xy[0].x.toFixed(1) + ' ' + (H - padB) + ' Z"></path>';
        }
        out += '<path class="rp-line-path' + (opts.pathCls ? " " + opts.pathCls : "") + '" d="' + d + '"></path>';
        for (i = 0; i < pts.length; i++) {
            var tip = (pts[i].label ? pts[i].label + ": " : "") + fmt1(pts[i].v) + (opts.unit ? " " + opts.unit : "");
            out += '<circle class="rp-pt" cx="' + xy[i].x.toFixed(1) + '" cy="' + xy[i].y.toFixed(1) +
                '" r="' + (pts.length > 40 ? 1.5 : 2.4) + '"><title>' + esc(tip) + '</title></circle>';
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
        var uid = rpChartId("rp-bar-grad-");
        var out = '<svg class="rp-bars' + (opts.cls ? " " + opts.cls : "") + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(tx(opts.aria || "Столбцы")) + '">';
        out += '<defs><linearGradient id="' + uid + '" x1="0" y1="0" x2="0" y2="1">'
            + '<stop offset="0" style="stop-color:var(--amber-bright,#f5dfb0)"></stop>'
            + '<stop offset="1" style="stop-color:var(--amber,#e2be7d);stop-opacity:.5"></stop></linearGradient></defs>';
        out += '<line class="rp-base" x1="' + padL + '" y1="' + (H - padB) + '" x2="' + (W - padR) + '" y2="' + (H - padB) + '"></line>';
        for (i = 0; i < n; i++) {
            var val = vals[i];
            if (val === null || val <= 0) continue;
            var h = Math.max(1.8, yH(val));
            var tip = (tx(points[i].label) ? tx(points[i].label) + ": " : "") + fmt1(val) + (opts.unit ? " " + opts.unit : "");
            out += '<rect class="rp-bar" x="' + x(i).toFixed(1) + '" y="' + (H - padB - h).toFixed(1) +
                '" width="' + Math.max(0.8, bw).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + Math.min(3.2, bw / 2.2).toFixed(1) + '" fill="url(#' + uid + ')"><title>' + esc(tip) + '</title></rect>';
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
        var uid = rpChartId("rp-ring-grad-");
        var color = tx(opts.color) || "var(--amber,#e2be7d)";
        var r = 40, c = 2 * Math.PI * r;
        return '<div class="rp-ring' + (opts.thin ? " rp-ring-thin" : "") + '">'
            + '<svg viewBox="0 0 96 96" role="img" aria-label="' + esc(tx(opts.aria || opts.label || "Показатель")) + '">'
            + '<defs><linearGradient id="' + uid + '" x1="0" y1="0" x2="1" y2="1">'
            + '<stop offset="0" style="stop-color:' + color + ';stop-opacity:.5"></stop>'
            + '<stop offset="1" style="stop-color:' + color + '"></stop></linearGradient></defs>'
            + '<circle class="rp-ring-bg" cx="48" cy="48" r="' + r + '" fill="none"></circle>'
            + '<circle class="rp-ring-fg" cx="48" cy="48" r="' + r + '" fill="none" stroke="url(#' + uid + ')" stroke-linecap="round" stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + (c * (1 - p / 100)).toFixed(2) + '" transform="rotate(-90 48 48)"></circle>'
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

    /* ---------- Вкладка «Обзор» ---------- */

    function focusWeekHtml(r, d) {
        var findings = [], experiments = [];
        var sleepLow = r.sleep.avg !== null && r.sleep.avg < 7;
        var moodLow = r.mood.avg !== null && r.mood.avg < 5.5;
        var waterLow = r.water.avgMl !== null && r.water.avgMl < 1400;
        var habitsLow = r.habits.days > 0 && r.elapsedDays > 0 && r.habits.days / r.elapsedDays < 0.5;
        var activeLow = r.elapsedDays > 0 && r.activeDays / r.elapsedDays < 0.5;

        if (r.sleep.avg !== null) {
            if (sleepLow) findings.push('<b>Сон:</b> в среднем ' + fmt1(r.sleep.avg) + ' ч — ниже ориентира в 7–8 часов.');
            else findings.push('<b>Сон:</b> в среднем ' + fmt1(r.sleep.avg) + ' ч — хороший запас восстановления.');
        }
        if (r.mood.avg !== null) {
            if (moodLow) findings.push('<b>Настроение:</b> среднее ' + fmt1(r.mood.avg) + ' из 10 — фон проседает, стоит присмотреться, что его вытягивает.');
            else findings.push('<b>Настроение:</b> среднее ' + fmt1(r.mood.avg) + ' из 10 — устойчивый фон.');
        }
        if (habitsLow) findings.push('<b>Привычки:</b> отметки есть в ' + r.habits.days + ' из ' + r.elapsedDays + ' дней — пока держится меньше половины дней.');
        else if (r.habits.days > 0) findings.push('<b>Привычки:</b> отмечены в ' + r.habits.days + ' из ' + r.elapsedDays + ' дней.');
        if (waterLow) findings.push('<b>Вода:</b> в среднем ' + r.water.avgMl + ' мл в день — ниже комфортных 1500–2000 мл.');
        if (activeLow) findings.push('<b>Активность:</b> записи есть в ' + r.activeDays + ' из ' + r.elapsedDays + ' дней периода.');
        if (!findings.length) findings.push('<b>Данных пока мало.</b> Отмечай сон, настроение, воду или привычки — обзор станет точнее.');
        if (d && d.streak >= 3 && findings.length < 3) findings.push('<b>Серия:</b> ' + d.streak + ' ' + plural(d.streak, 'день', 'дня', 'дней') + ' подряд — хороший момент закрепить ритм.');

        if (sleepLow) experiments.push('Сдвинь отход ко сну на 20 минут раньше на 4 дня подряд и сравни самочувствие утром.');
        if (waterLow) experiments.push('Выпивай два стакана воды до обеда — без напоминаний, просто поставь стакан на видное место.');
        if (habitsLow) experiments.push('Выбери одну привычку и отмечай её сразу после утреннего действия, к которому она привязана.');
        if (moodLow) experiments.push('Вечером записывай 2–3 предложения о дне и ставь настроение 3 дня подряд — станет видно, что влияет сильнее всего.');
        if (activeLow) experiments.push('Ставь себе одно маленькое действие на день и отмечай его — даже если это 5 минут.');
        if (!experiments.length) experiments.push('Попробуй новый ритуал: 10 минут без экрана перед сном в течение 4 дней.');
        if (experiments.length < 2) experiments.push('В конце дня коротко запиши, что получилось, — это укрепит привычку замечать прогресс.');
        experiments = experiments.slice(0, 2);

        function list(items, cls) {
            var html = '<ul style="list-style:none;margin:0;padding:0;display:grid;gap:7px;">';
            for (var i = 0; i < items.length; i++) {
                html += '<li style="display:flex;gap:8px;align-items:flex-start;font-size:12px;line-height:1.5;color:var(--ash);">'
                    + '<span style="flex:0 0 6px;width:6px;height:6px;border-radius:50%;margin-top:6px;background:' + cls + ';"></span>'
                    + '<span>' + items[i] + '</span></li>';
            }
            return html + '</ul>';
        }

        var body = '<div style="font-size:11px;color:var(--ash);line-height:1.55;margin-bottom:10px;">Короткий разбор без лишних графиков: что видно по отметкам и что можно попробовать на этой неделе.</div>'
            + '<div style="display:grid;gap:10px;">'
            + '<div><div style="font-size:9px;letter-spacing:.08em;color:var(--amber);margin-bottom:6px;">ЧТО ГОВОРЯТ ДАННЫЕ</div>' + list(findings.slice(0, 3), 'var(--amber)') + '</div>'
            + '<div><div style="font-size:9px;letter-spacing:.08em;color:var(--amber);margin-bottom:6px;">ДВА ЭКСПЕРИМЕНТА</div>' + list(experiments, 'var(--rp-blue,#8fb8ff)') + '</div>'
            + '</div>'
            + '<div style="margin-top:12px;"><button type="button" class="t-btn" data-rp-act="ask-ai" style="width:100%;">СПРОСИТЬ SYNAPSE ОБ ЭТОМ</button></div>'
            + '<div class="rp-chart-note">Это подсказки по твоим отметкам, а не медицинские рекомендации.</div>';
        return card('Фокус на неделю', body, 'rp-wide');
    }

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

        var wk = weekdayBars(r);
        var wkBody;
        if (wk.any && wk.max > 0) {
            var wdNames = ["понедельник", "вторник", "среду", "четверг", "пятницу", "субботу", "воскресенье"];
            wkBody = barChart(wk.points, { aria: "Среднее число отметок по дням недели", labels: wk.labels, unit: "сигналов", h: 110 })
                + '<div class="rp-chart-note">среднее число отметок в день · чаще всего активность в ' + wdNames[wk.best] + '</div>';
        } else {
            wkBody = emptyBox("Пока мало данных о ритме недели…", "Отмечай настроение, сон или привычки — увидишь свои сильные дни.");
        }

        var out = kpiGrid(tiles);
        out += focusWeekHtml(r, d);
        out += '<div class="rp-grid2">';
        out += card("Настроение", moodBody, "rp-wide");
        out += card("Сон", sleepBody);
        out += card("Ритм недели", wkBody);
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

    /* ---------- Здоровье: связи, динамика давления, сводка для врача ---------- */

    /* Минимум парных дней, чтобы говорить о связи: на меньшей выборке
       корреляция слишком случайна и только вводила бы в заблуждение. */
    var CORR_MIN = 5;

    function fmtDateFull(iso) {
        var s = fmtDate(iso);
        if (!s) return "";
        var y = String(iso || "").slice(0, 4);
        return /^\d{4}$/.test(y) ? s + "." + y : s;
    }

    /* r в виде «+0,62» / «−0,41»: знак и десятичная запятая. */
    function fmtCorr(x) {
        if (x === null || x === undefined || !isFinite(x)) return "—";
        var rounded = Math.round(x * 100) / 100;
        var s = Math.abs(rounded).toFixed(2).replace(".", ",");
        if (rounded > 0) return "+" + s;
        if (rounded < 0) return "−" + s;
        return "0,00";
    }

    /* Корреляция Пирсона по парам [x, y]; r === null — если пар мало или
       разброса нет (все значения одинаковые). Ничего не досчитываем. */
    function pearson(pairs) {
        var n = pairs ? pairs.length : 0;
        var out = { n: n, r: null, flat: false };
        if (n < CORR_MIN) return out;
        var sx = 0, sy = 0, i;
        for (i = 0; i < n; i++) { sx += pairs[i][0]; sy += pairs[i][1]; }
        var mx = sx / n, my = sy / n, cov = 0, vx = 0, vy = 0;
        for (i = 0; i < n; i++) {
            var dx = pairs[i][0] - mx, dy = pairs[i][1] - my;
            cov += dx * dy; vx += dx * dx; vy += dy * dy;
        }
        if (vx <= 1e-9 || vy <= 1e-9) { out.flat = true; return out; }
        var rr = cov / Math.sqrt(vx * vy);
        if (!isFinite(rr)) { out.flat = true; return out; }
        out.r = Math.max(-1, Math.min(1, rr));
        return out;
    }

    /* Словесный ориентир силы связи (не медицинская норма). */
    function corrStrength(r) {
        var a = Math.abs(r || 0);
        if (a >= 0.6) return { word: "заметная связь", weak: false };
        if (a >= 0.3) return { word: "умеренная связь", weak: false };
        if (a >= 0.15) return { word: "слабая связь", weak: true };
        return { word: "связи почти нет", weak: true };
    }

    /* Перевод корреляции на обычный язык: сравниваем средний показатель
       в двух группах дней по понятному порогу (сон 7 ч, настроение 6/10 …). */
    function corrInterpret(def, res) {
        var n = res.n, r = res.r, i;
        if (r === null) return "";
        var hi = [], lo = [];
        for (i = 0; i < n; i++) {
            var p = def.pairs[i];
            if (def.group(p)) hi.push(p[1]); else lo.push(p[1]);
        }
        var tail = " (r = " + fmtCorr(r) + "; " + n + " " + plural(n, "день", "дня", "дней") + ").";
        if (hi.length && lo.length) {
            var diff = avg(hi) - avg(lo);
            var d1 = Math.round(diff * 10) / 10;
            if (d1 !== 0) {
                return "В дни, когда " + def.hiDay + ", " + def.yNom + " в среднем на " + fmt1(Math.abs(d1)) + " " + (d1 > 0 ? "выше" : "ниже")
                    + ", чем когда " + def.loDay + " (" + hi.length + " и " + lo.length + " дн.).";
            }
            return "Средние значения " + def.yNom + " почти не отличаются: " + fmt1(avg(hi)) + " и " + fmt1(avg(lo))
                + " (" + hi.length + " и " + lo.length + " дн.).";
        }
        if (Math.abs(r) < 0.15) return "Связи между этими показателями почти нет" + tail;
        return (r >= 0 ? def.up : def.down) + " — " + corrStrength(r).word + tail;
    }

    function healthCorrHtml(r, d) {
        var rows = (r && r.rows) || [], i, k;
        var qualByIso = {};
        var sl = (d && d.sleeps) || [];
        for (i = 0; i < sl.length; i++) {
            if (sl[i] && sl[i].quality !== null && sl[i].quality !== undefined && sl[i].iso) qualByIso[sl[i].iso] = sl[i].quality;
        }
        var pSM = [], pSE = [], pME = [], pQM = [];
        for (i = 0; i < rows.length; i++) {
            var iso = rows[i].iso;
            var h = rows[i].sleep, mood = rows[i].mood;
            var me = (d.moodByIso && d.moodByIso[iso]) || {};
            var en = (me.energy === null || me.energy === undefined) ? null : me.energy;
            var q = (qualByIso[iso] === undefined || qualByIso[iso] === null) ? null : qualByIso[iso];
            var hasH = h !== null && h !== undefined, hasMood = mood !== null && mood !== undefined;
            if (hasH && hasMood) pSM.push([h, mood]);
            if (hasH && en !== null) pSE.push([h, en]);
            if (hasMood && en !== null) pME.push([mood, en]);
            if (q !== null && hasMood) pQM.push([q, mood]);
        }
        var defs = [
            { title: "Сон и настроение", pairs: pSM, group: function (p) { return p[0] >= 7; },
                hiDay: "сон был 7 ч и больше", loDay: "сон был меньше 7 ч", yNom: "настроение",
                up: "Чем больше сон, тем выше настроение", down: "Чем меньше сон, тем ниже настроение" },
            { title: "Сон и энергия", pairs: pSE, group: function (p) { return p[0] >= 7; },
                hiDay: "сон был 7 ч и больше", loDay: "сон был меньше 7 ч", yNom: "энергия",
                up: "Чем больше сон, тем выше энергия", down: "Чем меньше сон, тем ниже энергия" },
            { title: "Настроение и энергия", pairs: pME, group: function (p) { return p[0] >= 6; },
                hiDay: "настроение было 6 из 10 и выше", loDay: "настроение было ниже 6 из 10", yNom: "энергия",
                up: "Чем выше настроение, тем выше энергия", down: "Чем выше настроение, тем ниже энергия" },
            { title: "Качество сна и настроение", pairs: pQM, group: function (p) { return p[0] >= 4; },
                hiDay: "качество сна было 4 из 5 и выше", loDay: "качество сна было ниже 4 из 5", yNom: "настроение",
                up: "Чем выше качество сна, тем выше настроение", down: "Чем выше качество сна, тем ниже настроение" }
        ];
        var html = "", pending = [], okCount = 0, nearCount = 0, flatCount = 0;
        for (k = 0; k < defs.length; k++) {
            var def = defs[k];
            var res = pearson(def.pairs);
            def.res = res;
            if (res.n > 0 && res.n < CORR_MIN) nearCount++;
            if (res.r === null && res.flat && res.n >= CORR_MIN) flatCount++;
            if (res.r === null) continue;
            okCount++;
            var st = corrStrength(res.r);
            var w = Math.min(50, Math.max(1.5, Math.abs(res.r) * 50));
            var left = res.r >= 0 ? 50 : 50 - w;
            html += '<div class="rp-corr">'
                + '<div class="rp-corr-h"><span class="rp-corr-t">' + esc(def.title) + '</span>'
                + '<span class="rp-corr-tag' + (st.weak ? " rp-corr-weak" : "") + '">' + esc(st.word) + '</span></div>'
                + '<div class="rp-corr-bar-row"><span class="rp-corr-track" aria-hidden="true">'
                + '<i class="rp-corr-zero"></i><i class="rp-corr-fill ' + (res.r >= 0 ? "pos" : "neg") + '" style="left:' + left.toFixed(1) + '%;width:' + w.toFixed(1) + '%"></i></span>'
                + '<span class="rp-corr-r">r = ' + esc(fmtCorr(res.r)) + '</span></div>'
                + '<div class="rp-corr-v">' + esc(corrInterpret(def, res)) + '</div></div>';
        }
        if (!okCount) {
            /* Честный пустой экран вместо «связи» на двух-трёх днях. */
            var hint;
            if (r.period === "day") hint = "Сейчас открыт один день, а для связей нужны записи хотя бы за 5 дней. Переключи период на «Месяц» или «Год».";
            else if (flatCount) hint = "Пока все значения одинаковые — сравнивать нечего. Связи появятся, когда сон, настроение или энергия начнут меняться.";
            else if (!nearCount) hint = "Отмечай сон, настроение и энергию в один и тот же день — нужно минимум 5 таких дней, и здесь появятся связи.";
            else hint = "Нужно минимум 5 дней, где оба показателя отмечены в один день. Пока мало подходящих дней — продолжай вести дневник.";
            return emptyBox("Пока мало данных для связей…", hint);
        }
        for (k = 0; k < defs.length; k++) {
            var rr = defs[k].res;
            if (rr.r !== null) continue;
            pending.push("«" + defs[k].title + "» — " + (rr.flat && rr.n >= CORR_MIN ? "все значения одинаковые" : "подходящих дней " + rr.n + " из " + CORR_MIN));
        }
        html = '<div class="rp-corr-list">' + html + '</div>';
        html += '<div class="rp-corr-legend"><i aria-hidden="true"></i>Полоса показывает силу и направление связи (r от −1 до +1): вправо — показатели растут вместе, влево — один растёт, другой снижается. Слова в плашке — ориентир, а не медицинская норма.</div>';
        if (pending.length) html += '<div class="rp-chart-note">Пока нельзя оценить: ' + esc(pending.join("; ")) + '. Нужны дни, где оба показателя отмечены в один день.</div>';
        html += '<div class="rp-chart-note rp-corr-disc">Это наблюдения по твоим записям, а не диагноз и не доказанная причинно-следственная связь: совпадение может объясняться другими причинами.</div>';
        return html;
    }

    function bpStats(d) {
        var list = (d && d.bp) || [];
        var sys = [], dia = [], pulse = [];
        var bpCount = 0, lastSys = null, lastDia = null, lastPulse = null;
        var firstBpIso = "", lastBpIso = "", firstPulseIso = "", lastPulseIso = "";
        for (var i = 0; i < list.length; i++) {
            var m = list[i] || {};
            var s = (m.sys === null || m.sys === undefined) ? null : m.sys;
            var di = (m.dia === null || m.dia === undefined) ? null : m.dia;
            var pu = (m.pulse === null || m.pulse === undefined) ? null : m.pulse;
            var iso = m.iso || "";
            if (s !== null) sys.push(s);
            if (di !== null) dia.push(di);
            if (s !== null || di !== null) {
                if (!bpCount) firstBpIso = iso;
                bpCount++;
                lastBpIso = iso; lastSys = s; lastDia = di;
            }
            if (pu !== null) {
                if (!pulse.length) firstPulseIso = iso;
                pulse.push(pu);
                lastPulseIso = iso; lastPulse = pu;
            }
        }
        return {
            total: list.length, bpCount: bpCount, sysCount: sys.length, diaCount: dia.length, pulseCount: pulse.length,
            avgSys: sys.length ? avg(sys) : null, avgDia: dia.length ? avg(dia) : null, avgPulse: pulse.length ? avg(pulse) : null,
            firstBpIso: firstBpIso, lastBpIso: lastBpIso, lastSys: lastSys, lastDia: lastDia,
            firstPulseIso: firstPulseIso, lastPulseIso: lastPulseIso, lastPulse: lastPulse
        };
    }

    function bpDateAxis(a, b) {
        var fa = fmtDate(a), fb = fmtDate(b);
        if (!fa && !fb) return "";
        return '<div class="rp-bars-x"><span>' + esc(fa || "—") + '</span><span>' + esc(fb || "—") + '</span></div>';
    }

    /* Карточка «Пульс и давление»: верхнее и нижнее давление одной шкалой
       (общие оси и масштаб), пульс — отдельным графиком. Если замер один,
       вместо линии показываем значение и подсказку. */
    function healthBpHtml(d) {
        var list = (d && d.bp) || [], i;
        var bp = bpStats(d);
        if (!bp.bpCount && !bp.pulseCount) {
            return emptyBox("Пока нет замеров давления и пульса…", "Добавь замер в разделе Здоровье.");
        }
        var sysPts = [], diaPts = [], pulsePts = [], vals = [];
        for (i = 0; i < list.length; i++) {
            var m = list[i] || {};
            var s = (m.sys === null || m.sys === undefined) ? null : m.sys;
            var di = (m.dia === null || m.dia === undefined) ? null : m.dia;
            sysPts.push({ v: s });
            diaPts.push({ v: di });
            if (s !== null) vals.push(s);
            if (di !== null) vals.push(di);
            if (m.pulse !== null && m.pulse !== undefined) pulsePts.push({ v: m.pulse, label: fmtDate(m.iso) });
        }
        /* Хвостовые пропуски (замер только с пульсом) не растягиваем:
           линия давления должна занимать всю ширину графика. */
        while (sysPts.length && sysPts[sysPts.length - 1].v === null) sysPts.pop();
        while (diaPts.length && diaPts[diaPts.length - 1].v === null) diaPts.pop();
        var out = "";
        if (bp.bpCount > 0) {
            if ((bp.sysCount >= 2 || bp.diaCount >= 2) && vals.length >= 2) {
                var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
                var pad = Math.max(4, Math.round((hi - lo) * 0.15));
                var series = [];
                if (bp.sysCount) series.push({ cls: "rp-s-sys", points: sysPts });
                if (bp.diaCount) series.push({ cls: "rp-s-dia", points: diaPts });
                var bpChart = multiLineChart(series, { aria: "Верхнее и нижнее давление по замерам, мм рт. ст.", h: 124, min: Math.max(0, lo - pad), max: hi + pad });
                if (bpChart) {
                    out += '<div class="rp-legend2"><span><i class="rp-dot rp-c-sys"></i>Верхнее</span>'
                        + '<span><i class="rp-dot rp-c-dia"></i>Нижнее</span><span>мм рт. ст.</span></div>'
                        + bpChart + bpDateAxis(bp.firstBpIso, bp.lastBpIso);
                }
            }
            var pLine = "Последнее: " + (bp.lastSys !== null ? bp.lastSys : "—") + "/" + (bp.lastDia !== null ? bp.lastDia : "—") + " (" + fmtDate(bp.lastBpIso) + ")";
            if (bp.bpCount > 1 && bp.avgSys !== null && bp.avgDia !== null) pLine += " · в среднем " + fmt1(bp.avgSys) + "/" + fmt1(bp.avgDia);
            pLine += " · замеров: " + bp.bpCount;
            if (bp.bpCount === 1) pLine += ". Добавь ещё замер — появится график";
            out += '<div class="rp-chart-note">' + esc(pLine) + '</div>';
        }
        if (bp.pulseCount > 0) {
            var pulseBlock = "";
            if (bp.pulseCount >= 2) {
                var pv = [];
                for (i = 0; i < pulsePts.length; i++) pv.push(pulsePts[i].v);
                var pLo = Math.min.apply(null, pv), pHi = Math.max.apply(null, pv);
                var pPad = Math.max(2, Math.round((pHi - pLo) * 0.2));
                var pChart = lineChart(pulsePts, {
                    cls: "rp-pulse-line", unit: "уд/мин", aria: "Пульс по замерам", fill: false, h: 96,
                    min: Math.max(0, pLo - pPad), max: pHi + pPad,
                    labels: [fmtDate(bp.firstPulseIso), fmtDate(bp.lastPulseIso)]
                });
                if (pChart) {
                    pulseBlock += '<div class="rp-legend2"><span><i class="rp-dot rp-c-pulse"></i>Пульс</span><span>уд/мин</span></div>' + pChart;
                }
            }
            var uLine = "Последний пульс: " + bp.lastPulse + " уд/мин (" + fmtDate(bp.lastPulseIso) + ")";
            if (bp.pulseCount > 1 && bp.avgPulse !== null) uLine += " · в среднем " + fmt1(bp.avgPulse);
            uLine += " · замеров: " + bp.pulseCount;
            if (bp.pulseCount === 1) uLine += ". Добавь ещё замер — появится график";
            pulseBlock += '<div class="rp-chart-note">' + esc(uLine) + '</div>';
            if (out) out += '<div class="rp-subsep"></div>';
            out += pulseBlock;
        }
        return out;
    }

    /* Краткая сводка «для врача»: только фактические средние и последние
       значения из отчёта, без выводов и предположений. */
    function doctorSummary(r, d) {
        var lines = [];
        lines.push("Сводка для врача");
        var range = fmtDateFull(r.from);
        if (r.to && r.to !== r.from) range += "–" + fmtDateFull(r.to);
        lines.push("Период: " + (r.label || "—") + (range ? " · " + range : ""));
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
        if (missing.length) lines.push("Не отмечено за период: " + missing.join(", ") + ".");
        lines.push("Наблюдения по дневниковым записям в приложении Synapse. Не является диагнозом или медицинским заключением.");
        return { text: lines.join("\n"), hasData: true };
    }

    function doctorHtml(r, d) {
        var s = doctorSummary(r, d);
        if (!s.hasData) return emptyBox("Пока нечего подытожить…", "Добавь сон, давление, вес или настроение — здесь соберётся краткая сводка по твоим записям для врача.");
        return '<div class="rp-doctor-txt" id="rp-doctor-txt" tabindex="0">' + esc(s.text) + '</div>'
            + '<div class="rp-doctor-act"><button type="button" class="rp-pdf rp-copy" data-rp-act="copy-summary">СКОПИРОВАТЬ</button>'
            + '<span class="rp-copy-hint" id="rp-copy-status" role="status" aria-live="polite">Вставь в чат врачу или сохрани в заметки.</span></div>';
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
            var rr = buildReport(st, period());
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

    function healthHtml(r, d) {
        var tiles = [], i, bpS = bpStats(d);
        if (r.sleep.avg !== null) tiles.push({ k: "СОН", v: fmt1(r.sleep.avg) + " ч", note: "записей " + r.sleep.count });
        var qual = [];
        for (i = 0; i < d.sleeps.length; i++) if (d.sleeps[i].quality !== null) qual.push(d.sleeps[i].quality);
        var qavg = mean(qual);
        if (qavg !== null) tiles.push({ k: "КАЧЕСТВО СНА", v: fmt1(qavg) + "/5", note: "оценок " + qual.length });
        if (r.water.avgMl !== null) tiles.push({ k: "ВОДА", v: r.water.avgMl + " мл", note: "в день" });
        if (r.kcal.avg !== null) tiles.push({ k: "КАЛОРИИ", v: r.kcal.avg + " ккал", note: "в день" });
        if (d.weight !== null) tiles.push({ k: "ВЕС", v: fmt1(d.weight) + " кг", note: d.bmi !== null ? "ИМТ " + fmt1(d.bmi) : "" });
        if (bpS.bpCount > 0) {
            tiles.push({ k: "ДАВЛЕНИЕ", v: (bpS.lastSys !== null ? bpS.lastSys : "—") + "/" + (bpS.lastDia !== null ? bpS.lastDia : "—"),
                note: bpS.lastPulse !== null ? "пульс " + bpS.lastPulse : "последний замер" });
        }
        if (r.symptoms.days > 0) tiles.push({ k: "СИМПТОМЫ", v: r.symptoms.days + " дн.", note: "дней с жалобами" });

        var out = kpiGrid(tiles);
        var dayRings = [];
        if (r.sleep.avg !== null) dayRings.push({ title: "Сон", value: fmt1(r.sleep.avg) + " ч", pct: (r.sleep.avg / 8) * 100, sub: "среднее за период", color: "var(--rp-blue,#8fb8ff)" });
        if (r.water.avgMl !== null) dayRings.push({ title: "Вода", value: r.water.avgMl + " мл", pct: (r.water.avgMl / 2000) * 100, sub: "в среднем в день", color: "var(--rp-cyan,#77c9d4)" });
        if (r.kcal.avg !== null) dayRings.push({ title: "Питание", value: r.kcal.avg + " ккал", pct: (r.kcal.avg / 2200) * 100, sub: "в среднем в день", color: "var(--rp-green,#7fd19a)" });
        var dayRingHtml = ringRow(dayRings);
        if (dayRingHtml) {
            out += card("Баланс дня", dayRingHtml
                + '<div class="rp-chart-note">Кольца показывают, насколько средние значения близки к цели: сон — 8 ч, вода — 2000 мл, калории — 2200 ккал. Это удобные ориентиры, а не медицинская норма.</div>', "rp-wide");
        }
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
        out += card("Пульс и давление", healthBpHtml(d));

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

        /* Связи между показателями и краткая сводка для врача */
        out += card("Связи и закономерности", healthCorrHtml(r, d), "rp-wide");
        out += card("Сводка для врача", doctorHtml(r, d), "rp-wide");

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
        var stRings = [];
        var cStarted = r.xp.courses + d.courses.inProgress;
        if (cStarted > 0) stRings.push({ title: "Курсы", value: r.xp.courses + " из " + cStarted, pct: (r.xp.courses / cStarted) * 100, sub: Math.round((r.xp.courses / cStarted) * 100) + "% от начатых программ", color: "var(--rp-violet,#b48cf2)" });
        if (d.vocab.total > 0) stRings.push({ title: "Словарь", value: d.vocab.learned + " / " + d.vocab.total, pct: (d.vocab.learned / d.vocab.total) * 100, sub: Math.round((d.vocab.learned / d.vocab.total) * 100) + "% выучено слов", color: "var(--rp-cyan,#77c9d4)" });
        if (d.arena && d.arena.total > 0) stRings.push({ title: "Арена", value: Math.round(d.arena.winrate) + "%", pct: d.arena.winrate, sub: "винрейт · дуэлей: " + d.arena.total, color: "var(--rp-orange,#f0a35e)" });
        var stRingHtml = ringRow(stRings);
        if (stRingHtml) out += card("Прогресс обучения", stRingHtml, "rp-wide");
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
        var mRings = [];
        if (r.money.income > 0) {
            var saveP = r.money.savedPct === null ? 0 : Math.max(0, r.money.savedPct);
            mRings.push({ title: "Отложено", value: saveP + "%", pct: saveP, color: "var(--rp-green,#7fd19a)", sub: "от дохода · доходы минус траты" });
            var burn = Math.round((r.money.expense / r.money.income) * 100);
            mRings.push({ title: "Траты от дохода", value: burn + "%", pct: Math.min(100, burn), color: "var(--rp-orange,#f0a35e)", sub: burn > 100 ? "расходы выше доходов" : "доля дохода за период" });
        }
        var mRingHtml = ringRow(mRings);
        if (mRingHtml) out += card("Финансовый баланс", mRingHtml, "rp-wide");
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
        out += card("Бюджет и остаток", budgetBody, "rp-wide");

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
        var rRings = [];
        if (r.elapsedDays > 0 && r.habits.total > 0) rRings.push({ title: "Привычки", value: rate + "%", pct: rate, color: "var(--rp-green,#7fd19a)", sub: r.habits.days + " из " + r.elapsedDays + " дней с отметками" });
        if (d.goals.total > 0) rRings.push({ title: "Цели", value: d.goals.done + " / " + d.goals.total, pct: (d.goals.done / d.goals.total) * 100, color: "var(--rp-violet,#b48cf2)", sub: Math.round((d.goals.done / d.goals.total) * 100) + "% · закрыто целей" });
        if (r.elapsedDays > 0 && d.diary.count > 0) {
            var diaryPct = Math.min(100, Math.round((d.diary.count / r.elapsedDays) * 100));
            rRings.push({ title: "Дневник", value: String(d.diary.count), pct: diaryPct, color: "var(--rp-pink,#ef9aa8)", sub: plural(d.diary.count, "запись", "записи", "записей") + " · " + diaryPct + "% от дней" });
        }
        var rRingHtml = ringRow(rRings);
        if (rRingHtml) out += card("Ритм и цели", rRingHtml, "rp-wide");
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
                '<div class="rp-pair">'
                + ringChart(pct, { value: pct + "%", caption: "до уровня " + (Number(rel.level) + 1), color: "var(--rp-pink,#ef9aa8)", aria: "Прогресс уровня пары" })
                + '<div class="rp-pair-txt"><div class="rp-big">' + esc(tx(rel.level)) + '</div>'
                + '<div class="rp-chart-note">до уровня ' + (Number(rel.level) + 1) + ' — ' + Number(rel.toNext) + ' XP</div>'
                + '<div class="rp-meter"><i style="width:' + pct + '%"></i></div></div></div>', "rp-wide");
        } else {
            out += card("Уровень пары", emptyBox("Пара пока не связана…", "Связь появится после подключения партнёра."));
        }
        out += card("Совместные задания", rel.tasksTotal > 0
            ? '<div class="rp-pair">'
                + ringChart((rel.tasksDone / rel.tasksTotal) * 100, { value: rel.tasksDone + " / " + rel.tasksTotal, caption: "выполнено", color: "var(--rp-violet,#b48cf2)", aria: "Выполненные совместные задания" })
                + '<div class="rp-pair-txt"><div class="rp-big">' + rel.tasksDone + ' из ' + rel.tasksTotal + '</div><div class="rp-chart-note">выполнено заданий</div></div></div>'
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
        var out = '<div class="rp-summary' + (list.length ? "" : " rp-sum-empty") + '">';
        if (list.length) {
            out += '<div class="rp-sum-head"><span class="rp-sum-ic">' + rpIconSvg("spark") + '</span>'
                + '<span class="rp-sum-title">Главное за период</span></div>';
        }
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
        RP_CHART_SEQ = 0;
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
            "  --rp-card-bg:linear-gradient(155deg,#1c1916 0%,#151310 46%,#100f0d 100%);",
            "  --rp-surface:#14120f;",
            "  --rp-chip:rgba(255,255,255,.045);",
            "  --rp-chip-strong:rgba(255,255,255,.085);",
            "  --rp-track:rgba(255,255,255,.075);",
            "  --rp-grid-line:rgba(255,255,255,.065);",
            "  --rp-shadow:0 16px 38px rgba(0,0,0,.30);",
            "  --rp-shadow-sm:0 6px 18px rgba(0,0,0,.22);",
            "  --rp-text:var(--text,#e8e2d5);",
            "  --rp-ash:var(--ash,#8b8377);",
            "  --rp-dim:var(--ash-dark,#6f685e);",
            "  --rp-line:var(--line,#27241f);",
            "  --rp-line-2:var(--line-bright,#3a352d);",
            "  --rp-amber:var(--amber,#e2be7d);",
            "  --rp-amber-bright:var(--amber-bright,#f5dfb0);",
            "  --rp-amber-dim:var(--amber-dim,#7d6945);",
            "  --rp-glow:rgba(226,190,125,.12);",
            "  --rp-hero:radial-gradient(120% 130% at 0% 0%,rgba(226,190,125,.16),transparent 55%);",
            "  --rp-good:#8fd6a2;",
            "  --rp-bad:#f0938f;",
            "  --rp-blue:#8fb8ff;",
            "  --rp-cyan:#77c9d4;",
            "  --rp-green:#7fd19a;",
            "  --rp-pink:#ef9aa8;",
            "  --rp-violet:#b48cf2;",
            "  --rp-orange:#f0a35e;",
            "  --rp-btn:linear-gradient(180deg,#f3dcab 0%,#dfb872 100%);",
            "  --rp-btn-text:#1d1508;",
            "  --rp-stick:rgba(10,10,11,.86);",
            "  --rp-cat-1:#f0d19a;",
            "  --rp-cat-2:#e2be7d;",
            "  --rp-cat-3:#c9a56a;",
            "  --rp-cat-4:#9f8fbf;",
            "  --rp-cat-5:#7fb3c4;",
            "  --rp-cat-6:#7d9a82;",
            "  --rp-cat-7:#8a8378;",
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
            "  --rp-card-bg:linear-gradient(155deg,#fffdf8 0%,#fbf8f1 55%,#f5f0e6 100%);",
            "  --rp-surface:#fbf8f1;",
            "  --rp-chip:rgba(36,33,27,.045);",
            "  --rp-chip-strong:rgba(36,33,27,.085);",
            "  --rp-track:rgba(36,33,27,.09);",
            "  --rp-grid-line:rgba(36,33,27,.09);",
            "  --rp-shadow:0 14px 30px rgba(93,72,36,.12);",
            "  --rp-shadow-sm:0 5px 14px rgba(93,72,36,.10);",
            "  --rp-glow:rgba(154,111,31,.10);",
            "  --rp-hero:radial-gradient(120% 130% at 0% 0%,rgba(154,111,31,.13),transparent 55%);",
            "  --rp-good:#257a45;",
            "  --rp-bad:#b0352f;",
            "  --rp-blue:#2f5fa8;",
            "  --rp-cyan:#1f7f8c;",
            "  --rp-green:#2b8756;",
            "  --rp-pink:#b6455a;",
            "  --rp-violet:#6b48b0;",
            "  --rp-orange:#b3621d;",
            "  --rp-btn:linear-gradient(180deg,#a87b2c 0%,#8a611e 100%);",
            "  --rp-btn-text:#fffaf0;",
            "  --rp-stick:rgba(244,241,234,.90);",
            "  --rp-cat-1:#b98a3c;",
            "  --rp-cat-2:#a67a2e;",
            "  --rp-cat-3:#8b6a3a;",
            "  --rp-cat-4:#6d5fa3;",
            "  --rp-cat-5:#3f7f93;",
            "  --rp-cat-6:#4e7a5c;",
            "  --rp-cat-7:#857c6c;",
            "}",
            "",
            "/* ---------- Шапка ---------- */",
            "#reports-panel .rp-head{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin:2px 2px 14px;}",
            "#reports-panel .rp-brand{display:inline-flex;align-items:center;gap:8px;font-family:'JetBrains Mono',ui-monospace,'SFMono-Regular',Consolas,monospace;font-size:10.5px;font-weight:600;letter-spacing:.18em;text-transform:uppercase;color:var(--rp-amber);line-height:1.3;}",
            "#reports-panel .rp-brand::before{content:'';flex:0 0 auto;width:6px;height:6px;border-radius:50%;background:var(--rp-amber);box-shadow:0 0 10px rgba(226,190,125,.6);}",
            "#reports-panel .rp-sub{display:block;margin-top:5px;font-size:11.5px;line-height:1.4;color:var(--rp-ash);}",
            "#reports-panel .rp-brand-r{flex:0 0 auto;max-width:52%;padding:5px 11px;border:1px solid var(--rp-line);border-radius:999px;background:var(--rp-chip);font-family:'JetBrains Mono',ui-monospace,'SFMono-Regular',Consolas,monospace;font-size:9px;letter-spacing:.1em;line-height:1.5;text-transform:uppercase;color:var(--rp-dim);text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
            "",
            "/* ---------- Переключатель периода ---------- */",
            "#reports-panel .rp-switch{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:4px;margin-bottom:10px;border:1px solid var(--rp-line);border-radius:16px;background:var(--rp-chip);}",
            "#reports-panel .rp-sw{position:relative;min-width:0;min-height:38px;padding:0 6px;border:none;border-radius:12px;background:transparent;color:var(--rp-ash);font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10px;letter-spacing:.14em;text-transform:uppercase;cursor:pointer;transition:background .2s ease,color .2s ease,box-shadow .2s ease;}",
            "#reports-panel .rp-sw:hover{color:var(--rp-text);background:var(--rp-chip);}",
            "#reports-panel .rp-sw.on{background:linear-gradient(180deg,rgba(226,190,125,.24),rgba(226,190,125,.10));color:var(--rp-amber-bright);box-shadow:inset 0 0 0 1px rgba(226,190,125,.38),0 4px 14px rgba(0,0,0,.16);}",
            "#reports-panel .rp-sw:active{transform:scale(.985);}",
            "",
            "/* ---------- Вкладки разделов ---------- */",
            "#reports-panel .rp-tabs{display:flex;gap:6px;overflow-x:auto;margin:0 -4px 12px;padding:2px 4px 10px;scrollbar-width:none;-webkit-overflow-scrolling:touch;scroll-snap-type:x proximity;position:sticky;top:0;z-index:8;background:var(--rp-stick);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);}",
            "#reports-panel .rp-tabs::-webkit-scrollbar{display:none;}",
            "#reports-panel .rp-tab{flex:0 0 auto;scroll-snap-align:start;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:36px;padding:0 14px;border:1px solid var(--rp-line);border-radius:999px;background:var(--rp-chip);color:var(--rp-ash);font-family:inherit;font-size:12px;font-weight:500;line-height:1;white-space:nowrap;cursor:pointer;transition:background .2s ease,color .2s ease,border-color .2s ease,transform .2s ease,box-shadow .2s ease;}",
            "#reports-panel .rp-tab:hover{color:var(--rp-text);border-color:var(--rp-line-2);transform:translateY(-1px);}",
            "#reports-panel .rp-tab:active{transform:translateY(0) scale(.985);}",
            "#reports-panel .rp-tab.on{background:linear-gradient(135deg,rgba(226,190,125,.22),rgba(226,190,125,.07));border-color:rgba(226,190,125,.5);color:var(--rp-amber-bright);box-shadow:0 6px 18px rgba(0,0,0,.18);font-weight:600;}",
            "#reports-panel .rp-tab:focus-visible,",
            "#reports-panel .rp-sw:focus-visible,",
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
            "#reports-panel .rp-card::before{content:'';position:absolute;left:0;right:0;top:0;height:1px;pointer-events:none;background:linear-gradient(90deg,transparent,rgba(255,255,255,.16) 30%,rgba(255,255,255,.16) 70%,transparent);}",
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
            "#reports-panel .rp-meter i{display:block;height:100%;max-width:100%;border-radius:inherit;background:linear-gradient(90deg,var(--rp-amber-dim),var(--rp-amber));box-shadow:0 0 8px rgba(226,190,125,.28);transform-origin:left center;animation:rp-meter .32s ease-out both;}",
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
            "#reports-panel .rp-hc.lvl-1{background:rgba(226,190,125,.15);border-color:rgba(226,190,125,.14);color:var(--rp-ash);}",
            "#reports-panel .rp-hc.lvl-2{background:rgba(226,190,125,.32);border-color:rgba(226,190,125,.22);color:var(--rp-amber-bright);}",
            "#reports-panel .rp-hc.lvl-3{background:rgba(226,190,125,.60);border-color:rgba(226,190,125,.42);color:#1a1408;}",
            "#reports-panel .rp-hc.lvl-4{background:linear-gradient(145deg,#f6e2b8,#d9ae62);border-color:#f6e2b8;color:#1a1408;box-shadow:0 0 14px rgba(226,190,125,.28);}",
            "#reports-panel .rp-heat-l{display:flex;align-items:center;justify-content:flex-end;gap:5px;margin-top:8px;font-size:9px;color:var(--rp-dim);}",
            "#reports-panel .rp-heat-l i{display:block;width:11px;height:11px;min-height:0;aspect-ratio:auto;border-radius:3px;}",
            "",
            "/* ---------- Кнопка PDF ---------- */",
            "#reports-panel .rp-actions{display:flex;align-items:center;flex-wrap:wrap;gap:10px 14px;margin-top:16px;padding-top:2px;}",
            "#reports-panel .rp-pdf{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 22px;border:none;border-radius:14px;background:var(--rp-btn);color:var(--rp-btn-text);font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10.5px;font-weight:700;letter-spacing:.14em;cursor:pointer;box-shadow:0 10px 24px rgba(226,190,125,.20);transition:transform .18s ease,box-shadow .18s ease,filter .18s ease;}",
            "#reports-panel .rp-pdf:hover{transform:translateY(-1px);filter:brightness(1.05);box-shadow:0 14px 28px rgba(226,190,125,.26);}",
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
            "  #reports-panel .rp-switch{max-width:420px;margin-bottom:14px;}",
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
                            if (act === "ask-ai") {
                                try {
                                    if (window.UiHomeModule && typeof window.UiHomeModule.openAssistant === "function") {
                                        window.UiHomeModule.openAssistant("Разбери, что стоит улучшить на этой неделе: сон, настроение, воду и привычки. Опирайся на мои данные в приложении и дай 2 конкретных шага.");
                                    }
                                } catch (eAsk) {}
                            } else if (act === "period") {
                                setPeriod(t.getAttribute("data-period"));
                                render();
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
