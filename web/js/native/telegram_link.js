/**
 * TelegramLink — привязка аккаунта Telegram из APK (Capacitor) без Mini App.
 *
 * Зачем: в APK нет window.Telegram.WebApp, поэтому подписанного initData нет.
 * Схема device-auth (life-os-backend/main.py, device_auth.py):
 *   1) POST /auth/device/start  -> {code, deep_link, expires_in}
 *   2) открыть tg://resolve?domain=<bot>&start=app_<code>
 *      (фолбэк https://t.me/<bot>?start=app_<code>)
 *   3) GET /auth/device/poll?code=<code> каждые 2000 мс:
 *      {status:"pending"} | {status:"ok", token} | {status:"expired"} | {status:"unknown"}
 *
 * Модуль намеренно не трогает DOM и не показывает UI: экран входа рисует
 * вызывающая сторона. На успехе токен пишется в то же хранилище, что и у
 * основного входа (localStorage["synapse_app_token_v1"]), и бросается
 * событие "synapse:telegram-linked" — дальше приложение подхватывает токен
 * обычным путём (apiFetch -> X-App-Token).
 *
 * Почему здесь raw fetch, а не window.apiFetch: apiFetch в APK до привязки
 * всегда возвращает 401/no_app_token (он требует токен), а /auth/device/*
 * — единственные эндпоинты, доступные без него. Ровно так же поступает
 * appDeviceStart() в index.html.
 *
 * ES5-стиль: как остальной js/*.js проекта, без import/export.
 */
