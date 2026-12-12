/* ============================================================================
   СФЕРА «ОТНОШЕНИЯ» — режим для пар
   ----------------------------------------------------------------------------
   Один самодостаточный модуль: шапка пары, привязка по коду, «отправить
   тепло», настроение в один тап, банка тёплых записок, совместные задания и
   колода «Разговор без масок».

   Данные: remote-first через window.apiFetch (/relationships/...). Если
   бэкенда нет (404/сеть/нет токена) — экран не падает: включается соло-режим,
   записки, задания и колода работают локально (localStorage).

   Контент: window.RELATIONSHIP_CONTENT (делает отдельный агент). Читается
   лениво при каждом рендере, поэтому порядок загрузки скриптов не важен;
   отсутствующие массивы заменяются пустыми, базовые категории и статусы
   настроения имеют безопасный фолбэк.

   Вёрстка: css/relationship.css, классы с префиксом rel-, токены приложения.
   Чужие селекторы, разметку index.html и state приложения не меняем.
   ========================================================================== */
(function () {
    "use strict";

    if (window.__RELATIONSHIP_INIT) return;
    window.__RELATIONSHIP_INIT = true;
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["relationship"] = true;

    var LS_KEY = "so939_relationship_v1";
    var LEVEL_XP = 300;          /* XP пары на один уровень */
    var IMPULSE_COOLDOWN = 900;  /* 15 минут — как в контракте */
    var STALE_MS = 120000;       /* состояние старше 2 минут перечитываем */

    /* Пять статусов настроения из контракта. Контент-агент может переопределить
       подписи и подсказки, но id и количество — часть API. */
    var MOODS_FALLBACK = [
        {
            id: "miss", label: "Скучаю по тебе",
            hint: "Напиши первым без повода — просто «я тут подумал(а) о тебе».",
            partner_hint: "Скучает по тебе. Одно сообщение сейчас стоит десяти «потом»."
        },
        {
            id: "hug", label: "Хочу обнимашек",
            hint: "Предложи 20 секунд объятий без телефона в руке.",
            partner_hint: "Хочет объятий. Обними крепко и не отпускай хотя бы 20 секунд."
        },
        {
            id: "drained", label: "Выжат(а)",
            hint: "Сегодня ничего не решай. Чай, тишина и плечо рядом.",
            partner_hint: "Выжат(а). Не советуй — сними с плеч одно дело и просто будь рядом."
        },
        {
            id: "fire", label: "Настроение огонь",
            hint: "Поймай волну: предложи то, что давно откладывали.",
            partner_hint: "На подъёме. Скажи «да» идее, даже если она внезапная."
        },
        {
            id: "food", label: "Хочу вкусно поесть",
            hint: "Закажи или приготовь то, что он(а) любит больше всего.",
            partner_hint: "Хочет вкусно поесть. Предложи конкретное блюдо или место, а не «куда хочешь»."
        }
    ];

    var CATS_FALLBACK = [
        { id: "cute", title: "Милые жесты" },
        { id: "talk", title: "Глубокий разговор" },
        { id: "time", title: "Время вдвоём" },
        { id: "team", title: "Команда и дисциплина" },
        { id: "care", title: "Внимание и действие" }
    ];

    var STATUS_LABEL = {
        new: "СВОБОДНО",
        picked: "В РАБОТЕ",
        pending_confirm: "ЖДЁТ ПОДТВЕРЖДЕНИЯ",
        done: "ВЫПОЛНЕНО"
    };

    /* ------------------------------------------------------------- helpers -- */

    function $(id) { return document.getElementById(id); }

    function esc(v) {
        var s = String(v == null ? "" : v);
        if (typeof window.escHtml === "function") {
            try { return window.escHtml(s); } catch (e) { }
        }
        if (typeof escHtml === "function") {
            try { return escHtml(s); } catch (e2) { }
        }
        return s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
            .replace(/>/g, "&gt;").replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;").replace(/`/g, "&#96;");
    }

    function toast(msg) {
        try {
            if (typeof window.showToast === "function") { window.showToast(msg); return; }
            if (typeof showToast === "function") { showToast(msg); return; }
        } catch (e) { }
    }

    function num(v, d) {
        var n = Number(v);
        return isFinite(n) ? n : (d == null ? 0 : d);
    }

    function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

    function pad2(n) { return (n < 10 ? "0" : "") + n; }

    function reducedMotion() {
        try {
            return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
        } catch (e) { return false; }
    }

    function dayKey(d) {
        var x = d || new Date();
        return x.getFullYear() + "-" + pad2(x.getMonth() + 1) + "-" + pad2(x.getDate());
    }

    function parseDate(v) {
        if (!v) return null;
        var s = String(v).slice(0, 10);
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (!m) return null;
        var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        return isNaN(d.getTime()) ? null : d;
    }

    function startOfToday() {
        var n = new Date();
        return new Date(n.getFullYear(), n.getMonth(), n.getDate());
    }

    var MONTHS = ["ЯНВ", "ФЕВ", "МАР", "АПР", "МАЯ", "ИЮН", "ИЮЛ", "АВГ", "СЕН", "ОКТ", "НОЯ", "ДЕК"];

    function fmtShort(v) {
        var d = parseDate(v) || (v ? new Date(v) : null);
        if (!d || isNaN(d.getTime())) return "";
        return d.getDate() + " " + MONTHS[d.getMonth()];
    }

    function fmtWhen(v) {
        if (!v) return "";
        var d;
        try { d = new Date(v); } catch (e) { d = null; }
        if (!d || isNaN(d.getTime())) return fmtShort(v);
        var today = dayKey();
        if (dayKey(d) === today) return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
        return fmtShort(d);
    }

    function daysUntil(dateStr) {
        var target = parseDate(dateStr);
        if (!target) return null;
        var today = startOfToday();
        var next = new Date(target.getFullYear(), target.getMonth(), target.getDate());
        /* Дата в прошлом — переносим на будущий год (годовщина повторяется). */
        var guard = 0;
        while (next < today && guard < 20) {
            next = new Date(next.getFullYear() + 1, target.getMonth(), target.getDate());
            guard++;
        }
        return Math.round((next - today) / 86400000);
    }

    function initial(name) {
        var s = String(name == null ? "" : name).trim();
        if (!s) return "?";
        var parts = s.split(/\s+/);
        var a = (parts[0] || "").charAt(0);
        var b = parts.length > 1 ? (parts[1] || "").charAt(0) : "";
        return (a + b).toUpperCase() || "?";
    }

    function plural(n, one, few, many) {
        var x = Math.abs(n) % 100;
        var y = x % 10;
        if (x > 10 && x < 20) return many;
        if (y > 1 && y < 5) return few;
        if (y === 1) return one;
        return many;
    }

    function fmtCool(sec) {
        var s = Math.max(0, Math.floor(sec));
        var m = Math.floor(s / 60);
        var r = s % 60;
        return m > 0 ? (m + ":" + pad2(r)) : ("0:" + pad2(r));
    }

    /* ------------------------------------------------------------- content -- */

    function content() {
        var c = window.RELATIONSHIP_CONTENT;
        return (c && typeof c === "object") ? c : {};
    }

    function contentList(key) {
        var c = content();
        return Array.isArray(c[key]) ? c[key] : [];
    }

    function moods() {
        var list = contentList("moods");
        return list.length ? list : MOODS_FALLBACK;
    }

    function moodById(id) {
        if (!id) return null;
        var list = moods();
        for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
        for (var j = 0; j < MOODS_FALLBACK.length; j++) if (MOODS_FALLBACK[j].id === id) return MOODS_FALLBACK[j];
        return null;
    }

    function moodLabel(id) {
        var m = moodById(id);
        return m ? String(m.label || id) : "";
    }

    function categories() {
        var list = contentList("categories");
        if (list.length) return list;
        return CATS_FALLBACK;
    }

    function catTitle(id) {
        var list = categories();
        for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return String(list[i].title || id);
        return String(id || "ЗАДАНИЕ");
    }

    /* Каталог заданий, когда сервер недоступен: «жесты» — милые и быстрые,
       «tasks» — глубокие. Плюс всё, что пользователь создал сам. */
    function offlineCatalog() {
        var out = [];
        var g = contentList("gestures");
        var t = contentList("tasks");
        var i;
        for (i = 0; i < g.length; i++) {
            var ge = g[i] || {};
            out.push({
                id: String(ge.id || ("g" + i)),
                title: String(ge.title || ""),
                desc: String(ge.desc || ""),
                category: String(ge.category || "cute"),
                kind: "cute"
            });
        }
        for (i = 0; i < t.length; i++) {
            var te = t[i] || {};
            out.push({
                id: String(te.id || ("t" + i)),
                title: String(te.title || ""),
                desc: String(te.desc || ""),
                category: String(te.category || "talk"),
                kind: "common"
            });
        }
        return out.filter(function (x) { return x.title; });
    }

    function contentQuestions() {
        var q = contentList("questions");
        var out = [];
        for (var i = 0; i < q.length; i++) {
            var item = q[i] || {};
            var text = String(item.text || item.title || "");
            if (text) out.push({ id: String(item.id || ("q" + i)), text: text });
        }
        return out;
    }

    /* --------------------------------------------------------------- state -- */

    function freshLocal() {
        return {
            notes: [],
            mood: null,
            impulses: 0,
            impulseDay: "",
            deck: 0,
            tasks: {},
            start: "",
            custom: []
        };
    }

    function readLocal() {
        var base = freshLocal();
        try {
            var raw = window.localStorage ? localStorage.getItem(LS_KEY) : null;
            if (!raw) return base;
            var o = JSON.parse(raw);
            if (!o || typeof o !== "object") return base;
            base.notes = Array.isArray(o.notes) ? o.notes.slice(0, 200) : [];
            base.mood = o.mood || null;
            base.impulses = num(o.impulses, 0);
            base.impulseDay = String(o.impulseDay || "");
            base.deck = num(o.deck, 0);
            base.tasks = (o.tasks && typeof o.tasks === "object") ? o.tasks : {};
            base.start = String(o.start || "");
            base.custom = Array.isArray(o.custom) ? o.custom.slice(0, 60) : [];
            return base;
        } catch (e) {
            return base;
        }
    }

    function writeLocal() {
        try {
            if (window.localStorage) localStorage.setItem(LS_KEY, JSON.stringify(S.local));
        } catch (e) { }
    }

    var S = {
        mounted: false,
        loading: false,
        loadedOnce: false,
        loadedAt: 0,
        offline: false,
        authFail: false,
        busy: false,
        busyTask: {},
        server: null,
        notes: [],
        notesSource: "local",
        tasks: [],
        categories: [],
        taskFilter: "all",
        questions: [],
        qIdx: 0,
        savedQuestions: {},
        draftNote: "",
        evening: false,
        code: "",
        invite: null,
        customTitle: "",
        customForPartner: false,
        confirmUnlink: false,
        coolUntil: 0,
        drawing: false,
        lastDrawId: null,
        local: readLocal()
    };

    if (S.local.impulseDay !== dayKey()) {
        S.local.impulses = 0;
        S.local.impulseDay = dayKey();
        writeLocal();
    }

    function currentPair() {
        return (S.server && S.server.pair) ? S.server.pair : null;
    }

    function selfInfo() {
        return (S.server && S.server.self) ? S.server.self : null;
    }

    function isPaired() { return !!currentPair(); }

    function myName() {
        var me = selfInfo();
        if (me && me.name) return String(me.name);
        if (me && me.username) return String(me.username);
        return "ТЫ";
    }

    function partnerName() {
        var p = currentPair();
        var who = p && p.partner;
        if (who && who.name) return String(who.name);
        if (who && who.username) return String(who.username);
        return "ПАРТНЁР";
    }

    function myId() {
        var me = selfInfo();
        return me && me.telegram_id != null ? String(me.telegram_id) : "";
    }

    function isMine(v) {
        if (v == null) return false;
        var s = String(v);
        if (s === "self" || s === "me") return true;
        if (!myId()) return false;
        return s === myId();
    }

    function noteAuthor(n) {
        if (!n) return "";
        if (n.author_name) return String(n.author_name);
        if (isMine(n.author)) return "Ты";
        if (String(n.author) === "partner") return partnerName();
        var p = currentPair();
        if (p && p.partner && n.author != null && String(n.author) === String(p.partner.telegram_id)) {
            return partnerName();
        }
        return n.author != null && String(n.author) ? String(n.author) : partnerName();
    }

    function pairXp() {
        var p = currentPair();
        return p ? num(p.pair_xp, 0) : 0;
    }

    function pairLevel() {
        var xp = pairXp();
        return Math.max(1, Math.floor(xp / LEVEL_XP) + 1);
    }

    function togetherDays() {
        var p = currentPair();
        if (!p) return 0;
        if (p.together_days != null) return Math.max(0, num(p.together_days, 0));
        var start = parseDate(p.relationship_start_date) || parseDate(S.local.start);
        if (!start) return 0;
        return Math.max(0, Math.round((startOfToday() - start) / 86400000));
    }

    function nextDateInfo() {
        var p = currentPair();
        var nd = S.server && S.server.next_date;
        var label, date;
        if (nd && (nd.date || nd.label)) {
            label = String(nd.label || "БЛИЖАЙШАЯ ДАТА");
            date = nd.date || null;
        } else if (p && p.relationship_start_date) {
            label = "ГОДОВЩИНА";
            date = p.relationship_start_date;
        } else if (S.local.start) {
            label = "ГОДОВЩИНА";
            date = S.local.start;
        } else {
            return null;
        }
        var left = daysUntil(date);
        return { label: label, date: date, left: left };
    }

    function impulseCount() {
        var p = currentPair();
        if (p) return Math.max(0, num(p.impulse_today, 0));
        return Math.max(0, num(S.local.impulses, 0));
    }

    function warmCounterText() {
        if (isPaired()) return String(impulseCount());
        return String(num(S.local.impulses, 0));
    }

    /* ------------------------------------------------------------------ api -- */

    function api(path, opts) {
        if (typeof window.apiFetch !== "function") {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "no_api" });
        }
        var call;
        try {
            call = window.apiFetch(path, opts || {});
        } catch (e) {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "exception" });
        }
        if (!call || typeof call.then !== "function") {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "no_promise" });
        }
        return call.then(function (r) {
            if (!r || typeof r !== "object") return { ok: false, status: 0, data: null, reason: "bad_response" };
            return r;
        }, function () {
            return { ok: false, status: 0, data: null, reason: "network" };
        });
    }

    function errText(r, fallback) {
        if (r && r.status === 401) return "НУЖЕН ВХОД ЧЕРЕЗ TELEGRAM";
        if (r && r.status === 403) return "НЕТ ДОСТУПА";
        if (r && r.status === 404) return "НЕ НАЙДЕНО";
        if (r && r.status === 429) return "СЛИШКОМ ЧАСТО — ЧУТЬ ПОЗЖЕ";
        return fallback || "СИНХРОНИЗАЦИЯ НЕДОСТУПНА";
    }

    function normalizeState(d) {
        return {
            self: d.self || null,
            pair: d.pair || null,
            next_date: d.next_date || null,
            notes: (d.notes && typeof d.notes === "object") ? d.notes : {},
            notifications_on: d.notifications_on !== false
        };
    }

    function load(opts) {
        if (S.loading) return Promise.resolve();
        var force = !!(opts && opts.force);
        if (!force && S.loadedOnce && (Date.now() - S.loadedAt) < 15000) {
            renderAll();
            return Promise.resolve();
        }
        S.loading = true;
        renderStatus();
        return api("/relationships/state").then(function (r) {
            if (r.ok && r.data && r.data.self) {
                S.server = normalizeState(r.data);
                S.offline = false;
                S.authFail = false;
            } else {
                S.server = null;
                S.offline = true;
                S.authFail = (r.status === 401 || r.status === 403);
            }
            return Promise.all([loadNotes(), loadTaskCatalog(), loadQuestions()]);
        }).then(function () {
            S.loading = false;
            S.loadedOnce = true;
            S.loadedAt = Date.now();
            renderAll();
        }, function () {
            S.loading = false;
            S.offline = true;
            S.server = null;
            S.notes = S.local.notes.slice();
            S.notesSource = "local";
            S.questions = contentQuestions();
            S.tasks = offlineCatalog().concat(S.local.custom || []);
            S.categories = categories();
            renderAll();
        });
    }

    function loadNotes() {
        if (!isPaired() || S.offline) {
            S.notes = S.local.notes.slice();
            S.notesSource = "local";
            return Promise.resolve();
        }
        return api("/relationships/notes?unlocked=1").then(function (r) {
            if (r.ok && r.data && Array.isArray(r.data.notes)) {
                S.notes = r.data.notes;
                S.notesSource = "server";
            } else {
                S.notes = S.local.notes.slice();
                S.notesSource = "local";
            }
        });
    }

    function loadTaskCatalog() {
        if (!isPaired() || S.offline) {
            S.tasks = offlineCatalog().concat(S.local.custom || []);
            S.categories = categories();
            return Promise.resolve();
        }
        return api("/relationships/tasks").then(function (r) {
            if (r.ok && r.data) {
                if (Array.isArray(r.data.tasks) && r.data.tasks.length) {
                    S.tasks = r.data.tasks;
                } else {
                    S.tasks = offlineCatalog();
                }
                S.categories = Array.isArray(r.data.categories) && r.data.categories.length
                    ? r.data.categories : categories();
            } else {
                S.tasks = offlineCatalog().concat(S.local.custom || []);
                S.categories = categories();
            }
        });
    }

    function loadQuestions() {
        if (S.offline || !isPaired()) {
            S.questions = contentQuestions();
            S.qIdx = clamp(S.local.deck, 0, Math.max(0, S.questions.length - 1));
            return Promise.resolve();
        }
        return api("/relationships/questions").then(function (r) {
            if (r.ok && r.data && Array.isArray(r.data.questions) && r.data.questions.length) {
                S.questions = r.data.questions.map(function (q, i) {
                    return { id: String((q && q.id) || ("q" + i)), text: String((q && q.text) || "") };
                }).filter(function (q) { return q.text; });
            } else {
                S.questions = contentQuestions();
            }
            S.qIdx = clamp(S.local.deck, 0, Math.max(0, S.questions.length - 1));
        });
    }

    /* ------------------------------------------------------------- haptics -- */

    function tgHaptic(kind) {
        try {
            var tg = window.Telegram && window.Telegram.WebApp;
            var h = tg && tg.HapticFeedback;
            if (!h) return;
            if (kind === "success" && typeof h.notificationOccurred === "function") {
                h.notificationOccurred("success");
            } else if (typeof h.impactOccurred === "function") {
                h.impactOccurred(kind === "soft" ? "light" : "medium");
            }
        } catch (e) { }
    }

    function vibrate(kind) {
        try {
            if (!navigator || typeof navigator.vibrate !== "function") return;
            if (kind === "pulse") navigator.vibrate([60, 80, 100]);
            else if (kind === "success") navigator.vibrate([30, 40, 30]);
            else navigator.vibrate(18);
        } catch (e) { }
    }

    function haptic(kind) {
        tgHaptic(kind);
        vibrate(kind);
    }

    /* ---------------------------------------------------------- interaction -- */

    function spawnWaves() {
        /* Волны живут на body: внутри .rel-screen их мог бы обрезать overflow. */
        var box = document.getElementById("rel-waves-layer");
        if (!box) {
            box = document.createElement("div");
            box.id = "rel-waves-layer";
            box.className = "rel-waves";
            box.setAttribute("aria-hidden", "true");
            (document.body || document.documentElement).appendChild(box);
        }
        if (!box || reducedMotion()) return;
        var sphere = document.querySelector(".rel-sphere");
        var cx = window.innerWidth / 2;
        var cy = window.innerHeight / 2;
        if (sphere) {
            var rect = sphere.getBoundingClientRect();
            cx = rect.left + rect.width / 2;
            cy = rect.top + rect.height / 2;
        }
        for (var i = 0; i < 4; i++) {
            var w = document.createElement("span");
            w.className = "rel-wave";
            w.style.left = cx + "px";
            w.style.top = cy + "px";
            w.style.animationDelay = (i * 110) + "ms";
            box.appendChild(w);
            (function (node) {
                setTimeout(function () {
                    try { if (node.parentNode) node.parentNode.removeChild(node); } catch (e) { }
                }, 1900 + i * 110);
            })(w);
        }
    }

    function sphereKick() {
        var sphere = document.querySelector(".rel-sphere");
        if (!sphere) return;
        sphere.classList.remove("rel-hit");
        /* reflow, чтобы анимация перезапускалась при быстрых нажатиях */
        void sphere.offsetWidth;
        sphere.classList.add("rel-hit");
        setTimeout(function () { sphere.classList.remove("rel-hit"); }, 620);
    }

    function copyText(text) {
        var value = String(text == null ? "" : text);
        if (!value) return Promise.resolve(false);
        if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
            return navigator.clipboard.writeText(value).then(function () { return true; }, function () {
                return legacyCopy(value);
            });
        }
        return Promise.resolve(legacyCopy(value));
    }

    function legacyCopy(value) {
        try {
            var ta = document.createElement("textarea");
            ta.value = value;
            ta.setAttribute("readonly", "readonly");
            ta.style.position = "fixed";
            ta.style.left = "-9999px";
            ta.style.top = "0";
            document.body.appendChild(ta);
            ta.select();
            var ok = false;
            try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
            document.body.removeChild(ta);
            return ok;
        } catch (e) { return false; }
    }

    function safeDeepLink(url) {
        var s = String(url == null ? "" : url).trim();
        if (!s) return "";
        if (/^https:\/\/t\.me\/[A-Za-z0-9_/?=&%+.-]+$/.test(s)) return s;
        return "";
    }

    /* --------------------------------------------------------------- actions -- */

    function doInvite() {
        if (S.busy) return;
        S.busy = true;
        renderPair();
        api("/relationships/invite", { method: "POST" }).then(function (r) {
            S.busy = false;
            if (r.ok && r.data && r.data.code) {
                S.invite = {
                    code: String(r.data.code).toUpperCase().slice(0, 12),
                    link: safeDeepLink(r.data.deep_link)
                };
                toast("КОД ГОТОВ — ОТПРАВЬ ПАРТНЁРУ");
            } else {
                S.invite = null;
                toast(errText(r, "ПРИГЛАШЕНИЕ НЕ СОЗДАЛОСЬ"));
            }
            renderPair();
        });
    }

    function acceptCode() {
        if (S.busy) return;
        var code = String(S.code || "").replace(/\s+/g, "").toUpperCase();
        if (!/^[A-Z0-9]{4,12}$/.test(code)) {
            toast("ВВЕДИ КОД ИЗ 6 ЗНАКОВ");
            return;
        }
        S.busy = true;
        renderPair();
        api("/relationships/pair/accept", { method: "POST", body: { code: code } }).then(function (r) {
            S.busy = false;
            if (r.ok && r.data && r.data.pair) {
                if (!S.server) S.server = normalizeState({ self: null });
                S.server.pair = r.data.pair;
                S.offline = false;
                S.code = "";
                toast("ВЫ ВМЕСТЕ ♥");
                haptic("success");
                S.loadedOnce = false;
                load({ force: true });
            } else if (r.status === 404) {
                toast("КОД НЕ НАЙДЕН ИЛИ УСТАРЕЛ");
                renderPair();
            } else {
                toast(errText(r, "НЕ ПОЛУЧИЛОСЬ ПРИНЯТЬ КОД"));
                renderPair();
            }
        });
    }

    function sendWarm() {
        sphereKick();
        haptic("pulse");
        spawnWaves();
        var left = Math.ceil(((S.coolUntil || 0) - Date.now()) / 1000);
        if (left > 0) {
            toast("УЖЕ ТЕПЛО — ЧУТЬ ПОЗЖЕ");
            return;
        }
        if (!isPaired() || S.offline) {
            S.local.impulses = num(S.local.impulses, 0) + 1;
            writeLocal();
            toast(isPaired() ? "СИНХРОНИЗАЦИЯ НЕДОСТУПНА — ТЕПЛО В КОПИЛКЕ"
                : "ПОКА БЕЗ ПАРЫ — ТЕПЛО В КОПИЛКЕ");
            renderWarm();
            return;
        }
        api("/relationships/impulse", { method: "POST" }).then(function (r) {
            if (r.ok && r.data) {
                var p = currentPair();
                if (p) p.impulse_today = num(r.data.impulse_today, num(p.impulse_today, 0) + 1);
                var cd = num(r.data.cooldown_sec, IMPULSE_COOLDOWN);
                if (cd > 0) S.coolUntil = Date.now() + cd * 1000;
                haptic("success");
                toast("ТЕПЛО УЛЕТЕЛО ПАРТНЁРУ");
            } else if (r.status === 429) {
                var p2 = currentPair();
                if (p2 && r.data && r.data.impulse_today != null) {
                    p2.impulse_today = num(r.data.impulse_today, p2.impulse_today);
                }
                var cd2 = num(r.data && r.data.cooldown_sec, IMPULSE_COOLDOWN);
                S.coolUntil = Date.now() + (cd2 > 0 ? cd2 : 60) * 1000;
                toast("УЖЕ ТЕПЛО — ЧУТЬ ПОЗЖЕ");
            } else {
                S.local.impulses = num(S.local.impulses, 0) + 1;
                writeLocal();
                toast(errText(r, "ТЕПЛО ОСТАЛОСЬ В КОПИЛКЕ"));
            }
            renderWarm();
        });
    }

    function setMood(id) {
        if (!id || !moodById(id)) return;
        haptic("soft");
        if (isPaired()) {
            if (!S.server.pair.moods || typeof S.server.pair.moods !== "object") S.server.pair.moods = {};
            S.server.pair.moods.self = id;
        }
        S.local.mood = id;
        writeLocal();
        renderMood();
        renderPair();
        if (!isPaired() || S.offline) {
            toast("НАСТРОЕНИЕ СОХРАНЕНО ЛОКАЛЬНО");
            return;
        }
        api("/relationships/mood", { method: "POST", body: { mood: id } }).then(function (r) {
            if (r.ok) {
                toast("СТАТУС: " + moodLabel(id).toUpperCase());
            } else if (r.status !== 429) {
                toast(errText(r, "СТАТУС НЕ УЛЕТЕЛ"));
            }
        });
    }

    function addNote() {
        var text = String(S.draftNote || "").trim();
        if (!text) { toast("НАПИШИ ХОТЬ ОДНУ СТРОКУ"); return; }
        if (text.length > 500) text = text.slice(0, 500);
        var evening = !!S.evening;
        if (isPaired() && !S.offline) {
            api("/relationships/notes", {
                method: "POST",
                body: { text: text, unlock_evening: evening }
            }).then(function (r) {
                if (r.ok && r.data && r.data.note) {
                    S.notes.unshift(r.data.note);
                    S.draftNote = "";
                    S.evening = false;
                    toast(evening ? "ОТКРОЕТСЯ ВЕЧЕРОМ" : "ЗАПИСКА В БАНКЕ");
                    haptic("success");
                    renderJar();
                } else {
                    toast(errText(r, "ЗАПИСКА НЕ СОХРАНИЛАСЬ"));
                }
            });
            return;
        }
        S.local.notes.unshift({
            id: "loc-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
            text: text,
            author: "self",
            created_at: new Date().toISOString(),
            unlock_evening: evening,
            unlocked: !evening,
            local: true
        });
        S.draftNote = "";
        S.evening = false;
        writeLocal();
        toast(evening ? "ОТКРОЕТСЯ ВЕЧЕРОМ" : "ЗАПИСКА В БАНКЕ");
        renderJar();
    }

    function drawNote() {
        if (S.drawing) return;
        S.drawing = true;
        haptic("soft");
        if (isPaired() && !S.offline) {
            api("/relationships/notes/draw", { method: "POST" }).then(function (r) {
                S.drawing = false;
                if (r.ok && r.data && r.data.note) {
                    showDraw(r.data.note);
                    haptic("success");
                } else if (r.status === 404) {
                    showDrawEmpty("БАНКА ПОКА ПУСТА — ПОЛОЖИ ПЕРВУЮ ЗАПИСКУ");
                    toast("БАНКА ПОКА ПУСТА");
                } else {
                    toast(errText(r, "НЕ УДАЛОСЬ ДОСТАТЬ ЗАПИСКУ"));
                }
            });
            return;
        }
        var pool = S.local.notes;
        if (!pool.length) {
            S.drawing = false;
            showDrawEmpty("БАНКА ПОКА ПУСТА — ПОЛОЖИ ПЕРВУЮ ЗАПИСКУ");
            toast("БАНКА ПОКА ПУСТА");
            return;
        }
        var note = pool[Math.floor(Math.random() * pool.length)];
        S.drawing = false;
        showDraw(note);
        haptic("success");
    }

    function showDrawEmpty(msg) {
        var slot = $("rel-draw-slot");
        if (!slot) return;
        slot.className = "rel-draw";
        slot.innerHTML = '<span class="rel-draw-empty">' + esc(msg) + '</span>';
    }

    function showDraw(note) {
        var slot = $("rel-draw-slot");
        if (!slot || !note) return;
        S.lastDrawId = note.id != null ? String(note.id) : null;
        /* Убираем ту же записку из списка, чтобы не было дубля под карточкой. */
        try {
            var rows = document.querySelectorAll("#rel-jar .rel-note[data-note]");
            for (var i = 0; i < rows.length; i++) {
                if (rows[i].getAttribute("data-note") === S.lastDrawId) {
                    rows[i].parentNode.removeChild(rows[i]);
                    break;
                }
            }
        } catch (e) { }
        var body = String(note.text || "");
        var who = noteAuthor(note) || "ТЁПЛАЯ ЗАПИСКА";
        var when = fmtWhen(note.created_at);
        slot.className = "rel-draw has-card";
        slot.innerHTML =
            '<div class="rel-draw-card' + (reducedMotion() ? "" : " rel-pull") + '">' +
                '<div class="rel-note-top"><span>' + esc(who) + '</span><span>' + esc(when) + '</span></div>' +
                '<div class="rel-draw-text">' + esc(body) + '</div>' +
                '<div class="rel-draw-tag">ИЗ БАНКИ ТЁПЛЫХ МОМЕНТОВ</div>' +
            '</div>';
    }

    function mergeTask(id, patch) {
        var list = S.tasks || [];
        for (var i = 0; i < list.length; i++) {
            if (list[i] && String(list[i].id) === String(id)) {
                for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) list[i][k] = patch[k];
                return;
            }
        }
        S.tasks.push(patch);
    }

    function taskStatus(id) {
        var cached = S.local.tasks[String(id)];
        if (cached) return cached;
        var list = S.tasks || [];
        for (var i = 0; i < list.length; i++) {
            if (list[i] && String(list[i].id) === String(id)) {
                var st = String(list[i].status || "new");
                /* Бэкенд может отдавать available/open, локально — new. */
                if (st === "available" || st === "open") return "new";
                if (st === "in_progress" || st === "active") return "picked";
                if (st === "pending") return "pending_confirm";
                return st;
            }
        }
        return "new";
    }

    function setTaskStatus(id, status) {
        S.local.tasks[String(id)] = status;
        writeLocal();
        mergeTask(id, { status: status });
    }

    function taskAction(id, action) {
        if (!id) return;
        var key = String(id);
        if (S.busyTask[key]) return;
        S.busyTask[key] = true;
        renderTasks();
        if (!isPaired() || S.offline) {
            localTaskAction(id, action);
            return;
        }
        api("/relationships/tasks/" + action, { method: "POST", body: { task_id: id } }).then(function (r) {
            delete S.busyTask[key];
            if (r.ok && r.data && r.data.task) {
                var status = r.data.task.status ? String(r.data.task.status) : "";
                if (status) setTaskStatus(id, status);
                if (action === "confirm" && r.data.pair_xp != null && S.server && S.server.pair) {
                    S.server.pair.pair_xp = num(r.data.pair_xp, pairXp() + 80);
                }
                haptic("success");
                toast(action === "confirm" ? "ПОДТВЕРЖДЕНО // +40 XP"
                    : action === "complete" ? "ОТПРАВЛЕНО ПАРТНЁРУ НА ПОДТВЕРЖДЕНИЕ"
                    : "ЗАДАНИЕ ВЫБРАНО");
            } else if (r.status === 0) {
                localTaskAction(id, action);
                return;
            } else {
                toast(errText(r, "ЗАДАНИЕ НЕ ОБНОВИЛОСЬ"));
            }
            renderTasks();
            renderHead();
        });
    }

    function localTaskAction(id, action) {
        var key = String(id);
        var cur = taskStatus(id);
        if (action === "pick") {
            setTaskStatus(id, "picked");
            toast("ЗАДАНИЕ ВЫБРАНО");
        } else if (action === "complete") {
            setTaskStatus(id, isPaired() ? "pending_confirm" : "done");
            toast(isPaired() ? "ОТМЕЧЕНО — ЖДЁТ ПОДТВЕРЖДЕНИЯ" : "ВЫПОЛНЕНО");
        } else if (action === "confirm") {
            setTaskStatus(id, "done");
            toast("ПОДТВЕРЖДЕНО // +40 XP");
        } else {
            toast("НЕИЗВЕСТНОЕ ДЕЙСТВИЕ");
        }
        if (action !== "pick") haptic("success");
        delete S.busyTask[key];
        renderTasks();
        renderHead();
    }

    function addCustomTask() {
        var title = String(S.customTitle || "").trim();
        if (title.length < 3) { toast("НАЗОВИ ЗАДАНИЕ ХОТЯ БЫ ТРЕМЯ СЛОВАМИ"); return; }
        if (title.length > 140) title = title.slice(0, 140);
        var forPartner = !!S.customForPartner;
        if (isPaired() && !S.offline) {
            api("/relationships/tasks/custom", {
                method: "POST",
                body: { title: title, for_partner: forPartner }
            }).then(function (r) {
                if (r.ok && r.data && r.data.task) {
                    S.tasks.unshift(r.data.task);
                    toast("СВОЁ ЗАДАНИЕ ДОБАВЛЕНО");
                    S.customTitle = "";
                    S.customForPartner = false;
                    renderTasks();
                } else {
                    toast(errText(r, "ЗАДАНИЕ НЕ СОЗДАЛОСЬ"));
                }
            });
            return;
        }
        var task = {
            id: "loc-" + Date.now(),
            title: title,
            desc: forPartner ? "Своё задание для партнёра" : "Своё задание",
            category: "care",
            kind: "custom",
            custom: true
        };
        S.local.custom.push(task);
        S.local.tasks[task.id] = "new";
        S.tasks.unshift(task);
        writeLocal();
        S.customTitle = "";
        S.customForPartner = false;
        toast("СВОЁ ЗАДАНИЕ ДОБАВЛЕНО");
        renderTasks();
    }

    function saveSettings() {
        var dateEl = $("rel-start");
        var notifyEl = $("rel-notify");
        var date = dateEl ? String(dateEl.value || "") : "";
        if (date && !parseDate(date)) date = "";
        var notify = notifyEl ? !!notifyEl.checked : true;
        if (!isPaired() || S.offline) {
            S.local.start = date;
            writeLocal();
            toast("ДАТА СОХРАНЕНА ЛОКАЛЬНО");
            renderAll();
            return;
        }
        api("/relationships/settings", {
            method: "POST",
            body: { relationship_start_date: date || null, notifications_on: notify }
        }).then(function (r) {
            if (r.ok) {
                if (S.server) {
                    if (S.server.pair && date) S.server.pair.relationship_start_date = date;
                    S.server.notifications_on = notify;
                }
                toast("НАСТРОЙКИ ПАРЫ СОХРАНЕНЫ");
                S.loadedOnce = false;
                load({ force: true });
            } else {
                toast(errText(r, "НАСТРОЙКИ НЕ СОХРАНИЛИСЬ"));
            }
        });
    }

    function unlinkPair() {
        if (!S.confirmUnlink) {
            S.confirmUnlink = true;
            renderHead();
            setTimeout(function () {
                if (!S.confirmUnlink) return;
                S.confirmUnlink = false;
                renderHead();
            }, 5000);
            return;
        }
        S.confirmUnlink = false;
        api("/relationships/pair/unlink", { method: "POST" }).then(function (r) {
            if (!r.ok) { toast(errText(r, "НЕ УДАЛОСЬ ОТВЯЗАТЬ")); return; }
            if (S.server) {
                S.server.pair = null;
                S.server.next_date = null;
            }
            S.notes = S.local.notes.slice();
            S.notesSource = "local";
            S.tasks = offlineCatalog().concat(S.local.custom || []);
            toast("ПАРА ОТВЯЗАНА — ТЫ В СОЛО");
            renderAll();
        });
    }

    function saveQuestion() {
        var q = S.questions[S.qIdx];
        if (!q || !q.text) return;
        var text = q.text;
        var uid = "rel-q-" + String(q.id || Date.now());
        S.savedQuestions[String(q.id || "")] = true;
        var state = window.state;
        if (state && Array.isArray(state.notes)) {
            try {
                state.notes.push({ text: text, title: "Разговор без масок", created_at: new Date().toISOString() });
                if (typeof window.saveState === "function") { try { window.saveState(); } catch (e) { } }
                toast("ВОПРОС В ЗАМЕТКАХ");
                renderDeck();
                return;
            } catch (e) { }
        }
        haptic("soft");
        api("/graph/notes", {
            method: "POST",
            body: {
                uid: uid,
                title: "Разговор без масок",
                body: text,
                tags: ["отношения", "вопрос"]
            }
        }).then(function (r) {
            if (r.ok) {
                toast("ВОПРОС В ЗАМЕТКАХ");
                renderDeck();
                return;
            }
            copyText(text).then(function (ok) {
                toast(ok ? "СКОПИРОВАНО — ВСТАВЬ В ЗАМЕТКИ" : "СКОПИРУЙ ТЕКСТ ВРУЧНУЮ");
                if (!ok) showQuestionText(text);
            });
        });
    }

    function showQuestionText(text) {
        var slot = $("rel-draw-slot");
        if (!slot) return;
        slot.className = "rel-draw has-card";
        slot.innerHTML = '<div class="rel-draw-card"><div class="rel-draw-text">' + esc(text) + '</div></div>';
    }

    function nextQuestion(dir) {
        if (!S.questions.length) return;
        var step = dir < 0 ? -1 : 1;
        var len = S.questions.length;
        var card = $("rel-deck-card");
        var advance = function () {
            S.qIdx = (S.qIdx + step + len) % len;
            S.local.deck = S.qIdx;
            writeLocal();
            haptic("soft");
            renderDeck();
        };
        if (card && !reducedMotion()) {
            card.classList.add(step > 0 ? "rel-card-out-l" : "rel-card-out-r");
            setTimeout(advance, 240);
        } else {
            advance();
        }
    }

    function retry() {
        S.loadedOnce = false;
        S.offline = false;
        load({ force: true });
    }

    /* -------------------------------------------------------------- render -- */

    var host = null;
    var root = null;
    var wired = false;

    function skeleton() {
        return '' +
            '<div class="rel-screen" id="rel-screen">' +
                '<div class="rel-status" id="rel-status"></div>' +
                '<div id="rel-head"></div>' +
                '<div id="rel-pair"></div>' +
                '<div id="rel-warm"></div>' +
                '<div id="rel-mood"></div>' +
                '<div id="rel-jar"></div>' +
                '<div id="rel-tasks"></div>' +
                '<div id="rel-deck"></div>' +
                '<div class="rel-waves" id="rel-waves" aria-hidden="true"></div>' +
            '</div>';
    }

    function renderAll() {
        if (!root) return;
        renderStatus();
        renderHead();
        renderPair();
        renderWarm();
        renderMood();
        renderJar();
        renderTasks();
        renderDeck();
        bindDeckDrag();
    }

    function renderStatus() {
        var el = $("rel-status");
        if (!el) return;
        if (S.loading && !S.loadedOnce) {
            el.className = "rel-status is-loading";
            el.innerHTML = '<div class="rel-banner rel-banner-load"><span>СОБИРАЮ ПАРУ И ТЕПЛО…</span></div>';
            return;
        }
        if (!S.offline) {
            el.className = "rel-status";
            el.innerHTML = "";
            return;
        }
        el.className = "rel-status";
        var msg = S.authFail
            ? "ВОЙДИ ЧЕРЕЗ TELEGRAM — И СИНХРОНИЗАЦИЯ ВЕРНЁТСЯ"
            : "СИНХРОНИЗАЦИЯ НЕДОСТУПНА // СОЛО-РЕЖИМ";
        el.innerHTML =
            '<div class="rel-banner' + (S.authFail ? " rel-banner-warn" : "") + '">' +
                '<span>' + esc(msg) + '</span>' +
                '<button type="button" class="t-btn rel-mini" data-act="retry">ПОВТОРИТЬ</button>' +
            '</div>';
    }

    function avatarHtml(name, cls) {
        return '<div class="rel-avatar ' + (cls || "") + '" aria-hidden="true">' +
            '<span>' + esc(initial(name)) + '</span></div>';
    }

    function renderHead() {
        var el = $("rel-head");
        if (!el) return;
        var pair = currentPair();
        var xp = pairXp();
        var lvl = pairLevel();
        var into = xp % LEVEL_XP;
        var pct = Math.round(into / LEVEL_XP * 100);
        var days = togetherDays();
        var streak = pair ? num(pair.pair_streak, 0) : 0;
        var nd = nextDateInfo();
        var startVal = "";
        if (pair && pair.relationship_start_date) startVal = String(pair.relationship_start_date).slice(0, 10);
        else if (S.local.start) startVal = S.local.start;
        var notify = S.server ? S.server.notifications_on !== false : true;

        var partner = pair && pair.partner;
        var pairLine = pair
            ? '<span class="rel-badge-live">ПАРА В СЕТИ</span>'
            : '<span class="rel-badge-solo">СОЛО-РЕЖИМ</span>';

        var annHtml;
        if (nd && nd.left != null) {
            annHtml = nd.left === 0
                ? '<b>СЕГОДНЯ</b> <span>· ' + esc(nd.label) + '</span>'
                : '<b>' + nd.left + '</b> ' + plural(nd.left, 'ДЕНЬ', 'ДНЯ', 'ДНЕЙ') + ' <span>· ' + esc(nd.label) + '</span>';
        } else {
            annHtml = '<span class="rel-dim">УКАЖИ ДАТУ НАЧАЛА</span>';
        }

        el.innerHTML =
            '<section class="t-panel rel-panel rel-head">' +
                '<div class="micro-row"><span>СФЕРА // ОТНОШЕНИЯ</span>' + pairLine + '</div>' +
                '<div class="rel-couple">' +
                    avatarHtml(myName(), "rel-avatar-self") +
                    '<div class="rel-heart" aria-hidden="true">' +
                        '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.7-9.5-9.1C1 8.3 3 5 6.6 5c2 0 3.5 1 4.4 2.4C11.9 6 13.4 5 15.4 5 19 5 21 8.3 19.5 11.9 17.5 16.3 12 21 12 21z"/></svg>' +
                    '</div>' +
                    (partner
                        ? avatarHtml(partner.name || partner.username, "rel-avatar-partner")
                        : '<div class="rel-avatar rel-avatar-ghost" aria-hidden="true"><span>+</span></div>') +
                '</div>' +
                '<div class="rel-names">' +
                    '<div class="rel-name-self">' + esc(myName()) + '</div>' +
                    '<div class="rel-name-partner">' + (partner ? esc(partner.name || partner.username || "ПАРТНЁР") : "ЖДЁМ ПАРТНЁРА") + '</div>' +
                '</div>' +
                '<div class="rel-levelrow">' +
                    '<div class="rel-level"><b>' + (pair ? lvl : "—") + '</b><span>УР. ПАРЫ</span></div>' +
                    '<div class="rel-xpwrap">' +
                        '<div class="rel-xp-top"><span>XP ПАРЫ</span><span>' + xp + ' / ' + (LEVEL_XP * lvl) + '</span></div>' +
                        '<div class="rel-xpbar"><i style="width:' + (pair ? pct : 0) + '%"></i></div>' +
                        '<div class="rel-xp-sub">' + (pair ? 'ДО СЛЕДУЮЩЕГО УРОВНЯ: ' + (LEVEL_XP - into) + ' XP' : 'XP КОПИТСЯ С ПЕРВОГО ОБЩЕГО ЗАДАНИЯ') + '</div>' +
                    '</div>' +
                '</div>' +
                '<div class="rel-stats">' +
                    '<div class="rel-stat"><b>' + (pair ? streak : "—") + '</b><span>СТРИК ' + plural(streak, 'ДЕНЬ', 'ДНЯ', 'ДНЕЙ') + '</span></div>' +
                    '<div class="rel-stat"><b>' + (pair ? days : "—") + '</b><span>ВМЕСТЕ ' + plural(days, 'ДЕНЬ', 'ДНЯ', 'ДНЕЙ') + '</span></div>' +
                    '<div class="rel-stat rel-stat-wide"><b class="rel-stat-ann">' + annHtml + '</b><span>БЛИЖАЙШАЯ ДАТА</span></div>' +
                '</div>' +
                '<details class="rel-settings">' +
                    '<summary>НАСТРОЙКИ ПАРЫ</summary>' +
                    '<div class="rel-field"><span>ДАТА НАЧАЛА ОТНОШЕНИЙ</span>' +
                        '<input type="date" id="rel-start" value="' + esc(startVal) + '"></div>' +
                    '<label class="rel-check"><input type="checkbox" id="rel-notify"' + (notify ? " checked" : "") + '>' +
                        '<span>УВЕДОМЛЕНИЯ О ТЕПЛЕ</span></label>' +
                    '<div class="rel-row">' +
                        '<button type="button" class="t-btn t-btn-amber" data-act="save-settings">СОХРАНИТЬ</button>' +
                        (pair ? '<button type="button" class="t-btn rel-danger" data-act="unlink">' +
                            (S.confirmUnlink ? 'ТОЧНО ОТВЯЗАТЬ?' : 'ОТВЯЗАТЬ ПАРУ') + '</button>' : '') +
                    '</div>' +
                    (S.local.start && !pair ? '<div class="rel-dim rel-note-small">Дата хранится на этом устройстве, пока нет пары.</div>' : '') +
                '</details>' +
            '</section>';
    }

    function renderPair() {
        var el = $("rel-pair");
        if (!el) return;
        if (isPaired()) {
            var pair = currentPair();
            var partner = pair.partner || {};
            var moodsObj = pair.moods || {};
            var pid = moodsObj.partner || null;
            var mood = moodById(pid);
            el.innerHTML =
                '<section class="t-panel rel-panel rel-partner-panel">' +
                    '<div class="micro-row"><span>ПАРТНЁР // ' + esc(partnerName().toUpperCase()) + '</span>' +
                        '<span>' + (partner.username ? '@' + esc(partner.username) : 'РЯДОМ') + '</span></div>' +
                    '<div class="rel-partner-top">' +
                        avatarHtml(partnerName(), "rel-avatar-partner rel-avatar-sm") +
                        '<div class="rel-partner-meta">' +
                            '<div class="rel-partner-name">' + esc(partnerName()) + '</div>' +
                            '<div class="rel-partner-status">' +
                                '<i class="rel-mood-dot' + (mood ? ' on' : '') + '"></i>' +
                                esc(mood ? mood.label : 'Статус пока не выбран') +
                            '</div>' +
                        '</div>' +
                    '</div>' +
                    '<div class="rel-hint">' +
                        esc(mood ? (mood.partner_hint || mood.hint || '') :
                            'Одно тёплое сообщение без повода — уже достаточно. Начни с него.') +
                    '</div>' +
                    '<div class="rel-row rel-row-tight">' +
                        '<button type="button" class="t-btn rel-mini" data-act="warm">ОТПРАВИТЬ ТЕПЛО</button>' +
                        '<span class="rel-dim rel-note-small">Импульсов сегодня: ' + impulseCount() + '</span>' +
                    '</div>' +
                '</section>';
            return;
        }

        var inviteBlock = "";
        if (S.invite && S.invite.code) {
            var code = S.invite.code;
            var spaced = code.split("").join(" ");
            inviteBlock =
                '<div class="rel-code-box">' +
                    '<div class="rel-code">' + esc(spaced) + '</div>' +
                    '<div class="rel-code-actions">' +
                        '<button type="button" class="t-btn t-btn-amber rel-mini" data-act="copy-code">КОПИРОВАТЬ КОД</button>' +
                        (S.invite.link
                            ? '<a class="t-btn rel-mini" data-act="copy-link" href="' + esc(S.invite.link) +
                                '" target="_blank" rel="noopener noreferrer">ОТКРЫТЬ В TELEGRAM</a>'
                            : '') +
                    '</div>' +
                    '<div class="rel-dim rel-note-small">Код одноразовый: партнёр вводит его ниже или открывает ссылку.</div>' +
                '</div>';
        } else {
            inviteBlock = '<div class="rel-dim rel-note-small rel-invite-note">Приглашение создаст 6-значный код и ссылку. ' +
                'Партнёр откроет её в Telegram — и вы станете парой.</div>';
        }

        el.innerHTML =
            '<section class="t-panel rel-panel rel-link-panel">' +
                '<div class="micro-row"><span>ПРИВЯЗКА ПАРТНЁРА</span><span>' +
                    (S.busy ? 'СОЗДАЮ КОД…' : '6 ЗНАКОВ') + '</span></div>' +
                '<div class="rel-solo-note">Пока вы не вместе: задания, записки и колода работают в одиночку. ' +
                    'Ничего не потеряется — просто копится до привязки.</div>' +
                '<button type="button" class="t-btn t-btn-amber rel-wide" data-act="invite"' +
                    (S.busy ? ' disabled' : '') + '>ПРИГЛАСИТЬ ПАРТНЁРА</button>' +
                inviteBlock +
                '<div class="rel-sep"><span>ИЛИ ВВЕСТИ КОД ПАРТНЁРА</span></div>' +
                '<div class="rel-code-input-row">' +
                    '<input id="rel-code-input" class="rel-code-input" type="text" inputmode="text" ' +
                        'autocomplete="off" spellcheck="false" maxlength="12" placeholder="КОД" ' +
                        'value="' + esc(S.code) + '" aria-label="Код приглашения">' +
                    '<button type="button" class="t-btn" data-act="accept">ПРИНЯТЬ</button>' +
                '</div>' +
            '</section>';
    }

    function renderWarm() {
        var el = $("rel-warm");
        if (!el) return;
        var left = Math.ceil(((S.coolUntil || 0) - Date.now()) / 1000);
        var coolText = left > 0 ? ("СЛЕДУЮЩЕЕ ЧЕРЕЗ " + fmtCool(left)) : "ГОТОВО";
        el.innerHTML =
            '<section class="t-panel rel-panel rel-warm">' +
                '<div class="micro-row"><span>ТЕПЛО // ОДИН ИМПУЛЬС</span>' +
                    '<span id="rel-cool" data-cool="' + Math.max(0, left) + '">' + esc(coolText) + '</span></div>' +
                '<div class="rel-warm-stage">' +
                    '<button type="button" class="rel-sphere" data-act="warm" aria-label="Отправить тепло партнёру">' +
                        '<svg class="rel-sphere-heart" viewBox="0 0 24 24" aria-hidden="true">' +
                            '<path d="M12 21s-7.5-4.7-9.5-9.1C1 8.3 3 5 6.6 5c2 0 3.5 1 4.4 2.4C11.9 6 13.4 5 15.4 5 19 5 21 8.3 19.5 11.9 17.5 16.3 12 21 12 21z"/>' +
                        '</svg>' +
                        '<span class="rel-sphere-pulse" aria-hidden="true"></span>' +
                    '</button>' +
                    '<div class="rel-warm-cap">НАЖМИ — И ТЕПЛО УЙДЁТ ПАРТНЁРУ</div>' +
                '</div>' +
                '<div class="rel-warm-count">ИМПУЛЬСОВ ТЕПЛА ЗА СЕГОДНЯ: <b>' + esc(warmCounterText()) + '</b></div>' +
                '<div class="rel-warm-hint">' +
                    esc(isPaired()
                        ? 'Одна вибрация у тебя — тёплая волна у него или неё. Без сообщений и ожиданий.'
                        : 'Пока нет пары — тепло копится в копилке. Когда свяжетесь, счётчик подхватится.') +
                '</div>' +
            '</section>';
    }

    function renderMood() {
        var el = $("rel-mood");
        if (!el) return;
        var pair = currentPair();
        var current = null;
        if (pair && pair.moods) current = pair.moods.self || null;
        if (!current) current = S.local.mood || null;
        var list = moods();
        var chips = "";
        for (var i = 0; i < list.length; i++) {
            var m = list[i] || {};
            var id = String(m.id || "");
            if (!id) continue;
            chips += '<button type="button" class="rel-mood' + (id === current ? ' is-on' : '') +
                '" data-act="mood" data-id="' + esc(id) + '" aria-pressed="' + (id === current ? 'true' : 'false') + '">' +
                '<i class="rel-mood-mark" aria-hidden="true"></i>' +
                '<span class="rel-mood-label">' + esc(m.label || MOODS_FALLBACK[0].label) + '</span>' +
                '</button>';
        }
        var hint = current ? (moodById(current) || {}).hint : "";
        el.innerHTML =
            '<section class="t-panel rel-panel rel-mood-panel">' +
                '<div class="micro-row"><span>НАСТРОЕНИЕ // ОДИН ТАП</span>' +
                    '<span>' + (current ? esc(moodLabel(current).toUpperCase()) : 'НЕ ВЫБРАНО') + '</span></div>' +
                '<div class="rel-moods">' + chips + '</div>' +
                '<div class="rel-mood-hint">' +
                    esc(hint || 'Отметь, как ты сейчас. Партнёр увидит статус и поймёт, как подойти.') +
                '</div>' +
            '</section>';
    }

    function noteCounts() {
        var srv = (S.server && S.server.notes) ? S.server.notes : {};
        var total = num(srv.total, S.notes.length);
        var available = num(srv.available, S.notes.length);
        var pending = num(srv.secret_pending, 0);
        if (!isPaired()) {
            total = S.notes.length;
            available = S.notes.filter(function (n) { return !n.unlock_evening || n.unlocked; }).length;
            pending = S.notes.filter(function (n) { return n.unlock_evening && !n.unlocked; }).length;
        }
        return { total: total, available: available, pending: pending };
    }

    function renderJar() {
        var el = $("rel-jar");
        if (!el) return;
        var counts = noteCounts();
        var list = S.notes.slice(0, 40);
        var rows = "";
        for (var i = 0; i < list.length; i++) {
            var n = list[i] || {};
            /* Только что вытянутая записка уже показана крупно — не дублируем. */
            if (S.lastDrawId != null && String(n.id) === String(S.lastDrawId)) continue;
            var locked = n.unlock_evening && !n.unlocked;
            rows += '<div class="rel-note' + (locked ? ' is-locked' : '') + '" data-note="' + esc(String(n.id != null ? n.id : "")) + '">' +
                '<div class="rel-note-top"><span>' + esc(noteAuthor(n)) + '</span>' +
                    '<span>' + esc(fmtWhen(n.created_at)) + '</span></div>' +
                '<div class="rel-note-text">' + esc(n.text) + '</div>' +
                (locked ? '<div class="rel-note-lock">ОТКРОЕТСЯ ВЕЧЕРОМ</div>' : '') +
                (n.local ? '<div class="rel-note-tag">ЛОКАЛЬНО</div>' : '') +
            '</div>';
        }
        if (!rows) rows = '<div class="rel-empty">Пока пусто. Первая записка — самая тёплая.</div>';

        el.innerHTML =
            '<section class="t-panel rel-panel rel-jar-panel">' +
                '<div class="micro-row"><span>БАНКА ТЁПЛЫХ МОМЕНТОВ</span>' +
                    '<span>' + counts.total + ' В БАНКЕ</span></div>' +
                '<div class="rel-jar" aria-hidden="true">' +
                    '<div class="rel-jar-lid"></div>' +
                    '<div class="rel-jar-body"><span class="rel-jar-count">' + counts.total + '</span></div>' +
                '</div>' +
                '<div class="rel-field"><span>НОВАЯ ЗАПИСКА</span>' +
                    '<textarea id="rel-note-text" class="rel-textarea" data-field="draftNote" rows="3" ' +
                        'maxlength="500" placeholder="Что тёплого случилось сегодня…">' + esc(S.draftNote) + '</textarea></div>' +
                '<label class="rel-check"><input type="checkbox" id="rel-evening" data-field="evening"' +
                    (S.evening ? ' checked' : '') + '><span>ОТКРЫТЬ ТОЛЬКО ВЕЧЕРОМ</span></label>' +
                '<div class="rel-row">' +
                    '<button type="button" class="t-btn t-btn-amber" data-act="add-note">ПОЛОЖИТЬ В БАНКУ</button>' +
                    '<button type="button" class="t-btn" data-act="draw-note">ДОСТАТЬ ТЁПЛУЮ ЗАПИСКУ</button>' +
                '</div>' +
                '<div class="rel-draw" id="rel-draw-slot"><span class="rel-draw-empty">ЗДЕСЬ ПОЯВИТСЯ ЗАПИСКА</span></div>' +
                '<div class="rel-note-list">' + rows + '</div>' +
                '<div class="rel-dim rel-note-small">' +
                    (counts.pending ? counts.pending + ' ' + plural(counts.pending, 'ЗАПИСКА ЖДЁТ', 'ЗАПИСКИ ЖДУТ', 'ЗАПИСОК ЖДУТ') + ' ВЕЧЕРА. ' : '') +
                    'Доступно сейчас: ' + counts.available + '. ' +
                    (S.notesSource === 'local' ? 'Список хранится на устройстве.' : '') +
                '</div>' +
            '</section>';
        if (S.lastDrawId) {
            for (var j = 0; j < S.notes.length; j++) {
                if (String(S.notes[j].id) === String(S.lastDrawId)) {
                    showDraw(S.notes[j]);
                    break;
                }
            }
        }
    }

    function taskActionLabel(id, status, task) {
        var initiator = task && task.initiator_id != null ? String(task.initiator_id) : "";
        var mine = initiator ? isMine(initiator) : true;
        if (status === "new") {
            return '<button type="button" class="t-btn rel-task-btn" data-act="task" data-task="' + esc(id) + '" data-step="pick">ВЫБРАТЬ</button>';
        }
        if (status === "picked") {
            return '<button type="button" class="t-btn t-btn-amber rel-task-btn" data-act="task" data-task="' + esc(id) + '" data-step="complete">ВЫПОЛНЕНО</button>';
        }
        if (status === "pending_confirm") {
            if (mine) {
                return '<span class="rel-task-wait">ЖДЁМ ПОДТВЕРЖДЕНИЯ ПАРТНЁРА</span>';
            }
            return '<button type="button" class="t-btn t-btn-amber rel-task-btn" data-act="task" data-task="' + esc(id) + '" data-step="confirm">ПОДТВЕРДИТЬ</button>';
        }
        if (status === "done") {
            return '<span class="rel-task-done">ГОТОВО // +40 XP</span>';
        }
        return '';
    }

    function renderTasks() {
        var el = $("rel-tasks");
        if (!el) return;
        var cats = (S.categories && S.categories.length) ? S.categories : categories();
        var filter = S.taskFilter || "all";
        var chips = '<button type="button" class="rel-chip' + (filter === 'all' ? ' is-on' : '') +
            '" data-act="filter" data-id="all">ВСЕ</button>';
        for (var i = 0; i < cats.length; i++) {
            var c = cats[i] || {};
            var cid = String(c.id || "");
            if (!cid) continue;
            chips += '<button type="button" class="rel-chip' + (filter === cid ? ' is-on' : '') +
                '" data-act="filter" data-id="' + esc(cid) + '">' + esc(String(c.title || cid).toUpperCase()) + '</button>';
        }

        var list = S.tasks || [];
        var shown = 0;
        var doneCount = 0;
        var cards = "";
        for (var j = 0; j < list.length; j++) {
            var t = list[j] || {};
            var id = String(t.id || "");
            if (!id) continue;
            var st = taskStatus(id);
            if (st === "done") doneCount++;
            if (filter !== "all" && String(t.category || "") !== filter) continue;
            shown++;
            var busy = !!S.busyTask[id];
            cards += '<div class="rel-task' + (st === 'done' ? ' is-done' : '') +
                (st === 'pending_confirm' ? ' is-pending' : '') + '">' +
                '<div class="rel-task-top">' +
                    '<span class="rel-task-cat">' + esc(catTitle(t.category).toUpperCase()) + '</span>' +
                    '<span class="rel-task-status is-' + esc(st) + '">' + esc(STATUS_LABEL[st] || st) + '</span>' +
                '</div>' +
                '<div class="rel-task-title">' + esc(t.title) + '</div>' +
                (t.desc ? '<div class="rel-task-desc">' + esc(t.desc) + '</div>' : '') +
                '<div class="rel-task-foot">' + (busy ? '<span class="rel-dim rel-note-small">ОТПРАВЛЯЮ…</span>' : taskActionLabel(id, st, t)) + '</div>' +
            '</div>';
        }
        if (!shown) {
            cards = '<div class="rel-empty">' +
                (filter === 'all'
                    ? (S.offline ? 'Каталог заданий не загрузился. Проверь связь и нажми «Повторить».' : 'Задания появятся, когда контент подгрузится.')
                    : 'В этой категории пока пусто.') +
                '</div>';
        }

        el.innerHTML =
            '<section class="t-panel rel-panel rel-tasks-panel">' +
                '<div class="micro-row"><span>СОВМЕСТНЫЕ ЗАДАНИЯ</span>' +
                    '<span>' + doneCount + ' ГОТОВО // +40 XP</span></div>' +
                '<div class="rel-chips">' + chips + '</div>' +
                '<div class="rel-task-list">' + cards + '</div>' +
                '<div class="rel-sep"><span>СВОЁ ЗАДАНИЕ ДЛЯ ПАРТНЁРА</span></div>' +
                '<input id="rel-custom-title" class="rel-input" type="text" maxlength="140" ' +
                    'data-field="customTitle" placeholder="Например: приготовить завтрак без телефона" ' +
                    'value="' + esc(S.customTitle) + '">' +
                '<label class="rel-check"><input type="checkbox" id="rel-custom-for" data-field="customForPartner"' +
                    (S.customForPartner ? ' checked' : '') + '><span>ЭТО ЗАДАНИЕ — ПАРТНЁРУ</span></label>' +
                '<button type="button" class="t-btn rel-wide" data-act="custom-task">ДОБАВИТЬ СВОЁ ЗАДАНИЕ</button>' +
                '<div class="rel-dim rel-note-small">' +
                    (isPaired() ? 'Партнёр подтвердит выполнение — и вы получите по +40 XP.' : 'В соло-режиме задание засчитается сразу.') +
                '</div>' +
            '</section>';
    }

    function renderDeck() {
        var el = $("rel-deck");
        if (!el) return;
        var len = S.questions.length;
        var idx = len ? clamp(S.qIdx, 0, len - 1) : 0;
        var q = len ? S.questions[idx] : null;
        var saved = q && S.savedQuestions[String(q.id || "")];
        var body;
        if (!q) {
            body = '<div class="rel-deck-empty">Колода пуста — вопросы подгрузятся вместе с контентом. ' +
                'Можно вернуться позже.</div>' +
                '<button type="button" class="t-btn rel-wide" data-act="retry">ОБНОВИТЬ</button>';
        } else {
            var next = len > 1 ? S.questions[(idx + 1) % len] : null;
            body =
                '<div class="rel-deck-stage" id="rel-deck-stage">' +
                    (next ? '<div class="rel-deck-shadow rel-deck-shadow-2"></div>' : '') +
                    (next ? '<div class="rel-deck-shadow rel-deck-shadow-1"></div>' : '') +
                    '<div class="rel-deck-card" id="rel-deck-card">' +
                        '<div class="rel-deck-top"><span>ВОПРОС ' + (idx + 1) + ' / ' + len + '</span>' +
                            '<span>РАЗГОВОР БЕЗ МАСОК</span></div>' +
                        '<div class="rel-deck-text">' + esc(q.text) + '</div>' +
                        '<div class="rel-deck-foot">СВАЙП ВЛЕВО — СЛЕДУЮЩИЙ</div>' +
                    '</div>' +
                '</div>' +
                '<div class="rel-deck-actions">' +
                    '<button type="button" class="t-btn rel-mini" data-act="qprev" aria-label="Предыдущий вопрос">←</button>' +
                    '<button type="button" class="t-btn t-btn-amber rel-deck-next" data-act="qnext">СЛЕДУЮЩИЙ ВОПРОС</button>' +
                    '<button type="button" class="t-btn rel-mini" data-act="qsave">' +
                        (saved ? 'В ЗАМЕТКАХ' : 'В ЗАМЕТКИ') + '</button>' +
                '</div>';
        }
        el.innerHTML =
            '<section class="t-panel rel-panel rel-deck-panel">' +
                '<div class="micro-row"><span>КОЛОДА // РАЗГОВОР БЕЗ МАСОК</span>' +
                    '<span>' + (len ? (idx + 1) + ' / ' + len : 'ПУСТО') + '</span></div>' +
                body +
            '</section>';
    }

    function bindDeckDrag() {
        var card = $("rel-deck-card");
        if (!card || card.getAttribute("data-drag") === "1") return;
        card.setAttribute("data-drag", "1");
        var startX = 0, startY = 0, dx = 0, active = false;
        card.addEventListener("pointerdown", function (ev) {
            if (ev.button != null && ev.button !== 0) return;
            active = true;
            startX = ev.clientX;
            startY = ev.clientY;
            dx = 0;
            try { card.setPointerCapture(ev.pointerId); } catch (e) { }
            card.classList.add("rel-dragging");
        });
        card.addEventListener("pointermove", function (ev) {
            if (!active) return;
            dx = ev.clientX - startX;
            var dy = ev.clientY - startY;
            if (Math.abs(dy) > Math.abs(dx) + 24) {
                dx = 0;
                return;
            }
            var rot = clamp(dx / 14, -14, 14);
            card.style.transform = "translateX(" + dx + "px) rotate(" + rot + "deg)";
        });
        function finish() {
            if (!active) return;
            active = false;
            card.classList.remove("rel-dragging");
            card.style.transform = "";
            if (dx <= -70) nextQuestion(1);
            else if (dx >= 70) nextQuestion(-1);
            dx = 0;
        }
        card.addEventListener("pointerup", finish);
        card.addEventListener("pointercancel", finish);
        card.addEventListener("pointerleave", finish);
    }

    /* --------------------------------------------------------------- events -- */

    function wire() {
        if (wired || !root) return;
        wired = true;

        root.addEventListener("click", function (ev) {
            var target = ev.target;
            var node = target && target.closest ? target.closest("[data-act]") : null;
            if (!node) return;
            var act = node.getAttribute("data-act");
            if (!act) return;

            if (act === "retry") { retry(); return; }
            if (act === "invite") { doInvite(); return; }
            if (act === "accept") { acceptCode(); return; }
            if (act === "copy-code") {
                if (!S.invite) return;
                copyText(S.invite.code).then(function (ok) { toast(ok ? "КОД СКОПИРОВАН" : "НЕ ВЫШЛО — ПЕРЕПИШИ КОД"); });
                return;
            }
            if (act === "copy-link") {
                ev.preventDefault();
                if (!S.invite) return;
                copyText(S.invite.link).then(function (ok) {
                    toast(ok ? "ССЫЛКА СКОПИРОВАНА" : "ОТКРОЙ ССЫЛКУ ВРУЧНУЮ");
                });
                return;
            }
            if (act === "warm") { sendWarm(); return; }
            if (act === "mood") { setMood(node.getAttribute("data-id")); return; }
            if (act === "add-note") { addNote(); return; }
            if (act === "draw-note") { drawNote(); return; }
            if (act === "filter") {
                S.taskFilter = node.getAttribute("data-id") || "all";
                renderTasks();
                return;
            }
            if (act === "task") {
                taskAction(node.getAttribute("data-task"), node.getAttribute("data-step"));
                return;
            }
            if (act === "custom-task") { addCustomTask(); return; }
            if (act === "save-settings") { saveSettings(); return; }
            if (act === "unlink") { unlinkPair(); return; }
            if (act === "qnext") { nextQuestion(1); return; }
            if (act === "qprev") { nextQuestion(-1); return; }
            if (act === "qsave") { saveQuestion(); return; }
        });

        root.addEventListener("input", function (ev) {
            var t = ev.target;
            if (!t || !t.getAttribute) return;
            var field = t.getAttribute("data-field");
            if (field === "draftNote") { S.draftNote = t.value; return; }
            if (field === "customTitle") { S.customTitle = t.value; return; }
            if (t.id === "rel-code-input") { S.code = t.value.toUpperCase(); return; }
        });

        root.addEventListener("change", function (ev) {
            var t = ev.target;
            if (!t || !t.getAttribute) return;
            var field = t.getAttribute("data-field");
            if (field === "evening") S.evening = !!t.checked;
            if (field === "customForPartner") S.customForPartner = !!t.checked;
        });

        root.addEventListener("keydown", function (ev) {
            if (!ev || ev.key !== "Enter") return;
            var t = ev.target;
            if (!t || t.tagName !== "INPUT") return;
            if (t.id === "rel-code-input") {
                ev.preventDefault();
                acceptCode();
            } else if (t.id === "rel-custom-title") {
                ev.preventDefault();
                addCustomTask();
            }
        });

        window.addEventListener("resize", function () {
            /* карточка колоды тянется по ширине контейнера — ничего не храним,
               но пересобираем тени, если ширина изменилась заметно */
            if (!root) return;
            if (Math.abs((S._lastW || 0) - window.innerWidth) > 24) {
                S._lastW = window.innerWidth;
            }
        });
    }

    var coolTimer = null;

    function tickCooldown() {
        if (!root) return;
        var el = $("rel-cool");
        if (!el) return;
        var left = Math.ceil(((S.coolUntil || 0) - Date.now()) / 1000);
        if (left > 0) {
            el.textContent = "СЛЕДУЮЩЕЕ ЧЕРЕЗ " + fmtCool(left);
        } else if (el.getAttribute("data-cool") !== "0") {
            el.setAttribute("data-cool", "0");
            el.textContent = "ГОТОВО";
        }
    }

    function startTimers() {
        if (coolTimer) return;
        coolTimer = setInterval(tickCooldown, 1000);
    }

    /* ------------------------------------------------------------------ css -- */

    function ensureStyles() {
        try {
            var links = document.querySelectorAll('link[rel="stylesheet"]');
            for (var i = 0; i < links.length; i++) {
                var href = links[i].getAttribute("href") || "";
                if (href.indexOf("relationship.css") >= 0) return;
            }
            var link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = "css/relationship.css";
            (document.head || document.documentElement).appendChild(link);
        } catch (e) { }
    }

    /* ------------------------------------------------------------- mounting -- */

    function mount(container) {
        if (!container || !container.nodeType) return;
        ensureStyles();
        host = container;
        if (!container.querySelector("#rel-screen")) {
            container.innerHTML = skeleton();
        }
        root = container.querySelector("#rel-screen");
        wire();
        startTimers();
        if (!S.mounted) {
            S.mounted = true;
            load();
        } else {
            renderAll();
        }
    }

    function ensureSection() {
        var sec = document.getElementById("view-relationship");
        if (sec) return sec;
        sec = document.createElement("section");
        sec.id = "view-relationship";
        sec.className = "view";
        var anchor = document.getElementById("view-home");
        var parent = anchor && anchor.parentNode ? anchor.parentNode : null;
        if (parent) parent.insertBefore(sec, anchor.nextSibling);
        else document.body.appendChild(sec);
        return sec;
    }

    function showManually(sec) {
        var views = document.querySelectorAll(".view");
        for (var i = 0; i < views.length; i++) views[i].classList.remove("active");
        sec.classList.add("active");
        try { window.scrollTo(0, 0); } catch (e) { }
    }

    function open() {
        var sec = ensureSection();
        if (!sec.querySelector("#rel-screen")) mount(sec);
        else if (!root) mount(sec);
        if (window.__NAV && typeof window.__NAV.switchView === "function") {
            try { window.__NAV.switchView("relationship"); } catch (e) { showManually(sec); }
        } else if (typeof window.switchView === "function") {
            try { window.switchView("relationship"); } catch (e2) { showManually(sec); }
        } else {
            showManually(sec);
        }
        if (S.loadedOnce && (Date.now() - S.loadedAt) > STALE_MS) load({ force: true });
        else if (root) renderAll();
    }

    function hookSwitch() {
        if (typeof window.switchView !== "function" || window.switchView.__relWrapped) return false;
        var orig = window.switchView;
        var wrapped = function () {
            var r;
            try {
                r = orig.apply(this, arguments);
                if (arguments[0] === "relationship") {
                    var sec = document.getElementById("view-relationship");
                    if (sec) {
                        if (!sec.querySelector("#rel-screen")) mount(sec);
                        else if (!S.mounted) mount(sec);
                        else if ((Date.now() - S.loadedAt) > STALE_MS) load({ force: true });
                        else renderAll();
                    }
                }
            } catch (e) {
                try { console.warn("[relationship] switch", e); } catch (e2) { }
            }
            return r;
        };
        wrapped.__relWrapped = true;
        window.switchView = wrapped;
        return true;
    }

    function boot() {
        ensureStyles();
        hookSwitch();
        var sec = document.getElementById("view-relationship");
        if (sec && sec.classList.contains("active") && !sec.querySelector("#rel-screen")) {
            mount(sec);
        }
        /* switchView объявляется в inline-скрипте index.html; модуль может
           загрузиться раньше — пробуем навеситься ещё пару раз. */
        setTimeout(hookSwitch, 300);
        setTimeout(hookSwitch, 1200);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }

    window.RelationshipView = {
        mount: mount,
        open: open,
        render: function () {
            var sec = document.getElementById("view-relationship");
            if (sec && sec.classList.contains("active")) mount(sec);
        },
        refresh: function () { return load({ force: true }); },
        state: S
    };
})();
