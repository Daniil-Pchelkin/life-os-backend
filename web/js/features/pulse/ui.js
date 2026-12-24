/* =====================================================================
   ПУЛЬС — UI (js/features/pulse/ui.js)

   Карточка «ПУЛЬС // КАМЕРА» в слоте #hardware-health-slot и модалка
   замера: кольцевой прогресс на 15 с, живой график пульсовой волны,
   счётчик BPM, результат с сохранением в /api/health/pulse.

   Публичный API: window.PulseScannerUI = {
     mount(),          // вставить карточку в слот (едем идемпотентно)
     __demo(options),  // демо-замер без камеры (для скриншотов)
     close(),          // закрыть модалку и остановить замер
     STORE_KEY
   }
   ===================================================================== */
(function () {
    "use strict";

    if (window.PulseScannerUI) return; // повторное подключение безопасно

    var DURATION = 15;
    var STORE_KEY = "synapse_pulse_last_v1";
    var RING_R = 54;
    var RING_C = 2 * Math.PI * RING_R;
    var WAVE_WINDOW = 4;       // сколько секунд волны держим на графике
    var WAVE_STEP = 1 / 40;    // шаг демо-генератора

    var els = {};
    var cardNode = null;
    var wave = [];             // {t, v} для графика
    var engineRunning = false;
    var lastResult = null;
    var saving = false;
    var lastDrawAt = 0;
    var toastTimer = 0;
    var closeTimer = 0;
    var demoState = null;
    var autoDemoDone = false;
    var engineWaiters = [];

    // ------------------------------------------------------------------
    // Мелкие утилиты
    // ------------------------------------------------------------------

    function $(id) { return document.getElementById(id); }

    function haptic(ms) {
        try { if (navigator.vibrate) navigator.vibrate(ms || 12); } catch (e) { }
    }

    function clamp(v, lo, hi) {
        if (!isFinite(v)) return lo;
        return v < lo ? lo : (v > hi ? hi : v);
    }

    function pad2(n) { return n < 10 ? "0" + n : "" + n; }

    function fmtDate(iso) {
        try {
            var d = iso ? new Date(iso) : new Date();
            if (isNaN(d.getTime())) d = new Date();
            return pad2(d.getDate()) + "." + pad2(d.getMonth() + 1);
        } catch (e) {
            return "";
        }
    }

    function loadLast() {
        try {
            var raw = localStorage.getItem(STORE_KEY);
            if (!raw) return null;
            var data = JSON.parse(raw);
            if (!data || !isFinite(Number(data.bpm))) return null;
            return data;
        } catch (e) {
            return null;
        }
    }

    function saveLast(bpm, stress, quality) {
        var data = {
            bpm: Math.round(Number(bpm) || 0),
            stressIndex: Math.round(Number(stress) || 0),
            quality: Math.round(Number(quality) || 0),
            measuredAt: new Date().toISOString()
        };
        try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (e) { }
        return data;
    }

    function toast(text) {
        var el = $("ppg-toast");
        if (!el) {
            el = document.createElement("div");
            el.id = "ppg-toast";
            el.className = "ppg-toast";
            el.setAttribute("role", "status");
            document.body.appendChild(el);
        }
        el.textContent = text;
        el.classList.add("ppg-toast-show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { el.classList.remove("ppg-toast-show"); }, 2600);
    }

    function zoneLabel(zone) {
        if (zone === "low") return "НИЗКИЙ";
        if (zone === "high") return "ВЫСОКИЙ";
        return "НОРМА";
    }

    function zoneHint(zone) {
        if (zone === "low") return "медленнее 60 уд/мин";
        if (zone === "high") return "быстрее 90 уд/мин";
        return "60–90 уд/мин";
    }

    function stressLabel(index) {
        if (index < 34) return "низкий стресс";
        if (index < 67) return "умеренный";
        return "высокий стресс";
    }

    function qualityLabel(quality) {
        if (quality >= 75) return "хорошее";
        if (quality >= 45) return "среднее";
        return "слабое";
    }

    // ------------------------------------------------------------------
    // Подключение стилей и движка (на случай, если теги не добавлены)
    // ------------------------------------------------------------------

    function ensureCss() {
        if ($("ppg-css")) return;
        var link = document.createElement("link");
        link.id = "ppg-css";
        link.rel = "stylesheet";
        link.href = "css/pulse.css";
        document.head.appendChild(link);
    }

    function ensureEngine(callback) {
        if (window.PPGHeartRate) { callback(true); return; }
        engineWaiters.push(callback);
        if (window.__ppgEngineLoading) return;
        window.__ppgEngineLoading = true;
        var flush = function (ok) {
            window.__ppgEngineLoading = false;
            var waiters = engineWaiters.slice();
            engineWaiters.length = 0;
            waiters.forEach(function (fn) {
                try { fn(ok); } catch (e) { }
            });
        };
        var script = document.createElement("script");
        script.src = "js/features/pulse/ppg.js";
        script.async = false;
        script.setAttribute("data-ppg-engine", "1");
        script.onload = function () { flush(!!window.PPGHeartRate); };
        script.onerror = function () { flush(!!window.PPGHeartRate); };
        document.head.appendChild(script);
    }

    // ------------------------------------------------------------------
    // Карточка
    // ------------------------------------------------------------------

    var CARD_HTML =
        '<div class="ppg-card-head">' +
            '<span class="ppg-title">ПУЛЬС // КАМЕРА</span>' +
            '<span class="ppg-last" id="ppg-last"></span>' +
        '</div>' +
        '<p class="ppg-desc">Пульсовая волна: камера и вспышка читают, как меняется цвет крови в пальце.</p>' +
        '<button type="button" class="ppg-btn" id="ppg-start">ИЗМЕРИТЬ ПУЛЬС КАМЕРОЙ</button>' +
        '<div class="ppg-note">камера и вспышка работают только на телефоне, в браузере может не быть</div>';

    function buildCard() {
        var card = document.createElement("div");
        card.className = "ppg-card";
        card.id = "ppg-card";
        card.innerHTML = CARD_HTML;
        var start = card.querySelector("#ppg-start");
        if (start) start.addEventListener("click", openScan);
        return card;
    }

    function refreshLastLine() {
        var line = $("ppg-last");
        if (!line) return;
        var last = loadLast();
        if (!last) {
            line.textContent = "замеров пока нет";
            line.classList.remove("ppg-last-on");
            return;
        }
        line.textContent = "последний: " + last.bpm + " уд/мин, " + fmtDate(last.measuredAt);
        line.classList.add("ppg-last-on");
    }

    function mount() {
        var slot = $("hardware-health-slot");
        if (!slot) return false;
        ensureCss();
        if (!cardNode) cardNode = buildCard();
        if (cardNode.parentNode !== slot) slot.appendChild(cardNode);
        refreshLastLine();
        return true;
    }

    // ------------------------------------------------------------------
    // Модалка
    // ------------------------------------------------------------------

    var MODAL_HTML =
        '<div class="ppg-modal" role="dialog" aria-modal="true" aria-label="Замер пульса">' +
            '<div class="ppg-modal-head">' +
                '<span class="ppg-title">ПУЛЬС // ЗАМЕР</span>' +
                '<button type="button" class="ppg-x" id="ppg-close" aria-label="Закрыть">✕</button>' +
            '</div>' +
            '<div class="ppg-ring-wrap" id="ppg-ring-wrap">' +
                '<svg class="ppg-ring" viewBox="0 0 120 120" aria-hidden="true">' +
                    '<circle class="ppg-ring-bg" cx="60" cy="60" r="54"></circle>' +
                    '<circle class="ppg-ring-fg" id="ppg-ring-fg" cx="60" cy="60" r="54"></circle>' +
                '</svg>' +
                '<div class="ppg-ring-center">' +
                    '<span class="ppg-live-bpm" id="ppg-live-bpm">—</span>' +
                    '<span class="ppg-live-unit">УД/МИН</span>' +
                '</div>' +
            '</div>' +
            '<div class="ppg-status" id="ppg-status">приложи палец к камере и вспышке</div>' +
            '<div class="ppg-graph-wrap">' +
                '<canvas class="ppg-graph" id="ppg-graph"></canvas>' +
                '<span class="ppg-graph-label">ПУЛЬСОВАЯ ВОЛНА</span>' +
            '</div>' +
            '<video class="ppg-video" id="ppg-video" playsinline muted autoplay></video>' +
            '<canvas class="ppg-canvas" id="ppg-canvas" width="80" height="80"></canvas>' +
            '<div class="ppg-actions" id="ppg-actions">' +
                '<button type="button" class="ppg-btn ppg-btn-ghost" id="ppg-cancel">ОТМЕНА</button>' +
                '<button type="button" class="ppg-btn" id="ppg-retry" hidden>ПОВТОРИТЬ</button>' +
            '</div>' +
            '<div class="ppg-result" id="ppg-result" hidden>' +
                '<div class="ppg-res-top">' +
                    '<div class="ppg-res-bpm"><span id="ppg-res-bpm">—</span><small>УД/МИН</small></div>' +
                    '<div class="ppg-zone" id="ppg-zone">—</div>' +
                '</div>' +
                '<div class="ppg-metrics">' +
                    '<div class="ppg-metric">' +
                        '<span>ИНДЕКС СТРЕССА</span>' +
                        '<b id="ppg-res-stress">—</b>' +
                        '<small id="ppg-res-stress-text"></small>' +
                    '</div>' +
                    '<div class="ppg-metric">' +
                        '<span>КАЧЕСТВО СИГНАЛА</span>' +
                        '<b id="ppg-res-quality">—</b>' +
                        '<small id="ppg-res-quality-text"></small>' +
                    '</div>' +
                '</div>' +
                '<div class="ppg-res-actions">' +
                    '<button type="button" class="ppg-btn" id="ppg-save">СОХРАНИТЬ</button>' +
                    '<button type="button" class="ppg-btn ppg-btn-ghost" id="ppg-repeat">ЕЩЁ РАЗ</button>' +
                '</div>' +
                '<div class="ppg-saved" id="ppg-saved" hidden>СОХРАНЕНО // +15 XP</div>' +
            '</div>' +
        '</div>';

    function buildModal() {
        if (els.modal) return;
        ensureCss();
        var overlay = document.createElement("div");
        overlay.className = "ppg-overlay";
        overlay.id = "ppg-modal";
        overlay.hidden = true;
        overlay.innerHTML = MODAL_HTML;
        document.body.appendChild(overlay);
        els.modal = overlay;
        els.ringFg = $("ppg-ring-fg");
        els.liveBpm = $("ppg-live-bpm");
        els.status = $("ppg-status");
        els.graph = $("ppg-graph");
        els.result = $("ppg-result");
        els.actions = $("ppg-actions");
        els.cancel = $("ppg-cancel");
        els.retry = $("ppg-retry");
        els.ringWrap = $("ppg-ring-wrap");
        els.save = $("ppg-save");
        els.saved = $("ppg-saved");

        if (els.ringFg) {
            els.ringFg.style.strokeDasharray = RING_C + " " + RING_C;
            els.ringFg.style.strokeDashoffset = RING_C + "";
        }

        var close = $("ppg-close");
        if (close) close.addEventListener("click", function () { closeModal(); });
        if (els.cancel) els.cancel.addEventListener("click", function () { closeModal(); });
        if (els.retry) els.retry.addEventListener("click", function () {
            resetModal();
            startCameraScan();
        });
        if (els.save) els.save.addEventListener("click", saveResult);
        var repeat = $("ppg-repeat");
        if (repeat) repeat.addEventListener("click", function () {
            resetModal();
            startCameraScan();
        });
        overlay.addEventListener("click", function (event) {
            if (event.target === overlay) closeModal();
        });
        document.addEventListener("keydown", function (event) {
            if (event.key === "Escape" && els.modal && !els.modal.hidden) closeModal();
        });
    }

    function setStatus(text) {
        if (els.status) els.status.textContent = text;
    }

    function setRing(fraction) {
        if (!els.ringFg) return;
        var f = clamp(fraction, 0, 1);
        els.ringFg.style.strokeDashoffset = (RING_C * (1 - f)).toFixed(2);
    }

    function setLiveBpm(value) {
        if (els.liveBpm) els.liveBpm.textContent = value ? String(value) : "—";
    }

    function beatPulse() {
        if (!els.ringWrap) return;
        els.ringWrap.classList.remove("ppg-beating");
        // принудительный reflow, иначе анимация не перезапускается
        void els.ringWrap.offsetWidth;
        els.ringWrap.classList.add("ppg-beating");
        clearTimeout(els._beatTimer);
        els._beatTimer = setTimeout(function () {
            if (els.ringWrap) els.ringWrap.classList.remove("ppg-beating");
        }, 220);
    }

    function openModal() {
        buildModal();
        if (!els.modal) return;
        els.modal.hidden = false;
        els.modal.scrollTop = 0;
        var body = els.modal.querySelector(".ppg-modal");
        if (body) body.scrollTop = 0;
        resetModal();
    }

    function resetModal() {
        clearTimeout(closeTimer);
        saving = false;
        lastResult = null;
        wave = [];
        if (els.actions) els.actions.hidden = false;
        if (els.result) els.result.hidden = true;
        if (els.saved) els.saved.hidden = true;
        if (els.retry) els.retry.hidden = true;
        if (els.cancel) {
            els.cancel.textContent = "ОТМЕНА";
            els.cancel.hidden = false;
        }
        if (els.save) {
            els.save.disabled = false;
            els.save.textContent = "СОХРАНИТЬ";
            els.save.hidden = false;
        }
        setRing(0);
        setLiveBpm(0);
        setStatus("приложи палец к камере и вспышке");
        drawGraph();
    }

    function closeModal() {
        if (demoState) stopDemo();
        if (engineRunning && window.PPGHeartRate) {
            try { window.PPGHeartRate.stop(); } catch (e) { }
        }
        engineRunning = false;
        clearTimeout(closeTimer);
        if (els.modal) els.modal.hidden = true;
        // Камера могла открываться асинхронно — повторный stop безопасен.
        if (window.PPGHeartRate) {
            try { window.PPGHeartRate.stop(); } catch (e) { }
        }
    }

    // ------------------------------------------------------------------
    // График
    // ------------------------------------------------------------------

    // Палитра графика: днём — бумага и терракота, ночью («Чёрная ночь») —
    // графит и костяные чернила. Светлая ветка оставлена без изменений.
    function graphPalette() {
        if (document.documentElement.getAttribute("data-theme") === "black") {
            return {
                bg: "#111215",
                grid: "rgba(240,235,225,0.07)",
                idle: "rgba(240,235,225,0.30)",
                line: "#acc8e4",
                glow: "rgba(158,184,204,0.40)",
                dot: "#acc8e4"
            };
        }
        return {
            bg: "#f8f4eb",
            grid: "rgba(49,82,106,0.07)",
            idle: "rgba(49,82,106,0.35)",
            line: "#66819e",
            glow: "rgba(49,82,106,0.45)",
            dot: "#66819e"
        };
    }

    function drawGraph() {
        var canvas = els.graph;
        if (!canvas) return;
        var cssW = canvas.clientWidth || 340;
        var cssH = canvas.clientHeight || 110;
        var dpr = Math.min(2, window.devicePixelRatio || 1);
        var pxW = Math.max(1, Math.round(cssW * dpr));
        var pxH = Math.max(1, Math.round(cssH * dpr));
        if (canvas.width !== pxW) canvas.width = pxW;
        if (canvas.height !== pxH) canvas.height = pxH;
        var ctx = canvas.getContext("2d");
        if (!ctx) return;

        var pal = graphPalette();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);
        ctx.fillStyle = pal.bg;
        ctx.fillRect(0, 0, cssW, cssH);

        // Сетка еле видна: она нужна только чтобы глаз читал масштаб.
        ctx.strokeStyle = pal.grid;
        ctx.lineWidth = 1;
        for (var gx = 1; gx < 8; gx++) {
            var x = (cssW / 8) * gx;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, cssH);
            ctx.stroke();
        }
        for (var gy = 1; gy < 4; gy++) {
            var y = (cssH / 4) * gy;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(cssW, y);
            ctx.stroke();
        }

        var tNow = wave.length ? wave[wave.length - 1].t : 0;
        var pts = [];
        for (var i = 0; i < wave.length; i++) {
            if (tNow - wave[i].t <= WAVE_WINDOW) pts.push(wave[i]);
        }
        if (pts.length < 2) {
            ctx.strokeStyle = pal.idle;
            ctx.beginPath();
            ctx.moveTo(0, cssH / 2);
            ctx.lineTo(cssW, cssH / 2);
            ctx.stroke();
            return;
        }
        var maxAbs = 0;
        for (var j = 0; j < pts.length; j++) {
            var abs = Math.abs(pts[j].v);
            if (abs > maxAbs) maxAbs = abs;
        }
        if (!maxAbs) maxAbs = 1;
        var t0 = pts[0].t;
        var span = Math.max(0.4, tNow - t0);
        ctx.strokeStyle = pal.line;
        ctx.lineWidth = 1.8;
        ctx.lineJoin = "round";
        ctx.shadowColor = pal.glow;
        ctx.shadowBlur = 4;
        ctx.beginPath();
        for (var k = 0; k < pts.length; k++) {
            var px = ((pts[k].t - t0) / span) * cssW;
            var py = cssH / 2 - (pts[k].v / maxAbs) * (cssH * 0.38);
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Бегущая точка на конце линии: видно, что сигнал живой.
        var last = pts[pts.length - 1];
        var lx = cssW - 1;
        var ly = cssH / 2 - (last.v / maxAbs) * (cssH * 0.38);
        ctx.fillStyle = pal.dot;
        ctx.beginPath();
        ctx.arc(clamp(lx, 2, cssW - 2), clamp(ly, 2, cssH - 2), 2, 0, Math.PI * 2);
        ctx.fill();
    }

    function pushWave(t, v) {
        wave.push({ t: t, v: v });
        while (wave.length > 600) wave.shift();
    }

    // ------------------------------------------------------------------
    // Реальный замер
    // ------------------------------------------------------------------

    function openScan() {
        openModal();
        if (!window.PPGHeartRate) setStatus("загружаю движок пульса…");
        ensureEngine(function (ok) {
            // Модалку могли закрыть, пока грузился движок.
            if (!els.modal || els.modal.hidden) return;
            if (!ok) {
                setStatus("ДВИЖОК ПУЛЬСА НЕ ЗАГРУЗИЛСЯ");
                haptic([20, 40, 20]);
                return;
            }
            startCameraScan();
        });
    }

    function startCameraScan() {
        if (!window.PPGHeartRate) return;
        // Повторный клик по «СТАРТ» не должен запускать второй замер:
        // движок вытеснил бы первый, а его отмена закрыла бы модалку
        // вместе с только что открытой камерой.
        if (engineRunning) return;
        wave = [];
        lastResult = null;
        saving = false;
        if (els.result) els.result.hidden = true;
        if (els.actions) els.actions.hidden = false;
        if (els.retry) els.retry.hidden = true;
        if (els.cancel) {
            els.cancel.hidden = false;
            els.cancel.textContent = "ОТМЕНА";
        }
        setLiveBpm(0);
        setRing(0);
        setStatus("приложи палец к камере и вспышке");
        drawGraph();
        engineRunning = true;

        var promise;
        try {
            promise = window.PPGHeartRate.start({
                videoEl: $("ppg-video"),
                canvasEl: $("ppg-canvas"),
                durationSec: DURATION,
                onSample: function (sample) {
                    pushWave(sample.t, sample.v);
                    var now = performance.now();
                    if (now - lastDrawAt > 50) {
                        lastDrawAt = now;
                        drawGraph();
                    }
                },
                onBeat: function (beat) {
                    haptic(6);
                    beatPulse();
                    if (beat && beat.bpm) setLiveBpm(beat.bpm);
                },
                onProgress: function (fraction) {
                    setRing(fraction);
                },
                onStatus: function (text) {
                    setStatus(text);
                }
            });
        } catch (e) {
            handleFailure({ ok: false, reason: "camera", message: "камера недоступна" });
            return;
        }
        Promise.resolve(promise).then(handleResult).catch(function (err) {
            handleFailure({ ok: false, reason: "camera", message: (err && err.message) || "камера недоступна" });
        });
    }

    function handleResult(result) {
        engineRunning = false;
        drawGraph();
        if (!result) {
            handleFailure({ ok: false, reason: "camera", message: "нет ответа от камеры" });
            return;
        }
        if (result.reason === "cancelled") {
            // Отмена — просто закрываем; модалку мог уже закрыть пользователь.
            if (els.modal && !els.modal.hidden) closeModal();
            return;
        }
        if (result.reason === "interrupted") {
            // Камеру/вспышку уже погасил движок; показываем причину и даём
            // повторить замер, не оставляя модалку в состоянии «идёт».
            handleFailure(result);
            return;
        }
        if (!result.ok) {
            handleFailure(result);
            return;
        }
        showResult(result);
    }

    function handleFailure(result) {
        haptic([20, 40, 20]);
        var text = "НЕ ПОЛУЧИЛОСЬ";
        if (result.reason === "no-signal") {
            text = "СИГНАЛ СЛАБЫЙ // " + (result.message || "приложи палец плотнее и не двигайся");
        } else if (result.reason === "unsupported") {
            text = "КАМЕРА НЕДОСТУПНА В ЭТОМ БРАУЗЕРЕ";
        } else if (result.reason === "camera") {
            text = "КАМЕРА НЕ ОТКРЫЛАСЬ // " + (result.message || "разреши доступ и попробуй ещё");
        } else {
            text = (result.message || "ЗАМЕР НЕ УДАЛСЯ").toUpperCase();
        }
        setStatus(text);
        setRing(0);
        if (els.actions) els.actions.hidden = false;
        if (els.retry) els.retry.hidden = false;
        if (els.cancel) els.cancel.textContent = "ЗАКРЫТЬ";
    }

    function showResult(result) {
        lastResult = result;
        var zone = (window.PPGHeartRate && window.PPGHeartRate.classifyPulse)
            ? window.PPGHeartRate.classifyPulse(result.bpm)
            : (result.bpm < 60 ? "low" : (result.bpm > 90 ? "high" : "normal"));
        if (els.result) els.result.hidden = false;
        if (els.actions) els.actions.hidden = true;
        if (els.saved) els.saved.hidden = true;
        var bpmEl = $("ppg-res-bpm");
        if (bpmEl) bpmEl.textContent = String(result.bpm);
        var zoneEl = $("ppg-zone");
        if (zoneEl) {
            zoneEl.textContent = zoneLabel(zone) + " · " + zoneHint(zone);
            zoneEl.className = "ppg-zone ppg-zone-" + zone;
        }
        var stressEl = $("ppg-res-stress");
        if (stressEl) stressEl.textContent = String(result.stressIndex);
        var stressText = $("ppg-res-stress-text");
        if (stressText) stressText.textContent = stressLabel(result.stressIndex);
        var qualityEl = $("ppg-res-quality");
        if (qualityEl) qualityEl.textContent = result.quality + "%";
        var qualityText = $("ppg-res-quality-text");
        if (qualityText) qualityText.textContent = qualityLabel(result.quality);
        setLiveBpm(result.bpm);
        setRing(1);
        setStatus("ГОТОВО // " + result.beats + " УДАРОВ ЗА " + Math.round(result.durationSec || DURATION) + " С");
        if (result.source !== "demo") haptic(20);
        drawGraph();
    }

    // ------------------------------------------------------------------
    // Сохранение
    // ------------------------------------------------------------------

    function saveResult() {
        var result = lastResult;
        if (!result || !result.ok || saving) return;
        if (typeof window.apiFetch !== "function") {
            toast("СОХРАНЕНИЕ НЕДОСТУПНО // НЕТ API");
            haptic([20, 40, 20]);
            return;
        }
        saving = true;
        if (els.save) {
            els.save.disabled = true;
            els.save.textContent = "СОХРАНЯЮ…";
        }
        var body = {
            bpm: Math.round(result.bpm),
            rmssd: Math.round((Number(result.rmssd) || 0) * 10) / 10,
            stress_index: Math.round(result.stressIndex),
            quality: Math.round(result.quality),
            measured_at: new Date().toISOString()
        };
        var request;
        try {
            request = window.apiFetch("/api/health/pulse", { method: "POST", body: body });
        } catch (e) {
            request = null;
        }
        Promise.resolve(request).then(function (res) {
            if (!res || !res.ok || !res.data || res.data.ok !== true) throw new Error("save failed");
            haptic(20);
            saveLast(result.bpm, result.stressIndex, result.quality);
            refreshLastLine();
            try {
                window.dispatchEvent(new CustomEvent("synapse:xp", {
                    detail: { pillar: "body", amount: 15, label: "ПУЛЬС" }
                }));
            } catch (e) { }
            toast("ЗАМЕР СОХРАНЁН // +15 XP");
            saving = false;
            if (els.save) {
                els.save.disabled = true;
                els.save.textContent = "СОХРАНЕНО";
            }
            if (els.saved) els.saved.hidden = false;
            clearTimeout(closeTimer);
            closeTimer = setTimeout(function () { closeModal(); }, 1200);
        }).catch(function () {
            saving = false;
            haptic([20, 40, 20]);
            toast("НЕ СОХРАНИЛОСЬ // ПРОВЕРЬ СВЯЗЬ");
            if (els.save) {
                els.save.disabled = false;
                els.save.textContent = "СОХРАНИТЬ";
            }
        });
    }

    // ------------------------------------------------------------------
    // Демо без камеры (скриншоты и проверка вёрстки)
    // ------------------------------------------------------------------

    function synthSample(t, hz) {
        var phase = 2 * Math.PI * hz * t;
        return Math.sin(phase) +
            0.45 * Math.sin(2 * phase + 0.9) +
            0.18 * Math.sin(3 * phase + 1.7) +
            (Math.random() - 0.5) * 0.05;
    }

    function demoStart(options) {
        var opts = options || {};
        openModal();
        var duration = Number(opts.durationSec) > 0 ? Number(opts.durationSec) : DURATION;
        ensureEngine(function (ok) {
            if (!els.modal || els.modal.hidden) return;
            if (!ok) {
                setStatus("ДЕМО // ДВИЖОК ПУЛЬСА НЕ ЗАГРУЖЕН");
                return;
            }
            runDemo(duration);
        });
    }

    function runDemo(duration) {
        stopDemo();
        wave = [];
        lastResult = null;
        engineRunning = false;
        var t0 = performance.now();
        var hz = 68 / 60;
        var nextSample = 0;
        var lastBeatIndex = -1;
        var state = { raf: 0, cancelled: false };
        demoState = state;
        setStatus("ДЕМО // КАМЕРА НЕ НУЖНА");
        if (els.actions) els.actions.hidden = false;
        if (els.result) els.result.hidden = true;

        var frame = function (now) {
            if (!state || state.cancelled) return;
            var elapsed = (now - t0) / 1000;
            while (nextSample <= elapsed) {
                pushWave(nextSample, synthSample(nextSample, hz) * 40);
                nextSample += WAVE_STEP;
            }
            drawGraph();
            setRing(Math.min(1, elapsed / duration));
            var beatIndex = Math.floor(elapsed * hz);
            if (beatIndex !== lastBeatIndex) {
                lastBeatIndex = beatIndex;
                if (elapsed > 0.4) {
                    beatPulse();
                    setLiveBpm(68);
                }
            }
            if (elapsed >= duration) {
                finishDemo(duration);
                return;
            }
            state.raf = requestAnimationFrame(frame);
        };
        state.raf = requestAnimationFrame(frame);
    }

    function finishDemo(duration) {
        demoState = null;
        // Ровный ритм 68 уд/мин с лёгкой дыхательной вариабельностью:
        // получается правдоподобный RMSSD, а не «идеальные» нули.
        var rr = [];
        for (var i = 0; i < 17; i++) {
            rr.push(0.88 + 0.022 * Math.sin(i * 1.7) + 0.008 * Math.cos(i * 0.9));
        }
        var result;
        if (window.PPGHeartRate && typeof window.PPGHeartRate.analyze === "function") {
            result = window.PPGHeartRate.analyze(rr, 91, { durationSec: duration });
        }
        if (!result || !result.ok) {
            result = {
                ok: true, bpm: 68, rmssd: 24.5, stressIndex: 69, quality: 91,
                rr: rr.map(function (v) { return Math.round(v * 1000); }),
                beats: rr.length, durationSec: duration, source: "demo"
            };
        }
        result.source = "demo";
        showResult(result);
    }

    function stopDemo() {
        if (!demoState) return;
        demoState.cancelled = true;
        if (demoState.raf) {
            try { cancelAnimationFrame(demoState.raf); } catch (e) { }
        }
        demoState = null;
    }

    // ------------------------------------------------------------------
    // Старт
    // ------------------------------------------------------------------

    function boot() {
        ensureCss();
        mount();
        // Слот добавляет лид; health2 перерисовывает панели — поэтому
        // проверяем регулярно и вставляем карточку только если её нет.
        setInterval(mount, 1500);
        window.addEventListener("resize", function () {
            if (els.modal && !els.modal.hidden) drawGraph();
        });
        // Переключение темы на лету: канвас хранит пиксели, поэтому его нужно
        // перерисовать вручную (CSS-переменные на него не действуют).
        window.addEventListener("synapse-theme-change", function () {
            if (els.modal && !els.modal.hidden) drawGraph();
        });
        window.addEventListener("pagehide", function () {
            stopDemo();
        });
        try {
            var q = new URLSearchParams(location.search);
            if (q.get("demo") === "pulse") {
                setTimeout(function () {
                    if (!autoDemoDone) {
                        autoDemoDone = true;
                        demoStart({});
                    }
                }, 700);
            }
        } catch (e) { }
        window.__MODULES = window.__MODULES || {};
        window.__MODULES["pulse"] = true;
    }

    window.PulseScannerUI = {
        mount: mount,
        close: closeModal,
        __demo: demoStart,
        STORE_KEY: STORE_KEY
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }
})();
