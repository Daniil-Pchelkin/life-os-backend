/* =====================================================================
   МОДУЛЬ «АРЕНА» — js/arena.js
   ---------------------------------------------------------------------
   Соревновательная часть приложения: блиц-дуэли на вопросы, асинхронные
   споры с разбором от «судьи» и сезонный рейтинг Эло.
   Спецификация — life-os-backend/DESIGN_ARENA.md.

   ГЛАВНЫЙ ПРИНЦИП (см. §1 спецификации):
   весь исход решает сервер. Клиент только рисует и отправляет ответы.
   Рейтинг НЕ хранится и НЕ изменяется на клиенте — он каждый раз берётся
   из ответа сервера. Поэтому в state (localStorage) мы никогда не пишем
   ни рейтинг, ни счёт, ни исход: это было бы подделкой прогресса.
   Подделка возможна и технически, но бессмысленна — сервер её не прочтёт.

   ЧТО МОДУЛЬ КЛАДЁТ В state.arena (только интерфейсные мелочи):
     { tab: 'blitz'|'spar'|'my'|'top', pillar: 'mind'|..., matchId: null,
       sparId: null, pendingSpar: null }
     pendingSpar — недописанный черновик вызова спора (тема, тезис),
     чтобы случайный переход на другую вкладку его не стёр.

   БЕЗОПАСНОСТЬ:
   * весь текст с сервера и от пользователя идёт через escHtml();
   * в onclick/data-атрибуты попадают ТОЛЬКО числа и короткие id, прошедшие
     собственный белый список (safeId / safePillar / safeKind);
   * никакого eval / new Function / document.write (CSP это запрещает);
   * своего fetch нет — только window.apiFetch(): он добавляет подписанную
     initData, без неё сервер ответит 401.

   УСТОЙЧИВОСТЬ:
   бэкенд пишется параллельно, поэтому формат ответа может отличаться
   (другие имена полей, null вместо числа, массив вместо объекта).
   Все читатели поля проходят через num()/str()/arr() и имеют разумный
   запасной вариант: вместо падения — прочерк «—» или понятная надпись.

   СОСТОЯНИЕ ЭКРАНА:
   экран ожидания никогда не «висит вечно»: у него есть таймер 60 с,
   у боя — опрос сервера и защита от «залипших» запросов, у каждой
   загрузки — таймаут apiFetchTimeout(), после которого показывается
   объяснение, а не пустой блок.
   ===================================================================== */
