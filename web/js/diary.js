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
    /* ======================= СТИЛИ ======================= */

    /* Визуальный слой дневника. Все правила живут только внутри #view-diary и
       начинаются с html #view-diary — так они перебивают ранние правила
       ui_screens/ui_base независимо от порядка подключения. Палитра и приёмы
       те же, что у «Энергии» и «Привычек»: глубокие тёмные карточки, тёплый
       янтарный акцент, тонкие линии, SVG-плитки и кольцо-индикатор. */
    function injectStyles() {
        if (typeof document === "undefined" || !document.createElement) return;
        if (document.getElementById(STYLE_ID)) return;
        const V = "html #" + VIEW_ID;
        const css = [
            "/* ---- токены ---- */",
            V + " { --d-gold:#e2be7d; --d-hi:#f7e3b6; --d-bright:#fbeccd; --d-dim:#8a7550;",
            "  --d-text:#ece7dc; --d-mute:#8b857a; --d-faint:rgba(139,133,122,.68);",
            "  --d-line:rgba(232,226,213,.085); --d-line-2:rgba(232,226,213,.16);",
            "  --d-panel:#121318; --d-ok:#8fd6b4; --d-danger:#e07a52;",
            "  --d-sans:\"Segoe UI\",system-ui,-apple-system,Roboto,sans-serif;",
            "  --d-mono:\"JetBrains Mono\",ui-monospace,Consolas,monospace;",
            "  --d-ease:cubic-bezier(.22,.61,.36,1);",
            "  font-family:var(--d-sans); color:var(--d-text); }",
            V + " svg.d-ic{display:block; flex:0 0 auto; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round;}",

            "/* ---- шапка-герой ---- */",
            V + " .d-hero{position:relative; display:flex; align-items:center; gap:14px; margin:0 0 12px; padding:18px 16px 17px; border-radius:20px; border:1px solid var(--d-line); background:radial-gradient(130% 150% at 92% -10%, rgba(226,190,125,.16), transparent 55%), radial-gradient(100% 130% at -5% 110%, rgba(127,174,135,.07), transparent 60%), linear-gradient(165deg,#17181c 0%,#121317 55%,#0e0f12 100%); box-shadow:0 16px 36px rgba(0,0,0,.32), inset 0 1px 0 rgba(255,255,255,.04); overflow:hidden; isolation:isolate; animation:d-fade .45s var(--d-ease) both;}",
            V + " .d-hero::before{content:\"\"; position:absolute; inset:0; z-index:-1; opacity:.55; pointer-events:none; background-image:linear-gradient(rgba(232,226,213,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(232,226,213,.035) 1px, transparent 1px); background-size:26px 26px; -webkit-mask-image:radial-gradient(120% 120% at 100% 0%, #000 0%, transparent 72%); mask-image:radial-gradient(120% 120% at 100% 0%, #000 0%, transparent 72%);}",
            V + " .d-hero::after{content:\"\"; position:absolute; right:-34px; top:-46px; width:170px; height:170px; border-radius:50%; background:radial-gradient(circle, rgba(226,190,125,.16), transparent 65%); filter:blur(4px); z-index:-1; pointer-events:none;}",
            V + " .d-hero-main{position:relative; z-index:1; flex:1 1 auto; min-width:0;}",
            V + " .d-hero-kicker{display:flex; align-items:center; gap:8px; font-family:var(--d-mono); font-size:9.5px; line-height:1.4; font-weight:600; letter-spacing:.16em; text-transform:uppercase; color:var(--d-gold);}",
            V + " .d-hero-kicker::before{content:\"\"; flex:0 0 18px; width:18px; height:1px; background:linear-gradient(90deg,var(--d-gold),transparent);}",
            V + " .d-hero-date{margin-top:10px; display:flex; flex-direction:column; align-items:flex-start; font-family:var(--d-sans); font-size:20px; line-height:1.2; color:var(--d-hi);}",
            V + " .d-hero-day{font-family:var(--d-sans); font-size:clamp(19px,5.6vw,26px); font-weight:700; line-height:1.16; letter-spacing:-.01em; color:var(--d-hi); text-shadow:0 2px 18px rgba(226,190,125,.18); text-wrap:balance;}",
            V + " .d-hero-sep{display:none;}",
            V + " .d-hero-wd{margin-top:7px; font-family:var(--d-mono); font-size:9px; line-height:1.3; letter-spacing:.16em; text-transform:uppercase; color:var(--d-mute);}",
            V + " .d-hero-line{margin:10px 0 0; max-width:34ch; font-family:var(--d-sans); font-size:12px; line-height:1.55; color:var(--d-mute);}",
            V + " .d-hero-chips{display:flex; flex-wrap:wrap; gap:6px; margin-top:12px;}",
            V + " .d-chip{display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:999px; border:1px solid var(--d-line-2); background:rgba(255,255,255,.03); font-family:var(--d-mono); font-size:8.5px; line-height:1.5; letter-spacing:.06em; text-transform:uppercase; color:#b9b2a4; white-space:nowrap;}",
            V + " .d-chip::before{content:\"\"; width:4px; height:4px; border-radius:50%; background:var(--d-gold); opacity:.85; box-shadow:0 0 6px rgba(226,190,125,.7);}",

            "/* ---- кольцо настроения ---- */",
            V + " .d-gauge{position:relative; z-index:1; flex:0 0 92px; width:92px; height:92px; display:flex; align-items:center; justify-content:center;}",
            V + " .d-gauge svg{position:absolute; inset:0; width:100%; height:100%; display:block; overflow:visible;}",
            V + " .d-gauge-orbit{fill:none; stroke:rgba(226,190,125,.24); stroke-width:1; stroke-dasharray:1 5; stroke-linecap:round; transform-origin:50% 50%; animation:d-spin 46s linear infinite;}",
            V + " .d-gauge-bg{fill:none; stroke:rgba(232,226,213,.075); stroke-width:6.5;}",
            V + " .d-gauge-fg{fill:none; stroke:url(#dMoodGrad); stroke-width:6.5; stroke-linecap:round; stroke-dasharray:232.48; stroke-dashoffset:232.48; transform:rotate(-90deg); transform-origin:50% 50%; transition:stroke-dashoffset .7s var(--d-ease), opacity .3s var(--d-ease); filter:drop-shadow(0 0 5px rgba(226,190,125,.35));}",
            V + " .d-gauge.is-empty .d-gauge-fg{opacity:0;}",
            V + " .d-gauge-mid{position:relative; display:flex; flex-direction:column; align-items:center; justify-content:center; line-height:1; text-align:center; pointer-events:none;}",
            V + " .d-gauge-mid b{font-family:var(--d-mono); font-size:26px; font-weight:600; line-height:1; letter-spacing:-.02em; color:var(--d-bright); text-shadow:0 0 16px rgba(226,190,125,.35); transition:color .25s var(--d-ease);}",
            V + " .d-gauge.is-empty .d-gauge-mid b{color:rgba(236,231,220,.32); text-shadow:none;}",
            V + " .d-gauge-cap{margin-top:5px; font-family:var(--d-mono); font-size:7px; font-style:normal; line-height:1; letter-spacing:.08em; text-transform:uppercase; color:var(--d-mute);}",

            "/* ---- статистика ---- */",
            V + " .d-stats{display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; margin:0 0 12px;}",
            V + " .d-stat{position:relative; display:flex; flex-direction:column; align-items:flex-start; gap:0; min-width:0; padding:13px 13px 12px; border-radius:16px; border:1px solid var(--d-line); background:radial-gradient(120% 140% at 100% 0%, rgba(226,190,125,.08), transparent 60%), linear-gradient(180deg,#15161b 0%,#101116 100%); box-shadow:0 8px 20px rgba(0,0,0,.18), inset 0 1px 0 rgba(255,255,255,.035); overflow:hidden; transition:border-color .2s var(--d-ease), transform .2s var(--d-ease), box-shadow .2s var(--d-ease); animation:d-fade .45s var(--d-ease) both;}",
            V + " .d-stat:nth-child(2){animation-delay:.07s;}",
            V + " .d-stat:hover{border-color:rgba(226,190,125,.24); transform:translateY(-1px); box-shadow:0 12px 24px rgba(0,0,0,.24), inset 0 1px 0 rgba(255,255,255,.04);}",
            V + " .d-stat-top{display:flex; align-items:flex-start; justify-content:space-between; gap:8px; width:100%;}",
            V + " .d-stat .l{margin:2px 0 0; font-family:var(--d-mono); font-size:8.5px; line-height:1.4; letter-spacing:.12em; text-transform:uppercase; color:var(--d-mute); white-space:normal; overflow-wrap:anywhere;}",
            V + " .d-stat-ic{flex:0 0 34px; width:34px; height:34px; display:inline-flex; align-items:center; justify-content:center; border-radius:11px; border:1px solid rgba(226,190,125,.24); background:linear-gradient(160deg, rgba(226,190,125,.17), rgba(226,190,125,.04)); color:var(--d-hi); box-shadow:inset 0 1px 0 rgba(255,255,255,.06), 0 6px 14px rgba(0,0,0,.2);}",
            V + " .d-stat-ic svg.d-ic{width:18px; height:18px; flex:0 0 18px;}",
            V + " .d-stat .v{margin-top:5px; font-family:var(--d-mono); font-size:22px; font-weight:600; line-height:1.12; letter-spacing:-.01em; color:var(--d-hi); white-space:nowrap;}",
            V + " .d-stat-sub{margin-top:3px; font-family:var(--d-sans); font-size:10.5px; line-height:1.4; color:var(--d-faint);}",

            "/* ---- карточки-панели ---- */",
            V + " .t-panel.d-card{position:relative; margin:0 0 12px; padding:16px; border-radius:18px; border:1px solid var(--d-line); background:radial-gradient(90% 70% at 100% 0%, rgba(226,190,125,.05), transparent 60%), linear-gradient(180deg, rgba(255,255,255,.022), transparent 90px), var(--d-panel); box-shadow:0 10px 26px rgba(0,0,0,.22); transition:border-color .2s var(--d-ease); animation:d-fade .45s var(--d-ease) both;}",
            V + " .t-panel.d-card:hover{border-color:var(--d-line-2);}",
            V + " .t-panel.d-card::before, " + V + " .t-panel.d-card::after{display:none;}",
            V + " .d-phead{display:flex; align-items:center; gap:10px; margin:0 0 14px; padding:0 0 12px; border-bottom:1px solid var(--d-line);}",
            V + " .d-phead-ic{flex:0 0 32px; width:32px; height:32px; display:inline-flex; align-items:center; justify-content:center; border-radius:10px; border:1px solid rgba(226,190,125,.24); background:linear-gradient(160deg, rgba(226,190,125,.16), rgba(226,190,125,.04)); color:var(--d-hi);}",
            V + " .d-phead-ic svg.d-ic{width:16px; height:16px; flex:0 0 16px;}",
            V + " .d-phead-t{flex:1 1 auto; min-width:0;}",
            V + " .d-phead-k{font-family:var(--d-mono); font-size:8px; line-height:1.3; letter-spacing:.14em; text-transform:uppercase; color:var(--d-dim);}",
            V + " .d-phead-h{margin-top:3px; font-family:var(--d-sans); font-size:14px; font-weight:600; line-height:1.3; letter-spacing:.005em; color:var(--d-text);}",
            V + " .d-phead-meta{flex:0 0 auto; margin-left:auto; font-family:var(--d-mono); font-size:9px; line-height:1.4; letter-spacing:.05em; color:var(--d-mute); white-space:nowrap;}",
            V + " #d-found{display:inline-flex; align-items:center; padding:4px 9px; border-radius:999px; border:1px solid rgba(226,190,125,.2); background:rgba(226,190,125,.06); color:var(--d-gold); font-family:var(--d-mono); font-size:8.5px; line-height:1.4; letter-spacing:.08em; white-space:nowrap;}",

            "/* ---- навигация по датам ---- */",
            V + " .d-nav{display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; margin:0 0 2px;}",
            V + " .d-nav .t-btn{display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:40px; padding:8px 6px; border:1px solid var(--d-line-2); border-radius:12px; background:rgba(255,255,255,.02); color:#d7d1c6; font-family:var(--d-sans); font-size:12px; font-weight:500; line-height:1.2; letter-spacing:.01em; text-transform:none; cursor:pointer; transition:background .18s var(--d-ease), border-color .18s var(--d-ease), color .18s var(--d-ease), transform .12s var(--d-ease);}",
            V + " .d-nav .t-btn:hover{border-color:rgba(226,190,125,.34); background:rgba(226,190,125,.06); color:var(--d-hi);}",
            V + " .d-nav .t-btn:active{transform:scale(.97);}",
            V + " .d-nav .t-btn svg.d-ic{width:15px; height:15px; flex:0 0 15px; color:var(--d-gold); opacity:.85;}",

            "/* ---- поля ---- */",
            V + " .d-field-label{display:flex; align-items:center; gap:6px; margin:14px 0 0; font-family:var(--d-mono); font-size:8.5px; line-height:1.4; letter-spacing:.12em; text-transform:uppercase; color:var(--d-mute);}",
            V + " label.d-field-label{cursor:pointer;}",
            V + " .d-field-label svg.d-ic{width:13px; height:13px; flex:0 0 13px; color:var(--d-gold); opacity:.85;}",
            V + " .d-fl-hint{margin-left:auto; padding-left:8px; font-family:var(--d-mono); font-size:8px; line-height:1.4; letter-spacing:.04em; text-transform:none; color:rgba(139,133,122,.6); white-space:nowrap;}",
            V + " .d-date{margin-top:8px;}",
            V + " .d-date input{display:block; width:100%; min-height:44px; margin:0; padding:10px 12px; border:1px solid var(--d-line); border-radius:12px; background:linear-gradient(180deg,#0c0d11,#0f1014); color:var(--d-text); font-family:var(--d-sans); font-size:13px; line-height:1.4; color-scheme:dark; outline:none; transition:border-color .18s var(--d-ease), box-shadow .18s var(--d-ease);}",
            V + " .d-date input:hover{border-color:var(--d-line-2);}",
            V + " .d-date input:focus{border-color:rgba(226,190,125,.45); box-shadow:0 0 0 3px rgba(226,190,125,.08);}",
            V + " .d-date input::-webkit-calendar-picker-indicator{opacity:.65; cursor:pointer;}",
            V + " .d-mood{display:grid; grid-template-columns:repeat(10,minmax(0,1fr)); gap:4px; margin-top:8px;}",
            V + " .d-mood-btn{min-height:40px; padding:8px 0; border:1px solid var(--d-line); border-radius:10px; background:rgba(255,255,255,.028); color:var(--d-mute); font-family:var(--d-mono); font-size:11px; font-weight:600; line-height:1; cursor:pointer; transition:background .16s var(--d-ease), border-color .16s var(--d-ease), color .16s var(--d-ease), transform .12s var(--d-ease), box-shadow .16s var(--d-ease);}",
            V + " .d-mood-btn:hover{border-color:rgba(226,190,125,.4); background:rgba(226,190,125,.06); color:var(--d-text); transform:translateY(-1px);}",
            V + " .d-mood-btn:active{transform:scale(.95);}",
            V + " .d-mood-btn.sel{border-color:rgba(247,227,182,.55); background:linear-gradient(180deg,#f4dba6 0%,#e2be7d 55%,#d2a85f 100%); color:#1b1409; font-weight:700; box-shadow:0 6px 16px rgba(226,190,125,.24), inset 0 1px 0 rgba(255,255,255,.35); transform:translateY(-1px);}",
            V + " .d-mood-btn.sel:hover{color:#1b1409;}",
            V + " .d-mood-ends{display:flex; justify-content:space-between; margin-top:6px; padding:0 2px; font-family:var(--d-mono); font-size:8px; line-height:1.3; letter-spacing:.08em; text-transform:uppercase; color:rgba(139,133,122,.62);}",
            V + " .d-textarea{display:block; width:100%; min-height:176px; margin-top:8px; padding:13px 14px; resize:vertical; border:1px solid var(--d-line); border-radius:14px; background:linear-gradient(180deg,#0b0c10 0%,#0e0f13 100%); color:var(--d-text); font-family:var(--d-sans); font-size:13px; line-height:1.65; outline:none; transition:border-color .18s var(--d-ease), box-shadow .18s var(--d-ease);}",
            V + " .d-textarea:hover{border-color:var(--d-line-2);}",
            V + " .d-textarea:focus{border-color:rgba(226,190,125,.45); box-shadow:0 0 0 3px rgba(226,190,125,.08);}",
            V + " .d-textarea::placeholder, " + V + " #d-tags::placeholder, " + V + " .d-search::placeholder{color:rgba(139,133,122,.55);}",
            V + " .d-foot{display:flex; align-items:center; justify-content:space-between; gap:10px; margin-top:8px;}",
            V + " .d-counter{font-family:var(--d-mono); font-size:9.5px; line-height:1.4; letter-spacing:.06em; color:var(--d-mute);}",
            V + " .d-counter.over{color:var(--d-danger);}",
            V + " .d-save-state{display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border:1px solid var(--d-line); border-radius:999px; background:rgba(255,255,255,.025); font-family:var(--d-mono); font-size:8.5px; font-weight:600; line-height:1.4; letter-spacing:.08em; text-transform:uppercase; color:var(--d-mute); white-space:nowrap; transition:color .2s var(--d-ease), border-color .2s var(--d-ease), background .2s var(--d-ease);}",
            V + " .d-save-state::before{content:\"\"; width:6px; height:6px; flex:0 0 6px; border-radius:50%; background:currentColor; opacity:.8;}",
            V + " .d-save-state.saving{color:var(--d-gold); border-color:rgba(226,190,125,.28); background:rgba(226,190,125,.06);}",
            V + " .d-save-state.saving::before{animation:d-pulse 1s ease-in-out infinite;}",
            V + " .d-save-state.saved{color:var(--d-ok); border-color:rgba(143,214,180,.3); background:rgba(143,214,180,.08);}",
            V + " .d-save-state.error{color:var(--d-danger); border-color:rgba(224,122,82,.35); background:rgba(224,122,82,.08);}",
            V + " #d-tags{display:block; width:100%; min-height:44px; margin-top:8px; padding:10px 12px; border:1px solid var(--d-line); border-radius:12px; background:linear-gradient(180deg,#0c0d11,#0f1014); color:var(--d-text); font-family:var(--d-sans); font-size:13px; line-height:1.4; outline:none; transition:border-color .18s var(--d-ease), box-shadow .18s var(--d-ease);}",
            V + " #d-tags:hover{border-color:var(--d-line-2);}",
            V + " #d-tags:focus{border-color:rgba(226,190,125,.45); box-shadow:0 0 0 3px rgba(226,190,125,.08);}",

            "/* ---- кнопки действий ---- */",
            V + " .d-actions{display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:14px;}",
            V + " .d-actions .t-btn{display:inline-flex; align-items:center; justify-content:center; gap:7px; min-height:44px; padding:10px 10px; border:1px solid var(--d-line-2); border-radius:13px; background:rgba(255,255,255,.025); color:#d7d1c6; font-family:var(--d-sans); font-size:12.5px; font-weight:500; line-height:1.2; letter-spacing:.01em; text-transform:none; cursor:pointer; transition:background .18s var(--d-ease), border-color .18s var(--d-ease), color .18s var(--d-ease), transform .12s var(--d-ease), box-shadow .18s var(--d-ease);}",
            V + " .d-actions .t-btn svg.d-ic{width:15px; height:15px; flex:0 0 15px;}",
            V + " .d-actions .t-btn:hover{border-color:rgba(226,190,125,.34); background:rgba(226,190,125,.06); color:var(--d-hi);}",
            V + " .d-actions .t-btn:active{transform:scale(.97);}",
            V + " .d-actions .d-primary{grid-column:1 / -1; min-height:48px; border-color:rgba(247,227,182,.5); background:linear-gradient(180deg,#f4dba6 0%,#e2be7d 55%,#d2a85f 100%); color:#1b1409; font-weight:700; font-size:13px; letter-spacing:.01em; box-shadow:0 10px 24px rgba(226,190,125,.22), inset 0 1px 0 rgba(255,255,255,.35);}",
            V + " .d-actions .d-primary svg.d-ic{stroke-width:2.2;}",
            V + " .d-actions .d-primary:hover{border-color:rgba(247,227,182,.75); background:linear-gradient(180deg,#f8e3b6 0%,#eac98b 55%,#d9b069 100%); color:#1b1409; box-shadow:0 12px 28px rgba(226,190,125,.3), inset 0 1px 0 rgba(255,255,255,.4);}",
            V + " .d-actions .d-primary:active{transform:scale(.975);}",
            V + " .d-actions .d-danger{height:auto; border-color:rgba(224,122,82,.28); background:rgba(224,122,82,.035); color:#dfa089;}",
            V + " .d-actions .d-danger:hover{border-color:rgba(224,122,82,.5); background:rgba(224,122,82,.11); color:#f2b69f;}",
            V + " .d-hint{display:flex; align-items:flex-start; gap:8px; margin-top:12px; font-family:var(--d-sans); font-size:11px; line-height:1.6; letter-spacing:0; color:var(--d-mute); text-transform:none;}",
            V + " .d-hint svg.d-ic{width:14px; height:14px; flex:0 0 14px; margin-top:2px; color:var(--d-dim);}",
            V + " .d-hint span{flex:1 1 auto; min-width:0;}",
            V + " .d-nav .t-btn:focus-visible, " + V + " .d-mood-btn:focus-visible, " + V + " .d-actions .t-btn:focus-visible, " + V + " .d-entry:focus-visible, " + V + " .d-entry-del:focus-visible{outline:2px solid rgba(247,227,182,.55); outline-offset:2px;}",

            "/* ---- архив и поиск ---- */",
            V + " .d-search-wrap{position:relative; margin:0 0 10px;}",
            V + " .d-search-wrap > svg.d-ic{position:absolute; left:12px; top:50%; transform:translateY(-50%); width:16px; height:16px; flex:0 0 16px; color:var(--d-mute); pointer-events:none; z-index:1; transition:color .18s var(--d-ease);}",
            V + " .d-search-wrap:focus-within > svg.d-ic{color:var(--d-gold);}",
            V + " .d-search{display:block; width:100%; min-height:44px; margin:0; padding:10px 12px 10px 36px; border:1px solid var(--d-line); border-radius:12px; background:rgba(255,255,255,.025); color:var(--d-text); font-family:var(--d-sans); font-size:12.5px; line-height:1.4; color-scheme:dark; outline:none; -webkit-appearance:none; appearance:none; transition:border-color .18s var(--d-ease), box-shadow .18s var(--d-ease), background .18s var(--d-ease);}",
            V + " .d-search:hover{border-color:var(--d-line-2);}",
            V + " .d-search:focus{border-color:rgba(226,190,125,.45); background:rgba(226,190,125,.03); box-shadow:0 0 0 3px rgba(226,190,125,.08);}",
            V + " .d-list{display:grid; gap:10px;}",

            "/* ---- карточка записи ---- */",
            V + " .d-entry{position:relative; padding:13px 14px 11px; margin:0; border:1px solid var(--d-line); border-radius:16px; background:linear-gradient(160deg, rgba(255,255,255,.035), rgba(255,255,255,.012) 60%), #101116; box-shadow:0 6px 16px rgba(0,0,0,.14); cursor:pointer; overflow:hidden; transition:border-color .2s var(--d-ease), background .2s var(--d-ease), transform .2s var(--d-ease), box-shadow .2s var(--d-ease);}",
            V + " .d-entry::before{content:\"\"; position:absolute; left:0; top:14px; bottom:14px; width:3px; border-radius:0 3px 3px 0; background:linear-gradient(180deg,#f7e3b6,#c9a460); opacity:0; transition:opacity .2s var(--d-ease);}",
            V + " .d-entry:hover{border-color:rgba(226,190,125,.24); background:linear-gradient(160deg, rgba(226,190,125,.06), rgba(226,190,125,.015) 60%), #121318; transform:translateY(-1px); box-shadow:0 10px 22px rgba(0,0,0,.22);}",
            V + " .d-entry:hover::before{opacity:.5;}",
            V + " .d-entry.current{border-color:rgba(226,190,125,.34); background:linear-gradient(160deg, rgba(226,190,125,.085), rgba(226,190,125,.018) 60%), #121318; box-shadow:0 10px 24px rgba(0,0,0,.24), inset 0 1px 0 rgba(255,255,255,.04);}",
            V + " .d-entry.current::before, " + V + " .d-entry.current:hover::before{opacity:1;}",
            V + " .d-entry-head{display:flex; align-items:center; justify-content:space-between; gap:8px;}",
            V + " .d-entry-date{display:inline-flex; align-items:center; gap:6px; min-width:0; font-family:var(--d-sans); font-size:12px; font-weight:600; line-height:1.4; letter-spacing:.005em; text-transform:none; color:var(--d-hi);}",
            V + " .d-entry-date svg.d-ic{width:14px; height:14px; flex:0 0 14px; color:var(--d-gold); opacity:.8; stroke-width:1.7;}",
            V + " .d-entry-mood{flex:0 0 auto; display:inline-flex; align-items:center; gap:4px; padding:3px 8px 3px 7px; border:1px solid rgba(226,190,125,.24); border-radius:999px; background:rgba(226,190,125,.08); font-family:var(--d-mono); font-size:9.5px; font-weight:600; line-height:1.3; letter-spacing:.02em; color:var(--d-bright); white-space:nowrap;}",
            V + " .d-entry-mood svg.d-ic{width:13px; height:13px; flex:0 0 13px; color:var(--d-gold); stroke-width:1.7;}",
            V + " .d-entry-badge{display:inline-flex; align-items:center; margin-top:8px; padding:2px 8px; border:1px solid rgba(226,190,125,.2); border-radius:999px; background:rgba(226,190,125,.06); font-family:var(--d-mono); font-size:8px; font-weight:600; line-height:1.5; letter-spacing:.12em; text-transform:uppercase; color:var(--d-gold);}",
            V + " .d-entry-text{margin-top:8px; font-family:var(--d-sans); font-size:12.5px; line-height:1.62; color:#d9d3c6; white-space:pre-wrap; word-break:break-word; overflow-wrap:anywhere;}",
            V + " .d-entry:not(.current) .d-entry-text{display:-webkit-box; -webkit-line-clamp:6; -webkit-box-orient:vertical; overflow:hidden;}",
            V + " .d-entry-empty{margin-top:8px; font-family:var(--d-sans); font-size:11.5px; line-height:1.5; font-style:italic; color:var(--d-faint);}",
            V + " .d-tags{display:flex; flex-wrap:wrap; gap:5px; margin-top:9px;}",
            V + " .d-tag{display:inline-flex; align-items:center; padding:3px 8px; border:1px solid rgba(226,190,125,.2); border-radius:999px; background:rgba(226,190,125,.055); font-family:var(--d-mono); font-size:9px; line-height:1.4; letter-spacing:.02em; text-transform:none; color:#d9c093;}",
            V + " .d-entry-foot{display:flex; justify-content:flex-end; margin-top:4px;}",
            V + " .d-entry-del{display:inline-flex; align-items:center; gap:5px; margin:0; padding:5px 8px; border:1px solid transparent; border-radius:8px; background:transparent; font-family:var(--d-mono); font-size:8.5px; line-height:1.4; letter-spacing:.08em; text-transform:uppercase; color:rgba(139,133,122,.82); cursor:pointer; transition:color .16s var(--d-ease), border-color .16s var(--d-ease), background .16s var(--d-ease);}",
            V + " .d-entry-del svg.d-ic{width:12px; height:12px; flex:0 0 12px; stroke-width:1.7;}",
            V + " .d-entry-del:hover{color:var(--d-danger); border-color:rgba(224,122,82,.3); background:rgba(224,122,82,.08);}",

            "/* ---- пустые состояния ---- */",
            V + " .d-empty{display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; margin:0; padding:26px 16px 24px; text-align:center; border:1px dashed rgba(226,190,125,.22); border-radius:16px; background:radial-gradient(120% 130% at 50% 0%, rgba(226,190,125,.06), transparent 72%), linear-gradient(180deg,#121317,#0e0f12);}",
            V + " .d-empty-art{display:block; width:64px; height:64px; flex:0 0 64px; color:var(--d-dim); opacity:.95;}",
            V + " .d-empty-art svg{display:block; width:100%; height:100%; overflow:visible;}",
            V + " .d-empty-t{font-family:var(--d-sans); font-size:13px; font-weight:600; line-height:1.4; color:var(--d-hi); letter-spacing:0; text-transform:none;}",
            V + " .d-empty-search .d-empty-t{max-width:30ch; font-size:12px; font-weight:600; color:var(--d-text); overflow-wrap:anywhere;}",
            V + " .d-empty-s{margin:0; max-width:36ch; font-family:var(--d-sans); font-size:11.5px; line-height:1.6; color:var(--d-mute);}",

            "/* ---- движение и адаптив ---- */",
            "@keyframes d-fade{from{opacity:0;}to{opacity:1;}}",
            "@keyframes d-spin{to{transform:rotate(360deg);}}",
            "@keyframes d-pulse{0%,100%{opacity:1;}50%{opacity:.3;}}",
            "@media (max-width:380px){",
            V + " .d-hero{padding:16px 14px 15px; gap:10px;}",
            V + " .d-gauge{flex:0 0 78px; width:78px; height:78px;}",
            V + " .d-gauge-mid b{font-size:22px;}",
            V + " .d-gauge-cap{font-size:6px;}",
            V + " .d-mood{grid-template-columns:repeat(5,minmax(0,1fr));}",
            V + " .d-stats{gap:8px;}",
            V + " .d-stat{padding:12px 11px 11px;}",
            V + " .d-stat .v{font-size:20px;}",
            V + " .d-nav{gap:6px;}",
            V + " .d-nav .t-btn{font-size:11.5px; padding:8px 4px; gap:4px;}",
            "}",
            "@media (prefers-reduced-motion:reduce){",
            V + " *, " + V + " *::before, " + V + " *::after{animation:none !important; transition:none !important;}",
            "}"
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
        // onclick, чтобы клик открывал вкладку.
        btn.onclick = function () {
            try { switchView("diary"); } catch (e) {
                if (typeof console !== "undefined" && console.warn) {
                    console.warn("[diary] не удалось открыть вкладку:", e && e.message);
                }
            }
        };
        dock.appendChild(btn);
    }

    /* Дата в шапке-герое: «17 декабря 2026 // четверг» раскладываем на два
       смысловых блока (дата + день недели). textContent #d-card-date при этом
       остаётся прежним: разделитель « // » просто скрыт стилями. */
    function setHeroDate(date) {
        if (typeof document === "undefined" || !document.getElementById) return;
        const el = document.getElementById("d-card-date");
        if (!el) return;
        const full = humanDate(date);
        const idx = full.indexOf(" // ");
        if (idx < 0) { el.textContent = full; return; }
        el.textContent = "";
        const day = document.createElement("span");
        day.className = "d-hero-day";
        day.textContent = full.slice(0, idx);
        const sep = document.createElement("span");
        sep.className = "d-hero-sep";
        sep.textContent = " // ";
        const wd = document.createElement("span");
        wd.className = "d-hero-wd";
        wd.textContent = full.slice(idx + 4);
        el.appendChild(day);
        el.appendChild(sep);
        el.appendChild(wd);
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
            search: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>',
            check: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.6 4.6L19 7.6"/></svg>',
            trash: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/></svg>',
            eraser: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 20-4-4a1.6 1.6 0 0 1 0-2.3l9.3-9.3a1.6 1.6 0 0 1 2.3 0l5.4 5.4a1.6 1.6 0 0 1 0 2.3L13.4 20"/><path d="M21 20H7"/><path d="m5.5 11.5 8.5 8.5"/></svg>',
            info: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6h.01"/></svg>',
            left: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
            right: '<svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>'
        };
        return '' +
            '<section class="d-hero" aria-label="Дневник">' +
                '<div class="d-hero-main">' +
                    '<div class="d-hero-kicker">Дневник</div>' +
                    '<div class="d-hero-date" id="d-card-date">нет</div>' +
                    '<p class="d-hero-line">Одна запись в день — для себя.</p>' +
                    '<div class="d-hero-chips">' +
                        '<span class="d-chip">Автосохранение</span>' +
                        '<span class="d-chip">до 2000 знаков</span>' +
                    '</div>' +
                '</div>' +
                '<div class="d-gauge is-empty" id="d-gauge" role="img" aria-label="Настроение дня: не выбрано">' +
                    '<svg viewBox="0 0 96 96" aria-hidden="true">' +
                        '<defs>' +
                            '<linearGradient id="dMoodGrad" x1="0" y1="0" x2="1" y2="1">' +
                                '<stop offset="0" stop-color="#8a7550"/>' +
                                '<stop offset=".5" stop-color="#e2be7d"/>' +
                                '<stop offset="1" stop-color="#fff0cc"/>' +
                            '</linearGradient>' +
                        '</defs>' +
                        '<circle class="d-gauge-orbit" cx="48" cy="48" r="45"/>' +
                        '<circle class="d-gauge-bg" cx="48" cy="48" r="37"/>' +
                        '<circle class="d-gauge-fg" id="d-gauge-ring" cx="48" cy="48" r="37"/>' +
                    '</svg>' +
                    '<span class="d-gauge-mid">' +
                        '<b id="d-gauge-num">—</b>' +
                        '<span class="d-gauge-cap">настроение</span>' +
                    '</span>' +
                '</div>' +
            '</section>' +
            '<div class="d-stats">' +
                '<div class="d-stat">' +
                    '<div class="d-stat-top"><div class="l">Записей</div><span class="d-stat-ic" aria-hidden="true">' + ic.book + '</span></div>' +
                    '<div class="v" id="d-count">0</div>' +
                    '<div class="d-stat-sub">за всё время</div>' +
                '</div>' +
                '<div class="d-stat">' +
                    '<div class="d-stat-top"><div class="l">Дней подряд</div><span class="d-stat-ic" aria-hidden="true">' + ic.flame + '</span></div>' +
                    '<div class="v" id="d-streak">0</div>' +
                    '<div class="d-stat-sub" id="d-streak-sub">начни сегодня</div>' +
                '</div>' +
            '</div>' +
            '<section class="t-panel d-card d-editor">' +
                '<div class="d-phead">' +
                    '<span class="d-phead-ic" aria-hidden="true">' + ic.pen + '</span>' +
                    '<div class="d-phead-t">' +
                        '<div class="d-phead-k">Редактор</div>' +
                        '<div class="d-phead-h">Запись дня</div>' +
                    '</div>' +
                    '<span class="d-phead-meta">1 день · 1 запись</span>' +
                '</div>' +
                '<div class="d-nav" role="group" aria-label="Переключение дат">' +
                    '<button class="t-btn" data-d="today" type="button" title="Перейти к сегодняшнему дню">' + ic.calendar + 'Сегодня</button>' +
                    '<button class="t-btn" data-d="prev" type="button" title="Предыдущий день" aria-label="Предыдущий день">' + ic.left + 'Раньше</button>' +
                    '<button class="t-btn" data-d="next" type="button" title="Следующий день" aria-label="Следующий день">Позже' + ic.right + '</button>' +
                '</div>' +
                '<label class="d-field-label" for="d-date">' + ic.calendar + '<span>Дата</span></label>' +
                '<div class="d-date"><input class="t-input" type="date" id="d-date" min="1900-01-01" max="2100-12-31" autocomplete="off"></div>' +
                '<div class="d-field-label">' + ic.smile + '<span>Настроение</span><span class="d-fl-hint">1–10 · необязательно</span></div>' +
                '<div class="d-mood" id="d-mood" role="group" aria-label="Оценка настроения от 1 до 10"></div>' +
                '<div class="d-mood-ends" aria-hidden="true"><span>тяжело</span><span>отлично</span></div>' +
                '<div class="d-field-label">' + ic.pen + '<span>Запись</span><span class="d-fl-hint">до 2000 знаков</span></div>' +
                '<textarea class="d-textarea" id="d-text" maxlength="2000" spellcheck="true" placeholder="Как прошёл день? Что зацепило?"></textarea>' +
                '<div class="d-foot">' +
                    '<span class="d-counter" id="d-counter">0 / 2000</span>' +
                    '<span class="d-save-state" id="d-save-state">нет</span>' +
                '</div>' +
                '<div class="d-field-label">' + ic.tag + '<span>Метки</span><span class="d-fl-hint">через запятую · до 8</span></div>' +
                '<input class="t-input" type="text" id="d-tags" maxlength="200" autocomplete="off" placeholder="спорт, работа, сон">' +
                '<div class="d-actions">' +
                    '<button class="t-btn t-btn-amber d-primary" data-act="save" type="button">' + ic.check + 'Сохранить</button>' +
                    '<button class="t-btn" data-act="delete" type="button">' + ic.trash + 'Удалить</button>' +
                    '<button class="t-btn d-danger" data-act="clear" type="button">' + ic.eraser + 'Очистить</button>' +
                '</div>' +
                '<div class="d-hint">' + ic.info + '<span>Текст сохраняется сам через ' + Math.round(AUTOSAVE_DELAY / 100) / 10 + ' с после ввода. «Сохранить» не обязательна, но сохранит сразу.</span></div>' +
            '</section>' +
            '<section class="t-panel d-card d-archive">' +
                '<div class="d-phead">' +
                    '<span class="d-phead-ic" aria-hidden="true">' + ic.book + '</span>' +
                    '<div class="d-phead-t">' +
                        '<div class="d-phead-k">Архив</div>' +
                        '<div class="d-phead-h">Мои записи</div>' +
                    '</div>' +
                    '<span class="d-phead-meta" id="d-found">0</span>' +
                '</div>' +
                '<div class="d-search-wrap">' + ic.search + '<input class="t-input d-search" type="search" id="d-search" maxlength="60" autocomplete="off" placeholder="Поиск по записям и меткам…" aria-label="Поиск по записям и меткам"></div>' +
                '<div class="d-list" id="d-list"></div>' +
            '</section>';
    }

    // Иллюстрация пустого архива: раскрытый блокнот в кольце-орбите.
    const EMPTY_ART = '<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">' +
        '<circle cx="32" cy="32" r="29" stroke="currentColor" stroke-opacity=".28" stroke-width="1" stroke-dasharray="2 5" stroke-linecap="round"/>' +
        '<circle cx="32" cy="32" r="23" fill="rgba(226,190,125,.05)" stroke="rgba(226,190,125,.22)" stroke-width="1"/>' +
        '<path d="M19 21.5c4.2-1.5 8.8-1.5 13 0v23c-4.2-1.5-8.8-1.5-13 0v-23Z" fill="rgba(226,190,125,.10)" stroke="#e2be7d" stroke-width="1.3" stroke-linejoin="round"/>' +
        '<path d="M32 21.5c4.2-1.5 8.8-1.5 13 0v23c-4.2-1.5-8.8-1.5-13 0" fill="rgba(255,255,255,.02)" stroke="#e2be7d" stroke-width="1.3" stroke-linejoin="round"/>' +
        '<path d="M32 21.5v23" stroke="#e2be7d" stroke-width="1.3"/>' +
        '<path d="M23 27h5M23 31h5M23 35h3" stroke="#f7e3b6" stroke-opacity=".6" stroke-width="1.2" stroke-linecap="round"/>' +
        '<path d="M47 5.5l1 2.7 2.7 1-2.7 1-1 2.7-1-2.7-2.7-1 2.7-1 1-2.7Z" fill="#f7e3b6" opacity=".85"/>' +
        '<circle cx="15" cy="45" r="1" fill="#e2be7d" opacity=".55"/>' +
        '</svg>';

    // Иллюстрация «ничего не найдено»: лупа с парой строк внутри.
    const EMPTY_SEARCH_ART = '<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">' +
        '<circle cx="32" cy="32" r="29" stroke="currentColor" stroke-opacity=".28" stroke-width="1" stroke-dasharray="2 5" stroke-linecap="round"/>' +
        '<circle cx="32" cy="32" r="23" fill="rgba(226,190,125,.04)" stroke="rgba(226,190,125,.18)" stroke-width="1"/>' +
        '<circle cx="29" cy="29" r="9.5" stroke="#e2be7d" stroke-width="1.8"/>' +
        '<path d="M36 36l8.5 8.5" stroke="#e2be7d" stroke-width="2" stroke-linecap="round"/>' +
        '<path d="M24.5 26h9M24.5 30h5.5" stroke="#f7e3b6" stroke-opacity=".6" stroke-width="1.3" stroke-linecap="round"/>' +
        '<circle cx="46" cy="18" r="1.1" fill="#f7e3b6" opacity=".7"/>' +
        '<circle cx="17" cy="43" r="1" fill="#e2be7d" opacity=".55"/>' +
        '</svg>';

    // Кольцо настроения в шапке: дуга заполняется пропорционально оценке 1..10.
    // Вызывается из renderMoodScale(), т.е. при каждом выборе/сбросе настроения.
    function renderMoodGauge() {
        if (typeof document === "undefined" || !document.getElementById) return;
        const box = document.getElementById("d-gauge");
        const ring = document.getElementById("d-gauge-ring");
        const num = document.getElementById("d-gauge-num");
        if (!ring || !num) return;
        const R = 37;                       // радиус дуги в viewBox 96×96
        const C = 2 * Math.PI * R;          // длина окружности ≈ 232.48
        const mood = normalizeMood(ui.mood);
        const frac = mood === null ? 0 : Math.max(0, Math.min(1, mood / 10));
        ring.style.strokeDasharray = C.toFixed(2);
        ring.style.strokeDashoffset = (C * (1 - frac)).toFixed(2);
        num.textContent = mood === null ? "—" : String(mood);
        if (box) {
            if (box.classList) box.classList.toggle("is-empty", mood === null);
            box.setAttribute("aria-label", mood === null
                ? "Настроение дня: не выбрано"
                : "Настроение дня: " + mood + " из 10");
        }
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
        renderMoodGauge();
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
            // data-u2art="1" — просим ui_screens.js не добавлять сюда свой
            // рисунок: у дневника собственный пустой образ (блокнот / лупа).
            box.innerHTML = ui.query
                ? '<div class="d-empty d-empty-search" data-u2art="1">' +
                      '<span class="d-empty-art" aria-hidden="true">' + EMPTY_SEARCH_ART + '</span>' +
                      '<div class="d-empty-t">Ничего не найдено по запросу «' + esc(ui.query) + '»</div>' +
                      '<p class="d-empty-s">Попробуй другое слово или выбери другую дату.</p>' +
                  '</div>'
                : '<div class="d-empty" data-u2art="1">' +
                      '<span class="d-empty-art" aria-hidden="true">' + EMPTY_ART + '</span>' +
                      '<div class="d-empty-t">Пока пусто</div>' +
                      '<p class="d-empty-s">Записей нет. Начни с сегодня: хватит одной строки.</p>' +
                  '</div>';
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
                '<div class="d-entry' + (date === cur ? " current" : "") + '" data-date="' + date + '" role="button" tabindex="0"' + (date === cur ? ' aria-current="true"' : "") + '>' +
                    '<div class="d-entry-head">' +
                        '<span class="d-entry-date"><svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>' + esc(humanDate(date)) + '</span>' +
                        (mood !== null ? '<span class="d-entry-mood"><svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/></svg>' + mood + '/10</span>' : "") +
                    '</div>' +
                    (badge ? '<span class="d-entry-badge">' + esc(badge) + '</span>' : "") +
                    // Текст дневника — самый свободный ввод в приложении:
                    // он ВСЕГДА проходит esc(); переводы строк сохраняет CSS
                    // (white-space: pre-wrap), а не <br>, иначе пришлось бы
                    // вставлять разметку в пользовательскую строку.
                    (e.text
                        ? '<div class="d-entry-text">' + esc(e.text) + '</div>'
                        : '<div class="d-entry-empty" data-u2art="1">только настроение, без текста</div>') +
                    tagsHtml +
                    '<div class="d-entry-foot">' +
                        '<button type="button" class="d-entry-del" data-del="' + date + '"><svg class="d-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/></svg>Удалить</button>' +
                    '</div>' +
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
        setHeroDate(date);
    }

    function renderStats() {
        if (typeof document === "undefined" || !document.getElementById) return;
        const list = ensureDiary();
        setText("d-count", list.length);
        const streak = diaryStreak(list);
        setText("d-streak", streak + " " + pluralDays(streak));
        setText("d-streak-sub", streak > 0 ? "без пропусков" : "начни сегодня");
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
