/* ============================================================================
   SLEEP_ENGINE.JS — ночной трекер фаз сна без браслета (SYNAPSE)
   ----------------------------------------------------------------------------
   Что делает:
     * держит экран включённым (Screen Wake Lock), перезапрашивает лок при
       возврате из фона;
     * слушает микрофон ради громкости (AudioContext + AnalyserNode, fftSize
       1024, RMS раз в 2 с). Сырое аудио НЕ сохраняется и НЕ отправляется —
       только числа громкости по пятиминутным эпохам;
     * слушает акселерометр (DeviceMotionEvent, accelerationIncludingGravity),
       считает разброс |a| - 9.81 по эпохе;
     * классифицирует эпохи эвристикой WAKE / LIGHT / DEEP / REM и сглаживает
       переключения (2 эпохи подряд, кроме WAKE);
     * в окне будильника на лёгкой/REM-фазе даёт плавный сигнал (sine
       440→620 Гц, gain 0→0.18 за 20 с) и останавливает запись;
     * по finish() собирает утренний отчёт.

   Публичный API: window.SleepTrackerEngine
     start({alarmWindow, onTick, onPhase, onAlarm, onError}) -> Promise<void>
     stop(reason)
     finish() -> отчёт
     isSupported() -> boolean
     getState() -> снимок состояния
     PHASES, EPOCH_MS, reportFromEpochs(...)

   Ключи localStorage:
     synapse_sleep_epochs_v1  — последние 200 эпох (переживают перезагрузку)
     synapse_sleep_session_v1 — {startedAt, alarmWindow, endedAt?}

   Это не медицинский прибор: фазы — грубая эвристика по шуму и движению.
   ============================================================================ */
