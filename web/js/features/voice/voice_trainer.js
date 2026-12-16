/* SYNAPSE · РЕЧЬ: UI тренажёра «Голос власти».
   Монтируется в #hardware-speech-slot (раздел «Речь»). Аудио не покидает
   устройство: на сервер уходят только четыре оценки и числовые метрики.

   Публичный API: window.VoicePowerTrainer.mount(), open(), __demo(). */
(function () {
    "use strict";

    var DURATION = 30;
    var CARD_ID = "vpx-card";
    var ANALYZER = null;
    var HISTORY_KEY = "synapse_voice_history_v1";
    var HISTORY_MAX = 12;

    /* Осмысленные речевые упражнения: каждое тренирует конкретный навык,
       без искусственных запретов и «магических» чисел в задании. */
    var EXERCISES = [
        {
            id: "explain-idea",
            chip: "Объяснить идею за 30 секунд",
            short: "ИДЕЯ ЗА 30 СЕКУНД",
            focus: "ЯСНОСТЬ И СТРУКТУРА",
            task: "Объясни одну идею так, чтобы её понял человек не из твоей сферы. Начни с сути в одном предложении, затем приведи пример или аналогию и закончи мыслью о том, зачем это слушателю. Старайся уложиться в 30 секунд."
        },
        {
            id: "confident-request",
            chip: "Уверенная просьба",
            short: "УВЕРЕННАЯ ПРОСЬБА",
            focus: "ЯСНАЯ ФОРМУЛИРОВКА",
            task: "Попроси о том, что тебе действительно нужно, у человека, который может это дать. Скажи, что именно нужно, к какому сроку и почему это важно. Говори спокойно и закончи фразу точкой, а не извинением."
        },
        {
            id: "convincing-argument",
            chip: "Убедительный аргумент",
            short: "УБЕДИТЕЛЬНЫЙ АРГУМЕНТ",
            focus: "ЛОГИКА И ДОКАЗАТЕЛЬСТВА",
            task: "Приведи один довод в пользу решения, которое тебе важно отстоять. Сформулируй тезис, подкрепи его фактом, примером или цифрой и объясни, что изменится, если к тебе прислушаются. Держи мысль в одном русле."
        },
        {
            id: "story-arc",
            chip: "Рассказ истории",
            short: "ИСТОРИЯ",
            focus: "ВОВЛЕЧЕНИЕ И ИНТОНАЦИЯ",
            task: "Расскажи короткую историю из своей жизни: где всё началось, что пошло не так и чем закончилось. Меняй темп на напряжённых местах и выделяй голосом ключевую фразу. Слушатель должен почувствовать, а не только понять."
        },
        {
            id: "product-pitch",
            chip: "Питч продукта или проекта",
            short: "ПИТЧ",
            focus: "КОРОТКО О ГЛАВНОМ",
            task: "Представь свой продукт, проект или навык. За 30 секунд скажи, какую проблему он решает, для кого он и чем отличается от альтернатив. Закончи приглашением к следующему шагу: попробовать, обсудить или назначить встречу."
        },
        {
            id: "answer-objection",
            chip: "Ответ на возражение",
            short: "ОТВЕТ НА ВОЗРАЖЕНИЕ",
            focus: "СПОКОЙСТВИЕ И АРГУМЕНТ",
            task: "Тебе говорят: «Это слишком дорого» или «У нас уже есть другое решение». Признай возражение одной фразой, затем спокойно объясни, что стоит за твоим предложением на самом деле. Не оправдывайся и не повышай голос."
        },
        {
            id: "public-speech",
            chip: "Короткая публичная речь",
            short: "ПУБЛИЧНАЯ РЕЧЬ",
            focus: "ЭНЕРГИЯ И КОНТАКТ",
            task: "Выступи с коротким обращением перед аудиторией: поприветствуй, назови тему, скажи главную мысль и закончи призывом. Представь, что тебя слушают десять человек в конце длинного рабочего дня. Держи темп и делай паузы после главного."
        },
        {
            id: "read-aloud",
            chip: "Чтение с выражением",
            short: "ЧТЕНИЕ С ВЫРАЖЕНИЕМ",
            focus: "ИНТОНАЦИЯ И РИТМ",
            task: "Прочитай вслух отрывок: «Утро началось с тишины. Город ещё спал, а на кухне уже закипал чайник. Я открыл окно и понял, что сегодня всё будет иначе». Читай с выражением: выделяй голосом ключевые слова и делай паузы на знаках препинания."
        },
        {
            id: "clear-diction",
            chip: "Чёткая дикция",
            short: "ДИКЦИЯ",
            focus: "АРТИКУЛЯЦИЯ",
            task: "Медленно и чётко проговори скороговорку: «Карл у Клары украл кораллы, а Клара у Карла украла кларнет». Затем повтори её в обычном темпе, сохраняя ясность каждого звука. Следи, чтобы к концу фразы голос не проседал."
        },
        {
            id: "pace-and-pauses",
            chip: "Управление паузами и темпом",
            short: "ТЕМП И ПАУЗЫ",
            focus: "РИТМ РЕЧИ",
            task: "Расскажи о своём обычном дне. Начни в спокойном темпе, на середине сделай паузу перед главной мыслью и чуть ускорься к концу. Следи за дыханием: пауза — это часть фразы, а не потеря мысли."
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
       Оценки 0..100 и конкретные советы
       ------------------------------------------------------------------ */

    /* Четыре контрактные оценки (их принимает бэкенд) + две локальные
       шкалы для разбора. В POST уходят только первые четыре. */
    function calcScores(m) {
        m = m || {};
        var f0 = Number(m.f0) || 0;
        var stability = clamp(Number(m.stability) || 0, 0, 1);
        var jitter = clamp(Number(m.jitter) || 0, 0, 1);

        /* Тембр: близость к рабочему диапазону 85–155 Гц, ровность тона
           и штраф за дрожание. Ориентир — середина диапазона 120 Гц. */
        var f0Score;
        if (f0 <= 0) f0Score = 0;
        else if (f0 < 85) f0Score = clamp(55 + (f0 - 60) * 1.1, 15, 75);
        else if (f0 <= 165) f0Score = clamp(100 - Math.abs(f0 - 120) * 0.45, 65, 100);
        else f0Score = clamp(78 - (f0 - 165) * 0.5, 8, 78);
        var timbre = Math.round(clamp(f0Score * 0.50 + stability * 100 * 0.35 - jitter * 50, 0, 100));

        /* Паузы: считаем и количество, и среднюю длину, и долю пауз.
           Оптимум для 30-секундной речи: 4–10 пауз по 0.5–1.1 с,
           тишина занимает 10–35% времени. */
        var pausesN = Math.max(0, Math.round(Number(m.pauses) || 0));
        var dist = pausesN < 4 ? 4 - pausesN : (pausesN > 10 ? pausesN - 10 : 0);
        var pausesScore = 100 - dist * 14;
        var avgPause = Number(m.avgPause) || 0;
        if (avgPause > 0) {
            if (avgPause < 0.5) pausesScore -= (0.5 - avgPause) * 50;
            else if (avgPause > 1.1) pausesScore -= (avgPause - 1.1) * 35;
        }
        var pauseRatio = Number(m.pauseRatio) || 0;
        if (pauseRatio > 0) {
            if (pauseRatio < 0.10) pausesScore -= (0.10 - pauseRatio) * 120;
            else if (pauseRatio > 0.38) pausesScore -= (pauseRatio - 0.38) * 120;
        }
        var pauses = Math.round(clamp(pausesScore, 10, 100));

        /* Темп: слова/мин, если движок их посчитал, иначе слоги/с.
           Комфортная речь — 110–160 слов/мин (≈4.0–5.5 слога/с). */
        var wpm = Number(m.wordsPerMinute) || 0;
        var pace = Number(m.pace) || 0;
        var paceScore;
        if (wpm > 0) {
            var wpmDist = wpm < 110 ? 110 - wpm : (wpm > 160 ? wpm - 160 : 0);
            paceScore = 100 - wpmDist * 0.45;
        } else if (pace > 0) {
            var paceDist = pace < 4.0 ? 4.0 - pace : (pace > 5.5 ? pace - 5.5 : 0);
            paceScore = 100 - paceDist * 28;
        } else {
            paceScore = 20;
        }
        var paceOut = Math.round(clamp(paceScore, 5, 100));

        /* Уверенность — формула совпадает с бэкендом
           confidence_from_metrics (32/28/20/20). */
        var speech = clamp(Number(m.speechRatio) || 0, 0, 1);
        var endings = clamp(Number(m.endingsSwallowed) || 0, 0, 1);
        var dynamics = Number(m.dynamicsDb) || 0;
        var confidence = 0;
        if (speech > 0) {
            var speechFit = speech < 0.55 ? speech / 0.55 : 1;
            var dynFit = clamp(dynamics / 12, 0, 1);
            if (dynamics > 30) dynFit = Math.max(0.7, dynFit - (dynamics - 30) / 60);
            confidence = Math.round(clamp(100 * (
                0.32 * speechFit +
                0.28 * (1 - endings) +
                0.20 * dynFit +
                0.20 * stability
            ) - (jitter > 0.08 ? 8 : 0), 0, 100));
        }

        /* Выразительность: разброс высоты тона и громкости.
           Живая речь — 1.5–5 полутонов и 10–24 дБ динамики. */
        var pv = Number(m.pitchVariability) || 0;
        var pvFit;
        if (pv <= 0) pvFit = 0.5;
        else if (pv < 1.5) pvFit = pv / 1.5;
        else if (pv <= 5) pvFit = 1;
        else pvFit = clamp(1 - (pv - 5) / 9, 0.4, 1);
        var dynFit2;
        if (dynamics <= 0) dynFit2 = 0.4;
        else if (dynamics < 10) dynFit2 = dynamics / 10;
        else if (dynamics <= 24) dynFit2 = 1;
        else dynFit2 = clamp(1 - (dynamics - 24) / 40, 0.5, 1);
        var expressiveness = Math.round(clamp(100 * (0.55 * pvFit + 0.45 * dynFit2), 0, 100));

        /* Стабильность ритма: ровность интервалов между слогами. */
        var rs = Number(m.rhythmStability) || 0;
        var rhythm;
        if (rs > 0) rhythm = Math.round(clamp(rs * 105, 0, 100));
        else rhythm = Math.round(clamp(stability * 70 + (1 - jitter) * 30, 0, 100));

        return {
            timbre: timbre,
            pauses: pauses,
            pace: paceOut,
            confidence: confidence,
            expressiveness: expressiveness,
            rhythm: rhythm
        };
    }

    /* Общий балл и уровень — для шкалы и прогресса по сессиям. */
    function overallOf(scores) {
        scores = scores || {};
        var overall = Math.round(clamp(
            0.35 * numScore(scores.confidence) +
            0.20 * numScore(scores.timbre) +
            0.20 * numScore(scores.pace) +
            0.15 * numScore(scores.pauses) +
            0.10 * numScore(scores.expressiveness),
            0, 100
        ));
        return overall;
    }

    function numScore(v) { v = Number(v); return isFinite(v) ? clamp(v, 0, 100) : 0; }

    function levelOf(overall) {
        if (overall >= 85) return { label: "ОТЛИЧНО", hint: "речь звучит уверенно и живо" };
        if (overall >= 70) return { label: "УВЕРЕННО", hint: "хорошая база, есть куда расти" };
        if (overall >= 50) return { label: "РАСТЁШЬ", hint: "слышны сильные стороны и зоны роста" };
        return { label: "СТАРТ", hint: "первый шаг — уже результат" };
    }

    function buildTips(m, scores) {
        m = m || {};
        scores = scores || {};
        var tips = [];
        var n = Math.max(0, Math.round(Number(m.pauses) || 0));
        var jitterPct = pct(m.jitter);
        var pace = Number(m.pace) || 0;
        var wpm = Number(m.wordsPerMinute) || 0;
        var f0 = Number(m.f0) || 0;
        var speech = Number(m.speechRatio) || 0;
        var dynamics = Number(m.dynamicsDb) || 0;
        var endings = Number(m.endingsSwallowed) || 0;
        var pv = Number(m.pitchVariability) || 0;
        var rs = Number(m.rhythmStability) || 0;

        if (endings >= 0.3) {
            tips.push("Концовки проглатываются в " + pct(endings) + "% фраз. Держи громкость до последнего слова: посмотри на запись — последний слог должен звучать так же ясно, как первый.");
        }
        if (wpm > 0 && wpm > 165) {
            tips.push("Темп " + fmt1(wpm) + " слов/мин (≈" + fmt1(pace) + " сл/с) — быстрее комфортных 110–160. В твоей записи " + n + " пауз: добавь дыхание перед каждой новой мыслью, и скорость сама упадёт.");
        } else if (wpm > 0 && wpm < 95) {
            tips.push("Темп " + fmt1(wpm) + " слов/мин — медленнее разговорных 110–160. Сократи паузы между словами внутри фразы, а длинные паузы оставь только перед ключевой мыслью.");
        } else if (wpm <= 0 && pace > 5.8) {
            tips.push("Темп " + fmt1(pace) + " слога/с — тараторишь. Сбрось до 4–5 слогов/с: одна мысль — одна фраза, после неё короткая пауза.");
        } else if (wpm <= 0 && pace > 0 && pace < 3.5) {
            tips.push("Темп " + fmt1(pace) + " слога/с — вязнешь. Держи 4–5 слогов/с и не тяни гласные в конце слов.");
        }
        if (n < 3) {
            tips.push("Пауз в записи " + n + " — речь идёт сплошным потоком (" + pct(speech) + "% времени). Отмечай паузой границу смысла: после тезиса и перед главным словом, длительностью 0.5–1.0 с.");
        } else if (n > 11) {
            tips.push("Пауз " + n + " — фраза дробится на куски. Оставь паузы только перед смысловыми ударами, остальные замени на короткое замедление.");
        }
        if (Number(m.pauseRatio) > 0.4 && speech > 0) {
            tips.push("Тишина занимает " + pct(m.pauseRatio) + "% записи, речь — " + pct(speech) + "%. Заполняй время содержанием: одна пауза на границе мысли, а не после каждого слова.");
        }
        if (jitterPct > 6) {
            tips.push("Дрожание тона " + jitterPct + "%. Опирайся на выдох: говори на выдохе, не сжимай горло, и к концу фразы не теряй опору.");
        }
        if (dynamics > 0 && dynamics < 8) {
            tips.push("Динамика " + fmt1(dynamics) + " дБ — голос звучит ровно на всём протяжении. Выделяй главное слово громче и чуть опускай голос на связках между фразами.");
        }
        if (pv > 0 && pv < 1.2) {
            tips.push("Интонация плоская: разброс высоты всего " + fmt1(pv) + " полутона. Подними тон на вопросе и на главном слове — слушатель начнёт различать смысл без напряжения.");
        } else if (pv > 5.5) {
            tips.push("Высота тона гуляет на " + fmt1(pv) + " полутона — голос звучит нестабильно. Держи 2–4 полутона разброса: выразительность без «качелей».");
        }
        if (rs > 0 && rs < 0.45) {
            tips.push("Ритм неровный (стабильность " + pct(rs) + "%): интервалы между слогами скачут. Проговори фразу по слогам ровно, затем повтори в естественном темпе.");
        }
        if (speech > 0 && speech < 0.45) {
            tips.push("Речь занимает " + pct(speech) + "% времени — половину записи молчал. Начинай говорить в первые секунды и заполняй паузы развитием мысли.");
        }
        if (f0 > 0 && f0 < 85) {
            tips.push("Тембр " + Math.round(f0) + " Гц — ниже рабочего диапазона 85–155 Гц. Не дави горлом: попробуй говорить на выдохе и чуть выше привычного.");
        } else if (f0 > 155) {
            tips.push("Тембр " + Math.round(f0) + " Гц — выше рабочего диапазона 85–155 Гц. Опустись к середине диапазона: голос из груди звучит устойчивее.");
        }

        if (tips.length < 2) {
            tips.push("Хороший баланс: " + n + " пауз, темп " + (wpm > 0 ? fmt1(wpm) + " слов/мин" : fmt1(pace) + " сл/с") + ", дрожание " + jitterPct + "%. Проверь себя на другом упражнении — уверенность растёт от повторения.");
        }
        if (tips.length < 2) {
            tips.push("Сохрани этот темп и паузы. В следующий раз перенеси ударение на глаголы действия — речь станет заметно энергичнее.");
        }
        return tips.slice(0, 4);
    }

    /* ------------------------------------------------------------------
       История сессий (локально, только баллы)
       ------------------------------------------------------------------ */

    function loadHistory() {
        try {
            var raw = window.localStorage ? window.localStorage.getItem(HISTORY_KEY) : null;
            if (!raw) return [];
            var list = JSON.parse(raw);
            if (!Array.isArray(list)) return [];
            return list.filter(function (x) {
                return x && typeof x === "object" && isFinite(Number(x.overall));
            }).slice(-HISTORY_MAX);
        } catch (e) { return []; }
    }

    function saveHistory(list) {
        try {
            if (window.localStorage) {
                window.localStorage.setItem(HISTORY_KEY, JSON.stringify((list || []).slice(-HISTORY_MAX)));
            }
        } catch (e) { /* localStorage может быть закрыт */ }
    }

    function pushHistory(overall, exerciseId) {
        var list = loadHistory();
        list.push({ ts: Date.now(), overall: Math.round(clamp(overall, 0, 100)), ex: String(exerciseId || "") });
        if (list.length > HISTORY_MAX) list = list.slice(-HISTORY_MAX);
        saveHistory(list);
        return list;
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
                '<div class="vpx-task-k" id="vpx-task-k">ЗАДАНИЕ // 30 СЕКУНД</div>' +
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
                '<div class="vpx-progress" aria-hidden="true"><i id="vpx-progress-i"></i></div>' +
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
                    '<div class="vpx-meter vpx-meter-vol">' +
                        '<div class="vpx-meter-k">УРОВЕНЬ ГОЛОСА <b id="vpx-vol-v">—</b></div>' +
                        '<div class="vpx-depth"><i id="vpx-vol-i"></i></div>' +
                        '<div class="vpx-meter-s" id="vpx-vol-s">тишина</div>' +
                    '</div>' +
                '</div>' +
                '<button type="button" class="vpx-btn vpx-btn-stop" data-vpx-act="stop" id="vpx-stop">СТОП</button>' +
            '</div>' +
            '<div class="vpx-result" id="vpx-result" hidden></div>' +
            '<div class="vpx-err" id="vpx-err" hidden></div>' +
            '<div class="vpx-foot">Web Audio API · без отправки аудио · оценка по 30 секундам</div>';
    }

    function updateTask() {
        var ex = EXERCISES[state.ex] || EXERCISES[0];
        var el = byId("vpx-task");
        if (el) el.textContent = ex.task;
        var k = byId("vpx-task-k");
        if (k) k.textContent = "ЗАДАНИЕ // " + (ex.focus || "30 СЕКУНД") + " // 30 СЕКУНД";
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

    function scaleRow(label, value, delayIdx) {
        value = Math.round(clamp(value, 0, 100));
        var d = (delayIdx || 0) * 70;
        return '<div class="vpx-scale">' +
            '<div class="vpx-scale-k">' + esc(label) + '</div>' +
            '<div class="vpx-scale-bar"><i style="width:' + value + '%;animation-delay:' + d + 'ms"></i></div>' +
            '<div class="vpx-scale-v">' + value + '</div>' +
            '</div>';
    }

    function metricsChips(m) {
        var chips = [];
        var f0 = Number(m.f0) || 0;
        if (f0 > 0) chips.push("F0 " + Math.round(f0) + " Гц");
        chips.push("Паузы " + (Math.round(Number(m.pauses) || 0)) +
            (Number(m.avgPause) > 0 ? " × " + fmt1(m.avgPause) + " с" : ""));
        if (Number(m.pauseRatio) > 0) chips.push("Паузы " + pct(m.pauseRatio) + "% времени");
        var wpm = Number(m.wordsPerMinute) || 0;
        chips.push("Темп " + (wpm > 0 ? fmt1(wpm) + " слов/мин" : fmt1(m.pace) + " сл/с"));
        if (wpm > 0) chips.push("≈" + fmt1(m.pace) + " сл/с");
        if (Number(m.pitchVariability) > 0) chips.push("Тон ±" + fmt1(m.pitchVariability) + " пт");
        if (Number(m.rhythmStability) > 0) chips.push("Ритм " + pct(m.rhythmStability) + "%");
        chips.push("Речь " + pct(m.speechRatio) + "%");
        chips.push("Динамика " + Math.round(Number(m.dynamicsDb) || 0) + " дБ");
        chips.push("Дрожание " + fmt1((Number(m.jitter) || 0) * 100) + "%");
        var out = [];
        for (var i = 0; i < chips.length; i++) {
            out.push('<span class="vpx-mchip">' + esc(chips[i]) + '</span>');
        }
        return out.join("");
    }

    /* Кольцо общего балла: SVG с анимацией заполнения. */
    function overallRingHtml(overall, level) {
        var R = 38;
        var C = 2 * Math.PI * R;
        var off = C * (1 - clamp(overall, 0, 100) / 100);
        return '<div class="vpx-ov">' +
            '<svg class="vpx-ring" viewBox="0 0 96 96" role="img" aria-label="Общий балл ' + overall + ' из 100">' +
                '<circle class="vpx-ring-bg" cx="48" cy="48" r="' + R + '"></circle>' +
                '<circle class="vpx-ring-fill" cx="48" cy="48" r="' + R + '" ' +
                    'stroke-dasharray="' + fmt1(C) + '" stroke-dashoffset="' + fmt1(off) + '" ' +
                    'style="--vpx-off:' + fmt1(off) + 'px;--vpx-circ:' + fmt1(C) + 'px"></circle>' +
            '</svg>' +
            '<div class="vpx-ov-n"><b>' + overall + '</b><small>ИЗ 100</small></div>' +
            '<div class="vpx-ov-l"><span>' + esc(level.label) + '</span></div>' +
        '</div>';
    }

    function progressHtml(history, delta) {
        var list = (history || []).slice(-8);
        if (!list.length) return "";
        var bars = "";
        for (var i = 0; i < list.length; i++) {
            var v = Math.round(clamp(Number(list[i].overall) || 0, 0, 100));
            bars += '<span class="vpx-pbar" title="' + v + '"><i style="height:' + Math.max(6, v) + '%;animation-delay:' + (i * 50) + 'ms"></i></span>';
        }
        var deltaTxt = "";
        if (typeof delta === "number" && isFinite(delta)) {
            var sign = delta > 0 ? "+" : "";
            deltaTxt = '<span class="vpx-pdelta' + (delta > 0 ? " up" : (delta < 0 ? " down" : "")) + '">' +
                (delta === 0 ? "= прошлый раз" : sign + delta + " к прошлой сессии") + '</span>';
        }
        return '<div class="vpx-progress-box">' +
            '<div class="vpx-task-k">ПРОГРЕСС ПО СЕССИЯМ' + (deltaTxt ? " " + deltaTxt : "") + '</div>' +
            '<div class="vpx-pbars">' + bars + '</div>' +
        '</div>';
    }

    function showResult(metrics, scoresOverride, opts) {
        opts = opts || {};
        var scores = scoresOverride || calcScores(metrics);
        var tips = buildTips(metrics, scores);
        var ex = EXERCISES[state.ex] || EXERCISES[0];
        var overall = overallOf(scores);
        var level = levelOf(overall);
        var prev = null;
        var history = opts.history || loadHistory();
        if (history.length) prev = history[history.length - 1].overall;
        var delta = prev == null ? null : overall - prev;
        if (!opts.demo) {
            history = pushHistory(overall, ex.id);
        }

        state.last = { metrics: metrics, scores: scores, exercise: ex, overall: overall };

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
            '<div class="vpx-summary">' +
                overallRingHtml(overall, level) +
                '<div class="vpx-sum-side">' +
                    '<div class="vpx-sum-h">' + esc(level.label) + '</div>' +
                    '<div class="vpx-sum-s">' + esc(level.hint) + '</div>' +
                    '<div class="vpx-sum-k">УВЕРЕННОСТЬ ' + scores.confidence + ' · ТЕМБР ' + scores.timbre + ' · ТЕМП ' + scores.pace + '</div>' +
                '</div>' +
            '</div>' +
            '<div class="vpx-scales">' +
                scaleRow("ТЕМБР", scores.timbre, 0) +
                scaleRow("ПАУЗЫ", scores.pauses, 1) +
                scaleRow("ТЕМП", scores.pace, 2) +
                scaleRow("РИТМ", scores.rhythm, 3) +
                scaleRow("ИНТОНАЦИЯ", scores.expressiveness, 4) +
                scaleRow("УВЕРЕННОСТЬ", scores.confidence, 5) +
            '</div>' +
            '<div class="vpx-mchips">' + metricsChips(metrics) + '</div>' +
            progressHtml(history, delta) +
            '<div class="vpx-tips">' +
                '<div class="vpx-task-k">ЧТО УЛУЧШИТЬ В ЭТОЙ ЗАПИСИ</div>' +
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
        var volI = byId("vpx-vol-i");
        if (volI) volI.style.width = "0%";
        var volV = byId("vpx-vol-v");
        if (volV) volV.textContent = "—";
        var volS = byId("vpx-vol-s");
        if (volS) volS.textContent = "тишина";
        var prog = byId("vpx-progress-i");
        if (prog) prog.style.width = "0%";
    }

    function onFrame(frame) {
        if (!state.recording || !frame) return;

        var bars = document.querySelectorAll("#vpx-eq i");
        var levels = frame.levels || [];
        for (var i = 0; i < bars.length; i++) {
            var value = Math.max(0.06, Math.min(1, levels[i] || 0));
            bars[i].style.transform = "scaleY(" + value.toFixed(3) + ")";
        }

        var elapsed = Number(frame.t) || 0;
        var remaining = Math.max(0, DURATION - elapsed);
        var timer = byId("vpx-timer");
        if (timer) {
            var sec = Math.ceil(remaining);
            timer.textContent = "00:" + (sec < 10 ? "0" : "") + sec;
        }
        var prog = byId("vpx-progress-i");
        if (prog) prog.style.width = clamp(elapsed / DURATION * 100, 0, 100) + "%";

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

        var volume = Number(frame.volume);
        if (!isFinite(volume)) volume = clamp(((Number(frame.db) || -60) + 55) / 45, 0, 1);
        var volI = byId("vpx-vol-i");
        if (volI) volI.style.width = Math.round(clamp(volume, 0, 1) * 100) + "%";
        var volV = byId("vpx-vol-v");
        if (volV) volV.textContent = frame.voiced ? Math.round(clamp(volume, 0, 1) * 100) + "%" : "—";
        var volS = byId("vpx-vol-s");
        if (volS) {
            if (!frame.voiced) volS.textContent = "тишина";
            else if (volume < 0.35) volS.textContent = "тихо";
            else if (volume > 0.85) volS.textContent = "громко";
            else volS.textContent = "рабочий уровень";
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

    /* Бэкенд принимает ровно 4 оценки 0..100; локальные шкалы не отправляем. */
    function contractScores(scores) {
        scores = scores || {};
        return {
            timbre: Math.round(clamp(Number(scores.timbre) || 0, 0, 100)),
            pauses: Math.round(clamp(Number(scores.pauses) || 0, 0, 100)),
            pace: Math.round(clamp(Number(scores.pace) || 0, 0, 100)),
            confidence: Math.round(clamp(Number(scores.confidence) || 0, 0, 100))
        };
    }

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
            scores: contractScores(last.scores),
            metrics: {
                f0: Number(metrics.f0) || 0,
                stability: Number(metrics.stability) || 0,
                jitter: Number(metrics.jitter) || 0,
                pauses: Number(metrics.pauses) || 0,
                avg_pause: Number(metrics.avgPause) || 0,
                pause_ratio: Number(metrics.pauseRatio) || 0,
                long_pauses: Number(metrics.longPauses) || 0,
                speech_ratio: Number(metrics.speechRatio) || 0,
                speech_time_sec: Number(metrics.speechTimeSec) || 0,
                pace: Number(metrics.pace) || 0,
                words_per_minute: Number(metrics.wordsPerMinute) || 0,
                pitch_variability: Number(metrics.pitchVariability) || 0,
                rhythm_stability: Number(metrics.rhythmStability) || 0,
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
            f0: 124,
            stability: 0.68,
            jitter: 0.052,
            pauses: 6,
            avgPause: 0.74,
            pauseRatio: 0.22,
            longPauses: 1,
            speechRatio: 0.79,
            speechTimeSec: 23.7,
            pace: 4.8,
            wordsPerMinute: 131,
            pitchVariability: 2.6,
            rhythmStability: 0.63,
            dynamicsDb: 13.4,
            endingsSwallowed: 0.18,
            phraseCount: 8,
            durationSec: 30,
            voicedFrames: 1374,
            frameCount: 1798
        };
        var history = [
            { ts: 1, overall: 58, ex: "explain-idea" },
            { ts: 2, overall: 63, ex: "confident-request" },
            { ts: 3, overall: 61, ex: "story-arc" },
            { ts: 4, overall: 67, ex: "product-pitch" },
            { ts: 5, overall: 71, ex: "convincing-argument" }
        ];
        showResult(fake, null, { demo: true, history: history });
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
        _stop: stopSession,
        _calcScores: calcScores,
        _buildTips: buildTips,
        _overallOf: overallOf,
        _levelOf: levelOf,
        _state: state,
        _exercises: EXERCISES
    };

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["features/voice/voice_trainer"] = true;
    window.__MODULES["voice_trainer"] = true;

    try { boot(); } catch (e) { /* модуль не должен ломать загрузку */ }
})();
