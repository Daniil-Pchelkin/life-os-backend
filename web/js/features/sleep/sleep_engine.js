/* ============================================================================
   SLEEP_ENGINE.JS — ночной трекер фаз сна без браслета (SYNAPSE)
   ----------------------------------------------------------------------------
   Что делает:
     * держит экран включённым (Screen Wake Lock), перезапрашивает лок при
       возврате из фона;
     * слушает микрофон ради громкости (один AudioContext + AnalyserNode,
       fftSize 1024, RMS раз в 2 с). Сырое аудио НЕ отправляется на сервер —
       только числа громкости по пятиминутным эпохам;
     * по VAD (громкость выше адаптивного порога) записывает короткие
       фрагменты речи 8–15 с локально в IndexedDB (SleepVoiceStore) и
       показывает их утром; без разрешения/поддержки просто не пишет;
       SpeechRecognition НЕ используется (на Android WebView он конфликтует
       с захватом микрофона и роняет процесс);
     * слушает акселерометр (DeviceMotionEvent, accelerationIncludingGravity),
       считает разброс |a| - 9.81 по эпохе;
     * классифицирует эпохи эвристикой WAKE / LIGHT / DEEP / REM и сглаживает
       переключения (2 эпохи подряд, кроме WAKE);
     * умный будильник: пользователь задаёт ОДНО время подъёма; в окне
       «время подъёма минус windowMin минут» при лёгкой/REM фазе (или ровно
       в заданное время, если окно закончилось / фаза не лёгкая / датчиков
       нет) звучит нарастающая мелодия и вибрация, пока пользователь не
       нажмёт «Я встал»;
     * по finish() собирает утренний отчёт.

   Публичный API: window.SleepTrackerEngine
     start({wakeTime, smart, windowMin, melody, alarmEnabled,
            onTick, onPhase, onAlarm, onVoice, onError}) -> Promise<void>
     stop(reason)
     finish() -> отчёт
     dismissAlarm()                 — выключить звук/вибрацию будильника
     setAlarmConfig({wakeTime, smart, windowMin, melody})
     setAlarmEnabled(enabled)
     isSupported() -> boolean
     getState() -> снимок состояния
     checkMicAccess() -> Promise<{ok, code, message, permission, info}>
     getSupportInfo() -> снимок возможностей браузера/WebView
     playPreview(melody)            — прослушать мелодию (id или {id, blob})
     stopPreview()
     playTestTone()
     getStats() -> {sessions, last}
     computeSleepPlan(wakeTime, cycles) -> [{cycles, time, sleepMin, recommended}]
     PHASES, EPOCH_MS, MELODIES, reportFromEpochs(...)

   Ключи localStorage:
     synapse_sleep_epochs_v1  — последние 200 эпох (переживают перезагрузку)
     synapse_sleep_session_v1 — {startedAt, wakeTime, smart, windowMin, endedAt?}
     synapse_sleep_stats_v1   — {sessions, last: сводка последней ночи}

   Это не медицинский прибор: фазы — грубая эвристика по шуму и движению.
   ============================================================================ */
