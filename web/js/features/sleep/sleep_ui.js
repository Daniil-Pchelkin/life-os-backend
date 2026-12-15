/* ============================================================================
   SLEEP_UI.JS — карточка «СОН // ТРЕКЕР», настройки будильника, ночной режим,
   экран будильника и утренний отчёт.
   ----------------------------------------------------------------------------
   Монтируется в <div id="hardware-health-slot"> (раздел «Здоровье»).
   Своя разметка — внутри <div id="slp-card">; чужой слот не перезаписываем.

   Публичный API: window.SleepTrackerUI
     mount()        — вставить карточку, если слот уже есть
     open()         — открыть ночной режим
     openAlarmSettings() — открыть модалку будильника
     __demo()       — утренний отчёт с синтетической ночью (без микрофона)
     __ringDemo()   — показать экран будильника с демо-данными
     close()        — закрыть все оверлеи

   Ключи localStorage:
     synapse_sleep_alarm_cfg_v1 — {wakeTime:"07:00", smart:true, windowMin:15,
                                   melody:"chime", customName:""}
     synapse_sleep_alarm_on_v1  — совместимость: "1"/"0" (умный будильник)
   IndexedDB (своя мелодия):
     DB synapse_sleep_alarm_v1, store "melodies", запись id="custom"
     {id, name, mime, size, blob, savedAt}

   Демо-режим: ?demo=sleep (или вызов __demo()).
   ============================================================================ */
