/* =============================================================================
   МОДУЛЬ «ДНЕВНИК» (вкладка 09)

   Личный дневник по дням: одна запись на дату, свободный текст до 2000
   символов, оценка настроения 1..10, метки-теги, поиск по записям,
   серия ведения (streak) и автосохранение.

   ГЛАВНОЕ ПРАВИЛО БЕЗОПАСНОСТИ
   -----------------------------
   Текст дневника пишет САМ пользователь — это самый свободный ввод в
   приложении. Поэтому любая запись, попадающая в innerHTML, проходит через
   escHtml(). Внутри разметки пользовательские строки не подставляются
   нигде: дата записи и номер индекса дополнительно проверяются регулярным
   выражением, а всё остальное (текст, теги, подписи поиска) только через
   escHtml(). Обработчики кликов не строятся через строки, а вешаются
   addEventListener'ом на готовую разметку.

   ХРАНЕНИЕ
   --------
   state.diary — массив записей вида
     { date: 'YYYY-MM-DD', text: string (<=2000), mood: number|null (1..10),
       tags: string[] (<=8, каждый <=24), createdAt: строка ISO }
   Старые сохранения могут не содержать state.diary вовсе — модуль это
   учитывает (ensureDiary()) и не падает.

   СЕРВЕР
   ------
   Сервер (userstate.sanitize_state) тоже проверяет дневник, но он «чистит»
   строки от разметки и вырезает управляющие символы, включая переводы
   строк. Поэтому мультистрочный текст уезжает на сервер в кодированном
   виде (encodeDiary), а при чтении раскодируется (normalizeDiary). В
   state.diary всегда лежит читаемый текст.
   ============================================================================= */
