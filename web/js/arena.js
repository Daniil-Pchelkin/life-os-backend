/* =====================================================================
   МОДУЛЬ «ПРАКТИКА» — js/arena.js
   ---------------------------------------------------------------------
   Поток дебатов:
     ТЕМА -> КАТЕГОРИЯ -> ПОИСК -> ДЕБАТЫ -> ИТОГ -> (ПРОВЕРКА)
   Вкладки: «Дуэли», «Проверка», «Рейтинг».

   Правила, которые нельзя нарушать на клиенте:
   * тема соперника НЕ показывается до матча;
   * свой итог (я / соперник / ничья) отправляется только как выбор,
     исход считает сервер;
   * при расхождении дуэль уходит в «Проверку», где голосуют четверо
     посторонних; 2:2 — ничья;
   * рейтинг и статистика приходят только с сервера.

   Транспорт — window.apiFetch (подписанная initData). Своего fetch нет.
   ===================================================================== */
(function () {
    "use strict";

    /* =================================================================
       0. КОНСТАНТЫ И СОСТОЯНИЕ
       ================================================================= */

    var POLL_MS = 2500;
    var API_TIMEOUT_MS = 30000; /* первый ответ арены бывает медленным: дебаты собираются на сервере */
    var VOTES_REQUIRED = 4;

    var CATEGORIES = [
        { id: "inner_state", label: "ПСИХОЛОГИЯ", hint: "страхи, мотивы, состояние" },
        { id: "career",      label: "КАПИТАЛ",    hint: "деньги, дело, решения" },
        { id: "body",        label: "ТЕЛО",       hint: "энергия, режим, здоровье" },
        { id: "connections", label: "СОЦИУМ",     hint: "люди, границы, доверие" },
        { id: "mind",        label: "РАЗУМ",      hint: "мышление, обучение, смысл" }
    ];

    var CAT_OF = {};
    for (var ci = 0; ci < CATEGORIES.length; ci++) CAT_OF[CATEGORIES[ci].id] = CATEGORIES[ci];

    var SUGGESTIONS = {
        inner_state: [
            "Стоит ли терпеть дискомфорт или менять обстоятельства?",
            "Мотивация — это привычка или топливо?",
            "Что важнее: принять себя или продолжать расти?"
        ],
        career: [
            "Деньги должны работать или их должно быть достаточно?",
            "Лучше стабильная работа или своё дело?",
            "Рисковать капиталом можно только на излишке?"
        ],
        body: [
            "Тело — инструмент результата или самостоятельная ценность?",
            "Режим важнее мотивации?",
            "Боль — сигнал остановиться или точка роста?"
        ],
        connections: [
            "Честность важнее такта?",
            "Близкие люди обязаны принимать твой выбор?",
            "Границы — это отказ или договор?"
        ],
        mind: [
            "Лучше глубоко знать одно или широко пробовать многое?",
            "Критическое мышление можно натренировать?",
            "Опыт учит только тех, кто готов учиться?"
        ]
    };

    var FINISHED = { finished: 1, cancelled: 1 };

    var UI = {
        started: false,
        tab: "duels",
        topic: "",
        category: "inner_state",
        loading: true,
        busy: false,
        data: null,
        dataErr: null,
        debateId: null,
        debate: null,
        debateLoading: false,
        picking: false,
        draft: "",
        checkId: null,
        checkDebate: null,
        checkLoading: false,
        leaderboard: null,
        leaderboardErr: null,
        leaderboardAt: 0,
        toast: "",
        toastTimer: null,
        pollTimer: null,
        pollAt: 0,
        lastHtml: "",
        disposed: false,
        feedPinned: true
    };

    var DOM = { panel: null, bound: false };

    /* =================================================================
       1. МЕЛОЧИ
       ================================================================= */

    function now() { return Date.now ? Date.now() : new Date().getTime(); }

    function byId(id) {
        try {
            return (typeof document !== "undefined" && document.getElementById)
                ? document.getElementById(id) : null;
        } catch (e) { return null; }
    }

    function esc(value) {
        var s = (value == null) ? "" : String(value);
        return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function num(value, fallback) {
        var n = typeof value === "number" ? value : parseFloat(value);
        return isFinite(n) ? n : (fallback == null ? 0 : fallback);
    }

    function safeInt(value) {
        var n = parseInt(value, 10);
        return (isFinite(n) && n > 0) ? n : 0;
    }

    function str(value, max) {
        var s = (value == null) ? "" : String(value);
        if (max && s.length > max) s = s.slice(0, max);
        return s;
    }

    function arr(value) { return Array.isArray(value) ? value : []; }

    function obj(value) {
        return (value && typeof value === "object" && !Array.isArray(value)) ? value : null;
    }

    function catOf(id) {
        return CAT_OF[id] || { id: "inner_state", label: "ПСИХОЛОГИЯ", hint: "" };
    }

    /* Подпись категории/режима дебата: у «общего» поиска категории нет —
       показываем «свободный разговор», а не ярлык психологии по умолчанию. */
    function debateCategoryLabel(debate) {
        if (!debate) return catOf("").label;
        var label = str(debate.category_label, 60);
        if (label) return label;
        var category = str(debate.category, 60);
        return category ? catOf(category).label : "СВОБОДНЫЙ РАЗГОВОР";
    }

    function debateTopicText(debate) {
        var topic = debate ? str(debate.topic, 200).trim() : "";
        return topic || "Свободный разговор";
    }

    /* Чья тема досталась матчу. При двух темах побеждает рейтинг (при
       равенстве — раньше вставший в очередь), поэтому и подпись разная. */
    function topicSourceHtml(debate) {
        if (!debate) return "";
        var source = str(debate.topic_source, 12);
        if (source !== "host" && source !== "guest") return "";
        if (!str(debate.topic, 200).trim()) return "";
        var mine = source === debate.my_role;
        var hostMode = str(debate.search_mode, 20) || "topic";
        var guestMode = str(debate.guest_search_mode, 20) || "topic";
        var bothTopics = hostMode === "topic" && guestMode === "topic";
        var owner = mine ? "ТВОЯ" : "СОПЕРНИКА";
        if (!mine && debate.topic_owner_name) {
            owner += " · " + str(debate.topic_owner_name, 24).toUpperCase();
        }
        return '<div class="ar2-topic-source' + (mine ? " mine" : "") + '">' +
            '<span class="k">' + (bothTopics ? "ТЕМА ПО РЕЙТИНГУ" : "ТЕМА ИЗ ПОИСКА СО СВОЕЙ ТЕМОЙ") + '</span>' +
            '<span class="v">' + esc(owner) + '</span>' +
            '</div>';
    }

    function statusOf(debate) {
        return debate ? String(debate.status || "") : "";
    }

    function isFinished(debate) {
        return !!FINISHED[statusOf(debate)];
    }

    function pickLabel(pick, mine) {
        if (pick === "draw") return "НИЧЬЯ";
        if (pick === "me") return mine ? "Я" : "СОПЕРНИК";
        if (pick === "opponent") return mine ? "СОПЕРНИК" : "СОПЕРНИК";
        return "—";
    }

    /* Абсолютные подписи выбора: «я» участника против «я» соперника были бы
       одним словом на экране проверки, поэтому показываем имена. */
    function pickName(pick, who) {
        if (pick === "draw") return "НИЧЬЯ";
        if (pick === "me") return who || "УЧАСТНИК";
        if (pick === "opponent") return "СОПЕРНИК";
        return "—";
    }

    function fmtDate(iso) {
        if (!iso) return "";
        try {
            var d = new Date(iso);
            if (isNaN(d.getTime())) return "";
            var day = d.getDate() < 10 ? "0" + d.getDate() : String(d.getDate());
            var mon = d.getMonth() + 1;
            mon = mon < 10 ? "0" + mon : String(mon);
            var hh = d.getHours() < 10 ? "0" + d.getHours() : String(d.getHours());
            var mm = d.getMinutes() < 10 ? "0" + d.getMinutes() : String(d.getMinutes());
            return day + "." + mon + " " + hh + ":" + mm;
        } catch (e) { return ""; }
    }

    function elapsed(iso) {
        if (!iso) return "только что";
        try {
            var t = new Date(iso).getTime();
            if (!isFinite(t)) return "только что";
            var sec = Math.max(0, Math.floor((now() - t) / 1000));
            if (sec < 60) return "меньше минуты";
            if (sec < 3600) return Math.floor(sec / 60) + " мин";
            if (sec < 86400) return Math.floor(sec / 3600) + " ч";
            return Math.floor(sec / 86400) + " дн";
        } catch (e) { return "только что"; }
    }

    function deltaText(value) {
        var n = num(value, 0);
        return n > 0 ? "+" + n : String(n);
    }

    function outcomeText(debate) {
        var r = debate ? debate.my_result : null;
        if (r === "win") return "ПОБЕДА";
        if (r === "loss") return "ПОРАЖЕНИЕ";
        if (r === "draw") return "НИЧЬЯ";
        return "ИТОГ";
    }

    function outcomeClass(debate) {
        var r = debate ? debate.my_result : null;
        if (r === "win") return " win";
        if (r === "loss") return " loss";
        if (r === "draw") return " draw";
        return "";
    }

    function toast(message) {
        UI.toast = str(message, 180);
        if (UI.toastTimer) { try { clearTimeout(UI.toastTimer); } catch (e) {} }
        UI.toastTimer = setTimeout(function () {
            UI.toast = "";
            scheduleRender(0);
        }, 4200);
        scheduleRender(0);
    }

    function api(path, opts) {
        if (typeof window.apiFetch !== "function") {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "no apiFetch" });
        }
        var call;
        try {
            call = window.apiFetch(path, opts || {});
        } catch (e) {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "apiFetch error" });
        }
        return Promise.resolve(call).then(function (res) {
            var status = res && res.status != null ? num(res.status, 0) : 0;
            var data = res && res.data !== undefined ? res.data : res;
            var good = !!(res && res.ok) && (status === 0 || (status >= 200 && status < 300));
            if (data && data.ok === false) good = false;
            return { ok: good, status: status, data: data, reason: res && res.reason };
        }).catch(function () {
            return { ok: false, status: 0, data: null, reason: "network" };
        });
    }

    function bodyJson(value) {
        return { method: "POST", body: value };
    }

    /* Таймаут не даёт экрану «залипнуть» навсегда, если apiFetch молчит. */
    function withTimeout(promise, ms) {
        return new Promise(function (resolve) {
            var done = false;
            var timer = setTimeout(function () {
                if (done) return;
                done = true;
                resolve({ ok: false, status: 0, data: null, reason: "timeout" });
            }, ms || API_TIMEOUT_MS);
            Promise.resolve(promise).then(function (value) {
                if (done) return;
                done = true;
                try { clearTimeout(timer); } catch (e) {}
                resolve(value);
            }, function () {
                if (done) return;
                done = true;
                try { clearTimeout(timer); } catch (e) {}
                resolve({ ok: false, status: 0, data: null, reason: "network" });
            });
        });
    }

    function errorText(res) {
        var data = res && res.data;
        if (data && data.detail) return str(data.detail, 160);
        if (res && res.reason === "timeout") return "Сервер не ответил. Попробуй ещё раз.";
        if (res && res.reason === "no apiFetch") return "Нет связи с приложением. Обнови экран.";
        if (res && res.status === 401) return "Сессия истекла. Перезайди в приложение.";
        if (res && res.status === 402) return "Нужна активная подписка.";
        if (res && res.status === 429) return "Слишком часто. Подожди минуту.";
        return "Не получилось. Попробуй ещё раз.";
    }

    /* =================================================================
       2. API
       ================================================================= */

    function loadOverview(quiet) {
        if (!quiet) UI.loading = !UI.data;
        return withTimeout(api("/arena/debates", { method: "GET" })).then(function (res) {
            UI.loading = false;
            if (!res.ok) {
                UI.dataErr = errorText(res);
                if (!quiet) scheduleRender(0);
                return;
            }
            UI.dataErr = null;
            var data = obj(res.data) || {};
            UI.data = data;
            var active = arr(data.active);
            var ids = {};
            for (var i = 0; i < active.length; i++) {
                var row = obj(active[i]);
                if (row) ids[String(row.id)] = true;
            }
            if (UI.debateId && !ids[String(UI.debateId)] && !isFinished(UI.debate) && !UI.debateLoading) {
                UI.debateId = null;
                UI.debate = null;
            }
            if (!UI.debateId && active.length) {
                var first = obj(active[0]);
                if (first) UI.debateId = safeInt(first.id);
            }
            if (UI.debateId) loadDebate(UI.debateId, true);
            scheduleRender(0);
        });
    }

    function loadDebate(id, quiet) {
        id = safeInt(id);
        if (!id) return Promise.resolve();
        UI.debateLoading = !quiet;
        return withTimeout(api("/arena/debates/" + id, { method: "GET" })).then(function (res) {
            UI.debateLoading = false;
            if (!res.ok) {
                if (res.status === 404) {
                    UI.debateId = null;
                    UI.debate = null;
                    if (!quiet) toast("Дуэль больше недоступна.");
                } else if (!quiet) {
                    toast(errorText(res));
                }
                scheduleRender(0);
                return;
            }
            var data = obj(res.data) || {};
            var debate = obj(data.debate);
            if (debate) {
                UI.debate = debate;
                UI.debateId = safeInt(debate.id);
                UI.picking = statusOf(debate) === "active" ? UI.picking : false;
            }
            scheduleRender(0);
        });
    }

    function loadCheck(id) {
        id = safeInt(id);
        if (!id) return Promise.resolve();
        UI.checkLoading = true;
        scheduleRender(0);
        return withTimeout(api("/arena/debates/" + id, { method: "GET" })).then(function (res) {
            UI.checkLoading = false;
            if (!res.ok) {
                toast(errorText(res));
                UI.checkId = null;
                UI.checkDebate = null;
                scheduleRender(0);
                return;
            }
            var data = obj(res.data) || {};
            UI.checkDebate = obj(data.debate);
            scheduleRender(0);
        });
    }

    function loadLeaderboard(force) {
        if (!force && UI.leaderboard && now() - UI.leaderboardAt < 30000) return Promise.resolve();
        return withTimeout(api("/arena/leaderboard?season=1&limit=30", { method: "GET" })).then(function (res) {
            if (!res.ok) {
                UI.leaderboardErr = errorText(res);
                scheduleRender(0);
                return;
            }
            var data = obj(res.data) || {};
            UI.leaderboard = arr(data.rows);
            UI.leaderboardErr = null;
            UI.leaderboardAt = now();
            scheduleRender(0);
        });
    }

    /* =================================================================
       3. ДЕЙСТВИЯ
       ================================================================= */

    /* Действие пользователя важнее сохранения фокуса: иначе ответ сервера
       не отрисуется, пока курсор стоит в поле. */
    function blurEditing() {
        try {
            var el = document.activeElement;
            if (!el || !DOM.panel) return;
            var tag = String(el.tagName || "").toUpperCase();
            if ((tag === "INPUT" || tag === "TEXTAREA") && DOM.panel.contains && DOM.panel.contains(el)) {
                el.blur();
            }
        } catch (e) {}
    }

    function submitQueue(payload, matchedToast) {
        UI.busy = true;
        scheduleRender(0);
        withTimeout(api("/arena/debates/queue", bodyJson(payload))).then(function (res) {
            UI.busy = false;
            if (!res.ok) {
                toast(errorText(res));
                scheduleRender(0);
                return;
            }
            var data = obj(res.data) || {};
            var debate = obj(data.debate);
            if (debate) {
                UI.debateId = safeInt(debate.id);
                UI.debate = debate;
            }
            if (data.matched) {
                toast(matchedToast);
            }
            UI.picking = false;
            return loadOverview(true);
        });
    }

    function startSearch() {
        if (UI.busy) return;
        blurEditing();
        var topic = str(UI.topic, 140).trim();
        if (topic.length < 3) {
            toast("Опиши тему: хотя бы 3 символа.");
            return;
        }
        if (topic.length > 120) {
            toast("Тема длиннее 120 символов.");
            return;
        }
        submitQueue({
            mode: "topic",
            category: UI.category,
            topic: topic
        }, "Соперник найден. Тема раскрыта.");
    }

    /* Обычный поиск собеседника: без темы и категории — свободный разговор.
       Если соперник искал со своей темой, матч всё равно состоится: тему
       определит рейтинг (или раньше вставший в очередь при равенстве). */
    function startGeneralSearch() {
        if (UI.busy) return;
        blurEditing();
        submitQueue({ mode: "general" }, "Соперник найден.");
    }

    function cancelSearch() {
        if (UI.busy) return;
        var waiting = obj(UI.data && UI.data.waiting);
        var id = waiting ? safeInt(waiting.id) : safeInt(UI.debateId);
        if (!id) {
            UI.debateId = null;
            UI.debate = null;
            scheduleRender(0);
            return;
        }
        UI.busy = true;
        scheduleRender(0);
        withTimeout(api("/arena/debates/cancel", bodyJson({ debate_id: id }))).then(function (res) {
            UI.busy = false;
            if (!res.ok && res.status !== 404) {
                toast(errorText(res));
                scheduleRender(0);
                return;
            }
            UI.debateId = null;
            UI.debate = null;
            UI.picking = false;
            toast("Поиск остановлен.");
            loadOverview(true);
        });
    }

    function sendMessage() {
        if (UI.busy) return;
        blurEditing();
        var debate = UI.debate;
        if (!debate) return;
        var text = str(UI.draft, 600).trim();
        if (!text) return;
        UI.busy = true;
        scheduleRender(0);
        withTimeout(api("/arena/debates/" + safeInt(debate.id) + "/message",
            bodyJson({ body: text }))).then(function (res) {
            UI.busy = false;
            if (!res.ok) {
                toast(errorText(res));
                scheduleRender(0);
                return;
            }
            UI.draft = "";
            UI.feedPinned = true;
            loadDebate(debate.id, true);
        });
    }

    function submitPick(pick) {
        if (UI.busy) return;
        blurEditing();
        var debate = UI.debate;
        if (!debate) return;
        var labels = { me: "победил я", opponent: "победил соперник", draw: "ничья" };
        UI.busy = true;
        scheduleRender(0);
        withTimeout(api("/arena/debates/" + safeInt(debate.id) + "/pick",
            bodyJson({ pick: pick }))).then(function (res) {
            UI.busy = false;
            if (!res.ok) {
                toast(errorText(res));
                scheduleRender(0);
                return;
            }
            var data = obj(res.data) || {};
            var fresh = obj(data.debate);
            if (fresh) {
                UI.debate = fresh;
                UI.debateId = safeInt(fresh.id);
            }
            UI.picking = false;
            if (fresh && statusOf(fresh) === "verification") {
                toast("Оценки разошлись. Дуэль ушла в «Проверку».");
            } else if (fresh && statusOf(fresh) === "finished") {
                toast("Итог зафиксирован: " + String(labels[pick] || ""));
            } else {
                toast("Твой выбор сохранён. Ждём соперника.");
            }
            loadOverview(true);
        });
    }

    function castVote(side) {
        if (UI.busy) return;
        var debate = UI.checkDebate;
        if (!debate || !debate.can_vote) return;
        UI.busy = true;
        scheduleRender(0);
        withTimeout(api("/arena/debates/" + safeInt(debate.id) + "/vote",
            bodyJson({ side: side }))).then(function (res) {
            UI.busy = false;
            if (!res.ok) {
                toast(errorText(res));
                scheduleRender(0);
                return;
            }
            var data = obj(res.data) || {};
            var fresh = obj(data.debate);
            if (fresh) UI.checkDebate = fresh;
            toast("Голос учтён.");
            loadOverview(true);
            loadCheck(debate.id);
        });
    }

    function openCheck(id) {
        UI.checkId = safeInt(id);
        UI.checkDebate = null;
        UI.tab = "check";
        scheduleRender(0);
        loadCheck(UI.checkId);
    }

    /* =================================================================
       4. ГЕОМЕТРИЯ ЭКРАНА
       ================================================================= */

    function activeDebate() {
        if (UI.debate) return UI.debate;
        var list = arr(UI.data && UI.data.active);
        for (var i = 0; i < list.length; i++) {
            var row = obj(list[i]);
            if (row && safeInt(row.id) === safeInt(UI.debateId)) return row;
        }
        return list.length ? obj(list[0]) : null;
    }

    function phase() {
        var d = activeDebate();
        if (!d) return "setup";
        var s = statusOf(d);
        if (s === "waiting") return "search";
        if (s === "active") return "debate";
        if (s === "picking") return "picking";
        if (s === "verification") return d.my_role ? "waiting-vote" : "check";
        if (s === "finished" || s === "cancelled") return "result";
        return "setup";
    }

    function stats() {
        var data = UI.data || {};
        var s = obj(data.stats) || {};
        return {
            rating: num(s.rating, 1200),
            wins: num(s.wins, 0),
            losses: num(s.losses, 0),
            draws: num(s.draws, 0),
            rank: str(data.rank, 24) || "ОПЕРАТОР",
            winrate: num(data.winrate, 0)
        };
    }

    function verificationCount() {
        var list = arr(UI.data && UI.data.verification);
        if (list.length) return list.length;
        var mine = activeDebate();
        return (mine && statusOf(mine) === "verification" && !mine.my_role) ? 1 : 0;
    }

    /* =================================================================
       5. РАЗМЕТКА: ОБЩЕЕ
       ================================================================= */

    function stepperHtml() {
        var p = phase();
        var idx = 0;
        if (p === "search") idx = 2;
        else if (p === "debate" || p === "picking") idx = 3;
        else if (p === "result" || p === "waiting-vote") idx = 4;
        var steps = ["ТЕМА", "КАТЕГОРИЯ", "ПОИСК", "ДЕБАТЫ", "ИТОГ"];
        var out = '<div class="ar2-steps">';
        for (var i = 0; i < steps.length; i++) {
            var on = i <= idx ? " on" : "";
            var cur = i === idx ? " cur" : "";
            out += '<div class="ar2-step' + on + cur + '"><span class="n">' + (i + 1) +
                '</span><span class="l">' + steps[i] + '</span></div>';
            if (i < steps.length - 1) out += '<div class="ar2-step-line' + (i < idx ? " on" : "") + '"></div>';
        }
        out += "</div>";
        return out;
    }

    function headHtml() {
        /* Большая аналитика живёт в «Отчётах». Здесь — одна компактная строка:
           винрейт и число дуэлей, чтобы раздел не выглядел «слепым». */
        var analytics = "";
        if (UI.data) {
            var s = stats();
            var duels = s.wins + s.losses + s.draws;
            var wr = s.winrate > 0 ? Math.round(s.winrate) : (duels ? Math.round((s.wins / duels) * 100) : 0);
            var d10 = duels % 10, d100 = duels % 100;
            var duelWord = (d10 === 1 && d100 !== 11) ? "дуэль"
                : ((d10 >= 2 && d10 <= 4 && (d100 < 12 || d100 > 14)) ? "дуэли" : "дуэлей");
            analytics = '<div class="ar2-analytics" role="status" aria-label="Кратко об арене">' +
                '<span>Винрейт</span><b id="ar2-winrate">' + esc(String(wr)) + '%</b>' +
                '<span class="dot"></span>' +
                '<span><b id="ar2-duels">' + esc(String(duels)) + '</b> ' + duelWord + '</span>' +
                '<span class="dot"></span>' +
                '<span>Рейтинг <b>' + esc(String(s.rating)) + '</b></span>' +
                '</div>';
        }
        return '' +
            '<div class="ar2-head">' +
                '<div class="ar2-head-main">' +
                    '<div class="ar2-eyebrow">ПРАКТИКА <span>//</span> АРЕНА</div>' +
                    '<h2 class="ar2-title">ДЕБАТЫ</h2>' +
                    '<p class="ar2-sub">Тема, категория, живой разговор. Итог каждый выбирает сам — расхождение решают люди.</p>' +
                    analytics +
                '</div>' +
            '</div>';
    }

    function tabsHtml() {
        var check = verificationCount();
        var tabs = [
            { id: "duels", label: "ДУЭЛИ" },
            { id: "check", label: "ПРОВЕРКА" },
            { id: "rating", label: "РЕЙТИНГ" }
        ];
        var out = '<div class="ar2-tabs">';
        for (var i = 0; i < tabs.length; i++) {
            var t = tabs[i];
            var on = UI.tab === t.id ? " on" : "";
            var badge = (t.id === "check" && check) ? '<span class="ar2-badge">' + check + "</span>" : "";
            out += '<button type="button" class="ar2-tab' + on + '" data-act="tab" data-tab="' +
                esc(t.id) + '">' + esc(t.label) + badge + "</button>";
        }
        out += "</div>";
        return out;
    }

    function toastHtml() {
        if (!UI.toast) return "";
        return '<div class="ar2-toast" role="status">' + esc(UI.toast) + "</div>";
    }

    function emptyHtml(title, text, action) {
        return '<div class="ar2-empty"><div class="t">' + esc(title) + '</div><div class="d">' +
            esc(text) + "</div>" + (action || "") + "</div>";
    }

    /* =================================================================
       6. РАЗМЕТКА: НАСТРОЙКА
       ================================================================= */

    function setupHtml() {
        var cat = catOf(UI.category);
        var ideas = SUGGESTIONS[UI.category] || [];
        var chips = "";
        for (var c = 0; c < CATEGORIES.length; c++) {
            var item = CATEGORIES[c];
            chips += '<button type="button" class="ar2-cat' +
                (item.id === UI.category ? " on" : "") + '" data-act="cat" data-cat="' +
                esc(item.id) + '"><span class="g">' + (c + 1) + '</span><span class="n">' +
                esc(item.label) + '</span><span class="h">' + esc(item.hint) + "</span></button>";
        }
        var ideaHtml = "";
        for (var i = 0; i < ideas.length; i++) {
            ideaHtml += '<button type="button" class="ar2-idea" data-act="suggest" data-topic="' +
                esc(ideas[i]) + '">' + esc(ideas[i]) + "</button>";
        }
        return '' +
            '<div class="ar2-card ar2-setup">' +
                '<div class="ar2-label"><span class="idx">01</span> ТЕМА РАЗГОВОРА' +
                    '<span class="hint">соперник увидит её только после матча</span></div>' +
                '<div class="ar2-topic-wrap">' +
                    '<textarea class="ar2-topic" data-field="topic" maxlength="120" rows="2" ' +
                        'placeholder="О чём спорим? Например: рисковать капиталом можно только на излишке?">' +
                        esc(UI.topic) + '</textarea>' +
                    '<div class="ar2-count" id="ar2-topic-count">' + str(UI.topic, 200).length + '/120</div>' +
                '</div>' +
                '<div class="ar2-ideas">' + ideaHtml + '</div>' +
                '<div class="ar2-label"><span class="idx">02</span> КАТЕГОРИЯ' +
                    '<span class="hint">' + esc(cat.label) + '</span></div>' +
                '<div class="ar2-cats">' + chips + '</div>' +
                '<div class="ar2-setup-foot">' +
                    '<div class="ar2-note"><b>КАК ЭТО РАБОТАЕТ</b><span>Тема скрыта до матча. После соединения вы обсуждаете её, а затем каждый отдельно выбирает итог. Если оценки разошлись — дуэль уходит на голосование. Когда тему выбрали оба, при матче побеждает тема игрока с большим рейтингом; при равенстве — того, кто раньше встал в очередь.</span></div>' +
                '</div>' +
                '<div class="ar2-setup-actions">' +
                    '<button type="button" class="ar2-btn ar2-btn-main" data-act="search"' +
                        (UI.busy ? " disabled" : "") + '>' +
                        (UI.busy ? "ИЩЕМ..." : "НАЧАТЬ ПОИСК") + '</button>' +
                    '<button type="button" class="ar2-btn ar2-btn-quick" data-act="search-general"' +
                        (UI.busy ? " disabled" : "") + '>' +
                        (UI.busy ? "ИЩЕМ..." : "НАЙТИ СОБЕДНИКА") + '</button>' +
                '</div>' +
                '<div class="ar2-quick-hint">«Найти собеседника» — поиск без темы и категории, просто свободный разговор. Если у второго участника тема есть, а у тебя нет, матч сыграют на его теме.</div>' +
            '</div>';
    }

    /* =================================================================
       7. РАЗМЕТКА: ПОИСК
       ================================================================= */

    function searchHtml(debate) {
        var general = str(debate.search_mode, 20) === "general" && !str(debate.topic, 200).trim();
        var catLabel = general ? "" : catOf(debate.category || UI.category).label;
        var topic = str(debate.topic, 200).trim() || UI.topic;
        var since = elapsed(debate.created_at);
        var title = general ? "Ищем собеседника без темы" : "Ищем того, кто готов спорить";
        var sub = general
            ? "Тему не выбираем: начнёте разговор о чём угодно, когда соединим вас. Если собеседник искал со своей темой, матч пройдёт на ней — или на твоей, если твой рейтинг выше."
            : "Тема останется скрытой, пока не соединим вас. Это честнее: никто не подбирает аргументы заранее. Если тему выбрал и собеседник, победит тема игрока с большим рейтингом.";
        var topicCard = general
            ? '<div class="k">ТЕМА НЕ ВЫБРАНА <span>свободный разговор</span></div>' +
              '<div class="v">Найдём собеседника — начнёте разговор на любую тему.</div>' +
              '<div class="m"><span>БЕЗ КАТЕГОРИИ</span><span>В ОЧЕРЕДИ ' + esc(since) + '</span></div>'
            : '<div class="k">ТВОЯ ТЕМА <span>скрыта от соперника</span></div>' +
              '<div class="v">' + esc(topic) + '</div>' +
              '<div class="m"><span>' + esc(catLabel) + '</span><span>В ОЧЕРЕДИ ' + esc(since) + '</span></div>';
        return '' +
            '<div class="ar2-card ar2-search">' +
                '<div class="ar2-search-visual">' +
                    '<div class="ar2-radar"><i></i><i></i><i></i><span></span></div>' +
                '</div>' +
                '<div class="ar2-search-body">' +
                    '<div class="ar2-eyebrow">' + (general ? "ОБЩИЙ ПОИСК" : "ПОИСК СОПЕРНИКА") + '</div>' +
                    '<h3 class="ar2-search-title">' + title + '</h3>' +
                    '<p class="ar2-search-sub">' + sub + '</p>' +
                    '<div class="ar2-topic-card">' +
                        topicCard +
                    '</div>' +
                    '<div class="ar2-search-foot">' +
                        '<button type="button" class="ar2-btn ar2-btn-ghost" data-act="cancel-search"' +
                            (UI.busy ? " disabled" : "") + '>ОСТАНОВИТЬ ПОИСК</button>' +
                        '<div class="ar2-pulse-note"><span class="dot"></span>Опрашиваем очередь каждые 2,5 с</div>' +
                    '</div>' +
                '</div>' +
            '</div>';
    }

    /* =================================================================
       8. РАЗМЕТКА: ДЕБАТЫ
       ================================================================= */

    function messagesHtml(debate, readonly) {
        var list = arr(debate.messages);
        if (!list.length) {
            return '<div class="ar2-feed-empty">' +
                (readonly ? "Переписка пуста." : "Начни разговор: представь позицию и задай первый вопрос.") +
                "</div>";
        }
        var out = "";
        for (var i = 0; i < list.length; i++) {
            var m = obj(list[i]);
            if (!m) continue;
            var mine = !!m.is_me;
            out += '<div class="ar2-msg' + (mine ? " me" : "") + '">' +
                '<div class="bubble">' + esc(str(m.body, 1200)) + '</div>' +
                '<div class="meta">' + esc(mine ? "ТЫ" : "СОПЕРНИК") + ' · ' + esc(fmtDate(m.created_at)) + "</div>" +
                "</div>";
        }
        return out;
    }

    function debateCardHtml(debate) {
        var catLabel = debateCategoryLabel(debate);
        var status = statusOf(debate);
        var opponent = debate.opponent_name || "СОПЕРНИК";
        var myPick = debate.my_pick;
        /* status "picking" значит «соперник уже выбрал», а не «выбор закрыт»:
           второй участник должен сохранить возможность ответить. */
        var canPick = (debate.can_pick === true) ||
            (debate.can_pick == null && !myPick && (status === "active" || status === "picking"));
        var picking = (UI.picking || (status === "picking" && !myPick)) && canPick;
        var pickPanel = "";

        if (picking) {
            pickPanel = '<div class="ar2-pick-overlay">' +
                '<div class="ar2-pick-card">' +
                    '<div class="ar2-eyebrow">ИТОГ ДЕБАТОВ</div>' +
                    '<h3>Кто, по-твоему, победил?</h3>' +
                    '<p>Это субъективный выбор. Соперник отвечает отдельно и не видит твой ответ до своего.</p>' +
                    (status === "picking" && myPick
                        ? '<div class="ar2-pick-done">Твой выбор: <b>' + esc(pickName(myPick, "Я")) +
                          '</b><span>Ждём выбор соперника…</span></div>'
                        : '<div class="ar2-pick-options">' +
                            '<button type="button" data-act="pick" data-pick="me"><b>Я</b><span>я привёл сильнее аргументы</span></button>' +
                            '<button type="button" data-act="pick" data-pick="opponent"><b>СОПЕРНИК</b><span>соперник был убедительнее</span></button>' +
                            '<button type="button" data-act="pick" data-pick="draw"><b>НИЧЬЯ</b><span>никто не победил</span></button>' +
                          "</div>") +
                    '<div class="ar2-pick-note">Если оценки совпадут — итог сразу. Если разойдутся — «Проверка» и четыре голоса посторонних. 2:2 — ничья.</div>' +
                    (status === "picking" && myPick
                        ? '<button type="button" class="ar2-btn ar2-btn-ghost" data-act="close-pick">СВЕРНУТЬ</button>'
                        : '<button type="button" class="ar2-btn ar2-btn-ghost" data-act="close-pick">ВЕРНУТЬСЯ В ПЕРЕПИСКУ</button>') +
                "</div>" +
            "</div>";
        }

        return '<div class="ar2-card ar2-debate">' +
            '<div class="ar2-debate-top">' +
                '<div>' +
                    '<div class="ar2-eyebrow">' + esc(catLabel) + ' <span>//</span> ' +
                        (status === "picking" ? (myPick ? "ОЖИДАНИЕ СОПЕРНИКА" : "ВЫБОР ИТОГА") : "ДЕБАТЫ ИДУТ") + '</div>' +
                    '<h3 class="ar2-debate-topic">' + esc(debateTopicText(debate)) + '</h3>' +
                    topicSourceHtml(debate) +
                '</div>' +
                '<div class="ar2-opponent"><span class="av">' + esc(String(opponent).slice(0, 1)) +
                    '</span><div><b>' + esc(opponent) + '</b><span>соперник</span></div></div>' +
            '</div>' +
            '<div class="ar2-debate-bar">' +
                '<span class="ar2-live"><i></i>СОЕДИНЕНИЕ АКТИВНО</span>' +
                '<span class="ar2-debate-hint">' + (status === "picking"
                    ? (myPick ? "Твой выбор сделан. Ждём соперника" : "Соперник уже выбрал. Твой ход")
                    : "Пиши по делу. Одно сообщение — одна мысль") + '</span>' +
            '</div>' +
            '<div class="ar2-feed" id="ar2-feed">' + messagesHtml(debate, false) + '</div>' +
            (status === "active"
                ? '<div class="ar2-composer">' +
                    '<textarea data-field="message" maxlength="600" rows="2" placeholder="Твой аргумент…">' +
                        esc(UI.draft) + '</textarea>' +
                    '<div class="ar2-composer-side">' +
                        '<span class="ar2-count" id="ar2-msg-count">' + str(UI.draft, 700).length + '/600</span>' +
                        '<button type="button" class="ar2-send" data-act="send"' +
                            (UI.busy ? " disabled" : "") + '>ОТПРАВИТЬ</button>' +
                    "</div>" +
                  "</div>"
                : "") +
            '<div class="ar2-debate-foot">' +
                '<div class="ar2-picks-mini">' +
                    '<span>ТВОЙ ВЫБОР: <b>' + esc(myPick ? pickName(myPick, "Я") : "не сделан") + '</b></span>' +
                    '<span>ВЫБОР СОПЕРНИКА: <b>' +
                        esc(debate.opponent_pick ? pickName(debate.opponent_pick, "СОПЕРНИК") : "скрыт") + '</b></span>' +
                "</div>" +
                '<button type="button" class="ar2-btn ar2-btn-main" data-act="finish"' +
                    ((!canPick || myPick) ? " disabled" : "") + '>' +
                    (myPick ? "ЖДЁМ СОПЕРНИКА" : "ЗАВЕРШИТЬ ДЕБАТЫ") + '</button>' +
            "</div>" +
            pickPanel +
        "</div>";
    }

    /* =================================================================
       9. РАЗМЕТКА: ПРОВЕРКА
       ================================================================= */

    function verificationMineHtml(debate) {
        var total = num(debate.votes_total, 0);
        var need = num(debate.votes_needed, VOTES_REQUIRED) || VOTES_REQUIRED;
        var pct = Math.min(100, Math.round(total * 100 / need));
        return '<div class="ar2-card ar2-verify-wait">' +
            '<div class="ar2-eyebrow">ПРОВЕРКА <span>//</span> ГОЛОСОВАНИЕ ИДЁТ</div>' +
            '<h3>Оценки разошлись. Решают посторонние.</h3>' +
            '<p>Ты выбрал <b>' + esc(pickName(debate.my_pick, "Я")) + '</b>, соперник — <b>' +
                esc(pickName(debate.opponent_pick, "СОПЕРНИК")) + '</b>. Нужно четыре независимых голоса; при 2:2 — ничья.</p>' +
            '<div class="ar2-vote-track"><div class="fill" style="width:' + pct + '%"></div></div>' +
            '<div class="ar2-vote-meta"><b>' + esc(total) + ' / ' + esc(need) + '</b><span>голосов собрано</span></div>' +
            '<div class="ar2-feed ar2-feed-readonly">' + messagesHtml(debate, true) + "</div>" +
            '<div class="ar2-note"><b>ЧТО ДАЛЬШЕ</b><span>Как только придёт четвёртый голос, итог зафиксируется автоматически. Рейтинг изменится один раз.</span></div>' +
        "</div>";
    }

    function checkListHtml() {
        var list = arr(UI.data && UI.data.verification);
        if (!list.length) {
            return emptyHtml("ПРОВЕРКА ПУСТА",
                "Спорных дуэлей сейчас нет. Сюда попадают только те, где участники не сошлись в оценке.",
                '<button type="button" class="ar2-btn ar2-btn-ghost" data-act="reload">ОБНОВИТЬ</button>');
        }
        var out = '<div class="ar2-check-list">';
        for (var i = 0; i < list.length; i++) {
            var d = obj(list[i]);
            if (!d) continue;
            var total = num(d.votes_total, 0);
            var need = num(d.votes_needed, VOTES_REQUIRED) || VOTES_REQUIRED;
            out += '<button type="button" class="ar2-check-card" data-act="check-open" data-id="' + safeInt(d.id) + '">' +
                '<div class="top"><span class="cat">' + esc(debateCategoryLabel(d)) +
                    '</span><span class="votes">' + esc(total) + "/" + esc(need) + ' ГОЛОСОВ</span></div>' +
                '<div class="topic">' + esc(debateTopicText(d)) + '</div>' +
                '<div class="people"><span>' + esc(d.host_name || "УЧАСТНИК") + '</span><i>vs</i><span>' +
                    esc(d.guest_name || "УЧАСТНИК") + '</span></div>' +
                '<div class="cta">ВЫСКАЗАТЬСЯ <span>→</span></div>' +
            "</button>";
        }
        out += "</div>";
        return out;
    }

    function checkDetailHtml() {
        var d = UI.checkDebate;
        if (UI.checkLoading && !d) {
            return '<div class="ar2-card"><div class="ar2-skel big"></div><div class="ar2-skel"></div><div class="ar2-skel"></div></div>';
        }
        if (!d) return emptyHtml("ДУЭЛЬ НЕДОСТУПНА", "Возможно, её уже закрыли. Обнови список.", "");
        var status = statusOf(d);
        if (status === "finished") {
            return resultHtml(d, true) +
                '<button type="button" class="ar2-btn ar2-btn-ghost" data-act="check-close">К СПИСКУ ПРОВЕРКИ</button>';
        }
        var total = num(d.votes_total, 0);
        var need = num(d.votes_needed, VOTES_REQUIRED) || VOTES_REQUIRED;
        var pct = Math.min(100, Math.round(total * 100 / need));
        var hostVotes = num(d.host_votes, 0);
        var guestVotes = num(d.guest_votes, 0);
        var canVote = !!d.can_vote;
        var myVote = d.my_vote;
        return '<div class="ar2-card ar2-check-detail">' +
            '<div class="ar2-check-back"><button type="button" data-act="check-close">← НАЗАД</button></div>' +
            '<div class="ar2-eyebrow">' + esc(debateCategoryLabel(d)) + ' <span>//</span> ПРОВЕРКА</div>' +
            '<h3 class="ar2-debate-topic">' + esc(debateTopicText(d)) + '</h3>' +
            '<p class="ar2-check-sub">Ты не участник. Прочитай переписку и выбери, чья позиция убедительнее. Голос нельзя изменить.</p>' +
            '<div class="ar2-feed ar2-feed-readonly">' + messagesHtml(d, true) + "</div>" +
            '<div class="ar2-vote-track"><div class="fill" style="width:' + pct + '%"></div></div>' +
            '<div class="ar2-vote-meta"><b>' + esc(total) + " / " + esc(need) +
                '</b><span>до решения · ' + esc(hostVotes) + ":" + esc(guestVotes) + ' сейчас</span></div>' +
            (canVote
                ? '<div class="ar2-vote-options">' +
                    '<button type="button" data-act="vote" data-side="host"><b>' + esc(d.host_name || "УЧАСТНИК") +
                        '</b><span>сторона A</span></button>' +
                    '<button type="button" data-act="vote" data-side="guest"><b>' + esc(d.guest_name || "УЧАСТНИК") +
                        '</b><span>сторона B</span></button>' +
                  "</div>"
                : '<div class="ar2-note"><b>ГОЛОС УЖЕ ОТДАН</b><span>' +
                    (myVote === "host" ? "Ты поддержал " + esc(d.host_name || "сторону A") :
                     myVote === "guest" ? "Ты поддержал " + esc(d.guest_name || "сторону B") :
                     "Ждём остальные голоса.") + "</span></div>") +
            '<div class="ar2-note"><b>ПРАВИЛО</b><span>Нужно 4 голоса от разных людей. 3:1 или 4:0 — победа стороны, 2:2 — ничья.</span></div>' +
        "</div>";
    }

    /* =================================================================
       10. РАЗМЕТКА: ИТОГ
       ================================================================= */

    function resultHtml(debate, compact) {
        var catLabel = debateCategoryLabel(debate);
        var resolution = debate.resolution;
        var votes = num(debate.votes_total, 0);
        var need = num(debate.votes_needed, VOTES_REQUIRED) || VOTES_REQUIRED;
        var delta = num(debate.my_delta, 0);
        var deltaLabel = delta > 0 ? "+" + delta : String(delta);
        var foreign = !debate.is_participant && !debate.my_role;
        var picks = obj(debate.picks) || {};
        var reason = resolution === "agreement"
            ? "Обе стороны сошлись в оценке — голосование не понадобилось."
            : resolution === "vote"
                ? "Оценки разошлись. Итог решили " + votes + " голоса посторонних" +
                  (debate.result === "draw" ? "; при равенстве — ничья." : ".")
                : "Дуэль закрыта.";
        var myPick = debate.my_pick;
        var oppPick = debate.opponent_pick;
        /* Победа в дебатах: падающий золотой штамп, один раз на дебат. */
        try {
            if (debate.my_result === "win" && debate.id) {
                var seenKey = "synapse_stamp_win_" + debate.id;
                if (!sessionStorage.getItem(seenKey)) {
                    sessionStorage.setItem(seenKey, "1");
                    setTimeout(function () {
                        if (window.Juice && window.Juice.triggerStamp) window.Juice.triggerStamp("ПОБЕДА");
                    }, 420);
                }
            }
        } catch (e) { }
        return '<div class="ar2-card ar2-result' + outcomeClass(debate) + '">' +
            '<div class="ar2-eyebrow">' + esc(catLabel) + ' <span>//</span> ' +
                (foreign ? "ИТОГ ПРОВЕРКИ" : ("ИТОГ" + (compact ? "" : " ДУЭЛИ"))) + '</div>' +
            '<div class="ar2-result-hero">' +
                '<div class="label">' + esc(foreign
                    ? (debate.result === "draw" ? "НИЧЬЯ" : "РЕШЕНИЕ")
                    : outcomeText(debate)) + '</div>' +
                '<div class="topic">' + esc(debateTopicText(debate)) + '</div>' +
                topicSourceHtml(debate) +
            '</div>' +
            '<div class="ar2-result-grid">' +
                (foreign
                    ? '<div class="cell"><span>ВЫБОР ' + esc(str(debate.host_name || "УЧАСТНИКА", 16).toUpperCase()) +
                        '</span><b>' + esc(picks.host === "me" ? "СЕБЯ"
                            : pickName(picks.host, "СОПЕРНИК")) + '</b></div>' +
                      '<div class="cell"><span>ВЫБОР ' + esc(str(debate.guest_name || "УЧАСТНИКА", 16).toUpperCase()) +
                        '</span><b>' + esc(picks.guest === "me" ? "СЕБЯ"
                            : pickName(picks.guest, "СОПЕРНИК")) + '</b></div>' +
                      '<div class="cell"><span>ГОЛОСА</span><b>' + esc(num(debate.host_votes, 0)) + ":" +
                        esc(num(debate.guest_votes, 0)) + '</b></div>' +
                      '<div class="cell"><span>ВСЕГО</span><b>' + (resolution === "vote" ? esc(votes) + "/" + esc(need) : "—") + '</b></div>'
                    : '<div class="cell"><span>ТВОЙ ВЫБОР</span><b>' + esc(myPick ? pickName(myPick, "Я") : "—") + '</b></div>' +
                      '<div class="cell"><span>ВЫБОР СОПЕРНИКА</span><b>' + esc(oppPick ? pickName(oppPick, "СОПЕРНИК") : "—") + '</b></div>' +
                      '<div class="cell"><span>РЕЙТИНГ</span><b class="' + (delta >= 0 ? "up" : "down") + '">' + esc(deltaLabel) + '</b></div>' +
                      '<div class="cell"><span>ГОЛОСОВ</span><b>' + (resolution === "vote" ? esc(votes) + "/" + esc(need) : "—") + '</b></div>') +
            '</div>' +
            '<div class="ar2-note"><b>КАК РЕШЕНО</b><span>' + esc(reason) + '</span></div>' +
            (resolution === "vote"
                ? '<div class="ar2-vote-split"><span class="a">' + esc(num(debate.host_votes, 0)) +
                    '</span><i>:</i><span class="b">' + esc(num(debate.guest_votes, 0)) + '</span></div>'
                : "") +
            '<div class="ar2-result-foot">' +
                (foreign ? "" : '<button type="button" class="ar2-btn ar2-btn-main" data-act="new">НОВАЯ ДУЭЛЬ</button>') +
                '<span class="ar2-result-date">' + esc(fmtDate(debate.finished_at || debate.created_at)) + '</span>' +
            "</div>" +
        "</div>";
    }

    /* =================================================================
       11. РАЗМЕТКА: ИСТОРИЯ И РЕЙТИНГ
       ================================================================= */

    function historyHtml() {
        var list = arr(UI.data && UI.data.history);
        if (!list.length) return "";
        var rows = "";
        for (var i = 0; i < list.length && i < 20; i++) {
            var d = obj(list[i]);
            if (!d) continue;
            var cls = d.my_result === "win" ? " win" : d.my_result === "loss" ? " loss" : " draw";
            var verdict = d.status === "cancelled" ? "ОТМЕНЕНА"
                : d.my_result === "win" ? "ПОБЕДА"
                : d.my_result === "loss" ? "ПОРАЖЕНИЕ" : "НИЧЬЯ";
            var tail = (typeof d.my_delta === "number" && d.my_delta !== 0)
                ? deltaText(d.my_delta)
                : (d.my_pick ? pickName(d.my_pick, "Я") : "—");
            rows += '<button type="button" class="ar2-hist-row' + cls + '" data-act="hist-open" data-id="' +
                safeInt(d.id) + '">' +
                '<div class="res">' + esc(verdict) + '</div>' +
                '<div class="body"><div class="topic">' + esc(debateTopicText(d)) + '</div>' +
                    '<div class="meta">' + esc(debateCategoryLabel(d)) + ' · против ' +
                        esc(d.opponent_name || "соперника") + ' · ' + esc(fmtDate(d.finished_at || d.created_at)) + '</div></div>' +
                '<div class="pick">' + esc(tail) + '</div>' +
            "</button>";
        }
        return '<div class="ar2-history"><div class="ar2-label plain">ИСТОРИЯ ДУЭЛЕЙ' +
            '<span class="hint">' + esc(list.length) + '</span></div>' + rows + "</div>";
    }

    function ratingHtml() {
        var rows = arr(UI.leaderboard);
        var body = "";
        if (UI.leaderboardErr) {
            body = emptyHtml("РЕЙТИНГ НЕДОСТУПЕН", UI.leaderboardErr,
                '<button type="button" class="ar2-btn ar2-btn-ghost" data-act="lb-refresh">ПОВТОРИТЬ</button>');
        } else if (!UI.leaderboard) {
            body = '<div class="ar2-card"><div class="ar2-skel big"></div><div class="ar2-skel"></div>' +
                '<div class="ar2-skel"></div><div class="ar2-skel"></div></div>';
        } else if (!rows.length) {
            body = emptyHtml("РЕЙТИНГ ПУСТ", "Первая дуэль откроет таблицу.", "");
        } else {
            body = '<div class="ar2-card ar2-lb-card"><div class="ar2-lb-head">' +
                '<span>#</span><span>ОПЕРАТОР</span><span>РЕЙТИНГ</span><span>ПОБЕД</span></div>';
            for (var i = 0; i < rows.length; i++) {
                var r = obj(rows[i]);
                if (!r) continue;
                body += '<div class="ar2-lb-row' + (r.is_me ? " me" : "") + '">' +
                    '<span class="place">' + esc(r.place) + '</span>' +
                    '<span class="name">' + esc(r.name || "ОПЕРАТОР") + (r.is_me ? '<i>ты</i>' : "") + '</span>' +
                    '<span class="rating">' + esc(r.rating) + '</span>' +
                    '<span class="wins">' + esc(r.wins) + '</span>' +
                "</div>";
            }
            body += "</div>";
        }
        return '<div class="ar2-label plain">ТОП СЕЗОНА<button type="button" data-act="lb-refresh" class="ar2-link">ОБНОВИТЬ</button></div>' +
            body;
    }

    /* =================================================================
       12. СБОРКА ЭКРАНА
       ================================================================= */

    function duelsHtml() {
        var d = activeDebate();
        var p = phase();
        var main = "";
        if (p === "search") {
            main = searchHtml(d || {});
        } else if (p === "debate" || p === "picking") {
            main = debateCardHtml(d);
        } else if (p === "waiting-vote") {
            main = verificationMineHtml(d);
        } else if (p === "result") {
            main = resultHtml(d, false);
        } else {
            main = setupHtml();
        }
        return main + historyHtml();
    }

    function bodyHtml() {
        if (!UI.data && UI.loading) {
            return '<div class="ar2-card"><div class="ar2-skel big"></div><div class="ar2-skel"></div>' +
                '<div class="ar2-skel"></div></div>';
        }
        if (!UI.data && UI.dataErr) {
            return '<div class="ar2-card">' + emptyHtml("АРЕНА НЕ ОТВЕЧАЕТ", UI.dataErr,
                '<button type="button" class="ar2-btn" data-act="reload">ПОВТОРИТЬ</button>') + "</div>";
        }
        if (UI.tab === "rating") return ratingHtml();
        if (UI.tab === "check") {
            return UI.checkId ? checkDetailHtml() : checkListHtml();
        }
        return duelsHtml();
    }

    function buildHtml() {
        return '<div class="ar2">' +
            toastHtml() +
            headHtml() +
            tabsHtml() +
            (UI.tab === "duels" ? stepperHtml() : "") +
            '<div class="ar2-body">' + bodyHtml() + "</div>" +
            '<div class="ar2-foot">ТЕМА СКРЫТА ДО МАТЧА · ИТОГ ВЫБИРАЕТ КАЖДЫЙ · 4 ГОЛОСА В «ПРОВЕРКЕ»</div>' +
        "</div>";
    }

    /* =================================================================
       13. CSS
       ================================================================= */

    var CSS = [
        '/* Новый поток заменяет старые разрозненные панели арены целиком. */',
        '#view-arena > .t-panel { display:none !important; }',
        '.ar2, .ar2 * { box-sizing: border-box; }',
        '.ar2 { --line: rgba(255,255,255,0.08); --line2: rgba(255,255,255,0.14);',
        '  --amber: #e2be7d; --amber2: #f5dfb0; --muted: #8d877c; --ink: #ede8df;',
        '  --card: rgba(23,22,20,0.86); --card2: rgba(30,29,26,0.9); --red: #d98c7a; --green: #9fc59a;',
        '  color: var(--ink); font-family: "Inter", "SF Pro Display", system-ui, -apple-system, sans-serif;',
        '  padding-bottom: 26px; }',
        '.ar2-head { display:flex; gap:18px; align-items:flex-start; justify-content:space-between; margin: 4px 0 14px; }',
        '.ar2-head-main { min-width:0; }',
        '.ar2-eyebrow { font-size:10px; letter-spacing:.22em; color:var(--muted); font-weight:700; text-transform:uppercase; }',
        '.ar2-eyebrow span { color:var(--amber); opacity:.7; }',
        '.ar2-title { margin:6px 0 4px; font-size:34px; line-height:1; letter-spacing:.06em; font-weight:800; }',
        '.ar2-sub { margin:0; color:var(--muted); font-size:12px; line-height:1.5; max-width:520px; }',
        '.ar2-rating { flex:none; text-align:right; padding:10px 14px; border:1px solid var(--line); border-radius:14px;',
        '  background: linear-gradient(145deg, rgba(226,190,125,.09), rgba(255,255,255,.015)); min-width:118px; }',
        '.ar2-rating-v { font-size:26px; font-weight:800; letter-spacing:.04em; color:var(--amber2); line-height:1; }',
        '.ar2-rating-k { font-size:9px; letter-spacing:.18em; color:var(--amber); margin-top:5px; }',
        '.ar2-rating-line { display:flex; gap:8px; justify-content:flex-end; margin-top:6px; color:var(--muted); font-size:10px; }',
        '.ar2-metrics { display:grid; grid-template-columns:repeat(4,1fr); gap:1px; background:var(--line);',
        '  border:1px solid var(--line); border-radius:12px; overflow:hidden; margin-bottom:14px; }',
        '.ar2-metric { background:#171614; padding:9px 12px; }',
        '.ar2-metric b { display:block; font-size:15px; font-weight:700; }',
        '.ar2-metric span { font-size:8px; letter-spacing:.16em; color:var(--muted); }',
        '.ar2-tabs { display:flex; gap:4px; border-bottom:1px solid var(--line); margin-bottom:12px; }',
        '.ar2-tab { position:relative; appearance:none; background:none; border:0; color:var(--muted);',
        '  font:inherit; font-size:10px; letter-spacing:.18em; font-weight:700; padding:11px 14px; cursor:pointer; }',
        '.ar2-tab:after { content:""; position:absolute; left:10px; right:10px; bottom:-1px; height:2px; background:transparent; }',
        '.ar2-tab.on { color:var(--ink); } .ar2-tab.on:after { background:var(--amber); }',
        '.ar2-badge { display:inline-flex; min-width:16px; height:16px; align-items:center; justify-content:center;',
        '  margin-left:6px; border-radius:8px; background:var(--amber); color:#171614; font-size:9px; padding:0 4px; }',
        /* 360px: шаги не влезали и последний «ИТОГ» срезался — разрешаем
           горизонтальный свайп по индикатору вместо жёсткого overflow:hidden. */
        '.ar2-steps { display:flex; align-items:center; gap:6px; margin: 4px 0 14px; overflow-x:auto;',
        '  overflow-y:hidden; scrollbar-width:none; -webkit-overflow-scrolling:touch; }',
        '.ar2-steps::-webkit-scrollbar { display:none; }',
        '.ar2-step { flex:0 0 auto; display:flex; align-items:center; gap:6px; color:#5f5a52; font-size:8px; letter-spacing:.12em; white-space:nowrap; }',
        '.ar2-step .n { display:inline-flex; width:18px; height:18px; align-items:center; justify-content:center;',
        '  border:1px solid var(--line2); border-radius:50%; font-size:8px; }',
        '.ar2-step.on { color:var(--amber); } .ar2-step.on .n { border-color:rgba(226,190,125,.5); }',
        '.ar2-step.cur { color:var(--ink); } .ar2-step.cur .n { background:var(--amber); color:#171614; border-color:var(--amber); }',
        '.ar2-step-line { flex:1 1 8px; min-width:5px; height:1px; background:var(--line); }',
        '@media (max-width:390px) { .ar2-steps { gap:4px; } .ar2-step { gap:4px; letter-spacing:.06em; }',
        '  .ar2-step-line { min-width:4px; } }',
        '.ar2-step-line.on { background:rgba(226,190,125,.4); }',
        '.ar2-card { position:relative; background:var(--card); border:1px solid var(--line); border-radius:16px;',
        '  padding:16px; margin-bottom:12px; overflow:hidden; }',
        '.ar2-label { display:flex; align-items:center; gap:8px; margin:2px 0 8px; font-size:9px; letter-spacing:.18em;',
        '  color:var(--muted); font-weight:700; }',
        '.ar2-label .idx { color:var(--amber); font-size:9px; }',
        '.ar2-label .hint { margin-left:auto; letter-spacing:.04em; font-weight:400; color:#6e695f; text-transform:none; font-size:10px; }',
        '.ar2-label.plain { margin-top:18px; font-size:10px; color:var(--ink); }',
        '.ar2-topic-wrap { position:relative; margin-bottom:10px; }',
        '.ar2-topic { width:100%; resize:vertical; min-height:64px; background:#121110; color:var(--ink);',
        '  border:1px solid var(--line2); border-radius:12px; padding:13px 48px 13px 13px; font:inherit; font-size:14px; line-height:1.45; outline:none; }',
        '.ar2-topic:focus, .ar2-composer textarea:focus { border-color:rgba(226,190,125,.55); box-shadow:0 0 0 3px rgba(226,190,125,.08); }',
        '.ar2-count { color:var(--muted); font-size:9px; letter-spacing:.08em; }',
        '.ar2-topic-wrap .ar2-count { position:absolute; right:12px; bottom:10px; }',
        '.ar2-ideas { display:flex; flex-wrap:wrap; gap:6px; margin:0 0 16px; }',
        '.ar2-idea { appearance:none; border:1px dashed rgba(255,255,255,.13); background:rgba(255,255,255,.02);',
        '  color:#a49e92; border-radius:20px; padding:6px 10px; font:inherit; font-size:10px; cursor:pointer; text-align:left; }',
        '.ar2-idea:hover { border-color:rgba(226,190,125,.4); color:var(--amber2); }',
        '.ar2-cats { display:grid; grid-template-columns:repeat(5,1fr); gap:6px; margin-bottom:16px; }',
        '.ar2-cat { appearance:none; background:#151412; border:1px solid var(--line); color:var(--muted);',
        '  border-radius:11px; padding:10px 8px; text-align:left; font:inherit; cursor:pointer; display:flex; flex-direction:column; gap:3px; min-width:0; }',
        '.ar2-cat .g { font-size:8px; color:#5f5a52; letter-spacing:.1em; }',
        '.ar2-cat .n { font-size:10px; letter-spacing:.1em; font-weight:700; color:#bdb6aa; }',
        '.ar2-cat .h { font-size:9px; line-height:1.25; color:#6e695f; }',
        '.ar2-cat.on { border-color:rgba(226,190,125,.55); background:linear-gradient(160deg, rgba(226,190,125,.13), rgba(226,190,125,.03)); }',
        '.ar2-cat.on .n { color:var(--amber2); } .ar2-cat.on .g { color:var(--amber); }',
        '.ar2-setup-foot { display:flex; gap:14px; align-items:flex-end; border-top:1px solid var(--line); padding-top:14px; }',
        '.ar2-setup-actions { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:12px; }',
        '.ar2-setup-actions .ar2-btn { width:100%; padding:12px 10px; white-space:normal; line-height:1.35; letter-spacing:.08em; text-align:center; }',
        '.ar2-quick-hint { margin-top:9px; color:#6e695f; font-size:9px; line-height:1.55; }',
        '.ar2-note { flex:1; min-width:0; display:flex; flex-direction:column; gap:4px; }',
        '.ar2-note b { font-size:8px; letter-spacing:.16em; color:var(--amber); font-weight:700; }',
        '.ar2-note span { font-size:10px; line-height:1.5; color:#8d877c; }',
        '.ar2-btn { appearance:none; border:1px solid var(--line2); background:#1c1b18; color:var(--ink);',
        '  border-radius:10px; padding:11px 16px; font:inherit; font-size:10px; letter-spacing:.14em; font-weight:700; cursor:pointer; }',
        '.ar2-btn:disabled { opacity:.45; cursor:default; }',
        '.ar2-btn-main { background:var(--amber); border-color:var(--amber); color:#171614; white-space:nowrap; }',
        '.ar2-btn-main:hover:not(:disabled) { background:var(--amber2); }',
        '.ar2-btn-ghost:hover:not(:disabled) { border-color:rgba(226,190,125,.45); color:var(--amber2); }',
        '.ar2-btn-quick { background:rgba(226,190,125,.12); border-color:rgba(226,190,125,.6); color:var(--amber2); }',
        '.ar2-btn-quick:hover:not(:disabled) { background:rgba(226,190,125,.22); border-color:var(--amber); color:#fff3d6; }',
        '.ar2-search { display:flex; gap:18px; align-items:stretch; min-height:260px; }',
        '.ar2-search-visual { flex:none; width:180px; display:flex; align-items:center; justify-content:center;',
        '  background:radial-gradient(circle at 50% 50%, rgba(226,190,125,.09), transparent 65%); border-right:1px solid var(--line); margin:-16px 0 -16px -16px; }',
        '.ar2-radar { position:relative; width:118px; height:118px; border:1px solid rgba(226,190,125,.3); border-radius:50%; }',
        '.ar2-radar:before, .ar2-radar:after { content:""; position:absolute; border:1px solid rgba(226,190,125,.15); border-radius:50%; }',
        '.ar2-radar:before { inset:18px; } .ar2-radar:after { inset:38px; }',
        '.ar2-radar i { position:absolute; inset:0; border-radius:50%; border:1px solid rgba(226,190,125,.45); animation:ar2-ping 2.4s ease-out infinite; }',
        '.ar2-radar i:nth-child(2) { animation-delay:.8s; } .ar2-radar i:nth-child(3) { animation-delay:1.6s; }',
        '.ar2-radar span { position:absolute; left:50%; top:50%; width:7px; height:7px; margin:-3.5px; border-radius:50%;',
        '  background:var(--amber); box-shadow:0 0 16px rgba(226,190,125,.8); }',
        '@keyframes ar2-ping { 0% { transform:scale(.45); opacity:.9; } 100% { transform:scale(1.25); opacity:0; } }',
        '.ar2-search-body { flex:1; min-width:0; padding:4px 2px; }',
        '.ar2-search-title { margin:7px 0 5px; font-size:21px; letter-spacing:.01em; }',
        '.ar2-search-sub { margin:0 0 12px; color:var(--muted); font-size:11px; line-height:1.55; max-width:430px; }',
        '.ar2-topic-card { background:#121110; border:1px solid var(--line); border-radius:12px; padding:12px; }',
        '.ar2-topic-card .k { font-size:8px; letter-spacing:.16em; color:var(--amber); }',
        '.ar2-topic-card .k span { color:#6e695f; letter-spacing:.02em; margin-left:5px; }',
        '.ar2-topic-card .v { font-size:14px; line-height:1.45; margin-top:7px; }',
        '.ar2-topic-card .m { display:flex; justify-content:space-between; margin-top:9px; color:#6e695f; font-size:9px; letter-spacing:.08em; }',
        '.ar2-search-foot { display:flex; align-items:center; gap:12px; margin-top:12px; }',
        '.ar2-pulse-note { display:flex; align-items:center; gap:7px; color:#6e695f; font-size:9px; }',
        '.ar2-pulse-note .dot { width:5px; height:5px; border-radius:50%; background:var(--green); box-shadow:0 0 8px rgba(159,197,154,.7); }',
        '.ar2-debate { padding:0; }',
        '.ar2-debate-top { display:flex; justify-content:space-between; gap:12px; padding:15px 16px 12px; }',
        '.ar2-debate-top > div:first-child { min-width:0; }',
        '.ar2-debate-topic { margin:7px 0 0; font-size:18px; line-height:1.3; letter-spacing:.01em; overflow-wrap:anywhere; }',
        '.ar2-topic-source { display:flex; justify-content:space-between; align-items:baseline; gap:8px; margin-top:7px; padding:5px 8px;',
        '  border:1px solid rgba(226,190,125,.22); border-radius:8px; background:rgba(226,190,125,.06); font-size:8px; letter-spacing:.1em; }',
        '.ar2-topic-source .k { color:var(--amber); font-weight:700; }',
        '.ar2-topic-source .v { color:#bdb6aa; text-align:right; }',
        '.ar2-topic-source.mine { border-color:rgba(226,190,125,.42); }',
        '.ar2-result-hero .ar2-topic-source { margin-top:10px; }',
        '.ar2-opponent { flex:none; display:flex; align-items:center; gap:8px; }',
        '.ar2-opponent .av { width:32px; height:32px; border-radius:50%; display:flex; align-items:center; justify-content:center;',
        '  background:rgba(226,190,125,.14); color:var(--amber); font-size:13px; font-weight:700; }',
        '.ar2-opponent b { display:block; font-size:10px; letter-spacing:.08em; max-width:120px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }',
        '.ar2-opponent span:not(.av) { display:block; font-size:8px; color:var(--muted); letter-spacing:.1em; }',
        '.ar2-debate-bar { display:flex; justify-content:space-between; gap:10px; padding:8px 16px; border-top:1px solid var(--line);',
        '  border-bottom:1px solid var(--line); background:rgba(255,255,255,.014); }',
        '.ar2-live { display:flex; align-items:center; gap:6px; font-size:8px; letter-spacing:.14em; color:var(--green); }',
        '.ar2-live i { width:5px; height:5px; border-radius:50%; background:var(--green); animation:ar2-blink 1.6s infinite; }',
        '@keyframes ar2-blink { 0%,100% { opacity:1; } 50% { opacity:.25; } }',
        '.ar2-debate-hint { color:#6e695f; font-size:9px; text-align:right; }',
        '.ar2-feed { max-height:340px; overflow-y:auto; padding:14px 16px; display:flex; flex-direction:column; gap:10px; }',
        '.ar2-feed-readonly { max-height:260px; background:#121110; border:1px solid var(--line); border-radius:12px; margin:12px 0; }',
        '.ar2-msg { display:flex; flex-direction:column; max-width:82%; align-self:flex-start; }',
        '.ar2-msg.me { align-self:flex-end; align-items:flex-end; }',
        '.ar2-msg .bubble { background:#23211d; border:1px solid var(--line); border-radius:12px 12px 12px 4px;',
        '  padding:9px 12px; font-size:12px; line-height:1.5; white-space:pre-wrap; overflow-wrap:anywhere; }',
        '.ar2-msg.me .bubble { background:rgba(226,190,125,.13); border-color:rgba(226,190,125,.26); border-radius:12px 12px 4px 12px; }',
        '.ar2-msg .meta { margin-top:4px; font-size:8px; color:#5f5a52; letter-spacing:.06em; }',
        '.ar2-feed-empty { color:#6e695f; font-size:11px; text-align:center; padding:26px 10px; line-height:1.5; }',
        '.ar2-composer { display:flex; gap:8px; padding:12px 16px; border-top:1px solid var(--line); align-items:flex-end; }',
        '.ar2-composer textarea { flex:1; background:#121110; color:var(--ink); border:1px solid var(--line2); border-radius:10px;',
        '  padding:10px 12px; resize:none; min-height:44px; max-height:120px; font:inherit; font-size:12px; line-height:1.45; outline:none; }',
        '.ar2-composer-side { display:flex; flex-direction:column; align-items:flex-end; gap:4px; }',
        '.ar2-send { appearance:none; border:1px solid var(--amber); background:var(--amber); color:#171614; border-radius:9px;',
        '  padding:10px 13px; font:inherit; font-size:9px; letter-spacing:.12em; font-weight:700; cursor:pointer; white-space:nowrap; }',
        '.ar2-debate-foot { display:flex; justify-content:space-between; gap:12px; align-items:center; padding:12px 16px; border-top:1px solid var(--line); }',
        '.ar2-picks-mini { display:flex; flex-direction:column; gap:3px; color:#6e695f; font-size:8px; letter-spacing:.1em; }',
        '.ar2-picks-mini b { color:#bdb6aa; font-size:9px; }',
        '.ar2-pick-overlay { position:absolute; inset:0; background:rgba(12,11,10,.82); backdrop-filter:blur(3px);',
        '  display:flex; align-items:center; justify-content:center; padding:16px; z-index:3; }',
        '.ar2-pick-card { width:100%; max-width:420px; background:#1b1a17; border:1px solid rgba(226,190,125,.28); border-radius:15px; padding:16px; }',
        '.ar2-pick-card h3 { margin:7px 0 5px; font-size:18px; }',
        '.ar2-pick-card p { margin:0 0 12px; color:var(--muted); font-size:10px; line-height:1.5; }',
        '.ar2-pick-options { display:grid; grid-template-columns:repeat(3,1fr); gap:7px; }',
        '.ar2-pick-options button { appearance:none; background:#121110; border:1px solid var(--line2); border-radius:11px;',
        '  color:var(--ink); padding:12px 8px; font:inherit; cursor:pointer; text-align:left; display:flex; flex-direction:column; gap:4px; }',
        '.ar2-pick-options button:hover { border-color:rgba(226,190,125,.55); background:rgba(226,190,125,.07); }',
        '.ar2-pick-options b { font-size:11px; letter-spacing:.08em; color:var(--amber2); }',
        '.ar2-pick-options span { font-size:8px; line-height:1.3; color:#8d877c; }',
        '.ar2-pick-note { margin:11px 0; color:#6e695f; font-size:9px; line-height:1.5; }',
        '.ar2-pick-done { border:1px solid rgba(226,190,125,.25); background:rgba(226,190,125,.06); border-radius:10px;',
        '  padding:11px; font-size:11px; display:flex; flex-direction:column; gap:4px; margin-bottom:10px; }',
        '.ar2-pick-done b { color:var(--amber2); } .ar2-pick-done span { color:var(--muted); font-size:9px; }',
        '.ar2-verify-wait h3 { margin:7px 0 6px; font-size:19px; }',
        '.ar2-verify-wait p { margin:0 0 12px; color:var(--muted); font-size:11px; line-height:1.55; }',
        '.ar2-vote-track { height:5px; border-radius:3px; background:#2a2824; overflow:hidden; margin:12px 0 6px; }',
        '.ar2-vote-track .fill { height:100%; background:linear-gradient(90deg, var(--amber), var(--amber2)); transition:width .4s ease; }',
        '.ar2-vote-meta { display:flex; align-items:baseline; gap:8px; margin-bottom:6px; }',
        '.ar2-vote-meta b { font-size:14px; color:var(--amber2); } .ar2-vote-meta span { font-size:9px; color:var(--muted); }',
        '.ar2-check-list { display:flex; flex-direction:column; gap:9px; }',
        '.ar2-check-card { appearance:none; text-align:left; background:var(--card); border:1px solid var(--line); border-radius:14px;',
        '  padding:13px 14px; color:var(--ink); font:inherit; cursor:pointer; }',
        '.ar2-check-card:hover { border-color:rgba(226,190,125,.35); transform:translateY(-1px); }',
        '.ar2-check-card .top { display:flex; justify-content:space-between; font-size:8px; letter-spacing:.14em; color:var(--muted); }',
        '.ar2-check-card .top .cat { color:var(--amber); }',
        '.ar2-check-card .topic { margin:7px 0 6px; font-size:14px; line-height:1.35; }',
        '.ar2-check-card .people { display:flex; gap:7px; align-items:center; color:#8d877c; font-size:10px; }',
        '.ar2-check-card .people i { color:#5f5a52; font-style:normal; font-size:8px; }',
        '.ar2-check-card .cta { margin-top:9px; color:var(--amber2); font-size:9px; letter-spacing:.12em; }',
        '.ar2-check-back { margin:-4px 0 10px; }',
        '.ar2-check-back button { appearance:none; background:none; border:0; color:var(--muted); font:inherit; font-size:9px;',
        '  letter-spacing:.12em; cursor:pointer; padding:4px 0; } .ar2-check-back button:hover { color:var(--amber2); }',
        '.ar2-check-sub { color:var(--muted); font-size:11px; line-height:1.55; margin:6px 0 0; }',
        '.ar2-vote-options { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin:12px 0; }',
        '.ar2-vote-options button { appearance:none; background:#151412; border:1px solid var(--line2); border-radius:12px;',
        '  color:var(--ink); padding:13px; font:inherit; cursor:pointer; text-align:left; }',
        '.ar2-vote-options button:hover { border-color:rgba(226,190,125,.5); background:rgba(226,190,125,.06); }',
        '.ar2-vote-options b { display:block; font-size:12px; }',
        '.ar2-vote-options span { display:block; margin-top:4px; color:var(--muted); font-size:8px; letter-spacing:.1em; }',
        '.ar2-result { padding:0; overflow:hidden; }',
        '.ar2-result .ar2-eyebrow { padding:15px 16px 0; }',
        '.ar2-result-hero { padding:8px 16px 14px; border-bottom:1px solid var(--line);',
        '  background:linear-gradient(135deg, rgba(226,190,125,.08), transparent 65%); }',
        '.ar2-result.win .ar2-result-hero { background:linear-gradient(135deg, rgba(159,197,154,.12), transparent 65%); }',
        '.ar2-result.loss .ar2-result-hero { background:linear-gradient(135deg, rgba(217,140,122,.1), transparent 65%); }',
        '.ar2-result-hero .label { font-size:34px; font-weight:800; letter-spacing:.05em; line-height:1; margin:6px 0 7px; color:var(--amber2); }',
        '.ar2-result.win .ar2-result-hero .label { color:var(--green); }',
        '.ar2-result.loss .ar2-result-hero .label { color:var(--red); }',
        '.ar2-result-hero .topic { color:#bdb6aa; font-size:12px; line-height:1.45; }',
        '.ar2-result-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:1px; background:var(--line); }',
        '.ar2-result-grid .cell { background:#171614; padding:11px 12px; display:flex; flex-direction:column; gap:5px; }',
        '.ar2-result-grid span { font-size:8px; letter-spacing:.12em; color:var(--muted); }',
        '.ar2-result-grid b { font-size:12px; } .ar2-result-grid b.up { color:var(--green); } .ar2-result-grid b.down { color:var(--red); }',
        '.ar2-result .ar2-note { padding:12px 16px 0; }',
        '.ar2-vote-split { display:flex; gap:6px; align-items:center; justify-content:center; padding:12px 16px 0; font-size:22px; font-weight:700; }',
        '.ar2-vote-split .a { color:var(--green); } .ar2-vote-split .b { color:var(--red); }',
        '.ar2-vote-split i { font-style:normal; color:#5f5a52; font-size:14px; }',
        '.ar2-result-foot { display:flex; justify-content:space-between; align-items:center; padding:14px 16px; }',
        '.ar2-result-date { color:#5f5a52; font-size:9px; letter-spacing:.08em; }',
        '.ar2-history { margin-top:16px; }',
        '.ar2-hist-row { display:flex; gap:10px; align-items:center; padding:10px 0; border-bottom:1px solid var(--line);',
        '  width:100%; background:none; border-left:0; border-right:0; border-top:0; color:inherit; font:inherit;',
        '  text-align:left; cursor:pointer; transition:background .16s ease; }',
        '.ar2-hist-row:hover { background:rgba(232,193,122,.04); }',
        '.ar2-hist-row:hover .topic { color:var(--amber2); }',
        '.ar2-hist-row .res { flex:none; width:74px; font-size:8px; letter-spacing:.1em; font-weight:700; color:var(--muted); }',
        '.ar2-hist-row.win .res { color:var(--green); } .ar2-hist-row.loss .res { color:var(--red); } .ar2-hist-row.draw .res { color:var(--amber); }',
        '.ar2-hist-row .body { flex:1; min-width:0; }',
        '.ar2-hist-row .topic { font-size:11px; line-height:1.35; overflow:hidden; text-overflow:ellipsis; display:-webkit-box;',
        '  -webkit-line-clamp:1; -webkit-box-orient:vertical; }',
        '.ar2-hist-row .meta { color:#6e695f; font-size:8px; margin-top:3px; letter-spacing:.03em; }',
        '.ar2-hist-row .pick { flex:none; color:#8d877c; font-size:8px; letter-spacing:.08em; text-align:right; max-width:70px; }',
        '.ar2-rating-hero { display:flex; justify-content:space-between; gap:14px; align-items:center; background:var(--card);',
        '  border:1px solid var(--line); border-radius:16px; padding:16px; margin-bottom:8px; }',
        '.ar2-rating-hero .big { font-size:40px; line-height:1; font-weight:800; color:var(--amber2); margin:6px 0 4px; }',
        '.ar2-rating-hero .sub { color:var(--muted); font-size:10px; letter-spacing:.06em; }',
        '.ar2-rating-side { display:flex; gap:18px; }',
        '.ar2-rating-side div { text-align:center; }',
        '.ar2-rating-side b { display:block; font-size:18px; }',
        '.ar2-rating-side span { font-size:8px; letter-spacing:.12em; color:var(--muted); }',
        '.ar2-link { appearance:none; background:none; border:0; color:var(--amber); font:inherit; font-size:8px;',
        '  letter-spacing:.12em; cursor:pointer; margin-left:auto; }',
        '.ar2-lb-card { padding:0; }',
        '.ar2-lb-head, .ar2-lb-row { display:grid; grid-template-columns:38px 1fr 74px 56px; gap:8px; align-items:center; padding:10px 14px; }',
        '.ar2-lb-head { border-bottom:1px solid var(--line); font-size:8px; letter-spacing:.12em; color:var(--muted); }',
        '.ar2-lb-row { border-bottom:1px solid rgba(255,255,255,.045); font-size:11px; }',
        '.ar2-lb-row:last-child { border-bottom:0; }',
        '.ar2-lb-row.me { background:rgba(226,190,125,.06); }',
        '.ar2-lb-row .place { color:#6e695f; font-size:10px; }',
        '.ar2-lb-row .name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }',
        '.ar2-lb-row .name i { font-style:normal; color:var(--amber); font-size:8px; margin-left:6px; letter-spacing:.1em; }',
        '.ar2-lb-row .rating { color:var(--amber2); font-weight:700; }',
        '.ar2-lb-row .wins { color:var(--muted); text-align:right; }',
        '.ar2-empty { text-align:center; padding:32px 16px; }',
        '.ar2-empty .t { font-size:11px; letter-spacing:.16em; color:var(--muted); font-weight:700; }',
        '.ar2-empty .d { margin:7px auto 12px; max-width:360px; color:#6e695f; font-size:10px; line-height:1.55; }',
        '.ar2-skel { height:12px; border-radius:6px; background:linear-gradient(90deg,#1d1c19,#262420,#1d1c19);',
        '  background-size:200% 100%; animation:ar2-shimmer 1.5s infinite; margin-bottom:10px; }',
        '.ar2-skel.big { height:34px; width:60%; margin-bottom:16px; }',
        '@keyframes ar2-shimmer { 0% { background-position:200% 0; } 100% { background-position:-200% 0; } }',
        '.ar2-toast { position:sticky; top:8px; z-index:8; margin:0 0 10px; background:#26231d; border:1px solid rgba(226,190,125,.35);',
        '  color:var(--amber2); border-radius:10px; padding:10px 13px; font-size:10px; letter-spacing:.04em; box-shadow:0 8px 24px rgba(0,0,0,.4); }',
        '.ar2-foot { margin-top:18px; text-align:center; color:#4f4b44; font-size:8px; letter-spacing:.16em; }',
        '@media (max-width:620px) {',
        '  .ar2-title { font-size:28px; } .ar2-sub { font-size:11px; }',
        '  .ar2-cats { grid-template-columns:repeat(2,1fr); } .ar2-cat:last-child { grid-column:span 2; }',
        '  .ar2-search { flex-direction:column; }',
        '  .ar2-search-visual { width:auto; margin:-16px -16px 0; border-right:0; border-bottom:1px solid var(--line); min-height:130px; }',
        '  .ar2-radar { width:86px; height:86px; margin:20px 0; }',
        '  .ar2-result-grid { grid-template-columns:1fr 1fr; }',
        '  .ar2-metrics { grid-template-columns:repeat(2,1fr); }',
        '  .ar2-rating-hero { flex-direction:column; align-items:flex-start; }',
        '  .ar2-setup-foot { flex-direction:column; align-items:stretch; }',
        '  .ar2-setup-actions .ar2-btn { letter-spacing:.05em; font-size:9px; padding:12px 6px; }',
        '  .ar2-debate-foot { flex-direction:column; align-items:stretch; }',
        '  .ar2-pick-options { grid-template-columns:1fr; }',
        '  .ar2-msg { max-width:92%; }',
        '}',
        '@media (prefers-reduced-motion: reduce) {',
        '  .ar2-radar i, .ar2-live i, .ar2-skel { animation:none !important; }',
        '  .ar2-vote-track .fill { transition:none; }',
        '}'
    ].join("\n");

    function injectCss() {
        try {
            if (typeof document === "undefined" || !document.head) return;
            if (document.getElementById("ar2-css")) return;
            var el = document.createElement("style");
            el.id = "ar2-css";
            try { el.textContent = CSS; } catch (e) { el.innerHTML = CSS; }
            document.head.appendChild(el);
        } catch (e) { /* стили не критичны */ }
    }

    /* =================================================================
       14. РЕНДЕР
       ================================================================= */

    function panelEl() {
        if (DOM.panel && DOM.panel.parentNode) return DOM.panel;
        DOM.panel = byId("arena-panel");
        return DOM.panel;
    }

    function isEditing() {
        try {
            var el = document.activeElement;
            if (!el || !DOM.panel) return false;
            var tag = String(el.tagName || "").toUpperCase();
            if (tag !== "INPUT" && tag !== "TEXTAREA") return false;
            return DOM.panel.contains ? DOM.panel.contains(el) : true;
        } catch (e) { return false; }
    }

    var renderTimer = null;
    var renderQueued = false;

    function scheduleRender(delay) {
        if (renderQueued) return;
        var wait = typeof delay === "number" ? delay : 0;
        if (wait <= 0) { renderQueued = true; render(); return; }
        renderQueued = true;
        renderTimer = setTimeout(function () { renderQueued = false; render(); }, wait);
    }

    function render() {
        if (renderQueued && renderTimer) {
            try { clearTimeout(renderTimer); } catch (e) {}
            renderTimer = null;
        }
        renderQueued = false;
        if (UI.disposed) return;
        var panel = panelEl();
        if (!panel) return;

        if (!UI.started) {
            UI.started = true;
            loadOverview(false);
            if (UI.tab === "rating") loadLeaderboard(true);
            return;
        }
        if (UI.tab === "rating" && !UI.leaderboard && !UI.leaderboardErr) {
            loadLeaderboard(false);
        }

        var html;
        try {
            html = buildHtml();
        } catch (e) {
            try { if (window.console && window.console.warn) window.console.warn("[arena2] render", e); } catch (e2) {}
            html = '<div class="ar2">' + emptyHtml("СБОЙ ОТОБРАЖЕНИЯ",
                "Состояние пришло в неожиданном виде. Обнови экран — прогресс на сервере цел.",
                '<button type="button" class="ar2-btn" data-act="reload">ПЕРЕРИСОВАТЬ</button>') + "</div>";
        }
        if (html === UI.lastHtml) {
            syncPoll();
            return;
        }
        if (isEditing()) {
            syncPoll();
            return;
        }
        UI.lastHtml = html;
        try {
            if (panel.setAttribute) panel.setAttribute("data-arena-ready", "1");
            panel.innerHTML = html;
        } catch (e) {
            try { panel.innerHTML = ""; } catch (e2) {}
        }
        bind();
        restoreFeed();
        syncPoll();
    }

    function restoreFeed() {
        var feed = byId("ar2-feed");
        if (!feed) return;
        if (UI.feedPinned === false) return;
        try { feed.scrollTop = feed.scrollHeight || 0; } catch (e) {}
    }

    /* =================================================================
       15. ОБРАБОТЧИКИ
       ================================================================= */

    function closestAct(el) {
        var cur = el, guard = 0;
        while (cur && guard < 8) {
            if (cur.getAttribute && cur.getAttribute("data-act")) return cur;
            cur = cur.parentNode;
            guard++;
        }
        return null;
    }

    function attr(el, name) {
        return (el && el.getAttribute) ? el.getAttribute(name) : null;
    }

    function setTab(tab) {
        if (tab !== "duels" && tab !== "check" && tab !== "rating") return;
        UI.tab = tab;
        if (tab !== "check") { UI.checkId = null; UI.checkDebate = null; }
        if (tab === "rating") loadLeaderboard(false);
        scheduleRender(0);
    }

    function onPanelClick(ev) {
        var target = closestAct(ev && ev.target);
        if (!target) return;
        var act = attr(target, "data-act");
        if (!act) return;

        if (act === "tab") { setTab(attr(target, "data-tab")); return; }
        if (act === "cat") {
            var cat = attr(target, "data-cat");
            if (CAT_OF[cat]) { UI.category = cat; scheduleRender(0); }
            return;
        }
        if (act === "suggest") {
            UI.topic = str(attr(target, "data-topic"), 120);
            scheduleRender(0);
            return;
        }
        if (act === "search") { startSearch(); return; }
        if (act === "search-general") { startGeneralSearch(); return; }
        if (act === "cancel-search") { cancelSearch(); return; }
        if (act === "send") { sendMessage(); return; }
        if (act === "finish") { UI.picking = true; scheduleRender(0); return; }
        if (act === "close-pick") { UI.picking = false; scheduleRender(0); return; }
        if (act === "pick") { submitPick(attr(target, "data-pick")); return; }
        if (act === "new") {
            UI.debateId = null; UI.debate = null; UI.picking = false; UI.draft = "";
            UI.topic = ""; UI.tab = "duels"; UI.checkId = null; UI.checkDebate = null;
            loadOverview(true);
            scheduleRender(0);
            return;
        }
        if (act === "reload") {
            UI.dataErr = null;
            loadOverview(false);
            if (UI.tab === "rating") loadLeaderboard(true);
            return;
        }
        if (act === "hist-open") {
            var histId = safeInt(attr(target, "data-id"));
            if (histId) {
                UI.tab = "duels";
                UI.checkId = null;
                UI.checkDebate = null;
                UI.picking = false;
                UI.debate = null;
                UI.debateId = histId;
                loadDebate(histId);
                scheduleRender(0);
            }
            return;
        }
        if (act === "check-open") { openCheck(attr(target, "data-id")); return; }
        if (act === "check-close") {
            UI.checkId = null; UI.checkDebate = null; scheduleRender(0); return;
        }
        if (act === "vote") { castVote(attr(target, "data-side")); return; }
        if (act === "lb-refresh") { loadLeaderboard(true); return; }
    }

    function onInput(ev) {
        var t = ev && ev.target;
        if (!t || !attr(t, "data-field")) return;
        var field = attr(t, "data-field");
        if (field === "topic") {
            UI.topic = str(t.value, 140);
            var tc = byId("ar2-topic-count");
            if (tc) tc.textContent = String(Math.min(UI.topic.length, 120)) + "/120";
        } else if (field === "message") {
            UI.draft = str(t.value, 700);
            var mc = byId("ar2-msg-count");
            if (mc) mc.textContent = String(Math.min(UI.draft.length, 600)) + "/600";
        }
    }

    function onKeyDown(ev) {
        var t = ev && ev.target;
        if (!t || !attr(t, "data-field")) return;
        var field = attr(t, "data-field");
        if (field === "message" && ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) {
            if (ev.preventDefault) ev.preventDefault();
            sendMessage();
        } else if (field === "topic" && ev.key === "Enter" && !ev.shiftKey) {
            if (ev.preventDefault) ev.preventDefault();
            startSearch();
        }
    }

    function onFeedScroll(ev) {
        var t = ev && ev.target;
        if (!t || !t.id || t.id !== "ar2-feed") return;
        try {
            UI.feedPinned = (t.scrollHeight - t.scrollTop - t.clientHeight) < 40;
        } catch (e) {}
    }

    function bind() {
        var panel = panelEl();
        if (!panel) return;
        if (!DOM.bound) {
            panel.addEventListener("click", onPanelClick);
            panel.addEventListener("input", onInput);
            panel.addEventListener("keydown", onKeyDown);
            panel.addEventListener("scroll", onFeedScroll, true);
            DOM.bound = true;
        }
    }

    /* =================================================================
       16. ОПРОС И ЖИЗНЕННЫЙ ЦИКЛ
       ================================================================= */

    function needsPoll() {
        if (UI.tab === "check") return true;
        var d = activeDebate();
        if (!d) return false;
        var s = statusOf(d);
        return s === "waiting" || s === "active" || s === "picking" || s === "verification";
    }

    function pollTick() {
        UI.pollTimer = null;
        if (UI.disposed) return;
        if (typeof document !== "undefined" && document.visibilityState &&
            document.visibilityState !== "visible") {
            syncPoll();
            return;
        }
        if (UI.tab === "rating") { syncPoll(); return; }
        loadOverview(true).then(function () {
            if (UI.checkId && UI.tab === "check") loadCheck(UI.checkId);
            syncPoll();
        });
    }

    /* Свежий тик единого опроса /api/sync/state (index.html).
       Арена больше не держит собственный setInterval: общий опрос зовёт нас
       только когда раздел реально важен (открытая вкладка, активная дуэль,
       экран «Проверка»). При отсутствии SynapseSync (standalone-загрузка
       модуля) ниже остаётся прежний таймер как запасной путь. */
    function onCentralSync() {
        if (UI.disposed) return;
        if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
        var visible = isArenaVisible() === true;
        if (!visible && !needsPoll()) return;
        if (UI.tab === "rating" && !visible) return;
        loadOverview(true).then(function () {
            if (UI.checkId && UI.tab === "check") loadCheck(UI.checkId);
        });
    }

    function syncPoll() {
        if (!UI.syncHooked && window.SynapseSync && typeof window.SynapseSync.subscribe === "function") {
            UI.syncHooked = true;
            try {
                UI.syncUnsub = window.SynapseSync.subscribe(onCentralSync);
                UI.pollAt = now();
                return;
            } catch (e) { UI.syncHooked = false; }
        }
        if (UI.syncHooked) return;
        var need = needsPoll();
        if (!need) {
            if (UI.pollTimer) {
                try { clearTimeout(UI.pollTimer); } catch (e) {}
                UI.pollTimer = null;
            }
            return;
        }
        if (UI.pollTimer) return;
        UI.pollAt = now();
        UI.pollTimer = setTimeout(pollTick, POLL_MS);
    }

    function ensurePanel() {
        var panel = panelEl();
        if (!panel) return false;
        return true;
    }

    function isArenaVisible() {
        try {
            var section = byId("view-arena");
            if (!section || !section.classList) return null;
            return section.classList.contains("active");
        } catch (e) { return null; }
    }

    function onEnter() {
        try {
            if (!ensurePanel()) return;
            injectCss();
            if (!UI.data || now() - (UI.pollAt || 0) > 12000) {
                loadOverview(false);
            } else {
                scheduleRender(0);
            }
            if (UI.tab === "rating") loadLeaderboard(false);
            if (UI.checkId) loadCheck(UI.checkId);
            syncPoll();
        } catch (e) { /* вкладка не должна ломаться */ }
    }

    function hookSwitchView() {
        try {
            if (typeof window.switchView !== "function") return false;
            if (window.switchView.__ar2Hooked) return true;
            var orig = window.switchView;
            var wrapped = function (name) {
                var result;
                try { result = orig.apply(this, arguments); } catch (e) { throw e; }
                try { if (name === "arena") onEnter(); } catch (e2) {}
                return result;
            };
            wrapped.__ar2Hooked = true;
            wrapped.__orig = orig;
            try { window.switchView = wrapped; return true; } catch (e) { return false; }
        } catch (e) { return false; }
    }

    function hookDockClick() {
        try {
            if (typeof document === "undefined" || !document.addEventListener) return;
            document.addEventListener("click", function (ev) {
                try {
                    var cur = ev && ev.target, guard = 0;
                    while (cur && guard < 8) {
                        if (cur.getAttribute && cur.getAttribute("data-view") === "arena") {
                            setTimeout(onEnter, 0);
                            return;
                        }
                        cur = cur.parentNode;
                        guard++;
                    }
                } catch (e) {}
            }, true);
        } catch (e) {}
    }

    function onVisible() {
        try {
            if (typeof document === "undefined") return;
            if (document.visibilityState && document.visibilityState !== "visible") return;
            if (isArenaVisible() === false) return;
            loadOverview(true);
            syncPoll();
        } catch (e) {}
    }

    function boot() {
        try {
            injectCss();
            hookSwitchView();
            hookDockClick();
            if (typeof document !== "undefined" && document.addEventListener) {
                document.addEventListener("visibilitychange", onVisible);
            }
            if (isArenaVisible() === true) onEnter();
        } catch (e) {}
    }

    /* =================================================================
       17. ПУБЛИЧНЫЙ ИНТЕРФЕЙС
       ================================================================= */

    window.ArenaModule = {
        render: function () {
            injectCss();
            if (!ensurePanel()) return;
            if (!UI.started || isArenaVisible() === true) {
                scheduleRender(0);
            }
        },
        onEnter: onEnter,
        refresh: function () { loadOverview(false); },
        dispose: function () {
            UI.disposed = true;
            if (typeof UI.syncUnsub === "function") { try { UI.syncUnsub(); } catch (e) {} UI.syncUnsub = null; }
            if (UI.pollTimer) { try { clearTimeout(UI.pollTimer); } catch (e) {} }
            if (UI.toastTimer) { try { clearTimeout(UI.toastTimer); } catch (e) {} }
        },
        __state: UI
    };

    /* Флаг загрузки модуля: его проверяет check_frontend.py и loader приложения. */
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["arena"] = true;

    boot();
})();
