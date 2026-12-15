/**
 * SynapseBackground — JS-мост к нативному Android-плагину BackgroundAudio
 * (android/app/src/main/java/ru/synapse/app/BackgroundAudioPlugin.java).
 *
 * Что умеет:
 *   - фоновая запись сна: foreground-сервис типа microphone + PARTIAL_WAKE_LOCK
 *     (сам микрофон пишет WebView через getUserMedia/MediaRecorder);
 *   - системный будильник: AlarmManager.setExactAndAllowWhileIdle (или
 *     setAndAllowWhileIdle, если точные будильники запрещены), полноэкранное
 *     уведомление + нативный экран AlarmActivity со звуком/вибрацией и
 *     кнопками «Я встал» / «Отложить на 5 мин» — работает, даже когда
 *     WebView спит или процесс приложения свёрнут;
 *   - восстановление будильника после перезагрузки (BootReceiver);
 *   - события в JS: window "synapse:alarm-fired" / "synapse:alarm-stopped" /
 *     "synapse:alarm-cancelled" и подписка addAlarmListener(cb).
 *
 * В браузере (не APK) модуль безопасен: isSupported() → false, методы
 * возвращают Promise с false / пустым состоянием, без исключений.
 *
 * ES5-стиль: как остальной js/*.js проекта, без import/export.
 */
