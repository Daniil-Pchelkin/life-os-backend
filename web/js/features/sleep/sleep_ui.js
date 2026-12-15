/* ============================================================================
   SLEEP_UI.JS — карточка «СОН // ТРЕКЕР», ночной режим и утренний отчёт.
   ----------------------------------------------------------------------------
   Монтируется в <div id="hardware-health-slot"> (раздел «Здоровье»).
   Своя разметка — внутри <div id="slp-card">; чужой слот не перезаписываем.

   Публичный API: window.SleepTrackerUI
     mount()        — вставить карточку, если слот уже есть
     open()         — открыть ночной режим
     __demo()       — утренний отчёт с синтетической ночью (без микрофона)
     close()        — закрыть все оверлеи

   Демо-режим: ?demo=sleep (или вызов __demo()).
   ============================================================================ */
(function () {
    "use strict";

    var SLOT_ID = "hardware-health-slot";
    var ROOT_ID = "slp-card";
    var NIGHT_ID = "slp-night";
    var REPORT_ID = "slp-report";
    var XP_LABEL = "СОН";
    var XP_AMOUNT = 30;
    var LS_ALARM_ON = "synapse_sleep_alarm_on_v1";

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
            '<div class="slp-alarm-head">' +
            '  <label class="slp-switch">' +
            '    <input id="slp-alarm-on" type="checkbox" checked>' +
            '    <span class="slp-switch-ui" aria-hidden="true"></span>' +
            '    <span class="slp-switch-label">УМНЫЙ БУДИЛЬНИК</span>' +
            '  </label>' +
            '  <span class="slp-alarm-state" id="slp-alarm-status">ВКЛЮЧЁН</span>' +
            '</div>' +
            '<div class="slp-times">' +
            '  <label class="slp-field"><span>ОКНО БУДИЛЬНИКА · С</span>' +
            '    <input id="slp-alarm-start" class="slp-input" type="time" value="07:00"></label>' +
            '  <label class="slp-field"><span>ДО</span>' +
            '    <input id="slp-alarm-end" class="slp-input" type="time" value="07:20"></label>' +
            '</div>' +
            '<button id="slp-start" class="slp-btn" type="button">ЛЕЧЬ СПАТЬ</button>' +
            '<div class="slp-tools">' +
            '  <button id="slp-mic-check" class="slp-tool" type="button">ПРОВЕРИТЬ ДОСТУП К МИКРОФОНУ</button>' +
            '  <button id="slp-test-sound" class="slp-tool" type="button">ПРОВЕРИТЬ ЗВУК БУДИЛЬНИКА</button>' +
            '</div>' +
            '<div class="slp-mic-diag" id="slp-mic-diag" hidden></div>' +
            '<div class="slp-note" id="slp-note">ГРОМКОСТЬ И ДВИЖЕНИЕ — НА УСТРОЙСТВЕ. КОРОТКИЕ ФРАГМЕНТЫ РЕЧИ ХРАНЯТСЯ ТОЛЬКО ЛОКАЛЬНО И НА СЕРВЕР НЕ УХОДЯТ.</div>' +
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

        var alarmChk = root.querySelector("#slp-alarm-on");
        if (alarmChk) {
            alarmChk.checked = UI.alarmOn;
            alarmChk.addEventListener("change", function () {
                UI.alarmOn = !!alarmChk.checked;
                writeAlarmOn(UI.alarmOn);
                var engine = engineRef();
                if (engine && typeof engine.setAlarmEnabled === "function") {
                    try { engine.setAlarmEnabled(UI.alarmOn); } catch (e) {}
                }
                updateCardAlarmStatus();
                haptic(10);
            });
        }

        root.addEventListener("click", function (ev) { onSpeechListClick(ev, root, "card"); });
    }

    function readAlarmWindow() {
        var a = document.getElementById("slp-alarm-start");
        var b = document.getElementById("slp-alarm-end");
        var start = a ? String(a.value || "").trim() : "07:00";
        var end = b ? String(b.value || "").trim() : "07:20";
        var re = /^([01]\d|2[0-3]):[0-5]\d$/;
        if (!re.test(start) || !re.test(end) || start === end) return null;
        return { start: start, end: end };
    }

    function onStartClick() {
        var engine = engineRef();
        if (!engine) { showCardError("ТРЕКЕР НЕ ЗАГРУЗИЛСЯ. ПЕРЕЗАПУСТИ ПРИЛОЖЕНИЕ."); return; }

        var win = readAlarmWindow();
        if (!win) { showCardError("ПРОВЕРЬ ОКНО БУДИЛЬНИКА: ФОРМАТ ЧЧ:ММ, НАЧАЛО И КОНЕЦ РАЗНЫЕ."); return; }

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

        engine.start({
            alarmWindow: win,
            alarmEnabled: UI.alarmOn,
            onTick: function (state) { onTick(state); },
            onPhase: function (phase, epoch) { onPhase(phase, epoch); },
            onAlarm: function (payload) { onAlarm(payload); },
            onVoice: function () { refreshSpeechCard(); },
            onError: function (err) {
                try { toast("ТРЕКЕР: " + (err && err.message ? err.message : "ОШИБКА")); } catch (e) {}
            }
        }).then(function () {
            UI.running = true;
            setBadge(UI.alarmOn ? "ЗАПИСЬ" : "ЗАПИСЬ", "live");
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
        if (code === "bad_window") return "ПРОВЕРЬ ОКНО БУДИЛЬНИКА: НАЧАЛО И КОНЕЦ В ФОРМАТЕ ЧЧ:ММ.";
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
        html += diagLine(!!inf.hasSpeechRecognition, "Распознавание речи на устройстве", inf.hasSpeechRecognition ? "ДОСТУПНО" : "НЕДОСТУПНО");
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
            if (engine && typeof engine.playTestTone === "function") ok = engine.playTestTone();
        } catch (e) { ok = false; }
        if (ok) {
            toast("ЗВУК БУДИЛЬНИКА // ПРОВЕРКА");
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
            '<div class="slp-night-cap">приложение должно оставаться открытым: в фоне система может остановить запись' +
            '  <b id="slp-night-hint"></b></div>';

        document.body.appendChild(el);
        UI.night = el;

        el.style.opacity = "0";
        requestAnimationFrame(function () {
            requestAnimationFrame(function () { el.style.opacity = "1"; });
        });

        var wakeBtn = el.querySelector("#slp-wake");
        if (wakeBtn) wakeBtn.addEventListener("click", onWakeClick);

        var state = UI.engine && UI.engine.getState ? UI.engine.getState() : null;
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
        } else if (state && state.motionStatus === "unavailable") {
            hint.textContent = "датчик движения недоступен — фаза только по шуму";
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
        if (state.alarmReason === "window_end") return "БУДИМ: ОКНО ЗАКОНЧИЛОСЬ";
        if (state.alarmPhase === "REM" || state.phase === "REM") return "БУДИМ В REM-ФАЗЕ";
        if (state.alarmPhase === "LIGHT" || state.phase === "LIGHT") return "БУДИМ В ЛЁГКОЙ ФАЗЕ";
        return "БУДИМ ПО ОКНУ";
    }

    function alarmStatusText(state) {
        if (!state) return "БУДИЛЬНИК ВЫКЛЮЧЕН";
        if (!state.alarmEnabled) return "БУДИЛЬНИК ВЫКЛЮЧЕН";
        if (state.alarmRinging) return alarmFiredText(state) + " · ЗВУЧИТ СИГНАЛ";
        if (state.alarmStatus === "fired") return alarmFiredText(state) + " · НАЖМИ «Я ПРОСНУЛСЯ»";
        if (state.alarmStatus === "before") {
            var t = state.alarmStartAt ? clockText(new Date(state.alarmStartAt)) : (state.alarmWindow ? state.alarmWindow.start : "");
            return "ЖДЁМ ОКНО БУДИЛЬНИКА · " + t;
        }
        if (state.alarmStatus === "waiting") {
            var end = state.alarmEndAt ? clockText(new Date(state.alarmEndAt)) : (state.alarmWindow ? state.alarmWindow.end : "");
            if (state.alarmMinutesLeft === 0) return "ОКНО ЗАКОНЧИЛОСЬ · БУДИМ";
            return "ЖДЁМ ФАЗУ · ЛЁГКАЯ/REM · ДО " + end;
        }
        return "ЖДЁМ ФАЗУ";
    }

    function updateCardAlarmStatus(state) {
        var el = document.getElementById("slp-alarm-status");
        if (!el) return;
        if (state && state.running) {
            el.textContent = alarmStatusText(state);
            el.className = "slp-alarm-state" + (state.alarmRinging ? " slp-alarm-state--ring" : "");
        } else {
            var win = readAlarmWindow();
            el.textContent = UI.alarmOn
                ? ("ВКЛЮЧЁН" + (win ? " · " + win.start + "–" + win.end : ""))
                : "ВЫКЛЮЧЕН";
            el.className = "slp-alarm-state" + (UI.alarmOn ? "" : " slp-alarm-state--off");
        }
    }

    function onTick(state) {
        updateCardAlarmStatus(state);
        if (!UI.night || !state) return;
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
            else if (state.voiceStatus === "failed") voiceLine.textContent = "ЗАПИСЬ РЕЧИ ОШИБЛАСЬ";
            else voiceLine.textContent = "РЕЧЬ ВО СНЕ: " + (state.voiceCount || 0) + " " + pluralFragments(state.voiceCount || 0) +
                (state.voiceStatus === "recording" ? " · СЛЫШУ ГОЛОС…" : "");
        }
        nightHint(state);
    }

    function onPhase(phase, epoch) {
        var el = document.getElementById("slp-phase");
        if (el) el.textContent = "ФАЗА: " + (PHASE_LABEL[phase] || phase);
    }

    function onAlarm(payload) {
        var night = UI.night;
        if (night) night.classList.add("slp-night--alarm");
        var status = document.getElementById("slp-night-status");
        if (status) status.textContent = "ПОДЪЁМ // БУДИЛЬНИК";
        var alarm = document.getElementById("slp-night-alarm");
        if (alarm) {
            var state = UI.engine && UI.engine.getState ? UI.engine.getState() : null;
            alarm.textContent = "БУДИЛЬНИК: " + (state ? alarmStatusText(state) : (payload && payload.reason === "window_end" ? "БУДИМ: ОКНО ЗАКОНЧИЛОСЬ" : "БУДИМ В ЛЁГКОЙ/REM ФАЗЕ"));
        }
        var hint = document.getElementById("slp-night-hint");
        if (hint) {
            hint.textContent = "будильник звучит — нажми «Я ПРОСНУЛСЯ»";
            hint.className = "slp-warn";
        }
        haptic([180, 120, 180]);
        toast(payload && payload.reason === "window_end" ? "БУДИЛЬНИК // ОКНО ЗАКОНЧИЛОСЬ" : "БУДИЛЬНИК // ЛЁГКАЯ/REM ФАЗА");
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
        return {
            startedAt: new Date(now.getTime() - 60 * 60000).toISOString(),
            endedAt: now.toISOString(),
            durationMin: 60,
            deepPct: 0, lightPct: 100, remPct: 0, wakePct: 0,
            recoveryScore: null,
            alarmWindow: readAlarmWindow() || { start: "07:00", end: "07:20" },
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
            /* Демо-фрагмент без аудио: короткий тестовый тон. */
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
        /* Время по низу: начало / середина / конец ночи. */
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
        var win = report.alarmWindow || { start: "07:00", end: "07:20" };

        var el = document.createElement("div");
        el.className = "slp-report";
        el.id = REPORT_ID;
        el.innerHTML = '' +
            '<div class="slp-report-inner">' +
            '  <div class="slp-rhead">' +
            '    <span class="slp-title">УТРО <em>//</em> ОТЧЁТ О СНЕ</span>' +
            '    <button class="slp-close" id="slp-close" type="button">ЗАКРЫТЬ</button>' +
            '  </div>' +
            '  <div class="slp-rsub">ОКНО БУДИЛЬНИКА ' + esc(win.start) + '–' + esc(win.end) + ' · ЭВРИСТИКА ПО ШУМУ И ДВИЖЕНИЮ</div>' +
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
        var win = report.alarmWindow || { start: "07:00", end: "07:20" };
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
        if (engine && typeof engine.reportFromEpochs === "function") {
            return engine.reportFromEpochs(
                d.epochs, d.start.toISOString(), d.end.toISOString(),
                { start: "07:00", end: "07:20" }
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
            alarmWindow: { start: "07:00", end: "07:20" },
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
        UI.alarmOn = readAlarmOn();

        if (document.getElementById(ROOT_ID)) {
            UI.mounted = true;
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
        renderStats();
        updateCardAlarmStatus(null);
        refreshSpeechCard();

        if (UI.engine && UI.engine.isSupported && !UI.engine.isSupported()) {
            var note = document.getElementById("slp-note");
            if (note) note.textContent = "МИКРОФОН НЕДОСТУПЕН В ЭТОМ БРАУЗЕРЕ. НАЖМИ «ПРОВЕРИТЬ ДОСТУП К МИКРОФОНУ» — ПОКАЖУ ПРИЧИНУ.";
        }

        UI.mounted = true;
        if (UI.retryOnMount) {
            clearInterval(UI.retryOnMount);
            UI.retryOnMount = null;
        }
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
        closeNightOnly();
        closeReportOnly();
    }

    /* Движок останавливается на pagehide, а страница может вернуться из
       bfcache — карточка не должна врать «ЗАПИСЬ» при остановленном трекере. */
    function onPageshow() {
        try {
            var state = UI.engine && UI.engine.getState ? UI.engine.getState() : null;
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
        close: closeAll,
        __demo: demo,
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
