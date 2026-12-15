/* ==========================================================================
   Synapse Analytics — продуктовая аналитика (клиент) + админ-панель
   --------------------------------------------------------------------------
   Глобальный объект: window.SynapseAnalytics
     track(name, props)  — поставить событие в очередь
     flush()             — принудительно отправить очередь (ручной вызов)
     summary(days)       — GET /api/analytics/summary?days=N
     __reset()           — очистить очередь/сессию (отладка/тесты)
     __queueSize()       — сколько событий ждёт отправки
   Отправка: POST /api/analytics/events через window.apiFetch (батчи до 30,
   не чаще ~15 сек, при hidden/pagehide — keepalive-fetch с теми же
   заголовками, что отдаёт window.authHeaders).
   События: app_open, onboarding_start, onboarding_done, view_open,
   paywall_shown, checkout_open, course_open, lesson_done, mood_saved,
   diary_saved, sleep_saved, voice_saved. payment_paid пишет бэкенд.
   В props уходят только перечисления/числа/флаги — никакого контента
   дневника, записей, сообщений или иных текстов пользователя.
   ========================================================================== */
(function () {
    "use strict";

    if (typeof window === "undefined" || typeof document === "undefined") return;

    try {
        if (window.SynapseAnalytics && window.SynapseAnalytics.__installed) return;
    } catch (e0) {}

    /* ------------------------------- константы ------------------------------ */

    var SID_KEY = "synapse_analytics_sid_v1";
    var QUEUE_KEY = "synapse_analytics_q_v1";
    var MAX_QUEUE = 500;
    var MAX_BATCH = 30;
    var MIN_INTERVAL = 15000;
    var NAME_RE = /^[a-z][a-z0-9_.]{0,63}$/;
    var EVENTS_PATH = "/api/analytics/events";
    var SUMMARY_PATH = "/api/analytics/summary?days=";

    /* ------------------------------- состояние ------------------------------ */

    var queue = [];
    var sending = false;
    var disabled = false;
    var nextAllowedAt = 0;
    var lastSendAt = 0;
    var failCount = 0;
    var flushTimer = 0;
    var appOpened = false;

    var onbVisible = false;
    var gateVisible = false;

    var diaryObserver = null;
    var diaryPollTimer = 0;
    var diaryPrevLabel = "";
    var diaryLastEmitAt = 0;
    var diarySuppressUntil = 0;

    var lastMoodEmitRef = null;

    var admin = {
        days: 7,
        inFlight: false,
        lastCheckAt: 0
    };

    /* ------------------------------- утилиты -------------------------------- */

    function safe(fn, fallback) {
        try { return fn(); } catch (e) { return fallback; }
    }

    function randomHex(len) {
        var out = "";
        var i;
        try {
            if (window.crypto && typeof window.crypto.getRandomValues === "function") {
                var bytes = new Uint8Array(Math.ceil(len / 2));
                window.crypto.getRandomValues(bytes);
                for (i = 0; i < bytes.length; i++) {
                    out += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
                }
                return out.slice(0, len);
            }
        } catch (e) {}
        for (i = 0; i < len; i++) {
            out += Math.floor(Math.random() * 16).toString(16);
        }
        return out.slice(0, len);
    }

    function readSid() {
        var sid = safe(function () { return sessionStorage.getItem(SID_KEY); }, "");
        if (!sid || !/^[0-9a-f]{12}$/.test(sid)) {
            sid = randomHex(12);
            safe(function () { sessionStorage.setItem(SID_KEY, sid); });
        }
        return sid;
    }

    function cleanProps(props) {
        if (!props || typeof props !== "object") return null;
        var out = {};
        var keys;
        try { keys = Object.keys(props); } catch (e) { return null; }
        var count = 0;
        for (var i = 0; i < keys.length && count < 16; i++) {
            var k = keys[i];
            if (!/^[a-z][a-z0-9_]{0,31}$/.test(k)) continue;
            var v = props[k];
            var t = typeof v;
            if (t === "boolean") {
                out[k] = v;
                count++;
            } else if (t === "number") {
                if (isFinite(v)) {
                    out[k] = v;
                    count++;
                }
            } else if (t === "string") {
                /* только короткие идентификаторы/перечисления, без текста */
                if (/^[a-z0-9_.-]{1,40}$/.test(v)) {
                    out[k] = v;
                    count++;
                }
            }
        }
        return count ? out : null;
    }

    /* ------------------------- окружение / идентификаторы ------------------- */

    function isNative() {
        try {
            if (typeof window.isNativeApp === "function") return !!window.isNativeApp();
            if (window.Capacitor && typeof window.Capacitor.isNativePlatform === "function") {
                return !!window.Capacitor.isNativePlatform();
            }
        } catch (e) {}
        return false;
    }

    function platformName() {
        if (isNative()) {
            try {
                if (window.Capacitor && typeof window.Capacitor.getPlatform === "function") {
                    if (window.Capacitor.getPlatform() === "ios") return "ios";
                }
            } catch (e) {}
            return "android";
        }
        try {
            if (window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData) {
                return "telegram";
            }
        } catch (e) {}
        return "web";
    }

    function appVersion() {
        try {
            var v = window.APP_VERSION;
            if (typeof v === "string" && v) return v;
            if (typeof v === "number") return String(v);
        } catch (e) {}
        return "unknown";
    }

    function currentScreen() {
        try {
            if (typeof window.__currentView === "string" && window.__currentView) {
                return window.__currentView;
            }
            var el = document.querySelector ? document.querySelector(".view.active") : null;
            if (el && el.id && el.id.indexOf("view-") === 0) return el.id.slice(5);
        } catch (e) {}
        return "unknown";
    }

    function hasConsent() {
        var memo = safe(function () {
            return JSON.parse(localStorage.getItem("axiom_consent_v1") || "null");
        }, null);
        if (memo && memo.accepted) return true;
        var st = safe(function () { return window.state; }, null);
        if (st && st.consent && st.consent.accepted) return true;
        return false;
    }

    function hasAuth() {
        if (isNative()) {
            var t = safe(function () { return localStorage.getItem("synapse_app_token_v1"); }, "");
            return !!t;
        }
        var tg = safe(function () { return window.Telegram && window.Telegram.WebApp; }, null);
        return !!(tg && tg.initData);
    }

    /* ------------------------------ очередь --------------------------------- */

    function loadQueue() {
        var raw = safe(function () { return localStorage.getItem(QUEUE_KEY); }, null);
        if (!raw) return [];
        var arr = safe(function () { return JSON.parse(raw); }, null);
        if (!Array.isArray(arr)) return [];
        var out = [];
        for (var i = 0; i < arr.length; i++) {
            var ev = arr[i];
            if (!ev || typeof ev !== "object") continue;
            if (typeof ev.name !== "string" || !NAME_RE.test(ev.name)) continue;
            out.push(ev);
        }
        if (out.length > MAX_QUEUE) out = out.slice(out.length - MAX_QUEUE);
        return out;
    }

    function saveQueue() {
        safe(function () { localStorage.setItem(QUEUE_KEY, JSON.stringify(queue)); });
    }

    function trimQueue() {
        if (queue.length > MAX_QUEUE) queue = queue.slice(queue.length - MAX_QUEUE);
    }

    function requeue(batch) {
        if (!batch || !batch.length) return;
        queue = batch.concat(queue);
        trimQueue();
        saveQueue();
    }

    /* В момент инициализации версия/платформа могут быть ещё не готовы
       (version.js / Telegram SDK грузятся позже). Дозаполняем их перед
       отправкой, не перезаписывая уже известные значения. */
    function refreshMeta(batch) {
        var curV = appVersion();
        var curP = platformName();
        for (var i = 0; i < batch.length; i++) {
            var ev = batch[i];
            if (!ev) continue;
            if ((!ev.app_version || ev.app_version === "unknown") && curV !== "unknown") {
                ev.app_version = curV;
            }
            if ((!ev.platform || ev.platform === "unknown") ||
                (ev.platform === "web" && curP !== "web")) {
                ev.platform = curP;
            }
        }
    }

    /* ----------------------------- отправка --------------------------------- */

    function postBatch(batch, keepalive) {
        var payload = {
            events: batch,
            platform: platformName(),
            app_version: appVersion()
        };

        if (keepalive && typeof window.fetch === "function" &&
            typeof window.authHeaders === "function" &&
            typeof window.API_BASE_URL === "string" && window.API_BASE_URL) {
            try {
                var headers = window.authHeaders();
                if (!headers || typeof headers !== "object") {
                    headers = { "Content-Type": "application/json" };
                }
                return window.fetch(window.API_BASE_URL + EVENTS_PATH, {
                    method: "POST",
                    headers: headers,
                    body: JSON.stringify(payload),
                    keepalive: true,
                    credentials: "omit",
                    redirect: "error",
                    referrerPolicy: "no-referrer",
                    mode: "cors"
                }).then(function (res) {
                    return {
                        ok: !!(res && res.ok),
                        status: (res && res.status) || 0,
                        data: null,
                        reason: null
                    };
                }, function () {
                    return { ok: false, status: 0, data: null, reason: "network" };
                });
            } catch (e) {
                /* ниже попробуем обычный путь через apiFetch */
            }
        }

        if (typeof window.apiFetch !== "function") {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "no_api" });
        }
        try {
            return Promise.resolve(window.apiFetch(EVENTS_PATH, {
                method: "POST",
                body: payload,
                timeoutMs: 10000
            })).then(function (res) {
                return res || { ok: false, status: 0, data: null, reason: "bad_response" };
            }, function () {
                return { ok: false, status: 0, data: null, reason: "network" };
            });
        } catch (e) {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "network" });
        }
    }

    function handleResult(batch, res) {
        res = res || {};
        var status = Number(res.status || 0);
        var reason = res.reason ? String(res.reason) : "";

        if (res.ok) {
            failCount = 0;
            nextAllowedAt = 0;
            return;
        }

        /* Некорректный/слишком большой батч повторять бессмысленно —
           выбрасываем, чтобы не зациклиться на «ядовитых» событиях. */
        if (status === 400 || status === 413 || status === 415 || status === 422) {
            failCount = 0;
            nextAllowedAt = 0;
            return;
        }

        requeue(batch);

        if (status === 401 || status === 403 || status === 404) {
            /* 401 из-за отсутствующей авторизации (до логина) — не отключаем
               навсегда, просто ждём; остальные 401/403/404 — до конца запуска. */
            if (status === 401 && reason &&
                /no_app_token|initData|API_BASE_URL is not configured/i.test(reason)) {
                nextAllowedAt = Date.now() + 30000;
                return;
            }
            disabled = true;
            return;
        }

        failCount += 1;
        var delay;
        if (status === 429) {
            delay = Math.min(300000, 30000 * failCount);
        } else {
            delay = Math.min(120000, 3000 * Math.pow(2, Math.min(failCount - 1, 5)));
        }
        nextAllowedAt = Date.now() + delay;
    }

    function scheduleFlush() {
        if (disabled || sending) return;
        if (!queue.length) return;
        if (flushTimer) return;

        var delay;
        if (!hasConsent()) {
            delay = 5000;
        } else if (!hasAuth()) {
            delay = 15000;
        } else {
            var now = Date.now();
            var waitNext = nextAllowedAt > now ? nextAllowedAt - now : 0;
            var waitInterval = lastSendAt ? Math.max(0, MIN_INTERVAL - (now - lastSendAt)) : 0;
            delay = Math.max(waitNext, waitInterval);
        }

        flushTimer = setTimeout(function () {
            flushTimer = 0;
            doFlush({});
        }, delay);
    }

    function doFlush(opts) {
        opts = opts || {};
        if (disabled || sending) return Promise.resolve(false);
        if (!queue.length) return Promise.resolve(false);

        if (!hasConsent() || !hasAuth()) {
            scheduleFlush();
            return Promise.resolve(false);
        }

        var now = Date.now();
        if (opts.force !== true && now < nextAllowedAt) {
            scheduleFlush();
            return Promise.resolve(false);
        }

        var batch = queue.slice(0, MAX_BATCH);
        if (!batch.length) return Promise.resolve(false);
        queue = queue.slice(batch.length);
        saveQueue();
        refreshMeta(batch);

        sending = true;
        lastSendAt = now;

        var request;
        try {
            request = postBatch(batch, opts.keepalive === true);
        } catch (e) {
            request = Promise.resolve({ ok: false, status: 0, data: null, reason: "network" });
        }

        return Promise.resolve(request).then(function (res) {
            handleResult(batch, res);
            return !!(res && res.ok);
        }, function () {
            handleResult(batch, { ok: false, status: 0, data: null, reason: "network" });
            return false;
        }).then(function (ok) {
            sending = false;
            if (queue.length && !disabled) scheduleFlush();
            return ok;
        });
    }

    /* ------------------------------- события -------------------------------- */

    function track(name, props) {
        try {
            if (typeof name !== "string" || !NAME_RE.test(name)) return;
            var ev = {
                name: name,
                props: cleanProps(props),
                ts: Date.now(),
                screen: currentScreen(),
                session_id: readSid(),
                platform: platformName(),
                app_version: appVersion()
            };
            queue.push(ev);
            trimQueue();
            saveQueue();
            scheduleFlush();
        } catch (e) {}
    }

    /* ------------------------- обёртки switchView / курсов ------------------ */

    function wrapSwitchView() {
        if (typeof window.switchView !== "function" || window.switchView.__anWrapped) return;
        var orig = window.switchView;
        var wrapped = function (name) {
            var res = orig.apply(this, arguments);
            try {
                if (!window.__SWITCH_REFRESH && typeof name === "string" && name &&
                    document.getElementById("view-" + name)) {
                    track("view_open", { screen: name });
                }
            } catch (e) {}
            return res;
        };
        wrapped.__anWrapped = true;
        window.switchView = wrapped;
    }

    function wrapOpenCourse() {
        if (typeof window.openCourse !== "function" || window.openCourse.__anWrapped) return;
        var orig = window.openCourse;
        var wrapped = function (courseId) {
            var res = orig.apply(this, arguments);
            try {
                var modal = document.getElementById("modal-course");
                if (modal && modal.classList && modal.classList.contains("open") &&
                    typeof courseId === "string" && courseId) {
                    track("course_open", { course: courseId });
                }
            } catch (e) {}
            return res;
        };
        wrapped.__anWrapped = true;
        window.openCourse = wrapped;
    }

    function wrapApplyModule() {
        if (typeof window.applyModuleCompletion !== "function" || window.applyModuleCompletion.__anWrapped) return;
        var orig = window.applyModuleCompletion;
        var wrapped = function (c, idx) {
            var p = null;
            try {
                if (c && typeof window.courseProgressOf === "function") p = window.courseProgressOf(c);
            } catch (e) {}
            var wasDone = !!(p && Array.isArray(p.done) && p.done.indexOf(idx) !== -1);
            var res = orig.apply(this, arguments);
            try {
                if (!wasDone && p && Array.isArray(p.done) && p.done.indexOf(idx) !== -1 &&
                    c && c.id) {
                    track("lesson_done", { course: String(c.id), done: true });
                }
            } catch (e) {}
            return res;
        };
        wrapped.__anWrapped = true;
        window.applyModuleCompletion = wrapped;
    }

    function wrapMarkDay() {
        if (typeof window.markDayVideoWatched !== "function" || window.markDayVideoWatched.__anWrapped) return;
        var orig = window.markDayVideoWatched;
        var wrapped = function (c, n) {
            var res = orig.apply(this, arguments);
            try {
                if (res === true && c && c.id) {
                    track("lesson_done", { course: String(c.id), done: true });
                }
            } catch (e) {}
            return res;
        };
        wrapped.__anWrapped = true;
        window.markDayVideoWatched = wrapped;
    }

    /* ------------------------------ гейт оплаты ------------------------------ */

    function gateReason() {
        try {
            var title = document.getElementById("gate-title");
            var txt = title && title.textContent ? title.textContent.toUpperCase() : "";
            if (txt.indexOf("НЕ НАСТРОЕН") !== -1 || txt.indexOf("НЕ ОТВЕТИЛ") !== -1) {
                return "unavailable";
            }
            var btn = document.querySelector("#access-gate .access-gate-btn");
            var btxt = btn && btn.textContent ? btn.textContent.toUpperCase() : "";
            if (btxt.indexOf("ОПЛАТ") !== -1) return "trial_ended";
        } catch (e) {}
        return "unknown";
    }

    function observeGate() {
        var gate = document.getElementById("access-gate");
        if (!gate) return;

        try {
            gateVisible = !gate.hidden;
        } catch (e) {}

        if (typeof MutationObserver === "function" && !gate.__anObserved) {
            gate.__anObserved = true;
            var mo = new MutationObserver(function () {
                try {
                    var vis = !gate.hidden;
                    if (vis && !gateVisible) {
                        gateVisible = true;
                        track("paywall_shown", { reason: gateReason() });
                    } else if (!vis) {
                        gateVisible = false;
                    }
                } catch (e) {}
            });
            mo.observe(gate, { attributes: true, attributeFilter: ["hidden", "style", "class"] });
        }

        if (typeof window.showAccessGate === "function" && !window.showAccessGate.__anWrapped) {
            var orig = window.showAccessGate;
            var wrapped = function () {
                var before = null;
                try {
                    var g0 = document.getElementById("access-gate");
                    before = !!(g0 && !g0.hidden);
                } catch (e) {}
                var res = orig.apply(this, arguments);
                try {
                    var g = document.getElementById("access-gate");
                    if (g && !g.hidden && !before) {
                        gateVisible = true;
                        track("paywall_shown", { reason: gateReason() });
                    }
                } catch (e) {}
                return res;
            };
            wrapped.__anWrapped = true;
            window.showAccessGate = wrapped;
        }
    }

    /* ------------------------------- онбординг ------------------------------- */

    function observeOnboarding() {
        if (!document.body || typeof MutationObserver !== "function") return;
        var mo = new MutationObserver(function () {
            try {
                var el = document.getElementById("onb-overlay");
                if (el && !onbVisible) {
                    onbVisible = true;
                    track("onboarding_start", null);
                } else if (!el && onbVisible) {
                    onbVisible = false;
                    track("onboarding_done", null);
                }
            } catch (e) {}
        });
        mo.observe(document.body, { childList: true });
        var existing = document.getElementById("onb-overlay");
        if (existing) {
            onbVisible = true;
            track("onboarding_start", null);
        }
    }

    /* ------------------------------- дневник -------------------------------- */

    function attachDiaryObserver(label) {
        if (diaryObserver) return;
        try {
            diaryPrevLabel = (label.textContent || "").trim();
        } catch (e) { diaryPrevLabel = ""; }
        if (typeof MutationObserver !== "function") return;
        diaryObserver = new MutationObserver(function () {
            try {
                var cur = (label.textContent || "").trim();
                var now = Date.now();
                if (cur === "СОХРАНЕНО" && now >= diarySuppressUntil) {
                    if (diaryPrevLabel !== "СОХРАНЕНО" || now - diaryLastEmitAt > 1200) {
                        diaryLastEmitAt = now;
                        track("diary_saved", null);
                    }
                }
                diaryPrevLabel = cur;
            } catch (e) {}
        });
        diaryObserver.observe(label, { childList: true, characterData: true, subtree: true });
    }

    function findDiary() {
        if (diaryObserver) return true;
        var label = document.getElementById("d-save-state");
        var view = document.getElementById("view-diary");
        if (!label || !view) return false;
        attachDiaryObserver(label);
        return !!diaryObserver;
    }

    function startDiaryLookup() {
        if (findDiary()) return;
        var tries = 0;
        diaryPollTimer = setInterval(function () {
            tries++;
            if (findDiary() || tries > 240) {
                if (diaryPollTimer) clearInterval(diaryPollTimer);
                diaryPollTimer = 0;
            }
        }, 1500);
    }

    /* --------------------------- клики: mood/sleep/voice -------------------- */

    function moodSnapshot() {
        var out = [];
        try {
            var st = window.state;
            if (st && Array.isArray(st.moodLog)) {
                for (var i = 0; i < st.moodLog.length; i++) {
                    var e = st.moodLog[i];
                    if (e && typeof e === "object") {
                        out.push({ ref: e, date: e.date != null ? String(e.date) : "", score: Number(e.score) });
                    }
                }
            }
        } catch (e) {}
        return out;
    }

    function findMoodChange(before) {
        var cur = moodSnapshot();
        var changed = null;
        for (var i = 0; i < cur.length; i++) {
            var entry = cur[i];
            var same = false;
            for (var j = 0; j < before.length; j++) {
                var b = before[j];
                if (b.ref === entry.ref && b.date === entry.date && b.score === entry.score) {
                    same = true;
                    break;
                }
            }
            if (!same) changed = entry;
        }
        return changed;
    }

    function scheduleMoodCheck() {
        var snap = moodSnapshot();
        setTimeout(function () {
            try {
                var changed = findMoodChange(snap);
                if (!changed) return;
                if (changed.ref === lastMoodEmitRef) return;
                var score = changed.score;
                if (!(score >= 1 && score <= 10)) return;
                lastMoodEmitRef = changed.ref;
                track("mood_saved", { score: score });
            } catch (e) {}
        }, 60);
    }

    function onDocClickCapture(e) {
        try {
            var t = e.target;
            if (!t || typeof t.closest !== "function") return;

            if (t.closest('#view-diary [data-act="delete"], #view-diary [data-act="clear"], #view-diary [data-del]')) {
                diarySuppressUntil = Date.now() + 2500;
            }

            var btn = t.closest("#access-gate .access-gate-btn");
            if (btn) {
                var gate = document.getElementById("access-gate");
                var txt = btn.textContent ? btn.textContent.toUpperCase() : "";
                if (gate && !gate.hidden && txt.indexOf("ОПЛАТ") !== -1) {
                    track("checkout_open", null);
                }
            }
        } catch (err) {}
    }

    function onDocClickBubble(e) {
        try {
            var t = e.target;
            if (!t || typeof t.closest !== "function") return;

            if (t.closest('#mood-panel [data-action="save"], #mood-panel [data-action="big"]')) {
                scheduleMoodCheck();
            }

            var sleepBtn = t.closest("#slp-save");
            if (sleepBtn) {
                setTimeout(function () {
                    try {
                        var note = document.getElementById("slp-save-note");
                        var b = document.getElementById("slp-save");
                        var btxt = b && b.textContent ? b.textContent : "";
                        var ntxt = note && note.textContent ? note.textContent : "";
                        if (btxt.indexOf("СОХРАН") !== -1 || btxt.indexOf("СОХРАНЯ") !== -1 ||
                            ntxt.indexOf("ОТПРАВЛЯЮ") !== -1) {
                            track("sleep_saved", null);
                        }
                    } catch (e) {}
                }, 40);
            }

            var voiceBtn = t.closest('#vpx-save, [data-vpx-act="save"]');
            if (voiceBtn) {
                setTimeout(function () {
                    try {
                        var vb = document.getElementById("vpx-save");
                        var vtxt = vb && vb.textContent ? vb.textContent : "";
                        if (vtxt.indexOf("СОХРАН") !== -1 || vtxt.indexOf("СОХРАНЯ") !== -1) {
                            track("voice_saved", null);
                        }
                    } catch (e) {}
                }, 40);
            }
        } catch (err) {}
    }

    /* ------------------------- админ-панель в настройках -------------------- */

    function summary(days) {
        var d = Number(days);
        if (d !== 7 && d !== 30 && d !== 90) d = 7;
        if (typeof window.apiFetch !== "function") {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "no_api" });
        }
        try {
            return Promise.resolve(window.apiFetch(SUMMARY_PATH + d, { method: "GET" }));
        } catch (e) {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "network" });
        }
    }

    function esc(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function fmtInt(v) {
        var n = Number(v);
        if (!isFinite(n)) n = 0;
        n = Math.round(n);
        return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    }

    function fmtPct(v) {
        var n = Number(v);
        if (!isFinite(n)) return "—";
        n = Math.round(n * 10) / 10;
        return String(n) + "%";
    }

    function fmtTime(iso) {
        try {
            var d = iso ? new Date(iso) : new Date();
            if (isNaN(d.getTime())) d = new Date();
            var hh = String(d.getHours());
            var mm = String(d.getMinutes());
            if (hh.length < 2) hh = "0" + hh;
            if (mm.length < 2) mm = "0" + mm;
            return hh + ":" + mm;
        } catch (e) {
            return "—";
        }
    }

    var FUNNEL_STEPS = [
        { key: "app_open", label: "ЗАПУСК" },
        { key: "onboarding_done", label: "ОНБОРДИНГ" },
        { key: "paywall_shown", label: "ГЕЙТ ОПЛАТЫ" },
        { key: "checkout_open", label: "КЛИК ОПЛАТА" },
        { key: "payment_paid", label: "ОПЛАТА" }
    ];

    function ensurePanel() {
        var modal = document.getElementById("modal-settings");
        if (!modal) return null;
        var existing = document.getElementById("analytics-settings-section");
        if (existing) return existing;
        var box = modal.querySelector(".modal-box") || modal;
        var sec = document.createElement("div");
        sec.id = "analytics-settings-section";
        sec.className = "an-panel";
        var reset = null;
        try { reset = box.querySelector('button[onclick*="resetProgress"]'); } catch (e) {}
        if (reset && reset.parentNode) reset.parentNode.insertBefore(sec, reset);
        else box.appendChild(sec);
        sec.addEventListener("click", onPanelClick);
        sec.addEventListener("change", onPanelChange);
        return sec;
    }

    function onPanelClick(e) {
        try {
            var t = e.target;
            if (!t || typeof t.closest !== "function") return;
            var btn = t.closest('[data-an-act="refresh"]');
            if (btn) {
                e.preventDefault();
                loadAdmin(admin.days, true);
            }
        } catch (err) {}
    }

    function onPanelChange(e) {
        try {
            var t = e.target;
            if (t && t.id === "an-days") {
                var d = Number(t.value);
                if (d === 7 || d === 30 || d === 90) {
                    admin.days = d;
                    loadAdmin(d, true);
                }
            }
        } catch (err) {}
    }

    function renderPanel(data, days) {
        var target = ensurePanel();
        if (!target) return;
        target.style.display = "";
        days = days || (Number(data && data.days) || admin.days || 7);

        var totals = (data && data.totals && typeof data.totals === "object") ? data.totals : {};
        var views = Array.isArray(data && data.views) ? data.views : [];
        var funnel = (data && data.funnel && typeof data.funnel === "object") ? data.funnel : {};
        var retention = (data && data.retention && typeof data.retention === "object") ? data.retention : {};
        var generated = data && data.generated_at ? data.generated_at : null;

        var html = "";

        html += '<div class="an-head">' +
            '<span class="an-title">АНАЛИТИКА // ПРОДУКТ</span>' +
            '<div class="an-controls">' +
                '<select class="an-select" id="an-days" aria-label="Период">' +
                    '<option value="7"' + (days === 7 ? " selected" : "") + '>7 ДНЕЙ</option>' +
                    '<option value="30"' + (days === 30 ? " selected" : "") + '>30 ДНЕЙ</option>' +
                    '<option value="90"' + (days === 90 ? " selected" : "") + '>90 ДНЕЙ</option>' +
                '</select>' +
                '<button type="button" class="an-btn" data-an-act="refresh">ОБНОВИТЬ</button>' +
            '</div>' +
        '</div>';

        html += '<div class="an-meta">ЗА ' + fmtInt(days) + ' ДН // ОБНОВЛЕНО ' +
            esc(fmtTime(generated)) + ' // ТОЛЬКО ДЛЯ МОДЕРАТОРОВ</div>';

        html += '<div class="an-kpis">' +
            kpi("ПОЛЬЗОВАТЕЛИ", totals.users) +
            kpi("НОВЫЕ", totals.new_users) +
            kpi("АКТИВНЫЕ", totals.active_users) +
            kpi("СОБЫТИЯ", totals.events) +
            kpi("СЕССИИ", totals.sessions) +
            kpi("ПЛАТЯЩИЕ", totals.paid_users) +
        '</div>';

        /* Топ-5 экранов */
        html += '<div class="an-block"><div class="an-label">ТОП ЭКРАНОВ</div>';
        if (views.length) {
            var top = views.slice(0, 5);
            var max = 0;
            var i;
            for (i = 0; i < top.length; i++) {
                var c = Number(top[i] && top[i].count);
                if (isFinite(c) && c > max) max = c;
            }
            for (i = 0; i < top.length; i++) {
                var screen = top[i] && top[i].screen != null ? String(top[i].screen) : "—";
                var cnt = Number(top[i] && top[i].count);
                if (!isFinite(cnt)) cnt = 0;
                var w = max > 0 ? Math.max(2, Math.round(cnt / max * 100)) : 0;
                html += '<div class="an-row">' +
                    '<span class="an-row-name">' + esc(screen) + '</span>' +
                    '<span class="an-row-bar"><i style="width:' + w + '%"></i></span>' +
                    '<span class="an-row-val">' + fmtInt(cnt) + '</span>' +
                '</div>';
            }
        } else {
            html += '<div class="an-empty">ПОКА ПУСТО</div>';
        }
        html += '</div>';

        /* Воронка */
        html += '<div class="an-block"><div class="an-label">ВОРОНКА</div>';
        var base = Number(funnel.app_open);
        if (!isFinite(base)) base = 0;
        for (var fi = 0; fi < FUNNEL_STEPS.length; fi++) {
            var step = FUNNEL_STEPS[fi];
            var val = Number(funnel[step.key]);
            if (!isFinite(val)) val = 0;
            var pct = base > 0 ? (val / base * 100) : 0;
            var pw = Math.max(val > 0 ? 2 : 0, pct > 100 ? 100 : Math.round(pct));
            html += '<div class="an-funnel-row">' +
                '<span class="an-funnel-name">' + esc(step.label) + '</span>' +
                '<span class="an-funnel-bar"><i style="width:' + pw + '%"></i></span>' +
                '<span class="an-funnel-val">' + fmtInt(val) + '</span>' +
                '<span class="an-funnel-pct">' + (base > 0 ? fmtPct(pct) : "—") + '</span>' +
            '</div>';
        }
        html += '</div>';

        /* Retention */
        html += '<div class="an-block"><div class="an-label">УДЕРЖАНИЕ</div>' +
            '<div class="an-ret">' +
                '<div class="an-ret-card"><div class="an-ret-label">D1</div>' +
                    '<div class="an-ret-val">' + fmtPct(retention.d1) + '</div></div>' +
                '<div class="an-ret-card"><div class="an-ret-label">D7</div>' +
                    '<div class="an-ret-val">' + fmtPct(retention.d7) + '</div></div>' +
            '</div>' +
        '</div>';

        target.innerHTML = html;
    }

    function kpi(label, value) {
        return '<div class="an-kpi">' +
            '<div class="an-kpi-label">' + esc(label) + '</div>' +
            '<div class="an-kpi-value">' + fmtInt(value) + '</div>' +
        '</div>';
    }

    function loadAdmin(days, force) {
        var d = (days === 30 || days === 90 || days === 7) ? days : 7;
        admin.days = d;
        if (admin.inFlight) return;
        var now = Date.now();
        if (!force && admin.lastCheckAt && now - admin.lastCheckAt < 800) return;
        admin.lastCheckAt = now;
        admin.inFlight = true;

        var p;
        try { p = summary(d); } catch (e) { p = null; }
        if (!p || typeof p.then !== "function") {
            admin.inFlight = false;
            return;
        }
        p.then(function (res) {
            admin.inFlight = false;
            try {
                if (res && res.ok && res.data && typeof res.data === "object") {
                    renderPanel(res.data, d);
                } else if (res && (res.status === 401 || res.status === 403)) {
                    var sec = document.getElementById("analytics-settings-section");
                    if (sec) sec.style.display = "none";
                }
            } catch (e) {}
        }, function () {
            admin.inFlight = false;
        });
    }

    function hookSettings() {
        if (typeof window.openSettings !== "function" || window.openSettings.__anWrapped) return;
        var orig = window.openSettings;
        var wrapped = function () {
            var res = orig.apply(this, arguments);
            try { loadAdmin(admin.days, false); } catch (e) {}
            return res;
        };
        wrapped.__anWrapped = true;
        window.openSettings = wrapped;
    }

    /* ------------------------------- системные ------------------------------ */

    function onVisibility() {
        try {
            if (document.visibilityState === "hidden") {
                doFlush({ keepalive: true, force: true });
            }
        } catch (e) {}
    }

    function resetAll() {
        queue = [];
        safe(function () {
            localStorage.removeItem(QUEUE_KEY);
            sessionStorage.removeItem(SID_KEY);
        });
        if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = 0;
        }
        sending = false;
        disabled = false;
        nextAllowedAt = 0;
        lastSendAt = 0;
        failCount = 0;
        appOpened = false;
        onbVisible = false;
        gateVisible = false;
        diaryPrevLabel = "";
        diaryLastEmitAt = 0;
        diarySuppressUntil = 0;
        lastMoodEmitRef = null;
    }

    function init() {
        queue = loadQueue();
        readSid();

        safe(wrapSwitchView);
        safe(wrapOpenCourse);
        safe(wrapApplyModule);
        safe(wrapMarkDay);
        safe(hookSettings);
        safe(observeGate);
        safe(observeOnboarding);
        safe(startDiaryLookup);

        document.addEventListener("click", onDocClickCapture, true);
        document.addEventListener("click", onDocClickBubble, false);
        document.addEventListener("visibilitychange", onVisibility);
        window.addEventListener("pagehide", function () {
            doFlush({ keepalive: true, force: true });
        });
        window.addEventListener("online", function () {
            nextAllowedAt = 0;
            failCount = 0;
            scheduleFlush();
        });

        if (!appOpened) {
            appOpened = true;
            track("app_open", { native: isNative() });
        }

        scheduleFlush();

        window.__MODULES = window.__MODULES || {};
        window.__MODULES["features/analytics/analytics"] = true;
        window.__MODULES["analytics"] = true;
    }

    /* --------------------------------- API ---------------------------------- */

    window.SynapseAnalytics = {
        __installed: true,
        version: "1.0.0",
        track: track,
        flush: function () { return doFlush({ force: true }); },
        summary: summary,
        __reset: resetAll,
        __queueSize: function () { return queue.length; },
        __diagnostics: function () {
            return {
                queue: queue.length,
                sending: sending,
                disabled: disabled,
                nextAllowedAt: nextAllowedAt,
                lastSendAt: lastSendAt,
                consent: hasConsent(),
                auth: hasAuth(),
                platform: platformName(),
                version: appVersion(),
                sessionId: readSid(),
                appOpened: appOpened
            };
        }
    };

    try {
        init();
    } catch (e) {
        /* аналитика не должна ломать приложение */
    }
})();
