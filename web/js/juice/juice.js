/* =========================================================================
   JUICE ENGINE — глобальный слой визуальных и тактильных эффектов Synapse.

   Эстетика: матовый чёрный #f8f4eb + тёплое золото #66819e / #66819e.
   Никаких разноцветных салютов: только золотые искры, металлический блик,
   пружинная физика и тактильная отдача.

   Что даёт:
     * window.Juice.light() / xpTick() / streakImpact() / levelUpBlast() —
       вибрация в Telegram Mini App, Android (navigator.vibrate) и Capacitor;
     * премиальные микро-звуки из сэмплов assets/audio/*.mp3 (клик, XP-нотификация,
       ошибка, новый уровень) с предзагрузкой и пулом наложений;
     * мост к фоновой музыке (js/audio/music.js):
       Juice.attachMusic(Music) / Juice.music / Juice.getMusic();
     * прозрачный canvas-оверлей (z-index 9999, pointer-events: none):
       полёт XP в копилку, ударные волны, конфетти, штампы, сцена стрика;
     * пружинный «пульс» счётчика XP и накрутка цифр;
     * тряска экрана и shimmer по карточкам дня.

   Модуль самодостаточный: подключается тегом <script> последним. Все
   внешние вызовы завёрнуты в try/catch — эффект никогда не ломает экран.
   ========================================================================= */
