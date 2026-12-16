/* widget_sync.js — мост от веб-части Synapse к нативным Android-виджетам.
 *
 * Работает и в браузере: если Capacitor/плагина нет, все функции просто
 * возвращают Promise.resolve(false) и ничего не ломают.
 *
 * Публичный API (см. contracts/widgets):
 *   window.WidgetSync.push(data)        -> Promise<boolean>
 *   window.WidgetSync.pushFromState(s)  -> Promise<boolean>  // без s берёт window.state
 *   window.SynapseWidgets — алиас (его зовёт index.html)
 *
 * Важно: в Preferences плагина уходят только плоские примитивы
 * (числа / строки / bool), иначе нативная сторона не сможет их прочитать.
 */
(function () {
    "use strict";

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["widgets"] = "widget_sync.js";

    var PLUGIN_NAME = "WidgetBridge";
    var TOKEN_KEY = "synapse_app_token_v1";
    var XP_PER_LEVEL = 250;
    var MAX_TEXT = 90;
    var PILLARS = ["mind", "body", "inner_state", "career", "connections"];
    var pendingTabCache = null;
    var pendingTabInFlight = null;

    /* ------------------------------------------------------------------ */
    /* Утилиты: любые значения -> безопасные примитивы                     */
    /* ------------------------------------------------------------------ */

    function toNumber(value, fallback) {
        var n;
        if (value === null || value === undefined || value === "" || value === false) {
            return fallback;
        }
        n = Number(value);
        if (!isFinite(n)) {
            return fallback;
        }
        return Math.round(n);
    }

    function toText(value, fallback) {
        var text;
        if (value === null || value === undefined) {
            return fallback;
        }
        text = String(value).replace(/\s+/g, " ").trim();
        if (!text) {
            return fallback;
        }
        if (text.length > MAX_TEXT) {
            text = text.slice(0, MAX_TEXT - 1).trim() + "…";
        }
        return text;
    }

    function toBool(value) {
        var s;
        if (value === true || value === 1) {
            return true;
        }
        if (value === false || value === 0 || value === null || value === undefined) {
            return false;
        }
        s = String(value).toLowerCase();
        return s === "1" || s === "true" || s === "yes" || s === "on";
    }

    function readToken() {
        try {
            return toText(window.localStorage.getItem(TOKEN_KEY), "");
        } catch (err) {
            return "";
        }
    }

    function readApiBase() {
        try {
            return toText(window.API_BASE_URL, "");
        } catch (err) {
            return "";
        }
    }

    function getBridge() {
        try {
            var capacitor = window.Capacitor;
            if (!capacitor || typeof capacitor.isNativePlatform !== "function") {
                return null;
            }
            if (!capacitor.isNativePlatform()) {
                return null;
            }
            var plugins = capacitor.Plugins || {};
            return plugins[PLUGIN_NAME] || null;
        } catch (err) {
            return null;
        }
    }

    /* ------------------------------------------------------------------ */
    /* Сборка payload из состояния приложения                              */
    /* ------------------------------------------------------------------ */

    function pickArray(source, keys) {
        var i, key, value;
        for (i = 0; i < keys.length; i += 1) {
            key = keys[i];
            value = source ? source[key] : null;
            if (Object.prototype.toString.call(value) === "[object Array]") {
                return value;
            }
        }
        return [];
    }

    function isTaskDone(task) {
        return !!(task && (task.done === true || task.completed === true || task.is_done === true));
    }

    function taskTitle(task) {
        if (!task) {
            return "";
        }
        return toText(task.title || task.text || task.name || task.label, "");
    }

    function isPairTask(task) {
        if (!task) {
            return false;
        }
        return toBool(task.is_pair || task.isPair || task.paired) ||
            !!task.partner_id || !!task.with_partner || !!task.partner;
    }

    /** Достаёт блок пары из стейта, если модуль отношений уже его положил. */
    function relationshipOf(source) {
        var candidates = ["relationship", "pair", "relationshipState", "couple"];
        var i, value;
        for (i = 0; i < candidates.length; i += 1) {
            value = source ? source[candidates[i]] : null;
            if (value && typeof value === "object") {
                return value;
            }
        }
        return null;
    }

    function buildPayload(state) {
        var source = state && typeof state === "object" ? state : (window.state || {});
        var stats = source.stats && typeof source.stats === "object" ? source.stats : {};
        var tasks = pickArray(source, ["tasks", "dailyTasks", "todayTasks", "tasksToday"]);
        var relationship = relationshipOf(source);
        var pair = relationship && relationship.pair ? relationship.pair : null;
        var partner = (relationship && relationship.partner) || (pair && pair.partner) || null;
        var moods = (relationship && relationship.moods) || (pair && pair.moods) || {};
        var notes = (relationship && relationship.notes) || source.notes || null;

        var i, pillar, sumXp = 0;
        for (i = 0; i < PILLARS.length; i += 1) {
            pillar = stats[PILLARS[i]];
            if (pillar && typeof pillar === "object") {
                sumXp += toNumber(pillar.xp, 0);
            }
        }

        var xp = toNumber(source.xp, sumXp);
        var level = toNumber(source.level, Math.floor(xp / XP_PER_LEVEL) + 1);
        if (level < 1) {
            level = 1;
        }

        var total = toNumber(source.total_count, tasks.length);
        var completed = source.completed_count === undefined
            ? 0
            : toNumber(source.completed_count, 0);
        if (source.completed_count === undefined) {
            for (i = 0; i < tasks.length; i += 1) {
                if (isTaskDone(tasks[i])) {
                    completed += 1;
                }
            }
        }

        var topTask = null;
        var topTaskTitle = toText(source.top_task_title, "");
        if (!topTaskTitle) {
            for (i = 0; i < tasks.length; i += 1) {
                if (!isTaskDone(tasks[i]) && taskTitle(tasks[i])) {
                    topTask = tasks[i];
                    topTaskTitle = taskTitle(topTask);
                    break;
                }
            }
            if (!topTaskTitle && tasks.length) {
                topTask = tasks[0];
                topTaskTitle = taskTitle(topTask);
            }
        }

        var topTaskIsPair = source.top_task_is_pair === undefined
            ? isPairTask(topTask)
            : toBool(source.top_task_is_pair);

        var isPaired = source.is_paired === undefined
            ? !!(relationship && (pair || partner))
            : toBool(source.is_paired);
        if (!isPaired && pair) {
            isPaired = true;
        }

        var daysTogether = source.days_together === undefined
            ? toNumber(pair && pair.together_days, toNumber(relationship && relationship.together_days, 0))
            : toNumber(source.days_together, 0);

        var partnerName = toText(source.partner_name,
            toText(partner && (partner.name || partner.username), ""));

        var partnerMood = toText(source.partner_mood, toText(moods && moods.partner, ""));

        var hasUnreadWarmNote = source.has_unread_warm_note === undefined
            ? toBool(notes && notes.available > 0)
            : toBool(source.has_unread_warm_note);

        // Имя пользователя — для инициалов в парном виджете. Источники по
        // убыванию надёжности: явное поле, self из стейта отношений, профиль.
        var relSelf = relationship && relationship.self ? relationship.self : null;
        var profile = source.profile && typeof source.profile === "object" ? source.profile : null;
        var selfName = toText(source.self_name,
            toText(relSelf && (relSelf.name || relSelf.username),
                toText(source.self && (source.self.name || source.self.username),
                    toText(profile && (profile.name || profile.username), ""))));

        return {
            streak: toNumber(source.streak, toNumber(source.streak_count, 0)),
            xp: xp,
            level: level,
            completed_count: completed,
            total_count: total,
            top_task_title: topTaskTitle,
            top_task_is_pair: topTaskIsPair,
            api_base_url: readApiBase(),
            auth_token: readToken(),
            self_name: selfName,
            is_paired: isPaired,
            partner_name: partnerName,
            days_together: daysTogether,
            partner_mood: partnerMood,
            has_unread_warm_note: hasUnreadWarmNote
        };
    }

    /**
     * Приводит произвольный объект к плоским примитивам.
     * Ровно те ключи, которые ждёт WidgetStore.java.
     */
    function flatten(data) {
        var payload = buildPayload(data && typeof data === "object" ? data : null);
        if (data && typeof data === "object") {
            // Явно переданные значения важнее вычисленных: 1:1 перекладываем.
            if (data.streak !== undefined) { payload.streak = toNumber(data.streak, 0); }
            if (data.xp !== undefined) { payload.xp = toNumber(data.xp, 0); }
            if (data.level !== undefined) { payload.level = toNumber(data.level, 1); }
            if (data.completed_count !== undefined) { payload.completed_count = toNumber(data.completed_count, 0); }
            if (data.total_count !== undefined) { payload.total_count = toNumber(data.total_count, 0); }
            if (data.top_task_title !== undefined) { payload.top_task_title = toText(data.top_task_title, ""); }
            if (data.top_task_is_pair !== undefined) { payload.top_task_is_pair = toBool(data.top_task_is_pair); }
            if (data.self_name !== undefined) { payload.self_name = toText(data.self_name, ""); }
            if (data.is_paired !== undefined) { payload.is_paired = toBool(data.is_paired); }
            if (data.partner_name !== undefined) { payload.partner_name = toText(data.partner_name, ""); }
            if (data.days_together !== undefined) { payload.days_together = toNumber(data.days_together, 0); }
            if (data.partner_mood !== undefined) { payload.partner_mood = toText(data.partner_mood, ""); }
            if (data.has_unread_warm_note !== undefined) { payload.has_unread_warm_note = toBool(data.has_unread_warm_note); }
            if (data.api_base_url !== undefined) { payload.api_base_url = toText(data.api_base_url, readApiBase()); }
            if (data.auth_token !== undefined) { payload.auth_token = toText(data.auth_token, readToken()); }
        }
        if (!payload.api_base_url) { payload.api_base_url = readApiBase(); }
        if (!payload.auth_token) { payload.auth_token = readToken(); }
        return payload;
    }

    /* ------------------------------------------------------------------ */
    /* Публичный API                                                       */
    /* ------------------------------------------------------------------ */

    /**
     * Отправить данные в нативный виджет.
     * Никогда не бросает: в браузере/при ошибке резолвится false.
     */
    function push(data) {
        var bridge = getBridge();
        var payload;
        if (!bridge || typeof bridge.syncData !== "function") {
            return Promise.resolve(false);
        }
        try {
            payload = flatten(data);
            return Promise.resolve(bridge.syncData({ data: payload })).then(
                function () {
                    return true;
                },
                function (err) {
                    console.debug("[widgets] syncData rejected", err);
                    return false;
                }
            );
        } catch (err) {
            console.debug("[widgets] syncData failed", err);
            return Promise.resolve(false);
        }
    }

    /**
     * Собрать payload из состояния приложения и отправить.
     * Чужие модули не импортируем — только читаем поля объекта (или window.state).
     */
    function pushFromState(state) {
        try {
            return push(buildPayload(state));
        } catch (err) {
            console.debug("[widgets] pushFromState failed", err);
            return Promise.resolve(false);
        }
    }

    /**
     * Одноразовая вкладка, которую просил открыть тап по виджету:
     * "home", "relationships" или "" (тапа не было). В браузере — "".
     */
    function consumeOpenTab(expectedTab) {
        if (pendingTabCache !== null) {
            if (expectedTab && pendingTabCache !== expectedTab) return Promise.resolve("");
            var cached = pendingTabCache;
            pendingTabCache = null;
            return Promise.resolve(cached);
        }
        var bridge = getBridge();
        if (!bridge || typeof bridge.getPendingTab !== "function") {
            return Promise.resolve("");
        }
        if (pendingTabInFlight) {
            return pendingTabInFlight.then(function (tab) {
                if (expectedTab && tab !== expectedTab) return "";
                pendingTabCache = null;
                return tab;
            });
        }
        try {
            pendingTabInFlight = Promise.resolve(bridge.getPendingTab()).then(
                function (result) {
                    var tab = result && result.tab ? String(result.tab) : "";
                    pendingTabCache = tab || null;
                    return tab;
                },
                function (err) {
                    console.debug("[widgets] getPendingTab rejected", err);
                    return "";
                }
            ).then(function (tab) {
                pendingTabInFlight = null;
                if (expectedTab && tab !== expectedTab) return "";
                pendingTabCache = null;
                return tab;
            });
            return pendingTabInFlight;
        } catch (err) {
            console.debug("[widgets] getPendingTab failed", err);
            return Promise.resolve("");
        }
    }

    var api = {
        push: push,
        pushFromState: pushFromState,
        consumeOpenTab: consumeOpenTab,
        flatten: flatten
    };

    window.WidgetSync = api;
    /* index.html зовёт именно window.SynapseWidgets.pushFromState(). */
    window.SynapseWidgets = api;

    /* Тихая синхронизация на старте и при уходе в фон: данные виджета
       не должны отставать на сутки, даже если XP сегодня не начислялся. */
    function syncQuietly() {
        try {
            if (getBridge()) {
                pushFromState(window.state);
            }
        } catch (err) {
            console.debug("[widgets] quiet sync failed", err);
        }
    }

    try {
        setTimeout(syncQuietly, 2500);
        document.addEventListener("visibilitychange", function () {
            if (document.visibilityState === "hidden") {
                syncQuietly();
            }
        });
    } catch (err) {
        /* не критично: ручной push всегда доступен */
    }
})();