(function () {
    "use strict";

    var LS_EPOCHS = "synapse_sleep_epochs_v1";
    var LS_SESSION = "synapse_sleep_session_v1";
    var EPOCH_MS = 5 * 60 * 1000;
    var TICK_MS = 2000;
    var MAX_EPOCHS = 200;
    var MIN_REPORT_MIN = 30;
    var RESUME_MAX_MS = 12 * 60 * 60 * 1000;
    var ALARM_RAMP_SEC = 20;

    var PHASES = { WAKE: "WAKE", LIGHT: "LIGHT", DEEP: "DEEP", REM: "REM" };
    var HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

    var st = {
        running: false,
        starting: null,
        cancelStart: false,
        startedAt: 0,
        endedAt: 0,
        alarmWindow: null,
        phase: null,
        epochs: [],
        epochStartedAt: 0,
        tickTimer: null,
        alarmTimer: null,
        alarmFired: false,
        micStatus: "idle",
        motionStatus: "unknown",
        wakeLockStatus: "idle",
        note: "",
        cb: {}
    };

    var audio = {
        ctx: null,
        stream: null,
        source: null,
        analyser: null,
        buf: null
    };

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

    function parseHHMM(s) {
        var m = HHMM_RE.exec(String(s == null ? "" : s).trim());
        if (!m) return null;
        return Number(m[1]) * 60 + Number(m[2]);
    }

    function normalizeWindow(win) {
        if (!win || typeof win !== "object") return null;
        var start = parseHHMM(win.start);
        var end = parseHHMM(win.end);
        if (start == null || end == null || start === end) return null;
        return { start: win.start, end: win.end, _start: start, _end: end };
    }

    function inWindow(win, minutes) {
        if (!win) return false;
        if (win._start < win._end) {
            return minutes >= win._start && minutes < win._end;
        }
        /* Окно через полночь, например 23:50–00:10. */
        return minutes >= win._start || minutes < win._end;
    }

    function minutesOfDay(d) {
        return d.getHours() * 60 + d.getMinutes();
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

    function saveSession(endedAt) {
        writeLS(LS_SESSION, {
            startedAt: new Date(st.startedAt).toISOString(),
            alarmWindow: st.alarmWindow ? { start: st.alarmWindow.start, end: st.alarmWindow.end } : null,
            endedAt: endedAt ? new Date(endedAt).toISOString() : null
        });
    }

    function currentAlarmWindow() {
        return st.alarmWindow
            ? { start: st.alarmWindow.start, end: st.alarmWindow.end }
            : null;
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
    /* Микрофон: только RMS-громкость                                      */
    /* ------------------------------------------------------------------ */

    function getAudioCtor() {
        return window.AudioContext || window.webkitAudioContext || null;
    }

    function initMic() {
        return new Promise(function (resolve, reject) {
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
            md.getUserMedia({
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false
                }
            }).then(function (stream) {
                audio.stream = stream;
                try {
                    audio.ctx = new Ctor();
                } catch (e) {
                    stopTracks();
                    st.micStatus = "failed";
                    reject(makeError("audio_failed", "Не удалось открыть аудио."));
                    return;
                }
                var ctx = audio.ctx;
                var resume = (ctx.state === "suspended" && typeof ctx.resume === "function")
                    ? ctx.resume() : Promise.resolve();
                resume.then(function () {
                    audio.source = ctx.createMediaStreamSource(stream);
                    audio.analyser = ctx.createAnalyser();
                    audio.analyser.fftSize = 1024;
                    audio.analyser.smoothingTimeConstant = 0.25;
                    audio.buf = new Float32Array(audio.analyser.fftSize);
                    audio.source.connect(audio.analyser);
                    st.micStatus = "active";
                    st.note = "";
                    resolve();
                }).catch(function () {
                    stopTracks();
                    st.micStatus = "failed";
                    reject(makeError("audio_failed", "Не удалось запустить аудио."));
                });
            }).catch(function (err) {
                st.micStatus = "denied";
                var name = err && err.name ? err.name : "";
                var code = "mic_denied";
                var message = "Микрофон не разрешён.";
                if (name === "NotFoundError" || name === "DevicesNotFoundError") {
                    code = "mic_missing";
                    message = "Микрофон не найден на устройстве.";
                } else if (name === "NotReadableError" || name === "TrackStartError") {
                    code = "mic_busy";
                    message = "Микрофон занят другим приложением.";
                } else if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
                    code = "mic_denied";
                    message = "Доступ к микрофону запрещён.";
                } else if (name === "NotSupportedError") {
                    code = "mic_unsupported";
                    message = "Микрофон не поддерживается.";
                }
                reject(makeError(code, message));
            });
        });
    }

    function sampleNoise() {
        var analyser = audio.analyser;
        var buf = audio.buf;
        if (!analyser || !buf || !noiseAcc) return;
        try {
            if (analyser.getFloatTimeDomainData) {
                analyser.getFloatTimeDomainData(buf);
            } else {
                var bytes = new Uint8Array(analyser.fftSize);
                analyser.getByteTimeDomainData(bytes);
                for (var j = 0; j < bytes.length; j++) buf[j] = (bytes[j] - 128) / 128;
            }
            var sum = 0;
            for (var i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
            var rms = Math.sqrt(sum / buf.length);
            noiseAcc.sum += rms;
            noiseAcc.count++;
            noiseAcc.last = rms;
            if (rms > noiseAcc.peak) noiseAcc.peak = rms;
        } catch (e) {
            st.micStatus = "failed";
        }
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
                        /* Вернулись из фона / система отобрала лок — просим снова. */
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
            /* Экран погас / приложение ушло в фон: система всё равно
               отберёт лок, но отпускаем его сами, чтобы на Android не
               оставалось «горящее» уведомление. Запись сна продолжаем —
               микрофон ночью и есть смысл трекера. */
            releaseWakeLock();
            detachMotion();
        } else if (typeof document !== "undefined" && document.visibilityState === "visible") {
            if (!wakeLock) requestWakeLock();
            if (st.running && !motionBound && motionWasActive) attachMotion();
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

    /* Страница закрывается/уходит из bfcache — гасим железо синхронно,
       иначе микрофон и wake lock остаются за сессией, которую уже никто
       не увидит. Возврат на страницу покажет сохранённую сессию. */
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
    /* Умный будильник                                                     */
    /* ------------------------------------------------------------------ */

    function playAlarmTone() {
        try {
            var Ctor = getAudioCtor();
            if (!Ctor) return false;
            var ctx = audio.ctx;
            if (!ctx) {
                ctx = audio.ctx = new Ctor();
            }
            if (ctx.state === "suspended" && typeof ctx.resume === "function") {
                try {
                    var resumed = ctx.resume();
                    if (resumed && typeof resumed.catch === "function") resumed.catch(function () {});
                } catch (e) {}
            }
            var t0 = ctx.currentTime;
            var osc = ctx.createOscillator();
            var gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(440, t0);
            osc.frequency.linearRampToValueAtTime(620, t0 + ALARM_RAMP_SEC);
            gain.gain.setValueAtTime(0, t0);
            gain.gain.linearRampToValueAtTime(0.18, t0 + ALARM_RAMP_SEC);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(t0);
            osc.stop(t0 + ALARM_RAMP_SEC + 0.2);
            return true;
        } catch (e) {
            return false;
        }
    }

    function maybeAlarm() {
        if (st.alarmFired || !st.alarmWindow) return;
        if (st.phase !== PHASES.LIGHT && st.phase !== PHASES.REM) return;
        var minutes = minutesOfDay(new Date());
        if (!inWindow(st.alarmWindow, minutes)) return;

        st.alarmFired = true;
        var payload = {
            phase: st.phase,
            at: new Date().toISOString(),
            window: currentAlarmWindow()
        };
        if (typeof st.cb.onAlarm === "function") {
            try { st.cb.onAlarm(payload); } catch (e) {}
        }
        playAlarmTone();
        /* Сигнал плавный, 20 секунд. После него запись закрывается. */
        st.alarmTimer = setTimeout(function () {
            st.alarmTimer = null;
            stop("alarm");
        }, (ALARM_RAMP_SEC + 1) * 1000);
    }

    /* ------------------------------------------------------------------ */
    /* Тик                                                                 */
    /* ------------------------------------------------------------------ */

    function tick() {
        if (!st.running) return;
        var at = nowMs();
        sampleNoise();
        if (at - st.epochStartedAt >= EPOCH_MS) {
            finalizeEpoch(at);
        }
        maybeAlarm();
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

    function reportFromEpochs(epochs, startedAt, endedAt, alarmWindow) {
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
            epochs: list.slice(-MAX_EPOCHS)
        };
    }

    function buildReport() {
        var endedAt = st.endedAt || nowMs();
        return reportFromEpochs(st.epochs, st.startedAt, endedAt, currentAlarmWindow());
    }

    /* ------------------------------------------------------------------ */
    /* Жизненный цикл                                                      */
    /* ------------------------------------------------------------------ */

    function resetRuntime() {
        if (st.tickTimer) { clearInterval(st.tickTimer); st.tickTimer = null; }
        if (st.alarmTimer) { clearTimeout(st.alarmTimer); st.alarmTimer = null; }
        if (wakeRetryTimer) { clearTimeout(wakeRetryTimer); wakeRetryTimer = null; }
        unbindVisibility();
        detachMotion();
        releaseWakeLock();
        stopTracks();
        closeAudio();
        /* Микрофон закрыт — статус не должен врать «active» после stop/pagehide. */
        st.micStatus = "idle";
    }

    function stopTracks() {
        try {
            if (audio.stream && audio.stream.getTracks) {
                audio.stream.getTracks().forEach(function (t) {
                    try { t.stop(); } catch (e) {}
                });
            }
        } catch (e) {}
        audio.stream = null;
        audio.source = null;
        audio.analyser = null;
        audio.buf = null;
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

    async function start(options) {
        var opts = options || {};
        if (st.running) return;
        if (st.starting) return st.starting;
        st.cancelStart = false;

        var win = normalizeWindow(opts.alarmWindow);
        if (!win) {
            throw makeError("bad_window", "Окно будильника должно быть в формате ЧЧ:ММ.");
        }

        st.cb = {
            onTick: opts.onTick,
            onPhase: opts.onPhase,
            onAlarm: opts.onAlarm,
            onError: opts.onError
        };
        st.alarmWindow = win;
        st.alarmFired = false;
        st.phase = null;
        smooth = { pending: null, count: 0 };
        lastEpochMotionSeen = false;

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
            st.alarmWindow = normalizeWindow(saved.alarmWindow) || win;
        } else {
            st.startedAt = nowMs();
            st.epochs = [];
            writeLS(LS_EPOCHS, []);
        }
        st.endedAt = 0;
        st.alarmFired = false;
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
                /* getUserMedia ещё висит: рантайм уже выключен, а start()
                   после возврата разрешения увидит cancelStart и не начнёт
                   запись. */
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
        return report;
    }

    function finish() {
        if (st.running) {
            stop("finish");
        } else if (st.startedAt && !st.endedAt) {
            st.endedAt = nowMs();
            saveSession(st.endedAt);
        }
        return buildReport();
    }

    function getState() {
        var now = nowMs();
        return {
            running: !!st.running,
            starting: !!st.starting,
            startedAt: st.startedAt ? new Date(st.startedAt).toISOString() : null,
            endedAt: st.endedAt ? new Date(st.endedAt).toISOString() : null,
            elapsedMin: st.startedAt ? Math.max(0, Math.round((now - st.startedAt) / 60000)) : 0,
            alarmWindow: currentAlarmWindow(),
            phase: st.phase,
            alarmFired: !!st.alarmFired,
            epochs: st.epochs.slice(),
            micStatus: st.micStatus,
            motionStatus: st.motionStatus,
            wakeLockStatus: st.wakeLockStatus,
            note: st.note,
            noise: noiseAcc ? round(noiseAcc.last, 3) : 0
        };
    }

    function isSupported() {
        var md = typeof navigator !== "undefined" ? navigator.mediaDevices : null;
        return !!(md && typeof md.getUserMedia === "function" && getAudioCtor());
    }

    /* ------------------------------------------------------------------ */
    /* Публичный API                                                       */
    /* ------------------------------------------------------------------ */

    window.SleepTrackerEngine = {
        start: start,
        stop: stop,
        finish: finish,
        isSupported: isSupported,
        getState: getState,
        PHASES: PHASES,
        EPOCH_MS: EPOCH_MS,
        MAX_EPOCHS: MAX_EPOCHS,
        parseHHMM: parseHHMM,
        normalizeWindow: normalizeWindow,
        inWindow: inWindow,
        classifyEpoch: classifyEpoch,
        recoveryScore: recoveryScore,
        reportFromEpochs: reportFromEpochs,
        LS_EPOCHS: LS_EPOCHS,
        LS_SESSION: LS_SESSION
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
