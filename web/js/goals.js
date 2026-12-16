/* =====================================================================
   МОДУЛЬ «ЦЕЛИ» — год / месяц / день.
   =====================================================================
   Подключается загрузчиком APP_MODULES из index.html, поэтому к моменту
   загрузки в глобальном скоупе уже есть: state, saveState(), showToast(),
   escHtml(), todayKey(), switchView(), playSoftClick(), burstParticles().
   Значения «let/const» и «function» из index.html — НЕ свойства window,
   поэтому везде берём их через typeof, а не через window.X.

   Главные правила модуля:
     * любая пользовательская строка (название цели, заметка) попадает
       в innerHTML ТОЛЬКО через escHtml();
     * идентификаторы целей в атрибутах onclick — только через JSON.stringify
       от уже проверенной строки (см. jsStr), не через конкатенацию кавычек;
     * state.goals может отсутствовать (старые сохранения) — модуль сам
       создаёт массив при первом обращении;
     * ни одна функция index.html не является обязательной: если её нет,
       модуль работает дальше (проверки typeof).
   ===================================================================== */
(function () {
    "use strict";

    /* -------- Константы модуля -------- */

    var HORIZONS = ["year", "month", "day"];
    var HORIZON_TITLES = { year: "ГОД", month: "МЕСЯЦ", day: "ДЕНЬ" };
    var HORIZON_HINTS = {
        year: "Куда идём в этом году",
        month: "Шаг внутри года",
        day: "Что делаю сегодня"
    };
    /* Подписи для интерфейса — обычным регистром (HORIZON_TITLES остаётся
       для тостов в верхнем регистре, чтобы не менять их вид). */
    var HORIZON_NAMES = { year: "Год", month: "Месяц", day: "День" };
    var MAX_GOALS = 500;        // предел числа целей (защита от раздувания state)
    var MAX_TITLE = 120;        // предел длины названия
    var MAX_NOTE = 300;         // предел длины заметки
    var MAX_ID = 64;            // предел длины id
    var SVG_R = 16;             // радиус кругового прогресса
    var SVG_C = 2 * Math.PI * SVG_R;  // длина окружности (для stroke-dasharray)
    /* Фильтр списка по горизонту: "all" | "overdue". Не состояние данных,
       а режим просмотра, поэтому в localStorage не пишется. */
    var GOALS_FILTER = { year: "all", month: "all", day: "all" };

    /* -------- Вспомогательные функции -------- */

    /* Экранирование. Используем escHtml() из index.html, если он есть;
       собственный запасной вариант делает ровно то же самое, чтобы модуль
       не сломался, если порядок загрузки когда-нибудь поменяется. */
    function esc(s) {
        if (typeof escHtml === "function") {
            try { return escHtml(s); } catch (e) { /* падаем на собственный вариант */ }
        }
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;")
            .replace(/`/g, "&#96;");
    }

    /* Строка для вставки внутрь JS-литерала в атрибуте onclick.
       В атрибут id попадает уже очищенным (attrId -> только [A-Za-z0-9_-~]),
       поэтому это «вторая линия обороны»: JSON.stringify даёт корректный
       JS-литерал, < > и U+2028/U+2029 заменяем на \u-эскейпы, а кавычки
       для атрибута — в &quot; (браузер декодирует их обратно до "). */
    function jsStr(v) {
        return JSON.stringify(String(v == null ? "" : v))
            .replace(/</g, "\\u003C")
            .replace(/>/g, "\\u003E")
            .replace(/\u2028/g, "\\u2028")
            .replace(/\u2029/g, "\\u2029")
            .replace(/"/g, "&quot;");
    }

    /* Уведомление: showToast() из index.html, если он есть. */
    function toast(msg) {
        if (typeof showToast === "function") {
            try { showToast(msg); return; } catch (e) { /* тихо */ }
        }
    }

    /* Звук клика: playSoftClick() из index.html, если он есть. */
    function click(freq) {
        if (typeof playSoftClick !== "function") return;
        try { playSoftClick(typeof freq === "number" ? freq : 523.25); } catch (e) {}
    }

    /* Сохранение: saveState() в локальный кэш + очередь на сервер. */
    function save() {
        if (typeof saveState === "function") {
            try { saveState(); return; } catch (e) { /* тихо */ }
        }
        // Запасной путь, если saveState() недоступен: хотя бы локально,
        // чтобы данные не потерялись при перезагрузке.
        try {
            if (typeof state === "object" && state) {
                var key = "lifeos_state";
                if (typeof STORAGE_KEY === "string") key = STORAGE_KEY;
                localStorage.setItem(key, JSON.stringify(state));
            }
        } catch (e) {}
    }

    /* Перерисовка всего приложения: renderAll() из index.html, если он есть. */
    function rerenderAll() {
        if (typeof renderAll !== "function") return;
        try { renderAll(); } catch (e) {}
    }

    /* Сегодня в формате 'YYYY-MM-DD' по локальному времени.
       todayKey() из index.html — основной источник; свой расчёт — запасной
       (без toISOString(), который переводит в UTC и может дать вчера). */
    function today() {
        if (typeof todayKey === "function") {
            try {
                var k = todayKey();
                if (typeof k === "string" && /^\d{4}-\d{2}-\d{2}$/.test(k)) return k;
            } catch (e) {}
        }
        var d = new Date();
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    function pad2(n) { return (n < 10 ? "0" : "") + n; }

    /* Текущий месяц 'YYYY-MM'. */
    function thisMonth() { return today().slice(0, 7); }

    /* Сдвиг даты 'YYYY-MM-DD' на n дней (локально, без UTC-сдвигов). */
    function addDaysIso(iso, n) {
        var p = String(iso || "").split("-");
        if (p.length !== 3) return iso;
        var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
        d.setDate(d.getDate() + n);
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    /* Последний день месяца. Месячный дедлайн храним полной датой
       'YYYY-MM-DD' (последний день месяца), а не 'YYYY-MM': штатный
       нормализатор состояния в index.html принимает только полные даты и
       иначе обнулял бы срок месячной цели при перезагрузке. */
    function lastDayIso(v) {
        var m = /^(\d{4})-(\d{2})/.exec(String(v || ""));
        if (!m) return "";
        var y = Number(m[1]), mo = Number(m[2]);
        if (!(mo >= 1 && mo <= 12)) return "";
        var d = new Date(y, mo, 0);
        return y + "-" + pad2(mo) + "-" + pad2(d.getDate());
    }

    /* Срок в человеческом виде: для месяца — «ММ.ГГГГ», иначе ДД.ММ.ГГГГ. */
    function dueRu(due, horizon) {
        var s = String(due || "");
        if (!s) return "без срока";
        if (horizon === "month" && /^\d{4}-\d{2}/.test(s)) return s.slice(5, 7) + "." + s.slice(0, 4);
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.split("-").reverse().join(".");
        return s;
    }

    /* Обрезка строки по числу символов (а не единиц UTF-16 — иначе эмодзи
       может разрезаться посередине). */
    function cut(s, max) {
        var str = String(s == null ? "" : s);
        // Array.from корректно идёт по кодпойнтам
        var chars = Array.from(str);
        if (chars.length <= max) return str;
        return chars.slice(0, max).join("");
    }

    function cleanText(s) { return cut(String(s == null ? "" : s).replace(/\u0000/g, "").trim(), 10000); }

    /* Простой читаемый идентификатор без crypto — нужен только уникальный
       ключ внутри массива, криптостойкость не требуется. */
    function makeId() {
        var rnd = "";
        var alphabet = "0123456789abcdef";
        for (var i = 0; i < 10; i++) rnd += alphabet.charAt(Math.floor(Math.random() * 16));
        return "g" + Date.now().toString(36) + rnd;
    }

    /* -------- Модель и валидация -------- */

    /* Обратное к esc(): браузер HTML-декодирует значение атрибута перед тем,
       как передать его в JS. Для id, содержащего "&amp;" (или "&#39;" и т. п.),
       после экранирования и декода получится ДРУГАЯ строка. Это неизбежно
       для любого экранирования через escHtml, поэтому id при вставке
       в атрибут сводим к «безопасным» символам (см. attrId). */
    function unescapeHtml(s) {
        return String(s == null ? "" : s)
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, "\"")
            .replace(/&#39;/g, "'")
            .replace(/&#96;/g, "`")
            .replace(/&#x27;/gi, "'")
            .replace(/&amp;/g, "&");
    }

    /* id, который гарантированно переживает вставку в HTML-атрибут.
       Символы [a-zA-Z0-9_-] безопасны во всех контекстах (не требуют
       ни HTML-, ни JS-экранирования). Любой другой id заменяем репрезентативной
       меткой "~" + индекс, где "~" невозможно в наших собственных id
       (они всегда начинаются с "g", см. makeId). Метка детерминирована,
       уникальна и коротка; resolveRef() переводит её обратно в настоящий id. */
    function attrId(id, index) {
        var s = String(id == null ? "" : id);
        if (/^[A-Za-z0-9_-]{1,64}$/.test(s)) return s;
        return "~" + index;
    }

    /* Обратный перевод метки из атрибута в настоящий id цели.
       "~N" означает «N-я цель массива» — устойчиво к любым символам в id
       и не даёт подделать ссылку на произвольный id извне. */
    function resolveRef(ref) {
        var s = String(ref == null ? "" : ref);
        var m = /^~(\d{1,6})$/.exec(s);
        if (!m) return s;
        var arr = goalsArr();
        var idx = parseInt(m[1], 10);
        return (idx >= 0 && idx < arr.length) ? String(arr[idx].id) : "";
    }

    /* id, который переживёт вставку в атрибут ЛЮБОЙ разметки (в т.ч. option):
       при выборе option браузер возвращает сам value, а не перерисовывает его,
       поэтому "~N" переводим обратно тем же resolveRef(). */
    function attrRef(id, index) { return attrId(id, index); }

    /* Поиск цели по ссылке из события. Основной путь — точное совпадение
       после resolveRef. Резервный — id мог содержать HTML-сущности, которые
       браузер декодировал; такой случай разрешаем только при однозначности. */
    function lookupGoal(rawId) {
        var arr = goalsArr();
        var id = resolveRef(rawId);
        var i;
        if (!id) return null;
        for (i = 0; i < arr.length; i++) if (String(arr[i].id) === id) return arr[i];

        var de = unescapeHtml(id);
        var hit = null;
        var hits = 0;
        for (i = 0; i < arr.length; i++) {
            if (String(arr[i].id) === de) { hit = arr[i]; hits++; }
        }
        return hits === 1 ? hit : null;
    }

    /* Сравнение массивов целей по значению. Внутри модуля мы НИКОГДА не
       мутируем state.goals на месте (toggle/remove/add заменяют ссылку),
       поэтому если ссылка не изменилась — данные не поменялись, и можно
       безопасно вернуть исходный массив без пересоздания объектов. */
    function sameGoals(a, b) {
        if (a.length !== b.length) return false;
        for (var i = 0; i < a.length; i++) {
            if (a[i].id !== b[i].id || a[i].title !== b[i].title || a[i].horizon !== b[i].horizon
                || a[i].done !== b[i].done || a[i].note !== b[i].note
                || a[i].parentId !== b[i].parentId || a[i].due !== b[i].due
                || a[i].createdAt !== b[i].createdAt) return false;
        }
        return true;
    }

    /* Доступ к state.goals с инициализацией для старых сохранений.
       Через normalizeGoals проходят только данные «снаружи» (старое
       сохранение или ответ сервера), чтобы не дублировать проверки
       на каждый рендер. */
    function goalsArr() {
        if (typeof state !== "object" || state === null) return [];
        if (!Array.isArray(state.goals)) {
            state.goals = [];
            return state.goals;
        }
        var normalized = normalizeGoals(state.goals);
        if (!sameGoals(normalized, state.goals)) state.goals = normalized;
        return state.goals;
    }

    /* Проверка даты горизонта:
         year  -> 'YYYY-MM-DD' (по умолчанию не нужна, допускаем и год 'YYYY')
         month -> 'YYYY-MM'
         day   -> 'YYYY-MM-DD' */
    function validDue(horizon, v) {
        if (v == null || v === "") return "";
        if (typeof v !== "string") return null;
        var s = v.trim();
        if (!s) return "";
        if (horizon === "month") {
            // Принимаем и старый 'YYYY-MM', и полную дату: наружу отдаём
            // последний день месяца, чтобы срок пережил перезагрузку.
            if (/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return lastDayIso(s);
            if (/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(s)) return lastDayIso(s);
            return null;
        }
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (m) {
            var y = +m[1], mo = +m[2], d = +m[3];
            if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
            // Отбрасываем несуществующие даты (31 февраля и т. п.)
            var dt = new Date(y, mo - 1, d);
            if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
            return s;
        }
        if (horizon === "year" && /^\d{4}$/.test(s)) return s;
        return null;
    }

    /* Приведение массива из сохранения к безопасному виду.
       Правила из постановки задачи:
         * записи без title отбрасываются;
         * title обрезается до 120, note — до 300;
         * horizon только из ['year','month','day'];
         * done строго boolean;
         * parentId должен ссылаться на существующий id, иначе null;
         * не более 500 целей.
       Дополнительно: id обязательно непустой и уникальный; недопустимая дата
       не роняет запись, а просто обнуляется (цель важнее, чем её дедлайн). */
    function normalizeGoals(raw) {
        if (!Array.isArray(raw)) return [];
        var seen = Object.create(null);
        var out = [];

        for (var i = 0; i < raw.length && out.length < MAX_GOALS; i++) {
            var it = raw[i];
            if (!it || typeof it !== "object" || Array.isArray(it)) continue;

            if (typeof it.title !== "string") continue;
            var title = cut(it.title, MAX_TITLE).trim();
            if (!title) continue;

            var horizon = HORIZONS.indexOf(it.horizon) >= 0 ? it.horizon : null;
            if (!horizon) continue;

            var id = typeof it.id === "string" ? cut(it.id.trim(), MAX_ID) : "";
            // Пустой или повторный id — генерируем новый: без уникального id
            // нельзя ни переключить, ни удалить цель.
            if (!id || seen[id]) id = makeId();
            if (seen[id]) continue;
            seen[id] = true;

            var due = validDue(horizon, it.due);
            if (due === null) due = "";

            out.push({
                id: id,
                title: title,
                horizon: horizon,
                done: it.done === true,       // строго boolean
                note: typeof it.note === "string" ? cut(it.note, MAX_NOTE) : "",
                parentId: typeof it.parentId === "string" ? cut(it.parentId.trim(), MAX_ID) : null,
                due: due,
                createdAt: typeof it.createdAt === "string" && /^\d{4}-\d{2}-\d{2}T/.test(it.createdAt)
                    ? it.createdAt.slice(0, 32)
                    : new Date().toISOString()
            });
        }

        /* Второй проход по parentId: ссылка должна вести на существующую
           цель и только на цель другого (более крупного) горизонта.
           Иначе — null. */
        var byId = Object.create(null);
        for (var j = 0; j < out.length; j++) byId[out[j].id] = out[j];
        for (var k = 0; k < out.length; k++) {
            var g = out[k];
            if (typeof g.parentId !== "string" || !byId[g.parentId]) {
                g.parentId = null;
                continue;
            }
            if (g.parentId === g.id) { g.parentId = null; continue; }
            var wantParent = expectedParentHorizon(g.horizon);
            if (wantParent && byId[g.parentId].horizon !== wantParent) {
                g.parentId = null;
            }
            // у годовой цели родителя нет вовсе
            if (wantParent === null) g.parentId = null;
        }
        return out;
    }

    /* Какого горизонта должна быть родительская цель. Для года родителя нет. */
    function expectedParentHorizon(horizon) {
        if (horizon === "month") return "year";
        if (horizon === "day") return "month";
        return null;
    }

    /* -------- Операции над целями -------- */

    function findGoal(id) { return lookupGoal(id); }

    /* Цели указанного горизонта. */
    function ofHorizon(h) {
        return goalsArr().filter(function (g) { return g.horizon === h; });
    }

    /* Прогресс: {done, total, pct}. total = 0 — безопасно, pct = 0. */
    function progress(list) {
        var total = list.length;
        var done = 0;
        for (var i = 0; i < total; i++) if (list[i].done) done++;
        var pct = total > 0 ? Math.round((done / total) * 100) : 0;
        return { done: done, total: total, pct: pct };
    }

    /* Просрочена ли цель. Сравниваем как строки: формат YYYY-MM-DD и YYYY-MM
       упорядочивается лексикографически так же, как хронологически.
       Для месячной цели «просрочено» = месяц уже прошёл. */
    function isOverdue(g) {
        if (g.done) return false;
        if (g.horizon === "month") {
            return /^\d{4}-\d{2}/.test(g.due) && g.due.slice(0, 7) < thisMonth();
        }
        return /^\d{4}-\d{2}-\d{2}$/.test(g.due) && g.due < today();
    }

    /* Дочерние цели конкретной цели. */
    function childrenOf(id) {
        return goalsArr().filter(function (g) { return g.parentId === id; });
    }

    /* «Дневных выполнено: X из Y» для месячной (или годовой) цели. */
    function childrenStat(id) {
        var kids = childrenOf(id);
        return progress(kids);
    }

    /* -------- Разметка: стили -------- */

    function injectStyles() {
        if (!document.head) return;
        if (document.getElementById("goals-css")) return;  // не дублируем
        var st = document.createElement("style");
        st.id = "goals-css";
        st.textContent = [
            "#view-goals { padding-bottom: 96px; }",
            ".goals-block { border: 1px solid var(--line-bright); background: var(--bg-panel-2);",
            "  margin-bottom: 14px; padding: 12px; position: relative; font-family: 'JetBrains Mono', monospace; }",
            ".goals-block::before { content: ''; position: absolute; top: -1px; left: -1px;",
            "  width: 12px; height: 12px; border-top: 1px solid var(--amber); border-left: 1px solid var(--amber); }",
            ".goals-head { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }",
            ".goals-ring { flex: 0 0 auto; }",
            ".goals-ring .ring-bg { fill: none; stroke: var(--line); stroke-width: 3; }",
            ".goals-ring .ring-fg { fill: none; stroke: var(--amber); stroke-width: 3;",
            "  transition: stroke-dasharray 0.4s ease; }",
            ".goals-ring .ring-fg.full { stroke: var(--amber-bright); }",
            ".goals-ring text { fill: var(--amber-bright); font-size: 8px; font-weight: 700;",
            "  font-family: 'JetBrains Mono', monospace; text-anchor: middle; }",
            ".goals-head-main { flex: 1 1 auto; min-width: 0; }",
            ".goals-title { font-size: 12px; font-weight: 700; color: var(--amber-bright);",
            "  letter-spacing: 0.14em; }",
            ".goals-sub { font-size: 8px; color: var(--ash); letter-spacing: 0.06em; margin-top: 2px; }",
            ".goals-count { font-size: 9px; color: var(--amber); letter-spacing: 0.08em; white-space: nowrap; }",
            ".goals-list { display: flex; flex-direction: column; gap: 6px; }",
            ".goal-item { border: 1px solid var(--line); border-left: 3px solid var(--line-bright);",
            "  background: rgba(0, 0, 0, 0.22); padding: 8px 9px; transition: border-color 0.15s ease; }",
            ".goal-item.done { border-left-color: var(--amber); opacity: 0.72; }",
            ".goal-item.overdue { border-left-color: var(--danger); }",
            ".goal-row { display: flex; align-items: flex-start; gap: 8px; }",
            ".goal-check { flex: 0 0 auto; width: 16px; height: 16px; margin-top: 1px;",
            "  accent-color: var(--amber); cursor: pointer; }",
            ".goal-main { flex: 1 1 auto; min-width: 0; }",
            ".goal-name { font-size: 11px; color: var(--text); line-height: 1.35; word-break: break-word; }",
            ".goal-item.done .goal-name { color: var(--ash); text-decoration: line-through; }",
            ".goal-note { font-size: 9px; color: var(--ash); line-height: 1.4; margin-top: 3px;",
            "  word-break: break-word; white-space: pre-wrap; }",
            ".goal-meta { display: flex; flex-wrap: wrap; gap: 8px; align-items: center;",
            "  margin-top: 4px; font-size: 8px; color: var(--ash); letter-spacing: 0.06em; }",
            ".goal-due { color: var(--ash); }",
            ".goal-overdue-tag { color: var(--danger); font-weight: 700; letter-spacing: 0.1em; }",
            ".goal-kids { color: var(--amber); }",
            ".goal-del { flex: 0 0 auto; background: transparent; border: 1px solid var(--line-bright);",
            "  color: var(--ash); font-family: 'JetBrains Mono', monospace; font-size: 10px;",
            "  line-height: 1; padding: 3px 6px; cursor: pointer; }",
            ".goal-del:hover { color: var(--danger); border-color: var(--danger); }",
            ".goals-empty { font-size: 9px; color: var(--ash); letter-spacing: 0.06em;",
            "  padding: 8px 2px; border: 1px dashed var(--line); text-align: center; }",
            ".goals-form { display: flex; flex-direction: column; gap: 8px; margin-top: 12px;",
            "  padding-top: 10px; border-top: 1px solid var(--line); }",
            ".goals-form-row { display: flex; gap: 8px; flex-wrap: wrap; }",
            ".goals-form-row > label { flex: 1 1 130px; min-width: 0; }",
            ".goals-form .fld { display: flex; flex-direction: column; gap: 4px; }",
            ".goals-form .fld > span { font-size: 8px; color: var(--ash); letter-spacing: 0.08em; }",
            ".goals-form .t-input { width: 100%; box-sizing: border-box; margin-top: 0;",
            "  background: #08080a; border: 1px solid var(--line-bright); color: var(--text);",
            "  font-family: 'JetBrains Mono', monospace; font-size: 10px; padding: 6px 8px; outline: none; }",
            ".goals-form .t-input:focus { border-color: var(--amber); }",
            ".goals-form select.t-input { appearance: none; -webkit-appearance: none; }",
            ".goals-submit { background: transparent; border: 1px solid var(--amber); color: var(--amber);",
            "  font-family: 'JetBrains Mono', monospace; font-size: 10px; font-weight: 700;",
            "  padding: 7px 12px; letter-spacing: 0.1em; cursor: pointer; width: 100%; }",
            ".goals-submit:hover { background: var(--amber); color: #0b0b0d; }",
            ".goals-hint { font-size: 8px; color: var(--ash); letter-spacing: 0.04em; line-height: 1.5; }",
            ".goals-filters { display: flex; gap: 6px; margin: 0 0 8px; flex-wrap: wrap; }",
            ".goals-filter { background: transparent; border: 1px solid var(--line-bright);",
            "  color: var(--ash); font-family: 'JetBrains Mono', monospace; font-size: 8px;",
            "  letter-spacing: 0.1em; padding: 4px 8px; cursor: pointer; transition: border-color 0.15s ease; }",
            ".goals-filter:hover { border-color: var(--amber); color: var(--amber-bright); }",
            ".goals-filter.on { border-color: var(--amber); color: var(--amber-bright);",
            "  background: rgba(226, 190, 125, 0.07); }",
            ".goals-filter.danger { color: var(--danger); }",
            ".goals-filter.on.danger { border-color: var(--danger); color: var(--danger);",
            "  background: rgba(217, 107, 67, 0.08); }",
            ".goals-group { font-size: 8px; font-weight: 700; letter-spacing: 0.14em;",
            "  color: var(--ash); margin: 2px 0 2px; padding-bottom: 4px;",
            "  border-bottom: 1px solid var(--line); }",
            ".goals-group.danger { color: var(--danger); border-bottom-color: rgba(217, 107, 67, 0.45); }",
            ".goal-acts { display: flex; gap: 6px; margin-top: 7px; flex-wrap: wrap; }",
            ".goal-act { background: transparent; border: 1px solid var(--line-bright);",
            "  color: var(--ash); font-family: 'JetBrains Mono', monospace; font-size: 8px;",
            "  letter-spacing: 0.08em; padding: 4px 7px; cursor: pointer; }",
            ".goal-act:hover { border-color: var(--amber); color: var(--amber-bright); }",
            ".goal-act.goal-extend { color: var(--amber); border-color: var(--amber-dim); }",
            ".goal-act.goal-close:hover { border-color: var(--danger); color: var(--danger); }",
            "@media (max-width: 380px) { .goals-head { gap: 8px; } }"
        ].join("\n");
        document.head.appendChild(st);
    }

    /* -------- Разметка: секция и кнопка док-бара -------- */

    /* ---- Визуальный слой: тематические SVG (мишень с флажком) ---- */
    function goalsHeroArt() {
        return '<svg viewBox="0 0 96 96" fill="none" aria-hidden="true">' +
            '<defs>' +
            '<radialGradient id="vuGoalsGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#e2be7d" stop-opacity=".3"/><stop offset="1" stop-color="#e2be7d" stop-opacity="0"/></radialGradient>' +
            '<linearGradient id="vuGoalsG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f7e3b6"/><stop offset="1" stop-color="#b8945a"/></linearGradient>' +
            '</defs>' +
            '<circle cx="48" cy="48" r="45" fill="url(#vuGoalsGlow)"/>' +
            '<circle class="vu-fx-pulse" cx="48" cy="48" r="35" stroke="#e2be7d" stroke-opacity=".25" stroke-width="1" stroke-dasharray="3 5"/>' +
            '<circle cx="44" cy="46" r="21" stroke="#e2be7d" stroke-width="1.7"/>' +
            '<circle cx="44" cy="46" r="13" stroke="#e2be7d" stroke-opacity=".6" stroke-width="1.4"/>' +
            '<circle cx="44" cy="46" r="5" fill="url(#vuGoalsG)"/>' +
            '<g class="vu-fx-float"><path d="M44 46l19-19" stroke="#e2be7d" stroke-width="1.6" stroke-linecap="round"/>' +
            '<path d="M63 27V16l9 4-9 4" fill="#e2be7d" fill-opacity=".25" stroke="#e2be7d" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/></g>' +
            '<path class="vu-fx-draw" d="M18 74l10-5 8 2 10-6 10 1 14-9" stroke="#7fae87" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>' +
            '<circle class="vu-fx-float2" cx="80" cy="58" r="2" fill="#f7e3b6"/>' +
            '<circle class="vu-fx-float" cx="16" cy="28" r="1.6" fill="#e2be7d" opacity=".7"/>' +
            '</svg>';
    }

    function goalsEmptyArt() {
        return '<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">' +
            '<circle cx="32" cy="30" r="20" stroke="#e2be7d" stroke-opacity=".35" stroke-width="1.2" stroke-dasharray="3 5"/>' +
            '<circle cx="32" cy="30" r="11" stroke="#e2be7d" stroke-width="1.4" opacity=".75"/>' +
            '<circle cx="32" cy="30" r="4" fill="#f7e3b6" opacity=".7"/>' +
            '<path d="M32 30l12-12M44 18v-7l6 3-6 3" stroke="#e2be7d" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" opacity=".65"/>' +
            '</svg>';
    }

    function goalsHeroHtml() {
        return '<div class="vu-hero vu-hero-goals">' +
            '<div class="vu-hero-art">' + goalsHeroArt() + '</div>' +
            '<div class="vu-hero-main">' +
            '<div class="vu-hero-kicker">Твой прогресс</div>' +
            '<div class="vu-hero-big"><span id="goals-summary">0 / 0</span><small>выполнено</small></div>' +
            '<div class="vu-hero-line">Год — направление, месяц — шаг, день — конкретное действие.</div>' +
            '<div class="vu-hero-chips"><span class="vu-chip" id="vu-goals-chip">Выполнено 0%</span>' +
            '<span class="vu-chip" id="vu-goals-chip-note">Цели — на сервере</span></div>' +
            '<div class="vu-meter"><span class="vu-meter-fill" id="vu-goals-bar" style="width:0%"></span></div>' +
            '</div>' +
            '</div>';
    }

    function buildSection() {
        return ""
            + goalsHeroHtml()
            /* Форма добавления — одна на все горизонты: поле «Горизонт»
               переключает, какой блок будет заполнен, и какие списки
               родителей показываются (год — родителя нет). */
            + '<div class="goals-block" data-goals-form>'
            + '  <div class="goals-head">'
            + '    <div class="goals-head-main">'
            + '      <div class="goals-title">Новая цель</div>'
            + '      <div class="goals-sub">Название до 120 символов, заметка до 300</div>'
            + '    </div>'
            + '  </div>'
            + '  <div class="goals-form">'
            + '    <label class="fld"><span>Название</span>'
            + '      <input id="goal-title" class="t-input" type="text" maxlength="120" autocomplete="off"'
            + '             placeholder="например: сдать сессию без пересдач"></label>'
            + '    <div class="goals-form-row">'
            + '      <label class="fld"><span>Горизонт</span>'
            + '        <select id="goal-horizon" class="t-input" onchange="GoalsModule.onHorizonChange()">'
            + '          <option value="year">Год</option>'
            + '          <option value="month">Месяц</option>'
            + '          <option value="day">День</option>'
            + '        </select></label>'
            + '      <label class="fld"><span id="goal-due-label">Срок</span>'
            + '        <input id="goal-due" class="t-input" type="date"></label>'
            + '    </div>'
            + '    <label class="fld" id="goal-parent-wrap"><span id="goal-parent-label">Родительская цель года</span>'
            + '      <select id="goal-parent" class="t-input"></select></label>'
            + '    <label class="fld"><span>Заметка (необязательно)</span>'
            + '      <input id="goal-note" class="t-input" type="text" maxlength="300" autocomplete="off"'
            + '             placeholder="как пойму, что цель выполнена"></label>'
            + '    <button class="goals-submit" onclick="GoalsModule.addFromForm()">Добавить</button>'
            + '    <div class="goals-hint">Месячные и дневные цели можно привязать к цели выше. Прогресс считается по всем целям и хранится на сервере.</div>'
            + '  </div>'
            + '</div>'
            /* Три блока горизонтов. Содержимое (списки и счётчики)
               перерисовывает renderGoals(). */
            + horizonBlockMarkup("year")
            + horizonBlockMarkup("month")
            + horizonBlockMarkup("day");
    }

    function horizonBlockMarkup(h) {
        var t = HORIZON_NAMES[h];
        return ""
            + '<div class="goals-block" id="goals-block-' + h + '" data-horizon="' + h + '">'
            + '  <div class="goals-head">'
            + '    <div id="goals-ring-' + h + '" class="goals-ring"></div>'
            + '    <div class="goals-head-main">'
            + '      <div class="goals-title">' + t + '</div>'
            + '      <div class="goals-sub">' + HORIZON_HINTS[h] + '</div>'
            + '    </div>'
            + '    <div class="goals-count" id="goals-count-' + h + '">0 / 0</div>'
            + '  </div>'
            + '  <div class="goals-list" id="goals-list-' + h + '"></div>'
            + '</div>';
    }

    /* Секция вставляется после последней существующей секции view-*,
       чтобы порядок и стили совпали с остальными вкладками.
       Ничего вне модуля не меняем, кроме добавления своих узлов. */
    function injectSection() {
        if (!document.body) return null;
        var existing = document.getElementById("view-goals");
        if (existing) return existing;

        var sec = document.createElement("section");
        sec.id = "view-goals";
        sec.className = "view";
        sec.innerHTML = buildSection();

        var views = document.querySelectorAll("section.view");
        var last = views.length ? views[views.length - 1] : null;
        if (last && last.parentNode) {
            last.parentNode.insertBefore(sec, last.nextSibling);
        } else {
            document.body.insertBefore(sec, document.body.firstChild);
        }
        return sec;
    }

    /* Кнопка «08 ЦЕЛИ» в нижнем доке.
       Если док-бара на странице нет (урезанный DOM, тестовая песочница) —
       вкладка всё равно доступна через switchView('goals'). */
    function injectDockButton() {
        var dock = document.querySelector(".bottom-dock");
        if (!dock) return false;
        var existingBtns = dock.querySelectorAll ? dock.querySelectorAll(".dock-btn") : [];
        var already = Array.prototype.some.call(existingBtns, function (b) {
            return b && b.getAttribute && b.getAttribute("data-view") === "goals";
        });
        if (already) return true;
        var btn = document.createElement("button");
        btn.className = "dock-btn";
        btn.setAttribute("data-view", "goals");
        btn.setAttribute("onclick", "switchView('goals')");
        btn.innerHTML = '<span class="dock-num">08</span>ЦЕЛИ';
        dock.appendChild(btn);
        return true;
    }

    /* -------- Рендер -------- */

    /* Круговой прогресс: SVG circle со stroke-dasharray. */
    function ringMarkup(st) {
        var size = SVG_R * 2 + 8;
        var c = size / 2;
        var filled = st.total > 0 ? (SVG_C * st.pct) / 100 : 0;
        var dash = filled.toFixed(2) + " " + (SVG_C - filled).toFixed(2);
        return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + " " + size + '"'
            + ' role="img" aria-label="выполнено ' + st.pct + '%">'
            + '<circle class="ring-bg" cx="' + c + '" cy="' + c + '" r="' + SVG_R + '"></circle>'
            + '<circle class="ring-fg' + (st.total > 0 && st.done === st.total ? " full" : "") + '"'
            + ' cx="' + c + '" cy="' + c + '" r="' + SVG_R + '"'
            + ' stroke-dasharray="' + dash + '"'
            + ' transform="rotate(-90 ' + c + " " + c + ')"></circle>'
            + '<text x="' + c + '" y="' + (c + 3) + '">' + st.pct + '</text>'
            + '</svg>';
    }

    /* Подпись срока. Для года допустим и просто год. */
    function dueLabel(g) {
        if (!g.due) return "";
        if (g.horizon === "month") {
            var parts = g.due.slice(0, 7).split("-");
            return "Срок: " + parts[1] + "." + parts[0];
        }
        return "Срок: " + g.due.split("-").reverse().join(".");
    }

    /* Разметка одной цели. ВСЕ пользовательские строки — через esc().
       id в data-id и в аргументах onclick — только безопасные символы
       (attrId), поэтому экранирование здесь носит чисто защитный характер. */
    function goalItemMarkup(g, index) {
        var cls = "goal-item";
        if (g.done) cls += " done";
        var overdue = isOverdue(g);
        if (overdue) cls += " overdue";
        var aid = attrId(g.id, index);

        var parts = [];
        parts.push('<div class="' + cls + '" data-id="' + esc(aid) + '">');
        parts.push('<div class="goal-row">');
        parts.push('<input class="goal-check" type="checkbox"'
            + (g.done ? " checked" : "")
            + ' aria-label="цель выполнена"'
            + ' onclick="GoalsModule.toggle(' + jsStr(aid) + ')">');
        parts.push('<div class="goal-main">');
        parts.push('<div class="goal-name">' + esc(g.title) + '</div>');
        if (g.note) parts.push('<div class="goal-note">' + esc(g.note) + '</div>');

        var meta = [];
        if (g.due) meta.push('<span class="goal-due">' + esc(dueLabel(g)) + '</span>');
        if (overdue) meta.push('<span class="goal-overdue-tag">Просрочено</span>');
        if (g.parentId) {
            var parent = findGoal(g.parentId);
            if (parent) meta.push('<span>' + esc("Внутри: " + parent.title) + '</span>');
        }
        if (g.horizon === "year" || g.horizon === "month") {
            var kids = childrenStat(g.id);
            if (kids.total > 0) {
                var word = g.horizon === "year" ? "месячных" : "дневных";
                meta.push('<span class="goal-kids">'
                    + esc(word + " выполнено: " + kids.done + " из " + kids.total)
                    + "</span>");
            }
        }
        if (meta.length) parts.push('<div class="goal-meta">' + meta.join("") + "</div>");

        /* Просроченная цель не исчезает и не закрывается сама: у неё есть
           два явных действия — продлить срок на неделю или закрыть. */
        if (overdue) {
            parts.push('<div class="goal-acts">'
                + '<button class="goal-act goal-extend" onclick="GoalsModule.extend(' + jsStr(aid) + ')">'
                + 'Продлить на неделю</button>'
                + '<button class="goal-act goal-close" onclick="GoalsModule.close(' + jsStr(aid) + ')">'
                + 'Закрыть</button>'
                + "</div>");
        }

        parts.push("</div>");
        parts.push('<button class="goal-del" title="Удалить цель" aria-label="удалить"'
            + ' onclick="GoalsModule.remove(' + jsStr(aid) + ')">&#215;</button>');
        parts.push("</div>");
        parts.push("</div>");
        return parts.join("");
    }

    /* Переключатель режима списка: все цели или только просроченные.
       Режим — часть разметки, поэтому он виден и после перерисовки. */
    function filterRow(h, total, overdueN) {
        var mode = GOALS_FILTER[h] === "overdue" ? "overdue" : "all";
        return '<div class="goals-filters" id="goals-filters-' + h + '">'
            + '<button class="goals-filter' + (mode === "all" ? " on" : "") + '"'
            + ' onclick="GoalsModule.setFilter(\'' + h + '\',\'all\')">Все · ' + total + "</button>"
            + '<button class="goals-filter' + (mode === "overdue" ? " on danger" : "") + '"'
            + ' onclick="GoalsModule.setFilter(\'' + h + '\',\'overdue\')">Просрочено · ' + overdueN + "</button>"
            + "</div>";
    }

    /* Список целей горизонта. Пустое состояние — отдельный безопасный блок.
       Просроченные идут отдельной группой сверху: цель не теряется, но
       её видно и можно продлить или закрыть. */
    function renderHorizon(h) {
        var listEl = document.getElementById("goals-list-" + h);
        var ringEl = document.getElementById("goals-ring-" + h);
        var countEl = document.getElementById("goals-count-" + h);
        if (!listEl) return;

        var list = ofHorizon(h);
        /* Индекс цели в общем state.goals нужен для безопасной метки в атрибутах
           (attrId): порядок после сортировки ниже сохранить нельзя. */
        var allGoals = goalsArr();
        var mode = GOALS_FILTER[h] === "overdue" ? "overdue" : "all";

        var overdueList = [];
        var actual = [];
        for (var q = 0; q < list.length; q++) {
            if (isOverdue(list[q])) overdueList.push(list[q]); else actual.push(list[q]);
        }

        /* Порядок: сначала незавершённые, затем выполненные; внутри —
           ближайший срок выше. Без due — в конце. */
        var byDue = function (a, b) {
            if (a.done !== b.done) return a.done ? 1 : -1;
            if (!a.due && !b.due) return 0;
            if (!a.due) return 1;
            if (!b.due) return -1;
            return a.due < b.due ? -1 : (a.due > b.due ? 1 : 0);
        };
        actual.sort(byDue);
        overdueList.sort(byDue);

        var st = progress(list);
        if (ringEl) ringEl.innerHTML = ringMarkup(st);
        if (countEl) {
            var overdueN = overdueList.length;
            countEl.textContent = st.done + " / " + st.total + (overdueN ? " · " + overdueN + " просроч." : "");
            countEl.style.color = overdueN ? "var(--danger)" : "var(--amber)";
        }

        var html = filterRow(h, list.length, overdueList.length);
        if (!list.length) {
            listEl.innerHTML = html + '<div class="vu-empty vu-empty-sm"><span class="vu-empty-art">' + goalsEmptyArt() +
                '</span><p>' + esc(HORIZON_NAMES[h] + " пока без целей. Добавь первую — она появится здесь.") + '</p></div>';
            return;
        }

        if (mode === "overdue") {
            if (!overdueList.length) {
                html += '<div class="vu-empty vu-empty-sm"><span class="vu-empty-art">' + goalsEmptyArt() +
                    '</span><p>Просроченных целей нет — всё идёт по плану.</p></div>';
            } else {
                html += '<div class="goals-group">Просрочено · ' + overdueList.length + '</div>';
                for (var o = 0; o < overdueList.length; o++) {
                    html += goalItemMarkup(overdueList[o], allGoals.indexOf(overdueList[o]));
                }
            }
            listEl.innerHTML = html;
            return;
        }

        if (overdueList.length) {
            html += '<div class="goals-group danger">Просрочено · ' + overdueList.length + '</div>';
            for (var i2 = 0; i2 < overdueList.length; i2++) {
                html += goalItemMarkup(overdueList[i2], allGoals.indexOf(overdueList[i2]));
            }
            if (actual.length) html += '<div class="goals-group">Остальные · ' + actual.length + '</div>';
        }
        for (var j = 0; j < actual.length; j++) {
            // Индекс цели НЕ в этом списке, а в общем state.goals:
            // метка "~N" в атрибутах обязана давать настоящий id (см. resolveRef).
            var gi = allGoals.indexOf(actual[j]);
            html += goalItemMarkup(actual[j], gi);
        }
        listEl.innerHTML = html;
    }

    /* Родительские списки в форме: для месяца — годовые цели,
       для дня — месячные. Заполняются только при открытии формы. */
    function renderParentOptions() {
        var sel = document.getElementById("goal-parent");
        var wrap = document.getElementById("goal-parent-wrap");
        var label = document.getElementById("goal-parent-label");
        var hz = document.getElementById("goal-horizon");
        if (!sel || !wrap || !label || !hz) return;

        var horizon = HORIZONS.indexOf(hz.value) >= 0 ? hz.value : "year";
        var parentHz = expectedParentHorizon(horizon);

        if (!parentHz) {
            // У годовой цели родителя нет — скрываем селект.
            wrap.style.display = "none";
            sel.innerHTML = "";
            return;
        }

        wrap.style.display = "";
        label.textContent = parentHz === "year" ? "Родительская цель года" : "Родительская цель месяца";

        // Сохраняем выбор, если список перерисовывается.
        var prev = sel.value;
        var parents = ofHorizon(parentHz);
        var allGoals = goalsArr();
        var html = '<option value="">без родителя</option>';
        for (var i = 0; i < parents.length; i++) {
            var p = parents[i];
            // value — безопасная ссылка (attrRef): addFromForm() переводит её
            // обратно в настоящий id через findGoal() -> resolveRef().
            html += '<option value="' + esc(attrRef(p.id, allGoals.indexOf(p))) + '">'
                + esc(p.title.length > 60 ? cut(p.title, 60) + "…" : p.title)
                + (p.done ? " (выполнена)" : "") + "</option>";
        }
        sel.innerHTML = html;
        if (prev) {
            // Возвращаем выбор только если он ещё существует в списке.
            for (var k = 0; k < parents.length; k++) {
                var ref = attrRef(parents[k].id, allGoals.indexOf(parents[k]));
                if (String(parents[k].id) === prev || ref === prev) {
                    sel.value = ref;
                    break;
                }
            }
        }
    }

    /* Главная функция рендера. Вызывается при переключении вкладки,
       после каждого изменения и из init. Никогда не бросает исключение
       наружу: сломанный модуль не должен блокировать переключение вкладок. */
    function renderGoals() {
        try {
            if (injectSection()) injectDockButton();
            renderHorizon("year");
            renderHorizon("month");
            renderHorizon("day");
            renderParentOptions();

            var all = goalsArr();
            var st = progress(all);
            var sum = document.getElementById("goals-summary");
            if (sum) sum.textContent = st.done + " / " + st.total;
            /* Компактная аналитика (п.13): процент выполнения и остаток — одной
               строкой в hero-карточке, плюс полоса прогресса. */
            var chip = document.getElementById("vu-goals-chip");
            if (chip) {
                var left = Math.max(0, st.total - st.done);
                chip.textContent = "Выполнено " + st.pct + "%" + (st.total ? " · осталось " + left : "");
            }
            var bar = document.getElementById("vu-goals-bar");
            if (bar) bar.style.width = Math.max(0, Math.min(100, st.pct)) + "%";
            var note = document.getElementById("vu-goals-chip-note");
            if (note) {
                var totalOverdue = 0;
                var listAll = goalsArr();
                for (var oi = 0; oi < listAll.length; oi++) if (isOverdue(listAll[oi])) totalOverdue++;
                note.textContent = totalOverdue ? "Просрочено: " + totalOverdue : "Цели — на сервере";
            }
        } catch (e) {
            try { console.warn("[goals] ошибка рендера:", e); } catch (e2) {}
        }
    }

    /* -------- Действия (вызываются из onclick) -------- */

    /* Переключение «выполнено». */
    function toggle(id) {
        var g = findGoal(String(id));
        if (!g) { renderGoals(); return; }
        var newDone = !g.done;
        /* Новый массив и новые объекты: мутация не задевает ссылки,
           которые могут держать другие части приложения. Копируем все поля
           целиком, иначе новые поля (extendedAt) потерялись бы. */
        state.goals = goalsArr().map(function (x) {
            if (x !== g) return x;
            var copy = {};
            for (var k in x) if (Object.prototype.hasOwnProperty.call(x, k)) copy[k] = x[k];
            copy.done = newDone;
            return copy;
        });
        click(newDone ? 660 : 440);
        save();
        renderGoals();
        if (newDone) {
            if (typeof burstParticles === "function") {
                try { burstParticles(); } catch (e) {}
            }
            toast("ЦЕЛЬ ЗАКРЫТА");
        }
    }

    /* Режим списка: все / только просроченные. */
    function setFilter(h, mode) {
        if (HORIZONS.indexOf(h) < 0) return;
        GOALS_FILTER[h] = mode === "overdue" ? "overdue" : "all";
        click(180);
        renderHorizon(h);
    }

    /* Продление просроченной цели: срок уезжает на неделю вперёд от
       сегодняшнего дня (или от старого срока, если он ещё в будущем).
       Цель остаётся в своём горизонте и не закрывается автоматически. */
    function extend(ref) {
        var g = findGoal(String(ref));
        if (!g) { renderGoals(); return; }
        var base = today();
        if (g.due) {
            var raw = String(g.due);
            var iso = raw;
            if (g.horizon === "month" && /^\d{4}-\d{2}$/.test(raw)) iso = raw + "-01";
            if (/^\d{4}-\d{2}-\d{2}$/.test(iso) && iso > base) base = iso;
        }
        var shifted = addDaysIso(base, 7);
        var newDue = g.horizon === "month" ? lastDayIso(shifted) : shifted.slice(0, 10);

        state.goals = goalsArr().map(function (x) {
            if (x !== g) return x;
            /* Копируем объект целиком: toggle() уже показал, что пересборка
               по списку полей теряет новые поля. */
            var copy = {};
            for (var k in x) if (Object.prototype.hasOwnProperty.call(x, k)) copy[k] = x[k];
            copy.due = newDue;
            copy.extendedAt = new Date().toISOString();
            return copy;
        });
        click(340);
        save();
        renderGoals();
        toast("СРОК СДВИНУТ: " + dueRu(newDue, g.horizon));
    }

    /* Закрыть просроченную цель — то же, что отметить выполненной, но
       отдельной кнопкой: так действие не спрятано в чекбоксе. */
    function closeGoal(ref) {
        var g = findGoal(String(ref));
        if (!g) { renderGoals(); return; }
        if (g.done) { renderGoals(); return; }
        toggle(ref);
        toast("ЦЕЛЬ ЗАКРЫТА · ПРОСРОЧКА СНЯТА");
    }

    /* Удаление с подтверждением. confirm в Telegram WebApp доступен не всегда,
       поэтому вызов обёрнут в try: если его нет — считаем, что подтвердили. */
    function remove(ref) {
        var g = findGoal(String(ref));
        if (!g) return;                       // ссылка не разрешилась — ничего не удаляем
        var realId = g.id;
        var title = g.title;
        var ok = true;
        try {
            ok = window.confirm("Удалить цель «" + (title.length > 80 ? cut(title, 80) + "…" : title) + "»?");
        } catch (e) { ok = true; }
        if (!ok) return;

        var arr = goalsArr();
        var kids = 0;
        for (var i = 0; i < arr.length; i++) if (arr[i].parentId === realId) kids++;

        var next = arr.filter(function (x) { return x.id !== realId; });
        // Родитель удалён — у детей обнуляем parentId, чтобы не было висячих ссылок.
        if (kids) {
            for (var j = 0; j < next.length; j++) {
                if (next[j].parentId === realId) next[j].parentId = null;
            }
        }
        state.goals = next;

        click(320);
        save();
        renderGoals();
        toast(kids ? "ЦЕЛЬ УДАЛЕНА. ДОЧЕРНИЕ БЕЗ РОДИТЕЛЯ: " + kids : "ЦЕЛЬ УДАЛЕНА");
    }

    /* При смене горизонта в форме: правим тип поля срока и подпись родителя. */
    function onHorizonChange() {
        var hz = document.getElementById("goal-horizon");
        var due = document.getElementById("goal-due");
        var dueLabelEl = document.getElementById("goal-due-label");
        if (hz && due) {
            // Для месячной цели берём только месяц из выбранной даты
            // (input[type=date] всегда хранит полную дату). Подсказка
            // в подписи поля объясняет это пользователю.
            if (dueLabelEl) {
                dueLabelEl.textContent = hz.value === "month" ? "Срок (месяц)" : "Срок";
            }
        }
        renderParentOptions();
    }

    /* Добавление из формы. */
    function addFromForm() {
        var titleEl = document.getElementById("goal-title");
        var hzEl = document.getElementById("goal-horizon");
        var dueEl = document.getElementById("goal-due");
        var parentEl = document.getElementById("goal-parent");
        var noteEl = document.getElementById("goal-note");
        if (!titleEl || !hzEl) return;

        var title = cut(String(titleEl.value || "").replace(/\u0000/g, "").trim(), MAX_TITLE).trim();
        if (!title) {
            toast("НАЗОВИ ЦЕЛЬ");
            try { titleEl.focus(); } catch (e) {}
            return;
        }

        var horizon = HORIZONS.indexOf(hzEl.value) >= 0 ? hzEl.value : "year";

        var arr = goalsArr();
        if (arr.length >= MAX_GOALS) {
            toast("ПРЕДЕЛ: " + MAX_GOALS + " ЦЕЛЕЙ");            return;
        }

        // Срок: для месяца берём 'YYYY-MM' из выбранной даты (месяц),
        // для дня/года — полную дату. Пусто = без срока.
        var due = "";
        var rawDue = dueEl ? String(dueEl.value || "").trim() : "";
        if (rawDue) {
            due = horizon === "month" ? rawDue.slice(0, 7) : rawDue.slice(0, 10);
            var checked = validDue(horizon, due);
            if (checked === null) {
                toast("ПРОВЕРЬ СРОК");
                return;
            }
            due = checked;
        }

        var parentId = null;
        var wantParent = expectedParentHorizon(horizon);
        if (wantParent && parentEl && parentEl.value) {
            var cand = findGoal(String(parentEl.value));
            if (cand && cand.horizon === wantParent) parentId = cand.id;
        }
        var note = cut(String(noteEl ? noteEl.value || "" : "").replace(/\u0000/g, "").trim(), MAX_NOTE);

        /* Массив не мутируем на месте: создаём новый, чтобы синхронизация
           с сервером могла подменить state.goals целиком без гонок. */
        var next = arr.concat([{
            id: makeId(),
            title: title,
            horizon: horizon,
            done: false,
            note: note,
            parentId: parentId,
            due: due,
            createdAt: new Date().toISOString()
        }]);
        state.goals = next;

        titleEl.value = "";
        if (dueEl) dueEl.value = "";
        if (noteEl) noteEl.value = "";
        if (parentEl) parentEl.value = "";

        click(620);
        save();
        renderGoals();
        toast("ЦЕЛЬ НА " + HORIZON_TITLES[horizon] + " ДОБАВЛЕНА");
    }

    /* -------- Регистрация -------- */

    /* Обёртка switchView: после штатного переключения досовыривает наш рендер.
       Безопасно, если switchView ещё не определён (модуль грузится позже
       основного скрипта, но порядок не должен быть критичен). */
    function wrapSwitchView() {
        if (typeof switchView !== "function") return false;
        if (switchView.__goalsWrapped) return true;
        var orig = switchView;
        var wrapped = function (name) {
            var r = orig.apply(this, arguments);
            if (name === "goals") renderGoals();
            return r;
        };
        wrapped.__goalsWrapped = true;
        try {
            switchView = wrapped;
            return true;
        } catch (e) {
            // Если переменную нельзя переназначить — остаёмся на renderAll().
            return false;
        }
    }

    /* renderAll() в index.html не знает о модуле, поэтому подстраховываемся:
       если вкладка целей активна, дорисовываем её при вызове renderAll()
       (например, после загрузки состояния с сервера). */
    function wrapRenderAll() {
        if (typeof renderAll !== "function") return false;
        if (renderAll.__goalsWrapped) return true;
        var orig = renderAll;
        var wrapped = function () {
            var r = orig.apply(this, arguments);
            try {
                var active = document.querySelector("#view-goals.view.active");
                if (active) renderGoals();
            } catch (e) {}
            return r;
        };
        wrapped.__goalsWrapped = true;
        try {
            renderAll = wrapped;
            return true;
        } catch (e) {
            return false;
        }
    }

    /* Публичный API модуля для onclick-атрибутов и других модулей. */
    var GoalsModule = {
        render: renderGoals,
        toggle: toggle,
        remove: remove,
        setFilter: setFilter,
        extend: extend,
        close: closeGoal,
        addFromForm: addFromForm,
        onHorizonChange: onHorizonChange,
        normalize: normalizeGoals,
        progress: progress,
        isOverdue: isOverdue,
        // Диагностика: сколько целей по горизонтами (для тестов)
        stats: function () {
            return {
                year: progress(ofHorizon("year")),
                month: progress(ofHorizon("month")),
                day: progress(ofHorizon("day"))
            };
        }
    };
    window.GoalsModule = GoalsModule;

    /* Первичная инициализация. Модуль подключается асинхронно, поэтому
       DOM к этому моменту уже готов; на всякий случай ждём DOMContentLoaded,
       если он ещё не наступил. */
    function init() {
        try {
            injectStyles();
            injectSection();
            injectDockButton();
            wrapSwitchView();
            wrapRenderAll();
            // Переключения ещё не было — готовим содержимое заранее,
            // чтобы вкладка открылась мгновенно.
            renderGoals();
            var active = document.querySelector("#view-goals.view.active");
            if (active) renderGoals();
        } catch (e) {
            try { console.warn("[goals] ошибка инициализации:", e); } catch (e2) {}
        }
        window.__MODULES = window.__MODULES || {};
        window.__MODULES["goals"] = true;
    }

    if (typeof document !== "undefined" && document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }

    // Модуль считается загруженным сразу: флаг не должен зависеть от DOM.
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["goals"] = true;
})();