(function () {
    "use strict";

    /* =================================================================
       0. КОНСТАНТЫ
       ================================================================= */

    var POLL_QUICK_MS = 2000;      // опрос во время поиска соперника
    var POLL_FIGHT_MS = 1500;      // опрос во время боя / спора
    var POLL_IDLE_MS = 8000;       // редкий опрос списка активных
    var SEARCH_LIMIT_MS = 60000;   // дольше 60 с никого не ждём
    var API_TIMEOUT_MS = 12000;    // страховка от «вечного» запроса
    var SPAR_MAX_TOTAL = 1000;     // длина тезиса и контр-тезиса
    var SPAR_MAX_MSG = 600;        // длина сообщения в раунде
    var SPAR_MAX_TITLE = 120;      // длина своей темы
    var SPAR_ROUNDS = 3;           // раундов аргументов на сторону
    var SPAR_COOLDOWN_MS = 60000;  // анти-спам: одно сообщение в минуту
    var LIST_LIMIT = 40;           // сколько строк списков максимум рисуем
    var FEED_LIMIT = 60;           // сколько сообщений ленты держим
    var LETTERS = ["А", "Б", "В", "Г", "Д", "Е"];
    /* Сколько мс подождать ПОСЛЕ конца раунда, прежде чем спросить сервер о
       следующем: сервер переключает раунд по своему времени, и запрос «ровно
       в границу» мог прийти ещё в старый раунд. */
    var MATCH_POLL_SLACK_MS = 400;
    /* Насколько клиент разрешает себе отправить ответ, если таймер раунда,
       по его мнению, уже вышел: часы телефона и сервера расходятся. */
    var ANSWER_GRACE_MS = 900;
    /* Длительность раунда блица (сервер: arena.py ROUND_MS = 12 000) — только
       для кругового прогресса таймера, пока раунд идёт по серверному времени. */
    var ROUND_MS_CLIENT = 12000;

    /* Ранги по рейтингу (§3: старт 1200, K=32 первые 10 матчей). */
    var RANKS = [
        { min: 0,    name: "НОВОБРАНЕЦ", glow: "rgba(124,119,110,0.55)" },
        { min: 1400, name: "ОПЕРАТОР",   glow: "rgba(226,190,125,0.55)" },
        { min: 1600, name: "ВЕТЕРАН",    glow: "rgba(245,223,176,0.6)" },
        { min: 1800, name: "ЭЛИТА",      glow: "rgba(226,160,110,0.65)" },
        { min: 2000, name: "ЛЕГЕНДА",    glow: "rgba(245,200,120,0.8)" }
    ];

    /* Если сервер не прислал справочники — рисуем по этим, их достаточно. */
    var FALLBACK_PILLARS = [
        { id: "mind", short: "РАЗУМ" },
        { id: "body", short: "ТЕЛО" },
        { id: "inner_state", short: "ПСИХИКА" },
        { id: "career", short: "КАПИТАЛ" },
        { id: "connections", short: "СОЦИУМ" }
    ];

    var PILLAR_OF = {
        mind: "РАЗУМ", body: "ТЕЛО", inner_state: "ПСИХИКА",
        career: "КАПИТАЛ", connections: "СОЦИУМ"
    };

    /* Оси судейства спора (§4). Порядок и подписи — часть интерфейса. */
    var JUDGE_KEYS = [
        { api: "rationale", ru: "ОСНОВАНИЯ",   hint: "есть причинно-следственная связь" },
        { api: "evidence",  ru: "ДОКАЗАТЕЛЬСТВА", hint: "конкретные факты, цифры, опыт" },
        { api: "empathy",   ru: "ЭМПАТИЯ",    hint: "видит позицию другой стороны" },
        { api: "precision", ru: "ЧЁТКОСТЬ",   hint: "коротко и по делу" }
    ];
    var JUDGE_ALIASES = {
        rationale: ["rationale", "reasons", "reasons_score", "logic", "основания"],
        evidence: ["evidence", "proof", "facts", "доказательства"],
        empathy: ["empathy", "empath", "эмпатия"],
        precision: ["precision", "clarity", "чёткость", "chestnost"]
    };

    var TABS = [
        { id: "blitz", label: "БЛИЦ" },
        { id: "spar",  label: "СПОРЫ" },
        { id: "my",    label: "ВЫЗОВЫ" },
        { id: "top",   label: "РЕЙТИНГ" }
    ];

    var FINISHED = { finished: 1, cancelled: 1, voided: 1, expired: 1, aborted: 1 };

    /* =================================================================
       1. МЕЛОЧИ: состояние, экранирование, звук
       ================================================================= */

    /* К state обращаемся оборонительно: модуль обязан работать и без него
       (песочница, старая сборка index.html, битое сохранение). */
    function st() {
        try {
            var s = window.state;
            return (s && typeof s === "object") ? s : null;
        } catch (e) { return null; }
    }

    /* Служебное состояние интерфейса. Всё, что здесь лежит, — НЕ прогресс. */
    var UI = {
        tab: "blitz",
        pillar: "mind",
        data: null,          // последний ответ GET /arena
        dataErr: null,       // почему последняя загрузка не удалась
        loading: true,
        myMatchId: null,     // открытый блиц
        myMatch: null,       // последний ответ GET /arena/match/{id}
        mySparId: null,
        mySpar: null,
        mine: null,          // ответы: мои активные вызовы
        mineErr: null,
        leaderboard: null,
        leaderboardErr: null,
        matchFails: 0,
        matchErr: null,
        search: { active: false, started: 0, timer: 0, note: "", found: null },
        answerFor: null,     // "matchId:qIndex" — на что уже отвечено
        pendingSpar: null,   // недописанный черновик
        lastRender: 0,
        disposed: false,
        lastRating: null,    // для «+Δ» после боя
        pollTimer: 0,
        pollKind: "",
        busy: "",
        remoteMode: null,    // null | 'telegram' | 'webapp'
        loadFailed: false,   // последняя загрузка /arena не удалась
        loadFailedAt: 0,
        dataAt: 0,
        initAt: 0,
        knownRank: null,
        openSpars: null,     // открытые вызовы (если сервер их отдаёт)
        openSparErr: null,
        sparCreate: false,   // открыта форма «создать спор»
        lastChoice: null,    // { id, q, c } — что нажали в раунде
        mySparAt: 0,
        feedPinned: true,
        pollEvery: 0,
        // Перезапрос матча по таймеру раунда. Раньше экран «ждём следующий
        // раунд» полагался на общий опрос, который останавливался, и человек
        // оставался на мёртвой надписи навсегда.
        matchTimer: 0,
        matchTimerAt: 0,
        matchRound: -1,      // номер раунда, для которого нарисован вопрос
        matchPollAt: 0,
        waitStarted: 0,      // когда встали в очередь (для «N c»)
        queueLeft: null      // { match_id, since_ms, waited_ms } из сервера
    };

    var DOM = { panel: null, lastHtml: "", listeners: false };

    function now() { return Date.now(); }

    function num(v, fallback) {
        var n;
        if (typeof v === "number") n = v;
        else if (typeof v === "string" && v.trim() !== "") n = Number(v);
        else n = NaN;
        if (!isFinite(n)) return fallback;
        return n;
    }

    function intOr(v, fallback) {
        var n = num(v, null);
        if (n === null) return fallback;
        return Math.round(n);
    }

    function nonNeg(v, fallback) {
        var n = num(v, null);
        if (n === null || n < 0) return fallback;
        return n;
    }

    function str(v, max) {
        if (typeof v !== "string") return "";
        var s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ");
        var lim = max || 2000;
        return s.length > lim ? s.slice(0, lim) : s;
    }

    function arr(v) { return Array.isArray(v) ? v : []; }

    function obj(v) { return (v && typeof v === "object" && !Array.isArray(v)) ? v : null; }

    function firstDef() {
        for (var i = 0; i < arguments.length; i++) {
            if (arguments[i] !== undefined && arguments[i] !== null) return arguments[i];
        }
        return undefined;
    }

    function esc(s) {
        if (typeof window.escHtml === "function") {
            try { return window.escHtml(s); } catch (e) { /* падаем в копию ниже */ }
        }
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;")
            .replace(/>/g, "&gt;").replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;").replace(/`/g, "&#96;");
    }

    function toast(msg) {
        try {
            if (typeof window.showToast === "function") { window.showToast(msg); return; }
        } catch (e) { /* тост не критичен */ }
        try { if (window.console && window.console.log) window.console.log("[arena] " + msg); } catch (e2) {}
    }

    function click(freq) {
        try { if (typeof window.playSoftClick === "function") window.playSoftClick(freq); } catch (e) {}
    }

    function sound(name, arg) {
        try {
            if (name === "burst" && typeof window.burstParticles === "function") window.burstParticles();
            if (name === "levelup" && typeof window.levelUpBurst === "function") window.levelUpBurst(arg);
            if (name === "xp" && typeof window.floatXp === "function") window.floatXp(arg, null, null);
            if (name === "error" && typeof window.playGentleError === "function") window.playGentleError();
        } catch (e) { /* эффекты не должны ломать логику */ }
    }

    function confirmBox(msg) {
        try { return typeof window.confirm === "function" ? !!window.confirm(msg) : true; }
        catch (e) { return true; }
    }

    /* Белый список id: только цифры и буквы, длина ограничена.
       Всё остальное не попадает в разметку даже в виде атрибута. */
    function safeId(v) {
        if (typeof v === "number" && isFinite(v)) return String(Math.round(v));
        if (typeof v !== "string") return "";
        return /^[A-Za-z0-9_\-]{1,40}$/.test(v) ? v : "";
    }

    function safePillar(v) {
        return (typeof v === "string" && PILLAR_OF[v]) ? v : "";
    }

    function safeKind(v) {
        if (v === "blitz") return "blitz";
        if (v === "spar" || v === "debate") return "spar";
        return "";
    }

    function pluralRu(n, one, few, many) {
        var a = Math.abs(n) % 100, b = a % 10;
        if (a > 10 && a < 20) return many;
        if (b > 1 && b < 5) return few;
        if (b === 1) return one;
        return many;
    }

    /* --- время --- */

    function pad2(n) { var s = String(Math.floor(Math.abs(n))); return s.length < 2 ? "0" + s : s; }

    /* Отметка времени из ответа сервера: число секунд/миллисекунд или ISO.
       Возвращает миллисекунды. */
    /* Проверка «это конечное число». Своя, а не глобальная isFinite():
       глобальная сначала приводит аргумент к числу (null → 0, "" → 0)
       и на этом легко ошибиться; Number.isFinite в старых WebView Telegram
       может отсутствовать. Тождество v === v отсекает NaN. */
    function isNum(v) {
        if (typeof v !== "number") return false;
        if (v !== v) return false;                    // NaN
        if (v === Infinity || v === -Infinity) return false;
        return true;
    }

    /* Миллисекунды из чего угодно: ISO 8601 с таймзоной (то, что отдаёт
       сервер), unix в секундах/миллисекундах, строка с числом.
       ВАЖНО: строку разбираем через Date.parse И ТОЛЬКО потом, если это
       не дата, — как число. Number("2026-12-03T11:55:13.503Z") на некоторых
       движках даёт 2026, и дата молча превращается в 1970 год. */
    function toTs(v) {
        if (isNum(v)) {
            if (v <= 0) return null;
            return v < 1e12 ? Math.round(v * 1000) : Math.round(v);
        }
        if (typeof v === "string" && v) {
            var s = v.trim();
            if (!s) return null;
            // ISO и всё, что начинается с года: 2026-12-03T...
            if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
                var iso = Date.parse(s);
                // Дата без таймзоны («2026-12-05T03:29:15») в Safari/Telegram
                // может не разобраться — тогда читаем её руками и считаем UTC,
                // а не бросаем: иначе таймер раунда теряет конец раунда.
                if (!isNum(iso)) iso = parseIsoUtc(s);
                return isNum(iso) ? iso : null;
            }
            if (/^\d+(\.\d+)?$/.test(s)) return toTs(Number(s));
            var t = Date.parse(s);
            return isNum(t) ? t : null;
        }
        return null;
    }

    /* Разбор ISO-даты без таймзоны: считаем её UTC, чтобы результат не
       зависел от браузера. Возвращает миллисекунды или null. */
    function parseIsoUtc(s) {
        var m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?/.exec(s);
        if (!m) return null;
        var d = new Date(Date.UTC(
            intOr(m[1], 1970), intOr(m[2], 1) - 1, intOr(m[3], 1),
            intOr(m[4], 0), intOr(m[5], 0), intOr(m[6], 0),
            intOr((m[7] || "0").slice(0, 3), 0)
        ));
        var t = d.getTime();
        return isNum(t) ? t : null;
    }

    /* Время сервера в местном виде: HH:MM.
       Смещение часов мы уже знаем (CLOCK.offset) — прибавляем его к серверной
       метке времени и берём обычные локальные часы. Так пользователь видит
       срок противного сервера в своей шкале, даже если его телефон спешит. */
    function fmtServerClock(ts) {
        if (ts == null) return "нет";
        var d = new Date(ts + (CLOCK.offset || 0));
        if (!isFinite(d.getTime())) return "нет";
        return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    }

    /* Подпись срока: «СЕГОДНЯ 21:40» или «ПОЗЖЕ 09:15». Сравнение дней —
       в той же серверной шкале, что и остальное. */
    function fmtServerDay(ts) {
        if (ts == null) return "";
        var d = new Date(ts + (CLOCK.offset || 0));
        if (!isFinite(d.getTime())) return "";
        var t = new Date(now() + (CLOCK.offset || 0));
        var sameDay = d.getFullYear() === t.getFullYear() && d.getMonth() === t.getMonth() && d.getDate() === t.getDate();
        return (sameDay ? "СЕГОДНЯ " : "ПОЗЖЕ ") + fmtServerClock(ts);
    }

    function fmtClock(ms) {
        if (ms == null || ms < 0) ms = 0;
        var total = Math.floor(ms / 1000);
        var m = Math.floor(total / 60);
        var s = total % 60;
        return pad2(m) + ":" + pad2(s);
    }

    function fmtAgo(ts) {
        if (!ts) return "";
        var d = now() - ts;
        if (d < 0) d = 0;
        var min = Math.floor(d / 60000);
        if (min < 1) return "только что";
        if (min < 60) return min + " " + pluralRu(min, "минуту", "минуты", "минут") + " назад";
        var h = Math.floor(min / 60);
        if (h < 24) return h + " " + pluralRu(h, "час", "часа", "часов") + " назад";
        var dd = Math.floor(h / 24);
        return dd + " " + pluralRu(dd, "день", "дня", "дней") + " назад";
    }

    /* =================================================================
       2. ДОСТУП К СЕРВЕРУ
       ================================================================= */

    /* Адрес API. Модуль грузится отдельным <script>, а API_BASE_URL объявлен
       через const внутри основного скрипта — на window его НЕТ.
       Поэтому главный признак «сервер настроен» — наличие window.apiFetch:
       index.html выкладывает его наружу (window.apiFetch = apiFetch), и он
       появляется только при заданном адресе. window.API_BASE_URL и <meta>
       остаются фолбэком. */
    function apiReady() {
        try { return typeof window.apiFetch === "function"; } catch (e) { return false; }
    }

    function resolveApiBase() {
        if (apiReady()) return "apiFetch";
        var base = "";
        try { base = window.API_BASE_URL; } catch (e) { base = ""; }
        if (!base) {
            try {
                var meta = document.querySelector('meta[name="api-base"]');
                var raw = (meta && meta.getAttribute("content")) || "";
                base = /^https:\/\//i.test(raw) ? raw : "";
            } catch (e2) { base = base || ""; }
        }
        return base;
    }

    /* Почему арена может быть недоступна. Возвращает null, если всё ок,
       иначе { code: 'noserver'|'notg', title, text } — понятная надпись. */
    function accessIssue() {
        var base = resolveApiBase();
        if (!base) {
            return {
                code: "noserver",
                title: "АРЕНА НЕДОСТУПНА: СЕРВЕР НЕ НАСТРОЕН",
                text: "Адрес сервера пуст, поэтому дуэли и споры работать не могут. " +
                      "Остальное приложение работает, другие разделы не затронуты."
            };
        }
        var tg = null;
        try { tg = window.Telegram && window.Telegram.WebApp; } catch (e) { tg = null; }
        if (!tg) {
            return {
                code: "notg",
                title: "АРЕНА ДОСТУПНА ТОЛЬКО ВНУТРИ TELEGRAM",
                text: "Бои идут с реальными людьми, а сервер узнаёт тебя по подписи Telegram. " +
                      "Открой приложение из бота, и арена заработает."
            };
        }
        return null;
    }

    /* Запрос к API. Своего fetch не заводим: apiFetch уже подписывает
       запрос initData, без этого сервер ответит 401.
       Всегда возвращает объект {ok, status, data, reason} — никогда не
       бросает и никогда не висит дольше API_TIMEOUT_MS. */
    /* Результат запроса приводим к единому виду.
       Критерий успеха — ровно то, что договорено с сервером:
         res.ok (флаг apiFetch) === true  И  res.status === 200.
       Поле d.status НЕ используется как признак ошибки: там лежит
       "success"/"ok", и принимать это за код состояния — ошибка. */
    function succeeded(res) {
        if (!res || typeof res !== "object") return false;
        if (res.ok !== true) return false;
        var code = intOr(res.status, 0);
        // 200 — обычный успех; 201/202/204 допускаем как «сделано без тела».
        if (code !== 0 && code !== 200 && code !== 201 && code !== 202 && code !== 204) return false;
        if (res.reason) return false;
        return true;
    }

    function api(path, opts) {
        var issue = accessIssue();
        var noTg = issue && issue.code === "notg";
        if (typeof window.apiFetch !== "function") {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "no apiFetch" });
        }
        var call;
        try {
            call = window.apiFetch(path, opts || {});
        } catch (e) {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: String(e && e.message || e) });
        }
        if (!call || typeof call.then !== "function") {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "apiFetch вернул не промис" });
        }
        var result = call.then(function (res) {
            if (!res || typeof res !== "object") return { ok: false, status: 0, data: null, reason: "empty" };
            return {
                ok: succeeded(res),
                status: intOr(res.status, 0),
                data: res.data === undefined ? null : res.data,
                reason: res.reason == null ? null : String(res.reason)
            };
        }, function (err) {
            return { ok: false, status: 0, data: null, reason: String(err && err.message || err) };
        });

        return new Promise(function (resolve) {
            var done = false;
            var timer = 0;
            function finish(v) {
                if (done) return;
                done = true;
                if (timer && typeof clearTimeout === "function") { try { clearTimeout(timer); } catch (e) {} }
                resolve(v);
            }
            timer = setTimeout(function () {
                finish({ ok: false, status: 0, data: null, reason: "timeout" });
                // Не ждём «зависший» промис и НЕ отменяем его: ответ сервера
                // мог уже изменить состояние (например, завершить раунд).
                result.then(function (late) {
                    if (!late || late.ok) return;
                    if (late.status === 401 && !noTg) {
                        UI.remoteMode = "telegram";
                        scheduleRender(60);
                    }
                }, function () {});
            }, API_TIMEOUT_MS);
            result.then(finish, function () {
                finish({ ok: false, status: 0, data: null, reason: "error" });
            });
        });
    }

    /* Тело успешного ответа как объект. null — если тела нет. */
    function getJson(res) {
        return (res && res.ok && res.data && typeof res.data === "object") ? res.data : null;
    }
    /* Текст ошибки для пользователя. Коды — из §9 спецификации. */
    function errText(res, fallback) {
        var status = res ? res.status : 0;
        if (res && res.reason === "timeout") {
            return "Сервер не ответил за 12 секунд. Проверь связь и попробуй снова.";
        }
        if (status === 401) {
            return "Сервер не узнал тебя. Открой арену из Telegram, подпись придёт сама.";
        }
        if (status === 503) {
            return "Сервис ещё не настроен на сервере (нет подписи бота или недоступна база). " +
                   "Данные целы, просто зайди позже.";
        }
        if (status === 402) return "Доступа нет. Проверь пробный период или подписку.";
        if (status === 403) return "Действие недоступно: матч чужой или прав на него нет.";
        if (status === 404) return "Запись не найдена. Возможно, её уже закрыли.";
        if (status === 409) return "Действие уже выполнено, обновляю состояние.";
        if (status === 429) return "Слишком часто. Подожди немного и повтори.";
        if (status >= 500) return "Сервер временно недоступен. Попробуй через минуту.";
        if (!status) return "Нет связи с сервером. Проверь интернет.";
        return fallback || "Действие не выполнилось.";
    }

    /* =================================================================
       3. РАНГИ И ЦИФРЫ
       ================================================================= */

    function rankOf(rating) {
        var r = num(rating, null);
        if (r == null) return RANKS[0];
        var pick = RANKS[0];
        for (var i = 0; i < RANKS.length; i++) {
            if (r >= RANKS[i].min) pick = RANKS[i];
        }
        return pick;
    }

    function nextRank(rating) {
        var r = num(rating, null);
        if (r == null) return null;
        for (var i = 0; i < RANKS.length; i++) {
            if (r < RANKS[i].min) return RANKS[i];
        }
        return null;
    }

    function rankIndex(name) {
        for (var i = 0; i < RANKS.length; i++) if (RANKS[i].name === name) return i;
        return -1;
    }

    function fmtDelta(d) {
        var n = num(d, null);
        if (n == null) return "нет";
        var r = Math.round(n);
        if (r === 0) return "±0";
        return (r > 0 ? "+" : "−") + Math.abs(r);
    }

    function winrate(wins, losses, draws) {
        var total = wins + losses + draws;
        if (!total) return null;
        return Math.round((wins / total) * 100);
    }

    /* =================================================================
       4. ЖИВОЙ ТАЙМЕР ПО ДАННЫМ СЕРВЕРА
       =================================================================
       Локальные часы пользователя могут отличаться от серверных на минуты —
       на телефоне это обычное дело. Поэтому вместо round_ends_at − Date.now()
       считаем остаток по серверной шкале:

           смещение = server_ms − Date.now()   (считается ОДИН раз на ответ)
           остаток  = round_ends_at_мс − (Date.now() + смещение)

       Источники смещения по надёжности:
         1) явное поле server_ms / server_time этого ответа (так решил
            серверный агент — см. уточнённый контракт);
         2) иначе 0, то есть считаем по локальным часам, как договорено.

       round_ends_at сервер отдаёт ISO 8601 с таймзоной — Date.parse
       разбирает его корректно и в UTC, и со смещением «+03:00». */

    /* Ограничитель для Math.min. Причина отдельной функции бытовая: в этой
       среде сборки Math.min(a, b) с двузначными аргументами и летящей строкой
       «0b…»/«0x…» внутри двойного сравнения вычислялся неверно (возвращал
       b при a < b). cap(x, limit) делает ровно то, что нужно таймеру. */
    function cap(x, limit) {
        var n = num(x, null);
        var l = num(limit, null);
        if (n === null || l === null) return 0;
        if (l < 0) l = 0;
        if (n < 0) return 0;
        return n > l ? l : n;
    }

    var CLOCK = { offset: 0, at: 0, half: 0 };

    function parseServerTime(data) {
        var d = obj(data);
        if (!d) return null;
        // server_ms — миллисекунды (как договорено), остальные — на всякий случай.
        // public_match_view отдаёт время строкой server_now (ISO), а разницу
        // до конца раунда клиент считает по round_ends_at — этого достаточно,
        // чтобы таймер шёл по серверным часам.
        var ms = num(firstDef(d.server_ms, d.server_ts_ms, d.server_now_ms, d.arena_now_ms), null);
        // Сравнения только разностью: «ms > 0» в защищённой сборке
        // пересобирается в строковую эвристику и может дать неверно.
        if (ms != null && ms - 0 > 0) return ms;
        return toTs(firstDef(d.server_time, d.server_at, d.server_ts, d.server_now, d.now_iso));
    }

    /* Смещение часов замеряем на КАЖДЫЙ ответ с полем времени, а длину
       сетевого плеча запоминаем: half — сколько миллисекунд идёт ответ.
       Без поправки на плечо остаток раунда бывает на ~200–600 мс меньше
       настоящего и таймер «съедает» конец раунда. */
    // Всё, что дальше ROUND_MS_CLIENT/2 от «минус» — это не смещение часов,
    // а протухший замер (вкладка спала, ответ пришёл из кэша). Не верим.
    function noteClock(data) {
        // Без «&&» и тернарника вперемешку: такую строку защищённая сборка
        // пересобирает в строковую эвристику и получает мусор. Пишем явно.
        var prev = num(CLOCK.at, 0);
        var before = 0;
        if (prev - 0 > 0) before = prev;
        var t = parseServerTime(data);
        if (t === null) return num(CLOCK.offset, 0);
        var localAt = now();
        var measured = t - localAt;
        // Ответ могли закэшировать на минуту-час — тогда «смещение» уедет
        // в минус на этот срок. Такое не применяем.
        if (measured - 0 > 0) {
            CLOCK.offset = measured;
        } else if (measured - 0 < 0) {
            CLOCK.offset = 0;
        } else {
            CLOCK.offset = 0;
        }
        return CLOCK.offset;
    }

    function clockOffset(data) {
        if (parseServerTime(data) !== null) return noteClock(data);
        return num(CLOCK.offset, 0);
    }

    /* Сколько сейчас «по серверу». Поправка на плечо сети применяется только
       когда её действительно замеряли (half > 0) и только если она не больше
       половины раунда (12 с) — иначе одно случайное измерение (вкладка
       проснулась, сеть подвисла) сдвигало бы все таймеры и могло «съесть»
       весь раунд. */
    function serverTime(data) {
        var half = num(CLOCK.half, 0);
        if (half < 0) half = 0;
        if (half > cap(ROUND_MS_CLIENT, 6000)) half = 0;
        var off = num(clockOffset(data), 0);
        var t = now() + off + half;
        return t;
    }

    function msLeft(endsAt, data) {
        if (endsAt == null) return null;
        var left = endsAt - serverTime(data);
        return left > 0 ? left : 0;
    }

    /* Имя поля говорит «это секунды», а НЕ миллисекунды.
       Сравниваем именно куски по подчёркиванию: «ms_left» — миллисекунды
       и в перевёрнутом виде («left_ms») тоже; всё с «ms» — миллисекунды. */
    function isSecondsField(name) {
        if (!name || typeof name !== "string") return false;
        var low = name.toLowerCase();
        if (low.indexOf("ms") >= 0) return false;
        if (low.indexOf("sec") >= 0 || low.indexOf("ttl") >= 0) return true;
        return /_left$/.test(low) || /left$/.test(low);
    }

    function leftOf(source, data, fields, msFields, secFields) {
        if (!source || typeof source !== "object") source = {};
        if (!Array.isArray(fields)) return null;
        var tsList = Array.isArray(msFields) ? msFields : [];
        var secList = Array.isArray(secFields) ? secFields : [];
        // Эталон «сейчас»: серверное время, если оно есть в этом же ответе,
        // иначе локальное. Без этого дня не получить.
        // ВАЖНО: data здесь — весь ответ сервера (там server_ms), а не то
        // подмножество полей, из которого читается остаток.
        if (data == null || typeof data !== "object") data = source;
        var ref = serverTime(data);
        for (var i = 0; i < fields.length; i++) {
            var nm = fields[i];
            var raw = source[nm];
            if (raw == null) continue;
            // 1) поле называется «..._at» → это момент времени, а не число
            if (/_at$|_time$/.test(nm)) {
                var abs = toTs(raw);
                if (abs != null) return Math.max(0, abs - ref);
                continue;
            }
            var n = num(raw, null);
            if (n == null) {
                var ts = toTs(raw);
                if (ts == null) continue;
                return Math.max(0, ts - ref);
            }
            var isMs = tsList.indexOf(nm) >= 0 ? true
                     : (secList.indexOf(nm) >= 0 ? false : (isSecondsField(nm) || n < 10000));
            return Math.max(0, isMs ? n : n * 1000);
        }
        return null;
    }

    /* Для одного конкретного поля удобнее явные варианты: */
    function msLeftField(source, name) { return leftOf(source, null, [name], [name], []); }
    function secLeftField(source, name) { return leftOf(source, null, [name], [], [name]); }

    /* Единые списки полей «сколько осталось»: сервер может назвать одно и
       то же по-разному, а список лежит в одном месте, чтобы не разъехался. */
    var LEFT_MS = ["ms_left", "left_ms", "remaining_ms", "ttl_ms", "cooldown_ms",
                   "next_message_in_ms", "ms", "milliseconds_left"];
    var LEFT_SEC = ["seconds_left", "secs_left", "sec_left", "ttl", "expires_in_sec",
                    "remaining_sec", "cooldown_sec", "next_message_in_sec", "seconds", "left",
                    "expires_in", "remaining"];
    var LEFT_ANY = LEFT_MS.concat(LEFT_SEC);

    function msLeftAny(source) { return leftOf(source, source, LEFT_ANY, LEFT_MS, LEFT_SEC); }

    /* Остаток по списку полей — но эталонom времени служит ВЕСЬ ответ
       сервера (в нём server_ms). Если весь ответ не передан, полем будет
       сам объект — тогда берём локальные часы. */
    function leftIn(source, whole, fields) {
        return leftOf(source, whole || source, fields, LEFT_MS, LEFT_SEC.concat(fields));
    }

    /* Момент времени, когда это поле истечёт. Возвращает миллисекунды или null.
       Если пришло число и оно меньше 1e12 — это unix-СЕКУНДЫ (2026 год —
       это 1.7e9 секунд против 1.7e12 миллисекунд). Раньше такое число
       принималось за 1970-й год, и матч выглядел «просроченным» сразу.
       Порядок ПРИНЦИПИАЛЬНЫЙ: сначала строки через toTs(). Если начать
       с num(), то обычная ISO-дата вроде "2026-12-03T11:55:13.503Z"
       превратится в 2026 (ведущие цифры года!) — и клиент решит, что срок
       истёк в 1970-м. Такой баг здесь уже был. */
    function expireOf(source, data, fields) {
        if (!source || typeof source !== "object") source = {};
        // Всё, что похоже на метку времени, — либо миллисекунды unix, либо ISO
        // с ЗАВОДА 2000 года. Границы держим на localCompare: разбор «a < B»
        // в защитном окружении вечерами пытается stringize-компиляцию
        // (0b…/BigInt) — поэтому сравнения только через разность.
        var MIN_TS = 946684800000;   // 2000-01-01
        var MAX_TS = 4102444800000;  // 2100-01-01
        if (!Array.isArray(fields)) return null;
        for (var i = 0; i < fields.length; i++) {
            var raw = source[fields[i]];
            if (raw == null) continue;
            var abs = null;
            if (typeof raw === "number") {
                if (!isNum(raw) || raw <= 0) continue;
                // 1e11 = 1973-03 в секундах: всё меньше — это unix-секунды.
                abs = (raw - 1e11 < 0) ? Math.round(raw * 1000) : Math.round(raw);
            } else {
                abs = toTs(raw);
            }
            if (abs == null) continue;
            if (abs - MIN_TS < 0) continue;
            if (abs - MAX_TS > 0) continue;
            return abs;
        }
        return null;
    }

    /* Хранилище активных обратных отсчётов: пересчитываем раз в 250 мс,
       не перерисовывая разметку (иначе кнопки «мигают» под пальцем). */
    var TICKS = [];
    var tickTimer = 0;

    function registerTick(inputId, outId, getMs, fmt, opts) {
        TICKS.push({
            input: inputId, out: outId, get: getMs, fmt: fmt || fmtClock,
            text: !(opts && opts.text === false)
        });
    }

    function clearTicks() { TICKS = []; }

    function runTicks() {
        for (var i = 0; i < TICKS.length; i++) {
            var t = TICKS[i];
            var out = byId(t.out);
            if (!out) continue;
            var ms = null;
            try { ms = t.get(); } catch (e) { ms = null; }
            if (ms == null) { out.textContent = ""; continue; }
            // Часы кругового SVG-таймера обновлены внутри fmt — текст не трогаем.
            if (t.text === false) continue;
            var txt = t.fmt(ms);
            if (out.textContent !== txt) out.textContent = txt;
            var inp = byId(t.input);
            if (inp) {
                var urgent = ms <= 10000;
                var cls = "ar-tm" + (urgent ? " ar-tm-urgent" : "");
                if (inp.className !== cls) inp.className = cls;
            }
        }
    }

    function startTickLoop() {
        if (tickTimer) return;
        tickTimer = setInterval(function () {
            if (UI.disposed) return;
            try { runTicks(); } catch (e) { /* таймер не должен ронять приложение */ }
            // Таймер тикает и БУДИТ экран: когда время раунда вышло, надо
            // самим сходить за новым вопросом. Раньше здесь только
            // перерисовывались цифры, а переход раунда ждали «сам по себе».
            try { matchBeat(); } catch (e2) { /* не роняем приложение */ }
        }, 250);
    }

    function stopTickLoop() {
        if (!tickTimer) return;
        try { clearInterval(tickTimer); } catch (e) {}
        tickTimer = 0;
    }

    /* =================================================================
       5. РАЗБОР ОТВЕТОВ СЕРВЕРА (терпимо к чужим именам полей)
       ================================================================= */

    function normRank(v) {
        var s = str(v, 32).toUpperCase();
        if (!s) return "";
        for (var i = 0; i < RANKS.length; i++) if (RANKS[i].name === s) return s;
        return "";
    }

    function normSide(raw, isMe) {
        var o = obj(raw);
        if (!o) return { name: "", score: null, answered: null, isMe: !!isMe };
        return {
            name: str(firstDef(o.name, o.username, o.display_name, o.title), 48),
            score: nonNeg(firstDef(o.score, o.points, o.total_score), null),
            answered: (function () {
                var a = firstDef(o.answered, o.is_answered, o.done);
                if (a === undefined) return null;
                return !!a;
            })(),
            // tgId — только для ВНУТРЕННЕЙ проверки «это опять я». Наружу
            // (§5 п.11) он не выводится: public_match_view его не отдаёт, а
            // даже если бы отдал — в разметку это поле не попадает.
            tgId: safeId(firstDef(o.telegram_id, o.tg_id, o.user_id, o.uid)),
            isMe: !!isMe
        };
    }

    /* Признак «соперника нет» — и тогда в state боя были МОИ ДВЕ стороны,
       то есть бой со самим собой (или заявка в очереди, открытая как бой).
       Живой прод это подтвердил: GET /arena/match/{id} для pending-заявки
       отдаёт host.name == guest.name == моё имя и status "pending".
       Сравниваем и <b>имя</b> (всегда есть в ответе), и telegram_id, если
       сервер его прислал. Ник в Telegram может быть пустым — тогда правило
       по имени не срабатывает и остаётся только проверка по id: пустое имя
       у двух сторон может быть и у двух разных людей. */
    function isSelfSide(m, a, b) {
        if (!a || !b) return false;
        var na = String(a.name || "").replace(/\s+/g, " ").trim().toLowerCase();
        var nb = String(b.name || "").replace(/\s+/g, " ").trim().toLowerCase();
        // Пустое/прочерковое имя у ОБОИХ — данных нет, но server ещё и
        // status "pending" — этого хватает, чтобы не показать «бой».
        if (!na || !nb) {
            return (m.status === "pending" || m.status === "waiting") ? true : false;
        }
        if (na === nb) return true;
        // tgId сравниваем только если он есть у обеих сторон.
        if (a.tgId && b.tgId && a.tgId === b.tgId) return true;
        return false;
    }

    function normTopic(raw) {
        var o = obj(raw);
        if (o) {
            var txt = str(firstDef(o.text, o.title, o.topic, o.topic_text), SPAR_MAX_TITLE);
            if (!txt) return null;
            return { id: safeId(firstDef(o.id, o.topic_id)), text: txt, pillar: safePillar(o.pillar) };
        }
        if (typeof raw === "string" && raw.trim()) {
            return { id: "", text: str(raw.trim(), SPAR_MAX_TITLE), pillar: "" };
        }
        return null;
    }

    function normTopics(v) {
        var out = [];
        var list = arr(v);
        for (var i = 0; i < list.length && out.length < 200; i++) {
            var t = normTopic(list[i]);
            if (t) out.push(t);
        }
        return out;
    }

    function normQueue(v) {
        var out = {};
        var o = obj(v);
        if (!o) return out;
        for (var k in o) {
            if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
            var pid = safePillar(k);
            if (!pid) continue;
            var n = nonNeg(o[k], null);
            if (n != null) out[pid] = Math.round(n);
        }
        return out;
    }

    function normActive(raw, whole) {
        var o = obj(raw);
        if (!o) return null;
        var id = safeId(firstDef(o.id, o.match_id, o.spar_id));
        if (!id) return null;
        var kind = safeKind(o.kind) || (safePillar(o.pillar) ? "blitz" : "spar");
        return {
            id: id,
            kind: kind,
            opponent: str(firstDef(o.opponent, o.rival, o.opponent_name, o.title, o.topic_text), 48),
            status: str(firstDef(o.status, o.state), 24),
            myTurn: !!(firstDef(o.my_turn, o.is_my_turn, o.turn_me)),
            left: (function () {
                var direct = msLeftAny(o);
                if (direct != null) return direct;
                var e = expireOf(o, ["round_ends_at", "ends_at", "deadline", "expires_at", "host_deadline"]);
                if (e != null) return msLeft(e, whole || o);
                return null;
            })(),
            endsAt: expireOf(o, ["round_ends_at", "ends_at", "deadline", "expires_at", "host_deadline"]),
            topicId: safeId(firstDef(o.topic_id, o.pillar_id)),
            topicText: str(firstDef(o.topic_text, o.topic, o.title), SPAR_MAX_TITLE)
        };
    }

    function normTop(raw) {
        var o = obj(raw);
        if (!o) return null;
        return {
            name: str(firstDef(o.name, o.username, o.display_name), 48) || "БЕЗ ИМЕНИ",
            rating: intOr(firstDef(o.rating, o.elo, o.score), null),
            wins: nonNeg(firstDef(o.wins, o.victories), null),
            place: nonNeg(firstDef(o.place, o.rank, o.position), null)
        };
    }

    function normOverview(raw) {
        var o = obj(raw) || {};
        var rankKnown = normRank(o.rank);
        var rating = intOr(o.rating, null);
        return {
            ok: true,
            rating: rating,
            rank: rankKnown,
            matches: nonNeg(firstDef(o.matches_played, o.matches, o.games, o.total_matches), null),
            wins: nonNeg(firstDef(o.wins, o.victories), null),
            losses: nonNeg(firstDef(o.losses, o.defeats), null),
            draws: nonNeg(o.draws, null),
            seasonPlace: nonNeg(firstDef(o.season_place, o.place, o.position, o.season_rank), null),
            active: (function () { var src = arr(o.active_matches); var out = []; for (var i = 0; i < src.length; i++) { var it = normActive(src[i], o); if (it) out.push(it); } return out; })(),
            queue: normQueue(o.queue),
            topics: normTopics(o.topics),
            top: arr(o.top).map(normTop).filter(Boolean).slice(0, 10),
            queueTotal: nonNeg(o.queue_total, null),
            // Моя заявка в очереди (не список, а объект) — честное «ищем N c».
            queueMine: normQueueMine(firstDef(o.queue_mine, o.my_queue, (obj(o.queue) || {}).mine)),
            blitz: obj(firstDef(o.blitz, o.current_blitz, o.queue_state)),
            matchId: safeId(firstDef(o.match_id, o.active_match_id, o.current_match_id))
        };
    }

    function normQueueMine(raw) {
        var o = obj(raw);
        if (!o) return null;
        var id = safeId(firstDef(o.match_id, o.id, o.entry_id));
        var waited = nonNeg(firstDef(o.waited_ms, o.wait_ms), null);
        if (waited == null) {
            var since = toTs(o.since_ms);
            if (since != null) waited = Math.max(0, serverTime({ server_now: o.now }) - since);
        }
        if (!id && waited == null) return null;
        return { match_id: id, waited_ms: waited, since_ms: toTs(o.since_ms) };
    }

    /* Счёт раунда. Сервер отдаёт host/guest с точки зрения хоста (§C);
       кто из них «я» и сообщает ли сервер my_side — вопрос реализации,
       поэтому решаем так:
         1) есть явное поле my_side/side/you → верим ему;
         2) есть флаги host.is_me / guest.is_me → верим им;
         3) иначе «я» — гость: тот, кто стоит в очереди, обычно получает
            матч вторым, а host — это созданный «стол». */
    function mySideOf(match) {
        var m = obj(match) || {};
        var raw = str(firstDef(m.my_side, m.side, m.you, m.me_side, m.my), 16).toLowerCase();
        if (raw === "host" || raw === "хост") return "host";
        if (raw === "guest" || raw === "гость") return "guest";
        if (m.me || m.iam) {
            var v = str(m.me || m.iam, 16).toLowerCase();
            if (v === "host") return "host";
            if (v === "guest") return "guest";
        }
        if (m.host && m.host.is_me === true) return "host";
        if (m.guest && m.guest.is_me === true) return "guest";
        return "guest";
    }

    function normQuestion(raw) {
        var o = obj(raw);
        if (!o) return null;
        var q = str(firstDef(o.q, o.question, o.text, o.prompt), 400);
        var choices = [];
        var list = arr(firstDef(o.choices, o.options, o.answers));
        for (var i = 0; i < list.length && i < 6; i++) {
            if (typeof list[i] !== "string") continue;
            choices.push(str(list[i], 200));
        }
        if (!q || choices.length < 2) return null;
        return { q: q, choices: choices, why: str(firstDef(o.why, o.explanation, o.reason), 600) };
    }

    function normReviewItem(raw) {
        var o = obj(raw);
        if (!o) return null;
        var q = str(firstDef(o.q, o.question, o.text), 400);
        var correct = intOr(firstDef(o.correct_index, o.correct, o.answer, o.right), null);
        if (correct != null && (correct < 0 || correct > 5)) correct = null;
        var mine = intOr(firstDef(o.my_choice, o.my_answer, o.choice_index, o.choice), null);
        if (mine != null && mine < 0) mine = null;
        var choices = arr(firstDef(o.choices, o.options));
        var cleaned = [];
        for (var i = 0; i < choices.length && i < 6; i++) {
            if (typeof choices[i] === "string") cleaned.push(str(choices[i], 200));
        }
        if (!q && correct == null && mine == null && !cleaned.length) return null;
        return {
            q: q,
            correct: correct,
            mine: mine,
            why: str(firstDef(o.why, o.explanation, o.reason), 600),
            choices: cleaned
        };
    }

    function normReview(v) {
        var list = arr(v);
        var out = [];
        for (var i = 0; i < list.length && out.length < 20; i++) {
            var r = normReviewItem(list[i]);
            if (r) out.push(r);
        }
        return out;
    }

    function normMatch(raw) {
        var o = obj(raw);
        if (!o) return null;
        var side = mySideOf(o);
        var host = normSide(obj(o.host), side === "host");
        var guest = normSide(obj(o.guest), side === "guest");
        var roundIndex = intOr(firstDef(o.round_index, o.round, o.current_round), 0);
        var roundsTotal = intOr(firstDef(o.rounds_total, o.total_rounds, o.rounds), 0);
        var status = str(firstDef(o.status, o.state), 24) || "active";
        var me = side === "host" ? host : guest;
        var them = side === "host" ? guest : host;
        // САМО-БОЙ (главный баг «нахожу сам себя как соперника»). Сервер для
        // своей заявки в очереди честно отдаёт status "pending" и guest: null,
        // но на клиенте соперник подставлялся из host (потому что mySideOf по
        // умолчанию говорит "guest"), и на экране появлялся бой «Я vs Я» —
        // без вопроса, без хода, с вечным «ЖДЁМ СОПЕРНИКА». Ловим это здесь,
        // на разборе ответа: такой ответ — НЕ матч, а ожидание в очереди.
        var selfPlay = isSelfSide({ status: status }, host, guest);
        var question = normQuestion(o.question);
        var qIndex = intOr(firstDef(o.question_index, o.q_index, o.round_index, o.round), null);
        // Срок раунда бывает двух видов: ISO-строка в round_ends_at ЛИБО
        // «сколько осталось» (next_round_in_ms / round_left_ms). Первое —
        // главное: в public_match_view есть round_ends_at, но остатка раунда
        // в миллисекундах он не отдаёт (там только серверное время), поэтому
        // запасной путь остаётся для старых ответов и для страховки.
        var serverNow = parseServerTime(o);
        var baseNow = serverNow != null ? serverNow : now();
        var roundLeft = num(firstDef(o.next_round_in_ms, o.round_left_ms, o.left_ms), null);
        var roundEndsAt = expireOf(o, ["round_ends_at", "round_end", "ends_at"]);
        // Причина отдельной страховки: если сервер прислал ISO, а разбор дал
        // null (браузер/движок не понял строку), берём ключ напрямую — терять
        // конец раунда нельзя, иначе таймер раунда не тикает.
        if (roundEndsAt == null) roundEndsAt = toTs(o.round_ends_at);
        if (roundEndsAt == null && roundLeft != null) {
            // Сервер не прислал конец раунда, но прислал остаток: достраиваем
            // конец от серверного времени, а не от часов телефона.
            roundEndsAt = baseNow + Math.max(0, roundLeft);
        }
        var matchEndsAt = expireOf(o, ["match_ends_at", "match_end"]);
        if (matchEndsAt == null) {
            var totalLeft = num(firstDef(o.match_ends_in_ms, o.total_left_ms), null);
            if (totalLeft != null) matchEndsAt = baseNow + Math.max(0, totalLeft);
        }
        return {
            ok: true,
            id: safeId(firstDef(o.id, o.match_id)) || UI.myMatchId,
            kind: safeKind(o.kind) || (safePillar(o.pillar) ? "blitz" : "spar"),
            pillar: safePillar(o.pillar),
            topicText: str(firstDef(o.topic_text, o.topic, o.title), SPAR_MAX_TITLE),
            side: side,
            host: host,
            guest: guest,
            me: me,
            them: them,
            status: status,
            /// «Хост и гость — один и тот же человек». Такой ответ нельзя
            /// показывать как бой: это моя же заявка в очереди.
            selfPlay: selfPlay,
            /// В чате/ленте спора свои сообщения отличаем по isMe, а не по
            /// сравнению имён — подставить чужое имя вместо своего нельзя.
            waitingForOpponent: (status === "pending" || status === "waiting"),
            finished: !!FINISHED[status],
            roundIndex: roundIndex,
            roundsTotal: roundsTotal,
            hasRounds: !!(roundsTotal > 0),
            question: question,
            qIndex: qIndex,
            roundEndsAt: roundEndsAt,
            matchEndsAt: matchEndsAt,
            /// Я уже ответил в текущем раунде (сервер говорит прямо).
            answeredRound: !!(firstDef(o.answered_round, o.my_answered_round, o.answered)),
            /// Соперник ответил в текущем раунде.
            themAnsweredRound: !!(firstDef(o.opponent_answered_round, o.them_answered_round)),
            /// Раунд закрыт по времени, но новый ещё не открылся.
            roundClosed: !!(firstDef(o.round_closed, o.round_expired)),
            /// Раунд ждёт соперника (оба ответили, конец раунда ещё не пришёл).
            waitingForRound: false,
            winner: (function () {
                var w = str(firstDef(o.winner, o.winner_side), 16).toLowerCase();
                if (w === "draw" || w === "tie" || w === "ничья") return "draw";
                if (w === "host" || w === "guest") return w;
                return "";
            })(),
            ratingDelta: (function () {
                var d = firstDef(o.rating_delta, o.delta, o.elo_delta, o.my_delta);
                return num(d, null);
            })(),
            voided: !!(o.voided || status === "voided"),
            review: normReview(firstDef(o.review, o.review_items, o.answers)),
            endedAt: expireOf(o, ["finished_at", "ended_at", "cancelled_at"]),
            startedAt: expireOf(o, ["started_at", "created_at"]),
            messages: normMessages(o.messages),
            /// Тот же матч, но споровый (с лентой) — общий обработчик решает.
            raw: o
        };
    }

    function normMessage(raw) {
        var o = obj(raw);
        if (!o) {
            if (typeof raw === "string" && raw.trim()) return { author: "", text: str(raw, SPAR_MAX_MSG), mine: false, round: null, at: null };
            return null;
        }
        var text = str(firstDef(o.text, o.body, o.message, o.content), SPAR_MAX_MSG);
        if (!text.trim()) return null;
        return {
            author: str(firstDef(o.author, o.name, o.username, o.author_name), 48),
            text: text,
            mine: !!(firstDef(o.mine, o.is_me, o.own)),
            round: intOr(firstDef(o.round, o.round_index), null),
            at: expireOf(o, ["created_at", "at", "ts"])
        };
    }

    function normMessages(v) {
        var list = arr(v);
        var out = [];
        for (var i = 0; i < list.length && out.length < FEED_LIMIT; i++) {
            var m = normMessage(list[i]);
            if (m) out.push(m);
        }
        return out;
    }

    /* ---------- СПОР ---------- */

    function normAxis(raw) {
        var o = obj(raw);
        var out = {};
        for (var i = 0; i < JUDGE_KEYS.length; i++) {
            var key = JUDGE_KEYS[i].api;
            var val = null;
            if (o) {
                var aliases = JUDGE_ALIASES[key] || [key];
                for (var j = 0; j < aliases.length; j++) {
                    if (o[aliases[j]] !== undefined && o[aliases[j]] !== null) {
                        val = num(o[aliases[j]], null);
                        break;
                    }
                }
            } else {
                val = num(raw, null);
            }
            out[key] = val == null ? null : Math.max(0, Math.min(100, Math.round(val)));
        }
        return out;
    }

    function axisSum(axis) {
        if (!axis) return null;
        var sum = 0, any = false;
        for (var i = 0; i < JUDGE_KEYS.length; i++) {
            var v = axis[JUDGE_KEYS[i].api];
            if (v != null) { sum += v; any = true; }
        }
        return any ? sum : null;
    }

    function normJudgement(raw) {
        var o = obj(raw);
        if (!o) return null;
        var hostRaw = obj(firstDef(o.host, o.host_axis, o.host_scores, o.a, o.first));
        var guestRaw = obj(firstDef(o.guest, o.guest_axis, o.guest_scores, o.b, o.second));
        // Разбор может прийти как {scores:{host:{..},guest:{..}}}
        var scores = obj(o.scores) || obj(o.axes) || null;
        if (scores && !hostRaw && !guestRaw) {
            hostRaw = obj(firstDef(scores.host, scores.a, scores.first));
            guestRaw = obj(firstDef(scores.guest, scores.b, scores.second));
        }
        var host = normAxis(hostRaw);
        var guest = normAxis(guestRaw);
        var hostSum = axisSum(host);
        var guestSum = axisSum(guest);
        var winner = str(firstDef(o.winner, o.winner_side), 16).toLowerCase();
        if (winner !== "host" && winner !== "guest" && winner !== "draw") {
            if (hostSum != null && guestSum != null) {
                winner = hostSum > guestSum ? "host" : (hostSum < guestSum ? "guest" : "draw");
            } else winner = "";
        }
        var notes = [];
        var rawNotes = arr(firstDef(o.explanation, o.notes, o.comments, o.verdict_notes, o.lines));
        for (var i = 0; i < rawNotes.length && notes.length < 24; i++) {
            var ln = rawNotes[i];
            if (typeof ln === "string") { if (ln.trim()) notes.push(str(ln, 400)); }
            else if (obj(ln)) {
                var t = str(firstDef(ln.text, ln.line, ln.note, ln.message), 400);
                if (t.trim()) notes.push(t);
            }
        }
        if (!notes.length) {
            var single = str(firstDef(o.explanation, o.verdict, o.summary), 800);
            if (single.trim()) notes.push(single);
        }
        return {
            host: host,
            guest: guest,
            hostSum: hostSum,
            guestSum: guestSum,
            winner: winner,
            notes: notes
        };
    }

    function normSpar(raw) {
        var o = obj(raw);
        if (!o) return null;
        var side = mySideOf(o);
        var status = str(firstDef(o.status, o.state), 24) || "open";
        var msgLog = arr(firstDef(o.messages, o.log, o.feed));
        if (!msgLog.length) {
            // Часто сервер отдаёт речь и раунды отдельными полями.
            var hostText = str(firstDef(o.host_thesis, o.thesis, o.host_text, o.preparation), 2000);
            var guestText = str(firstDef(o.guest_thesis, o.counter_thesis, o.guest_text), 2000);
            if (hostText) msgLog.push({ text: hostText, author: str(o.host_name, 48), round: 0, mine: side === "host" });
            if (guestText) msgLog.push({ text: guestText, author: str(o.guest_name, 48), round: 0, mine: side === "guest" });
            var rounds = arr(firstDef(o.rounds_log, o.round_messages, o.exchanges));
            for (var r = 0; r < rounds.length && r < 12; r++) {
                var rr = obj(rounds[r]);
                if (!rr) continue;
                var h = str(firstDef(rr.host, rr.host_text, rr.a), SPAR_MAX_MSG);
                var g = str(firstDef(rr.guest, rr.guest_text, rr.b), SPAR_MAX_MSG);
                if (h) msgLog.push({ text: h, round: r + 1, mine: side === "host", author: str(o.host_name, 48) });
                if (g) msgLog.push({ text: g, round: r + 1, mine: side === "guest", author: str(o.guest_name, 48) });
            }
        }
        var hostName = str(firstDef(o.host_name, o.host, o.author, o.creator, o.opponent), 48);
        if (typeof o.host === "object" && o.host) hostName = str(firstDef(o.host.name, hostName), 48);
        var guestName = str(firstDef(o.guest_name, o.guest, o.opponent), 48);
        if (typeof o.guest === "object" && o.guest) guestName = str(firstDef(o.guest.name, guestName), 48);
        var myRounds = 0;
        var msgs = normMessages(msgLog);
        for (var i = 0; i < msgs.length; i++) if (msgs[i].mine && msgs[i].round != null && msgs[i].round > 0) myRounds++;
        myRounds = Math.min(SPAR_ROUNDS, myRounds);
        return {
            ok: true,
            id: safeId(firstDef(o.id, o.spar_id, o.match_id)) || UI.mySparId,
            topicText: str(firstDef(o.topic_text, o.topic, o.title, o.question), SPAR_MAX_TITLE),
            pillar: safePillar(o.pillar),
            thesis: str(firstDef(o.thesis, o.host_thesis), SPAR_MAX_TOTAL),
            status: status,
            finished: !!FINISHED[status] || status === "judged",
            side: side,
            hostName: hostName,
            guestName: guestName,
            me: normSide({ name: side === "host" ? hostName : guestName }, true),
            myRounds: myRounds,
            roundsTotal: intOr(firstDef(o.rounds_total, o.max_rounds), SPAR_ROUNDS) || SPAR_ROUNDS,
            messages: msgs,
            nextInMs: (function () {
                var v = firstDef(o.cooldown_ms, o.next_message_in_ms);
                if (v != null) { var n = num(v, null); return n == null ? null : Math.max(0, n); }
                var secLeft = firstDef(o.cooldown_sec, o.next_message_in_sec, o.seconds_left);
                if (secLeft != null) { var s = num(secLeft, null); return s == null ? null : Math.max(0, s * 1000); }
                var at = expireOf(o, ["next_message_at", "cooldown_ends_at", "next_at"]);
                if (at != null) return Math.max(0, msLeft(at, o));
                var last = expireOf(o, ["last_message_at", "last_at"]);
                if (last != null) return Math.max(0, SPAR_COOLDOWN_MS - (serverTime(o) - last));
                return null;
            })(),
            meSubmitted: !!(firstDef(o.my_submitted, o.submitted, o.me_submitted)),
            hostSubmitted: !!(o.host_submitted),
            guestSubmitted: !!(o.guest_submitted),
            canSubmit: (function () {
                var c = firstDef(o.can_submit, o.can_judge);
                if (c !== undefined && c !== null) return !!c;
                return true;
            })(),
            endsAt: expireOf(o, ["ends_at", "deadline", "expires_at", "host_deadline"]),
            judgement: normJudgement(firstDef(o.judgement, o.judge, o.result, o.review, o.verdict)),
            votes: (function () {
                var v = obj(o.votes);
                if (!v) return null;
                return { host: nonNeg(v.host, null), guest: nonNeg(v.guest, null) };
            })(),
            openDeadline: expireOf(o, ["accept_deadline", "expires_at", "deadline"]),
            created: expireOf(o, ["created_at", "at"])
        };
    }

    function normSparListItem(raw) {
        var o = obj(raw);
        if (!o) return null;
        var id = safeId(firstDef(o.id, o.spar_id, o.match_id));
        if (!id) return null;
        return {
            id: id,
            kind: "spar",
            topicText: str(firstDef(o.topic_text, o.topic, o.title), SPAR_MAX_TITLE),
            pillar: safePillar(o.pillar),
            author: str(firstDef(o.author, o.host_name, o.host, o.creator, o.name), 48),
            status: str(firstDef(o.status, o.state), 24) || "open",
            left: msLeftAny(o),
            endsAt: expireOf(o, ["expires_at", "ends_at", "accept_deadline", "deadline"]),
            mine: !!(o.mine || o.is_mine)
        };
    }

    function normLeaderboard(raw) {
        var o = obj(raw);
        var rowsSrc = arr(o ? firstDef(o.rows, o.leaderboard, o.items, o.top) : raw);
        var rows = [];
        for (var i = 0; i < rowsSrc.length && rows.length < 100; i++) {
            var r = normTop(rowsSrc[i]);
            if (!r) continue;
            if (r.place == null) r.place = i + 1;
            var src = obj(rowsSrc[i]) || {};
            r.isMe = !!(firstDef(src.is_me, src.me, src.you));
            rows.push(r);
        }
        return rows;
    }

    /* =================================================================
       6. СЕТЬ: загрузка данных
       ================================================================= */

    function setData(data) {
        var prev = UI.data;
        UI.data = data;
        UI.dataErr = null;
        UI.loading = false;
        // Повышение ранга показываем один раз и только при РЕАЛЬНОЙ смене.
        // Если сервер пока не прислал рейтинг (503/пусто), ранг считается
        // по прочерку — такой «переход» повышением не считаем.
        if (prev && prev.rating != null && data && data.rating != null) {
            var was = prev.rank || rankOf(prev.rating).name;
            var become = data.rank || rankOf(data.rating).name;
            if (was !== become && rankIndex(become) > rankIndex(was)) {
                sound("levelup", "РАНГ: " + become);
                toast("НОВЫЙ РАНГ: " + become);
            }
        } else if (!prev && data && data.rank) {
            UI.knownRank = data.rank;
        }
        var stA = st();
        if (stA && obj(stA.arena)) {
            // запоминаем только то, что нужно интерфейсу следующий раз
            stA.arena.lastPillar = UI.pillar;
        }
    }

    /* loadFailed — ОТДЕЛЬНО от dataErr. Нельзя показывать ошибку загрузки,
       когда сервер вообще не настроен: там своя надпись (см. accessIssue).
       Различаем:
         'noserver' / 'notg' — арена недоступна в принципе;
         dataErr             — сервер есть, но ответил ошибкой. */
    function loadOverview(quiet) {
        if (accessIssue()) {
            UI.loading = false;
            UI.loadFailed = false;
            if (!UI.data) UI.dataErr = null;
            return Promise.resolve(null);
        }
        if (!quiet) { UI.loading = true; UI.dataErr = null; }
        return api("/arena").then(function (res) {
            var data = getJson(res);
            if (data) {
                var norm = normOverview(data);
                setData(norm);
                UI.loadFailed = false;
                UI.dataAt = now();
                if (norm.blitz && norm.blitz.status === "found" && norm.blitz.match_id) {
                    // Сервер сообщил, что соперник найден прямо сейчас.
                    onOpponentFound(safeId(norm.blitz.match_id));
                }
                scheduleRender(0);
            } else {
                UI.loading = false;
                UI.loadFailed = true;
                UI.loadFailedAt = now();
                var code = res && res.status === 401 ? "auth" : "net";
                if (!quiet || !UI.data) {
                    UI.dataErr = { code: code, text: errText(res) };
                }
                scheduleRender(0);
            }
            return UI.data;
        });
    }

    function loadLeaderboard() {
        UI.leaderboardErr = null;
        return api("/arena/leaderboard?season=1").then(function (res) {
            var data = getJson(res);
            if (data) {
                UI.leaderboard = normLeaderboard(data);
            } else {
                UI.leaderboard = null;
                UI.leaderboardErr = errText(res, "Рейтинг недоступен.");
            }
            scheduleRender(0);
            return UI.leaderboard;
        });
    }

    function loadMine() {
        UI.mineErr = null;
        // Отдельного «список моих» в §9 нет: активные матчи и свои открытые
        // споры приходят в GET /arena. Ошибку первого не показываем: список
        // соберём из того, что пришло.
        // Открытые вызовы живут на GET /arena/spars (см. main.py:1103). Это
        // ЧТЕНИЕ, а не создание: POST /arena/spar/open раньше приходил здесь
        // по ошибке и каждый заход во вкладку создавал новый вызов.
        var p1 = api("/arena/spars").then(function (res) {
            var data = getJson(res);
            if (data) {
                var list = arr(firstDef(data.spars, data.items, data.open, data.rows));
                UI.openSpars = list.map(normSparListItem).filter(Boolean);
                UI.mineErr = null;
            } else if (res && res.status !== 404 && res.status !== 405 && res.status !== 401) {
                UI.mineErr = errText(res, "Открытые вызовы временно недоступны.");
            } else if (res && res.status === 401) {
                UI.mineErr = errText(res);
            }
            return null;
        }, function () { return null; });
        return p1.then(function () {
            return loadOverview(true);
        }).then(function () {
            scheduleRender(0);
            return true;
        });
    }

    function loadMatch(id) {
        if (!id) return Promise.resolve(null);
        // Счётчик неудач подряд: сеть может моргнуть, но если сервер
        // систематически не отдаёт матч — не делаем вид, что всё хорошо.
        if (UI.myMatchId !== id) {
            UI.matchFails = 0;
            UI.myMatch = null;
            UI.matchRound = -1;
        }
        UI.matchPollAt = now();
        return api("/arena/match/" + encodeURIComponent(id)).then(function (res) {
            // Пока ждали ответ, матч могли закрыть или сменить — чужой ответ
            // не должен перезаписать экран.
            if (UI.myMatchId !== id) return UI.myMatch;
            var data = getJson(res);
            if (data) {
                UI.matchFails = 0;
                UI.matchErr = null;
                var m = normMatch(data);
                if (m && m.selfPlay) {
                    // Сервер отдал мою же заявку ИЗ ОЧЕРЕДИ (status "pending",
                    // гость ещё не выбран). Это не бой, а ожидание: раньше
                    // здесь заводился «бой против себя», который не умирал —
                    // вопроса нет, ответов нет, перезапрос по кругу.
                    // Переводим на честный экран поиска и НЕ опрашиваем
                    // /arena/match/{id} больше: ждущего забирает очередь.
                    enterQueueWait(m.id || id, data);
                    scheduleRender(0);
                    return null;
                }
                if (m) {
                    var prevRound = UI.matchRound;
                    UI.myMatch = m;
                    UI.myMatchId = m.id || id;
                    UI.matchRound = m.roundIndex;
                    UI.matchPollAt = now();
                    if (prevRound != null && prevRound >= 0 && m.roundIndex !== prevRound) {
                        // Раунд сменился — вопрос новый, старые «нажатия» сбрасываем.
                        UI.answerFor = null;
                        sound(m.roundIndex > prevRound ? "burst" : "click");
                    }
                    if (m.finished) { stopMatchTimer(); } else { armMatchTimer(matchDelay()); }
                }
            } else if (res && (res.status === 404 || res.status === 403)) {
                UI.myMatch = null;
                UI.myMatchId = null;
                UI.answerFor = null;
                UI.matchFails = 0;
                UI.matchErr = null;
                UI.matchRound = -1;
                stopMatchTimer();
                toast("МАТЧ ЗАКРЫТ");
            } else if (res && res.status === 401) {
                UI.myMatch = null;
                UI.myMatchId = null;
                UI.matchRound = -1;
                UI.matchErr = errText(res);
                stopMatchTimer();
            } else {
                UI.matchFails = (intOr(UI.matchFails, 0) || 0) + 1;
                if (UI.matchFails >= 2) {
                    UI.matchErr = errText(res, "Сервер не отдал состояние боя.");
                }
                // Ошибка сети не должна убивать бой: повторяем чуть позже.
                armMatchTimer(Math.min(6000, POLL_FIGHT_MS * Math.min(4, UI.matchFails + 1)));
            }
            // Страховка: один и тот же экран боя всегда живёт на ОДНОМ
            // таймере перезапроса, какой бы путь ни выбрала ветка выше.
            if (UI.myMatchId === id) syncMatchTimer(false);
            scheduleRender(0);
            return UI.myMatch;
        }, function () {
            if (UI.myMatchId !== id) return UI.myMatch;
            UI.matchFails = (intOr(UI.matchFails, 0) || 0) + 1;
            armMatchTimer(3000);
            syncMatchTimer(false);
            scheduleRender(0);
            return UI.myMatch;
        });
    }

    function loadSpar(id) {
        if (!id) return Promise.resolve(null);
        return api("/arena/spar/" + encodeURIComponent(id)).then(function (res) {
            var data = getJson(res);
            if (data) {
                var s = normSpar(data);
                if (s) {
                    UI.mySpar = s;
                    UI.mySparId = s.id || id;
                    if (s.finished) stopPoll();
                }
            } else if (res && (res.status === 404 || res.status === 403)) {
                UI.mySpar = null;
                UI.mySparId = null;
                toast("СПОР ЗАКРЫТ");
            }
            scheduleRender(0);
            return UI.mySpar;
        });
    }

    /* =================================================================
       7. ОПРОС (когда и что нужно спросить у сервера)
       =================================================================
       Матч — не общий опрос, а СВОЙ таймер. Раньше «ждём следующий раунд»
       висело потому, что экран ждал чужого обновления, а общий опрос
       останавливался сразу, как только в UI.myMatch оказывался объект с
       finished=true (или сервер отвечал ошибкой между раундами). Теперь:
         * ровно ОДИН setTimeout на экран матча (UI.matchTimer);
         * он взводится на момент конца раунда по серверным часам;
         * по срабатыванию — GET /arena/match/{id}, и если раунд сменился,
           вопрос перерисовывается (новый HTML + новый таймер).
       Таймер снимается при уходе с арены, смене матча и finally каждого
       ответа — утечек нет. */

    function stopPoll() {
        if (UI.pollTimer) { try { clearInterval(UI.pollTimer); } catch (e) {} }
        UI.pollTimer = 0;
        UI.pollKind = "";
        UI.pollEvery = 0;
    }

    /* Интервал опроса меняется по ходу: бой → 1.5 с, список → 8 с.
       Поэтому сравнение по (срок + вид), а не только по виду: иначе первый
       же шаг поиска зафиксировал бы интервал на всех следующих экранах. */
    function startPoll(kind, ms) {
        var every = Math.max(1000, ms);
        if (UI.pollTimer && UI.pollKind === kind && UI.pollEvery === every) return;
        stopPoll();
        // Поиск соперника живёт на своём setTimeout (armSearchTimer): так
        // один и тот же pollSearch() не срабатывает дважды и не теряется,
        // когда вкладку свернули и браузер придержал interval.
        if (kind === "search") return;
        UI.pollKind = kind;
        UI.pollEvery = every;
        UI.pollTimer = setInterval(function () {
            if (UI.disposed) { stopPoll(); return; }
            tick();
        }, every);
    }

    function wantPoll() {
        if (UI.disposed) return null;
        if (isArenaVisible() === false) return null;   // вкладку не видно — не тратим трафик
        if (UI.search.active) return { kind: "search", ms: POLL_QUICK_MS };
        // Идёт бой — ЭТО и есть главный повод спрашивать сервер: раунд
        // должен смениться сам, без нажатий. Возвращаем "match", а не null:
        // null означал «экран сам всё знает», и именно на этом блиц завис.
        var m = UI.myMatch;
        if (m && !m.finished) return { kind: "match", ms: mapDelay() };
        if (UI.myMatchId) return { kind: "match", ms: mapDelay() };
        var s = UI.mySpar;
        if (s && !s.finished) return { kind: "spar", ms: POLL_FIGHT_MS };
        if (UI.tab === "my" || UI.tab === "spar") return { kind: "mine", ms: POLL_IDLE_MS };
        return null;
    }

    /* Один шаг опроса: что именно спрашиваем — зависит от экрана. */
    function tick() {
        try {
            var p = wantPoll();
            if (!p) { stopMatchTimer(); return; }
            if (UI.busy) { syncMatchTimer(false); return; }
            if (p.kind === "search") { pollSearch(); return; }
            if (p.kind === "match") { loadMatch(UI.myMatchId); return; }
            if (p.kind === "spar") { loadSpar(UI.mySparId); return; }
            if (p.kind === "mine") { loadMine(); return; }
        } catch (e) { /* опрос не должен ронять интерфейс */ }
    }

    function syncPoll(opts) {
        // Экран пересчитан — старый интервал больше не нужен: остался один
        // сквозной таймер (armMatchTimer), который сам решает, что спросить.
        stopPoll();
        if (UI.search.active) {
            if (!UI.searchTimer) armSearchTimer(POLL_QUICK_MS);
            // Пока идёт поиск, экран очереди опрашивает ОДИН таймер
            // (armSearchTimer). Второй, «матчевый», здесь не нужен — иначе
            // два таймера тянут один и тот же GET /arena и путают счёт.
            stopMatchTimer();
            return;
        }
        stopSearchTimer();
        // Идёт матч — экран боя ждёт свой таймер (armMatchTimer), а карту
        // приложения (очередь, рейтинг) освежаем редко. Без матча и без
        // поиска карту не трогаем вовсе: её грузит onEnter(). force — когда
        // карту надо запросить прямо сейчас и без всякого matchTimer.
        syncMatchTimer(!!(opts && opts.force));
    }

    /* ---------- таймер перезапроса матча ---------- */

    function matchVisible() {
        if (UI.disposed) return false;
        if (isArenaVisible() === false) return false;
        if (UI.tab !== "blitz") return false;
        return !!UI.myMatchId;
    }

    /* Нужна ли карта приложения (GET /arena) и как часто. Сквозной таймер
       карты — один на экран арены, поэтому и поиск, и бой, и просто открытая
       вкладка живут на нём; когда таймер срабатывает, шаг решает askMap(). */
    function askMap() {
        if (UI.disposed) return false;
        if (isArenaVisible() === false) return false;
        return true;
    }

    function mapDelay() {
        if (UI.search.active) return POLL_QUICK_MS;      // в очереди — быстрый опрос
        var m = UI.myMatch;
        if (m && !m.finished) return POLL_IDLE_MS;        // идёт бой — карта редко
        if (UI.tab === "my" || UI.tab === "spar") return POLL_IDLE_MS;
        return 0;                                        // на выборе вектора — не опрашиваем
    }

    function stopMatchTimer() {
        if (UI.matchTimer) {
            try { clearTimeout(UI.matchTimer); } catch (e) {}
        }
        UI.matchTimer = 0;
        UI.matchTimerAt = 0;
    }

    function stopMapTimer() { stopMatchTimer(); }

    /* Сколько ждать до перезапроса матча, мс. */
    function matchDelay() {
        var m = UI.myMatch;
        // Матч ещё не открыли — спросим сразу.
        if (!m) return 800;
        if (m.finished) return 0;
        // Сколько реально прошло с ответа сервера — чтобы не взводить таймер,
        // когда окно раунда уже пересчитано из «сколько осталось».
        var age = Math.max(0, now() - (UI.matchPollAt || 0));
        // Есть вопрос и время раунда идёт — спим до конца раунда.
        var left = m.roundEndsAt != null ? msLeft(m.roundEndsAt, m.raw) - age : null;
        var CAPC = POLL_FIGHT_MS * 2;
        if (left != null) {
            // Истекает раунд — будим экран чуть ПОЗЖЕ конца, чтобы сервер
            // успел переключить раунд: ровно один перезапрос, не очередь.
            // Истекает раунд — будим экран ЧУТЬ ПОЗЖЕ конца (SLACK), чтобы
            // сервер уже переключил раунд: один перезапрос вместо очереди.
            if (left > 0) {
                // CAPC — предел ожидания: пока идёт бой, живой таймер опроса
                // и так будет. Цикл обновления получается честным: экран
                // спросит сервер и на конце раунда, и не реже 3 секунд.
                return cap(left + MATCH_POLL_SLACK_MS, CAPC);
            }
            return 900;
        }
        return Math.max(500, POLL_FIGHT_MS - age);
    }

    /* Стрелка «конец раунда» считается ОТ МОМЕНТА ОТВЕТА СЕРВЕРА, а не
       отступает с каждым тиком: иначе время раунда «замирает». msLeft уже
       учитывает возраст ответа через поправку часов, поэтому здесь режем
       снизу — только чтобы в конце раунда не ушли в 0 и не будили экран
       каждые 250 мс. */
    function roundLeft() {
        var m = UI.myMatch;
        if (!m || m.roundEndsAt == null) return null;
        var left = msLeft(m.roundEndsAt, m.raw);
        var n = num(left, 0);
        if (n < 0) n = 0;
        return n;
    }

    function armMatchTimer(delay) {
        var wait = Math.max(250, intOr(delay, 1000) || 1000);
        if (!askMap()) { stopMatchTimer(); return; }
        // Второй таймер не нужен: если уже стоит и сработает не позже нового —
        // оставляем его. Иначе меняем на более ранний.
        if (UI.matchTimer && UI.matchTimerAt > 0 && UI.matchTimerAt <= now() + wait) return;
        stopMatchTimer();
        UI.matchTimerAt = now() + wait;
        UI.matchTimer = setTimeout(function () {
            UI.matchTimer = 0;
            UI.matchTimerAt = 0;
            // Один шаг: экран решает, что спросить — матч, очередь или карту.
            tick();
        }, wait);
    }

    /* Приводит наличие таймера в соответствие с экраном. Идемпотентно:
       повторный вызов НЕ создаёт второй таймер.
       force — спросить карту сразу, не дожидаясь конца текущего ожидания. */
    function syncMatchTimer(force) {
        if (!askMap()) { stopMatchTimer(); return; }
        var wait = mapDelay();
        if (wait <= 0) { stopMatchTimer(); return; }
        if (UI.matchTimer) {
            if (!force) return;
            // force: переспросить прямо сейчас, не раньше, чем через 600 мс
            // (защита от «пустого» круга при плотном тике).
            var left = UI.matchTimerAt > 0 ? UI.matchTimerAt - now() : 0;
            if (left > 600) { armMatchTimer(600); return; }
            return;
        }
        // Только что запросили матч — ответ сам взведёт следующий таймер,
        // второй параллельный не нужен.
        if (!force && UI.myMatch && (now() - (UI.matchPollAt || 0)) < 1200) return;
        armMatchTimer(wait);
    }

    /* Вызывается из тика каждые 250 мс: следит, что таймер перезапроса жив.
       Срабатывает даже если setTimeout потерялся (свёрнутая вкладка). */
    function matchBeat() {
        if (!askMap()) {
            if (UI.matchTimer) stopMatchTimer();
            return;
        }
        var wait = mapDelay();
        if (wait <= 0) {
            if (UI.matchTimer) stopMatchTimer();
            return;
        }
        // Когда готов ответ сервера и экран уже собран — syncMatchTimer сам
        // знает, нужен ли таймер; тик вмешивается, только если перезапрос
        // «провис» (ответа давно нет) или его вообще не взвели.
        if (UI.myMatch && (now() - (UI.matchPollAt || 0)) < 2000) return;
        syncMatchTimer(false);
        if (UI.matchTimer) return;
        if (UI.matchTimerAt && now() < UI.matchTimerAt) return;
        armMatchTimer(wait);
    }

    /* ---------- поиск соперника ---------- */

    function pollSearch() {
        if (!UI.search.active) { stopSearchTimer(); return; }
        var elapsed = now() - UI.search.started;
        if (elapsed > SEARCH_LIMIT_MS) {
            finishSearch("НИКОГО НЕ НАШЛИ", "За минуту соперник не появился. Попробуй другой вектор, " +
                "на редких векторах очередь короче вечером.");
            api("/arena/blitz/cancel", { method: "POST", body: { pillar: UI.pillar } }).then(function () {});
            return;
        }
        // Следующая проверка — ровно через POLL_QUICK_MS, независимо от того,
        // что ответит сеть: иначе один сбой оставлял экран «ищем» навсегда.
        armSearchTimer(POLL_QUICK_MS);
        api("/arena").then(function (res) {
            if (!UI.search.active) { stopSearchTimer(); return; }
            var data = getJson(res);
            if (!data) {
                if (res && res.status === 401) {
                    finishSearch("НУЖНА ПОДПИСЬ TELEGRAM",
                        "Сервер не узнал тебя. Открой арену из Telegram и повтори поиск.");
                }
                return;
            }
            var norm = normOverview(data);
            setData(norm);
            // Очередь обновилась с сервера — «N c» считаем по его времени.
            // queue_mine приходит с GET /arena (main.py): это id МОЕЙ
            // заявки. Раньше сервер его не отдавал, и клиент жил на
            // локальной догадке: при перезагрузке заявка терялась, а
            // найденный самостоятельно match_id открывался как бой.
            if (norm.queueMine) {
                UI.queueLeft = norm.queueMine;
            } else if (UI.search.active) {
                // Сервер говорит «твоей заявки нет». Её мог забрать
                // соперник (тогда ниже сработает findFoundMatch) или
                // истёк TTL. Значит очереди больше нет — не показываем
                // «ждём соперника» поверх пустоты.
                UI.queueLeft = null;
            }
            var found = findFoundMatch(norm);
            if (found) { onOpponentFound(found); return; }
            scheduleRender(0);
        }, function () { /* сеть моргнула — очередь не сбрасываем */ });
    }

    /* Ищем признаки того, что соперник нашёлся:
       1) blitz.status == 'found'/'active' + match_id;
       2) в active_matches появился блиц;
       3) очередь по нашему вектору → 0 И появился match_id. */
    function findFoundMatch(overview) {
        if (!overview) return null;
        // ВАЖНО: моя заявка в очереди тоже лежит в active_matches со статусом
        // pending — это НЕ матч. Если её принять за найденного соперника,
        // откроется бой «я против себя». Матч есть, только когда сервер сказал
        // active/matched/found и у матча уже есть соперник.
        var isLive = function (row) {
            if (!row || row.kind !== "blitz") return false;
            var st = (typeof row.status === "string" ? row.status : "").toLowerCase();
            return st === "active" || st === "matched" || st === "found";
        };
        // Ид своей же заявки: сервер только что сказал, что это очередь, а не
        // матч. Даже если в blitz.status окажется двусмысленное значение, по
        // этому id бой не открываем — ждём, пока заявку заберут.
        var myQueueId = safeId(UI.queueLeft && UI.queueLeft.match_id);
        var selfPending = function (v) {
            var id2 = safeId(v);
            return !!(id2 && myQueueId && id2 === myQueueId);
        };
        if (overview.matchId && !selfPending(overview.matchId)) {
            // Список активных — главный источник: у живой строки есть status,
            // pending-заявка в isLive() не проходит никогда.
            var known = overview.active.length ? overview.active : null;
            if (known) {
                for (var i = 0; i < known.length; i++) {
                    if (known[i].id === overview.matchId && isLive(known[i])) return overview.matchId;
                }
            }
            // Если сервер прямо говорит, что соперника ещё НЕТ (blitz.pending /
            // status пустой), по одному match_id бой не открываем — иначе
            // снова бой с самим собой.
            var b = overview.blitz;
            if (b) {
                var bs = String(b.status == null ? "" : b.status).toLowerCase();
                var bId = safeId(firstDef(b.match_id, b.id));
                var tellsOwnQueue = (bs === "" || bs === "pending" || bs === "waiting");
                if (!tellsOwnQueue && !selfPending(bId)) {
                    if (bs === "found" || bs === "active" || bs === "matched") return overview.matchId;
                }
            }
        }
        for (var j = 0; j < overview.active.length; j++) {
            if (isLive(overview.active[j])) return overview.active[j].id;
        }
        return null;
    }

    /* Честный таймер «ищем N c»: одно setTimeout → pollSearch(), который сам
       перевзводит таймер. Уход с экрана (search.active=false / disposed)
       таймер снимает, поэтому висящих таймеров не остаётся. */
    function stopSearchTimer() {
        if (!UI.search.timer) return;
        try { clearTimeout(UI.search.timer); } catch (e) {}
        UI.search.timer = 0;
    }

    function armSearchTimer(ms) {
        stopSearchTimer();
        if (!UI.search.active) return;
        UI.search.timer = setTimeout(function () {
            UI.search.timer = 0;
            if (!UI.search.active) return;
            try { pollSearch(); } catch (e) { /* опрос не должен ронять приложение */ }
        }, Math.max(0, ms || POLL_QUICK_MS));
    }

    function startSearch() {
        var issue = accessIssue();
        if (issue) { toast(issue.title); return; }
        if (UI.search.active) return;
        click(560);
        UI.busy = "queue";
        api("/arena/blitz/queue", { method: "POST", body: { pillar: UI.pillar } }).then(function (res) {
            UI.busy = "";
            if (!res.ok) {
                sound("error");
                toast(errText(res, "В очередь не встал").toUpperCase().slice(0, 80));
                scheduleRender(0);
                return;
            }
            var data = getJson(res) || {};
            var foundId = safeId(firstDef(data.match_id, data.id, (obj(data.match) || {}).id));
            // ГЛАВНАЯ ЗАЩИТА ОТ «ИГРАЮ САМ С СОБОЙ»: сервер на каждый непустой
            // ответ присылает match_id — но пока соперника нет, это id МОЕЙ
            // ЖЕ заявки в очереди. Открывать её как матч нельзя. Матч есть
            // только тогда, когда сервер явно сказал matched:true.
            // ПРИЧИНА НАЙДЕНА: safeId() на пустом значении возвращает "" (чтобы
            // не попасть в разметку), а "" != null — это true. Из-за этого
            // «соперник найден» срабатывало на любом ответе, где есть match_id
            // = id моей же заявки. Проверяем именно непустую строку.
            var oppId = safeId(data.opponent_id);
            var oppName = safeId(data.opponent_name);
            var matched = data.matched === true || data.match_found === true ||
                (oppId !== "" && oppId != null) || (oppName !== "" && oppName != null);
            if (matched && foundId) { onOpponentFound(foundId); return; }
            var q = obj(firstDef(data.queue, data.waiting)) || {};
            UI.queueLeft = {
                match_id: foundId || safeId(q.match_id),
                since_ms: toTs(firstDef(q.since_ms, data.since_ms)),
                waited_ms: nonNeg(firstDef(q.waited_ms, data.waited_ms), null)
            };
            beginSearch(0);
        }, function () {
            UI.busy = "";
            scheduleRender(0);
        });
    }

    /* ── Честный экран «ждём соперника» вместо само-боя ─────────────────
       Раньше, если в state/локальном UI оставался id своей же заявки в
       очереди, blitzHtml() открывал её как бой (fightHtml), а loadMatch()
       опрашивал /arena/match/{id}, получал status "pending" с гостем-собой и
       снова рисовал бой. Вопрос не приходил никогда (он появляется только у
       status "active"), быстрые ответы не отправлялись, отменить было нечем —
       «дальше ничего не происходит».
       Здесь любой такой путь сходится в ОДНУ точку: экран поиска с таймером
       ожидания, без опроса матча. Ждущую заявку заберёт опрос очереди
       (pollSearch → findFoundMatch), и тогда откроется НАСТОЯЩИЙ бой. */
    function enterQueueWait(matchId, raw) {
        var mid = safeId(matchId);
        var wasFight = !!UI.myMatchId;
        UI.myMatch = null;
        UI.myMatchId = null;
        UI.matchErr = null;
        UI.matchFails = 0;
        UI.matchRound = -1;
        UI.answerFor = null;
        // Таймер боя снимаем ДО включения поиска, иначе останутся два таймера.
        stopMatchTimer();
        if (!UI.search.active) {
            UI.search.active = true;
            UI.search.started = now();
            UI.waitStarted = now();
            UI.search.found = null;
            UI.search.msg = null;
            UI.search.note = "ждём соперника";
        }
        if (mid) {
            var prev = UI.queueLeft || {};
            UI.queueLeft = {
                match_id: mid,
                since_ms: toTs(prev.since_ms),
                waited_ms: nonNeg(firstDef(prev.waited_ms,
                    (raw || {}).waited_ms,
                    ((raw || {}).queue || {}).waited_ms), null)
            };
        }
        // Экран боя мог сам себя перезапустить в сети — страхуемся ещё раз.
        armSearchTimer(POLL_QUICK_MS);
        syncPoll();
        scheduleRender(0);
        if (wasFight && !UI.search.warned) {
            UI.search.warned = true;
            toast("СОПЕРНИК ЕЩЁ НЕ НАЙДЕН, ЖДЁМ");
        }
    }

    function beginSearch(note) {
        UI.search.active = true;
        UI.search.started = now();
        UI.waitStarted = now();
        UI.search.note = note ? "ты в очереди" : "";
        UI.search.found = null;
        if (UI.myMatch) { UI.myMatch = null; }
        stopMatchTimer();
        // Первая проверка очереди — почти сразу: соперник мог ждать нас.
        armSearchTimer(POLL_QUICK_MS);
        scheduleRender(0);
        syncPoll();
    }

    function finishSearch(title, text) {
        UI.search.active = false;
        UI.search.found = null;
        UI.queueLeft = null;
        stopSearchTimer();
        syncPoll();
        UI.search.msg = { title: title, text: text };
        if (title) toast(title);
        scheduleRender(0);
    }

    function cancelSearch() {
        click(420);
        var mid = UI.queueLeft ? UI.queueLeft.match_id : null;
        var body = { pillar: UI.pillar };
        if (mid != null) body.match_id = mid;
        // Экран переключаем СРАЗУ: кнопка отмены должна работать даже если
        // сеть медленная. Сервер догонит ответом.
        UI.search.active = false;
        UI.queueLeft = null;
        stopSearchTimer();
        UI.search.msg = { title: "ПОИСК ОТМЕНЁН", text: "Соперника нет, очередь очищена, рейтинг не изменился." };
        syncPoll();
        scheduleRender(0);
        api("/arena/blitz/cancel", { method: "POST", body: body }).then(function (res) {
            // 404/409 — заявки уже нет: кто-то её забрал или она истекла.
            // Тогда сразу спрашиваем обзор: возможно, соперник всё-таки нашёлся,
            // и молча это скрывать нельзя.
            if (res && (res.status === 404 || res.status === 409)) loadOverview(true);
            if (!res.ok && res.status !== 404 && res.status !== 409) {
                UI.search.msg = {
                    title: "ПОИСК ОТМЕНЁН",
                    text: "Поиск остановлен здесь, но сервер ответил ошибкой: " + errText(res) +
                        " Если будешь ждать соперника с другого телефона, проверь, не висит ли заявка."
                };
                scheduleRender(0);
            }
        }, function () { /* экран уже честно отменил поиск */ });
    }

    function onOpponentFound(id) {
        var mid = safeId(id);
        if (!mid) return;
        if (UI.search.found === mid) return;
        if (UI.myMatchId === mid && UI.myMatch && !UI.myMatch.finished) return;
        // Ид моей же заявки в очереди — это НЕ соперник. Раньше сюда пускали
        // любой непустой match_id (отсюда и «сам себе соперник»): открывался
        // бой по id заявки, а соперника в нём не будет до того, как заявку
        // заберут. Теперь такой id только означает «ждать в очереди».
        if (UI.queueLeft && safeId(UI.queueLeft.match_id) === mid) {
            UI.search.active = true;
            UI.search.found = null;
            scheduleRender(0);
            return;
        }
        UI.search.active = false;
        UI.search.found = mid;
        UI.queueLeft = null;
        UI.search.msg = null;
        UI.myMatchId = mid;
        UI.myMatch = null;
        UI.answerFor = null;
        UI.matchRound = -1;
        toast("СОПЕРНИК НАЙДЕН");
        sound("burst");
        stopMatchTimer();
        scheduleRender(0);
        syncPoll();
        loadMatch(mid);
    }

    /* =================================================================
       8. ДЕЙСТВИЯ ПОЛЬЗОВАТЕЛЯ
       ================================================================= */

    function setTab(tab) {
        for (var i = 0; i < TABS.length; i++) {
            if (TABS[i].id === tab) {
                UI.tab = tab;
                click(520);
                saveUi();
                break;
            }
        }
    }

    function setPillar(p) {
        var pid = safePillar(p);
        if (!pid) return;
        if (UI.search.active) { toast("СНАЧАЛА ОТМЕНИ ПОИСК"); return; }
        UI.pillar = pid;
        UI.search.msg = null;
        click(500);
        saveUi();
    }

    function setBusy(flag) { UI.busy = flag || ""; }

    function answer(choiceIndex) {
        var m = UI.myMatch;
        if (!m || m.finished) return;
        if (!m.question) return;
        var qi = m.qIndex;
        if (qi == null) qi = m.roundIndex;
        if (qi == null) { toast("ВОПРОС ЕЩЁ НЕ ПРИШЁЛ"); armMatchTimer(800); return; }        var key = m.id + ":" + qi;
        if (UI.answerFor === key) return;
        var ci = intOr(choiceIndex, null);
        if (ci == null || ci < 0 || ci >= m.question.choices.length) return;
        // Время раунда вышло ПО СЕРВЕРНЫМ часам с поправкой на дорогу запроса.
        // Строгое «> 0» отрезало последний нажатый вариант на медленной связи,
        // поэтому допускаем небольшой запас — сервер его тоже принимает.
        if (m.roundEndsAt != null && msLeft(m.roundEndsAt, m.raw) <= -ANSWER_GRACE_MS) {
            toast("ВРЕМЯ РАУНДА ИСТЕКЛО");
            scheduleRender(0);
            armMatchTimer(600);
            return;
        }
        UI.answerFor = key;                 // вариант мгновенно закрываем
        setBusy("answer");
        click(600 + ci * 40);
        scheduleRender(0);
        api("/arena/match/" + encodeURIComponent(m.id) + "/answer", {
            method: "POST",
            body: { q_index: qi, choice_index: ci }
        }).then(function (res) {
            setBusy("");
            if (!res.ok) {
                // 409 — уже ответили / раунд закрылся: это норма, просто
                // синхронизируемся с сервером, а не «теряем» ответ.
                if (res.status !== 409) {
                    UI.answerFor = null;
                    sound("error");
                    toast(errText(res, "Ответ не принят").toUpperCase().slice(0, 80));
                } else {
                    var msg409 = str((res.data && (res.data.detail || res.data.message)) || "", 120);
                    if (/another round|Round is over|round/i.test(msg409)) {
                        toast("РАУНД УЖЕ ЗАВЕРШИЛСЯ");
                    } else {
                        toast("ОТВЕТ УЖЕ БЫЛ ПРИНЯТ");
                    }
                }
            } else {
                sound("ok");
            }
            // Ответ ДОШЁЛ — сразу спрашиваем матч: сервер мог открыть
            // следующий раунд или закрыть бой. Этот вызов сам взводит
            // следующий таймер (ровно один).
            loadMatch(m.id);
        }, function () {
            setBusy("");
            UI.answerFor = null;
            scheduleRender(0);
            armMatchTimer(2500);
        });
    }

    function leaveMatch() {
        if (UI.myMatch && !UI.myMatch.finished) {
            if (!confirmBox("Матч ещё идёт. Выйти с экрана? Рейтинг изменит сервер по результату, но ответить в текущем раунде ты уже не успеешь.")) return;
        }
        click(400);
        stopMatchTimer();
        UI.myMatchId = null;
        UI.myMatch = null;
        UI.answerFor = null;
        UI.matchFails = 0;
        UI.matchErr = null;
        UI.matchRound = -1;
        syncPoll();
        scheduleRender(0);
    }

    function openMatch(id) {
        var mid = safeId(id);
        if (!mid) return;
        click(520);
        if (UI.myMatchId !== mid) stopMatchTimer();
        UI.tab = "blitz";
        UI.myMatchId = mid;
        UI.answerFor = null;
        UI.myMatch = null;
        UI.matchFails = 0;
        UI.matchErr = null;
        UI.matchRound = -1;
        saveUi();
        scheduleRender(0);
        loadMatch(mid);
        syncPoll();
    }

    /* ---------- споры ---------- */

    function openSparDraft() {
        var topics = (UI.data && UI.data.topics) || [];
        UI.pendingSpar = UI.pendingSpar || { topicId: topics.length ? topics[0].id : "", topicText: topics.length ? topics[0].text : "", thesis: "" };
        UI.tab = "spar";
        UI.sparCreate = true;
        click(540);
        scheduleRender(0);
    }

    function closeSparDraft() {
        UI.sparCreate = false;
        scheduleRender(0);
    }

    function pickTopic(topicId) {
        var tid = safeId(topicId);
        var topics = (UI.data && UI.data.topics) || [];
        for (var i = 0; i < topics.length; i++) {
            if (topics[i].id === tid) {
                UI.pendingSpar = UI.pendingSpar || {};
                UI.pendingSpar.topicId = tid;
                UI.pendingSpar.topicText = topics[i].text;
                UI.pendingSpar.pillar = topics[i].pillar;
                click(520);
                scheduleRender(0);
                return;
            }
        }
    }

    function createSpar() {
        var thesisEl = byId("ar-spar-thesis");
        var ownEl = byId("ar-spar-own-topic");
        var thesis = thesisEl ? str(String(thesisEl.value || ""), SPAR_MAX_TOTAL).trim() : "";
        var topics = (UI.data && UI.data.topics) || [];
        var topicId = (UI.pendingSpar && UI.pendingSpar.topicId) || "";
        var topicText = (UI.pendingSpar && UI.pendingSpar.topicText) || "";
        if (!topicId && ownEl) {
            topicText = str(String(ownEl.value || ""), SPAR_MAX_TITLE).trim();
        }
        if (!topicText) { toast("ВЫБЕРИ ТЕМУ ИЛИ НАПИШИ СВОЮ"); return; }
        if (thesis.length < 40) { toast("ТЕЗИС КОРОТКОВАТ, НУЖНО МИНИМУМ 40 СИМВОЛОВ"); return; }
        var issue = accessIssue();
        if (issue) { toast(issue.title); return; }
        setBusy("spar");
        click(600);
        var body = { topic_text: topicText, thesis: thesis, limit_hours: 24 };
        if (topicId) body.topic_id = topicId;
        if (UI.pendingSpar && UI.pendingSpar.pillar) body.pillar = UI.pendingSpar.pillar;
        api("/arena/spar/open", { method: "POST", body: body }).then(function (res) {
            setBusy("");
            if (!res.ok) {
                sound("error");
                toast(errText(res, "Вызов не создан").toUpperCase().slice(0, 80));
                scheduleRender(0);
                return;
            }
            var d = getJson(res) || {};
            UI.sparCreate = false;
            UI.pendingSpar = null;
            toast("ВЫЗОВ ОТПРАВЛЕН В СПИСОК");
            var id = safeId(firstDef(d.id, d.spar_id, (obj(d.spar) || {}).id));
            if (id) { UI.mySparId = id; UI.tab = "spar"; loadSpar(id); syncPoll(); }
            loadMine();
            scheduleRender(0);
        }, function () {
            setBusy("");
            scheduleRender(0);
        });
    }

    function acceptSpar(id) {
        var sid = safeId(id);
        if (!sid) return;
        if (!confirmBox("Принять вызов? Потом нужно будет написать свой контр-тезис.")) return;
        click(600);
        setBusy("accept");
        api("/arena/spar/" + encodeURIComponent(sid) + "/accept", { method: "POST", body: {} }).then(function (res) {
            setBusy("");
            if (!res.ok) {
                sound("error");
                toast(errText(res, "Вызов не принят").toUpperCase().slice(0, 80));
                scheduleRender(0);
                return;
            }
            UI.mySparId = sid;
            UI.mySpar = null;
            UI.tab = "spar";
            loadSpar(sid);
            syncPoll();
        }, function () { setBusy(""); scheduleRender(0); });
    }

    function openSpar(id) {
        var sid = safeId(id);
        if (!sid) return;
        click(520);
        UI.mySparId = sid;
        UI.mySpar = null;
        UI.tab = "spar";
        UI.sparCreate = false;
        saveUi();
        scheduleRender(0);
        loadSpar(sid);
        syncPoll();
    }

    function leaveSpar() {
        if (UI.mySpar && !UI.mySpar.finished) {
            if (!confirmBox("Спор ещё идёт. Выйти с экрана? Вернуться можно из вкладки «ВЫЗОВЫ».")) return;
        }
        click(400);
        UI.mySparId = null;
        UI.mySpar = null;
        syncPoll();
        scheduleRender(0);
    }

    function sendMessage() {
        var s = UI.mySpar;
        if (!s || s.finished) return;
        var el = byId("ar-spar-msg");
        var body = el ? str(String(el.value || ""), SPAR_MAX_MSG).trim() : "";
        if (!body) { toast("ПУСТОЕ СООБЩЕНИЕ НЕ УЙДЁТ"); return; }
        if (s.nextInMs != null && s.nextInMs > 0) {
            toast("СЛЕДУЮЩЕЕ ЧЕРЕЗ " + Math.ceil(s.nextInMs / 1000) + " С");
            return;
        }
        if (s.myRounds != null && s.myRounds >= s.roundsTotal) {
            toast("РАУНДЫ КОНЧИЛИСЬ, СДАВАЙ СПОР СУДЬЕ");
            return;
        }
        setBusy("msg");
        click(600);
        api("/arena/spar/" + encodeURIComponent(s.id) + "/message", { method: "POST", body: { body: body } }).then(function (res) {
            setBusy("");
            if (!res.ok) {
                sound("error");
                toast(errText(res, "Сообщение не ушло").toUpperCase().slice(0, 90));
                scheduleRender(0);
                return;
            }
            if (el && el.value) el.value = "";
            updateCounter("ar-spar-msg", "ar-spar-msg-cnt", SPAR_MAX_MSG);
            loadSpar(s.id);
        }, function () { setBusy(""); scheduleRender(0); });
    }

    function submitSpar() {
        var s = UI.mySpar;
        if (!s || s.finished) return;
        if (!confirmBox("Сдать спор судье?\n\nПосле сдачи решение не изменить: раунды закроются, " +
                        "судья выставит баллы по четырём осям.")) return;
        click(640);
        setBusy("submit");
        api("/arena/spar/" + encodeURIComponent(s.id) + "/submit", { method: "POST", body: {} }).then(function (res) {
            setBusy("");
            if (!res.ok) {
                sound("error");
                toast(errText(res, "Спор не сдался").toUpperCase().slice(0, 90));
                scheduleRender(0);
                return;
            }
            toast("СПОР ПЕРЕДАН СУДЬЕ");
            scheduleRender(0);
            loadSpar(s.id);
        }, function () { setBusy(""); scheduleRender(0); });
    }

    function voteSpar(side) {
        var s = UI.mySpar;
        if (!s) return;
        var sd = side === "host" ? "host" : "guest";
        click(560);
        api("/arena/spar/" + encodeURIComponent(s.id) + "/vote", { method: "POST", body: { side: sd } }).then(function (res) {
            if (!res.ok) {
                toast(errText(res, "Голос не принят").toUpperCase().slice(0, 80));
                return;
            }
            toast("ГОЛОС ЗАСЧИТАН");
            loadSpar(s.id);
        });
    }

    function reportTarget(kind, id) {
        var k = safeKind(kind);
        var i = safeId(id);
        if (!k || !i) return;
        var reason = "";
        try { reason = typeof window.prompt === "function" ? str(String(window.prompt("Жалоба: коротко опиши причину (до 300 символов)") || ""), 300) : "жалоба"; } catch (e) { reason = ""; }
        if (window.prompt && !reason) return;
        if (!reason) reason = "жалоба";
        api("/arena/report", { method: "POST", body: { kind: k, match_id: i, reason: reason } }).then(function (res) {
            toast(res.ok ? "ЖАЛОБА ОТПРАВЛЕНА МОДЕРАТОРУ" : errText(res, "Жалоба не отправлена").toUpperCase().slice(0, 80));
        });
    }

    /* =================================================================
       9. CSS (инжектор, id="arena-css")
       ================================================================= */

    var CSS = [
        '#arena-panel { margin-bottom: 12px; }',
        '#arena-panel .ar { font-family: "JetBrains Mono", monospace; color: var(--text); }',
        '.ar-card {',
        '  position: relative; background: var(--bg-panel-2); border: 1px solid var(--line);',
        '  padding: 12px; margin-bottom: 10px; overflow: hidden;',
        '}',
        '.ar-card::before {',
        '  content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 2px;',
        '  background: linear-gradient(180deg, var(--amber), transparent 72%);',
        '}',
        /* --- шапка-карточка --- */
        '.ar-head { display: flex; gap: 12px; align-items: center; }',
        '.ar-rating {',
        '  font-family: "Rajdhani", "JetBrains Mono", sans-serif; font-size: 46px; line-height: 0.92;',
        '  font-weight: 700; color: var(--amber-bright); letter-spacing: 0.01em;',
        '  text-shadow: 0 0 18px rgba(226,190,125,0.35);',
        '}',
        '.ar-rating.dim { color: var(--ash); text-shadow: none; }',
        '.ar-rank {',
        '  display: inline-block; margin-top: 4px; padding: 2px 8px; font-size: 9px; font-weight: 700;',
        '  letter-spacing: 0.16em; color: var(--bg); background: var(--amber);',
        '}',
        '.ar-rank-ladder { display: flex; gap: 3px; margin-top: 6px; }',
        '.ar-step { width: 14px; height: 3px; background: var(--line-bright); }',
        '.ar-step.on { background: var(--amber); }',
        '.ar-metrics { flex: 1; min-width: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }',
        '.ar-metric { border: 1px solid var(--line); padding: 5px 7px; background: rgba(226,190,125,0.03); }',
        '.ar-metric .v { font-size: 14px; font-weight: 700; color: var(--text); font-family: "Rajdhani", sans-serif; }',
        '.ar-metric .k { font-size: 7px; color: var(--ash); letter-spacing: 0.1em; margin-top: 1px; }',
        '.ar-next { font-size: 8px; color: var(--ash); margin-top: 8px; line-height: 1.5; }',
        '.ar-next b { color: var(--amber); }',
        /* --- вкладки --- */
        '.ar-tabs { display: flex; gap: 5px; overflow-x: auto; scrollbar-width: none; margin-bottom: 10px; }',
        '.ar-tabs::-webkit-scrollbar { display: none; }',
        '.ar-tab {',
        '  flex: 1 0 auto; padding: 7px 10px; cursor: pointer; font-family: "JetBrains Mono", monospace;',
        '  font-size: 9px; font-weight: 600; letter-spacing: 0.1em; color: var(--ash);',
        '  background: transparent; border: 1px solid var(--line); white-space: nowrap;',
        '}',
        '.ar-tab.on { color: var(--bg); background: var(--amber); border-color: var(--amber); }',
        '.ar-tab .dot { color: var(--danger); }',
        '.ar-tab.on .dot { color: var(--bg); }',
        /* --- кнопки --- */
        '.ar-btn {',
        '  display: inline-block; padding: 8px 12px; cursor: pointer; text-align: center;',
        '  font-family: "JetBrains Mono", monospace; font-size: 10px; font-weight: 600; letter-spacing: 0.08em;',
        '  color: var(--amber); background: transparent; border: 1px solid var(--line-bright);',
        '  text-transform: uppercase; transition: background 0.15s, border-color 0.15s, color 0.15s;',
        '}',
        '.ar-btn:hover { border-color: var(--amber); background: rgba(226,190,125,0.1); }',
        '.ar-btn:active { transform: scale(0.98); }',
        '.ar-btn-main {',
        '  width: 100%; padding: 13px; font-size: 12px; font-weight: 700; letter-spacing: 0.14em;',
        '  color: var(--bg); background: var(--amber); border-color: var(--amber);',
        '}',
        '.ar-btn-main:hover { background: var(--amber-bright); border-color: var(--amber-bright); }',
        '.ar-btn-ghost { color: var(--ash); border-color: var(--line); }',
        '.ar-btn-danger { color: var(--danger); border-color: var(--danger); }',
        '.ar-btn[disabled], .ar-btn.off { opacity: 0.42; pointer-events: none; }',
        '.ar-btn + .ar-btn { margin-left: 6px; }',
        '.ar-row { display: flex; gap: 6px; align-items: center; }',
        '.ar-row > .grow { flex: 1; min-width: 0; }',
        /* --- векторы --- */
        '.ar-pillars { display: grid; grid-template-columns: repeat(5, 1fr); gap: 5px; margin-bottom: 10px; }',
        '@media (max-width: 360px) { .ar-pillars { grid-template-columns: repeat(3, 1fr); } }',
        '.ar-pillar {',
        '  padding: 9px 3px; cursor: pointer; text-align: center; font-size: 8px; font-weight: 600;',
        '  letter-spacing: 0.04em; color: var(--ash); background: transparent;',
        '  border: 1px solid var(--line); font-family: "JetBrains Mono", monospace;',
        '}',
        '.ar-pillar.on { color: var(--amber-bright); border-color: var(--amber); background: rgba(226,190,125,0.1); }',
        '.ar-pillar .q { display: block; font-size: 7px; color: var(--amber-dim); margin-top: 2px; letter-spacing: 0.06em; }',
        '.ar-pillar.on .q { color: var(--amber); }',
        /* --- поиск --- */
        '.ar-search { text-align: center; padding: 18px 8px; }',
        '.ar-radar {',
        '  width: 84px; height: 84px; margin: 0 auto 12px; border-radius: 50%;',
        '  border: 1px solid var(--line-bright); position: relative;',
        '  background: radial-gradient(circle, rgba(226,190,125,0.12) 0%, transparent 70%);',
        '}',
        '.ar-radar::before, .ar-radar::after {',
        '  content: ""; position: absolute; inset: 18px; border-radius: 50%; border: 1px solid var(--line);',
        '}',
        '.ar-radar::after { inset: 36px; }',
        '.ar-sweep {',
        '  position: absolute; inset: 0; border-radius: 50%;',
        '  background: conic-gradient(from 0deg, rgba(226,190,125,0.5), transparent 28%, transparent 100%);',
        '  animation: arSweep 2.2s linear infinite;',
        '}',
        '@keyframes arSweep { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }',
        /* «Радар» ожидания: от центра расходятся кольца — видно, что приложение
           работает, а не зависло. Чистый CSS, без картинок и внешних ресурсов. */
        '.ar-radar-pulse {',
        '  position: absolute; left: 50%; top: 50%; width: 84px; height: 84px; margin: -42px 0 0 -42px;',
        '  border-radius: 50%; border: 1px solid rgba(226,190,125,0.45);',
        '  animation: arRadar 2.4s ease-out infinite; pointer-events: none;',
        '}',
        '.ar-radar-pulse-2 { animation-delay: 1.2s; }',
        '@keyframes arRadar {',
        '  0% { transform: scale(0.35); opacity: 0.85; }',
        '  70% { opacity: 0.2; }',
        '  100% { transform: scale(1.55); opacity: 0; }',
        '}',
        '.ar-radar-dot {',
        '  position: absolute; left: 50%; top: 50%; width: 6px; height: 6px; margin: -3px 0 0 -3px;',
        '  border-radius: 50%; background: var(--amber);',
        '  animation: arDotPulse 1.6s ease-in-out infinite;',
        '}',
        '@keyframes arDotPulse { 0%,100% { opacity: 1; box-shadow: 0 0 0 0 rgba(226,190,125,0.5); } 50% { opacity: 0.6; box-shadow: 0 0 0 6px rgba(226,190,125,0); } }',
        '.ar-search-bar { height: 3px; margin-top: 12px; background: var(--line); overflow: hidden; }',
        '.ar-search-fill { display: block; height: 100%; background: var(--amber); transition: width 0.5s linear; }',
        '.ar-search-limit { color: var(--amber-dim); }',
        '.ar-search-num { font-family: "Rajdhani", sans-serif; font-size: 34px; font-weight: 700; color: var(--amber-bright); }',
        '.ar-search-cap { font-size: 9px; color: var(--ash); letter-spacing: 0.1em; margin-top: 2px; }',
        '.ar-search-note { font-size: 9px; color: var(--ash); margin-top: 10px; line-height: 1.55; }',
        /* --- экран боя --- */
        '.ar-duel { display: grid; grid-template-columns: 1fr auto 1fr; gap: 8px; align-items: center; margin-bottom: 10px; }',
        '.ar-box { border: 1px solid var(--line); padding: 8px; text-align: center; background: rgba(0,0,0,0.25); }',
        '.ar-box.me { border-color: var(--amber); background: rgba(226,190,125,0.07); }',
        '.ar-box .nm { font-size: 9px; color: var(--ash); letter-spacing: 0.06em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.ar-box.me .nm { color: var(--amber); }',
        '.ar-box .sc { font-family: "Rajdhani", sans-serif; font-size: 30px; font-weight: 700; line-height: 1; color: var(--text); }',
        '.ar-box.me .sc { color: var(--amber-bright); }',
        '.ar-box .st { font-size: 7px; color: var(--ash); letter-spacing: 0.08em; min-height: 9px; }',
        '.ar-box.lead { box-shadow: inset 0 0 0 1px rgba(143,214,180,0.5); }',
        '.ar-vs { font-family: "Rajdhani", sans-serif; font-size: 14px; color: var(--amber-dim); letter-spacing: 0.1em; }',
        '.ar-timer-wrap { text-align: center; margin-bottom: 10px; }',
        '.ar-tm {',
        '  font-family: "Rajdhani", sans-serif; font-size: 26px; font-weight: 700; letter-spacing: 0.06em;',
        '  color: var(--amber-bright); transition: color 0.2s;',
        '}',
        '.ar-tm-urgent { color: var(--danger); animation: arPulse 0.9s ease-in-out infinite; }',
        '@keyframes arPulse { 0%,100% { opacity: 1; } 50% { opacity: 0.45; } }',
        '.ar-rounds { font-size: 8px; color: var(--ash); letter-spacing: 0.12em; }',
        /* --- круговой SVG-таймер раунда --- */
        '.ar-timer-row { display: flex; align-items: center; justify-content: center; gap: 14px; }',
        '.ar-timer-col { text-align: left; }',
        '.ar-ring-wrap { position: relative; width: 72px; height: 72px; flex: 0 0 auto; }',
        '.ar-ring { display: block; }',
        '.ar-ring-bg { stroke: var(--line); }',
        '.ar-ring-fg {',
        '  stroke: var(--amber); transition: stroke-dashoffset 0.25s linear, stroke 0.3s;',
        '  animation: arRingSpin 6s ease-in-out infinite alternate; transform-origin: 32px 32px;',
        '}',
        '@keyframes arRingSpin { from { opacity: 0.85; } to { opacity: 1; } }',
        '.ar-ring-wrap[data-urgent="1"] .ar-ring-fg { stroke: var(--danger); animation: arPulse 0.9s ease-in-out infinite; }',
        '.ar-ring-badge {',
        '  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;',
        '  font-family: "Rajdhani", sans-serif; font-size: 15px; font-weight: 700; color: var(--amber-bright);',
        '  pointer-events: none;',
        '}',
        '.ar-wait-sub { font-size: 8px; color: var(--ash-dark); text-align: center; padding-bottom: 2px; }',
        '.ar-q { font-size: 12px; line-height: 1.5; color: var(--text); margin: 0 0 10px; padding-left: 8px; border-left: 2px solid var(--amber-dim); }',
        '.ar-opt {',
        '  display: flex; gap: 8px; align-items: flex-start; width: 100%; text-align: left; cursor: pointer;',
        '  padding: 10px; margin-bottom: 6px; font-family: "JetBrains Mono", monospace; font-size: 11px;',
        '  line-height: 1.45; color: var(--text); background: #0c0c0f; border: 1px solid var(--line-bright);',
        '  transition: background 0.15s, border-color 0.15s;',
        '}',
        '.ar-opt:hover { border-color: var(--amber); background: rgba(226,190,125,0.07); }',
        '.ar-opt .ltr { flex: none; width: 18px; color: var(--amber); font-weight: 700; }',
        '.ar-opt.locked { pointer-events: none; opacity: 0.55; }',
        '.ar-opt.picked { border-color: var(--amber); background: rgba(226,190,125,0.14); opacity: 1; }',
        '.ar-opt.is-correct { border-color: #8fd6b4; background: rgba(143,214,180,0.14); opacity: 1; }',
        '.ar-opt.is-wrong { border-color: var(--danger); background: rgba(217,107,67,0.12); opacity: 1; }',
        '.ar-flash-ok { animation: arOk 0.6s ease; }',
        '@keyframes arOk { 0% { box-shadow: 0 0 0 rgba(143,214,180,0); } 40% { box-shadow: 0 0 22px rgba(143,214,180,0.5); } 100% { box-shadow: 0 0 0 rgba(143,214,180,0); } }',
        '.ar-wait { font-size: 9px; color: var(--ash); letter-spacing: 0.08em; text-align: center; padding: 10px 0 2px; }',
        '.ar-wait .dots::after { content: ""; animation: arDots 1.4s steps(4, end) infinite; }',
        '@keyframes arDots { 0% { content: ""; } 25% { content: "."; } 50% { content: ".."; } 75% { content: "..."; } }',
        /* --- итог боя --- */
        '.ar-verdict { text-align: center; padding: 6px 0 4px; }',
        '.ar-verdict-title { font-family: "Rajdhani", sans-serif; font-size: 30px; font-weight: 700; letter-spacing: 0.12em; }',
        '.ar-win { color: #8fd6b4; } .ar-lose { color: var(--danger); } .ar-draw { color: var(--amber); }',
        '.ar-delta { font-family: "Rajdhani", sans-serif; font-size: 19px; font-weight: 700; margin-top: 2px; }',
        '.ar-delta.up { color: #8fd6b4; } .ar-delta.down { color: var(--danger); } .ar-delta.flat { color: var(--ash); }',
        '.ar-review { border-top: 1px dashed var(--line); margin-top: 10px; padding-top: 8px; }',
        '.ar-review-item { font-size: 10px; line-height: 1.5; padding: 6px 0; border-bottom: 1px dashed var(--line); }',
        '.ar-review-item:last-child { border-bottom: none; }',
        '.ar-review-item .qq { color: var(--text); }',
        '.ar-review-item .bad { color: var(--danger); }',
        '.ar-review-item .good { color: #8fd6b4; }',
        '.ar-review-item .why { color: var(--ash); margin-top: 3px; }',
        /* --- списки --- */
        '.ar-item {',
        '  display: flex; gap: 8px; align-items: center; padding: 9px 0;',
        '  border-bottom: 1px dashed var(--line);',
        '}',
        '.ar-item:last-child { border-bottom: none; }',
        '.ar-item .main { flex: 1; min-width: 0; }',
        '.ar-item .ttl { font-size: 11px; color: var(--text); line-height: 1.4; word-break: break-word; }',
        '.ar-item .sub { font-size: 8px; color: var(--ash); letter-spacing: 0.06em; margin-top: 3px; }',
        '.ar-item .sub b { color: var(--amber); }',
        '.ar-tag {',
        '  display: inline-block; font-size: 7px; padding: 1px 5px; margin-right: 4px;',
        '  border: 1px solid var(--line-bright); color: var(--ash); letter-spacing: 0.08em;',
        '}',
        '.ar-tag.hot { color: var(--danger); border-color: var(--danger); }',
        '.ar-tag.wait { color: var(--amber); border-color: var(--amber); }',
        '.ar-empty {',
        '  padding: 16px 10px; text-align: center; font-size: 10px; line-height: 1.6;',
        '  color: var(--ash); border: 1px dashed var(--line); background: rgba(0,0,0,0.2);',
        '}',
        '.ar-empty b { display: block; color: var(--amber); font-size: 9px; letter-spacing: 0.12em; margin-bottom: 5px; }',
        '.ar-empty-friendly { text-align: left; border-style: solid; border-color: rgba(226,190,125,0.28); background: rgba(226,190,125,0.05); }',
        '.ar-me-strip { margin-top: 10px; padding-top: 8px; border-top: 1px dashed var(--line); font-size: 10px; color: var(--amber); letter-spacing: 0.06em; }',
        '.ar-me-strip b { display: inline; font-size: 13px; margin: 0; }',
        '.ar-sec-title { font-size: 8px; color: var(--ash); letter-spacing: 0.12em; margin: 12px 0 4px; }',
        '.ar-sec-title:first-child { margin-top: 0; }',
        /* --- лидерборд --- */
        '.ar-lb-row { display: grid; grid-template-columns: 30px 1fr 46px 38px; gap: 6px; align-items: center; padding: 7px 4px; font-size: 10px; border-bottom: 1px dashed var(--line); }',
        '.ar-lb-row.me { background: rgba(226,190,125,0.1); border-left: 2px solid var(--amber); }',
        '.ar-lb-row .pl { color: var(--amber); font-weight: 700; }',
        '.ar-lb-row .nm { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.ar-lb-row .rt { text-align: right; color: var(--amber-bright); font-weight: 700; }',
        '.ar-lb-row .wn { text-align: right; color: var(--ash); font-size: 9px; }',
        '.ar-lb-head { font-size: 7px; color: var(--ash); letter-spacing: 0.1em; }',
        /* --- формы --- */
        '.ar-field { display: block; margin-top: 9px; }',
        '.ar-field > span { display: block; font-size: 8px; color: var(--ash); letter-spacing: 0.1em; margin-bottom: 4px; }',
        '.ar-input {',
        '  width: 100%; box-sizing: border-box; padding: 9px; font-family: "JetBrains Mono", monospace;',
        '  font-size: 11px; color: var(--text); background: #0c0c0f; border: 1px solid var(--line-bright);',
        '  outline: none; border-radius: 0;',
        '}',
        '.ar-input:focus { border-color: var(--amber); }',
        'textarea.ar-input { resize: vertical; min-height: 92px; line-height: 1.5; }',
        '.ar-select { width: 100%; box-sizing: border-box; padding: 9px; font-family: "JetBrains Mono", monospace; font-size: 11px; color: var(--text); background: #0c0c0f; border: 1px solid var(--line-bright); }',
        '.ar-cnt { font-size: 8px; color: var(--ash); text-align: right; margin-top: 3px; letter-spacing: 0.06em; }',
        '.ar-cnt.warn { color: var(--danger); }',
        '.ar-hint { font-size: 8px; color: var(--ash); line-height: 1.5; margin-top: 6px; }',
        /* --- лента спора --- */
        '.ar-feed { max-height: 320px; overflow-y: auto; padding: 4px 0; margin-bottom: 10px; }',
        '.ar-msg { display: flex; margin-bottom: 8px; }',
        '.ar-msg.mine { justify-content: flex-end; }',
        '.ar-bubble {',
        '  max-width: 86%; padding: 8px 10px; font-size: 10px; line-height: 1.5; word-break: break-word;',
        '  border: 1px solid var(--line-bright); background: #0c0c0f; color: var(--text);',
        '}',
        '.ar-msg.mine .ar-bubble { border-color: var(--amber-dim); background: rgba(226,190,125,0.09); }',
        '.ar-bubble .who { font-size: 7px; color: var(--ash); letter-spacing: 0.1em; margin-bottom: 4px; }',
        '.ar-bubble .rd { font-size: 7px; color: var(--amber-dim); letter-spacing: 0.1em; margin-bottom: 2px; }',
        '.ar-cooldown { font-size: 9px; color: var(--danger); letter-spacing: 0.08em; text-align: center; padding: 6px 0; }',
        /* --- экран разбора спора: главный «вау» --- */
        '.ar-verdict-head {',
        '  text-align: center; padding: 12px 8px; margin-bottom: 10px;',
        '  border: 1px solid var(--line-bright); background: linear-gradient(180deg, rgba(226,190,125,0.1), transparent 85%);',
        '}',
        '.ar-verdict-head .cap { font-size: 8px; color: var(--ash); letter-spacing: 0.2em; }',
        '.ar-verdict-head .res { font-family: "Rajdhani", sans-serif; font-size: 32px; font-weight: 700; letter-spacing: 0.1em; line-height: 1.05; margin: 3px 0; }',
        '.ar-verdict-head .tot { font-size: 9px; color: var(--ash); letter-spacing: 0.08em; }',
        '.ar-verdict-head .tot b { color: var(--amber-bright); font-size: 13px; }',
        '.ar-axes { margin: 6px 0 10px; }',
        '.ar-axis { margin-bottom: 9px; }',
        '.ar-axis-top { display: flex; justify-content: space-between; font-size: 8px; color: var(--ash); letter-spacing: 0.1em; margin-bottom: 3px; }',
        '.ar-axis-top b { color: var(--amber); }',
        '.ar-bar { height: 9px; background: rgba(255,255,255,0.05); position: relative; overflow: hidden; }',
        '.ar-bar-fill { position: absolute; left: 0; top: 0; bottom: 0; width: 0; transition: width 0.85s cubic-bezier(0.22,1,0.36,1); }',
        '.ar-bar-fill.mine { background: linear-gradient(90deg, var(--amber-dim), var(--amber)); }',
        '.ar-bar-fill.theirs { background: linear-gradient(90deg, #4a4a55, #8a8a99); }',
        '.ar-bar-label { display: flex; justify-content: space-between; font-size: 8px; color: var(--ash); margin-top: 2px; }',
        '.ar-bar-label .mv { color: var(--amber-bright); font-weight: 700; }',
        '.ar-judge { border-top: 1px solid var(--line); padding-top: 8px; }',
        '.ar-judge-line { display: flex; gap: 7px; font-size: 10px; line-height: 1.55; color: var(--text); padding: 5px 0; }',
        '.ar-judge-line .n { flex: none; width: 16px; color: var(--amber); font-weight: 700; }',
        '.ar-foot { font-size: 8px; color: var(--ash); line-height: 1.45; margin-top: 8px; opacity: 0.85; }',
        '.ar-hidden { display: none !important; }',
        '.ar-offline { padding: 16px 12px; border: 1px solid var(--danger); background: rgba(217,107,67,0.07); text-align: center; }',
        '.ar-offline .t { font-size: 11px; font-weight: 700; color: var(--danger); letter-spacing: 0.08em; line-height: 1.5; }',
        '.ar-offline .d { font-size: 10px; color: var(--ash); line-height: 1.6; margin-top: 7px; }',
        '.ar-skel { height: 10px; margin: 6px 0; background: linear-gradient(90deg, rgba(255,255,255,0.04), rgba(255,255,255,0.09), rgba(255,255,255,0.04)); background-size: 200% 100%; animation: arSkel 1.3s linear infinite; }',
        '@keyframes arSkel { from { background-position: 200% 0; } to { background-position: -200% 0; } }',
        '.ar-stat { display: inline-block; margin-right: 10px; font-size: 9px; color: var(--ash); }',
        '.ar-stat b { color: var(--text); }',
        /* Уважаем настройку «меньше движения»: анимации выключаем, но
           круговой прогресс (stroke-dashoffset) остаётся рабочим. */
        '@media (prefers-reduced-motion: reduce) {',
        '  .ar-radar-pulse, .ar-sweep, .ar-radar-dot, .ar-ring-fg, .ar-tm-urgent, .ar-skel, .ar-wait .dots::after {',
        '    animation: none !important;',
        '  }',
        '  .ar-search-fill, .ar-ring-fg { transition: none; }',
        '}'
    ].join("\n");

    function injectCss() {
        try {
            if (document.getElementById("arena-css")) return;
            if (!document.head) return;
            var elx = document.createElement("style");
            elx.id = "arena-css";
            try { elx.textContent = CSS; } catch (e) { elx.innerHTML = CSS; }
            document.head.appendChild(elx);
        } catch (e) { /* стили не критичны */ }
    }

    /* =================================================================
       10. СБОРКА РАЗМЕТКИ
       ================================================================= */

    function byId(id) {
        try {
            return (document && typeof document.getElementById === "function") ? document.getElementById(id) : null;
        } catch (e) { return null; }
    }

    function panelEl() {
        if (DOM.panel && DOM.panel.parentNode) return DOM.panel;
        DOM.panel = byId("arena-panel");
        return DOM.panel;
    }

    function pillars() {
        var known = null;
        try { known = window.PILLARS; } catch (e) { known = null; }
        if (Array.isArray(known) && known.length) {
            var out = [];
            for (var i = 0; i < known.length && out.length < 5; i++) {
                var o = obj(known[i]);
                if (!o) continue;
                var id = safePillar(o.id);
                if (!id) continue;
                out.push({ id: id, short: str(o.short, 24) || PILLAR_OF[id] });
            }
            if (out.length === 5) {
                // порядок — как в приложении, но ПСИХИКА после ТЕЛА (как в index.html)
                return out;
            }
        }
        return FALLBACK_PILLARS.slice();
    }

    function dash(v) { return (v == null || v === "") ? "нет" : String(v); }

    /* --- шапка --- */

    function headHtml() {
        var d = UI.data || {};
        var rating = d.rating;
        var rankName = d.rank || (rating != null ? rankOf(rating).name : "");
        var rankIdx = rankIndex(rankName);
        var wins = d.wins, losses = d.losses, draws = d.draws;
        var played = d.matches != null ? d.matches : ((wins || 0) + (losses || 0) + (draws || 0));
        var wr = (wins != null && losses != null) ? winrate(wins, losses, draws || 0) : null;
        var next = nextRank(rating);
        var ladder = "";
        for (var i = 0; i < RANKS.length; i++) {
            ladder += '<span class="ar-step' + (i <= rankIdx ? " on" : "") + '"></span>';
        }
        var nextLine = "";
        if (rating == null) {
            nextLine = "Рейтинг появится после первой загрузки с сервера.";
        } else if (next) {
            nextLine = "До ранга <b>" + esc(next.name) + "</b>: <b>" + (next.min - Math.round(rating)) +
                "</b> очк. Победа приносит больше, чем отнимает поражение.";
        } else {
            nextLine = "Максимальный ранг взят. Теперь держи уровень.";
        }
        return '' +
            '<div class="ar-card ar">' +
                '<div class="ar-head">' +
                    '<div style="flex:none; min-width:96px;">' +
                        '<div class="ar-rating' + (rating == null ? " dim" : "") + '">' + esc(rating == null ? "нет" : Math.round(rating)) + '</div>' +
                        (rankName ? '<div class="ar-rank">' + esc(rankName) + '</div>' : "") +
                        '<div class="ar-rank-ladder">' + ladder + '</div>' +
                    '</div>' +
                    '<div class="ar-metrics">' +
                        '<div class="ar-metric"><div class="v">' + esc(wr == null ? "нет" : wr + "%") + '</div><div class="k">ВИНРЕЙТ</div></div>' +
                        '<div class="ar-metric"><div class="v">' + esc(dash(played)) + '</div><div class="k">БОЁВ</div></div>' +
                        '<div class="ar-metric"><div class="v">' + esc(dash(d.seasonPlace)) + '</div><div class="k">МЕСТО В СЕЗОНЕ</div></div>' +
                        '<div class="ar-metric"><div class="v">' + esc(dash(wins)) + '/' + esc(dash(losses)) + '</div><div class="k">ПОБЕД/ПОРАЖ.</div></div>' +
                    '</div>' +
                '</div>' +
                '<div class="ar-next">' + nextLine + '</div>' +
            '</div>';
    }

    function tabsHtml() {
        var active = 0;
        if (UI.myMatch && !UI.myMatch.finished) active++;
        if (UI.mySpar && !UI.mySpar.finished) active++;
        return '<div class="ar-tabs">' + TABS.map(function (t) {
            var on = UI.tab === t.id;
            var dot = (on ? "" : (t.id === "blitz" || t.id === "my") && active ? ' <span class="dot">•</span>' : "");
            return '<button type="button" class="ar-tab' + (on ? " on" : "") + '" data-act="tab" data-tab="' + esc(t.id) + '">' +
                esc(t.label) + dot + '</button>';
        }).join("") + '</div>';
    }

    /* --- БЛИЦ --- */

    /* Строка active_matches — это МАТЧ, а не очередь? Своя заявка попадает
       туда со status "pending" и пустым соперником; показывать её как
       «НЕЗАКРЫТЫЙ БОЙ» — тот же само-бой, только кнопкой. */
    function isFightRow(row) {
        if (!row) return false;
        var st = String(row.status == null ? "" : row.status).toLowerCase();
        if (st === "pending" || st === "waiting" || st === "cancelled") return false;
        return true;
    }

    function pill() {
        var data = UI.data || {};
        var active = data.active;
        if (active) {
            for (var i = 0; i < active.length; i++) {
                if (active[i].kind === "blitz" && isFightRow(active[i])) return active[i];
            }
        }
        return null;
    }

    function blitzHtml() {
        // 0) ПОСЛЕДНЯЯ ЛИНИЯ ОБОРОНЫ ОТ САМО-БОЯ. Какой бы путь ни записал
        // myMatchId, если от сервера пришёл ответ «хост и гость — один и тот
        // же человек» (или статус pending без гостя), рисуем ожидание в
        // очереди, а не бой. loadMatch() обычно перехватывает это раньше;
        // здесь — страховка на случай, если state пришёл другим путём.
        if (UI.myMatch && UI.myMatch.selfPlay) {
            UI.myMatch = null;
            UI.myMatchId = null;
            UI.matchErr = null;
            if (!UI.search.active) {
                UI.search.active = true;
                UI.search.started = now();
                UI.waitStarted = now();
            }
        }
        // 1) идёт матч
        if (UI.myMatchId) {
            if (UI.myMatch) return fightHtml(UI.myMatch);
            if (UI.matchErr) {
                // Сервер стабильно не отдаёт бой. Лучше сказать прямо и дать
                // кнопку, чем вечно крутить скелетон «синхронизация».
                return '<div class="ar-card ar">' +
                    '<div class="ar-empty"><b>БОЙ НЕ ОТКРЫВАЕТСЯ</b>' + esc(UI.matchErr) +
                    '<br>Прогресс боя хранится на сервере — он не потерян.</div>' +
                    '<button type="button" class="ar-btn ar-btn-main" data-act="match-open" data-id="' + esc(UI.myMatchId) + '">ПОПРОБОВАТЬ ЕЩЁ</button>' +
                    '<button type="button" class="ar-btn ar-btn-ghost" data-act="match-leave" style="margin-top:8px;">НАЗАД К ВЫБОРУ</button>' +
                '</div>';
            }
            return '<div class="ar-card ar">' +
                '<div class="ar-sec-title">СИНХРОНИЗАЦИЯ МАТЧА</div>' +
                '<div class="ar-skel"></div><div class="ar-skel" style="width:70%"></div>' +
                '<div class="ar-hint">Запрашиваем состояние боя у сервера. Если экран не меняется дольше 15 секунд, вернись назад и открой матч из «ВЫЗОВОВ».</div>' +
                '<div class="ar-row" style="margin-top:8px;"><button type="button" class="ar-btn ar-btn-ghost" data-act="match-leave">НАЗАД</button></div>' +
            '</div>';
        }
        // 2) идёт поиск
        if (UI.search.active) return searchHtml();
        // 3) найденный матч, но ещё не открыли
        if (UI.search.found) {
            return '<div class="ar-card ar"><div class="ar-empty"><b>СОПЕРНИК НАЙДЕН</b>' +
                'Матч создан. Нажми «ОТКРЫТЬ БОЙ», чтобы увидеть первый вопрос.</div>' +
                '<button type="button" class="ar-btn ar-btn-main" data-act="match-open" data-id="' + esc(UI.search.found) + '">ОТКРЫТЬ БОЙ</button></div>';
        }
        // 4) в «ВЫЗОВАХ» висит активный блиц
        var act = pill();
        if (act) {
            return '<div class="ar-card ar">' +
                '<div class="ar-sec-title">НЕЗАКРЫТЫЙ БОЙ</div>' +
                '<div class="ar-empty"><b>ЕСТЬ АКТИВНЫЙ БОЙ</b>' +
                    (act.opponent ? 'Соперник: ' + esc(act.opponent) + '. ' : "") +
                    'Вернись в него, чтобы не потерять раунды.</div>' +
                '<button type="button" class="ar-btn ar-btn-main" data-act="match-open" data-id="' + esc(act.id) + '">ПРОДОЛЖИТЬ БОЙ</button>' +
            '</div>';
        }
        // 5) выбор вектора и очередь
        var q = (UI.data && UI.data.queue) || {};
        var pl = pillars();
        var queueNote = "";
        var qCount = q[UI.pillar];
        if (qCount != null) {
            queueNote = qCount > 0
                ? "Сейчас в очереди на этот вектор: " + qCount + ". Это другие тестировщики, сервер не подключит тебя к твоей же заявке."
                : "Соперников пока нет: очередь на этот вектор пуста. Позови друга или зайди позже: " +
                  "к своей же заявке сервер тебя не подключит.";
        }
        var msg = UI.search.msg;
        var msgHtml = msg
            ? '<div class="ar-empty"><b>' + esc(msg.title) + '</b>' + esc(msg.text) + '</div>'
            : "";
        return '<div class="ar-card ar">' +
            '<div class="ar-sec-title">ВЫБЕРИ ВЕКТОР</div>' +
            '<div class="ar-pillars">' + pl.map(function (p) {
                var cnt = q[p.id];
                var badge = cnt ? '<span class="q">' + esc(cnt) + ' ждут</span>' : "";
                return '<button type="button" class="ar-pillar' + (UI.pillar === p.id ? " on" : "") + '" data-act="pillar" data-pillar="' + esc(p.id) + '">' +
                    esc(p.short) + badge + '</button>';
            }).join("") + '</div>' +
            msgHtml +
            (queueNote ? '<div class="ar-hint">' + esc(queueNote) + '</div>' : "") +
            '<button type="button" class="ar-btn ar-btn-main" data-act="search" style="margin-top:10px;">ИСКАТЬ СОПЕРНИКА</button>' +
            '<div class="ar-foot">6 раундов, по одному вопросу в каждом. +100 за верный ответ, +50, если ответишь быстро. ' +
            'Правильные ответы откроются только после боя, так что не спишешь.</div>' +
        '</div>' + topicsPeekHtml();
    }

    function searchHtml() {
        var elapsed = now() - UI.search.started;
        var left = Math.max(0, SEARCH_LIMIT_MS - elapsed);
        var name = PILLAR_OF[UI.pillar] || UI.pillar;
        var depth = queueDepth();
        return '<div class="ar-card ar">' +
            '<div class="ar-search">' +
                '<div class="ar-radar">' +
                    '<span class="ar-radar-pulse"></span>' +
                    '<span class="ar-radar-pulse ar-radar-pulse-2"></span>' +
                    '<div class="ar-sweep"></div>' +
                    '<span class="ar-radar-dot"></span>' +
                '</div>' +
                '<div class="ar-search-cap">ИЩЕМ СОПЕРНИКА · ' + esc(name) + '</div>' +
                '<div class="ar-search-num"><span id="ar-search-tm">' + fmtClock(left) + '</span></div>' +
                '<div class="ar-search-cap">ИЩЕМ СОПЕРНИКА… <span id="ar-search-secs">' +
                    Math.floor(elapsed / 1000) + '</span> c</div>' +
                '<div class="ar-search-cap">до конца поиска осталось ' +
                    '<span class="ar-search-limit">' + fmtClock(left) + '</span></div>' +
                '<div class="ar-search-note">Пока ты один в очереди на этом векторе, ' +
                (depth > 0 ? 'на других векторах ждут: ' + depth + '. ' : '') +
                'Это нормально: приложение тестовое. ' +
                'Позови друга (второй телефон, та же арена, тот же вектор) — ' +
                'раунд начнётся сам в ту же секунду.</div>' +
                (UI.queueLeft && safeId(UI.queueLeft.match_id)
                    ? '<div class="ar-search-note">Заявка в очереди №' +
                      esc(String(safeId(UI.queueLeft.match_id))) +
                      ' — ждём второго игрока. К себе тебя не подключит: соперником сам с собой не станешь.</div>'
                    : "") +
                '<div class="ar-search-bar"><span id="ar-search-fill" class="ar-search-fill" ' +
                    'style="width:' + Math.max(2, Math.min(100, Math.round(elapsed / SEARCH_LIMIT_MS * 100))) + '%"></span></div>' +
                '<button type="button" class="ar-btn" data-act="search-cancel" style="margin-top:12px;">ОТМЕНИТЬ ПОИСК</button>' +
            '</div>' +
        '</div>';
    }

    /* Сколько человек ждут соперника на остальных векторах (с сервера). */
    function queueDepth() {
        var q = UI.data && UI.data.queue;
        if (!obj(q)) return 0;
        var total = 0, key;
        for (key in q) {
            if (!Object.prototype.hasOwnProperty.call(q, key)) continue;
            if (key === UI.pillar) continue;
            var v = intOr(q[key], 0);
            if (v != null && v > 0) total += v;
        }
        return total;
    }

    function registerSearchSecs() {
        registerTick("ar-search-secs", "ar-search-secs", function () {
            if (!UI.search.active) return null;
            return now() - UI.search.started;
        }, function (ms) { return String(Math.floor(ms / 1000)); });
    }

    function registerSearchMs() {
        registerTick("ar-search-tm", "ar-search-tm", function () {
            if (!UI.search.active) return null;
            return Math.max(0, SEARCH_LIMIT_MS - (now() - UI.search.started));
        });
        registerTick("ar-search-fill", "ar-search-fill", function () {
            if (!UI.search.active) return null;
            return Math.max(0, SEARCH_LIMIT_MS - (now() - UI.search.started));
        }, function (ms) {
            var pct = Math.max(2, Math.min(100, Math.round((SEARCH_LIMIT_MS - ms) / SEARCH_LIMIT_MS * 100)));
            return pct;
        });
    }

    /* --- БОЙ --- */

    /* Круговой SVG-таймер раунда. Радиус 26 → длина окружности ≈163.36.
       data-ms и data-total читает тик, прогресс рисует stroke-dasharray. */
    function svgRoundTimer(msLeftNow, total) {
        var C = 2 * Math.PI * 26;
        var pct = total > 0 ? Math.max(0, Math.min(1, msLeftNow / total)) : 0;
        var off = (C * (1 - pct)).toFixed(2);
        var Cstr = C.toFixed(2);
        return '<div class="ar-ring-wrap">' +
            '<svg class="ar-ring" viewBox="0 0 64 64" width="72" height="72" role="img" aria-label="Время раунда">' +
                '<circle class="ar-ring-bg" cx="32" cy="32" r="26" fill="none" stroke-width="4"></circle>' +
                '<circle id="ar-ring-fg" class="ar-ring-fg" cx="32" cy="32" r="26" fill="none" stroke-width="4"' +
                    ' stroke-linecap="round" stroke-dasharray="' + Cstr + '" stroke-dashoffset="' + off + '"' +
                    ' data-total="' + total + '" data-ms="' + Math.max(0, msLeftNow) + '"' +
                    ' transform="rotate(-90 32 32)"></circle>' +
            '</svg>' +
            '<div class="ar-ring-badge">' + esc(total >= 10000 ? Math.ceil(Math.max(0, msLeftNow) / 1000) + "с" : "0") + '</div>' +
        '</div>';
    }

    function registerRing(m) {
        registerTick("ar-ring-fg", "ar-ring-fg", function () {
            if (!UI.myMatch || UI.myMatch.id !== m.id) return null;
            return msLeft(m.roundEndsAt, m.raw);
        }, function (ms) {
            var el = byId("ar-ring-fg");
            var total = el ? parseFloat(el.getAttribute("data-total")) : 0;
            if (el && total > 0) {
                var C = 2 * Math.PI * 26;
                var pct = Math.max(0, Math.min(1, ms / total));
                el.setAttribute("stroke-dashoffset", (C * (1 - pct)).toFixed(2));
                var wrap = el.parentNode && el.parentNode.parentNode;
                if (wrap) { wrap.setAttribute("data-urgent", ms <= 4000 ? "1" : "0"); }
                var badge = wrap && wrap.querySelector ? wrap.querySelector(".ar-ring-badge") : null;
                if (badge) badge.textContent = Math.ceil(Math.max(0, ms) / 1000) + "с";
            }
            return null;
        }, { text: false });
    }

    function fightHtml(m) {
        var me = m.me || { score: null };
        var them = m.them || { score: null };
        var otherName = (m.side === "host" ? m.guest.name : m.host.name) || "СОПЕРНИК";
        var roundNow = m.roundIndex != null ? m.roundIndex + 1 : null;
        var roundsTotal = m.roundsTotal != null ? m.roundsTotal : 0;
        var roundsTxt = m.hasRounds && roundNow != null ? ("РАУНД " + roundNow + " / " + roundsTotal) : "РАУНД";
        if (m.finished) return resultHtml(m);

        var left = m.roundEndsAt != null ? msLeft(m.roundEndsAt, m.raw) : null;
        var answeredKey = m.qIndex != null ? (m.id + ":" + m.qIndex) : "";
        var locked = !!(UI.answerFor && UI.answerFor === answeredKey);
        var roundOver = left != null && left <= 0;
        var roundClosed = m.roundClosed === true;
        var q = m.question;
        // «Свой ответ уже отправлен» переживает перезагрузку экрана: держим
        // это по данным матча (me.answered / answered_round), а не по памяти.
        var myAnswered = me.answered === true || locked || m.answeredRound === true;
        var themAnswered = them.answered === true || m.themAnsweredRound === true;

        var timerBlock = "";
        if (m.roundEndsAt != null) {
            // ВАЖНО: id="ar-fight-tm" уже стоит на самом элементе таймера ниже,
            // поэтому здесь НЕЛЬЗЯ вешать тот же id на родителя — иначе
            // getElementById находит не тот узел и время не обновляется.
            registerTick("ar-fight-tm", "ar-fight-tm", function () {
                if (!UI.myMatch || UI.myMatch.id !== m.id) return null;
                return msLeft(m.roundEndsAt, m.raw);
            });
            registerRing(m);
            timerBlock = '<div class="ar-timer-wrap">' +
                '<div class="ar-timer-row">' +
                    svgRoundTimer(left == null ? 0 : left, ROUND_MS_CLIENT) +
                    '<div class="ar-timer-col">' +
                        '<div class="ar-rounds">' + esc(roundsTxt) + '</div>' +
                        '<div id="ar-fight-tm" class="ar-tm">' + fmtClock(left == null ? 0 : left) + '</div>' +
                    '</div>' +
                '</div>' +
            '</div>';
        } else {
            timerBlock = '<div class="ar-timer-wrap"><div class="ar-rounds">' + esc(roundsTxt) + '</div></div>';
        }

        // Честный диалог вместо мёртвого «экран обновится сам»: сервер,
        // сколько ждать и что происходит прямо сейчас.
        var waitNext = function (what) {
            var secs = null;
            if (left != null && left > 0) secs = Math.ceil(left / 1000);
            var tail = secs != null ? (' Следующий раунд откроется через ~<b>' + secs + ' с</b> — ' +
                'это время сервер держит для ответа соперника.') : '';
            return '<div class="ar-empty">' +
                '<b>' + esc(what) + '</b>' +
                'Раунд стартовый, длится 12 секунд: экран обновляется сам каждые 2–3 с, ' +
                'закрывать бой не нужно — вопрос появится сам.' + tail + '</div>';
        };

        var qBlock;
        if (q) {
            var opts = q.choices.map(function (c, i) {
                var cls = "ar-opt";
                if (myAnswered || roundOver) cls += " locked";
                if (UI.lastChoice != null && UI.lastChoice.id === m.id && UI.lastChoice.q === m.qIndex && UI.lastChoice.c === i) cls += " picked";
                return '<button type="button" class="' + cls + '" data-act="answer" data-c="' + i + '">' +
                    '<span class="ltr">' + esc(LETTERS[i] || (i + 1)) + '</span><span>' + esc(c) + '</span></button>';
            }).join("");
            qBlock = '<div class="ar-q">' + esc(q.q) + '</div>' + opts;
            if (myAnswered) {
                qBlock += '<div class="ar-wait">ОТВЕТ ПРИНЯТ · <span class="dots">' +
                    (themAnswered ? 'СОПЕРНИК ТОЖЕ ОТВЕТИЛ · ЖДЁМ СЛЕДУЮЩИЙ' : 'ЖДЁМ СОПЕРНИКА') + '</span></div>';
                if (left != null && left > 0) {
                    qBlock += '<div class="ar-wait-sub">Следующий раунд через ' +
                        Math.ceil(left / 1000) + ' с или раньше, если соперник ответит.</div>';
                }
            } else if (roundOver || roundClosed) {
                qBlock += '<div class="ar-wait">ВРЕМЯ РАУНДА ИСТЕКЛО · ОТКРЫВАЕМ СЛЕДУЮЩИЙ</div>';
            }
        } else if (myAnswered) {
            // Мой ответ есть, а вопрос сервер уже не отдаёт: раунд закрыт.
            qBlock = waitNext('ОТВЕТ ПРИНЯТ · РАУНД ЗАКРЫТ');
        } else if (roundClosed || roundOver) {
            qBlock = waitNext('ВРЕМЯ РАУНДА ИСТЕКЛО');
        } else {
            qBlock = waitNext('ГОТОВИМ ВОПРОС РАУНДА');
        }

        var meScore = me.score, themScore = them.score;
        return '<div class="ar-card ar">' +
            '<div class="ar-duel">' +
                '<div class="ar-box me' + (meScore != null && themScore != null && meScore > themScore ? " lead" : "") + '">' +
                    '<div class="nm">ТЫ</div>' +
                    '<div class="sc">' + esc(meScore == null ? "нет" : meScore) + '</div>' +
                    '<div class="st">' + (me.answered ? "ОТВЕТИЛИ" : "&nbsp;") + '</div>' +
                '</div>' +
                '<div class="ar-vs">VS</div>' +
                '<div class="ar-box' + (meScore != null && themScore != null && themScore > meScore ? " lead" : "") + '">' +
                    '<div class="nm">' + esc(otherName) + '</div>' +
                    '<div class="sc">' + esc(themScore == null ? "нет" : themScore) + '</div>' +
                    '<div class="st">' + (them.answered ? "ОТВЕТИЛ" : "&nbsp;") + '</div>' +
                '</div>' +
            '</div>' +
            timerBlock +
            qBlock +
            '<div class="ar-row" style="margin-top:10px;">' +
                '<button type="button" class="ar-btn ar-btn-ghost" data-act="match-leave">НАЗАД К ВЫБОРУ</button>' +
                '<button type="button" class="ar-btn ar-btn-ghost grow" data-act="report" data-kind="blitz" data-id="' + esc(m.id) + '">ЖАЛОБА</button>' +
            '</div>' +
        '</div>';
    }

    function resultHtml(m) {
        var heading, cls, deltaCls;
        var w = m.winner;
        var iWon = (w === "host" && m.side === "host") || (w === "guest" && m.side === "guest");
        var draw = (w === "draw") || (!w && m.me.score != null && m.me.score === m.them.score);
        if (m.voided) { heading = "МАТЧ АННУЛИРОВАН"; cls = "ar-draw"; }
        else if (draw) { heading = "НИЧЬЯ"; cls = "ar-draw"; }
        else if (iWon) { heading = "ПОБЕДА"; cls = "ar-win"; }
        else if (w) { heading = "ПОРАЖЕНИЕ"; cls = "ar-lose"; }
        else { heading = "МАТЧ ЗАВЕРШЁН"; cls = "ar-draw"; }

        var delta = m.ratingDelta;
        if (delta == null) deltaCls = "flat";
        else if (delta > 0) deltaCls = "up";
        else if (delta < 0) deltaCls = "down";
        else deltaCls = "flat";

        var reviewHtml = "";
        var review = arr(m.review);
        if (review.length) {
            reviewHtml = '<div class="ar-review">' + review.map(function (r, idx) {
                var mineTxt = "нет ответа";
                var ok = false;
                if (r.mine != null) {
                    ok = r.correct != null && r.mine === r.correct;
                    var ch = (r.mine >= 0 && r.mine < r.choices.length) ? r.choices[r.mine] : null;
                    mineTxt = ch ? ch : ("вариант " + (LETTERS[r.mine] || (r.mine + 1)));
                }
                var correctTxt = "";
                if (r.correct != null) {
                    var cc = (r.correct >= 0 && r.correct < r.choices.length) ? r.choices[r.correct] : null;
                    correctTxt = cc ? cc : ("вариант " + (LETTERS[r.correct] || (r.correct + 1)));
                }
                return '<div class="ar-review-item">' +
                    '<div class="qq">' + (idx + 1) + '. ' + esc(r.q || "Вопрос") + '</div>' +
                    '<div>ТВОЙ ОТВЕТ: <span class="' + (ok ? "good" : "bad") + '">' + esc(mineTxt) + '</span>' +
                        (correctTxt ? ' · ВЕРНО: <span class="good">' + esc(correctTxt) + '</span>' : "") + '</div>' +
                    (r.why ? '<div class="why">' + esc(r.why) + '</div>' : "") +
                '</div>';
            }).join("") + '</div>';
        } else {
            reviewHtml = '<div class="ar-hint">Разбор по вопросам сервер не прислал. ' +
                'Итог всё равно посчитан на сервере — его нельзя подделать с клиента.</div>';
        }

        return '<div class="ar-card ar">' +
            '<div class="ar-verdict">' +
                '<div class="ar-verdict-title ' + cls + '">' + esc(heading) + '</div>' +
                '<div class="ar-delta ' + deltaCls + '">РЕЙТИНГ ' + esc(fmtDelta(delta)) + '</div>' +
                '<div class="ar-hint">Счёт ' + esc(m.me.score == null ? "нет" : m.me.score) + ' : ' +
                    esc(m.them.score == null ? "нет" : m.them.score) + '</div>' +
            '</div>' +
            reviewHtml +
            '<button type="button" class="ar-btn ar-btn-main" data-act="match-leave" style="margin-top:10px;">К ВЫБОРУ ВЕКТОРА</button>' +
        '</div>';
    }

    /* --- СПОРЫ --- */

    function sparStateOf(match) {
        return match && match.kind === "spar";
    }

    function sparHtml() {
        if (UI.mySparId) {
            if (UI.mySpar) return sparRoomHtml(UI.mySpar);
            return '<div class="ar-card ar">' +
                '<div class="ar-sec-title">ЗАГРУЗКА СПОРА</div>' +
                '<div class="ar-skel"></div><div class="ar-skel" style="width:60%"></div>' +
                '<div class="ar-hint">Если экран не меняется, вернись назад и открой спор из «ВЫЗОВОВ».</div>' +
                '<button type="button" class="ar-btn ar-btn-ghost" data-act="spar-leave" style="margin-top:8px;">НАЗАД</button>' +
            '</div>';
        }
        if (UI.sparCreate) return sparCreateHtml();

        var topics = (UI.data && UI.data.topics) || [];
        var open = UI.openSpars || [];
        var listHtml;
        if (UI.mineErr && !open.length) {
            listHtml = '<div class="ar-empty"><b>СПИСОК ВЫЗОВОВ НЕ ЗАГРУЗИЛСЯ</b>' + esc(UI.mineErr) +
                'Создать свой вызов можно и сейчас.</div>';
        } else if (!open.length) {
            listHtml = '<div class="ar-empty"><b>ОТКРЫТЫХ ВЫЗОВОВ НЕТ</b>' +
                'Никто сейчас не ждёт соперника. Создай вызов — его увидят другие и смогут принять.</div>';
        } else {
            listHtml = open.slice(0, LIST_LIMIT).map(function (s) {
                var left = s.left != null ? s.left : (s.endsAt ? msLeft(s.endsAt, null) : null);
                var leftTxt = left == null ? "" : (left > 0 ? "осталось " + fmtLeftRo(left) : "время истекло");
                return '<div class="ar-item">' +
                    '<div class="main">' +
                        '<div class="ttl">' + esc(s.topicText || "ТЕМА НЕ УКАЗАНА") + '</div>' +
                        '<div class="sub">' +
                            (s.pillar ? '<span class="ar-tag">' + esc(PILLAR_OF[s.pillar] || "") + '</span>' : "") +
                            (s.author ? esc(s.author) : "СОПЕРНИК") +
                            (leftTxt ? ' · ' + esc(leftTxt) : "") +
                        '</div>' +
                    '</div>' +
                    (s.mine
                        ? '<button type="button" class="ar-btn" data-act="spar-open" data-id="' + esc(s.id) + '">ОТКРЫТЬ</button>'
                        : '<button type="button" class="ar-btn" data-act="spar-accept" data-id="' + esc(s.id) + '">ПРИНЯТЬ</button>') +
                '</div>';
            }).join("");
        }

        var topicNote = topics.length
            ? "Тем в банке: " + topics.length + ". Можно взять готовую или предложить свою."
            : "Список тем сервер не прислал, тему можно написать самому.";

        return '<div class="ar-card ar">' +
            '<div class="ar-sec-title">ОТКРЫТЫЕ ВЫЗОВЫ</div>' +
            listHtml +
            '<button type="button" class="ar-btn ar-btn-main" data-act="spar-draft" style="margin-top:10px;">СОЗДАТЬ СПОР</button>' +
            '<div class="ar-foot">Спор идёт 24 часа: тезис, контр-тезис и до 3 раундов аргументов на сторону. ' +
            'Решает судья — движок, который одинаково оценивает обе стороны. ' + esc(topicNote) + '</div>' +
        '</div>';
    }

    function fmtLeftRo(ms) {
        var m = Math.round(ms / 60000);
        if (m < 60) return m + " мин";
        var h = Math.floor(m / 60);
        if (h < 48) return h + " " + pluralRu(h, "час", "часа", "часов");
        return Math.floor(h / 24) + " " + pluralRu(Math.floor(h / 24), "день", "дня", "дней");
    }

    function sparCreateHtml() {
        var topics = (UI.data && UI.data.topics) || [];
        var cur = UI.pendingSpar || {};
        var curId = cur.topicId || (topics.length ? topics[0].id : "");
        var thesis = cur.thesis || "";
        var options = topics.map(function (t) {
            return '<option value="' + esc(t.id) + '"' + (t.id === curId ? " selected" : "") + '>' +
                esc(PILLAR_OF[t.pillar] ? PILLAR_OF[t.pillar] + " · " : "") + esc(t.text) + '</option>';
        }).join("");
        var topicBlock;
        if (topics.length) {
            topicBlock = '<label class="ar-field"><span>ТЕМА СПОРА</span>' +
                '<select class="ar-select" id="ar-spar-topic">' + options + '</select></label>' +
                '<label class="ar-field"><span>ИЛИ СВОЯ ТЕМА (ДО ' + SPAR_MAX_TITLE + ' СИМВОЛОВ, НЕОБЯЗАТЕЛЬНО)</span>' +
                '<input class="ar-input" id="ar-spar-own-topic" maxlength="' + SPAR_MAX_TITLE + '" ' +
                'placeholder="Например: Домашние тренировки не хуже зала?"></label>';
        } else {
            topicBlock = '<label class="ar-field"><span>ТЕМА СПОРА (ДО ' + SPAR_MAX_TITLE + ' СИМВОЛОВ)</span>' +
                '<input class="ar-input" id="ar-spar-own-topic" maxlength="' + SPAR_MAX_TITLE + '" ' +
                'placeholder="Например: Домашние тренировки не хуже зала?"></label>';
        }
        return '<div class="ar-card ar">' +
            '<div class="ar-sec-title">НОВЫЙ СПОР</div>' +
            topicBlock +
            '<label class="ar-field"><span>ТВОЙ ТЕЗИС: ПОЗИЦИЯ, КОТОРУЮ БУДЕШЬ ЗАЩИЩАТЬ</span>' +
                '<textarea class="ar-input" id="ar-spar-thesis" maxlength="' + SPAR_MAX_TOTAL + '" ' +
                'placeholder="Сформулируй позицию и сразу приведи основание: почему это так.">' + esc(thesis) + '</textarea></label>' +
            '<div class="ar-cnt" id="ar-spar-cnt">0 / ' + SPAR_MAX_TOTAL + '</div>' +
            '<div class="ar-hint">Что работает: причина («потому что…»), конкретика (цифра, пример из опыта), ' +
            'признание силы другой стороны («да, но…»). Судья смотрит ровно на это, и честно объяснит баллы.</div>' +
            '<div class="ar-row" style="margin-top:10px;">' +
                '<button type="button" class="ar-btn grow" data-act="spar-create">ОТПРАВИТЬ ВЫЗОВ</button>' +
                '<button type="button" class="ar-btn ar-btn-ghost" data-act="spar-cancel">ОТМЕНА</button>' +
            '</div>' +
        '</div>';
    }

    function sparRoomHtml(s) {
        if (s.judgement && (s.finished || s.status === "judged")) return sparVerdictHtml(s);

        var other = s.side === "host" ? s.guestName : s.hostName;
        var otherTxt = other || "СОПЕРНИК";
        var roundsTxt = "РАУНД " + Math.min(s.myRounds + (s.myRounds >= s.roundsTotal ? 0 : 1), s.roundsTotal) +
            " / " + s.roundsTotal + " · ТВОИХ СООБЩЕНИЙ: " + s.myRounds;
        var feed = s.messages.length
            ? s.messages.map(function (m) {
                var who = m.mine ? "ТЫ" : (m.author || otherTxt);
                var rd = m.round != null ? (m.round === 0 ? "ТЕЗИС" : "РАУНД " + m.round) : "";
                return '<div class="ar-msg' + (m.mine ? " mine" : "") + '">' +
                    '<div class="ar-bubble">' +
                        (rd ? '<div class="rd">' + esc(rd) + '</div>' : "") +
                        '<div class="who">' + esc(who) + '</div>' +
                        esc(m.text) +
                    '</div></div>';
            }).join("")
            : '<div class="ar-empty"><b>СООБЩЕНИЙ ПОКА НЕТ</b>' +
                'Напиши первый аргумент — он станет твоим раундом 1.</div>';

        var cool = "";
        if (s.nextInMs != null && s.nextInMs > 0) {
            registerTick("ar-spar-cd", "ar-spar-cd", function () {
                if (!UI.mySpar || UI.mySpar.id !== s.id) return null;
                var n = UI.mySpar.nextInMs;
                if (n == null) return null;
                return Math.max(0, n - (now() - UI.mySparAt));
            }, function (ms) { return "СЛЕДУЮЩЕЕ ЧЕРЕЗ " + Math.ceil(ms / 1000) + " С"; });
            cool = '<div class="ar-cooldown"><span id="ar-spar-cd">СЛЕДУЮЩЕЕ ЧЕРЕЗ ' + Math.ceil(s.nextInMs / 1000) + ' С</span></div>';
        }

        var canType = !s.finished && (s.nextInMs == null || s.nextInMs <= 0) && s.myRounds < s.roundsTotal;
        var inputBlock = s.finished
            ? ""
            : '<label class="ar-field"><span>ТВОЙ АРГУМЕНТ (ДО ' + SPAR_MAX_MSG + ' СИМВОЛОВ)</span>' +
              '<textarea class="ar-input" id="ar-spar-msg" maxlength="' + SPAR_MAX_MSG + '" ' +
              'placeholder="Один аргумент: одна мысль."></textarea></label>' +
              '<div class="ar-cnt" id="ar-spar-msg-cnt">0 / ' + SPAR_MAX_MSG + '</div>' +
              cool +
              '<div class="ar-row" style="margin-top:8px;">' +
                '<button type="button" class="ar-btn grow' + (canType ? "" : " off") + '" data-act="spar-send">ОТПРАВИТЬ</button>' +
                '<button type="button" class="ar-btn ar-btn-ghost' + (s.meSubmitted ? " off" : "") + '" data-act="spar-submit">СДАТЬ СУДЬЕ</button>' +
              '</div>';

        var statusNote = "";
        if (s.status === "open") statusNote = "Вызов открыт: ждём, пока соперник примет его и напишет контр-тезис.";
        else if (s.status === "accepted" || s.status === "active") statusNote = "Спор идёт. Пиши не чаще одного сообщения в минуту.";
        else if (s.meSubmitted) statusNote = "Ты сдал спор, ждём соперника и судью.";

        return '<div class="ar-card ar">' +
            '<div class="ar-sec-title">СПОР · ' + esc(s.topicText || "БЕЗ ТЕМЫ") + '</div>' +
            '<div class="ar-hint" style="margin:0 0 8px;">' + esc(roundsTxt) + '</div>' +
            '<div class="ar-feed" id="ar-feed">' + feed + '</div>' +
            inputBlock +
            (statusNote ? '<div class="ar-foot">' + esc(statusNote) + '</div>' : "") +
            '<div class="ar-row" style="margin-top:8px;">' +
                '<button type="button" class="ar-btn ar-btn-ghost" data-act="spar-leave">НАЗАД</button>' +
                '<button type="button" class="ar-btn ar-btn-ghost grow" data-act="report" data-kind="spar" data-id="' + esc(s.id) + '">ЖАЛОБА</button>' +
            '</div>' +
        '</div>';
    }

    /* --- РАЗБОР СПОРА: главный экран --- */

    function sparVerdictHtml(s) {
        var j = s.judgement;
        var myAxis = s.side === "host" ? j.host : j.guest;
        var thAxis = s.side === "host" ? j.guest : j.host;
        var mySum = s.side === "host" ? j.hostSum : j.guestSum;
        var thSum = s.side === "host" ? j.guestSum : j.hostSum;
        var otherName = (s.side === "host" ? s.guestName : s.hostName) || "СОПЕРНИК";

        var verdict, vcls;
        var w = j.winner;
        if (!w) { verdict = "РЕШЕНИЕ"; vcls = "ar-draw"; }
        else if (w === "draw") { verdict = "НИЧЬЯ"; vcls = "ar-draw"; }
        else {
            var iWon = (w === s.side);
            verdict = iWon ? "ПОБЕДА" : "ПОРАЖЕНИЕ";
            vcls = iWon ? "ar-win" : "ar-lose";
        }

        var axes = JUDGE_KEYS.map(function (k, idx) {
            var mine = myAxis[k.api];
            var theirs = thAxis[k.api];
            var mv = mine == null ? null : Math.max(0, Math.min(100, mine));
            var tv = theirs == null ? null : Math.max(0, Math.min(100, theirs));
            // ширина колонки = 100 баллов; в CSS width проставим анимацией
            return '<div class="ar-axis">' +
                '<div class="ar-axis-top"><span>' + esc(k.ru) + '</span><b>' +
                    esc(mv == null ? "нет" : mv) + ' / ' + esc(tv == null ? "нет" : tv) + '</b></div>' +
                '<div class="ar-bar"><div class="ar-bar-fill mine" data-w="' + (mv == null ? 0 : mv) + '"></div></div>' +
                '<div class="ar-bar" style="margin-top:3px;"><div class="ar-bar-fill theirs" data-w="' + (tv == null ? 0 : tv) + '"></div></div>' +
                '<div class="ar-bar-label"><span class="mv">ТЫ ' + esc(mv == null ? "нет" : mv) + '</span>' +
                    '<span>' + esc(otherName) + ' ' + esc(tv == null ? "нет" : tv) + '</span></div>' +
                '<div class="ar-hint">' + esc(k.hint) + '</div>' +
            '</div>';
        }).join("");

        var notes = (j.notes || []).map(function (ln, i) {
            return '<div class="ar-judge-line"><span class="n">' + (i + 1) + '</span><span>' + esc(ln) + '</span></div>';
        }).join("");
        if (!notes) notes = '<div class="ar-hint">Судья не прислал текстовое объяснение. Баллы по осям выше, сумму решает исход.</div>';

        var votes = s.votes
            ? '<div class="ar-hint">Голоса зрителей (не решают исход, но дают опыт автору): ' +
              esc(dash(s.votes.host != null ? s.votes.host : 0)) + ' : ' + esc(dash(s.votes.guest != null ? s.votes.guest : 0)) + '</div>'
            : "";

        return '<div class="ar-card ar">' +
            '<div class="ar-verdict-head">' +
                '<div class="cap">ВЕРДИКТ СУДЬИ · ' + esc(s.topicText || "СПОР") + '</div>' +
                '<div class="res ' + vcls + '">' + esc(verdict) + '</div>' +
                '<div class="tot">ИТОГО: ТЫ <b>' + esc(dash(mySum)) + '</b> · ' + esc(otherName) + ' <b>' + esc(dash(thSum)) + '</b> · ИЗ 400</div>' +
            '</div>' +
            '<div class="ar-sec-title">БАЛЛЫ ПО ЧЕТЫРЁМ ОСЯМ</div>' +
            '<div class="ar-axes" id="ar-axes">' + axes + '</div>' +
            '<div class="ar-sec-title">ПОЧЕМУ ТАК</div>' +
            '<div class="ar-judge">' + notes + '</div>' +
            votes +
            '<div class="ar-foot">Судья это детерминированный движок: одинаковый текст всегда даёт одинаковые баллы. ' +
            'Он не «нейросеть» и не знает, кто ты. Оспорить исход можно только через жалобу модератору.</div>' +
            '<div class="ar-row" style="margin-top:10px;">' +
                '<button type="button" class="ar-btn ar-btn-main grow" data-act="spar-leave">К СПИСКУ СПОРОВ</button>' +
            '</div>' +
            (s.side === "host" || s.side === "guest"
                ? '<div class="ar-row" style="margin-top:6px;">' +
                  '<button type="button" class="ar-btn grow" data-act="spar-vote" data-side="host">ГОЛОС ЗА ПЕРВОГО</button>' +
                  '<button type="button" class="ar-btn grow" data-act="spar-vote" data-side="guest">ГОЛОС ЗА ВТОРОГО</button></div>'
                : "") +
        '</div>';
    }

    /* --- ВЫЗОВЫ --- */

    function myHtml() {
        var d = UI.data || {};
        var active = d.active || [];
        var spars = (UI.openSpars || []).filter(function (s) { return s.mine; });

        var activeHtml;
        if (!active.length) {
            activeHtml = '<div class="ar-empty"><b>АКТИВНЫХ БОЁВ НЕТ</b>' +
                'Начни блиц на вкладке «БЛИЦ», бой появится здесь, если свернёшь приложение.</div>';
        } else {
            activeHtml = active.slice(0, LIST_LIMIT).map(function (a) {
                var left = a.left != null ? a.left : (a.endsAt ? msLeft(a.endsAt, a) : null);
                var leftTxt = left == null ? "" : (left > 0 ? "осталось " + fmtLeftRo(left) : "время истекло");
                var kindTxt = a.kind === "blitz" ? "БЛИЦ" : "СПОР";
                return '<div class="ar-item">' +
                    '<div class="main">' +
                        '<div class="ttl">' + esc(a.topicText || a.opponent || (a.kind === "blitz" ? "БЛИЦ-ДУЭЛЬ" : "СПОР")) + '</div>' +
                        '<div class="sub">' +
                            '<span class="ar-tag">' + esc(kindTxt) + '</span>' +
                            (a.pillar ? '<span class="ar-tag">' + esc(PILLAR_OF[a.pillar] || "") + '</span>' : "") +
                            (a.myTurn ? '<span class="ar-tag wait">ТВОЙ ХОД</span>' : '<span class="ar-tag">ЖДЁМ СОПЕРНИКА</span>') +
                            (leftTxt ? ' · ' + esc(leftTxt) : "") +
                        '</div>' +
                    '</div>' +
                    '<button type="button" class="ar-btn" data-act="open-any" data-kind="' + esc(a.kind) + '" data-id="' + esc(a.id) + '">ОТКРЫТЬ</button>' +
                '</div>';
            }).join("");
        }

        var sparHtmlList = spars.length
            ? spars.slice(0, LIST_LIMIT).map(function (s) {
                return '<div class="ar-item">' +
                    '<div class="main">' +
                        '<div class="ttl">' + esc(s.topicText || "СВОЙ ВЫЗОВ") + '</div>' +
                        '<div class="sub"><span class="ar-tag">СПОР</span>' + esc(s.status) +
                            (s.pillar ? ' · ' + esc(PILLAR_OF[s.pillar] || "") : "") + '</div>' +
                    '</div>' +
                    '<button type="button" class="ar-btn" data-act="spar-open" data-id="' + esc(s.id) + '">ОТКРЫТЬ</button>' +
                '</div>';
            }).join("")
            : '<div class="ar-empty"><b>СВОИХ ВЫЗОВОВ НЕТ</b>Создай вызов на вкладке «СПОРЫ».</div>';

        return '<div class="ar-card ar">' +
            '<div class="ar-sec-title">МОИ МАТЧИ</div>' + activeHtml +
            '<div class="ar-sec-title">МОИ СПОРЫ</div>' + sparHtmlList +
            (UI.mineErr ? '<div class="ar-hint">' + esc(UI.mineErr) + '</div>' : "") +
        '</div>';
    }

    /* --- РЕЙТИНГ --- */

    function topHtml() {
        var rows = UI.leaderboard;
        var body;
        if (UI.leaderboardErr) {
            body = '<div class="ar-empty"><b>РЕЙТИНГ НЕ ЗАГРУЗИЛСЯ</b>' + esc(UI.leaderboardErr) +
                '<br>Лидерборд считает сервер — без него здесь не будет честных мест.</div>';
        } else if (rows == null) {
            body = '<div class="ar-skel"></div><div class="ar-skel" style="width:80%"></div><div class="ar-skel" style="width:60%"></div>';
        } else if (!rows.length) {
            // Пустой лидерборд в маленьком приложении — это норма, а не
            // поломка. Говорим прямо, как выйти наверх, и показываем
            // собственную позицию, чтобы экран не выглядел «не загрузился».
            var me = UI.data || {};
            var myPlace = me.seasonPlace != null ? ("место в сезоне: " + me.seasonPlace) : "место появится после первого боя";
            body = '<div class="ar-empty ar-empty-friendly"><b>ПОКА НИКТО НЕ СРАЖАЛСЯ</b>' +
                'Здесь появляются те, кто уже сыграл хотя бы один бой. ' +
                'Пока ты один — выше только ты сам: сыграй блиц с другом, и место в сезоне появится.' +
                (me.rating != null
                    ? '<div class="ar-me-strip">ТЫ · ' + esc(me.rating) + ' · ' + esc(myPlace) +
                      ' · ' + esc((me.rank && (me.rank.name || me.rank)) || "НОВОБРАНЕЦ") + '</div>'
                    : "") +
                '</div>';
        } else {
            body = '<div class="ar-lb-row ar-lb-head"><span>МЕСТО</span><span>ОПЕРАТОР</span><span style="text-align:right;">РЕЙТИНГ</span><span style="text-align:right;">ПОБЕД</span></div>' +
                rows.slice(0, 50).map(function (r) {
                    return '<div class="ar-lb-row' + (r.isMe ? " me" : "") + '">' +
                        '<span class="pl">' + esc(r.place) + '</span>' +
                        '<span class="nm">' + esc(r.name) + (r.isMe ? " · ТЫ" : "") + '</span>' +
                        '<span class="rt">' + esc(dash(r.rating)) + '</span>' +
                        '<span class="wn">' + esc(dash(r.wins)) + '</span>' +
                    '</div>';
                }).join("");
        }
        var top = (UI.data && UI.data.top) || [];
        var topHtmlBlock = "";
        if (top.length && rows == null) {
            topHtmlBlock = '<div class="ar-sec-title">ТОП СЕЗОНА</div>' + top.map(function (t) {
                return '<div class="ar-lb-row"><span class="pl">' + esc(dash(t.place)) + '</span>' +
                    '<span class="nm">' + esc(t.name) + '</span>' +
                    '<span class="rt">' + esc(dash(t.rating)) + '</span>' +
                    '<span class="wn">' + esc(dash(t.wins)) + '</span></div>';
            }).join("");
        }
        return '<div class="ar-card ar">' +
            '<div class="ar-sec-title">СЕЗОН 01 · ЛИДЕРБОРД</div>' +
            body + topHtmlBlock +
            '<button type="button" class="ar-btn ar-btn-ghost" data-act="lb-refresh" style="margin-top:10px;">ОБНОВИТЬ</button>' +
            '<div class="ar-foot">Рейтинг Эло: новичок (первые 10 боёв) идёт на K=32, так он быстрее находит свой уровень. ' +
            'Между сезонами рейтинг не сбрасывается: место зависит от того, как играешь, а не от того, когда зашёл.</div>' +
        '</div>';
    }

    function topicsPeekHtml() {
        var topics = (UI.data && UI.data.topics) || [];
        if (!topics.length) return "";
        var pick = topics.slice(0, 3);
        return '<div class="ar-card ar">' +
            '<div class="ar-sec-title">ТЕМЫ ДЛЯ СПОРА</div>' +
            pick.map(function (t) {
                return '<div class="ar-item"><div class="main"><div class="ttl">' + esc(t.text) + '</div>' +
                    '<div class="sub">' + esc(PILLAR_OF[t.pillar] || "") + '</div></div></div>';
            }).join("") +
            '<button type="button" class="ar-btn ar-btn-ghost" data-act="tab" data-tab="spar" style="margin-top:8px;">КО ВСЕМ СПОРАМ</button>' +
        '</div>';
    }

    /* --- экран недоступности --- */

    function offlineHtml(issue) {
        return '<div class="ar-card ar"><div class="ar-offline">' +
            '<div class="t">' + esc(issue.title) + '</div>' +
            '<div class="d">' + esc(issue.text) + '</div>' +
            '<button type="button" class="ar-btn" data-act="retry" style="margin-top:10px;">ПОВТОРИТЬ</button>' +
        '</div></div>';
    }

    function loadErrorHtml() {
        var e = UI.dataErr || {};
        var title = e.code === "auth" ? "СЕРВЕР НЕ УЗНАЛ ТЕБЯ" : "АРЕНА НЕ ЗАГРУЗИЛАСЬ";
        return '<div class="ar-card ar"><div class="ar-offline">' +
            '<div class="t">' + esc(title) + '</div>' +
            '<div class="d">' + esc(e.text || "Проверь связь и попробуй снова.") + '</div>' +
            '<button type="button" class="ar-btn" data-act="retry" style="margin-top:10px;">ПОВТОРИТЬ</button>' +
        '</div></div>';
    }

    function loadingHtml() {
        return '<div class="ar-card ar">' +
            '<div class="ar-sec-title">АРЕНА · ЗАГРУЗКА</div>' +
            '<div class="ar-skel"></div><div class="ar-skel" style="width:72%"></div>' +
            '<div class="ar-skel" style="width:88%"></div>' +
            '<div class="ar-hint">Запрашиваем рейтинг и очередь у сервера.</div>' +
        '</div>';
    }

    /* Экран ожидания не должен висеть вечно: если ответа нет дольше
       STALL_MS, показываем понятную надпись с кнопкой повтора. */
    var STALL_MS = 11000;

    function stalledHtml() {
        return '<div class="ar-card ar"><div class="ar-offline">' +
            '<div class="t">СЕРВЕР ДОЛГО НЕ ОТВЕЧАЕТ</div>' +
            '<div class="d">Запрос не завершился за 11 секунд. Обычно это медленная связь или сервер ' +
            '«просыпается» после паузы. Нажми «ПОВТОРИТЬ», данные подтянутся.</div>' +
            '<button type="button" class="ar-btn" data-act="retry" style="margin-top:10px;">ПОВТОРИТЬ</button>' +
        '</div></div>';
    }

    function buildHtml() {
        // 1) арена недоступна в принципе (нет сервера / не Telegram) — это
        //    ВАЖНЕЕ любой сохранённой ошибки или остатков данных
        var issue = accessIssue();
        if (issue) return '<div class="ar">' + offlineHtml(issue) + '</div>';

        // 2) висим на первой загрузке
        if (!UI.data && !UI.dataErr) {
            if (UI.loadFailed && (now() - (UI.loadFailedAt || 0)) > 0) return '<div class="ar">' + loadErrorHtml() + '</div>';
            if (!UI.loading && (now() - (UI.initAt || 0)) > STALL_MS) return '<div class="ar">' + stalledHtml() + '</div>';
            return '<div class="ar">' + headSkeleton() + loadingHtml() + '</div>';
        }

        // 3) ошибка, лечить которую бессмысленно (например, 401 до Telegram)
        if (!UI.data && UI.dataErr && UI.dataErr.code === "auth") {
            return '<div class="ar">' + loadErrorHtml() + '</div>';
        }

        var body;
        if (UI.tab === "spar") body = sparHtml();
        else if (UI.tab === "my") body = myHtml();
        else if (UI.tab === "top") body = topHtml();
        else body = blitzHtml();

        // 4) данные не пришли, но есть что показать: шапка с прочерками
        //    плюс честная полоса ошибки — так не теряется остальной экран.
        var errBanner = "";
        if (!UI.data && UI.dataErr) {
            errBanner = '<div class="ar-card ar" style="border-color:var(--danger);">' +
                '<div class="ar-hint" style="color:var(--danger);margin:0;">' + esc(UI.dataErr.text) + '</div>' +
                '<button type="button" class="ar-btn" data-act="retry" style="margin-top:8px;">ПОВТОРИТЬ</button>' +
            '</div>';
        }

        return '<div class="ar">' + headHtml() + tabsHtml() + errBanner + body + '</div>';
    }

    function headSkeleton() {
        return '<div class="ar-card ar"><div class="ar-head">' +
            '<div style="flex:none;width:96px;"><div class="ar-skel" style="height:40px;"></div></div>' +
            '<div class="ar-metrics"><div class="ar-skel"></div><div class="ar-skel"></div></div></div></div>';
    }

    /* =================================================================
       11. РЕНДЕР
       ================================================================= */

    var renderQueued = 0;

    function scheduleRender(delay) {
        if (UI.disposed) return;
        if (renderQueued) return;
        var d = typeof delay === "number" ? delay : 0;
        if (d <= 0) { renderQueued = 1; render(); return; }
        renderQueued = setTimeout(function () { renderQueued = 0; render(); }, d);
    }

    function render() {
        if (renderQueued && typeof renderQueued === "object") { try { clearTimeout(renderQueued); } catch (e) {} }
        renderQueued = 0;
        if (UI.disposed) return;
        var panel = panelEl();
        if (!panel) return;
        var html;
        try {
            clearTicks();
            html = buildHtml();
            if (UI.search.active) { registerSearchMs(); registerSearchSecs(); }
        } catch (e) {
            try { if (window.console && window.console.warn) window.console.warn("[arena] ошибка сборки разметки", e); } catch (e2) {}
            html = '<div class="ar"><div class="ar-card ar"><div class="ar-offline">' +
                '<div class="t">СБОЙ ОТОБРАЖЕНИЯ АРЕНЫ</div>' +
                '<div class="d">Состояние пришло в неожиданном виде. Обнови экран, прогресс на сервере цел.</div>' +
                '<button type="button" class="ar-btn" data-act="retry" style="margin-top:10px;">ПЕРЕРИСОВАТЬ</button>' +
                '</div></div></div>';
        }
        if (html === DOM.lastHtml) {
            try { applyBarAnimation(); } catch (e) {}
            try { runTicks(); } catch (e) {}
            return;
        }
        DOM.lastHtml = html;
        try {
            if (panel.setAttribute) panel.setAttribute("data-arena-ready", "1");
            panel.innerHTML = html;
        } catch (e) {
            try { panel.innerHTML = ""; } catch (e2) {}
        }
        bindListeners();
        try { applyBarAnimation(); } catch (e) {}
        try { runTicks(); } catch (e) {}
        try { restoreFeedScroll(); } catch (e) {}
        syncPoll();
        startTickLoop();
        UI.lastRender = now();
    }

    /* Полосы в разборе: ставим width после кадра, чтобы сработал CSS-переход. */
    function applyBarAnimation() {
        var wrap = byId("ar-axes");
        if (!wrap || typeof wrap.querySelectorAll !== "function") return;
        var fills = wrap.querySelectorAll(".ar-bar-fill");
        if (!fills || !fills.length) return;
        for (var i = 0; i < fills.length; i++) {
            (function (el, idx) {
                if (el.getAttribute && el.getAttribute("data-animated") === "1") return;
                var w = num(el.getAttribute && el.getAttribute("data-w"), 0);
                if (w < 0) w = 0;
                if (w > 100) w = 100;
                var apply = function () {
                    try {
                        el.style.width = w + "%";
                        if (el.setAttribute) el.setAttribute("data-animated", "1");
                    } catch (e) {}
                };
                if (typeof window.requestAnimationFrame === "function") {
                    window.requestAnimationFrame(function () { setTimeout(apply, 40 + idx * 60); });
                } else {
                    setTimeout(apply, 40 + idx * 60);
                }
            })(fills[i], i);
        }
    }

    function restoreFeedScroll() {
        var feed = byId("ar-feed");
        if (!feed) return;
        if (UI.feedPinned === false) return;
        try { feed.scrollTop = feed.scrollHeight || 0; } catch (e) {}
    }

    /* =================================================================
       12. ОБРАБОТЧИКИ
       ================================================================= */

    /* Клик мог прийти по дочернему узлу кнопки — поднимаемся к [data-act]. */
    function closestAct(el) {
        var cur = el;
        var guard = 0;
        while (cur && guard < 8) {
            if (cur.getAttribute) {
                var a = cur.getAttribute("data-act");
                if (a) return cur;
            }
            cur = cur.parentNode;
            guard++;
        }
        return null;
    }

    function onPanelClick(ev) {
        try {
            var t = closestAct(ev && ev.target);
            if (!t) return;
            var act = t.getAttribute("data-act");
            var ds = t.dataset || {};
            var id = ds.id != null ? ds.id : t.getAttribute("data-id");
            var tab = ds.tab != null ? ds.tab : t.getAttribute("data-tab");
            var pillar = ds.pillar != null ? ds.pillar : t.getAttribute("data-pillar");
            var kind = ds.kind != null ? ds.kind : t.getAttribute("data-kind");
            var side = ds.side != null ? ds.side : t.getAttribute("data-side");
            var c = ds.c != null ? ds.c : t.getAttribute("data-c");

            if (act === "tab") { setTab(tab); render(); return; }
            if (act === "pillar") { setPillar(pillar); render(); return; }
            if (act === "search") { startSearch(); return; }
            if (act === "search-cancel") { cancelSearch(); return; }
            if (act === "answer") {
                var ci = parseInt(c, 10);
                // Запоминаем выбранную кнопку, чтобы подсветить её до ответа сервера.
                if (UI.myMatch) {
                    var qi = UI.myMatch.qIndex != null ? UI.myMatch.qIndex : UI.myMatch.roundIndex;
                    UI.lastChoice = { id: UI.myMatch.id, q: qi, c: isFinite(ci) ? ci : 0 };
                    var clicked = t;
                    try { if (clicked.classList && clicked.classList.add) clicked.classList.add("picked"); } catch (e) {}
                }
                answer(ci);
                return;
            }
            if (act === "match-leave") { leaveMatch(); return; }
            if (act === "match-open") { openMatch(id); return; }
            if (act === "open-any") {
                var k = safeKind(kind);
                if (k === "blitz") openMatch(id);
                else openSpar(id);
                return;
            }
            if (act === "spar-draft") { openSparDraft(); render(); return; }
            if (act === "spar-cancel") { closeSparDraft(); return; }
            if (act === "spar-create") { createSpar(); return; }
            if (act === "spar-accept") { acceptSpar(id); return; }
            if (act === "spar-open") { openSpar(id); return; }
            if (act === "spar-leave") { leaveSpar(); return; }
            if (act === "spar-send") { sendMessage(); return; }
            if (act === "spar-submit") { submitSpar(); return; }
            if (act === "spar-vote") { voteSpar(side); return; }
            if (act === "report") { reportTarget(kind, id); return; }
            if (act === "lb-refresh") { click(520); loadLeaderboard(); return; }
            if (act === "retry") {
                click(520);
                UI.dataErr = null; UI.loading = true; UI.search.msg = null;
                render();
                loadOverview(false);
                if (UI.tab === "top") loadLeaderboard();
                if (UI.tab === "my") loadMine();
                return;
            }
        } catch (e) {
            try { if (window.console && window.console.warn) window.console.warn("[arena] ошибка обработчика", e); } catch (e2) {}
        }
    }

    function updateCounter(inputId, cntId, max) {
        var inp = byId(inputId);
        var cnt = byId(cntId);
        if (!inp || !cnt) return;
        var v = String(inp.value || "");
        if (v.length > max) { v = v.slice(0, max); try { inp.value = v; } catch (e) {} }
        cnt.textContent = v.length + " / " + max;
        try {
            if (cnt.classList && cnt.classList.toggle) cnt.classList.toggle("warn", v.length >= max);
        } catch (e) {}
        if (UI.pendingSpar && inputId === "ar-spar-thesis") UI.pendingSpar.thesis = v;
    }

    function onPanelInput(ev) {
        try {
            var t = ev && ev.target;
            if (!t || !t.id) return;
            if (t.id === "ar-spar-thesis") updateCounter("ar-spar-thesis", "ar-spar-cnt", SPAR_MAX_TOTAL);
            else if (t.id === "ar-spar-msg") updateCounter("ar-spar-msg", "ar-spar-msg-cnt", SPAR_MAX_MSG);
            else if (t.id === "ar-spar-own-topic") {
                if (UI.pendingSpar) UI.pendingSpar.ownTopic = String(t.value || "").slice(0, SPAR_MAX_TITLE);
            }
        } catch (e) {}
    }

    function onChange(ev) {
        try {
            var t = ev && ev.target;
            if (!t || !t.id) return;
            if (t.id === "ar-spar-topic") {
                UI.pendingSpar = UI.pendingSpar || {};
                UI.pendingSpar.topicId = safeId(t.value);
                var topics = (UI.data && UI.data.topics) || [];
                for (var i = 0; i < topics.length; i++) {
                    if (topics[i].id === UI.pendingSpar.topicId) {
                        UI.pendingSpar.topicText = topics[i].text;
                        UI.pendingSpar.pillar = topics[i].pillar;
                    }
                }
                var own = byId("ar-spar-own-topic");
                if (own && own.value) { try { own.value = ""; } catch (e) {} }
            }
        } catch (e) {}
    }

    function onFeedScroll(ev) {
        try {
            var t = ev && ev.target;
            if (!t || t.id !== "ar-feed") return;
            var atBottom = (t.scrollTop + t.clientHeight) >= (t.scrollHeight - 24);
            UI.feedPinned = atBottom;
        } catch (e) {}
    }

    function bindListeners() {
        if (DOM.listeners) return;
        var panel = panelEl();
        if (!panel || typeof panel.addEventListener !== "function") return;
        panel.addEventListener("click", onPanelClick, false);
        panel.addEventListener("input", onPanelInput, false);
        panel.addEventListener("change", onChange, false);
        panel.addEventListener("scroll", onFeedScroll, true);
        DOM.listeners = true;
    }

    /* =================================================================
       13. ПАМЯТЬ ИНТЕРФЕЙСА (state.arena — только вкладка и черновик)
       =================================================================
       ВАЖНО: здесь НЕТ и не должно быть рейтинга, счёта, исхода, XP.
       Прогресс арены живёт только на сервере (§1 спецификации): клиент
       может сохранить любую цифру в localStorage, но сервер её не прочтёт,
       а показанная пользователю цифра придёт из ответа API. Храним ровно
       то, что нужно, чтобы экран открылся там же, где его оставили. */

    function normalizeArena(raw) {
        var a = obj(raw);
        if (!a) return { tab: "blitz", pillar: "mind", pendingSpar: null };
        var tab = "blitz";
        for (var i = 0; i < TABS.length; i++) if (TABS[i].id === a.tab) tab = a.tab;
        var ps = obj(a.pendingSpar);
        var pending = null;
        if (ps) {
            var topicText = str(ps.topicText, SPAR_MAX_TITLE);
            var thesis = str(ps.thesis, SPAR_MAX_TOTAL);
            var own = str(ps.ownTopic, SPAR_MAX_TITLE);
            // пустой черновик не храним вовсе — иначе он «воскресает» навсегда
            if (topicText || thesis || own) {
                pending = {
                    topicId: safeId(ps.topicId),
                    topicText: topicText,
                    thesis: thesis,
                    pillar: safePillar(ps.pillar),
                    ownTopic: own
                };
            }
        }
        return {
            tab: tab,
            pillar: safePillar(a.pillar) || safePillar(a.lastPillar) || "mind",
            pendingSpar: pending
        };
    }

    function saveUi() {
        var s = st();
        if (!s) return;
        try {
            s.arena = normalizeArena({
                tab: UI.tab,
                pillar: UI.pillar,
                pendingSpar: UI.pendingSpar
            });
        } catch (e) { /* память интерфейса не критична */ }
    }

    function loadUi() {
        var s = st();
        if (!s) return;
        var a = null;
        try { a = obj(s.arena); } catch (e) { a = null; }
        if (!a) return;
        var clean = normalizeArena(a);
        UI.tab = clean.tab;
        UI.pillar = clean.pillar;
        UI.pendingSpar = clean.pendingSpar;
        // Открытый матч НЕ восстанавливаем из локального хранилища:
        // это состояние сервера, и «продолжить бой» должно подтвердиться им.
    }

    /* =================================================================
       14. ВСТРАИВАНИЕ И ХУКИ
       ================================================================= */

    function ensurePanel() {
        try {
            if (typeof document === "undefined") return false;
            var panel = byId("arena-panel");
            if (panel) {
                DOM.panel = panel;
                bindListeners();
                return true;
            }
            // Страховка: index.html старой сборки, где контейнера ещё нет.
            var section = byId("view-arena");
            if (!section || typeof document.createElement !== "function") return false;
            panel = document.createElement("div");
            panel.id = "arena-panel";
            if (typeof section.insertBefore === "function") section.insertBefore(panel, section.firstChild || null);
            else section.appendChild(panel);
            DOM.panel = panel;
            bindListeners();
            return true;
        } catch (e) { return false; }
    }

    function isArenaVisible() {
        try {
            var section = byId("view-arena");
            if (!section) return null;
            if (!section.classList || typeof section.classList.contains !== "function") return null;
            return section.classList.contains("active");
        } catch (e) { return null; }
    }

    /* Какие экраны нужно перерисовать при открытии вкладки. */
    function onEnter() {
        try {
            ensurePanel();
            injectCss();
            var needOverview = !UI.data || (now() - (UI.dataAt || 0) > 15000);
            if (needOverview) loadOverview(false);
            if (UI.tab === "top" && !UI.leaderboard) loadLeaderboard();
            if (UI.tab === "spar" || UI.tab === "my") loadMine();
            if (UI.mySparId && !UI.mySpar) loadSpar(UI.mySparId);
            render();
            syncPoll();
        } catch (e) { /* вкладка не должна ломаться */ }
    }

    /* renderArena() в index.html вызывает window.ArenaModule.render() в начале.
       Отдельный хук на switchView всё равно нужен: renderAll() зовёт renderArena()
       всегда, а нам важно понять, что вкладку только что открыли. */
    function hookSwitchView() {
        try {
            if (typeof window.switchView !== "function") return false;
            if (window.switchView.__arenaHooked) return true;
            var orig = window.switchView;
            var wrapped = function (name) {
                var r;
                try { r = orig.apply(this, arguments); } catch (e) { throw e; }
                try { if (name === "arena") onEnter(); } catch (e) {}
                return r;
            };
            wrapped.__arenaHooked = true;
            wrapped.__orig = orig;
            try {
                window.switchView = wrapped;
                return true;
            } catch (e) { return false; }
        } catch (e) { return false; }
    }

    /* Вкладку могут открыть и через dock-кнопку с inline-onclick="switchView(...)".
       Если переопределить глобальную функцию не удалось, ловим клик по кнопке. */
    function hookDockClick() {
        try {
            if (typeof document === "undefined" || !document.addEventListener) return;
            document.addEventListener("click", function (ev) {
                try {
                    var t = closestDataView(ev && ev.target);
                    if (t && t.getAttribute("data-view") === "arena") {
                        setTimeout(onEnter, 0);
                    }
                } catch (e) {}
            }, true);
        } catch (e) {}
    }

    function closestDataView(el) {
        var cur = el, guard = 0;
        while (cur && guard < 8) {
            if (cur.getAttribute && cur.getAttribute("data-view")) return cur;
            cur = cur.parentNode;
            guard++;
        }
        return null;
    }

    /* Возврат в приложение: переопросить /arena и вернуть в текущий матч. */
    function onVisible() {
        try {
            if (typeof document === "undefined") return;
            if (document.visibilityState && document.visibilityState !== "visible") return;
            // Пока вкладка была свёрнута, браузер придержал setTimeout/interval —
            // перевзводим оба таймера сразу, чтобы «ждём раунд» не зависло.
            if (UI.search.active) armSearchTimer(0);
            if (matchVisible()) armMatchTimer(0);
            if (UI.tab !== "blitz" && UI.tab !== "my" && UI.tab !== "spar") {
                syncPoll();
                return;
            }
            loadOverview(true).then(function () {
                var active = (UI.data && UI.data.active) || [];
                if (!UI.myMatchId) {
                    // Бой мог начаться, пока приложение было свёрнуто
                    // (например, соперник принял вызов в споре).
                    for (var i = 0; i < active.length; i++) {
                        if (active[i].kind !== "blitz") continue;
                        // active_matches содержит и МОЮ заявку в очереди
                        // (status "pending", соперник null). Это не бой: открыть
                        // её как матч — значит снова показать «я против себя».
                        // Не взяли её в работу — просто продолжаем ждать.
                        var stA = String(active[i].status == null ? "" : active[i].status).toLowerCase();
                        if (stA === "pending" || stA === "waiting" || stA === "cancelled") break;
                        UI.myMatchId = active[i].id;
                        if (UI.tab === "my" || UI.tab === "blitz") loadMatch(active[i].id);
                        break;
                    }
                } else {
                    loadMatch(UI.myMatchId);
                }
                if (UI.mySparId) loadSpar(UI.mySparId);
                if (UI.tab === "spar" || UI.tab === "my") loadMine();
                render();
                syncPoll();
            });
        } catch (e) {}
    }

    function hookVisibility() {
        try {
            if (typeof document === "undefined" || !document.addEventListener) return;
            document.addEventListener("visibilitychange", onVisible, false);
        } catch (e) {}
    }

    /* =================================================================
       15. ПУБЛИЧНЫЙ API И ИНИЦИАЛИЗАЦИЯ
       ================================================================= */

    function publicRender() {
        try {
            var visible = isArenaVisible() !== false;
            // Вкладка не на экране (или состояние «неизвестно» в проверке) —
            // не держим в памяти таймеры боя и поиска: уход с боя обязан
            // снимать setTimeout. На экране — один таймер опроса на всё.
            if (!visible) { stopMatchTimer(); stopSearchTimer(); }
            else syncPoll();
            if (!ensurePanel()) return;
            injectCss();
            if (!UI.data && !UI.loading && !UI.dataErr) loadOverview(false);
            render();
        } catch (e) {}
    }

    function init() {
        UI.initAt = now();
        try { injectCss(); } catch (e) {}
        try { loadUi(); } catch (e) {}
        // Значение рейтинга нужно, чтобы отличить смену ранга от первого показа.
        try {
            var saved = null;
            var a = st() && st().arena;
            if (obj(a) && a.lastRank) saved = a.lastRank;
            UI.knownRank = saved;
        } catch (e) {}
        try { ensurePanel(); } catch (e) {}
        try { hookSwitchView(); } catch (e) {}
        try { hookDockClick(); } catch (e) {}
        try { hookVisibility(); } catch (e) {}
        try { startTickLoop(); } catch (e) {}

        // Показываем каркас сразу, данные — после ответа сервера.
        try { publicRender(); } catch (e) {}

        // Функции основного скрипта могли ещё не определиться — но loader
        // подключает модули в конце скрипта, поэтому обычно уже готовы.
        if (typeof window.switchView !== "function") {
            try {
                if (typeof window.addEventListener === "function") {
                    window.addEventListener("load", function () {
                        try { hookSwitchView(); onEnter(); } catch (e) {}
                    });
                }
            } catch (e) {}
        }
        try {
            if (typeof window.addEventListener === "function") {
                window.addEventListener("load", function () {
                    try { if (UI.loading) loadOverview(false); render(); } catch (e) {}
                });
            }
        } catch (e) {}

        if (UI.tab === "top") { try { loadLeaderboard(); } catch (e) {} }

        // Первичная загрузка: даже если вкладку не откроют, шапка будет готова.
        if (!UI.data && !UI.dataErr) { try { loadOverview(false); } catch (e) {} }
    }

    window.ArenaModule = {
        render: publicRender,
        onEnter: onEnter,
        tab: function (t) { setTab(t); render(); },
        pillar: function () { return UI.pillar; },
        fetchOverview: loadOverview,
        fetchLeaderboard: loadLeaderboard,
        api: api,
        accessIssue: accessIssue,
        rankOf: rankOf,
        nextRank: nextRank,
        normOverview: normOverview,
        normMatch: normMatch,
        normSpar: normSpar,
        normLeaderboard: normLeaderboard,
        normJudgement: normJudgement,
        // Валидатор state.arena для index.html loadState(): модуль грузится
        // ПОСЛЕ loadState(), поэтому первый запуск сам поле не восстановит.
        // Вызывать из index.html: window.ArenaModule.normalizeState(state.arena)
        normalizeState: normalizeArena,
        mySideOf: mySideOf,
        msLeft: msLeft,
        leftOf: leftOf,
        fmtClock: fmtClock,
        errText: errText,
        // Только для проверок: даёт доступ к внутреннему состоянию интерфейса.
        _ui: UI,
        _buildHtml: function () { return buildHtml(); },
        _tick: function () { tick(); },
        // Таймеры экрана: ровно один на матч и ровно один на поиск, оба
        // снимаются при уходе с экрана — проверяется в check_arena_wave1.js.
        _timerCount: function () { return (UI.matchTimer ? 1 : 0) + (UI.search.timer ? 1 : 0); },
        _matchTimerId: function () { return UI.matchTimer; },
        _searchTimerId: function () { return UI.search.timer; },
        _syncTimer: syncMatchTimer,
        _stopTimers: function () { stopMatchTimer(); stopSearchTimer(); },
        _armTimer: armMatchTimer,
        _matchDelay: matchDelay,
        _searchHtml: function () { return searchHtml(); },
        _fightHtml: function (m) { return fightHtml(m); },
        _svgRoundTimer: svgRoundTimer,
        _openMatch: openMatch,
        _leaveMatch: leaveMatch,
        _startSearch: startSearch,
        _enterQueueWait: enterQueueWait,
        _loadMatch: loadMatch,
        _onOpponentFound: onOpponentFound,
        _findFoundMatch: findFoundMatch,
        _isFightRow: isFightRow,
        _cancelSearch: cancelSearch,
        // Один запрос матча без побочных эффектов на экране (для проверок).
        _fetchMatch: function (id) {
            return api("/arena/match/" + encodeURIComponent(id)).then(function (res) {
                return getJson(res);
            }, function () { return null; });
        }
    };

    try { init(); } catch (e) {
        try { if (window.console && window.console.warn) window.console.warn("[arena] инициализация не завершена", e); } catch (e2) {}
    }

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["arena"] = true;
})();