(function () {
    "use strict";

    /* ======================= КОНСТАНТЫ ======================= */

    const MAX_TEXT = 2000;          // символов в записи
    const MAX_TAGS = 8;             // тегов у записи
    const MAX_TAG_LEN = 24;         // символов в одном теге
    const MAX_ENTRIES = 1000;       // записей всего
    const MAX_RAW_ITEMS = 5000;     // сколько сырых элементов вообще смотрим
    const AUTOSAVE_DELAY = 1200;    // мс — дебаунс автосохранения
    const SAVED_MARK_MS = 2400;     // сколько висит «СОХРАНЕНО»
    const GLOBAL_SYNC_WARN = 20;    // если saveState не зовётся N раз — предупреждаем
    const STYLE_ID = "diary-css";
    const VIEW_ID = "view-diary";

    // Экранирование из index.html. Если основной скрипт почему-то не отдал
    // escHtml (например, модуль загружен отдельно в тесте), используем
    // локальную копию — тот же набор символов, никаких послаблений.
    function esc(s) {
        if (typeof escHtml === "function") return escHtml(s);
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;")
            .replace(/`/g, "&#96;");
    }

    // Убираем всё непонятное перед выводом на экран. escHtml() защищает от
    // XSS, а эта функция — от невидимых/незаконных символов, которые
    // ломают вёрстку и которые всё равно вырежет сервер.
    function cleanText(v) {
        if (typeof v !== "string") return "";
        return v
            .replace(/\r\n?/g, "\n")
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "");
    }

    /* ======================= ДАТЫ ======================= */

    /* 'YYYY-MM-DD' → номер дня (дни от эпохи) или null, если дата битая.
       Проверяем и календарь: 2026-02-30 не должно существовать. */
    function dayNumber(key) {
        if (typeof key !== "string") return null;
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
        if (!m) return null;
        const y = Number(m[1]);
        const mo = Number(m[2]);
        const d = Number(m[3]);
        if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
        if (typeof Date.UTC !== "function") return null;
        const t = Date.UTC(y, mo - 1, d);
        const back = new Date(t);
        if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
        return Math.floor(t / 86400000);
    }

    function pad2(n) {
        return n < 10 ? "0" + n : String(n);
    }

    // Сегодняшняя локальная дата. Своя реализация, а не todayKey() из
    // index.html: у той формат «ДД.ММ.ГГГГ», а тут нужен ISO для input[type=date].
    function localDateKey(d) {
        const x = d instanceof Date ? d : new Date();
        if (isNaN(x.getTime())) return "1970-01-01";
        return x.getFullYear() + "-" + pad2(x.getMonth() + 1) + "-" + pad2(x.getDate());
    }

    function todayIso() {
        return localDateKey(new Date());
    }

    function isValidDateKey(key) {
        return dayNumber(key) !== null;
    }

    const MONTHS_RU = ["января", "февраля", "марта", "апреля", "мая", "июня",
        "июля", "августа", "сентября", "октября", "ноября", "декабря"];
    const WEEKDAYS_RU = ["воскресенье", "понедельник", "вторник", "среда",
        "четверг", "пятница", "суббота"];

    // «3 декабря 2026 // четверг» — для заголовка записи.
    function humanDate(key) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ""));
        if (!m) return String(key || "");
        const wd = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
        const month = MONTHS_RU[Number(m[2]) - 1] || "";
        return Number(m[3]) + " " + month + " " + m[1] + " // " + (WEEKDAYS_RU[wd] || "");
    }

    // «сегодня» / «вчера» / «завтра» / пусто — для бейджа у даты.
    function relativeLabel(key) {
        const n = dayNumber(key);
        const t = dayNumber(todayIso());
        if (n === null || t === null) return "";
        const diff = t - n;
        if (diff === 0) return "СЕГОДНЯ";
        if (diff === 1) return "ВЧЕРА";
        if (diff === -1) return "ЗАВТРА";
        return "";
    }

    // Русская форма числительного: 1 день / 2 дня / 5 дней.
    function pluralDays(n) {
        const a = Math.abs(n) % 100;
        const b = a % 10;
        if (a > 10 && a < 20) return "дней";
        if (b === 1) return "день";
        if (b >= 2 && b <= 4) return "дня";
        return "дней";
    }

    /* ======================= НОРМАЛИЗАЦИЯ ДАННЫХ ======================= */

    // Переводы строк и обратный слэш сервер сохранить не может: он
    // вырезает \n, \t и \\ как «служебные» символы. Поэтому такой текст
    // уходит в кодированном виде (маркер зет-содержит «\n», «\t», «\\»),
    // а в state.diary и на экране остаётся обычный читаемый текст.
    function encodeDiary(text) {
        if (typeof text !== "string" || !text) return "";
        if (text.indexOf("\n") === -1 && text.indexOf("\\") === -1 && text.indexOf("\t") === -1) return text;
        return "\u001E" + text
            .replace(/\\/g, "\\\\")
            .replace(/\n/g, "\\n")
            .replace(/\t/g, "\\t");
    }

    function decodeDiary(text) {
        if (typeof text !== "string" || text.charAt(0) !== "\u001E") return text;
        let out = "";
        const body = text.slice(1);
        for (let i = 0; i < body.length; i++) {
            const ch = body.charAt(i);
            if (ch !== "\\") { out += ch; continue; }
            const next = body.charAt(i + 1);
            if (next === "n") { out += "\n"; i++; }
            else if (next === "t") { out += "\t"; i++; }
            else if (next === "\\") { out += "\\"; i++; }
            else out += ch;
        }
        return out;
    }

    // Теги: строка «спорт, работа, сон» или массив → до 8 уникальных меток.
    function parseTags(input) {
        let parts;
        if (Array.isArray(input)) parts = input;
        else if (typeof input === "string") parts = input.split(/[,;\n]+/);
        else parts = [];
        const out = [];
        for (let i = 0; i < parts.length; i++) {
            if (typeof parts[i] !== "string") continue;
            const tag = cleanText(parts[i]).replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, MAX_TAG_LEN);
            if (!tag) continue;
            let dup = false;
            for (let j = 0; j < out.length; j++) {
                if (out[j].toLowerCase() === tag.toLowerCase()) { dup = true; break; }
            }
            if (dup) continue;
            out.push(tag);
            if (out.length >= MAX_TAGS) break;
        }
        return out;
    }

    function normalizeMood(v) {
        let n;
        if (typeof v === "number") n = v;
        else if (typeof v === "string" && v.trim() !== "") n = Number(v.replace(",", "."));
        else return null;
        if (!isFinite(n) || n !== n) return null;      // NaN / Infinity
        n = Math.round(n);
        if (n < 1 || n > 10) return null;
        return n;
    }

    /* Приведение массива к валидной модели.
       Возвращает { list, changed } — changed=true, если что-то пришлось
       починить. Такие «починки» нужно дописать в состояние, чтобы мусор
       не возрождался при каждой загрузке.
       Правила:
         * не массив → пустой список;
         * запись не объект / нет валидной даты → выбросить;
         * текст обрезать до 2000;
         * mood в 1..10 или null;
         * теги — только строки, до 24 символов, до 8 штук;
         * дубликаты дат — остаётся последняя;
         * не больше 1000 записей — остаются самые свежие. */
    function normalizeDiary(raw) {
        if (!Array.isArray(raw)) return { list: [], changed: raw != null };
        const byDate = new Map();
        let changed = raw.length > MAX_ENTRIES;
        const limit = Math.min(raw.length, MAX_RAW_ITEMS);

        for (let i = 0; i < limit; i++) {
            const item = raw[i];
            if (!item || typeof item !== "object" || Array.isArray(item)) { changed = true; continue; }
            const date = typeof item.date === "string" ? item.date.trim() : "";
            if (!isValidDateKey(date)) { changed = true; continue; }

            const rawText = decodeDiary(typeof item.text === "string" ? item.text : "");
            const text = cleanText(rawText).slice(0, MAX_TEXT);
            if (text !== rawText) changed = true;

            const mood = normalizeMood(item.mood);
            if (mood !== item.mood) changed = true;

            const tags = parseTags(item.tags);
            const rawTags = Array.isArray(item.tags) ? item.tags : [];
            if (tags.length !== rawTags.length) changed = true;

            let createdAt = typeof item.createdAt === "string" ? cleanText(item.createdAt).slice(0, 30) : "";
            if (createdAt && !/^\d{4}-\d{1,2}-\d{1,2}T/.test(createdAt)) createdAt = "";
            if (!createdAt) createdAt = new Date().toISOString().slice(0, 19);
            if (createdAt !== item.createdAt) changed = true;

            // Map идёт по порядку вставки: при дубликате даты последняя
            // запись затирает предыдущую, но остаётся на своём месте.
            if (byDate.has(date)) changed = true;
            byDate.set(date, { date: date, text: text, mood: mood, tags: tags, createdAt: createdAt });
        }

        const list = Array.from(byDate.values());
        list.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
        if (list.length > MAX_ENTRIES) {
            list.splice(0, list.length - MAX_ENTRIES);   // оставляем свежие
            changed = true;
        }
        return { list: list, changed: changed };
    }

    // Дневник в state, гарантированно в порядке. Старые сохранения поля не
    // имеют — создаём пустой массив и держим его актуальным.
    function ensureDiary() {
        if (typeof state === "undefined" || !state || typeof state !== "object") return [];
        const res = normalizeDiary(state.diary);
        if (res.changed || !Array.isArray(state.diary) || state.diary.length !== res.list.length) {
            state.diary = res.list;
        }
        return state.diary;
    }

    function findEntry(date) {
        const list = ensureDiary();
        for (let i = 0; i < list.length; i++) {
            if (list[i].date === date) return list[i];
        }
        return null;
    }

    /* Запись на дату: создаём или на месте правим существующую.
       Одна запись на дату — повторное сохранение перезаписывает поля. */
    function upsertEntry(date, patch) {
        if (!isValidDateKey(date)) return null;
        const list = ensureDiary();
        const p = patch || {};
        let entry = findEntry(date);
        if (!entry) {
            entry = { date: date, text: "", mood: null, tags: [], createdAt: new Date().toISOString().slice(0, 19) };
            list.push(entry);
        }
        if (p.text !== undefined) entry.text = cleanText(String(p.text)).slice(0, MAX_TEXT);
        if (p.mood !== undefined) entry.mood = normalizeMood(p.mood);
        if (p.tags !== undefined) entry.tags = parseTags(p.tags);
        if (!entry.createdAt) entry.createdAt = new Date().toISOString().slice(0, 19);
        list.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
        return entry;
    }

    function removeEntry(date) {
        const list = ensureDiary();
        for (let i = 0; i < list.length; i++) {
            if (list[i].date === date) {
                list.splice(i, 1);
                return true;
            }
        }
        return false;
    }

    /* Серия ведения: сколько дней подряд (включая сегодня) есть записи.
       Если сегодня записи ещё нет, серия считается от вчерашнего дня —
       иначе счётчик обнулялся бы каждое утро и «пугал» пользователя. */
    function diaryStreak(list) {
        const src = Array.isArray(list) ? list : ensureDiary();
        const days = new Set();
        for (let i = 0; i < src.length; i++) {
            const n = dayNumber(src[i] && src[i].date);
            if (n !== null) days.add(n);
        }
        if (!days.size) return 0;
        let day = dayNumber(todayIso());
        if (day === null) return 0;
        if (!days.has(day)) day -= 1;
        let streak = 0;
        while (day !== null && days.has(day)) {
            streak++;
            day -= 1;
        }
        return streak;
    }

    // Список для показа: свежие сверху + фильтр поиска.
    function visibleEntries(q) {
        const list = ensureDiary().slice();
        list.sort(function (a, b) { return a.date < b.date ? 1 : (a.date > b.date ? -1 : 0); });
        const needle = String(q == null ? "" : q).trim().toLowerCase();
        if (!needle) return list;
        return list.filter(function (e) {
            const hay = (e.text + " " + e.tags.join(" ") + " " + humanDate(e.date) + " " + e.date).toLowerCase();
            return hay.indexOf(needle) !== -1;
        });
    }

    /* ======================= СОСТОЯНИЕ ЭКРАНА ======================= */

    const ui = {
        selectedDate: null,   // дата, которую редактируем; null → сегодня
        mood: null,           // выбранная оценка настроения
        moodPicked: false,    // пользователь трогал шкалу в этой сессии
        query: "",            // поиск
        saving: false,        // идёт автосохранение
        savedAt: 0,           // когда показали «СОХРАНЕНО» (0 — не показывать)
        saveError: "",
    };

    let bound = false;       // обработчики повешены
    let saveTimer = null;    // таймер дебаунса
    let markTimer = null;    // таймер скрытия «СОХРАНЕНО»
    const saveStats = { calls: 0, lastError: "" };   // диагностика для тестов

    function selectedDate() {
        const d = ui.selectedDate;
        return isValidDateKey(d) ? d : todayIso();
    }

    /* ======================= СТИЛИ ======================= */

    // Стили отдельным <style>: модуль должен работать и на старом index.html,
    // где секции дневника ещё нет.
    function injectStyles() {
        if (typeof document === "undefined" || !document.createElement) return;
        if (document.getElementById(STYLE_ID)) return;
        const css = [
             "#" + VIEW_ID + " .d-nav { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 7px; margin-bottom: 12px; }",
             "#" + VIEW_ID + " .d-nav .t-btn { min-height: 40px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }",
             "#" + VIEW_ID + " .d-nav svg, #" + VIEW_ID + " .d-actions svg { width: 15px; height: 15px; flex: 0 0 15px; stroke: currentColor; fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }",
             "#" + VIEW_ID + " .d-stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-bottom: 12px; }",
             "#" + VIEW_ID + " .d-stat { border: 1px solid var(--line); border-radius: 12px; background: linear-gradient(145deg, rgba(226,190,125,.06), transparent 70%), var(--bg-panel-2); padding: 11px 12px; }",
            "#" + VIEW_ID + " .d-stat .l { font-size: 8px; letter-spacing: 0.1em; color: var(--ash); text-transform: uppercase; }",
            "#" + VIEW_ID + " .d-stat .v { font-family: 'Rajdhani', sans-serif; font-size: 22px; font-weight: 700; color: var(--amber-bright); line-height: 1.15; }",
            "#" + VIEW_ID + " .d-field-label { font-size: 8px; letter-spacing: 0.1em; color: var(--ash); text-transform: uppercase; margin-top: 8px; }",
            "#" + VIEW_ID + " .d-date input { color-scheme: dark; }",
             "#" + VIEW_ID + " .d-textarea { width: 100%; min-height: 168px; resize: vertical; background: #08080a; border: 1px solid var(--line-bright); border-radius: 11px; color: var(--text); font-family: 'JetBrains Mono', monospace; font-size: 11px; line-height: 1.6; padding: 11px 12px; outline: none; margin-top: 6px; transition: border-color .18s, box-shadow .18s; }",
             "#" + VIEW_ID + " .d-textarea:focus { border-color: var(--amber); box-shadow: 0 0 0 3px rgba(226,190,125,.08); }",
            "#" + VIEW_ID + " .d-textarea::placeholder { color: var(--ash-dark); }",
            "#" + VIEW_ID + " .d-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 6px; }",
            "#" + VIEW_ID + " .d-counter { font-size: 9px; letter-spacing: 0.06em; color: var(--ash); }",
            "#" + VIEW_ID + " .d-counter.over { color: var(--danger); }",
            "#" + VIEW_ID + " .d-save-state { font-size: 9px; font-weight: 700; letter-spacing: 0.1em; color: var(--ash); min-width: 96px; text-align: right; }",
            "#" + VIEW_ID + " .d-save-state.saving { color: var(--amber); }",
            "#" + VIEW_ID + " .d-save-state.saved { color: #8fd6b4; }",
            "#" + VIEW_ID + " .d-save-state.error { color: var(--danger); }",
            "#" + VIEW_ID + " .d-mood { display: grid; grid-template-columns: repeat(10, 1fr); gap: 3px; margin-top: 6px; }",
             "#" + VIEW_ID + " .d-mood-btn { min-height: 36px; border-radius: 8px; background: var(--bg-panel-2); border: 1px solid var(--line); color: var(--ash); font-family: 'JetBrains Mono', monospace; font-size: 10px; font-weight: 600; padding: 7px 0; cursor: pointer; transition: color 0.15s, border-color 0.15s, background 0.15s, transform .15s; }",
            "#" + VIEW_ID + " .d-mood-btn:hover { border-color: var(--amber-dim); color: var(--text); }",
            "#" + VIEW_ID + " .d-mood-btn.sel { background: var(--amber); border-color: var(--amber); color: #0b0b0d; font-weight: 700; }",
            "#" + VIEW_ID + " .d-actions { display: grid; grid-template-columns: 1.4fr 1fr 1fr; gap: 6px; margin-top: 10px; }",
            "#" + VIEW_ID + " .d-actions .t-btn { padding: 9px 6px; }",
            "#" + VIEW_ID + " .d-danger { color: var(--danger); border-color: var(--danger); }",
            "#" + VIEW_ID + " .d-danger:hover { border-color: var(--danger); background: rgba(217, 107, 67, 0.12); }",
            "#" + VIEW_ID + " .d-search { margin-bottom: 8px; }",
             "#" + VIEW_ID + " .d-entry { border: 1px solid var(--line); border-left: 3px solid var(--amber-dim); border-radius: 11px; background: var(--bg-panel-2); padding: 11px 12px; margin-bottom: 8px; cursor: pointer; transition: border-color 0.15s, background 0.15s, transform .15s; }",
            "#" + VIEW_ID + " .d-entry:hover { border-color: var(--line-bright); border-left-color: var(--amber); background: #17171c; }",
            "#" + VIEW_ID + " .d-entry.current { border-left-color: var(--amber); background: #17171c; }",
            "#" + VIEW_ID + " .d-entry-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }",
            "#" + VIEW_ID + " .d-entry-date { font-size: 10px; font-weight: 700; color: var(--amber-bright); letter-spacing: 0.05em; text-transform: uppercase; }",
            "#" + VIEW_ID + " .d-entry-badge { font-size: 8px; color: var(--ash); letter-spacing: 0.08em; }",
            "#" + VIEW_ID + " .d-entry-mood { color: var(--amber); font-weight: 700; font-size: 10px; white-space: nowrap; }",
            "#" + VIEW_ID + " .d-entry-text { font-size: 10px; color: var(--text); line-height: 1.55; margin-top: 5px; white-space: pre-wrap; word-break: break-word; }",
            "#" + VIEW_ID + " .d-entry-empty { font-size: 9px; color: var(--ash-dark); margin-top: 4px; font-style: italic; }",
            "#" + VIEW_ID + " .d-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }",
            "#" + VIEW_ID + " .d-tag { font-size: 8px; color: var(--amber); border: 1px solid var(--amber-dim); padding: 1px 6px; letter-spacing: 0.06em; text-transform: uppercase; }",
            "#" + VIEW_ID + " .d-entry-del { margin-top: 7px; font-size: 8px; letter-spacing: 0.08em; color: var(--ash); background: transparent; border: 1px solid var(--line); padding: 3px 8px; cursor: pointer; font-family: 'JetBrains Mono', monospace; }",
            "#" + VIEW_ID + " .d-entry-del:hover { color: var(--danger); border-color: var(--danger); }",
            "#" + VIEW_ID + " .d-empty { font-size: 10px; color: var(--ash); padding: 14px 10px; text-align: center; border: 1px dashed var(--line-bright); }",
            "#" + VIEW_ID + " .d-hint { font-size: 9px; color: var(--ash); line-height: 1.5; margin-top: 6px; }",
             "@media (max-width: 520px) { #" + VIEW_ID + " .d-nav { grid-template-columns: 1fr; } #" + VIEW_ID + " .d-nav .t-btn { justify-content: flex-start; padding-left: 14px; } }",
             "@media (max-width: 380px) { #" + VIEW_ID + " .d-mood { grid-template-columns: repeat(5, 1fr); } #" + VIEW_ID + " .d-actions { grid-template-columns: 1fr 1fr; } #" + VIEW_ID + " .d-actions .d-primary { grid-column: 1 / -1; } }"
        ].join("\n");
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = css;
        (document.head || document.body || document.documentElement).appendChild(style);
    }

    /* ======================= РАЗМЕТКА ======================= */

    // Кнопка 09 в нижнем доке. Если секции дневника нет — нажатие само её
    // создаст (switchView упадёт на отсутствующем #view-diary).
    function ensureDockButton() {
        if (typeof document === "undefined" || !document.querySelector) return;
        if (document.querySelector('.bottom-dock .dock-btn[data-view="diary"]')) return;
        const dock = document.querySelector(".bottom-dock");
        if (!dock || !document.createElement) return;
        const btn = document.createElement("button");
        btn.className = "dock-btn";
        btn.dataset.view = "diary";
        btn.title = "Дневник";
        const num = document.createElement("span");
        num.className = "dock-num";
        num.textContent = "09";
        btn.appendChild(num);
        btn.appendChild(document.createTextNode("ДНЕВНИК"));
        // Кнопки в доке в index.html работают через inline-onclick
        // (switchView('...')), а этот обработчик у нас свой. Ставим явный
        // onclick, чтобы клик открывал вкладку. Раньше кнопка только
        // создавалась и складывалась в btnsToBind, который нигде не
        // использовался, — поэтому клик ничего не делал.
        btn.onclick = function () {
            try { switchView("diary"); } catch (e) {
                if (typeof console !== "undefined" && console.warn) {
                    console.warn("[diary] не удалось открыть вкладку:", e && e.message);
                }
            }
        };
        dock.appendChild(btn);
    }

    // Секция вкладки. Статическая разметка: пользовательских данных в ней
    // нет. Лист записей и внутренние блоки заполняются отдельно.
    function viewHtml() {
        const ic = {
            book: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h11a2.5 2.5 0 0 1 2.5 2.5v12.5H7.5A2.5 2.5 0 0 1 5 17V4.5Z"/><path d="M5 17a2.5 2.5 0 0 1 2.5-2.5h11"/><path d="M8.5 8h6M8.5 11h4"/></svg>',
            flame: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c1.5 3 .5 4.8-.5 6.2C10 11 9 12.4 9 14.4a3 3 0 0 0 6 0c0-1.6-.6-2.9-1.4-4 2.6.8 4.4 2.9 4.4 5.6a6 6 0 0 1-12 0c0-4 3-6.7 6-13Z"/></svg>',
            calendar: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>',
            smile: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/></svg>',
            pen: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l11-11a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg>',
            tag: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 12.5V4.5h8l9 9-8 8-9-9Z"/><circle cx="8" cy="9" r="1.5"/></svg>',
            search: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>'
        };
        return '' +
            '<div class="t-panel">' +
                '<div class="micro-row"><span>ДНЕВНИК // МОИ ЗАПИСИ</span><span id="d-card-date">нет</span></div>' +
                '<div class="d-stats">' +
                    '<div class="d-stat"><span class="d-stat-ic">' + ic.book + '</span><div class="d-stat-body"><div class="l">Записей</div><div class="v" id="d-count">0</div></div></div>' +
                    '<div class="d-stat"><span class="d-stat-ic">' + ic.flame + '</span><div class="d-stat-body"><div class="l">Дней подряд</div><div class="v" id="d-streak">0</div></div></div>' +
                '</div>' +
                 '<div class="d-nav">' +
                     '<button class="t-btn" data-d="today" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>СЕГОДНЯ</button>' +
                     '<button class="t-btn" data-d="prev" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>РАНЬШЕ</button>' +
                     '<button class="t-btn" data-d="next" type="button">ПОЗЖЕ<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button>' +
                '</div>' +
                '<div class="d-field-label">' + ic.calendar + '<span>Дата</span></div>' +
                '<div class="d-date"><input class="t-input" type="date" id="d-date" min="1900-01-01" max="2100-12-31" autocomplete="off"></div>' +
                '<div class="d-field-label">' + ic.smile + '<span>Оценка настроения // 1–10 (необязательно)</span></div>' +
                '<div class="d-mood" id="d-mood"></div>' +
                '<div class="d-field-label">' + ic.pen + '<span>Запись</span></div>' +
                '<textarea class="d-textarea" id="d-text" maxlength="2000" spellcheck="true" placeholder="Как прошёл день? Что зацепило?"></textarea>' +
                '<div class="d-foot">' +
                    '<span class="d-counter" id="d-counter">0 / 2000</span>' +
                    '<span class="d-save-state" id="d-save-state">нет</span>' +
                '</div>' +
                '<div class="d-field-label">' + ic.tag + '<span>Метки через запятую // до 8 штук, до 24 символов</span></div>' +
                '<input class="t-input" type="text" id="d-tags" maxlength="200" autocomplete="off" placeholder="спорт, работа, сон">' +
                '<div class="d-actions">' +
                    '<button class="t-btn t-btn-amber d-primary" data-act="save" type="button">СОХРАНИТЬ</button>' +
                    '<button class="t-btn" data-act="delete" type="button">УДАЛИТЬ</button>' +
                    '<button class="t-btn d-danger" data-act="clear" type="button">ОЧИСТИТЬ</button>' +
                '</div>' +
                '<div class="d-hint">Текст сохраняется сам через ' + Math.round(AUTOSAVE_DELAY / 100) / 10 + ' с после ввода. «СОХРАНИТЬ» не обязательна, но сохранит сразу.</div>' +
            '</div>' +
            '<div class="t-panel">' +
                '<div class="micro-row"><span>ЗАПИСИ</span><span id="d-found">0</span></div>' +
                '<div class="d-search-wrap">' + ic.search + '<input class="t-input d-search" type="search" id="d-search" maxlength="60" autocomplete="off" placeholder="Поиск по записям и меткам…"></div>' +
                '<div id="d-list"></div>' +
            '</div>';
    }

    function ensureView() {
        if (typeof document === "undefined" || !document.getElementById) return null;
        let view = document.getElementById(VIEW_ID);
        if (!view) {
            view = document.createElement("section");
            view.id = VIEW_ID;
            view.className = "view";
            view.innerHTML = viewHtml();
            const shell = document.getElementById("hud-shell");
            const grid = document.querySelector ? document.querySelector(".hud-grid") : null;
            const parent = shell || document.body;
            if (parent && typeof parent.insertBefore === "function") parent.insertBefore(view, parent.firstChild || null);
            else if (grid && typeof grid.appendChild === "function") grid.appendChild(view);
        }
        if (view && !view.__diaryFilled) {
            view.innerHTML = viewHtml();
            view.__diaryFilled = true;
        }
        ensureDockButton();
        return view;
    }

    /* ======================= ОТРИСОВКА ======================= */

    function setText(id, value) {
        if (typeof document === "undefined" || !document.getElementById) return;
        const el = document.getElementById(id);
        if (!el) return;
        if ("textContent" in el || !el.value === undefined) el.textContent = String(value);
    }

    // Шкала настроения 1..10. Подписи — цифры, пользовательского текста нет.
    function renderMoodScale() {
        if (typeof document === "undefined" || !document.getElementById) return;
        const box = document.getElementById("d-mood");
        if (!box) return;
        let html = "";
        for (let i = 1; i <= 10; i++) {
            html += '<button type="button" class="d-mood-btn' + (ui.mood === i ? " sel" : "") +
                '" data-m="' + i + '" aria-pressed="' + (ui.mood === i ? "true" : "false") + '">' + i + '</button>';
        }
        box.innerHTML = html;
    }

    // Подсветка счётчика: длина считается по кодовым точкам, как в проверке
    // сервера (эмодзи из суррогатных пар не должны «съедать» два символа).
    function updateCounter() {
        if (typeof document === "undefined" || !document.getElementById) return;
        const ta = document.getElementById("d-text");
        const counter = document.getElementById("d-counter");
        if (!ta || !counter) return;
        const len = Array.from(cleanText(String(ta.value || ""))).length;
        counter.textContent = len + " / " + MAX_TEXT;
        counter.classList.toggle("over", len > MAX_TEXT);
    }

    function setSaveLabel() {
        if (typeof document === "undefined" || !document.getElementById) return;
        const el = document.getElementById("d-save-state");
        if (!el) return;
        let label = "нет";
        let cls = "";
        if (ui.saving) { label = "СОХРАНЯЮ…"; cls = "saving"; }
        else if (ui.saveError) { label = "НЕ СОХРАНИЛОСЬ"; cls = "error"; }
        else if (ui.savedAt) { label = "СОХРАНЕНО"; cls = "saved"; }
        el.textContent = label;
        el.className = "d-save-state" + (cls ? " " + cls : "");
    }

    /* Список записей.
       Безопасность: date проходит проверку isValidDateKey (только цифры и
       дефисы), index — число, текст и теги уходят ТОЛЬКО через esc().
       Никаких onclick="..." со строкой: действия ловит делегированный
       обработчик по data-date. */
    function renderList() {
        if (typeof document === "undefined" || !document.getElementById) return;
        const box = document.getElementById("d-list");
        if (!box) return;
        const list = visibleEntries(ui.query);
        const cur = selectedDate();

        if (!list.length) {
            box.innerHTML = ui.query
                ? '<div class="d-empty">Ничего не найдено по запросу «' + esc(ui.query) + '»</div>'
                : '<div class="d-empty">Записей нет. Начни с сегодня: хватит одной строки.</div>';
            return;
        }

        let html = "";
        for (let i = 0; i < list.length; i++) {
            const e = list[i];
            const date = isValidDateKey(e.date) ? e.date : "";
            if (!date) continue;      // сюда попасть нельзя, но пусть будет
            const badge = relativeLabel(date);
            const mood = (typeof e.mood === "number" && e.mood >= 1 && e.mood <= 10) ? e.mood : null;
            let tagsHtml = "";
            if (Array.isArray(e.tags) && e.tags.length) {
                tagsHtml = '<div class="d-tags">' + e.tags.map(function (t) {
                    return '<span class="d-tag">#' + esc(t) + '</span>';
                }).join("") + '</div>';
            }
            html += '' +
                '<div class="d-entry' + (date === cur ? " current" : "") + '" data-date="' + date + '" role="button" tabindex="0">' +
                    '<div class="d-entry-head">' +
                        '<span class="d-entry-date"><svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>' + esc(humanDate(date)) + '</span>' +
                        (mood !== null ? '<span class="d-entry-mood"><svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/></svg>' + mood + '/10</span>' : "") +
                    '</div>' +
                    (badge ? '<div class="d-entry-badge">' + esc(badge) + '</div>' : "") +
                    // Текст дневника — самый свободный ввод в приложении:
                    // он ВСЕГДА проходит esc(); переводы строк сохраняет CSS
                    // (white-space: pre-wrap), а не <br>, иначе пришлось бы
                    // вставлять разметку в пользовательскую строку.
                    (e.text
                        ? '<div class="d-entry-text">' + esc(e.text) + '</div>'
                        : '<div class="d-entry-empty">только настроение, без текста</div>') +
                    tagsHtml +
                    '<button type="button" class="d-entry-del" data-del="' + date + '"><svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/></svg>УДАЛИТЬ</button>' +
                '</div>';
        }
        box.innerHTML = html;
    }

    // Привести поля ввода к выбранной дате. Значения ставим через .value —
    // это НЕ разбор HTML, поэтому текст пользователя сюда безопасен.
    function fillEditor() {
        if (typeof document === "undefined" || !document.getElementById) return;
        const date = selectedDate();
        const entry = findEntry(date);
        const dateInput = document.getElementById("d-date");
        const text = document.getElementById("d-text");
        const tags = document.getElementById("d-tags");
        if (dateInput) dateInput.value = date;
        if (text) text.value = entry ? entry.text : "";
        if (tags) tags.value = entry ? entry.tags.join(", ") : "";
        ui.mood = entry && typeof entry.mood === "number" ? entry.mood : null;
        ui.moodPicked = false;
        renderMoodScale();
        updateCounter();
        setText("d-card-date", humanDate(date));
    }

    function renderStats() {
        if (typeof document === "undefined" || !document.getElementById) return;
        const list = ensureDiary();
        setText("d-count", list.length);
        const streak = diaryStreak(list);
        setText("d-streak", streak + " " + pluralDays(streak));
    }

    function renderSearchCount() {
        if (typeof document === "undefined" || !document.getElementById) return;
        const list = visibleEntries(ui.query);
        const total = ensureDiary().length;
        setText("d-found", ui.query ? ("НАЙДЕНО: " + list.length + " ИЗ " + total) : (total + " ЗАПИСЕЙ"));
    }

    // Полная отрисовка вкладки.
    function renderDiary() {
        if (typeof document === "undefined" || !document.getElementById) return;
        if (!document.getElementById(VIEW_ID)) return;
        ensureView();
        renderStats();
        renderSearchCount();
        renderList();
        setSaveLabel();
        const se = document.getElementById("d-search");
        if (se && se.value !== ui.query) se.value = ui.query;
    }

    /* ======================= АВТОСОХРАНЕНИЕ ======================= */

    function scheduleServerSaveSoon() {
        // Основной saveState() из index.html сам схлопывает PUT на сервер
        // (scheduleServerSave, ~1.5 с). Если его нет, сохранение всё равно
        // дойдёт до localStorage через saveStateLocal.
        if (typeof saveState === "function") {
            saveState();
            saveStats.calls++;
            return;
        }
        if (typeof saveStateLocal === "function") saveStateLocal();
    }

    /* Гарантированное сохранение: сюда попадают и уход со вкладки, и
       beforeunload — там уже нельзя ждать дебаунс, иначе введённый текст
       пропадёт. Возвращает true, если были изменения. */
    function flushDiarySave() {
        clearTimeout(saveTimer);
        saveTimer = null;
        if (typeof state === "undefined" || !state) return false;

        const date = selectedDate();
        const ta = typeof document !== "undefined" && document.getElementById ? document.getElementById("d-text") : null;
        const tagsEl = typeof document !== "undefined" && document.getElementById ? document.getElementById("d-tags") : null;
        if (!ta) return false;

        const text = cleanText(String(ta.value || "")).slice(0, MAX_TEXT);
        const tags = parseTags(tagsEl ? String(tagsEl.value || "") : "");
        const mood = ui.moodPicked ? normalizeMood(ui.mood) : (findEntry(date) ? findEntry(date).mood : null);

        const existing = findEntry(date);
        const same = !!existing && existing.text === text &&
            normalizeMood(existing.mood) === mood &&
            parseTags(existing.tags).join("|") === tags.join("|");
        if (same) {
            ui.saving = false;
            setSaveLabel();
            return false;
        }

        const entry = upsertEntry(date, { text: text, tags: tags, mood: mood });
        if (!entry) { ui.saving = false; setSaveLabel(); return false; }

        // Пустую запись без текста, настроения и тегов не храним: иначе
        // каждое открытие вкладки создавало бы «пустую» заметку на сегодня.
        // ВАЖНО: удаляем только ту запись, которую пользователь сам очистил
        // (была непустая, стали все три поля пустыми). Иначе фоновая
        // перерисовка с пустыми полями молча стирала бы чужие изменения.
        const wasFilled = !!existing &&
            (!!existing.text || existing.tags.length > 0 || existing.mood !== null);
        const clearedByUser = wasFilled && !text && !tags.length && mood === null;
        if (clearedByUser) {
            removeEntry(date);
        }

        ui.saving = false;
        ui.saveError = "";
        try {
            scheduleServerSaveSoon();
            ui.savedAt = Date.now();
        } catch (e) {
            ui.saveError = String((e && e.message) || e);
            saveStats.lastError = ui.saveError;
        }
        syncGraphDiary();
        renderStats();
        renderList();
        renderSearchCount();
        setSaveLabel();
        clearTimeout(markTimer);
        markTimer = setTimeout(function () {
            ui.savedAt = 0;
            setSaveLabel();
        }, SAVED_MARK_MS);
        return true;
    }

    // Дебаунс 1200 мс: пока пользователь печатает, сохранения нет.
    function scheduleAutosave() {
        clearTimeout(saveTimer);
        ui.saving = true;
        ui.saveError = "";
        setSaveLabel();
        saveTimer = setTimeout(function () {
            saveTimer = null;
            flushDiarySave();
        }, AUTOSAVE_DELAY);
    }

    /* ======================= ДЕЙСТВИЯ ======================= */

    function toast(msg) {
        if (typeof showToast === "function") {
            try { showToast(msg); return; } catch (e) { /* показ уведомления не критичен */ }
        }
    }

    function click(freq) {
        if (typeof playSoftClick === "function") {
            try { playSoftClick(freq || 520); } catch (e) { /* звука может не быть */ }
        }
    }

    function selectDate(date) {
        if (!isValidDateKey(date)) return;
        if (date === selectedDate()) return;
        flushDiarySave();          // уходя с даты — дописываем её сразу
        ui.selectedDate = date;
        fillEditor();
        renderList();
        renderSearchCount();
    }

    function shiftDate(delta) {
        const cur = dayNumber(selectedDate());
        if (cur === null) return;
        const next = new Date((cur + delta) * 86400000);
        selectDate(localDateKey(new Date(next.getUTCFullYear(), next.getUTCMonth(), next.getUTCDate())));
    }

    function goToday() {
        selectDate(todayIso());
    }

    // Явное сохранение кнопкой — без ожидания дебаунса.
    // После сохранения поле НЕ перезаполняем: (1) лишний «прыжок» курсора
    // посреди набора; (2) если запись на дату успели изменить не через поля
    // ввода (например, другой код дописал её), перезаливка из state молча
    // стёрла бы свежие данные. Поправляем только поле даты, если оно
    // рассинхронизировалось с выбранной датой.
    function saveNow() {
        const saved = flushDiarySave();
        if (typeof document !== "undefined" && document.getElementById) {
            const dateInput = document.getElementById("d-date");
            const date = selectedDate();
            if (dateInput && dateInput.value !== date) dateInput.value = date;
        }
        click(saved ? 660 : 440);
        toast(saved ? "ЗАПИСАЛ" : "БЕЗ ИЗМЕНЕНИЙ");
        renderList();
        renderStats();
        renderSearchCount();
        setSaveLabel();
    }

    /* После любого изменения записей держим граф мыслей в актуальном
       состоянии (граф-модуль может ещё не загрузиться — тогда он сам
       догонит при старте и при входе в раздел). */
    function syncGraphDiary() {
        try {
            if (window.__GRAPH && typeof window.__GRAPH.syncDiary === "function") {
                window.__GRAPH.syncDiary();
            }
        } catch (e) { /* граф не должен ломать сохранение дневника */ }
    }

    function deleteCurrent() {
        const date = selectedDate();
        const entry = findEntry(date);
        if (!entry) { toast("НА ЭТУ ДАТУ ЗАПИСЕЙ НЕТ"); return; }
        const label = humanDate(date);
        if (typeof confirm === "function" && !confirm("Удалить запись «" + label + "»? Отменить не получится.")) return;
        removeEntry(date);
        ui.moodPicked = false;
        ui.selectedDate = date;
        fillEditor();
        ui.saving = false;
        ui.saveError = "";
        try { scheduleServerSaveSoon(); ui.savedAt = Date.now(); } catch (e) { ui.saveError = String((e && e.message) || e); }
        syncGraphDiary();
        renderStats();
        renderList();
        renderSearchCount();
        setSaveLabel();
        click(400);
        toast("УДАЛИЛ");
    }

    function deleteDate(date) {
        if (!isValidDateKey(date)) return;
        const entry = findEntry(date);
        if (!entry) return;
        if (typeof confirm === "function" && !confirm("Удалить запись «" + humanDate(date) + "»? Отменить не получится.")) return;
        removeEntry(date);
        ui.saving = false;
        try { scheduleServerSaveSoon(); ui.savedAt = Date.now(); } catch (e) { ui.saveError = String((e && e.message) || e); }
        syncGraphDiary();
        if (date === selectedDate()) fillEditor();
        renderStats();
        renderList();
        renderSearchCount();
        setSaveLabel();
        click(400);
        toast("УДАЛИЛ");
    }

    // Очистить поле = удалить текст/теги/настроение у выбранной даты.
    function clearCurrent() {
        const date = selectedDate();
        const ta = typeof document !== "undefined" && document.getElementById ? document.getElementById("d-text") : null;
        const tagsEl = typeof document !== "undefined" && document.getElementById ? document.getElementById("d-tags") : null;
        if (ta) ta.value = "";
        if (tagsEl) tagsEl.value = "";
        ui.mood = null;
        ui.moodPicked = true;      // именно null, а не «оставить как было»
        renderMoodScale();
        updateCounter();
        const entry = findEntry(date);
        if (!entry) { toast("ПОЛЯ ПУСТЫ"); return; }
        if (typeof confirm === "function" && !confirm("Очистить запись «" + humanDate(date) + "»?")) {
            fillEditor();
            return;
        }
        removeEntry(date);
        try { scheduleServerSaveSoon(); ui.savedAt = Date.now(); } catch (e) { ui.saveError = String((e && e.message) || e); }
        syncGraphDiary();
        renderStats();
        renderList();
        renderSearchCount();
        setSaveLabel();
        click(380);
        toast("ОЧИСТИЛ");
    }

    function pickMood(value) {
        const m = normalizeMood(value);
        ui.mood = ui.mood === m ? null : m;   // повторный клик снимает оценку
        ui.moodPicked = true;
        renderMoodScale();
        renderList();
        scheduleAutosave();
        click(560);
    }

    function setQuery(value) {
        ui.query = cleanText(String(value == null ? "" : value)).slice(0, 60);
        renderList();
        renderSearchCount();
    }

    /* ======================= ОБРАБОТЧИКИ ======================= */

    const handlers = {
        click: function (ev) {
            const target = ev && ev.target;
            if (!target || typeof target.closest !== "function") return;
            const root = document.getElementById(VIEW_ID);
            if (!root || !root.contains || !root.contains(target)) return;

            const moodBtn = target.closest("[data-m]");
            if (moodBtn) { pickMood(moodBtn.getAttribute("data-m")); return; }

            const nav = target.closest("[data-d]");
            if (nav) {
                const kind = nav.getAttribute("data-d");
                if (kind === "today") goToday();
                else if (kind === "prev") shiftDate(-1);
                else if (kind === "next") shiftDate(1);
                return;
            }

            const act = target.closest("[data-act]");
            if (act) {
                const kind = act.getAttribute("data-act");
                if (kind === "save") saveNow();
                else if (kind === "delete") deleteCurrent();
                else if (kind === "clear") clearCurrent();
                return;
            }

            const del = target.closest("[data-del]");
            if (del) {
                ev.stopPropagation();
                deleteDate(del.getAttribute("data-del"));
                return;
            }

            const entry = target.closest(".d-entry");
            if (entry) {
                selectDate(entry.getAttribute("data-date"));
            }
        },
        input: function (ev) {
            const target = ev && ev.target;
            if (!target || !target.id) return;
            if (target.id === "d-text") {
                updateCounter();
                scheduleAutosave();
            } else if (target.id === "d-tags") {
                scheduleAutosave();
            } else if (target.id === "d-search") {
                setQuery(target.value);
            }
        },
        change: function (ev) {
            const target = ev && ev.target;
            if (!target || !target.id) return;
            if (target.id === "d-date") {
                if (isValidDateKey(target.value)) selectDate(target.value);
                else if (target.setAttribute) target.setAttribute("value", selectedDate());
            }
        },
        keydown: function (ev) {
            const target = ev && ev.target;
            if (!target || typeof target.closest !== "function") return;
            // Ctrl/Cmd + S — сохранить сразу, не дожидаясь дебаунса.
            if ((ev.ctrlKey || ev.metaKey) && (ev.key === "s" || ev.key === "S")) {
                if (target.closest("#" + VIEW_ID)) {
                    ev.preventDefault();
                    saveNow();
                    return;
                }
            }
            // Enter на карточке записи открывает её (доступность).
            const entry = target.closest(".d-entry");
            if (entry && (ev.key === "Enter" || ev.key === " ")) {
                ev.preventDefault();
                selectDate(entry.getAttribute("data-date"));
            }
        }
    };

    function bindEvents() {
        if (bound) return;
        if (typeof document === "undefined" || !document.addEventListener) return;
        bound = true;
        document.addEventListener("click", handlers.click, false);
        document.addEventListener("input", handlers.input, false);
        document.addEventListener("change", handlers.change, false);
        document.addEventListener("keydown", handlers.keydown, false);

        // Уход со страницы: вкладка скрыта, приложение свернули в Telegram,
        // закрыли вкладку — отложенное сохранение надо доделать СЕЙЧАС.
        document.addEventListener("visibilitychange", function () {
            if (typeof document.hidden === "boolean" && document.hidden) flushDiarySave();
        }, false);
        if (typeof window !== "undefined" && window && typeof window.addEventListener === "function") {
            window.addEventListener("pagehide", function () { flushDiarySave(); }, false);
            window.addEventListener("beforeunload", function () { flushDiarySave(); }, false);
        }
    }

    /* ======================= ПЕРЕКЛЮЧЕНИЕ ВКЛАДКИ ======================= */

    // Подписка на switchView с побочным эффектом: при открытии дневника
    // вкладка отрисовывается и получает фокус. Сам switchView уже сделает
    // switchView('diary'), поэтому не перехватываем — только дорисовываем.
    function patchSwitchView() {
        if (typeof switchView !== "function") return;   // другого модуля может не быть
        if (switchView.__diaryPatched) return;
        const original = switchView;
        const wrapped = function (name) {
            // Не даём упасть, если целевой секции ещё нет (секция чужого
            // модуля не загрузилась) — приложение не должно ломаться.
            const res = original.apply(this, arguments);
            try {
                if (document.getElementById(VIEW_ID)) {
                    ensureView();
                    bindEvents();
                    if (name === "diary") {
                        ensureDiary();
                        if (!ui.selectedDate) ui.selectedDate = todayIso();
                        fillEditor();
                        renderStats();
                        renderSearchCount();
                        renderList();
                    }
                }
            } catch (e) {
                if (typeof console !== "undefined" && console.warn) console.warn("[diary] ошибка отрисовки:", e && e.message);
            }
            return res;
        };
        wrapped.__diaryPatched = true;
        wrapped.__diaryOriginal = original;
        switchView = wrapped;
    }

    /* ======================= ИНИЦИАЛИЗАЦИЯ ======================= */

    function init() {
        if (typeof document === "undefined") return;
        try { injectStyles(); } catch (e) { /* стили — не критично */ }
        try { if (document.getElementById) ensureView(); } catch (e) { /* индекс мог не отдать DOM */ }
        bindEvents();
        patchSwitchView();
        try {
            if (typeof state !== "undefined" && state) {
                ensureDiary();
                // Чистка старого мусора — сохраняем, чтобы он не возвращался.
                saveStateLocalIfIdle();
            }
        } catch (e) { /* старое сохранение всё равно не должно ломать загрузку */ }
        ui.selectedDate = todayIso();
        try {
            fillEditor();
            renderDiary();
        } catch (e) { /* рендер на урезанном DOM */ }
    }

    /* Если при чтении сохранения пришлось чинить записи, фиксируем
       исправленное состояние локально, не заставляя сервер сохранять его
       немедленно. Отдельный try — localStorage может быть недоступен. */
    function saveStateLocalIfIdle() {
        if (typeof state === "undefined" || !state) return;
        const raw = Array.isArray(state.diary) ? state.diary.length : 0;
        const fixed = ensureDiary().length;
        if (raw === fixed) return;
        try {
            if (typeof saveStateLocal === "function") saveStateLocal();
        } catch (e) { /* приватный режим браузера */ }
    }

    /* Перечитать редактор и списки после внешней правки state.diary
       (например, вечерний ритуал записал итоги дня). Сначала снимаем
       отложенное автосохранение, иначе старый текст из полей затрёт
       только что добавленную запись. */
    function refreshFromState() {
        try {
            clearTimeout(saveTimer);
            saveTimer = null;
            ui.saving = false;
            ui.saveError = "";
            ensureDiary();
            fillEditor();
            renderStats();
            renderSearchCount();
            renderList();
            setSaveLabel();
            syncGraphDiary();
        } catch (e) { /* обновление не должно ломать экран */ }
    }

    init();

    // Публичный API модуля: может пригодиться другим модулям и проверкам.
    window.__DIARY = {
        MAX_TEXT: MAX_TEXT,
        MAX_TAGS: MAX_TAGS,
        MAX_TAG_LEN: MAX_TAG_LEN,
        MAX_ENTRIES: MAX_ENTRIES,
        AUTOSAVE_DELAY: AUTOSAVE_DELAY,
        today: todayIso,
        normalizeDiary: normalizeDiary,
        ensureDiary: ensureDiary,
        upsertEntry: upsertEntry,
        removeEntry: removeEntry,
        streak: diaryStreak,
        parseTags: parseTags,
        search: visibleEntries,
        encodeForServer: encodeDiary,
        decodeFromServer: decodeDiary,
        flush: flushDiarySave,
        saveNow: saveNow,
        selectDate: selectDate,
        stats: saveStats,
        refresh: refreshFromState
    };

    window.__MODULES = window.__MODULES || {};
    window.__MODULES['diary'] = true;
})();