(function () {
    "use strict";

    var GOLD = "#66819e";
    var GOLD_HI = "#66819e";
    var CHAMPAGNE = "#66819e";
    var GRAPHITE = "#6b6357";
    var SOUND_KEY = "synapse_sound_v1";
    var STREAK_SEEN_KEY = "synapse_streak_seen_v1";

    var Juice = {};
    var reduceMotion = false;
    try {
        reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (e) { }

    /* ------------------------------ звук ---------------------------------
       Сэмплы из assets/audio/*.mp3. Никакого синтеза: у каждого голоса свой
       пул Audio-элементов, поэтому быстрые наложения (XP-тики) не обрывают
       друг друга. Громкость каждого сэмпла ≤ 0.5. */

    var soundOn = true;
    try {
        var storedSound = localStorage.getItem(SOUND_KEY);
        soundOn = storedSound === null ? true : storedSound === "1";
    } catch (e) { }

    /* Абсолютная папка сэмплов: считаем от собственного src (работает и из
       подпапки, и в Capacitor с file://). */
    var SOUND_DIR = "assets/audio/";
    try {
        var selfSrc = (document.currentScript && document.currentScript.src) || "";
        var baseMatch = selfSrc.match(/^(.*?)\/js\/(?:juice|audio)\/[^\/]+\.js(?:[?#].*)?$/);
        if (baseMatch) SOUND_DIR = baseMatch[1] + "/assets/audio/";
    } catch (eBase) { }

    var SAMPLE_DEF = {
        click: { file: "click.mp3", volume: 0.3, pool: 3 },
        notify: { file: "notify.mp3", volume: 0.38, pool: 4 },
        error: { file: "error.mp3", volume: 0.42, pool: 2 },
        levelup: { file: "levelup.mp3", volume: 0.5, pool: 2 }
    };
    var sampleSets = {};

    function clampVolume(v) {
        v = Number(v) || 0;
        return Math.max(0, Math.min(0.5, v));
    }

    function makeSample(def) {
        var el = new Audio();
        try {
            el.preload = "auto";
            el.src = SOUND_DIR + def.file;
            el.volume = clampVolume(def.volume);
            el.load();
        } catch (e) { }
        return el;
    }

    function sampleSet(name) {
        var set = sampleSets[name];
        if (set) return set;
        var def = SAMPLE_DEF[name];
        set = { def: def, els: [], extra: [], idx: 0 };
        for (var i = 0; i < def.pool; i++) set.els.push(makeSample(def));
        sampleSets[name] = set;
        return set;
    }

    /* Прогрев: создаём все пулы заранее, чтобы первый клик не ждал сеть. */
    function preloadSounds() {
        try {
            Object.keys(SAMPLE_DEF).forEach(function (name) { sampleSet(name); });
        } catch (e) { }
    }

    function playSample(name) {
        if (!soundOn) return;
        var def = SAMPLE_DEF[name];
        if (!def) return;
        try {
            var set = sampleSet(name);
            var pool = set.els.concat(set.extra);
            var el = null;
            for (var i = 0; i < pool.length; i++) {
                var cand = pool[(set.idx + i) % pool.length];
                if (cand.paused || cand.ended) {
                    el = cand;
                    set.idx = (set.idx + i + 1) % pool.length;
                    break;
                }
            }
            if (!el) {
                if (set.extra.length < 4) {
                    el = makeSample(def);
                    set.extra.push(el);
                } else {
                    /* Все дорожки заняты — перезапускаем самую старую, но не
                       выкидываем её из пула. */
                    el = set.extra[set.idx % set.extra.length];
                    try { el.pause(); } catch (eStop) { }
                    set.idx = (set.idx + 1) % pool.length;
                }
            }
            try { el.currentTime = 0; } catch (eSeek) { }
            var p = el.play();
            if (p && p.catch) p.catch(function () { });
        } catch (e) { }
    }

    function soundClick() { playSample("click"); }
    function soundXp() { playSample("notify"); }
    function soundLevelUp() { playSample("levelup"); }
    function soundError() { playSample("error"); }

    /* --------------------------- тактильная отдача ----------------------- */

    function tg() {
        try {
            return (window.Telegram && window.Telegram.WebApp) || null;
        } catch (e) { return null; }
    }

    function capHaptics() {
        try {
            var p = window.Capacitor && window.Capacitor.Plugins;
            return (p && p.Haptics) || null;
        } catch (e) { return null; }
    }

    function vibrate(pattern) {
        try {
            if (navigator.vibrate) navigator.vibrate(pattern);
        } catch (e) { }
    }

    function hapticImpact(style) {
        var app = tg();
        if (app && app.HapticFeedback && app.HapticFeedback.impactOccurred) {
            try { app.HapticFeedback.impactOccurred(style || "light"); return; } catch (e) { }
        }
        var h = capHaptics();
        if (h && h.impact) {
            try { h.impact({ style: style === "heavy" ? "HEAVY" : (style === "medium" ? "MEDIUM" : "LIGHT") }); return; } catch (e) { }
        }
        vibrate(style === "heavy" ? 24 : 12);
    }

    function hapticNotify(type) {
        var app = tg();
        if (app && app.HapticFeedback && app.HapticFeedback.notificationOccurred) {
            try { app.HapticFeedback.notificationOccurred(type || "success"); return; } catch (e) { }
        }
        var h = capHaptics();
        if (h && h.notification) {
            try { h.notification({ type: "SUCCESS" }); return; } catch (e) { }
        }
        vibrate([20, 40, 20]);
    }

    Juice.light = function () {
        hapticImpact("light");
        soundClick();
    };

    Juice.xpTick = function (i) {
        hapticImpact("light");
        soundXp(i || 0);
    };

    Juice.streakImpact = function () {
        hapticImpact("medium");
        setTimeout(function () { hapticImpact("heavy"); }, 90);
        setTimeout(function () { vibrate([20, 30, 25]); }, 180);
        soundLevelUp();
    };

    Juice.levelUpBlast = function () {
        hapticImpact("heavy");
        setTimeout(function () { hapticImpact("medium"); }, 70);
        setTimeout(function () { hapticImpact("heavy"); }, 140);
        setTimeout(function () { hapticNotify("success"); }, 220);
        soundLevelUp();
    };

    /* Ошибка приложения / неверный ответ / заблокированный тест. */
    Juice.error = function () {
        hapticNotify("error");
        soundError();
    };

    /* Прямой доступ для внешних экранов: Juice.playSound("error"). */
    Juice.playSound = function (name) { playSample(name); };

    Juice.isSoundOn = function () { return !!soundOn; };

    /* --------------------------- мост к музыке --------------------------- */

    var musicRef = null;

    /* Кнопка в шапке создаётся ui_base.js: подпись/aria держим в курсе общего
       состояния (эффекты + музыка), иконку и класс .is-off красит ui_base. */
    function syncSoundButtonUI() {
        try {
            var btn = document.querySelector(".juice-sound-btn");
            if (!btn) return;
            var label;
            if (soundOn) label = musicRef ? "Звук: эффекты и музыка включены" : "Звук: включён";
            else label = musicRef ? "Звук: эффекты и музыка выключены" : "Звук: выключен";
            btn.setAttribute("aria-label", label);
            btn.title = label;
            btn.setAttribute("aria-pressed", soundOn ? "true" : "false");
        } catch (e) { }
    }

    Juice.attachMusic = function (M) {
        if (!M) return false;
        musicRef = M;
        try { Juice.music = M; } catch (e) { }
        try {
            if (typeof M.setMaster === "function") M.setMaster(soundOn);
            else if (soundOn && typeof M.start === "function") M.start();
        } catch (e) { }
        syncSoundButtonUI();
        return true;
    };

    Juice.getMusic = function () { return musicRef; };

    Juice.setSound = function (on) {
        soundOn = !!on;
        try { localStorage.setItem(SOUND_KEY, soundOn ? "1" : "0"); } catch (e) { }
        if (soundOn) {
            preloadSounds();
            soundClick();
        }
        /* Кнопка звука в шапке управляет всем аудио сразу: эффекты + музыка. */
        var M = musicRef || window.Music;
        if (M) {
            try {
                if (typeof M.setMaster === "function") M.setMaster(soundOn);
                else if (soundOn) { if (typeof M.start === "function") M.start(); }
                else if (typeof M.stop === "function") M.stop();
            } catch (eMusic) { }
        }
        syncSoundButtonUI();
        try { document.dispatchEvent(new CustomEvent("juice:sound", { detail: { on: soundOn } })); } catch (e) { }
        return soundOn;
    };

    Juice.toggleSound = function () { return Juice.setSound(!soundOn); };

    /* ------------------------------- styles ------------------------------ */

    var STYLE_ID = "juice-style";

    function ensureStyle() {
        if (document.getElementById(STYLE_ID)) return;
        var css = [
            "#juice-canvas{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999;}",
            "@keyframes juice-pop{0%{transform:scale(1)}32%{transform:scale(1.08)}62%{transform:scale(.985)}100%{transform:scale(1)}}",
            ".juice-pop{animation:juice-pop .42s cubic-bezier(.22,1.4,.36,1) both;color:" + GOLD_HI + " !important;text-shadow:0 0 14px rgba(49,82,106,.55);}",
            "@keyframes juice-shake{0%,100%{transform:translate3d(0,0,0)}12%{transform:translate3d(-3px,2px,0)}24%{transform:translate3d(3px,-2px,0)}36%{transform:translate3d(-2px,1px,0)}48%{transform:translate3d(2px,-1px,0)}60%{transform:translate3d(-1px,1px,0)}76%{transform:translate3d(1px,0,0)}}",
            "body.juice-shake{animation:juice-shake .25s linear both;}",
            "@keyframes juice-shimmer{0%{box-shadow:0 0 0 0 rgba(49,82,106,0)}35%{box-shadow:0 0 26px 3px rgba(49,82,106,.34);border-color:rgba(49,82,106,.55)}100%{box-shadow:0 0 0 0 rgba(49,82,106,0)}}",
            ".juice-shimmer{animation:juice-shimmer 1.5s ease-out both;}",
            "@keyframes juice-card-glow{0%{box-shadow:0 0 0 0 rgba(49,82,106,0)}40%{box-shadow:0 0 0 1px rgba(49,82,106,.5),0 0 30px rgba(49,82,106,.22)}100%{box-shadow:0 0 0 0 rgba(49,82,106,0)}}",
            ".juice-glow{animation:juice-card-glow .9s ease-out both;}",
            /* сцена стрика */
            "#juice-streak{position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;pointer-events:none;opacity:0;transition:opacity .28s ease;}",
            "#juice-streak.on{opacity:1;}",
            "#juice-streak .js-dim{position:absolute;inset:0;background:radial-gradient(circle at 50% 46%,rgba(248,244,235,.42),rgba(248,244,235,.86) 62%,rgba(248,244,235,.94));backdrop-filter:blur(2px);}",
            "#juice-streak .js-card{position:relative;z-index:2;text-align:center;padding:26px 34px;border:1px solid rgba(49,82,106,.22);background:linear-gradient(180deg,rgba(241,235,224,.92),rgba(248,244,235,.96));border-radius:22px;box-shadow:0 30px 90px rgba(248,244,235,.7),inset 0 1px 0 rgba(49,82,106,.08);}",
            "#juice-streak .js-cap{font-family:var(--u2-mono,'JetBrains Mono',monospace);font-size:9px;letter-spacing:.24em;color:rgba(49,82,106,.7);text-transform:uppercase;}",
            "#juice-streak .js-num{font-family:var(--u2-sans,'Segoe UI',sans-serif);font-weight:800;font-size:88px;line-height:1;color:" + GOLD_HI + ";margin:10px 0 6px;text-shadow:0 0 34px rgba(49,82,106,.35);}",
            "#juice-streak .js-sub{font-family:var(--u2-mono,monospace);font-size:10px;letter-spacing:.16em;color:rgba(44,40,34,.66);text-transform:uppercase;}",
            /* карточка уровня */
            "#juice-level{position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 50%,rgba(248,244,235,.32),rgba(248,244,235,.78));opacity:0;transition:opacity .24s ease;}",
            "#juice-level.on{opacity:1;}",
            "#juice-level .jl-card{transform:translateY(10px) scale(.96);transition:transform .34s cubic-bezier(.22,1.4,.36,1);width:min(360px,84vw);padding:26px 24px 20px;border-radius:20px;border:1px solid rgba(49,82,106,.28);background:linear-gradient(180deg,rgba(241,235,224,.96),rgba(248,244,235,.98));box-shadow:0 40px 100px rgba(248,244,235,.72),inset 0 1px 0 rgba(49,82,106,.1);text-align:center;}",
            "#juice-level.on .jl-card{transform:none;}",
            "#juice-level .jl-kicker{font-family:var(--u2-mono,monospace);font-size:9px;letter-spacing:.24em;color:rgba(49,82,106,.72);text-transform:uppercase;}",
            "#juice-level .jl-lvl{font-weight:800;font-size:56px;line-height:1;color:" + GOLD_HI + ";margin:8px 0 4px;text-shadow:0 0 30px rgba(49,82,106,.4);}",
            "#juice-level .jl-cap{font-size:13px;color:rgba(44,40,34,.8);}",
            "#juice-level .jl-unlock{margin-top:12px;padding:10px 12px;border:1px dashed rgba(49,82,106,.28);border-radius:12px;font-size:12.5px;color:rgba(49,82,106,.9);}",
            "#juice-level .jl-btn{margin-top:16px;width:100%;padding:13px 16px;border-radius:12px;border:1px solid rgba(49,82,106,.5);background:linear-gradient(180deg," + GOLD_HI + "," + GOLD + ");color:#f1ebe0;font-weight:700;font-size:14px;cursor:pointer;}",
            "#juice-level .jl-btn:active{transform:scale(.985);}",
            ".juice-sound-btn{position:relative;}",
            ".juice-sound-btn.is-off{opacity:.45;}",
            "@media (prefers-reduced-motion: reduce){#juice-canvas{display:none}.juice-pop,.juice-shimmer,.juice-glow,body.juice-shake{animation:none!important}}"
        ].join("");
        var style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = css;
        document.head.appendChild(style);
    }

    /* --------------------------- canvas-оверлей -------------------------- */

    var canvas = null;
    var cx2 = null;
    var cw = 0;
    var ch = 0;
    var dpr = 1;
    var particles = [];
    var rings = [];
    var waves = [];
    var confetti = [];
    var stamps = [];
    var running = false;
    var rafId = 0;
    var lastTs = 0;

    function ensureCanvas() {
        if (canvas) return canvas;
        canvas = document.createElement("canvas");
        canvas.id = "juice-canvas";
        canvas.setAttribute("aria-hidden", "true");
        document.body.appendChild(canvas);
        cx2 = canvas.getContext("2d");
        resize();
        window.addEventListener("resize", resize, { passive: true });
        return canvas;
    }

    function resize() {
        if (!canvas) return;
        dpr = Math.min(2.5, window.devicePixelRatio || 1);
        cw = window.innerWidth;
        ch = window.innerHeight;
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
        if (cx2 && cx2.setTransform) cx2.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function kick() {
        if (running) return;
        running = true;
        lastTs = 0;
        rafId = requestAnimationFrame(loop);
    }

    function stopped() {
        if (!particles.length && !rings.length && !waves.length && !confetti.length && !stamps.length) {
            running = false;
            cancelAnimationFrame(rafId);
            if (cx2) cx2.clearRect(0, 0, cw, ch);
            return true;
        }
        return false;
    }

    function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
    function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

    function loop(ts) {
        var dt = lastTs ? Math.min(48, ts - lastTs) : 16;
        lastTs = ts;
        if (!cx2) { running = false; return; }
        cx2.clearRect(0, 0, cw, ch);

        /* rising rings (ripple / shockwave) */
        for (var i = rings.length - 1; i >= 0; i--) {
            var r = rings[i];
            r.life += dt;
            var t = Math.min(1, r.life / r.ms);
            var rad = r.from + (r.to - r.from) * easeOutCubic(t);
            var alpha = (1 - t) * (r.alpha == null ? 0.85 : r.alpha);
            cx2.beginPath();
            cx2.arc(r.x, r.y, rad, 0, Math.PI * 2);
            cx2.strokeStyle = "rgba(229,180,84," + alpha.toFixed(3) + ")";
            cx2.lineWidth = r.width || 1.6;
            cx2.stroke();
            if (r.fill) {
                cx2.fillStyle = "rgba(229,180,84," + (alpha * 0.07).toFixed(3) + ")";
                cx2.fill();
            }
            if (t >= 1) rings.splice(i, 1);
        }

        /* horizontal light waves */
        for (i = waves.length - 1; i >= 0; i--) {
            var w = waves[i];
            w.life += dt;
            var wt = Math.min(1, w.life / w.ms);
            var wy = w.y + (w.dy || 0) * easeOutCubic(wt);
            var grad = cx2.createLinearGradient(0, wy - 2, 0, wy + 3);
            grad.addColorStop(0, "rgba(49,82,106,0)");
            grad.addColorStop(0.5, "rgba(245,208,138," + ((1 - wt) * 0.5).toFixed(3) + ")");
            grad.addColorStop(1, "rgba(49,82,106,0)");
            cx2.fillStyle = grad;
            cx2.fillRect(0, wy - 2, cw, 3);
            if (wt >= 1) waves.splice(i, 1);
        }

        /* xp particles: bezier flight to the counter */
        for (i = particles.length - 1; i >= 0; i--) {
            var p = particles[i];
            p.life += dt;
            var pt = Math.min(1, p.life / p.ms);
            var e = easeInOut(pt);
            var mt = 1 - e;
            var px = mt * mt * p.x0 + 2 * mt * e * p.cx + e * e * p.x1;
            var py = mt * mt * p.y0 + 2 * mt * e * p.cy + e * e * p.y1;
            p.px = px;
            p.py = py;
            var alpha2 = pt > 0.82 ? (1 - (pt - 0.82) / 0.18) : 1;
            var size = p.size * (pt > 0.9 ? 0.6 : 1);
            var rg = cx2.createRadialGradient(px, py, 0, px, py, size * 3.4);
            rg.addColorStop(0, "rgba(245,208,138," + (0.95 * alpha2).toFixed(3) + ")");
            rg.addColorStop(0.45, "rgba(229,180,84," + (0.5 * alpha2).toFixed(3) + ")");
            rg.addColorStop(1, "rgba(49,82,106,0)");
            cx2.fillStyle = rg;
            cx2.beginPath();
            cx2.arc(px, py, size * 2.2, 0, Math.PI * 2);
            cx2.fill();
            cx2.fillStyle = "rgba(255,240,205," + alpha2.toFixed(3) + ")";
            cx2.beginPath();
            cx2.arc(px, py, size * 0.55, 0, Math.PI * 2);
            cx2.fill();
            if (pt >= 1) {
                particles.splice(i, 1);
                if (p.onLand) { try { p.onLand(); } catch (e2) { } }
            }
        }

        /* confetti with gravity */
        for (i = confetti.length - 1; i >= 0; i--) {
            var c = confetti[i];
            c.life += dt;
            c.vy += 0.0016 * dt;
            c.x += c.vx * dt;
            c.y += c.vy * dt;
            c.rot += c.vr * dt;
            var lifeT = c.life / c.ms;
            var fa = lifeT > 0.75 ? Math.max(0, 1 - (lifeT - 0.75) / 0.25) : 1;
            cx2.save();
            cx2.translate(c.x, c.y);
            cx2.rotate(c.rot);
            cx2.globalAlpha = fa;
            cx2.fillStyle = c.color;
            cx2.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
            cx2.restore();
            if (lifeT >= 1) confetti.splice(i, 1);
        }

        /* falling stamps */
        for (i = stamps.length - 1; i >= 0; i--) {
            var s = stamps[i];
            s.life += dt;
            var st = Math.min(1, s.life / 520);
            var sp = 1 - Math.pow(1 - st, 3);
            var scale = 1.9 - 0.9 * sp;
            cx2.save();
            cx2.translate(s.x, s.y);
            cx2.rotate(s.rot + (1 - sp) * -0.12);
            cx2.scale(scale, scale);
            cx2.globalAlpha = Math.min(1, st * 2.2);
            cx2.strokeStyle = "rgba(49,82,106,.92)";
            cx2.lineWidth = 2;
            cx2.strokeRect(-s.w / 2, -s.h / 2, s.w, s.h);
            cx2.font = "700 " + s.font + "px 'Segoe UI', system-ui, sans-serif";
            cx2.textAlign = "center";
            cx2.textBaseline = "middle";
            cx2.fillStyle = "rgba(49,82,106,.96)";
            cx2.fillText(s.text, 0, 1);
            cx2.restore();
            if (s.life > s.ms) stamps.splice(i, 1);
        }

        if (!stopped()) rafId = requestAnimationFrame(loop);
    }

    /* ------------------------------ счётчик ------------------------------ */

    function xpNode() {
        return document.getElementById("u2-xp") || document.getElementById("ui-total-xp");
    }

    function xpTarget() {
        var node = xpNode();
        var rect = node && node.getBoundingClientRect ? node.getBoundingClientRect() : null;
        if (rect && rect.width > 0) {
            return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, node: node };
        }
        /* Шапка не отрисована — летим в правый верхний угол. */
        return { x: window.innerWidth - 56, y: 54, node: node };
    }

    var pulseTimer = 0;

    function counterPulse(amount) {
        var target = xpTarget();
        var node = target.node;
        if (!node) return;
        try {
            node.classList.remove("juice-pop");
            void node.offsetWidth;
            node.classList.add("juice-pop");
            clearTimeout(pulseTimer);
            pulseTimer = setTimeout(function () { node.classList.remove("juice-pop"); }, 700);
        } catch (e) { }

        /* Накрутка цифр: читаем актуальное значение и догоняем его от
           «старое − прибавка». renderHeader к этому моменту уже записал
           новое число, поэтому стартуем от него. */
        var finalText = (node.textContent || "").replace(/\s/g, "");
        var finalNum = parseInt(finalText.replace(/[^\d]/g, ""), 10);
        if (!isFinite(finalNum) || finalNum <= 0) return;
        var add = Math.max(0, Math.round(amount || 0));
        if (!add) return;
        var from = Math.max(0, finalNum - add);
        var start = performance.now();
        var ms = 620;
        function frame(now) {
            var t = Math.min(1, (now - start) / ms);
            var v = Math.round(from + (finalNum - from) * easeOutCubic(t));
            try { node.textContent = v.toLocaleString("ru-RU"); } catch (e) { node.textContent = String(v); }
            if (t < 1) requestAnimationFrame(frame);
            else { try { node.textContent = finalNum.toLocaleString("ru-RU"); } catch (e) { } }
        }
        requestAnimationFrame(frame);
    }

    /* --------------------------- публичный XP ---------------------------- */

    var lastPointer = { x: 0, y: 0, t: 0 };

    document.addEventListener("pointerdown", function (e) {
        lastPointer = { x: e.clientX, y: e.clientY, t: Date.now() };
    }, true);

    Juice.triggerXpFly = function (originX, originY, amount) {
        ensureStyle();
        ensureCanvas();
        resize();
        var x0 = (typeof originX === "number" && isFinite(originX)) ? originX : lastPointer.x;
        var y0 = (typeof originY === "number" && isFinite(originY)) ? originY : lastPointer.y;
        if (!x0 && !y0) { x0 = cw / 2; y0 = ch * 0.66; }
        var target = xpTarget();
        var amountNum = Math.max(0, Math.round(Number(amount) || 0));

        /* золотой ripple на месте нажатия */
        rings.push({ x: x0, y: y0, from: 6, to: 74, ms: 460, life: 0, alpha: 0.7, width: 1.4, fill: true });

        /* карточка под пальцем коротко вспыхивает */
        try {
            var el = document.elementFromPoint(x0, y0);
            var card = el && el.closest ? (el.closest(".quest-row,.card,.course-card,.rel-task,.ar2-card,.bk-card,.tq-card,.task-row") || el) : null;
            if (card && card.classList) {
                card.classList.remove("juice-glow");
                void card.offsetWidth;
                card.classList.add("juice-glow");
                setTimeout(function () { card.classList.remove("juice-glow"); }, 950);
            }
        } catch (e) { }

        var count = reduceMotion ? 6 : (10 + Math.floor(Math.random() * 5));
        var perLand = 0;
        for (var i = 0; i < count; i++) {
            var ang = Math.random() * Math.PI * 2;
            var spread = 26 + Math.random() * 52;
            var cx = x0 + Math.cos(ang) * spread;
            var cy = y0 + Math.sin(ang) * spread - 18;
            particles.push({
                x0: x0 + (Math.random() - 0.5) * 14,
                y0: y0 + (Math.random() - 0.5) * 14,
                cx: cx,
                cy: cy,
                x1: target.x + (Math.random() - 0.5) * 10,
                y1: target.y + (Math.random() - 0.5) * 8,
                size: 1.6 + Math.random() * 2.4,
                life: 0,
                ms: 620 + Math.random() * 220,
                onLand: function () {
                    perLand++;
                    if (perLand % 4 === 1) JuvenileTick(Math.min(perLand, 10));
                }
            });
        }

        /* прилёт: пружина счётчика и накрутка цифр */
        var landMs = 900;
        setTimeout(function () {
            counterPulse(amountNum);
            hapticImpact("light");
        }, landMs);
        kick();
    };

    function JuvenileTick(i) { Juice.xpTick(i - 1); }

    /* ------------------------------ стрик -------------------------------- */

    var streakSeen = null;
    try { streakSeen = JSON.parse(localStorage.getItem(STREAK_SEEN_KEY) || "null"); } catch (e) { }

    function todayIso() {
        var d = new Date();
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }

    Juice.triggerStreakUp = function (newStreak, prevStreak) {
        ensureStyle();
        ensureCanvas();
        resize();
        var next = Math.max(1, Math.round(Number(newStreak) || 0));
        var prev = Math.max(0, Math.round(Number(prevStreak) || next - 1));
        Juice.streakImpact();

        var layer = document.createElement("div");
        layer.id = "juice-streak";
        layer.innerHTML =
            '<div class="js-dim"></div>' +
            '<div class="js-card">' +
            '  <div class="js-cap">серия дней</div>' +
            '  <div class="js-num" data-js-num>' + prev + '</div>' +
            '  <div class="js-sub">' + (prev > 0 ? "было" : "старт") + '</div>' +
            '</div>';
        document.body.appendChild(layer);
        requestAnimationFrame(function () { layer.classList.add("on"); });

        var num = layer.querySelector("[data-js-num]");
        var cap = layer.querySelector(".js-cap");
        var sub = layer.querySelector(".js-sub");

        /* ударная волна из центра + восходящие искры */
        var cxx = window.innerWidth / 2;
        var cyy = window.innerHeight / 2;
        rings.push({ x: cxx, y: cyy, from: 20, to: Math.max(cw, ch) * 0.72, ms: 720, life: 0, alpha: 0.8, width: 2 });
        for (var i = 0; i < 26; i++) {
            confetti.push({
                x: cxx + (Math.random() - 0.5) * cw * 0.5,
                y: cyy + (Math.random() - 0.5) * 60,
                vx: (Math.random() - 0.5) * 0.12,
                vy: -0.18 - Math.random() * 0.22,
                w: 1.6 + Math.random() * 2.4,
                h: 5 + Math.random() * 9,
                rot: Math.random() * Math.PI,
                vr: (Math.random() - 0.5) * 0.006,
                color: Math.random() < 0.5 ? "rgba(49,82,106,.92)" : "rgba(49,82,106,.8)",
                life: 0,
                ms: 900 + Math.random() * 500
            });
        }
        kick();

        /* старая цифра уходит вниз, новая вылетает сверху */
        setTimeout(function () {
            if (!num) return;
            num.style.transition = "transform .3s cubic-bezier(.5,0,.75,0), opacity .26s ease";
            num.style.transform = "translateY(46px) scale(.86)";
            num.style.opacity = "0";
            setTimeout(function () {
                num.textContent = String(next);
                if (cap) cap.textContent = "серия выросла";
                if (sub) sub.textContent = prev > 0 ? "новый день подряд" : "поехали";
                num.style.transition = "transform .5s cubic-bezier(.18,1.6,.36,1), opacity .2s ease";
                num.style.transform = "translateY(-54px) scale(.9)";
                void num.offsetWidth;
                num.style.transform = "translateY(0) scale(1)";
                num.style.opacity = "1";
                rings.push({ x: cxx, y: cyy, from: 30, to: 240, ms: 620, life: 0, alpha: 0.9, width: 2.4, fill: true });
                kick();
            }, 320);
        }, 620);

        /* сворачиваемся и «улетаем» к индикатору серии */
        setTimeout(function () {
            var anchor = document.getElementById("ui-streak") || document.querySelector("[data-juice-streak]");
            var card = layer.querySelector(".js-card");
            if (card && anchor) {
                var a = anchor.getBoundingClientRect();
                var c = card.getBoundingClientRect();
                var dx = (a.left + a.width / 2) - (c.left + c.width / 2);
                var dy = (a.top + a.height / 2) - (c.top + c.height / 2);
                card.style.transition = "transform .55s cubic-bezier(.4,0,.2,1), opacity .5s ease";
                card.style.transformOrigin = "center";
                card.style.transform = "translate(" + dx + "px," + dy + "px) scale(.12)";
                card.style.opacity = "0";
            }
            layer.classList.remove("on");
            setTimeout(function () { if (layer.parentNode) layer.parentNode.removeChild(layer); }, 700);
        }, 1850);
    };

    /* Проверка при входе: серия выросла с прошлого визита (раз в сутки). */
    Juice.checkStreakOnBoot = function (streak) {
        var value = Math.max(0, Math.round(Number(streak) || 0));
        if (!value) return false;
        var today = todayIso();
        if (streakSeen && streakSeen.date === today) return false;
        var prev = streakSeen ? Number(streakSeen.streak) || 0 : 0;
        try { localStorage.setItem(STREAK_SEEN_KEY, JSON.stringify({ date: today, streak: value })); } catch (e) { }
        if (streakSeen === null) return false; /* первый запуск — не хвастаемся */
        if (value > prev) {
            var delay = 900;
            setTimeout(function () { Juice.triggerStreakUp(value, prev); }, delay);
            return true;
        }
        return false;
    };

    /* ----------------------------- уровень ------------------------------- */

    var levelLayer = null;

    Juice.triggerLevelUp = function (newLevel, unlockedText) {
        ensureStyle();
        ensureCanvas();
        resize();
        Juice.levelUpBlast();

        try {
            document.body.classList.remove("juice-shake");
            void document.body.offsetWidth;
            document.body.classList.add("juice-shake");
            setTimeout(function () { document.body.classList.remove("juice-shake"); }, 300);
        } catch (e) { }

        var cxx = window.innerWidth / 2;
        var cyy = window.innerHeight * 0.46;
        rings.push({ x: cxx, y: cyy, from: 24, to: Math.max(cw, ch) * 0.6, ms: 760, life: 0, alpha: 0.85, width: 2.2 });
        rings.push({ x: cxx, y: cyy, from: 12, to: 200, ms: 520, life: 0, alpha: 0.6, width: 1.2, fill: true });

        var palette = [GOLD, GOLD_HI, CHAMPAGNE, GRAPHITE];
        var n = reduceMotion ? 28 : 90;
        for (var i = 0; i < n; i++) {
            var ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.15;
            var speed = 0.16 + Math.random() * 0.34;
            confetti.push({
                x: cxx + (Math.random() - 0.5) * 40,
                y: cyy + (Math.random() - 0.5) * 20,
                vx: Math.cos(ang) * speed,
                vy: Math.sin(ang) * speed - 0.05,
                w: 2 + Math.random() * 4,
                h: 4 + Math.random() * 9,
                rot: Math.random() * Math.PI,
                vr: (Math.random() - 0.5) * 0.01,
                color: palette[i % palette.length],
                life: 0,
                ms: 1100 + Math.random() * 700
            });
        }
        kick();

        if (levelLayer && levelLayer.parentNode) levelLayer.parentNode.removeChild(levelLayer);
        levelLayer = document.createElement("div");
        levelLayer.id = "juice-level";
        levelLayer.innerHTML =
            '<div class="jl-card">' +
            '  <div class="jl-kicker">уровень повышен</div>' +
            '  <div class="jl-lvl">' + Math.max(1, Math.round(Number(newLevel) || 1)) + '</div>' +
            '  <div class="jl-cap">НОВЫЙ УРОВЕНЬ</div>' +
            (unlockedText ? '  <div class="jl-unlock">' + unlockedText + '</div>' : '') +
            '  <button type="button" class="jl-btn" data-jl-close>Продолжить</button>' +
            '</div>';
        document.body.appendChild(levelLayer);
        requestAnimationFrame(function () { levelLayer.classList.add("on"); });

        function close() {
            if (!levelLayer) return;
            levelLayer.classList.remove("on");
            var node = levelLayer;
            levelLayer = null;
            setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 320);
        }
        levelLayer.querySelector("[data-jl-close]").onclick = function () {
            close();
            try { Juice.light(); } catch (e) { }
        };
        levelLayer.addEventListener("click", function (e) { if (e.target === levelLayer) close(); });
        setTimeout(close, 6000);
    };

    /* ------------------------- день и штампы ----------------------------- */

    Juice.triggerDayComplete = function () {
        ensureStyle();
        ensureCanvas();
        resize();
        Juice.streakImpact();
        var selectors = ".quest-row,.tq-card,.task-row,.hx-task,.day-task,.ar2-card";
        var nodes = [];
        try { nodes = Array.prototype.slice.call(document.querySelectorAll(selectors)); } catch (e) { }
        nodes.forEach(function (node, i) {
            setTimeout(function () {
                node.classList.remove("juice-shimmer");
                void node.offsetWidth;
                node.classList.add("juice-shimmer");
                setTimeout(function () { node.classList.remove("juice-shimmer"); }, 1700);
            }, i * 70);
        });
        waves.push({ y: ch * 0.72, dy: -ch * 0.5, ms: 900, life: 0 });
        rings.push({ x: cw / 2, y: ch * 0.5, from: 40, to: Math.max(cw, ch) * 0.7, ms: 900, life: 0, alpha: 0.55, width: 1.6 });
        kick();
    };

    Juice.triggerStamp = function (text, target) {
        ensureStyle();
        ensureCanvas();
        resize();
        var label = text == null ? "ЗАКРЫТО" : String(text);
        /* Штамп «неверно»/«заблокировано» — это ошибка, а не успех. */
        if (/НЕВЕР|ОШИБ|ПРОВАЛ|ЗАБЛОК|НЕЛЬЗЯ/i.test(label)) Juice.error();
        else Juice.light();
        var rect = null;
        try {
            var node = target && target.getBoundingClientRect ? target : null;
            if (!node) node = document.querySelector(".course-card.is-done,.bk-card.is-done,#view-books .bk-shelf");
            rect = node ? node.getBoundingClientRect() : null;
        } catch (e) { }
        var cxx = rect ? rect.left + rect.width / 2 : cw / 2;
        var cyy = rect ? rect.top + rect.height * 0.42 : ch * 0.42;
        stamps.push({
            x: cxx,
            y: cyy,
            text: String(text || "ЗАКРЫТО").toUpperCase(),
            rot: -0.07,
            w: rect ? Math.min(rect.width - 26, 240) : 190,
            h: 56,
            font: 20,
            life: 0,
            ms: 1500
        });
        kick();
        if (rect && target && target.classList) {
            target.classList.remove("juice-glow");
            void target.offsetWidth;
            target.classList.add("juice-glow");
            setTimeout(function () { target.classList.remove("juice-glow"); }, 900);
        }
    };

    /* --------------------- наблюдатель за XP и уровнем ------------------- */

    Juice.observeProgress = function (prevTotal, total, prevLevel, level) {
        var t = Math.round(Number(total) || 0);
        var pt = prevTotal == null ? null : Math.round(Number(prevTotal) || 0);
        var lv = Math.round(Number(level) || 1);
        var plv = prevLevel == null ? null : Math.round(Number(prevLevel) || 1);
        if (pt === null || t <= pt) return;

        var gain = t - pt;
        /* полёт XP от последнего нажатия (карточки задач/модулей) */
        var fresh = Date.now() - lastPointer.t < 2200;
        if (fresh) {
            Juice.triggerXpFly(lastPointer.x, lastPointer.y, gain);
        } else {
            counterPulse(gain);
            hapticImpact("light");
        }

        if (plv !== null && lv > plv) {
            setTimeout(function () { Juice.triggerLevelUp(lv); }, 620);
        }
    };

    Juice._debug = {
        particles: function () { return particles.length; },
        confetti: function () { return confetti.length; },
        canvas: function () { return !!canvas; }
    };

    /* --------------------------- инициализация --------------------------- */

    /* Музыка регистрируется «мягко»: music.js может быть подключён как до,
       так и после juice.js. Никаких жёстких зависимостей. */
    function bindMusicBridge() {
        if (window.Music) {
            Juice.attachMusic(window.Music);
            return;
        }
        document.addEventListener("music:ready", function () {
            if (window.Music) Juice.attachMusic(window.Music);
        });
        document.addEventListener("DOMContentLoaded", function () {
            if (window.Music) Juice.attachMusic(window.Music);
            syncSoundButtonUI();
        }, { once: true });
        window.addEventListener("load", function () {
            if (window.Music) Juice.attachMusic(window.Music);
            syncSoundButtonUI();
        }, { once: true });
    }

    document.addEventListener("juice:error", function () {
        try { Juice.error(); } catch (e) { }
    });

    var booted = false;

    function init() {
        if (booted) return;
        booted = true;
        preloadSounds();
        if (!document.body) {
            document.addEventListener("DOMContentLoaded", function () {
                ensureStyle();
                ensureCanvas();
                demoIfRequested();
                syncSoundButtonUI();
            }, { once: true });
            return;
        }
        ensureStyle();
        ensureCanvas();
        demoIfRequested();
        syncSoundButtonUI();
    }

    function demoIfRequested() {
        try {
            var q = new URLSearchParams(location.search);
            var demo = q.get("juice");
            if (demo) {
                setTimeout(function () {
                    if (demo === "level") Juice.triggerLevelUp(5, "Открыт раздел «Граф мыслей»");
                    else if (demo === "streak") Juice.triggerStreakUp(12, 11);
                    else if (demo === "day") Juice.triggerDayComplete();
                    else if (demo === "stamp") Juice.triggerStamp("ЗАКРЫТО");
                    else Juice.triggerXpFly(window.innerWidth * 0.5, window.innerHeight * 0.62, 25);
                }, 2600);
            }
        } catch (e) { }
    }

    window.Juice = Juice;
    window.JuiceEngine = Juice;
    window.EffectsProvider = Juice;

    bindMusicBridge();
    init();
})();