(function () {
    "use strict";

    var SLOT_ID = "hardware-health-slot";
    var ROOT_ID = "slp-card";
    var NIGHT_ID = "slp-night";
    var REPORT_ID = "slp-report";
    var ALARM_SCREEN_ID = "slp-alarm-screen";
    var ALARM_MODAL_ID = "slp-alarm-modal";
    var XP_LABEL = "СОН";
    var XP_AMOUNT = 30;
    var LS_ALARM_ON = "synapse_sleep_alarm_on_v1";
    var LS_ALARM_CFG = "synapse_sleep_alarm_cfg_v1";
    var CUSTOM_DB = "synapse_sleep_alarm_v1";
    var CUSTOM_STORE = "melodies";
    var CUSTOM_KEY = "custom";
    var CUSTOM_MAX_BYTES = 8 * 1024 * 1024;
    var CUSTOM_EXT_RE = /\.(mp3|ogg|oga|m4a|aac|wav|webm|flac|opus)$/i;
    var PRESET_IDS = ["chime", "dawn", "pulse"];
    var PRESET_NAMES = { chime: "КОЛОКОЛЬЧИК", dawn: "РАССВЕТ", pulse: "ПУЛЬС" };

    var UI = {
        mounted: false,
        running: false,
        engine: null,
        night: null,
        report: null,
        reportData: null,
        tickHandler: null,
        demoTimer: null,
        retryOnMount: null,
        alarmOn: true,
        cfg: null,
        pending: null,
        custom: null,
        customMemoryOnly: false,
        previewKey: "",
        previewTimer: null,
        modal: null,
        ring: null,
        syncTimer: null,
        demoSpeech: null,
        speechCardItems: [],
        reportSpeechItems: [],
        player: null
    };

    var PHASE_LABEL = {
        WAKE: "БОДРСТВОВАНИЕ",
        LIGHT: "ЛЁГКИЙ СОН",
        DEEP: "ГЛУБОКИЙ СОН",
        REM: "REM-ФАЗА"
    };

    var PHASE_COLOR = {
        WAKE: "var(--ash-dark, #3a3630)",
        LIGHT: "var(--amber-dim, #6b5a3a)",
        DEEP: "var(--amber, #E5B454)",
        REM: "var(--sp-pair, #F4A28C)"
    };

    /* ------------------------------------------------------------------ */
    /* Мелкие утилиты                                                      */
    /* ------------------------------------------------------------------ */

    function sb() { return typeof window !== "undefined" ? window : {}; }

    function esc(v) {
        return String(v == null ? "" : v)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function pad2(n) { return (n < 10 ? "0" : "") + n; }

    function hhmm(date) {
        return pad2(date.getHours()) + ":" + pad2(date.getMinutes());
    }

    function haptic(ms) {
        try { if (navigator.vibrate) navigator.vibrate(ms || 12); } catch (e) {}
    }

    function toast(msg) {
        try {
            if (typeof sb().showToast === "function") { sb().showToast(msg); return; }
        } catch (e) {}
        var el = document.createElement("div");
        el.className = "slp-toast";
        el.textContent = msg;
        document.body.appendChild(el);
        setTimeout(function () {
            if (el.parentNode) el.parentNode.removeChild(el);
        }, 2600);
    }

    function engineRef() {
        return sb().SleepTrackerEngine || null;
    }

    function ensureCss() {
        try {
            if (document.querySelector('link[data-sleep-css="1"]')) return;
            if (document.querySelector('link[href*="sleep_tracker.css"]')) return;
            var link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = "css/sleep_tracker.css";
            link.setAttribute("data-sleep-css", "1");
            document.head.appendChild(link);
        } catch (e) {}
    }

    function fmtDuration(min) {
        var m = Math.max(0, Math.round(Number(min) || 0));
        var h = Math.floor(m / 60);
        var r = m % 60;
        return h + " Ч " + pad2(r) + " М";
    }

    function fmtSeconds(ms) {
        var s = Math.max(1, Math.round((Number(ms) || 0) / 1000));
        if (s < 60) return s + " С";
        return Math.floor(s / 60) + ":" + pad2(s % 60);
    }

    function fmtFileSize(bytes) {
        var b = Number(bytes) || 0;
        if (b < 1024) return b + " Б";
        if (b < 1024 * 1024) return Math.round(b / 1024) + " КБ";
        return (Math.round((b / (1024 * 1024)) * 10) / 10) + " МБ";
    }

    function clockText(date) {
        return pad2(date.getHours()) + ":" + pad2(date.getMinutes());
    }

    function pluralSessions(n) {
        var v = Math.abs(Number(n) || 0) % 100;
        var d = v % 10;
        if (v > 10 && v < 20) return "СЕССИЙ";
        if (d === 1) return "СЕССИЯ";
        if (d >= 2 && d <= 4) return "СЕССИИ";
        return "СЕССИЙ";
    }

    function pluralFragments(n) {
        var v = Math.abs(Number(n) || 0) % 100;
        var d = v % 10;
        if (v > 10 && v < 20) return "ФРАГМЕНТОВ";
        if (d === 1) return "ФРАГМЕНТ";
        if (d >= 2 && d <= 4) return "ФРАГМЕНТА";
        return "ФРАГМЕНТОВ";
    }

    /* ------------------------------------------------------------------ */
    /* Настройки будильника (localStorage)                                 */
    /* ------------------------------------------------------------------ */

    function readAlarmOn() {
        try {
            var raw = localStorage.getItem(LS_ALARM_ON);
            if (raw === "0" || raw === "false") return false;
            if (raw === "1" || raw === "true") return true;
        } catch (e) {}
        return true;
    }

    function writeAlarmOn(on) {
        try { localStorage.setItem(LS_ALARM_ON, on ? "1" : "0"); } catch (e) {}
    }

    function defaultCfg() {
        return { wakeTime: "07:00", smart: readAlarmOn(), windowMin: 15, melody: "chime", customName: "" };
    }

    function normalizeCfg(raw, base) {
        var cfg = base || defaultCfg();
        if (!raw || typeof raw !== "object") return cfg;
        var wake = String(raw.wakeTime || raw.wake_time || "");
        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(wake)) cfg.wakeTime = wake;
        if (typeof raw.smart === "boolean") cfg.smart = raw.smart;
        else if (raw.smart === 0 || raw.smart === 1) cfg.smart = !!raw.smart;
        var wm = Number(raw.windowMin != null ? raw.windowMin : raw.window_min);
        if (isFinite(wm) && wm > 0) cfg.windowMin = Math.max(10, Math.min(20, Math.round(wm)));
        var mel = String(raw.melody || "").toLowerCase();
        if (PRESET_IDS.indexOf(mel) >= 0 || mel === "custom") cfg.melody = mel;
        if (raw.customName) cfg.customName = String(raw.customName).slice(0, 120);
        return cfg;
    }

    function readCfg() {
        var raw = null;
        try { raw = localStorage.getItem(LS_ALARM_CFG); } catch (e) {}
        if (!raw) {
            UI.cfg = defaultCfg();
            return UI.cfg;
        }
        try {
            var parsed = JSON.parse(raw);
            UI.cfg = normalizeCfg(parsed);
        } catch (e) {
            UI.cfg = defaultCfg();
        }
        return UI.cfg;
    }

    function cfgSnapshot() {
        var c = UI.cfg || defaultCfg();
        return { wakeTime: c.wakeTime, smart: !!c.smart, windowMin: c.windowMin, melody: c.melody, customName: c.customName || "" };
    }

    function writeCfg(cfg) {
        UI.cfg = normalizeCfg(cfg);
        UI.alarmOn = !!UI.cfg.smart;
        writeAlarmOn(UI.cfg.smart);
        try { localStorage.setItem(LS_ALARM_CFG, JSON.stringify(UI.cfg)); } catch (e) {}
        return UI.cfg;
    }

    function currentMelodySpec() {
        var cfg = UI.cfg || defaultCfg();
        if (cfg.melody === "custom" && UI.custom && UI.custom.blob) {
            return { id: "custom", blob: UI.custom.blob, name: UI.custom.name || cfg.customName || "СВОЯ МЕЛОДИЯ" };
        }
        var id = PRESET_IDS.indexOf(cfg.melody) >= 0 ? cfg.melody : "chime";
        return { id: id, blob: null, name: PRESET_NAMES[id] || "КОЛОКОЛЬЧИК" };
    }

    function melodyDisplayName(cfg) {
        var c = cfg || UI.cfg || defaultCfg();
        if (c.melody === "custom") {
            var n = (UI.custom && UI.custom.name) || c.customName || "СВОЯ МЕЛОДИЯ";
            return "СВОЯ: " + String(n).toUpperCase();
        }
        return PRESET_NAMES[c.melody] || "КОЛОКОЛЬЧИК";
    }

    function configToServer(cfg) {
        return {
            wake_time: cfg.wakeTime,
            smart: !!cfg.smart,
            window_min: Math.max(5, Math.min(30, Math.round(Number(cfg.windowMin) || 15))),
            melody: cfg.melody === "custom" ? "custom" : (PRESET_IDS.indexOf(cfg.melody) >= 0 ? cfg.melody : "chime")
        };
    }

    function serverToConfig(data) {
        if (!data || typeof data !== "object" || !data.wake_time) return null;
        var cfg = defaultCfg();
        cfg = normalizeCfg({
            wakeTime: data.wake_time,
            smart: !!data.smart,
            windowMin: data.window_min,
            melody: data.melody
        }, cfg);
        return cfg;
    }

    /* Синхронизация с сервером — best effort, офлайн всё работает локально. */
    function syncServerNow() {
        if (typeof sb().apiFetch !== "function") return Promise.resolve(false);
        var body = configToServer(UI.cfg || defaultCfg());
        try {
            return Promise.resolve(sb().apiFetch("/api/health/sleep-alarm", { method: "PUT", body: body }))
                .then(function (res) { return !!(res && res.ok); })
                .catch(function () { return false; });
        } catch (e) {
            return Promise.resolve(false);
        }
    }

    function syncServerSoon() {
        if (UI.syncTimer) clearTimeout(UI.syncTimer);
        UI.syncTimer = setTimeout(function () {
            UI.syncTimer = null;
            syncServerNow();
        }, 700);
    }

    function pullServerConfig() {
        if (typeof sb().apiFetch !== "function") return;
        var hasLocal = false;
        try { hasLocal = localStorage.getItem(LS_ALARM_CFG) != null; } catch (e) {}
        var call = null;
        try { call = sb().apiFetch("/api/health/sleep-alarm", { method: "GET" }); } catch (e) { call = null; }
        Promise.resolve(call).then(function (res) {
            if (!res || !res.ok) return;
            var remote = serverToConfig(res.data);
            if (remote) {
                if (!hasLocal) {
                    /* Локальных настроек ещё нет — берём серверные. */
                    writeCfg(remote);
                    applyCfgToCard();
                    applyCfgToEngine();
                }
            } else if (hasLocal) {
                syncServerNow();
            }
        }).catch(function () {});
    }

    /* ------------------------------------------------------------------ */
    /* Своя мелодия в IndexedDB                                            */
    /* ------------------------------------------------------------------ */

    var customDbPromise = null;

    function openCustomDb() {
        if (customDbPromise) return customDbPromise;
        customDbPromise = new Promise(function (resolve, reject) {
            var idb = null;
            try { idb = window.indexedDB; } catch (e) { idb = null; }
            if (!idb) { reject(new Error("idb_unavailable")); return; }
            var req;
            try { req = idb.open(CUSTOM_DB, 1); } catch (e) { reject(e); return; }
            req.onupgradeneeded = function () {
                try {
                    var db = req.result;
                    if (!db.objectStoreNames.contains(CUSTOM_STORE)) {
                        db.createObjectStore(CUSTOM_STORE, { keyPath: "id" });
                    }
                } catch (e) {}
            };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error || new Error("idb_open_failed")); };
            req.onblocked = function () { reject(new Error("idb_blocked")); };
        }).catch(function (e) {
            customDbPromise = null;
            throw e;
        });
        return customDbPromise;
    }

    function customGet() {
        return openCustomDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx;
                try { tx = db.transaction(CUSTOM_STORE, "readonly"); } catch (e) { reject(e); return; }
                var req;
                try { req = tx.objectStore(CUSTOM_STORE).get(CUSTOM_KEY); } catch (e) { reject(e); return; }
                tx.oncomplete = function () {
                    var v = req.result;
                    if (!v || !v.blob) { resolve(null); return; }
                    resolve({ id: "custom", name: String(v.name || "melody"), mime: String(v.mime || v.blob.type || "audio/mpeg"), size: Number(v.size) || v.blob.size || 0, blob: v.blob, savedAt: v.savedAt || null });
                };
                tx.onerror = function () { reject(tx.error || new Error("idb_get_failed")); };
                tx.onabort = function () { reject(tx.error || new Error("idb_get_aborted")); };
            });
        });
    }

    function customPut(record) {
        return openCustomDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx;
                try { tx = db.transaction(CUSTOM_STORE, "readwrite"); } catch (e) { reject(e); return; }
                try { tx.objectStore(CUSTOM_STORE).put(record); } catch (e) { reject(e); return; }
                tx.oncomplete = function () { resolve(true); };
                tx.onerror = function () { reject(tx.error || new Error("idb_put_failed")); };
                tx.onabort = function () { reject(tx.error || new Error("idb_put_aborted")); };
            });
        });
    }

    function customDeleteFromDb() {
        UI.custom = null;
        return openCustomDb().then(function (db) {
            return new Promise(function (resolve) {
                var tx;
                try { tx = db.transaction(CUSTOM_STORE, "readwrite"); } catch (e) { resolve(); return; }
                try { tx.objectStore(CUSTOM_STORE).delete(CUSTOM_KEY); } catch (e) {}
                tx.oncomplete = function () { resolve(); };
                tx.onerror = function () { resolve(); };
                tx.onabort = function () { resolve(); };
            });
        }).catch(function () {});
    }

    function loadCustomMelody() {
        return customGet().then(function (rec) {
            UI.custom = rec;
            UI.customMemoryOnly = false;
            return rec;
        }).catch(function () {
            UI.custom = UI.custom || null;
            return UI.custom;
        });
    }

    /* ------------------------------------------------------------------ */
    /* Карточка                                                            */
    /* ------------------------------------------------------------------ */

    function cardHtml() {
        return '' +
            '<div class="slp-head">' +
            '  <span class="slp-title">СОН <em>//</em> ТРЕКЕР</span>' +
            '  <span class="slp-badge" id="slp-state">ГОТОВ</span>' +
            '</div>' +
            '<div class="slp-sub">телефон на тумбочке. экран тускло горит, приложение открыто</div>' +
            '<div class="slp-stats" id="slp-stats">' +
            '  <div class="slp-stats-head"><span>ПОСЛЕДНЯЯ НОЧЬ</span><span id="slp-stats-count">0 СЕССИЙ</span></div>' +
            '  <div class="slp-stats-dur" id="slp-stats-dur">0 Ч 00 М</div>' +
            '  <div class="slp-stats-sub" id="slp-stats-sub">ПОКА НЕТ ЗАПИСЕЙ</div>' +
            '  <div class="slp-stats-pcts" id="slp-stats-pcts"></div>' +
            '  <div class="slp-stats-hypno" id="slp-stats-hypno"></div>' +
            '</div>' +
            '<div class="slp-alarm-block">' +
            '  <div class="slp-alarm-head">' +
            '    <label class="slp-switch">' +
            '      <input id="slp-alarm-on" type="checkbox" checked>' +
            '      <span class="slp-switch-ui" aria-hidden="true"></span>' +
            '      <span class="slp-switch-label">УМНЫЙ БУДИЛЬНИК</span>' +
            '    </label>' +
            '    <span class="slp-alarm-state" id="slp-alarm-status">ВКЛЮЧЁН</span>' +
            '  </div>' +
            '  <div class="slp-times slp-times--alarm">' +
            '    <label class="slp-field"><span>ВРЕМЯ ПОДЪЁМА</span>' +
            '      <input id="slp-wake-time" class="slp-input slp-input--wake" type="time" value="07:00"></label>' +
            '    <label class="slp-field"><span>ОКНО ДО ПОДЪЁМА</span>' +
            '      <select id="slp-smart-window" class="slp-input">' +
            '        <option value="10">10 МИН</option><option value="15" selected>15 МИН</option><option value="20">20 МИН</option>' +
            '      </select></label>' +
            '  </div>' +
            '  <div class="slp-plan" id="slp-sleep-plan">' +
            '    <div class="slp-plan-label">ЛУЧШЕ ЗАСНУТЬ В</div>' +
            '    <div class="slp-plan-main"><span id="slp-plan-main">22:15</span><em id="slp-plan-main-sub">6 ЦИКЛОВ · 9 Ч 00 М</em></div>' +
            '    <div class="slp-plan-alt" id="slp-plan-alt"></div>' +
            '    <div class="slp-plan-note" id="slp-plan-note"></div>' +
            '  </div>' +
            '  <div class="slp-melody-row">' +
            '    <span class="slp-melody-current" id="slp-melody-current">МЕЛОДИЯ: КОЛОКОЛЬЧИК</span>' +
            '    <button id="slp-alarm-settings" class="slp-tool" type="button">НАСТРОИТЬ БУДИЛЬНИК</button>' +
            '    <button id="slp-test-sound" class="slp-tool" type="button">ПРОСЛУШАТЬ</button>' +
            '  </div>' +
            '  <div class="slp-alarm-warn" id="slp-alarm-warn">БУДИЛЬНИК РАБОТАЕТ, ПОКА ПРИЛОЖЕНИЕ ОТКРЫТО И ИДЁТ ЗАПИСЬ СНА. СИСТЕМНЫЙ БУДИЛЬНИК НЕ ЗАПУСКАЕТСЯ — НЕ ЗАКРЫВАЙ ПРИЛОЖЕНИЕ НОЧЬЮ.</div>' +
            '</div>' +
            '<button id="slp-start" class="slp-btn" type="button">ЛЕЧЬ СПАТЬ</button>' +
            '<div class="slp-tools">' +
            '  <button id="slp-mic-check" class="slp-tool" type="button">ПРОВЕРИТЬ ДОСТУП К МИКРОФОНУ</button>' +
            '</div>' +
            '<div class="slp-mic-diag" id="slp-mic-diag" hidden></div>' +
            '<div class="slp-note" id="slp-note">ГРОМКОСТЬ И ДВИЖЕНИЕ — НА УСТРОЙСТВЕ. КОРОТКИЕ ФРАГМЕНТЫ РЕЧИ ХРАНЯТСЯ ТОЛЬКО ЛОКАЛЬНО И НА СЕРВЕР НЕ УХОДЯТ. РАСПОЗНАВАНИЕ РЕЧИ ОТКЛЮЧЕНО.</div>' +
            '<div class="slp-error" id="slp-error" hidden>' +
            '  <div class="slp-error-text" id="slp-error-text"></div>' +
            '  <button id="slp-retry" class="slp-retry" type="button">ПОВТОРИТЬ</button>' +
            '</div>' +
            '<div class="slp-speech-card">' +
            '  <div class="slp-speech-head"><span>РЕЧЬ ВО СНЕ</span><span id="slp-speech-count-card">0 ФРАГМЕНТОВ</span></div>' +
            '  <div class="slp-speech-list" id="slp-speech-list-card"></div>' +
            '</div>';
    }

    function setBadge(text, tone) {
        var el = document.getElementById("slp-state");
        if (!el) return;
        el.textContent = text;
        el.className = "slp-badge" + (tone ? " slp-badge--" + tone : "");
    }

    function showCardError(message) {
        var box = document.getElementById("slp-error");
        var txt = document.getElementById("slp-error-text");
        if (txt) txt.textContent = message;
        if (box) box.hidden = false;
        var btn = document.getElementById("slp-start");
        if (btn) { btn.disabled = false; btn.textContent = "ЛЕЧЬ СПАТЬ"; }
        setBadge("ОШИБКА", "bad");
    }

    function hideCardError() {
        var box = document.getElementById("slp-error");
        if (box) box.hidden = true;
    }

    function bindCard(root) {
        var startBtn = root.querySelector("#slp-start");
        var retryBtn = root.querySelector("#slp-retry");
        if (startBtn) startBtn.addEventListener("click", onStartClick);
        if (retryBtn) retryBtn.addEventListener("click", onStartClick);

        var micBtn = root.querySelector("#slp-mic-check");
        if (micBtn) micBtn.addEventListener("click", onMicCheckClick);

        var soundBtn = root.querySelector("#slp-test-sound");
        if (soundBtn) soundBtn.addEventListener("click", onTestSoundClick);

        var setBtn = root.querySelector("#slp-alarm-settings");
        if (setBtn) setBtn.addEventListener("click", openAlarmSettings);

        var alarmChk = root.querySelector("#slp-alarm-on");
        if (alarmChk) {
            alarmChk.addEventListener("change", function () {
                UI.alarmOn = !!alarmChk.checked;
                if (!UI.cfg) readCfg();
                UI.cfg.smart = UI.alarmOn;
                writeCfg(UI.cfg);
                applyCfgToEngine();
                updateCardAlarmStatus(currentEngineState());
                renderSleepPlan();
                updateMelodyCurrent();
                syncServerSoon();
                haptic(10);
            });
        }

        var wakeInput = root.querySelector("#slp-wake-time");
        if (wakeInput) wakeInput.addEventListener("change", function () {
            if (!UI.cfg) readCfg();
            var v = String(wakeInput.value || "").trim();
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) { wakeInput.value = UI.cfg.wakeTime; return; }
            UI.cfg.wakeTime = v;
            writeCfg(UI.cfg);
            applyCfgToEngine();
            updateCardAlarmStatus(currentEngineState());
            renderSleepPlan();
            syncServerSoon();
            haptic(8);
        });

        var winSel = root.querySelector("#slp-smart-window");
        if (winSel) winSel.addEventListener("change", function () {
            if (!UI.cfg) readCfg();
            var w = Number(winSel.value);
            UI.cfg.windowMin = isFinite(w) ? Math.max(10, Math.min(20, Math.round(w))) : 15;
            writeCfg(UI.cfg);
            applyCfgToEngine();
            updateCardAlarmStatus(currentEngineState());
            renderSleepPlan();
            syncServerSoon();
            haptic(8);
        });

        root.addEventListener("click", function (ev) { onSpeechListClick(ev, root, "card"); });
    }

    function currentEngineState() {
        var engine = engineRef();
        try {
            return engine && typeof engine.getState === "function" ? engine.getState() : null;
        } catch (e) {
            return null;
        }
    }

    function applyCfgToCard() {
        var cfg = UI.cfg || readCfg();
        var root = document.getElementById(ROOT_ID);
        if (!root) return;
        var wake = root.querySelector("#slp-wake-time");
        if (wake) wake.value = cfg.wakeTime;
        var win = root.querySelector("#slp-smart-window");
        if (win) win.value = String(cfg.windowMin);
        var chk = root.querySelector("#slp-alarm-on");
        if (chk) chk.checked = !!cfg.smart;
        renderSleepPlan();
        updateMelodyCurrent();
        updateCardAlarmStatus(currentEngineState());
    }

    function applyCfgToEngine() {
        var engine = engineRef();
        if (!engine || typeof engine.setAlarmConfig !== "function") return;
        try {
            engine.setAlarmConfig({
                wakeTime: UI.cfg.wakeTime,
                smart: !!UI.cfg.smart,
                windowMin: UI.cfg.windowMin,
                melody: currentMelodySpec()
            });
        } catch (e) {}
    }

    function updateMelodyCurrent() {
        var el = document.getElementById("slp-melody-current");
        if (!el) return;
        el.textContent = "МЕЛОДИЯ: " + melodyDisplayName(UI.cfg);
    }

    /* План засыпания: цикл ~90 мин + 15 мин на засыпание. */
    function computePlan(wakeTime) {
        var engine = engineRef();
        if (engine && typeof engine.computeSleepPlan === "function") {
            try {
                var plan = engine.computeSleepPlan(wakeTime, [7, 6, 5]);
                if (plan && plan.length) return plan;
            } catch (e) {}
        }
        var m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(wakeTime || ""));
        if (!m) return [];
        var wakeMin = Number(m[1]) * 60 + Number(m[2]);
        var out = [7, 6, 5].map(function (c) {
            var sleepMin = c * 90;
            var total = wakeMin - sleepMin - 15;
            var norm = ((total % 1440) + 1440) % 1440;
            return {
                cycles: c,
                time: pad2(Math.floor(norm / 60)) + ":" + pad2(norm % 60),
                sleepMin: sleepMin,
                recommended: c === 6
            };
        });
        out.sort(function (a, b) {
            if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
            return b.cycles - a.cycles;
        });
        return out;
    }

    function fmtSleepMin(min) {
        var m = Math.max(0, Math.round(Number(min) || 0));
        return Math.floor(m / 60) + " Ч " + pad2(m % 60) + " М";
    }

    function planHtml(cfg) {
        var plan = computePlan(cfg.wakeTime);
        if (!plan.length) return { main: "--:--", sub: "", alt: "", note: "" };
        var main = plan[0];
        var altHtml = "";
        for (var i = 1; i < plan.length; i++) {
            altHtml += '<span class="slp-plan-chip"><b>' + esc(plan[i].time) + '</b> · ' + plan[i].cycles +
                ' ЦИКЛОВ (' + fmtSleepMin(plan[i].sleepMin) + ')</span>';
        }
        var winStart = main.time;
        var note = "Сон идёт циклами по ~90 минут, засыпание занимает ~15 минут. Основной вариант — " +
            main.cycles + " циклов: ложись в " + main.time + ", подъём в " + cfg.wakeTime + "." +
            (cfg.smart
                ? " Умный будильник в окне с " + hhmmBefore(cfg.wakeTime, cfg.windowMin) + " до " + cfg.wakeTime +
                  " разбудит в лёгкой или REM-фазе; если фаза не подойдёт — ровно в " + cfg.wakeTime + "."
                : " Умный режим выключен — будильник прозвучит ровно в " + cfg.wakeTime + ".");
        return {
            main: main.time,
            sub: main.cycles + " ЦИКЛОВ · " + fmtSleepMin(main.sleepMin),
            alt: altHtml,
            note: note,
            winStart: winStart
        };
    }

    function hhmmBefore(wake, minutesBefore) {
        var m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(wake || ""));
        if (!m) return wake;
        var total = Number(m[1]) * 60 + Number(m[2]) - (Number(minutesBefore) || 0);
        total = ((total % 1440) + 1440) % 1440;
        return pad2(Math.floor(total / 60)) + ":" + pad2(total % 60);
    }

    function renderSleepPlan() {
        var cfg = UI.cfg || readCfg();
        var p = planHtml(cfg);
        var mainEl = document.getElementById("slp-plan-main");
        if (mainEl) mainEl.textContent = p.main;
        var subEl = document.getElementById("slp-plan-main-sub");
        if (subEl) subEl.textContent = p.sub;
        var altEl = document.getElementById("slp-plan-alt");
        if (altEl) altEl.innerHTML = p.alt;
        var noteEl = document.getElementById("slp-plan-note");
        if (noteEl) noteEl.textContent = p.note;
    }

    /* ------------------------------------------------------------------ */
    /* Запуск / остановка записи сна                                       */
    /* ------------------------------------------------------------------ */

    function onStartClick() {
        var engine = engineRef();
        if (!engine) { showCardError("ТРЕКЕР НЕ ЗАГРУЗИЛСЯ. ПЕРЕЗАПУСТИ ПРИЛОЖЕНИЕ."); return; }

        var cfg = UI.cfg || readCfg();
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(cfg.wakeTime || ""))) {
            showCardError("УКАЖИ ВРЕМЯ ПОДЪЁМА В ФОРМАТЕ ЧЧ:ММ.");
            return;
        }
        if (UI.running) return;

        /* Проверка доступа к микрофону — до запуска, чтобы не пугать экраном. */
        var info = (typeof engine.getSupportInfo === "function") ? engine.getSupportInfo() : null;
        if (info) {
            if (!info.secure) {
                showCardError("СТРАНИЦА ОТКРЫТА НЕ ПО HTTPS — БРАУЗЕР БЛОКИРУЕТ МИКРОФОН. ОТКРОЙ ПРИЛОЖЕНИЕ ПО HTTPS ИЛИ В НАШЕМ ANDROID-ПРИЛОЖЕНИИ.");
                return;
            }
            if (!info.hasMediaDevices || !info.hasAudioContext) {
                showCardError("НЕТ ДОСТУПА К МИКРОФОНУ ИЛИ WEB AUDIO. НАЖМИ «ПРОВЕРИТЬ ДОСТУП К МИКРОФОНУ» — ПОКАЖУ, ЧЕГО НЕ ХВАТАЕТ.");
                return;
            }
        } else if (!engine.isSupported()) {
            showCardError("НЕТ ДОСТУПА К МИКРОФОНУ ИЛИ WEB AUDIO. ПРОВЕРЬ РАЗРЕШЕНИЯ.");
            return;
        }

        hideCardError();
        var btn = document.getElementById("slp-start");
        if (btn) { btn.disabled = true; btn.textContent = "ЗАПУСК…"; }
        setBadge("ЗАПУСК", "wait");

        var startWith = function () {
            engine.start({
                wakeTime: cfg.wakeTime,
                smart: !!cfg.smart,
                windowMin: cfg.windowMin,
                melody: currentMelodySpec(),
                alarmEnabled: true,
                onTick: function (state) { onTick(state); },
                onPhase: function (phase, epoch) { onPhase(phase, epoch); },
                onAlarm: function (payload) { onAlarm(payload); },
                onVoice: function () { refreshSpeechCard(); },
                onError: function (err) {
                    try { toast("ТРЕКЕР: " + (err && err.message ? err.message : "ОШИБКА")); } catch (e) {}
                }
            }).then(function () {
                UI.running = true;
                setBadge("ЗАПИСЬ", "live");
                openNight();
                haptic(18);
                refreshSpeechCard();
            }).catch(function (err) {
                UI.running = false;
                if (btn) { btn.disabled = false; btn.textContent = "ЛЕЧЬ СПАТЬ"; }
                setBadge("ОШИБКА", "bad");
                showCardError(friendlyError(err));
                try { if (engine.stop) engine.stop("start_failed"); } catch (e) {}
            });
        };

        if (cfg.melody === "custom" && !UI.custom) {
            loadCustomMelody().then(function (rec) {
                if (!rec) {
                    cfg.melody = "chime";
                    writeCfg(cfg);
                    applyCfgToCard();
                    toast("СВОЯ МЕЛОДИЯ НЕ НАЙДЕНА — ВКЛЮЧЕН «КОЛОКОЛЬЧИК»");
                }
                startWith();
            }).catch(function () { startWith(); });
        } else {
            startWith();
        }
    }

    function friendlyError(err) {
        var code = err && err.code ? err.code : "";
        var msg = err && err.message ? String(err.message) : "";
        if (code === "mic_denied") {
            return "МИКРОФОН ЗАПРЕЩЁН. РАЗРЕШИ «МИКРОФОН» В НАСТРОЙКАХ ПРИЛОЖЕНИЯ/БРАУЗЕРА И НАЖМИ «ПРОВЕРИТЬ ДОСТУП К МИКРОФОНУ».";
        }
        if (code === "mic_missing") return "МИКРОФОН НЕ НАЙДЕН НА УСТРОЙСТВЕ. ПРОВЕРЬ, ЧТО ОН ПОДКЛЮЧЁН.";
        if (code === "mic_busy") return "МИКРОФОН ЗАНЯТ ДРУГИМ ПРИЛОЖЕНИЕМ. ЗАКРОЙ ЕГО И ПОВТОРИ.";
        if (code === "insecure_context") return "СТРАНИЦА ОТКРЫТА НЕ ПО HTTPS — БРАУЗЕР БЛОКИРУЕТ МИКРОФОН. ОТКРОЙ ПРИЛОЖЕНИЕ ПО HTTPS ИЛИ В ANDROID-ПРИЛОЖЕНИИ.";
        if (code === "mic_unsupported" || code === "audio_unsupported") {
            return "БРАУЗЕР НЕ ПОДДЕРЖИВАЕТ МИКРОФОН ИЛИ WEB AUDIO. ОТКРОЙ В CHROME ИЛИ В ANDROID-ПРИЛОЖЕНИИ.";
        }
        if (code === "bad_wake_time" || code === "bad_window") return "УКАЖИ ВРЕМЯ ПОДЪЁМА В ФОРМАТЕ ЧЧ:ММ.";
        if (code === "cancelled") return "ЗАПУСК ОТМЕНЁН.";
        return "НЕ УДАЛОСЬ ЗАПУСТИТЬ ТРЕКЕР. " + (msg ? esc(msg) : "ПОПРОБУЙ ЕЩЁ РАЗ.");
    }

    /* ------------------------------------------------------------------ */
    /* Проверка микрофона и звука                                          */
    /* ------------------------------------------------------------------ */

    function diagLine(ok, label, value) {
        return '<div class="slp-diag-row ' + (ok ? "slp-diag-row--ok" : "slp-diag-row--bad") + '">' +
            '<i class="slp-diag-dot" aria-hidden="true"></i>' +
            '<span class="slp-diag-label">' + esc(label) + '</span>' +
            '<b class="slp-diag-val">' + esc(value) + '</b>' +
            '</div>';
    }

    function renderMicDiag(info, result) {
        var box = document.getElementById("slp-mic-diag");
        if (!box) return;
        var inf = info || {};
        var html = '';
        html += diagLine(!!inf.secure, "Защищённый контекст (HTTPS)", inf.secure ? "ДА" : "НЕТ");
        html += diagLine(!!inf.hasMediaDevices, "Доступ к устройствам (mediaDevices)", inf.hasMediaDevices ? "ЕСТЬ" : "НЕТ");
        html += diagLine(!!inf.hasAudioContext, "Web Audio (измерение громкости)", inf.hasAudioContext ? "ЕСТЬ" : "НЕТ");
        html += diagLine(!!inf.hasMediaRecorder, "Запись фрагментов речи (MediaRecorder)", inf.hasMediaRecorder ? "ЕСТЬ" : "НЕТ");
        html += diagLine(true, "Распознавание речи", "ОТКЛЮЧЕНО (ЗАПИСЬ БЕЗ ТЕКСТА)");
        if (result) {
            var perm = result.permission || "unknown";
            var permLabel = perm === "granted" ? "РАЗРЕШЕНО" : (perm === "denied" ? "ЗАПРЕЩЕНО" : (perm === "prompt" ? "СПРОСИТ" : "НЕИЗВЕСТНО"));
            html += diagLine(perm === "granted", "Разрешение микрофона", permLabel);
            html += '<div class="slp-diag-result ' + (result.ok ? "slp-diag-result--ok" : "slp-diag-result--bad") + '">' +
                esc(result.message || "") + '</div>';
        }
        box.innerHTML = html;
        box.hidden = false;
    }

    function onMicCheckClick() {
        var engine = engineRef();
        var btn = document.getElementById("slp-mic-check");
        if (!engine) { showCardError("ТРЕКЕР НЕ ЗАГРУЗИЛСЯ. ПЕРЕЗАПУСТИ ПРИЛОЖЕНИЕ."); return; }
        if (typeof engine.checkMicAccess !== "function") {
            showCardError("ЭТА ВЕРСИЯ ТРЕКЕРА НЕ УМЕЕТ ПРОВЕРЯТЬ МИКРОФОН. ОБНОВИ ПРИЛОЖЕНИЕ.");
            return;
        }
        var info = (typeof engine.getSupportInfo === "function") ? engine.getSupportInfo() : {};
        if (btn) { btn.disabled = true; btn.textContent = "ПРОВЕРЯЮ…"; }
        renderMicDiag(info, null);
        engine.checkMicAccess().then(function (res) {
            renderMicDiag(res && res.info ? res.info : info, res);
            if (res && res.ok) toast("МИКРОФОН ДОСТУПЕН");
            else toast("МИКРОФОН: " + ((res && res.code) || "ОШИБКА"));
        }).catch(function () {
            renderMicDiag(info, { ok: false, message: "НЕ УДАЛОСЬ ПРОВЕРИТЬ МИКРОФОН.", permission: "unknown" });
        }).then(function () {
            if (btn) { btn.disabled = false; btn.textContent = "ПРОВЕРИТЬ ДОСТУП К МИКРОФОНУ"; }
        });
    }

    function onTestSoundClick() {
        var engine = engineRef();
        var btn = document.getElementById("slp-test-sound");
        var ok = false;
        try {
            if (engine && typeof engine.playPreview === "function") {
                ok = engine.playPreview(currentMelodySpec(), 4500);
            } else if (engine && typeof engine.playTestTone === "function") {
                ok = engine.playTestTone();
            }
        } catch (e) { ok = false; }
        if (ok) {
            toast("МЕЛОДИЯ БУДИЛЬНИКА // " + melodyDisplayName(UI.cfg));
            if (btn) {
                btn.classList.add("slp-tool--active");
                setTimeout(function () { btn.classList.remove("slp-tool--active"); }, 3400);
            }
        } else {
            toast("ЗВУК НЕДОСТУПЕН: БРАУЗЕР НЕ ДАЁТ WEB AUDIO");
        }
        haptic(14);
    }

    /* ------------------------------------------------------------------ */
    /* Модалка настроек будильника и своей мелодии                         */
    /* ------------------------------------------------------------------ */

    function modalHtml() {
        return '' +
            '<div class="slp-modal-card" role="dialog" aria-modal="true" aria-label="Настройки будильника">' +
            '  <div class="slp-modal-head">' +
            '    <span class="slp-title">БУДИЛЬНИК <em>//</em> НАСТРОЙКИ</span>' +
            '    <button class="slp-close" id="slp-amodal-close" type="button">ЗАКРЫТЬ</button>' +
            '  </div>' +
            '  <div class="slp-modal-note">БУДИЛЬНИК ВСТРОЕННЫЙ: ОН РАБОТАЕТ, ПОКА ПРИЛОЖЕНИЕ ОТКРЫТО И ИДЁТ ЗАПИСЬ СНА. СИСТЕМНЫЙ БУДИЛЬНИК НЕ ИСПОЛЬЗУЕТСЯ — НЕ ЗАКРЫВАЙ ПРИЛОЖЕНИЕ НОЧЬЮ.</div>' +
            '  <div class="slp-modal-section">' +
            '    <div class="slp-modal-label">ВРЕМЯ ПОДЪЁМА</div>' +
            '    <input id="slp-amodal-wake" class="slp-input slp-input--wake" type="time" value="07:00">' +
            '    <div class="slp-modal-hint" id="slp-amodal-plan"></div>' +
            '  </div>' +
            '  <div class="slp-modal-section">' +
            '    <label class="slp-switch">' +
            '      <input id="slp-amodal-smart" type="checkbox" checked>' +
            '      <span class="slp-switch-ui" aria-hidden="true"></span>' +
            '      <span class="slp-switch-label">УМНЫЙ БУДИЛЬНИК</span>' +
            '    </label>' +
            '    <div class="slp-modal-hint">В окне до времени подъёма будильник ждёт лёгкую или REM-фазу и будит в неё, чтобы встать легче. Если фаза не подойдёт или датчиков нет — прозвучит ровно в заданное время.</div>' +
            '    <label class="slp-field"><span>ОКНО ДО ПОДЪЁМА</span>' +
            '      <select id="slp-amodal-window" class="slp-input"><option value="10">10 МИН</option><option value="15">15 МИН</option><option value="20">20 МИН</option></select>' +
            '    </label>' +
            '  </div>' +
            '  <div class="slp-modal-section">' +
            '    <div class="slp-modal-label">МЕЛОДИЯ БУДИЛЬНИКА</div>' +
            '    <div class="slp-melodies" id="slp-amodal-melodies"></div>' +
            '    <div class="slp-custom" id="slp-amodal-custom"></div>' +
            '    <label class="slp-upload"><span>СВОЙ ФАЙЛ (MP3, OGG, M4A, WAV)</span>' +
            '      <input id="slp-amodal-file" class="slp-file" type="file" accept="audio/*,.mp3,.ogg,.m4a,.wav,.aac,.flac,.opus"></label>' +
            '    <div class="slp-modal-msg" id="slp-amodal-msg" hidden></div>' +
            '  </div>' +
            '  <div class="slp-modal-actions">' +
            '    <button id="slp-amodal-save" class="slp-btn" type="button">СОХРАНИТЬ</button>' +
            '    <button id="slp-amodal-cancel" class="slp-tool" type="button">ОТМЕНА</button>' +
            '  </div>' +
            '</div>';
    }

    function ensureModal() {
        if (UI.modal && UI.modal.parentNode) return UI.modal;
        var old = document.getElementById(ALARM_MODAL_ID);
        if (old && old.parentNode) old.parentNode.removeChild(old);
        var el = document.createElement("div");
        el.className = "slp-modal";
        el.id = ALARM_MODAL_ID;
        el.hidden = true;
        el.innerHTML = modalHtml();
        document.body.appendChild(el);
        UI.modal = el;

        el.addEventListener("click", function (ev) {
            if (ev.target === el) { closeAlarmSettings(); return; }
            var t = ev.target;
            var btn = null;
            while (t && t !== el) {
                if (t.getAttribute && (t.getAttribute("data-melody") != null ||
                    t.getAttribute("data-melody-play") != null ||
                    t.getAttribute("data-custom-play") != null ||
                    t.getAttribute("data-custom-del") != null)) {
                    btn = t;
                    break;
                }
                t = t.parentNode;
            }
            if (!btn) return;
            if (btn.getAttribute("data-melody-play") != null) {
                togglePreview("preset:" + btn.getAttribute("data-melody-play"), { id: btn.getAttribute("data-melody-play") });
                return;
            }
            if (btn.getAttribute("data-melody") != null) {
                if (!UI.pending) UI.pending = cfgSnapshot();
                UI.pending.melody = btn.getAttribute("data-melody");
                renderModalMelodies();
                haptic(8);
                return;
            }
            if (btn.getAttribute("data-custom-play") != null) {
                if (UI.custom && UI.custom.blob) {
                    togglePreview("custom", { id: "custom", blob: UI.custom.blob, name: UI.custom.name });
                } else {
                    setModalMsg("СВОЙ ФАЙЛ НЕ ЗАГРУЖЕН", "bad");
                }
                return;
            }
            if (btn.getAttribute("data-custom-del") != null) {
                deleteCustomMelody();
            }
        }, false);

        var closeBtn = el.querySelector("#slp-amodal-close");
        if (closeBtn) closeBtn.addEventListener("click", closeAlarmSettings);
        var cancelBtn = el.querySelector("#slp-amodal-cancel");
        if (cancelBtn) cancelBtn.addEventListener("click", closeAlarmSettings);
        var saveBtn = el.querySelector("#slp-amodal-save");
        if (saveBtn) saveBtn.addEventListener("click", saveModal);

        var wakeIn = el.querySelector("#slp-amodal-wake");
        if (wakeIn) wakeIn.addEventListener("change", function () {
            if (!UI.pending) UI.pending = cfgSnapshot();
            if (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(wakeIn.value || ""))) {
                UI.pending.wakeTime = wakeIn.value;
            }
            if (!UI.pending.wakeTime) UI.pending.wakeTime = UI.cfg.wakeTime;
            updateModalPlan();
        });

        var smartIn = el.querySelector("#slp-amodal-smart");
        if (smartIn) smartIn.addEventListener("change", function () {
            if (!UI.pending) UI.pending = cfgSnapshot();
            UI.pending.smart = !!smartIn.checked;
            updateModalPlan();
        });

        var winIn = el.querySelector("#slp-amodal-window");
        if (winIn) winIn.addEventListener("change", function () {
            if (!UI.pending) UI.pending = cfgSnapshot();
            UI.pending.windowMin = Math.max(10, Math.min(20, Math.round(Number(winIn.value) || 15)));
        });

        var fileIn = el.querySelector("#slp-amodal-file");
        if (fileIn) fileIn.addEventListener("change", function () {
            var file = fileIn.files && fileIn.files[0] ? fileIn.files[0] : null;
            if (file) onCustomFileChosen(file);
            try { fileIn.value = ""; } catch (e) {}
        });

        return el;
    }

    function setModalMsg(text, tone) {
        var el = document.getElementById("slp-amodal-msg");
        if (!el) return;
        el.hidden = !text;
        el.textContent = text || "";
        el.className = "slp-modal-msg" + (tone ? " slp-modal-msg--" + tone : "");
    }

    function updateModalPlan() {
        var el = document.getElementById("slp-amodal-plan");
        if (!el) return;
        var p = UI.pending || cfgSnapshot();
        var plan = computePlan(p.wakeTime);
        if (!plan.length) { el.textContent = ""; return; }
        el.textContent = "ЛУЧШЕ ЗАСНУТЬ В " + plan[0].time + " (" + plan[0].cycles + " ЦИКЛОВ), ПОДЪЁМ В " + p.wakeTime +
            (p.smart ? " · ОКНО С " + hhmmBefore(p.wakeTime, p.windowMin) : " · БУДИЛЬНИК ТОЧНО ВО ВРЕМЯ");
    }

    function renderModalMelodies() {
        var box = document.getElementById("slp-amodal-melodies");
        var custom = document.getElementById("slp-amodal-custom");
        if (!box) return;
        var p = UI.pending || cfgSnapshot();
        var html = "";
        for (var i = 0; i < PRESET_IDS.length; i++) {
            var id = PRESET_IDS[i];
            var on = p.melody === id;
            html += '<div class="slp-melody' + (on ? " on" : "") + '" data-melody="' + id + '" role="button" tabindex="0">' +
                '<i class="slp-melody-dot" aria-hidden="true"></i>' +
                '<span class="slp-melody-name">' + esc(PRESET_NAMES[id]) + '</span>' +
                '<span class="slp-melody-desc">' + esc(melodyDesc(id)) + '</span>' +
                '<button class="slp-melody-play" type="button" data-melody-play="' + id + '" aria-label="Прослушать">▶</button>' +
                '</div>';
        }
        box.innerHTML = html;
        if (!custom) return;
        if (UI.custom && UI.custom.blob) {
            var onC = p.melody === "custom";
            custom.innerHTML = '<div class="slp-melody slp-melody--custom' + (onC ? " on" : "") + '" data-melody="custom" role="button" tabindex="0">' +
                '<i class="slp-melody-dot" aria-hidden="true"></i>' +
                '<span class="slp-melody-name">СВОЯ: ' + esc(UI.custom.name || "МЕЛОДИЯ") + '</span>' +
                '<span class="slp-melody-desc">' + esc(fmtFileSize(UI.custom.size)) + (UI.customMemoryOnly ? " · ТОЛЬКО ДО ПЕРЕЗАПУСКА" : " · ХРАНИТСЯ НА УСТРОЙСТВЕ") + '</span>' +
                '<button class="slp-melody-play" type="button" data-custom-play="1" aria-label="Прослушать">▶</button>' +
                '<button class="slp-melody-del" type="button" data-custom-del="1" aria-label="Удалить">✕</button>' +
                '</div>';
        } else {
            custom.innerHTML = '<div class="slp-custom-empty">' + (p.melody === "custom" ? "СВОЙ ФАЙЛ НЕ ЗАГРУЖЕН — ВЫБЕРИ ДРУГУЮ МЕЛОДИЮ" : "СВОЙ ФАЙЛ НЕ ЗАГРУЖЕН") + '</div>';
        }
    }

    function melodyDesc(id) {
        if (id === "chime") return "мягкие колокольчики, нарастают";
        if (id === "dawn") return "плавный тон, медленно просыпается";
        if (id === "pulse") return "ритмичные сигналы, бодрят";
        return "";
    }

    function openAlarmSettings() {
        ensureCss();
        if (!UI.cfg) readCfg();
        UI.pending = cfgSnapshot();
        var el = ensureModal();
        if (!el) return;
        var wakeIn = el.querySelector("#slp-amodal-wake");
        if (wakeIn) wakeIn.value = UI.pending.wakeTime;
        var smartIn = el.querySelector("#slp-amodal-smart");
        if (smartIn) smartIn.checked = !!UI.pending.smart;
        var winIn = el.querySelector("#slp-amodal-window");
        if (winIn) winIn.value = String(UI.pending.windowMin);
        setModalMsg("", "");
        renderModalMelodies();
        updateModalPlan();
        el.hidden = false;
        UI.previewKey = "";
        loadCustomMelody().then(function () {
            if (UI.modal && !UI.modal.hidden) renderModalMelodies();
        }).catch(function () {});
        haptic(10);
    }

    function closeAlarmSettings() {
        stopPreviewTone();
        if (UI.modal) UI.modal.hidden = true;
        UI.pending = null;
    }

    function saveModal() {
        var el = UI.modal;
        if (!el) return;
        var p = UI.pending || cfgSnapshot();
        var wakeIn = el.querySelector("#slp-amodal-wake");
        var wake = wakeIn ? String(wakeIn.value || "").trim() : p.wakeTime;
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(wake)) {
            setModalMsg("УКАЖИ ВРЕМЯ ПОДЪЁМА В ФОРМАТЕ ЧЧ:ММ", "bad");
            return;
        }
        if (p.melody === "custom" && !(UI.custom && UI.custom.blob)) {
            setModalMsg("СВОЙ ФАЙЛ НЕ ЗАГРУЖЕН. ЗАГРУЗИ ФАЙЛ ИЛИ ВЫБЕРИ ДРУГУЮ МЕЛОДИЮ.", "bad");
            return;
        }
        p.wakeTime = wake;
        if (p.melody === "custom" && UI.custom) p.customName = UI.custom.name || "";
        writeCfg(p);
        stopPreviewTone();
        applyCfgToEngine();
        applyCfgToCard();
        syncServerSoon();
        if (UI.modal) UI.modal.hidden = true;
        UI.pending = null;
        toast("НАСТРОЙКИ БУДИЛЬНИКА СОХРАНЕНЫ");
        haptic(14);
    }

    function stopPreviewTone() {
        var engine = engineRef();
        if (engine && typeof engine.stopPreview === "function") {
            try { engine.stopPreview(); } catch (e) {}
        }
        UI.previewKey = "";
        if (UI.previewTimer) { clearTimeout(UI.previewTimer); UI.previewTimer = null; }
    }

    function togglePreview(key, spec) {
        var engine = engineRef();
        if (!engine || typeof engine.playPreview !== "function") {
            setModalMsg("ПРОСЛУШИВАНИЕ НЕДОСТУПНО В ЭТОМ БРАУЗЕРЕ", "bad");
            return;
        }
        if (UI.previewKey === key) {
            stopPreviewTone();
            return;
        }
        stopPreviewTone();
        var ok = false;
        try { ok = engine.playPreview(spec, 6000); } catch (e) { ok = false; }
        if (!ok) {
            setModalMsg("НЕ УДАЛОСЬ ПРОСЛУШАТЬ — ЗВУК НЕДОСТУПЕН", "bad");
            return;
        }
        UI.previewKey = key;
        UI.previewTimer = setTimeout(function () {
            UI.previewTimer = null;
            UI.previewKey = "";
        }, 6200);
    }

    function validateAudioFile(file) {
        if (!file) return "ФАЙЛ НЕ ВЫБРАН.";
        var name = String(file.name || "audio");
        var type = String(file.type || "").toLowerCase();
        if (!(type.indexOf("audio/") === 0 || CUSTOM_EXT_RE.test(name))) {
            return "ЭТО НЕ АУДИОФАЙЛ. ВЫБЕРИ MP3, OGG, M4A ИЛИ WAV.";
        }
        if (file.size === 0) return "ФАЙЛ ПУСТОЙ.";
        if (file.size > CUSTOM_MAX_BYTES) return "ФАЙЛ СЛИШКОМ БОЛЬШОЙ: МАКСИМУМ 8 МБ.";
        return "";
    }

    function onCustomFileChosen(file) {
        var bad = validateAudioFile(file);
        if (bad) {
            setModalMsg(bad, "bad");
            return;
        }
        var name = String(file.name || "melody").slice(0, 120);
        var mime = file.type || "audio/mpeg";
        stopPreviewTone();
        setModalMsg("СОХРАНЯЮ ФАЙЛ…", "");
        var blob = file;
        try {
            if (typeof file.slice === "function") blob = file.slice(0, file.size, file.type || mime);
        } catch (e) { blob = file; }
        var record = { id: CUSTOM_KEY, name: name, mime: mime, size: blob.size || file.size || 0, blob: blob, savedAt: new Date().toISOString() };
        customPut(record).then(function () {
            UI.custom = { id: "custom", name: name, mime: mime, size: record.size, blob: blob, savedAt: record.savedAt };
            UI.customMemoryOnly = false;
            if (!UI.pending) UI.pending = cfgSnapshot();
            UI.pending.melody = "custom";
            UI.pending.customName = name;
            renderModalMelodies();
            setModalMsg("ФАЙЛ ЗАГРУЖЕН: " + name + " · " + fmtFileSize(record.size) + " · НАЖМИ ▶ ДЛЯ ПРОСЛУШИВАНИЯ", "ok");
            haptic(12);
        }).catch(function () {
            /* IndexedDB недоступна (приватный режим/старый WebView) — держим
               файл в памяти до перезапуска, честно предупреждаем. */
            UI.custom = { id: "custom", name: name, mime: mime, size: record.size, blob: blob, savedAt: record.savedAt };
            UI.customMemoryOnly = true;
            if (!UI.pending) UI.pending = cfgSnapshot();
            UI.pending.melody = "custom";
            UI.pending.customName = name;
            renderModalMelodies();
            setModalMsg("ХРАНИЛИЩЕ НЕДОСТУПНО — МЕЛОДИЯ БУДЕТ РАБОТАТЬ ТОЛЬКО ДО ПЕРЕЗАПУСКА ПРИЛОЖЕНИЯ", "bad");
        });
    }

    function deleteCustomMelody() {
        stopPreviewTone();
        customDeleteFromDb().then(function () {
            if (!UI.pending) UI.pending = cfgSnapshot();
            if (UI.pending.melody === "custom") UI.pending.melody = "chime";
            UI.pending.customName = "";
            renderModalMelodies();
            setModalMsg("СВОЯ МЕЛОДИЯ УДАЛЕНА", "ok");
            if (UI.cfg && UI.cfg.melody === "custom" && !UI.running) {
                UI.cfg.melody = "chime";
                UI.cfg.customName = "";
                writeCfg(UI.cfg);
                updateMelodyCurrent();
            }
            haptic(10);
        });
    }

    /* ------------------------------------------------------------------ */
    /* Ночной режим                                                        */
    /* ------------------------------------------------------------------ */

    function openNight() {
        if (UI.night && document.getElementById(NIGHT_ID)) return;
        closeNightOnly();

        var el = document.createElement("div");
        el.className = "slp-night";
        el.id = NIGHT_ID;
        el.innerHTML = '' +
            '<div class="slp-night-top">' +
            '  <span class="slp-dot" aria-hidden="true"></span>' +
            '  <span class="slp-night-status" id="slp-night-status">ЗАПИСЬ ИДЁТ</span>' +
            '</div>' +
            '<div class="slp-clock" id="slp-clock">--:--</div>' +
            '<div class="slp-elapsed" id="slp-elapsed">В КРОВАТИ 00:00</div>' +
            '<div class="slp-phase" id="slp-phase">ФАЗА: ОПРЕДЕЛЯЮ…</div>' +
            '<div class="slp-alarm-line" id="slp-night-alarm">БУДИЛЬНИК: ЖДЁМ ФАЗУ</div>' +
            '<div class="slp-voice-line" id="slp-night-voice">РЕЧЬ ВО СНЕ: 0 ФРАГМЕНТОВ</div>' +
            '<button class="slp-wake" id="slp-wake" type="button">Я ПРОСНУЛСЯ</button>' +
            '<div class="slp-night-cap">приложение должно оставаться открытым: в фоне система может остановить запись и будильник' +
            '  <b id="slp-night-hint"></b></div>';

        document.body.appendChild(el);
        UI.night = el;

        el.style.opacity = "0";
        requestAnimationFrame(function () {
            requestAnimationFrame(function () { el.style.opacity = "1"; });
        });

        var wakeBtn = el.querySelector("#slp-wake");
        if (wakeBtn) wakeBtn.addEventListener("click", onWakeClick);

        var state = currentEngineState();
        if (state) onTick(state);
        else updateClock();
    }

    function closeNightOnly() {
        if (UI.night && UI.night.parentNode) UI.night.parentNode.removeChild(UI.night);
        UI.night = null;
        var old = document.getElementById(NIGHT_ID);
        if (old && old.parentNode) old.parentNode.removeChild(old);
    }

    function updateClock() {
        var c = document.getElementById("slp-clock");
        if (c) c.textContent = clockText(new Date());
    }

    function nightHint(state) {
        var hint = document.getElementById("slp-night-hint");
        if (!hint) return;
        var note = state && state.note ? state.note : "";
        if (note === "wake_lock_unsupported" || note === "wake_lock_failed") {
            hint.textContent = "экран может погаснуть, оставь приложение открытым";
            hint.className = "slp-warn";
        } else if (note === "wake_lock_released") {
            hint.textContent = "экран может погаснуть — вернись в приложение";
            hint.className = "slp-warn";
        } else if (note === "mic_lost") {
            hint.textContent = "микрофон недоступен — фаза только по движению/времени, будильник сработает по времени";
            hint.className = "slp-warn";
        } else if (state && state.motionStatus === "unavailable") {
            hint.textContent = "датчик движения недоступен — фаза по шуму, будильник сработает по времени";
            hint.className = "slp-warn";
        } else {
            hint.textContent = "";
            hint.className = "";
        }
    }

    function phaseText(state) {
        var label = PHASE_LABEL[state.phase] || "ОПРЕДЕЛЯЮ…";
        if (state.motionStatus === "unavailable") label += " · БЕЗ ДАТЧИКА ДВИЖЕНИЯ";
        return "ФАЗА: " + label;
    }

    function alarmFiredText(state) {
        var wake = (state && state.wakeTime) || (UI.cfg && UI.cfg.wakeTime) || "";
        if (state && state.alarmReason === "wake_time") return "ВРЕМЯ ПОДЪЁМА " + wake;
        if (state && state.alarmReason === "phase") {
            if (state.alarmPhase === "REM" || state.phase === "REM") return "БУДИМ В REM-ФАЗЕ";
            return "БУДИМ В ЛЁГКОЙ ФАЗЕ";
        }
        if (state && state.alarmReason === "window_end") return "ОКНО ЗАКОНЧИЛОСЬ";
        return "ПОДЪЁМ " + wake;
    }

    function alarmStatusText(state) {
        var cfg = UI.cfg || readCfg();
        if (!state || !state.running) {
            return "ВКЛЮЧЁН · " + cfg.wakeTime + (cfg.smart ? " · УМНЫЙ" : " · ТОЧНО ВО ВРЕМЯ");
        }
        if (!state.alarmEnabled) return "БУДИЛЬНИК ВЫКЛЮЧЕН";
        if (state.alarmRinging) return alarmFiredText(state) + " · ЗВУЧИТ СИГНАЛ";
        if (state.alarmStatus === "fired") return alarmFiredText(state) + " · НАЖМИ «Я ВСТАЛ»";
        var wake = state.wakeTime || cfg.wakeTime;
        if (!state.smart) {
            if (state.alarmStatus === "before") return "БУДИЛЬНИК · " + wake + " (ТОЧНО ВО ВРЕМЯ)";
            return "ЖДЁМ " + wake + " · ОСТАЛОСЬ " + (state.alarmMinutesLeft == null ? "—" : state.alarmMinutesLeft) + " МИН";
        }
        var start = state.alarmStartAt ? clockText(new Date(state.alarmStartAt)) : hhmmBefore(wake, cfg.windowMin);
        if (state.alarmStatus === "before") return "ЖДЁМ ОКНО " + start + "–" + wake + " · " + wake;
        if (state.alarmStatus === "waiting") {
            if (state.alarmMinutesLeft === 0) return "ОКНО ЗАКОНЧИЛОСЬ · БУДИМ";
            return "ЖДЁМ ЛЁГКУЮ ФАЗУ · ОКНО ДО " + wake + " · " + state.alarmMinutesLeft + " МИН";
        }
        return "ЖДЁМ " + wake;
    }

    function updateCardAlarmStatus(state) {
        var el = document.getElementById("slp-alarm-status");
        if (!el) return;
        el.textContent = alarmStatusText(state);
        el.className = "slp-alarm-state" + (state && state.alarmRinging ? " slp-alarm-state--ring" : "");
    }

    /* ------------------------------------------------------------------ */
    /* Экран будильника                                                    */
    /* ------------------------------------------------------------------ */

    function showAlarmScreen(payload) {
        var old = document.getElementById(ALARM_SCREEN_ID);
        if (old && old.parentNode) old.parentNode.removeChild(old);
        var cfg = UI.cfg || readCfg();
        var el = document.createElement("div");
        el.className = "slp-alarm-screen";
        el.id = ALARM_SCREEN_ID;
        el.setAttribute("role", "alertdialog");
        el.setAttribute("aria-label", "Будильник");
        var reason = "ДОБРОЕ УТРО";
        if (payload && payload.reason === "phase") {
            reason = payload.phase === "REM" ? "ЛЁГКАЯ REM-ФАЗА — САМЫЙ МОМЕНТ ВСТАТЬ" : "ЛЁГКАЯ ФАЗА — САМЫЙ МОМЕНТ ВСТАТЬ";
        } else if (payload && payload.reason === "wake_time") {
            reason = "ВРЕМЯ ПОДЪЁМА " + cfg.wakeTime;
        }
        el.innerHTML = '' +
            '<div class="slp-alarm-top"><span class="slp-dot" aria-hidden="true"></span><span>БУДИЛЬНИК // ' + esc(cfg.wakeTime) + '</span></div>' +
            '<div class="slp-alarm-clock" id="slp-alarm-clock">' + esc(clockText(new Date())) + '</div>' +
            '<div class="slp-alarm-reason" id="slp-alarm-reason">' + esc(reason) + '</div>' +
            '<div class="slp-alarm-sub" id="slp-alarm-sub">ЗВУЧИТ МЕЛОДИЯ «' + esc(melodyDisplayName(cfg)) + '» И ВИБРАЦИЯ</div>' +
            '<button class="slp-alarm-stop" id="slp-alarm-stop" type="button">Я ВСТАЛ</button>' +
            '<div class="slp-alarm-cap">НАЖМИ, ЧТОБЫ ОСТАНОВИТЬ БУДИЛЬНИК И ЗАВЕРШИТЬ ЗАПИСЬ СНА. ЕСЛИ НЕ НАЖАТЬ — СИГНАЛ СТИХНЕТ ЧЕРЕЗ 2 МИНУТЫ.</div>';
        document.body.appendChild(el);
        UI.ring = el;
        var stopBtn = el.querySelector("#slp-alarm-stop");
        if (stopBtn) stopBtn.addEventListener("click", onAlarmStopClick);
        el.style.opacity = "0";
        requestAnimationFrame(function () {
            requestAnimationFrame(function () { el.style.opacity = "1"; });
        });
        updateAlarmScreen();
    }

    function closeAlarmScreen() {
        if (UI.ring && UI.ring.parentNode) UI.ring.parentNode.removeChild(UI.ring);
        UI.ring = null;
        var old = document.getElementById(ALARM_SCREEN_ID);
        if (old && old.parentNode) old.parentNode.removeChild(old);
    }

    function updateAlarmScreen() {
        var el = document.getElementById(ALARM_SCREEN_ID);
        if (!el) return;
        var clock = el.querySelector("#slp-alarm-clock");
        if (clock) clock.textContent = clockText(new Date());
        var state = currentEngineState();
        var sub = el.querySelector("#slp-alarm-sub");
        if (sub && state) {
            sub.textContent = state.alarmRinging
                ? "ЗВУЧИТ МЕЛОДИЯ «" + melodyDisplayName(UI.cfg) + "» И ВИБРАЦИЯ"
                : "СИГНАЛ СТИХ — НАЖМИ «Я ВСТАЛ», ЧТОБЫ ЗАВЕРШИТЬ СОН";
        }
    }

    function onAlarm(payload) {
        stopPreviewTone();
        if (!UI.night || !document.getElementById(NIGHT_ID)) openNight();
        var night = UI.night;
        if (night) night.classList.add("slp-night--alarm");
        var status = document.getElementById("slp-night-status");
        if (status) status.textContent = "ПОДЪЁМ // БУДИЛЬНИК";
        var hint = document.getElementById("slp-night-hint");
        if (hint) {
            hint.textContent = "будильник звучит — нажми «Я ВСТАЛ»";
            hint.className = "slp-warn";
        }
        showAlarmScreen(payload || {});
        updateCardAlarmStatus(currentEngineState());
        haptic([180, 120, 180]);
        toast(payload && payload.reason === "phase" ? "БУДИЛЬНИК // ЛЁГКАЯ ФАЗА" : "БУДИЛЬНИК // ПОДЪЁМ " + (UI.cfg ? UI.cfg.wakeTime : ""));
    }

    function onAlarmStopClick() {
        var engine = engineRef();
        try {
            if (engine && typeof engine.dismissAlarm === "function") engine.dismissAlarm();
        } catch (e) {}
        closeAlarmScreen();
        haptic(20);
        if (UI.running || (engine && engine.getState && engine.getState().running)) {
            onWakeClick();
        }
    }

    function onTick(state) {
        if (!state) return;
        updateCardAlarmStatus(state);
        if (state.running && !UI.running) {
            /* Запись идёт (например, после восстановления вкладки). */
            UI.running = true;
            setBadge("ЗАПИСЬ", "live");
            var btn = document.getElementById("slp-start");
            if (btn) { btn.disabled = true; btn.textContent = "ЗАПИСЬ ИДЁТ"; }
        }
        if (UI.night && document.getElementById(NIGHT_ID)) {
            var clock = document.getElementById("slp-clock");
            if (clock) clock.textContent = clockText(new Date());
            var elapsed = document.getElementById("slp-elapsed");
            if (elapsed) {
                var min = state.elapsedMin || 0;
                elapsed.textContent = "В КРОВАТИ " + pad2(Math.floor(min / 60)) + ":" + pad2(min % 60);
            }
            var phase = document.getElementById("slp-phase");
            if (phase) phase.textContent = phaseText(state);
            var alarm = document.getElementById("slp-night-alarm");
            if (alarm) alarm.textContent = "БУДИЛЬНИК: " + alarmStatusText(state);
            var voiceLine = document.getElementById("slp-night-voice");
            if (voiceLine) {
                if (state.voiceStatus === "unavailable") voiceLine.textContent = "ЗАПИСЬ РЕЧИ НЕДОСТУПНА В ЭТОМ БРАУЗЕРЕ";
                else if (state.voiceStatus === "failed") voiceLine.textContent = "ЗАПИСЬ РЕЧИ ПРИОСТАНОВЛЕНА (СБОЙ МИКРОФОНА)";
                else voiceLine.textContent = "РЕЧЬ ВО СНЕ: " + (state.voiceCount || 0) + " " + pluralFragments(state.voiceCount || 0) +
                    (state.voiceStatus === "recording" ? " · СЛЫШУ ГОЛОС…" : "");
            }
            nightHint(state);
        }
        if (UI.ring && document.getElementById(ALARM_SCREEN_ID)) updateAlarmScreen();
    }

    function onPhase(phase, epoch) {
        var el = document.getElementById("slp-phase");
        if (el) el.textContent = "ФАЗА: " + (PHASE_LABEL[phase] || phase);
    }

    function onWakeClick() {
        var engine = engineRef();
        var report = null;
        try {
            if (engine && typeof engine.finish === "function") report = engine.finish();
        } catch (e) {
            report = null;
            showCardError("НЕ УДАЛОСЬ ЗАКРЫТЬ СЕССИЮ. ДАННЫЕ СОХРАНЕНЫ ЛОКАЛЬНО.");
        }
        UI.running = false;
        setBadge("ГОТОВ", "");
        closeAlarmScreen();
        var btn = document.getElementById("slp-start");
        if (btn) { btn.disabled = false; btn.textContent = "ЛЕЧЬ СПАТЬ"; }
        closeNightOnly();
        haptic(16);
        if (!report || !report.durationMin) {
            report = buildFallbackReport();
        }
        renderStats();
        showReport(report);
    }

    function buildFallbackReport() {
        var now = new Date();
        var cfg = UI.cfg || readCfg();
        var win = cfg.smart
            ? { start: hhmmBefore(cfg.wakeTime, cfg.windowMin), end: cfg.wakeTime }
            : { start: cfg.wakeTime, end: cfg.wakeTime };
        return {
            startedAt: new Date(now.getTime() - 60 * 60000).toISOString(),
            endedAt: now.toISOString(),
            durationMin: 60,
            deepPct: 0, lightPct: 100, remPct: 0, wakePct: 0,
            recoveryScore: null,
            alarmWindow: win,
            alarmMeta: { wakeTime: cfg.wakeTime, smart: !!cfg.smart, windowMin: cfg.windowMin, melody: cfg.melody },
            epochs: []
        };
    }

    /* ------------------------------------------------------------------ */
    /* Статистика в карточке (всегда заполнена, нули до первой ночи)       */
    /* ------------------------------------------------------------------ */

    function statPhaseRow(label, pct, color) {
        var value = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
        return '<div class="slp-stat-row">' +
            '<i class="slp-swatch" style="background:' + color + '"></i>' +
            '<span class="slp-stat-name">' + label + '</span>' +
            '<span class="slp-stat-bar"><i style="width:' + value + '%;background:' + color + '"></i></span>' +
            '<b class="slp-stat-val">' + value + '%</b>' +
            '</div>';
    }

    function readStatsFallback() {
        try {
            var engine = engineRef();
            if (engine && typeof engine.getStats === "function") return engine.getStats();
            var raw = localStorage.getItem("synapse_sleep_stats_v1");
            if (!raw) return { sessions: 0, last: null };
            var s = JSON.parse(raw);
            return {
                sessions: Number(s && s.sessions) || 0,
                last: s && s.last && typeof s.last === "object" ? s.last : null
            };
        } catch (e) {
            return { sessions: 0, last: null };
        }
    }

    function renderStats() {
        var stats = readStatsFallback();
        var last = stats.last;
        var sessions = Number(stats.sessions) || 0;
        var dur = last ? Math.max(0, Number(last.durationMin) || 0) : 0;

        var durEl = document.getElementById("slp-stats-dur");
        if (durEl) durEl.textContent = fmtDuration(dur);
        var cntEl = document.getElementById("slp-stats-count");
        if (cntEl) cntEl.textContent = sessions + " " + pluralSessions(sessions);
        var subEl = document.getElementById("slp-stats-sub");
        if (subEl) {
            if (last && last.startedAt) {
                var d = new Date(last.startedAt);
                var dateTxt = isNaN(d.getTime()) ? "" : (pad2(d.getDate()) + "." + pad2(d.getMonth() + 1) + " НОЧЬ");
                subEl.textContent = dateTxt
                    ? "ЭВРИСТИКА ПО ШУМУ И ДВИЖЕНИЮ · " + dateTxt
                    : "ЭВРИСТИКА ПО ШУМУ И ДВИЖЕНИЮ";
            } else {
                subEl.textContent = "ПОКА НЕТ ЗАПИСЕЙ — ПОЯВЯТСЯ ПОСЛЕ ПЕРВОЙ НОЧИ";
            }
        }
        var pcts = document.getElementById("slp-stats-pcts");
        if (pcts) {
            pcts.innerHTML =
                statPhaseRow("ГЛУБОКИЙ", last ? last.deepPct : 0, PHASE_COLOR.DEEP) +
                statPhaseRow("ЛЁГКИЙ", last ? last.lightPct : 0, PHASE_COLOR.LIGHT) +
                statPhaseRow("REM", last ? last.remPct : 0, PHASE_COLOR.REM) +
                statPhaseRow("БОДРСТВОВАНИЕ", last ? last.wakePct : 0, PHASE_COLOR.WAKE);
        }
        var hypno = document.getElementById("slp-stats-hypno");
        if (hypno) hypno.innerHTML = hypnogramSvg(last && Array.isArray(last.epochs) ? last.epochs : []);
    }

    /* ------------------------------------------------------------------ */
    /* Речь во сне: список, воспроизведение, удаление                      */
    /* ------------------------------------------------------------------ */

    function speechItemHtml(item) {
        var created = item && item.createdAt ? new Date(item.createdAt) : null;
        var time = created && !isNaN(created.getTime()) ? hhmm(created) : "--:--";
        var dur = fmtSeconds(item ? item.durationMs : 0);
        var textHtml;
        if (item && item.text) {
            textHtml = '<div class="slp-sp-text">«' + esc(item.text) + '»' +
                '<span class="slp-sp-tag">РАСПОЗНАНО НА УСТРОЙСТВЕ</span></div>';
        } else {
            textHtml = '<div class="slp-sp-text slp-sp-text--raw">ФРАГМЕНТ РЕЧИ, ПРОСЛУШАЙ</div>';
        }
        var id = item && item.id != null ? String(item.id) : "";
        return '<div class="slp-sp-item" data-sp-id="' + esc(id) + '">' +
            '<div class="slp-sp-main">' +
            '  <div class="slp-sp-meta"><b>' + esc(time) + '</b><span>' + esc(dur) + '</span></div>' +
            '  ' + textHtml +
            '</div>' +
            '<button class="slp-sp-play" data-sp-play="' + esc(id) + '" type="button" aria-label="Воспроизвести">▶</button>' +
            '<button class="slp-sp-del" data-sp-del="' + esc(id) + '" type="button" aria-label="Удалить">✕</button>' +
            '</div>';
    }

    function renderSpeechList(container, items, emptyText) {
        if (!container) return;
        var list = Array.isArray(items) ? items : [];
        if (!list.length) {
            container.innerHTML = '<div class="slp-sp-empty">' + esc(emptyText || "ПОКА НЕТ ЗАПИСАННОЙ РЕЧИ") + '</div>';
            return;
        }
        var html = "";
        for (var i = 0; i < list.length; i++) html += speechItemHtml(list[i]);
        container.innerHTML = html;
    }

    function loadSpeech() {
        var store = sb().SleepVoiceStore;
        if (!store || typeof store.list !== "function") return Promise.resolve([]);
        try {
            return Promise.resolve(store.list()).catch(function () { return []; });
        } catch (e) {
            return Promise.resolve([]);
        }
    }

    function refreshSpeechCard() {
        var listEl = document.getElementById("slp-speech-list-card");
        var countEl = document.getElementById("slp-speech-count-card");
        if (!listEl) return Promise.resolve();
        if (Array.isArray(UI.demoSpeech)) {
            UI.speechCardItems = UI.demoSpeech;
            renderSpeechList(listEl, UI.speechCardItems, "ПОКА НЕТ ЗАПИСАННОЙ РЕЧИ");
            if (countEl) countEl.textContent = UI.speechCardItems.length + " " + pluralFragments(UI.speechCardItems.length);
            return Promise.resolve();
        }
        return loadSpeech().then(function (items) {
            UI.speechCardItems = items;
            renderSpeechList(listEl, items, "ПОКА НЕТ ЗАПИСАННОЙ РЕЧИ");
            if (countEl) countEl.textContent = items.length + " " + pluralFragments(items.length);
        });
    }

    function stopPlayer() {
        if (!UI.player) return;
        try { UI.player.audio.pause(); } catch (e) {}
        try { URL.revokeObjectURL(UI.player.url); } catch (e) {}
        if (UI.player.btn) UI.player.btn.textContent = "▶";
        UI.player = null;
    }

    function togglePlay(item, btn) {
        if (!item) return;
        if (UI.player && String(UI.player.id) === String(item.id)) {
            var cur = UI.player.audio;
            if (cur.paused) {
                var rp = cur.play();
                if (rp && rp.then) rp.then(function () { if (btn) btn.textContent = "❚❚"; }).catch(function () {});
                else if (btn) btn.textContent = "❚❚";
            } else {
                cur.pause();
                if (btn) btn.textContent = "▶";
            }
            return;
        }
        stopPlayer();
        if (!item.blob) {
            var engine = engineRef();
            var ok = false;
            try { if (engine && typeof engine.playTestTone === "function") ok = engine.playTestTone(); } catch (e) {}
            if (btn) {
                btn.textContent = "■";
                setTimeout(function () { if (btn) btn.textContent = "▶"; }, 1800);
            }
            if (!ok) toast("ДЕМО-ФРАГМЕНТ: ЗВУК НЕДОСТУПЕН");
            return;
        }
        var url = null;
        var au = null;
        try {
            url = URL.createObjectURL(item.blob);
            au = new Audio(url);
        } catch (e) {
            toast("НЕ УДАЛОСЬ ВОСПРОИЗВЕСТИ ФРАГМЕНТ");
            if (url) { try { URL.revokeObjectURL(url); } catch (e2) {} }
            return;
        }
        UI.player = { id: item.id, audio: au, url: url, btn: btn };
        au.onended = function () {
            if (btn) btn.textContent = "▶";
            if (UI.player && UI.player.audio === au) {
                try { URL.revokeObjectURL(url); } catch (e) {}
                UI.player = null;
            }
        };
        au.onerror = function () {
            toast("НЕ УДАЛОСЬ ВОСПРОИЗВЕСТИ ФРАГМЕНТ");
            if (UI.player && UI.player.audio === au) {
                try { URL.revokeObjectURL(url); } catch (e) {}
                UI.player = null;
            }
        };
        var p = au.play();
        if (p && p.then) {
            p.then(function () { if (btn) btn.textContent = "❚❚"; }).catch(function () {
                if (btn) btn.textContent = "▶";
            });
        } else if (btn) {
            btn.textContent = "❚❚";
        }
    }

    function onSpeechListClick(ev, root, scope) {
        var target = ev.target;
        var btn = null;
        while (target && target !== root) {
            if (target.getAttribute && (target.getAttribute("data-sp-play") != null || target.getAttribute("data-sp-del") != null)) {
                btn = target;
                break;
            }
            target = target.parentNode;
        }
        if (!btn) return;
        var playId = btn.getAttribute("data-sp-play");
        var delId = btn.getAttribute("data-sp-del");
        var items = scope === "report" ? UI.reportSpeechItems : UI.speechCardItems;
        var id = playId != null ? playId : delId;
        var item = null;
        for (var i = 0; i < items.length; i++) {
            if (String(items[i].id) === String(id)) { item = items[i]; break; }
        }
        if (!item) return;
        if (playId != null) {
            togglePlay(item, btn);
            return;
        }
        /* Удаление */
        stopPlayer();
        if (Array.isArray(UI.demoSpeech) && item.demo) {
            UI.demoSpeech = UI.demoSpeech.filter(function (x) { return String(x.id) !== String(id); });
            if (scope === "report") {
                UI.reportSpeechItems = UI.demoSpeech.slice();
                renderSpeechList(document.getElementById("slp-speech-list"), UI.reportSpeechItems, "ПОКА НЕТ ЗАПИСАННОЙ РЕЧИ");
                updateReportSpeechCount();
            }
            refreshSpeechCard();
            toast("ФРАГМЕНТ УДАЛЁН");
            return;
        }
        var store = sb().SleepVoiceStore;
        if (store && typeof store.remove === "function") {
            Promise.resolve(store.remove(id)).then(function () {
                if (scope === "report") {
                    UI.reportSpeechItems = UI.reportSpeechItems.filter(function (x) { return String(x.id) !== String(id); });
                    renderSpeechList(document.getElementById("slp-speech-list"), UI.reportSpeechItems, "ПОКА НЕТ ЗАПИСАННОЙ РЕЧИ");
                    updateReportSpeechCount();
                }
                refreshSpeechCard();
                toast("ФРАГМЕНТ УДАЛЁН");
            });
        }
    }

    function updateReportSpeechCount() {
        var el = document.getElementById("slp-speech-count");
        if (el) el.textContent = UI.reportSpeechItems.length + " " + pluralFragments(UI.reportSpeechItems.length);
    }

    /* ------------------------------------------------------------------ */
    /* Утренний отчёт                                                      */
    /* ------------------------------------------------------------------ */

    function ringSvg(score) {
        var R = 46;
        var C = 2 * Math.PI * R;
        var value = (score == null) ? 0 : Math.max(0, Math.min(100, Number(score)));
        var dash = (C * value) / 100;
        var label = (score == null) ? "—" : String(Math.round(value));
        return '' +
            '<svg class="slp-ring" viewBox="0 0 120 120" aria-hidden="true">' +
            '  <circle cx="60" cy="60" r="' + R + '" fill="none" stroke="rgba(255,255,255,.06)" stroke-width="5"/>' +
            '  <circle cx="60" cy="60" r="' + R + '" fill="none" stroke="var(--amber, #E5B454)" stroke-width="5"' +
            '    stroke-linecap="round" stroke-dasharray="' + dash.toFixed(2) + ' ' + C.toFixed(2) + '"' +
            '    transform="rotate(-90 60 60)"/>' +
            '  <text x="60" y="64" text-anchor="middle" class="slp-ring-num">' + label + '</text>' +
            '  <text x="60" y="80" text-anchor="middle" class="slp-ring-cap">ИЗ 100</text>' +
            '</svg>';
    }

    function hypnogramSvg(epochs) {
        var list = Array.isArray(epochs) ? epochs : [];
        var W = 360, H = 138;
        var left = 32, right = 6, top = 8, rowH = 24, barH = 9;
        var innerW = W - left - right;
        var n = list.length || 1;
        var rows = [
            { p: "WAKE", label: "БОДР", color: PHASE_COLOR.WAKE },
            { p: "REM", label: "REM", color: PHASE_COLOR.REM },
            { p: "LIGHT", label: "ЛЕГК", color: PHASE_COLOR.LIGHT },
            { p: "DEEP", label: "ГЛУБ", color: PHASE_COLOR.DEEP }
        ];
        var out = [];
        for (var r = 0; r < rows.length; r++) {
            var row = rows[r];
            var y = top + r * rowH;
            out.push('<text x="0" y="' + (y + barH) + '" class="slp-hy-label">' + row.label + '</text>');
            out.push('<rect x="' + left + '" y="' + y + '" width="' + innerW + '" height="' + barH +
                '" rx="2" fill="rgba(255,255,255,.035)"/>');
            var runStart = -1;
            for (var i = 0; i <= list.length; i++) {
                var on = i < list.length && list[i] && list[i].phase === row.p;
                if (on && runStart < 0) runStart = i;
                if (!on && runStart >= 0) {
                    var x = left + (runStart / n) * innerW;
                    var w = Math.max(1, ((i - runStart) / n) * innerW);
                    var edge = row.p === "WAKE"
                        ? ' stroke="#5c5449" stroke-width="0.8"'
                        : "";
                    out.push('<rect x="' + x.toFixed(2) + '" y="' + y + '" width="' + w.toFixed(2) +
                        '" height="' + barH + '" rx="2" fill="' + row.color + '"' + edge + '/>');
                    runStart = -1;
                }
            }
        }
        if (!list.length) {
            out.push('<text x="' + (left + innerW / 2) + '" y="' + (top + 2 * rowH + barH + 4) +
                '" text-anchor="middle" class="slp-hy-empty">НЕТ ДАННЫХ</text>');
        }
        var startDate = null;
        try { startDate = list.length ? new Date(list[0].ts) : null; } catch (e) {}
        if (startDate && !isNaN(startDate.getTime())) {
            var spanMs = n * 5 * 60000;
            var mid = new Date(startDate.getTime() + spanMs / 2);
            var end = new Date(startDate.getTime() + spanMs);
            var baseY = top + rows.length * rowH + 12;
            out.push('<text x="' + left + '" y="' + baseY + '" class="slp-hy-time">' + hhmm(startDate) + '</text>');
            out.push('<text x="' + (left + innerW / 2) + '" y="' + baseY + '" text-anchor="middle" class="slp-hy-time">' + hhmm(mid) + '</text>');
            out.push('<text x="' + (left + innerW) + '" y="' + baseY + '" text-anchor="end" class="slp-hy-time">' + hhmm(end) + '</text>');
        }
        return '<svg class="slp-hypno-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Гипнограмма ночи">' +
            out.join("") + '</svg>';
    }

    function pctRow(label, pct, color, minutes) {
        return '<div class="slp-pct-row">' +
            '<i class="slp-swatch" style="background:' + color + '"></i>' +
            '<span class="slp-pct-name">' + label + '</span>' +
            '<b class="slp-pct-val">' + (pct == null ? "—" : Math.round(pct) + "%") + '</b>' +
            '<span class="slp-pct-min">' + (minutes == null ? "" : minutes + " МИН") + '</span>' +
            '</div>';
    }

    function loadReportSpeech(report) {
        if (report && Array.isArray(report.speech)) return Promise.resolve(report.speech.slice());
        return loadSpeech().then(function (items) {
            var start = report ? Date.parse(report.startedAt) : NaN;
            var end = report ? Date.parse(report.endedAt) : NaN;
            if (!isFinite(start) || !isFinite(end)) return items.slice(-5);
            return items.filter(function (it) {
                var t = Date.parse(it && it.createdAt);
                return isFinite(t) && t >= start - 60000 && t <= end + 60000;
            });
        });
    }

    function reportAlarmSubtitle(report) {
        var win = report && report.alarmWindow ? report.alarmWindow : null;
        var meta = report && report.alarmMeta ? report.alarmMeta : null;
        var wake = meta && meta.wakeTime ? meta.wakeTime : (win ? win.end : (UI.cfg ? UI.cfg.wakeTime : "07:00"));
        var smart = meta ? !!meta.smart : !!(win && win.start !== win.end);
        var label = "ПОДЪЁМ " + wake;
        if (smart && win && win.start !== win.end) {
            label += " · УМНЫЙ БУДИЛЬНИК (ОКНО " + win.start + "–" + win.end + ")";
        } else {
            label += " · БУДИЛЬНИК ТОЧНО ВО ВРЕМЯ";
        }
        return label;
    }

    function showReport(report) {
        closeReportOnly();
        stopPlayer();
        UI.reportData = report || {};
        UI.reportSpeechItems = [];

        var score = report.recoveryScore;
        var dur = Math.max(1, Number(report.durationMin) || 0);
        var deepMin = Math.round(dur * (Number(report.deepPct) || 0) / 100);
        var lightMin = Math.round(dur * (Number(report.lightPct) || 0) / 100);
        var remMin = Math.round(dur * (Number(report.remPct) || 0) / 100);
        var wakeMin = Math.round(dur * (Number(report.wakePct) || 0) / 100);

        var el = document.createElement("div");
        el.className = "slp-report";
        el.id = REPORT_ID;
        el.innerHTML = '' +
            '<div class="slp-report-inner">' +
            '  <div class="slp-rhead">' +
            '    <span class="slp-title">УТРО <em>//</em> ОТЧЁТ О СНЕ</span>' +
            '    <button class="slp-close" id="slp-close" type="button">ЗАКРЫТЬ</button>' +
            '  </div>' +
            '  <div class="slp-rsub">' + esc(reportAlarmSubtitle(report)) + ' · ЭВРИСТИКА ПО ШУМУ И ДВИЖЕНИЮ</div>' +
            '  <div class="slp-rhero">' +
            '    <div class="slp-duration">' +
            '      <div class="slp-dur-label">ДЛИТЕЛЬНОСТЬ</div>' +
            '      <div class="slp-dur-value">' + fmtDuration(dur) + '</div>' +
            '      <div class="slp-dur-hint">' + (score == null ? "МАЛО ДАННЫХ ДЛЯ ОЦЕНКИ" : "НЕ МЕДИЦИНСКИЙ ДИАГНОЗ") + '</div>' +
            '    </div>' +
            '    <div class="slp-ring-wrap">' + ringSvg(score) +
            '      <div class="slp-ring-label">ВОССТАНОВЛЕНИЕ</div>' +
            '    </div>' +
            '  </div>' +
            '  <div class="slp-pcts">' +
            pctRow("ГЛУБОКИЙ", report.deepPct, PHASE_COLOR.DEEP, deepMin) +
            pctRow("ЛЁГКИЙ", report.lightPct, PHASE_COLOR.LIGHT, lightMin) +
            pctRow("REM", report.remPct, PHASE_COLOR.REM, remMin) +
            pctRow("БОДРСТВОВАНИЕ", report.wakePct, PHASE_COLOR.WAKE, wakeMin) +
            '  </div>' +
            '  <div class="slp-hypno">' +
            '    <div class="slp-hypno-head"><span>ГИПНОГРАММА</span><span>ПО ЭПОХАМ 5 МИН</span></div>' +
            hypnogramSvg(report.epochs) +
            '  </div>' +
            '  <div class="slp-speech" id="slp-speech">' +
            '    <div class="slp-hypno-head"><span>РЕЧЬ ВО СНЕ</span><span id="slp-speech-count">0 ФРАГМЕНТОВ</span></div>' +
            '    <div class="slp-sp-note">КОРОТКИЕ ФРАГМЕНТЫ, ЗАПИСАННЫЕ ПО ГРОМКОСТИ. ХРАНЯТСЯ ТОЛЬКО НА ЭТОМ УСТРОЙСТВЕ.</div>' +
            '    <div class="slp-speech-list" id="slp-speech-list"></div>' +
            '  </div>' +
            '  <button class="slp-save" id="slp-save" type="button">СОХРАНИТЬ</button>' +
            '  <div class="slp-save-note" id="slp-save-note">ШУМ И ДВИЖЕНИЕ. НЕ МЕДИЦИНСКИЙ ДИАГНОЗ. АУДИО НА СЕРВЕР НЕ ОТПРАВЛЯЕТСЯ.</div>' +
            '</div>';

        document.body.appendChild(el);
        UI.report = el;
        el.style.opacity = "0";
        requestAnimationFrame(function () {
            requestAnimationFrame(function () { el.style.opacity = "1"; });
        });

        var close = el.querySelector("#slp-close");
        if (close) close.addEventListener("click", closeReportOnly);
        var save = el.querySelector("#slp-save");
        if (save) save.addEventListener("click", function () { saveReport(report); });
        el.addEventListener("click", function (ev) { onSpeechListClick(ev, el, "report"); });

        loadReportSpeech(report).then(function (items) {
            if (UI.report !== el) return;
            UI.reportSpeechItems = items;
            renderSpeechList(document.getElementById("slp-speech-list"), items, "ЭТОЙ НОЧЬЮ ФРАГМЕНТОВ РЕЧИ НЕ ЗАПИСАНО");
            updateReportSpeechCount();
        });
    }

    function closeReportOnly() {
        stopPlayer();
        if (UI.report && UI.report.parentNode) UI.report.parentNode.removeChild(UI.report);
        UI.report = null;
        var old = document.getElementById(REPORT_ID);
        if (old && old.parentNode) old.parentNode.removeChild(old);
    }

    function saveReport(report) {
        var btn = document.getElementById("slp-save");
        var note = document.getElementById("slp-save-note");
        if (btn && btn.disabled) return;

        var payloadEpochs = (report.epochs || []).slice(-300).map(function (e) {
            return {
                ts: e.ts,
                phase: e.phase,
                noiseMean: e.noiseMean == null ? 0 : Number(e.noiseMean),
                motionStd: e.motionStd == null ? null : Number(e.motionStd)
            };
        });
        var win = report.alarmWindow || { start: "07:00", end: "07:00" };
        var body = {
            started_at: report.startedAt,
            ended_at: report.endedAt,
            duration_min: Math.max(1, Math.round(Number(report.durationMin) || 1)),
            deep_pct: Number(report.deepPct) || 0,
            light_pct: Number(report.lightPct) || 0,
            rem_pct: Number(report.remPct) || 0,
            wake_pct: Number(report.wakePct) || 0,
            recovery_score: report.recoveryScore == null ? null : Math.round(Number(report.recoveryScore)),
            alarm_start: win.start,
            alarm_end: win.end,
            epochs: payloadEpochs
        };

        if (btn) { btn.disabled = true; btn.textContent = "СОХРАНЯЮ…"; }
        if (note) { note.className = "slp-save-note"; note.textContent = "ОТПРАВЛЯЮ СЕССИЮ НА СЕРВЕР…"; }

        var fallback = { ok: false, status: 0, data: null, reason: "no_api" };
        var call;
        try {
            call = (typeof sb().apiFetch === "function")
                ? sb().apiFetch("/api/health/sleep-sessions", { method: "POST", body: body })
                : Promise.resolve(fallback);
        } catch (e) {
            call = Promise.resolve(fallback);
        }

        Promise.resolve(call).then(function (res) {
            if (res && res.ok) {
                if (btn) { btn.textContent = "СОХРАНЕНО"; btn.disabled = true; }
                if (note) { note.textContent = "СЕССИЯ СОХРАНЕНА"; note.className = "slp-save-note slp-save-note--ok"; }
                try {
                    sb().dispatchEvent(new CustomEvent("synapse:xp", {
                        detail: { pillar: "body", amount: XP_AMOUNT, label: XP_LABEL }
                    }));
                } catch (e) {}
                toast("СЕССИЯ СОХРАНЕНА // +" + XP_AMOUNT + " XP");
                haptic(20);
            } else {
                if (btn) { btn.disabled = false; btn.textContent = "ПОВТОРИТЬ"; }
                if (note) {
                    note.textContent = "НЕ СОХРАНИЛОСЬ: СЕРВЕР НЕДОСТУПЕН. ДАННЫЕ ОСТАЛИСЬ В ПРИЛОЖЕНИИ.";
                    note.className = "slp-save-note slp-save-note--bad";
                }
            }
        }).catch(function () {
            if (btn) { btn.disabled = false; btn.textContent = "ПОВТОРИТЬ"; }
            if (note) {
                note.textContent = "НЕ СОХРАНИЛОСЬ: СЕТЬ. ПОПРОБУЙ ЕЩЁ РАЗ.";
                note.className = "slp-save-note slp-save-note--bad";
            }
        });
    }

    /* ------------------------------------------------------------------ */
    /* Демо                                                                */
    /* ------------------------------------------------------------------ */

    function demoEpochs() {
        var end = new Date();
        end.setHours(7, 12, 0, 0);
        if (end.getTime() > Date.now()) end.setDate(end.getDate() - 1);
        var start = new Date(end.getTime() - 432 * 60000);
        var seq = [];
        function add(p, n) { for (var i = 0; i < n; i++) seq.push(p); }

        add("LIGHT", 10);
        var deepByCycle = [4, 4, 3, 3, 2, 3];
        for (var c = 0; c < 6; c++) {
            add("DEEP", deepByCycle[c]);
            add("LIGHT", 2);
            add("REM", 3);
            add("LIGHT", 1);
        }
        var wakeAt = [15, 33, 52, 68];
        for (var w = wakeAt.length - 1; w >= 0; w--) {
            seq.splice(wakeAt[w], 0, "WAKE");
        }
        /* Добираем лёгкий сон до 87 эпох (7 ч 15 мин): глубокий 22%, REM 21%. */
        add("LIGHT", 18);

        var epochs = [];
        for (var i = 0; i < seq.length; i++) {
            var ts = new Date(start.getTime() + i * 5 * 60000).toISOString();
            var phase = seq[i];
            var noiseMean = phase === "DEEP" ? 0.022 : (phase === "REM" ? 0.038 : (phase === "WAKE" ? 0.11 : 0.05));
            var noisePeak = phase === "REM" ? 0.13 : (phase === "WAKE" ? 0.55 : noiseMean * 1.6);
            var motionStd = phase === "WAKE" ? 0.58 : (phase === "DEEP" ? 0.018 : (phase === "REM" ? 0.045 : 0.075));
            epochs.push({
                ts: ts,
                phase: phase,
                noiseMean: Math.round(noiseMean * 1000) / 1000,
                noisePeak: Math.round(noisePeak * 1000) / 1000,
                motionStd: Math.round(motionStd * 1000) / 1000,
                stillRatio: phase === "WAKE" ? 0.62 : 0.94
            });
        }
        return { start: start, end: end, epochs: epochs };
    }

    function buildDemoReport() {
        var d = demoEpochs();
        var engine = engineRef();
        var win = { start: "06:45", end: "07:00" };
        var meta = { wakeTime: "07:00", smart: true, windowMin: 15, melody: "chime" };
        if (engine && typeof engine.reportFromEpochs === "function") {
            return engine.reportFromEpochs(
                d.epochs, d.start.toISOString(), d.end.toISOString(),
                win, meta
            );
        }
        /* Фолбэк, если движок не загрузился. */
        var counts = { DEEP: 0, LIGHT: 0, REM: 0, WAKE: 0 };
        d.epochs.forEach(function (e) { counts[e.phase]++; });
        var total = d.epochs.length;
        var pct = function (n) { return Math.round((n / total) * 1000) / 10; };
        return {
            startedAt: d.start.toISOString(),
            endedAt: d.end.toISOString(),
            durationMin: 432,
            deepPct: pct(counts.DEEP),
            lightPct: pct(counts.LIGHT),
            remPct: pct(counts.REM),
            wakePct: pct(counts.WAKE),
            recoveryScore: null,
            alarmWindow: win,
            alarmMeta: meta,
            epochs: d.epochs
        };
    }

    function buildDemoSpeech(report) {
        var end = Date.parse(report.endedAt);
        if (!isFinite(end)) end = Date.now();
        return [
            {
                id: "demo-1",
                createdAt: new Date(end - 3 * 3600000 - 47 * 60000).toISOString(),
                durationMs: 9400,
                mime: "audio/webm",
                size: 0,
                text: "Ещё пять минут, пожалуйста…",
                textSource: "device",
                demo: true
            },
            {
                id: "demo-2",
                createdAt: new Date(end - 1 * 3600000 - 12 * 60000).toISOString(),
                durationMs: 11200,
                mime: "audio/webm",
                size: 0,
                text: null,
                textSource: null,
                demo: true
            }
        ];
    }

    function demo() {
        ensureCss();
        var report = buildDemoReport();
        report.speech = buildDemoSpeech(report);
        UI.demoSpeech = report.speech;
        renderStats();
        refreshSpeechCard();
        showReport(report);
        try { document.title = "sleep-demo"; } catch (e) {}
        return report;
    }

    function ringDemo(reason) {
        ensureCss();
        var cfg = UI.cfg || readCfg();
        showAlarmScreen({ reason: reason || "phase", phase: "LIGHT", wakeTime: cfg.wakeTime });
        var engine = engineRef();
        if (engine && typeof engine.playPreview === "function") {
            try { engine.playPreview(currentMelodySpec(), 5000); } catch (e) {}
        }
        return true;
    }

    function maybeDemo() {
        var isDemo = false;
        try {
            var q = new URLSearchParams(location.search);
            isDemo = q.get("demo") === "sleep";
        } catch (e) {}
        if (!isDemo) return;
        if (UI.report) return;
        try { demo(); } catch (e) {}
    }

    /* ------------------------------------------------------------------ */
    /* Монтирование                                                        */
    /* ------------------------------------------------------------------ */

    function mount() {
        ensureCss();
        UI.engine = engineRef();
        readCfg();
        UI.alarmOn = !!UI.cfg.smart;

        if (document.getElementById(ROOT_ID)) {
            UI.mounted = true;
            applyCfgToCard();
            renderStats();
            maybeDemo();
            return true;
        }
        var slot = document.getElementById(SLOT_ID);
        if (!slot) return false;

        var root = document.createElement("div");
        root.id = ROOT_ID;
        root.className = "slp-card";
        root.innerHTML = cardHtml();
        slot.appendChild(root);
        bindCard(root);
        applyCfgToCard();
        renderStats();
        refreshSpeechCard();
        loadCustomMelody().then(function (rec) {
            if (!rec && UI.cfg && UI.cfg.melody === "custom" && !UI.running) {
                UI.cfg.melody = "chime";
                writeCfg(UI.cfg);
                applyCfgToCard();
            } else {
                updateMelodyCurrent();
            }
        }).catch(function () {});

        if (UI.engine && UI.engine.isSupported && !UI.engine.isSupported()) {
            var note = document.getElementById("slp-note");
            if (note) note.textContent = "МИКРОФОН НЕДОСТУПЕН В ЭТОМ БРАУЗЕРЕ. НАЖМИ «ПРОВЕРИТЬ ДОСТУП К МИКРОФОНУ» — ПОКАЖУ ПРИЧИНУ.";
        }

        UI.mounted = true;
        if (UI.retryOnMount) {
            clearInterval(UI.retryOnMount);
            UI.retryOnMount = null;
        }
        pullServerConfig();
        maybeDemo();
        return true;
    }

    function init() {
        if (mount()) {
            watchSlots();
            return;
        }
        UI.retryOnMount = setInterval(function () {
            if (mount()) {
                clearInterval(UI.retryOnMount);
                UI.retryOnMount = null;
                watchSlots();
            }
        }, 1500);
        /* Даже без слота демо должно открыться (превью-харнесс). */
        setTimeout(function () {
            if (!UI.mounted) maybeDemo();
        }, 900);
    }

    /* health2 перерисовывает #view-health и может снести слот вместе с карточкой.
       Слот пересоздаётся отдельным скриптом index.html, поэтому просто
       возвращаем карточку на место — без повторной инициализации состояния. */
    function watchSlots() {
        if (UI.slotWatch) return;
        UI.slotWatch = setInterval(function () {
            if (document.getElementById(ROOT_ID)) return;
            if (!document.getElementById(SLOT_ID)) return;
            UI.mounted = false;
            mount();
        }, 1600);
    }

    function closeAll() {
        stopPlayer();
        stopPreviewTone();
        closeNightOnly();
        closeReportOnly();
        closeAlarmScreen();
        if (UI.modal) UI.modal.hidden = true;
    }

    /* Движок останавливается на pagehide, а страница может вернуться из
       bfcache — карточка не должна врать «ЗАПИСЬ» при остановленном трекере. */
    function onPageshow() {
        try {
            var state = currentEngineState();
            if (!state || state.running || !UI.running) return;
            UI.running = false;
            closeAll();
            var btn = document.getElementById("slp-start");
            if (btn) { btn.disabled = false; btn.textContent = "ЛЕЧЬ СПАТЬ"; }
            setBadge("ГОТОВ", "");
            renderStats();
        } catch (e) {}
    }

    window.SleepTrackerUI = {
        mount: mount,
        open: openNight,
        openAlarmSettings: openAlarmSettings,
        close: closeAll,
        __demo: demo,
        __ringDemo: ringDemo,
        isMounted: function () { return UI.mounted; }
    };

    try {
        window.__MODULES = window.__MODULES || {};
        window.__MODULES["features/sleep/sleep_ui"] = true;
    } catch (e) {}

    try {
        window.addEventListener("pageshow", onPageshow);
    } catch (e3) {}

    try {
        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", init);
        } else {
            init();
        }
    } catch (e2) {}
})();
