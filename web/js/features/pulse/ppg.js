/* =====================================================================
   PPG — ПУЛЬС ПО КАМЕРЕ (js/features/pulse/ppg.js)

   Фотоплетизмография на телефоне: камера смотрит на подушечку пальца,
   вспышка подсвечивает кожу, а кровь меняет яркость красного канала с
   каждым ударом сердца. Движок:

     1. просит камеру (сначала заднюю, потом фронтальную);
     2. пробует включить вспышку (torch); не получилось — не страшно;
     3. каждый кадр рисует видео на скрытый canvas 80×80 и берёт средний
        R/G/B по центральному кропу 50%;
     4. считает «палец приложен» по красному каналу (R > 175 и R > G×1.45);
     5. убирает постоянную составляющую (скользящее среднее ~2 с) и
        прогоняет сигнал через каскад однополюсных IIR 0.75–3.3 Гц;
     6. ищет пики (не чаще 300 мс) и собирает интервалы RR;
     7. по медиане RR считает BPM, по RMSSD — индекс стресса.

   Никаких библиотек и сборки: обычный IIFE, публикует window.PPGHeartRate.

   Публичный API:
     PPGHeartRate.start({videoEl, canvasEl, durationSec, onSample, onBeat,
                         onProgress, onStatus}) -> Promise<result>
     PPGHeartRate.stop()
     PPGHeartRate.isSupported() -> boolean
     PPGHeartRate.analyze(rrSeconds, quality) -> result   (чистая функция)
     PPGHeartRate.classifyPulse(bpm) -> "low" | "normal" | "high"
     PPGHeartRate.stressFromRmssd(rmssd) -> 0..100

   result:
     {ok:true, bpm, rmssd, stressIndex, quality, rr:[мс], beats, durationSec}
     {ok:false, reason:"cancelled"|"no-signal"|"unsupported"|"camera",
      message}

   onStatus(text, code) — код нужен UI для своей логики, текст — для строки
   статуса. onBeat({bpm, rr}) зовётся на каждом найденном пике.
   ===================================================================== */
