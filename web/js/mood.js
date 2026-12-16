/* =====================================================================
   МОДУЛЬ «НАСТРОЕНИЕ» — js/mood.js
   График настроения по дням, статистика и аккуратные текстовые выводы.
   Блок встраивается ПЕРВЫМ элементом внутрь #view-health (раздел «Здоровье»).

   Модель state.moodLog (соответствует валидации бэкенда в userstate.py):
       [{ date: "YYYY-MM-DD", score: 1..10, note: string <= 200,
          energy: 1..5|null, anxiety: 1..5|null }]
   Одна запись на дату: повторная запись за тот же день перезаписывает.

   ПРИНЦИПЫ:
   * математика только детерминированная, никаких выдуманных выводов;
   * формулировки не медицинские: «связь», «может быть связано»;
   * любой пользовательский текст проходит escHtml() (XSS);
   * модуль работает при пустом state.moodLog.

   ВАЖНО ПРО БЕЗОПАСНОСТЬ (CSP):
   в проекте действует CSP `script-src 'self' 'unsafe-inline'`, который
   запрещает атрибуты-обработчики вида onclick. Поэтому весь интерактив
   навешивается через addEventListener, а не через inline-onclick.
   ===================================================================== */
(function () {
    "use strict";

    // ---- ссылки на API приложения. Берём ленивым геттером: функции и
    // state объявлены в основном скрипте, к моменту загрузки модуля они
    // уже определены, но const/let в глобальном скоупе не создают свойств
    // window — поэтому обращаемся по имени, а не через window.fn.
    function app() { return typeof state !== "undefined" ? state : null; }

    function esc(s) {
        if (typeof escHtml === "function") return escHtml(s);
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;")
            .replace(/>/g, "&gt;").replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;").replace(/`/g, "&#96;");
    }

    function toast(msg) { if (typeof showToast === "function") showToast(msg); }
    function clickSound(f) { if (typeof playSoftClick === "function") { try { playSoftClick(f); } catch (e) {} } }
    function persist() { if (typeof saveState === "function") { try { saveState(); } catch (e) {} } }

    // ================================================================
    // 1. МОДЕЛЬ И ВАЛИДАЦИЯ
    // ================================================================

    var MAX_ENTRIES = 2000;     // предел хранения
    var CHART_MAX = 30;         // точек на графике
    var NOTE_MAX = 200;

    /* Строгий формат YYYY-MM-DD + проверка, что дата существует
       (чтобы 2026-02-31 не превратилось в 3 марта). */
    var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

    function parseDateKey(key) {
        if (typeof key !== "string") return null;
        var m = DATE_RE.exec(key);
        if (!m) return null;
        var y = +m[1], mo = +m[2], d = +m[3];
        var dt = new Date(y, mo - 1, d);
        if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
        return dt;
    }

    function isValidDateKey(key) { return parseDateKey(key) !== null; }

    /* Локальная дата в формате YYYY-MM-DD.
       ВНИМАНИЕ: todayKey() в index.html возвращает ДД.ММ.ГГГГ — для модели
       настроения нужен именно ISO-подобный ключ, поэтому форматируем сами. */
    function todayIso() {
        var d = new Date();
        return dateToKey(d);
    }

    function dateToKey(d) {
        var y = d.getFullYear();
        var m = d.getMonth() + 1;
        var day = d.getDate();
        return String(y) + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
    }

    function keyToTs(key) {
        var d = parseDateKey(key);
        return d ? d.getTime() : 0;
    }

    /* Разница в целых днях между двумя ключами (b - a). */
    function daysBetween(aKey, bKey) {
        var a = parseDateKey(aKey), b = parseDateKey(bKey);
        if (!a || !b) return null;
        // округление гасит переход на летнее/зимнее время (сутки не всегда 24ч)
        return Math.round((b.getTime() - a.getTime()) / 86400000);
    }

    function clampInt(v, lo, hi) {
        var n = typeof v === "number" ? v : parseInt(v, 10);
        if (!isFinite(n)) return null;
        n = Math.round(n);
        if (n < lo || n > hi) return null;
        return n;
    }

    function normNote(v) {
        if (typeof v !== "string") return "";
        // управляющие символы вырезаем, длину ограничиваем
        return v.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, NOTE_MAX);
    }

    /* Приводит одну запись к безопасному виду или возвращает null. */
    function normalizeEntry(raw) {
        if (!raw || typeof raw !== "object") return null;
        var date = typeof raw.date === "string" ? raw.date.trim().slice(0, 10) : "";
        if (!isValidDateKey(date)) return null;
        var score = clampInt(raw.score, 1, 10);
        if (score == null) return null;
        var energy = raw.energy == null ? null : clampInt(raw.energy, 1, 5);
        var anxiety = raw.anxiety == null ? null : clampInt(raw.anxiety, 1, 5);
        return {
            date: date,
            score: score,
            note: normNote(raw.note),
            energy: energy,
            anxiety: anxiety
        };
    }

    /* Валидирует весь журнал: отбрасывает мусор, убирает дубли дат
       (побеждает последнее вхождение) и сортирует по дате возрастанию. */
    function normalizeMood(list) {
        var src = Array.isArray(list) ? list : [];
        var byDate = Object.create(null);
        var order = [];
        for (var i = 0; i < src.length; i++) {
            var e = normalizeEntry(src[i]);
            if (!e) continue;
            if (!byDate[e.date]) order.push(e.date);
            byDate[e.date] = e;          // дубль даты: последняя запись важнее
        }
        var out = order.map(function (k) { return byDate[k]; });
        out.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
        if (out.length > MAX_ENTRIES) out = out.slice(out.length - MAX_ENTRIES);
        return out;
    }

    /* Гарантирует, что state.moodLog — массив корректных записей. */
    function ensureLog() {
        var st = app();
        if (!st) return [];
        if (!Array.isArray(st.moodLog)) st.moodLog = normalizeMood(st.moodLog);
        return st.moodLog;
    }

    /* Запись за дату: заменяет существующую (одна запись на день). */
    function upsertEntry(entry) {
        var st = app();
        if (!st) return false;
        var clean = normalizeEntry(entry);
        if (!clean) return false;
        if (!Array.isArray(st.moodLog)) st.moodLog = [];
        var idx = -1;
        for (var i = 0; i < st.moodLog.length; i++) {
            if (st.moodLog[i] && st.moodLog[i].date === clean.date) { idx = i; break; }
        }
        if (idx >= 0) st.moodLog[idx] = clean;
        else {
            st.moodLog.push(clean);
            st.moodLog.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
        }
        if (st.moodLog.length > MAX_ENTRIES) st.moodLog = st.moodLog.slice(st.moodLog.length - MAX_ENTRIES);
        return true;
    }

    function removeEntry(date) {
        var st = app();
        if (!st || !Array.isArray(st.moodLog)) return false;
        var before = st.moodLog.length;
        st.moodLog = st.moodLog.filter(function (e) { return !(e && e.date === date); });
        return st.moodLog.length !== before;
    }

    function entryForDate(date) {
        var st = app();
        if (!st || !Array.isArray(st.moodLog)) return null;
        for (var i = 0; i < st.moodLog.length; i++) {
            if (st.moodLog[i] && st.moodLog[i].date === date) return st.moodLog[i];
        }
        return null;
    }

    // ================================================================
    // 2. ФОРМАТИРОВАНИЕ
    // ================================================================

    var MONTHS_SHORT = ["янв", "фев", "мар", "апр", "мая", "июн",
                        "июл", "авг", "сен", "окт", "ноя", "дек"];

    /* 2026-12-03 -> "03.12" */
    function fmtDayMonth(key) {
        var d = parseDateKey(key);
        if (!d) return "нет";
        var day = d.getDate();
        var m = d.getMonth() + 1;
        return (day < 10 ? "0" : "") + day + "." + (m < 10 ? "0" : "") + m;
    }

    /* 2026-12-03 -> "3 дек" (для подписи лучшего/худшего дня) */
    function fmtHuman(key) {
        var d = parseDateKey(key);
        if (!d) return "нет";
        return d.getDate() + " " + MONTHS_SHORT[d.getMonth()];
    }

    /* 7.285 -> "7.3" */
    function fmt1(n) {
        if (n == null || !isFinite(n)) return "нет";
        return (Math.round(n * 10) / 10).toFixed(1);
    }

    /* 7.285 -> "7.29" (для стрелки тренда) */
    function fmt2(n) {
        if (n == null || !isFinite(n)) return "нет";
        return (Math.round(n * 100) / 100).toFixed(2);
    }

    function pluralRu(n, one, few, many) {
        var a = Math.abs(n) % 100, b = a % 10;
        if (a > 10 && a < 20) return many;
        if (b > 1 && b < 5) return few;
        if (b === 1) return one;
        return many;
    }

    // ================================================================
    // 3. БАЗОВАЯ СТАТИСТИКА
    // ================================================================

    var MS_DAY = 86400000;

    /* Сортировка по дате возрастанию, дедупликация по дате — на всякий
       случай, если в state.moodLog попали сырые дубли. */
    function sortedLog() {
        var st = app();
        if (!st) return [];
        var raw = Array.isArray(st.moodLog) ? st.moodLog : [];
        var byDate = Object.create(null);
        var order = [];
        for (var i = 0; i < raw.length; i++) {
            var e = raw[i];
            if (!e || !isValidDateKey(e.date)) continue;
            var s = clampInt(e.score, 1, 10);
            if (s == null) continue;
            if (!byDate[e.date]) order.push(e.date);
            byDate[e.date] = {
                date: e.date,
                score: s,
                note: typeof e.note === "string" ? e.note : "",
                energy: clampInt(e.energy, 1, 5),
                anxiety: clampInt(e.anxiety, 1, 5)
            };
        }
        var out = order.map(function (k) { return byDate[k]; });
        out.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
        return out;
    }

    function mean(arr) {
        if (!arr || !arr.length) return null;
        var sum = 0;
        for (var i = 0; i < arr.length; i++) sum += arr[i];
        return sum / arr.length;
    }

    /* Записи за последние `days` суток включительно (сегодня тоже входит).
       Считаем по календарным датам, а не по «последним N записям». */
    function entriesInWindow(log, days, today) {
        if (!log.length) return [];
        var t = parseDateKey(today);
        if (!t) t = new Date();
        var from = new Date(t.getFullYear(), t.getMonth(), t.getDate() - (days - 1));
        var fromKey = dateToKey(from);
        return log.filter(function (e) { return e.date >= fromKey && e.date <= today; });
    }

    /* Средняя оценка за окно; null — если в окне нет записей. */
    function averageOver(log, days, today) {
        var win = entriesInWindow(log, days, today);
        if (!win.length) return null;
        return mean(win.map(function (e) { return e.score; }));
    }

    /* Лучший и худший день. При равенстве берём последний по дате
       (свежий результат интереснее) — но проще и честнее: первый
       найденный при обходе в обратном порядке. */
    function bestWorst(log) {
        if (!log.length) return { best: null, worst: null };
        var best = log[0], worst = log[0];
        for (var i = 1; i < log.length; i++) {
            if (log[i].score >= best.score) best = log[i];
            if (log[i].score <= worst.score) worst = log[i];
        }
        return { best: best, worst: worst };
    }

    /* ТРЕНД = среднее за последние 7 суток минус среднее за предыдущие
       7 суток (дни 8..14 назад), в единицах шкалы 1..10.
       Оба окна календарные → замена записи за день не ломает расчёт.
       Порог: |дельта| < 0.5 считается «стабильно» (это меньше полшага
       по целочисленной шкале — шум). Тренд null, если данных в окне нет. */
    var TREND_EPS = 0.5;
    function computeTrend(log, today) {
        var t = parseDateKey(today) || new Date();
        var cur = averageOver(log, 7, today);
        // предыдущее окно: сдвигаем «сегодня» на 7 дней назад
        var prevEnd = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 7);
        var prev = averageOver(log, 7, dateToKey(prevEnd));
        if (cur == null || prev == null) {
            return { cur: cur, prev: prev, delta: null, dir: "unknown" };
        }
        var delta = cur - prev;
        var dir = "stable";
        if (delta >= TREND_EPS) dir = "up";
        else if (delta <= -TREND_EPS) dir = "down";
        return { cur: cur, prev: prev, delta: delta, dir: dir };
    }

    /* Самая длинная серия ПОДРЯД ИДУЩИХ КАЛЕНДАРНЫХ дней со score >= 7.
       Пропуск дня (нет записи) серию прерывает. */
    function longestGoodStreak(log) {
        var best = 0, bestEnd = null;
        var cur = 0, curEnd = null;
        var prevDate = null;
        for (var i = 0; i < log.length; i++) {
            var e = log[i];
            if (e.score < 7) {
                cur = 0; curEnd = null; prevDate = e.date; continue;
            }
            var gap = prevDate == null ? null : daysBetween(prevDate, e.date);
            if (gap === 1) cur += 1;
            else cur = 1;
            curEnd = e.date;
            prevDate = e.date;
            if (cur > best) { best = cur; bestEnd = curEnd; }
        }
        return { length: best, end: bestEnd };
    }

    /* Распределение по диапазонам. */
    function distribution(log) {
        var low = 0, mid = 0, high = 0;
        for (var i = 0; i < log.length; i++) {
            var s = log[i].score;
            if (s <= 3) low++;
            else if (s <= 6) mid++;
            else high++;
        }
        return { low: low, mid: mid, high: high, total: log.length };
    }

    // ================================================================
    // 4. АНАЛИЗ: ДЕТЕРМИНИРОВАННЫЕ ТЕКСТОВЫЕ ВЫВОДЫ
    // ================================================================

    /* Серия подряд идущих календарных дней с ростом (или падением)
       оценки, считая от последней записи назад.
       Возвращает { dir: "up"|"down"|"flat", days: N } где days — число
       ШАГОВ (т.е. «растёт N дней подряд» = N+1 записей подряд). */
    function recentRun(log) {
        if (log.length < 2) return { dir: "flat", steps: 0 };
        var dir = null, steps = 0;
        // идём от конца: сравниваем пары (i-1, i), пока календарная разница = 1
        for (var i = log.length - 1; i > 0; i--) {
            var a = log[i - 1], b = log[i];
            var gap = daysBetween(a.date, b.date);
            if (gap !== 1) break;             // были пропуски дней — серии нет
            var d = b.score - a.score;
            var sign = d > 0 ? "up" : (d < 0 ? "down" : "flat");
            if (sign === "flat") break;
            if (dir === null) dir = sign;
            else if (dir !== sign) break;
            steps++;
        }
        return { dir: dir || "flat", steps: steps };
    }

    /* Связь настроения со сном.
       Для каждой даты, где есть И запись настроения, И запись сна,
       берём пару (score, hours).
       Считаем среднее настроение при сне < 6 ч и при сне >= 7 ч, и
       корреляцию Пирсона по всем парам (если дисперсия не нулевая).
       < 5 пар — вывод не делаем, пишем «мало данных». */
    var SLEEP_MIN_PAIRS = 5;
    function sleepCorrelation(moodLog, sleepLog) {
        var hoursByDate = Object.create(null);
        var sl = Array.isArray(sleepLog) ? sleepLog : [];
        for (var i = 0; i < sl.length; i++) {
            var s = sl[i];
            if (!s || !isValidDateKey(s.date)) continue;
            var h = typeof s.hours === "number" ? s.hours : parseFloat(s.hours);
            if (!isFinite(h) || h <= 0 || h > 16) continue;
            hoursByDate[s.date] = h;   // дубль даты — последнее вхождение
        }
        var shortScores = [], longScores = [], xs = [], ys = [];
        for (var j = 0; j < moodLog.length; j++) {
            var e = moodLog[j];
            if (!(e.date in hoursByDate)) continue;
            var hh = hoursByDate[e.date];
            xs.push(hh);
            ys.push(e.score);
            if (hh < 6) shortScores.push(e.score);
            else if (hh >= 7) longScores.push(e.score);
        }
        var pairs = xs.length;
        var res = {
            pairs: pairs,
            shortN: shortScores.length,
            longN: longScores.length,
            shortAvg: mean(shortScores),
            longAvg: mean(longScores),
            r: null,
            enough: pairs >= SLEEP_MIN_PAIRS
        };
        if (pairs >= 2) {
            var mx = mean(xs), my = mean(ys);
            var num = 0, dx = 0, dy = 0;
            for (var k = 0; k < pairs; k++) {
                var ax = xs[k] - mx, ay = ys[k] - my;
                num += ax * ay; dx += ax * ax; dy += ay * ay;
            }
            if (dx > 0 && dy > 0) res.r = num / Math.sqrt(dx * dy);  // в [-1; 1]
        }
        return res;
    }

    /* Формулировка о связи со сном. Только «связь / может быть связано»,
       никогда «диагноз» и никаких причинных утверждений. */
    function sleepInsightText(corr) {
        if (!corr.enough) {
            var left = Math.max(0, SLEEP_MIN_PAIRS - corr.pairs);
            return "Про связь со сном судить рано: пар «сон + настроение»: " +
                corr.pairs + " из " + SLEEP_MIN_PAIRS + " нужных" +
                (left > 0 ? " (ещё " + left + " " + pluralRu(left, "день", "дня", "дней") + ")" : "") +
                ". Заполни обе записи за один день, и вывод появится.";
        }
        if (corr.shortN === 0 && corr.longN === 0) {
            return "Сон почти всегда 6-7 часов, короткий с длинным не сравнить.";
        }
        if (corr.shortN === 0) {
            return "Сна короче 6 часов не было ни разу (" + corr.longN + " " +
                pluralRu(corr.longN, "день", "дня", "дней") + " со сном ≥ 7 ч). Сравнивать не с чем.";
        }
        if (corr.longN === 0) {
            return "Сна 7 часов и больше не было ни разу (" + corr.shortN + " " +
                pluralRu(corr.shortN, "день", "дня", "дней") + " со сном < 6 ч). Сравнивать не с чем.";
        }
        var diff = corr.longAvg - corr.shortAvg;   // насколько выше при длинном сне
        if (Math.abs(diff) < 0.5) {
            return "Разницы почти нет: после сна < 6 ч: " +
                fmt1(corr.shortAvg) + " (дней: " + corr.shortN + "), после сна ≥ 7 ч: " +
                fmt1(corr.longAvg) + " (дней: " + corr.longN + "). Связи в цифрах не видно.";
        }
        var better = diff > 0 ? "≥ 7 ч" : "< 6 ч";
        return "После сна " + better + " настроение в средний день было выше на " +
            fmt1(Math.abs(diff)) + " балла: " + fmt1(corr.shortAvg) + " при сне < 6 ч (дней: " +
            corr.shortN + ") против " + fmt1(corr.longAvg) + " при сне ≥ 7 ч (дней: " +
            corr.longN + "). Похоже, сон влияет на настроение. " +
            "Но это совпадение в твоих данных. Причина может быть другой.";
    }

    // ---- отдаём вычислительное ядро наружу (для автотестов и отладки) ----
    var Core = {
        todayIso: todayIso,
        dateToKey: dateToKey,
        isValidDateKey: isValidDateKey,
        daysBetween: daysBetween,
        normalizeEntry: normalizeEntry,
        normalizeMood: normalizeMood,
        sortedLog: sortedLog,
        mean: mean,
        entriesInWindow: entriesInWindow,
        averageOver: averageOver,
        bestWorst: bestWorst,
        computeTrend: computeTrend,
        longestGoodStreak: longestGoodStreak,
        distribution: distribution,
        recentRun: recentRun,
        sleepCorrelation: sleepCorrelation,
        sleepInsightText: sleepInsightText,
        fmt1: fmt1,
        fmt2: fmt2,
        fmtHuman: fmtHuman,
        fmtDayMonth: fmtDayMonth
    };
    window.__MOOD_CORE = Core;

    // ================================================================
    // 5. ГРАФИК (SVG)
    // ================================================================
    /*
       Геометрия (viewBox фиксированный, width:100% — масштабируется):

         x = L + PW * i / (n - 1)          при n >= 2  → первая точка на L,
                                                        последняя на R
         x = L + PW / 2                    при n == 1   (центр, без деления на 0)
         y = T + PH * (10 - score) / 9     score=10 → верх (T), score=1 → низ (B)

       Все координаты конечны по построению: n >= 1, (n-1) в знаменателе
       только при n >= 2, score зажат в 1..10 ещё в sortedLog().
    */
    var CHART = {
        W: 360, H: 240,
        L: 40, R: 346, T: 16, B: 200,   // границы области построения
        padBottom: 40
    };

    function chartXY(idx, n, score) {
        var pw = CHART.R - CHART.L, ph = CHART.B - CHART.T;
        var x = n <= 1
            ? CHART.L + pw / 2                       // одна точка — по центру
            : CHART.L + pw * idx / (n - 1);
        var y = CHART.T + ph * (10 - score) / 9;
        return { x: x, y: y };
    }

    /* Шаг подписи дат, чтобы не было каши:
       <= 8 точек  — подписываем все;
       9..30       — примерно 6 подписей. */
    function labelStepFor(n) {
        if (n <= 8) return 1;
        return Math.ceil(n / 6);
    }

    /* Чистый построитель разметки графика — без DOM, поэтому покрывается
       автотестом. Возвращает { html, stats, empty } */
    function buildChartSvg(log, opts) {
        opts = opts || {};
        var entries = log.slice(-CHART_MAX);
        var n = entries.length;
        var uid = opts.uid || "mood";
        var res = { html: "", n: n, avg: null, points: [] };

        // ---- заглушка: точек меньше двух ----
        if (n < 2) {
            var msg = n === 0
                ? "Записей пока нет. Один тап по «Как настроение сейчас?», и начало положено."
                : "Есть одна запись. Для графика нужно две. Добавь вторую завтра.";
            var lastLine = n === 1
                ? "Сейчас: " + entries[0].score + "/10 · " + fmtHuman(entries[0].date)
                : "";
            res.empty = true;
            res.html =
                '<div class="mood-chart-empty">' +
                    '<svg viewBox="0 0 ' + CHART.W + ' ' + CHART.H + '" width="100%" height="' + CHART.H + '" ' +
                        'preserveAspectRatio="xMidYMid meet" class="mood-svg" role="img" aria-label="График пуст">' +
                        buildAxes(uid, null) +
                        '<text x="' + (CHART.W / 2) + '" y="' + ((CHART.T + CHART.B) / 2 - 6) + '" ' +
                            'class="mood-empty-text" text-anchor="middle">' +
                            (n === 0 ? "НУЖНО МИНИМУМ 2 ЗАПИСИ" : "НУЖНО МИНИМУМ 2 ЗАПИСИ · ЕСТЬ 1") +
                        '</text>' +
                        (lastLine
                            ? '<text x="' + (CHART.W / 2) + '" y="' + ((CHART.T + CHART.B) / 2 + 12) + '" ' +
                                'class="mood-empty-sub" text-anchor="middle">' + esc(lastLine) + '</text>'
                            : '<text x="' + (CHART.W / 2) + '" y="' + ((CHART.T + CHART.B) / 2 + 12) + '" ' +
                                'class="mood-empty-sub" text-anchor="middle">' + esc(msg.replace(/^Записей пока нет\. /, "")) + '</text>') +
                    '</svg>' +
                '</div>';
            return res;
        }

        // ---- средние значения и точки ----
        var scores = entries.map(function (e) { return e.score; });
        var avg = mean(scores);

        var pts = entries.map(function (e, i) {
            var p = chartXY(i, n, e.score);
            var diff = e.score - avg;
            // цвет точки: провал (на 2+ ниже среднего) / успех (на 2+ выше) / обычная
            var kind = diff <= -2 ? "low" : (diff >= 2 ? "high" : "norm");
            return { date: e.date, score: e.score, x: p.x, y: p.y, kind: kind, diff: diff };
        });

        var lineD = pts.map(function (p, i) {
            return (i ? "L" : "M") + p.x.toFixed(2) + "," + p.y.toFixed(2);
        }).join(" ");

        // заливка под линией: та же линия + закрытие по низу области
        var areaD = lineD +
            " L" + pts[n - 1].x.toFixed(2) + "," + CHART.B +
            " L" + pts[0].x.toFixed(2) + "," + CHART.B + " Z";

        var avgY = CHART.T + (CHART.B - CHART.T) * (10 - avg) / 9;

        // ---- подписи дат ----
        var step = labelStepFor(n);
        var labelIdx = [];
        for (var i = 0; i < n; i += step) labelIdx.push(i);
        // последняя точка подписывается всегда, если не мешает предыдущей
        var lastI = n - 1;
        if (labelIdx[labelIdx.length - 1] !== lastI) {
            var prevI = labelIdx[labelIdx.length - 1];
            if (pts[lastI].x - pts[prevI].x >= 26) labelIdx.push(lastI);
            else labelIdx[labelIdx.length - 1] = lastI;   // заменяем предпоследнюю
        }

        var dateLabels = labelIdx.map(function (i) {
            var p = pts[i];
            var anchor = "middle";
            if (n > 1 && i === 0) anchor = "start";
            if (n > 1 && i === lastI) anchor = "end";
            return '<text x="' + p.x.toFixed(2) + '" y="' + (CHART.B + 14) + '" class="mood-axis-text" ' +
                'text-anchor="' + anchor + '">' + esc(fmtDayMonth(p.date)) + '</text>';
        }).join("");

        // ---- точки ----
        var dots = pts.map(function (p, i) {
            var isLast = i === lastI;
            var r = isLast ? 4.2 : 3.2;
            var cls = "mood-dot mood-dot-" + p.kind + (isLast ? " is-last" : "");
            return '<g class="mood-point" data-i="' + i + '">' +
                '<circle cx="' + p.x.toFixed(2) + '" cy="' + p.y.toFixed(2) + '" r="' + r + '" class="' + cls + '"/>' +
                '</g>';
        }).join("");

        // подпись значения рядом с последней точкой
        var lastP = pts[lastI];
        var valLabelY = lastP.y - 10 < CHART.T + 8 ? lastP.y + 15 : lastP.y - 10;
        var valLabel = '<text x="' + lastP.x.toFixed(2) + '" y="' + valLabelY.toFixed(2) + '" ' +
            'class="mood-value-text" text-anchor="end">' + lastP.score + '</text>';

        // длина ломаной — для анимации stroke-dasharray
        var pathLen = 0;
        for (var k = 1; k < n; k++) {
            var dx = pts[k].x - pts[k - 1].x, dy = pts[k].y - pts[k - 1].y;
            pathLen += Math.sqrt(dx * dx + dy * dy);
        }
        pathLen = Math.ceil(pathLen) + 2;

        res.avg = avg;
        res.points = pts;
        res.html = '<svg viewBox="0 0 ' + CHART.W + ' ' + CHART.H + '" width="100%" height="' + CHART.H + '" ' +
            'preserveAspectRatio="xMidYMid meet" class="mood-svg" role="img" ' +
            'aria-label="График настроения по дням, точек: ' + n + '">' +
            '<defs>' +
                '<linearGradient id="' + uid + '-fill" x1="0" y1="0" x2="0" y2="1">' +
                    '<stop offset="0%" stop-color="#e2be7d" stop-opacity="0.34"/>' +
                    '<stop offset="100%" stop-color="#e2be7d" stop-opacity="0.02"/>' +
                '</linearGradient>' +
                '<linearGradient id="' + uid + '-stroke" x1="0" y1="0" x2="1" y2="0">' +
                    '<stop offset="0%" stop-color="#8a8064"/>' +
                    '<stop offset="50%" stop-color="#e2be7d"/>' +
                    '<stop offset="100%" stop-color="#f5dfb0"/>' +
                '</linearGradient>' +
            '</defs>' +
            buildAxes(uid, avg) +
            // заливка под линией
            '<path d="' + areaD + '" fill="url(#' + uid + '-fill)" class="mood-area"/>' +
            // средняя линия
            '<line x1="' + CHART.L + '" y1="' + avgY.toFixed(2) + '" x2="' + CHART.R + '" y2="' + avgY.toFixed(2) + '" ' +
                'class="mood-avg-line"/>' +
            '<text x="' + CHART.R + '" y="' + (avgY - 4).toFixed(2) + '" class="mood-avg-text" text-anchor="end">' +
                'сред. ' + fmt1(avg) + '</text>' +
            // сама линия
            '<path d="' + lineD + '" class="mood-line" fill="none" ' +
                'stroke="url(#' + uid + '-stroke)" ' +
                'style="stroke-dasharray:' + pathLen + ';stroke-dashoffset:' + pathLen + '"/>' +
            dots +
            valLabel +
            dateLabels +
            '</svg>';
        return res;
    }

    /* Оси: сетка по Y (1..10), подписи делений, базовая линия X. */
    function buildAxes(uid, avg) {
        var parts = [];
        // горизонтальная сетка + подписи Y через 1
        for (var v = 10; v >= 1; v--) {
            var y = CHART.T + (CHART.B - CHART.T) * (10 - v) / 9;
            var major = (v === 10 || v === 1 || v === 5 || v % 2 === 0);
            parts.push('<line x1="' + CHART.L + '" y1="' + y.toFixed(2) + '" x2="' + CHART.R + '" y2="' + y.toFixed(2) + '" ' +
                'class="' + (major ? "mood-grid mood-grid-major" : "mood-grid") + '"/>');
            if (major) {
                parts.push('<text x="' + (CHART.L - 6) + '" y="' + (y + 3).toFixed(2) + '" ' +
                    'class="mood-axis-text" text-anchor="end">' + v + '</text>');
            }
        }
        // засечки по краям области
        parts.push('<line x1="' + CHART.L + '" y1="' + CHART.T + '" x2="' + CHART.L + '" y2="' + CHART.B + '" class="mood-axis"/>');
        parts.push('<line x1="' + CHART.L + '" y1="' + CHART.B + '" x2="' + CHART.R + '" y2="' + CHART.B + '" class="mood-axis"/>');
        return parts.join("");
    }

    
    // ================================================================
    // 6. СТИЛИ (инжектор в <style id="mood-css">)
    // ================================================================
    var CSS = [
        '#mood-panel { margin-bottom: 12px; }',
        '#mood-panel.mood-noanim * { animation: none !important; }',

        // --- общая рамка панели в стиле HUD ---
        '.mood-card {',
        '  background: var(--bg-panel-2); border: 1px solid var(--line);',
        '  padding: 12px; margin-bottom: 10px; position: relative;',
        '  font-family: "JetBrains Mono", monospace; color: var(--text);',
        '}',
        '.mood-card::before {',
        '  content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 2px;',
        '  background: linear-gradient(180deg, var(--amber), transparent 70%);',
        '}',
        '.mood-head {',
        '  display: flex; justify-content: space-between; align-items: center;',
        '  font-size: 9px; color: var(--ash); letter-spacing: 0.1em;',
        '  text-transform: uppercase; margin-bottom: 8px;',
        '}',
        '.mood-head b { color: var(--amber); font-weight: 600; letter-spacing: 0.08em; }',
        '.mood-note { font-size: 9px; color: var(--ash); line-height: 1.5; margin-top: 8px; }',

        // --- кнопка «Как настроение сейчас?» ---
        '.mood-big {',
        '  width: 100%; padding: 15px 10px; cursor: pointer;',
        '  font-family: "Rajdhani", "JetBrains Mono", sans-serif; font-size: 14px;',
        '  font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase;',
        '  color: #101013; background: linear-gradient(135deg, var(--amber-bright), var(--amber));',
        '  border: 1px solid var(--amber-bright); transition: filter 0.15s, transform 0.1s;',
        '}',
        '.mood-big:hover { filter: brightness(1.08); }',
        '.mood-big:active { transform: scale(0.985); }',
        '.mood-big-sub { font-size: 8px; color: var(--ash); text-align: center; margin-top: 6px; letter-spacing: 0.08em; }',

        // --- шкала 1-10 ---
        '.mood-scale { display: grid; grid-template-columns: repeat(10, 1fr); gap: 4px; }',
        '.mood-scale-btn {',
        '  padding: 11px 0; cursor: pointer; font-family: "JetBrains Mono", monospace;',
        '  font-size: 12px; font-weight: 700; color: var(--text);',
        '  background: rgba(226, 190, 125, 0.05); border: 1px solid var(--line-bright);',
        '  transition: background 0.12s, border-color 0.12s, transform 0.1s;',
        '}',
        '.mood-scale-btn:hover { border-color: var(--amber); }',
        '.mood-scale-btn:active { transform: scale(0.94); }',
        // цветовой код шкалы: низ — опасность, середина — янтарь, верх — успех
        '.mood-scale-btn[data-band="low"].sel {',
        '  background: var(--danger); border-color: var(--danger); color: #120d0a;',
        '}',
        '.mood-scale-btn[data-band="mid"].sel {',
        '  background: var(--amber); border-color: var(--amber); color: #101013;',
        '}',
        '.mood-scale-btn[data-band="high"].sel {',
        '  background: #8fd6b4; border-color: #8fd6b4; color: #101013;',
        '}',
        '.mood-scale-legend {',
        '  display: flex; justify-content: space-between; font-size: 8px;',
        '  color: var(--ash); margin-top: 5px; letter-spacing: 0.06em;',
        '}',

        // --- поля ввода ---
        '.mood-field { display: block; margin-top: 10px; }',
        '.mood-field > span { display: block; font-size: 8px; color: var(--ash); letter-spacing: 0.1em; margin-bottom: 4px; }',
        '.mood-input, .mood-select {',
        '  width: 100%; box-sizing: border-box; padding: 9px; font-family: "JetBrains Mono", monospace;',
        '  font-size: 11px; color: var(--text); background: #0c0c0f;',
        '  border: 1px solid var(--line-bright); outline: none;',
        '}',
        '.mood-input:focus, .mood-select:focus { border-color: var(--amber); }',
        '.mood-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }',
        '.mood-counter { font-size: 8px; color: var(--ash); text-align: right; margin-top: 3px; }',
        '.mood-counter.warn { color: var(--danger); }',
        '.mood-save {',
        '  width: 100%; margin-top: 10px; padding: 12px; cursor: pointer;',
        '  font-family: "Rajdhani", "JetBrains Mono", sans-serif; font-size: 12px; font-weight: 700;',
        '  letter-spacing: 0.12em; text-transform: uppercase;',
        '  color: var(--amber-bright); background: rgba(226, 190, 125, 0.08);',
        '  border: 1px solid var(--amber); transition: background 0.15s;',
        '}',
        '.mood-save:hover { background: rgba(226, 190, 125, 0.18); }',
        '.mood-save-inline {',
        '  margin-top: 8px; padding: 7px 14px; cursor: pointer; font-size: 10px;',
        '  font-family: "JetBrains Mono", monospace; letter-spacing: 0.08em;',
        '  color: var(--ash); background: transparent; border: 1px solid var(--line-bright);',
        '}',
        '.mood-save-inline:hover { color: var(--amber); border-color: var(--amber); }',

        '.mood-last { font-size: 12px; color: var(--ash); line-height: 1.5; overflow-wrap: anywhere; }',
        '.mood-last b { color: var(--amber); font-family: "JetBrains Mono", monospace; font-size: 16px; }',

        // --- SVG график ---
        '.mood-chart-wrap { position: relative; margin-top: 4px; }',
        '.mood-svg { display: block; width: 100%; height: auto; overflow: visible; }',
        '.mood-grid { stroke: var(--line); stroke-width: 0.6; }',
        '.mood-grid-major { stroke: var(--line-bright); stroke-width: 0.8; }',
        '.mood-axis { stroke: var(--line-bright); stroke-width: 1; }',
        '.mood-axis-text { fill: var(--ash); font-family: "JetBrains Mono", monospace; font-size: 8px; }',
        '.mood-avg-line {',
        '  stroke: var(--amber); stroke-width: 1; stroke-dasharray: 4 4; opacity: 0.85;',
        '}',
        '.mood-avg-text { fill: var(--amber); font-family: "JetBrains Mono", monospace; font-size: 8px; opacity: 0.9; }',
        '.mood-value-text { fill: var(--amber-bright); font-family: "JetBrains Mono", monospace; font-size: 10px; font-weight: 700; }',
        '.mood-empty-text { fill: var(--ash); font-family: "JetBrains Mono", monospace; font-size: 10px; letter-spacing: 0.08em; }',
        '.mood-empty-sub { fill: var(--ash); font-family: "JetBrains Mono", monospace; font-size: 8px; opacity: 0.8; }',
        '.mood-empty-sub, .mood-empty-text { }',
        '.mood-area { opacity: 0.9; }',
        // анимация появления линии: длина пути задаётся inline из JS
        '.mood-line { stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }',
        '.mood-line.mood-anim { animation: moodDraw 1.05s cubic-bezier(0.4, 0, 0.2, 1) forwards; }',
        '@keyframes moodDraw { from { stroke-dashoffset: var(--mood-len); } to { stroke-dashoffset: 0; } }',
        '.mood-dot { stroke: var(--bg-panel-2); stroke-width: 1.2; }',
        '.mood-dot-norm { fill: var(--amber); }',
        '.mood-dot-low { fill: var(--danger); }',
        '.mood-dot-high { fill: #8fd6b4; }',
        '.mood-dot.is-last { stroke: var(--amber-bright); stroke-width: 1.6; }',
        '.mood-point.mood-anim { animation: moodDotIn 0.35s ease backwards; }',
        '@keyframes moodDotIn { from { opacity: 0; } to { opacity: 1; } }',
        '.mood-legend {',
        '  display: flex; flex-wrap: wrap; gap: 10px; font-size: 8px; color: var(--ash);',
        '  margin-top: 6px; letter-spacing: 0.06em;',
        '}',
        '.mood-legend i { display: inline-block; width: 7px; height: 7px; margin-right: 4px; vertical-align: middle; }',

        // --- статистика ---
        '.mood-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }',
        '.mood-stat {',
        '  padding: 8px 6px; text-align: center; background: rgba(226, 190, 125, 0.04);',
        '  border: 1px solid var(--line);',
        '}',
        '.mood-stat .v { font-size: 15px; font-weight: 700; color: var(--amber-bright); line-height: 1.15; }',
        '.mood-stat .k { font-size: 7px; color: var(--ash); letter-spacing: 0.1em; margin-top: 2px; }',
        '.mood-stat .s { font-size: 7px; color: var(--ash); opacity: 0.8; margin-top: 1px; }',
        '.mood-row { display: flex; justify-content: space-between; font-size: 9px; padding: 4px 0; color: var(--ash); }',
        '.mood-row b { color: var(--text); font-weight: 600; }',
        '.mood-trend { display: flex; align-items: baseline; gap: 6px; margin: 8px 0 2px; }',
        '.mood-trend .arrow { font-size: 16px; font-weight: 700; }',
        '.mood-trend .lbl { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; }',
        '.mood-trend .delta { font-size: 9px; color: var(--ash); margin-left: auto; }',
        '.mood-up { color: #8fd6b4; }',
        '.mood-down { color: var(--danger); }',
        '.mood-stable { color: var(--amber); }',
        '.mood-unknown { color: var(--ash); }',

        // --- распределение полосами ---
        '.mood-dist { margin-top: 8px; }',
        '.mood-dist-row { display: flex; align-items: center; gap: 6px; margin-bottom: 5px; font-size: 8px; }',
        '.mood-dist-label { width: 74px; flex: none; color: var(--ash); letter-spacing: 0.04em; }',
        '.mood-dist-bar { flex: 1; height: 12px; background: rgba(255, 255, 255, 0.04); position: relative; overflow: hidden; }',
        '.mood-dist-fill { position: absolute; left: 0; top: 0; bottom: 0; width: 0; transition: width 0.5s ease; }',
        '.mood-dist-val { width: 46px; flex: none; text-align: right; color: var(--text); }',
        '.mood-low { background: var(--danger); }',
        '.mood-mid { background: var(--amber); }',
        '.mood-high { background: #8fd6b4; }',

        // --- анализ ---
        '.mood-insight {',
        '  display: flex; gap: 7px; font-size: 10px; line-height: 1.55; color: var(--text);',
        '  padding: 6px 0; border-bottom: 1px dashed var(--line);',
        '}',
        '.mood-insight:last-child { border-bottom: none; padding-bottom: 0; }',
        '.mood-insight .ic { flex: none; width: 12px; text-align: center; color: var(--amber); }',
        '.mood-insight.warn .ic { color: var(--danger); }',
        '.mood-insight.good .ic { color: #8fd6b4; }',
        '.mood-insight.dim { color: var(--ash); }',
        '.mood-insight b { color: var(--amber-bright); font-weight: 600; }',
        '.mood-disclaimer {',
        '  font-size: 8px; color: var(--ash); line-height: 1.5; margin-top: 10px;',
        '  border-top: 1px solid var(--line); padding-top: 6px; opacity: 0.85;',
        '}',

        // --- список последних записей ---
        '.mood-entry {',
        '  display: flex; align-items: flex-start; gap: 8px; padding: 6px 0;',
        '  border-bottom: 1px dashed var(--line); font-size: 10px;',
        '}',
        '.mood-entry:last-child { border-bottom: none; }',
        '.mood-entry .d { flex: none; width: 46px; color: var(--ash); font-size: 9px; }',
        '.mood-entry .sc { flex: none; width: 30px; font-weight: 700; text-align: center; }',
        '.mood-entry .nt { flex: 1; min-width: 0; color: var(--text); word-break: break-word; line-height: 1.45; }',
        '.mood-entry .nt.empty { color: var(--ash); opacity: 0.6; font-style: italic; }',
        '.mood-entry .tag { font-size: 7px; color: var(--ash); letter-spacing: 0.06em; margin-top: 2px; }',
        '.mood-del {',
        '  flex: none; cursor: pointer; background: transparent; border: 1px solid var(--line-bright);',
        '  color: var(--ash); font-size: 9px; padding: 2px 6px; line-height: 1.2;',
        '}',
        '.mood-del:hover { color: var(--danger); border-color: var(--danger); }',
        '.mood-hidden { display: none !important; }'
    ].join("\n");

    function injectCss() {
        try {
            if (document.getElementById("mood-css")) return;
            if (!document.head) return;
            var st = document.createElement("style");
            st.id = "mood-css";
            st.textContent = CSS;
            document.head.appendChild(st);
        } catch (e) { /* стили не критичны для работы */ }
    }

    // ================================================================
    // 7. ФОРМАТЫ ДЛЯ UI
    // ================================================================

    function scoreColor(score) {
        if (score <= 3) return "var(--danger)";
        if (score <= 6) return "var(--amber)";
        return "#8fd6b4";
    }

    function bandOf(score) {
        return score <= 3 ? "low" : (score <= 6 ? "mid" : "high");
    }

    function energyLabel(v) {
        return ["нет", "истощён", "мало сил", "норма", "бодро", "переполняет"][v] || "нет";
    }
    function anxietyLabel(v) {
        return ["нет", "спокоен", "почти спокойно", "ровно", "тревожно", "сильно"][v] || "нет";
    }

    /* Меты для «текущего» состояния: если сегодня уже есть запись. */
    function updateInputState() {
        var d = new Date();
        var key = dateToKey(d);
        var entry = entryForDate(key);
        var wrap = document.getElementById("mood-experience");
        var bigText = document.getElementById("mood-big-text");
        var big = document.getElementById("mood-big");
        var cur = document.getElementById("mood-today-line");
        if (bigText) bigText.textContent = entry ? "Обновить настроение сегодня" : "Как настроение сейчас?";
        if (big) big.setAttribute("aria-expanded", wrap && wrap.classList.contains("mood-hidden") ? "false" : "true");
        if (cur) {
            cur.innerHTML = entry
                ? 'Сегодня уже записано: <b style="color:' + scoreColor(entry.score) + '">' +
                    entry.score + '/10</b> · новая оценка заменит старую.'
                : 'Сегодня ещё не отмечал.';
        }
    }

    function showExperience(show) {
        var wrap = document.getElementById("mood-experience");
        if (!wrap) return;
        if (show) wrap.classList.remove("mood-hidden");
        else wrap.classList.add("mood-hidden");
        updateInputState();
    }

    // выбранное в форме (сбрасывается при повторном рендере)
    var draft = { score: null, mood: null };

    /* Включает режим выбора оценки: подсвечивает кнопку и подсказку. */
    function selectScore(score) {
        draft.score = score;
        var btns = document.querySelectorAll("#mood-scale .mood-scale-btn");
        for (var i = 0; i < btns.length; i++) {
            var on = +btns[i].getAttribute("data-score") === score;
            btns[i].classList.toggle("sel", on);
            btns[i].setAttribute("aria-pressed", on ? "true" : "false");
        }
        var hint = document.getElementById("mood-score-hint");
        if (hint) {
            var word = score <= 3 ? "тяжёлое" : (score <= 6 ? "среднее" : "хорошее");
            hint.innerHTML = 'Выбрано: <b style="color:' + scoreColor(score) + '">' + score + '/10</b>: ' +
                esc(word) + '. Нажми «Сохранить».';
        }
        var del = document.getElementById("mood-del-today");
        if (del) del.classList.add("mood-hidden");
        clickSound(440 + score * 25);
    }

    /* Главное действие: записать оценку за сегодня. */
    function saveMoodTo(score) {
        var st = app();
        if (!st) return;
        var s = clampInt(score, 1, 10);
        if (s == null) { toast("ВЫБЕРИ ОЦЕНКУ ОТ 1 ДО 10"); return; }
        var key = dateToKey(new Date());
        var noteEl = document.getElementById("mood-note");
        var energyEl = document.getElementById("mood-energy");
        var anxietyEl = document.getElementById("mood-anxiety");
        var note = noteEl ? normNote(String(noteEl.value || "")) : "";
        var energy = energyEl && energyEl.value !== "" ? clampInt(energyEl.value, 1, 5) : null;
        var anxiety = anxietyEl && anxietyEl.value !== "" ? clampInt(anxietyEl.value, 1, 5) : null;

        var was = entryForDate(key);
        upsertEntry({ date: key, score: s, note: note, energy: energy, anxiety: anxiety });
        persist();
        draft.score = null;
        try { if (typeof renderAll === "function") renderAll(); } catch (e) {}
        renderPanel();
        try {
            if (typeof window.burstParticles === "function") window.burstParticles();
        } catch (e) {}
        toast((was ? "ОБНОВИЛ: " : "ЗАПИСАЛ: ") + s + "/10");
    }

    function saveMood() {
        if (draft.score == null) { toast("ВЫБЕРИ ОЦЕНКУ ОТ 1 ДО 10"); return; }
        saveMoodTo(draft.score);
    }

    /* Один тап по большой кнопке: если оценка уже выбрана — сохраняет,
       иначе раскрывает шкалу (режим быстрого ввода). */
    function onBigButton() {
        var wrap = document.getElementById("mood-experience");
        var hidden = !wrap || wrap.classList.contains("mood-hidden");
        if (!hidden && draft.score != null) { saveMood(); return; }
        showExperience(true);
        if (draft.score == null) toast("ВЫБЕРИ ОЦЕНКУ ОТ 1 ДО 10");
        clickSound(523.25);
    }


    // ================================================================
    // 8. РАЗМЕТКА ПАНЕЛИ
    // ================================================================

    function buildStaticMarkup() {
        var scaleBtns = "";
        for (var s = 1; s <= 10; s++) {
            scaleBtns += '<button type="button" class="mood-scale-btn" data-action="score" ' +
                'data-score="' + s + '" data-band="' + bandOf(s) + '" aria-pressed="false" ' +
                'aria-label="Настроение ' + s + ' из 10">' + s + '</button>';
        }
        var energyOpts = '<option value="">не указывать</option>' +
            [1, 2, 3, 4, 5].map(function (v) {
                return '<option value="' + v + '">' + v + ' · ' + esc(energyLabel(v)) + '</option>';
            }).join("");
        var anxietyOpts = '<option value="">не указывать</option>' +
            [1, 2, 3, 4, 5].map(function (v) {
                return '<option value="' + v + '">' + v + ' · ' + esc(anxietyLabel(v)) + '</option>';
            }).join("");

        return '' +
        '<div class="mood-card" id="mood-input-card">' +
            '<div class="mood-head"><span>Настроение сегодня</span><span id="mood-today-key">нет</span></div>' +
            '<button type="button" class="mood-big" id="mood-big" data-action="big" aria-expanded="true">' +
                '<span id="mood-big-text">Как настроение сейчас?</span></button>' +
            '<div class="mood-big-sub" id="mood-today-line">Сегодня ещё не отмечал.</div>' +
            '<div id="mood-experience" style="margin-top:12px;">' +
                '<div class="mood-head"><span>Шкала 1–10</span><span>Один тап</span></div>' +
                '<div class="mood-scale" id="mood-scale">' + scaleBtns + '</div>' +
                '<div class="mood-scale-legend"><span>1: тяжело</span><span>5–6: норма</span><span>10: отлично</span></div>' +
                '<div class="mood-note" id="mood-score-hint">Нажми цифру, затем «Сохранить».</div>' +
                '<label class="mood-field"><span>Заметка (необязательно, до 200 символов)</span>' +
                    '<textarea id="mood-note" class="mood-input" rows="2" maxlength="200" ' +
                        'placeholder="что повлияло на день"></textarea></label>' +
                '<div class="mood-counter" id="mood-note-count">0 / 200</div>' +
                '<div class="mood-grid2" style="margin-top:8px;">' +
                    '<label class="mood-field" style="margin-top:0;"><span>Энергия</span>' +
                        '<select id="mood-energy" class="mood-select">' + energyOpts + '</select></label>' +
                    '<label class="mood-field" style="margin-top:0;"><span>Тревога</span>' +
                        '<select id="mood-anxiety" class="mood-select">' + anxietyOpts + '</select></label>' +
                '</div>' +
                '<button type="button" class="mood-save" data-action="save">Сохранить</button>' +
                '<button type="button" class="mood-save-inline mood-hidden" id="mood-del-today" ' +
                    'data-action="del-today">Удалить запись за сегодня</button>' +
            '</div>' +
        '</div>' +
        '<div class="mood-card" id="mood-last-card"></div>';
    }

    /* Компактная аналитика: среднее за 7 дней и число отметок — одной строкой.
       Большие графики и разбор по-прежнему живут в «Отчётах». */
    function moodAnalyticsIcon() {
        return '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
            '<circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.5"/>' +
            '<circle cx="9" cy="10" r="1" fill="currentColor"/>' +
            '<circle cx="15" cy="10" r="1" fill="currentColor"/>' +
            '<path d="M8 14c1.2 1.4 2.5 2 4 2s2.8-.6 4-2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
            '</svg>';
    }

    function buildLastHtml(log, today) {
        if (!today) today = dateToKey(new Date());
        var a7 = averageOver(log, 7, today);
        var n7 = entriesInWindow(log, 7, today).length;
        var avgTxt = a7 == null ? "—" : fmt1(a7) + " / 10";
        var marksTxt = n7 + " " + pluralRu(n7, "отметка", "отметки", "отметок");
        if (!log.length) {
            return '<div class="mood-head"><span>За 7 дней</span><span>Пусто</span></div>' +
                '<div class="mood-analytics">' +
                    '<span class="ma-ico">' + moodAnalyticsIcon() + '</span>' +
                    '<div class="ma-body">' +
                        '<div class="ma-title">Среднее за 7 дней: <b>' + avgTxt + '</b></div>' +
                        '<div class="ma-sub">Сделай первую отметку — здесь появится среднее и число записей. Больше графиков — в «Отчётах».</div>' +
                    '</div>' +
                '</div>';
        }
        var e = log[log.length - 1];
        var lastNote = e.note ? (e.note.length > 64 ? e.note.slice(0, 64) + "…" : e.note) : "";
        return '<div class="mood-head"><span>Последняя отметка</span><span>' + esc(fmtHuman(e.date)) + '</span></div>' +
            '<div class="mood-analytics">' +
                '<span class="ma-ico">' + moodAnalyticsIcon() + '</span>' +
                '<div class="ma-body">' +
                    '<div class="ma-title">За 7 дней: <b>' + esc(avgTxt) + '</b> · ' + esc(marksTxt) + '</div>' +
                    '<div class="ma-sub">Последняя: <b style="color:var(--vu-amber-hi)">' + esc(e.score) + '/10</b>' +
                        (lastNote ? ' — ' + esc(lastNote) : '') + '</div>' +
                '</div>' +
            '</div>';
    }

    // ================================================================
    // 9. РЕНДЕР СТАТИСТИКИ
    // ================================================================

    function statBox(value, label, sub) {
        return '<div class="mood-stat"><div class="v">' + esc(value) + '</div>' +
            '<div class="k">' + esc(label) + '</div>' +
            (sub ? '<div class="s">' + esc(sub) + '</div>' : '') + '</div>';
    }

    function trendView(tr) {
        if (tr.dir === "up") return { cls: "mood-up", arrow: "▲", label: "РАСТЁТ" };
        if (tr.dir === "down") return { cls: "mood-down", arrow: "▼", label: "ПАДАЕТ" };
        if (tr.dir === "stable") return { cls: "mood-stable", arrow: "▬", label: "СТАБИЛЬНО" };
        return { cls: "mood-unknown", arrow: "◇", label: "МАЛО ДАННЫХ" };
    }

    function buildStatsHtml(log, today) {
        if (!log.length) {
            return '<div class="mood-head"><span>СТАТИСТИКА</span><span>0 ЗАПИСЕЙ</span></div>' +
                '<div class="mood-note">Считать пока нечего. Сделай первую запись, и тут появится динамика за 7, 30 и 90 дней.</div>';
        }
        var a7 = averageOver(log, 7, today);
        var a30 = averageOver(log, 30, today);
        var a90 = averageOver(log, 90, today);
        var n7 = entriesInWindow(log, 7, today).length;
        var n30 = entriesInWindow(log, 30, today).length;
        var n90 = entriesInWindow(log, 90, today).length;
        var bw = bestWorst(log);
        var tr = computeTrend(log, today);
        var streak = longestGoodStreak(log);
        var dist = distribution(log);
        var tv = trendView(tr);

        var html = '<div class="mood-head"><span>СТАТИСТИКА</span><span>' + log.length + ' ' +
            pluralRu(log.length, "ЗАПИСЬ", "ЗАПИСИ", "ЗАПИСЕЙ") + ' // ВСЕГО</span></div>';

        // средние за 7 / 30 / 90
        html += '<div class="mood-stats">' +
            statBox(a7 == null ? "нет" : fmt1(a7), "7 ДНЕЙ", n7 + " " + pluralRu(n7, "день", "дня", "дней")) +
            statBox(a30 == null ? "нет" : fmt1(a30), "30 ДНЕЙ", n30 + " " + pluralRu(n30, "день", "дня", "дней")) +
            statBox(a90 == null ? "нет" : fmt1(a90), "90 ДНЕЙ", n90 + " " + pluralRu(n90, "день", "дня", "дней")) +
            '</div>';

        // тренд
        html += '<div class="mood-trend">' +
            '<span class="arrow ' + tv.cls + '">' + tv.arrow + '</span>' +
            '<span class="lbl ' + tv.cls + '">' + tv.label + '</span>' +
            (tr.delta == null
                ? '<span class="delta">нужны записи за обе недели</span>'
                : '<span class="delta">' + (tr.delta > 0 ? "+" : "") + fmt2(tr.delta) +
                    ' · ' + fmt1(tr.prev) + " → " + fmt1(tr.cur) + '</span>') +
            '</div>';
        html += '<div class="mood-note" style="margin-top:2px;">Тренд: среднее за последние 7 дней минус среднее за 7 до них. ' +
            'Разница меньше 0.5 балла: «стабильно».</div>';

        // лучший / худший день
        if (bw.best) {
            html += '<div style="margin-top:10px;">' +
                '<div class="mood-row"><span>ЛУЧШИЙ ДЕНЬ</span><b style="color:#8fd6b4">' +
                    bw.best.score + '/10 · ' + esc(fmtHuman(bw.best.date)) + '</b></div>' +
                '<div class="mood-row"><span>ХУДШИЙ ДЕНЬ</span><b style="color:var(--danger)">' +
                    bw.worst.score + '/10 · ' + esc(fmtHuman(bw.worst.date)) + '</b></div>' +
                '<div class="mood-row"><span>СЕРИЯ ДНЕЙ С 7+</span><b>' +
                    (streak.length ? streak.length + " " + pluralRu(streak.length, "день", "дня", "дней") +
                        ' (до ' + esc(fmtHuman(streak.end)) + ')' : "нет") + '</b></div>' +
                '</div>';
        }

        // распределение полосами
        var maxN = Math.max(dist.low, dist.mid, dist.high, 1);
        function barRow(cls, label, count) {
            var pct = dist.total ? Math.round((count / maxN) * 100) : 0;
            var share = dist.total ? Math.round((count / dist.total) * 100) : 0;
            return '<div class="mood-dist-row">' +
                '<span class="mood-dist-label">' + esc(label) + '</span>' +
                '<span class="mood-dist-bar"><span class="mood-dist-fill ' + cls + '" ' +
                    'style="width:' + pct + '%"></span></span>' +
                '<span class="mood-dist-val">' + count + ' · ' + share + '%</span>' +
                '</div>';
        }
        html += '<div class="mood-dist">' +
            '<div class="mood-head" style="margin:10px 0 6px;"><span>РАСПРЕДЕЛЕНИЕ</span><span>ВСЕ ЗАПИСИ</span></div>' +
            barRow("mood-low", "1–3 НИЗКОЕ", dist.low) +
            barRow("mood-mid", "4–6 СРЕДНЕЕ", dist.mid) +
            barRow("mood-high", "7–10 ВЫСОКОЕ", dist.high) +
            '</div>';
        return html;
    }

    // ================================================================
    // 10. РЕНДЕР АНАЛИЗА
    // ================================================================

    function insight(text, kind, icon) {
        return '<div class="mood-insight ' + (kind || "") + '">' +
            '<span class="ic">' + (icon || "·") + '</span><span>' + text + '</span></div>';
    }

    /* Все выводы детерминированные: считается только то, что есть в данных.
       Формулировки нейтральные, без медицинских терминов. */
    function buildAnalysisHtml(log, today) {
        var html = '<div class="mood-head"><span>АНАЛИЗ</span><span>ПО ДАННЫМ</span></div>';

        if (!log.length) {
            html += insight("Данных пока нет. Через несколько дней тут появятся наблюдения: динамика, связь со сном.", "dim", "·");
            html += disclaimerHtml();
            return html;
        }
        if (log.length === 1) {
            html += insight('Одна запись: <b>' + log[0].score + '/10</b>, ' + esc(fmtHuman(log[0].date)) +
                '. Для тренда нужно 2–3 дня, продолжай отмечать.', "dim", "·");
            html += disclaimerHtml();
            return html;
        }

        var run = recentRun(log);
        if (run.dir === "up") {
            html += insight('Настроение <b>растёт ' + run.steps + ' ' +
                pluralRu(run.steps, "день", "дня", "дней") + ' подряд</b>.', "good", "▲");
        } else if (run.dir === "down") {
            html += insight('Настроение <b>падает ' + run.steps + ' ' +
                pluralRu(run.steps, "день", "дня", "дней") + ' подряд</b>. Это повод проверить сон и нагрузку.', "warn", "▼");
        } else {
            html += insight("Резких скачков нет, значения держатся ровно.", "", "–");
        }

        // малый разрыв в данных
        var gapDays = daysBetween(log[log.length - 1].date, today);
        if (gapDays != null && gapDays >= 3) {
            html += insight('Последняя запись: ' + gapDays + ' ' + pluralRu(gapDays, "день", "дня", "дней") +
                ' назад. Чем чаще отмечаешь, тем точнее график.', "dim", "·");
        }

        // сильные провалы за 30 дней (оценка 1–3)
        var win30 = entriesInWindow(log, 30, today);
        var dips = win30.filter(function (e) { return e.score <= 3; });
        if (dips.length) {
            var avgDip = mean(dips.map(function (e) { return e.score; }));
            html += insight('Сильных провалов: <b>' + dips.length + '</b> ' +
                pluralRu(dips.length, "день", "дня", "дней") + ' за последние 30 (оценка 1–3, средняя ' +
                fmt1(avgDip) + '). Просто отметки о тяжёлых днях.', "warn", "!");
        } else {
            html += insight("За последние 30 дней оценок ниже 4 не было ни разу.", "good", "✓");
        }

        // средняя энергия / тревога (если заполнены)
        var energies = log.filter(function (e) { return e.energy != null; }).map(function (e) { return e.energy; });
        var anxieties = log.filter(function (e) { return e.anxiety != null; }).map(function (e) { return e.anxiety; });
        if (energies.length >= 3 || anxieties.length >= 3) {
            var parts = [];
            if (energies.length >= 3) parts.push("энергия " + fmt1(mean(energies)) + "/5");
            if (anxieties.length >= 3) parts.push("тревога " + fmt1(mean(anxieties)) + "/5");
            html += insight("Среднее по заполненным отметкам: <b>" + esc(parts.join(" · ")) + "</b>.", "", "≈");
        }

        // ---- связь со сном ----
        var st = app();
        var sleepLog = st && Array.isArray(st.sleepLog) ? st.sleepLog : [];
        var corr = sleepCorrelation(log, sleepLog);
        var sleepy = sleepInsightText(corr);
        var sleepKind = corr.enough ? "" : "dim";
        html += insight("СОН: " + esc(sleepy), sleepKind, "☾");

        html += disclaimerHtml();
        return html;
    }

    function disclaimerHtml() {
        return '<div class="mood-disclaimer">Здесь только наблюдения по твоим записям. ' +
            'Совпадение ещё не причина. И здоровье по таким цифрам не оценивают.</div>';
    }


    // ================================================================
    // 11. ИСТОРИЯ ЗАПИСЕЙ
    // ================================================================

    function buildHistoryHtml(log) {
        var html = '<div class="mood-head"><span>ПОСЛЕДНИЕ ЗАПИСИ</span><span>' +
            (log.length ? Math.min(log.length, 10) + " ИЗ " + log.length : "ПУСТО") + '</span></div>';
        if (!log.length) {
            html += '<div class="mood-note">Пока пусто.</div>';
            return html;
        }
        var recent = log.slice(-10).reverse();   // свежие сверху
        html += recent.map(function (e) {
            var tags = [];
            if (e.energy != null) tags.push("Э " + e.energy + "/5");
            if (e.anxiety != null) tags.push("Т " + e.anxiety + "/5");
            return '<div class="mood-entry">' +
                '<span class="d">' + esc(fmtDayMonth(e.date)) + '</span>' +
                '<span class="sc" style="color:' + scoreColor(e.score) + '">' + e.score + '</span>' +
                '<span class="nt' + (e.note ? "" : " empty") + '">' +
                    (e.note ? esc(e.note) : "без заметки") +
                    (tags.length ? '<div class="tag">' + esc(tags.join(" · ")) + '</div>' : '') +
                '</span>' +
                '<button type="button" class="mood-del" data-action="del" data-date="' + esc(e.date) +
                    '" aria-label="Удалить запись за ' + esc(fmtHuman(e.date)) + '">✕</button>' +
                '</div>';
        }).join("");
        return html;
    }

    // ================================================================
    // 12. ПОЛНЫЙ РЕНДЕР ПАНЕЛИ
    // ================================================================

    var animState = { lastSignature: "" };

    function renderPanel() {
        var panel = document.getElementById("mood-panel");
        if (!panel) return false;
        injectCss();
        // разметка каркаса строится один раз; если её нет — строим
        if (!panel.querySelector("#mood-body")) {
            if (!buildInto(panel)) return false;
        }

        var today = dateToKey(new Date());
        var log = sortedLog();

        var lastCard = document.getElementById("mood-last-card");
        if (lastCard) lastCard.innerHTML = buildLastHtml(log, today);

        // состояние формы
        var keyEl = document.getElementById("mood-today-key");
        if (keyEl) keyEl.textContent = fmtHuman(today);
        var noteEl = document.getElementById("mood-note");
        var todayEntry = entryForDate(today);
        // не перезаписываем то, что пользователь уже печатает
        if (noteEl && document.activeElement !== noteEl) {
            noteEl.value = todayEntry && todayEntry.note ? todayEntry.note : "";
        }
        var energyEl = document.getElementById("mood-energy");
        var anxietyEl = document.getElementById("mood-anxiety");
        if (energyEl && document.activeElement !== energyEl) {
            energyEl.value = todayEntry && todayEntry.energy != null ? String(todayEntry.energy) : "";
        }
        if (anxietyEl && document.activeElement !== anxietyEl) {
            anxietyEl.value = todayEntry && todayEntry.anxiety != null ? String(todayEntry.anxiety) : "";
        }
        var delBtn = document.getElementById("mood-del-today");
        if (delBtn) delBtn.classList.toggle("mood-hidden", !todayEntry);
        updateNoteCounter();
        updateInputState();
        // при перерисовке сбрасываем подсветку шкалы
        draft.score = null;
        var btns = document.querySelectorAll("#mood-scale .mood-scale-btn");
        for (var i = 0; i < btns.length; i++) {
            btns[i].classList.remove("sel");
            btns[i].setAttribute("aria-pressed", "false");
        }
        var hint = document.getElementById("mood-score-hint");
        if (hint) hint.textContent = "Нажми цифру, затем «Сохранить».";
        return true;
    }

    /* Анимация появления линии: перезапускаем stroke-dashoffset через CSS-класс.
       При отключённых эффектах (state.fxEnabled === false) не анимируем. */
    function animateChart(root, entryCount) {
        var st = app();
        var fx = !st || st.fxEnabled !== false;
        var line = root.querySelector(".mood-line");
        var dots = root.querySelectorAll(".mood-point");
        if (!fx) {
            if (line) { line.style.strokeDashoffset = "0"; }
            return;
        }
        if (line) {
            var len = (line.getAttribute("style") || "").match(/stroke-dasharray:(\d+)/);
            if (len) {
                line.style.setProperty("--mood-len", len[1]);
                line.classList.remove("mood-anim");
                // перезапуск анимации: форсируем reflow
                void line.getBoundingClientRect();
                line.classList.add("mood-anim");
            }
        }
        for (var i = 0; i < dots.length; i++) {
            dots[i].classList.add("mood-anim");
            dots[i].style.animationDelay = (0.35 + i * 0.028).toFixed(3) + "s";
        }
    }

    function updateNoteCounter() {
        var noteEl = document.getElementById("mood-note");
        var cnt = document.getElementById("mood-note-count");
        if (!noteEl || !cnt) return;
        var n = String(noteEl.value || "").length;
        cnt.textContent = n + " / " + NOTE_MAX;
        cnt.classList.toggle("warn", n >= NOTE_MAX);
    }

    // ================================================================
    // 13. ВСТРАИВАНИЕ БЛОКА В РАЗДЕЛ «ЗДОРОВЬЕ»
    // ================================================================
    /*
       Панель создаётся ОДИН раз и вставляется ПЕРВЫМ элементом внутрь
       #view-health через insertBefore(panel, section.firstChild).
       Существующая разметка раздела не меняется: мы только добавляем
       свой узел в начало. renderHealth() не переопределяется.
    */
    function buildInto(panel) {
        if (!panel) return false;
        if (panel.querySelector("#mood-body")) return true;
        var body = document.createElement("div");
        body.id = "mood-body";
        body.innerHTML = buildStaticMarkup();
        panel.appendChild(body);
        return true;
    }

    function ensurePanel() {
        try {
            if (typeof document === "undefined" || !document.getElementById) return false;
            var section = document.getElementById("view-health");
            if (!section) return false;
            var existing = document.getElementById("mood-panel");
            if (existing) {
                // панель уже стоит, но могла оказаться вне нужного раздела
                if (existing.parentNode !== section) {
                    try { section.appendChild(existing); } catch (e) {}
                }
                buildInto(existing);
                return true;
            }
            var panel = document.createElement("div");
            panel.id = "mood-panel";
            panel.className = "mood-panel-host";
            buildInto(panel);
            // Панель настроения — в КОНЕЦ раздела: плитки-кнопки (Данные /
            // Сон и давление / Состояние / История) всегда остаются наверху,
            // а текст опросника и аналитика не утягивают их вниз.
            section.appendChild(panel);
            return true;
        } catch (e) {
            return false;
        }
    }

    // ================================================================
    // 14. СОБЫТИЯ (делегирование на панель — без inline-onclick из-за CSP)
    // ================================================================

    function findPanelEl(el) {
        while (el && el !== document.body) {
            if (el.id === "mood-panel") return el;
            el = el.parentNode;
        }
        return null;
    }

    function confirmDialog(msg) {
        try { return typeof window.confirm === "function" ? window.confirm(msg) : true; }
        catch (e) { return false; }
    }

    function onPanelClick(ev) {
        var t = ev.target;
        if (!t || typeof t.getAttribute !== "function") return;
        var action = t.getAttribute("data-action");
        if (!action) {
            // клик по дочернему узлу кнопки (span внутри .mood-big)
            var parent = t.closest ? t.closest("[data-action]") : null;
            if (!parent) return;
            t = parent;
            action = t.getAttribute("data-action");
        }
        var panel = findPanelEl(t);
        if (!panel) return;

        if (action === "big") {
            onBigButton();
        } else if (action === "score") {
            selectScore(parseInt(t.getAttribute("data-score"), 10));
        } else if (action === "save") {
            saveMood();
        } else if (action === "del-today") {
            deleteToday();
        } else if (action === "del") {
            var date = t.getAttribute("data-date") || "";
            deleteEntry(date);
        }
    }

    function onPanelInput(ev) {
        var t = ev.target;
        if (!t || typeof t.getAttribute !== "function") return;
        if (t.id === "mood-note") {
            // жёстко ограничиваем длину и в поле (страховка к maxlength)
            if (String(t.value || "").length > NOTE_MAX) t.value = String(t.value).slice(0, NOTE_MAX);
            updateNoteCounter();
        }
    }

    function deleteToday() {
        var key = dateToKey(new Date());
        if (!entryForDate(key)) { toast("ЗА СЕГОДНЯ ЗАПИСИ НЕТ"); return; }
        if (!confirmDialog("Удалить запись настроения за сегодня?")) return;
        deleteEntry(key);
    }

    function deleteEntry(date) {
        if (!isValidDateKey(date)) return;
        if (!confirmDialog("Удалить запись за " + fmtHuman(date) + "?")) return;
        var ok = removeEntry(date);
        if (!ok) { toast("ТАКОЙ ЗАПИСИ НЕТ"); return; }
        persist();
        try { if (typeof renderAll === "function") renderAll(); } catch (e) {}
        renderPanel();
        if (typeof playGentleError === "function") { try { playGentleError(); } catch (e) {} }
        toast("УДАЛИЛ ЗАПИСЬ");
    }

    var listenersBound = false;
    function bindListeners() {
        var panel = document.getElementById("mood-panel");
        if (!panel || listenersBound) return;
        if (typeof panel.addEventListener !== "function") return;
        panel.addEventListener("click", onPanelClick, false);
        panel.addEventListener("input", onPanelInput, false);
        listenersBound = true;
    }

    // ================================================================
    // 15. ХУКИ: switchView('health') и renderAll()
    // ================================================================
    /*
       switchView и renderAll объявлены как function declarations в основном
       скрипте, поэтому присваивание по имени видит их. Переопределяем НЕ
       renderHealth, а эти две точки входа, и всегда вызываем оригинал:
       поведение приложения не меняется, просто после него обновляется
       наша панель.
    */
    function hookSwitchView() {
        if (typeof switchView !== "function" || switchView.__moodHooked) return false;
        var orig = switchView;
        var wrapped = function (name) {
            var r = orig.apply(this, arguments);
            try {
                if (name === "health" && ensurePanel()) {
                    bindListeners();
                    renderPanel();
                }
            } catch (e) { /* панель не должна ломать навигацию */ }
            return r;
        };
        wrapped.__moodHooked = true;
        wrapped.__orig = orig;
        try {
            switchView = wrapped;
            return true;
        } catch (e) { return false; }
    }

    function hookRenderAll() {
        if (typeof renderAll !== "function" || renderAll.__moodHooked) return false;
        var orig = renderAll;
        var wrapped = function () {
            var r = orig.apply(this, arguments);
            try {
                if (ensurePanel()) { bindListeners(); renderPanel(); }
            } catch (e) { /* см. выше */ }
            return r;
        };
        wrapped.__moodHooked = true;
        wrapped.__orig = orig;
        try {
            renderAll = wrapped;
            return true;
        } catch (e) { return false; }
    }

    // ================================================================
    // 16. ИНИЦИАЛИЗАЦИЯ
    // ================================================================

    function init() {
        try { injectCss(); } catch (e) {}
        try { ensureLog(); } catch (e) {}
        var okHooks = false;
        try { okHooks = hookSwitchView(); } catch (e) {}
        try { hookRenderAll(); } catch (e) {}
        try {
            if (ensurePanel()) { bindListeners(); renderPanel(); }
        } catch (e) {}
        if (!okHooks) {
            // Функции ещё не готовы (или переопределение запрещено) —
            // повторяем попытку после загрузки страницы.
            try {
                if (typeof window.addEventListener === "function") {
                    window.addEventListener("load", function () {
                        try { hookSwitchView(); hookRenderAll(); ensurePanel(); bindListeners(); renderPanel(); } catch (e) {}
                    });
                }
                // и наблюдаем за появлением раздела «Здоровье» в DOM
                if (typeof MutationObserver === "function" && document.documentElement) {
                    var mo = new MutationObserver(function () {
                        if (ensurePanel()) {
                            try { mo.disconnect(); } catch (e) {}
                            bindListeners();
                            try { renderPanel(); } catch (e) {}
                        }
                    });
                    mo.observe(document.documentElement, { childList: true, subtree: true });
                }
            } catch (e) {}
        }
        // Первый рендер мог случиться раньше, чем основной скрипт закончил
        // инициализацию. Ещё один проход отложенно — когда DOM уже готов.
        try {
            if (typeof window.addEventListener === "function") {
                window.addEventListener("load", function () {
                    try { if (ensurePanel()) { bindListeners(); renderPanel(); } } catch (e) {}
                });
            }
        } catch (e) {}
        return true;
    }

    // Публичный API модуля — для других модулей и отладки.
    window.__MOOD = {
        render: function () { try { if (ensurePanel()) { bindListeners(); renderPanel(); } } catch (e) {} },
        addForDate: function (date, score, note, energy, anxiety) {
            var ok = upsertEntry({ date: date, score: score, note: note, energy: energy, anxiety: anxiety });
            if (ok) { persist(); renderPanel(); }
            return ok;
        },
        entries: function () { return sortedLog().slice(); },
        normalizeMood: normalizeMood,
        computeTrend: computeTrend,
        sleepCorrelation: sleepCorrelation
    };

    try { init(); } catch (e) {}

    window.__MODULES = window.__MODULES || {};
    window.__MODULES['mood'] = true;
})();
