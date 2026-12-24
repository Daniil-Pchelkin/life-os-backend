/* ============================================================================
   КНИГИ — трекер чтения и статистика
   ----------------------------------------------------------------------------
   Один самодостаточный модуль: библиотека, детальная страница книги с
   заметками и таймером чтения, экран статистики с KPI, годовой целью,
   графиком активности и распределением по категориям.

   Данные: remote-first через window.apiFetch (/books, /books/{id}, ...),
   fallback — localStorage so939_books_v1. Демо-данные живут только на
   устройстве и никогда не отправляются на сервер.

   Вёрстка: свои стили с префиксом bk-, токены --u2-*. Чужие селекторы,
   разметка index.html и state приложения не изменяются.
   ========================================================================== */
(function () {
    "use strict";

    if (window.__BOOKS_INIT) return;
    window.__BOOKS_INIT = true;
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["books"] = true;

    var LS_KEY = "so939_books_v1";
    var CATS = ["Психология", "Бизнес", "Дисциплина", "Философия", "Художественная", "Другое"];
    var STATUS_LABEL = {
        reading: "Читаю сейчас",
        planned: "В планах",
        done: "Прочитано",
        dropped: "Брошено"
    };
    var STATUS_SHORT = {
        reading: "Читаю",
        planned: "В планах",
        done: "Прочитано",
        dropped: "Брошено"
    };
    var STATUS_ORDER = { reading: 0, planned: 1, done: 2, dropped: 3 };
    var MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

    /* ------------------------------------------------------------- helpers -- */

    function byId(id) { return document.getElementById(id); }

    function esc(v) {
        return String(v == null ? "" : v)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;")
            .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

    function num(v, d) {
        var n = Number(v);
        return isFinite(n) ? n : (d == null ? 0 : d);
    }

    function pad2(n) { return (n < 10 ? "0" : "") + n; }

    function isoDate(d) {
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    function today() { return isoDate(new Date()); }

    function parseDay(s) {
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
        if (!m) return null;
        var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
        return isNaN(d.getTime()) ? null : d;
    }

    function shiftDate(days) {
        var d = new Date();
        d.setHours(12, 0, 0, 0);
        d.setDate(d.getDate() + days);
        return isoDate(d);
    }

    function lastNDates(n) {
        var out = [];
        for (var i = n - 1; i >= 0; i--) out.push(shiftDate(-i));
        return out;
    }

    function fmtDateShort(s) {
        var d = parseDay(s);
        if (!d) return String(s || "");
        return d.getDate() + " " + MONTHS[d.getMonth()];
    }

    function fmtDateDot(s) {
        var d = parseDay(s);
        if (!d) return "";
        return pad2(d.getDate()) + "." + pad2(d.getMonth() + 1);
    }

    function fmtNum(n) {
        var s = String(Math.round(num(n, 0)));
        return s.replace(/\B(?=(\d{3})+(?!\d))/g, "\u2009");
    }

    function fmtDec(n) {
        var v = Math.round(num(n, 0) * 10) / 10;
        return String(v).replace(".", ",");
    }

    function plural(n, forms) {
        n = Math.abs(Math.round(num(n, 0))) % 100;
        var n1 = n % 10;
        if (n > 10 && n < 20) return forms[2];
        if (n1 > 1 && n1 < 5) return forms[1];
        if (n1 === 1) return forms[0];
        return forms[2];
    }

    var seq = 0;
    function uid(prefix) {
        seq += 1;
        return (prefix || "bk") + "-" + Date.now().toString(36) + "-" + seq.toString(36);
    }

    function sameId(a, b) { return String(a) === String(b); }

    function clone(o) {
        try { return JSON.parse(JSON.stringify(o)); } catch (e) { return o; }
    }

    function haptic() {
        try {
            var h = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.HapticFeedback;
            if (h && typeof h.impactOccurred === "function") h.impactOccurred("light");
        } catch (e) { }
    }

    function toast(msg) {
        try { if (typeof window.showToast === "function") window.showToast(msg); } catch (e) { }
    }

    /* ---------------------------------------------------------------- demo -- */

    function demoBook(o) {
        var b = {
            id: o.id,
            title: o.title,
            author: o.author,
            coverUrl: "",
            category: o.category,
            status: o.status,
            totalPages: o.totalPages,
            currentPage: o.currentPage,
            rating: o.rating,
            startedAt: o.startedAt || null,
            finishedAt: o.finishedAt || null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            demo: true
        };
        return normalizeBook(b);
    }

    function demoData() {
        var year = new Date().getFullYear();
        var books = [
            demoBook({
                id: "demo-1", title: "Атомные привычки", author: "Джеймс Клир",
                category: "Дисциплина", status: "reading", totalPages: 320, currentPage: 146,
                rating: 5, startedAt: shiftDate(-21)
            }),
            demoBook({
                id: "demo-2", title: "Sapiens. Краткая история человечества", author: "Юваль Ной Харари",
                category: "Философия", status: "done", totalPages: 512, currentPage: 512,
                rating: 5, startedAt: shiftDate(-60), finishedAt: shiftDate(-6)
            }),
            demoBook({
                id: "demo-3", title: "Думай медленно… решай быстро", author: "Даниэль Канеман",
                category: "Психология", status: "planned", totalPages: 653, currentPage: 0,
                rating: 0
            }),
            demoBook({
                id: "demo-4", title: "Деньги. Мастер игры", author: "Тони Роббинс",
                category: "Бизнес", status: "dropped", totalPages: 400, currentPage: 120,
                rating: 2, startedAt: shiftDate(-80)
            })
        ];

        var notes = [
            normalizeNote({
                id: "demo-note-1", bookId: "demo-1", page: 42,
                text: "Привычка — это не цель, а система. Не «я хочу читать больше», а «книга лежит на подушке, телефон — в другой комнате».",
                createdAt: new Date().toISOString()
            }),
            normalizeNote({
                id: "demo-note-2", bookId: "demo-1", page: 88,
                text: "Правило двух минут: любое новое действие должно начинаться так легко, чтобы его нельзя было не сделать.",
                createdAt: new Date().toISOString()
            }),
            normalizeNote({
                id: "demo-note-3", bookId: "demo-1", page: 131,
                text: "Среда побеждает мотивацию. Меняешь среду — меняется поведение без силы воли.",
                createdAt: new Date().toISOString()
            })
        ];

        var quotes = [
            normalizeQuote({
                id: "demo-quote-1", bookId: "demo-1", page: 27,
                text: "Ты не поднимаешься до уровня своих целей. Ты опускаешься до уровня своих систем.",
                note: "Система важнее мотивации: важен ежедневный ритуал, а не разовый рывок.",
                createdAt: new Date().toISOString()
            }),
            normalizeQuote({
                id: "demo-quote-2", bookId: "demo-1", page: 38,
                text: "Каждое действие — голос за того, кем ты хочешь стать.",
                note: "Привычки формируют идентичность.",
                createdAt: new Date().toISOString()
            })
        ];
        var cards = [
            normalizeCard({
                id: "demo-card-1", bookId: "demo-1",
                front: "Почему системы важнее целей?",
                back: "Цель задаёт направление, но результат дают ежедневные действия. Меняй системы — и результат придёт сам.",
                createdAt: new Date().toISOString()
            }),
            normalizeCard({
                id: "demo-card-2", bookId: "demo-1",
                front: "«Каждое действие — голос за того, кем ты хочешь стать». Что это значит?",
                back: "Привычки — это голоса за идентичность: каждое повторение делает тебя тем, кем ты хочешь быть.",
                createdAt: new Date().toISOString()
            })
        ];

        var plan = [
            [0, "demo-1", 8, 24], [0, "demo-1", 4, 14],
            [1, "demo-1", 18, 52],
            [2, "demo-1", 22, 61],
            [3, "demo-1", 16, 45],
            [5, "demo-2", 24, 58],
            [6, "demo-2", 30, 72],
            [7, "demo-1", 14, 40],
            [9, "demo-4", 18, 44],
            [11, "demo-4", 20, 50],
            [13, "demo-1", 12, 35],
            [20, "demo-1", 52, 96],
            [40, "demo-2", 120, 240],
            [45, "demo-2", 90, 180],
            [70, "demo-4", 80, 150]
        ];
        var logs = [];
        for (var i = 0; i < plan.length; i++) {
            logs.push(normalizeLog({
                id: "demo-log-" + i,
                bookId: plan[i][1],
                pages: plan[i][2],
                minutes: plan[i][3],
                pageEnd: null,
                loggedOn: shiftDate(-plan[i][0])
            }));
        }

        return {
            books: books, notes: notes, quotes: quotes, cards: cards, logs: logs,
            goal: { year: year, targetBooks: 24 },
            review: { total: 0, known: 0, again: 0, sessions: 0, lastAt: null }
        };
    }

    /* ------------------------------------------------------------- storage -- */

    var DB = {
        books: [],
        notes: [],
        quotes: [],
        cards: [],
        review: { total: 0, known: 0, again: 0, sessions: 0, lastAt: null },
        logs: [],
        goal: { year: new Date().getFullYear(), targetBooks: 24 }
    };

    var S = {
        loaded: false,
        loading: false,
        remote: false,
        tab: "library",
        filter: "all",
        openId: null,
        dailyRange: 14,
        serverStats: null,
        statsLoadedAt: 0,
        notesLoaded: {},
        completionShown: {},
        lastSummary: "",
        demoDismissed: false,
        demoSaved: false,
        review: {
            active: false,
            completed: false,
            queue: [],
            initial: 0,
            revealed: false,
            known: 0,
            again: 0,
            startedAt: 0,
            finishedAt: 0,
            bookId: null
        }
    };

    var timer = {
        active: false,
        paused: false,
        bookId: null,
        accumMs: 0,
        runStart: 0,
        iv: null
    };

    function normalizeBook(raw) {
        var b = raw && typeof raw === "object" ? raw : {};
        var status = ["reading", "planned", "done", "dropped"].indexOf(b.status) >= 0 ? b.status : "reading";
        var total = Math.max(0, Math.round(num(b.totalPages, 0)));
        var cur = Math.max(0, Math.round(num(b.currentPage, 0)));
        if (total > 0) cur = Math.min(cur, total);
        var fmt = String(b.format || "").toLowerCase();
        if (!Object.prototype.hasOwnProperty.call(READER_FORMAT_LABEL, fmt)) fmt = "";
        var pages = clamp(Math.round(num(b.pageCount, total)), 0, 20000);
        return {
            id: b.id != null && b.id !== "" ? b.id : uid("bk"),
            title: String(b.title || "Без названия").slice(0, 200),
            author: String(b.author || "").slice(0, 160),
            coverUrl: String(b.coverUrl || "").slice(0, 1000),
            category: CATS.indexOf(b.category) >= 0 ? b.category : "Другое",
            status: status,
            totalPages: total,
            currentPage: cur,
            rating: clamp(Math.round(num(b.rating, 0)), 0, 5),
            startedAt: parseDay(b.startedAt) ? String(b.startedAt).slice(0, 10) : null,
            finishedAt: parseDay(b.finishedAt) ? String(b.finishedAt).slice(0, 10) : null,
            createdAt: b.createdAt || new Date().toISOString(),
            updatedAt: b.updatedAt || b.createdAt || new Date().toISOString(),
            format: fmt,
            pageCount: pages,
            fileSize: clamp(Math.round(num(b.fileSize, 0)), 0, 1e10),
            coverSeed: String(b.coverSeed || "").slice(0, 32),
            pageTimings: sanitizeTimings(b.pageTimings),
            demo: b.demo === true
        };
    }

    function normalizeNote(raw) {
        var n = raw && typeof raw === "object" ? raw : {};
        return {
            id: n.id != null && n.id !== "" ? n.id : uid("note"),
            bookId: n.bookId,
            page: n.page == null || n.page === "" ? null : Math.max(0, Math.round(num(n.page, 0))),
            text: String(n.text || "").slice(0, 4000),
            createdAt: n.createdAt || new Date().toISOString()
        };
    }

    function normalizeQuote(raw) {
        var q = raw && typeof raw === "object" ? raw : {};
        return {
            id: q.id != null && q.id !== "" ? q.id : uid("quote"),
            bookId: q.bookId,
            page: q.page == null || q.page === "" ? null : Math.max(0, Math.round(num(q.page, 0))),
            text: String(q.text || "").trim().slice(0, 2000),
            note: String(q.note || "").trim().slice(0, 600),
            createdAt: q.createdAt || new Date().toISOString()
        };
    }

    function normalizeCard(raw) {
        var c = raw && typeof raw === "object" ? raw : {};
        return {
            id: c.id != null && c.id !== "" ? c.id : uid("card"),
            bookId: c.bookId == null || c.bookId === "" ? null : c.bookId,
            front: String(c.front || "").trim().slice(0, 1000),
            back: String(c.back || "").trim().slice(0, 2000),
            createdAt: c.createdAt || new Date().toISOString(),
            reviews: Math.max(0, Math.round(num(c.reviews, 0))),
            known: Math.max(0, Math.round(num(c.known, 0))),
            again: Math.max(0, Math.round(num(c.again, 0))),
            lastResult: c.lastResult === "know" || c.lastResult === "again" ? c.lastResult : "",
            lastReviewedAt: c.lastReviewedAt || null
        };
    }

    function normalizeReview(raw) {
        var r = raw && typeof raw === "object" ? raw : {};
        return {
            total: Math.max(0, Math.round(num(r.total, 0))),
            known: Math.max(0, Math.round(num(r.known, 0))),
            again: Math.max(0, Math.round(num(r.again, 0))),
            sessions: Math.max(0, Math.round(num(r.sessions, 0))),
            lastAt: r.lastAt || null
        };
    }

    function normalizeLog(raw) {
        var l = raw && typeof raw === "object" ? raw : {};
        return {
            id: l.id != null && l.id !== "" ? l.id : uid("log"),
            bookId: l.bookId,
            pages: Math.max(0, Math.round(num(l.pages, 0))),
            minutes: Math.max(0, Math.round(num(l.minutes, 0))),
            pageEnd: l.pageEnd == null || l.pageEnd === "" ? null : Math.max(0, Math.round(num(l.pageEnd, 0))),
            loggedOn: parseDay(l.loggedOn) ? String(l.loggedOn).slice(0, 10) : today()
        };
    }

    function normalizeGoal(raw) {
        var g = raw && typeof raw === "object" ? raw : {};
        var year = Math.round(num(g.year, new Date().getFullYear()));
        if (!isFinite(year) || year < 2000 || year > 2200) year = new Date().getFullYear();
        var target = Math.round(num(g.targetBooks, 24));
        return { year: year, targetBooks: clamp(target || 24, 1, 999) };
    }

    function loadLocal() {
        try {
            var raw = localStorage.getItem(LS_KEY);
            if (!raw) return false;
            var p = JSON.parse(raw);
            if (!p || typeof p !== "object") return false;
            DB.books = Array.isArray(p.books) ? p.books.map(normalizeBook) : [];
            DB.notes = Array.isArray(p.notes) ? p.notes.map(normalizeNote) : [];
            DB.quotes = Array.isArray(p.quotes) ? p.quotes.map(normalizeQuote) : [];
            DB.cards = Array.isArray(p.cards) ? p.cards.map(normalizeCard) : [];
            DB.review = normalizeReview(p.review);
            DB.logs = Array.isArray(p.logs) ? p.logs.map(normalizeLog) : [];
            DB.goal = normalizeGoal(p.goal);
            if (DB.books.some(function (b) { return b.demo; })) S.demoSaved = true;
            return true;
        } catch (e) {
            return false;
        }
    }

    function persistLocal() {
        try {
            localStorage.setItem(LS_KEY, JSON.stringify({
                books: DB.books,
                notes: DB.notes,
                quotes: DB.quotes,
                cards: DB.cards,
                review: DB.review,
                logs: DB.logs,
                goal: DB.goal
            }));
            if (DB.books.some(function (b) { return b.demo; })) S.demoSaved = true;
            return true;
        } catch (e) {
            return false;
        }
    }

    function findBook(id) {
        for (var i = 0; i < DB.books.length; i++) {
            if (sameId(DB.books[i].id, id)) return DB.books[i];
        }
        return null;
    }

    function isDemoBook(id) {
        var b = findBook(id);
        return !!(b && b.demo);
    }

    function replaceBook(oldId, next) {
        for (var i = 0; i < DB.books.length; i++) {
            if (sameId(DB.books[i].id, oldId)) {
                DB.books[i] = next;
                return;
            }
        }
        DB.books.push(next);
    }

    function notesFor(bookId) {
        return DB.notes
            .filter(function (n) { return sameId(n.bookId, bookId); })
            .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    }

    function findQuote(id) {
        for (var i = 0; i < DB.quotes.length; i++) {
            if (sameId(DB.quotes[i].id, id)) return DB.quotes[i];
        }
        return null;
    }

    function findCard(id) {
        for (var i = 0; i < DB.cards.length; i++) {
            if (sameId(DB.cards[i].id, id)) return DB.cards[i];
        }
        return null;
    }

    function findNote(id) {
        for (var i = 0; i < DB.notes.length; i++) {
            if (sameId(DB.notes[i].id, id)) return DB.notes[i];
        }
        return null;
    }

    function quotesFor(bookId) {
        return DB.quotes
            .filter(function (q) { return sameId(q.bookId, bookId); })
            .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    }

    function cardsFor(bookId) {
        return DB.cards
            .filter(function (c) { return sameId(c.bookId, bookId); })
            .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    }

    /* ------------------------------------------------------------ api layer -- */

    function hasApi() {
        return typeof window.apiFetch === "function";
    }

    async function apiJson(path, opts) {
        if (!hasApi()) return null;
        try {
            var r = await window.apiFetch(path, opts || {});
            if (r && r.ok && r.data) return r.data;
        } catch (e) { }
        return null;
    }

    async function loadStore() {
        if (S.loading) return;
        S.loading = true;
        try {
            loadLocal();
            S.remote = false;
            S.serverStats = null;
            S.notesLoaded = {};

            if (hasApi()) {
                var res = await apiJson("/books");
                if (res && Array.isArray(res.books)) {
                    S.remote = true;
                    var localReal = DB.books.filter(function (b) { return !b.demo; });
                    /* Сервер — источник истины, но не затираем локальные
                       несинхронизированные книги пустым ответом. */
                    if (res.books.length || !localReal.length) {
                        DB.books = res.books.map(normalizeBook);
                        if (res.goal) DB.goal = normalizeGoal(res.goal);
                        var demoIds = {};
                        DB.books.forEach(function (b) { if (b.demo) demoIds[String(b.id)] = 1; });
                        if (!Object.keys(demoIds).length) {
                            DB.notes = DB.notes.filter(function (n) { return !/^demo-/.test(String(n.bookId)); });
                            DB.logs = DB.logs.filter(function (l) { return !/^demo-/.test(String(l.bookId)); });
                            DB.quotes = DB.quotes.filter(function (q) { return !/^demo-/.test(String(q.bookId)); });
                            DB.cards = DB.cards.filter(function (c) { return !/^demo-/.test(String(c.bookId)); });
                        }
                    }
                    var st = await apiJson("/books/stats?days=30");
                    if (st && st.stats) {
                        S.serverStats = st.stats;
                        S.statsLoadedAt = Date.now();
                    }
                }
            }

            if (!DB.books.length && !S.demoDismissed) {
                DB = demoData();
                S.demoSaved = false;
            }
            S.loaded = true;
            S.loading = false;
            if (S.remote && !S.serverStats) scheduleStatsRefresh(900);
            render();
        } catch (e) {
            S.loading = false;
            S.loaded = true;
            if (!DB.books.length) DB = demoData();
            try { console.warn("[books] load", e); } catch (e2) { }
            render();
        }
    }

    var statsTimer = null;
    function scheduleStatsRefresh(delay) {
        if (!S.remote) return;
        clearTimeout(statsTimer);
        statsTimer = setTimeout(async function () {
            var st = await apiJson("/books/stats?days=30");
            if (st && st.stats) {
                S.serverStats = st.stats;
                S.statsLoadedAt = Date.now();
                if (S.loaded && S.tab === "stats" && isActive()) render();
            }
        }, delay || 1200);
    }

    function markDirty() {
        if (!S.remote) return;
        S.serverStats = null;
        scheduleStatsRefresh();
    }

    function beginMutation(bookId) {
        if (!currentDemoState()) return;
        var onDemoBook = bookId != null && isDemoBook(bookId);
        if (onDemoBook) {
            /* Действие над демо-книгой остаётся локальным и явно помеченным. */
            persistLocal();
            return;
        }
        clearDemo(false);
    }

    function clearDemo(dismiss) {
        var ids = {};
        DB.books.forEach(function (b) { if (b.demo) ids[String(b.id)] = 1; });
        DB.books = DB.books.filter(function (b) { return !b.demo; });
        DB.notes = DB.notes.filter(function (n) { return !ids[String(n.bookId)]; });
        DB.logs = DB.logs.filter(function (l) { return !ids[String(l.bookId)]; });
        DB.quotes = DB.quotes.filter(function (q) { return !ids[String(q.bookId)]; });
        DB.cards = DB.cards.filter(function (c) { return !ids[String(c.bookId)]; });
        S.demoSaved = false;
        if (dismiss) S.demoDismissed = true;
        persistLocal();
    }

    function currentDemoState() {
        return DB.books.some(function (b) { return b.demo; });
    }

    /* --------------------------------------------------------------- store -- */

    async function saveBook(input, id) {
        beginMutation(id);
        var existing = id != null ? findBook(id) : null;
        var data = input && typeof input === "object" ? input : {};
        var status = ["reading", "planned", "done", "dropped"].indexOf(data.status) >= 0 ? data.status : (existing ? existing.status : "reading");

        var payload = {
            title: String(data.title == null ? "" : data.title).trim(),
            author: String(data.author == null ? "" : data.author).trim(),
            coverUrl: String(data.coverUrl == null ? "" : data.coverUrl).trim(),
            category: CATS.indexOf(data.category) >= 0 ? data.category : (existing ? existing.category : "Другое"),
            status: status,
            totalPages: Math.max(0, Math.round(num(data.totalPages, 0))),
            currentPage: Math.max(0, Math.round(num(data.currentPage, 0))),
            rating: clamp(Math.round(num(data.rating, 0)), 0, 5),
            startedAt: data.startedAt === "" ? null : (parseDay(data.startedAt) ? String(data.startedAt).slice(0, 10) : (existing ? existing.startedAt : null)),
            finishedAt: data.finishedAt === "" ? null : (parseDay(data.finishedAt) ? String(data.finishedAt).slice(0, 10) : (existing ? existing.finishedAt : null)),
            createdAt: existing ? existing.createdAt : new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            format: data.format != null ? String(data.format).toLowerCase() : (existing ? existing.format : ""),
            pageCount: data.pageCount != null ? Math.max(0, Math.round(num(data.pageCount, 0))) : (existing ? existing.pageCount : 0),
            fileSize: data.fileSize != null ? Math.max(0, Math.round(num(data.fileSize, 0))) : (existing ? existing.fileSize : 0),
            coverSeed: data.coverSeed != null ? String(data.coverSeed) : (existing ? existing.coverSeed : ""),
            pageTimings: data.pageTimings != null ? data.pageTimings : (existing ? existing.pageTimings : [])
        };
        if (!payload.title) {
            toast("УКАЖИ НАЗВАНИЕ");
            return null;
        }
        if (payload.totalPages > 0) payload.currentPage = Math.min(payload.currentPage, payload.totalPages);
        if (payload.status === "done" && !payload.finishedAt) payload.finishedAt = today();
        if (payload.status === "reading" && !payload.startedAt) payload.startedAt = today();

        var book = normalizeBook(payload);
        book.demo = existing ? !!existing.demo : false;
        if (existing) {
            book.id = existing.id;
            var idx = DB.books.indexOf(existing);
            if (idx >= 0) DB.books[idx] = book; else DB.books.push(book);
        } else {
            book.id = uid("bk");
            DB.books.unshift(book);
        }

        var snap = clone(DB);
        if (!persistLocal()) {
            DB = snap;
            toast("НЕ УДАЛОСЬ СОХРАНИТЬ");
            render();
            return null;
        }
        markDirty();
        render();

        if (S.remote && !book.demo) {
            var body = {
                title: book.title,
                author: book.author,
                coverUrl: book.coverUrl,
                category: book.category,
                status: book.status,
                totalPages: book.totalPages,
                currentPage: book.currentPage,
                rating: book.rating,
                format: book.format,
                pageCount: book.pageCount,
                fileSize: book.fileSize,
                coverSeed: book.coverSeed
            };
            var res = await apiJson(
                existing ? "/books/" + encodeURIComponent(existing.id) : "/books",
                { method: existing ? "PUT" : "POST", body: body }
            );
            if (res && res.book) {
                var nb = normalizeBook(res.book);
                nb.demo = false;
                replaceBook(book.id, nb);
                persistLocal();
                render();
            } else {
                toast("НЕТ СЕТИ // СОХРАНЕНО ЛОКАЛЬНО");
            }
        }
        return book;
    }

    async function deleteBook(id) {
        var b = findBook(id);
        if (!b) return false;
        var demo = b.demo;
        beginMutation(id);
        var snap = clone(DB);
        DB.books = DB.books.filter(function (x) { return !sameId(x.id, id); });
        DB.notes = DB.notes.filter(function (n) { return !sameId(n.bookId, id); });
        DB.logs = DB.logs.filter(function (l) { return !sameId(l.bookId, id); });
        DB.quotes = DB.quotes.filter(function (q) { return !sameId(q.bookId, id); });
        DB.cards = DB.cards.filter(function (c) { return !sameId(c.bookId, id); });
        if (S.review.active) S.review.queue = S.review.queue.filter(function (cid) { return !!findCard(cid); });
        if (S.openId != null && sameId(S.openId, id)) S.openId = null;
        if (!persistLocal()) {
            DB = snap;
            toast("НЕ УДАЛОСЬ УДАЛИТЬ");
            render();
            return false;
        }
        markDirty();
        haptic();
        render();
        try { idbDel(String(id)); } catch (e) { /* хранилище может быть недоступно */ }
        if (S.remote && !demo) {
            var res = await apiJson("/books/" + encodeURIComponent(id), { method: "DELETE" });
            if (!res) toast("УДАЛЕНО ЛОКАЛЬНО");
        }
        return true;
    }

    function pushLog(book, pages, minutes, pageEnd) {
        DB.logs.push(normalizeLog({
            id: uid("log"),
            bookId: book.id,
            pages: pages,
            minutes: minutes,
            pageEnd: pageEnd,
            loggedOn: today()
        }));
        if (DB.logs.length > 4000) DB.logs = DB.logs.slice(-4000);
    }

    async function setPage(bookId, page, extra) {
        var b = findBook(bookId);
        if (!b) return null;
        var opts = extra || {};
        beginMutation(bookId);
        var old = Math.round(num(b.currentPage, 0));
        var max = b.totalPages > 0 ? b.totalPages : Math.max(old, Math.round(num(page, 0)));
        var target = clamp(Math.round(num(page, old)), 0, max);
        var added = Math.max(0, target - old);

        if (target !== old) {
            var snap = clone(DB);
            b.currentPage = target;
            b.updatedAt = new Date().toISOString();
            if (added > 0) pushLog(b, added, Math.max(0, Math.round(num(opts.minutes, 0))), target);
            if (!persistLocal()) {
                DB = snap;
                toast("НЕ УДАЛОСЬ СОХРАНИТЬ ПРОГРЕСС");
                render();
                return null;
            }
            if (added > 0) haptic();
            markDirty();
        }
        render();

        if (S.remote && !b.demo) {
            var res = await apiJson("/books/" + encodeURIComponent(b.id) + "/progress", {
                method: "POST",
                body: { page: target, minutes: opts.minutes || undefined, log: true }
            });
            if (res && res.book) {
                var nb = normalizeBook(res.book);
                nb.demo = false;
                replaceBook(b.id, nb);
                persistLocal();
                render();
            } else if (target !== old) {
                toast("ПРОГРЕСС // ЛОКАЛЬНО");
            }
        }
        var fresh = findBook(bookId);
        if (added > 0) afterProgress(fresh);
        return fresh;
    }

    async function addNote(bookId, page, text) {
        var b = findBook(bookId);
        if (!b) return null;
        text = String(text == null ? "" : text).trim();
        if (!text) {
            toast("НАПИШИ МЫСЛЬ");
            return null;
        }
        beginMutation(bookId);
        var snap = clone(DB);
        var note = normalizeNote({
            id: uid("note"),
            bookId: b.id,
            page: page,
            text: text,
            createdAt: new Date().toISOString()
        });
        DB.notes.push(note);
        if (!persistLocal()) {
            DB = snap;
            toast("НЕ УДАЛОСЬ СОХРАНИТЬ ЗАМЕТКУ");
            render();
            return null;
        }
        haptic();
        markDirty();
        render();

        if (S.remote && !b.demo) {
            var body = { text: note.text };
            if (note.page != null) body.page = note.page;
            var res = await apiJson("/books/" + encodeURIComponent(b.id) + "/notes", { method: "POST", body: body });
            if (res && res.note) {
                var idx = DB.notes.indexOf(note);
                if (idx >= 0) DB.notes[idx] = normalizeNote(res.note);
                persistLocal();
                render();
            } else {
                toast("ЗАМЕТКА // ЛОКАЛЬНО");
            }
        }
        return note;
    }

    async function deleteNote(noteId) {
        var note = null;
        for (var i = 0; i < DB.notes.length; i++) {
            if (sameId(DB.notes[i].id, noteId)) { note = DB.notes[i]; break; }
        }
        if (!note) return false;
        var demo = isDemoBook(note.bookId);
        beginMutation(note.bookId);
        var snap = clone(DB);
        DB.notes = DB.notes.filter(function (n) { return !sameId(n.id, noteId); });
        if (!persistLocal()) {
            DB = snap;
            render();
            return false;
        }
        haptic();
        markDirty();
        render();
        if (S.remote && !demo) {
            await apiJson("/books/notes/" + encodeURIComponent(noteId), { method: "DELETE" });
        }
        return true;
    }

    /* ------------------------------------------------- highlights & cards -- */

    async function addQuote(bookId, text, page, note) {
        var b = findBook(bookId);
        if (!b) return null;
        var body = String(text == null ? "" : text).trim();
        if (!body) { toast("НАПИШИ ЦИТАТУ"); return null; }
        var pg = page == null || String(page).trim() === "" ? null : Math.max(0, Math.round(num(page, 0)));
        beginMutation(b.id);
        var snap = clone(DB);
        var quote = normalizeQuote({
            id: uid("quote"), bookId: b.id, page: pg, text: body,
            note: String(note == null ? "" : note).trim(), createdAt: new Date().toISOString()
        });
        DB.quotes.unshift(quote);
        if (!persistLocal()) {
            DB = snap;
            toast("НЕ УДАЛОСЬ СОХРАНИТЬ ЦИТАТУ");
            render();
            return null;
        }
        haptic();
        render();
        return quote;
    }

    async function deleteQuote(id) {
        var q = findQuote(id);
        if (!q) return false;
        beginMutation(q.bookId);
        var snap = clone(DB);
        DB.quotes = DB.quotes.filter(function (x) { return !sameId(x.id, id); });
        if (!persistLocal()) {
            DB = snap;
            toast("НЕ УДАЛОСЬ УДАЛИТЬ ЦИТАТУ");
            render();
            return false;
        }
        ttsStopIfKey("quote:" + q.id);
        haptic();
        render();
        return true;
    }

    async function addCard(front, back, bookId) {
        var f = String(front == null ? "" : front).trim();
        var bk = String(back == null ? "" : back).trim();
        if (!f) { toast("ЗАПОЛНИ ВОПРОС"); return null; }
        if (!bk) { toast("ЗАПОЛНИ ОТВЕТ"); return null; }
        var bid = bookId == null || bookId === "" ? null : bookId;
        var book = bid != null ? findBook(bid) : null;
        if (bid != null && !book) bid = null;
        if (bid != null) beginMutation(bid);
        var snap = clone(DB);
        var card = normalizeCard({ id: uid("card"), bookId: bid, front: f, back: bk, createdAt: new Date().toISOString() });
        DB.cards.unshift(card);
        if (!persistLocal()) {
            DB = snap;
            toast("НЕ УДАЛОСЬ СОХРАНИТЬ КАРТОЧКУ");
            render();
            return null;
        }
        haptic();
        render();
        return card;
    }

    async function deleteCard(id) {
        var c = findCard(id);
        if (!c) return false;
        if (c.bookId != null) beginMutation(c.bookId);
        var snap = clone(DB);
        DB.cards = DB.cards.filter(function (x) { return !sameId(x.id, id); });
        if (!persistLocal()) {
            DB = snap;
            toast("НЕ УДАЛОСЬ УДАЛИТЬ КАРТОЧКУ");
            render();
            return false;
        }
        haptic();
        render();
        return true;
    }

    /* ------------------------------------------------------ review + state -- */

    function completeReview(st) {
        if (!st || !st.active) return;
        st.active = false;
        if (st.completed) return;
        st.completed = true;
        st.finishedAt = Date.now();
        st.revealed = false;
        if (st.known + st.again > 0) {
            DB.review = normalizeReview(DB.review);
            DB.review.sessions += 1;
            persistLocal();
        }
    }

    function startReview(bookId) {
        var filterId = bookId == null || bookId === "" ? null : bookId;
        var list = DB.cards.filter(function (c) { return filterId == null || sameId(c.bookId, filterId); });
        if (!list.length) { toast("ПОКА НЕТ КАРТОЧЕК"); return false; }
        function rank(c) { return c.lastResult === "again" ? 0 : (c.lastResult === "know" ? 2 : 1); }
        list.sort(function (a, b) {
            var d = rank(a) - rank(b);
            if (d !== 0) return d;
            return String(a.lastReviewedAt || a.createdAt || "").localeCompare(String(b.lastReviewedAt || b.createdAt || ""));
        });
        ttsStop(true);
        S.tab = "review";
        S.openId = null;
        S.review = {
            active: true, completed: false, queue: list.map(function (c) { return c.id; }),
            initial: list.length, revealed: false, known: 0, again: 0,
            startedAt: Date.now(), finishedAt: 0, bookId: filterId
        };
        render();
        try { window.scrollTo(0, 0); } catch (e) { }
        return true;
    }

    function reviewAnswer(result) {
        var st = S.review;
        if (!st || !st.active) return;
        var cid = st.queue.shift();
        var card = findCard(cid);
        if (!card) {
            if (!st.queue.length) completeReview(st);
            render();
            return;
        }
        var know = result === "know";
        card.reviews = Math.max(0, Math.round(num(card.reviews, 0))) + 1;
        if (know) {
            card.known = Math.max(0, Math.round(num(card.known, 0))) + 1;
            st.known += 1;
        } else {
            card.again = Math.max(0, Math.round(num(card.again, 0))) + 1;
            st.again += 1;
            st.queue.push(cid);
        }
        card.lastResult = know ? "know" : "again";
        card.lastReviewedAt = new Date().toISOString();
        DB.review = normalizeReview(DB.review);
        DB.review.total += 1;
        if (know) DB.review.known += 1; else DB.review.again += 1;
        DB.review.lastAt = card.lastReviewedAt;
        st.revealed = false;
        var finished = !st.queue.length;
        if (finished) completeReview(st);
        else persistLocal();
        haptic();
        render();
        if (finished) toast("ПОВТОРЕНИЕ ЗАВЕРШЕНО");
    }

    function exitReview() {
        var st = S.review;
        st.active = false;
        st.completed = false;
        st.revealed = false;
        st.initial = 0;
        st.known = 0;
        st.again = 0;
        st.bookId = null;
        st.queue = [];
        ttsStop(true);
        render();
        try { window.scrollTo(0, 0); } catch (e) { }
    }

    /* -------------------------------------------------------- read aloud -- */

    var TTS = { key: null, text: "", label: "", speaking: false, run: 0 };

    function ttsSupported() {
        return typeof window !== "undefined" && !!window.speechSynthesis &&
            typeof window.SpeechSynthesisUtterance === "function";
    }

    function ttsPickVoice() {
        var voices = [];
        try { voices = window.speechSynthesis.getVoices() || []; } catch (e) { return null; }
        var ru = [];
        for (var i = 0; i < voices.length; i++) {
            var v = voices[i];
            if (!v || !v.lang) continue;
            var lang = String(v.lang).toLowerCase().replace("_", "-");
            if (lang === "ru-ru") ru.unshift(v);
            else if (lang.indexOf("ru") === 0) ru.push(v);
        }
        if (!ru.length) return null;
        for (var j = 0; j < ru.length; j++) { if (ru[j].localService) return ru[j]; }
        return ru[0];
    }

    function ttsChunks(text) {
        var clean = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
        if (!clean) return [];
        var parts = clean.match(/[^.!?…]+[.!?…]*\s*/g) || [clean];
        var chunks = [], cur = "";
        for (var i = 0; i < parts.length; i++) {
            var p = parts[i];
            while (p.length > 230) {
                if (cur) { chunks.push(cur); cur = ""; }
                chunks.push(p.slice(0, 230));
                p = p.slice(230);
            }
            if ((cur + p).length > 230 && cur) { chunks.push(cur); cur = p; }
            else cur += p;
        }
        if (cur.trim()) chunks.push(cur);
        return chunks.map(function (s) { return s.trim(); }).filter(function (s) { return !!s; });
    }

    function ttsSync() {
        var btns = document.querySelectorAll("[data-tts]");
        var ok = ttsSupported();
        for (var i = 0; i < btns.length; i++) {
            var b = btns[i];
            if (!b.classList) continue;
            var on = ok && TTS.speaking && TTS.key === b.getAttribute("data-tts");
            b.classList.toggle("on", !!on);
            b.classList.toggle("is-off", !ok);
            b.setAttribute("aria-pressed", on ? "true" : "false");
            if (!ok) b.setAttribute("title", "Озвучка недоступна в этом браузере");
            var lab = b.querySelector(".bk-tts-txt");
            var startLabel = b.getAttribute("data-tts-label") || "Слушать";
            var stopLabel = b.getAttribute("data-tts-stop-label") || "Остановить";
            if (lab) lab.textContent = on ? stopLabel : startLabel;
            b.setAttribute("aria-label", on ? stopLabel : startLabel);
        }
    }

    function ttsStop(quiet) {
        TTS.run += 1;
        var was = TTS.speaking;
        TTS.speaking = false; TTS.key = null; TTS.text = ""; TTS.label = "";
        if (ttsSupported()) { try { window.speechSynthesis.cancel(); } catch (e) { } }
        ttsSync();
        return was;
    }

    function ttsStopIfKey(key) {
        if (TTS.speaking && TTS.key === key) ttsStop(true);
    }

    function ttsToggle(key, text, label) {
        if (!ttsSupported()) { toast("ОЗВУЧКА НЕДОСТУПНА В ЭТОМ БРАУЗЕРЕ"); return false; }
        var clean = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
        if (!clean) { toast("НЕТ ТЕКСТА ДЛЯ ОЗВУЧКИ"); return false; }
        if (TTS.speaking && TTS.key === key) { ttsStop(true); return false; }
        ttsStop(true);
        var synth = window.speechSynthesis;
        var chunks = ttsChunks(clean);
        if (!chunks.length) { toast("НЕТ ТЕКСТА ДЛЯ ОЗВУЧКИ"); return false; }
        var voice = ttsPickVoice();
        TTS.run += 1;
        var run = TTS.run;
        TTS.key = key; TTS.text = clean; TTS.label = label || ""; TTS.speaking = true;

        function finish(err) {
            if (TTS.run !== run) return;
            var code = err && err.error ? String(err.error) : "";
            var failed = !!code && code !== "canceled" && code !== "interrupted";
            TTS.run += 1;
            TTS.speaking = false; TTS.key = null; TTS.text = ""; TTS.label = "";
            ttsSync();
            if (failed) {
                try { synth.cancel(); } catch (e) { }
                toast("ОЗВУЧКА НЕДОСТУПНА");
            }
        }

        function speakNext(idx) {
            if (TTS.run !== run) return;
            if (idx >= chunks.length) { finish(null); return; }
            try {
                var u = new window.SpeechSynthesisUtterance(chunks[idx]);
                u.lang = "ru-RU";
                if (voice) u.voice = voice;
                u.rate = 1; u.pitch = 1; u.volume = 1;
                u.onend = function () { if (TTS.run === run) speakNext(idx + 1); };
                u.onerror = function (ev) { finish(ev || { error: "error" }); };
                synth.speak(u);
            } catch (e) {
                finish({ error: "error" });
            }
        }

        ttsSync();
        try { window.setTimeout(function () { speakNext(0); }, 30); }
        catch (e) { speakNext(0); }
        return true;
    }

    function ttsToggleFromButton(btn) {
        if (!btn) return false;
        var key = btn.getAttribute("data-tts") || "";
        var text = btn.getAttribute("data-tts-text") || "";
        return ttsToggle(key, text, btn.getAttribute("data-tts-label") || "");
    }

    async function finishSession(bookId, pageEnd, minutes, startedAt) {
        var b = findBook(bookId);
        if (!b) return "";
        beginMutation(bookId);
        var snap = clone(DB);
        var cur = Math.round(num(b.currentPage, 0));
        var pe = pageEnd == null ? null : Math.round(num(pageEnd, 0));
        if (pe != null) {
            if (b.totalPages > 0) pe = clamp(pe, 0, b.totalPages);
            else pe = Math.max(0, pe);
        }
        var pages = 0;
        if (pe != null && pe > cur) {
            pages = pe - cur;
            b.currentPage = pe;
            b.updatedAt = new Date().toISOString();
        }
        var mins = Math.max(1, Math.round(num(minutes, 1)));
        pushLog(b, pages, mins, pe);
        if (!persistLocal()) {
            DB = snap;
            toast("НЕ УДАЛОСЬ СОХРАНИТЬ СЕССИЮ");
            render();
            return "";
        }
        if (pages > 0) haptic();
        markDirty();
        render();

        if (S.remote && !b.demo) {
            var res = await apiJson("/reading/sessions", {
                method: "POST",
                body: {
                    bookId: b.id,
                    pageEnd: pe == null ? cur : pe,
                    minutes: mins,
                    pages: pages,
                    startedAt: startedAt || undefined
                }
            });
            if (res && res.book) {
                var nb = normalizeBook(res.book);
                nb.demo = false;
                replaceBook(b.id, nb);
                persistLocal();
                render();
            }
        }
        var fresh = findBook(bookId);
        if (pages > 0) afterProgress(fresh);
        return mins + " мин · " + (pages > 0 ? pages + " " + plural(pages, ["страница", "страницы", "страниц"]) : "без страниц");
    }

    async function setGoal(target) {
        var t = clamp(Math.round(num(target, DB.goal.targetBooks)), 1, 999);
        var snap = clone(DB);
        DB.goal = { year: new Date().getFullYear(), targetBooks: t };
        if (!persistLocal()) {
            DB = snap;
            render();
            return null;
        }
        haptic();
        render();
        if (S.remote) {
            var res = await apiJson("/books/goal", { method: "PUT", body: { year: DB.goal.year, targetBooks: DB.goal.targetBooks } });
            if (res && res.goal) {
                DB.goal = normalizeGoal(res.goal);
                persistLocal();
                render();
            }
        }
        return DB.goal;
    }

    async function loadNotes(bookId) {
        if (S.notesLoaded[String(bookId)]) return;
        var b = findBook(bookId);
        if (!b || b.demo || !S.remote) {
            S.notesLoaded[String(bookId)] = true;
            return;
        }
        S.notesLoaded[String(bookId)] = true;
        var res = await apiJson("/books/" + encodeURIComponent(bookId) + "/notes");
        if (res && Array.isArray(res.notes)) {
            DB.notes = DB.notes.filter(function (n) { return !sameId(n.bookId, bookId); })
                .concat(res.notes.map(normalizeNote));
            persistLocal();
            if (S.openId != null && sameId(S.openId, bookId)) render();
        }
    }

    async function markDone(bookId, rating) {
        var b = findBook(bookId);
        if (!b) return null;
        return saveBook({
            title: b.title,
            author: b.author,
            coverUrl: b.coverUrl,
            category: b.category,
            status: "done",
            totalPages: b.totalPages,
            currentPage: b.totalPages,
            rating: rating,
            startedAt: b.startedAt,
            finishedAt: b.finishedAt || today()
        }, bookId);
    }

    var Store = {
        load: loadStore,
        saveBook: saveBook,
        deleteBook: deleteBook,
        setPage: setPage,
        addNote: addNote,
        deleteNote: deleteNote,
        finishSession: finishSession,
        setGoal: setGoal,
        loadNotes: loadNotes,
        markDone: markDone,
        addQuote: addQuote,
        deleteQuote: deleteQuote,
        addCard: addCard,
        deleteCard: deleteCard,
        startReview: startReview,
        reviewAnswer: reviewAnswer
    };

    /* ----------------------------------------------------------------- css -- */

    var CSS = [
        ".bk-root{--bk-amber:var(--u2-amber,#a63a24);--bk-amber-hi:var(--u2-amber-hi,#a63a24);--bk-amber-dim:var(--u2-amber-dim,#8f3520);",
        "--bk-text:var(--u2-text,#2c2822);--bk-muted:var(--u2-muted,#6b6357);--bk-panel:#f1ebe0;--bk-panel2:#f1ebe0;",
        "--bk-line:rgba(44,40,34,.08);--bk-line2:rgba(44,40,34,.16);--bk-radius:16px;--bk-ease:cubic-bezier(.22,.61,.36,1);",
        "--bk-sans:var(--u2-sans,'Segoe UI',system-ui,-apple-system,Roboto,sans-serif);--bk-mono:var(--u2-mono,'JetBrains Mono',ui-monospace,Consolas,monospace);",
        "font-family:var(--bk-sans);color:var(--bk-text);font-size:13px;line-height:1.55;letter-spacing:0;text-transform:none;",
        "-webkit-font-smoothing:antialiased;padding:2px 2px calc(128px + env(safe-area-inset-bottom,0px));max-width:100%;overflow-x:hidden;}",
        ".bk-root *{box-sizing:border-box;}",
        ".bk-root button{font-family:inherit;}",

        ".bk-top{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin:4px 2px 16px;}",
        ".bk-kicker{font-family:var(--bk-mono);font-size:8.5px;line-height:1.4;letter-spacing:.14em;text-transform:uppercase;color:var(--bk-amber-dim);}",
        ".bk-h1{margin:3px 0 0;font-size:30px;line-height:1.1;font-weight:650;letter-spacing:-.025em;color:var(--bk-text);}",
        ".bk-sub{margin-top:5px;font-size:11px;line-height:1.4;color:var(--bk-muted);}",
        ".bk-add{flex:none;width:44px;height:44px;border-radius:14px;border:1px solid rgba(166,58,36,.36);",
        "background:linear-gradient(180deg,rgba(166,58,36,.2),rgba(166,58,36,.08));color:var(--bk-amber-hi);",
        "font:400 24px/1 var(--bk-sans);display:flex;align-items:center;justify-content:center;cursor:pointer;",
        "box-shadow:0 8px 24px rgba(248,244,235,.35), inset 0 1px 0 rgba(28,26,22,.08);transition:transform .18s var(--bk-ease),background .18s;}",
        ".bk-add:hover{background:rgba(166,58,36,.24);}",
        ".bk-add:active{transform:scale(.94);}",

        ".bk-seg{display:grid;grid-template-columns:1fr 1fr;gap:3px;padding:4px;margin:0 0 14px;",
        "border:1px solid var(--bk-line);border-radius:13px;background:rgba(28,26,22,.022);}",
        ".bk-seg button{min-height:38px;border:0;border-radius:10px;background:transparent;color:var(--bk-muted);",
        "font:600 11px/1 var(--bk-mono);letter-spacing:.08em;text-transform:uppercase;cursor:pointer;transition:color .18s,background .18s;}",
        ".bk-seg button.on{color:var(--bk-amber-hi);background:linear-gradient(180deg,rgba(166,58,36,.16),rgba(166,58,36,.07));",
        "box-shadow:inset 0 0 0 1px rgba(166,58,36,.22);}",

        ".bk-demo{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 14px;padding:11px 13px;",
        "border:1px dashed rgba(166,58,36,.28);border-radius:14px;background:radial-gradient(120% 160% at 10% 0,rgba(166,58,36,.09),transparent 70%);}",
        ".bk-demo-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--bk-amber);box-shadow:0 0 12px rgba(166,58,36,.7);}",
        ".bk-demo-txt{flex:1;min-width:140px;display:flex;flex-direction:column;gap:1px;}",
        ".bk-demo-txt b{font:600 10px/1.4 var(--bk-mono);letter-spacing:.1em;text-transform:uppercase;color:var(--bk-amber-hi);}",
        ".bk-demo-txt span{font-size:10px;line-height:1.45;color:var(--bk-muted);}",
        ".bk-demo-acts{display:flex;gap:6px;flex-wrap:wrap;}",
        ".bk-demo-acts button{min-height:30px;padding:0 10px;border-radius:8px;border:1px solid rgba(166,58,36,.24);",
        "background:rgba(28,26,22,.03);color:var(--bk-amber);font:500 10px/1 var(--bk-sans);cursor:pointer;}",
        ".bk-demo-acts button:hover{background:rgba(166,58,36,.1);}",

        ".bk-hero{position:relative;overflow:hidden;display:flex;gap:14px;align-items:stretch;margin:0 0 16px;padding:15px;",
        "border:1px solid rgba(166,58,36,.18);border-radius:20px;",
        "background:radial-gradient(120% 110% at 88% -20%,rgba(166,58,36,.14),transparent 60%),linear-gradient(180deg,#f1ebe0,#f1ebe0);",
        "box-shadow:0 20px 55px rgba(248,244,235,.42), inset 0 1px 0 rgba(28,26,22,.045);}",
        ".bk-hero::after{content:'';position:absolute;inset:0;pointer-events:none;",
        "background:linear-gradient(180deg,transparent 0,rgba(28,26,22,.018) 100%);}",
        ".bk-hero-cover{flex:none;z-index:1;cursor:pointer;}",
        ".bk-hero-body{flex:1;min-width:0;display:flex;flex-direction:column;z-index:1;}",
        ".bk-hero-k{font:600 8.5px/1.4 var(--bk-mono);letter-spacing:.14em;text-transform:uppercase;color:var(--bk-amber);}",
        ".bk-hero-title{margin:4px 0 2px;font-size:19px;line-height:1.22;font-weight:650;letter-spacing:-.015em;color:var(--bk-text);",
        "display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}",
        ".bk-hero-author{font-size:10.5px;line-height:1.4;color:var(--bk-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
        ".bk-progress{margin-top:11px;}",
        ".bk-bar{height:8px;border-radius:99px;background:rgba(28,26,22,.07);overflow:hidden;box-shadow:inset 0 1px 2px rgba(248,244,235,.4);}",
        ".bk-bar i{display:block;height:100%;border-radius:99px;transform-origin:left center;",
        "background:linear-gradient(90deg,#8f3520,var(--bk-amber) 70%,var(--bk-amber-hi));",
        "box-shadow:0 0 14px rgba(166,58,36,.35);animation:bk-grow .7s var(--bk-ease) both;}",
        ".bk-progress-meta{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-top:6px;}",
        ".bk-pct{font:600 17px/1 var(--bk-mono);color:var(--bk-amber-hi);letter-spacing:-.01em;}",
        ".bk-pages{font-size:10px;line-height:1.3;color:var(--bk-muted);text-align:right;}",
        ".bk-eta{margin-top:8px;font-size:9.5px;line-height:1.45;color:var(--bk-muted);}",
        ".bk-eta b{color:var(--bk-amber);font-weight:500;}",
        ".bk-hero-actions{display:flex;flex-wrap:wrap;gap:7px;margin-top:11px;align-items:center;}",

        ".bk-btn{min-height:38px;padding:0 14px;border-radius:10px;border:1px solid var(--bk-line2);",
        "background:rgba(28,26,22,.035);color:var(--bk-text);font:500 12px/1 var(--bk-sans);",
        "display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;white-space:nowrap;",
        "transition:background .18s var(--bk-ease),border-color .18s,transform .12s,color .18s;}",
        ".bk-btn:hover{background:rgba(166,58,36,.08);border-color:rgba(166,58,36,.32);}",
        ".bk-btn:active{transform:scale(.975);}",
        ".bk-btn:disabled{opacity:.4;pointer-events:none;}",
        ".bk-btn-amber{border-color:rgba(166,58,36,.4);color:var(--bk-amber-hi);",
        "background:linear-gradient(180deg,rgba(166,58,36,.22),rgba(166,58,36,.1));font-weight:600;}",
        ".bk-btn-amber:hover{background:rgba(166,58,36,.24);}",
        ".bk-btn-danger{color:#a04336;border-color:rgba(140,62,52,.34);background:rgba(140,62,52,.08);}",
        ".bk-btn-sm{min-height:31px;padding:0 10px;font-size:10.5px;border-radius:8px;}",
        ".bk-pageform{display:flex;gap:5px;align-items:center;margin-left:auto;}",
        ".bk-pageform input{width:74px;min-height:36px;padding:0 9px;border-radius:9px;border:1px solid var(--bk-line2);",
        "background:#f1ebe0;color:var(--bk-text);font:500 12px/1 var(--bk-mono);outline:none;text-align:center;}",
        ".bk-pageform input:focus{border-color:rgba(166,58,36,.5);}",

        ".bk-chips{display:flex;gap:7px;overflow-x:auto;margin:0 -2px 14px;padding:2px;scrollbar-width:none;}",
        ".bk-chips::-webkit-scrollbar{display:none;}",
        ".bk-chip{flex:none;min-height:34px;padding:0 13px;border-radius:999px;border:1px solid var(--bk-line);",
        "background:transparent;color:var(--bk-muted);font:500 11.5px/1 var(--bk-sans);cursor:pointer;",
        "display:inline-flex;align-items:center;gap:6px;transition:color .18s,border-color .18s,background .18s;}",
        ".bk-chip b{font:600 9px/1 var(--bk-mono);opacity:.6;}",
        ".bk-chip.on{color:var(--bk-amber-hi);border-color:rgba(166,58,36,.36);background:rgba(166,58,36,.1);}",
        ".bk-chip.on b{opacity:.9;color:var(--bk-amber);}",

        ".bk-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px;}",
        "@media(min-width:680px){.bk-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;}}",
        ".bk-card{position:relative;display:flex;flex-direction:column;min-width:0;overflow:hidden;cursor:pointer;",
        "border:1px solid var(--bk-line);border-radius:16px;background:linear-gradient(180deg,#f1ebe0,#f1ebe0);",
        "box-shadow:0 10px 28px rgba(248,244,235,.28);transition:transform .22s var(--bk-ease),border-color .22s,box-shadow .22s;outline:none;}",
        ".bk-card:hover,.bk-card:focus-visible{transform:translateY(-2px);border-color:rgba(166,58,36,.3);",
        "box-shadow:0 16px 36px rgba(248,244,235,.4);}",
        ".bk-card-body{display:flex;flex-direction:column;gap:3px;padding:10px 10px 12px;flex:1;min-width:0;}",
        ".bk-card-title{font-size:12.5px;line-height:1.36;font-weight:600;color:var(--bk-text);",
        "display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.72em;}",
        ".bk-card-author{font-size:10px;line-height:1.35;color:var(--bk-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
        ".bk-card-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:auto;padding-top:7px;}",
        ".bk-mini{height:4px;border-radius:99px;background:rgba(28,26,22,.07);overflow:hidden;margin-top:7px;}",
        ".bk-mini i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#8f3520,var(--bk-amber));transform-origin:left;animation:bk-grow .6s var(--bk-ease) both;}",
        ".bk-card-pages{margin-top:5px;font:500 9px/1.2 var(--bk-mono);letter-spacing:.03em;color:var(--bk-muted);}",

        ".bk-cover{position:relative;overflow:hidden;flex:none;border-radius:10px;background:#f1ebe0;",
        "border:1px solid rgba(28,26,22,.09);box-shadow:0 12px 26px rgba(248,244,235,.42);isolation:isolate;}",
        ".bk-cover--hero{width:88px;aspect-ratio:3/4;}",
        ".bk-cover--detail{width:104px;aspect-ratio:3/4;}",
        ".bk-cover--card{width:100%;aspect-ratio:4/5;border:0;border-radius:0;border-bottom:1px solid rgba(28,26,22,.06);box-shadow:none;}",
        ".bk-cover-art{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;z-index:1;}",
        ".bk-cover-art::before{content:'';position:absolute;inset:0;background:linear-gradient(155deg,rgba(28,26,22,.09),transparent 45%,rgba(248,244,235,.35));}",
        ".bk-cover-art::after{content:'';position:absolute;inset:0;opacity:.22;",
        "background-image:linear-gradient(rgba(28,26,22,.06) 1px,transparent 1px),linear-gradient(90deg,rgba(28,26,22,.05) 1px,transparent 1px);",
        "background-size:13px 13px;}",
        ".bk-cover-art span{position:relative;z-index:2;font:600 19px/1 var(--bk-mono);letter-spacing:.06em;",
        "color:rgba(166,58,36,.82);text-shadow:0 2px 14px rgba(248,244,235,.55);}",
        ".bk-cover--card .bk-cover-art span{font-size:clamp(20px,7vw,30px);}",
        ".bk-cover img{position:absolute;inset:0;z-index:3;width:100%;height:100%;object-fit:cover;}",
        ".bk-pill{position:absolute;z-index:4;top:7px;left:7px;padding:3px 7px;border-radius:999px;",
        "font:600 8px/1.4 var(--bk-mono);letter-spacing:.06em;text-transform:uppercase;",
        "background:rgba(248,244,235,.68);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);",
        "border:1px solid rgba(28,26,22,.14);color:var(--bk-text);}",
        ".bk-pill--reading{color:var(--bk-amber-hi);border-color:rgba(166,58,36,.36);}",
        ".bk-pill--done{color:#486a53;border-color:rgba(62,94,74,.34);}",
        ".bk-pill--dropped{color:#a04336;border-color:rgba(140,62,52,.28);}",

        ".bk-tag{display:inline-flex;align-items:center;max-width:100%;padding:3px 7px;border-radius:999px;",
        "border:1px solid rgba(166,58,36,.16);background:rgba(166,58,36,.05);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;",
        "font:500 8px/1.3 var(--bk-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--bk-amber-dim);}",
        ".bk-stars{display:inline-flex;gap:1px;font-size:10px;line-height:1;letter-spacing:0;color:rgba(44,40,34,.15);white-space:nowrap;}",
        ".bk-stars .on{color:var(--bk-amber);text-shadow:0 0 8px rgba(166,58,36,.35);}",
        ".bk-stars--lg{font-size:15px;gap:2px;}",

        ".bk-empty{display:flex;flex-direction:column;align-items:center;gap:10px;margin:8px 0 0;padding:28px 18px;text-align:center;",
        "border:1px dashed rgba(166,58,36,.2);border-radius:18px;background:radial-gradient(130% 130% at 50% 0,rgba(166,58,36,.06),transparent 70%);}",
        ".bk-empty-art{width:56px;height:56px;display:flex;align-items:center;justify-content:center;color:var(--bk-amber-dim);}",
        ".bk-empty-art svg{width:52px;height:52px;display:block;}",
        ".bk-empty b{display:block;font-size:14px;font-weight:600;color:var(--bk-text);}",
        ".bk-empty p{margin:5px 0 0;max-width:260px;font-size:11.5px;line-height:1.55;color:var(--bk-muted);}",
        ".bk-empty-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:4px;}",

        ".bk-detail-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:2px 0 14px;}",
        ".bk-back{display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:0 10px 0 6px;border:0;border-radius:9px;",
        "background:transparent;color:var(--bk-muted);font:500 11.5px/1 var(--bk-sans);cursor:pointer;transition:color .18s,background .18s;}",
        ".bk-back:hover{color:var(--bk-amber);background:rgba(28,26,22,.03);}",
        ".bk-detail-hero{display:flex;gap:14px;margin:0 0 15px;}",
        ".bk-detail-info{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;}",
        ".bk-detail-title{margin:5px 0 3px;font-size:22px;line-height:1.18;font-weight:650;letter-spacing:-.02em;color:var(--bk-text);}",
        ".bk-detail-author{font-size:11.5px;line-height:1.4;color:var(--bk-muted);}",
        ".bk-detail-tags{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;}",

        ".bk-panel{position:relative;margin:0 0 14px;padding:14px;border:1px solid var(--bk-line);border-radius:var(--bk-radius);",
        "background:linear-gradient(180deg,rgba(28,26,22,.018),rgba(28,26,22,0) 120px),var(--bk-panel);",
        "box-shadow:0 10px 30px rgba(248,244,235,.3);}",
        ".bk-sec-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 12px;",
        "font:600 9px/1.4 var(--bk-mono);letter-spacing:.11em;text-transform:uppercase;color:var(--bk-muted);}",
        ".bk-sec-head > span:last-child{font-weight:400;letter-spacing:.06em;color:rgba(107,99,87,.8);}",
        ".bk-progress-big{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;margin-bottom:9px;}",
        ".bk-progress-big .bk-pct{font-size:27px;}",
        ".bk-progress-big .bk-pages{font-size:11px;}",

        ".bk-field{display:flex;flex-direction:column;gap:5px;margin:0 0 10px;min-width:0;}",
        ".bk-label{font:600 8.5px/1.4 var(--bk-mono);letter-spacing:.1em;text-transform:uppercase;color:var(--bk-muted);}",
        ".bk-input,.bk-textarea{width:100%;min-height:40px;padding:9px 11px;border-radius:10px;border:1px solid var(--bk-line);",
        "background:#f1ebe0;color:var(--bk-text);font:400 12.5px/1.45 var(--bk-sans);outline:none;",
        "transition:border-color .18s,box-shadow .18s;}",
        ".bk-textarea{min-height:84px;resize:vertical;}",
        ".bk-input:focus,.bk-textarea:focus{border-color:rgba(166,58,36,.48);box-shadow:0 0 0 3px rgba(166,58,36,.08);}",
        ".bk-input::placeholder,.bk-textarea::placeholder{color:rgba(107,99,87,.62);}",
        ".bk-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;}",
        ".bk-form-actions{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:14px;}",
        ".bk-form-actions .bk-btn-danger{margin-right:auto;}",

        ".bk-noteform{margin-bottom:12px;}",
        ".bk-noteform-row{display:flex;gap:8px;align-items:center;margin-top:8px;}",
        ".bk-noteform-row .bk-input{width:96px;min-height:38px;flex:none;}",
        ".bk-noteform-row .bk-btn{flex:1;}",
        ".bk-notes{display:flex;flex-direction:column;gap:8px;}",
        ".bk-note{padding:10px 11px;border:1px solid var(--bk-line);border-radius:11px;background:var(--bk-panel2);}",
        ".bk-note-top{display:flex;align-items:center;gap:8px;margin-bottom:5px;}",
        ".bk-note-page{font:600 8.5px/1.4 var(--bk-mono);letter-spacing:.06em;text-transform:uppercase;color:var(--bk-amber);",
        "border:1px solid rgba(166,58,36,.2);background:rgba(166,58,36,.06);padding:2px 7px;border-radius:999px;}",
        ".bk-note-date{margin-left:auto;font:400 8.5px/1 var(--bk-mono);color:rgba(107,99,87,.7);}",
        ".bk-note-del{flex:none;width:24px;height:24px;display:flex;align-items:center;justify-content:center;border:0;border-radius:7px;",
        "background:transparent;color:rgba(107,99,87,.65);font:400 16px/1 var(--bk-sans);cursor:pointer;}",
        ".bk-note-del:hover{color:#a04336;background:rgba(140,62,52,.1);}",
        ".bk-note-text{font-size:11.5px;line-height:1.6;color:rgba(44,40,34,.9);white-space:pre-wrap;word-break:break-word;}",
        ".bk-notes-empty{padding:10px 2px 2px;font-size:10.5px;line-height:1.55;color:var(--bk-muted);}",

        ".bk-timer-screen{margin:0 0 11px;padding:16px 14px;border-radius:12px;border:1px solid rgba(166,58,36,.13);",
        "background:radial-gradient(120% 140% at 50% 0,rgba(166,58,36,.06),transparent 70%),#f8f4eb;",
        "box-shadow:inset 0 2px 14px rgba(248,244,235,.6);text-align:center;}",
        ".bk-timer-time{font:500 34px/1 var(--bk-mono);letter-spacing:.08em;color:var(--bk-amber-hi);",
        "text-shadow:0 0 22px rgba(166,58,36,.18);font-variant-numeric:tabular-nums;}",
        ".bk-timer-sub{margin-top:6px;font-size:9.5px;line-height:1.4;color:var(--bk-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
        ".bk-timer-actions{display:flex;gap:8px;flex-wrap:wrap;}",
        ".bk-timer-actions .bk-btn{flex:1;}",
        ".bk-live{display:inline-flex;align-items:center;gap:5px;font:500 8px/1.4 var(--bk-mono);letter-spacing:.08em;color:var(--bk-muted);}",
        ".bk-live i{width:5px;height:5px;border-radius:50%;background:rgba(107,99,87,.7);}",
        ".bk-live.on{color:var(--bk-amber);}",
        ".bk-live.on i{background:var(--bk-amber);box-shadow:0 0 9px rgba(166,58,36,.8);animation:bk-pulse 1.6s ease-in-out infinite;}",
        ".bk-lastsum{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;padding-top:9px;",
        "border-top:1px solid var(--bk-line);font-size:9.5px;color:var(--bk-muted);}",
        ".bk-lastsum b{font:500 10px/1.4 var(--bk-mono);color:var(--bk-amber);}",

        ".bk-kpis{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 0 14px;}",
        ".bk-kpi{display:flex;flex-direction:column;gap:5px;min-height:96px;padding:13px;border:1px solid var(--bk-line);",
        "border-radius:14px;background:linear-gradient(180deg,rgba(28,26,22,.02),rgba(28,26,22,0) 90px),var(--bk-panel2);}",
        ".bk-kpi-k{font:600 8.5px/1.4 var(--bk-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--bk-muted);}",
        ".bk-kpi-v{margin-top:2px;font:600 23px/1.12 var(--bk-mono);letter-spacing:-.01em;color:var(--bk-amber-hi);}",
        ".bk-kpi-v small{font-size:10px;font-weight:400;letter-spacing:.02em;color:var(--bk-muted);}",
        ".bk-kpi-n{margin-top:auto;font-size:9.5px;line-height:1.45;color:rgba(107,99,87,.92);}",
        ".bk-kpi-n b{color:var(--bk-amber);font-weight:500;}",

        ".bk-goal{display:flex;align-items:center;gap:16px;}",
        ".bk-ring-wrap{position:relative;flex:none;width:108px;height:108px;}",
        ".bk-ring-wrap svg{width:108px;height:108px;transform:rotate(-90deg);display:block;}",
        ".bk-ring-track{fill:none;stroke:rgba(28,26,22,.07);stroke-width:8;}",
        ".bk-ring-val{fill:none;stroke:url(#bk-ring-grad);stroke-width:8;stroke-linecap:round;",
        "stroke-dasharray:289.03;stroke-dashoffset:289.03;transition:stroke-dashoffset 1s var(--bk-ease);}",
        ".bk-ring-c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;}",
        ".bk-ring-c b{font:600 22px/1 var(--bk-mono);color:var(--bk-amber-hi);}",
        ".bk-ring-c span{font:500 8.5px/1.2 var(--bk-mono);letter-spacing:.05em;color:var(--bk-muted);}",
        ".bk-goal-body{flex:1;min-width:0;}",
        ".bk-goal-title{margin:4px 0 3px;font-size:15px;line-height:1.3;font-weight:600;color:var(--bk-text);}",
        ".bk-goal-note{margin:0 0 10px;font-size:10px;line-height:1.5;color:var(--bk-muted);}",

        ".bk-chart-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;}",
        ".bk-chart-head .bk-sec-head{margin:0;flex:1;}",
        ".bk-range{display:flex;gap:2px;padding:2px;border:1px solid var(--bk-line);border-radius:9px;background:rgba(28,26,22,.02);}",
        ".bk-range button{min-width:34px;height:26px;border:0;border-radius:7px;background:transparent;color:var(--bk-muted);",
        "font:600 9.5px/1 var(--bk-mono);cursor:pointer;}",
        ".bk-range button.on{background:rgba(166,58,36,.14);color:var(--bk-amber-hi);}",
        ".bk-chart-wrap{position:relative;width:100%;}",
        ".bk-chart{display:block;width:100%;height:auto;overflow:visible;}",
        ".bk-chart .bk-bar-rect{fill:url(#bk-bar-grad);transform-box:fill-box;transform-origin:50% 100%;animation:bk-bar-in .55s var(--bk-ease) both;}",
        ".bk-chart .bk-bar-rect.zero{fill:rgba(44,40,34,.13);}",
        ".bk-chart .bk-grid-line{stroke:rgba(44,40,34,.07);stroke-width:1;stroke-dasharray:2 4;}",
        ".bk-chart .bk-axis{fill:rgba(107,99,87,.8);font-family:var(--bk-mono);font-size:7.5px;letter-spacing:.02em;}",
        ".bk-chart .bk-hit{fill:transparent;cursor:pointer;}",
        ".bk-chart .bk-hit:hover + .bk-bar-rect,.bk-chart .bk-hit:focus + .bk-bar-rect{filter:brightness(1.25);}",
        ".bk-chart-tip{position:absolute;z-index:5;transform:translate(-50%,-125%);pointer-events:none;",
        "padding:6px 9px;border-radius:9px;border:1px solid rgba(166,58,36,.3);background:#f8f4eb;",
        "box-shadow:0 10px 26px rgba(248,244,235,.5);white-space:nowrap;display:flex;flex-direction:column;gap:1px;align-items:center;}",
        ".bk-chart-tip b{font:600 10px/1.3 var(--bk-mono);color:var(--bk-amber-hi);}",
        ".bk-chart-tip span{font:400 8px/1.3 var(--bk-mono);color:var(--bk-muted);}",
        ".bk-chart-tip[hidden]{display:none;}",

        ".bk-cats{display:flex;flex-direction:column;gap:11px;}",
        ".bk-cat-top{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:5px;}",
        ".bk-cat-name{font-size:11px;line-height:1.4;color:var(--bk-text);}",
        ".bk-cat-val{font:500 8.5px/1.3 var(--bk-mono);color:var(--bk-muted);white-space:nowrap;}",
        ".bk-cat-val b{color:var(--bk-amber);font-weight:600;}",
        ".bk-cat-bar{height:6px;border-radius:99px;background:rgba(28,26,22,.06);overflow:hidden;}",
        ".bk-cat-bar i{display:block;height:100%;border-radius:99px;transform-origin:left;",
        "background:linear-gradient(90deg,rgba(143,53,32,.85),var(--bk-amber));animation:bk-grow .7s var(--bk-ease) both;}",
        ".bk-empty-mini{padding:12px 2px;font-size:10.5px;line-height:1.55;color:var(--bk-muted);}",

        ".bk-skel{border-radius:14px;background:linear-gradient(100deg,rgba(28,26,22,.025) 30%,rgba(28,26,22,.055) 50%,rgba(28,26,22,.025) 70%);",
        "background-size:220% 100%;animation:bk-shimmer 1.3s linear infinite;}",
        ".bk-skel-hero{height:190px;margin:0 0 14px;border-radius:20px;}",
        ".bk-skel-card{height:220px;border-radius:16px;}",
        ".bk-skel-grid{display:grid;grid-template-columns:1fr 1fr;gap:11px;}",

        ".bk-anim{animation:bk-in .32s var(--bk-ease) both;}",
        ".bk-grid .bk-card:nth-child(2){animation-delay:.035s;}",
        ".bk-grid .bk-card:nth-child(3){animation-delay:.07s;}",
        ".bk-grid .bk-card:nth-child(4){animation-delay:.105s;}",
        ".bk-grid .bk-card:nth-child(5){animation-delay:.14s;}",
        ".bk-grid .bk-card:nth-child(6){animation-delay:.175s;}",

        /* modal */
        ".bk-modal{position:fixed;inset:0;z-index:430;display:flex;align-items:flex-end;justify-content:center;",
        "background:rgba(248,244,235,.72);backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px);opacity:0;transition:opacity .2s ease;}",
        ".bk-modal.open{opacity:1;}",
        ".bk-modal-panel{width:100%;max-width:460px;max-height:89vh;overflow:auto;padding:18px 18px calc(18px + env(safe-area-inset-bottom,0px));",
        "border:1px solid rgba(44,40,34,.14);border-radius:22px 22px 0 0;",
        "background:linear-gradient(180deg,rgba(28,26,22,.04),rgba(28,26,22,0) 140px),#f1ebe0;",
        "box-shadow:0 -24px 70px rgba(248,244,235,.55);transform:translateY(20px);transition:transform .28s var(--bk-ease);",
        "font-family:var(--bk-sans);color:var(--bk-text);}",
        ".bk-modal.open .bk-modal-panel{transform:none;}",
        "@media(min-width:560px){.bk-modal{align-items:center;padding:18px;}.bk-modal-panel{border-radius:22px;}}",
        "body.bk-modal-open{overflow:hidden;}",
        ".bk-modal-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:14px;}",
        ".bk-modal-title{margin-top:3px;font-size:19px;line-height:1.25;font-weight:650;letter-spacing:-.015em;}",
        ".bk-x{flex:none;width:34px;height:34px;border:1px solid var(--bk-line);border-radius:10px;background:transparent;",
        "color:var(--bk-muted);font:300 20px/1 var(--bk-sans);cursor:pointer;}",
        ".bk-x:hover{color:var(--bk-text);background:rgba(28,26,22,.04);}",
        ".bk-modal .bk-field{margin-bottom:11px;}",
        ".bk-modal .bk-input,.bk-modal .bk-textarea{font-size:13px;}",
        ".bk-modal-text{font-size:11.5px;line-height:1.6;color:var(--bk-muted);margin:0 0 13px;}",
        ".bk-modal-actions{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:16px;}",
        ".bk-modal-actions .bk-btn{flex:1;min-width:120px;}",
        ".bk-rate{display:flex;align-items:center;gap:2px;}",
        ".bk-rate button{width:32px;height:32px;border:0;background:transparent;color:rgba(44,40,34,.18);",
        "font-size:22px;line-height:1;cursor:pointer;transition:color .15s,transform .15s;padding:0;}",
        ".bk-rate button.on{color:var(--bk-amber);text-shadow:0 0 12px rgba(166,58,36,.45);}",
        ".bk-rate button:hover{transform:scale(1.12);}",
        ".bk-rate-clear{width:auto!important;height:26px!important;margin-left:6px;padding:0 9px!important;border-radius:8px;",
        "border:1px solid var(--bk-line)!important;color:var(--bk-muted)!important;font:400 9.5px/1 var(--bk-sans)!important;}",
        ".bk-finish-mins{display:flex;align-items:baseline;gap:8px;margin:0 0 12px;padding:14px;border:1px solid rgba(166,58,36,.16);",
        "border-radius:12px;background:rgba(166,58,36,.05);}",
        ".bk-finish-mins b{font:600 28px/1 var(--bk-mono);color:var(--bk-amber-hi);}",
        ".bk-finish-mins span{font-size:10px;color:var(--bk-muted);}",
        ".bk-done-pct{font:600 40px/1 var(--bk-mono);color:var(--bk-amber-hi);letter-spacing:-.02em;text-align:center;margin:2px 0 4px;}",
        ".bk-done-sub{text-align:center;font-size:10.5px;color:var(--bk-muted);margin-bottom:16px;}",

        "@keyframes bk-in{from{opacity:0;transform:translateY(7px);}to{opacity:1;transform:none;}}",
        "@keyframes bk-grow{from{transform:scaleX(0);}to{transform:scaleX(1);}}",
        "@keyframes bk-bar-in{from{transform:scaleY(0);}to{transform:scaleY(1);}}",
        "@keyframes bk-pulse{0%,100%{opacity:1;}50%{opacity:.35;}}",
        "@keyframes bk-shimmer{from{background-position:130% 0;}to{background-position:-60% 0;}}",
        "@media (prefers-reduced-motion:reduce){",
        ".bk-root *, .bk-root *::before, .bk-root *::after, .bk-modal *{animation:none!important;transition:none!important;}",
        "}",

        "@media (max-width:430px){",
        ".bk-hero-actions{display:grid;grid-template-columns:1fr 1fr;gap:7px;}",
        ".bk-hero-actions .bk-pageform{grid-column:1/-1;width:100%;margin-left:0;}",
        ".bk-pageform input{flex:1;width:auto;}",
        ".bk-chips{flex-wrap:wrap;overflow:visible;margin-left:0;margin-right:0;}",
        "}",
        "@media (max-width:380px){",
        ".bk-root{padding-left:1px;padding-right:1px;}",
        ".bk-h1{font-size:27px;}",
        ".bk-hero{gap:11px;padding:13px;}",
        ".bk-cover--hero{width:76px;}",
        ".bk-cover--detail{width:88px;}",
        ".bk-hero-title{font-size:17px;}",
        ".bk-hero-actions .bk-pageform{width:100%;margin-left:0;}",
        ".bk-pageform input{flex:1;width:auto;}",
        ".bk-kpis{gap:8px;}",
        ".bk-kpi{padding:11px;min-height:90px;}",
        ".bk-kpi-v{font-size:20px;}",
        ".bk-goal{gap:12px;}",
        ".bk-ring-wrap,.bk-ring-wrap svg{width:92px;height:92px;}",
        ".bk-ring-c b{font-size:19px;}",
        ".bk-detail-title{font-size:19px;}",
        ".bk-card-title{font-size:11.5px;}",
        "}",
        ".bk-top-acts{display:flex;align-items:center;gap:8px;flex:none;}",
        ".bk-add--file{background:rgba(28,26,22,.03);color:var(--bk-amber);}",
        ".bk-add--file svg{width:19px;height:19px;}",
        ".bk-file-row{display:flex;align-items:center;gap:11px;}",
        ".bk-file-ico{flex:none;width:42px;height:52px;border-radius:8px;border:1px solid var(--bk-line2);background:linear-gradient(180deg,#e9e2d5,#f1ebe0);display:flex;align-items:center;justify-content:center;color:var(--bk-amber);}",
        ".bk-file-ico svg{width:22px;height:26px;}",
        ".bk-file-meta{min-width:0;display:flex;flex-direction:column;gap:3px;}",
        ".bk-file-meta b{font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
        ".bk-file-meta span{font:500 9.5px/1.3 var(--bk-mono);color:var(--bk-muted);}",
        ".bk-file-badge{font:600 8.5px/1 var(--bk-mono);letter-spacing:.1em;padding:4px 7px;border-radius:6px;border:1px solid rgba(166,58,36,.32);color:var(--bk-amber-hi);}",
        ".bk-file-note{margin-top:9px;font-size:9px;line-height:1.5;color:rgba(107,99,87,.72);}",
        ".bk-file-acts{display:flex;gap:8px;margin-top:11px;}",
        ".bk-file-acts .bk-btn{flex:1;min-width:0;}",
        ".bk-file-empty{font-size:11px;line-height:1.55;color:var(--bk-muted);margin-bottom:11px;}",
        ".bk-btn-block{width:100%;}",
        ".bk-tempo-line{margin-top:9px;font-size:9.5px;line-height:1.5;color:var(--bk-muted);}",
        ".bk-tempo-line b{font:600 11px/1.3 var(--bk-mono);color:var(--bk-amber-hi);}",
        ".bk-tempo-line.is-muted{font-size:9px;color:rgba(107,99,87,.7);}",
        ".bk-tempo-xs{font:500 8.5px/1 var(--bk-mono);color:var(--bk-amber-dim);letter-spacing:.02em;white-space:nowrap;}",
        ".bk-card-pages{display:flex;align-items:baseline;justify-content:space-between;gap:6px;}",
        ".bk-tempo-panel .bk-tempo-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:1px;border:1px solid var(--bk-line);border-radius:12px;overflow:hidden;background:var(--bk-line);}",
        ".bk-tempo-cell{padding:11px 8px;background:var(--bk-panel2);display:flex;flex-direction:column;gap:4px;align-items:center;text-align:center;}",
        ".bk-tempo-cell b{font:600 17px/1 var(--bk-mono);color:var(--bk-amber-hi);}",
        ".bk-tempo-cell span{font:500 8px/1.2 var(--bk-mono);letter-spacing:.05em;text-transform:uppercase;color:var(--bk-muted);}",
        ".bk-tempo-note{margin-top:10px;font-size:9px;line-height:1.55;color:rgba(107,99,87,.78);}",
        ".bk-reader,.bk-modal,.bk-rd-busy{--bk-amber:var(--u2-amber,#a63a24);--bk-amber-hi:var(--u2-amber-hi,#a63a24);--bk-amber-dim:var(--u2-amber-dim,#8f3520);--bk-text:var(--u2-text,#2c2822);--bk-muted:var(--u2-muted,#6b6357);--bk-panel:#f1ebe0;--bk-panel2:#f1ebe0;--bk-line:rgba(44,40,34,.08);--bk-line2:rgba(44,40,34,.16);--bk-radius:16px;--bk-ease:cubic-bezier(.22,.61,.36,1);--bk-sans:var(--u2-sans,'Segoe UI',system-ui,-apple-system,Roboto,sans-serif);--bk-mono:var(--u2-mono,'JetBrains Mono',ui-monospace,Consolas,monospace);}",
        ".bk-reader{position:fixed;inset:0;z-index:400;display:flex;flex-direction:column;background:radial-gradient(120% 80% at 50% 0%,#f1ebe0 0%,#f8f4eb 62%,#f8f4eb 100%);opacity:0;transform:translateY(14px);transition:opacity .3s var(--bk-ease),transform .3s var(--bk-ease);}",
        ".bk-reader.open{opacity:1;transform:none;}",
        "body.bk-reader-open{overflow:hidden;}",
        ".bk-rd-top{flex:none;display:flex;align-items:center;gap:9px;padding:calc(10px + env(safe-area-inset-top)) 14px 9px;border-bottom:1px solid var(--bk-line);}",
        ".bk-rd-back{flex:none;display:inline-flex;align-items:center;gap:5px;height:36px;padding:0 11px 0 8px;border:1px solid var(--bk-line);border-radius:10px;background:rgba(28,26,22,.03);color:var(--bk-text);font:500 11px/1 var(--bk-sans);cursor:pointer;}",
        ".bk-rd-back svg{width:17px;height:17px;color:var(--bk-amber);}",
        ".bk-rd-back:active{background:rgba(28,26,22,.07);}",
        ".bk-rd-meta{min-width:0;flex:1;}",
        ".bk-rd-title{font-size:12.5px;line-height:1.3;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
        ".bk-rd-sub{margin-top:2px;font:400 8.5px/1.35 var(--bk-mono);letter-spacing:.03em;color:var(--bk-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
        ".bk-rd-badge{flex:none;font:600 8px/1 var(--bk-mono);letter-spacing:.1em;padding:5px 7px;border-radius:6px;border:1px solid rgba(166,58,36,.32);color:var(--bk-amber-hi);}",
        ".bk-rd-stage{position:relative;flex:1;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden;}",
        ".bk-rd-canvas{display:block;max-width:100%;max-height:100%;background:#1c1a16;border-radius:4px;box-shadow:0 18px 44px rgba(248,244,235,.6);}",
        ".bk-rd-canvas[hidden],.bk-rd-textpage[hidden]{display:none;}",
        ".bk-rd-pagebody{font-family:var(--bk-sans);font-size:16.5px;line-height:1.62;color:#2c2822;letter-spacing:0;text-transform:none;text-align:left;overflow-wrap:break-word;}",
        ".bk-rd-pagebody p{margin:0 0 .72em;}",
        ".bk-rd-pagebody p:last-child{margin-bottom:0;}",
        ".bk-rd-pagebody .bk-rd-h{margin:.1em 0 .55em;font:600 20px/1.25 var(--bk-sans);letter-spacing:-.01em;color:var(--bk-amber,#a63a24);}",
        ".bk-rd-gap{height:10px;}",
        ".bk-rd-measure{position:fixed;left:-100000px;top:0;visibility:hidden;padding:0!important;overflow:hidden;pointer-events:none;}",
        ".bk-rd-textpage{width:100%;height:100%;padding:18px 22px 26px;overflow:hidden;border:1px solid var(--bk-line);border-radius:14px;background:linear-gradient(180deg,rgba(28,26,22,.02),rgba(28,26,22,0) 160px),var(--bk-panel);box-shadow:0 18px 44px rgba(248,244,235,.45);}",
        ".bk-rd-loading{position:absolute;inset:0;display:none;align-items:center;justify-content:center;pointer-events:none;}",
        ".bk-rd-loading.on{display:flex;}",
        ".bk-rd-spin{width:26px;height:26px;border-radius:50%;border:2px solid rgba(166,58,36,.22);border-top-color:var(--bk-amber);animation:bk-rd-spin .8s linear infinite;display:inline-block;}",
        "@keyframes bk-rd-spin{to{transform:rotate(360deg);}}",
        ".bk-rd-bottom{flex:none;padding:8px 16px calc(12px + env(safe-area-inset-bottom));border-top:1px solid var(--bk-line);background:rgba(248,244,235,.72);}",
        ".bk-rd-row{display:flex;align-items:center;gap:12px;}",
        ".bk-rd-nav{flex:none;width:50px;height:38px;border:1px solid var(--bk-line2);border-radius:10px;background:rgba(28,26,22,.03);color:var(--bk-amber);font:400 20px/1 var(--bk-sans);cursor:pointer;}",
        ".bk-rd-nav:active{background:rgba(166,58,36,.14);}",
        ".bk-rd-count{flex:1;text-align:center;font-family:var(--bk-mono);color:var(--bk-muted);font-size:10px;}",
        ".bk-rd-count b{font-size:14px;color:var(--bk-text);}",
        ".bk-rd-range{display:block;width:100%;height:26px;margin:5px 0 1px;background:transparent;-webkit-appearance:none;appearance:none;}",
        ".bk-rd-range::-webkit-slider-runnable-track{height:3px;border-radius:99px;background:rgba(28,26,22,.12);}",
        ".bk-rd-range::-webkit-slider-thumb{-webkit-appearance:none;width:15px;height:15px;margin-top:-6px;border-radius:50%;background:var(--bk-amber);box-shadow:0 0 10px rgba(166,58,36,.5);}",
        ".bk-rd-range::-moz-range-track{height:3px;border-radius:99px;background:rgba(28,26,22,.12);}",
        ".bk-rd-range::-moz-range-thumb{width:15px;height:15px;border:0;border-radius:50%;background:var(--bk-amber);}",
        ".bk-rd-foot{display:flex;align-items:center;gap:8px;font:500 8.5px/1.3 var(--bk-mono);letter-spacing:.04em;color:var(--bk-muted);}",
        ".bk-rd-foot #bk-rd-pct{color:var(--bk-amber);flex:none;}",
        ".bk-rd-tempo{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
        ".bk-rd-hint{color:rgba(107,99,87,.55);flex:none;white-space:nowrap;}",
        ".bk-rd-busy{position:fixed;inset:0;z-index:420;display:flex;align-items:center;justify-content:center;gap:12px;background:rgba(248,244,235,.72);color:var(--bk-text);font-size:12px;}"
    ].join("");

    CSS += [
        ".bk-seg{grid-template-columns:repeat(3,minmax(0,1fr));}",
        "@media(max-width:360px){.bk-seg button{font-size:10px;letter-spacing:.03em;}}",
        ".bk-tts{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:29px;padding:0 9px;border-radius:8px;border:1px solid var(--bk-line);background:rgba(28,26,22,.025);color:var(--bk-muted);font:500 10.5px/1 var(--bk-sans);cursor:pointer;white-space:nowrap;transition:color .18s,border-color .18s,background .18s,transform .12s;}",
        ".bk-tts svg{flex:none;width:13px;height:13px;display:block;}",
        ".bk-tts:hover{color:var(--bk-amber-hi);border-color:rgba(166,58,36,.34);background:rgba(166,58,36,.08);}",
        ".bk-tts:active{transform:scale(.96);}",
        ".bk-tts.on{color:#f1ebe0;border-color:transparent;font-weight:650;background:linear-gradient(180deg,var(--bk-amber-hi),var(--bk-amber));box-shadow:0 4px 16px rgba(166,58,36,.28);}",
        ".bk-tts.on:hover{color:#f1ebe0;background:linear-gradient(180deg,var(--bk-amber-hi),var(--bk-amber));}",
        ".bk-tts.is-off{opacity:.55;}",
        ".bk-tts.is-off:hover{opacity:.8;}",
        ".bk-tts.bk-btn{min-height:38px;padding:0 14px;border-radius:10px;font-size:12px;}",
        ".bk-tts.bk-btn svg{width:15px;height:15px;}",
        ".bk-detail-listen{width:100%;margin-top:10px;}",
        ".bk-sec-title{display:flex;align-items:center;gap:7px;min-width:0;}",
        ".bk-sec-title svg{width:13px;height:13px;flex:none;color:var(--bk-amber);}",
        ".bk-sec-head .bk-sec-title span{letter-spacing:.11em;color:var(--bk-text);font-weight:600;}",
        ".bk-sec-head .bk-sec-count{color:var(--bk-amber);}",

        ".bk-quoteform{margin-bottom:13px;padding:11px;border:1px solid var(--bk-line);border-radius:12px;background:rgba(28,26,22,.018);}",
        ".bk-quoteform .bk-field{margin-bottom:8px;}",
        ".bk-quoteform .bk-textarea{min-height:66px;}",
        ".bk-quoteform-row{display:grid;grid-template-columns:96px 1fr;gap:8px;align-items:end;}",
        ".bk-quoteform-row .bk-field{margin:0;}",
        "@media(max-width:380px){.bk-quoteform-row{grid-template-columns:82px 1fr;}}",
        ".bk-quoteform-acts{display:flex;gap:8px;align-items:center;justify-content:space-between;margin-top:9px;flex-wrap:wrap;}",
        ".bk-quoteform-hint{font-size:10px;line-height:1.4;color:var(--bk-muted);flex:1;min-width:110px;}",
        ".bk-quotes{display:flex;flex-direction:column;gap:9px;}",
        ".bk-quote{position:relative;padding:11px 12px 10px 14px;border:1px solid var(--bk-line);border-radius:12px;background:linear-gradient(135deg,rgba(166,58,36,.065),rgba(28,26,22,.012) 55%),var(--bk-panel2);overflow:hidden;}",
        ".bk-quote::before{content:'';position:absolute;left:0;top:0;bottom:0;width:2px;background:linear-gradient(180deg,var(--bk-amber),rgba(166,58,36,.15));}",
        ".bk-quote-text{margin:0;font-size:13px;line-height:1.6;color:#2c2822;font-weight:500;white-space:pre-wrap;overflow-wrap:break-word;}",
        ".bk-quote-note{display:flex;gap:6px;margin-top:8px;padding-top:8px;border-top:1px dashed var(--bk-line);font-size:11px;line-height:1.55;color:var(--bk-muted);white-space:pre-wrap;overflow-wrap:break-word;}",
        ".bk-quote-note b{flex:none;font:600 8px/1.95 var(--bk-mono);letter-spacing:.1em;text-transform:uppercase;color:var(--bk-amber-dim);}",
        ".bk-quote-meta{display:flex;align-items:center;gap:7px;margin-top:9px;flex-wrap:wrap;}",
        ".bk-quote-src{font:500 8.5px/1.4 var(--bk-mono);letter-spacing:.06em;text-transform:uppercase;color:var(--bk-amber-dim);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:150px;}",
        ".bk-quote-acts{display:flex;align-items:center;gap:6px;margin-left:auto;}",
        ".bk-ibtn{flex:none;width:29px;height:29px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--bk-line);border-radius:8px;background:rgba(28,26,22,.025);color:rgba(107,99,87,.8);cursor:pointer;transition:color .18s,border-color .18s,background .18s,transform .12s;}",
        ".bk-ibtn svg{width:13px;height:13px;display:block;}",
        ".bk-ibtn:hover{color:var(--bk-amber-hi);border-color:rgba(166,58,36,.32);background:rgba(166,58,36,.08);}",
        ".bk-ibtn:active{transform:scale(.94);}",
        ".bk-ibtn.bk-card-del:hover{color:#a04336;border-color:rgba(140,62,52,.34);background:rgba(140,62,52,.1);}",
        ".bk-ibtn.bk-card-make{color:var(--bk-amber);border-color:rgba(166,58,36,.22);}",
        ".bk-quotes-empty{padding:12px;border:1px dashed var(--bk-line2);border-radius:11px;font-size:11px;line-height:1.55;color:var(--bk-muted);text-align:center;}",

        ".bk-flash-list{display:flex;flex-direction:column;gap:8px;}",
        ".bk-flash-row{display:flex;gap:10px;align-items:flex-start;padding:10px 11px;border:1px solid var(--bk-line);border-radius:11px;background:var(--bk-panel2);}",
        ".bk-flash-main{flex:1;min-width:0;}",
        ".bk-flash-front{font-size:12px;line-height:1.5;font-weight:600;color:var(--bk-text);word-break:break-word;white-space:pre-wrap;}",
        ".bk-flash-back{margin-top:4px;font-size:11px;line-height:1.5;color:var(--bk-muted);word-break:break-word;white-space:pre-wrap;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}",
        ".bk-flash-meta{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:7px;font:500 8px/1.4 var(--bk-mono);letter-spacing:.06em;text-transform:uppercase;color:var(--bk-amber-dim);}",
        ".bk-flash-dot{width:5px;height:5px;border-radius:50%;background:var(--bk-amber);flex:none;}",
        ".bk-flash-acts{display:flex;flex-direction:column;gap:6px;align-items:center;}",
        ".bk-flash-acts .bk-tts{min-height:29px;padding:0 8px;}",
        ".bk-review-cta{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:11px;padding:10px 11px;border:1px dashed rgba(166,58,36,.24);border-radius:12px;background:rgba(166,58,36,.04);}",
        ".bk-review-cta-txt{font-size:10.5px;line-height:1.5;color:var(--bk-muted);min-width:120px;flex:1;}",
        ".bk-review-cta-txt b{display:block;font:600 9px/1.5 var(--bk-mono);letter-spacing:.1em;text-transform:uppercase;color:var(--bk-amber-hi);}",

        ".bk-reviewpanel{padding:0;overflow:hidden;border-color:rgba(166,58,36,.24);background:radial-gradient(120% 100% at 100% 0,rgba(166,58,36,.12),transparent 55%),linear-gradient(180deg,#f1ebe0,#f1ebe0);}",
        ".bk-review-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;border-bottom:1px solid var(--bk-line);}",
        ".bk-review-head .bk-kicker{color:var(--bk-amber);}",
        ".bk-review-close{flex:none;min-height:30px;padding:0 10px;border-radius:8px;border:1px solid var(--bk-line);background:transparent;color:var(--bk-muted);font:500 10.5px/1 var(--bk-sans);cursor:pointer;}",
        ".bk-review-close:hover{color:var(--bk-amber-hi);border-color:rgba(166,58,36,.32);}",
        ".bk-review-bar{height:3px;background:rgba(28,26,22,.06);}",
        ".bk-review-bar i{display:block;height:100%;background:linear-gradient(90deg,#8f3520,var(--bk-amber),var(--bk-amber-hi));transition:width .35s var(--bk-ease);}",
        ".bk-review-body{padding:16px 14px 14px;}",
        ".bk-review-kind{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;font:500 8.5px/1.4 var(--bk-mono);letter-spacing:.1em;text-transform:uppercase;color:var(--bk-amber-dim);}",
        ".bk-review-kind > span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
        ".bk-review-count{color:var(--bk-amber);flex:none;}",
        ".bk-review-card{position:relative;padding:20px 16px;min-height:170px;display:flex;flex-direction:column;justify-content:center;border:1px solid rgba(166,58,36,.18);border-radius:16px;background:linear-gradient(160deg,rgba(166,58,36,.09),rgba(28,26,22,.015) 45%),#f1ebe0;box-shadow:inset 0 1px 0 rgba(28,26,22,.04),0 14px 30px rgba(248,244,235,.3);}",
        ".bk-review-label{font:600 8px/1.4 var(--bk-mono);letter-spacing:.14em;text-transform:uppercase;color:var(--bk-amber-dim);margin-bottom:7px;}",
        ".bk-review-front{font-size:18px;line-height:1.4;font-weight:600;letter-spacing:-.01em;color:#2c2822;white-space:pre-wrap;overflow-wrap:break-word;}",
        ".bk-review-answer{margin-top:15px;padding-top:13px;border-top:1px dashed rgba(166,58,36,.25);}",
        ".bk-review-answer .bk-review-label{color:var(--bk-amber);}",
        ".bk-review-back{font-size:13px;line-height:1.62;color:rgba(44,40,34,.92);white-space:pre-wrap;overflow-wrap:break-word;}",
        "@media(max-width:380px){.bk-review-front{font-size:16px;}.bk-review-card{padding:16px 13px;}}",
        ".bk-review-actions{display:flex;flex-direction:column;gap:8px;margin-top:13px;}",
        ".bk-review-actions .bk-btn{width:100%;}",
        ".bk-review-rate{display:grid;grid-template-columns:1fr 1fr;gap:8px;}",
        ".bk-review-rate .bk-btn{min-height:46px;flex-direction:column;gap:2px;font-weight:600;white-space:normal;}",
        ".bk-review-rate .bk-btn small{font:400 8.5px/1.3 var(--bk-mono);letter-spacing:.03em;opacity:.62;font-weight:400;}",
        ".bk-btn-again{color:#a63a24;border-color:rgba(166,58,36,.28);background:rgba(28,26,22,.03);}",
        ".bk-btn-know{color:#f1ebe0;border-color:transparent;background:linear-gradient(180deg,var(--bk-amber-hi),var(--bk-amber));box-shadow:0 8px 20px rgba(166,58,36,.18);}",
        ".bk-btn-know:hover{background:linear-gradient(180deg,#a63a24,var(--bk-amber-hi));border-color:transparent;}",
        ".bk-btn-know:active,.bk-btn-again:active{transform:scale(.975);}",
        ".bk-review-hint{margin-top:10px;font-size:10px;line-height:1.5;color:var(--bk-muted);text-align:center;}",
        ".bk-review-session{display:flex;align-items:center;justify-content:center;gap:12px;margin-top:12px;font:500 9px/1.4 var(--bk-mono);letter-spacing:.05em;color:var(--bk-muted);}",
        ".bk-review-session b{color:var(--bk-amber);font-weight:600;}",
        ".bk-review-done{text-align:center;padding:22px 16px 18px;}",
        ".bk-review-done-art{width:54px;height:54px;margin:0 auto 10px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#f1ebe0;background:linear-gradient(180deg,var(--bk-amber-hi),var(--bk-amber));box-shadow:0 0 34px rgba(166,58,36,.35);}",
        ".bk-review-done-art svg{width:24px;height:24px;}",
        ".bk-review-done h3{margin:0 0 4px;font-size:19px;font-weight:650;letter-spacing:-.015em;color:var(--bk-text);}",
        ".bk-review-done p{margin:0;font-size:11px;line-height:1.55;color:var(--bk-muted);}",
        ".bk-review-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:14px 0 12px;}",
        ".bk-review-stat{padding:10px 6px;border:1px solid var(--bk-line);border-radius:11px;background:rgba(28,26,22,.025);}",
        ".bk-review-stat b{display:block;font:600 20px/1 var(--bk-mono);color:var(--bk-text);letter-spacing:-.02em;}",
        ".bk-review-stat span{display:block;margin-top:5px;font:500 7.5px/1.4 var(--bk-mono);letter-spacing:.1em;text-transform:uppercase;color:var(--bk-muted);}",
        ".bk-review-stat.good b{color:var(--bk-amber-hi);}",
        ".bk-review-done-acts{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;}",
        ".bk-review-done-acts .bk-btn{flex:1;min-width:120px;}",
        ".bk-review-global{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin-top:10px;}",
        ".bk-review-global div{padding:9px 6px;border:1px solid var(--bk-line);border-radius:10px;background:rgba(28,26,22,.02);text-align:center;}",
        ".bk-review-global b{display:block;font:600 15px/1 var(--bk-mono);color:var(--bk-amber-hi);}",
        ".bk-review-global span{display:block;margin-top:4px;font:500 7.5px/1.4 var(--bk-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--bk-muted);}",
        ".bk-review-empty{text-align:center;padding:24px 16px;border:1px dashed rgba(166,58,36,.22);border-radius:16px;background:radial-gradient(120% 120% at 50% 0,rgba(166,58,36,.07),transparent 70%);}",
        ".bk-review-empty-art{width:48px;height:48px;margin:0 auto 10px;color:var(--bk-amber-dim);}",
        ".bk-review-empty-art svg{width:48px;height:48px;}",
        ".bk-review-empty h3{margin:0 0 5px;font-size:17px;font-weight:650;color:var(--bk-text);}",
        ".bk-review-empty p{margin:0 auto 12px;max-width:280px;font-size:11.5px;line-height:1.55;color:var(--bk-muted);}",
        ".bk-sourcepick{display:flex;flex-direction:column;gap:6px;max-height:200px;overflow:auto;margin-bottom:10px;}",
        ".bk-sourceopt{display:flex;align-items:flex-start;gap:8px;padding:8px 9px;border:1px solid var(--bk-line);border-radius:9px;cursor:pointer;font-size:11px;line-height:1.45;color:var(--bk-text);}",
        ".bk-sourceopt input{margin:2px 0 0;accent-color:var(--bk-amber);flex:none;}",
        ".bk-sourceopt span{min-width:0;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-word;}",
        ".bk-sourceopt:has(input:checked){border-color:rgba(166,58,36,.4);background:rgba(166,58,36,.07);}"
    ].join("");

    CSS += [
        ".bk-review-sub{font-size:10.5px;line-height:1.45;color:var(--bk-muted);margin-top:2px;}",
        ".bk-review-intro{display:flex;gap:11px;align-items:flex-start;}",
        ".bk-review-intro > svg{flex:none;width:26px;height:26px;color:var(--bk-amber);margin-top:2px;}",
        ".bk-review-intro b{display:block;font-size:14px;line-height:1.35;font-weight:650;color:var(--bk-text);}",
        ".bk-review-intro p{margin:4px 0 0;font-size:11px;line-height:1.55;color:var(--bk-muted);}",
        ".bk-review-tts{width:100%;min-height:38px;font-size:11.5px;}",
        ".bk-review-session{flex-wrap:wrap;}",
        ".bk-modal-quote{margin:0 0 12px;}",
        ".bk-modal-src{font:500 9.5px/1.5 var(--bk-mono);letter-spacing:.06em;text-transform:uppercase;color:var(--bk-muted);margin:0 0 10px;word-break:break-word;}",
        ".bk-rd-tts{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:5px;height:36px;padding:0 10px;border-radius:10px;border:1px solid var(--bk-line);background:rgba(28,26,22,.03);color:var(--bk-text);font:600 10.5px/1 var(--bk-sans);cursor:pointer;}",
        ".bk-rd-tts svg{width:14px;height:14px;flex:none;}",
        ".bk-rd-tts .bk-tts-txt{display:inline;}",
        ".bk-rd-tts[hidden]{display:none;}",
        "@media(max-width:520px){.bk-rd-tts{width:36px;padding:0;}.bk-rd-tts .bk-tts-txt{display:none;}}"
    ].join("");

    /* -- editorial pass: книги (полевая редакция) -- */
    CSS += [
        "/* —— полевая редакция: книги —— */",
        ".bk-root{--bk-amber:#b8472a;--bk-amber-hi:#8f3520;--bk-amber-dim:#8f3520;--bk-text:#1e1b16;--bk-muted:#6f6759;--bk-panel:#faf7ef;--bk-panel2:#efe7d9;--bk-line:rgba(30,27,22,.26);--bk-line2:rgba(30,27,22,.38);--bk-radius:3px;--bk-sans:'Golos Text',system-ui,sans-serif;--bk-mono:'JetBrains Mono',ui-monospace,monospace;}",
        ".bk-root .bk-top{margin:2px 0 14px;align-items:flex-end;}",
        ".bk-root .bk-kicker{font-size:8px;letter-spacing:.16em;color:var(--accent-dark);}",
        ".bk-root .bk-h1{font-size:31px;line-height:1.08;letter-spacing:-.022em;font-weight:600!important;color:var(--ink)!important;}",
        ".bk-root .bk-sub{margin-top:6px;font-size:11px;line-height:1.45;color:var(--ink-muted);}",
        ".bk-root .bk-add{width:42px;height:42px;border-radius:2px!important;border:1px solid rgba(30,27,22,.42);background:transparent;color:var(--ink);font:400 22px/1 var(--bk-sans);box-shadow:none;transition:background .16s var(--bk-ease),border-color .16s,color .16s;}",
        ".bk-root .bk-add:hover{background:var(--paper-deep,#e8dfcf);border-color:var(--ink);}",
        ".bk-root .bk-add:active{transform:none;}",
        ".bk-root .bk-add--file{background:transparent;color:var(--ink);}",
        ".bk-root .bk-add[data-bk='add']{border-color:var(--accent);color:var(--accent-dark);}",
        ".bk-root .bk-add[data-bk='add']:hover{background:var(--accent);color:var(--paper-card,#faf7ef);}",
        ".bk-root .bk-seg{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0;padding:0;margin:0 0 12px;border:0;border-bottom:1px solid rgba(30,27,22,.38);border-radius:0;background:transparent;}",
        ".bk-root .bk-seg button{position:relative;min-height:40px;border:0;border-radius:0!important;background:transparent;color:var(--ink-muted);font:600 9px/1 var(--bk-mono);letter-spacing:.09em;text-transform:uppercase;padding:0 4px;}",
        ".bk-root .bk-seg button:hover{color:var(--ink);}",
        ".bk-root .bk-seg button.on{color:var(--accent-dark);background:transparent;box-shadow:none!important;}",
        ".bk-root .bk-seg button.on::after{content:'';position:absolute;left:0;right:0;bottom:-1px;height:2px;background:var(--accent);}",
        ".bk-root .bk-demo{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin:0 0 14px;padding:9px 2px 9px 0;border:0;border-top:1px solid rgba(30,27,22,.24);border-bottom:1px solid rgba(30,27,22,.24);border-radius:0;background:transparent;background-image:none;}",
        ".bk-root .bk-demo-dot{width:5px;height:5px;border-radius:0;background:var(--accent);box-shadow:none;}",
        ".bk-root .bk-demo-txt{min-width:132px;gap:2px;}",
        ".bk-root .bk-demo-txt b{font:600 8.5px/1.4 var(--bk-mono);letter-spacing:.14em;color:var(--accent-dark);}",
        ".bk-root .bk-demo-txt span{font-size:10px;line-height:1.5;color:var(--ink-muted);}",
        ".bk-root .bk-demo-acts{gap:5px;}",
        ".bk-root .bk-demo-acts button{min-height:28px;padding:0 9px;border-radius:2px!important;border:1px solid rgba(30,27,22,.32);background:transparent;color:var(--ink);font:500 10px/1 var(--bk-sans);}",
        ".bk-root .bk-demo-acts button:hover{background:var(--paper-deep,#e8dfcf);border-color:rgba(30,27,22,.58);}",
        ".bk-root .bk-hero{gap:14px;padding:14px 14px 13px;margin:0 0 16px;border:1px solid rgba(30,27,22,.3);border-radius:3px;background:var(--paper-card,#faf7ef);background-image:none;box-shadow:none;}",
        ".bk-root .bk-hero::after{content:none;}",
        ".bk-root .bk-hero-k{font:600 8px/1.4 var(--bk-mono);letter-spacing:.16em;color:var(--accent-dark);}",
        ".bk-root .bk-hero-title{margin:5px 0 2px;font-family:var(--font-display,Literata),Georgia,serif;font-size:21px;line-height:1.16;font-weight:600;letter-spacing:-.012em;color:var(--ink);text-wrap:balance;}",
        ".bk-root .bk-hero-author{font-family:var(--bk-sans);font-size:11px;color:var(--ink-muted);}",
        ".bk-root .bk-progress{margin-top:10px;}",
        ".bk-root .bk-bar{height:3px;border-radius:0;background:rgba(30,27,22,.14);overflow:hidden;box-shadow:none;}",
        ".bk-root .bk-bar i{border-radius:0;background:var(--accent);background-image:none;box-shadow:none;}",
        ".bk-root .bk-pct{font:600 15px/1 var(--bk-mono);color:var(--accent-dark);letter-spacing:0;}",
        ".bk-root .bk-pages{font-size:10px;line-height:1.4;color:var(--ink-muted);}",
        ".bk-root .bk-eta{margin-top:7px;font-size:9.5px;line-height:1.5;color:var(--ink-muted);}",
        ".bk-root .bk-eta b{color:var(--accent-dark);font-weight:600;}",
        ".bk-root .bk-btn{min-height:36px;padding:0 13px;border-radius:2px!important;border:1px solid rgba(30,27,22,.38);background:transparent;color:var(--ink);font:500 11.5px/1 var(--bk-sans);letter-spacing:.01em;transition:background .16s,border-color .16s,color .16s;}",
        ".bk-root .bk-btn:hover{background:var(--paper-deep,#e8dfcf);border-color:rgba(30,27,22,.6);}",
        ".bk-root .bk-btn:active{transform:none;}",
        ".bk-root .bk-btn-amber{border-color:var(--accent);color:var(--paper-card,#faf7ef);background:var(--accent);font-weight:600;}",
        ".bk-root .bk-btn-amber:hover{background:var(--accent-dark,#8f3520);border-color:var(--accent-dark,#8f3520);color:var(--paper-card,#faf7ef);}",
        ".bk-root .bk-btn-danger{color:var(--accent-dark);border-color:rgba(143,53,32,.42);background:transparent;}",
        ".bk-root .bk-btn-sm{min-height:32px;padding:0 10px;font-size:10.5px;}",
        ".bk-root .bk-pageform{gap:5px;}",
        ".bk-root .bk-pageform input{width:66px;min-height:32px;padding:0 8px;border-radius:2px!important;border:1px solid rgba(30,27,22,.34)!important;background:var(--paper-card,#faf7ef)!important;color:var(--ink)!important;font:500 11.5px/1 var(--bk-mono)!important;text-align:center;}",
        ".bk-root .bk-pageform input:focus{border-color:var(--accent)!important;}",
        ".bk-root .bk-chips{gap:3px;margin:0 0 13px;padding:0;overflow-x:visible;flex-wrap:wrap;}",
        ".bk-root .bk-chip{flex:none;min-height:28px;padding:0 6px;border-radius:2px!important;border:1px solid rgba(30,27,22,.3);background:transparent;color:var(--ink-soft,#443e35);font:500 10px/1 var(--bk-sans);gap:4px;}",
        ".bk-root .bk-chip b{font:600 8px/1 var(--bk-mono);opacity:.75;color:var(--ink-muted);}",
        ".bk-root .bk-chip:hover{border-color:rgba(30,27,22,.58);}",
        ".bk-root .bk-chip.on{color:var(--paper-card,#faf7ef);border-color:var(--accent);background:var(--accent);font-weight:600;}",
        ".bk-root .bk-chip.on b{opacity:.9;color:rgba(250,247,239,.85);}",
        ".bk-root .bk-grid{gap:11px;}",
        ".bk-root .bk-card{border:1px solid rgba(30,27,22,.26);border-radius:3px;background:var(--paper-card,#faf7ef);background-image:none;box-shadow:none;transition:border-color .18s,background .18s;}",
        ".bk-root .bk-card:hover,.bk-root .bk-card:focus-visible{transform:none;border-color:rgba(30,27,22,.62);background:var(--paper-card,#faf7ef);box-shadow:none;}",
        ".bk-root .bk-card-body{gap:3px;padding:10px 11px 11px;}",
        ".bk-root .bk-card-title{font-family:var(--font-display,Literata),Georgia,serif;font-size:14.5px;line-height:1.3;font-weight:600;letter-spacing:0;color:var(--ink);min-height:2.6em;}",
        ".bk-root .bk-card-author{font-size:10px;color:var(--ink-muted);}",
        ".bk-root .bk-mini{height:3px;border-radius:0;background:rgba(30,27,22,.14);margin-top:8px;}",
        ".bk-root .bk-mini i{border-radius:0;background:var(--accent);background-image:none;animation:none;}",
        ".bk-root .bk-card-pages{margin-top:6px;font:500 8.5px/1.3 var(--bk-mono);letter-spacing:.02em;color:var(--ink-muted);}",
        ".bk-root .bk-card-foot{padding-top:7px;}",
        ".bk-root .bk-tag{border:0;border-radius:0;background:transparent;padding:0;font:600 8px/1.4 var(--bk-mono);letter-spacing:.12em;color:var(--accent-dark);}",
        ".bk-root .bk-stars{font-size:9px;gap:1px;}",
        ".bk-root .bk-stars .on{color:var(--accent);text-shadow:none;}",
        ".bk-root .bk-cover{border-radius:0;background:var(--paper-deep,#e8dfcf);border:1px solid rgba(30,27,22,.3);box-shadow:none;}",
        ".bk-root .bk-cover--hero{aspect-ratio:3/4;border-radius:2px;}",
        ".bk-root .bk-cover--detail{aspect-ratio:3/4;border-radius:2px;}",
        ".bk-root .bk-cover--card{width:100%;aspect-ratio:4/5;border:0;border-bottom:1px solid rgba(30,27,22,.26);border-radius:0;}",
        ".bk-root .bk-cover-art{position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;padding:12px 11px 10px;background:var(--paper-deep,#e8dfcf);background-image:none;text-align:left;color:var(--ink);}",
        ".bk-root .bk-cover-art::before,.bk-root .bk-cover-art::after{content:none;display:none;}",
        ".bk-root .bk-cover .bk-cover-art span{position:relative;z-index:2;text-shadow:none;}",
        ".bk-root .bk-cover-art .bk-cv-top{display:flex;align-items:center;gap:4px;font-family:var(--bk-mono);font-weight:500;font-size:6.5px;line-height:1;letter-spacing:.14em;text-transform:uppercase;color:var(--ink-soft,#443e35);white-space:nowrap;overflow:hidden;}",
        ".bk-root .bk-cover-art .bk-cv-top i{flex:none;width:4px;height:4px;background:var(--accent);}",
        ".bk-root .bk-cover-art .bk-cv-title{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;margin-top:10px;font-family:var(--font-display,Literata),Georgia,serif;font-weight:600;font-size:19px;line-height:1.13;letter-spacing:-.008em;color:var(--ink);text-wrap:balance;overflow-wrap:break-word;}",
        ".bk-root .bk-cover-art .bk-cv-bottom{display:flex;align-items:flex-end;justify-content:space-between;gap:5px;margin-top:auto;padding-top:6px;border-top:1px solid rgba(30,27,22,.36);}",
        ".bk-root .bk-cover-art .bk-cv-author{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;min-width:0;font-family:var(--bk-mono);font-weight:500;font-size:6px;line-height:1.45;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-soft,#443e35);}",
        ".bk-root .bk-cover-art .bk-cv-mark{flex:none;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border:1px solid var(--accent);color:var(--accent-dark);font-family:var(--font-display,Literata),Georgia,serif;font-weight:600;font-size:8.5px;line-height:1;letter-spacing:.02em;background:rgba(250,247,239,.55);}",
        ".bk-root .bk-cover--hero .bk-cover-art{padding:8px 8px 7px;}",
        ".bk-root .bk-cover--hero .bk-cover-art .bk-cv-top{font-size:5px;letter-spacing:.1em;gap:3px;}",
        ".bk-root .bk-cover--hero .bk-cover-art .bk-cv-top i{width:3px;height:3px;}",
        ".bk-root .bk-cover--hero .bk-cover-art .bk-cv-title{margin-top:6px;font-size:9.5px;line-height:1.18;-webkit-line-clamp:3;overflow-wrap:normal;word-break:normal;hyphens:none;}",
        ".bk-root .bk-cover--hero .bk-cover-art .bk-cv-bottom{gap:3px;padding-top:3px;}",
        ".bk-root .bk-cover--hero .bk-cover-art .bk-cv-author{display:block;white-space:nowrap;text-overflow:ellipsis;font-size:4.4px;line-height:1.5;letter-spacing:.02em;}",
        ".bk-root .bk-cover--hero .bk-cover-art .bk-cv-mark{width:15px;height:15px;font-size:6px;}",
        ".bk-root .bk-cover--detail .bk-cover-art{padding:8px 8px 7px;}",
        ".bk-root .bk-cover--detail .bk-cover-art .bk-cv-top{font-size:5px;letter-spacing:.1em;gap:3px;}",
        ".bk-root .bk-cover--detail .bk-cover-art .bk-cv-top i{width:3px;height:3px;}",
        ".bk-root .bk-cover--detail .bk-cover-art .bk-cv-title{margin-top:7px;font-size:11px;line-height:1.16;-webkit-line-clamp:4;}",
        ".bk-root .bk-cover--detail .bk-cover-art .bk-cv-bottom{padding-top:3px;gap:3px;}",
        ".bk-root .bk-cover--detail .bk-cover-art .bk-cv-author{font-size:4.4px;-webkit-line-clamp:1;letter-spacing:.02em;}",
        ".bk-root .bk-cover--detail .bk-cover-art .bk-cv-mark{width:17px;height:17px;font-size:7px;}",
        ".bk-root .bk-pill{top:7px;right:7px;left:auto;z-index:4;padding:3px 6px;border-radius:2px;font:600 7.5px/1.35 var(--bk-mono);letter-spacing:.08em;background:var(--paper-card,#faf7ef);backdrop-filter:none;-webkit-backdrop-filter:none;border:1px solid rgba(30,27,22,.36);color:var(--ink);}",
        ".bk-root .bk-pill--reading{color:var(--accent-dark);border-color:var(--accent);}",
        ".bk-root .bk-pill--done{color:#496348;border-color:#496348;}",
        ".bk-root .bk-pill--dropped{color:var(--ink-muted);border-color:rgba(30,27,22,.4);}",
        ".bk-root .bk-detail-title{font-family:var(--font-display,Literata),Georgia,serif;font-size:24px;font-weight:600;line-height:1.16;letter-spacing:-.012em;}",
        ".bk-root .bk-empty{margin-top:6px;padding:30px 18px;border:1px dashed rgba(30,27,22,.36);border-radius:3px;background:var(--paper-card,#faf7ef);background-image:none;}",
        ".bk-root .bk-empty-art{width:48px;height:48px;border:1px solid rgba(30,27,22,.3);color:var(--accent-dark);}",
        ".bk-root .bk-empty-art svg{width:34px;height:34px;}",
        ".bk-root .bk-empty b{font-family:var(--font-display,Literata),Georgia,serif;font-size:16px;font-weight:600;}",
        ".bk-root .bk-empty p{font-size:11px;}",
        ".bk-root .bk-cover--card .bk-cover-art::before{content:'';display:block;position:absolute;left:5px;right:5px;top:5px;bottom:5px;border:1px solid rgba(30,27,22,.2);z-index:0;pointer-events:none;background:none;}",
        ".bk-root .bk-cover--card .bk-cover-art{padding:14px 14px 11px;}",
        "@media(max-width:380px){",
        ".bk-root .bk-seg button{font-size:8.5px;letter-spacing:.05em;}",
        "}",
    ].join("");
    /* -- /editorial pass -- */

    function injectCSS() {
        if (byId("bk-css")) return;
        var st = document.createElement("style");
        st.id = "bk-css";
        st.textContent = CSS;
        document.head.appendChild(st);
    }

    /* ------------------------------------------------------------- render --- */

    function isActive() {
        var v = byId("view-books");
        return !!(v && v.classList.contains("active"));
    }

    function pctOf(b) {
        if (!b || !b.totalPages) return 0;
        return clamp(Math.round((num(b.currentPage, 0) / b.totalPages) * 100), 0, 100);
    }

    function initialsOf(title) {
        var parts = String(title || "?").replace(/[«»"'.,:;!?()\[\]–—]/g, " ").split(/\s+/).filter(Boolean);
        var out = "";
        for (var i = 0; i < parts.length && out.length < 2; i++) {
            var ch = parts[i].charAt(0);
            if (/[A-Za-zА-Яа-яЁё0-9]/.test(ch)) out += ch.toUpperCase();
        }
        return out || "?";
    }

    var PALETTES = [
        ["#e9e2d5", "#f1ebe0"], ["#e9e2d5", "#f1ebe0"], ["#e9e2d5", "#f1ebe0"],
        ["#e9e2d5", "#f1ebe0"], ["#e9e2d5", "#f1ebe0"], ["#e9e2d5", "#f1ebe0"],
        ["#e9e2d5", "#f1ebe0"]
    ];

    function palette(title) {
        var h = 0, s = String(title || "");
        for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
        return PALETTES[h % PALETTES.length];
    }

    function coverHTML(b, kind, pill) {
        var initials = initialsOf(b.title);
        var coverTitle = String(b.title || "").trim() || "Без названия";
        var coverAuthor = String(b.author || "").trim() || "автор не указан";
        var fallback = '<div class="bk-cover-art">' +
            '<span class="bk-cv-top"><i aria-hidden="true"></i>Библиотека</span>' +
            '<span class="bk-cv-title">' + esc(coverTitle) + '</span>' +
            '<span class="bk-cv-bottom">' +
            '<span class="bk-cv-author">' + esc(coverAuthor) + '</span>' +
            '<span class="bk-cv-mark" aria-hidden="true">' + esc(initials) + '</span>' +
            '</span></div>';
        var img = b.coverUrl
            ? '<img src="' + esc(b.coverUrl) + '" alt="" loading="lazy" onerror="this.style.display=\'none\'">'
            : "";
        var pillHTML = pill
            ? '<span class="bk-pill bk-pill--' + b.status + '">' + esc(STATUS_SHORT[b.status] || "") + '</span>'
            : "";
        return '<div class="bk-cover bk-cover--' + kind + '">' + fallback + img + pillHTML + '</div>';
    }

    function starsHTML(rating, large) {
        var r = clamp(Math.round(num(rating, 0)), 0, 5);
        var out = '<span class="bk-stars' + (large ? " bk-stars--lg" : "") + '" aria-label="Оценка ' + r + ' из 5">';
        for (var i = 1; i <= 5; i++) out += '<span class="' + (i <= r ? "on" : "") + '">★</span>';
        return out + "</span>";
    }

    function headerHTML(opts) {
        var o = opts || {};
        var total = DB.books.length;
        var done = DB.books.filter(function (b) { return b.status === "done"; }).length;
        var sub = o.sub || (total
            ? total + " " + plural(total, ["книга", "книги", "книг"]) + " на полке · " + done + " " + plural(done, ["прочитана", "прочитаны", "прочитано"])
            : "полка пока пуста");
        var add = o.add === false ? "" : '<button type="button" class="bk-add" data-bk="add" aria-label="Добавить книгу">+</button>';
        var imp = o.import === false ? "" : '<button type="button" class="bk-add bk-add--file" data-bk="import" aria-label="Загрузить файл книги, PDF/EPUB/FB2/TXT">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/></svg></button>';
        return '<div class="bk-top"><div>' +
            '<div class="bk-kicker">Книги // чтение</div>' +
            '<h1 class="bk-h1">' + esc(o.title || "Библиотека") + '</h1>' +
            '<div class="bk-sub">' + esc(sub) + '</div>' +
            '</div><div class="bk-top-acts">' + imp + add + '</div>' +
            '</div>';
    }

    function segHTML() {
        return '<div class="bk-seg" role="tablist" aria-label="Разделы книг">' +
            '<button type="button" role="tab" aria-selected="' + (S.tab === "library") + '" class="' + (S.tab === "library" ? "on" : "") + '" data-bk="tab" data-tab="library">Библиотека</button>' +
            '<button type="button" role="tab" aria-selected="' + (S.tab === "review") + '" class="' + (S.tab === "review" ? "on" : "") + '" data-bk="tab" data-tab="review">Повторение</button>' +
            '<button type="button" role="tab" aria-selected="' + (S.tab === "stats") + '" class="' + (S.tab === "stats" ? "on" : "") + '" data-bk="tab" data-tab="stats">Статистика</button>' +
            '</div>';
    }

    function demoBannerHTML() {
        if (!currentDemoState()) return "";
        var saved = S.demoSaved;
        var loadBtn = saved ? "" : '<button type="button" data-bk="demo-load">Загрузить демо</button>';
        return '<div class="bk-demo">' +
            '<span class="bk-demo-dot" aria-hidden="true"></span>' +
            '<div class="bk-demo-txt">' +
            '<b>' + (saved ? "Демо · только на устройстве" : "Демо-данные") + '</b>' +
            '<span>' + (saved
                ? "Изменения сохраняются локально и не уходят на сервер."
                : "4 книги и история за 14 дней. На сервер не сохраняются.") + '</span>' +
            '</div>' +
            '<div class="bk-demo-acts">' + loadBtn +
            '<button type="button" data-bk="demo-clear">Очистить демо</button>' +
            '</div></div>';
    }

    function currentBook() {
        var reading = DB.books.filter(function (b) { return b.status === "reading"; });
        if (!reading.length) return null;
        reading.sort(function (a, b) { return activityTime(b) - activityTime(a); });
        return reading[0];
    }

    function activityTime(b) {
        var t = 0;
        var d = Date.parse(b.updatedAt || b.createdAt || "");
        if (!isNaN(d)) t = d;
        for (var i = 0; i < DB.logs.length; i++) {
            if (sameId(DB.logs[i].bookId, b.id)) {
                var x = Date.parse(DB.logs[i].loggedOn + "T12:00:00");
                if (!isNaN(x) && x > t) t = x;
            }
        }
        return t;
    }

    function etaText(b) {
        var rem = Math.max(0, num(b.totalPages, 0) - num(b.currentPage, 0));
        if (rem <= 0) return "книга дочитана — самое время отметить её";
        var speed = statsFor(30).pagesPerDay30;
        if (speed > 0.3) {
            var days = Math.max(1, Math.ceil(rem / speed));
            return "осталось ~" + days + " " + plural(days, ["день", "дня", "дней"]) +
                " · <b>~" + fmtDec(speed) + " стр/день</b>";
        }
        return "оценка скорости появится после первых сессий";
    }

    function heroHTML(b) {
        var pct = pctOf(b);
        var total = num(b.totalPages, 0);
        var pageLabel = total > 0 ? "стр. " + num(b.currentPage, 0) + " из " + total : "страницы не заданы";
        var done = total > 0 && num(b.currentPage, 0) >= total;
        return '<section class="bk-hero bk-anim">' +
            '<div class="bk-hero-cover" data-bk="open" data-id="' + esc(b.id) + '" role="button" tabindex="0" aria-label="Открыть книгу">' +
            coverHTML(b, "hero", false) + '</div>' +
            '<div class="bk-hero-body">' +
            '<div class="bk-hero-k">Читаю сейчас</div>' +
            '<div class="bk-hero-title">' + esc(b.title) + '</div>' +
            '<div class="bk-hero-author">' + esc(b.author || "автор не указан") + '</div>' +
            '<div class="bk-progress">' +
            '<div class="bk-bar"><i style="width:' + pct + '%"></i></div>' +
            '<div class="bk-progress-meta"><span class="bk-pct">' + pct + '%</span><span class="bk-pages">' + esc(pageLabel) + '</span></div>' +
            '</div>' +
            '<div class="bk-hero-actions">' +
            '<button type="button" class="bk-btn bk-btn-sm" data-bk="add-pages" data-id="' + esc(b.id) + '" data-delta="10"' + (done ? " disabled" : "") + '>+10 стр.</button>' +
            '<button type="button" class="bk-btn bk-btn-sm" data-bk="add-pages" data-id="' + esc(b.id) + '" data-delta="25"' + (done ? " disabled" : "") + '>+25 стр.</button>' +
            '<form class="bk-pageform" data-bk-form="page" data-id="' + esc(b.id) + '">' +
            '<input type="number" name="page" inputmode="numeric" min="0"' + (total > 0 ? ' max="' + total + '"' : "") + ' placeholder="стр." aria-label="Текущая страница">' +
            '<button class="bk-btn bk-btn-sm" type="submit">OK</button></form>' +
            '</div>' +
            '<div class="bk-eta">' + (done ? '<span class="bk-eta">' + etaText(b) + '</span>' : etaText(b)) + '</div>' +
            '</div></section>';
    }

    function filterBooks() {
        var list = DB.books.slice();
        if (S.filter !== "all") list = list.filter(function (b) { return b.status === S.filter; });
        list.sort(function (a, b) {
            var d = (STATUS_ORDER[a.status] || 0) - (STATUS_ORDER[b.status] || 0);
            return d !== 0 ? d : activityTime(b) - activityTime(a);
        });
        return list;
    }

    function cardHTML(b) {
        var pct = pctOf(b);
        var total = num(b.totalPages, 0);
        var pagesLine = total > 0 ? num(b.currentPage, 0) + " / " + total + " стр." : "объём не задан";
        var t = tempoOf(b.pageTimings);
        var tempoChip = t.samplePages >= 2 ? '<span class="bk-tempo-xs">' + fmtNum(Math.round(t.pagesPerHour)) + ' стр/ч</span>' : "";
        return '<article class="bk-card bk-anim" data-bk="open" data-id="' + esc(b.id) + '" tabindex="0" role="button" aria-label="' + esc(b.title) + '">' +
            coverHTML(b, "card", true) +
            '<div class="bk-card-body">' +
            '<div class="bk-card-title">' + esc(b.title) + '</div>' +
            '<div class="bk-card-author">' + esc(b.author || "автор не указан") + '</div>' +
            (b.status === "reading" ? '<div class="bk-mini"><i style="width:' + pct + '%"></i></div>' : "") +
            '<div class="bk-card-pages"><span>' + esc(pagesLine) + '</span>' + tempoChip + '</div>' +
            '<div class="bk-card-foot"><span class="bk-tag">' + esc(b.category) + '</span>' + starsHTML(b.rating, false) + '</div>' +
            '</div></article>';
    }

    function chipsHTML() {
        var items = [
            ["all", "Все", DB.books.length],
            ["reading", "Читаю сейчас", DB.books.filter(function (b) { return b.status === "reading"; }).length],
            ["planned", "В планах", DB.books.filter(function (b) { return b.status === "planned"; }).length],
            ["done", "Прочитано", DB.books.filter(function (b) { return b.status === "done"; }).length],
            ["dropped", "Брошено", DB.books.filter(function (b) { return b.status === "dropped"; }).length]
        ];
        return '<div class="bk-chips" role="group" aria-label="Фильтр по статусу">' + items.map(function (x) {
            return '<button type="button" class="bk-chip' + (S.filter === x[0] ? " on" : "") + '" data-bk="filter" data-filter="' + x[0] + '">' +
                esc(x[1]) + '<b>' + x[2] + '</b></button>';
        }).join("") + '</div>';
    }

    function emptyHTML() {
        return '<div class="bk-empty">' +
            '<div class="bk-empty-art" aria-hidden="true">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20"/><path d="M8 7h8M8 10.5h5"/></svg>' +
            '</div>' +
            '<div><b>Полка пока пуста</b><p>Добавь первую книгу — и здесь появится прогресс, мысли и статистика чтения.</p></div>' +
            '<div class="bk-empty-actions">' +
            '<button type="button" class="bk-btn bk-btn-amber" data-bk="import">Загрузить книгу</button>' +
            '<button type="button" class="bk-btn" data-bk="add">Добавить вручную</button>' +
            '<button type="button" class="bk-btn" data-bk="demo-load">Загрузить демо</button>' +
            '</div></div>';
    }

    function viewLibrary() {
        var reading = currentBook();
        var list = filterBooks();
        var out = headerHTML() + segHTML() + demoBannerHTML();
        if (reading) out += heroHTML(reading);
        out += chipsHTML();
        out += list.length ? '<div class="bk-grid">' + list.map(cardHTML).join("") + '</div>' : emptyHTML();
        return out;
    }

    function fileHTML(b) {
        var fmt = b.format ? (READER_FORMAT_LABEL[b.format] || String(b.format).toUpperCase()) : "";
        if (!fmt) {
            return '<section class="bk-panel bk-file">' +
                '<div class="bk-sec-head"><span>Файл книги</span><span>не загружен</span></div>' +
                '<div class="bk-file-empty">Загрузи PDF, EPUB, FB2 или TXT — читай прямо в приложении. Страница запомнится сама, а скрытый таймер посчитает темп.</div>' +
                '<button type="button" class="bk-btn bk-btn-amber bk-btn-block" data-bk="attach" data-id="' + esc(b.id) + '">Загрузить файл</button>' +
                '</section>';
        }
        var pages = num(b.pageCount, 0) || num(b.totalPages, 0);
        var size = fmtBytes(b.fileSize);
        return '<section class="bk-panel bk-file">' +
            '<div class="bk-sec-head"><span>Файл в приложении</span><span class="bk-file-badge">' + esc(fmt) + '</span></div>' +
            '<div class="bk-file-row">' +
            '<div class="bk-file-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2.8h7.5L19 8.3V21H6z"/><path d="M13.5 2.8v5.5H19"/><path d="M9 12h7M9 15h7M9 18h4"/></svg></div>' +
            '<div class="bk-file-meta"><b>' + esc(b.title) + '.' + esc(b.format) + '</b>' +
            '<span>' + (pages ? fmtNum(pages) + ' стр.' : 'объём не задан') + (size ? ' · ' + size : '') + '</span></div>' +
            '</div>' +
            '<div class="bk-file-note">Файл лежит в памяти этого устройства · в облако не уходит</div>' +
            '<div class="bk-file-acts">' +
            '<button type="button" class="bk-btn bk-btn-amber" data-bk="read" data-id="' + esc(b.id) + '">Читать</button>' +
            '<button type="button" class="bk-btn" data-bk="attach" data-id="' + esc(b.id) + '">Заменить файл</button>' +
            '</div></section>';
    }

    function detailProgressHTML(b) {
        var pct = pctOf(b);
        var total = num(b.totalPages, 0);
        var t = tempoOf(b.pageTimings);
        var tempoLine = t.samplePages >= 2
            ? '<div class="bk-tempo-line">Твой темп: <b>' + fmtTempo(t.pagesPerHour) + '</b> · медиана ' +
                fmtDec(t.medianSeconds / 60) + ' мин/стр · по ' + fmtNum(t.samplePages) + ' ' + plural(t.samplePages, ["странице", "страницам", "страницам"]) + ' таймера</div>'
            : '<div class="bk-tempo-line is-muted">Скрытый таймер включится, когда откроешь читалку. Средний темп появится здесь.</div>';
        return '<section class="bk-panel">' +
            '<div class="bk-sec-head"><span>Прогресс чтения</span><span>' + (total > 0 ? total + " стр." : "объём не задан") + '</span></div>' +
            '<div class="bk-progress-big"><div><div class="bk-pct">' + pct + '%</div>' +
            '<div class="bk-eta" style="margin-top:4px">' + etaText(b) + '</div></div>' +
            '<div class="bk-pages">стр. ' + num(b.currentPage, 0) + (total > 0 ? ' из ' + total : '') + '</div></div>' +
            '<div class="bk-bar"><i style="width:' + pct + '%"></i></div>' +
            tempoLine +
            '<div class="bk-hero-actions" style="margin-top:12px">' +
            '<button type="button" class="bk-btn bk-btn-sm" data-bk="add-pages" data-id="' + esc(b.id) + '" data-delta="10"' + (total > 0 && num(b.currentPage, 0) >= total ? " disabled" : "") + '>+10 стр.</button>' +
            '<button type="button" class="bk-btn bk-btn-sm" data-bk="add-pages" data-id="' + esc(b.id) + '" data-delta="25"' + (total > 0 && num(b.currentPage, 0) >= total ? " disabled" : "") + '>+25 стр.</button>' +
            '<form class="bk-pageform" data-bk-form="page" data-id="' + esc(b.id) + '">' +
            '<input type="number" name="page" inputmode="numeric" min="0"' + (total > 0 ? ' max="' + total + '"' : "") + ' placeholder="стр." aria-label="Текущая страница">' +
            '<button class="bk-btn bk-btn-sm" type="submit">OK</button></form>' +
            '</div></section>';
    }

    var ICON_SOUND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.1l4.4 3.6V5.9L7.1 9.5H4z"/><path d="M15.3 9.2a4 4 0 0 1 0 5.6"/><path d="M17.9 6.6a7.6 7.6 0 0 1 0 10.8"/></svg>';
    var ICON_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9.5 7V4.8h5V7"/><path d="M6.5 7l.9 12.2h9.2L17.5 7"/><path d="M10.2 11v4.6M13.8 11v4.6"/></svg>';
    var ICON_CARD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="6" width="17.6" height="12" rx="2.4"/><path d="M7 10.2h4.2M7 13.6h6.8M16.3 10.2h.9"/></svg>';
    var ICON_QUOTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 8.2C7.1 9.3 5.5 11.3 5.5 14.1V17h4.4v-4.1H7.6c.1-1.3.8-2.3 2.4-3V8.2z"/><path d="M19 8.2c-2.9 1.1-4.5 3.1-4.5 5.9V17h4.4v-4.1h-2.3c.1-1.3.8-2.3 2.4-3V8.2z"/></svg>';
    var ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.4 4.4L19 7.2"/></svg>';

    function ttsBtnHTML(key, text, label, stopLabel, extraClass) {
        var t = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
        var start = label || "Слушать";
        return '<button type="button" class="bk-tts' + (extraClass ? " " + extraClass : "") + '" data-bk="tts" data-tts="' + esc(key) + '" data-tts-text="' + esc(t) + '" data-tts-label="' + esc(start) + '" data-tts-stop-label="' + esc(stopLabel || "Остановить") + '" aria-label="' + esc(start) + '" aria-pressed="false">' +
            ICON_SOUND + '<span class="bk-tts-txt">' + esc(start) + '</span></button>';
    }

    function noteHTML(n) {
        return '<div class="bk-note">' +
            '<div class="bk-note-top">' +
            '<span class="bk-note-page">' + (n.page != null ? "стр. " + n.page : "без страницы") + '</span>' +
            ttsBtnHTML("note:" + n.id, n.text, "Слушать", "Стоп") +
            '<span class="bk-note-date">' + esc(fmtDateDot(n.createdAt)) + '</span>' +
            '<button type="button" class="bk-note-del" data-bk="del-note" data-id="' + esc(n.id) + '" aria-label="Удалить заметку">×</button>' +
            '</div>' +
            '<div class="bk-note-text">' + esc(n.text).replace(/\n/g, "<br>") + '</div>' +
            '</div>';
    }

    function notesHTML(b, notes) {
        var total = num(b.totalPages, 0);
        return '<section class="bk-panel">' +
            '<div class="bk-sec-head"><span>Заметки по ходу чтения</span><span>' + notes.length + ' ' + plural(notes.length, ["заметка", "заметки", "заметок"]) + '</span></div>' +
            '<form class="bk-noteform" data-bk-form="note" data-id="' + esc(b.id) + '">' +
            '<textarea class="bk-textarea" name="text" rows="3" maxlength="4000" placeholder="Инсайт, вывод или мысль, которую хочется сохранить…" required></textarea>' +
            '<div class="bk-noteform-row">' +
            '<input class="bk-input" type="number" name="page" inputmode="numeric" min="0"' + (total > 0 ? ' max="' + total + '"' : "") + ' placeholder="Страница" aria-label="Страница заметки">' +
            '<button type="submit" class="bk-btn bk-btn-amber">Добавить мысль</button>' +
            '</div></form>' +
            (notes.length
                ? '<div class="bk-notes">' + notes.map(noteHTML).join("") + '</div>'
                : '<div class="bk-notes-empty">Пока пусто. Записывай выводы и мысли по ходу чтения — они появятся здесь.</div>') +
            '</section>';
    }

    function quoteHTML(q) {
        var txt = q.text + (q.note ? ". Заметка: " + q.note : "");
        return '<article class="bk-quote">' +
            '<p class="bk-quote-text">' + esc(q.text) + '</p>' +
            (q.note ? '<div class="bk-quote-note"><b>Заметка</b><span>' + esc(q.note) + '</span></div>' : '') +
            '<div class="bk-quote-meta">' +
            '<span class="bk-quote-src">' + (q.page != null ? "стр. " + q.page + " · " : "") + esc(fmtDateDot(q.createdAt)) + '</span>' +
            '<div class="bk-quote-acts">' +
            ttsBtnHTML("quote:" + q.id, txt, "Слушать", "Стоп") +
            '<button type="button" class="bk-ibtn bk-card-make" data-bk="quote-to-card" data-id="' + esc(q.id) + '" aria-label="Создать карточку из цитаты" title="Создать карточку">' + ICON_CARD + '</button>' +
            '<button type="button" class="bk-ibtn bk-card-del" data-bk="del-quote" data-id="' + esc(q.id) + '" aria-label="Удалить цитату" title="Удалить цитату">' + ICON_TRASH + '</button>' +
            '</div></div></article>';
    }

    function quotesHTML(b) {
        var quotes = quotesFor(b.id);
        var total = num(b.totalPages, 0);
        return '<section class="bk-panel" id="bk-quotes">' +
            '<div class="bk-sec-head"><div class="bk-sec-title">' + ICON_QUOTE + '<span>Цитаты и выделения</span></div><span class="bk-sec-count">' + quotes.length + '</span></div>' +
            '<form class="bk-quoteform" data-bk-form="quote" data-id="' + esc(b.id) + '">' +
            '<div class="bk-field"><label class="bk-label" for="bk-q-text">Цитата или фрагмент</label>' +
            '<textarea class="bk-textarea" id="bk-q-text" name="text" rows="2" maxlength="2000" placeholder="Вставь фразу из книги или выдели её в тексте читалки…" required></textarea></div>' +
            '<div class="bk-quoteform-row">' +
            '<div class="bk-field"><label class="bk-label" for="bk-q-page">Страница</label>' +
            '<input class="bk-input" id="bk-q-page" type="number" name="page" inputmode="numeric" min="0"' + (total > 0 ? ' max="' + total + '"' : "") + ' placeholder="—"></div>' +
            '<div class="bk-field"><label class="bk-label" for="bk-q-note">Заметка · необязательно</label>' +
            '<input class="bk-input" id="bk-q-note" type="text" name="note" maxlength="600" placeholder="Почему это важно"></div>' +
            '</div>' +
            '<div class="bk-quoteform-acts"><span class="bk-quoteform-hint">Цитата останется в книге — из неё можно создать карточку.</span>' +
            '<button type="submit" class="bk-btn bk-btn-amber">Сохранить цитату</button></div>' +
            '</form>' +
            (quotes.length
                ? '<div class="bk-quotes">' + quotes.map(quoteHTML).join("") + '</div>'
                : '<div class="bk-quotes-empty">Пока нет цитат. Сохрани фразу, которая зацепила, — она появится здесь.</div>') +
            '</section>';
    }

    function flashCardHTML(c) {
        var bk = c.bookId != null ? findBook(c.bookId) : null;
        var source = esc(bk ? bk.title : "Без книги");
        var text = c.front + ". Ответ: " + c.back;
        var meta = '<span>' + source + '</span>';
        if (c.reviews > 0) {
            meta += '<span>·</span><span>повторов: ' + c.reviews + (c.lastResult === "know" ? " · знаю" : (c.lastResult === "again" ? " · на повтор" : "")) + '</span>';
        }
        return '<div class="bk-flash-row" data-card-id="' + esc(c.id) + '">' +
            '<div class="bk-flash-main">' +
            '<div class="bk-flash-front">' + esc(c.front) + '</div>' +
            '<div class="bk-flash-back">' + esc(c.back) + '</div>' +
            '<div class="bk-flash-meta"><span class="bk-flash-dot"></span>' + meta + '</div>' +
            '</div>' +
            '<div class="bk-flash-acts">' +
            ttsBtnHTML("card:" + c.id, text, "Слушать", "Стоп") +
            '<button type="button" class="bk-ibtn bk-card-del" data-bk="del-card" data-id="' + esc(c.id) + '" aria-label="Удалить карточку" title="Удалить карточку">' + ICON_TRASH + '</button>' +
            '</div></div>';
    }

    function cardsHTML(b) {
        var cards = cardsFor(b.id);
        return '<section class="bk-panel" id="bk-cards">' +
            '<div class="bk-sec-head"><div class="bk-sec-title">' + ICON_CARD + '<span>Карточки для повторения</span></div><span class="bk-sec-count">' + cards.length + '</span></div>' +
            '<div class="bk-hero-actions" style="margin-top:0;margin-bottom:10px">' +
            '<button type="button" class="bk-btn bk-btn-amber" data-bk="card-add" data-id="' + esc(b.id) + '">+ Новая карточка</button>' +
            (cards.length ? '<button type="button" class="bk-btn" data-bk="review-start" data-id="' + esc(b.id) + '">Повторить книгу</button>' : '') +
            '</div>' +
            (cards.length
                ? '<div class="bk-flash-list">' + cards.map(flashCardHTML).join("") + '</div>'
                : '<div class="bk-quotes-empty">Карточка — короткий вопрос и ответ. Создай вручную или из любой цитаты выше.</div>') +
            '</section>';
    }

    function fmtTime(seconds) {
        var s = Math.max(0, Math.floor(seconds));
        var h = Math.floor(s / 3600);
        var m = Math.floor((s % 3600) / 60);
        var sec = s % 60;
        if (h > 0) return h + ":" + pad2(m) + ":" + pad2(sec);
        return pad2(m) + ":" + pad2(sec);
    }

    function timerHTML(b) {
        var active = timer.active;
        var tbook = active ? findBook(timer.bookId) : null;
        var running = active && !timer.paused;
        var secs = elapsedSeconds();
        var statusText = active
            ? (timer.paused ? "ПАУЗА" : "СЕССИЯ ИДЁТ")
            : "СЕССИЯ НЕ ЗАПУЩЕНА";
        var actions = active
            ? '<button type="button" class="bk-btn" data-bk="timer-toggle">' + (timer.paused ? "Продолжить" : "Пауза") + '</button>' +
            '<button type="button" class="bk-btn bk-btn-amber" data-bk="timer-finish">Завершить</button>'
            : '<button type="button" class="bk-btn bk-btn-amber" data-bk="timer-start" data-id="' + esc(b.id) + '">Начать сессию</button>';

        return '<section class="bk-panel bk-timer">' +
            '<div class="bk-sec-head"><span>Таймер чтения</span><span class="bk-live' + (running ? " on" : "") + '"><i></i>' + statusText + '</span></div>' +
            '<div class="bk-timer-screen">' +
            '<div id="bk-timer-display" class="bk-timer-time">' + fmtTime(secs) + '</div>' +
            '<div class="bk-timer-sub">' + esc(tbook ? tbook.title : "Читай в своём темпе — время засчитается в статистику") + '</div>' +
            '</div>' +
            '<div class="bk-timer-actions">' + actions + '</div>' +
            (S.lastSummary && !active ? '<div class="bk-lastsum"><span>Последняя сессия</span><b>' + esc(S.lastSummary) + '</b></div>' : '') +
            '</section>';
    }

    function viewDetail(b) {
        var notes = notesFor(b.id);
        var summary = b.title + (b.author ? ", " + b.author : "") + ". " +
            "Прочитано " + Math.round(num(b.currentPage, 0)) +
            (num(b.totalPages, 0) > 0 ? " из " + Math.round(num(b.totalPages, 0)) + " страниц. " : " страниц. ") +
            (b.description ? String(b.description).trim() + " " : "") +
            "Цитат: " + quotesFor(b.id).length + ". Карточек: " + cardsFor(b.id).length + ".";
        return '<div class="bk-detail-top">' +
            '<button type="button" class="bk-back" data-bk="back">← Библиотека</button>' +
            '<button type="button" class="bk-btn bk-btn-sm" data-bk="edit" data-id="' + esc(b.id) + '">Изменить</button>' +
            '</div>' +
            '<div class="bk-detail-hero">' +
            coverHTML(b, "detail", false) +
            '<div class="bk-detail-info">' +
            '<div class="bk-kicker">' + esc(STATUS_LABEL[b.status] || "") + '</div>' +
            '<h1 class="bk-detail-title">' + esc(b.title) + '</h1>' +
            '<div class="bk-detail-author">' + esc(b.author || "автор не указан") + '</div>' +
            '<div class="bk-detail-tags"><span class="bk-tag">' + esc(b.category) + '</span>' + starsHTML(b.rating, true) + '</div>' +
            '</div></div>' +
            ttsBtnHTML("book:" + b.id, summary, "Слушать о книге", "Остановить", "bk-btn bk-detail-listen") +
            detailProgressHTML(b) +
            fileHTML(b) +
            quotesHTML(b) +
            cardsHTML(b) +
            notesHTML(b, notes) +
            timerHTML(b);
    }

    /* ----------------------------------------------------------- statistics -- */

    function last30Cutoff() {
        return shiftDate(-29);
    }

    function localStats(days) {
        var year = new Date().getFullYear();
        var doneBooks = DB.books.filter(function (b) { return b.status === "done"; });
        var readYear = doneBooks.filter(function (b) {
            var d = parseDay(b.finishedAt || b.updatedAt);
            return d && d.getFullYear() === year;
        }).length;

        var byDate = {};
        var pagesTotal = 0;
        var timedPages = 0;
        var timedMinutes = 0;
        var catMap = {};
        for (var i = 0; i < DB.logs.length; i++) {
            var l = DB.logs[i];
            var p = Math.max(0, Math.round(num(l.pages, 0)));
            pagesTotal += p;
            if (l.loggedOn) byDate[l.loggedOn] = (byDate[l.loggedOn] || 0) + p;
            var mins = Math.max(0, Math.round(num(l.minutes, 0)));
            if (mins > 0) {
                timedPages += p;
                timedMinutes += mins;
            }
            var b = findBook(l.bookId);
            var cat = b && b.category ? b.category : "Другое";
            if (!catMap[cat]) catMap[cat] = { category: cat, books: 0, pages: 0, ids: {} };
            catMap[cat].pages += p;
            catMap[cat].ids[String(l.bookId)] = 1;
        }

        var cutoff = last30Cutoff();
        var pages30 = 0;
        Object.keys(byDate).forEach(function (d) {
            if (d >= cutoff && d <= today()) pages30 += byDate[d];
        });

        var daily = lastNDates(days).map(function (d) {
            return { date: d, pages: byDate[d] || 0 };
        });

        var streak = 0;
        var start = byDate[today()] > 0 ? 0 : (byDate[shiftDate(-1)] > 0 ? -1 : null);
        if (start != null) {
            streak = 1;
            var k = 1;
            while (byDate[shiftDate(start - k)] > 0) {
                streak += 1;
                k += 1;
                if (streak > 10000) break;
            }
        }

        var cats = Object.keys(catMap).map(function (k) {
            return {
                category: catMap[k].category,
                pages: catMap[k].pages,
                books: Object.keys(catMap[k].ids).length
            };
        }).filter(function (c) { return c.pages > 0; }).sort(function (a, b) { return b.pages - a.pages; });

        return {
            booksReadTotal: doneBooks.length,
            booksReadYear: readYear,
            goalBooks: DB.goal.targetBooks,
            goalYear: DB.goal.year,
            pagesTotal: pagesTotal,
            pages30: pages30,
            pagesPerDay30: pages30 / 30,
            pagesPerHour: timedMinutes > 0 ? (timedPages / (timedMinutes / 60)) : null,
            streakDays: streak,
            daily: daily,
            categories: cats
        };
    }

    function normalizeDaily(arr, days) {
        var map = {};
        (arr || []).forEach(function (x) {
            if (x && x.date) map[String(x.date).slice(0, 10)] = Math.max(0, Math.round(num(x.pages, 0)));
        });
        return lastNDates(days).map(function (d) {
            return { date: d, pages: map[d] || 0 };
        });
    }

    function statsFor(days) {
        if (S.remote && S.serverStats) {
            var ss = S.serverStats;
            return {
                booksReadTotal: Math.round(num(ss.booksReadTotal, 0)),
                booksReadYear: Math.round(num(ss.booksReadYear, 0)),
                goalBooks: Math.round(num(ss.goalBooks, DB.goal.targetBooks)),
                goalYear: Math.round(num(ss.goalYear, DB.goal.year)),
                pagesTotal: Math.round(num(ss.pagesTotal, 0)),
                pages30: Math.round(num(ss.pages30, 0)),
                pagesPerDay30: num(ss.pagesPerDay30, 0),
                pagesPerHour: ss.pagesPerHour == null ? null : num(ss.pagesPerHour, 0),
                streakDays: Math.round(num(ss.streakDays, 0)),
                daily: normalizeDaily(ss.daily, days),
                categories: Array.isArray(ss.categories) ? ss.categories : []
            };
        }
        return localStats(days);
    }

    function kpiCard(label, valueHTML, noteHTML) {
        return '<div class="bk-kpi">' +
            '<div class="bk-kpi-k">' + esc(label) + '</div>' +
            '<div class="bk-kpi-v">' + valueHTML + '</div>' +
            '<div class="bk-kpi-n">' + noteHTML + '</div>' +
            '</div>';
    }

    function chartHTML(daily, range) {
        var W = 340, H = 152, top = 10, bottom = 24, left = 4, right = 4;
        var plotH = H - top - bottom;
        var plotW = W - left - right;
        var n = daily.length;
        var max = 1;
        daily.forEach(function (d) { if (d.pages > max) max = d.pages; });
        var step = plotW / n;
        var barW = Math.max(3, Math.min(16, step * 0.58));
        var labelEvery = n > 20 ? 5 : 2;
        var labelOffset = n > 20 ? 4 : 1;
        var parts = [];

        parts.push('<svg class="bk-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Прочитанные страницы по дням">');
        parts.push('<defs>');
        parts.push('<linearGradient id="bk-bar-grad" x1="0" y1="0" x2="0" y2="1">');
        parts.push('<stop offset="0" stop-color="#a63a24"/><stop offset="1" stop-color="#b5482e"/>');
        parts.push('</linearGradient>');
        parts.push('<linearGradient id="bk-ring-grad" x1="0" y1="0" x2="1" y2="1">');
        parts.push('<stop offset="0" stop-color="#a63a24"/><stop offset="1" stop-color="#b5482e"/>');
        parts.push('</linearGradient>');
        parts.push('</defs>');
        parts.push('<line class="bk-grid-line" x1="' + left + '" y1="' + (top + plotH / 2) + '" x2="' + (W - right) + '" y2="' + (top + plotH / 2) + '"/>');
        parts.push('<line class="bk-grid-line" x1="' + left + '" y1="' + (top + plotH) + '" x2="' + (W - right) + '" y2="' + (top + plotH) + '"/>');

        for (var i = 0; i < n; i++) {
            var p = daily[i].pages;
            var h = p > 0 ? Math.max(4, (p / max) * plotH) : 2;
            var x = left + step * i + (step - barW) / 2;
            var y = top + plotH - h;
            var hitX = left + step * i;
            parts.push('<rect class="bk-hit" x="' + hitX.toFixed(1) + '" y="' + top + '" width="' + step.toFixed(1) + '" height="' + plotH + '" data-date="' + daily[i].date + '" data-pages="' + p + '" tabindex="0" aria-label="' + daily[i].date + ': ' + p + ' страниц"/>');
            parts.push('<rect class="bk-bar-rect' + (p > 0 ? "" : " zero") + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="2" style="animation-delay:' + (i * 14) + 'ms" pointer-events="none"><title>' + daily[i].date + ' · ' + p + ' стр.</title></rect>');
            if (i % labelEvery === labelOffset) {
                var d = parseDay(daily[i].date);
                var lbl = d ? (d.getDate() + "." + pad2(d.getMonth() + 1)) : "";
                parts.push('<text class="bk-axis" x="' + (x + barW / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + lbl + '</text>');
            }
        }
        parts.push('</svg>');
        parts.push('<div class="bk-chart-tip" hidden></div>');
        return '<div class="bk-chart-wrap" data-chart data-range="' + range + '">' + parts.join("") + '</div>';
    }

    function categoriesHTML(cats) {
        if (!cats || !cats.length) {
            return '<div class="bk-empty-mini">Пока нет страниц по категориям — начни читать, и здесь появится распределение.</div>';
        }
        var total = 0;
        cats.forEach(function (c) { total += Math.max(0, num(c.pages, 0)); });
        total = total || 1;
        var top = cats.slice().sort(function (a, b) { return num(b.pages, 0) - num(a.pages, 0); }).slice(0, 6);
        return '<div class="bk-cats">' + top.map(function (c) {
            var p = Math.max(0, Math.round(num(c.pages, 0)));
            var pct = Math.round((p / total) * 100);
            return '<div class="bk-cat">' +
                '<div class="bk-cat-top"><span class="bk-cat-name">' + esc(c.category || "Другое") + '</span>' +
                '<span class="bk-cat-val"><b>' + pct + '%</b> · ' + fmtNum(p) + ' стр.</span></div>' +
                '<div class="bk-cat-bar"><i style="width:' + clamp(pct, 1, 100) + '%"></i></div>' +
                '</div>';
        }).join("") + '</div>';
    }

    function viewStats() {
        var s = statsFor(30);
        var chart = statsFor(S.dailyRange);
        var goal = DB.goal;
        var year = goal.year || new Date().getFullYear();
        var target = Math.max(1, Math.round(num(goal.targetBooks, 24)));
        var read = Math.max(0, s.booksReadYear);
        var pct = clamp(Math.round((read / target) * 100), 0, 100);
        var speed = num(s.pagesPerDay30, 0);
        var t = bookTempoAll();
        var perHour = s.pagesPerHour != null ? s.pagesPerHour : (t.samplePages >= 2 ? t.pagesPerHour : null);
        var left = Math.max(0, target - read);

        return headerHTML({ title: "Статистика", add: false }) + segHTML() +
            '<div class="bk-kpis">' +
            kpiCard("Прочитано книг",
                fmtNum(s.booksReadTotal) + ' <small>' + plural(s.booksReadTotal, ["книга", "книги", "книг"]) + '</small>',
                'за год: <b>' + fmtNum(read) + '</b>') +
            kpiCard("Прочитано страниц",
                fmtNum(s.pagesTotal) + ' <small>стр.</small>',
                'за 30 дней: <b>' + fmtNum(s.pages30) + '</b>') +
            kpiCard("Средняя скорость",
                fmtDec(speed) + ' <small>стр/день</small>',
                perHour == null ? "по таймеру: нет данных" : 'по таймеру: <b>' + fmtDec(perHour) + ' стр/ч</b>') +
            kpiCard("Стрик чтения",
                fmtNum(s.streakDays) + ' <small>' + plural(s.streakDays, ["день", "дня", "дней"]) + '</small>',
                s.streakDays > 0 ? "дней подряд · не прерывай" : "начни новую серию сегодня") +
            '</div>' +

            '<section class="bk-panel bk-tempo-panel bk-anim">' +
            '<div class="bk-sec-head"><span>Твой темп по таймеру</span><span>' +
            (t.samplePages ? fmtNum(t.samplePages) + ' стр. замера' : 'нет данных') + '</span></div>' +
            '<div class="bk-tempo-grid">' +
            '<div class="bk-tempo-cell"><b>' + (t.samplePages ? fmtDec(t.pagesPerHour) : "—") + '</b><span>стр/час</span></div>' +
            '<div class="bk-tempo-cell"><b>' + (t.samplePages ? fmtDec(t.secondsPerPage) : "—") + '</b><span>сек/страница</span></div>' +
            '<div class="bk-tempo-cell"><b>' + (t.samplePages ? fmtTime(Math.round(t.medianSeconds)) : "—") + '</b><span>медиана</span></div>' +
            '</div>' +
            '<div class="bk-tempo-note">Таймер идёт сам, пока открыта читалка: считает время на каждой странице, простой дольше 5 минут пропускает. «Стр/час» — средняя скорость по вашим замерам.</div>' +
            '</section>' +

            '<section class="bk-panel bk-anim">' +
            '<div class="bk-goal">' +
            '<div class="bk-ring-wrap" aria-label="Годовая цель: ' + pct + '%">' +
            '<svg viewBox="0 0 120 120" aria-hidden="true">' +
            '<circle class="bk-ring-track" cx="60" cy="60" r="46"/>' +
            '<circle class="bk-ring-val" cx="60" cy="60" r="46" data-circ="289.03" data-pct="' + pct + '"/>' +
            '</svg>' +
            '<div class="bk-ring-c"><b>' + pct + '%</b><span>' + read + ' / ' + target + '</span></div>' +
            '</div>' +
            '<div class="bk-goal-body">' +
            '<div class="bk-kicker">Цель на ' + year + ' год</div>' +
            '<div class="bk-goal-title">' + read + ' из ' + target + ' ' + plural(target, ["книги", "книг", "книг"]) + '</div>' +
            '<div class="bk-goal-note">' + (left > 0
                ? "осталось " + left + ' ' + plural(left, ["книга", "книги", "книг"]) + " до цели · можно изменить в любой момент"
                : "цель выполнена — можно поднять план на год") + '</div>' +
            '<button type="button" class="bk-btn bk-btn-sm" data-bk="goal">Изменить цель</button>' +
            '</div></div></section>' +

            '<section class="bk-panel bk-anim">' +
            '<div class="bk-chart-head">' +
            '<div class="bk-sec-head"><span>Активность по дням</span><span>страницы</span></div>' +
            '<div class="bk-range" role="group" aria-label="Период графика">' +
            '<button type="button" class="' + (S.dailyRange === 14 ? "on" : "") + '" data-bk="range" data-days="14">14</button>' +
            '<button type="button" class="' + (S.dailyRange === 30 ? "on" : "") + '" data-bk="range" data-days="30">30</button>' +
            '</div></div>' +
            chartHTML(chart.daily, S.dailyRange) +
            '</section>' +

            '<section class="bk-panel bk-anim">' +
            '<div class="bk-sec-head"><span>Распределение по категориям</span><span>по страницам</span></div>' +
            categoriesHTML(s.categories) +
            '</section>' +

            '<div class="bk-empty-mini" style="text-align:center;padding-top:2px">Стрик считается по дням с прочитанными страницами. ' +
            'Данные о сессиях хранятся на этом устройстве.</div>';
    }

    /* ------------------------------------------------------------- review -- */

    function reviewSort(list) {
        function rank(c) { return c.lastResult === "again" ? 0 : (c.lastResult === "know" ? 2 : 1); }
        return list.slice().sort(function (a, b) {
            var d = rank(a) - rank(b);
            if (d !== 0) return d;
            return String(a.lastReviewedAt || a.createdAt || "").localeCompare(String(b.lastReviewedAt || b.createdAt || ""));
        });
    }

    function reviewIntroHTML() {
        var total = DB.cards.length;
        var rv = normalizeReview(DB.review);
        var learned = DB.cards.filter(function (c) { return c.lastResult === "know"; }).length;
        var hard = DB.cards.filter(function (c) { return c.lastResult === "again"; }).length;
        var intro = '<section class="bk-panel bk-anim">' +
            '<div class="bk-sec-head"><span>Тренировка памяти</span><span>флеш-карточки</span></div>' +
            '<div class="bk-review-intro">' + ICON_CARD + '<div><b>' + (total ? "Повтори главное из прочитанного" : "Повторить пока нечего") + '</b>' +
            '<p>' + (total
                ? "Открывай ответ и оценивай себя честно. Карточки «Повторить» возвращаются в конец круга, пока не отметишь «Знаю»."
                : "Создай карточку из цитаты или вручную в книге, затем вернись сюда, чтобы проверить себя.") + '</p></div></div>' +
            '<div class="bk-review-stats">' +
            '<div class="bk-review-stat"><b>' + total + '</b><span>всего карточек</span></div>' +
            '<div class="bk-review-stat good"><b>' + learned + '</b><span>знаю</span></div>' +
            '<div class="bk-review-stat"><b>' + hard + '</b><span>на повтор</span></div>' +
            '</div>' +
            '<div class="bk-review-session"><span>Ответов: <b>' + fmtNum(rv.total) + '</b></span><span>Сессий: <b>' + fmtNum(rv.sessions) + '</b></span><span>Знаю: <b>' + fmtNum(rv.known) + '</b></span></div>' +
            (total ? '<button type="button" class="bk-btn bk-btn-amber" style="width:100%" data-bk="review-start">Начать повторение · ' + total + '</button>' : '') +
            '</section>';
        if (!total) return intro;
        return intro + '<section class="bk-panel bk-anim">' +
            '<div class="bk-sec-head"><div class="bk-sec-title">' + ICON_CARD + '<span>Все карточки</span></div><span class="bk-sec-count">' + total + ' ' + plural(total, ["карточка", "карточки", "карточек"]) + '</span></div>' +
            '<div class="bk-flash-list">' + reviewSort(DB.cards).map(flashCardHTML).join("") + '</div>' +
            '</section>';
    }

    function reviewSessionHTML() {
        var st = S.review;
        var card = findCard(st.queue[0]);
        if (!card) return "";
        var bk = card.bookId != null ? findBook(card.bookId) : null;
        var seen = {};
        for (var i = 0; i < st.queue.length; i++) seen[String(st.queue[i])] = 1;
        var left = 0;
        for (var k in seen) if (Object.prototype.hasOwnProperty.call(seen, k)) left++;
        var mastered = Math.max(0, st.initial - left);
        var pct = st.initial > 0 ? Math.round(mastered / st.initial * 100) : 0;
        var src = bk ? bk.title : "Общая карточка";
        var listen = card.front + (st.revealed ? ". Ответ: " + card.back : "");
        return '<section class="bk-panel bk-reviewpanel bk-anim">' +
            '<div class="bk-review-head"><div><div class="bk-kicker">Сессия повторения</div>' +
            '<div class="bk-review-sub">' + esc(src) + '</div></div>' +
            '<button type="button" class="bk-review-close" data-bk="review-exit">Завершить</button></div>' +
            '<div class="bk-review-bar"><i style="width:' + pct + '%"></i></div>' +
            '<div class="bk-review-body">' +
            '<div class="bk-review-kind"><span>' + esc(src) + '</span><span class="bk-review-count">Освоено ' + mastered + ' / ' + st.initial + '</span></div>' +
            '<div class="bk-review-card">' +
            '<div class="bk-review-label">Вопрос</div>' +
            '<div class="bk-review-front">' + esc(card.front) + '</div>' +
            (st.revealed ? '<div class="bk-review-answer"><div class="bk-review-label">Ответ</div><div class="bk-review-back">' + esc(card.back) + '</div></div>' : '') +
            '</div>' +
            '<div class="bk-review-actions">' +
            (st.revealed
                ? '<div class="bk-review-rate">' +
                  '<button type="button" class="bk-btn bk-btn-again" data-bk="review-rate" data-result="again">Повторить<small>вернётся в конец круга</small></button>' +
                  '<button type="button" class="bk-btn bk-btn-know" data-bk="review-rate" data-result="know">Знаю<small>больше не показывать сейчас</small></button>' +
                  '</div>'
                : '<button type="button" class="bk-btn bk-btn-amber" data-bk="review-reveal">Показать ответ</button>') +
            ttsBtnHTML("card:" + card.id, listen, st.revealed ? "Озвучить вопрос и ответ" : "Озвучить вопрос", "Остановить", "bk-review-tts") +
            '</div>' +
            '<div class="bk-review-hint">Ответь вслух или про себя, затем открой ответ и оцени себя честно.</div>' +
            '<div class="bk-review-session"><span>В круге: <b>' + st.queue.length + '</b></span><span>Ответов: <b>' + (st.known + st.again) + '</b></span><span>Знаю: <b>' + st.known + '</b></span><span>На повтор: <b>' + st.again + '</b></span></div>' +
            '</div></section>';
    }

    function reviewDoneHTML() {
        var st = S.review;
        var total = st.known + st.again;
        return '<section class="bk-panel bk-reviewpanel bk-anim"><div class="bk-review-done">' +
            '<div class="bk-review-done-art">' + ICON_CHECK + '</div>' +
            '<div class="bk-kicker" style="color:var(--bk-amber);margin-bottom:5px">Сессия завершена</div>' +
            '<h3>Круг замкнут</h3>' +
            '<p>' + (total ? "Ты дал " + total + " " + plural(total, ["ответ", "ответа", "ответов"]) + " и разобрал все карточки этой сессии." : "В этой сессии не осталось карточек.") + '</p>' +
            '<div class="bk-review-stats">' +
            '<div class="bk-review-stat good"><b>' + st.known + '</b><span>знаю</span></div>' +
            '<div class="bk-review-stat"><b>' + st.again + '</b><span>повторить</span></div>' +
            '<div class="bk-review-stat"><b>' + st.initial + '</b><span>карточек</span></div>' +
            '</div>' +
            '<div class="bk-review-done-acts">' +
            '<button type="button" class="bk-btn bk-btn-amber" data-bk="review-again" data-id="' + esc(st.bookId == null ? "" : st.bookId) + '">Начать ещё раз</button>' +
            '<button type="button" class="bk-btn" data-bk="review-exit">К повторению</button>' +
            '</div></div></section>';
    }

    function viewReview() {
        var st = S.review;
        st.queue = st.queue.filter(function (cid) { return !!findCard(cid); });
        if (st.active && !st.queue.length) completeReview(st);
        var head = headerHTML({ title: "Повторение", sub: "Флеш-карточки по книгам", add: false, import: false }) + segHTML();
        if (st.active && st.queue.length) return head + reviewSessionHTML();
        if (st.completed) return head + reviewDoneHTML();
        return head + reviewIntroHTML();
    }

    function skeletonHTML() {
        return '<div class="bk-root">' + headerHTML() + segHTML() +
            '<div class="bk-skel bk-skel-hero"></div>' +
            '<div class="bk-skel-grid">' +
            '<div class="bk-skel bk-skel-card"></div><div class="bk-skel bk-skel-card"></div>' +
            '<div class="bk-skel bk-skel-card"></div><div class="bk-skel bk-skel-card"></div>' +
            '</div></div>';
    }

    function render() {
        var host = byId("view-books");
        if (!host) return;
        if (!S.loaded) {
            host.innerHTML = skeletonHTML();
            if (!S.loading) loadStore();
            return;
        }
        if (!host.classList.contains("active")) return;
        try {
            var open = S.openId != null ? findBook(S.openId) : null;
            if (S.openId != null && !open) S.openId = null;
            var html;
            if (S.tab === "review") html = viewReview();
            else if (S.tab === "stats") html = viewStats();
            else if (open) html = viewDetail(open);
            else html = viewLibrary();
            host.innerHTML = '<div class="bk-root">' + html + '</div>';
            if (TTS.speaking && TTS.key !== "reader") {
                var keepTts = false;
                var ttsLeft = host.querySelectorAll("[data-tts]");
                for (var ti = 0; ti < ttsLeft.length; ti++) {
                    if (ttsLeft[ti].getAttribute("data-tts") === TTS.key) { keepTts = true; break; }
                }
                if (!keepTts) ttsStop(true);
            }
            bindRoot(host);
            if (S.tab === "stats") bindStats(host);
            ttsSync();
            fixHeader();
        } catch (e) {
            try { console.warn("[books] render", e); } catch (e2) { }
            host.innerHTML = '<div class="bk-root"><div class="bk-empty"><div><b>Не удалось отрисовать раздел</b>' +
                '<p>Обнови экран — данные не потеряны.</p></div></div></div>';
        }
    }

    function fixHeader() {
        try {
            var v = byId("view-books");
            if (!v || !v.classList.contains("active")) return;
            var n = document.querySelector("#u2-top [data-u2-title]");
            if (n && (n.textContent === "books" || !n.textContent)) n.textContent = "Книги";
        } catch (e) { }
    }

    /* ------------------------------------------------------------- bindings -- */

    function bindRoot(host) {
        if (host.__bkBound) return;
        host.__bkBound = true;
        host.addEventListener("click", function (e) {
            var t = e.target && e.target.closest ? e.target.closest("[data-bk]") : null;
            if (!t || !host.contains(t)) return;
            var act = t.getAttribute("data-bk");
            var id = t.getAttribute("data-id");
            if (act === "open") {
                openBook(id);
            } else if (act === "add") {
                openBookModal(null);
            } else if (act === "import") {
                pickFile(function (file) { importFile(file, null); });
            } else if (act === "attach") {
                var target = findBook(id);
                if (!target) return;
                pickFile(function (file) { importFile(file, target.id); });
            } else if (act === "read") {
                openReader(id);
            } else if (act === "edit") {
                openBookModal(findBook(id));
            } else if (act === "back") {
                S.openId = null;
                render();
            } else if (act === "tab") {
                setTab(t.getAttribute("data-tab"));
            } else if (act === "filter") {
                S.filter = t.getAttribute("data-filter") || "all";
                S.openId = null;
                render();
            } else if (act === "add-pages") {
                var b = findBook(id);
                if (!b) return;
                setPage(b.id, num(b.currentPage, 0) + num(t.getAttribute("data-delta"), 0));
            } else if (act === "timer-start") {
                startTimer(id);
            } else if (act === "timer-toggle") {
                toggleTimer();
            } else if (act === "timer-finish") {
                finishFlow();
            } else if (act === "del-note") {
                deleteNote(id);
            } else if (act === "tts") {
                ttsToggleFromButton(t);
            } else if (act === "del-quote") {
                deleteQuote(id);
            } else if (act === "quote-to-card") {
                openQuoteToCard(id);
            } else if (act === "card-add") {
                openCardModal(id || null, null);
            } else if (act === "del-card") {
                deleteCard(id);
            } else if (act === "review-start") {
                startReview(id || null);
            } else if (act === "review-exit") {
                exitReview();
            } else if (act === "review-reveal") {
                ttsStop(true);
                S.review.revealed = true;
                render();
            } else if (act === "review-rate") {
                ttsStop(true);
                reviewAnswer(t.getAttribute("data-result") === "again" ? "again" : "know");
            } else if (act === "review-again") {
                startReview(id || null);
            } else if (act === "goal") {
                openGoalModal();
            } else if (act === "range") {
                S.dailyRange = Number(t.getAttribute("data-days")) === 30 ? 30 : 14;
                render();
            } else if (act === "demo-load") {
                loadDemoAction();
            } else if (act === "demo-clear") {
                clearDemo(true);
                S.demoDismissed = true;
                S.serverStats = null;
                toast("ДЕМО ОЧИЩЕНО");
                render();
            } else if (act === "done-prompt") {
                openDoneModal(id);
            }
        });

        host.addEventListener("submit", function (e) {
            var f = e.target && e.target.closest ? e.target.closest("[data-bk-form]") : null;
            if (!f) return;
            e.preventDefault();
            var kind = f.getAttribute("data-bk-form");
            var id = f.getAttribute("data-id");
            if (kind === "page") {
                var input = f.querySelector('input[name="page"]');
                var val = input ? String(input.value || "").trim() : "";
                if (val === "") {
                    toast("ВВЕДИ СТРАНИЦУ");
                    return;
                }
                setPage(id, val);
            } else if (kind === "note") {
                var textEl = f.querySelector('textarea[name="text"]');
                var pageEl = f.querySelector('input[name="page"]');
                var text = textEl ? textEl.value : "";
                if (!String(text || "").trim()) {
                    toast("НАПИШИ МЫСЛЬ");
                    if (textEl) textEl.focus();
                    return;
                }
                var pg = pageEl && String(pageEl.value || "").trim() !== "" ? pageEl.value : null;
                addNote(id, pg, text);
            } else if (kind === "quote") {
                var qTextEl = f.querySelector('textarea[name="text"]');
                var qPageEl = f.querySelector('input[name="page"]');
                var qNoteEl = f.querySelector('input[name="note"]');
                var qText = qTextEl ? qTextEl.value : "";
                if (!String(qText || "").trim()) {
                    toast("НАПИШИ ЦИТАТУ");
                    if (qTextEl) qTextEl.focus();
                    return;
                }
                var qPg = qPageEl && String(qPageEl.value || "").trim() !== "" ? qPageEl.value : null;
                var qNote = qNoteEl ? qNoteEl.value : "";
                addQuote(id, qText, qPg, qNote);
            }
        });

        host.addEventListener("keydown", function (e) {
            if (e.key !== "Enter" && e.key !== " ") return;
            var t = e.target && e.target.closest ? e.target.closest('[data-bk="open"]') : null;
            if (!t) return;
            e.preventDefault();
            openBook(t.getAttribute("data-id"));
        });
    }

    function bindStats(host) {
        var ring = host.querySelector(".bk-ring-val");
        if (ring) {
            var circ = parseFloat(ring.getAttribute("data-circ")) || 289.03;
            var pct = parseFloat(ring.getAttribute("data-pct")) || 0;
            ring.style.strokeDashoffset = String(circ);
            requestAnimationFrame(function () {
                ring.style.strokeDashoffset = String(circ * (1 - pct / 100));
            });
        }

        var wrap = host.querySelector("[data-chart]");
        if (!wrap) return;
        var tip = wrap.querySelector(".bk-chart-tip");
        var svg = wrap.querySelector("svg");
        if (!tip || !svg) return;

        function showTip(rect) {
            var pages = rect.getAttribute("data-pages");
            var date = rect.getAttribute("data-date");
            tip.innerHTML = "<b>" + esc(pages) + " стр.</b><span>" + esc(fmtDateShort(date)) + "</span>";
            tip.hidden = false;
            var x = parseFloat(rect.getAttribute("x") || "0") + parseFloat(rect.getAttribute("width") || "0") / 2;
            var y = parseFloat(rect.getAttribute("y") || "0");
            tip.style.left = (x / 340 * 100) + "%";
            tip.style.top = (y / 152 * 100) + "%";
        }
        function hideTip() { tip.hidden = true; }

        svg.addEventListener("pointerover", function (e) {
            var r = e.target && e.target.closest ? e.target.closest(".bk-hit") : null;
            if (r) showTip(r);
        });
        svg.addEventListener("pointerdown", function (e) {
            var r = e.target && e.target.closest ? e.target.closest(".bk-hit") : null;
            if (r) showTip(r);
        });
        svg.addEventListener("focusin", function (e) {
            var r = e.target && e.target.closest ? e.target.closest(".bk-hit") : null;
            if (r) showTip(r);
        });
        svg.addEventListener("focusout", hideTip);
        svg.addEventListener("pointerleave", hideTip);
    }

    /* ------------------------------------------------------------------ nav -- */

    function setTab(tab) {
        S.tab = tab === "stats" || tab === "review" ? tab : "library";
        if (S.tab === "stats" || S.tab === "review") S.openId = null;
        if (S.tab === "review" && !S.review.active) {
            S.review.completed = false;
            S.review.revealed = false;
            S.review.known = 0;
            S.review.again = 0;
        }
        ttsStop(true);
        render();
        if (S.tab === "review") {
            try { window.scrollTo(0, 0); } catch (e) { }
        }
    }

    function openBook(id) {
        var b = findBook(id);
        if (!b) {
            toast("КНИГА НЕ НАЙДЕНА");
            return;
        }
        S.tab = "library";
        S.openId = b.id;
        if (!S.notesLoaded[String(b.id)]) loadNotes(b.id);
        render();
        try { window.scrollTo(0, 0); } catch (e) { }
    }

    function openBooksView() {
        if (!S.loaded) {
            if (!S.loading) loadStore(); else render();
        } else {
            render();
        }
        setTimeout(fixHeader, 60);
        setTimeout(fixHeader, 150);
    }

    function wrapSwitch() {
        if (typeof window.switchView !== "function") return false;
        if (window.switchView.__bkWrapped) return true;
        var orig = window.switchView;
        var wrapped = function () {
            var r;
            try {
                if (arguments[0] !== "books") ttsStop(true);
                r = orig.apply(this, arguments);
                if (arguments[0] === "books") openBooksView();
            } catch (e) {
                try { console.warn("[books] switch", e); } catch (e2) { }
            }
            return r;
        };
        wrapped.__bkWrapped = true;
        window.switchView = wrapped;
        return true;
    }

    /* ----------------------------------------------------------------- demo -- */

    function loadDemoAction() {
        var real = DB.books.some(function (b) { return !b.demo; });
        if (real) {
            toast("СНАЧАЛА ОЧИСТИ РЕАЛЬНЫЕ КНИГИ");
            return;
        }
        DB = demoData();
        S.demoSaved = true;
        S.demoDismissed = false;
        persistLocal();
        render();
        toast("ДЕМО ЗАГРУЖЕНО ЛОКАЛЬНО");
    }

    /* --------------------------------------------------------------- modals -- */

    var modalEl = null;

    function modalKey(e) {
        if (e.key === "Escape") closeModal();
    }

    function showModal(inner, onMount) {
        closeModal();
        var wrap = document.createElement("div");
        wrap.className = "bk-modal";
        wrap.setAttribute("role", "dialog");
        wrap.setAttribute("aria-modal", "true");
        wrap.innerHTML = '<div class="bk-modal-panel">' + inner + '</div>';
        document.body.appendChild(wrap);
        modalEl = wrap;
        document.body.classList.add("bk-modal-open");
        requestAnimationFrame(function () { wrap.classList.add("open"); });
        wrap.addEventListener("click", function (e) {
            if (e.target === wrap) closeModal();
            var c = e.target && e.target.closest ? e.target.closest("[data-bk-close]") : null;
            if (c) closeModal();
        });
        document.addEventListener("keydown", modalKey);
        if (onMount) onMount(wrap, wrap.querySelector(".bk-modal-panel"));
        return wrap;
    }

    function closeModal() {
        if (modalEl && modalEl.parentNode) {
            try { modalEl.parentNode.removeChild(modalEl); } catch (e) { }
        }
        modalEl = null;
        document.body.classList.remove("bk-modal-open");
        document.removeEventListener("keydown", modalKey);
    }

    function modalHead(kicker, title) {
        return '<div class="bk-modal-head"><div>' +
            '<div class="bk-kicker">' + esc(kicker) + '</div>' +
            '<div class="bk-modal-title">' + esc(title) + '</div>' +
            '</div><button type="button" class="bk-x" data-bk-close aria-label="Закрыть">×</button></div>';
    }

    function bindRate(panel) {
        var pickers = panel.querySelectorAll(".bk-rate");
        for (var i = 0; i < pickers.length; i++) {
            (function (picker) {
                var input = picker.querySelector('input[type="hidden"]');
                picker.addEventListener("click", function (e) {
                    var btn = e.target && e.target.closest ? e.target.closest("[data-rate]") : null;
                    if (!btn) return;
                    var v = clamp(Math.round(num(btn.getAttribute("data-rate"), 0)), 0, 5);
                    var cur = clamp(Math.round(num(picker.getAttribute("data-rate-value"), 0)), 0, 5);
                    if (v === cur && v > 0) v = 0;
                    picker.setAttribute("data-rate-value", String(v));
                    if (input) input.value = String(v);
                    var stars = picker.querySelectorAll("[data-rate]");
                    for (var j = 0; j < stars.length; j++) {
                        var sv = Math.round(num(stars[j].getAttribute("data-rate"), 0));
                        stars[j].classList.toggle("on", sv > 0 && sv <= v);
                    }
                });
            })(pickers[i]);
        }
    }

    function rateHTML(value) {
        var v = clamp(Math.round(num(value, 0)), 0, 5);
        var out = '<div class="bk-rate" data-rate-value="' + v + '">';
        for (var i = 1; i <= 5; i++) {
            out += '<button type="button" class="' + (i <= v ? "on" : "") + '" data-rate="' + i + '" aria-label="Оценка ' + i + '">★</button>';
        }
        out += '<button type="button" class="bk-rate-clear" data-rate="0">сбросить</button>' +
            '<input type="hidden" name="rating" value="' + v + '"></div>';
        return out;
    }

    function optionList(items, selected) {
        return items.map(function (x) {
            return '<option value="' + esc(x[0]) + '"' + (x[0] === selected ? " selected" : "") + '>' + esc(x[1]) + '</option>';
        }).join("");
    }

    function openBookModal(book) {
        var isNew = !book;
        var b = book || {
            title: "", author: "", coverUrl: "", category: "Другое", status: "reading",
            totalPages: 300, currentPage: 0, rating: 0, startedAt: null, finishedAt: null
        };
        var catOptions = CATS.map(function (c) { return [c, c]; });
        var statusOptions = [
            ["reading", "Читаю сейчас"], ["planned", "В планах"],
            ["done", "Прочитано"], ["dropped", "Брошено"]
        ];

        var html = modalHead(isNew ? "Новая книга" : "Редактирование", isNew ? "Добавить на полку" : "Настройки книги") +
            '<form class="bk-form">' +
            '<label class="bk-field"><span class="bk-label">Название</span>' +
            '<input class="bk-input" name="title" required maxlength="200" value="' + esc(b.title) + '" placeholder="Как называется книга"></label>' +
            '<label class="bk-field"><span class="bk-label">Автор</span>' +
            '<input class="bk-input" name="author" maxlength="160" value="' + esc(b.author) + '" placeholder="Необязательно"></label>' +
            '<label class="bk-field"><span class="bk-label">Обложка (URL)</span>' +
            '<input class="bk-input" name="coverUrl" maxlength="1000" value="' + esc(b.coverUrl) + '" placeholder="https://… — если пусто, будет градиент"></label>' +
            '<div class="bk-form-grid">' +
            '<label class="bk-field"><span class="bk-label">Категория</span><select class="bk-input" name="category">' + optionList(catOptions, b.category) + '</select></label>' +
            '<label class="bk-field"><span class="bk-label">Статус</span><select class="bk-input" name="status">' + optionList(statusOptions, b.status) + '</select></label>' +
            '<label class="bk-field"><span class="bk-label">Всего страниц</span>' +
            '<input class="bk-input" type="number" name="totalPages" min="0" max="20000" value="' + num(b.totalPages, 0) + '"></label>' +
            '<label class="bk-field"><span class="bk-label">Текущая страница</span>' +
            '<input class="bk-input" type="number" name="currentPage" min="0" max="20000" value="' + num(b.currentPage, 0) + '"></label>' +
            '</div>' +
            '<div class="bk-field"><span class="bk-label">Личная оценка</span>' + rateHTML(b.rating) + '</div>' +
            '<div class="bk-form-grid">' +
            '<label class="bk-field"><span class="bk-label">Начата</span>' +
            '<input class="bk-input" type="date" name="startedAt" value="' + esc(b.startedAt || "") + '"></label>' +
            '<label class="bk-field"><span class="bk-label">Завершена</span>' +
            '<input class="bk-input" type="date" name="finishedAt" value="' + esc(b.finishedAt || "") + '"></label>' +
            '</div>' +
            '<div class="bk-form-actions">' +
            (isNew ? "" : '<button type="button" class="bk-btn bk-btn-danger" data-bk-delete>Удалить</button>') +
            '<button type="button" class="bk-btn" data-bk-close>Отмена</button>' +
            '<button type="submit" class="bk-btn bk-btn-amber">Сохранить</button>' +
            '</div></form>';

        showModal(html, function (wrap, panel) {
            bindRate(panel);
            var form = panel.querySelector("form");
            if (form) {
                form.addEventListener("submit", async function (e) {
                    e.preventDefault();
                    var fd = new FormData(form);
                    var saved = await saveBook({
                        title: fd.get("title"),
                        author: fd.get("author"),
                        coverUrl: fd.get("coverUrl"),
                        category: fd.get("category"),
                        status: fd.get("status"),
                        totalPages: fd.get("totalPages"),
                        currentPage: fd.get("currentPage"),
                        rating: fd.get("rating"),
                        startedAt: fd.get("startedAt"),
                        finishedAt: fd.get("finishedAt")
                    }, isNew ? null : b.id);
                    if (saved) {
                        closeModal();
                        haptic();
                        toast(isNew ? "КНИГА ДОБАВЛЕНА" : "КНИГА ОБНОВЛЕНА");
                    }
                });
            }
            var del = panel.querySelector("[data-bk-delete]");
            if (del && !isNew) {
                del.addEventListener("click", function () {
                    openConfirm("Удалить книгу?", "«" + b.title + "» исчезнет вместе с заметками и историей чтения. Это действие нельзя отменить.", async function () {
                        await deleteBook(b.id);
                        toast("КНИГА УДАЛЕНА");
                    });
                });
            }
        });
    }

    function openConfirm(title, text, onConfirm) {
        showModal(
            modalHead("Подтверждение", title) +
            '<div class="bk-modal-text">' + esc(text) + '</div>' +
            '<div class="bk-modal-actions">' +
            '<button type="button" class="bk-btn" data-bk-close>Отмена</button>' +
            '<button type="button" class="bk-btn bk-btn-danger" data-bk-ok>Удалить</button>' +
            '</div>', function (wrap, panel) {
                var ok = panel.querySelector("[data-bk-ok]");
                if (ok) ok.addEventListener("click", function () {
                    closeModal();
                    onConfirm();
                });
            });
    }

    function openCardModal(bookId, preset) {
        var sel = bookId != null ? String(bookId) : "";
        var books = DB.books.slice().sort(function (a, b) { return String(a.title).localeCompare(String(b.title), "ru"); });
        var opts = '<option value=""' + (sel === "" ? " selected" : "") + '>Без книги — общая карточка</option>' +
            books.map(function (b) {
                return '<option value="' + esc(String(b.id)) + '"' + (String(b.id) === sel ? " selected" : "") + '>' + esc(b.title) + '</option>';
            }).join("");
        var p = preset || {};
        showModal(
            modalHead("Флеш-карточка", "Новая карточка для повторения") +
            '<form class="bk-form" novalidate>' +
            '<label class="bk-field"><span class="bk-label">Книга</span><select class="bk-input" name="bookId">' + opts + '</select></label>' +
            '<label class="bk-field"><span class="bk-label">Вопрос · лицевая сторона</span>' +
            '<textarea class="bk-textarea" name="front" rows="2" maxlength="1000" required placeholder="О чём хочешь вспомнить?">' + esc(p.front || "") + '</textarea></label>' +
            '<label class="bk-field"><span class="bk-label">Ответ · оборотная сторона</span>' +
            '<textarea class="bk-textarea" name="back" rows="3" maxlength="2000" required placeholder="Ключевая мысль своими словами">' + esc(p.back || "") + '</textarea></label>' +
            '<div class="bk-form-actions">' +
            '<button type="button" class="bk-btn" data-bk-close>Отмена</button>' +
            '<button type="submit" class="bk-btn bk-btn-amber">Создать карточку</button>' +
            '</div></form>', function (wrap, panel) {
                var form = panel.querySelector("form");
                form.addEventListener("submit", async function (e) {
                    e.preventDefault();
                    var fd = new FormData(form);
                    var bookVal = String(fd.get("bookId") || "");
                    var bk = bookVal ? findBook(bookVal) : null;
                    var card = await addCard(fd.get("front"), fd.get("back"), bk ? bk.id : null);
                    if (card) {
                        closeModal();
                        toast("КАРТОЧКА СОЗДАНА");
                    }
                });
            });
    }

    function openQuoteToCard(quoteId) {
        var q = findQuote(quoteId);
        if (!q) { toast("ЦИТАТА НЕ НАЙДЕНА"); return; }
        var bk = findBook(q.bookId);
        var front = q.text.length > 280 ? q.text.slice(0, 277).trim() + "…" : q.text;
        showModal(
            modalHead("Карточка из цитаты", "Что запомнить?") +
            '<div class="bk-quote bk-modal-quote"><p class="bk-quote-text">' + esc(q.text) + '</p>' +
            (q.note ? '<div class="bk-quote-note"><b>Заметка</b><span>' + esc(q.note) + '</span></div>' : '') + '</div>' +
            '<form class="bk-form" novalidate>' +
            '<div class="bk-modal-src">Книга: ' + esc(bk ? bk.title : "Без книги") + '</div>' +
            '<label class="bk-field"><span class="bk-label">Вопрос · лицевая сторона</span>' +
            '<textarea class="bk-textarea" name="front" rows="2" maxlength="1000" required>' + esc(front) + '</textarea></label>' +
            '<label class="bk-field"><span class="bk-label">Ответ · оборотная сторона</span>' +
            '<textarea class="bk-textarea" name="back" rows="3" maxlength="2000" required placeholder="Своими словами: в чём суть цитаты?">' + esc(q.note || "") + '</textarea></label>' +
            '<div class="bk-form-actions">' +
            '<button type="button" class="bk-btn" data-bk-close>Отмена</button>' +
            '<button type="submit" class="bk-btn bk-btn-amber">Создать карточку</button>' +
            '</div></form>', function (wrap, panel) {
                var form = panel.querySelector("form");
                form.addEventListener("submit", async function (e) {
                    e.preventDefault();
                    var fd = new FormData(form);
                    var card = await addCard(fd.get("front"), fd.get("back"), bk ? bk.id : null);
                    if (card) {
                        closeModal();
                        toast("КАРТОЧКА СОЗДАНА");
                    }
                });
            });
    }

    function openGoalModal() {
        var target = Math.max(1, Math.round(num(DB.goal.targetBooks, 24)));
        showModal(
            modalHead("Годовая цель", "Сколько книг за год?") +
            '<div class="bk-modal-text">Цель видна в статистике и помогает держать темп. Её можно менять в любой момент.</div>' +
            '<form class="bk-form">' +
            '<label class="bk-field"><span class="bk-label">Книг за ' + new Date().getFullYear() + '</span>' +
            '<input class="bk-input" type="number" name="target" min="1" max="999" value="' + target + '" inputmode="numeric" required></label>' +
            '<div class="bk-modal-actions">' +
            '<button type="button" class="bk-btn" data-bk-close>Отмена</button>' +
            '<button type="submit" class="bk-btn bk-btn-amber">Сохранить</button>' +
            '</div></form>', function (wrap, panel) {
                var form = panel.querySelector("form");
                form.addEventListener("submit", async function (e) {
                    e.preventDefault();
                    var val = new FormData(form).get("target");
                    await setGoal(val);
                    closeModal();
                    toast("ЦЕЛЬ ОБНОВЛЕНА");
                });
            });
    }

    function openDoneModal(bookId) {
        var b = findBook(bookId);
        if (!b) return;
        var pct = pctOf(b);
        showModal(
            modalHead("Книга дочитана", "Отметить прочитанной?") +
            '<div class="bk-done-pct">' + (pct || 100) + '%</div>' +
            '<div class="bk-done-sub">' + esc(b.title) + '</div>' +
            '<div class="bk-field"><span class="bk-label">Оценка книги</span>' + rateHTML(b.rating) + '</div>' +
            '<div class="bk-modal-actions">' +
            '<button type="button" class="bk-btn" data-bk-close>Позже</button>' +
            '<button type="button" class="bk-btn bk-btn-amber" data-bk-done>Прочитано</button>' +
            '</div>', function (wrap, panel) {
                bindRate(panel);
                var btn = panel.querySelector("[data-bk-done]");
                if (btn) btn.addEventListener("click", async function () {
                    var r = panel.querySelector('input[name="rating"]');
                    var rating = r ? r.value : b.rating;
                    closeModal();
                    await markDone(b.id, rating);
                    haptic();
                    toast("КНИГА ПРОЧИТАНА");
                    try {
                        if (window.Juice && window.Juice.triggerStamp) {
                            window.Juice.triggerStamp("ЗАКРЫТО");
                        }
                    } catch (e) { }
                });
            });
    }

    /* ---------------------------------------------------------------- timer -- */

    function elapsedSeconds() {
        var ms = timer.accumMs;
        if (timer.active && !timer.paused) ms += Date.now() - timer.runStart;
        return Math.max(0, Math.floor(ms / 1000));
    }

    function tickTimer() {
        var el = byId("bk-timer-display");
        if (el) el.textContent = fmtTime(elapsedSeconds());
    }

    function startTimer(bookId) {
        if (timer.active) {
            if (timer.bookId != null && !sameId(timer.bookId, bookId)) toast("СНАЧАЛА ЗАВЕРШИ ТЕКУЩУЮ СЕССИЮ");
            return;
        }
        var b = findBook(bookId);
        if (!b) return;
        timer.active = true;
        timer.paused = false;
        timer.bookId = b.id;
        timer.accumMs = 0;
        timer.runStart = Date.now();
        timer.startedAt = new Date().toISOString();
        if (timer.iv) clearInterval(timer.iv);
        timer.iv = setInterval(tickTimer, 1000);
        tickTimer();
        haptic();
        render();
    }

    function pauseTimer() {
        if (timer.active && !timer.paused) {
            timer.accumMs += Date.now() - timer.runStart;
            timer.paused = true;
        }
    }

    function toggleTimer() {
        if (!timer.active) return;
        if (timer.paused) {
            timer.paused = false;
            timer.runStart = Date.now();
        } else {
            timer.accumMs += Date.now() - timer.runStart;
            timer.paused = true;
        }
        render();
        tickTimer();
    }

    function stopTimer() {
        if (timer.iv) { clearInterval(timer.iv); timer.iv = null; }
        timer.active = false;
        timer.paused = false;
        timer.bookId = null;
        timer.accumMs = 0;
        timer.startedAt = null;
    }

    function finishFlow() {
        if (!timer.active) return;
        pauseTimer();
        render();
        var b = findBook(timer.bookId);
        if (!b) return;
        var mins = Math.max(1, Math.round(elapsedSeconds() / 60));
        var cur = num(b.currentPage, 0);

        showModal(
            modalHead("Завершить сессию", "Сколько прочитал?") +
            '<div class="bk-finish-mins"><b>' + mins + '</b><span>' + plural(mins, ["минута", "минуты", "минут"]) + ' чтения</span></div>' +
            '<div class="bk-modal-text">На какой странице остановился? Если оставить поле пустым, сохраним только время — без страниц.</div>' +
            '<label class="bk-field"><span class="bk-label">Страница окончания</span>' +
            '<input class="bk-input" id="bk-finish-page" type="number" min="0"' + (b.totalPages > 0 ? ' max="' + b.totalPages + '"' : "") + ' inputmode="numeric" placeholder="например, ' + (cur + 1) + '"></label>' +
            '<div class="bk-modal-actions">' +
            '<button type="button" class="bk-btn" data-bk-close>Отмена</button>' +
            '<button type="button" class="bk-btn bk-btn-amber" id="bk-finish-save">Завершить</button>' +
            '</div>', function (wrap, panel) {
                var save = panel.querySelector("#bk-finish-save");
                var inp = panel.querySelector("#bk-finish-page");
                if (save) save.addEventListener("click", async function () {
                    var raw = inp ? String(inp.value || "").trim() : "";
                    var page = raw === "" ? null : Math.round(num(raw, 0));
                    var bookId = b.id;
                    var startedAt = timer.startedAt;
                    stopTimer();
                    closeModal();
                    var summary = await finishSession(bookId, page, mins, startedAt);
                    S.lastSummary = summary;
                    render();
                    toast("СЕССИЯ СОХРАНЕНА");
                });
            });
    }

    function afterProgress(book) {
        if (!book) return;
        if (book.status === "reading" && book.totalPages > 0 && num(book.currentPage, 0) >= book.totalPages) {
            var key = String(book.id);
            if (S.completionShown[key]) return;
            S.completionShown[key] = true;
            setTimeout(function () {
                if (findBook(book.id)) openDoneModal(book.id);
            }, 420);
        }
    }

    /* --------------------------------------------------------------- reader -- */

    var READER_FORMAT_LABEL = { pdf: "PDF", txt: "TXT", epub: "EPUB", fb2: "FB2" };
    var READER_FILE_ACCEPT = ".pdf,.txt,.epub,.fb2,application/pdf,text/plain,application/epub+zip,application/x-fictionbook+xml";
    var TIMING_CAP = 2000;
    var VISIT_CAP_SECONDS = 300;
    var IDB_NAME = "so939_reader_v1";
    var IDB_STORE = "files";
    var idbOpenPromise = null;
    var preparedFile = { id: null, blocks: null };

    function sanitizeTimings(raw) {
        if (!Array.isArray(raw)) return [];
        var out = [];
        for (var i = 0; i < raw.length && out.length < TIMING_CAP; i++) {
            var it = raw[i];
            if (!it || typeof it !== "object") continue;
            var page = Math.round(num(it.page, 0));
            var seconds = Math.round(num(it.seconds, 0));
            if (page < 1 || seconds <= 0) continue;
            out.push({ page: page, seconds: Math.min(seconds, 86400) });
        }
        return out;
    }

    function mergeTimingList(list, incoming) {
        var out = sanitizeTimings(list);
        var add = Array.isArray(incoming) ? incoming : [incoming];
        for (var i = 0; i < add.length; i++) {
            var it = add[i];
            if (!it || typeof it !== "object") continue;
            var page = Math.round(num(it.page, 0));
            var seconds = Math.round(num(it.seconds, 0));
            if (page < 1 || seconds <= 0) continue;
            var found = null;
            for (var j = 0; j < out.length; j++) {
                if (out[j].page === page) { found = out[j]; break; }
            }
            if (found) found.seconds = Math.min(86400, found.seconds + seconds);
            else out.push({ page: page, seconds: Math.min(seconds, 86400) });
        }
        if (out.length > TIMING_CAP) out = out.slice(out.length - TIMING_CAP);
        return out;
    }

    function tempoFromList(list) {
        if (!list.length) {
            return { samplePages: 0, totalSeconds: 0, secondsPerPage: 0, pagesPerHour: 0, medianSeconds: 0 };
        }
        var total = 0;
        var secs = [];
        for (var i = 0; i < list.length; i++) {
            total += list[i].seconds;
            secs.push(list[i].seconds);
        }
        secs.sort(function (a, b) { return a - b; });
        var mean = total / list.length;
        var mid = Math.floor(secs.length / 2);
        var median = secs.length % 2 ? secs[mid] : (secs[mid - 1] + secs[mid]) / 2;
        return {
            samplePages: list.length,
            totalSeconds: total,
            secondsPerPage: mean,
            pagesPerHour: mean > 0 ? 3600 / mean : 0,
            medianSeconds: median
        };
    }

    function tempoOf(raw) {
        return tempoFromList(sanitizeTimings(raw));
    }

    function bookTempoAll() {
        var all = [];
        for (var i = 0; i < DB.books.length; i++) {
            var list = sanitizeTimings(DB.books[i].pageTimings);
            for (var j = 0; j < list.length && all.length < TIMING_CAP; j++) all.push(list[j]);
        }
        return tempoFromList(all);
    }

    function fmtTempo(v) {
        return fmtDec(v) + " стр/час";
    }

    function fmtBytes(n) {
        var v = num(n, 0);
        if (v <= 0) return "";
        if (v < 1024) return v + " Б";
        if (v < 1048576) return fmtDec(v / 1024) + " КБ";
        if (v < 1073741824) return fmtDec(v / 1048576) + " МБ";
        return fmtDec(v / 1073741824) + " ГБ";
    }

    function makeSeed() {
        return Math.floor(Math.random() * 2147483647).toString(36) + Date.now().toString(36).slice(-4);
    }

    /* файлы живут только на устройстве: IndexedDB, не state и не сервер */
    function idbOpen() {
        if (idbOpenPromise) return idbOpenPromise;
        idbOpenPromise = new Promise(function (resolve, reject) {
            if (!window.indexedDB) {
                reject(new Error("IndexedDB недоступен в этом браузере"));
                return;
            }
            var req;
            try { req = indexedDB.open(IDB_NAME, 1); }
            catch (e) { reject(e); return; }
            req.onupgradeneeded = function () {
                var db = req.result;
                if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE, { keyPath: "bookId" });
            };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error || new Error("не открыть хранилище")); };
        });
        idbOpenPromise.catch(function () { idbOpenPromise = null; });
        return idbOpenPromise;
    }

    function idbGet(key) {
        return idbOpen().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(IDB_STORE, "readonly");
                var req = tx.objectStore(IDB_STORE).get(String(key));
                req.onsuccess = function () { resolve(req.result || null); };
                req.onerror = function () { reject(req.error || new Error("не прочитать файл")); };
            });
        });
    }

    function idbPut(rec) {
        return idbOpen().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(IDB_STORE, "readwrite");
                tx.objectStore(IDB_STORE).put(rec);
                tx.oncomplete = function () { resolve(rec); };
                tx.onerror = function () { reject(tx.error || new Error("не сохранить файл")); };
            });
        });
    }

    function idbDel(key) {
        return idbOpen().then(function (db) {
            return new Promise(function (resolve) {
                try {
                    var tx = db.transaction(IDB_STORE, "readwrite");
                    tx.objectStore(IDB_STORE).delete(String(key));
                    tx.oncomplete = function () { resolve(true); };
                    tx.onerror = function () { resolve(false); };
                } catch (e) { resolve(false); }
            });
        }).catch(function () { return false; });
    }

    function pickFile(onPick) {
        var input = document.createElement("input");
        input.type = "file";
        input.accept = READER_FILE_ACCEPT;
        input.style.position = "fixed";
        input.style.left = "-9999px";
        input.style.top = "0";
        document.body.appendChild(input);
        input.addEventListener("change", function () {
            var file = input.files && input.files[0] ? input.files[0] : null;
            if (input.parentNode) input.parentNode.removeChild(input);
            if (file) onPick(file);
        });
        input.click();
    }

    function readFileBuffer(file) {
        return new Promise(function (resolve, reject) {
            var fr = new FileReader();
            fr.onload = function () { resolve(fr.result); };
            fr.onerror = function () { reject(fr.error || new Error("не прочитать файл")); };
            fr.readAsArrayBuffer(file);
        });
    }

    function fileFormatOf(file) {
        var name = String((file && file.name) || "").toLowerCase();
        var m = name.match(/\.([a-z0-9]{2,5})$/);
        var ext = m ? m[1] : "";
        if (READER_FORMAT_LABEL[ext]) return ext;
        var type = String((file && file.type) || "").toLowerCase();
        if (type.indexOf("pdf") >= 0) return "pdf";
        if (type.indexOf("epub") >= 0) return "epub";
        if (type.indexOf("fb2") >= 0 || type.indexOf("fictionbook") >= 0) return "fb2";
        if (type.indexOf("text/plain") >= 0) return "txt";
        return "";
    }

    function guessTitle(file) {
        var name = String((file && file.name) || "Книга");
        var dot = name.lastIndexOf(".");
        if (dot > 0) name = name.slice(0, dot);
        return name.replace(/[_]+/g, " ").replace(/\s+/g, " ").trim() || "Без названия";
    }

    function cleanMeta(v) {
        var s = String(v == null ? "" : v).replace(/\s+/g, " ").trim();
        if (!s || /^(untitled|title|document|без названия)$/i.test(s)) return "";
        return s.slice(0, 200);
    }

    function openPdfBuffer(buf) {
        if (!window.pdfjsLib) return Promise.reject(new Error("PDF-движок не загрузился. Обнови страницу."));
        setPdfWorker();
        return Promise.resolve()
            .then(function () {
                return window.pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
            });
    }

    function setPdfWorker() {
        try {
            var lib = window.pdfjsLib;
            if (!lib) return;
            if (lib.GlobalWorkerOptions.workerSrc) return;
            var tags = document.querySelectorAll('script[src*="vendor/pdfjs/pdf.min.js"]');
            var src = tags.length ? tags[0].src : "";
            if (src) lib.GlobalWorkerOptions.workerSrc = src.replace(/pdf\.min\.js(\?.*)?$/i, "pdf.worker.min.js");
        } catch (e) { }
    }

    async function prepareBookFile(file, fmt) {
        var buf = await readFileBuffer(file);
        if (fmt === "pdf") {
            var doc = await openPdfBuffer(buf);
            var info = {};
            try {
                var meta = await doc.getMetadata();
                info = (meta && meta.info) || {};
            } catch (e) { }
            var pages = Math.max(1, Math.round(num(doc.numPages, 0)));
            try { doc.destroy(); } catch (e2) { }
            return { title: cleanMeta(info.Title), author: cleanMeta(info.Author), pageCount: pages };
        }
        var blocks = [];
        var title = "";
        var author = "";
        if (fmt === "epub") {
            var ep = await parseEpubBuffer(buf);
            blocks = ep.blocks;
            title = ep.title;
            author = ep.author;
        } else {
            var text = decodeTextBuffer(buf);
            if (fmt === "fb2") {
                var fb = parseFb2Text(text);
                blocks = fb.blocks;
                title = fb.title;
                author = fb.author;
            } else {
                blocks = parsePlainText(text);
            }
        }
        blocks = normalizeBlocks(blocks);
        var chars = 0;
        for (var i = 0; i < blocks.length; i++) chars += String(blocks[i].text || "").length;
        var est = Math.max(1, Math.ceil(chars / 1600));
        return { title: title, author: author, pageCount: est, blocks: blocks };
    }

    async function importFile(file, targetId) {
        if (!file) return null;
        var fmt = fileFormatOf(file);
        if (!fmt) {
            showReaderError("Формат не поддерживается", "Поддерживаются PDF, EPUB, FB2 и TXT. Выбери файл с таким расширением.");
            return null;
        }
        var size = Math.max(0, Math.round(num(file.size, 0)));
        if (size > 125 * 1024 * 1024) {
            showReaderError("Файл слишком большой", "Лимит — 125 МБ. Такой файл не поместится в память устройства.");
            return null;
        }
        var busy = showBusy(fmt === "pdf" ? "Читаю PDF…" : "Разбираю текст…");
        var pack;
        try {
            pack = await prepareBookFile(file, fmt);
        } catch (err) {
            hideBusy(busy);
            showReaderError("Не удалось открыть файл", (err && err.message) || String(err));
            return null;
        }
        hideBusy(busy);
        var title = String(pack.title || guessTitle(file) || "Без названия").slice(0, 200);
        var author = String(pack.author || "").slice(0, 160);
        var pages = Math.max(1, Math.round(num(pack.pageCount, 0)));

        if (targetId != null) {
            var ex = findBook(targetId);
            if (!ex) return null;
            var updated = await saveBook({
                title: ex.title || title,
                author: ex.author || author,
                coverUrl: ex.coverUrl,
                category: ex.category,
                status: ex.status,
                totalPages: pages,
                currentPage: Math.min(num(ex.currentPage, 0), pages),
                rating: ex.rating,
                startedAt: ex.startedAt,
                finishedAt: ex.finishedAt,
                format: fmt,
                pageCount: pages,
                fileSize: size,
                coverSeed: ex.coverSeed || makeSeed(),
                pageTimings: ex.pageTimings
            }, ex.id);
            if (!updated) return null;
            try {
                await idbPut({ bookId: String(updated.id), blob: file, name: String(file.name || ""), format: fmt, size: size, addedAt: new Date().toISOString() });
            } catch (err) {
                showReaderError("Файл не сохранён", "Браузер не дал записать файл в память устройства: " + ((err && err.message) || ""));
                return null;
            }
            preparedFile = { id: String(updated.id), blocks: pack.blocks || null };
            haptic();
            toast("ФАЙЛ ПРИКРЕПЛЁН");
            setTimeout(function () { openReader(updated.id); }, 220);
            return updated;
        }

        beginMutation(null);
        var local = normalizeBook({
            title: title,
            author: author,
            category: "Другое",
            status: "reading",
            totalPages: pages,
            currentPage: 0,
            format: fmt,
            pageCount: pages,
            fileSize: size,
            coverSeed: makeSeed(),
            pageTimings: [],
            startedAt: today(),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        });
        local.id = uid("bk");
        local.demo = false;
        DB.books.unshift(local);
        persistLocal();
        render();

        var final = local;
        if (S.remote) {
            var res = await apiJson("/books/import", {
                method: "POST",
                body: {
                    title: local.title,
                    author: local.author,
                    format: fmt,
                    pageCount: pages,
                    fileSize: size,
                    coverSeed: local.coverSeed,
                    category: local.category,
                    status: "reading"
                }
            });
            if (res && res.book) {
                var nb = normalizeBook(res.book);
                nb.demo = false;
                if (!nb.totalPages) { nb.totalPages = pages; nb.pageCount = pages; }
                replaceBook(local.id, nb);
                final = nb;
                persistLocal();
                render();
            } else {
                toast("НЕТ СЕТИ // КНИГА ЛОКАЛЬНО");
            }
        }

        try {
            await idbPut({ bookId: String(final.id), blob: file, name: String(file.name || ""), format: fmt, size: size, addedAt: new Date().toISOString() });
        } catch (err) {
            showReaderError("Файл не сохранён", "Браузер не дал записать файл в память устройства: " + ((err && err.message) || ""));
        }
        preparedFile = { id: String(final.id), blocks: pack.blocks || null };
        persistLocal();
        markDirty();
        haptic();
        render();
        toast("КНИГА ЗАГРУЖЕНА · " + fmtNum(pages) + " СТР.");
        setTimeout(function () { openReader(final.id); }, 260);
        return final;
    }

    /* ---------------------------------------------------------- text formats -- */

    function decodeTextBuffer(buf) {
        var u8 = new Uint8Array(buf);
        var text = "";
        try { text = new TextDecoder("utf-8").decode(u8); } catch (e) { text = ""; }
        var bad = (text.match(/\uFFFD/g) || []).length;
        if (!text || bad > 0) {
            try {
                var alt = new TextDecoder("windows-1251").decode(u8);
                var badAlt = (alt.match(/\uFFFD/g) || []).length;
                if (!text || badAlt < bad) text = alt;
            } catch (e2) { }
        }
        return String(text || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    }

    function decodeXmlBuffer(buf) {
        var u8 = new Uint8Array(buf);
        var head = "";
        try { head = new TextDecoder("utf-8").decode(u8.subarray(0, Math.min(300, u8.length))); } catch (e) { }
        var m = head.match(/encoding=["']([^"']+)["']/i);
        var enc = m ? m[1].toLowerCase() : "utf-8";
        var text = "";
        try { text = new TextDecoder(enc).decode(u8); } catch (e2) { text = new TextDecoder("utf-8").decode(u8); }
        return String(text || "").replace(/^\uFEFF/, "");
    }

    function normalizeBlocks(items) {
        var out = [];
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            if (!it) continue;
            var text = String(it.text == null ? "" : it.text)
                .replace(/[ \t\u00a0]+/g, " ")
                .replace(/\n{2,}/g, "\n")
                .trim();
            if (!text) {
                if (it.t === "space" && out.length && out[out.length - 1].t !== "space") out.push({ t: "space", text: "" });
                continue;
            }
            out.push({ t: it.t === "h" ? "h" : "p", text: text });
        }
        return out;
    }

    function parsePlainText(text) {
        var src = String(text || "").replace(/\r/g, "");
        var chunks = src.split(/\n{2,}/);
        if (chunks.length <= 1 && src.length > 4000) chunks = src.split(/\n+/);
        var blocks = [];
        for (var i = 0; i < chunks.length; i++) {
            var lines = chunks[i].split("\n").map(function (x) { return x.trim(); }).filter(Boolean);
            if (!lines.length) continue;
            var joined = lines.join(" ");
            if (lines.length === 1 && joined.length <= 80 && !/[.!?…:;,"»]$/.test(joined) &&
                (joined === joined.toUpperCase() || /^(глава|часть|chapter|part|пролог|эпилог|предисловие)\b/i.test(joined))) {
                blocks.push({ t: "h", text: joined });
            } else {
                blocks.push({ t: "p", text: joined });
            }
        }
        return blocks;
    }

    function parseFb2Text(text) {
        var blocks = [];
        var doc = parseXml(String(text || ""), false);
        if (!doc) throw new Error("FB2 повреждён или это не XML-файл");
        var title = "";
        var author = "";
        var ti = doc.getElementsByTagName("title-info")[0];
        if (ti) {
            var bt = ti.getElementsByTagName("book-title")[0];
            if (bt) title = bt.textContent || "";
            var au = ti.getElementsByTagName("author")[0];
            if (au) {
                var fn = au.getElementsByTagName("first-name")[0];
                var ln = au.getElementsByTagName("last-name")[0];
                author = [fn ? fn.textContent : "", ln ? ln.textContent : ""].filter(Boolean).join(" ").trim();
            }
        }
        var body = doc.getElementsByTagName("body")[0];
        if (body) walkFb2(body, blocks);
        if (!blocks.length) blocks = parsePlainText(text);
        return { title: cleanMeta(title), author: cleanMeta(author), blocks: blocks };
    }

    function walkFb2(node, blocks) {
        var kids = node.childNodes || [];
        for (var i = 0; i < kids.length; i++) {
            var el = kids[i];
            if (!el || el.nodeType !== 1) continue;
            var tag = String(el.tagName || el.nodeName || "").toLowerCase();
            if (tag === "p" || tag === "v") {
                var txt = el.textContent || "";
                if (txt.trim()) blocks.push({ t: "p", text: txt });
            } else if (tag === "subtitle" || tag === "title") {
                var t = el.textContent || "";
                if (t.trim()) blocks.push({ t: "h", text: t });
            } else if (tag === "empty-line") {
                blocks.push({ t: "space", text: "" });
            } else if (tag === "section" || tag === "epigraph" || tag === "cite" || tag === "poem" ||
                tag === "stanza" || tag === "annotation" || tag === "text-author") {
                walkFb2(el, blocks);
            }
        }
    }

    function parseXml(text, asHtml) {
        var doc = null;
        try {
            doc = new DOMParser().parseFromString(String(text || ""), asHtml ? "text/html" : "application/xml");
        } catch (e) { return null; }
        if (!doc) return null;
        if (!asHtml && doc.getElementsByTagName("parsererror").length) return null;
        return doc;
    }

    function u16(b, o) { return b[o] | (b[o + 1] << 8); }

    function u32(b, o) {
        return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
    }

    function unzipBuffer(buf) {
        var u8 = new Uint8Array(buf);
        var len = u8.length;
        var eocd = -1;
        var stop = Math.max(0, len - 66000);
        for (var i = len - 22; i >= stop; i--) {
            if (u32(u8, i) === 0x06054b50) { eocd = i; break; }
        }
        if (eocd < 0) throw new Error("EPUB не похож на ZIP-архив: не найдено оглавление");
        var count = u16(u8, eocd + 10);
        var cdOff = u32(u8, eocd + 16);
        var files = {};
        var p = cdOff;
        for (var n = 0; n < count; n++) {
            if (p + 46 > len || u32(u8, p) !== 0x02014b50) break;
            var method = u16(u8, p + 10);
            var csize = u32(u8, p + 20);
            var nameLen = u16(u8, p + 28);
            var extraLen = u16(u8, p + 30);
            var commentLen = u16(u8, p + 32);
            var localOff = u32(u8, p + 42);
            var name = "";
            try { name = new TextDecoder("utf-8").decode(u8.subarray(p + 46, p + 46 + nameLen)); } catch (e) { name = ""; }
            p += 46 + nameLen + extraLen + commentLen;
            if (!name) continue;
            if (localOff + 30 > len || u32(u8, localOff) !== 0x04034b50) continue;
            var lNameLen = u16(u8, localOff + 26);
            var lExtraLen = u16(u8, localOff + 28);
            var start = localOff + 30 + lNameLen + lExtraLen;
            files[name] = { method: method, data: u8.subarray(start, Math.min(len, start + csize)) };
        }
        return files;
    }

    function inflateEntry(entry) {
        if (!entry) return Promise.reject(new Error("файл не найден в архиве"));
        if (entry.method === 0) {
            return Promise.resolve(entry.data.buffer.slice(entry.data.byteOffset, entry.data.byteOffset + entry.data.byteLength));
        }
        if (typeof DecompressionStream !== "function") {
            return Promise.reject(new Error("EPUB требует поддержки DecompressionStream — обнови браузер или пришли TXT/PDF"));
        }
        try {
            var stream = new Blob([entry.data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
            return new Response(stream).arrayBuffer();
        } catch (e) {
            return Promise.reject(e);
        }
    }

    function resolveEpubPath(base, href) {
        var raw = String(href || "").split("#")[0];
        try { raw = decodeURIComponent(raw); } catch (e) { }
        var parts = (base + raw).split("/");
        var out = [];
        for (var i = 0; i < parts.length; i++) {
            var seg = parts[i];
            if (!seg || seg === ".") continue;
            if (seg === "..") { out.pop(); continue; }
            out.push(seg);
        }
        return out.join("/");
    }

    function firstByTag(doc, names) {
        for (var i = 0; i < names.length; i++) {
            var list = doc.getElementsByTagName(names[i]);
            if (list && list.length) return list[0];
        }
        return null;
    }

    function walkHtml(node, blocks) {
        var kids = node.childNodes || [];
        for (var i = 0; i < kids.length; i++) {
            var el = kids[i];
            if (!el) continue;
            if (el.nodeType === 3) {
                var tx = String(el.nodeValue || "").trim();
                if (tx.length > 1) blocks.push({ t: "p", text: tx });
                continue;
            }
            if (el.nodeType !== 1) continue;
            var tag = String(el.tagName || "").toLowerCase();
            if (tag === "script" || tag === "style" || tag === "nav" || tag === "svg" || tag === "head") continue;
            if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4" || tag === "h5" || tag === "h6") {
                var h = el.textContent || "";
                if (h.trim()) blocks.push({ t: "h", text: h });
                continue;
            }
            if (tag === "p" || tag === "li" || tag === "blockquote" || tag === "dd" || tag === "dt" || tag === "pre") {
                var p = el.textContent || "";
                if (p.trim()) blocks.push({ t: "p", text: p });
                continue;
            }
            if (tag === "br" || tag === "hr") { blocks.push({ t: "space", text: "" }); continue; }
            walkHtml(el, blocks);
        }
    }

    async function parseEpubBuffer(buf) {
        var files = unzipBuffer(buf);
        var containerEntry = files["META-INF/container.xml"];
        var opfPath = "";
        if (containerEntry) {
            var cdoc = parseXml(decodeXmlBuffer(await inflateEntry(containerEntry)), false) ||
                parseXml(decodeXmlBuffer(await inflateEntry(containerEntry)), true);
            var rootfile = cdoc ? cdoc.getElementsByTagName("rootfile")[0] : null;
            if (rootfile) opfPath = rootfile.getAttribute("full-path") || "";
        }
        if (!opfPath) {
            for (var key in files) {
                if (Object.prototype.hasOwnProperty.call(files, key) && /\.opf$/i.test(key)) { opfPath = key; break; }
            }
        }
        if (!opfPath || !files[opfPath]) throw new Error("В EPUB не найден OPF-файл (описание книги)");
        var opfText = decodeXmlBuffer(await inflateEntry(files[opfPath]));
        var opf = parseXml(opfText, false) || parseXml(opfText, true);
        if (!opf) throw new Error("OPF-файл EPUB не разбирается");
        var titleEl = firstByTag(opf, ["dc:title", "title"]);
        var creatorEl = firstByTag(opf, ["dc:creator", "creator"]);
        var baseDir = opfPath.indexOf("/") >= 0 ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
        var manifest = {};
        var items = opf.getElementsByTagName("item");
        for (var m = 0; m < items.length; m++) {
            var id = items[m].getAttribute("id");
            var href = items[m].getAttribute("href");
            if (id && href) manifest[id] = href;
        }
        var order = [];
        var spine = opf.getElementsByTagName("itemref");
        for (var s = 0; s < spine.length; s++) {
            var idref = spine[s].getAttribute("idref");
            if (idref && manifest[idref]) order.push(resolveEpubPath(baseDir, manifest[idref]));
        }
        if (!order.length) {
            for (var mid in manifest) {
                if (Object.prototype.hasOwnProperty.call(manifest, mid) && /\.x?html?$/i.test(manifest[mid])) {
                    order.push(resolveEpubPath(baseDir, manifest[mid]));
                }
            }
        }
        var blocks = [];
        for (var d = 0; d < order.length; d++) {
            var entry = files[order[d]];
            if (!entry) continue;
            var html = decodeXmlBuffer(await inflateEntry(entry));
            var doc = parseXml(html, true);
            if (!doc || !doc.body) continue;
            walkHtml(doc.body, blocks);
            blocks.push({ t: "space", text: "" });
        }
        if (!blocks.length) throw new Error("В EPUB не нашлось текста для чтения");
        return {
            title: cleanMeta(titleEl ? titleEl.textContent : ""),
            author: cleanMeta(creatorEl ? creatorEl.textContent : ""),
            blocks: blocks
        };
    }

    /* ------------------------------------------------------------ читалка -- */

    var rd = {
        open: false, bookId: null, format: "", el: null, page: 1, total: 0,
        pdf: null, renderTask: null, renderGen: 0, textPages: [], blocks: [], pagesKey: "",
        sessionSec: 0, sessionPages: 0, counted: {}, startPage: 0, maxPage: 0, openedAt: 0, pending: [], unloggedSec: 0,
        lastSentPage: 0, syncTimer: null, syncLog: false, syncFailed: false,
        visit: { page: 0, startedAt: 0 }, interval: null, resizeTimer: null,
        keyHandler: null, visHandler: null, resizeHandler: null, pageHideHandler: null, backHandler: null,
        touch: { x: 0, y: 0, t: 0 }
    };

    function showBusy(text) {
        var el = document.createElement("div");
        el.className = "bk-rd-busy";
        el.innerHTML = '<span class="bk-rd-spin"></span><b></b>';
        var label = el.querySelector("b");
        if (label) label.textContent = text || "Загрузка…";
        document.body.appendChild(el);
        return el;
    }

    function hideBusy(el) {
        if (el && el.parentNode) el.parentNode.removeChild(el);
    }

    function showReaderError(title, message) {
        showModal(
            modalHead("Читалка", title) +
            '<div class="bk-modal-text">' + esc(message || "") + '</div>' +
            '<div class="bk-form-actions"><button type="button" class="bk-btn bk-btn-amber" data-bk-close>Понятно</button></div>'
        );
    }

    function openAttachPrompt(book) {
        showModal(
            modalHead("Файл книги", "Добавить файл") +
            '<div class="bk-modal-text">У этой записи нет файла. Загрузи PDF, EPUB, FB2 или TXT — читалка откроется сразу, страница запомнится, а темп посчитается сам.</div>' +
            '<div class="bk-form-actions"><button type="button" class="bk-btn" data-bk-close>Отмена</button>' +
            '<button type="button" class="bk-btn bk-btn-amber" data-attach-now>Выбрать файл</button></div>',
            function (wrap, panel) {
                var btn = panel.querySelector("[data-attach-now]");
                if (!btn) return;
                btn.addEventListener("click", function () {
                    closeModal();
                    pickFile(function (file) { importFile(file, book.id); });
                });
            }
        );
    }

    function openRestorePrompt(book) {
        showModal(
            modalHead("Файл не найден", "Нужен файл заново") +
            '<div class="bk-modal-text">Сам файл хранится только в памяти этого устройства, и его не нашли. Метаданные и прогресс остались — прикрепи файл снова, чтобы читать дальше с той же страницы.</div>' +
            '<div class="bk-form-actions"><button type="button" class="bk-btn" data-bk-close>Закрыть</button>' +
            '<button type="button" class="bk-btn bk-btn-amber" data-attach-now>Выбрать файл</button></div>',
            function (wrap, panel) {
                var btn = panel.querySelector("[data-attach-now]");
                if (!btn) return;
                btn.addEventListener("click", function () {
                    closeModal();
                    pickFile(function (file) { importFile(file, book.id); });
                });
            }
        );
    }

    function rdMetrics() {
        var stage = byId("bk-rd-stage");
        var w = stage ? stage.clientWidth : 360;
        var h = stage ? stage.clientHeight : 520;
        return {
            w: Math.max(200, w - 44),
            h: Math.max(200, h - 44),
            key: Math.round(w) + "x" + Math.round(h)
        };
    }

    function paginateBlocks(blocks, width, height) {
        var host = document.createElement("div");
        host.className = "bk-rd-pagebody bk-rd-measure";
        host.style.width = Math.max(120, width) + "px";
        host.style.height = Math.max(120, height) + "px";
        document.body.appendChild(host);
        var current = document.createElement("div");
        host.appendChild(current);
        var pages = [];

        function flush() {
            pages.push(current.innerHTML);
            current = document.createElement("div");
            host.innerHTML = "";
            host.appendChild(current);
        }

        function mkEl(b) {
            var el;
            if (b.t === "h") {
                el = document.createElement("h2");
                el.className = "bk-rd-h";
            } else {
                el = document.createElement("p");
            }
            el.textContent = b.text;
            return el;
        }

        var queue = blocks.slice();
        for (var i = 0; i < queue.length; i++) {
            var b = queue[i];
            if (b.t === "space") {
                if (current.childNodes.length) {
                    var gap = document.createElement("div");
                    gap.className = "bk-rd-gap";
                    current.appendChild(gap);
                }
                continue;
            }
            var el = mkEl(b);
            current.appendChild(el);
            if (host.scrollHeight <= height + 1) continue;
            var hasPrev = current.childNodes.length > 1;
            current.removeChild(el);
            if (hasPrev) {
                flush();
                i--;
                continue;
            }
            if (b.t === "p" && b.text.length > 1) {
                var words = b.text.split(/\s+/);
                var probe = document.createElement("p");
                var best = 0;
                var lo = 1;
                var hi = words.length;
                while (lo <= hi) {
                    var mid = (lo + hi) >> 1;
                    probe.textContent = words.slice(0, mid).join(" ");
                    current.appendChild(probe);
                    var fits = host.scrollHeight <= height + 1;
                    current.removeChild(probe);
                    if (fits) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
                }
                if (best < 1) best = 1;
                var first = document.createElement("p");
                first.textContent = words.slice(0, best).join(" ");
                current.appendChild(first);
                flush();
                var rest = words.slice(best).join(" ");
                if (rest) queue.splice(i + 1, 0, { t: "p", text: rest });
            } else {
                current.appendChild(el);
                flush();
            }
        }
        if (current.innerHTML.trim()) pages.push(current.innerHTML);
        if (host.parentNode) host.parentNode.removeChild(host);
        return pages.length ? pages : [""];
    }

    function rdLoading(on) {
        var el = byId("bk-rd-loading");
        if (el) el.classList.toggle("on", !!on);
    }

    function rdRenderPage() {
        if (!rd.open) return;
        if (rd.format === "pdf") rdRenderPdf();
        else rdRenderText();
    }

    function rdRenderText() {
        var textEl = byId("bk-rd-text");
        var canvas = byId("bk-rd-canvas");
        if (!textEl) return;
        textEl.hidden = false;
        if (canvas) canvas.hidden = true;
        textEl.innerHTML = rd.textPages[rd.page - 1] || "";
        rdLoading(false);
        rdSyncTts();
    }

    function rdPageText() {
        if (!rd.open || rd.format === "pdf" || !rd.textPages || !rd.textPages.length) return "";
        var html = rd.textPages[rd.page - 1] || "";
        if (!html) return "";
        var tmp = document.createElement("div");
        tmp.innerHTML = html;
        return String(tmp.textContent || "").replace(/\s+/g, " ").trim();
    }

    function rdSyncTts() {
        if (!rd.open || !rd.el) return;
        var btn = rd.el.querySelector('[data-rd="tts"]');
        if (!btn) return;
        var text = rdPageText();
        if (TTS.key === "reader" && TTS.speaking && TTS.text !== text) ttsStop(true);
        btn.hidden = !text;
        btn.setAttribute("data-tts-text", text);
        btn.setAttribute("data-tts-label", "Слушать страницу");
        btn.setAttribute("data-tts-stop-label", "Остановить");
        ttsSync();
    }

    function rdRenderPdf() {
        if (!rd.open || !rd.pdf) return;
        rdSyncTts();
        var gen = ++rd.renderGen;
        var canvas = byId("bk-rd-canvas");
        var stage = byId("bk-rd-stage");
        if (!canvas || !stage) return;
        rdLoading(true);
        rd.pdf.getPage(rd.page).then(function (page) {
            if (!rd.open || gen !== rd.renderGen) return;
            if (rd.renderTask) {
                try { rd.renderTask.cancel(); } catch (e) { }
                rd.renderTask = null;
            }
            var v0 = page.getViewport({ scale: 1 });
            var availW = Math.max(140, stage.clientWidth - 18);
            var availH = Math.max(140, stage.clientHeight - 18);
            var scale = Math.min(availW / v0.width, availH / v0.height);
            var vp = page.getViewport({ scale: scale });
            var dpr = Math.min(2, window.devicePixelRatio || 1);
            var textEl = byId("bk-rd-text");
            if (textEl) textEl.hidden = true;
            canvas.hidden = false;
            var cssW = Math.round(vp.width);
            var cssH = Math.round(vp.height);
            canvas.style.width = cssW + "px";
            canvas.style.height = cssH + "px";
            canvas.width = Math.max(1, Math.floor(cssW * dpr));
            canvas.height = Math.max(1, Math.floor(cssH * dpr));
            var ctx = canvas.getContext("2d", { alpha: false });
            if (!ctx) { rdLoading(false); return; }
            ctx.fillStyle = "#1c1a16";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            var task = page.render({
                canvasContext: ctx,
                viewport: vp,
                transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null
            });
            rd.renderTask = task;
            task.promise.then(function () {
                if (gen === rd.renderGen) rdLoading(false);
            }).catch(function () {
                if (gen === rd.renderGen) rdLoading(false);
            });
        }).catch(function (err) {
            if (gen !== rd.renderGen) return;
            rdLoading(false);
            showReaderError("Страница не отрисовалась", (err && err.message) || "Попробуй пролистать ещё раз.");
        });
    }

    function rdUpdateChrome() {
        if (!rd.el) return;
        var pageEl = byId("bk-rd-page");
        var totalEl = byId("bk-rd-total");
        var pctEl = byId("bk-rd-pct");
        var tempoEl = byId("bk-rd-tempo");
        var range = byId("bk-rd-range");
        var b = findBook(rd.bookId);
        if (pageEl) pageEl.textContent = String(rd.page);
        if (totalEl) totalEl.textContent = " / " + fmtNum(rd.total);
        if (range) {
            range.max = String(Math.max(1, rd.total));
            range.value = String(rd.page);
        }
        var pct = rd.total > 0 ? Math.round((rd.page / rd.total) * 100) : 0;
        if (pctEl) pctEl.textContent = pct + "%";
        var liveRate = readerSessionRate();
        if (tempoEl) {
            var t = tempoOf(b && b.pageTimings);
            if (t.samplePages >= 2) tempoEl.textContent = "темп: " + fmtDec(t.pagesPerHour) + " стр/ч";
            else if (liveRate > 0) tempoEl.textContent = "темп: " + fmtDec(liveRate) + " стр/ч · сессия";
            else tempoEl.textContent = "таймер идёт";
        }
        rdTick();
    }

    /* Живая скорость текущей сессии: страницы на час по скрытому таймеру. */
    function readerSessionRate() {
        if (rd.sessionSec < 15 || rd.sessionPages <= 0) return 0;
        return rd.sessionPages / (rd.sessionSec / 3600);
    }

    function rdTick() {
        if (!rd.open) return;
        var sub = byId("bk-rd-sub");
        if (!sub) return;
        var secs = rd.visit.startedAt ? Math.floor((Date.now() - rd.visit.startedAt) / 1000) : 0;
        var b = findBook(rd.bookId);
        var t = tempoOf(b && b.pageTimings);
        var rate = t.samplePages >= 2 ? t.pagesPerHour : readerSessionRate();
        sub.textContent = (READER_FORMAT_LABEL[rd.format] || rd.format.toUpperCase()) +
            " · " + fmtNum(rd.total) + " стр." +
            " · на странице " + fmtTime(secs) +
            (rate > 0 ? " · " + fmtDec(rate) + " стр/ч" : "");
    }

    function rdVisitStart(page) {
        rd.visit.page = page;
        rd.visit.startedAt = Date.now();
    }

    function rdVisitCommit() {
        if (!rd.open || !rd.visit.startedAt) return;
        var sec = Math.min(VISIT_CAP_SECONDS, Math.round((Date.now() - rd.visit.startedAt) / 1000));
        var page = rd.visit.page;
        rd.visit.startedAt = 0;
        if (sec < 3) return;
        var b = findBook(rd.bookId);
        if (!b) return;
        if (!rd.counted[page]) {
            rd.counted[page] = true;
            rd.sessionPages += 1;
        }
        b.pageTimings = mergeTimingList(b.pageTimings, [{ page: page, seconds: sec }]);
        rd.pending = mergeTimingList(rd.pending, [{ page: page, seconds: sec }]);
        rd.sessionSec += sec;
        rd.unloggedSec += sec;
        persistLocal();
        rdUpdateChrome();
    }

    function rdPersistPage(b) {
        if (!b) b = findBook(rd.bookId);
        if (!b) return;
        b.currentPage = rd.page;
        if (rd.total > 0) {
            b.totalPages = rd.total;
            if (b.format !== "pdf") b.pageCount = rd.total;
        }
        b.updatedAt = new Date().toISOString();
        persistLocal();
    }

    function rdGoto(page, opts) {
        if (!rd.open) return;
        var p = clamp(Math.round(num(page, 1)), 1, Math.max(1, rd.total));
        if (p === rd.page && !(opts && opts.force)) return;
        rdVisitCommit();
        rd.page = p;
        if (TTS.key === "reader") ttsStop(true);
        if (p > rd.maxPage) rd.maxPage = p;
        rdPersistPage();
        rdRenderPage();
        rdUpdateChrome();
        rdVisitStart(p);
        rdSyncSoon(true);
        haptic();
    }

    function rdSyncSoon(logAllowed) {
        if (!rd.open) return;
        if (logAllowed) rd.syncLog = true;
        if (rd.syncTimer) clearTimeout(rd.syncTimer);
        rd.syncTimer = setTimeout(function () {
            rd.syncTimer = null;
            rdFlush(rd.syncLog);
            rd.syncLog = false;
        }, 1500);
    }

    function rdFlush(logAllowed) {
        if (rd.syncTimer) { clearTimeout(rd.syncTimer); rd.syncTimer = null; }
        var b = findBook(rd.bookId);
        if (!b) return;
        rdPersistPage(b);
        if (!S.remote || b.demo) return;
        var snapshot = rd.pending;
        rd.pending = [];
        var pageNo = rd.page;
        var minutes = logAllowed ? Math.round(rd.unloggedSec / 60) : 0;
        if (!snapshot.length && !logAllowed && pageNo === rd.lastSentPage) return;
        var body = { page: pageNo, minutes: minutes, log: !!logAllowed, pageTimings: snapshot };
        apiJson("/books/" + encodeURIComponent(b.id) + "/progress", { method: "POST", body: body })
            .then(function (res) {
                var live = findBook(b.id);
                if (res && res.book) {
                    var nb = normalizeBook(res.book);
                    nb.demo = false;
                    if (nb.currentPage < pageNo) nb.currentPage = pageNo;
                    replaceBook(b.id, nb);
                    if (logAllowed) rd.unloggedSec = Math.max(0, rd.unloggedSec - minutes * 60);
                    if (rd.pending.length) {
                        var again = findBook(b.id);
                        if (again) again.pageTimings = mergeTimingList(again.pageTimings, rd.pending);
                    }
                    rd.lastSentPage = pageNo;
                    rd.syncFailed = false;
                    persistLocal();
                    S.serverStats = null;
                    if (rd.open) rdUpdateChrome();
                } else if (live) {
                    rd.pending = mergeTimingList(snapshot, rd.pending);
                    if (!rd.syncFailed) {
                        rd.syncFailed = true;
                        toast("ПРОГРЕСС // ЛОКАЛЬНО");
                    }
                }
            })
            .catch(function () {
                rd.pending = mergeTimingList(snapshot, rd.pending);
                if (!rd.syncFailed) {
                    rd.syncFailed = true;
                    toast("ПРОГРЕСС // ЛОКАЛЬНО");
                }
            });
    }

    function rdReflow() {
        if (!rd.open) return;
        if (rd.format === "pdf") { rdRenderPdf(); return; }
        var frac = rd.total > 1 ? (rd.page - 1) / (rd.total - 1) : 0;
        var m = rdMetrics();
        if (m.key === rd.pagesKey) return;
        rd.textPages = paginateBlocks(rd.blocks, m.w, m.h);
        rd.pagesKey = m.key;
        rd.total = rd.textPages.length;
        var p = clamp(Math.round(frac * (rd.total - 1)) + 1, 1, rd.total);
        rd.page = p;
        if (TTS.key === "reader") ttsStop(true);
        if (p > rd.maxPage) rd.maxPage = p;
        rdRenderText();
        rdUpdateChrome();
        rdPersistPage();
        rdVisitStart(p);
    }

    function rdOnResize() {
        if (!rd.open) return;
        if (rd.resizeTimer) clearTimeout(rd.resizeTimer);
        rd.resizeTimer = setTimeout(function () { rd.resizeTimer = null; rdReflow(); }, 260);
    }

    function rdOnKey(e) {
        if (!rd.open) return;
        var tag = e.target && e.target.tagName ? String(e.target.tagName).toLowerCase() : "";
        if (tag === "input" || tag === "textarea" || tag === "select" || (e.target && e.target.isContentEditable)) return;
        var k = e.key;
        if (k === " " && TTS.key === "reader" && TTS.speaking) {
            e.preventDefault();
            ttsStop(true);
            return;
        }
        if (k === "ArrowRight" || k === "PageDown" || k === " ") {
            e.preventDefault();
            rdGoto(rd.page + 1);
        } else if (k === "ArrowLeft" || k === "PageUp") {
            e.preventDefault();
            rdGoto(rd.page - 1);
        } else if (k === "Home") {
            e.preventDefault();
            rdGoto(1);
        } else if (k === "End") {
            e.preventDefault();
            rdGoto(rd.total);
        } else if (k === "Escape") {
            e.preventDefault();
            closeReader();
        }
    }

    async function openReader(id) {
        var b = findBook(id);
        if (!b) return;
        if (!b.format) {
            openAttachPrompt(b);
            return;
        }
        if (rd.open) closeReader(true);
        if (b.format === "pdf" && !window.pdfjsLib) {
            showReaderError("PDF-движок не загрузился", "Проверь файл js/vendor/pdfjs/pdf.min.js и обнови страницу.");
            return;
        }
        var rec = null;
        try { rec = await idbGet(String(b.id)); } catch (e) { rec = null; }
        if (!rec || !rec.blob) {
            openRestorePrompt(b);
            return;
        }

        var wrap = document.createElement("div");
        wrap.className = "bk-reader";
        wrap.setAttribute("role", "dialog");
        wrap.setAttribute("aria-modal", "true");
        wrap.innerHTML =
            '<div class="bk-rd-top">' +
            '<button type="button" class="bk-rd-back" data-rd="close" aria-label="Вернуться на полку">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg><span>Полка</span></button>' +
            '<div class="bk-rd-meta"><div class="bk-rd-title" id="bk-rd-title"></div><div class="bk-rd-sub" id="bk-rd-sub"></div></div>' +
            '<span class="bk-rd-badge" id="bk-rd-badge"></span>' +
            '<button type="button" class="bk-tts bk-rd-tts" data-rd="tts" data-tts="reader" data-tts-text="" data-tts-label="Слушать страницу" data-tts-stop-label="Остановить" aria-label="Слушать страницу" aria-pressed="false" hidden>' + ICON_SOUND + '<span class="bk-tts-txt">Слушать страницу</span></button>' +
            '</div>' +
            '<div class="bk-rd-stage" id="bk-rd-stage">' +
            '<canvas id="bk-rd-canvas" class="bk-rd-canvas" hidden></canvas>' +
            '<div id="bk-rd-text" class="bk-rd-pagebody bk-rd-textpage" hidden></div>' +
            '<div class="bk-rd-loading" id="bk-rd-loading"><span class="bk-rd-spin"></span></div>' +
            '</div>' +
            '<div class="bk-rd-bottom">' +
            '<div class="bk-rd-row">' +
            '<button type="button" class="bk-rd-nav" data-rd="prev" aria-label="Предыдущая страница">←</button>' +
            '<div class="bk-rd-count"><b id="bk-rd-page">1</b><span id="bk-rd-total"> / 1</span></div>' +
            '<button type="button" class="bk-rd-nav" data-rd="next" aria-label="Следующая страница">→</button>' +
            '</div>' +
            '<input class="bk-rd-range" id="bk-rd-range" type="range" min="1" max="1" value="1" aria-label="Страница">' +
            '<div class="bk-rd-foot"><span id="bk-rd-pct">0%</span><span class="bk-rd-tempo" id="bk-rd-tempo"></span><span class="bk-rd-hint">← →</span></div>' +
            '</div>';
        document.body.appendChild(wrap);
        document.body.classList.add("bk-reader-open");

        rd.open = true;
        rd.bookId = b.id;
        rd.format = b.format;
        rd.el = wrap;
        rd.pending = [];
        rd.unloggedSec = 0;
        rd.sessionSec = 0;
        rd.sessionPages = 0;
        rd.counted = {};
        rd.lastSentPage = 0;
        rd.syncLog = false;
        rd.syncFailed = false;
        rd.pagesKey = "";
        rd.textPages = [];
        rd.blocks = [];
        rd.maxPage = 0;
        rd.openedAt = Date.now();
        rd.visit = { page: 0, startedAt: 0 };

        var titleEl = byId("bk-rd-title");
        var badgeEl = byId("bk-rd-badge");
        if (titleEl) titleEl.textContent = b.title;
        if (badgeEl) badgeEl.textContent = READER_FORMAT_LABEL[b.format] || String(b.format).toUpperCase();

        try {
            await rdLoadBook(b, rec);
        } catch (err) {
            closeReader(true);
            showReaderError("Не удалось открыть книгу", (err && err.message) || String(err));
            return;
        }
        if (!rd.open) return;

        rd.startPage = rd.page;
        rd.maxPage = rd.page;
        rdPersistPage(b);
        requestAnimationFrame(function () { if (wrap.parentNode) wrap.classList.add("open"); });
        rdRenderPage();
        rdUpdateChrome();
        rdVisitStart(rd.page);
        rdBindReader(wrap);
        rd.interval = setInterval(rdTick, 1000);
        rdSyncSoon(false);
    }

    async function rdLoadBook(book, rec) {
        if (rd.format === "pdf") {
            var doc = await openPdfBuffer(await rec.blob.arrayBuffer());
            if (!rd.open) { try { doc.destroy(); } catch (e) { } return; }
            rd.pdf = doc;
            rd.total = Math.max(1, doc.numPages);
            var cur = Math.round(num(book.currentPage, 1));
            rd.page = clamp(cur > 0 ? cur : 1, 1, rd.total);
            book.pageCount = rd.total;
            if (book.totalPages !== rd.total) book.totalPages = rd.total;
            return;
        }
        var blocks = null;
        if (preparedFile.id != null && sameId(preparedFile.id, book.id) && preparedFile.blocks) {
            blocks = preparedFile.blocks;
            preparedFile = { id: null, blocks: null };
        }
        if (!blocks) {
            var buf = await rec.blob.arrayBuffer();
            if (rd.format === "fb2") {
                blocks = parseFb2Text(decodeTextBuffer(buf)).blocks;
            } else if (rd.format === "epub") {
                blocks = (await parseEpubBuffer(buf)).blocks;
            } else {
                blocks = parsePlainText(decodeTextBuffer(buf));
            }
        }
        if (!rd.open) return;
        rd.blocks = normalizeBlocks(blocks);
        var m = rdMetrics();
        rd.textPages = paginateBlocks(rd.blocks, m.w, m.h);
        rd.pagesKey = m.key;
        rd.total = rd.textPages.length;
        var oldPage = Math.round(num(book.currentPage, 0));
        var oldTotal = Math.round(num(book.totalPages, 0));
        var start = 1;
        if (oldPage > 0 && oldTotal > 0) start = Math.round((oldPage / oldTotal) * rd.total);
        rd.page = clamp(start, 1, rd.total);
    }

    function rdBindReader(wrap) {
        wrap.addEventListener("click", function (e) {
            var t = e.target && e.target.closest ? e.target.closest("[data-rd]") : null;
            if (!t) return;
            var act = t.getAttribute("data-rd");
            if (act === "close") closeReader();
            else if (act === "prev") rdGoto(rd.page - 1);
            else if (act === "next") rdGoto(rd.page + 1);
            else if (act === "tts") {
                var sel = "";
                try { sel = String(window.getSelection ? window.getSelection() : "").replace(/\s+/g, " ").trim(); } catch (e) { sel = ""; }
                var pageTxt = rdPageText();
                var useSel = sel && pageTxt && pageTxt.indexOf(sel.slice(0, 80)) >= 0;
                ttsToggle("reader", useSel ? sel : pageTxt, useSel ? "Выделенный фрагмент" : "Слушать страницу");
            }
        });

        var range = byId("bk-rd-range");
        if (range) {
            range.addEventListener("input", function () {
                var v = clamp(Math.round(num(range.value, 1)), 1, rd.total);
                var pageEl = byId("bk-rd-page");
                var pctEl = byId("bk-rd-pct");
                if (pageEl) pageEl.textContent = String(v);
                if (pctEl) pctEl.textContent = (rd.total > 1 ? Math.round((v / rd.total) * 100) : 0) + "%";
            });
            range.addEventListener("change", function () {
                rdGoto(num(range.value, 1));
            });
        }

        var stage = byId("bk-rd-stage");
        if (stage) {
            stage.addEventListener("touchstart", function (e) {
                var t = e.touches && e.touches[0];
                if (!t) return;
                rd.touch = { x: t.clientX, y: t.clientY, t: Date.now() };
            }, { passive: true });
            stage.addEventListener("touchend", function (e) {
                var t = e.changedTouches && e.changedTouches[0];
                if (!t) return;
                var dx = t.clientX - rd.touch.x;
                var dy = t.clientY - rd.touch.y;
                if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.15 && Date.now() - rd.touch.t < 900) {
                    if (dx < 0) rdGoto(rd.page + 1);
                    else rdGoto(rd.page - 1);
                }
            }, { passive: true });
        }

        rd.keyHandler = rdOnKey;
        document.addEventListener("keydown", rd.keyHandler);

        rd.resizeHandler = rdOnResize;
        window.addEventListener("resize", rd.resizeHandler);

        rd.visHandler = function () {
            if (!rd.open) return;
            if (document.hidden) { rdVisitCommit(); if (TTS.key === "reader") ttsStop(true); }
            else rdVisitStart(rd.page);
        };
        document.addEventListener("visibilitychange", rd.visHandler);

        rd.pageHideHandler = function () {
            if (!rd.open) return;
            ttsStop(true);
            rdVisitCommit();
            rdPersistPage();
            rdFlush(true);
        };
        window.addEventListener("pagehide", rd.pageHideHandler);

        try {
            var back = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp.BackButton : null;
            if (back && back.show) {
                rd.backHandler = function () { closeReader(); };
                back.onClick(rd.backHandler);
                back.show();
            }
        } catch (e) { }
    }

    function closeReader(silent) {
        if (!rd.open) return;
        ttsStop(true);
        rdVisitCommit();
        var b = findBook(rd.bookId);
        var sessionPages = Math.max(0, rd.maxPage - rd.startPage);
        var sessionMinutes = Math.round(rd.sessionSec / 60);
        rdPersistPage(b);
        rdFlush(true);
        if (b && !b.demo && (!S.remote || rd.syncFailed) && (sessionPages > 0 || sessionMinutes > 0)) {
            pushLog(b, sessionPages, sessionMinutes, rd.page);
        }

        if (rd.interval) { clearInterval(rd.interval); rd.interval = null; }
        if (rd.resizeTimer) { clearTimeout(rd.resizeTimer); rd.resizeTimer = null; }
        if (rd.renderTask) { try { rd.renderTask.cancel(); } catch (e) { } rd.renderTask = null; }
        try { document.removeEventListener("keydown", rd.keyHandler); } catch (e) { }
        try { window.removeEventListener("resize", rd.resizeHandler); } catch (e) { }
        try { document.removeEventListener("visibilitychange", rd.visHandler); } catch (e) { }
        try { window.removeEventListener("pagehide", rd.pageHideHandler); } catch (e) { }
        try {
            var back = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp.BackButton : null;
            if (back && back.hide) {
                if (rd.backHandler && back.offClick) back.offClick(rd.backHandler);
                back.hide();
            }
        } catch (e) { }
        if (rd.pdf) { try { rd.pdf.destroy(); } catch (e) { } rd.pdf = null; }
        if (rd.el && rd.el.parentNode) rd.el.parentNode.removeChild(rd.el);
        document.body.classList.remove("bk-reader-open");

        var closedId = rd.bookId;
        rd.open = false;
        rd.el = null;
        rd.bookId = null;
        rd.format = "";
        rd.blocks = [];
        rd.textPages = [];
        rd.pending = [];
        rd.pagesKey = "";
        rd.visit = { page: 0, startedAt: 0 };
        rd.syncLog = false;
        if (!silent) {
            S.openId = closedId;
            markDirty();
            render();
            if (b && b.status === "reading" && b.totalPages > 0 && num(b.currentPage, 0) >= b.totalPages) {
                setTimeout(function () { if (findBook(closedId)) afterProgress(findBook(closedId)); }, 420);
            }
        }
    }

    /* ----------------------------------------------------------------- boot -- */

    function watchHeader() {
        try {
            var top = byId("u2-top");
            if (!top || !window.MutationObserver) return;
            var mo = new MutationObserver(function () {
                if (!isActive()) return;
                var n = top.querySelector("[data-u2-title]");
                if (n && (n.textContent === "books" || !n.textContent)) n.textContent = "Книги";
            });
            mo.observe(top, { childList: true, subtree: true, characterData: true });
        } catch (e) { }
    }

    function boot() {
        try { injectCSS(); } catch (e) { }
        try { wrapSwitch(); } catch (e) { }
        try { watchHeader(); } catch (e) { }
        try {
            window.addEventListener("pagehide", function () { ttsStop(true); });
            document.addEventListener("visibilitychange", function () {
                if (document.hidden) ttsStop(true);
            });
        } catch (e) { }
        var v = byId("view-books");
        if (v && v.classList.contains("active")) openBooksView();
    }

    window.BooksStore = Store;
    window.__BOOKS = {
        refresh: function () {
            S.loaded = false;
            S.serverStats = null;
            S.notesLoaded = {};
            loadStore();
        },
        openBook: openBook,
        closeBook: function () { S.openId = null; render(); },
        setTab: setTab,
        render: render,
        store: Store,
        importFile: importFile,
        openReader: openReader,
        closeReader: function () { closeReader(); },
        timings: sanitizeTimings,
        addQuote: addQuote,
        deleteQuote: deleteQuote,
        addCard: addCard,
        deleteCard: deleteCard,
        startReview: startReview,
        exitReview: exitReview,
        ttsStop: function () { ttsStop(true); },
        getState: function () {
            return {
                books: clone(DB.books),
                notes: clone(DB.notes),
                quotes: clone(DB.quotes),
                cards: clone(DB.cards),
                review: clone(DB.review),
                logs: clone(DB.logs),
                goal: clone(DB.goal),
                demo: currentDemoState(),
                remote: S.remote
            };
        }
    };

    window.booksModule = {
        render: function () {
            if (isActive()) render();
        }
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }
})();
