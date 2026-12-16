/* =====================================================================
   МОДУЛЬ «ПРИВЫЧКИ» (js/habits.js)
   ---------------------------------------------------------------------
   Что делает:
     * ведёт счётчик отметок за день по каждой привычке (+1 / −1);
     * считает серии дней без превышения лимита (текущая и лучшая);
     * оценивает сэкономленные деньги, если у привычки задана цена единицы;
     * рисует столбики за последние 30 дней (SVG);
     * показывает средние за 7 и 30 дней и тренд.

   Принципы:
     * ВСЕ пользовательские строки выводятся только через escHtml().
       Название привычки вводит пользователь, поэтому без экранирования
       туда можно было бы подставить разметку.
     * Никаких медицинских советов и обещаний: формулировки нейтральные
       и поддерживающие, это просто дневник с цифрами.
     * Модуль не падает при пустом state.habits / state.habitLog —
       старые сохранения просто не содержат этих полей.

   Данные в state:
     state.habits    = [ привычка, ... ]                (не более 50)
     state.habitLog  = [ { date, habitId, count }, ... ] (не более 5000)
   ===================================================================== */
(function () {
    "use strict";

    /* -----------------------------------------------------------------
       КОНСТАНТЫ
       ----------------------------------------------------------------- */

    var MAX_HABITS = 50;          // сколько привычек разрешено держать
    var MAX_LOG = 5000;           // сколько записей лога разрешено держать
    var MAX_NAME = 60;            // длина названия
    var MAX_UNIT = 16;            // длина названия единицы измерения
    var MAX_NOTES = 200;          // длина заметки
    var MAX_COUNT = 1000;         // максимум отметок за день
    var MAX_LIMIT = 1000;         // максимум дневного лимита
    var MAX_COST = 100000;        // максимум цены за единицу (₽)
    var CHART_DAYS = 30;          // длина графика
    var MAX_SERIES_DAYS = 3650;   // предохранитель от бесконечного цикла серий
    var RECENT_LIMIT = 14;        // сколько последних записей показывать в журнале

    var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
    var MONTHS_RU = ["ЯНВ", "ФЕВ", "МАР", "АПР", "МАЙ", "ИЮН",
                     "ИЮЛ", "АВГ", "СЕН", "ОКТ", "НОЯ", "ДЕК"];
    var DAY_MS = 86400000;

    /* Иконки по типу привычки — статичные строки, не из данных пользователя. */
    var ICONS = { bad: "◈", good: "◆" };

    /* Ридеры состояния. Функции index.html к моменту загрузки модуля уже
       определены, но обращаемся к ним через window и с проверкой типа:
       так модуль остаётся работоспособным и в тестовой песочнице. */

    function num(v, fallback, min, max) {
        var n = typeof v === "number" ? v : parseFloat(v);
        if (!isFinite(n)) return fallback;
        return Math.min(max, Math.max(min, n));
    }

    function clampInt(v, min, max) {
        return Math.round(num(v, min, min, max));
    }

    /* Экранирование. Если escHtml из index.html недоступен (тесты),
       используем локальную копию — она экранирует те же символы. */
    function esc(s) {
        var f = (typeof window.escHtml === "function") ? window.escHtml : localEsc;
        return f(s);
    }

    function localEsc(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;")
            .replace(/`/g, "&#96;");
    }

    function toast(msg) {
        if (typeof window.showToast === "function") {
            try { window.showToast(msg); return; } catch (e) { /* игнорируем */ }
        }
        if (window.console && console.log) console.log("[habits] " + msg);
    }

    function click(freq) {
        if (typeof window.playSoftClick === "function") {
            try { window.playSoftClick(freq); } catch (e) { /* звук не критичен */ }
        }
    }

    function save() {
        if (typeof window.saveState === "function") {
            try { window.saveState(); return; } catch (e) { /* игнорируем */ }
        }
    }

    /* -----------------------------------------------------------------
       ДАТЫ
       Модуль хранит дни строкой «YYYY-MM-DD» (как на сервере).
       Все вычисления — в UTC-полуночи: это исключает сдвиг дня
       при переходе на летнее время.
       ----------------------------------------------------------------- */

    function pad2(n) { return (n < 10 ? "0" : "") + n; }

    function dateToKey(d) {
        return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
    }

    /* Ключ сегодняшнего дня по локальному времени пользователя. */
    function todayISO() {
        var now = new Date();
        return now.getFullYear() + "-" + pad2(now.getMonth() + 1) + "-" + pad2(now.getDate());
    }

    /* Строгая проверка даты: формат, существование дня (31.02 отбрасываем),
       разумный диапазон годов. */
    function isDateKey(s) {
        if (typeof s !== "string" || !DATE_RE.test(s)) return false;
        var y = parseInt(s.slice(0, 4), 10);
        var m = parseInt(s.slice(5, 7), 10);
        var d = parseInt(s.slice(8, 10), 10);
        if (y < 1970 || y > 2200) return false;
        if (m < 1 || m > 12) return false;
        if (d < 1 || d > 31) return false;
        var t = Date.UTC(y, m - 1, d);
        var back = new Date(t);
        return back.getUTCFullYear() === y && back.getUTCMonth() === m - 1 && back.getUTCDate() === d;
    }

    function keyToTime(s) {
        return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
    }

    function daysBetween(a, b) {
        return Math.round((keyToTime(b) - keyToTime(a)) / DAY_MS);
    }

    function shiftDay(key, delta) {
        var t = keyToTime(key) + delta * DAY_MS;
        return dateToKey(new Date(t));
    }

    /* «03.12.2026» — для отображения. */
    function humanDate(key) {
        if (!isDateKey(key)) return "нет";
        return key.slice(8, 10) + "." + key.slice(5, 7) + "." + key.slice(0, 4);
    }

    function plural(n, one, few, many) {
        var a = Math.abs(n) % 100;
        var b = a % 10;
        if (a > 10 && a < 20) return many;
        if (b > 1 && b < 5) return few;
        if (b === 1) return one;
        return many;
    }

    function fmtMoney(v) {
        var n = Math.round(v);
        var s = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
        return s + " ₽";
    }

    function fmtNum(v, digits) {
        var n = Number(v);
        if (!isFinite(n)) n = 0;
        var d = typeof digits === "number" ? digits : 1;
        var s = n.toFixed(d);
        // убираем бесполезный «,0»
        if (d > 0) s = s.replace(/\.?0+$/, "");
        return s.replace(".", ",");
    }

    /* -----------------------------------------------------------------
       НОРМАЛИЗАЦИЯ ДАННЫХ
       Всё, что лежит в state, могло прийти из localStorage или с сервера,
       то есть ему нельзя доверять.
       ----------------------------------------------------------------- */

    function normId(raw, used) {
        var id = (typeof raw === "string") ? raw : "";
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || used[id]) {
            var k = 1;
            do {
                id = "hb" + Date.now().toString(36) + k;
                k++;
                // защита от аномального зацикливания (практически невозможно)
                if (k > 100) { id = "hb" + Math.random().toString(36).slice(2, 10); break; }
            } while (used[id]);
        }
        used[id] = true;
        return id;
    }

    function normName(raw) {
        if (typeof raw !== "string") return "";
        return raw.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
    }

    function normUnit(raw) {
        if (typeof raw !== "string") return "";
        return raw.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_UNIT);
    }

    /* null допустим: «лимит не задан», «цена не задана». */
    function normOptNumber(raw, max) {
        if (raw === null || raw === undefined || raw === "") return null;
        var n = typeof raw === "number" ? raw : parseFloat(String(raw).replace(",", "."));
        if (!isFinite(n) || n < 0) return null;
        return Math.min(max, Math.round(n * 100) / 100);
    }

    function normalizeHabits(rawList) {
        var out = [];
        var used = {};
        var list = Array.isArray(rawList) ? rawList : [];
        for (var i = 0; i < list.length && out.length < MAX_HABITS; i++) {
            var h = list[i];
            if (!h || typeof h !== "object" || Array.isArray(h)) continue;
            var name = normName(h.name);
            if (!name) continue;                       // безымянная привычка бесполезна
            var started = isDateKey(h.startedAt) ? h.startedAt : todayISO();
            var quit = isDateKey(h.quitDate) ? h.quitDate : null;
            out.push({
                id: normId(h.id, used),
                name: name,
                kind: h.kind === "good" ? "good" : "bad",
                unit: normUnit(h.unit),
                dailyLimit: normOptNumber(h.dailyLimit, MAX_LIMIT),
                costPerUnit: normOptNumber(h.costPerUnit, MAX_COST),
                startedAt: started,
                quitDate: quit,
                notes: (typeof h.notes === "string")
                    ? h.notes.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, MAX_NOTES)
                    : ""
            });
        }
        return out;
    }

    /* Лог: проверяем всё; дубли «дата + привычка» складываем и ограничиваем
       максимумом за день. Записи удалённых привычек отбрасываем.
       count = 0 означает «без отметок» — такую запись удаляем: она ничего
       не даёт, но тянула бы лимит на 5000 строк и вытесняла историю. */
    function normalizeLog(rawList, habits) {
        var byKey = {};
        var list = Array.isArray(rawList) ? rawList : [];
        var ok = {};
        for (var i = 0; i < habits.length; i++) ok[habits[i].id] = true;
        for (var j = 0; j < list.length && j < MAX_LOG * 2; j++) {
            var e = list[j];
            if (!e || typeof e !== "object" || Array.isArray(e)) continue;
            if (!isDateKey(e.date)) continue;
            if (typeof e.habitId !== "string" || !ok[e.habitId]) continue;
            var c = num(e.count, NaN, 0, MAX_COUNT);
            if (!isFinite(c) || c <= 0) continue;
            var key = e.date + "|" + e.habitId;
            byKey[key] = Math.min(MAX_COUNT, (byKey[key] || 0) + Math.round(c));
        }
        var out = [];
        Object.keys(byKey).forEach(function (key) {
            var parts = key.split("|");
            out.push({ date: parts[0], habitId: parts[1], count: byKey[key] });
        });
        out.sort(function (a, b) {
            if (a.date !== b.date) return a.date < b.date ? -1 : 1;
            return a.habitId < b.habitId ? -1 : (a.habitId > b.habitId ? 1 : 0);
        });
        // при переполнении отбрасываем самые старые записи
        if (out.length > MAX_LOG) out = out.slice(out.length - MAX_LOG);
        return out;
    }

    /* Приводит state к рабочему виду. Возвращает { habits, log }.
       Исходные массивы заменяются нормализованными (это обычные поля state). */
    function normalizeStore() {
        var st = window.state;
        if (!st || typeof st !== "object") return { habits: [], log: [] };
        var habits = normalizeHabits(st.habits);
        var log = normalizeLog(st.habitLog, habits);
        st.habits = habits;
        st.habitLog = log;
        return { habits: habits, log: log };
    }

    /* -----------------------------------------------------------------
       СЧИТАЕМЫЕ ПОКАЗАТЕЛИ
       ----------------------------------------------------------------- */

    /* Карта «дата|habitId» -> count. Дни без записи — это 0 отметок,
       а не пропуск: именно так и трактуется при подсчёте серий. */
    function buildIndex(log) {
        var idx = {};
        for (var i = 0; i < log.length; i++) {
            var e = log[i];
            idx[e.date + "|" + e.habitId] = e.count;
        }
        return idx;
    }

    function countOn(idx, dateKey, habitId) {
        var v = idx[dateKey + "|" + habitId];
        return typeof v === "number" ? v : 0;
    }

    /* Превышен ли лимит в конкретный день.
       Для вредной привычки лимит — «сколько допустимо»; для полезной —
       «сколько нужно набрать», тогда превышение не бывает вовсе. */
    function isOver(h, count) {
        if (h.kind === "good") return false;
        if (h.dailyLimit === null) return false;
        return count > h.dailyLimit;
    }

    /* Срыв в конкретный день — по правилу «дня без превышения»:
       привычка вредная, лимит задан, и отметок больше лимита.
       День без записей считается днём с нулём отметок, то есть НЕ срывом
       (0 не превышает положительный лимит). Трактовка должна совпадать
       с isOver — иначе серия и «дни воздержания» считались бы по-разному.
       Привычка без заданного лимита со срывом не считается: сравнивать
       не с чем. */
    function isSlip(idx, h, dateKey) {
        if (h.kind === "good") return false;
        if (h.dailyLimit === null) return false;
        return countOn(idx, dateKey, h.id) > h.dailyLimit;
    }

    /* Дни воздержания (для денег и «дней без срыва»).
       Начало отсчёта — quitDate, если он задан; иначе день начала
       ведения привычки. Отсчитываем только ЗАВЕРШЁННЫЕ дни: если считать
       и сегодняшний, сумма росла бы даже в момент, когда человек
       только что нажал «+1».
       Срывом считаем и превышение лимита, и любую отметку: если у
       привычки цена, то каждая единица — это потраченные деньги, а не
       только «перебор» сверх допустимого. */
    function abstainDays(idx, h, today) {
        var start = h.quitDate || h.startedAt;
        if (!isDateKey(start)) return 0;
        var span = daysBetween(start, today);        // сегодня - start
        if (span <= 0) return 0;
        // предохранитель: даже при неверной дате цикл конечен
        var limit = Math.min(span, MAX_SERIES_DAYS);
        var ok = 0;
        for (var i = 1; i <= limit; i++) {
            var day = shiftDay(today, -i);           // идём назад от вчера
            if (day < start) break;
            if (countOn(idx, day, h.id) > 0 || isSlip(idx, h, day)) break;
            ok++;
        }
        if (limit < span) {
            // очень длинная история: остаток без поштучного перебора,
            // но без утверждений о днях, которые не проверены
            ok = Math.max(ok, limit);
        }
        return ok;
    }

    /* Средний расход в день до начала воздержания:
       среднее count × costPerUnit по тем дням, когда отметки были. */
    function avgDailyCost(log, h) {
        if (h.costPerUnit === null) return 0;
        var from = h.quitDate || h.startedAt;
        var sum = 0;
        var n = 0;
        for (var i = 0; i < log.length; i++) {
            var e = log[i];
            if (e.habitId !== h.id) continue;
            if (isDateKey(from) && e.date >= from && h.quitDate) continue; // учитываем только «до бросания»
            if (e.count <= 0) continue;
            sum += e.count;
            n++;
        }
        // нет истории — средний расход по лимиту (сколько привычка «стоила»),
        // иначе по нулю: выдумывать цифры нельзя
        var avgCount = n > 0 ? sum / n : (h.dailyLimit !== null ? h.dailyLimit : 0);
        return avgCount * h.costPerUnit;
    }

    function savedMoney(idx, log, h, today) {
        if (h.costPerUnit === null) return { days: 0, money: 0, rate: 0 };
        var dayRate = avgDailyCost(log, h);
        var days = abstainDays(idx, h, today);
        return { days: days, money: Math.round(days * dayRate), rate: dayRate };
    }

    /* Текущая серия дней без превышения лимита.
       Идём от вчера назад по календарю — БЕЗ skip-логики: день без записей
       считается днём с нулём отметок и серию не разрывает (0 не превышает
       лимит). Разрывает только реальное превышение. Сегодняшний день в
       серию не входит, пока он не закончился.
       Отсчёт — от начала ведения привычки: до этой даты отметок не было,
       и засчитывать эти дни как «дни без превышения» было бы ошибкой —
       человек ещё не начал счёт. */
    function currentStreak(idx, h, today) {
        if (h.kind === "good") return 0;
        var from = h.startedAt;
        var n = 0;
        for (var i = 1; i <= MAX_SERIES_DAYS; i++) {
            var day = shiftDay(today, -i);
            if (!isDateKey(from) || day < from) break;
            if (isOver(h, countOn(idx, day, h.id))) break;
            n++;
        }
        return n;
    }

    /* Лучшая серия за всё время: перебираем дни от начала до вчера.
       Количество итераций ограничено сверху (startedAt не раньше 1970-го),
       поэтому бесконечного цикла быть не может. */
    function bestStreak(idx, h, today) {
        if (h.kind === "good") return 0;
        var start = h.startedAt;
        var last = shiftDay(today, -1);
        if (!isDateKey(start) || last < start) return 0;
        var total = Math.min(daysBetween(start, last) + 1, MAX_SERIES_DAYS * 4);
        var best = 0;
        var run = 0;
        for (var i = 0; i < total; i++) {
            var day = shiftDay(start, i);
            if (isOver(h, countOn(idx, day, h.id))) {
                run = 0;
            } else {
                run++;
                if (run > best) best = run;
            }
        }
        return best;
    }

    /* Сумма отметок по всем привычкам за день. */
    function totalOn(idx, habits, dateKey) {
        var s = 0;
        for (var i = 0; i < habits.length; i++) s += countOn(idx, dateKey, habits[i].id);
        return s;
    }

    /* Среднее в день за N последних завершённых дней (сегодня не входит,
       иначе неполный день занижал бы среднее). Плюс тренд: сравнение
       второй и первой половины окна.
       cur — отметки за новую половину окна (ближе к сегодня),
       prev — за старую половину.
       При нечётном окне половины делим так, чтобы новая была не шире
       старой (cur <= prev): иначе «7/2» давало 3 против 4 дней и ровный
       ряд показывал ложное снижение. */
    function windowAverage(idx, habits, today, days) {
        var half = Math.floor(days / 2);
        var curLen = half;                 // новая половина
        var prevLen = days - half;         // старая половина (>= новой)
        var cur = 0;
        var prev = 0;
        for (var i = 1; i <= days; i++) {
            var d = shiftDay(today, -i);
            var v = totalOn(idx, habits, d);
            if (i <= curLen) cur += v; else prev += v;
        }
        var avgCur = curLen > 0 ? cur / curLen : 0;
        var avgPrev = prevLen > 0 ? prev / prevLen : 0;
        return {
            // делим СУММУ ОБЕИХ половин на полное окно
            avg: (cur + prev) / days,
            // сравнение СРЕДНИХ по половинам: + значит отметок стало больше
            trend: (avgCur - avgPrev)
        };
    }

    /* Сводка по одному дню — не даёт графику глотать исключения. */
    function dayTotals(idx, habits, startKey, days) {
        var arr = [];
        for (var i = 0; i < days; i++) {
            var d = shiftDay(startKey, i);
            arr.push({
                date: d,
                count: totalOn(idx, habits, d),
                over: habits.some(function (h) { return isOver(h, countOn(idx, d, h.id)); })
            });
        }
        return arr;
    }

    /* -----------------------------------------------------------------
       МОТИВАЦИЯ
       Фразы детерминированные: только реальные числа из данных.
       Никаких обещаний и медицинских рекомендаций.
       ----------------------------------------------------------------- */

    /* «Что примерно стоит столько же» — просто ориентиры, не рекомендации. */
    function purchaseHint(money) {
        if (money >= 50000) return "хороший ноутбук или поездку";
        if (money >= 20000) return "новый телефон";
        if (money >= 10000) return "небольшое путешествие";
        if (money >= 5000) return "хорошие кроссовки или гарнитуру";
        if (money >= 1000) return "хороший ужин в кафе";
        return "мелкую приятную покупку";
    }

    function buildMotivation(summary) {
        var out = [];
        var h = summary.primary;

        if (!summary.habits.length) {
            out.push("Добавь первую привычку. И начнём считать дни без превышения.");
            return out;
        }
        if (!summary.hasLog) {
            out.push("Отметок пока нет. Отметь день, и появится первая цифра.");
            return out;
        }

        // срыв вчера — важнее похвалы
        if (summary.slipYesterdayName) {
            out.push("Вчера был срыв по «" + summary.slipYesterdayName + "». " +
                     "Сегодня важнее не повторить.");
        }

        if (h && h.currentStreak >= 1) {
            var best = bestStreak(summary.idx, h, summary.today);
            if (h.currentStreak >= best && h.currentStreak > 1) {
                out.push("Серия растёт: " + h.currentStreak + " " +
                         plural(h.currentStreak, "день", "дня", "дней") + ". Так и держи.");
            } else if (h.currentStreak >= 3) {
                out.push("Без превышения по «" + h.name + "»: " + h.currentStreak + " " +
                         plural(h.currentStreak, "день", "дня", "дней") + ". Хорошо идёт.");
            } else {
                out.push("«" + h.name + "»: " + h.currentStreak + " " +
                         plural(h.currentStreak, "день", "дня", "дней") + ". Начало положено.");
            }
        }

        var savedTotal = 0;
        summary.habits.forEach(function (x) { savedTotal += x.saved.money; });
        if (savedTotal > 1000) {
            out.push("Сэкономлено " + fmtMoney(savedTotal) +
                     ". Хватит на " + purchaseHint(savedTotal) + ".");
        } else if (savedTotal > 0) {
            out.push("Сэкономлено " + fmtMoney(savedTotal) + ". Понемногу с каждого дня.");
        }

        if (summary.countsToday === 0 && summary.totalStreak >= 2) {
            out.push("Сегодня ещё ноль отметок. Продли серию, пока день не кончился.");
        }

        if (!out.length) {
            out.push("Отмечай дни: серия и экономия посчитаются сами.");
        }
        return out;
    }

    /* Полная сводка — используется и рендером, и графиком. */
    function computeSummary() {
        var store = normalizeStore();
        var habits = store.habits;
        var log = store.log;
        var today = todayISO();
        var idx = buildIndex(log);

        var rows = habits.map(function (h) {
            return {
                habit: h,
                todayCount: countOn(idx, today, h.id),
                currentStreak: currentStreak(idx, h, today),
                bestStreak: bestStreak(idx, h, today),
                saved: savedMoney(idx, log, h, today)
            };
        });

        var countsToday = 0;
        var savedTotal = 0;
        var slipYesterday = null;
        rows.forEach(function (r) {
            countsToday += r.todayCount;
            savedTotal += r.saved.money;
        });
        // срыв вчера: сообщаем один раз, но называем привычку с самой длинной
        // текущей серией — так фраза относится к самому заметному счёту
        var slipRows = rows.filter(function (r) {
            return isSlip(idx, r.habit, shiftDay(today, -1));
        });
        if (slipRows.length) {
            slipRows.sort(function (a, b) { return b.currentStreak - a.currentStreak; });
            slipYesterday = slipRows[0].habit.name;
        }

        // «Сегодня под контролем» — ни один лимит не превышен прямо сейчас
        var totalStreak = 0;
        if (habits.length) {
            for (var i = 1; i <= MAX_SERIES_DAYS; i++) {
                var d = shiftDay(today, -i);
                var over = habits.some(function (h) { return isOver(h, countOn(idx, d, h.id)); });
                if (over) break;
                totalStreak++;
            }
        }

        // основная привычка — с самой длинной текущей серией (для фраз)
        var primary = null;
        rows.forEach(function (r) {
            if (!primary || r.currentStreak > primary.currentStreak ||
                (r.currentStreak === primary.currentStreak && r.bestStreak > primary.bestStreak)) {
                primary = r;
            }
        });

        var w7 = windowAverage(idx, habits, today, 7);
        var w30 = windowAverage(idx, habits, today, 30);

        return {
            habits: rows,
            log: log,
            idx: idx,
            today: today,
            hasLog: log.length > 0,
            countsToday: countsToday,
            savedTotal: savedTotal,
            totalStreak: totalStreak,
            slipYesterdayName: slipYesterday,
            primary: primary,
            avg7: w7.avg,
            avg30: w30.avg,
            trend7: w7.trend,
            trend30: w30.trend
        };
    }

    /* -----------------------------------------------------------------
       ДЕЙСТВИЯ (вызываются из onclick через window.HABITS_*)
       ----------------------------------------------------------------- */

    function findHabit(id) {
        var store = normalizeStore();
        for (var i = 0; i < store.habits.length; i++) {
            if (store.habits[i].id === id) return { habit: store.habits[i], store: store };
        }
        return null;
    }

    function addToday(habitId, delta) {
        var found = findHabit(habitId);
        if (!found) { toast("Такой привычки уже нет"); return; }
        var st = window.state;
        var today = todayISO();
        var d = num(delta, 1, -MAX_COUNT, MAX_COUNT);
        if (d === 0) return;

        var log = st.habitLog;
        var current = 0;
        for (var i = 0; i < log.length; i++) {
            if (log[i].date === today && log[i].habitId === habitId) {
                current = log[i].count;
                break;
            }
        }
        var next = clampInt(current + d, 0, MAX_COUNT);
        if (next === current) {
            toast(current === 0 ? "Меньше нуля не бывает" : "На сегодня хватит, предел отметок");
            return;
        }

        // дальше работаем с уже нормализованной записью; 0 — запись не нужна
        var replaced = false;
        for (var j = 0; j < log.length; j++) {
            if (log[j].date === today && log[j].habitId === habitId) {
                if (next === 0) {
                    log.splice(j, 1);
                } else {
                    log[j].count = next;
                }
                replaced = true;
                break;
            }
        }
        if (!replaced && next > 0) st.habitLog.push({ date: today, habitId: habitId, count: next });
        if (st.habitLog.length > MAX_LOG) st.habitLog = st.habitLog.slice(st.habitLog.length - MAX_LOG);

        var h = found.habit;
        var wasOver = isOver(h, current);
        var nowOver = isOver(h, next);
        save();
        click(delta > 0 ? 560 : 480);

        if (delta > 0 && nowOver && !wasOver) {
            toast("Лимит «" + h.name + "» превышен. Просто отметка.");
        } else if (h.kind === "bad" && h.dailyLimit !== null && next <= h.dailyLimit && h.dailyLimit > 0 && next === h.dailyLimit) {
            toast("«" + h.name + "»: ровно по лимиту");
        }
        updateDockBadge();
        renderView();
        refreshIfActive();
    }

    function createHabit(form) {
        var st = window.state;
        var store = normalizeStore();
        if (store.habits.length >= MAX_HABITS) {
            toast("Предел: " + MAX_HABITS + " привычек");
            return false;
        }
        var name = normName(form && form.name);
        if (!name) { toast("Дай привычке название"); return false; }

        var used = {};
        store.habits.forEach(function (h) { used[h.id] = true; });
        var habit = {
            id: normId(null, used),
            name: name,
            kind: form && form.kind === "good" ? "good" : "bad",
            unit: normUnit(form && form.unit),
            dailyLimit: normOptNumber(form && form.dailyLimit, MAX_LIMIT),
            costPerUnit: normOptNumber(form && form.costPerUnit, MAX_COST),
            startedAt: todayISO(),
            quitDate: null,
            notes: ""
        };
        st.habits.push(habit);
        save();
        click(620);
        if (typeof window.burstParticles === "function") {
            try { window.burstParticles(); } catch (e) { /* эффект не обязателен */ }
        }
        toast("«" + habit.name + "» в учёте");
        updateDockBadge();
        renderView();
        refreshIfActive();
        return true;
    }

    function removeHabit(habitId) {
        var found = findHabit(habitId);
        if (!found) return;
        var h = found.habit;
        var ask = window.confirm
            ? window.confirm("Удалить «" + h.name + "» вместе с отметками? Отменить не получится.")
            : false;
        if (!ask) return;
        var st = window.state;
        st.habits = st.habits.filter(function (x) { return x.id !== habitId; });
        st.habitLog = st.habitLog.filter(function (e) { return e.habitId !== habitId; });
        save();
        click(400);
        toast("Удалил привычку");
        updateDockBadge();
        renderView();
        refreshIfActive();
    }

    /* Сброс отметок за сегодня (кнопка «сброс дня»). */
    function resetToday(habitId) {
        var found = findHabit(habitId);
        if (!found) return;
        var st = window.state;
        var today = todayISO();
        var before = st.habitLog.length;
        st.habitLog = st.habitLog.filter(function (e) { return !(e.date === today && e.habitId === habitId); });
        if (st.habitLog.length === before) return;
        save();
        click(400);
        toast("Отметки за сегодня стёрты");
        updateDockBadge();
        renderView();
        refreshIfActive();
    }

    /* -----------------------------------------------------------------
       РЕНДЕР
       ----------------------------------------------------------------- */

    function el(id) { return document.getElementById(id); }

    function ensureStyle() {
        if (!document.head || el("habits-css")) return;
        var css = "" +
            "#view-habits .hb-wrap{display:flex;flex-direction:column;gap:10px;}" +
            "#view-habits .hb-card{background:var(--bg-panel-2);border:1px solid var(--line);padding:10px;position:relative;}" +
            "#view-habits .hb-card.hb-over{border-color:var(--danger);}" +
            "#view-habits .hb-top{display:flex;align-items:flex-start;gap:8px;}" +
            "#view-habits .hb-icon{width:26px;height:26px;flex:0 0 26px;display:flex;align-items:center;justify-content:center;" +
            "border:1px solid var(--line-bright);color:var(--amber);font-size:12px;}" +
            "#view-habits .hb-icon.hb-good{color:#8fd6b4;}" +
            "#view-habits .hb-name{flex:1;min-width:0;font-size:11px;font-weight:700;color:var(--text);" +
            "word-break:break-word;line-height:1.35;}" +
            "#view-habits .hb-sub{font-family:var(--u2-sans);font-size:10px;font-weight:400;color:var(--u2-muted);" +
            "letter-spacing:0.01em;text-transform:none;margin-top:2px;}" +
            "#view-habits .hb-count{font-size:18px;font-weight:700;color:var(--amber);line-height:1;text-align:right;}" +
            "#view-habits .hb-count small{font-size:9px;color:var(--u2-muted);display:block;font-weight:400;letter-spacing:0;}" +
            "#view-habits .hb-row{display:flex;gap:6px;margin-top:8px;align-items:center;}" +
            "#view-habits .hb-btn{flex:0 0 auto;background:transparent;border:1px solid var(--line-bright);color:var(--amber);" +
            "font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:700;padding:6px 10px;cursor:pointer;min-width:38px;}" +
            "#view-habits .hb-btn:active{background:rgba(226,190,125,0.14);}" +
            "#view-habits .hb-btn.hb-danger{color:var(--danger);border-color:var(--danger);}" +
            "#view-habits .hb-btn.hb-ghost{color:var(--ash);font-size:9px;min-width:0;padding:6px 8px;}" +
            "#view-habits .hb-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;margin-top:8px;" +
            "border-top:1px solid var(--line);padding-top:8px;}" +
            "#view-habits .hb-stat{text-align:center;padding:0 2px;}" +
            "#view-habits .hb-stat b{display:block;font-size:12px;color:var(--text);font-weight:700;}" +
            "#view-habits .hb-stat span{display:block;font-family:var(--u2-sans);font-size:9px;color:var(--u2-muted);" +
            "letter-spacing:0.01em;text-transform:none;margin-top:2px;line-height:1.25;}" +
            "#view-habits .hb-sum{display:grid;grid-template-columns:repeat(2,1fr);gap:6px;}" +
            "#view-habits .hb-sum-cell{border:1px solid var(--line);background:var(--bg-panel-2);padding:8px;}" +
            "#view-habits .hb-sum-cell b{display:block;font-size:15px;color:var(--amber);font-weight:700;}" +
            "#view-habits .hb-sum-cell span{display:block;font-family:var(--u2-sans);font-size:9.5px;color:var(--u2-muted);" +
            "letter-spacing:0;text-transform:none;margin-top:3px;}" +
            "#view-habits .hb-chart{width:100%;height:120px;display:block;}" +
            "#view-habits .hb-chart rect.hb-bar{fill:var(--amber);opacity:0.85;}" +
            "#view-habits .hb-chart rect.hb-bar.hb-bar-over{fill:var(--danger);opacity:0.9;}" +
            "#view-habits .hb-chart rect.hb-bar.hb-bar-zero{fill:var(--line-bright);opacity:0.5;}" +
            "#view-habits .hb-chart line{stroke:var(--line);stroke-width:0.5;}" +
            "#view-habits .hb-chart text{fill:var(--ash);font-size:6px;font-family:'JetBrains Mono',monospace;}" +
            "#view-habits .hb-form{display:grid;grid-template-columns:1fr 1fr;gap:6px;}" +
            "#view-habits .hb-form label{display:block;font-family:var(--u2-sans);font-size:11px;color:var(--u2-muted);" +
            "letter-spacing:0;text-transform:none;margin-bottom:4px;}" +
            "#view-habits .hb-form input,#view-habits .hb-form select{width:100%;background:var(--bg-panel-2);" +
            "border:1px solid var(--line-bright);color:var(--text);font-family:'JetBrains Mono',monospace;" +
            "font-size:11px;padding:7px;border-radius:0;outline:none;}" +
            "#view-habits .hb-form input:focus,#view-habits .hb-form select:focus{border-color:var(--amber);}" +
            "#view-habits .hb-form .hb-full{grid-column:1 / -1;}" +
            "#view-habits .hb-hint{font-size:8px;color:var(--ash);line-height:1.5;margin-top:6px;}" +
            "#view-habits .hb-motiv{border-left:2px solid var(--amber);padding:2px 0 2px 8px;margin-top:8px;" +
            "font-size:9px;color:var(--text);line-height:1.5;}" +
            "#view-habits .hb-motiv div + div{margin-top:4px;}" +
            "#view-habits .hb-empty{font-size:9px;color:var(--ash);line-height:1.6;padding:6px 0;}" +
            "#view-habits .hb-trend-up{color:var(--amber);}" +
            "#view-habits .hb-trend-down{color:var(--ash);}";
        var style = document.createElement("style");
        style.id = "habits-css";
        style.textContent = css;
        document.head.appendChild(style);
    }

    /* ---- Визуальный слой: тематический SVG (кольцо и галочка) ---- */
    function habitsHeroArt() {
        return '<svg viewBox="0 0 96 96" fill="none" aria-hidden="true">' +
            '<defs>' +
            '<radialGradient id="vuHbGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#e2be7d" stop-opacity=".3"/><stop offset="1" stop-color="#e2be7d" stop-opacity="0"/></radialGradient>' +
            '<linearGradient id="vuHbG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f7e3b6"/><stop offset="1" stop-color="#b8945a"/></linearGradient>' +
            '</defs>' +
            '<circle cx="48" cy="48" r="45" fill="url(#vuHbGlow)"/>' +
            '<circle cx="48" cy="48" r="21" stroke="#e2be7d" stroke-width="1.7"/>' +
            '<circle class="vu-fx-spin" cx="48" cy="48" r="30" stroke="#e2be7d" stroke-opacity=".45" stroke-width="1.2" stroke-dasharray="4 9" stroke-linecap="round"/>' +
            '<path class="vu-fx-check" d="M39 49l6 6 13-14" stroke="url(#vuHbG)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
            '<g class="vu-fx-float"><circle cx="24" cy="27" r="6.5" fill="url(#vuHbG)" opacity=".9"/>' +
            '<path d="M21 27l2.2 2.2 4-4.4" stroke="#14151a" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></g>' +
            '<g class="vu-fx-float2"><circle cx="74" cy="66" r="4.2" fill="#e2be7d" opacity=".65"/>' +
            '<path d="M72 66l1.5 1.5 2.8-3" stroke="#14151a" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></g>' +
            '<path class="vu-fx-draw" d="M20 76c9 4 18 4 27 0" stroke="#7fae87" stroke-width="1.8" stroke-linecap="round" opacity=".85"/>' +
            '</svg>';
    }

    function habitsEmptyArt() {
        return '<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">' +
            '<circle cx="32" cy="32" r="22" stroke="#e2be7d" stroke-opacity=".35" stroke-width="1.2" stroke-dasharray="3 5"/>' +
            '<circle cx="32" cy="32" r="12" stroke="#e2be7d" stroke-width="1.4" opacity=".7"/>' +
            '<path d="M26 32l4 4 8-9" stroke="#f7e3b6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity=".8"/>' +
            '</svg>';
    }

    function ensureView() {
        if (!document.body) return;
        var dock = document.querySelector(".bottom-dock");
        /* Секцию ставим в конец списка вкладок .hud-shell (а не перед первой
           секцией), иначе она оказывалась выше шапки и док-бара. */
        var host = document.querySelector(".hud-shell") || (dock && dock.parentNode) || document.body;

        var section = el("view-habits");
        if (!section) {
            section = document.createElement("section");
            section.id = "view-habits";
            section.className = "view";
            section.innerHTML =
                '<div class="vu-hero vu-hero-habits">' +
                    '<div class="vu-hero-art">' + habitsHeroArt() + '</div>' +
                    '<div class="vu-hero-main">' +
                        '<div class="vu-hero-kicker">Сегодня</div>' +
                        '<div class="vu-hero-big"><span id="hb-hero-marked">0</span>' +
                            '<span id="hb-hero-of">из 0</span><small>отмечено</small></div>' +
                        '<div class="vu-hero-line" id="hb-hero-line">Отмечай привычки — прогресс появится здесь.</div>' +
                        '<div class="vu-hero-chips"><span class="vu-chip" id="hb-hero-series">Серия: 0 дн.</span>' +
                            '<span class="vu-chip" id="hb-hero-count">Отметок сегодня: 0</span></div>' +
                        '<div class="vu-meter"><span class="vu-meter-fill" id="hb-hero-bar" style="width:0%"></span></div>' +
                    '</div>' +
                '</div>' +
                '<div class="t-panel">' +
                    '<div class="vu-sec-head"><h3>Настрой на день</h3>' +
                        '<span class="vu-sec-meta" id="hb-session">Идёт запись</span></div>' +
                    '<div id="hb-motiv"></div>' +
                    '<div class="hb-sum" id="hb-summary"></div>' +
                '</div>' +
                '<div class="t-panel">' +
                    '<div class="vu-sec-head"><h3>Динамика</h3>' +
                        '<span class="vu-sec-meta" id="hb-count-total">0 привычек</span></div>' +
                    '<div id="hb-trend"></div>' +
                '</div>' +
                '<div class="t-panel">' +
                    '<div class="vu-sec-head"><h3>Последние 30 дней</h3>' +
                        '<span class="vu-sec-meta" id="hb-chart-sum">Отметки</span></div>' +
                    '<div id="hb-chart-box"></div>' +
                '</div>' +
                '<div class="t-panel">' +
                    '<div class="vu-sec-head"><h3>Мои привычки</h3>' +
                        '<span class="vu-sec-meta">+1 / −1 за сегодня</span></div>' +
                    '<div class="hb-wrap" id="hb-list"></div>' +
                '</div>' +
                '<div class="t-panel">' +
                    '<div class="vu-sec-head"><h3>Новая привычка</h3>' +
                        '<span class="vu-sec-meta">Макс. 50</span></div>' +
                    '<div class="hb-form" id="hb-form">' +
                        '<div class="hb-full"><label for="hb-f-name">Название</label>' +
                        '<input id="hb-f-name" type="text" maxlength="60" placeholder="Например: перекусы вечером" autocomplete="off"></div>' +
                        '<div><label for="hb-f-kind">Тип</label><select id="hb-f-kind">' +
                        '<option value="bad">Вредная</option><option value="good">Полезная</option></select></div>' +
                        '<div><label for="hb-f-unit">Единица</label>' +
                        '<input id="hb-f-unit" type="text" maxlength="16" placeholder="сигарет, раз, мл" autocomplete="off"></div>' +
                        '<div><label for="hb-f-limit">Лимит в день</label>' +
                        '<input id="hb-f-limit" type="text" inputmode="decimal" maxlength="7" placeholder="пусто: без лимита"></div>' +
                        '<div><label for="hb-f-cost">Цена за единицу, ₽</label>' +
                        '<input id="hb-f-cost" type="text" inputmode="decimal" maxlength="9" placeholder="пусто: не считать"></div>' +
                        '<div class="hb-full"><button class="t-btn t-btn-amber" style="width:100%;" ' +
                        'onclick="HABITS_create()">Добавить привычку</button></div>' +
                    '</div>' +
                    '<div class="hb-hint">Лимит — сколько отметок в день для тебя нормально. ' +
                    'Цена за единицу нужна для расчёта экономии. Это дневник, советов врача тут нет.</div>' +
                '</div>';
            var views = host.querySelectorAll("section.view");
            var lastView = views.length ? views[views.length - 1] : null;
            if (lastView && lastView.parentNode === host) {
                host.insertBefore(section, lastView.nextSibling);
            } else if (host.firstChild) {
                host.insertBefore(section, host.firstChild);
            } else {
                host.appendChild(section);
            }
        }

        if (dock && !dock.querySelector('[data-view="habits"]')) {
            var btn = document.createElement("button");
            btn.className = "dock-btn dock-btn-habits";
            btn.setAttribute("data-view", "habits");
            btn.setAttribute("onclick", "window.switchView ? window.switchView('habits') : null");
            btn.innerHTML = '<span class="dock-num">10</span>ПРИВЫЧКИ';
            dock.appendChild(btn);
        }
    }

    function viewActive() {
        var s = el("view-habits");
        return !!(s && s.classList && s.classList.contains("active"));
    }

    /* Перерисовываемся только если вкладка открыта (или если этого требует
       действие пользователя — тогда вызывается безусловно). */
    function refreshIfActive() {
        if (viewActive()) renderView();
    }

    function habitCardHtml(row) {
        var h = row.habit;
        var unit = h.unit ? " " + h.unit : "";
        var over = isOver(h, row.todayCount);
        var limitTxt = h.dailyLimit === null ? "без лимита" : ("лимит " + fmtNum(h.dailyLimit, 2));
        var kindTxt = h.kind === "good" ? "Полезная" : "Вредная";
        var savedTxt = h.costPerUnit === null
            ? "нет"
            : fmtMoney(row.saved.money);
        var savedSub = h.costPerUnit === null
            ? "нет цены за ед."
            : (row.saved.days + " " + plural(row.saved.days, "день", "дня", "дней") + " возд.");
        var id = esc(h.id);
        var prog = "";
        if (h.dailyLimit !== null && h.dailyLimit > 0) {
            var pct = Math.min(100, Math.round((row.todayCount / h.dailyLimit) * 100));
            prog = '<div class="hb-progress">' +
                '<div class="hb-meter"><span class="hb-meter-fill' + (over ? " is-over" : "") +
                    '" style="width:' + pct + '%"></span></div>' +
                '<span class="hb-progress-txt">' + esc(row.todayCount + " из " + fmtNum(h.dailyLimit, 2)) + '</span>' +
                '</div>';
        }

        return '' +
            '<div class="hb-card' + (over ? " hb-over" : "") + '">' +
                '<div class="hb-top">' +
                    '<div class="hb-icon' + (h.kind === "good" ? " hb-good" : "") + '">' +
                        ICONS[h.kind] + '</div>' +
                    '<div class="hb-name">' + esc(h.name) +
                        '<div class="hb-sub">' + kindTxt + ' · ' + esc(limitTxt) + '</div>' +
                    '</div>' +
                    '<div class="hb-count">' + esc(String(row.todayCount)) +
                        '<small>сегодня' + (unit ? " · " + esc(h.unit) : "") + '</small>' +
                    '</div>' +
                '</div>' +
                prog +
                '<div class="hb-row">' +
                    '<button class="hb-btn" onclick="HABITS_add(\'' + id + '\',-1)" title="минус один">−1</button>' +
                    '<button class="hb-btn" onclick="HABITS_add(\'' + id + '\',1)" title="плюс один">+1</button>' +
                    '<button class="hb-btn hb-ghost" onclick="HABITS_reset(\'' + id + '\')" title="сбросить сегодня">Сброс дня</button>' +
                    '<span style="flex:1"></span>' +
                    '<button class="hb-btn hb-ghost hb-danger" onclick="HABITS_remove(\'' + id + '\')" title="удалить привычку">✕</button>' +
                '</div>' +
                '<div class="hb-stats">' +
                    '<div class="hb-stat"><b>' + esc(String(row.currentStreak)) + '</b><span>дней без срыва</span></div>' +
                    '<div class="hb-stat"><b>' + esc(String(row.bestStreak)) + '</b><span>лучшая серия</span></div>' +
                    '<div class="hb-stat"><b>' + esc(savedTxt) + '</b><span>' + esc(savedSub) + '</span></div>' +
                '</div>' +
            '</div>';
    }

    /* Столбики за 30 дней. Ширина графика фиксирована в viewBox,
       поэтому SVG масштабируется под ширину экрана. */
    function chartHtml(habits, idx, today) {
        // fmtNum() даёт русскую запятую — в атрибутах SVG нужна точка.
        function svgNum(v, digits) { return fmtNum(v, digits).replace(",", "."); }
        var W = 300;
        var H = 110;
        var padB = 14;             // место под подписи дат
        var padT = 6;
        var plotH = H - padB - padT;
        var start = shiftDay(today, -(CHART_DAYS - 1));
        var days = dayTotals(idx, habits, start, CHART_DAYS);
        var max = 0;
        var i;
        for (i = 0; i < days.length; i++) if (days[i].count > max) max = days[i].count;
        var scaleMax = max > 0 ? max : 1;
        var slot = W / CHART_DAYS;
        var barW = Math.max(1.5, slot * 0.62);

        var svg = '<svg class="hb-chart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" ' +
                  'aria-label="Отметки за последние 30 дней">';
        // базовая линия и верхняя граница
        svg += '<line x1="0" y1="' + padT + '" x2="' + W + '" y2="' + padT + '"></line>';
        svg += '<line x1="0" y1="' + (padT + plotH) + '" x2="' + W + '" y2="' + (padT + plotH) + '"></line>';

        for (i = 0; i < days.length; i++) {
            var d = days[i];
            var x = i * slot + (slot - barW) / 2;
            var ratio = d.count / scaleMax;
            var hgt = d.count > 0 ? Math.max(1.5, ratio * plotH) : 0.9;
            var y = padT + plotH - hgt;
            var cls = "hb-bar";
            if (d.count === 0) cls += " hb-bar-zero";
            else if (d.over) cls += " hb-bar-over";
            svg += '<rect class="' + cls + '" rx="1.1" x="' + svgNum(x, 2) + '" y="' + svgNum(y, 2) + '" ' +
                   'width="' + svgNum(barW, 2) + '" height="' + svgNum(hgt, 2) + '"><title>' +
                   esc(humanDate(d.date) + ": " + d.count) + '</title></rect>';
        }

        // подписи: первый, средний и последний день
        var marks = [0, Math.floor(CHART_DAYS / 2), CHART_DAYS - 1];
        for (i = 0; i < marks.length; i++) {
            var md = days[marks[i]];
            var mx = marks[i] * slot + slot / 2;
            var anchor = i === 0 ? "start" : (i === marks.length - 1 ? "end" : "middle");
            svg += '<text x="' + svgNum(mx, 2) + '" y="' + (H - 3) + '" text-anchor="' + anchor + '">' +
                   esc(md.date.slice(8, 10) + "." + md.date.slice(5, 7)) + '</text>';
        }
        svg += '</svg>';

        var total = 0;
        for (i = 0; i < days.length; i++) total += days[i].count;
        var label = max > 0
            ? "максимум за день: " + max + " · всего за 30 дней: " + total
            : "30 дней без отметок";
        return svg + '<div class="hb-hint">' + esc(label) + '</div>';
    }

    function summaryHtml(sum) {
        var overCnt = 0;
        sum.habits.forEach(function (r) { if (isOver(r.habit, r.todayCount)) overCnt++; });
        var cells = [
            { v: String(sum.totalStreak), l: "дней под контролем" },
            { v: fmtMoney(sum.savedTotal), l: "сэкономлено" },
            { v: String(sum.habits.length), l: "привычек в учёте" },
            { v: String(overCnt), l: "превышений сегодня" }
        ];
        return cells.map(function (c) {
            return '<div class="hb-sum-cell"><b>' + esc(c.v) + '</b><span>' + esc(c.l) + '</span></div>';
        }).join("");
    }

    function trendHtml(sum) {
        if (!sum.habits.length) {
            return '<div class="vu-empty vu-empty-sm"><span class="vu-empty-art">' + habitsEmptyArt() + '</span>' +
                '<p>Привычек пока нет. Добавь первую — статистика подтянется сама.</p></div>';
        }
        var best = 0;
        sum.habits.forEach(function (r) { if (r.bestStreak > best) best = r.bestStreak; });
        var trend7 = sum.trend7 > 0.05 ? "Растёт" : (sum.trend7 < -0.05 ? "Снижается" : "Ровно");
        var trendCls = sum.trend7 > 0.05 ? "hb-trend-up" : "hb-trend-down";
        var rows = [
            { k: "Отметок в день · 7 дней", v: fmtNum(sum.avg7, 2) },
            { k: "Отметок в день · 30 дней", v: fmtNum(sum.avg30, 2) },
            { k: "Лучшая серия за всё время", v: asDays(best) },
            { k: "Тренд за 7 дней", v: trend7 }
        ];
        return '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">' +
            rows.map(function (r) {
                var cls = r.k.indexOf("Тренд") === 0 ? trendCls : "";
                return '<div class="hb-stat" style="text-align:left;"><b class="' + cls + '">' + esc(r.v) + '</b>' +
                       '<span>' + esc(r.k) + '</span></div>';
            }).join("") + '</div>';
    }

    function asDays(n) { return n + " " + plural(n, "день", "дня", "дней"); }

    function motivHtml(sum) {
        var lines = buildMotivation(sum);
        return '<div class="hb-motiv">' + lines.map(function (t) { return "<div>" + esc(t) + "</div>"; }).join("") + '</div>';
    }

    function renderView() {
        try {
            // до появления <section id="view-habits"> рендерить некуда
            if (!el("view-habits")) return;
            var sum = computeSummary();
            var motiv = el("hb-motiv");
            if (motiv) motiv.innerHTML = motivHtml(sum);

            var summary = el("hb-summary");
            if (summary) summary.innerHTML = summaryHtml(sum);

            var cnt = el("hb-count-total");
            if (cnt) cnt.textContent = sum.habits.length + " " + plural(sum.habits.length, "привычка", "привычки", "привычек");

            // Компактная аналитика в hero-блоке: «отмечено X из Y / серия».
            var marked = 0;
            var bestCur = 0;
            var bestEver = 0;
            sum.habits.forEach(function (r) {
                if (r.todayCount > 0) marked++;
                if (r.currentStreak > bestCur) bestCur = r.currentStreak;
                if (r.bestStreak > bestEver) bestEver = r.bestStreak;
            });
            var total = sum.habits.length;
            var hm = el("hb-hero-marked");
            if (hm) hm.textContent = String(marked);
            var ho = el("hb-hero-of");
            if (ho) ho.textContent = "из " + total;
            var hl = el("hb-hero-line");
            if (hl) {
                hl.innerHTML = total
                    ? 'Привычек: <b>' + total + '</b> · лучшая серия за всё время: <b>' + bestEver + ' дн.</b>'
                    : 'Пока нет привычек. Добавь первую в форме ниже.';
            }
            var hs = el("hb-hero-series");
            if (hs) hs.textContent = "Серия: " + bestCur + " дн.";
            var hc = el("hb-hero-count");
            if (hc) hc.textContent = "Отметок сегодня: " + sum.countsToday;
            var hb = el("hb-hero-bar");
            if (hb) hb.style.width = total ? Math.min(100, Math.round((marked / total) * 100)) + "%" : "0%";

            var trend = el("hb-trend");
            if (trend) trend.innerHTML = trendHtml(sum);

            var chartBox = el("hb-chart-box");
            if (chartBox) {
                if (sum.habits.length) {
                    chartBox.innerHTML = chartHtml(sum.habits.map(function (r) { return r.habit; }), sum.idx, sum.today);
                    var cs = el("hb-chart-sum");
                    if (cs) {
                        var from = shiftDay(sum.today, -(CHART_DAYS - 1));
                        var dt = dayTotals(sum.idx, sum.habits.map(function (r) { return r.habit; }), from, CHART_DAYS);
                        var totC = 0;
                        dt.forEach(function (x) { totC += x.count; });
                        cs.textContent = "Всего отметок: " + totC;
                    }
                } else {
                    chartBox.innerHTML = '<div class="vu-empty vu-empty-sm"><span class="vu-empty-art">' +
                        habitsEmptyArt() + '</span><p>График появится, когда будет первая привычка.</p></div>';
                    var cs0 = el("hb-chart-sum");
                    if (cs0) cs0.textContent = "Отметки";
                }
            }

            var list = el("hb-list");
            if (list) {
                list.innerHTML = sum.habits.length
                    ? sum.habits.map(habitCardHtml).join("")
                    : '<div class="vu-empty vu-empty-sm"><span class="vu-empty-art">' + habitsEmptyArt() + '</span>' +
                      '<p>Список пуст. Заведи привычку в форме ниже: название, тип, лимит и цена по желанию.</p></div>';
            }
        } catch (e) {
            // Рендер не должен ломать остальное приложение.
            if (window.console && console.warn) console.warn("[habits] ошибка рендера", e);
        }
    }

    /* Счётчик на кнопке в нижнем меню: суммарные отметки за сегодня. */
    function updateDockBadge() {
        try {
            var btn = document.querySelector('.dock-btn[data-view="habits"]');
            if (!btn) return;
            var store = normalizeStore();
            var idx = buildIndex(store.log);
            var n = totalOn(idx, store.habits, todayISO());
            var base = '<span class="dock-num">10</span>ПРИВЫЧКИ';
            btn.innerHTML = n > 0 ? base + '<span style="display:block;font-size:8px;opacity:0.8;">' + n + '</span>' : base;
        } catch (e) { /* не критично */ }
    }

    /* -----------------------------------------------------------------
       ПУБЛИЧНЫЕ ФУНКЦИИ ДЛЯ onclick
       Обработчики в разметке ищут функции в window — объявляем их явно.
       ----------------------------------------------------------------- */

    window.HABITS_create = function () {
        var nameInput = el("hb-f-name");
        var ok = createHabit({
            name: nameInput ? nameInput.value : "",
            kind: (el("hb-f-kind") || {}).value,
            unit: (el("hb-f-unit") || {}).value,
            dailyLimit: (el("hb-f-limit") || {}).value,
            costPerUnit: (el("hb-f-cost") || {}).value
        });
        if (ok) {
            if (nameInput) nameInput.value = "";
            var u = el("hb-f-unit"); if (u) u.value = "";
            var l = el("hb-f-limit"); if (l) l.value = "";
            var c = el("hb-f-cost"); if (c) c.value = "";
        }
    };
    window.HABITS_add = function (id, delta) { addToday(id, delta); };
    window.HABITS_remove = function (id) { removeHabit(id); };
    window.HABITS_reset = function (id) { resetToday(id); };
    window.HABITS_render = function () { renderView(); };
    /* Полная перерисовка: нормализует state, обновляет бейдж в меню и
       рисует вкладку. Вызывается извне (index.html) после загрузки
       данных с сервера — чтобы UI не отставал от данных. */
    window.HABITS_sync = function () { syncView(true); };

    /* Для отладки и возможного использования другими модулями:
       чистая арифметика без DOM. */
    window.HABITS_api = {
        normalizeHabits: normalizeHabits,
        normalizeLog: normalizeLog,
        computeSummary: computeSummary,
        currentStreak: currentStreak,
        bestStreak: bestStreak,
        savedMoney: savedMoney,
        buildMotivation: buildMotivation,
        isDateKey: isDateKey,
        todayISO: todayISO,
        shiftDay: shiftDay
    };

    /* -----------------------------------------------------------------
       ЗАПУСК
       ----------------------------------------------------------------- */

    /* Приводит вкладку привычек в актуальный вид.

       Почему не полагаемся на обёртку window.renderAll: renderAll объявлена
       в index.html как function внутри <script>, и его собственные вызовы
       (loadFromServer, switchView) идут НАПРЯМУЮ в эту функцию, минуя
       window.renderAll. Поэтому обёртка не срабатывала, и после загрузки
       данных с сервера список и графики оставались старыми — данные менялись,
       а UI нет.

       Здесь — самостоятельная перерисовка по требованию: её вызывают
       switchView, переключение видимости, таймер и действия пользователя. */
    function syncView(force) {
        try {
            normalizeStore();
            updateDockBadge();
            if (force || viewActive()) renderView();
        } catch (e) {
            if (window.console && console.warn) console.warn("[habits] syncView", e);
        }
    }

    function boot() {
        try { ensureStyle(); } catch (e) {}
        try { ensureView(); } catch (e) {}
        try { normalizeStore(); } catch (e) {}
        try { updateDockBadge(); } catch (e) {}
        try { renderView(); } catch (e) {}

        // Подписка на переключение вкладок.
        // Обёртка нужна, чтобы при открытии вкладки данные были свежими;
        // сама функция при этом по-прежнему в index.html.
        if (typeof window.switchView === "function") {
            var original = window.switchView;
            window.switchView = function (name) {
                var res = original.apply(this, arguments);
                syncView(name === "habits");
                return res;
            };
        }

        // Плюс обёртка renderAll — на случай, если index.html станет
        // вызывать его через window.renderAll.
        if (typeof window.renderAll === "function") {
            var originalRender = window.renderAll;
            window.renderAll = function () {
                var res = originalRender.apply(this, arguments);
                syncView();
                return res;
            };
        }

        // Клики по док-кнопке «ПРИВЫЧКИ»: index.html в своей switchView
        // снимает .active со всех .view и ставит нужной — но если по каким-то
        // причинам вкладка не открылась, дорисуем её сами.
        document.addEventListener("click", function (ev) {
            try {
                var t = ev && ev.target;
                while (t && t.getAttribute) {
                    if (t.getAttribute("data-view") === "habits") {
                        // даём switchView из index.html отработать первым
                        setTimeout(function () { syncView(true); }, 0);
                        return;
                    }
                    t = t.parentNode;
                }
            } catch (e) {}
        }, true);

        // Периодическая сверка: данные могли измениться без нашего участия
        // (сохранение с другого устройства, возврат на вкладку, смена суток).
        try {
            setInterval(function () {
                if (viewActive()) syncView();
            }, 5000);
        } catch (e) {}

        document.addEventListener("visibilitychange", function () {
            // возвращаемся в приложение на следующий день — старые цифры
            // за «сегодня» уже неверны
            if (!document.hidden) syncView();
        });

        // Вкладку могли открыть до того, как модуль загрузился
        // (или сразу после загрузки данных с сервера).
        syncView();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }

    window.__HABITS = { render: renderView, summary: computeSummary, normalize: normalizeStore };

    window.__MODULES = window.__MODULES || {};
    window.__MODULES['habits'] = true;
})();