(function (window, document) {
    "use strict";

    var PLUGIN_NAME = "BackgroundAudio";
    var VERSION = "1.0.0";

    var state = {
        lastError: "",
        lastPermissions: null,
        lastSchedule: null,
        nativeBound: false
    };

    var alarmListeners = [];

    /* =====================================================================
       Утилиты
       ===================================================================== */

    function getCapacitor() {
        return (typeof window !== "undefined" && window.Capacitor) || null;
    }

    function isNativeAndroid() {
        var cap = getCapacitor();
        if (!cap) return false;
        if (typeof cap.isNativePlatform !== "function") return false;
        try {
            if (!cap.isNativePlatform()) return false;
            if (typeof cap.getPlatform === "function") {
                var p = String(cap.getPlatform() || "").toLowerCase();
                if (p && p !== "android") return false;
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    function getPlugin() {
        var cap = getCapacitor();
        if (!cap) return null;
        var plugin = null;
        try {
            if (cap.Plugins && cap.Plugins[PLUGIN_NAME]) {
                plugin = cap.Plugins[PLUGIN_NAME];
            }
            if (!plugin && typeof cap.registerPlugin === "function") {
                plugin = cap.registerPlugin(PLUGIN_NAME);
            }
        } catch (e) {
            plugin = null;
        }
        return plugin || null;
    }

    function makeError(code, message) {
        var err = new Error(message || "Synapse Background: ошибка");
        err.code = code || "E_BACKGROUND";
        return err;
    }

    function normalizeError(err, fallbackCode) {
        if (err && typeof err === "object" && err.code) {
            if (!err.message) err.message = "Synapse Background: ошибка";
            return err;
        }
        var msg = "";
        if (err && typeof err === "object" && err.message) msg = String(err.message);
        else if (err != null) msg = String(err);
        return makeError(fallbackCode || "E_BACKGROUND", msg || "Synapse Background: ошибка");
    }

    /* Вызов метода плагина: всегда Promise; на вебе/без плагина — reject с
       E_UNAVAILABLE (публичные методы сами превращают это в false/дефолт). */
    function callPlugin(method, arg) {
        return new Promise(function (resolve, reject) {
            var plugin = getPlugin();
            if (!plugin || typeof plugin[method] !== "function") {
                reject(makeError("E_UNAVAILABLE", "Нативный плагин BackgroundAudio недоступен"));
                return;
            }
            var ret;
            try {
                ret = (arg === undefined) ? plugin[method]() : plugin[method](arg);
            } catch (e) {
                reject(normalizeError(e));
                return;
            }
            if (ret && typeof ret.then === "function") {
                ret.then(resolve, function (e) { reject(normalizeError(e)); });
            } else {
                resolve(ret);
            }
        });
    }

    function emitWindow(name, detail) {
        try {
            var ev;
            if (typeof window.CustomEvent === "function") {
                ev = new window.CustomEvent(name, { detail: detail || {} });
            } else {
                ev = document.createEvent("CustomEvent");
                ev.initCustomEvent(name, false, false, detail || {});
            }
            window.dispatchEvent(ev);
        } catch (e) { /* события не должны ломать сценарий */ }
    }

    function dispatchAlarmEvent(type, data) {
        var detail = { type: type };
        if (data) {
            if (data.ts != null) detail.ts = Number(data.ts) || 0;
            if (data.label != null) detail.label = String(data.label);
        }
        var list = alarmListeners.slice();
        for (var i = 0; i < list.length; i++) {
            try { list[i](detail); } catch (e) { /* ошибка слушателя игнорируется */ }
        }
        if (type === "fired") {
            emitWindow("synapse:alarm-fired", { ts: detail.ts || 0, label: detail.label || "" });
        } else if (type === "stopped") {
            emitWindow("synapse:alarm-stopped", { ts: detail.ts || 0 });
        } else if (type === "cancelled") {
            emitWindow("synapse:alarm-cancelled", { ts: 0 });
        }
    }

    /* Одноразовая подписка на нативные события плагина (alarmFired /
       alarmStopped). Capacitor legacy-прокси даёт addListener(event, cb);
       возвращает Promise<PluginListenerHandle> с .remove(). */
    function ensureNativeListeners() {
        if (state.nativeBound) return;
        if (!isNativeAndroid()) return;
        var plugin = getPlugin();
        if (!plugin || typeof plugin.addListener !== "function") return;
        state.nativeBound = true;
        try {
            var p1 = plugin.addListener("alarmFired", function (data) {
                dispatchAlarmEvent("fired", data || {});
            });
            var p2 = plugin.addListener("alarmStopped", function (data) {
                dispatchAlarmEvent("stopped", data || {});
            });
            if (p1 && typeof p1.then === "function") p1.then(null, function () {});
            if (p2 && typeof p2.then === "function") p2.then(null, function () {});
        } catch (e) {
            state.nativeBound = false;
        }
    }

    function toBool(v) {
        return !!v;
    }

    /* =====================================================================
       Публичный API
       ===================================================================== */

    var SynapseBackground = {

        /** Доступна ли фоновая нативная часть (Android APK с плагином). */
        isSupported: function () {
            if (!isNativeAndroid()) return Promise.resolve(false);
            ensureNativeListeners();
            return callPlugin("isSupported").then(function (res) {
                return !!(res && res.supported !== false);
            }, function () {
                return false;
            });
        },

        /** Платформа: "android" | "web" | "other" (для диагностики/UI). */
        getPlatform: function () {
            if (isNativeAndroid()) return "android";
            var cap = getCapacitor();
            try {
                if (cap && typeof cap.getPlatform === "function") {
                    var p = String(cap.getPlatform() || "").toLowerCase();
                    if (p) return p;
                }
            } catch (e) { /* ignore */ }
            return "web";
        },

        /**
         * Запрашивает POST_NOTIFICATIONS (Android 13+) и RECORD_AUDIO, если их
         * ещё нет. Возвращает фактическое состояние:
         * Promise<{ notifications: boolean, microphone: boolean }>.
         * На вебе — { notifications: false, microphone: false }.
         */
        requestBackgroundPermissions: function () {
            if (!isNativeAndroid()) {
                return Promise.resolve({ notifications: false, microphone: false });
            }
            ensureNativeListeners();
            return callPlugin("requestBackgroundPermissions").then(function (res) {
                var out = {
                    notifications: !!(res && res.notifications),
                    microphone: !!(res && res.microphone)
                };
                state.lastPermissions = out;
                return out;
            }, function (e) {
                state.lastError = normalizeError(e).message;
                return { notifications: false, microphone: false };
            });
        },

        /**
         * Запускает foreground-сервис записи сна (тип microphone + WakeLock).
         * Требует RECORD_AUDIO: без разрешения возвращает false (и пишет
         * причину в getState().lastError), без краша.
         */
        startSleepForeground: function () {
            if (!isNativeAndroid()) return Promise.resolve(false);
            ensureNativeListeners();
            return callPlugin("startSleepForeground").then(function (res) {
                state.lastError = "";
                return !!(res && res.ok !== false);
            }, function (e) {
                state.lastError = normalizeError(e).message;
                return false;
            });
        },

        /** Останавливает foreground-сервис записи сна. */
        stopSleepForeground: function () {
            if (!isNativeAndroid()) return Promise.resolve(false);
            return callPlugin("stopSleepForeground").then(function (res) {
                return !!(res && res.ok !== false);
            }, function (e) {
                state.lastError = normalizeError(e).message;
                return false;
            });
        },

        /** Запущен ли сейчас foreground-сервис записи сна (в этом процессе). */
        isSleepForegroundRunning: function () {
            if (!isNativeAndroid()) return Promise.resolve(false);
            return callPlugin("isSleepForegroundRunning").then(function (res) {
                return !!(res && res.running);
            }, function () {
                return false;
            });
        },

        /**
         * Ставит системный будильник.
         * @param {number} tsMs — момент срабатывания, мс epoch.
         * @param {{label?: string, windowMin?: number, melody?: string}} [opts]
         * @returns {Promise<boolean>} true — будильник поставлен (точность
         *   смотри в getAlarm().exact / getState().lastSchedule.exact).
         *   false — прошедшее время, нет разрешения/ошибка.
         */
        scheduleAlarm: function (tsMs, opts) {
            if (!isNativeAndroid()) return Promise.resolve(false);
            ensureNativeListeners();
            var ts = Number(tsMs);
            if (!isFinite(ts) || ts <= 0) {
                state.lastError = "Некорректное время будильника";
                return Promise.resolve(false);
            }
            opts = opts || {};
            var params = {
                tsMs: Math.round(ts),
                label: (opts.label != null) ? String(opts.label) : "",
                melody: (opts.melody != null) ? String(opts.melody) : ""
            };
            if (opts.windowMin != null) {
                var w = Number(opts.windowMin);
                params.windowMin = isFinite(w) ? Math.max(0, Math.min(120, Math.round(w))) : 0;
            }
            return callPlugin("scheduleAlarm", params).then(function (res) {
                state.lastSchedule = res || null;
                if (res && res.ok) {
                    state.lastError = "";
                    return true;
                }
                state.lastError = (res && res.error === "past")
                    ? "Время будильника уже прошло"
                    : "Не удалось поставить будильник";
                return false;
            }, function (e) {
                state.lastError = normalizeError(e).message;
                return false;
            });
        },

        /** Отменяет будильник, останавливает AlarmActivity/сервис, если активны. */
        cancelAlarm: function () {
            if (!isNativeAndroid()) {
                dispatchAlarmEvent("cancelled", {});
                return Promise.resolve(true);
            }
            return callPlugin("cancelAlarm").then(function (res) {
                var ok = !!(res && res.ok !== false);
                if (ok) dispatchAlarmEvent("cancelled", {});
                return ok;
            }, function (e) {
                state.lastError = normalizeError(e).message;
                return false;
            });
        },

        /**
         * Состояние будильника: Promise<{scheduled:boolean, ts?:number,
         * label?:string, windowMin?:number, melody?:string, exact?:boolean,
         * fired?:boolean, firedTs?:number, firedLabel?:string,
         * canExact?:boolean}>.
         */
        getAlarm: function () {
            if (!isNativeAndroid()) {
                return Promise.resolve({ scheduled: false, fired: false, canExact: false });
            }
            ensureNativeListeners();
            return callPlugin("getAlarm").then(function (res) {
                res = res || {};
                var out = { scheduled: !!res.scheduled, fired: !!res.fired };
                if (out.scheduled) {
                    out.ts = Number(res.ts) || 0;
                    out.label = res.label != null ? String(res.label) : "";
                    out.windowMin = Number(res.windowMin) || 0;
                    out.melody = res.melody != null ? String(res.melody) : "";
                    out.exact = !!res.exact;
                }
                if (out.fired) {
                    out.firedTs = Number(res.firedTs) || 0;
                    out.firedLabel = res.firedLabel != null ? String(res.firedLabel) : "";
                }
                out.canExact = (res.canExact != null) ? !!res.canExact : true;
                return out;
            }, function () {
                return { scheduled: false, fired: false, canExact: false };
            });
        },

        /** Можно ли ставить точные будильники (Android 12+). */
        canScheduleExactAlarms: function () {
            if (!isNativeAndroid()) return Promise.resolve(false);
            return callPlugin("canScheduleExactAlarms").then(function (res) {
                return !!(res && res.exact);
            }, function () {
                return false;
            });
        },

        /** Открыть системный экран «Будильники и напоминания» (Android 12+). */
        openExactAlarmSettings: function () {
            if (!isNativeAndroid()) return Promise.resolve(false);
            return callPlugin("openExactAlarmSettings").then(function (res) {
                return !!(res && res.opened);
            }, function () {
                return false;
            });
        },

        /** Разрешены ли полноэкранные уведомления (Android 14+; иначе true). */
        canUseFullScreenIntent: function () {
            if (!isNativeAndroid()) return Promise.resolve(false);
            return callPlugin("canUseFullScreenIntent").then(function (res) {
                return !!(res && res.allowed);
            }, function () {
                return false;
            });
        },

        /** Открыть системные настройки полноэкранных уведомлений приложения. */
        openFullScreenIntentSettings: function () {
            if (!isNativeAndroid()) return Promise.resolve(false);
            return callPlugin("openFullScreenIntentSettings").then(function (res) {
                return !!(res && res.opened);
            }, function () {
                return false;
            });
        },

        /** Открыть системные настройки уведомлений приложения. */
        openNotificationSettings: function () {
            if (!isNativeAndroid()) return Promise.resolve(false);
            return callPlugin("openNotificationSettings").then(function (res) {
                return !!(res && res.opened);
            }, function () {
                return false;
            });
        },

        /**
         * Подписка на события будильника в JS.
         * callback({ type: "fired"|"stopped"|"cancelled", ts?: number, label?: string })
         * Возвращает функцию отписки. Дополнительно (независимо от подписки)
         * на window шлются CustomEvent'ы "synapse:alarm-fired",
         * "synapse:alarm-stopped", "synapse:alarm-cancelled".
         */
        addAlarmListener: function (callback) {
            if (typeof callback !== "function") {
                return function () {};
            }
            alarmListeners.push(callback);
            ensureNativeListeners();
            return function () {
                var idx = alarmListeners.indexOf(callback);
                if (idx >= 0) alarmListeners.splice(idx, 1);
            };
        },

        /** Диагностика: ошибка, последние разрешения/результат постановки. */
        getState: function () {
            return {
                version: VERSION,
                native: isNativeAndroid(),
                pluginAvailable: !!getPlugin(),
                lastError: state.lastError,
                lastPermissions: state.lastPermissions,
                lastSchedule: state.lastSchedule
            };
        },

        version: VERSION
    };

    window.SynapseBackground = SynapseBackground;

    /* Если скрипт загружен на нативном устройстве — сразу подписываемся на
       события плагина, чтобы window-события работали без addAlarmListener. */
    try { ensureNativeListeners(); } catch (e) { /* ignore */ }

})(window, document);
