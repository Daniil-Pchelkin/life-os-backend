/* ============================================================================
   МОДУЛЬ «ГЛАВНАЯ» — командный центр дня
   ============================================================================
   Подключается загрузчиком APP_MODULES из index.html (после nav.js), поэтому
   к моменту загрузки в глобальном скоупе уже есть: state, saveState(),
   showToast(), escHtml(), todayIso(), switchView(), playSoftClick(),
   renderAll(). Значения let/const/function из index.html — НЕ свойства window,
   поэтому берём их через typeof, а не через window.X.

   ПОРЯДОК НА ЭКРАНЕ (требование пользователя):
     1. СКЕЛЕТ загрузки — серые плейсхолдеры блоков с shimmer-анимацией,
        стоит САМЫМ ПЕРВЫМ в #view-home;
     2. панель голосового помощника #assistant-panel (живёт в index.html —
        модуль её только читает и НИКОГДА не создаёт, не двигает, не удаляет);
     3. панель #home-panel — «всё остальное»: ставится СРАЗУ ПОСЛЕ помощника.
   Если помощника на странице нет — #home-panel вставляется первой.

   Одна панель, пять секций (после чистки от расширений):
     1. ПУЛЬС / ФОКУС НЕДЕЛИ — 7 столбиков по дням недели, вокруг
        сегодняшнего столбика вращается SVG-кольцо;
     2. СЕГОДНЯ         — строка состояния и три главных действия дня;
     3. БАЛАНС          — три кольца (ТЕЛО / РАЗУМ / ДУХ) по реальным данным;
     4. СИЛА ДНЯ        — одна фраза, детерминированно меняется раз в сутки;
     5. СЛЕДУЮЩИЙ ШАГ   — ровно одна рекомендация с кнопкой.

   ЧЕГО ЗДЕСЬ БОЛЬШЕ НЕТ (убрано по просьбе пользователя):
     * секция плиток-переходов из главной (быстрый доступ к разделам);
     * строка связи с сервером и любые подобные индикаторы состояния сети.

   ГЛАВНЫЕ ПРАВИЛА:
     * render() не бросает исключение ни при каком state: {}, null,
       {modules:null}, {modules:{home:"мусор"}} и даже если state нет вовсе;
     * все числа проходят через num()/int(): в разметке не бывает NaN и
       undefined;
     * нет данных — честная подпись «пока нет данных», а НЕ выдуманный процент;
     * каждая пользовательская строка (имя привычки, название цели или курса)
       попадает в innerHTML ТОЛЬКО через esc();
     * никаких внешних ресурсов, eval, new Function, document.write и
       бесконечных setInterval — анимации только в CSS;
     * интерактив — через addEventListener (делегирование на панели);
     * все анимации отключаются при prefers-reduced-motion: reduce.
   ========================================================================== */
