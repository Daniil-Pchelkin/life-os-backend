/* SYNAPSE · РЕЧЬ: UI тренажёра «Голос власти».
   Монтируется в #hardware-speech-slot (раздел «Речь»). Аудио не покидает
   устройство: на сервер уходят только четыре оценки и числовые метрики.

   Публичный API: window.VoicePowerTrainer.mount(), open(), __demo(). */
(function () {
    "use strict";

    var DURATION = 30;
    var CARD_ID = "vpx-card";
    var ANALYZER = null;

    var EXERCISES = [
        {
            id: "hard-refusal",
            chip: "Жёсткий отказ без оправданий",
            short: "ЖЁСТКИЙ ОТКАЗ",
            task: "Скажи «нет» одним предложением. Без «просто», «немного» и «я подумаю». Пауза после отказа — 0.7 секунды. Объяснений не добавляй: решение принято."
        },
        {
            id: "team-task",
            chip: "Постановка задачи команде",
            short: "ПОСТАНОВКА ЗАДАЧИ",
            task: "Один результат, один срок, один ответственный. Скажи, что должно быть готово к конкретному часу. Кто не понял — переспросит; повторять дважды — терять время."
        },
        {
            id: "convincing-thesis",
            chip: "Убедительный тезис за 30 секунд",
            short: "ТЕЗИС ЗА 30 СЕКУНД",
            task: "Тезис — в первые пять секунд. Дальше два аргумента и цифра. Закончи требованием, а не вопросом. Не укладываешься в 30 секунд — тезиса нет."
        }
    ];

    var state = {
        ex: 0,
        recording: false,
        last: null,
        saved: false,
        session: 0,
        peakHapticAt: 0
    };

    /* ------------------------------------------------------------------
       Утилиты
       ------------------------------------------------------------------ */

    function clamp(v, lo, hi) {
        v = Number(v);
        if (!isFinite(v)) return lo;
        return v < lo ? lo : (v > hi ? hi : v);
    }

    function byId(id) {
        try { return document.getElementById(id); } catch (e) { return null; }
    }

    function esc(text) {
        return String(text == null ? "" : text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function fmt1(v) {
        v = Number(v);
        if (!isFinite(v)) return "0";
        return (Math.round(v * 10) / 10).toFixed(1);
    }

    function pct(v) {
        v = Number(v) || 0;
        return Math.round(clamp(v, 0, 1) * 100);
    }

    function haptic(ms) {
        try {
            if (navigator.vibrate) navigator.vibrate(ms || 12);
        } catch (e) { /* ignore */ }
    }

    function toast(msg) {
        try {
            if (typeof window.showToast === "function") {
                window.showToast(msg);
                return;
            }
        } catch (e) { /* ignore */ }
        try { console.log("[голос] " + msg); } catch (e2) { /* ignore */ }
    }

    function analyzer() {
        if (!ANALYZER) ANALYZER = window.VoicePowerAnalyzer || null;
        return ANALYZER;
    }

    /* ------------------------------------------------------------------
       Оценки 0..100 и жёсткие советы
       ------------------------------------------------------------------ */

    function calcScores(m) {
        m = m || {};
        var f0 = Number(m.f0) || 0;
        var stability = clamp(Number(m.stability) || 0, 0, 1);
        var jitter = clamp(Number(m.jitter) || 0, 0, 1);

        var f0Score;
        if (f0 <= 0) f0Score = 0;
        else if (f0 < 85) f0Score = clamp(55 + (f0 - 60) * 0.9, 20, 78);
        else if (f0 <= 155) f0Score = clamp(100 - Math.abs(f0 - 120) * 0.6, 60, 100);
        else f0Score = clamp(78 - (f0 - 155) * 0.55, 8, 78);
        var timbre = Math.round(clamp(f0Score * 0.55 + stability * 100 * 0.45 - jitter * 40, 0, 100));

        var pausesN = Math.max(0, Math.round(Number(m.pauses) || 0));
        var dist = pausesN < 4 ? 4 - pausesN : (pausesN > 8 ? pausesN - 8 : 0);
        var pausesScore = 100 - dist * 16;
        var avgPause = Number(m.avgPause) || 0;
        if (avgPause > 0) {
            if (avgPause < 0.55) pausesScore -= (0.55 - avgPause) * 40;
            else if (avgPause > 1.15) pausesScore -= (avgPause - 1.15) * 30;
        }
        var pauses = Math.round(clamp(pausesScore, 10, 100));

        var pace = Number(m.pace) || 0;
        var paceDist = pace < 4.2 ? 4.2 - pace : (pace > 5.6 ? pace - 5.6 : 0);
        var paceScore = pace <= 0 ? 20 : 100 - paceDist * 30;
        var paceOut = Math.round(clamp(paceScore, 5, 100));

        var speech = clamp(Number(m.speechRatio) || 0, 0, 1);
        var endings = clamp(Number(m.endingsSwallowed) || 0, 0, 1);
        var dynamics = Number(m.dynamicsDb) || 0;
        if (speech <= 0) return { timbre: timbre, pauses: pauses, pace: paceOut, confidence: 0 };
        var speechFit = speech < 0.55 ? speech / 0.55 : 1;
        var dynFit = clamp(dynamics / 12, 0, 1);
        if (dynamics > 30) dynFit = Math.max(0.7, dynFit - (dynamics - 30) / 60);
        var confidence = Math.round(clamp(100 * (
            0.32 * speechFit +
            0.28 * (1 - endings) +
            0.20 * dynFit +
            0.20 * stability
        ) - (jitter > 0.08 ? 8 : 0), 0, 100));

        return { timbre: timbre, pauses: pauses, pace: paceOut, confidence: confidence };
    }

    function buildTips(m, scores) {
        m = m || {};
        scores = scores || {};
        var tips = [];
        var n = Math.max(0, Math.round(Number(m.pauses) || 0));
        var jitterPct = pct(m.jitter);
        var pace = Number(m.pace) || 0;
        var f0 = Number(m.f0) || 0;

        if ((Number(m.endingsSwallowed) || 0) >= 0.3) {
            tips.push("Концовки проглатываются в " + pct(m.endingsSwallowed) +
                "% фраз. Держи громкость до последнего слова: последний слог — не тише первого.");
        }
        if (n < 3) {
            tips.push("Пауз " + n + " — говоришь сплошным потоком. Добавь 4–6 пауз по 0.7 с: после тезиса, перед цифрой, перед требованием.");
        } else if (n > 9) {
            tips.push("Пауз " + n + " — речь рвётся. Держи паузу 0.6–0.8 с: пауза — ударение, а не остановка.");
        }
        if ((Number(m.jitter) || 0) > 0.06) {
            tips.push("F0 нестабилен (jitter " + jitterPct +
                "%). Включи опору на грудной резонатор: говори на выдохе, не сжимай горло.");
        }
        if (pace > 5.8) {
            tips.push("Темп " + fmt1(pace) + " слога/с — тараторишь. Сбрось до 5: одна мысль — одна фраза.");
        } else if (pace > 0 && pace < 3.8) {
            tips.push("Темп " + fmt1(pace) + " слога/с — вязнешь. Держи 4.5–5.5 и не тяни гласные.");
        }
        if ((Number(m.dynamicsDb) || 0) < 10) {
            tips.push("Динамика " + fmt1(m.dynamicsDb) + " дБ — монотонно. Поднимай громкость на главном слове и опускай на связках.");
        }
        if ((Number(m.speechRatio) || 0) < 0.45) {
            tips.push("Говорил " + pct(m.speechRatio) + "% времени — половину эфира молчал. Заполняй 30 секунд смыслом, а не добором воздуха.");
        }
        if (f0 > 0 && f0 < 85) {
            tips.push("Тембр " + Math.round(f0) + " Гц — слишком низко, звучит как рык. Держи 100–140 Гц и не дави горлом.");
        } else if (f0 > 155) {
            tips.push("Тембр " + Math.round(f0) + " Гц — высоко для власти. Опустись в 100–140 Гц: говори грудью, а не носом.");
        }

        if (tips.length < 2) {
            tips.push("Держи уровень: " + n + " пауз, jitter " + jitterPct +
                "%. Добавь цифру и срок — тезис станет жёстче.");
        }
        if (tips.length < 2) {
            tips.push("Паузы держишь. Переноси ударение на глаголы действия: «сделай», «отдай», «закрой».");
        }
        return tips.slice(0, 3);
    }

    /* ------------------------------------------------------------------
       Разметка
       ------------------------------------------------------------------ */

    function ensureCss() {
        try {
            if (document.querySelector('link[href*="voice_power.css"]')) return;
            var link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = "css/voice_power.css";
            link.setAttribute("data-vpx-css", "1");
            document.head.appendChild(link);
        } catch (e) { /* ignore */ }
    }

    function chipsHtml() {
        var out = [];
        for (var i = 0; i < EXERCISES.length; i++) {
            out.push('<button type="button" class="vpx-chip' + (i === state.ex ? " on" : "") +
                '" data-vpx-act="ex" data-vpx-ex="' + i + '">' + esc(EXERCISES[i].chip) + '</button>');
        }
        return out.join("");
    }

    function eqHtml() {
        var out = [];
        for (var i = 0; i < 32; i++) out.push("<i></i>");
        return out.join("");
    }

    function cardHtml() {
        return '' +
            '<div class="vpx-head">' +
                '<div class="vpx-head-main">' +
                    '<div class="vpx-kicker">ЛОКАЛЬНЫЙ АНАЛИЗ // МИКРОФОН НЕ УХОДИТ НА СЕРВЕР</div>' +
                    '<div class="vpx-title">ГОЛОС ВЛАСТИ <span>//</span> ТРЕНАЖЁР</div>' +
                '</div>' +
                '<div class="vpx-badge">30 С</div>' +
            '</div>' +
            '<div class="vpx-chips" id="vpx-chips">' + chipsHtml() + '</div>' +
            '<div class="vpx-task">' +
                '<div class="vpx-task-k">ЗАДАНИЕ // 30 СЕКУНД</div>' +
                '<p class="vpx-task-t" id="vpx-task"></p>' +
            '</div>' +
            '<div class="vpx-idle" id="vpx-idle">' +
                '<button type="button" class="vpx-btn vpx-btn-main" data-vpx-act="start" id="vpx-start">НАЧАТЬ 30 СЕКУНД</button>' +
                '<div class="vpx-hint">Говори в микрофон. Звук обрабатывается на устройстве, на сервер уходят только цифры.</div>' +
            '</div>' +
            '<div class="vpx-live" id="vpx-live" hidden>' +
                '<div class="vpx-live-top">' +
                    '<span class="vpx-rec"><i></i> ЗАПИСЬ</span>' +
                    '<span class="vpx-timer" id="vpx-timer">00:30</span>' +
                '</div>' +
                '<div class="vpx-eq" id="vpx-eq">' + eqHtml() + '</div>' +
                '<div class="vpx-meters">' +
                    '<div class="vpx-meter">' +
                        '<div class="vpx-meter-k">ГЛУБИНА ТЕМБРА <b id="vpx-depth-v">—</b></div>' +
                        '<div class="vpx-depth"><i id="vpx-depth-i"></i></div>' +
                        '<div class="vpx-meter-s" id="vpx-depth-s">жду голос</div>' +
                    '</div>' +
                    '<div class="vpx-meter">' +
                        '<div class="vpx-meter-k">УВЕРЕННЫХ ПАУЗ</div>' +
                        '<div class="vpx-pause-n" id="vpx-pauses">0</div>' +
                        '<div class="vpx-meter-s">0.4–1.6 с</div>' +
                    '</div>' +
                '</div>' +
                '<button type="button" class="vpx-btn vpx-btn-stop" data-vpx-act="stop" id="vpx-stop">СТОП</button>' +
            '</div>' +
            '<div class="vpx-result" id="vpx-result" hidden></div>' +
            '<div class="vpx-err" id="vpx-err" hidden></div>' +
            '<div class="vpx-foot">Web Audio API · без отправки аудио · оценка по 30 секундам</div>';
    }

    function updateTask() {
        var el = byId("vpx-task");
        if (el) el.textContent = EXERCISES[state.ex].task;
    }

    function updateChips() {
        var box = byId("vpx-chips");
        if (!box) return;
        var buttons = box.querySelectorAll("[data-vpx-ex]");
        for (var i = 0; i < buttons.length; i++) {
            var on = String(i) === String(state.ex);
            if (on) buttons[i].classList.add("on");
            else buttons[i].classList.remove("on");
        }
    }

    function showIdle() {
        var idle = byId("vpx-idle");
        var live = byId("vpx-live");
        var result = byId("vpx-result");
        var err = byId("vpx-err");
        var card = byId(CARD_ID);
        if (card) card.classList.remove("vpx-result-mode");
        if (idle) idle.hidden = false;
        if (live) live.hidden = true;
        if (result) result.hidden = true;
        if (err) err.hidden = true;
    }

    function showError(message) {
        var err = byId("vpx-err");
        var idle = byId("vpx-idle");
        var live = byId("vpx-live");
        if (idle) idle.hidden = false;
        if (live) live.hidden = true;
        if (err) {
            err.textContent = message || "Не удалось записать. Попробуй ещё раз.";
            err.hidden = false;
        }
        state.recording = false;
    }

    /* ------------------------------------------------------------------
       Результат
       ------------------------------------------------------------------ */

    function scaleRow(label, value) {
        value = Math.round(clamp(value, 0, 100));
        return '<div class="vpx-scale">' +
            '<div class="vpx-scale-k">' + esc(label) + '</div>' +
            '<div class="vpx-scale-bar"><i style="width:' + value + '%"></i></div>' +
            '<div class="vpx-scale-v">' + value + '</div>' +
            '</div>';
    }

    function metricsChips(m) {
        var chips = [];
        var f0 = Number(m.f0) || 0;
        if (f0 > 0) chips.push("F0 " + Math.round(f0) + " Гц");
        chips.push("Паузы " + (Math.round(Number(m.pauses) || 0)) +
            (Number(m.avgPause) > 0 ? " × " + fmt1(m.avgPause) + " с" : ""));
        chips.push("Темп " + fmt1(m.pace) + " сл/с");
        chips.push("Речь " + pct(m.speechRatio) + "%");
        chips.push("Динамика " + Math.round(Number(m.dynamicsDb) || 0) + " дБ");
        chips.push("Jitter " + fmt1((Number(m.jitter) || 0) * 100) + "%");
        var out = [];
        for (var i = 0; i < chips.length; i++) {
            out.push('<span class="vpx-mchip">' + esc(chips[i]) + '</span>');
        }
        return out.join("");
    }

    function showResult(metrics, scoresOverride) {
        var scores = scoresOverride || calcScores(metrics);
        var tips = buildTips(metrics, scores);
        var ex = EXERCISES[state.ex];
        state.last = { metrics: metrics, scores: scores, exercise: ex };

        var result = byId("vpx-result");
        if (!result) return;
        var tipsHtml = [];
        for (var i = 0; i < tips.length; i++) tipsHtml.push("<li>" + esc(tips[i]) + "</li>");

        result.innerHTML = '' +
            '<div class="vpx-res-head">' +
                '<div>' +
                    '<div class="vpx-task-k">РАЗБОР // 30 СЕКУНД</div>' +
                    '<div class="vpx-res-title">' + esc(ex.short) + '</div>' +
                '</div>' +
                '<div class="vpx-res-dur">' + fmt1(metrics.durationSec) + ' С</div>' +
            '</div>' +
            '<div class="vpx-scales">' +
                scaleRow("ТЕМБР", scores.timbre) +
                scaleRow("ПАУЗЫ", scores.pauses) +
                scaleRow("ТЕМП", scores.pace) +
                scaleRow("УВЕРЕННОСТЬ", scores.confidence) +
            '</div>' +
            '<div class="vpx-mchips">' + metricsChips(metrics) + '</div>' +
            '<div class="vpx-tips">' +
                '<div class="vpx-task-k">ЧТО ИСПРАВИТЬ</div>' +
                '<ul>' + tipsHtml.join("") + '</ul>' +
            '</div>' +
            '<div class="vpx-actions">' +
                '<button type="button" class="vpx-btn vpx-btn-main" data-vpx-act="save" id="vpx-save">СОХРАНИТЬ РАЗБОР</button>' +
                '<button type="button" class="vpx-btn" data-vpx-act="again" id="vpx-again">ЗАПИСАТЬ ЗАНОВО</button>' +
            '</div>';

        result.hidden = false;
        var card = byId(CARD_ID);
        if (card) card.classList.add("vpx-result-mode");
        var idle = byId("vpx-idle");
        if (idle) idle.hidden = true;
        var live = byId("vpx-live");
        if (live) live.hidden = true;
        var err = byId("vpx-err");
        if (err) err.hidden = true;
        state.recording = false;
        state.saved = false;
    }

    /* ------------------------------------------------------------------
       Запись
       ------------------------------------------------------------------ */

    function resetLive() {
        var bars = document.querySelectorAll("#vpx-eq i");
        for (var i = 0; i < bars.length; i++) bars[i].style.transform = "scaleY(0.06)";
        var timer = byId("vpx-timer");
        if (timer) timer.textContent = "00:30";
        var depthV = byId("vpx-depth-v");
        if (depthV) depthV.textContent = "—";
        var depthI = byId("vpx-depth-i");
        if (depthI) depthI.style.width = "0%";
        var depthS = byId("vpx-depth-s");
        if (depthS) depthS.textContent = "жду голос";
        var pauses = byId("vpx-pauses");
        if (pauses) pauses.textContent = "0";
    }

    function onFrame(frame) {
        if (!state.recording || !frame) return;

        var bars = document.querySelectorAll("#vpx-eq i");
        var levels = frame.levels || [];
        for (var i = 0; i < bars.length; i++) {
            var value = Math.max(0.06, Math.min(1, levels[i] || 0));
            bars[i].style.transform = "scaleY(" + value.toFixed(3) + ")";
        }

        var remaining = Math.max(0, DURATION - (Number(frame.t) || 0));
        var timer = byId("vpx-timer");
        if (timer) {
            var sec = Math.ceil(remaining);
            timer.textContent = "00:" + (sec < 10 ? "0" : "") + sec;
        }

        var f0 = Number(frame.f0) || 0;
        var depth = Number(frame.depth) || 0;
        var depthV = byId("vpx-depth-v");
        if (depthV) depthV.textContent = f0 > 0 ? Math.round(f0) + " Гц" : "—";
        var depthI = byId("vpx-depth-i");
        if (depthI) depthI.style.width = (f0 > 0 ? depth : 0) + "%";
        var depthS = byId("vpx-depth-s");
        if (depthS) {
            if (f0 <= 0) depthS.textContent = "жду голос";
            else if (f0 < 85) depthS.textContent = "ниже рабочего диапазона";
            else if (f0 > 155) depthS.textContent = "выше рабочего диапазона";
            else depthS.textContent = "в рабочем диапазоне";
        }

        var pauses = byId("vpx-pauses");
        if (pauses) pauses.textContent = String(frame.pauses || 0);

        var now = Date.now();
        if ((Number(frame.rms) || 0) > 0.09 && now - state.peakHapticAt > 400) {
            state.peakHapticAt = now;
            haptic(4);
        }
    }

    function startSession() {
        if (state.recording) return;
        var engine = analyzer();
        if (!engine) {
            showError("Движок анализа не загрузился. Обнови страницу.");
            return;
        }
        if (!engine.isSupported()) {
            showError("Этот браузер не умеет слушать микрофон. Открой приложение в Chrome или Telegram на Android.");
            return;
        }
        state.recording = true;
        state.saved = false;
        state.session++;

        var idle = byId("vpx-idle");
        var result = byId("vpx-result");
        var err = byId("vpx-err");
        var live = byId("vpx-live");
        var card = byId(CARD_ID);
        if (card) card.classList.remove("vpx-result-mode");
        if (idle) idle.hidden = true;
        if (result) result.hidden = true;
        if (err) { err.hidden = true; err.textContent = ""; }
        if (live) live.hidden = false;
        resetLive();
        haptic(14);

        var mySession = state.session;
        var ok = engine.start({
            durationSec: DURATION,
            onFrame: onFrame,
            onEnd: function (summary) {
                if (mySession !== state.session) return;
                state.recording = false;
                var liveEl = byId("vpx-live");
                if (liveEl) liveEl.hidden = true;
                if (!summary || !summary.ok) {
                    showError(summary && summary.message ? summary.message : "Не удалось разобрать запись.");
                    return;
                }
                showResult(summary);
                haptic(20);
            },
            onError: function (info) {
                if (mySession !== state.session) return;
                state.recording = false;
                showError(info && info.message ? info.message : "Не удалось записать. Попробуй ещё раз.");
            }
        });
        if (!ok && !state.recording) {
            showError("Не удалось запустить запись. Попробуй ещё раз.");
        }
    }

    function stopSession() {
        var engine = analyzer();
        if (engine) engine.stop();
    }

    /* ------------------------------------------------------------------
       Сохранение
       ------------------------------------------------------------------ */

    function saveSession() {
        var last = state.last;
        if (!last || state.saved) return;
        var duration = Math.round(Number(last.metrics.durationSec) || 0);
        if (duration < 10) {
            toast("СЛИШКОМ КОРОТКО // МИНИМУМ 10 СЕК");
            return;
        }
        if (duration > 120) duration = 120;

        var metrics = last.metrics || {};
        var body = {
            exercise_id: last.exercise.id,
            scores: last.scores,
            metrics: {
                f0: Number(metrics.f0) || 0,
                stability: Number(metrics.stability) || 0,
                jitter: Number(metrics.jitter) || 0,
                pauses: Number(metrics.pauses) || 0,
                avg_pause: Number(metrics.avgPause) || 0,
                long_pauses: Number(metrics.longPauses) || 0,
                speech_ratio: Number(metrics.speechRatio) || 0,
                pace: Number(metrics.pace) || 0,
                dynamics_db: Number(metrics.dynamicsDb) || 0,
                endings_swallowed: Number(metrics.endingsSwallowed) || 0,
                phrase_count: Number(metrics.phraseCount) || 0,
                duration_sec: duration
            },
            duration_sec: duration
        };

        var button = byId("vpx-save");
        if (button) {
            button.disabled = true;
            button.textContent = "СОХРАНЯЮ…";
        }

        function restore(label) {
            if (button) {
                button.disabled = false;
                button.textContent = label || "СОХРАНИТЬ РАЗБОР";
            }
        }

        var call;
        try {
            if (typeof window.apiFetch !== "function") throw new Error("no apiFetch");
            call = window.apiFetch("/api/speech/voice-sessions", { method: "POST", body: body });
        } catch (e) {
            restore();
            toast("СЕРВЕР НЕДОСТУПЕН // РАЗБОР НЕ СОХРАНЁН");
            return;
        }

        Promise.resolve(call).then(function (res) {
            if (res && res.ok) {
                state.saved = true;
                if (button) {
                    button.disabled = true;
                    button.textContent = "СОХРАНЕНО";
                }
                haptic(20);
                try {
                    window.dispatchEvent(new CustomEvent("synapse:xp", {
                        detail: { pillar: "mind", amount: 25, label: "ГОЛОС" }
                    }));
                } catch (e) { /* ignore */ }
                toast("РАЗБОР СОХРАНЁН // +25 XP");
            } else {
                restore();
                toast("СЕРВЕР НЕ ОТВЕТИЛ // РАЗБОР НЕ СОХРАНЁН");
            }
        }).catch(function () {
            restore();
            toast("СЕРВЕР НЕ ОТВЕТИЛ // РАЗБОР НЕ СОХРАНЁН");
        });
    }

    /* ------------------------------------------------------------------
       События и монтирование
       ------------------------------------------------------------------ */

    function onCardClick(event) {
        var target = event.target;
        var actEl = null;
        while (target && target !== event.currentTarget) {
            if (target.getAttribute && target.getAttribute("data-vpx-act")) {
                actEl = target;
                break;
            }
            target = target.parentNode;
        }
        if (!actEl) return;
        var act = actEl.getAttribute("data-vpx-act");

        if (act === "ex") {
            if (state.recording) return;
            var index = parseInt(actEl.getAttribute("data-vpx-ex"), 10);
            if (!isNaN(index) && index >= 0 && index < EXERCISES.length) {
                state.ex = index;
                updateChips();
                updateTask();
                showIdle();
                haptic(8);
            }
            return;
        }
        if (act === "start") {
            startSession();
            return;
        }
        if (act === "stop") {
            stopSession();
            return;
        }
        if (act === "save") {
            saveSession();
            return;
        }
        if (act === "again") {
            showIdle();
            updateTask();
            try {
                var card = byId(CARD_ID);
                if (card && card.scrollIntoView) card.scrollIntoView({ block: "start" });
            } catch (e) { /* ignore */ }
        }
    }

    function buildCard() {
        var card = document.createElement("div");
        card.id = CARD_ID;
        card.className = "vpx-card";
        card.innerHTML = cardHtml();
        card.addEventListener("click", onCardClick);
        // Карточка ещё не в документе: getElementById её не видит.
        var task = card.querySelector(".vpx-task-t");
        if (task) task.textContent = EXERCISES[state.ex].task;
        updateTask();
        return card;
    }

    function mount() {
        ensureCss();
        var card = byId(CARD_ID);
        var slot = byId("hardware-speech-slot");
        if (card) {
            if (slot && card.parentNode !== slot) slot.appendChild(card);
            return true;
        }
        if (!slot) slot = byId("view-vocab");
        if (!slot) return false;
        card = buildCard();
        try {
            if (slot.id === "view-vocab") slot.insertBefore(card, slot.firstChild);
            else slot.appendChild(card);
        } catch (e) {
            try { slot.appendChild(card); } catch (e2) { return false; }
        }
        maybeDemo();
        return true;
    }

    var demoTimer = 0;
    function maybeDemo() {
        try {
            var query = new URLSearchParams(window.location.search || "");
            if (query.get("demo") !== "voice") return;
            if (demoTimer) clearTimeout(demoTimer);
            demoTimer = setTimeout(function () { demo(); }, 700);
        } catch (e) { /* ignore */ }
    }

    function demo() {
        if (!mount()) return false;
        var fake = {
            ok: true,
            f0: 132,
            stability: 0.61,
            jitter: 0.071,
            pauses: 1,
            avgPause: 0.52,
            longPauses: 2,
            speechRatio: 0.86,
            pace: 6.1,
            dynamicsDb: 9.2,
            endingsSwallowed: 0.42,
            phraseCount: 7,
            durationSec: 30,
            voicedFrames: 1374,
            frameCount: 1798
        };
        showResult(fake);
        try {
            var card = byId(CARD_ID);
            if (card && card.scrollIntoView) card.scrollIntoView({ block: "start" });
        } catch (e) { /* ignore */ }
        return true;
    }

    function boot() {
        ensureCss();
        mount();
        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", function () { mount(); });
        }
        try {
            window.addEventListener("load", function () { mount(); });
        } catch (e) { /* ignore */ }

        var tries = 0;
        var timer = setInterval(function () {
            tries++;
            var ok = mount();
            var card = byId(CARD_ID);
            var inSlot = card && card.parentNode && card.parentNode.id === "hardware-speech-slot";
            if ((ok && inSlot) || tries > 120) clearInterval(timer);
        }, 1500);
    }

    window.VoicePowerTrainer = {
        mount: mount,
        open: mount,
        __demo: demo,
        _calcScores: calcScores,
        _buildTips: buildTips,
        _state: state,
        _exercises: EXERCISES
    };

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["features/voice/voice_trainer"] = true;
    window.__MODULES["voice_trainer"] = true;

    try { boot(); } catch (e) { /* модуль не должен ломать загрузку */ }
})();