(function (window, document) {
    "use strict";

    var POLL_MS = 2000;
    var TIMEOUT_MS = 90000;          /* 90 с на всё подтверждение */
    var REQUEST_TIMEOUT_MS = 12000;  /* один HTTP-запрос */
    var MAX_NETWORK_ERRORS = 5;
    var APP_TOKEN_KEY = "synapse_app_token_v1";
    var DEFAULT_BOT = "Obsession_Learn_Bot";

    var state = {
        running: false,
        code: "",
        deepLink: "",
        startedAt: 0,
        activeMs: 0,       /* сколько реально (не hidden) прошло */
        lastTickAt: 0,
        errors: 0,
        timer: null,
        visBound: false,
        resolve: null
    };

    function now() {
        return (typeof Date !== "undefined" && Date.now) ? Date.now() : +new Date();
    }

    function apiBase() {
        var base = "";
        try {
            base = window.SYNAPSE_API_BASE || window.API_BASE_URL || "";
        } catch (e) { base = ""; }
        return String(base || "").replace(/\/+$/, "");
    }

    function botUsername(deepLink) {
        var fromWindow = "";
        try { fromWindow = String(window.SYNAPSE_BOT_USERNAME || "").trim(); } catch (e) { fromWindow = ""; }
        fromWindow = fromWindow.replace(/^@/, "");
        if (fromWindow) return fromWindow;
        var m = /^https?:\/\/t\.me\/([A-Za-z0-9_]{4,64})/i.exec(String(deepLink || ""));
        if (m && m[1]) return m[1];
        return DEFAULT_BOT;
    }

    function buildTgLink(deepLink, code) {
        var bot = botUsername(deepLink);
        var payload = code ? ("app_" + code) : "app";
        return "tg://resolve?domain=" + encodeURIComponent(bot) + "&start=" + encodeURIComponent(payload);
    }

    /* fetch + JSON + таймаут; никогда не бросает. */
    function requestJson(path, options) {
        var base = apiBase();
        if (!base) {
            return Promise.resolve({ ok: false, status: 0, data: null, reason: "api_base_missing" });
        }
        var controller = (typeof AbortController === "function") ? new AbortController() : null;
        var timer = controller ? setTimeout(function () { try { controller.abort(); } catch (e) {} }, REQUEST_TIMEOUT_MS) : null;
        var opts = options || {};
        return fetch(base + path, {
            method: opts.method || "GET",
            headers: opts.headers || { "Accept": "application/json" },
            body: opts.body,
            signal: controller ? controller.signal : undefined,
            credentials: "omit",
            mode: "cors",
            cache: "no-store",
            referrerPolicy: "no-referrer"
        }).then(function (resp) {
            return resp.json().catch(function () { return null; }).then(function (data) {
                return { ok: resp.ok, status: resp.status, data: data, reason: null };
            });
        }).catch(function () {
            return { ok: false, status: 0, data: null, reason: "network" };
        }).then(function (result) {
            if (timer) clearTimeout(timer);
            return result;
        });
    }

    function readAppToken() {
        try { return localStorage.getItem(APP_TOKEN_KEY) || ""; } catch (e) { return ""; }
    }

    function storeAppToken(token) {
        try { localStorage.setItem(APP_TOKEN_KEY, token); } catch (e) { /* приватный режим */ }
    }

    function emit(name, detail) {
        try {
            var evt;
            if (typeof window.CustomEvent === "function") {
                evt = new CustomEvent(name, { detail: detail || null });
            } else {
                evt = document.createEvent("CustomEvent");
                evt.initCustomEvent(name, false, false, detail || null);
            }
            window.dispatchEvent(evt);
        } catch (e) { /* события — не критично */ }
    }

    function isNative() {
        try {
            return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
        } catch (e) { return false; }
    }

    function openTelegram(tgLink, webLink) {
        var opened = false;
        try {
            /* В WebView window.open для tg:// часто блокируется — тогда
               переходим тем же окном. */
            opened = !!window.open(tgLink, "_blank");
        } catch (e) { opened = false; }
        if (!opened) {
            try {
                if (window.location && typeof window.location.assign === "function") {
                    window.location.assign(tgLink);
                } else {
                    window.location.href = tgLink;
                }
                return tgLink;
            } catch (e) { /* падаем в https-фолбэк */ }
        }
        if (!opened) {
            try { window.open(webLink, "_blank"); } catch (e) { /* ничего */ }
            return webLink;
        }
        return tgLink;
    }

    function cleanup() {
        if (state.timer) {
            clearTimeout(state.timer);
            state.timer = null;
        }
        if (state.visBound && document && document.removeEventListener) {
            try { document.removeEventListener("visibilitychange", onVisibility); } catch (e) {}
        }
        state.visBound = false;
        state.running = false;
    }

    function finish(result) {
        var resolve = state.resolve;
        var code = state.code;
        cleanup();
        state.code = "";
        state.deepLink = "";
        state.tgLink = "";
        state.activeMs = 0;
        state.errors = 0;
        state.resolve = null;
        if (resolve) resolve(Object.assign({ code: code }, result));
    }

    function onVisibility() {
        if (!state.running) return;
        if (document.hidden) {
            /* Пауза: не опрашиваем и не считаем время в таймаут. */
            state.lastTickAt = 0;
            if (state.timer) {
                clearTimeout(state.timer);
                state.timer = null;
            }
        } else {
            /* Вернулись — продолжаем с того места, где остановились. */
            tick();
        }
    }

    function schedule(delay) {
        if (!state.running) return;
        state.timer = setTimeout(tick, delay);
    }

    function tick() {
        if (!state.running) return;
        var t = now();

        if (document.hidden) {           /* вкладка/приложение в фоне — ждём */
            state.lastTickAt = 0;
            return;
        }

        if (state.lastTickAt) {
            state.activeMs += Math.max(0, t - state.lastTickAt);
        }
        state.lastTickAt = t;

        if (state.activeMs >= TIMEOUT_MS) {
            emit("synapse:telegram-link-timeout", { code: state.code });
            finish({ ok: false, reason: "timeout" });
            return;
        }

        requestJson("/auth/device/poll?code=" + encodeURIComponent(state.code), {
            method: "GET",
            headers: { "Accept": "application/json" }
        }).then(function (res) {
            if (!state.running) return;

            if (!res.ok) {
                if (res.reason === "network" || res.status === 0) {
                    state.errors += 1;
                    if (state.errors >= MAX_NETWORK_ERRORS) {
                        emit("synapse:telegram-link-failed", { reason: "network" });
                        finish({ ok: false, reason: "network" });
                        return;
                    }
                    schedule(POLL_MS);
                    return;
                }
                if (res.status === 404 || res.status === 410) {
                    emit("synapse:telegram-link-failed", { reason: "expired" });
                    finish({ ok: false, reason: "expired" });
                    return;
                }
                /* 429/5xx — сервер просит подождать: продолжаем опрос. */
                schedule(POLL_MS);
                return;
            }

            state.errors = 0;
            var data = res.data || {};
            var status = String(data.status || "");

            if (status === "ok" && data.token) {
                var token = String(data.token);
                storeAppToken(token);
                /* Имя из бота: в APK нет initData, и без него профиль остаётся
                   с заглушкой «АЛЕКСАНДР». Сервер кладёт first_name в ответ. */
                var linkedName = String(data.name || "").trim();
                if (linkedName) {
                    try { localStorage.setItem("synapse_user_name_v1", linkedName); } catch (e) {}
                }
                emit("synapse:telegram-linked", { token: token, code: state.code, name: linkedName });
                finish({ ok: true, token: token });
                return;
            }
            if (status === "expired" || status === "unknown") {
                emit("synapse:telegram-link-failed", { reason: status });
                finish({ ok: false, reason: status });
                return;
            }
            /* pending или пустой ответ — ждём дальше. */
            schedule(POLL_MS);
        });
    }

    var TelegramLink = {
        /**
         * Начинает привязку. Возвращает промис, который резолвится объектом
         * {ok, code, token?, reason?} и НИКОГДА не реджектится.
         *
         * options: { onCode(code, deepLink), autoOpen: true, botUsername }
         */
        start: function (options) {
            var opts = options || {};
            if (state.running) {
                return Promise.resolve({ ok: false, reason: "already_running", code: state.code });
            }
            if (opts.botUsername) {
                try { window.SYNAPSE_BOT_USERNAME = String(opts.botUsername); } catch (e) {}
            }
            if (!apiBase()) {
                return Promise.resolve({ ok: false, reason: "api_base_missing" });
            }

            state.running = true;
            state.code = "";
            state.deepLink = "";
            state.activeMs = 0;
            state.lastTickAt = 0;
            state.errors = 0;

            return new Promise(function (resolve) {
                state.resolve = function (res) {
                    try {
                        if (opts.onLinked && res && res.ok) opts.onLinked(res);
                        if (opts.onTimeout && res && res.reason === "timeout") opts.onTimeout(res);
                    } catch (e) { /* колбэки — не критично */ }
                    resolve(res);
                };

                if (!state.visBound && document && document.addEventListener) {
                    try { document.addEventListener("visibilitychange", onVisibility); } catch (e) {}
                    state.visBound = true;
                }

                requestJson("/auth/device/start", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", "Accept": "application/json" },
                    body: "{}"
                }).then(function (res) {
                    if (!state.running) return;

                    if (!res.ok || !res.data) {
                        var reason = res.reason === "network" || res.status === 0
                            ? "network"
                            : ("http_" + res.status);
                        emit("synapse:telegram-link-failed", { reason: reason });
                        finish({ ok: false, reason: reason });
                        return;
                    }

                    var code = String(res.data.code || "").trim().toUpperCase();
                    if (!/^[A-Z0-9]{4,16}$/.test(code)) {
                        finish({ ok: false, reason: "bad_response" });
                        return;
                    }

                    state.code = code;
                    state.deepLink = String(res.data.deep_link || "");
                    var webLink = "https://t.me/" + encodeURIComponent(botUsername(state.deepLink))
                        + "?start=" + encodeURIComponent("app_" + code);
                    var tgLink = buildTgLink(state.deepLink, code);
                    state.tgLink = tgLink;

                    if (typeof opts.onCode === "function") {
                        try { opts.onCode(code, tgLink); } catch (e) {}
                    }

                    if (opts.autoOpen !== false) {
                        if (isNative()) openTelegram(tgLink, webLink);
                        else {
                            try { window.open(webLink, "_blank"); } catch (e) {}
                        }
                    }

                    state.lastTickAt = now();
                    schedule(POLL_MS);
                });
            });
        },

        /** Останавливает опрос; промис start() резолвится {ok:false, reason:"stopped"}. */
        stop: function () {
            if (!state.running) return false;
            if (state.resolve) {
                var resolve = state.resolve;
                var code = state.code;
                state.resolve = null;
                cleanup();
                state.code = "";
                state.deepLink = "";
                state.activeMs = 0;
                resolve({ ok: false, reason: "stopped", code: code });
            } else {
                cleanup();
                state.tgLink = "";
            }
            return true;
        },

        /** Привязан ли аккаунт: токен приложения или подписанный initData Mini App. */
        isLinked: function () {
            if (readAppToken()) return true;
            try {
                return !!(window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData);
            } catch (e) { return false; }
        },

        /** Диагностика для UI: код, ссылка, сколько активных мс прошло. */
        getState: function () {
            var active = state.activeMs;
            if (state.running && state.lastTickAt && !document.hidden) {
                active += Math.max(0, now() - state.lastTickAt);
            }
            return {
                running: state.running,
                code: state.code,
                deepLink: state.deepLink,
                tgLink: state.tgLink || "",
                botUsername: botUsername(state.deepLink),
                elapsedMs: active,
                timeoutMs: TIMEOUT_MS,
                pollMs: POLL_MS,
                native: isNative(),
                hasAppToken: !!readAppToken()
            };
        },

        /** Версия модуля — по ней видно, что на устройстве свежий bundle. */
        version: "1.0.0"
    };

    window.TelegramLink = TelegramLink;
})(window, document);