(function () {
    "use strict";

    var LS_EPOCHS = "synapse_sleep_epochs_v1";
    var LS_SESSION = "synapse_sleep_session_v1";
    var LS_STATS = "synapse_sleep_stats_v1";
    var EPOCH_MS = 5 * 60 * 1000;
    var TICK_MS = 2000;
    var MAX_EPOCHS = 200;
    var MIN_REPORT_MIN = 30;
    var RESUME_MAX_MS = 12 * 60 * 60 * 1000;
    var ALARM_MAX_RING_MS = 120000;
    var ALARM_VIBRATE_MS = 3200;
    var VAD_TICK_MS = 500;
    var VOICE_MIN_MS = 6000;
    var VOICE_MAX_MS = 15000;
    var VOICE_SILENCE_MS = 2400;
    var VOICE_COOLDOWN_MS = 4000;
    var VOICE_MAX_FRAGMENTS = 20;
    var VOICE_MAX_BYTES = 2.5 * 1024 * 1024;
    var VOICE_MAX_FAILS = 3;
    var DEFAULT_SLEEP_LATENCY_MIN = 15;
    var CYCLE_MIN = 90;

    var PHASES = { WAKE: "WAKE", LIGHT: "LIGHT", DEEP: "DEEP", REM: "REM" };
    var HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

    var MELODIES = [
        { id: "chime", name: "КОЛОКОЛЬЧИК", desc: "мягкие колокольчики, нарастают" },
        { id: "dawn", name: "РАССВЕТ", desc: "плавный тон, медленно просыпается" },
        { id: "pulse", name: "ПУЛЬС", desc: "ритмичные сигналы, бодрят" }
    ];

    var st = {
        running: false,
        starting: null,
        cancelStart: false,
        startedAt: 0,
        endedAt: 0,
        wakeTime: "07:00",
        smart: true,
        windowMin: 15,
        melody: { id: "chime", blob: null, name: "" },
        alarmEnabled: true,
        alarmAbs: null,
        phase: null,
        epochs: [],
        epochStartedAt: 0,
        tickTimer: null,
        alarmFired: false,
        alarmRinging: false,
        alarmReason: null,
        alarmPhase: null,
        alarmAt: 0,
        ringTimer: null,
        vibTimer: null,
        alarmStopTimer: null,
        alarmNodes: [],
        alarmAudio: null,
        alarmAudioUrl: null,
        micStatus: "idle",
        motionStatus: "unknown",
        wakeLockStatus: "idle",
        voiceStatus: "idle",
        voiceCount: 0,
        voiceLastAt: 0,
        voiceFragments: [],
        vadTimer: null,
        note: "",
        cb: {}
    };

    var audio = {
        ctx: null,
        stream: null,
        source: null,
        analyser: null,
        buf: null,
        rawBuf: null
    };

    var voice = {
        recorder: null,
        chunks: [],
        mime: "",
        startedAt: 0,
        stopAt: 0,
        voiceUntil: 0,
        cooldownUntil: 0,
        floor: 0.012,
        active: false,
        finalizing: false,
        failCount: 0,
        disabled: false,
        watchdog: null,
        chunksBytes: 0,
        runId: 0
    };

    var preview = { nodes: [], audio: null, url: null, timer: null };

    var wakeLock = null;
    var visibilityBound = false;
    var motionBound = false;
    var motionWasActive = false;
    var wakeRetryTimer = null;

    /* Аккумуляторы текущей пятиминутки. */
    var noiseAcc = null;
    var motionAcc = null;
    var smooth = { pending: null, count: 0 };
    var lastEpochMotionSeen = false;

    /* ------------------------------------------------------------------ */
    /* Утилиты                                                             */
    /* ------------------------------------------------------------------ */

    function nowMs() { return Date.now(); }

    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

    function round(v, digits) {
        var p = Math.pow(10, digits == null ? 3 : digits);
        return Math.round(Number(v) * p) / p;
    }

    function readLS(key, fallback) {
        try {
            var raw = localStorage.getItem(key);
            if (!raw) return fallback;
            var val = JSON.parse(raw);
            return val == null ? fallback : val;
        } catch (e) {
            return fallback;
        }
    }

    function writeLS(key, val) {
        try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
    }

    function makeError(code, message) {
        var err = new Error(message || code);
        err.code = code;
        return err;
    }

    function pad2(n) { return (n < 10 ? "0" : "") + n; }

    function hhmmOfDate(d) {
        return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    }

    function hhmmOfMinutes(total) {
        var m = ((Math.round(total) % 1440) + 1440) % 1440;
        return pad2(Math.floor(m / 60)) + ":" + pad2(m % 60);
    }

    function parseHHMM(s) {
        var m = HHMM_RE.exec(String(s == null ? "" : s).trim());
        if (!m) return null;
        return Number(m[1]) * 60 + Number(m[2]);
    }

    function normalizeWindow(win) {
        if (!win || typeof win !== "object") return null;
        var start = parseHHMM(win.start);
        var end = parseHHMM(win.end);
        if (start == null || end == null) return null;
        return { start: win.start, end: win.end, _start: start, _end: end };
    }

    function inWindow(win, minutes) {
        if (!win) return false;
        if (win._start === win._end) return minutes === win._start;
        if (win._start < win._end) {
            return minutes >= win._start && minutes < win._end;
        }
        return minutes >= win._start || minutes < win._end;
    }

    function normalizeMelody(spec) {
        if (spec && typeof spec === "object") {
            var blob = spec.blob && typeof spec.blob.size === "number" && spec.blob.size > 0 ? spec.blob : null;
            var id = String(spec.id || (blob ? "custom" : "chime")).toLowerCase();
            if (id !== "custom" && !MELODIES.some(function (m) { return m.id === id; })) id = "chime";
            if (id === "custom" && !blob) id = "chime";
            return { id: id, blob: blob, name: String(spec.name || "") };
        }
        var plain = String(spec || "chime").toLowerCase();
        if (!MELODIES.some(function (m) { return m.id === plain; })) plain = "chime";
        return { id: plain, blob: null, name: "" };
    }

    function normalizeWakeTime(value) {
        var minutes = parseHHMM(value);
        if (minutes == null) return null;
        return hhmmOfMinutes(minutes);
    }

    function normalizeWindowMin(value, fallback) {
        var n = Number(value);
        if (!isFinite(n) || n <= 0) n = fallback == null ? 15 : fallback;
        return Math.round(clamp(n, 10, 20));
    }

    /* Рекомендуемое время засыпания: цикл ~90 мин + ~15 мин на засыпание. */
    function computeSleepPlan(wakeTime, cyclesList) {
        var wakeMin = parseHHMM(wakeTime);
        if (wakeMin == null) return [];
        var cycles = Array.isArray(cyclesList) && cyclesList.length
            ? cyclesList.slice() : [7, 6, 5];
        var out = [];
        for (var i = 0; i < cycles.length; i++) {
            var c = Number(cycles[i]);
            if (!isFinite(c) || c < 1) continue;
            var sleepMin = c * CYCLE_MIN;
            var bedtimeMin = wakeMin - sleepMin - DEFAULT_SLEEP_LATENCY_MIN;
            out.push({
                cycles: c,
                time: hhmmOfMinutes(bedtimeMin),
                sleepMin: sleepMin,
                latencyMin: DEFAULT_SLEEP_LATENCY_MIN,
                recommended: c === 6
            });
        }
        out.sort(function (a, b) {
            if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
            return b.cycles - a.cycles;
        });
        return out;
    }

    function normalizeEpoch(raw) {
        if (!raw || typeof raw !== "object") return null;
        var ts = String(raw.ts || "");
        if (!ts) return null;
        var phase = String(raw.phase || "").toUpperCase();
        if (!PHASES[phase]) phase = PHASES.LIGHT;
        var num = function (v) {
            if (v == null || v === "") return null;
            var n = Number(v);
            return isFinite(n) ? n : null;
        };
        return {
            ts: ts,
            phase: phase,
            noiseMean: round(clamp(num(raw.noiseMean) == null ? 0 : num(raw.noiseMean), 0, 1), 4),
            noisePeak: round(clamp(num(raw.noisePeak) == null ? 0 : num(raw.noisePeak), 0, 1), 4),
            motionStd: num(raw.motionStd) == null ? null : round(clamp(num(raw.motionStd), 0, 100), 4),
            stillRatio: num(raw.stillRatio) == null ? null : round(clamp(num(raw.stillRatio), 0, 1), 3)
        };
    }

    function loadEpochs() {
        var arr = readLS(LS_EPOCHS, []);
        if (!Array.isArray(arr)) return [];
        var out = [];
        for (var i = 0; i < arr.length; i++) {
            var e = normalizeEpoch(arr[i]);
            if (e) out.push(e);
        }
        return out.slice(-MAX_EPOCHS);
    }

    function saveEpochs() {
        /* Никакого аудио: только агрегаты громкости и движения. */
        writeLS(LS_EPOCHS, st.epochs.slice(-MAX_EPOCHS));
    }

    function currentAlarmWindow() {
        if (!st.alarmEnabled) return null;
        var wake = st.wakeTime || "07:00";
        if (st.smart && st.windowMin > 0) {
            var wm = parseHHMM(wake);
            if (wm != null) {
                return { start: hhmmOfMinutes(wm - st.windowMin), end: wake };
            }
        }
        return { start: wake, end: wake };
    }

    function saveSession(endedAt) {
        writeLS(LS_SESSION, {
            startedAt: new Date(st.startedAt).toISOString(),
            wakeTime: st.wakeTime,
            smart: !!st.smart,
            windowMin: st.windowMin,
            alarmWindow: currentAlarmWindow(),
            endedAt: endedAt ? new Date(endedAt).toISOString() : null
        });
    }

    function summarizeReport(report) {
        if (!report) return null;
        return {
            startedAt: report.startedAt,
            endedAt: report.endedAt,
            durationMin: report.durationMin,
            deepPct: report.deepPct,
            lightPct: report.lightPct,
            remPct: report.remPct,
            wakePct: report.wakePct,
            recoveryScore: report.recoveryScore,
            alarmWindow: report.alarmWindow || null,
            alarmMeta: report.alarmMeta || null,
            epochs: Array.isArray(report.epochs) ? report.epochs.slice(-MAX_EPOCHS) : []
        };
    }

    function getStats() {
        var s = readLS(LS_STATS, null);
        if (!s || typeof s !== "object") return { sessions: 0, last: null };
        var sessions = Number(s.sessions);
        return {
            sessions: isFinite(sessions) && sessions > 0 ? Math.floor(sessions) : 0,
            last: s.last && typeof s.last === "object" ? s.last : null
        };
    }

    function recordReportStats(report) {
        if (!report || !report.startedAt) return;
        var stats = getStats();
        var same = !!(stats.last && stats.last.startedAt === report.startedAt);
        if (!same) stats.sessions += 1;
        stats.last = summarizeReport(report);
        writeLS(LS_STATS, stats);
    }

    function notifyTick() {
        if (typeof st.cb.onTick !== "function") return;
        try {
            st.cb.onTick(getState());
        } catch (e) { /* колбэк не должен ломать запись */ }
    }

    function notifyError(err) {
        if (typeof st.cb.onError !== "function") return;
        try { st.cb.onError(err); } catch (e) {}
    }

    function setPhase(phase, epoch) {
        var changed = st.phase !== phase;
        st.phase = phase;
        if (changed && typeof st.cb.onPhase === "function") {
            try { st.cb.onPhase(phase, epoch); } catch (e) {}
        }
    }

    function resetAccumulators(atMs) {
        noiseAcc = { sum: 0, peak: 0, count: 0, last: 0 };
        motionAcc = { sum: 0, sumSq: 0, count: 0, still: 0 };
        st.epochStartedAt = atMs || nowMs();
    }

    /* ------------------------------------------------------------------ */
    /* Микрофон: один поток, один AudioContext                             */
    /* ------------------------------------------------------------------ */

    function getAudioCtor() {
        return window.AudioContext || window.webkitAudioContext || null;
    }

    function getSupportInfo() {
        var md = null;
        try { md = navigator.mediaDevices || null; } catch (e) { md = null; }
        var secure = true;
        try {
            if (typeof window.isSecureContext === "boolean") secure = window.isSecureContext;
        } catch (e) {}
        var ua = "";
        try { ua = String(navigator.userAgent || ""); } catch (e) {}
        return {
            secure: secure,
            hasMediaDevices: !!(md && typeof md.getUserMedia === "function"),
            hasAudioContext: !!getAudioCtor(),
            hasMediaRecorder: typeof window.MediaRecorder !== "undefined",
            /* Распознавание речи намеренно отключено: SpeechRecognition
               конфликтует с MediaRecorder за микрофон в Android WebView. */
            hasSpeechRecognition: false,
            protocol: (typeof location !== "undefined" && location.protocol) || "",
            isAndroidWebView: /Android/i.test(ua) && /;\s*wv\)/i.test(ua),
            userAgent: ua
        };
    }

    function micErrorFrom(err) {
        if (err && err.code && err.message) return err;
        var name = err && err.name ? String(err.name) : "";
        var code = "mic_denied";
        var message = "Микрофон не разрешён.";
        if (name === "NotFoundError" || name === "DevicesNotFoundError") {
            code = "mic_missing";
            message = "Микрофон не найден на устройстве.";
        } else if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
            code = "mic_busy";
            message = "Микрофон занят другим приложением.";
        } else if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
            code = "mic_denied";
            message = "Доступ к микрофону запрещён.";
        } else if (name === "NotSupportedError" || name === "TypeError") {
            code = "mic_unsupported";
            message = "Микрофон не поддерживается.";
        }
        var e = makeError(code, message);
        e.cause = name;
        e.detail = err && err.message ? String(err.message) : "";
        return e;
    }

    function micStatusForCode(code) {
        if (code === "mic_denied") return "denied";
        if (code === "mic_unsupported" || code === "audio_unsupported" || code === "insecure_context") return "unsupported";
        return "failed";
    }

    function checkMicAccess() {
        var info = getSupportInfo();
        var result = {
            ok: false,
            code: "",
            message: "",
            permission: "unknown",
            info: info
        };
        if (!info.secure) {
            result.code = "insecure_context";
            result.message = "Страница открыта не по HTTPS — браузер блокирует микрофон. Открой приложение по https или localhost.";
            return Promise.resolve(result);
        }
        if (!info.hasMediaDevices) {
            result.code = "mic_unsupported";
            result.message = "Браузер не даёт доступ к микрофону (нет navigator.mediaDevices). Обнови WebView/Chrome или разреши микрофон в настройках приложения.";
            return Promise.resolve(result);
        }
        if (!info.hasAudioContext) {
            result.code = "audio_unsupported";
            result.message = "Браузер не поддерживает Web Audio — измерить громкость нельзя.";
            return Promise.resolve(result);
        }
        /* Пока идёт запись сна — микрофон уже наш, не открываем второй поток. */
        if (st.running && audio.stream) {
            result.ok = true;
            result.code = "ok";
            result.permission = "granted";
            result.message = "Микрофон уже используется записью сна.";
            return Promise.resolve(result);
        }
        var permP = Promise.resolve("unknown");
        try {
            if (navigator.permissions && typeof navigator.permissions.query === "function") {
                permP = navigator.permissions.query({ name: "microphone" }).then(function (p) {
                    return p && p.state ? p.state : "unknown";
                }).catch(function () { return "unknown"; });
            }
        } catch (e) {}
        return permP.then(function (perm) {
            result.permission = perm;
            return navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
            }).then(function (stream) {
                try {
                    stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
                } catch (e) {}
                result.ok = true;
                result.code = "ok";
                result.permission = "granted";
                result.message = "Микрофон доступен: разрешение выдано, устройство отвечает.";
                return result;
            }).catch(function (err) {
                var mapped = micErrorFrom(err);
                result.code = mapped.code;
                result.message = mapped.message + (mapped.code === "mic_denied"
                    ? " Разреши «Микрофон» в настройках приложения/сайта и попробуй снова."
                    : "");
                if (mapped.code === "mic_denied") result.permission = "denied";
                return result;
            });
        });
    }

    function onMicTrackEnded() {
        /* Трек закрыт системой (звонок, отзыв разрешения) — не падаем,
           просто помечаем микрофон недоступным, сон продолжаем. */
        try {
            audio.analyser = null;
            audio.source = null;
            audio.buf = null;
            st.micStatus = "failed";
            st.note = "mic_lost";
            if (st.running) {
                stopVoiceVad();
                notifyTick();
            }
        } catch (e) {}
    }

    function initMic() {
        return new Promise(function (resolve, reject) {
            var info = getSupportInfo();
            if (!info.secure) {
                st.micStatus = "unsupported";
                reject(makeError("insecure_context",
                    "Страница открыта не по HTTPS — браузер блокирует микрофон."));
                return;
            }
            var md = navigator.mediaDevices;
            if (!md || typeof md.getUserMedia !== "function") {
                st.micStatus = "unsupported";
                reject(makeError("mic_unsupported",
                    "Браузер не даёт доступ к микрофону."));
                return;
            }
            var Ctor = getAudioCtor();
            if (!Ctor) {
                st.micStatus = "unsupported";
                reject(makeError("audio_unsupported",
                    "Браузер не поддерживает Web Audio."));
                return;
            }
            try {
                md.getUserMedia({
                    audio: {
                        echoCancellation: false,
                        noiseSuppression: false,
                        autoGainControl: false
                    }
                }).then(function (stream) {
                    if (st.cancelStart) {
                        try { stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} }); } catch (e) {}
                        reject(makeError("cancelled", "Запуск отменён."));
                        return;
                    }
                    audio.stream = stream;
                    try {
                        stream.getTracks().forEach(function (t) {
                            try { t.addEventListener("ended", onMicTrackEnded); } catch (e) {}
                        });
                    } catch (e) {}
                    try {
                        audio.ctx = new Ctor();
                    } catch (e2) {
                        stopTracks();
                        st.micStatus = "failed";
                        reject(makeError("audio_failed", "Не удалось открыть аудио."));
                        return;
                    }
                    var ctx = audio.ctx;
                    var resume;
                    try {
                        resume = (ctx.state === "suspended" && typeof ctx.resume === "function")
                            ? ctx.resume() : Promise.resolve();
                    } catch (e3) {
                        resume = Promise.resolve();
                    }
                    Promise.resolve(resume).then(function () {
                        try {
                            audio.source = ctx.createMediaStreamSource(stream);
                            audio.analyser = ctx.createAnalyser();
                            audio.analyser.fftSize = 1024;
                            audio.analyser.smoothingTimeConstant = 0.25;
                            audio.buf = new Float32Array(audio.analyser.fftSize);
                            audio.rawBuf = new Uint8Array(audio.analyser.fftSize);
                            audio.source.connect(audio.analyser);
                        } catch (e4) {
                            stopTracks();
                            st.micStatus = "failed";
                            reject(makeError("audio_failed", "Не удалось запустить аудио."));
                            return;
                        }
                        st.micStatus = "active";
                        st.note = "";
                        resolve();
                    }).catch(function () {
                        stopTracks();
                        st.micStatus = "failed";
                        reject(makeError("audio_failed", "Не удалось запустить аудио."));
                    });
                }).catch(function (err) {
                    var mapped = micErrorFrom(err);
                    st.micStatus = micStatusForCode(mapped.code);
                    reject(mapped);
                });
            } catch (err) {
                var mapped2 = micErrorFrom(err);
                st.micStatus = micStatusForCode(mapped2.code);
                reject(mapped2);
            }
        });
    }

    function readRms() {
        var analyser = audio.analyser;
        var buf = audio.buf;
        if (!analyser || !buf) return 0;
        if (analyser.getFloatTimeDomainData) {
            analyser.getFloatTimeDomainData(buf);
            var sum = 0;
            for (var i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
            return Math.sqrt(sum / buf.length);
        }
        if (!audio.rawBuf) audio.rawBuf = new Uint8Array(analyser.fftSize);
        var bytes = audio.rawBuf;
        analyser.getByteTimeDomainData(bytes);
        var sum2 = 0;
        for (var j = 0; j < bytes.length; j++) {
            var v = (bytes[j] - 128) / 128;
            sum2 += v * v;
        }
        return Math.sqrt(sum2 / bytes.length);
    }

    function sampleNoise() {
        if (!audio.analyser || !audio.buf || !noiseAcc) return;
        try {
            var rms = readRms();
            noiseAcc.sum += rms;
            noiseAcc.count++;
            noiseAcc.last = rms;
            if (rms > noiseAcc.peak) noiseAcc.peak = rms;
        } catch (e) {
            st.micStatus = "failed";
        }
    }

    /* ------------------------------------------------------------------ */
    /* VAD и короткие фрагменты речи (локально, в IndexedDB)               */
    /* ------------------------------------------------------------------ */

    function chooseVoiceMime() {
        try {
            if (typeof window.MediaRecorder === "undefined") return "";
            var list = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
            if (typeof window.MediaRecorder.isTypeSupported === "function") {
                for (var i = 0; i < list.length; i++) {
                    try {
                        if (window.MediaRecorder.isTypeSupported(list[i])) return list[i];
                    } catch (e) {}
                }
            }
        } catch (e) {}
        return "";
    }

    function saveVoiceFragment(record) {
        var store = window.SleepVoiceStore;
        if (store && typeof store.add === "function") {
            try {
                return Promise.resolve(store.add(record)).then(function () {
                    return true;
                }).catch(function () {
                    return saveVoiceMemory(record);
                });
            } catch (e) { /* падаем в память */ }
        }
        return Promise.resolve(saveVoiceMemory(record));
    }

    function saveVoiceMemory(record) {
        st.voiceFragments.push(record);
        if (st.voiceFragments.length > VOICE_MAX_FRAGMENTS) {
            st.voiceFragments = st.voiceFragments.slice(-VOICE_MAX_FRAGMENTS);
        }
        return true;
    }

    function markVoiceFailed() {
        voice.failCount++;
        st.voiceStatus = "failed";
        if (voice.failCount >= VOICE_MAX_FAILS) {
            /* Несколько сбоев подряд — больше не трогаем MediaRecorder в
               этой сессии: сон и будильник важнее записи речи. */
            voice.disabled = true;
            st.note = "voice_disabled";
        }
    }

    function clearVoiceWatchdog() {
        if (voice.watchdog) { clearTimeout(voice.watchdog); voice.watchdog = null; }
    }

    function cleanupRecorder(recorder) {
        if (!recorder) return;
        try {
            recorder.ondataavailable = null;
            recorder.onstop = null;
            recorder.onerror = null;
            if (recorder.state !== "inactive") recorder.stop();
        } catch (e) {}
    }

    function startVoiceFragment(atMs) {
        if (voice.active) return;
        if (voice.disabled) return;
        if (!audio.stream || typeof window.MediaRecorder === "undefined") {
            st.voiceStatus = "unavailable";
            return;
        }
        var mime = chooseVoiceMime();
        var recorder = null;
        try {
            recorder = mime
                ? new window.MediaRecorder(audio.stream, { mimeType: mime })
                : new window.MediaRecorder(audio.stream);
        } catch (e) {
            try { recorder = new window.MediaRecorder(audio.stream); } catch (e2) {
                markVoiceFailed();
                return;
            }
        }
        var runId = ++voice.runId;
        voice.recorder = recorder;
        voice.chunks = [];
        voice.chunksBytes = 0;
        voice.startedAt = atMs || nowMs();
        voice.stopAt = 0;
        voice.active = true;
        voice.finalizing = false;
        try { voice.mime = recorder.mimeType || mime || "audio/webm"; } catch (e) { voice.mime = mime || "audio/webm"; }
        recorder.ondataavailable = function (ev) {
            try {
                if (runId !== voice.runId) return;
                if (ev && ev.data && ev.data.size > 0) {
                    if (voice.chunksBytes + ev.data.size > VOICE_MAX_BYTES) {
                        /* Буфер переполнен — обрезаем и останавливаем запись. */
                        stopVoiceFragment();
                        return;
                    }
                    voice.chunks.push(ev.data);
                    voice.chunksBytes += ev.data.size;
                }
            } catch (e) {}
        };
        recorder.onstop = function () {
            try {
                if (runId !== voice.runId) return;
                finalizeVoiceFragment();
            } catch (e) { markVoiceFailed(); }
        };
        recorder.onerror = function () {
            try {
                if (runId !== voice.runId) return;
                cleanupVoiceRuntime();
                markVoiceFailed();
                notifyTick();
            } catch (e) {}
        };
        try {
            /* timeslice 1000 мс: данные приходят порциями, а не одним
               огромным Blob в конце — меньше пиков памяти в WebView. */
            recorder.start(1000);
            st.voiceStatus = "recording";
        } catch (e) {
            voice.active = false;
            voice.recorder = null;
            voice.chunks = [];
            voice.chunksBytes = 0;
            cleanupRecorder(recorder);
            markVoiceFailed();
            return;
        }
        clearVoiceWatchdog();
        voice.watchdog = setTimeout(function () {
            voice.watchdog = null;
            try { if (voice.active) stopVoiceFragment(); } catch (e) {}
        }, VOICE_MAX_MS + 1500);
    }

    function stopVoiceFragment() {
        if (!voice.active || !voice.recorder) return;
        var recorder = voice.recorder;
        voice.active = false;
        voice.stopAt = nowMs();
        voice.cooldownUntil = voice.stopAt + VOICE_COOLDOWN_MS;
        clearVoiceWatchdog();
        st.voiceStatus = voice.disabled ? "failed" : "listening";
        try {
            if (recorder.state !== "inactive") {
                recorder.stop();
            } else {
                finalizeVoiceFragment();
            }
        } catch (e) {
            try { finalizeVoiceFragment(); } catch (e2) { markVoiceFailed(); }
        }
    }

    function finalizeVoiceFragment() {
        if (voice.finalizing) return;
        voice.finalizing = true;
        try {
            var chunks = voice.chunks;
            voice.chunks = [];
            voice.chunksBytes = 0;
            voice.recorder = null;
            var startedAt = voice.startedAt;
            var endedAt = voice.stopAt || nowMs();
            var durationMs = clamp(endedAt - startedAt, 0, VOICE_MAX_MS + 2000);
            var mime = voice.mime || "audio/webm";
            var blob = null;
            try { blob = new Blob(chunks, { type: mime }); } catch (e) { blob = null; }
            /* Длинные chunks больше не нужны — отпускаем ссылки. */
            chunks.length = 0;
            if (!blob || blob.size < 1500 || durationMs < 2000) return;
            var record = {
                createdAt: new Date(startedAt).toISOString(),
                durationMs: Math.round(durationMs),
                mime: blob.type || mime,
                size: blob.size,
                blob: blob,
                text: null,
                textSource: null
            };
            saveVoiceFragment(record).then(function () {
                try {
                    st.voiceCount += 1;
                    st.voiceLastAt = startedAt;
                    if (typeof st.cb.onVoice === "function") st.cb.onVoice(record);
                    notifyTick();
                } catch (e) {}
            }).catch(function () {});
        } finally {
            voice.finalizing = false;
            voice.active = false;
        }
    }

    function cleanupVoiceRuntime() {
        clearVoiceWatchdog();
        var recorder = voice.recorder;
        voice.recorder = null;
        voice.active = false;
        voice.chunks = [];
        voice.chunksBytes = 0;
        voice.runId++;
        if (recorder) {
            try {
                recorder.ondataavailable = null;
                recorder.onstop = null;
                recorder.onerror = null;
                if (recorder.state !== "inactive") recorder.stop();
            } catch (e) {}
        }
    }

    function vadTick() {
        if (!st.running) return;
        if (!audio.analyser) return;
        try {
            var now = nowMs();
            var rms = readRms();
            var threshold = Math.max(0.05, voice.floor * 3.2);
            if (rms > threshold) {
                voice.voiceUntil = now;
            } else if (!voice.active) {
                voice.floor = Math.max(0.006, voice.floor * 0.97 + rms * 0.03);
            }
            if (voice.active) {
                var elapsed = now - voice.startedAt;
                if (elapsed >= VOICE_MAX_MS) { stopVoiceFragment(); return; }
                if (elapsed >= VOICE_MIN_MS && now - voice.voiceUntil >= VOICE_SILENCE_MS) {
                    stopVoiceFragment();
                }
                return;
            }
            if (voice.disabled) return;
            if (rms > threshold && now >= voice.cooldownUntil) {
                startVoiceFragment(now);
            }
        } catch (e) {
            try { stopVoiceFragment(); } catch (e2) {}
        }
    }

    function startVoiceVad() {
        voice.voiceUntil = 0;
        voice.cooldownUntil = 0;
        voice.floor = 0.012;
        voice.active = false;
        voice.chunks = [];
        voice.chunksBytes = 0;
        voice.failCount = 0;
        voice.disabled = false;
        if (st.vadTimer) { clearInterval(st.vadTimer); st.vadTimer = null; }
        if (typeof window.MediaRecorder === "undefined") {
            st.voiceStatus = "unavailable";
            return;
        }
        st.voiceStatus = "listening";
        st.vadTimer = setInterval(vadTick, VAD_TICK_MS);
    }

    function stopVoiceVad() {
        if (st.vadTimer) { clearInterval(st.vadTimer); st.vadTimer = null; }
        cleanupVoiceRuntime();
        st.voiceStatus = "idle";
    }

    /* ------------------------------------------------------------------ */
    /* Акселерометр                                                        */
    /* ------------------------------------------------------------------ */

    function motionHandler(ev) {
        if (!motionAcc) return;
        var a = ev && (ev.accelerationIncludingGravity || ev.acceleration);
        if (!a) return;
        if (a.x == null && a.y == null && a.z == null) return;
        var x = Number(a.x) || 0;
        var y = Number(a.y) || 0;
        var z = Number(a.z) || 0;
        var mag = Math.abs(Math.sqrt(x * x + y * y + z * z) - 9.81);
        motionAcc.sum += mag;
        motionAcc.sumSq += mag * mag;
        motionAcc.count++;
        if (mag < 0.08) motionAcc.still++;
        lastEpochMotionSeen = true;
        motionWasActive = true;
        if (st.motionStatus !== "active") {
            st.motionStatus = "active";
            if (st.note === "motion_unavailable") st.note = "";
        }
    }

    function motionPermission() {
        /* iOS 13+ требует явного разрешения из жеста пользователя. */
        try {
            if (typeof DeviceMotionEvent !== "undefined" &&
                typeof DeviceMotionEvent.requestPermission === "function") {
                return DeviceMotionEvent.requestPermission().then(function (res) {
                    return res === "granted";
                }).catch(function () { return false; });
            }
        } catch (e) {}
        return Promise.resolve(true);
    }

    function attachMotion() {
        if (motionBound) return Promise.resolve();
        motionBound = true;
        st.motionStatus = "waiting";
        return motionPermission().then(function (granted) {
            if (!granted) {
                st.motionStatus = "unavailable";
                st.note = "motion_unavailable";
                return;
            }
            try {
                if (typeof window.addEventListener === "function" &&
                    typeof DeviceMotionEvent !== "undefined") {
                    window.addEventListener("devicemotion", motionHandler, { passive: true });
                } else {
                    st.motionStatus = "unavailable";
                    st.note = "motion_unavailable";
                }
            } catch (e) {
                st.motionStatus = "unavailable";
                st.note = "motion_unavailable";
            }
        });
    }

    function detachMotion() {
        if (!motionBound) return;
        motionBound = false;
        try { window.removeEventListener("devicemotion", motionHandler); } catch (e) {}
    }

    /* ------------------------------------------------------------------ */
    /* Wake Lock                                                           */
    /* ------------------------------------------------------------------ */

    function requestWakeLock() {
        if (!st.running && !st.starting) return Promise.resolve();
        var nav = navigator;
        if (!nav || !nav.wakeLock || typeof nav.wakeLock.request !== "function") {
            st.wakeLockStatus = "unsupported";
            st.note = "wake_lock_unsupported";
            return Promise.resolve();
        }
        if (wakeLock) return Promise.resolve();
        return nav.wakeLock.request("screen").then(function (lock) {
            wakeLock = lock;
            st.wakeLockStatus = "active";
            if (st.note === "wake_lock_unsupported" || st.note === "wake_lock_failed") st.note = "";
            try {
                lock.addEventListener("release", function () {
                    wakeLock = null;
                    if (st.running) {
                        st.wakeLockStatus = "released";
                        st.note = "wake_lock_released";
                        if (typeof document === "undefined" || document.visibilityState === "visible") {
                            if (wakeRetryTimer) clearTimeout(wakeRetryTimer);
                            wakeRetryTimer = setTimeout(function () {
                                wakeRetryTimer = null;
                                if (st.running) requestWakeLock();
                            }, 600);
                        }
                    }
                });
            } catch (e) {}
        }).catch(function () {
            wakeLock = null;
            st.wakeLockStatus = "failed";
            st.note = "wake_lock_failed";
        });
    }

    function releaseWakeLock() {
        var lock = wakeLock;
        wakeLock = null;
        if (!lock) return;
        if (st.wakeLockStatus === "active") st.wakeLockStatus = "released";
        try {
            if (typeof lock.release === "function") lock.release();
        } catch (e) {}
    }

    function onVisibility() {
        if (!st.running) return;
        var hidden = (typeof document !== "undefined" && document.visibilityState === "hidden");
        if (hidden) {
            releaseWakeLock();
            detachMotion();
        } else if (typeof document !== "undefined" && document.visibilityState === "visible") {
            if (!wakeLock) requestWakeLock();
            if (st.running && !motionBound && motionWasActive) attachMotion();
            /* Тик мог быть заморожен в фоне — проверяем будильник сразу. */
            try { maybeAlarm(); } catch (e) {}
        }
        notifyTick();
    }

    function bindVisibility() {
        if (visibilityBound) return;
        visibilityBound = true;
        try { document.addEventListener("visibilitychange", onVisibility); } catch (e) {}
    }

    function unbindVisibility() {
        if (!visibilityBound) return;
        visibilityBound = false;
        try { document.removeEventListener("visibilitychange", onVisibility); } catch (e) {}
    }

    function onPageHide() {
        if (!st.running && !st.starting) return;
        try { stop("pagehide"); } catch (e) {}
    }

    /* ------------------------------------------------------------------ */
    /* Эпохи и классификация                                               */
    /* ------------------------------------------------------------------ */

    function classifyEpoch(epoch) {
        var motionKnown = epoch.motionStd != null;
        var wakeByMotion = motionKnown && epoch.motionStd > 0.35;
        if (wakeByMotion || epoch.noisePeak > 0.5) return PHASES.WAKE;

        var deepByMotion = !motionKnown || epoch.motionStd < 0.06;
        if (deepByMotion && epoch.noiseMean < 0.05) return PHASES.DEEP;

        var ratio = epoch.noiseMean > 0 ? epoch.noisePeak / epoch.noiseMean : 0;
        var elapsedMin = (Date.parse(epoch.ts) - st.startedAt) / 60000;
        var motionOk = !motionKnown || epoch.motionStd < 0.1;
        if (motionOk && ratio > 2.6 && elapsedMin >= 60) return PHASES.REM;

        return PHASES.LIGHT;
    }

    /* Фаза меняется только когда две эпохи подряд согласны; WAKE — сразу. */
    function smoothPhase(raw) {
        if (!st.phase) {
            smooth.pending = null;
            smooth.count = 0;
            return raw;
        }
        if (raw === st.phase) {
            smooth.pending = null;
            smooth.count = 0;
            return st.phase;
        }
        if (raw === PHASES.WAKE) {
            smooth.pending = null;
            smooth.count = 0;
            return PHASES.WAKE;
        }
        if (smooth.pending === raw) {
            smooth.count++;
        } else {
            smooth.pending = raw;
            smooth.count = 1;
        }
        if (smooth.count >= 2) {
            smooth.pending = null;
            smooth.count = 0;
            return raw;
        }
        return st.phase;
    }

    function finalizeEpoch(atMs) {
        if (!st.running) return null;
        var end = atMs || nowMs();
        var start = st.epochStartedAt || end;
        if (end - start < 1000) return null;

        var epoch = {
            ts: new Date(start).toISOString(),
            noiseMean: noiseAcc && noiseAcc.count
                ? round(clamp(noiseAcc.sum / noiseAcc.count, 0, 1), 4) : 0,
            noisePeak: noiseAcc && noiseAcc.count
                ? round(clamp(noiseAcc.peak, 0, 1), 4) : 0,
            motionStd: null,
            stillRatio: null
        };

        if (motionAcc && motionAcc.count > 0) {
            var mean = motionAcc.sum / motionAcc.count;
            var variance = Math.max(0, (motionAcc.sumSq / motionAcc.count) - mean * mean);
            epoch.motionStd = round(clamp(Math.sqrt(variance), 0, 100), 4);
            epoch.stillRatio = round(motionAcc.still / motionAcc.count, 3);
        }

        if (st.motionStatus === "waiting" && !lastEpochMotionSeen) {
            st.motionStatus = "unavailable";
            st.note = "motion_unavailable";
        }

        var raw = classifyEpoch(epoch);
        epoch.phase = smoothPhase(raw);

        st.epochs.push(epoch);
        if (st.epochs.length > MAX_EPOCHS) st.epochs = st.epochs.slice(-MAX_EPOCHS);
        saveEpochs();

        setPhase(epoch.phase, epoch);
        resetAccumulators(end);
        return epoch;
    }

    /* ------------------------------------------------------------------ */
    /* Мелодии и умный будильник                                           */
    /* ------------------------------------------------------------------ */

    /* Абсолютное время подъёма: ближайшее wakeTime, начиная с refMs. */
    function computeAlarmAt(wakeMinutes, refMs) {
        var ref = new Date(refMs || nowMs());
        var base = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 0, 0, 0, 0).getTime();
        for (var d = 0; d <= 1; d++) {
            var candidate = base + d * 86400000 + wakeMinutes * 60000;
            if (candidate >= refMs) return candidate;
        }
        return base + 86400000 + wakeMinutes * 60000;
    }

    function ensureAlarmCtx() {
        var Ctor = getAudioCtor();
        if (!Ctor) return null;
        try {
            /* Для будильника используем отдельный контекст: микрофонный
               может быть закрыт/заморожен, а сигнал обязан прозвучать. */
            if (!alarmCtx || alarmCtx.state === "closed") alarmCtx = new Ctor();
            if (alarmCtx.state === "suspended" && typeof alarmCtx.resume === "function") {
                try {
                    var resumed = alarmCtx.resume();
                    if (resumed && typeof resumed.catch === "function") resumed.catch(function () {});
                } catch (e) {}
            }
            return alarmCtx;
        } catch (e) {
            return null;
        }
    }
    var alarmCtx = null;

    function tone(ctx, freqStart, freqEnd, when, dur, peak, type, rampUp) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = type || "sine";
        osc.frequency.setValueAtTime(freqStart, when);
        if (freqEnd && freqEnd !== freqStart) {
            try { osc.frequency.linearRampToValueAtTime(freqEnd, when + dur); } catch (e) {}
        }
        var up = Math.max(0.02, rampUp || 0.05);
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(peak, when + up);
        gain.gain.setValueAtTime(peak, Math.max(when + up, when + dur - 0.25));
        gain.gain.linearRampToValueAtTime(0.0001, when + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(when);
        osc.stop(when + dur + 0.05);
        return { osc: osc, gain: gain };
    }

    /* Один цикл мелодии-пресета (длится ~4.5–6 с), peak — общая громкость. */
    function schedulePresetCycle(ctx, id, peak) {
        var t0 = ctx.currentTime + 0.03;
        var nodes = [];
        var i;
        if (id === "dawn") {
            nodes.push(tone(ctx, 196, 293.66, t0, 5.6, peak * 0.85, "sine", 2.2));
            nodes.push(tone(ctx, 293.66, 440, t0 + 0.9, 4.6, peak * 0.5, "sine", 1.8));
            return nodes;
        }
        if (id === "pulse") {
            var beeps = [0, 0.35, 0.7, 2.2, 2.55, 2.9, 4.4, 4.75, 5.1];
            for (i = 0; i < beeps.length; i++) {
                nodes.push(tone(ctx, 880, 880, t0 + beeps[i], 0.16, peak * 0.85, "square", 0.01));
            }
            return nodes;
        }
        /* chime — колокольчики (по умолчанию). */
        var seq = [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25];
        for (i = 0; i < seq.length; i++) {
            var at = t0 + i * 0.55;
            nodes.push(tone(ctx, seq[i], seq[i] * 0.998, at, 1.4, peak * (0.55 + 0.07 * i), "sine", 0.02));
            nodes.push(tone(ctx, seq[i] * 2, seq[i] * 2, at, 0.7, peak * 0.14, "sine", 0.02));
        }
        return nodes;
    }

    function disconnectNodes(nodes) {
        var list = Array.isArray(nodes) ? nodes : [];
        for (var i = 0; i < list.length; i++) {
            try { list[i].osc.stop(0); } catch (e) {}
            try { list[i].osc.disconnect(); } catch (e) {}
            try { list[i].gain.disconnect(); } catch (e) {}
        }
    }

    function stopAlarmSound() {
        disconnectNodes(st.alarmNodes);
        st.alarmNodes = [];
        if (st.alarmAudio) {
            try { st.alarmAudio.onerror = null; st.alarmAudio.onended = null; } catch (e) {}
            try { st.alarmAudio.pause(); st.alarmAudio.currentTime = 0; } catch (e) {}
            st.alarmAudio = null;
        }
        if (st.alarmAudioUrl) {
            try { URL.revokeObjectURL(st.alarmAudioUrl); } catch (e) {}
            st.alarmAudioUrl = null;
        }
    }

    function startAlarmSound(melody, peak) {
        var m = normalizeMelody(melody);
        var usePeak = peak == null ? 0.05 : peak;
        if (m.id === "custom" && m.blob) {
            try {
                var url = URL.createObjectURL(m.blob);
                var au = new Audio(url);
                au.loop = true;
                au.volume = 0.85;
                st.alarmAudio = au;
                st.alarmAudioUrl = url;
                var p = au.play();
                if (p && typeof p.catch === "function") {
                    p.catch(function () {
                        /* Автоплей мог быть заблокирован — падаем на пресет. */
                        stopAlarmSound();
                        st.alarmNodes = schedulePresetCycle(ensureAlarmCtx(), "chime", usePeak) || [];
                    });
                }
                return true;
            } catch (e) {
                stopAlarmSound();
            }
        }
        var ctx = ensureAlarmCtx();
        if (!ctx) return false;
        try {
            st.alarmNodes = schedulePresetCycle(ctx, m.id, usePeak);
            return true;
        } catch (e) {
            return false;
        }
    }

    function startAlarmRing() {
        stopAlarmRingTimers();
        stopAlarmSound();
        function cycle() {
            if (!st.alarmRinging) return;
            stopAlarmSound();
            startAlarmSound(st.melody, 0.05);
        }
        function vibrate() {
            if (!st.alarmRinging) return;
            try { if (navigator.vibrate) navigator.vibrate([450, 220, 450, 700]); } catch (e) {}
        }
        cycle();
        st.ringTimer = setInterval(cycle, 6000);
        vibrate();
        st.vibTimer = setInterval(vibrate, ALARM_VIBRATE_MS);
        st.alarmStopTimer = setTimeout(function () {
            st.alarmStopTimer = null;
            st.alarmRinging = false;
            stopAlarmRingTimers();
            stopAlarmSound();
            try { if (navigator.vibrate) navigator.vibrate(0); } catch (e) {}
            notifyTick();
        }, ALARM_MAX_RING_MS);
    }

    function stopAlarmRingTimers() {
        if (st.ringTimer) { clearInterval(st.ringTimer); st.ringTimer = null; }
        if (st.vibTimer) { clearInterval(st.vibTimer); st.vibTimer = null; }
        if (st.alarmStopTimer) { clearTimeout(st.alarmStopTimer); st.alarmStopTimer = null; }
    }

    function stopAlarmRing() {
        st.alarmRinging = false;
        stopAlarmRingTimers();
        stopAlarmSound();
        try { if (navigator.vibrate) navigator.vibrate(0); } catch (e) {}
    }

    function dismissAlarm() {
        stopAlarmRing();
        notifyTick();
    }

    /* Прослушивание мелодии в настройках (не будильник). */
    function stopPreview() {
        if (preview.timer) { clearInterval(preview.timer); preview.timer = null; }
        disconnectNodes(preview.nodes);
        preview.nodes = [];
        if (preview.audio) {
            try { preview.audio.onerror = null; preview.audio.pause(); preview.audio.currentTime = 0; } catch (e) {}
            preview.audio = null;
        }
        if (preview.url) {
            try { URL.revokeObjectURL(preview.url); } catch (e) {}
            preview.url = null;
        }
    }

    function playPreview(melody, durationMs) {
        stopPreview();
        var m = normalizeMelody(melody);
        var dur = clamp(Number(durationMs) || 6000, 1000, 20000);
        if (m.id === "custom" && m.blob) {
            try {
                var url = URL.createObjectURL(m.blob);
                var au = new Audio(url);
                au.volume = 0.85;
                preview.audio = au;
                preview.url = url;
                au.onended = function () { stopPreview(); };
                au.onerror = function () { stopPreview(); };
                var p = au.play();
                if (p && typeof p.catch === "function") p.catch(function () { stopPreview(); });
                preview.timer = setTimeout(function () { stopPreview(); }, dur);
                return true;
            } catch (e) {
                stopPreview();
                return false;
            }
        }
        var ctx = ensureAlarmCtx();
        if (!ctx) return false;
        try {
            preview.nodes = schedulePresetCycle(ctx, m.id, 0.12);
            preview.timer = setTimeout(function () { stopPreview(); }, Math.max(3500, dur));
            try { if (navigator.vibrate) navigator.vibrate(120); } catch (e) {}
            return true;
        } catch (e) {
            stopPreview();
            return false;
        }
    }

    function playTestTone() {
        var ok = playPreview({ id: st.melody && st.melody.id ? st.melody : "chime", blob: st.melody && st.melody.blob }, 3400);
        return ok;
    }

    function fireAlarm(reason) {
        if (st.alarmFired) return;
        st.alarmFired = true;
        st.alarmReason = reason;
        st.alarmPhase = st.phase || null;
        st.alarmAt = nowMs();
        st.alarmRinging = true;
        var payload = {
            phase: st.phase,
            reason: reason,
            at: new Date(st.alarmAt).toISOString(),
            wakeTime: st.wakeTime,
            window: currentAlarmWindow(),
            melody: st.melody && st.melody.id
        };
        if (typeof st.cb.onAlarm === "function") {
            try { st.cb.onAlarm(payload); } catch (e) {}
        }
        startAlarmRing();
        notifyTick();
    }

    function maybeAlarm() {
        if (!st.alarmEnabled || !st.alarmAbs || st.alarmFired) return;
        var now = nowMs();
        var wakeAt = st.alarmAbs.wakeAt;
        if (now >= wakeAt) {
            fireAlarm("wake_time");
            return;
        }
        if (!st.smart) return;
        var winStart = st.alarmAbs.windowStartAt;
        if (now < winStart) return;
        /* В окне до времени подъёма будим только в лёгкой/REM фазе. */
        if (st.phase === PHASES.LIGHT || st.phase === PHASES.REM) {
            fireAlarm("phase");
        }
    }

    /* ------------------------------------------------------------------ */
    /* Тик                                                                 */
    /* ------------------------------------------------------------------ */

    function tick() {
        if (!st.running) return;
        try {
            var at = nowMs();
            sampleNoise();
            if (at - st.epochStartedAt >= EPOCH_MS) {
                finalizeEpoch(at);
            }
            maybeAlarm();
        } catch (e) { /* тик не должен ронять запись */ }
        notifyTick();
    }

    /* ------------------------------------------------------------------ */
    /* Отчёт                                                               */
    /* ------------------------------------------------------------------ */

    function recoveryScore(deepShare, remShare, wakeShare, durationMin) {
        /* Формула из контракта. deepShare/remShare/wakeShare — доли 0..1. */
        if (!(durationMin > 0)) return null;
        var inner = 1 - (wakeShare / durationMin) * 6;
        var raw = 100 * (0.55 * deepShare + 0.35 * remShare + 0.10 * inner);
        return Math.round(clamp(raw, 0, 100));
    }

    function reportFromEpochs(epochs, startedAt, endedAt, alarmWindow, alarmMeta) {
        var list = Array.isArray(epochs) ? epochs : [];
        var end = endedAt ? new Date(endedAt).getTime() : nowMs();
        var start = startedAt ? new Date(startedAt).getTime() : end;
        var durationMin = Math.max(1, Math.round((end - start) / 60000));

        var counts = { DEEP: 0, LIGHT: 0, REM: 0, WAKE: 0 };
        for (var i = 0; i < list.length; i++) {
            var p = list[i] && list[i].phase;
            if (counts[p] != null) counts[p]++;
        }
        var total = counts.DEEP + counts.LIGHT + counts.REM + counts.WAKE;
        var pct = function (n) {
            return total ? Math.round((n / total) * 1000) / 10 : 0;
        };
        var deepPct = pct(counts.DEEP);
        var lightPct = pct(counts.LIGHT);
        var remPct = pct(counts.REM);
        var wakePct = pct(counts.WAKE);

        var score = null;
        if (durationMin >= MIN_REPORT_MIN && total > 0) {
            score = recoveryScore(
                counts.DEEP / total,
                counts.REM / total,
                counts.WAKE / total,
                durationMin
            );
        }

        return {
            startedAt: new Date(start).toISOString(),
            endedAt: new Date(end).toISOString(),
            durationMin: durationMin,
            deepPct: deepPct,
            lightPct: lightPct,
            remPct: remPct,
            wakePct: wakePct,
            recoveryScore: score,
            alarmWindow: alarmWindow || null,
            alarmMeta: alarmMeta || null,
            epochs: list.slice(-MAX_EPOCHS)
        };
    }

    function currentAlarmMeta() {
        return {
            wakeTime: st.wakeTime,
            smart: !!st.smart,
            windowMin: st.windowMin,
            melody: st.melody && st.melody.id ? st.melody.id : "chime",
            firedAt: st.alarmAt ? new Date(st.alarmAt).toISOString() : null,
            reason: st.alarmReason || null
        };
    }

    function buildReport() {
        var endedAt = st.endedAt || nowMs();
        return reportFromEpochs(st.epochs, st.startedAt, endedAt, currentAlarmWindow(), currentAlarmMeta());
    }

    /* ------------------------------------------------------------------ */
    /* Жизненный цикл                                                      */
    /* ------------------------------------------------------------------ */

    function resetRuntime() {
        if (st.tickTimer) { clearInterval(st.tickTimer); st.tickTimer = null; }
        if (wakeRetryTimer) { clearTimeout(wakeRetryTimer); wakeRetryTimer = null; }
        stopVoiceVad();
        stopAlarmRing();
        stopPreview();
        unbindVisibility();
        detachMotion();
        releaseWakeLock();
        stopTracks();
        closeAudio();
        /* Микрофон закрыт — статус не должен врать «active» после stop/pagehide. */
        st.micStatus = "idle";
        st.voiceStatus = "idle";
    }

    function stopTracks() {
        try {
            if (audio.stream && audio.stream.getTracks) {
                audio.stream.getTracks().forEach(function (t) {
                    try { t.removeEventListener("ended", onMicTrackEnded); } catch (e) {}
                    try { t.stop(); } catch (e) {}
                });
            }
        } catch (e) {}
        try { if (audio.source && audio.source.disconnect) audio.source.disconnect(); } catch (e) {}
        try { if (audio.analyser && audio.analyser.disconnect) audio.analyser.disconnect(); } catch (e) {}
        audio.stream = null;
        audio.source = null;
        audio.analyser = null;
        audio.buf = null;
        audio.rawBuf = null;
    }

    function closeAudio() {
        try {
            if (audio.ctx && audio.ctx.state !== "closed" && typeof audio.ctx.close === "function") {
                var closed = audio.ctx.close();
                if (closed && typeof closed.catch === "function") closed.catch(function () {});
            }
        } catch (e) {}
        audio.ctx = null;
    }

    function resolveAlarmConfig(opts) {
        /* Настройки будильника: одно время подъёма. */
        var wake = normalizeWakeTime(opts.wakeTime);
        var smart = null;
        var windowMin = null;
        if (wake == null && opts.alarmWindow && typeof opts.alarmWindow === "object") {
            /* Обратная совместимость со старым «окном»: конец = подъём. */
            wake = normalizeWakeTime(opts.alarmWindow.end);
            var s = parseHHMM(opts.alarmWindow.start);
            var e = parseHHMM(opts.alarmWindow.end);
            if (s != null && e != null && s !== e) {
                var dur = ((e - s) % 1440 + 1440) % 1440;
                smart = true;
                windowMin = normalizeWindowMin(dur, 15);
            } else {
                smart = false;
            }
        }
        if (wake == null) {
            throw makeError("bad_wake_time", "Время подъёма должно быть в формате ЧЧ:ММ.");
        }
        if (opts.smart != null) smart = !!opts.smart;
        if (smart == null) smart = true;
        if (opts.windowMin != null) windowMin = normalizeWindowMin(opts.windowMin, 15);
        if (windowMin == null) windowMin = 15;
        if (!smart) windowMin = 0;
        return { wakeTime: wake, smart: smart, windowMin: windowMin };
    }

    function scheduleAlarmFrom(config, refMs) {
        if (!st.alarmEnabled) { st.alarmAbs = null; return; }
        var wakeMin = parseHHMM(config.wakeTime);
        if (wakeMin == null) { st.alarmAbs = null; return; }
        var wakeAt = computeAlarmAt(wakeMin, refMs);
        var preMs = config.smart ? config.windowMin * 60000 : 0;
        st.alarmAbs = {
            wakeAt: wakeAt,
            windowStartAt: wakeAt - preMs,
            wakeMin: wakeMin
        };
    }

    async function start(options) {
        var opts = options || {};
        if (st.running) return;
        if (st.starting) return st.starting;
        st.cancelStart = false;

        var cfg = resolveAlarmConfig(opts);

        st.cb = {
            onTick: opts.onTick,
            onPhase: opts.onPhase,
            onAlarm: opts.onAlarm,
            onVoice: opts.onVoice,
            onError: opts.onError
        };
        st.wakeTime = cfg.wakeTime;
        st.smart = cfg.smart;
        st.windowMin = cfg.windowMin;
        st.melody = normalizeMelody(opts.melody);
        st.alarmEnabled = opts.alarmEnabled !== false;
        st.alarmFired = false;
        st.alarmRinging = false;
        st.alarmReason = null;
        st.alarmPhase = null;
        st.alarmAt = 0;
        st.phase = null;
        smooth = { pending: null, count: 0 };
        lastEpochMotionSeen = false;
        st.voiceCount = 0;
        st.voiceLastAt = 0;

        var saved = readLS(LS_SESSION, null);
        var savedEpochs = loadEpochs();
        var canResume = false;
        if (saved && saved.startedAt && !saved.endedAt) {
            var savedStart = Date.parse(saved.startedAt);
            if (isFinite(savedStart) && nowMs() - savedStart < RESUME_MAX_MS &&
                savedEpochs.length > 0 && nowMs() >= savedStart) {
                canResume = true;
            }
        }
        if (canResume) {
            st.startedAt = Date.parse(saved.startedAt);
            st.epochs = savedEpochs;
        } else {
            st.startedAt = nowMs();
            st.epochs = [];
            writeLS(LS_EPOCHS, []);
        }
        st.endedAt = 0;
        st.alarmFired = false;
        scheduleAlarmFrom(cfg, st.startedAt);
        resetAccumulators(nowMs());

        st.starting = (async function () {
            try {
                await initMic();
                if (st.cancelStart) {
                    resetRuntime();
                    st.starting = null;
                    throw makeError("cancelled", "Запуск отменён.");
                }
                await attachMotion();
                if (st.cancelStart) {
                    resetRuntime();
                    st.starting = null;
                    throw makeError("cancelled", "Запуск отменён.");
                }
            } catch (err) {
                resetRuntime();
                st.starting = null;
                if (!st.cancelStart) notifyError(err);
                throw err;
            }
            st.running = true;
            saveSession(null);
            bindVisibility();
            requestWakeLock();
            st.tickTimer = setInterval(tick, TICK_MS);
            startVoiceVad();
            tick();
            st.starting = null;
        })();

        try {
            await st.starting;
        } catch (err) {
            st.starting = null;
            throw err;
        }
    }

    function stop(reason) {
        st.cancelStart = true;
        if (!st.running) {
            if (st.starting) {
                resetRuntime();
            }
            return st.startedAt ? buildReport() : null;
        }
        /* Дозакрываем частичную эпоху, если в ней уже есть данные. */
        if (noiseAcc && noiseAcc.count > 0 && nowMs() - st.epochStartedAt >= 60000) {
            finalizeEpoch(nowMs());
        }
        st.running = false;
        st.endedAt = nowMs();
        resetRuntime();
        saveEpochs();
        saveSession(st.endedAt);
        notifyTick();
        var report = buildReport();
        report.reason = reason || "stop";
        recordReportStats(report);
        return report;
    }

    function finish() {
        if (st.running) {
            stop("finish");
        } else if (st.startedAt && !st.endedAt) {
            st.endedAt = nowMs();
            saveSession(st.endedAt);
            recordReportStats(buildReport());
        }
        return buildReport();
    }

    function setAlarmEnabled(enabled) {
        var on = enabled !== false;
        var wasFired = st.alarmFired;
        st.alarmEnabled = on;
        if (!on) {
            stopAlarmRing();
            st.alarmAbs = null;
        } else if (st.running) {
            if (!wasFired) {
                st.alarmFired = false;
                st.alarmReason = null;
                st.alarmPhase = null;
                st.alarmAt = 0;
                scheduleAlarmFrom({ wakeTime: st.wakeTime, smart: st.smart, windowMin: st.windowMin }, nowMs());
            }
            maybeAlarm();
        }
        notifyTick();
    }

    function setAlarmConfig(config) {
        var cfg = config || {};
        var wake = normalizeWakeTime(cfg.wakeTime != null ? cfg.wakeTime : st.wakeTime);
        if (wake == null) return false;
        st.wakeTime = wake;
        if (cfg.smart != null) st.smart = !!cfg.smart;
        if (cfg.windowMin != null) st.windowMin = normalizeWindowMin(cfg.windowMin, 15);
        if (cfg.melody != null) {
            st.melody = normalizeMelody(cfg.melody);
            if (st.alarmRinging) {
                /* Сменили мелодию во время сигнала — перезапускаем звук. */
                stopAlarmSound();
                startAlarmSound(st.melody, 0.05);
            }
        }
        if (st.running && !st.alarmFired) {
            scheduleAlarmFrom({ wakeTime: st.wakeTime, smart: st.smart, windowMin: st.windowMin }, nowMs());
        }
        if (st.running) saveSession(null);
        notifyTick();
        return true;
    }

    function alarmStateInfo(now) {
        var info = {
            alarmEnabled: !!st.alarmEnabled,
            alarmStatus: "off",
            alarmRinging: !!st.alarmRinging,
            alarmReason: st.alarmReason || null,
            alarmPhase: st.alarmPhase || null,
            alarmStartAt: null,
            alarmEndAt: null,
            alarmMinutesToWindow: null,
            alarmMinutesLeft: null
        };
        if (!st.alarmEnabled) return info;
        if (st.alarmAbs) {
            info.alarmStartAt = new Date(st.alarmAbs.windowStartAt).toISOString();
            info.alarmEndAt = new Date(st.alarmAbs.wakeAt).toISOString();
        }
        if (st.alarmFired) {
            info.alarmStatus = "fired";
            return info;
        }
        if (!st.alarmAbs) return info;
        if (now < st.alarmAbs.windowStartAt) {
            info.alarmStatus = "before";
            info.alarmMinutesToWindow = Math.max(0, Math.ceil((st.alarmAbs.windowStartAt - now) / 60000));
            info.alarmMinutesLeft = Math.max(0, Math.ceil((st.alarmAbs.wakeAt - now) / 60000));
            return info;
        }
        info.alarmStatus = "waiting";
        info.alarmMinutesLeft = Math.max(0, Math.ceil((st.alarmAbs.wakeAt - now) / 60000));
        return info;
    }

    function getState() {
        var now = nowMs();
        var out = {
            running: !!st.running,
            starting: !!st.starting,
            startedAt: st.startedAt ? new Date(st.startedAt).toISOString() : null,
            endedAt: st.endedAt ? new Date(st.endedAt).toISOString() : null,
            elapsedMin: st.startedAt ? Math.max(0, Math.round((now - st.startedAt) / 60000)) : 0,
            wakeTime: st.wakeTime,
            smart: !!st.smart,
            windowMin: st.windowMin,
            melody: st.melody && st.melody.id ? st.melody.id : "chime",
            alarmWindow: currentAlarmWindow(),
            phase: st.phase,
            alarmFired: !!st.alarmFired,
            epochs: st.epochs.slice(),
            micStatus: st.micStatus,
            motionStatus: st.motionStatus,
            wakeLockStatus: st.wakeLockStatus,
            voiceStatus: st.voiceStatus,
            voiceCount: st.voiceCount,
            voiceLastAt: st.voiceLastAt ? new Date(st.voiceLastAt).toISOString() : null,
            speechRecognition: false,
            note: st.note,
            noise: noiseAcc ? round(noiseAcc.last, 3) : 0
        };
        var alarm = alarmStateInfo(now);
        for (var k in alarm) {
            if (Object.prototype.hasOwnProperty.call(alarm, k)) out[k] = alarm[k];
        }
        return out;
    }

    function isSupported() {
        var info = getSupportInfo();
        return !!(info.secure && info.hasMediaDevices && info.hasAudioContext);
    }

    /* ------------------------------------------------------------------ */
    /* Публичный API                                                       */
    /* ------------------------------------------------------------------ */

    window.SleepTrackerEngine = {
        start: start,
        stop: stop,
        finish: finish,
        dismissAlarm: dismissAlarm,
        setAlarmEnabled: setAlarmEnabled,
        setAlarmConfig: setAlarmConfig,
        isSupported: isSupported,
        getSupportInfo: getSupportInfo,
        checkMicAccess: checkMicAccess,
        playTestTone: playTestTone,
        playPreview: playPreview,
        stopPreview: stopPreview,
        getStats: getStats,
        getState: getState,
        PHASES: PHASES,
        EPOCH_MS: EPOCH_MS,
        MAX_EPOCHS: MAX_EPOCHS,
        MELODIES: MELODIES.slice(),
        DEFAULT_SLEEP_LATENCY_MIN: DEFAULT_SLEEP_LATENCY_MIN,
        CYCLE_MIN: CYCLE_MIN,
        parseHHMM: parseHHMM,
        normalizeWindow: normalizeWindow,
        inWindow: inWindow,
        computeAlarmAt: computeAlarmAt,
        computeSleepPlan: computeSleepPlan,
        classifyEpoch: classifyEpoch,
        recoveryScore: recoveryScore,
        reportFromEpochs: reportFromEpochs,
        LS_EPOCHS: LS_EPOCHS,
        LS_SESSION: LS_SESSION,
        LS_STATS: LS_STATS
    };

    try {
        window.__MODULES = window.__MODULES || {};
        window.__MODULES["features/sleep/sleep_engine"] = true;
    } catch (e) {}

    try {
        var leftover = loadEpochs();
        if (leftover.length) st.epochs = leftover;
    } catch (e2) {}

    try {
        window.addEventListener("pagehide", onPageHide);
    } catch (e3) {}
})();
