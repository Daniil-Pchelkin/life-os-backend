/* SYNAPSE · РЕЧЬ: движок «Голос власти».
   Локальный анализ микрофона через Web Audio API, без библиотек и без отправки
   звука на сервер. Наружу уходят только числовые метрики.

   Публичный API: window.VoicePowerAnalyzer.start({durationSec, onFrame, onEnd, onError}),
   stop(), cancel(), isSupported().

   Кадры считаются в requestAnimationFrame: RMS по временному буферу и F0 через
   нормированную автокорреляцию 1024 сэмплов (60–350 Гц). VAD адаптивный:
   шумовой пол оценивается по первым 0.5 с и по минимуму скользящего окна,
   голос — RMS > max(noiseFloor * 2.2, 0.012). */
(function () {
    "use strict";

    var DEFAULTS = {
        durationSec: 30,
        fftSize: 2048,
        smoothing: 0.6,
        minF0: 60,
        maxF0: 350,
        correlation: 0.3,
        voiceFloor: 0.012
    };

    var PAUSE_MIN = 0.4;      // пауза начинается с 0.4 с тишины
    var PAUSE_MAX = 1.6;      // дольше — уже «провисание», а не смысловая пауза
    var SPEECH_GAP = 0.28;    // разрыв фразы
    var MIN_PHRASE = 0.5;     // фразы короче не оцениваем по концовкам
    var TAIL_SEC = 0.25;      // окно «концовки»
    var LEVELS = 32;

    var current = null;

    /* ------------------------------------------------------------------
       Мелкая арифметика
       ------------------------------------------------------------------ */

    function clamp(value, lo, hi) {
        value = Number(value);
        if (!isFinite(value)) return lo;
        return value < lo ? lo : (value > hi ? hi : value);
    }

    function meanOf(list) {
        if (!list || !list.length) return 0;
        var sum = 0;
        for (var i = 0; i < list.length; i++) sum += list[i];
        return sum / list.length;
    }

    function stdOf(list, mean) {
        if (!list || list.length < 2) return 0;
        var sum = 0;
        for (var i = 0; i < list.length; i++) {
            var d = list[i] - mean;
            sum += d * d;
        }
        return Math.sqrt(sum / list.length);
    }

    function medianOf(list) {
        if (!list || !list.length) return 0;
        var copy = list.slice().sort(function (a, b) { return a - b; });
        var mid = Math.floor(copy.length / 2);
        if (copy.length % 2) return copy[mid];
        return (copy[mid - 1] + copy[mid]) / 2;
    }

    function percentileOf(list, p) {
        if (!list || !list.length) return 0;
        var copy = list.slice().sort(function (a, b) { return a - b; });
        var pos = (copy.length - 1) * clamp(p, 0, 1);
        var lo = Math.floor(pos);
        var hi = Math.ceil(pos);
        if (lo === hi) return copy[lo];
        return copy[lo] + (copy[hi] - copy[lo]) * (pos - lo);
    }

    function round1(v) { return Math.round(v * 10) / 10; }
    function round2(v) { return Math.round(v * 100) / 100; }
    function round3(v) { return Math.round(v * 1000) / 1000; }

    function dbOf(rms) {
        return 20 * Math.log10(Math.max(rms, 1e-6));
    }

    /* ------------------------------------------------------------------
       Поддержка и человеческие ошибки
       ------------------------------------------------------------------ */

    function isSupported() {
        try {
            var Ctx = window.AudioContext || window.webkitAudioContext;
            return !!(Ctx &&
                navigator.mediaDevices &&
                typeof navigator.mediaDevices.getUserMedia === "function" &&
                typeof window.requestAnimationFrame === "function");
        } catch (e) {
            return false;
        }
    }

    function errorInfo(err) {
        var name = (err && err.name) || "";
        if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
            return {
                reason: "permission",
                message: "Микрофон закрыт. Разреши доступ в настройках браузера и попробуй снова."
            };
        }
        if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
            return {
                reason: "notfound",
                message: "Микрофон не найден. Подключи гарнитуру или проверь устройство."
            };
        }
        if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
            return {
                reason: "busy",
                message: "Микрофон занят другим приложением. Закрой его и повтори."
            };
        }
        return {
            reason: "audio",
            message: "Не удалось запустить аудио. Перезапусти приложение и попробуй снова."
        };
    }

    /* ------------------------------------------------------------------
       Жизненный цикл запись → вычисления
       ------------------------------------------------------------------ */

    function release(state) {
        try {
            if (state.raf) window.cancelAnimationFrame(state.raf);
        } catch (e) { /* ignore */ }
        state.raf = 0;
        try {
            if (state.timer) clearTimeout(state.timer);
        } catch (e) { /* ignore */ }
        state.timer = 0;
        if (state.stream) {
            try {
                var tracks = state.stream.getTracks ? state.stream.getTracks() : [];
                for (var i = 0; i < tracks.length; i++) {
                    try { tracks[i].stop(); } catch (e2) { /* ignore */ }
                }
            } catch (e3) { /* ignore */ }
        }
        state.stream = null;
        state.source = null;
        if (state.ctx) {
            try {
                var closed = state.ctx.close();
                if (closed && typeof closed.catch === "function") closed.catch(function () {});
            } catch (e4) { /* ignore */ }
        }
        state.ctx = null;
        state.analyser = null;
    }

    function finish(state) {
        if (!state || state.done) return;
        var elapsed = Math.min(state.opts.durationSec, (performance.now() - state.wallStart) / 1000);
        var result;
        try {
            result = summarize(state.frames, elapsed);
        } catch (e) {
            result = {
                ok: false,
                reason: "analysis",
                message: "Запись есть, но разобрать её не вышло. Попробуй ещё раз."
            };
        }
        state.done = true;
        release(state);
        if (current === state) current = null;
        if (result && result.ok) {
            try {
                if (state.opts.onEnd) state.opts.onEnd(result);
            } catch (e2) { /* ignore */ }
        } else {
            try {
                if (state.opts.onError) state.opts.onError(result);
            } catch (e3) { /* ignore */ }
        }
    }

    function fail(state, reason, message) {
        if (!state || state.done) return;
        state.done = true;
        release(state);
        if (current === state) current = null;
        try {
            if (state.opts.onError) {
                state.opts.onError({ ok: false, reason: reason, message: message });
            }
        } catch (e) { /* ignore */ }
    }

    /* ------------------------------------------------------------------
       Уход со страницы: микрофон и AudioContext не должны переживать
       сворачивание/закрытие, иначе микрофон остаётся занятым до
       перезапуска приложения.
       ------------------------------------------------------------------ */

    var lifecycleBound = false;

    function interrupt(message) {
        if (!current) return false;
        var state = current;
        state.done = true;
        release(state);
        current = null;
        try {
            if (state.opts.onError) {
                state.opts.onError({ ok: false, reason: "interrupted", message: message });
            }
        } catch (e) { /* ignore */ }
        return true;
    }

    function bindLifecycle() {
        if (lifecycleBound) return;
        if (typeof document === "undefined" || !document.addEventListener) return;
        lifecycleBound = true;
        document.addEventListener("visibilitychange", function () {
            if (document.visibilityState === "hidden") {
                interrupt("Запись прервана: приложение свёрнуто.");
            }
        });
        window.addEventListener("pagehide", function () {
            interrupt("Запись прервана: страница закрыта.");
        });
        window.addEventListener("beforeunload", function () {
            interrupt("Запись прервана: страница закрыта.");
        });
    }

    /* ------------------------------------------------------------------
       Один кадр: RMS, шумовой пол, VAD, F0, спектр для эквалайзера
       ------------------------------------------------------------------ */

    function computeRms(buf) {
        var sum = 0;
        for (var i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        return Math.sqrt(sum / buf.length);
    }

    function updateNoiseFloor(state, rms, t) {
        if (t < 0.5) {
            state.calib.push(rms);
            state.noiseFloor = clamp(medianOf(state.calib), 0.0025, 0.02);
            return;
        }
        state.rmsWindow.push(rms);
        if (state.rmsWindow.length > 90) state.rmsWindow.shift();
        var winMin = state.rmsWindow[0];
        for (var i = 1; i < state.rmsWindow.length; i++) {
            if (state.rmsWindow[i] < winMin) winMin = state.rmsWindow[i];
        }
        if (winMin < state.noiseFloor) {
            state.noiseFloor = state.noiseFloor * 0.96 + winMin * 0.04;
        } else {
            state.noiseFloor = state.noiseFloor * 1.001;
        }
        state.noiseFloor = clamp(state.noiseFloor, 0.0025, 0.02);
    }

    /* Нормированная автокорреляция 1024 сэмплов. Возвращает F0 или 0. */
    function estimateF0(state, buf, sampleRate) {
        var N = 1024;
        var offset = buf.length - N;
        if (offset < 0) return 0;

        var i, sum = 0;
        for (i = 0; i < N; i++) sum += buf[offset + i];
        var avg = sum / N;

        var x = state.f0buf;
        var prefix = state.prefix;
        prefix[0] = 0;
        for (i = 0; i < N; i++) {
            x[i] = buf[offset + i] - avg;
            prefix[i + 1] = prefix[i] + x[i] * x[i];
        }

        var minLag = Math.max(2, Math.floor(sampleRate / DEFAULTS.maxF0));
        var maxLag = Math.min(N - 2, Math.floor(sampleRate / DEFAULTS.minF0));
        if (maxLag <= minLag) return 0;

        var bestLag = 0;
        var best = -1;
        var lag, n, num, ea, eb, r;

        for (lag = minLag; lag <= maxLag; lag += 2) {
            n = N - lag;
            num = 0;
            for (i = 0; i < n; i++) num += x[i] * x[i + lag];
            ea = prefix[n];
            eb = prefix[N] - prefix[lag];
            r = num / Math.sqrt(ea * eb + 1e-12);
            if (r > best) {
                best = r;
                bestLag = lag;
            }
        }

        if (best < DEFAULTS.correlation || !bestLag) return 0;

        /* Уточняем лаг вокруг грубого пика шагом 1. */
        var from = Math.max(minLag, bestLag - 2);
        var to = Math.min(maxLag, bestLag + 2);
        for (lag = from; lag <= to; lag++) {
            n = N - lag;
            num = 0;
            for (i = 0; i < n; i++) num += x[i] * x[i + lag];
            ea = prefix[n];
            eb = prefix[N] - prefix[lag];
            r = num / Math.sqrt(ea * eb + 1e-12);
            if (r > best) {
                best = r;
                bestLag = lag;
            }
        }

        /* Параболическая интерполяция: точность F0 без роста окна. */
        var refined = bestLag;
        if (bestLag > minLag && bestLag < maxLag) {
            function corrAt(l) {
                var nn = N - l;
                var nnSum = 0;
                for (var k = 0; k < nn; k++) nnSum += x[k] * x[k + l];
                return nnSum / Math.sqrt((prefix[nn]) * (prefix[N] - prefix[l]) + 1e-12);
            }
            var y0 = corrAt(bestLag - 1);
            var y1 = best;
            var y2 = corrAt(bestLag + 1);
            var denom = y0 - 2 * y1 + y2;
            if (Math.abs(denom) > 1e-9) {
                var delta = 0.5 * (y0 - y2) / denom;
                if (delta > -1 && delta < 1) refined = bestLag + delta;
            }
        }

        var f0 = sampleRate / refined;
        if (!isFinite(f0) || f0 < DEFAULTS.minF0 || f0 > DEFAULTS.maxF0) return 0;
        return f0;
    }

    function levelBands(state) {
        var freq = state.freqBuf;
        var bins = freq.length;
        var levels = new Array(LEVELS);
        for (var b = 0; b < LEVELS; b++) {
            var from = Math.floor(Math.pow(b / LEVELS, 1.65) * bins * 0.72);
            var to = Math.floor(Math.pow((b + 1) / LEVELS, 1.65) * bins * 0.72);
            if (to <= from) to = from + 1;
            if (to > bins) to = bins;
            var sum = 0;
            for (var i = from; i < to; i++) sum += freq[i];
            var value = clamp(sum / ((to - from) * 255), 0, 1);
            state.smooth[b] = Math.max(value, state.smooth[b] * 0.78);
            levels[b] = state.smooth[b];
        }
        return levels;
    }

    function depthFromF0(f0) {
        if (!f0) return 0;
        if (f0 < 85) return clamp(78 - (85 - f0) * 1.5, 12, 78);
        if (f0 > 155) return clamp(78 - (f0 - 155) * 1.0, 8, 78);
        return clamp(100 - Math.abs(f0 - 120) * 0.6, 60, 100);
    }

    function tick(state) {
        if (!state || state.done || current !== state) return;

        var now = performance.now();
        var t = (now - state.wallStart) / 1000;
        if (t >= state.opts.durationSec) {
            finish(state);
            return;
        }
        state.raf = window.requestAnimationFrame(function () { tick(state); });

        var analyser = state.analyser;
        if (!analyser) return;

        analyser.getFloatTimeDomainData(state.timeBuf);
        analyser.getByteFrequencyData(state.freqBuf);

        var rms = computeRms(state.timeBuf);
        var db = dbOf(rms);
        var dt = state.lastT === null ? 0 : Math.max(0, t - state.lastT);
        state.lastT = t;

        updateNoiseFloor(state, rms, t);
        var threshold = Math.max(state.noiseFloor * 2.2, DEFAULTS.voiceFloor);

        if (!state.voiceActive && rms > threshold) {
            state.voiceActive = true;
        } else if (state.voiceActive && rms < threshold * 0.72) {
            state.voiceActive = false;
        }

        var f0 = 0;
        if (state.voiceActive) {
            f0 = estimateF0(state, state.timeBuf, state.ctx.sampleRate);
        }

        /* Живой счётчик уверенных пауз: тишина 0.4–1.6 с между фразами. */
        if (!state.voiceActive) {
            if (state.silenceStart === null) state.silenceStart = t;
        } else if (state.silenceStart !== null) {
            var pause = t - state.silenceStart;
            if (pause >= PAUSE_MIN && pause <= PAUSE_MAX) state.pauseLive++;
            state.silenceStart = null;
        }

        var frame = {
            t: t,
            dt: dt,
            rms: rms,
            db: db,
            voiced: state.voiceActive,
            f0: f0
        };
        state.frames.push(frame);

        var levels = levelBands(state);

        if (state.opts.onFrame) {
            try {
                state.opts.onFrame({
                    t: t,
                    duration: state.opts.durationSec,
                    rms: rms,
                    db: db,
                    volume: clamp((db + 55) / 45, 0, 1),
                    f0: f0,
                    voiced: state.voiceActive,
                    levels: levels,
                    pauses: state.pauseLive,
                    depth: depthFromF0(f0),
                    noiseFloor: state.noiseFloor
                });
            } catch (e) { /* кадр не должен ломать запись */ }
        }
    }

    /* ------------------------------------------------------------------
       Итоговые метрики
       ------------------------------------------------------------------ */

    function buildPhrases(frames) {
        var phrases = [];
        var cur = [];
        for (var i = 0; i < frames.length; i++) {
            var f = frames[i];
            if (cur.length && f.t - cur[cur.length - 1].t > SPEECH_GAP) {
                phrases.push(cur);
                cur = [];
            }
            if (f.voiced) cur.push(f);
        }
        if (cur.length) phrases.push(cur);
        return phrases;
    }

    /* Пики громкости = слоговые ядра. Возвращаем времена: по ним считается
       и темп, и стабильность ритма (критерий по интервалам между слогами). */
    function syllablePeakTimes(frames, threshold) {
        var times = [];
        if (frames.length < 3) return times;
        var smoothed = new Array(frames.length);
        for (var i = 0; i < frames.length; i++) {
            var a = frames[Math.max(0, i - 1)].rms;
            var b = frames[i].rms;
            var c = frames[Math.min(frames.length - 1, i + 1)].rms;
            smoothed[i] = (a + b + c) / 3;
        }
        var lastPeakT = -1;
        for (var j = 1; j < smoothed.length - 1; j++) {
            if (frames[j].voiced &&
                smoothed[j] >= smoothed[j - 1] &&
                smoothed[j] > smoothed[j + 1] &&
                smoothed[j] > threshold &&
                frames[j].t - lastPeakT >= 0.12) {
                times.push(frames[j].t);
                lastPeakT = frames[j].t;
            }
        }
        return times;
    }

    function countSyllablePeaks(frames, threshold) {
        return syllablePeakTimes(frames, threshold).length;
    }

    function summarize(frames, elapsed) {
        var duration = clamp(elapsed, 0, 180);
        if (!frames || !frames.length) {
            return {
                ok: false,
                reason: "empty",
                message: "Запись не началась: нет ни одного кадра. Попробуй ещё раз."
            };
        }

        var i, f;
        var f0s = [];
        var voiced = [];
        var speechTime = 0;
        var dbs = [];

        for (i = 0; i < frames.length; i++) {
            f = frames[i];
            if (f.voiced) {
                speechTime += f.dt || 0;
                if (f.f0 > 0) {
                    f0s.push(f.f0);
                    voiced.push(f);
                }
            }
            if (f.rms > 0.0008) dbs.push(f.db);
        }

        var meanF0 = meanOf(f0s);
        var medianF0 = medianOf(f0s);
        var stability = meanF0 > 0 ? clamp(1 - stdOf(f0s, meanF0) / meanF0, 0, 1) : 0;

        var jitter = 0;
        if (meanF0 > 0 && f0s.length > 1) {
            var diffs = 0;
            var count = 0;
            var prev = null;
            for (i = 0; i < frames.length; i++) {
                f = frames[i];
                if (f.voiced && f.f0 > 0) {
                    if (prev && f.t - prev.t <= 0.15) {
                        diffs += Math.abs(f.f0 - prev.f0);
                        count++;
                    }
                    prev = f;
                } else {
                    prev = null;
                }
            }
            if (count) jitter = clamp(diffs / count / meanF0, 0, 1);
        }

        var speechRatio = duration > 0 ? clamp(speechTime / duration, 0, 1) : 0;

        /* Паузы считаем только между голосовыми фрагментами: тишина в начале
           и в конце — не пауза, а подготовка/выдох. */
        var pauseCount = 0;
        var longPauses = 0;
        var pauseDurations = [];
        var pauseTotalSec = 0;
        var silenceStart = null;
        for (i = 0; i < frames.length; i++) {
            f = frames[i];
            if (!f.voiced) {
                if (silenceStart === null) silenceStart = f.t;
            } else if (silenceStart !== null) {
                var pause = f.t - silenceStart;
                if (pause >= PAUSE_MIN && pause <= PAUSE_MAX) {
                    pauseCount++;
                    pauseDurations.push(pause);
                } else if (pause > PAUSE_MAX) {
                    longPauses++;
                }
                pauseTotalSec += pause;
                silenceStart = null;
            }
        }
        var avgPause = meanOf(pauseDurations);
        var pauseRatio = duration > 0 ? clamp(pauseTotalSec / duration, 0, 1) : 0;

        var threshold = 0.012;
        var syllableTimes = syllablePeakTimes(frames, threshold);
        var peaks = syllableTimes.length;
        var pace = speechTime > 0.5 ? clamp(peaks / speechTime, 0, 12) : 0;

        /* Темп в словах/мин: слоги → слова через среднее число слогов в
           русском слове (2.2). Это оценка по паузам между слогами, а не
           распознавание текста, но для темпа её достаточно. */
        var wordsPerMinute = speechTime > 0.5
            ? clamp((peaks / 2.2) / (speechTime / 60), 0, 400)
            : 0;

        /* Стабильность ритма: коэффициент вариации интервалов между
           слоговыми пиками. Ровный ритм — CV меньше, стабильность выше. */
        var rhythmStability = 0;
        if (syllableTimes.length >= 5) {
            var intervals = [];
            for (i = 1; i < syllableTimes.length; i++) {
                var gap = syllableTimes[i] - syllableTimes[i - 1];
                if (gap > 0 && gap < 1.2) intervals.push(gap);
            }
            if (intervals.length >= 4) {
                var ivMean = meanOf(intervals);
                if (ivMean > 0) {
                    var ivCv = stdOf(intervals, ivMean) / ivMean;
                    rhythmStability = clamp(1 - ivCv, 0, 1);
                }
            }
        }

        /* Вариативность высоты тона в полутонах: 0 — монотон, 1.5–4 —
           живая интонация, больше 7 — «прыгающий» голос. */
        var pitchVariability = 0;
        if (f0s.length >= 4 && medianF0 > 0) {
            var semis = [];
            for (i = 0; i < f0s.length; i++) {
                semis.push(12 * Math.log(f0s[i] / medianF0) / Math.LN2);
            }
            pitchVariability = stdOf(semis, meanOf(semis));
        }

        var dynamics = 0;
        if (dbs.length >= 4) {
            dynamics = clamp(percentileOf(dbs, 0.95) - percentileOf(dbs, 0.1), 0, 60);
        }

        var phrases = buildPhrases(frames);
        var phraseCount = 0;
        var swallowed = 0;
        for (i = 0; i < phrases.length; i++) {
            var phrase = phrases[i];
            if (phrase.length < 2) continue;
            var phraseStart = phrase[0].t;
            var phraseEnd = phrase[phrase.length - 1].t;
            if (phraseEnd - phraseStart < MIN_PHRASE) continue;

            var peak = 0;
            for (var k = 0; k < phrase.length; k++) {
                if (phrase[k].rms > peak) peak = phrase[k].rms;
            }
            if (peak <= 0) continue;

            var tailSum = 0;
            var tailCount = 0;
            var tailFrom = phraseEnd - TAIL_SEC;
            for (k = 0; k < phrase.length; k++) {
                if (phrase[k].t >= tailFrom) {
                    tailSum += phrase[k].rms;
                    tailCount++;
                }
            }
            if (!tailCount) {
                tailSum = phrase[phrase.length - 1].rms;
                tailCount = 1;
            }
            phraseCount++;
            if (tailSum / tailCount < peak * 0.35) swallowed++;
        }
        var endingsSwallowed = phraseCount ? swallowed / phraseCount : 0;

        return {
            ok: true,
            f0: round1(medianF0),
            stability: round2(stability),
            jitter: round3(jitter),
            pauses: pauseCount,
            avgPause: round2(avgPause),
            longPauses: longPauses,
            speechRatio: round2(speechRatio),
            pace: round1(pace),
            wordsPerMinute: round1(wordsPerMinute),
            pauseRatio: round2(pauseRatio),
            pitchVariability: round2(pitchVariability),
            rhythmStability: round2(rhythmStability),
            speechTimeSec: round1(speechTime),
            dynamicsDb: round1(dynamics),
            endingsSwallowed: round3(endingsSwallowed),
            phraseCount: phraseCount,
            durationSec: round1(duration),
            voicedFrames: voiced.length,
            frameCount: frames.length
        };
    }

    /* ------------------------------------------------------------------
       Публичный API
       ------------------------------------------------------------------ */

    function start(options) {
        var opts = options || {};
        var state = {
            opts: {
                durationSec: clamp(opts.durationSec || DEFAULTS.durationSec, 5, 120),
                onFrame: typeof opts.onFrame === "function" ? opts.onFrame : null,
                onEnd: typeof opts.onEnd === "function" ? opts.onEnd : null,
                onError: typeof opts.onError === "function" ? opts.onError : null
            },
            done: false,
            ctx: null,
            stream: null,
            source: null,
            analyser: null,
            raf: 0,
            timer: 0,
            timeBuf: null,
            freqBuf: null,
            f0buf: new Float32Array(1024),
            prefix: new Float64Array(1025),
            frames: [],
            smooth: new Array(LEVELS),
            calib: [],
            rmsWindow: [],
            noiseFloor: 0.008,
            voiceActive: false,
            silenceStart: null,
            pauseLive: 0,
            lastT: null,
            wallStart: 0
        };

        for (var b = 0; b < LEVELS; b++) state.smooth[b] = 0;

        if (current) {
            try { finish(current); } catch (e) { /* ignore */ }
            current = null;
        }

        if (!isSupported()) {
            var unsupported = {
                ok: false,
                reason: "unsupported",
                message: "Этот браузер не умеет слушать микрофон. Открой приложение в Chrome или Telegram на Android."
            };
            setTimeout(function () {
                try { if (state.opts.onError) state.opts.onError(unsupported); } catch (e) { /* ignore */ }
            }, 0);
            return false;
        }

        current = state;

        try {
            navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: false,
                    autoGainControl: false
                }
            }).then(function (stream) {
                if (state.done || current !== state) {
                    try {
                        var tracks = stream.getTracks ? stream.getTracks() : [];
                        for (var i = 0; i < tracks.length; i++) {
                            try { tracks[i].stop(); } catch (e) { /* ignore */ }
                        }
                    } catch (e2) { /* ignore */ }
                    return;
                }
                try {
                    state.stream = stream;
                    var Ctx = window.AudioContext || window.webkitAudioContext;
                    state.ctx = new Ctx();
                    if (state.ctx.state === "suspended" && typeof state.ctx.resume === "function") {
                        try {
                            var resumed = state.ctx.resume();
                            if (resumed && typeof resumed.catch === "function") resumed.catch(function () {});
                        } catch (e3) { /* ignore */ }
                    }
                    state.analyser = state.ctx.createAnalyser();
                    state.analyser.fftSize = DEFAULTS.fftSize;
                    state.analyser.smoothingTimeConstant = DEFAULTS.smoothing;
                    state.source = state.ctx.createMediaStreamSource(stream);
                    state.source.connect(state.analyser);
                    state.timeBuf = new Float32Array(state.analyser.fftSize);
                    state.freqBuf = new Uint8Array(state.analyser.frequencyBinCount);
                    state.wallStart = performance.now();
                    state.lastT = null;

                    state.timer = setTimeout(function () {
                        if (current === state && !state.done) finish(state);
                    }, state.opts.durationSec * 1000 + 80);

                    state.raf = window.requestAnimationFrame(function () { tick(state); });
                } catch (e4) {
                    fail(state, "audio", "Не удалось запустить аудио. Перезапусти приложение и попробуй снова.");
                }
            }).catch(function (err) {
                var info = errorInfo(err);
                fail(state, info.reason, info.message);
            });
        } catch (e5) {
            var info2 = errorInfo(e5);
            fail(state, info2.reason, info2.message);
            return false;
        }

        return true;
    }

    function stop() {
        if (!current) return false;
        finish(current);
        return true;
    }

    function cancel() {
        if (!current) return false;
        var state = current;
        state.done = true;
        release(state);
        current = null;
        return true;
    }

    bindLifecycle();

    window.VoicePowerAnalyzer = {
        start: start,
        stop: stop,
        cancel: cancel,
        isSupported: isSupported,
        /* Для отладки и ручных проверок без микрофона. */
        _summarize: summarize,
        _depthFromF0: depthFromF0,
        _estimateF0: estimateF0
    };

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["features/voice/voice_analyzer"] = true;
    window.__MODULES["voice_analyzer"] = true;
})();