(function () {
    "use strict";

    if (typeof window === "undefined" || typeof document === "undefined") return;

    var PANEL_ID = "home-panel";
    var STYLE_ID = "home-css";
    var SKELETON_ID = "home-skeleton";
    var ASSISTANT_ID = "assistant-panel";

    /* =================================================================
       0. ХЕЛПЕРЫ
       ================================================================= */

    /* Экранирование: escHtml() из index.html, иначе свой запасной вариант. */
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

    /* Число из мусора с ограничением. Нет числа → null. */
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
    function clamp01(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }

    /* Обрезка по символам (Array.from — не по UTF-16 юнитам). */
    function cut(s, max) {
        var a = Array.from(String(s == null ? "" : s));
        if (a.length <= max) return a.join("");
        return a.slice(0, Math.max(0, max - 1)).join("") + "…";
    }

    /* Целый процент 0..100, никогда не NaN. */
    function pctOf(part, total) {
        var p = num(part, 0), t = num(total, 0);
        if (p === null || t === null || t <= 0) return 0;
        return Math.round(clamp01(p / t) * 100);
    }

    /* stroke-dasharray для кольца: длина дуги и всей окружности. */
    function ringDash(pct, r) {
        var c = 2 * Math.PI * r;
        var safe = int(pct, 0, 100);
        if (safe === null) safe = 0;
        var arc = Math.max(0.001, safe / 100) * c;
        return (Math.round(arc * 100) / 100) + " " + (Math.round(c * 100) / 100);
    }

    /* Длина всей окружности — для анимации «заливки» кольца. */
    function ringCirc(r) {
        return Math.round(2 * Math.PI * r * 100) / 100;
    }

    /* plural(3, "день", "дня", "дней") → "дня" (число не входит). */
    function plural(n, one, few, many) {
        var k = Math.abs(Number(n) || 0) % 100;
        var k1 = k % 10;
        if (k > 10 && k < 20) return many;
        if (k1 > 1 && k1 < 5) return few;
        if (k1 === 1) return one;
        return many;
    }

    /* Корень состояния приложения. Может отсутствовать вовсе — тогда null. */
    function rootState() {
        try {
            if (typeof window.state === "object" && window.state !== null && !Array.isArray(window.state)) {
                return window.state;
            }
        } catch (e) { /* геттер может бросать — не наша проблема */ }
        try {
            if (typeof state === "object" && state !== null && !Array.isArray(state)) return state;
        } catch (e2) { /* state объявлен не в этом скоупе */ }
        return null;
    }

    /* state.modules — только объект; строка/массив/число считаются пустыми. */
    function modulesOf(st) {
        return st ? obj(st.modules) : null;
    }

    function moduleOf(st, key) {
        var m = modulesOf(st);
        return m ? obj(m[key]) : null;
    }

    /* Локальная ISO-дата БЕЗ toISOString(): он переводит в UTC и может дать
       вчера/завтра относительно локальной зоны. */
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

    /* Разбор ISO «ГГГГ-ММ-ДД» в UTC-полночь: арифметика дней не зависит от
       перехода на летнее время. Мусор → null. */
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

    function daysAgo(iso, todayTs) {
        var t = parseIso(iso);
        if (t === null) return null;
        return Math.round((todayTs - t) / 86400000);
    }

    var MONTH_NOM = ["январь", "февраль", "март", "апрель", "май", "июнь",
        "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
    var DAYS_FULL = ["Воскресенье", "Понедельник", "Вторник", "Среда",
        "Четверг", "Пятница", "Суббота"];
    /* Столбики «ПУЛЬСА» — понедельник … воскресенье. */
    var DAYS_SHORT = ["ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ", "ВС"];

    function reduceMotion() {
        try {
            if (typeof window.matchMedia === "function") {
                var mm = window.matchMedia("(prefers-reduced-motion: reduce)");
                return !!(mm && mm.matches);
            }
        } catch (e) { /* среда без matchMedia */ }
        return false;
    }

    /* =================================================================
       1. ДАННЫЕ ИЗ STATE (только читаем, ничего не пишем)
       ================================================================= */

    /* Привычки: [{id, name, kind:"good"|"bad"}]. */
    function habitList(st) {
        var out = [], raw = arr(st ? st.habits : null), seen = {};
        for (var i = 0; i < raw.length && out.length < 80; i++) {
            var h = obj(raw[i]);
            if (!h) continue;
            var id = str(h.id).slice(0, 64);
            if (!id || seen[id]) continue;
            var name = cut(str(h.name).trim() || str(h.title).trim(), 40);
            if (!name) continue;
            seen[id] = true;
            out.push({ id: id, name: name, kind: h.kind === "bad" ? "bad" : "good" });
        }
        return out;
    }

    /* Отметки привычек: {ISO-дата → {habitId → количество}}. */
    function habitIndex(st) {
        var idx = {}, raw = arr(st ? st.habitLog : null);
        for (var i = 0; i < raw.length; i++) {
            var e = obj(raw[i]);
            if (!e) continue;
            var date = str(e.date).slice(0, 10);
            if (!parseIso(date)) continue;
            var hid = str(e.habitId).slice(0, 64);
            if (!hid) continue;
            var c = int(e.count, 0, 1000);
            if (c === null || c <= 0) continue;
            var day = idx[date] || (idx[date] = {});
            day[hid] = Math.min(1000, (day[hid] || 0) + c);
        }
        return idx;
    }

    /* Дневник: {'ISO-дата → true} по непустым записям. */
    function diaryDates(st) {
        var set = {}, raw = arr(st ? st.diary : null);
        for (var i = 0; i < raw.length; i++) {
            var e = obj(raw[i]);
            if (!e) continue;
            var date = str(e.date).slice(0, 10);
            if (!parseIso(date)) continue;
            if (str(e.text).trim() !== "" || int(e.mood, 1, 10) !== null) set[date] = true;
        }
        return set;
    }

    /* Настроение: [{date, score}] отсортировано по дате. */
    function moodList(st) {
        var out = [], raw = arr(st ? st.moodLog : null);
        for (var i = 0; i < raw.length && out.length < 400; i++) {
            var e = obj(raw[i]);
            if (!e) continue;
            var date = str(e.date).slice(0, 10);
            var score = int(e.score, 1, 10);
            if (!parseIso(date) || score === null) continue;
            out.push({ date: date, score: score });
        }
        out.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
        return out;
    }

    function moodOn(list, date) {
        for (var i = 0; i < list.length; i++) if (list[i].date === date) return list[i].score;
        return null;
    }

    /* Сон: {'ISO-дата → часы}. В sleepLog дата бывает и ДД.ММ.ГГГГ (старый
       формат todayKey()) — такой поддерживаем тоже. */
    function sleepHours(st) {
        var map = {}, raw = arr(st ? st.sleepLog : null);
        for (var i = 0; i < raw.length; i++) {
            var e = obj(raw[i]);
            if (!e) continue;
            var date = str(e.date).slice(0, 10);
            var m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(date);
            if (m) date = m[3] + "-" + m[2] + "-" + m[1];
            if (!parseIso(date)) continue;
            var h = num(e.hours, 0, 24);
            if (h === null || h <= 0) continue;
            map[date] = h;
        }
        return map;
    }

    /* Замеры давления/пульса за последние 3 дня. */
    function bpRecent(st, todayTs) {
        var raw = arr(st ? st.bpLog : null), n = 0, sum = 0;
        for (var i = 0; i < raw.length; i++) {
            var e = obj(raw[i]);
            if (!e) continue;
            var d = daysAgo(str(e.date).slice(0, 10), todayTs);
            if (d === null || d < 0 || d > 2) continue;
            n++;
            var p = int(e.pulse, 30, 250);
            if (p !== null) sum += p;
        }
        return { count: n, pulseAvg: n > 0 && sum > 0 ? Math.round(sum / n) : null };
    }

    /* Цели: [{title, horizon, done, due}]. */
    function goalList(st) {
        var out = [], raw = arr(st ? st.goals : null);
        for (var i = 0; i < raw.length && out.length < 300; i++) {
            var g = obj(raw[i]);
            if (!g) continue;
            var title = cut(str(g.title).trim(), 80);
            if (!title) continue;
            out.push({
                title: title,
                horizon: str(g.horizon),
                done: g.done === true,
                due: str(g.due).slice(0, 10)
            });
        }
        return out;
    }

    /* Курсы из каталога index.html (COURSES — const, не свойство window). */
    function courseCatalog() {
        try {
            if (typeof COURSES !== "undefined" && Array.isArray(COURSES)) return COURSES;
        } catch (e) { /* COURSES объявлен не в этом скоупе */ }
        return [];
    }

    /* Прогресс курса: {done: n, total: n}. Для дневных курсов (hasDayPlan)
       прогресс — это englishDay/englishMax, для остальных — courseProgress. */
    function courseStats(st, course) {
        var c = obj(course);
        if (!c) return null;
        var id = str(c.id);
        if (!id) return null;
        var prog = obj(st ? st.courseProgress : null) || {};
        var entry = obj(prog[id]);
        var done = arr(entry ? entry.done : null).length;
        var total = 0;
        if (c.hasDayPlan === true) {
            total = arr(c.days).length;
            var today = int(st ? st.englishDay : null, 1, 500);
            var max = int(st ? st.englishMax : null, 1, 500);
            if (today !== null) done = Math.max(done, today);
            if (max !== null) done = Math.max(done, max);
        } else {
            total = arr(c.lessons).length || arr(c.modules).length;
        }
        if (done > total) done = total;
        return { id: id, title: cut(str(c.title).trim() || id, 60), done: done, total: total };
    }

    /* Первый незаконченный курс каталога (для «СЛЕДУЮЩЕГО ШАГА»). */
    function nextCourse(st) {
        var list = courseCatalog();
        for (var i = 0; i < list.length && i < 60; i++) {
            var s = courseStats(st, list[i]);
            if (!s || s.total <= 0) continue;
            if (s.done < s.total) return s;
        }
        return null;
    }

    /* Курсы «в процессе»: начат, но не закончен. */
    function coursesInProgress(st) {
        var out = [], list = courseCatalog();
        for (var i = 0; i < list.length && i < 60; i++) {
            var s = courseStats(st, list[i]);
            if (s && s.total > 0 && s.done > 0 && s.done < s.total) out.push(s);
        }
        out.sort(function (a, b) { return pctOf(b.done, b.total) - pctOf(a.done, a.total); });
        return out;
    }

    /* План дня из коуча (planCache в state.coachPlanCache кэширует план). */
    function coachPlan(st) {
        var cache = obj(st ? st.coachPlanCache : null);
        var plan = cache ? obj(cache.plan) : null;
        return plan;
    }

    /* Следующие невыполненные блоки плана коуча. */
    function coachNextBlocks(st, limit) {
        var plan = coachPlan(st);
        if (!plan) return [];
        var out = [], blocks = arr(plan.blocks);
        for (var i = 0; i < blocks.length && out.length < limit; i++) {
            var b = obj(blocks[i]);
            if (!b || b.passed === true) continue;
            var title = cut(str(b.title).trim(), 60);
            if (!title) continue;
            out.push({
                title: title,
                time: cut(str(b.time).trim(), 12),
                kind: str(b.kind),
                goal: cut(str(b.goal).trim(), 40)
            });
        }
        return out;
    }

    /* Сообщения коуча — касаются здоровья (давление, сон, настроение). */
    function coachHealthWarning(st) {
        var plan = coachPlan(st);
        if (!plan) return null;
        var warns = arr(plan.warnings);
        for (var i = 0; i < warns.length; i++) {
            var w = obj(warns[i]);
            if (!w) continue;
            var kind = str(w.kind);
            if (kind.indexOf("bp") === 0) {
                return { kind: "bp", text: cut(str(w.text).trim(), 160) };
            }
            if (kind === "mood" || kind === "sleep") {
                return { kind: kind, text: cut(str(w.text).trim(), 160) };
            }
        }
        return null;
    }

    /* =================================================================
       1b. ЗАМОРОЗКА СЕРИИ
       =================================================================
       Одна заморозка, которая возвращается раз в 7 дней. Если вчера не
       было отметок привычек, а серия до вчера была, заморозка закрывает
       вчерашний день: серия продолжается, но привычки за вчера НЕ
       считаются выполненными (habitCounts, пульс недели, «сегодня» и
       счётчик привычек не меняются).

       Хранение: state.home.streak_freeze (snake_case — только такие ключи
       пропускает серверный sanitize_state; home чистится с depth=3, наши
       поля в него укладываются). Поля:
         available: 1|0            — снимок доступности (для чтения и сервера);
         last_used_at: ISO|""      — когда применили; от него считается возврат;
         frozen_days: ["YYYY-MM-DD"] — дни, покрытые заморозкой;
         dismissed_for: "YYYY-MM-DD"|"" — день, на который нажали «Не сейчас».
       Доступность всегда пересчитывается от last_used_at, поэтому
       устаревшее поле available ничего не блокирует. */
    var FREEZE_ID = "streak-freeze-card";
    var FREEZE_PERIOD_DAYS = 7;
    var FREEZE_MAX_DAYS = 60;

    function freezeStore(st) {
        var home = st ? obj(st.home) : null;
        return home ? obj(home.streak_freeze) : null;
    }

    /* Даты, покрытые заморозкой: только валидные, без дублей, по порядку. */
    function freezeDayList(st) {
        var raw = freezeStore(st) || {};
        var list = arr(raw.frozen_days);
        var seen = {}, out = [];
        for (var i = 0; i < list.length; i++) {
            var d = str(list[i]);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || seen[d]) continue;
            seen[d] = true;
            out.push(d);
        }
        out.sort();
        if (out.length > FREEZE_MAX_DAYS) out = out.slice(out.length - FREEZE_MAX_DAYS);
        return out;
    }

    function freezeDaySet(st) {
        var list = freezeDayList(st), set = {};
        for (var i = 0; i < list.length; i++) set[list[i]] = true;
        return set;
    }

    function freezeUsedAt(st) {
        var raw = freezeStore(st) || {};
        var s = str(raw.last_used_at);
        if (!s) return 0;
        var t = Date.parse(s);
        return isFinite(t) ? t : 0;
    }

    /* Доступна, если ещё не использовалась или прошло не меньше 7 дней. */
    function freezeAvailable(st) {
        var used = freezeUsedAt(st);
        if (!used) return true;
        return (Date.now() - used) >= FREEZE_PERIOD_DAYS * 86400000;
    }

    /* Через сколько дней вернётся заморозка; 0 — уже доступна. */
    function freezeDaysLeft(st) {
        var used = freezeUsedAt(st);
        if (!used) return 0;
        var left = FREEZE_PERIOD_DAYS * 86400000 - (Date.now() - used);
        if (left <= 0) return 0;
        return Math.max(1, Math.ceil(left / 86400000));
    }

    /* Отметки привычек по дням: {ISO-дата → суммарное количество}. */
    function habitDayCounts(st) {
        var hIdx = habitIndex(st);
        var counts = {};
        for (var k in hIdx) {
            if (!Object.prototype.hasOwnProperty.call(hIdx, k)) continue;
            var tot = 0;
            for (var hid in hIdx[k]) {
                if (!Object.prototype.hasOwnProperty.call(hIdx[k], hid)) continue;
                tot += hIdx[k][hid];
            }
            if (tot > 0) counts[k] = tot;
        }
        return counts;
    }

    /* Снимок состояния заморозки. Чистая функция: только читает state и
       время, в DOM не пишет. mode:
         "prompt"  — вчера пусто, серия под угрозой, заморозка есть → предложить;
         "saved"   — вчера уже покрыт заморозкой, серия продолжается;
         "risk"    — вчера пусто, серия под угрозой, но заморозка ещё не вернулась;
         "compact" — всё спокойно (или сегодня уже нажали «Не сейчас»). */
    function freezeStatus(st, today, todayTs, counts, frozenSet) {
        var s = st || rootState();
        today = today || todayIsoSafe();
        todayTs = todayTs || parseIso(today);
        if (todayTs === null) {
            var nowD = new Date();
            todayTs = Date.UTC(nowD.getFullYear(), nowD.getMonth(), nowD.getDate());
        }
        counts = counts || habitDayCounts(s);
        frozenSet = frozenSet || freezeDaySet(s);
        var yesterday = isoFromTs(todayTs - 86400000);
        var frozenDays = freezeDayList(s);
        var available = freezeAvailable(s);
        var daysLeft = freezeDaysLeft(s);
        var raw = freezeStore(s) || {};
        var dismissedToday = str(raw.dismissed_for) === today;
        var yesterdayMarked = !!counts[yesterday];
        var yesterdayFrozen = !!frozenSet[yesterday];
        /* Серия, которую спасает заморозка: подряд идущие дни с отметкой
           или заморозкой. Если вчера отмечено (или уже заморожено) — считаем
           со вчерашнего дня. Если вчера пусто — считаем с позавчерашнего:
           именно эта серия сгорит без заморозки (0 — спасать нечего). */
        var streakToYesterday = 0;
        var streakStart = (yesterdayMarked || yesterdayFrozen) ? 1 : 2;
        for (var back = streakStart; back <= 400; back++) {
            var d = isoFromTs(todayTs - back * 86400000);
            if (counts[d] || frozenSet[d]) streakToYesterday++;
            else break;
        }
        var atRisk = !yesterdayMarked && !yesterdayFrozen && streakToYesterday > 0;
        var canSave = atRisk && available && !dismissedToday;
        var mode;
        if (canSave) mode = "prompt";
        else if (yesterdayFrozen && !yesterdayMarked) mode = "saved";
        else if (atRisk && !available && !dismissedToday) mode = "risk";
        else mode = "compact";
        var used = freezeUsedAt(s);
        return {
            today: today,
            yesterday: yesterday,
            available: available,
            daysLeft: daysLeft,
            lastUsedAt: used ? new Date(used).toISOString() : "",
            frozenDays: frozenDays,
            yesterdayMarked: yesterdayMarked,
            yesterdayFrozen: yesterdayFrozen,
            atRisk: atRisk,
            canSave: canSave,
            dismissedToday: dismissedToday,
            streakToYesterday: streakToYesterday,
            mode: mode
        };
    }

    /* Записать поля заморозки в state.home.streak_freeze, не теряя чужие. */
    function freezeWriteStore(st, patch) {
        if (!st) return null;
        var home = obj(st.home);
        if (!home) { home = {}; st.home = home; }
        var raw = obj(home.streak_freeze);
        if (!raw) { raw = {}; home.streak_freeze = raw; }
        for (var k in patch) {
            if (Object.prototype.hasOwnProperty.call(patch, k)) raw[k] = patch[k];
        }
        return raw;
    }

    /* Перерисовать главную и карточку после изменения заморозки. */
    function freezeRefreshUi() {
        try {
            if (typeof renderAll === "function") renderAll();
            else render();
        } catch (e) {
            try { render(); } catch (e2) { /* тихо */ }
        }
        try { mountFreeze(); } catch (e3) { /* тихо */ }
    }

    /* Применить заморозку ко вчерашнему дню. true — если день закрыт. */
    function useFreeze() {
        try {
            var st = rootState();
            if (!st || !freezeAvailable(st)) return false;
            var info = freezeStatus(st);
            if (!info.atRisk) return false;
            var days = freezeDayList(st);
            if (days.indexOf(info.yesterday) < 0) days.push(info.yesterday);
            days.sort();
            if (days.length > FREEZE_MAX_DAYS) days = days.slice(days.length - FREEZE_MAX_DAYS);
            freezeWriteStore(st, {
                available: 0,
                last_used_at: new Date().toISOString(),
                frozen_days: days,
                dismissed_for: ""
            });
            try { if (typeof saveState === "function") saveState(); } catch (eS) { /* тихо */ }
            freezeRefreshUi();
            return true;
        } catch (e) {
            try { if (window.console && console.warn) console.warn("[freeze] use:", e && e.message); } catch (e2) {}
            return false;
        }
    }

    /* «Не сейчас»: не предлагать заморозку до конца сегодняшнего дня. */
    function dismissFreeze() {
        try {
            var st = rootState();
            if (!st) return false;
            freezeWriteStore(st, {
                available: freezeAvailable(st) ? 1 : 0,
                dismissed_for: todayIsoSafe()
            });
            try { if (typeof saveState === "function") saveState(); } catch (eS) { /* тихо */ }
            freezeRefreshUi();
            return true;
        } catch (e) { return false; }
    }

    /* Сброс для тестов и проверок: заморозка снова доступна. */
    function resetFreeze() {
        try {
            var st = rootState();
            if (!st) return null;
            freezeWriteStore(st, {
                available: 1,
                last_used_at: "",
                frozen_days: [],
                dismissed_for: ""
            });
            try { if (typeof saveState === "function") saveState(); } catch (eS) { /* тихо */ }
            freezeRefreshUi();
            return freezeStatus(st);
        } catch (e) { return null; }
    }

    /* =================================================================
       2. СВОДНАЯ КАРТИНА ДНЯ (один снимок на один render)
       ================================================================= */

    function snapshot() {
        var st = rootState();
        var now = new Date();
        var today = todayIsoSafe();
        var todayTs = parseIso(today) || Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
        var dow = new Date(todayTs).getUTCDay();               // 0 — ВС

        var habits = habitList(st);
        var hIdx = habitIndex(st);
        var moods = moodList(st);
        var diary = diaryDates(st);
        var sleep = sleepHours(st);
        var goals = goalList(st);

        /* --- серия привычек: подряд идущие дни с хотя бы одной отметкой --- */
        var habitCounts = habitDayCounts(st);
        var frozenSet = freezeDaySet(st);
        var freeze = freezeStatus(st, today, todayTs, habitCounts, frozenSet);
        var streak = int(st ? st.streak : null, 0, 100000);
        if (streak === null) streak = 0;
        var dayStreak = 0;
        for (var back = 0; back < 400; back++) {
            var dk = isoFromTs(todayTs - back * 86400000);
            /* Замороженный день продолжает серию, но не делает привычки
               выполненными: habitCounts и недельный пульс не меняются. */
            if (!habitCounts[dk] && !frozenSet[dk]) {
                /* сегодня ещё не отмечено — серия считается от вчера */
                if (back === 0) continue;
                break;
            }
            dayStreak++;
        }
        var shownStreak = Math.max(streak, dayStreak);
        /* Пока идёт «окно спасения» (предложение заморозки или риск без
           заморозки), hero показывает серию, которая ещё не сгорела: иначе
           он писал бы «серия не начата», а карточка — «серия из 3 дней может
           сгореть». После «Не сейчас» и на следующий день — как есть. */
        if ((freeze.mode === "prompt" || freeze.mode === "risk") && freeze.streakToYesterday > 0) {
            shownStreak = Math.max(shownStreak, freeze.streakToYesterday);
        }

        /* --- отметки сегодня и за неделю (пн–вс текущей недели) --- */
        var mondayOffset = (dow + 6) % 7;                     // ПН = 0
        var week = [], todayIndex = mondayOffset;
        for (var i = 0; i < 7; i++) {
            var wk = isoFromTs(todayTs - (mondayOffset - i) * 86400000);
            var marks = habitCounts[wk] || 0;
            if (diary[wk]) marks += 1;
            if (moodOn(moods, wk) !== null) marks += 1;
            week.push({ date: wk, marks: int(marks, 0, 100000) || 0, isToday: wk === today });
        }
        var todayMarks = week[todayIndex] ? (int(week[todayIndex].marks, 0, 100000) || 0) : 0;

        /* --- привычки: сколько отмечено сегодня --- */
        var habitsDone = 0;
        var todayHabit = hIdx[today] || {};
        for (var x = 0; x < habits.length; x++) {
            if ((todayHabit[habits[x].id] || 0) > 0) habitsDone++;
        }

        /* --- сон за последние сутки --- */
        var sleepLast = sleep[today];
        if (sleepLast === undefined) sleepLast = sleep[isoFromTs(todayTs - 86400000)];
        sleepLast = num(sleepLast, 0, 24);

        /* --- настроение --- */
        var moodToday = moodOn(moods, today);
        var moodWindow = [], moodSum = 0;
        for (var j = 0; j < 7; j++) {
            var mk = isoFromTs(todayTs - j * 86400000);
            var ms = moodOn(moods, mk);
            if (ms !== null) { moodWindow.push(ms); moodSum += ms; }
        }
        var moodAvg = moodWindow.length >= 3 ? Math.round(moodSum / moodWindow.length) : null;
        var moodFalling = false, last3 = [];
        for (var q = 2; q >= 0; q--) {
            var s3 = moodOn(moods, isoFromTs(todayTs - q * 86400000));
            if (s3 === null) { last3 = []; break; }
            last3.push(s3);
        }
        if (last3.length === 3) moodFalling = last3[0] > last3[1] && last3[1] > last3[2];

        /* --- цели --- */
        var goalsOpen = [], goalsDone = 0, overdue = 0, monthGoals = 0, monthDone = 0;
        for (var gi = 0; gi < goals.length; gi++) {
            var g = goals[gi];
            if (g.horizon === "month") {
                monthGoals++;
                if (g.done) monthDone++;
            }
            if (g.done) { goalsDone++; continue; }
            goalsOpen.push(g);
            if (g.due && g.due.length >= 7 && g.due < today) overdue++;
        }

        /* --- курсы --- */
        var courses = coursesInProgress(st);
        var next = nextCourse(st);

        /* --- пульс: фокус дня недели (главный показатель каждого столбика) --- */
        var pulseMax = 1, pulseOk = 0;
        for (var pi = 0; pi < week.length; pi++) {
            if (week[pi].marks > pulseMax) pulseMax = week[pi].marks;
            if (week[pi].marks > 0) pulseOk++;
        }
        var before = 0;
        for (var pj = 0; pj <= todayIndex; pj++) before += week[pj].marks;

        return {
            st: st,
            today: today,
            dow: dow,
            week: week,
            weekIndex: todayIndex,
            todayMarks: todayMarks,
            streak: shownStreak,
            dayStreak: dayStreak,
            freeze: freeze,
            habits: habits,
            habitsDone: habitsDone,
            habitsMarked: todayMarks,
            moods: moods,
            moodToday: moodToday,
            moodAvg: moodAvg,
            moodFalling: moodFalling,
            moodLast3: last3,
            diaryToday: !!diary[today],
            diaryDays: Object.keys(diary).length,
            sleepLast: sleepLast,
            bp: bpRecent(st, todayTs),
            goals: goals,
            goalsOpen: goalsOpen,
            goalsDone: goalsDone,
            goalsOverdue: overdue,
            monthGoals: monthGoals,
            monthDone: monthDone,
            courses: courses,
            nextCourse: next,
            todayTs: todayTs,
            pulse: {
                step: Math.ceil(pulseMax / 4) || 1,
                max: pulseMax,
                okDays: pulseOk,
                sum: before
            }
        };
    }

    /* =================================================================
       3. ТРИ КОЛЬЦА БАЛАНСА
       =================================================================
       Каждое кольцо — среднее по трём показателям. Показатель без данных
       не учитывается; если не учтён НИ ОДИН — процент 0 и подпись
       «пока нет данных» (честно, без выдумки). */

    function ringBody(s) {
        var parts = [];
        if (s.sleepLast !== null && s.sleepLast > 0) parts.push({ v: clamp01(s.sleepLast / 8), note: "сон " + (Math.round(s.sleepLast * 10) / 10) + " ч" });
        if (s.bp.count > 0) {
            var p = s.bp.pulseAvg;
            if (p !== null) parts.push({ v: p >= 50 && p <= 90 ? 1 : (p >= 40 && p <= 110 ? 0.6 : 0.25), note: "пульс " + p });
        }
        if (s.week.length) parts.push({ v: clamp01(s.pulse.okDays / 7), note: "активных дней " + s.pulse.okDays });
        if (!parts.length) return { title: "ТЕЛО", pct: 0, note: "нет замеров", parts: [] };
        var sum = 0;
        for (var j = 0; j < parts.length; j++) sum += parts[j].v;
        return {
            title: "ТЕЛО",
            pct: Math.round(clamp01(sum / parts.length) * 100),
            note: parts.length === 3 ? "" : "учтено " + parts.length + " из 3",
            parts: parts
        };
    }

    function ringMind(s) {
        var parts = [];
        for (var i = 0; i < s.courses.length && i < 3; i++) {
            var c = s.courses[i];
            parts.push({ v: clamp01(c.done / Math.max(1, c.total)), note: "сейчас: " + cut(c.title, 16) });
        }
        if (!parts.length) {
            var next = s.nextCourse;
            if (next) return { title: "РАЗУМ", pct: 0, note: cut(next.title, 18) + ": не начат", parts: [] };
            return { title: "РАЗУМ", pct: 0, note: "выбери курс", parts: [] };
        }
        var sum = 0;
        for (var j = 0; j < parts.length; j++) sum += parts[j].v;
        return { title: "РАЗУМ", pct: Math.round(clamp01(sum / parts.length) * 100), note: "", parts: parts };
    }

    function ringSpirit(s) {
        var parts = [];
        if (s.moodAvg !== null) parts.push({ v: clamp01(s.moodAvg / 10), note: "настроение за неделю " + s.moodAvg + "/10" });
        else if (s.moods.length) {
            /* Данных мало для среднего, но отметка есть — честно показываем её,
               чтобы кольцо «ДУХ» не выглядело пустым при живом дневнике. */
            var lastMood = s.moods[s.moods.length - 1];
            parts.push({ v: clamp01(lastMood.score / 10), note: "последнее настроение " + lastMood.score + "/10" });
        }
        if (s.diaryDays > 0) parts.push({ v: clamp01(s.diaryDays / 7), note: "дневник: записей " + s.diaryDays });
        if (s.habitsMarked > 0) parts.push({ v: clamp01(s.habitsMarked / 5), note: "привычек отмечено " + s.habitsMarked });
        if (!parts.length) return { title: "ДУХ", pct: 0, note: "нет отметок", parts: [] };
        var sum = 0;
        for (var j = 0; j < parts.length; j++) sum += parts[j].v;
        return { title: "ДУХ", pct: Math.round(clamp01(sum / parts.length) * 100), note: "", parts: parts };
    }

    /* Кольцо: дуга «дорисовывается» от нуля к проценту (CSS-анимация по
       stroke-dashoffset), при prefers-reduced-motion остаётся статичным. */
    function ringHtml(ring, r, x, y) {
        var have = arr(ring.parts).length;
        var cls = "hm-ring" + (have === 0 ? " empty" : "");
        var circ = ringCirc(r);
        return ""
            + '<div class="hm-ring-wrap">'
            + '<svg class="' + cls + '" viewBox="0 0 72 72" width="72" height="72" role="img" aria-hidden="true">'
            + '<circle class="hm-ring-bg" cx="' + x + '" cy="' + y + '" r="' + r + '"></circle>'
            + '<circle class="hm-ring-val" cx="' + x + '" cy="' + y + '" r="' + r + '" '
            + 'stroke-dasharray="' + ringDash(ring.pct, r) + '" '
            + 'style="--hm-circ:' + circ + ';animation-delay:.05s"></circle>'
            + '<text class="hm-ring-txt" x="' + x + '" y="' + y + '" text-anchor="middle" dominant-baseline="central">'
            + ring.pct + '%</text>'
            + '</svg>'
            + '<div class="hm-ring-cap">' + esc(ring.title) + '</div>'
            + '<div class="hm-ring-note">' + esc(ring.note || (plural((ring.parts || []).length, "сигнал", "сигнала", "сигналов") + ", круг дополнен"))
                + '</div>'
            + '</div>';
    }

    /* Подписи сигналов под кольцами: чтобы процент было из чего проверить. */
    function ringPartsHtml(s) {
        var rings = [ringBody(s), ringMind(s), ringSpirit(s)];
        var out = '<div class="hm-ring-parts">';
        for (var i = 0; i < rings.length; i++) {
            var parts = arr(rings[i].parts);
            out += '<div class="hm-ring-pitem">'
                + '<span class="hm-ring-pname">' + esc(rings[i].title) + '</span>';
            if (!parts.length) {
                out += '<span class="hm-dim">нет сигналов</span>';
            } else {
                var names = [];
                for (var j = 0; j < parts.length; j++) names.push(str(parts[j].note));
                out += esc(names.join(" · "));
            }
            out += '</div>';
        }
        return out + '</div>';
    }

    /* =================================================================
       4. СИЛА ДНЯ — 66 фраз, детерминированно по дате
       ================================================================= */

    var LINES = [
        ["дисциплина", "Дисциплина — это уважение к тому, кто ты есть и кем станешь."],
        ["дисциплина", "Мотивация просыпается утром, дисциплина — в 18:00."],
        ["дисциплина", "Начни с двух минут. Дальше тело подхватит и не заметит, как ты втянулся."],
        ["дисциплина", "Маленький шаг каждый день бьёт большой рывок раз в месяц."],
        ["дисциплина", "Не жди настроения. Сделай действие — настроение подтянется следом."],
        ["дисциплина", "Один день под контролем стоит десяти обещаний."],
        ["дисциплина", "Скука в повторении — это и есть рост в чистом виде."],
        ["дисциплина", "Не ломай цепочку. Второй пропуск дороже первого."],
        ["дисциплина", "Система вместо силы воли: убери лишний выбор — останется действие."],
        ["дисциплина", "Ты не обязан быть быстрым. Ты обязан быть последовательным."],
        ["дисциплина", "Трудное делается по частям. Части делаются сейчас."],
        ["отдых", "Отдых — не награда за работу, а её условие."],
        ["отдых", "Сон — самый дешёвый рычаг для тела и головы. Ложись раньше хотя бы сегодня."],
        ["отдых", "Умеешь остановиться вовремя — значит, умеешь и продолжать долго."],
        ["отдых", "День без нагрузки — тоже день программы, а не провал."],
        ["отдых", "Выспись. Решения, принятые уставшим, дороже всего обходятся."],
        ["отдых", "Дай голове пустоту: 10 минут без экрана возвращают больше, чем час ленты."],
        ["отдых", "Прогулка без цели — самая недооценённая тренировка."],
        ["отдых", "Тормозишь по расписанию — дольше держишь скорость."],
        ["страх", "Страх показывает направление, а не запрет."],
        ["страх", "Делай, пока страшно маленьким шагом. Смелость тоже тренируется."],
        ["страх", "Страх перед стартом почти всегда больше самого старта."],
        ["страх", "Сомнение не лечится думанием — оно лечится первым действием."],
        ["страх", "Провал — это данные. Данные не оскорбляют."],
        ["страх", "Ты уже переживал вещи, которые тогда казались невозможными."],
        ["страх", "Пусть будет не идеально, зато начато."],
        ["страх", "Вопрос не «получится ли», а «что уже можно попробовать сегодня»."],
        ["страх", "Неуверенность уменьшается пропорционально сделанному."],
        ["страх", "Боязнь показаться глупым стоит дороже самой глупости."],
        ["страх", "Напиши худший сценарий на бумаге — он обычно короче, чем страшно."],
        ["деньги", "Деньги любят отчёт. Каждая записанная трата — шаг к спокойствию."],
        ["деньги", "То, что не записано, утекает дважды: из кармана и из внимания."],
        ["деньги", "Богатство начинается не с дохода, а с порядка в расходах."],
        ["деньги", "Сначала заплати себе — даже с маленькой суммы."],
        ["деньги", "Копейка под контролем — зачаток рубля под контролем."],
        ["деньги", "Трать на то, что возвращается в виде сил, знаний или времени."],
        ["деньги", "Финансовый спокойный сон начинается с одной таблицы и честности."],
        ["деньги", "Инвестиция без действия — фантазия. Начни с малого, но начни."],
        ["люди", "Окружение — это арендная плата за твои привычки."],
        ["люди", "Скажи близкому, что ты делаешь и зачем. Один свидетель держит крепче."],
        ["люди", "Слушать — это тоже действие, и часто самое сильное."],
        ["люди", "Не поучай, спрашивай. Вопрос открывает, совет закрывает."],
        ["люди", "Люди не читают мысли. Звук голоса — обычная суперсила."],
        ["люди", "Хороший разговор — это инвестиция с самой высокой доходностью."],
        ["люди", "Позвони тому, кому давно не звонил. Три минуты стоят дорого."],
        ["люди", "Просить о помощи — признак системы, а не слабости."],
        ["люди", "Границы — это не про отказ, а про уважение к себе и к другому."],
        ["тело", "Тело — это инструмент, а не приложение. Ему тоже нужна зарядка."],
        ["тело", "Вода. Ещё раз вода. Голова не любит пересыхать."],
        ["тело", "Сон до полуночи стоит двух часов после неё."],
        ["тело", "Спина, плечи, шея: пять минут разминки — и день другой."],
        ["тело", "Движение — лучшее лекарство от тупика в голове."],
        ["тело", "Усталость — это не повод бросить, это повод по-другому распределить силы."],
        ["тело", "Тренировка сегодня — это капля энергии завтра."],
        ["тело", "Дыши медленнее: вдох на четыре, выдох на четыре. Мир подождёт."],
        ["тело", "Ешь медленно. Сытость приходит позже, чем тарелка."],
        ["тело", "Солнце и свежий воздух меняют настроение физически, а не понарошку."],
        ["тело", "Замер — это разговор с телом, где оно наконец слышит."],
        ["осознанность", "Ты — не свои мысли. Ты — тот, кто их замечает."],
        ["осознанность", "Что важно сегодня? Один ответ лучше десяти планов."],
        ["осознанность", "Пиши то, что думаешь. Дневник чистит голову, как окно."],
        ["осознанность", "Делай одно дело. Многозадачность — это способ делать всё плохо сразу."],
        ["осознанность", "Обрати внимание на то, что уже работает. Это топливо."],
        ["осознанность", "Скажи себе спасибо за вчерашний шаг. Без этого двигаться труднее."],
        ["осознанность", "Уменьши масштаб: не «всю жизнь», а «следующие 20 минут»."],
        ["осознанность", "Плохой день — это день, а не диагноз."],
        ["осознанность", "Каждый вечер — ревизия не успехов, а внимания."],
        ["осознанность", "Проверь, что ты сейчас читаешь — это тоже выбор."]
    ];

    /* Детерминированный индекс: не прыгает от рендера к рендеру, меняется
       раз в сутки (считаем от 1 января 1970 по локальной дате). */
    function lineOfDay(todayTs) {
        if (!LINES.length) return null;
        var ts = typeof todayTs === "number" && isFinite(todayTs)
            ? todayTs
            : (parseIso(todayIsoSafe()) || 0);
        var n = Math.floor(ts / 86400000);
        if (!isFinite(n)) n = 0;
        var i = ((n % LINES.length) + LINES.length) % LINES.length;
        var line = LINES[i];
        return { theme: line[0], text: line[1], index: i };
    }

    /* =================================================================
       5. РАЗМЕТКА ПАНЕЛИ
       ================================================================= */

    /* =================================================================
       5. ЖИЗНЕННАЯ СИЛА: сферы и индекс организма
       =================================================================
       Сводка «на что уходят силы» на главной: пять сфер (XP из state.stats)
       с прогрессом до следующего уровня. Раньше здесь же рисовался блок
       «ИНДЕКС ОРГАНИЗМА» (ИМТ, давление, пульс, ЖЁЛ, сила, сон,
       регулярность) с подписью «ТРЕБУЕТ ВНИМАНИЯ» — он убран как дубль
       панели здоровья. bodyAnalytics() оставлен чистой функцией: только
       читает состояние, в DOM не пишет. */

    /* Пять сфер в порядке показа. Код — как в остальном приложении. */
    var PILLAR_ROWS = [
        ["mind", "РАЗУМ", "M"],
        ["body", "ТЕЛО", "B"],
        ["inner_state", "ДУХ", "I"],
        ["career", "КАРЬЕРА", "C"],
        ["connections", "СВЯЗИ", "S"]
    ];

    function pillarXp(st, id) {
        var stats = obj(st ? st.stats : null) || {};
        var one = obj(stats[id]);
        var xp = one ? num(one.xp, 0, 100000000) : null;
        if (xp !== null) return Math.round(xp);
        /* Старый формат хранения (pillarXp) — только если в stats пусто. */
        var flat = obj(st ? st.pillarXp : null) || {};
        var alt = num(flat[id], 0, 100000000);
        return alt === null ? 0 : Math.round(alt);
    }

    /* Уровень как в остальном приложении: 100 XP на уровень, с 1-го. */
    function levelOf(xp) {
        return Math.floor(Math.max(0, num(xp, 0, 100000000) || 0) / 100) + 1;
    }

    function spheres(st) {
        var rows = [], sum = 0;
        for (var i = 0; i < PILLAR_ROWS.length; i++) {
            var id = PILLAR_ROWS[i][0];
            var xp = pillarXp(st, id);
            sum += xp;
            rows.push({ id: id, name: PILLAR_ROWS[i][1], code: PILLAR_ROWS[i][2], xp: xp, level: levelOf(xp) });
        }
        var max = 1;
        for (var j = 0; j < rows.length; j++) max = Math.max(max, rows[j].xp);
        for (var k = 0; k < rows.length; k++) rows[k].pct = Math.round((rows[k].xp / max) * 100);
        return { rows: rows, total: sum, top: rows.slice().sort(function (a, b) { return b.xp - a.xp; })[0] };
    }

    function lifeForceHtml(s) {
        var sp = spheres(s.st);
        var rows = sp.rows;
        if (!sp.total) {
            /* Нет ни одного XP: честно объясняем, как появятся данные. */
            return '<div class="hm-empty">Сила берётся из действий: отметь привычку, пройди урок курса, '
                + 'запиши тренировку, и сферы начнут копить XP.</div>';
        }
        var body = '<div class="hm-spheres">';
        for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            var top = r.id === sp.top.id && sp.top.xp > 0;
            body += '<div class="hm-sph' + (top ? " top" : "") + '">'
                + '<span class="hm-sph-h"><span class="hm-sph-c">' + esc(r.code) + '</span>'
                + '<span class="hm-sph-n">' + esc(r.name) + '</span></span>'
                + '<span class="hm-sph-v">' + r.xp + ' <i>XP</i></span>'
                + '<span class="hm-sph-tr"><i style="width:' + r.pct + '%"></i></span>'
                + '<span class="hm-sph-l">УР.' + r.level + '</span>'
                + '</div>';
        }
        body += '</div>';
        /* Панель «Требует внимания» (индекс организма с ИМТ/давлением/пульсом
           и т.п.) отсюда УДАЛЕНА: это дубль панели здоровья в шапке. Сферы,
           XP и итог остаются. Расчёт bodyAnalytics() сохранён как публичный
           API модуля — на случай, если его захочет использовать другой экран. */
        var head = '<div class="hm-force-top">'
            + '<span class="hm-force-total">' + sp.total + ' <i>XP ВСЕГО</i></span>'
            + '<span class="hm-dim">' + plural(rows.length, "сфера", "сферы", "сфер") + '</span>'
            + '</div>';
        return head + body;
    }

    /* =================================================================
       4b. УРОВЕНЬ НА ГЕРОЙ-КАРТОЧКЕ
       =================================================================
       Уровень и опыт считаются ТОЙ ЖЕ формулой, что и в шапке профиля
       (life-os-frontend/index.html: getTotalXp() → coreLvl =
       Math.floor(total / 250) + 1). Новая формула не выдумана: одно и то
       же число XP даёт одно и то же значение здесь и в шапке.
       Блок монтируется в уже существующую hero-карточку (её строит
       UiHomeModule), поэтому перерисовка главной его не стирает. */
    var LEVEL_XP = 250;
    var LEVEL_CSS_ID = "home-level-css";
    var heroLvl = { xp: null, lvl: null, raf: 0, tm: 0, up: 0 };
    var lvlTimer = 0;
    var lvlObserver = null;

    function heroLevel(st) {
        var total = 0;
        try {
            var sp = spheres(st);
            total = (sp && isFinite(sp.total)) ? Math.max(0, Math.floor(sp.total)) : 0;
        } catch (e) { total = 0; }
        var lvl = Math.floor(total / LEVEL_XP) + 1;
        var into = total % LEVEL_XP;
        return {
            lvl: lvl,
            xp: into,
            need: LEVEL_XP,
            next: LEVEL_XP - into,
            pct: Math.round((into / LEVEL_XP) * 1000) / 10
        };
    }

    /* Ссылка на css/home_level.css. UiHomeModule подключает свой <style>
       позже нас, поэтому при каждом монтировании держим ссылку последней:
       так наши hover/stagger-правила не проигрывают ей по каскаду. */
    function injectLevelCss() {
        try {
            if (!document.head) return false;
            var l = document.getElementById(LEVEL_CSS_ID);
            if (!l) {
                l = document.createElement("link");
                l.id = LEVEL_CSS_ID;
                l.rel = "stylesheet";
                l.href = "css/home_level.css";
                document.head.appendChild(l);
            } else if (document.head.lastElementChild !== l) {
                document.head.appendChild(l);
            }
            return true;
        } catch (e) { return false; }
    }

    function levelChipHtml() {
        return '<span class="u2-lvl-badge">'
            + '<span class="u2-lvl-k">УРОВЕНЬ</span>'
            + '<span class="u2-lvl-n">1</span>'
            + '</span>'
            + '<span class="u2-lvl-body">'
            + '<span class="u2-lvl-row">'
            + '<span class="u2-lvl-xp"><b class="u2-lvl-xpn">0</b>'
            + '<span class="u2-lvl-xpt"> / ' + LEVEL_XP + ' XP</span></span>'
            + '<span class="u2-lvl-next">до ур. 2</span>'
            + '</span>'
            + '<span class="u2-lvl-track" role="progressbar" aria-label="Опыт до следующего уровня"'
            + ' aria-valuemin="0" aria-valuemax="' + LEVEL_XP + '" aria-valuenow="0">'
            + '<i class="u2-lvl-fill"></i>'
            + '</span>'
            + '</span>'
            + '<span class="u2-lvl-spark" aria-hidden="true"></span>';
    }

    function pulseLevel(chip) {
        if (!chip || reduceMotion()) return;
        try {
            chip.classList.remove("is-up");
            /* reflow — чтобы класс можно было навесить повторно */
            void chip.offsetWidth;
            chip.classList.add("is-up");
            if (heroLvl.up) clearTimeout(heroLvl.up);
            heroLvl.up = setTimeout(function () {
                heroLvl.up = 0;
                try { chip.classList.remove("is-up"); } catch (e) {}
            }, 1500);
        } catch (e) { /* анимация не должна ломать экран */ }
    }

    /* Монтирует/обновляет блок уровня в hero. Возвращает true, если hero
       на месте. Никогда не бросает: главная важнее эффекта. */
    function mountLevel(s) {
        injectLevelCss();
        var host = document.getElementById("view-home");
        var hero = document.getElementById("u2-hero");
        if (!hero || (host && !host.contains(hero))) return false;
        try {
            var snap = s;
            if (!snap) {
                try { snap = snapshot(); } catch (eS) { snap = null; }
            }
            var info = heroLevel(snap && snap.st);
            var streak = (snap && typeof snap.streak === "number") ? snap.streak : 0;
            var chip = hero.querySelector(".u2-level");
            if (!chip) {
                chip = document.createElement("div");
                chip.className = "u2-level";
                chip.setAttribute("role", "group");
                chip.setAttribute("aria-label", "Уровень и опыт");
                chip.innerHTML = levelChipHtml();
                var focus = hero.querySelector(".u2-focus");
                if (focus && focus.parentNode === hero) hero.insertBefore(chip, focus);
                else hero.appendChild(chip);
            }
            var numEl = chip.querySelector(".u2-lvl-n");
            var xpEl = chip.querySelector(".u2-lvl-xpn");
            var nextEl = chip.querySelector(".u2-lvl-next");
            var track = chip.querySelector(".u2-lvl-track");
            var fill = chip.querySelector(".u2-lvl-fill");
            var prev = heroLvl;
            var changed = prev.xp !== null && prev.xp !== info.xp;
            var leveled = prev.lvl !== null && info.lvl > prev.lvl;
            if (numEl) numEl.textContent = String(info.lvl);
            if (nextEl) nextEl.textContent = "до ур. " + (info.lvl + 1);
            if (track) {
                track.setAttribute("aria-valuenow", String(info.xp));
                track.setAttribute("aria-valuetext", info.xp + " из " + LEVEL_XP + " XP");
            }
            if (fill) fill.style.width = info.pct + "%";
            var setXp = function (v) {
                if (xpEl) xpEl.textContent = String(v);
            };
            /* Счётчик XP: rAF для плавности, таймер — страховка. В фоновой
               вкладке rAF может не тикать, а число обязано дойти до цели. */
            var countTo = function (from, to) {
                if (prev.raf && typeof cancelAnimationFrame === "function") {
                    cancelAnimationFrame(prev.raf);
                }
                if (prev.tm) { clearTimeout(prev.tm); prev.tm = 0; }
                prev.raf = 0;
                if (typeof requestAnimationFrame !== "function") { setXp(to); return; }
                var t0 = 0;
                var step = function (ts) {
                    if (!t0) t0 = ts;
                    var k = Math.min(1, (ts - t0) / 640);
                    var e = 1 - Math.pow(1 - k, 3);
                    setXp(Math.round(from + (to - from) * e));
                    if (k < 1) {
                        prev.raf = requestAnimationFrame(step);
                    } else {
                        prev.raf = 0;
                        if (prev.tm) { clearTimeout(prev.tm); prev.tm = 0; }
                        setXp(to);
                    }
                };
                prev.raf = requestAnimationFrame(step);
                prev.tm = setTimeout(function () { prev.tm = 0; setXp(to); }, 820);
            };
            if (!changed || reduceMotion() || leveled) {
                /* При новом уровне отсчёт начинается с нуля — так повышение
                   видно по «набегающей» цифре, а не только по вспышке. */
                setXp(leveled ? 0 : info.xp);
                if (leveled) {
                    if (reduceMotion()) setXp(info.xp);
                    else countTo(0, info.xp);
                }
            } else {
                countTo(prev.xp, info.xp);
            }
            if (leveled) pulseLevel(chip);
            prev.xp = info.xp;
            prev.lvl = info.lvl;
            /* Пульс точки серии: живая — когда серия есть. */
            var streakEl = hero.querySelector(".u2-streak");
            if (streakEl && !streakEl.querySelector(".u2-streak-dot")) {
                var dot = document.createElement("span");
                dot.className = "u2-streak-dot";
                dot.setAttribute("aria-hidden", "true");
                streakEl.appendChild(dot);
            }
            var sdot = hero.querySelector(".u2-streak-dot");
            if (sdot) {
                if (streak > 0) sdot.classList.add("is-live");
                else sdot.classList.remove("is-live");
            }
            return true;
        } catch (e) {
            try { if (window.console && console.warn) console.warn("[home] level:", e && e.message); } catch (e2) {}
            return false;
        }
    }

    function scheduleLevel() {
        if (lvlTimer) return;
        lvlTimer = setTimeout(function () {
            lvlTimer = 0;
            var snap = null;
            try { snap = snapshot(); } catch (eS) { snap = null; }
            try { mountLevel(snap); } catch (e1) { /* тихо */ }
            try { mountFreeze(snap); } catch (e2) { /* тихо */ }
        }, 90);
    }

    function observeHero() {
        var host = document.getElementById("view-home");
        if (!host || typeof MutationObserver !== "function") return false;
        try {
            if (lvlObserver) lvlObserver.disconnect();
            lvlObserver = new MutationObserver(function () { scheduleLevel(); });
            lvlObserver.observe(host, { childList: true, subtree: true });
            return true;
        } catch (e) { return false; }
    }

    /* =================================================================
       4c. КАРТОЧКА «ЗАМОРОЗКА СЕРИИ» В HERO
       =================================================================
       Живёт внутри #u2-hero (её строит UiHomeModule), после .u2-focus.
       Переживает перерисовки главной: home.js и ui_home не трогают чужие
       узлы hero, а обновляем мы только содержимое своей карточки. */
    function freezeSvg(kind) {
        if (kind === "check") {
            return '<svg class="sf-svg" viewBox="0 0 24 24" width="14" height="14" fill="none"'
                + ' stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
                + ' aria-hidden="true"><path d="M4.5 12.6l5 5 10-11"/></svg>';
        }
        return '<svg class="sf-svg" viewBox="0 0 24 24" width="14" height="14" fill="none"'
            + ' stroke="currentColor" stroke-width="1.7" stroke-linecap="round"'
            + ' aria-hidden="true"><path d="M12 2.6v18.8M4 7.3l16 9.4M20 7.3L4 16.7"/>'
            + '<path d="M12 5.3L9.9 3.5M12 5.3l2.1-1.8M12 18.7l-2.1 1.8M12 18.7l2.1 1.8'
            + 'M4.9 9.4l-.6-2.7M19.1 14.6l.6 2.7M19.1 9.4l.6-2.7M4.9 14.6l-.6 2.7"/></svg>';
    }

    /* Разметка карточки по режиму. Все пользовательские строки — через esc();
       здесь только свои числа и подписи, но привычка остаётся. */
    function freezeCardHtml(f) {
        var N = Math.max(1, int(f.streakToYesterday, 0, 100000) || 1);
        var daysGen = N + " " + plural(N, "дня", "дней", "дней");
        var leftTxt = f.daysLeft + " " + plural(f.daysLeft, "день", "дня", "дней");
        var pill = f.available ? "заморозка: есть" : ("заморозка: через " + leftTxt);
        if (f.mode === "prompt") {
            return '<div class="sf-head">'
                + '<span class="sf-ico" aria-hidden="true">' + freezeSvg("snow") + '</span>'
                + '<span class="sf-title">Серия под угрозой</span>'
                + '<span class="sf-pill is-on">' + esc(pill) + '</span>'
                + '</div>'
                + '<p class="sf-text">Вчера без отметок — серия из <b>' + esc(daysGen) + '</b> может сгореть. '
                + 'Заморозка закроет вчерашний день и вернёт её.</p>'
                + '<div class="sf-actions">'
                + '<button type="button" class="sf-btn sf-btn-main" data-sf-act="use">Заморозить</button>'
                + '<button type="button" class="sf-btn sf-btn-ghost" data-sf-act="dismiss">Не сейчас</button>'
                + '</div>'
                + '<p class="sf-foot">Одна заморозка раз в 7 дней. Привычки за вчера выполненными не станут — '
                + 'день просто не разорвёт серию.</p>';
        }
        if (f.mode === "saved") {
            return '<div class="sf-head">'
                + '<span class="sf-ico is-ok" aria-hidden="true">' + freezeSvg("check") + '</span>'
                + '<span class="sf-title">Серия сохранена</span>'
                + '<span class="sf-pill">' + esc(pill) + '</span>'
                + '</div>'
                + '<p class="sf-text">Вчерашний день покрыт заморозкой — серия из <b>' + esc(daysGen) + '</b> '
                + 'продолжается. Привычки за вчера не считаются выполненными.</p>';
        }
        if (f.mode === "risk") {
            return '<div class="sf-head">'
                + '<span class="sf-ico is-warn" aria-hidden="true">' + freezeSvg("snow") + '</span>'
                + '<span class="sf-title">Серия под угрозой</span>'
                + '<span class="sf-pill is-warn">' + esc(pill) + '</span>'
                + '</div>'
                + '<p class="sf-text">Вчера без отметок — серия из <b>' + esc(daysGen) + '</b> сгорит. '
                + 'Заморозка вернётся через ' + esc(leftTxt) + '.</p>';
        }
        return '<div class="sf-head">'
            + '<span class="sf-ico" aria-hidden="true">' + freezeSvg("snow") + '</span>'
            + '<span class="sf-title">Заморозка серии</span>'
            + '<span class="sf-pill' + (f.available ? ' is-on' : '') + '">'
            + esc(f.available ? "есть" : ("через " + leftTxt)) + '</span>'
            + '</div>';
    }

    /* Делегирование кликов карточки: «Заморозить» / «Не сейчас». */
    function onFreezeClick(ev) {
        try {
            var t = ev && ev.target;
            var guard = 0;
            while (t && guard < 6) {
                var act = t.getAttribute ? t.getAttribute("data-sf-act") : null;
                if (act === "use") {
                    if (ev.preventDefault) ev.preventDefault();
                    useFreeze();
                    return;
                }
                if (act === "dismiss") {
                    if (ev.preventDefault) ev.preventDefault();
                    dismissFreeze();
                    return;
                }
                t = t.parentNode;
                guard++;
            }
        } catch (e) { /* клик не должен ломать экран */ }
    }

    /* Монтирует/обновляет карточку заморозки в hero. Никогда не бросает:
       главная важнее эффекта. Возвращает true, если hero на месте. */
    function mountFreeze(s) {
        try {
            var host = document.getElementById("view-home");
            var hero = document.getElementById("u2-hero");
            if (!hero || (host && !host.contains(hero))) return false;
            var st = (s && s.st) ? s.st : rootState();
            var today = (s && s.today) ? s.today : todayIsoSafe();
            var info = (s && s.freeze && s.freeze.mode) ? s.freeze : freezeStatus(st, today);
            var html = freezeCardHtml(info);
            var card = document.getElementById(FREEZE_ID);
            if (card && !hero.contains(card)) {
                try { if (card.parentNode) card.parentNode.removeChild(card); } catch (eR) { /* тихо */ }
                card = null;
            }
            if (!card) {
                card = document.createElement("div");
                card.id = FREEZE_ID;
                card.className = "sf-card sf-card-" + info.mode;
                card.setAttribute("role", "region");
                card.setAttribute("aria-label", "Заморозка серии");
                card.setAttribute("data-mode", info.mode);
                card.addEventListener("click", onFreezeClick);
                var focus = hero.querySelector(".u2-focus");
                if (focus && focus.parentNode === hero) hero.insertBefore(card, focus.nextSibling);
                else hero.appendChild(card);
            }
            var cls = "sf-card sf-card-" + info.mode;
            if (card.className !== cls) card.className = cls;
            if (card.getAttribute("data-mode") !== info.mode) card.setAttribute("data-mode", info.mode);
            if (card.__sfHtml !== html) {
                card.__sfHtml = html;
                card.innerHTML = html;
            }
            return true;
        } catch (e) {
            try { if (window.console && console.warn) console.warn("[home] freeze:", e && e.message); } catch (e2) {}
            return false;
        }
    }

    function healthObj(st) {
        if (obj(st ? st.health : null)) return st.health;
        /* В старых сохранениях здоровье лежало в modules.health. */
        var mods = obj(st ? st.modules : null) || {};
        var m = obj(mods.health);
        if (m && obj(m.health)) return m.health;
        return m || {};
    }

    function hnum(v) {
        var n = typeof v === "string" ? Number(String(v).replace(",", ".").trim()) : Number(v);
        return (v === "" || v === null || v === undefined || !isFinite(n) || n <= 0) ? null : n;
    }

    /* ИМТ: вес / рост² ; рост в приложении может лежать в метрах или см. */
    function bmiOf(weight, height) {
        if (weight === null || height === null) return null;
        var h = height > 10 ? height / 100 : height;
        if (h < 0.5 || h > 2.6) return null;
        return weight / (h * h);
    }

    function bmiLabel(bmi) {
        if (bmi === null) return "нет";
        if (bmi < 16) return "ВЫРАЖЕННЫЙ ДЕФИЦИТ ВЕСА";
        if (bmi < 18.5) return "ДЕФИЦИТ ВЕСА";
        if (bmi < 25) return "НОРМА";
        if (bmi < 30) return "ИЗБЫТОЧНЫЙ ВЕС";
        if (bmi < 35) return "ОЖИРЕНИЕ I СТЕПЕНИ";
        if (bmi < 40) return "ОЖИРЕНИЕ II СТЕПЕНИ";
        return "ОЖИРЕНИЕ III СТЕПЕНИ";
    }

    function bpLabel(sys, dia) {
        if (!isFinite(sys) || !isFinite(dia)) return "нет";
        if (sys >= 180 || dia >= 110) return "КРИЗ";
        if (sys >= 140 || dia >= 90) return "ПОВЫШЕННОЕ";
        if (sys < 90 || dia < 60) return "ПОНИЖЕННОЕ";
        return "НОРМА";
    }

    function pulseLabel(p) {
        if (!isFinite(p)) return "нет";
        if (p < 50) return "ОЧЕНЬ НИЗКИЙ";
        if (p <= 70) return "НОРМА";
        if (p <= 80) return "ЧУТЬ ВЫШЕ НОРМЫ";
        if (p <= 90) return "ПОВЫШЕННЫЙ";
        return "ВЫСОКИЙ";
    }

    /* Должная ЖЁЛ по формуле Болдуина (Демографической): (27,63 − 0,112·возраст)·рост(см) для мужчин;
       для женщин — 21,78 − 0,101·возраст. Возвращает литры. Скорее ориентир, как и в профиле. */
    function lungExpected(height, age, sex) {
        if (height === null) return null;
        var h = height > 10 ? height / 100 : height;
        if (h < 0.5 || h > 2.6) return null;
        var years = age === null ? 30 : Math.max(10, Math.min(100, age));
        var k = String(sex || "").toLowerCase();
        var female = k === "f" || k === "ж" || k === "female" || k === "жен";
        var v = (female ? 2.178 - 0.101 * years : 2.763 - 0.112 * years) * (h * 100);
        return v > 0 ? v : null;
    }

    /* Индекс силы: рекорды в state.records/strength. Без единицы измерения —
       берём количество записей против десяти, как ориентир. */
    function strengthOf(st) {
        var recs = arr(st ? st.records : null);
        if (!recs.length) {
            var mods = obj(st ? st.modules : null) || {};
            var m = obj(mods.records);
            recs = m ? arr(m.records) : [];
        }
        var sum = 0;
        for (var i = 0; i < recs.length; i++) {
            var r = obj(recs[i]);
            var v = r ? num(r.value, 0, 100000) : null;
            if (v !== null) sum += v;
        }
        return { count: recs.length, sum: sum, max: Math.max(10, recs.length * 10) };
    }

    function sleepIndex(st, s) {
        var sn = s || snapshot();
        if (sn.sleepLast === null || sn.sleepLast <= 0) return null;
        return Math.round(clamp01(sn.sleepLast / 8) * 100);
    }

    /* Единственный расчёт индекса организма. Чистая: не пишет в DOM и в state. */
    function bodyAnalytics(stRaw) {
        try {
            var st = obj(stRaw) || obj(rootState()) || {};
            var s = snapshot();
            var h = healthObj(st);
            var weight = hnum(h.weight), height = hnum(h.height), age = hnum(h.age);
            var parts = [], total = 0, used = 0;

            var bmi = bmiOf(weight, height);
            if (bmi !== null) {
                var sb = bmi < 18.5 ? 45 : (bmi < 25 ? 95 : (bmi < 30 ? 60 : 35));
                parts.push({ name: "ИМТ", value: bmi.toFixed(1), score: sb, note: bmiLabel(bmi) });
                total += sb; used += 1;
            }

            var log = arr(st.bpLog).filter(function (e) { return obj(e) && num(e.sys, 1, 400) && num(e.dia, 1, 400); });
            if (log.length) {
                var sysSum = 0, diaSum = 0, pulseSum = 0, pulseN = 0;
                for (var i = 0; i < log.length; i++) {
                    sysSum += Number(log[i].sys);
                    diaSum += Number(log[i].dia);
                    var pl = num(log[i].pulse, 20, 250);
                    if (pl !== null) { pulseSum += pl; pulseN += 1; }
                }
                var avgSys = Math.round(sysSum / log.length);
                var avgDia = Math.round(diaSum / log.length);
                var sdd = avgSys < 120 && avgDia < 80 ? 95
                    : (avgSys < 130 && avgDia < 85 ? 80 : (avgSys < 140 && avgDia < 90 ? 60 : 35));
                parts.push({ name: "ДАВЛЕНИЕ", value: avgSys + "/" + avgDia, score: sdd, note: bpLabel(avgSys, avgDia) });
                total += sdd; used += 1;

                if (pulseN > 0) {
                    var avgPulse = Math.round(pulseSum / pulseN);
                    var spp = avgPulse >= 55 && avgPulse <= 70 ? 95
                        : (avgPulse <= 80 ? 75 : (avgPulse <= 90 ? 50 : 30));
                    parts.push({ name: "ПУЛЬС", value: avgPulse + " УД", score: spp, note: pulseLabel(avgPulse) });
                    total += spp; used += 1;
                }
            }

            var lung = hnum(h.lung);
            var expected = lungExpected(height, age, h.sex);
            if (lung !== null && expected !== null) {
                var lp = Math.round((lung / expected) * 100);
                var sp = Math.max(0, Math.min(100, lp));
                parts.push({ name: "ЖЁЛ", value: lp + "%", score: sp, note: "от нормы" });
                total += sp; used += 1;
            }

            var str = strengthOf(st);
            if (str.count > 0) {
                var ss = Math.round(clamp01(str.sum / str.max) * 100);
                parts.push({ name: "СИЛА", value: ss + "%", score: ss, note: "рекорды" });
                total += ss; used += 1;
            }

            var sli = sleepIndex(st, s);
            if (sli !== null) {
                parts.push({ name: "СОН", value: sli + "", score: sli, note: "индекс" });
                total += sli; used += 1;
            }

            /* Регулярность есть всегда: чтобы индекс не был пустым, если
               о теле данных нет совсем (раньше в профиле было так же). */
            var streak = num(st.streak, 0, 100000) || 0;
            var sr = Math.round(Math.min(100, streak * 8 + 20));
            parts.push({ name: "РЕГУЛЯРНОСТЬ", value: streak + " ДН", score: sr, note: "серия" });
            total += sr; used += 1;

            if (!used) return null;
            var index = Math.round(total / used);
            var label = index >= 75 ? "ХОРОШЕЕ СОСТОЯНИЕ" : (index >= 50 ? "СРЕДНЕЕ СОСТОЯНИЕ" : "ТРЕБУЕТ ВНИМАНИЯ");
            return { parts: parts, index: index, label: label };
        } catch (e) {
            /* Сломанное сохранение не должно ломать главную. */
            return null;
        }
    }

    function secHead(title, right) {
        return '<div class="hm-sec-h"><span class="hm-sec-t">' + esc(title) + '</span>'
            + (right ? '<span class="hm-sec-r">' + right + '</span>' : '')
            + '</div>';
    }

    /* Строка состояния: «Вторник, 04.12 · серия 12 дней · 3 действия».
       Это данные дня, а НЕ индикатор связи с сервером. */
    function statusLine(s) {
        var d = new Date(s.todayTs);
        var dayName = DAYS_FULL[d.getUTCDay()] || "Сегодня";
        var dm = pad2(d.getUTCDate()) + "." + pad2(d.getUTCMonth() + 1);
        var bits = [];

        bits.push('<b>' + esc(dayName) + ', ' + esc(dm) + '</b>');

        if (s.streak > 0) {
            bits.push('серия <b class="hm-ok">' +
                esc(s.streak + " " + plural(s.streak, "день", "дня", "дней")) + '</b>');
        } else {
            bits.push('серия <b class="hm-dim">не начата</b>');
        }

        if (s.goalsOverdue > 0) {
            bits.push('<b class="hm-bad">' + s.goalsOverdue + ' ' +
                plural(s.goalsOverdue, "просрочено", "просрочено", "просрочено") + '</b>');
        }

        var left = dayActions(s).length;
        if (left > 0) {
            bits.push('<b class="hm-amber">' + left + '</b> ' +
                plural(left, "действие", "действия", "действий") + ' на сегодня');
        } else {
            bits.push('действий на сегодня нет, <b class="hm-amber">отдохни</b>');
        }
        return bits.join(' · ');
    }

    /* Компактная строка рабочего графика под строкой состояния.
       Пусто, если график выключен или модуль не подключён. */
    function workStatus() {
        try {
            var S = window.SynapseSchedule;
            if (!S || typeof S.enabled !== "function" || !S.enabled()) return "";
            var txt = typeof S.summary === "function" ? String(S.summary() || "") : "";
            if (!txt) return "";
            return '<div class="hm-work">' + esc(txt) + '</div>';
        } catch (e) { return ""; }
    }

    /* Сколько действий показывать: в рабочий день меньше, чтобы не перегружать. */
    function dayActionsLimit() {
        try {
            var S = window.SynapseSchedule;
            if (S && typeof S.isWorkingDay === "function" && S.isWorkingDay(new Date())) return 2;
        } catch (e) { /* без графика — как раньше */ }
        return 3;
    }

    /* Три главных действия дня. Каждое: {title, hint, action, label}. */
    function dayActions(s) {
        var out = [];
        var maxActions = dayActionsLimit();
        var push = function (title, hint, action, label) {
            out.push({ title: title, hint: hint, action: action, label: label });
        };

        /* 1. Ближайшие блоки плана коуча (если это не начало дня). */
        var nb = coachNextBlocks(s.st, 1)[0];
        if (nb) {
            var th = nb.time ? nb.time + " · " : "";
            push(nb.title, th + (nb.goal || "из плана дня"), 'switchView("coach")', "ПЛАН");
        }

        /* 2. Целевое действие: просроченная цель, затем цель дня/месяца. */
        if (out.length < maxActions) {
            for (var i = 0; i < s.goalsOpen.length && out.length < maxActions; i++) {
                var g = s.goalsOpen[i];
                if (g.due && g.due.length >= 7 && g.due < s.today) {
                    push(g.title, "срок вышел. Поставь новый или сделай первый шаг", 'switchView("goals")', "ЦЕЛИ");
                    break;
                }
            }
        }
        if (out.length < maxActions) {
            var dayGoal = null, monthGoal = null;
            for (var j = 0; j < s.goalsOpen.length; j++) {
                if (!dayGoal && s.goalsOpen[j].horizon === "day") dayGoal = s.goalsOpen[j];
                if (!monthGoal && s.goalsOpen[j].horizon === "month") monthGoal = s.goalsOpen[j];
                if (dayGoal && monthGoal) break;
            }
            var pick = dayGoal || monthGoal;
            if (pick) push(pick.title, dayGoal ? "цель дня" : "цель месяца", 'switchView("goals")', "ЦЕЛИ");
        }

        /* 3. Курс: продолжить начатый или начать следующий. */
        if (out.length < maxActions) {
            var c = s.courses[0] || s.nextCourse;
            if (c) {
                push("Продолжить: " + c.title,
                    "день " + c.done + " из " + c.total,
                    'switchView("courses")', "КУРС");
            }
        }

        /* 4. Привычки, если ещё не отмечены. */
        if (out.length < maxActions && s.habits.length && s.habitsDone < s.habits.length) {
            push("Отметить привычки", "отмечено " + s.habitsDone + " из " + s.habits.length,
                'switchView("habits")', "ПРИВЫЧКИ");
        }

        /* 5. Настроение. */
        if (out.length < maxActions && s.moodToday === null) {
            push("Отметить настроение", "одна цифра в день, статистика оживёт",
                'switchView("health")', "НАСТРОЕНИЕ");
        }

        /* 6. Дневник. */
        if (out.length < maxActions && !s.diaryToday) {
            push("Записать день в дневник", "2–3 строки: что было, что помогло",
                'switchView("diary")', "ДНЕВНИК");
        }

        /* 7. Сон, если за последние сутки нет записи. */
        if (out.length < maxActions && s.sleepLast === null) {
            push("Записать сон", "сколько часов спал. Отсюда считаются показатели тела",
                'switchView("health")', "СОН");
        }

        /* 8. Ещё нет привычек — начать с одной. */
        if (out.length < maxActions && s.habits.length === 0) {
            push("Создать первую привычку", "одно повторяющееся действие каждый день",
                'switchView("habits")', "ПРИВЫЧКИ");
        }

        return out.slice(0, maxActions);
    }

    function actionsHtml(s) {
        var list = dayActions(s);
        if (!list.length) {
            return '<div class="hm-empty">На сегодня всё закрыто. Отдыхай с чистой совестью. Это тоже часть плана.</div>';
        }
        var out = '<div class="hm-acts">';
        for (var i = 0; i < list.length; i++) {
            var a = list[i];
            out += '<button type="button" class="hm-act" data-act="go" data-view="' + esc(actionView(a.action)) + '">'
                + '<span class="hm-act-n">' + pad2(i + 1) + '</span>'
                + '<span class="hm-act-body">'
                + '<span class="hm-act-t">' + esc(a.title) + '</span>'
                + '<span class="hm-act-h">' + esc(a.hint) + '</span>'
                + '</span>'
                + '<span class="hm-act-go">' + esc(a.label) + ' ›</span>'
                + '</button>';
        }
        return out + '</div>';
    }

    /* Из 'switchView("coach")' достаём имя вкладки. */
    function actionView(action) {
        var m = /data-view="([a-z_]+)"/.exec(str(action)) || /switchView\("([a-z_]+)"\)/.exec(str(action));
        return m ? m[1] : "";
    }

    /* -----------------------------------------------------------------
       ПУЛЬС / ФОКУС НЕДЕЛИ
       -----------------------------------------------------------------
       7 столбиков понедельник…воскресенье. Вокруг сегодняшнего столбика
       вращается SVG-кольцо (CSS-анимация), столбики появляются снизу вверх
       с задержкой по дням. Нет отметок за всю неделю — честная подпись
       «пока нет данных», пустых выдуманных столбиков не рисуем. */
    function pulseHtml(s) {
        var week = s.week;
        var max = s.pulse.max || 1;
        var i;
        var sum = s.pulse.sum;
        var todayMarks = s.todayMarks;

        /* Кольцо вокруг сегодняшнего столбика: доля дня с учётом значения дня. */
        var todayPct = max > 0 ? Math.round(clamp01(todayMarks / max) * 100) : 0;
        if (todayMarks > 0 && todayPct < 25) todayPct = 25;   // видимая искра вместо точки

        var out = '<div class="hm-pulse" role="img" aria-label="' +
            esc("фокус недели: сегодня " + todayMarks + " из " + max) + '">';
        for (i = 0; i < week.length; i++) {
            var d = week[i];
            var h = d.marks > 0 ? Math.max(12, Math.round((d.marks / max) * 100)) : 0;
            var cls = "hm-bar" + (d.isToday ? " today" : (d.marks > 0 ? " on" : " off"));

            out += '<div class="hm-bar-col' + (d.isToday ? ' is-today' : '') + '" title="'
                + esc(d.date + ": " + d.marks + " " + plural(d.marks, "отметка", "отметки", "отметок")) + '">';

            if (d.isToday) {
                /* Кольцо отдельными SVG: у столбика свой слой. */
                out += '<svg class="hm-today-ring" viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">'
                    + '<circle class="hm-tr-bg" cx="22" cy="22" r="18"></circle>'
                    + '<circle class="hm-tr-val" cx="22" cy="22" r="18" stroke-dasharray="'
                    + ringDash(todayPct, 18) + '"></circle>'
                    + '</svg>';
            }

            out += '<span class="hm-bar-v' + (d.isToday ? ' cur' : '') + '">'
                + esc(d.marks > 0 ? String(d.marks) : "·") + '</span>';
            out += '<span class="' + cls + '" style="height:' + h + '%;animation-delay:'
                + (i * 60) + 'ms;"></span>';
            out += '<span class="hm-bar-d' + (d.isToday ? ' cur' : '') + '">' + esc(DAYS_SHORT[i]) + '</span>';
            out += '</div>';
        }
        out += '</div>';

        var note;
        if (sum > 0) {
            note = "за неделю " + sum + " " + plural(sum, "отметка", "отметки", "отметок")
                + " · сегодня " + todayMarks;
        } else {
            note = "неделя пустая: отметь привычку, настроение или дневник, столбик оживёт";
        }
        out += '<div class="hm-pulse-note">' + esc(note) + '</div>';

        /* Явная подпись «фокус недели» рядом с пульсом. */
        out += '<div class="hm-pulse-focus">'
            + '<span class="hm-pf-k">ФОКУС НЕДЕЛИ</span>'
            + '<span class="hm-pf-v">' + esc(s.pulse.okDays + " из 7 " +
                plural(s.pulse.okDays, "дня", "дней", "дней") + " с делом") + '</span>'
            + '</div>';
        return out;
    }

    /* СЛЕДУЮЩИЙ ШАГ — ровно одна рекомендация по правилам. */
    function nextStep(s) {
        /* Правило 1: курс не закончен и начат — продолжить его. */
        if (s.courses.length) {
            var c = s.courses[0];
            return {
                why: "курс начат, но не закончен",
                title: "Продолжить курс: " + c.title,
                text: "Пройдено " + pctOf(c.done, c.total) + "% (" + c.done + " из " + c.total + ").",
                label: "К КУРСАМ", action: "courses"
            };
        }
        /* Правило 2: ещё нет ни одной цели месяца. */
        if (s.monthGoals === 0) {
            return {
                why: "нет цели на месяц",
                title: "Поставить цель на месяц",
                text: "Цель на месяц задаёт ритм году и держит фокус, когда дел много.",
                label: "К ЦЕЛЯМ", action: "goals"
            };
        }
        /* Правило 3: настроение падало три дня подряд. */
        if (s.moodFalling) {
            return {
                why: "настроение падает три дня подряд",
                title: "Загляни в здоровье",
                text: "Последние дни: " + s.moodLast3.join(" → ") + " из 10. В «Здоровье» настроение, "
                    + "сон и давление рядом.",
                label: "ЗДОРОВЬЕ", action: "health"
            };
        }
        /* Правило 4: серия привычек нулевая. */
        if (s.habits.length === 0 || s.dayStreak === 0) {
            return {
                why: s.habits.length === 0 ? "нет ни одной привычки" : "серия привычек: 0 дней",
                title: s.habits.length === 0 ? "Начать привычку" : "Возобновить привычку",
                text: "Одно действие в день держит всё остальное.",
                label: "К ПРИВЫЧКАМ", action: "habits"
            };
        }
        /* Правило 5: коуч просит обратить внимание на здоровье. */
        var warn = coachHealthWarning(s.st);
        if (warn) {
            return {
                why: "коуч отметил состояние организма",
                title: warn.kind === "bp" ? "Измерить давление повторно" : "Сверить состояние с коучем",
                text: warn.text,
                label: "ЗДОРОВЬЕ", action: "health"
            };
        }
        /* Правило 6: курс ещё не начат. */
        var nx = s.nextCourse;
        if (nx) {
            return {
                why: "курсы пока не начаты",
                title: "Начать курс: " + nx.title,
                text: "Остальное в порядке. Можно взяться за новое.",
                label: "К КУРСАМ", action: "courses"
            };
        }
        /* Правило 7: всё закрыто. */
        return {
            why: "все базовые направления закрыты",
            title: "Заглянуть в план коуча",
            text: "База закрыта. Коуч соберёт следующий шаг по твоим данным.",
            label: "КОУЧ", action: "coach"
        };
    }

    function nextStepHtml(s) {
        var n = nextStep(s);
        return '<div class="hm-next">'
            + '<div class="hm-next-why">ПОЧЕМУ: ' + esc(n.why) + '</div>'
            + '<div class="hm-next-t">' + esc(n.title) + '</div>'
            + '<div class="hm-next-x">' + esc(n.text) + '</div>'
            + '<button type="button" class="hm-next-btn" data-act="go" data-view="' + esc(n.action) + '">'
            + esc(n.label) + ' ›</button>'
            + '</div>';
    }

    function balanceHtml(s) {
        var nums = [ringBody(s), ringMind(s), ringSpirit(s)];
        var sum = 0, n = 0, empty = 0;
        for (var i = 0; i < nums.length; i++) {
            sum += nums[i].pct;
            n++;
            if (!nums[i].parts.length) empty++;
        }
        var body = '<div class="hm-rings">';
        for (var j = 0; j < nums.length; j++) body += ringHtml(nums[j], 30, 36, 36);
        body += '</div>';
        body += ringPartsHtml(s);
        if (empty === n) {
            body += '<div class="hm-empty">Кольца пустые: отметь настроение, запиши сон или открой курс, и они оживут.</div>';
        } else {
            var avg = Math.round(sum / n);
            body += '<div class="hm-rings-note">средний баланс по трём кольцам · <b class="hm-amber">' + avg + '%</b></div>';
        }
        return body;
    }

    /* СИЛА ДНЯ: иконка мягко пульсирует (CSS-анимация, 3 раза за вход). */
    function forceOfDayHtml(s) {
        var line = lineOfDay(s.todayTs);
        if (!line) return '<div class="hm-empty">фразы на сегодня нет</div>';
        return '<div class="hm-force">'
            + '<span class="hm-force-ico" aria-hidden="true">'
            + '<svg viewBox="0 0 24 24" width="20" height="20">'
            + '<circle class="hm-force-glow" cx="12" cy="12" r="9"></circle>'
            + '<path class="hm-force-bolt" d="M13 3 6 13h5l-1 8 8-11h-5z"></path>'
            + '</svg>'
            + '</span>'
            + '<span class="hm-force-body">'
            + '<span class="hm-force-t">' + esc(line.text) + '</span>'
            + '<span class="hm-force-th">// ' + esc(line.theme) + '</span>'
            + '</span>'
            + '</div>';
    }

    /* Порядок секций: сначала пульс-фокус (он красивый — ему верх), затем
       всё остальное. «БЫСТРЫЕ ДЕЙСТВИЯ» больше не выводятся. */
    function buildHtml(s) {
        return ""
            + '<div class="hm-head">'
            + '<span class="hm-brand">ГЛАВНАЯ // ЦЕНТР ДНЯ</span>'
            + '<span class="hm-brand-r">' + esc(s.today) + '</span>'
            + '</div>'

            + '<div class="hm-sec hm-sec-pulse">'
            + secHead("ПУЛЬС", '<span>фокус недели</span>')
            + pulseHtml(s)
            + '</div>'

            + '<div class="hm-status">' + statusLine(s) + '</div>'

            + '<div class="hm-sec" data-hm-weather="1">'
            + secHead("ПОГОДА")
            + '<div id="weather-mount"></div>'
            + '</div>'

            + '<div class="hm-sec">'
            + secHead("СЕГОДНЯ", '<span>закрыто ' + s.goalsDone + '</span>')
            + workStatus()
            + actionsHtml(s)
            + '</div>'

            + '<div class="hm-sec">'
            + secHead("ТРИ КОЛЬЦА БАЛАНСА")
            + balanceHtml(s)
            + '</div>'

            + '<div class="hm-sec hm-sec-life">'
            + secHead("ЖИЗНЕННАЯ СИЛА", '<span>' + plural(spheres(s.st).rows.length, "сфера", "сферы", "сфер") + '</span>')
            + lifeForceHtml(s)
            + '</div>'

            + '<div class="hm-sec">'
            + secHead("СИЛА ДНЯ")
            + forceOfDayHtml(s)
            + '</div>'

            + '<div class="hm-sec">'
            + secHead("СЛЕДУЮЩИЙ ШАГ")
            + nextStepHtml(s)
            + '</div>';
    }

    /* =================================================================
       6. CSS
       ================================================================= */

    function css() {
        var P = "#" + PANEL_ID;
        var S = "#" + SKELETON_ID;
        return "" +
            P + "{font-family:'JetBrains Mono',monospace;}" +
            P + " .hm-head{display:flex;justify-content:space-between;align-items:baseline;" +
            "gap:8px;font-size:9px;letter-spacing:.12em;color:var(--ash);text-transform:uppercase;margin-bottom:6px;}" +
            P + " .hm-brand{color:var(--amber);} " +
            P + " .hm-brand-r{color:var(--ash-dark);}" +
            P + " .hm-status{font-size:10px;line-height:1.5;color:var(--text);" +
            "letter-spacing:.02em;padding:8px 0;border-bottom:1px solid var(--line);margin-bottom:10px;}" +
            P + " .hm-status b{font-weight:700;color:var(--text);}" +
            P + " .hm-ok{color:#5ed685;}" +
            P + " .hm-bad{color:#e05c5c;}" +
            P + " .hm-amber{color:var(--amber);}" +
            P + " .hm-dim{color:var(--ash);}" +
            P + " .hm-sec{padding:9px 0;border-bottom:1px dashed var(--line);}" +
            P + " .hm-sec:last-child{border-bottom:none;padding-bottom:0;}" +
            P + " .hm-sec-h{display:flex;justify-content:space-between;align-items:baseline;" +
            "font-size:9px;font-weight:700;letter-spacing:.12em;color:var(--ash);text-transform:uppercase;" +
            "margin-bottom:7px;}" +
            P + " .hm-sec-r{color:var(--ash-dark);font-weight:400;letter-spacing:.06em;}" +
            P + " .hm-empty{font-size:9px;line-height:1.5;color:var(--ash);" +
            "border-left:2px solid var(--line-bright);padding-left:8px;}" +
            /* --- главные действия --- */
            P + " .hm-acts{display:flex;flex-direction:column;gap:5px;}" +
            P + " .hm-act{display:flex;align-items:center;gap:9px;width:100%;text-align:left;" +
            "background:var(--bg-panel-2);border:1px solid var(--line);border-left:2px solid var(--amber-dim);" +
            "padding:7px 9px;min-height:38px;cursor:pointer;color:var(--text);" +
            "font-family:'JetBrains Mono',monospace;transition:border-color .15s,background .15s;}" +
            P + " .hm-act:active{background:rgba(226,190,125,.1);border-left-color:var(--amber);}" +
            P + " .hm-act-n{flex:0 0 auto;font-size:9px;color:var(--amber-dim);letter-spacing:.06em;}" +
            P + " .hm-act-body{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px;}" +
            P + " .hm-act-t{font-size:11px;line-height:1.25;color:var(--text);overflow-wrap:anywhere;}" +
            P + " .hm-act-h{font-size:9px;line-height:1.25;color:var(--ash);overflow-wrap:anywhere;}" +
            P + " .hm-act-go{flex:0 0 auto;font-size:8px;letter-spacing:.08em;color:var(--amber);}" +
            /* --- кольца баланса --- */
            P + " .hm-rings{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;}" +
            P + " .hm-ring-wrap{display:flex;flex-direction:column;align-items:center;gap:2px;min-width:0;}" +
            P + " .hm-ring{width:72px;height:72px;max-width:100%;overflow:visible;}" +
            P + " .hm-ring-bg{fill:none;stroke:var(--line);stroke-width:5;}" +
            P + " .hm-ring-val{fill:none;stroke:var(--amber);stroke-width:5;stroke-linecap:round;" +
            "transform:rotate(-90deg);transform-origin:36px 36px;" +
            "animation:hm-ring-fill 1s cubic-bezier(.22,.85,.3,1) both;}" +
            P + " .hm-ring.empty .hm-ring-val{animation:none;stroke:var(--line-bright);stroke-dasharray:0 999;}" +
            P + " .hm-ring-txt{fill:var(--text);font-size:13px;font-weight:700;" +
            "font-family:'JetBrains Mono',monospace;}" +
            P + " .hm-ring.empty .hm-ring-txt{fill:var(--ash);}" +
            P + " .hm-ring-cap{font-size:9px;font-weight:700;letter-spacing:.12em;color:var(--ash);}" +
            P + " .hm-ring-note{font-size:8px;line-height:1.3;color:var(--ash-dark);text-align:center;" +
            "overflow-wrap:anywhere;}" +
            P + " .hm-rings-note{font-size:9px;color:var(--ash);margin-top:6px;text-align:center;}" +
            P + " .hm-ring-parts{margin-top:7px;display:flex;flex-direction:column;gap:3px;" +
            "border-top:1px solid var(--line);padding-top:6px;}" +
            P + " .hm-ring-pitem{font-size:8.5px;line-height:1.5;color:var(--ash);display:flex;gap:5px;}" +
            P + " .hm-ring-pname{flex:0 0 auto;color:var(--amber-dim);letter-spacing:.1em;}" +
            /* --- пульс / фокус недели --- */
            P + " .hm-sec-pulse{border-bottom:1px solid var(--line-bright);" +
            "background:linear-gradient(180deg,rgba(226,190,125,.06),transparent 70%);" +
            "margin:-2px -4px 4px;padding:9px 4px 11px;}" +
            P + " .hm-pulse{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;" +
            "align-items:end;height:76px;padding-top:14px;}" +
            P + " .hm-bar-col{position:relative;display:flex;flex-direction:column;align-items:center;" +
            "justify-content:flex-end;height:100%;gap:2px;min-width:0;}" +
            P + " .hm-bar-v{font-size:8px;color:var(--ash);line-height:1;}" +
            P + " .hm-bar-v.cur{color:var(--amber-bright);font-weight:700;}" +
            P + " .hm-bar{display:block;width:100%;max-width:18px;background:var(--line-bright);" +
            "min-height:2px;border-radius:1px 1px 0 0;transform-origin:bottom center;" +
            "animation:hm-bar-grow .55s cubic-bezier(.22,.85,.3,1) both;}" +
            P + " .hm-bar.on{background:var(--amber-dim);}" +
            P + " .hm-bar.off{background:var(--line);height:2px !important;}" +
            P + " .hm-bar.today{background:var(--amber);box-shadow:0 0 8px rgba(226,190,125,.5);}" +
            P + " .hm-bar-d{font-size:8px;color:var(--ash-dark);line-height:1;}" +
            P + " .hm-bar-d.cur{color:var(--amber);font-weight:700;}" +
            P + " .hm-today-ring{position:absolute;left:50%;bottom:-6px;margin-left:-22px;" +
            "width:44px;height:44px;pointer-events:none;}" +
            P + " .hm-tr-bg{fill:none;stroke:var(--line);stroke-width:2;stroke-dasharray:3 4;}" +
            P + " .hm-tr-val{fill:none;stroke:var(--amber-bright);stroke-width:2.5;stroke-linecap:round;" +
            "transform:rotate(-90deg);transform-origin:22px 22px;" +
            "animation:hm-tr-spin 9s linear infinite, hm-ring-fill 1.1s ease both;}" +
            P + " .hm-pulse-note{font-size:9px;color:var(--ash);margin-top:8px;line-height:1.4;}" +
            P + " .hm-pulse-focus{display:flex;justify-content:space-between;align-items:baseline;" +
            "gap:6px;margin-top:4px;font-size:8.5px;letter-spacing:.08em;}" +
            P + " .hm-pf-k{color:var(--amber-dim);text-transform:uppercase;}" +
            P + " .hm-pf-v{color:var(--text);}" +
            /* --- сила дня --- */
            P + " .hm-force{display:flex;gap:9px;align-items:flex-start;" +
            "border-left:2px solid var(--amber);padding:2px 0 2px 10px;}" +
            P + " .hm-force-ico{flex:0 0 auto;width:20px;height:20px;display:block;" +
            "animation:hm-force-pulse 2.6s ease-in-out infinite;}" +
            P + " .hm-force-glow{fill:rgba(226,190,125,.18);stroke:none;}" +
            P + " .hm-force-bolt{fill:var(--amber);stroke:none;}" +
            P + " .hm-force-body{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;}" +
            P + " .hm-force-t{font-size:12px;line-height:1.45;color:var(--text);overflow-wrap:anywhere;}" +
            P + " .hm-force-th{font-size:8px;letter-spacing:.12em;color:var(--ash);" +
            "text-transform:uppercase;margin-top:4px;}" +
            /* --- следующий шаг --- */
            P + " .hm-next{border:1px solid var(--line-bright);background:var(--bg-panel-2);" +
            "padding:8px 9px;}" +
            P + " .hm-next-why{font-size:8px;letter-spacing:.1em;color:var(--ash-dark);" +
            "text-transform:uppercase;margin-bottom:3px;}" +
            P + " .hm-next-t{font-size:12px;line-height:1.3;color:var(--amber-bright);" +
            "overflow-wrap:anywhere;margin-bottom:3px;}" +
            P + " .hm-next-x{font-size:9px;line-height:1.45;color:var(--ash);" +
            "overflow-wrap:anywhere;margin-bottom:7px;}" +
            P + " .hm-next-btn{width:100%;min-height:32px;background:transparent;" +
            "border:1px solid var(--amber);color:var(--amber);font-family:'JetBrains Mono',monospace;" +
            "font-size:9px;letter-spacing:.12em;cursor:pointer;transition:background .15s,color .15s;}" +
            P + " .hm-next-btn:active{background:var(--amber);color:#0b0b0d;}" +
            "@media (min-width:720px){" +
            P + " .hm-rings{max-width:420px;margin:0 auto;}" +
            P + " .hm-pulse{height:96px;}" +
            "}" +
            /* --- жизненная сила: сферы и индекс организма --- */
            P + " .hm-force-top{display:flex;justify-content:space-between;align-items:baseline;" +
            "gap:6px;margin-bottom:7px;}" +
            P + " .hm-force-total{font-size:15px;font-weight:700;color:var(--amber-bright);" +
            "letter-spacing:.06em;}" +
            P + " .hm-force-total i{font-style:normal;font-size:8px;color:var(--ash);" +
            "letter-spacing:.12em;}" +
            P + " .hm-spheres{display:flex;flex-direction:column;gap:5px;}" +
            P + " .hm-sph{display:grid;grid-template-columns:64px 62px 1fr 30px;align-items:center;" +
            "gap:6px;font-size:9px;}" +
            P + " .hm-sph-h{display:flex;align-items:baseline;gap:4px;min-width:0;}" +
            P + " .hm-sph-c{color:var(--amber-dim);letter-spacing:.1em;}" +
            P + " .hm-sph-n{color:var(--ash);letter-spacing:.08em;overflow:hidden;" +
            "text-overflow:ellipsis;white-space:nowrap;}" +
            P + " .hm-sph-v{color:var(--text);font-weight:700;text-align:right;white-space:nowrap;}" +
            P + " .hm-sph-v i{font-style:normal;font-weight:400;font-size:8px;color:var(--ash-dark);}" +
            P + " .hm-sph-tr{position:relative;height:5px;background:var(--line);overflow:hidden;}" +
            P + " .hm-sph-tr i{position:absolute;inset:0 auto 0 0;background:var(--amber-dim);" +
            "transform-origin:left center;animation:hm-bar-grow .5s cubic-bezier(.22,.85,.3,1) both;}" +
            P + " .hm-sph.top .hm-sph-tr i{background:var(--amber);}" +
            P + " .hm-sph.top .hm-sph-n{color:var(--amber-bright);}" +
            P + " .hm-sph-l{color:var(--ash-dark);text-align:right;letter-spacing:.06em;white-space:nowrap;}" +
            /* --- скелет загрузки --- */
            S + "{display:block;margin:0 0 10px;font-family:'JetBrains Mono',monospace;}" +
            S + "[hidden]{display:none !important;}" +
            S + " .hm-sk-panel{background:var(--bg-panel);border:1px solid var(--line);" +
            "padding:10px;display:flex;flex-direction:column;gap:9px;}" +
            S + " .hm-sk-row{display:flex;gap:6px;align-items:flex-end;}" +
            S + " .hm-sk-line{height:8px;border-radius:2px;background:var(--bg-panel-2);" +
            "position:relative;overflow:hidden;}" +
            S + " .hm-sk-line::after," + S + " .hm-sk-block::after{" +
            "content:'';position:absolute;inset:0;" +
            "background:linear-gradient(90deg,transparent,rgba(226,190,125,.13),transparent);" +
            "transform:translateX(-100%);animation:hm-shimmer 1.4s ease-in-out infinite;}" +
            S + " .hm-sk-line.s1{width:38%;}" +
            S + " .hm-sk-line.s2{width:64%;}" +
            S + " .hm-sk-line.s3{width:52%;}" +
            S + " .hm-sk-block{height:34px;border-radius:2px;background:var(--bg-panel-2);" +
            "position:relative;overflow:hidden;}" +
            S + " .hm-sk-bars{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;height:56px;" +
            "align-items:end;}" +
            S + " .hm-sk-bars i{display:block;background:var(--bg-panel-2);border-radius:2px 2px 0 0;" +
            "position:relative;overflow:hidden;}" +
            S + " .hm-sk-bars i::after{content:'';position:absolute;inset:0;" +
            "background:linear-gradient(90deg,transparent,rgba(226,190,125,.13),transparent);" +
            "transform:translateX(-100%);animation:hm-shimmer 1.4s ease-in-out infinite;}" +
            "@keyframes hm-shimmer{from{transform:translateX(-100%);}to{transform:translateX(100%);}}" +
            "@keyframes hm-bar-grow{from{transform:scaleY(0);}to{transform:scaleY(1);}}" +
            "@keyframes hm-ring-fill{from{stroke-dashoffset:var(--hm-circ,190);}to{stroke-dashoffset:0;}}" +
            "@keyframes hm-tr-spin{from{rotate:0deg;}to{rotate:360deg;}}" +
            "@keyframes hm-force-pulse{0%,100%{transform:scale(1);opacity:.85;}" +
            "50%{transform:scale(1.12);opacity:1;}}" +
            "@media (prefers-reduced-motion:reduce){" +
            P + " .hm-ring-val," + P + " .hm-bar," + P + " .hm-tr-val," + P + " .hm-force-ico," +
            P + " .hm-sph-tr i{" +
            "animation:none !important;transition:none !important;}" +
            S + " .hm-sk-line::after," + S + " .hm-sk-block::after," + S + " .hm-sk-bars i::after{" +
            "animation:none !important;}" +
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
       7. СКЕЛЕТ ЗАГРУЗКИ
       =================================================================
       Скелет рисуется первым, до данных. Скрывается сам после первого
       render() с данными (тогда исчезает без шума) либо по таймауту, если
       данных так и не появилось, — вечного экрана-заглушки быть не должно. */
    var SKELETON_TIMEOUT = 6000;
    var skeletonTimer = null;

    function hostEl() {
        try { return document.getElementById("view-home"); } catch (e) { return null; }
    }

    function assistantEl() {
        try { return document.getElementById(ASSISTANT_ID); } catch (e) { return null; }
    }

    function skeletonEl() {
        try { return document.getElementById(SKELETON_ID); } catch (e) { return null; }
    }

    function skeletonHtml() {
        var bars = "";
        var hs = [40, 62, 28, 80, 55, 34, 48];
        for (var i = 0; i < 7; i++) bars += '<i style="height:' + hs[i] + '%"></i>';
        return ''
            + '<div class="hm-sk-panel" role="status" aria-label="Загружаем сводку">'
            + '<div class="hm-sk-line s1"></div>'
            + '<div class="hm-sk-bars">' + bars + '</div>'
            + '<div class="hm-sk-line s2"></div>'
            + '<div class="hm-sk-block"></div>'
            + '<div class="hm-sk-block"></div>'
            + '<div class="hm-sk-line s3"></div>'
            + '</div>';
    }

    /* Показать (true) или скрыть (false) скелет. Возвращает фактическое
       состояние: true — скелет на экране. */
    function skeleton(show) {
        var want = show !== false;
        try {
            var el = skeletonEl();
            if (!want) {
                if (el) {
                    try { el.hidden = true; } catch (e1) { /* тихо */ }
                    try { if (el.style) el.style.display = "none"; } catch (e2) { /* тихо */ }
                    try { if (el.parentNode && el.parentNode.removeChild) el.parentNode.removeChild(el); } catch (e3) {}
                    el = null;
                }
                if (skeletonTimer !== null) {
                    try { clearTimeout(skeletonTimer); } catch (e4) { /* тихо */ }
                    skeletonTimer = null;
                }
                return false;
            }
            if (el) {
                try { el.hidden = false; } catch (e5) { /* тихо */ }
                return true;
            }
            var host = hostEl();
            if (!host || typeof document.createElement !== "function") return false;
            el = document.createElement("div");
            el.id = SKELETON_ID;
            el.className = "hm-skeleton";
            el.setAttribute("aria-hidden", "false");
            el.innerHTML = skeletonHtml();
            /* Скелет — самый первый блок экрана, поэтому ставим его первым. */
            if (typeof host.insertBefore === "function") {
                host.insertBefore(el, host.firstChild || null);
            } else if (typeof host.appendChild === "function") {
                host.appendChild(el);
            } else {
                return false;
            }
            if (skeletonTimer === null && typeof setTimeout === "function") {
                try {
                    skeletonTimer = setTimeout(function () { skeleton(false); }, SKELETON_TIMEOUT);
                } catch (e6) { skeletonTimer = null; }
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    /* =================================================================
       8. ПАНЕЛЬ: вставка, поиск, отрисовка
       ================================================================= */

    function panelEl() {
        try { return document.getElementById(PANEL_ID); } catch (e) { return null; }
    }

    /* Панель «всё остальное» ставится СРАЗУ ПОСЛЕ панели голосового
       помощника. Модуль помощник не создаёт и не перемещает: берём её
       текущее положение в #view-home и вставляем себя вслед за ней.
       Нет помощника (или он внутри другого контейнера) — вставляемся
       первым блоком: ниже скелета, если тот уже на экране. */
    function ensurePanel() {
        try {
            if (!document || typeof document.createElement !== "function") return false;
            var p = panelEl();
            if (p) return true;
            var host = hostEl();
            if (!host) return false;
            p = document.createElement("div");
            p.id = PANEL_ID;
            p.className = "t-panel hm-panel";

            var a = assistantEl();
            var inserted = false;
            if (a && a.parentNode === host && typeof host.insertBefore === "function") {
                /* ref = узел после помощника; null → appendChild, т.е. в конец */
                var ref = a.nextSibling || null;
                try {
                    host.insertBefore(p, ref);
                    inserted = true;
                } catch (e1) { inserted = false; }
            }
            if (!inserted) {
                var sk = skeletonEl();
                var first = (sk && sk.parentNode === host) ? (sk.nextSibling || null) : (host.firstChild || null);
                if (typeof host.insertBefore === "function") {
                    host.insertBefore(p, first);
                } else if (typeof host.appendChild === "function") {
                    host.appendChild(p);
                } else {
                    return false;
                }
            }
            bindDelegation(p);
            return true;
        } catch (e) { return false; }
    }

    /* Делегирование кликов: одна функция на панель, никаких onclick. */
    function go(view) {
        var v = str(view);
        if (!v || !/^[a-z_]{2,20}$/.test(v)) return false;
        var target = null;
        try { target = document.getElementById("view-" + v); } catch (e) { target = null; }
        if (!target) return false;                     // раздел не смонтирован
        try {
            if (typeof switchView === "function") { switchView(v); return true; }
        } catch (e2) { /* падаем на запасной путь */ }
        try {
            if (typeof playSoftClick === "function") playSoftClick(660);
        } catch (e3) { /* тихо */ }
        try {
            var all = document.querySelectorAll ? document.querySelectorAll(".view") : [];
            for (var i = 0; i < all.length; i++) if (all[i].classList) all[i].classList.remove("active");
            var tgt = document.getElementById("view-" + v);
            if (tgt && tgt.classList) tgt.classList.add("active");
        } catch (e4) { /* тихо */ }
        return true;
    }

    function bindDelegation(p) {
        try {
            if (!p || typeof p.addEventListener !== "function") return;
            if (p.__hmBound) return;
            p.__hmBound = true;
            p.addEventListener("click", function (ev) {
                try {
                    var t = ev && ev.target;
                    var guard = 0;
                    while (t && guard < 6) {
                        var act = t.getAttribute ? t.getAttribute("data-act") : null;
                        if (act === "go") {
                            var view = t.getAttribute("data-view") || "";
                            go(view);
                            return;
                        }
                        t = t.parentNode;
                        guard++;
                    }
                } catch (e) { /* клик не должен ломать экран */ }
            });
        } catch (e) { /* тихо */ }
    }

    /* Единственная точка отрисовки. Не бросает исключение никогда. */
    function render() {
        var ok = false;
        try {
            var p = panelEl();
            if (!p) {
                if (!ensurePanel()) return false;
                p = panelEl();
                if (!p) return false;
            }
            var s = snapshot();
            var html;
            try {
                html = buildHtml(s);
            } catch (eBuild) {
                /* Внутренняя ошибка сборки — показываем честную заглушку,
                   а не пустой экран и не мусор в разметке. */
                try { if (window.console && console.warn) console.warn("[home] build:", eBuild && eBuild.message); } catch (eW) {}
                html = '<div class="hm-head"><span class="hm-brand">ГЛАВНАЯ // ЦЕНТР ДНЯ</span>'
                    + '<span class="hm-brand-r">' + esc(s ? s.today : "") + '</span></div>'
                    + '<div class="hm-empty">Сводка не собралась. Открой любой раздел внизу. Данные не потеряны.</div>';
            }
            /* Сравнение с прошлой разметкой: лишние перерисовки мигают
               анимацией колец и столбиков. */
            if (p.__hmHtml !== html) {
                p.__hmHtml = html;
                p.innerHTML = html;
            }
            ok = true;
        } catch (e) {
            ok = false;
            try { if (window.console && console.warn) console.warn("[home] render:", e && e.message); } catch (e2) {}
        }
        /* Скелет снимаем только после ПЕРВОЙ удачной отрисовки с данными. */
        if (ok) {
            /* Блок уровня живёт в hero-карточке (её строит UiHomeModule). */
            try { mountLevel(s); } catch (eM) { /* тихо */ }
            /* Карточка заморозки — там же, после .u2-focus. */
            try { mountFreeze(s); } catch (eF) { /* тихо */ }
            try { skeleton(false); } catch (e3) { /* тихо */ }
            /* Погода на главной: модуль сам решает, показать виджет или тихо скрыть. */
            try {
                if (window.SynapseWeather && typeof window.SynapseWeather.mount === "function") window.SynapseWeather.mount();
            } catch (eWx) { /* тихо */ }
        }
        return ok;
    }

    /* Публичный API модуля. */
    window.HomeModule = {
        render: render,
        ensurePanel: ensurePanel,
        /* Скелет загрузки: skeleton(true) — показать, skeleton(false) — убрать. */
        skeleton: skeleton,
        skeletonVisible: function () {
            var el = skeletonEl();
            if (!el) return false;
            try { if (el.hidden) return false; } catch (e) { /* тихо */ }
            return true;
        },
        /* Диагностика для проверок: снимок без побочных эффектов. */
        snapshot: function () {
            try { return snapshot(); } catch (e) { return null; }
        },
        lineOfDay: function (ts) { return lineOfDay(ts); },
        nextStep: function () {
            try { return nextStep(snapshot()); } catch (e) { return null; }
        },
        prefersReducedMotion: reduceMotion,
        LINES: LINES,
        /* CSS модуля — для диагностики и проверок (без побочных эффектов). */
        css: css,
        /* Модуль отвечает за эти узлы прежнего дизайна (индикатор; сами
           узлы он не создаёт и не пишет в них). */
        covers: ["tele-table", "vital-balance", "kpi-courses", "pillar-inspector"],
        /* Расчёт индекса организма — чистая функция: только читает состояние,
           в DOM не пишет. Для того, кто рисует по чужим данным. */
        bodyAnalytics: function (st) { return bodyAnalytics(st); },
        /* Сферы с XP и уровнями — для диагностики и других модулей. */
        spheres: function (st) { try { return spheres(obj(st) || obj(rootState()) || {}); } catch (e) { return null; } },
        /* Уровень/опыт героя — та же формула 250 XP, что в шапке профиля. */
        level: function (st) {
            try {
                var raw = obj(st) || null;
                if (raw) return heroLevel(raw);
                var sn = snapshot();
                return heroLevel(sn && sn.st);
            } catch (e) { return null; }
        },
        /* Пересобрать блок уровня (идемпотентно, безопасно). */
        mountLevel: function () { return mountLevel(); },
        /* Пересобрать карточку заморозки серии (идемпотентно, безопасно). */
        mountFreeze: function () { return mountFreeze(); },
        /* Снимок состояния заморозки серии (без побочных эффектов). */
        freezeStatus: function () { try { return freezeStatus(); } catch (e) { return null; } },
        /* Готовая разметка блока «ЖИЗНЕННАЯ СИЛА» (пустая при сломанном сохранении). */
        lifeForceHtml: function (st) {
            try {
                var raw = obj(st) || obj(rootState()) || {};
                var s = snapshot();
                s.st = raw;
                return lifeForceHtml(s);
            } catch (e) { return ""; }
        }
    };

    /* Публичный API заморозки серии для других модулей и проверок. */
    window.StreakFreeze = {
        /* Доступна ли заморозка прямо сейчас. */
        available: function () {
            try { return freezeAvailable(rootState()); } catch (e) { return false; }
        },
        /* Применить заморозку ко вчерашнему дню. true — если день закрыт.
           Не срабатывает, если заморозка недоступна или спасать нечего. */
        use: function () { return useFreeze(); },
        /* Снимок: available, daysLeft, atRisk, canSave, mode, yesterday,
           frozenDays, streakToYesterday, lastUsedAt, dismissedToday. */
        status: function () {
            try { return freezeStatus(); } catch (e) { return null; }
        },
        /* Сброс для тестов и проверок: заморозка снова доступна. */
        __reset: function () { return resetFreeze(); }
    };

    /* =================================================================
       9. ИНИЦИАЛИЗАЦИЯ
       ================================================================= */

    function init() {
        try {
            injectCss();
            /* Сначала скелет — самый верх экрана, пока данных не отрисовали. */
            try { skeleton(true); } catch (eSk) { /* тихо */ }
            ensurePanel();
            render();
            /* UiHomeModule строит hero после нас (он грузится позже), поэтому
               добьём блок уровня, когда карточка уже на месте. */
            try {
                mountLevel();
                mountFreeze();
                observeHero();
                [160, 420, 900, 1600, 2800].forEach(function (ms) {
                    setTimeout(function () {
                        try { mountLevel(); } catch (eM1) { /* тихо */ }
                        try { mountFreeze(); } catch (eM2) { /* тихо */ }
                    }, ms);
                });
            } catch (eL) { /* тихо */ }
            /* Шапка (ui_base) сообщает, когда пересчитались опыт/уровень —
               обновляем блок на hero без ожидания своей перерисовки. */
            try {
                window.addEventListener("u2:xp", function () { mountLevel(); });
            } catch (eEv) { /* тихо */ }
        } catch (e) {
            try { if (window.console && console.warn) console.warn("[home] init:", e && e.message); } catch (e2) {}
        }
        window.__MODULES = window.__MODULES || {};
        window.__MODULES["home"] = true;
    }

    if (typeof document !== "undefined" && document.readyState === "loading") {
        try { document.addEventListener("DOMContentLoaded", init); }
        catch (e) { init(); }
    } else {
        init();
    }

    /* Модуль считается загруженным сразу: флаг не должен зависеть от DOM. */
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["home"] = true;
})();