(function () {
    "use strict";

    if (window.PPGHeartRate) return; // повторная загрузка не ломает страницу

    var DEFAULTS = {
        durationSec: 15,    // длина замера
        minPeaks: 5,        // меньше пиков — сигнала нет
        minRrSec: 0.3,      // 200 уд/мин — верхняя физиологическая граница
        maxRrSec: 2.0,      // 30 уд/мин — нижняя
        canvasSize: 80,     // рабочий буфер кадра
        cropRatio: 0.5,     // берём центр 50% кадра
        fingerR: 175,       // минимальная средняя яркость красного
        fingerRatio: 1.45,  // R должен быть заметно больше G
        fingerHintMs: 2000, // сколько ждём палец до подсказки
        movingAvgSec: 2.0,  // окно удаления постоянной составляющей
        hpHz: 0.75,         // нижняя частота полосы
        lpHz: 3.3,          // верхняя частота полосы
        peakThresholdK: 0.55, // порог пика в долях СКО
        peakRefractorySec: 0.3
    };

    // Активный замер. Один на страницу: одновременно двух замеров не бывает.
    var active = null;

    // ------------------------------------------------------------------
    // Чистые хелперы (их же использует UI для демо и тестов)
    // ------------------------------------------------------------------

    function clamp(value, lo, hi) {
        if (!isFinite(value)) return lo;
        return value < lo ? lo : (value > hi ? hi : value);
    }

    function median(values) {
        if (!values || !values.length) return 0;
        var sorted = values.slice().sort(function (a, b) { return a - b; });
        var mid = sorted.length >> 1;
        return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }

    function mean(values) {
        if (!values || !values.length) return 0;
        var sum = 0;
        for (var i = 0; i < values.length; i++) sum += values[i];
        return sum / values.length;
    }

    /* Индекс стресса: высокий RMSSD (вариабельность ритма) = низкий стресс. */
    function stressFromRmssd(rmssd) {
        var value = Number(rmssd);
        if (!isFinite(value) || value < 0) value = 0;
        return Math.round(100 - clamp(value / 80 * 100, 0, 100));
    }

    function classifyPulse(bpm) {
        var value = Number(bpm);
        if (!isFinite(value)) return "normal";
        if (value < 60) return "low";
        if (value <= 90) return "normal";
        return "high";
    }

    /* Единая точка расчёта результата: и камера, и демо идут сюда. */
    function analyze(rrSeconds, quality, options) {
        var opts = options || {};
        var rr = [];
        (rrSeconds || []).forEach(function (value) {
            var v = Number(value);
            if (isFinite(v) && v >= DEFAULTS.minRrSec && v <= DEFAULTS.maxRrSec) rr.push(v);
        });
        if (rr.length < 4) {
            return { ok: false, reason: "no-signal", rr: [], beats: rr.length };
        }
        var med = median(rr);
        // Артефакты (пропущенный или лишний удар) отсекаем по медиане: они
        // раздувают RMSSD сильнее всего, а BPM почти не двигают.
        var clean = rr.filter(function (v) { return Math.abs(v - med) <= med * 0.35; });
        if (clean.length < 4) clean = rr;
        var cleanMed = median(clean);
        var bpm = Math.round(60 / cleanMed);
        if (!isFinite(bpm) || bpm < 30 || bpm > 220) {
            return { ok: false, reason: "no-signal", rr: rr, beats: rr.length };
        }
        var sumSq = 0;
        var pairs = 0;
        for (var i = 1; i < clean.length; i++) {
            var diffMs = (clean[i] - clean[i - 1]) * 1000;
            sumSq += diffMs * diffMs;
            pairs++;
        }
        var rmssd = pairs ? Math.sqrt(sumSq / pairs) : 0;
        return {
            ok: true,
            bpm: bpm,
            rmssd: Math.round(rmssd * 10) / 10,
            stressIndex: stressFromRmssd(rmssd),
            quality: Math.round(clamp(Number(quality) || 0, 0, 100)),
            rr: rr.map(function (v) { return Math.round(v * 1000); }),
            beats: rr.length,
            durationSec: Math.round((opts.durationSec || 0) * 10) / 10
        };
    }

    function isSupported() {
        try {
            return !!(navigator.mediaDevices &&
                typeof navigator.mediaDevices.getUserMedia === "function");
        } catch (e) {
            return false;
        }
    }

    // ------------------------------------------------------------------
    // Однополюсные IIR с коэффициентами от реального dt: частота кадров
    // скачет (60/90/120 Гц), фиксированные коэффициенты здесь врут.
    // ------------------------------------------------------------------

    function lowpassStep(prev, x, dt, hz) {
        var rc = 1 / (2 * Math.PI * hz);
        var a = dt / (rc + dt);
        return prev + a * (x - prev);
    }

    function highpassStep(prevY, prevX, x, dt, hz) {
        var rc = 1 / (2 * Math.PI * hz);
        var a = rc / (rc + dt);
        return a * (prevY + x - prevX);
    }

    // ------------------------------------------------------------------
    // Состояние замера
    // ------------------------------------------------------------------

    function createSession(options) {
        return {
            options: options,
            videoEl: options.videoEl || null,
            canvasEl: options.canvasEl || null,
            stream: null,
            track: null,
            torch: false,
            facing: "environment",
            ghostVideo: false,
            running: false,
            cancelled: false,
            resolved: false,
            raf: 0,
            resolve: null,
            startMs: 0,
            frames: 0,
            validFrames: 0,
            peaks: 0,
            lastPeakMs: 0,
            rr: [],
            rawBuffer: [],      // {t, v} сырой R для скользящего среднего
            hpX: 0,
            hpY1: 0,
            hpY2: 0,
            lp1: 0,
            lp2: 0,
            filtPrev1: null,
            filtPrev2: null,
            hist: [],           // последние отфильтрованные точки для порога
            lastFingerMs: 0,
            fingerSeen: false,
            lastStatus: "",
            lastStatusMs: 0,
            lastSampleMs: 0
        };
    }

    function emitStatus(session, text, code, force) {
        if (!session || !session.options.onStatus) return;
        var now = Date.now();
        if (!force && session.lastStatus === code && now - session.lastStatusMs < 2500) return;
        session.lastStatus = code;
        session.lastStatusMs = now;
        try { session.options.onStatus(text, code || ""); } catch (e) { }
    }

    function safeCall(fn, arg) {
        if (typeof fn !== "function") return;
        try { fn(arg); } catch (e) { /* UI не должен ломать замер */ }
    }

    // ------------------------------------------------------------------
    // Камера и вспышка
    // ------------------------------------------------------------------

    function cameraError(code, message) {
        var err = new Error(message || code);
        err.code = code;
        return err;
    }

    async function openCamera(session) {
        if (!isSupported()) throw cameraError("unsupported", "камера недоступна");
        var media = navigator.mediaDevices;
        var first = {
            video: {
                facingMode: "environment",
                width: { ideal: 128 },
                height: { ideal: 128 }
            },
            audio: false
        };
        try {
            session.stream = await media.getUserMedia(first);
            session.facing = "environment";
        } catch (err) {
            // Задняя камера недоступна (десктоп, браузер, политика) —
            // пробуем фронтальную: замер возможен, но без вспышки.
            var second = {
                video: {
                    facingMode: "user",
                    width: { ideal: 128 },
                    height: { ideal: 128 }
                },
                audio: false
            };
            try {
                session.stream = await media.getUserMedia(second);
                session.facing = "user";
            } catch (err2) {
                throw cameraError("camera", "камера недоступна: " +
                    ((err2 && err2.name) || (err && err.name) || "ошибка"));
            }
        }
        var tracks = session.stream.getVideoTracks ? session.stream.getVideoTracks() : [];
        session.track = tracks && tracks.length ? tracks[0] : null;
        if (!session.track) throw cameraError("camera", "камера не вернула видео");
    }

    async function setupVideo(session) {
        var video = session.videoEl;
        if (!video) {
            video = document.createElement("video");
            video.setAttribute("playsinline", "");
            video.muted = true;
            video.autoplay = true;
            video.style.cssText = "position:fixed;left:-4px;top:-4px;width:2px;height:2px;" +
                "opacity:0;pointer-events:none;z-index:-1;";
            document.body.appendChild(video);
            session.videoEl = video;
            session.ghostVideo = true;
        }
        session.videoEl = video;
        video.muted = true;
        video.setAttribute("playsinline", "");
        video.setAttribute("autoplay", "");
        try { video.srcObject = session.stream; } catch (e) { }
        try { await video.play(); } catch (e) { /* iOS иногда требует жест — поток всё равно пойдёт */ }
        // Ждём первые кадры: без размеров canvas.drawImage даст пустоту.
        var started = Date.now();
        while (Date.now() - started < 2500) {
            if (video.videoWidth > 0 && video.videoHeight > 0) break;
            await new Promise(function (r) { setTimeout(r, 60); });
        }
    }

    async function enableTorch(session) {
        if (session.facing === "user") {
            emitStatus(session, "камера спереди, вспышка недоступна", "front-camera", true);
            return;
        }
        var track = session.track;
        if (!track || typeof track.applyConstraints !== "function") {
            emitStatus(session, "вспышка недоступна, приложи палец плотнее и не двигайся", "no-torch", true);
            return;
        }
        try {
            var caps = typeof track.getCapabilities === "function" ? track.getCapabilities() : null;
            if (caps && caps.torch === false) throw new Error("torch not supported");
            await track.applyConstraints({ advanced: [{ torch: true }] });
            session.torch = true;
        } catch (e) {
            emitStatus(session, "вспышка недоступна, приложи палец плотнее и не двигайся", "no-torch", true);
        }
    }

    // ------------------------------------------------------------------
    // Буфер кадра
    // ------------------------------------------------------------------

    function prepareCanvas(session) {
        var canvas = session.canvasEl;
        if (!canvas) {
            canvas = document.createElement("canvas");
            session.canvasEl = canvas;
        }
        canvas.width = DEFAULTS.canvasSize;
        canvas.height = DEFAULTS.canvasSize;
        var ctx;
        try {
            ctx = canvas.getContext("2d", { willReadFrequently: true });
        } catch (e) {
            ctx = null;
        }
        if (!ctx) ctx = canvas.getContext("2d");
        if (!ctx) throw cameraError("camera", "canvas 2d недоступен");
        session.ctx = ctx;
    }

    /* Средний цвет центрального кропа. Возвращает {r,g,b}. */
    function readCenterColor(session) {
        var video = session.videoEl;
        var canvas = session.canvasEl;
        var ctx = session.ctx;
        if (!video || !ctx) return null;
        var w = video.videoWidth || 0;
        var h = video.videoHeight || 0;
        if (!w || !h) return null;
        var cropW = Math.max(1, Math.round(w * DEFAULTS.cropRatio));
        var cropH = Math.max(1, Math.round(h * DEFAULTS.cropRatio));
        var sx = Math.round((w - cropW) / 2);
        var sy = Math.round((h - cropH) / 2);
        try {
            ctx.drawImage(video, sx, sy, cropW, cropH, 0, 0, DEFAULTS.canvasSize, DEFAULTS.canvasSize);
            var data = ctx.getImageData(0, 0, DEFAULTS.canvasSize, DEFAULTS.canvasSize).data;
            var r = 0, g = 0, b = 0, n = 0;
            for (var i = 0; i < data.length; i += 4) {
                r += data[i];
                g += data[i + 1];
                b += data[i + 2];
                n++;
            }
            if (!n) return null;
            return { r: r / n, g: g / n, b: b / n };
        } catch (e) {
            return null;
        }
    }

    // ------------------------------------------------------------------
    // Сигнал: снятие постоянной составляющей + полосовой фильтр
    // ------------------------------------------------------------------

    function pushRaw(session, tSec, value) {
        var buf = session.rawBuffer;
        buf.push({ t: tSec, v: value });
        while (buf.length && tSec - buf[0].t > DEFAULTS.movingAvgSec) buf.shift();
        var sum = 0;
        for (var i = 0; i < buf.length; i++) sum += buf[i].v;
        return value - (sum / buf.length);
    }

    function filterSample(session, tSec, x) {
        var dt = session.prevSampleT ? (tSec - session.prevSampleT) : (1 / 60);
        dt = clamp(dt, 1 / 240, 0.25);
        session.prevSampleT = tSec;
        var centered = pushRaw(session, tSec, x);
        // Каскад из двух однополюсных звеньев с каждой стороны: мягче
        // подавляет дыхание и шум матрицы, чем один фильтр.
        session.hpY1 = highpassStep(session.hpY1, session.hpX, centered, dt, DEFAULTS.hpHz);
        session.hpX = centered;
        session.hpY2 = highpassStep(session.hpY2, session.hpX2 || 0, session.hpY1, dt, DEFAULTS.hpHz);
        session.hpX2 = session.hpY1;
        session.lp1 = lowpassStep(session.lp1, session.hpY2, dt, DEFAULTS.lpHz);
        session.lp2 = lowpassStep(session.lp2, session.lp1, dt, DEFAULTS.lpHz);
        return session.lp2;
    }

    function pushHist(session, tSec, value) {
        var hist = session.hist;
        hist.push({ t: tSec, v: value });
        while (hist.length && tSec - hist[0].t > 1.6) hist.shift();
    }

    function histStats(session) {
        var hist = session.hist;
        if (hist.length < 8) return null;
        var sum = 0;
        for (var i = 0; i < hist.length; i++) sum += hist[i].v;
        var m = sum / hist.length;
        var sq = 0;
        for (var j = 0; j < hist.length; j++) {
            var d = hist[j].v - m;
            sq += d * d;
        }
        return { mean: m, sd: Math.sqrt(sq / hist.length) };
    }

    function detectPeak(session, tSec, filtered) {
        var stats = histStats(session);
        if (!stats) {
            session.filtPrev2 = session.filtPrev1;
            session.filtPrev1 = { t: tSec, v: filtered };
            return null;
        }
        var threshold = stats.mean + DEFAULTS.peakThresholdK * stats.sd;
        var peak = null;
        // Пик подтверждается только «на спуске»: prev выше позапрошлого и
        // не ниже текущего. Так шумовые зубцы не считаются ударами.
        if (session.filtPrev2 && session.filtPrev1) {
            var p2 = session.filtPrev2;
            var p1 = session.filtPrev1;
            if (p1.v > p2.v && p1.v >= filtered && p1.v > threshold) {
                var gap = p1.t - session.lastPeakMs / 1000;
                if (!session.lastPeakMs || gap >= DEFAULTS.peakRefractorySec) {
                    peak = p1;
                }
            }
        }
        session.filtPrev2 = session.filtPrev1;
        session.filtPrev1 = { t: tSec, v: filtered };
        return peak;
    }

    function acceptRr(session, rrSec) {
        if (!isFinite(rrSec) || rrSec < DEFAULTS.minRrSec || rrSec > DEFAULTS.maxRrSec) return null;
        if (session.rr.length >= 3) {
            var med = median(session.rr.slice(-5));
            // Пропущенный удар даёт почти двойной интервал, лишний — почти
            // половинный. Оба ломают RMSSD, поэтому в статистику не идут.
            if (Math.abs(rrSec - med) > med * 0.45) return null;
        }
        session.rr.push(rrSec);
        return rrSec;
    }

    function onBeatDetected(session, peak) {
        session.peaks++;
        var rrSec = 0;
        if (session.lastPeakMs) {
            rrSec = peak.t - session.lastPeakMs / 1000;
            acceptRr(session, rrSec);
        }
        session.lastPeakMs = peak.t * 1000;
        var recent = session.rr.slice(-6);
        var bpm = recent.length ? Math.round(60 / median(recent)) : 0;
        safeCall(session.options.onBeat, {
            bpm: bpm,
            rr: rrSec ? Math.round(rrSec * 1000) : 0,
            t: peak.t
        });
    }

    // ------------------------------------------------------------------
    // Основной цикл
    // ------------------------------------------------------------------

    function measureFrame(session, now) {
        if (!session.running) return;
        session.raf = requestAnimationFrame(function (t) { measureFrame(session, t); });
        if (session.cancelled) return;

        var color = readCenterColor(session);
        if (!color) return;

        if (!session.startMs) session.startMs = now;
        var elapsed = (now - session.startMs) / 1000;
        var tSec = now / 1000;
        session.frames++;

        var finger = color.r > DEFAULTS.fingerR && color.r > color.g * DEFAULTS.fingerRatio;
        if (finger) {
            session.validFrames++;
            session.lastFingerMs = now;
            if (!session.fingerSeen) {
                session.fingerSeen = true;
                emitStatus(session, "палец найден // не двигайся", "finger-ok", true);
            }
            var filtered = filterSample(session, tSec, color.r);
            pushHist(session, tSec, filtered);
            var peak = detectPeak(session, tSec, filtered);
            if (peak) onBeatDetected(session, peak);
            session.lastFiltered = filtered;
            if (now - session.lastSampleMs > 16) {
                session.lastSampleMs = now;
                safeCall(session.options.onSample, {
                    t: elapsed,
                    v: filtered,
                    r: color.r,
                    g: color.g,
                    b: color.b,
                    finger: true
                });
            }
        } else if (now - session.lastFingerMs > DEFAULTS.fingerHintMs) {
            emitStatus(session, "приложи палец к камере и вспышке", "finger", false);
        }

        if (session.options.onProgress) {
            try {
                session.options.onProgress(clamp(elapsed / session.durationSec, 0, 1), elapsed, finger);
            } catch (e) { }
        }

        if (elapsed >= session.durationSec) {
            var result = finalizeResult(session, elapsed);
            finish(session, result);
        }
    }

    function finalizeResult(session, elapsed) {
        var quality = session.frames ? (session.validFrames / session.frames) * 100 : 0;
        if (session.peaks < DEFAULTS.minPeaks) {
            return {
                ok: false,
                reason: "no-signal",
                message: "мало ударов: приложи палец плотнее и не двигайся",
                peaks: session.peaks,
                quality: Math.round(clamp(quality, 0, 100)),
                durationSec: Math.round(elapsed)
            };
        }
        var result = analyze(session.rr, quality, { durationSec: elapsed });
        result.peaks = session.peaks;
        if (result.ok) result.durationSec = Math.round(elapsed);
        return result;
    }

    // ------------------------------------------------------------------
    // Завершение и уборка
    // ------------------------------------------------------------------

    function stopTracks(session) {
        try {
            if (session.track) {
                try { session.track.onended = null; } catch (e) { }
                try { session.track.onmute = null; } catch (e) { }
            }
            if (session.stream && session.stream.getTracks) {
                session.stream.getTracks().forEach(function (track) {
                    try { track.stop(); } catch (e) { }
                });
            }
        } catch (e) { }
        // Ссылки обнуляем: повторный вызов не должен дёргать мёртвый поток,
        // а утечка камеры возможна только если трек остался жив.
        session.stream = null;
        session.track = null;
        try {
            if (session.videoEl) session.videoEl.srcObject = null;
        } catch (e) { }
        if (session.ghostVideo && session.videoEl && session.videoEl.parentNode) {
            try { session.videoEl.parentNode.removeChild(session.videoEl); } catch (e) { }
        }
        session.ghostVideo = false;
    }

    // Камеру могут отобрать извне (звонок, другая вкладка, политика ОС).
    // В этом случае замер обязан завершиться и погасить всё, что осталось.
    function watchTrack(session) {
        var track = session.track;
        if (!track || typeof track.addEventListener !== "function") return;
        try {
            track.addEventListener("ended", function () {
                if (session.resolved || session.cancelled) return;
                finish(session, { ok: false, reason: "camera", message: "камера отключилась" });
            });
        } catch (e) { }
    }

    function cleanup(session) {
        session.running = false;
        if (session.raf) {
            try { cancelAnimationFrame(session.raf); } catch (e) { }
            session.raf = 0;
        }
        var track = session.track;
        var torchWasOn = session.torch;
        session.torch = false;
        if (track && torchWasOn && typeof track.applyConstraints === "function") {
            // Гасим вспышку явно, но не ждём промис: остановка трека ниже
            // всё равно закрывает камеру и тушит свет. Ждать здесь нельзя:
            // некоторые браузеры не резолвят applyConstraints на мёртвом
            // треке и замер «завис» бы навсегда.
            try {
                var p = track.applyConstraints({ advanced: [{ torch: false }] });
                if (p && typeof p.catch === "function") p.catch(function () { });
            } catch (e) { /* ниже — обычная уборка */ }
        }
        stopTracks(session);
    }

    function finish(session, result) {
        if (!session || session.resolved) return;
        session.resolved = true;
        var resolve = session.resolve;
        session.resolve = null;
        cleanup(session);
        if (active === session) active = null;
        if (resolve) resolve(result);
    }

    // ------------------------------------------------------------------
    // Жизненный цикл страницы
    //
    // Камера и вспышка не должны переживать уход со страницы или скрытие
    // вкладки: на Android/iOS это оставляет горящий светодиод и занятую
    // камеру, а следующий замер потом не может открыть поток.
    // ------------------------------------------------------------------

    var lifecycleBound = false;

    function interrupt(reason, message) {
        var session = active;
        if (!session) return;
        session.cancelled = true;
        finish(session, { ok: false, reason: reason || "interrupted", message: message || "замер прерван" });
    }

    function bindLifecycle() {
        if (lifecycleBound) return;
        if (typeof document === "undefined" || !document.addEventListener) return;
        lifecycleBound = true;
        document.addEventListener("visibilitychange", function () {
            if (document.visibilityState !== "hidden") return;
            interrupt("interrupted", "замер прерван: приложение свёрнуто");
        });
        window.addEventListener("pagehide", function () {
            interrupt("interrupted", "замер прерван: страница закрыта");
        });
        window.addEventListener("beforeunload", function () {
            interrupt("interrupted", "замер прерван: страница закрыта");
        });
    }

    // ------------------------------------------------------------------
    // Публичные start / stop
    // ------------------------------------------------------------------

    async function start(options) {
        var opts = options || {};
        bindLifecycle();
        if (active) {
            // Новый замер вытесняет предыдущий: UI не должен застрять.
            try { stop(); } catch (e) { }
        }
        var durationSec = Number(opts.durationSec);
        if (!isFinite(durationSec) || durationSec < 5) durationSec = DEFAULTS.durationSec;

        var session = createSession({
            videoEl: opts.videoEl || null,
            canvasEl: opts.canvasEl || null,
            onSample: opts.onSample,
            onBeat: opts.onBeat,
            onProgress: opts.onProgress,
            onStatus: opts.onStatus
        });
        session.durationSec = durationSec;
        active = session;

        return new Promise(function (resolve) {
            session.resolve = resolve;
            (async function () {
                try {
                    prepareCanvas(session);
                    emitStatus(session, "запрашиваю камеру…", "opening", true);
                    await openCamera(session);
                    watchTrack(session);
                    if (session.cancelled) {
                        // Камеру успели открыть уже после отмены — её надо
                        // погасить, иначе она останется занятой.
                        stopTracks(session);
                        finish(session, { ok: false, reason: "cancelled" });
                        return;
                    }
                    await setupVideo(session);
                    if (session.cancelled) {
                        stopTracks(session);
                        finish(session, { ok: false, reason: "cancelled" });
                        return;
                    }
                    await enableTorch(session);
                    if (session.cancelled) {
                        stopTracks(session);
                        finish(session, { ok: false, reason: "cancelled" });
                        return;
                    }
                    session.running = true;
                    emitStatus(session, "приложи палец к камере и вспышке", "finger", true);
                    session.raf = requestAnimationFrame(function (t) { measureFrame(session, t); });
                } catch (err) {
                    var reason = (err && err.code) || "camera";
                    finish(session, {
                        ok: false,
                        reason: reason === "unsupported" ? "unsupported" : "camera",
                        message: (err && err.message) || "камера недоступна"
                    });
                }
            })();
        });
    }

    function stop() {
        var session = active;
        if (!session) return;
        session.cancelled = true;
        // Если камера ещё открывается, late-stream погасит start() по флагу
        // cancelled; повторный finish безопасен из-за session.resolved.
        finish(session, { ok: false, reason: "cancelled" });
    }

    window.PPGHeartRate = {
        start: start,
        stop: stop,
        isSupported: isSupported,
        analyze: analyze,
        classifyPulse: classifyPulse,
        stressFromRmssd: stressFromRmssd,
        median: median,
        clamp: clamp,
        DEFAULTS: DEFAULTS
    };
})();
