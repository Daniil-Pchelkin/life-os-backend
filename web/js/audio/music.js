/* =========================================================================
   MUSIC — фоновая музыка Synapse («Sweet Dreams», assets/audio/bgm.mp3).

   Что даёт:
     * зацикленный трек, громкость 0.22, плавный fade-in/out 1.5 с;
     * запуск после первого пользовательского жеста (автоплей в браузере и
       Telegram Mini App без жеста запрещён);
     * пауза при document.hidden и продолжение при возврате на вкладку;
     * публичный API: Music.start() / stop() / toggle() / isOn();
     * состояние музыки в localStorage "synapse_music_v1";
     * мягкая интеграция с Juice: если window.Juice уже есть, вызывается
       Juice.attachMusic(Music); событие "music:ready" ловит обратный порядок
       подключения скриптов. Кнопка звука в шапке (Juice.toggleSound) глушит
       и эффекты, и музыку через Music.setMaster().

   Модуль самодостаточный: подключается тегом <script>, ничего не ломает.
   ========================================================================= */
(function () {
    "use strict";

    var MUSIC_KEY = "synapse_music_v1";
    var TRACK_FILE = "bgm.mp3";
    var VOLUME = 0.22;
    var FADE_MS = 1500;
    var FADE_TICK = 40;

    /* Повторное подключение не создаёт второй трек. */
    if (window.Music && typeof window.Music.start === "function") return;

    var DIR = "assets/audio/";
    try {
        var selfSrc = (document.currentScript && document.currentScript.src) || "";
        var baseMatch = selfSrc.match(/^(.*?)\/js\/audio\/[^\/]+\.js(?:[?#].*)?$/);
        if (baseMatch) DIR = baseMatch[1] + "/assets/audio/";
    } catch (eBase) { }

    var prefOn = true;
    try {
        var stored = localStorage.getItem(MUSIC_KEY);
        prefOn = stored === null ? true : stored === "1";
    } catch (e) { }

    var audioEl = null;
    var gestureDone = false;
    var masterOn = true;
    var fadeTimer = 0;
    var fadeDone = null;

    /* ------------------------------- трек -------------------------------- */

    function ensureAudio() {
        if (audioEl) return audioEl;
        try {
            audioEl = new Audio();
            audioEl.preload = "none";
            audioEl.src = DIR + TRACK_FILE;
            audioEl.loop = true;
            audioEl.volume = 0;
            try { audioEl.setAttribute("playsinline", ""); } catch (e0) { }
            try { audioEl.setAttribute("aria-hidden", "true"); } catch (e1) { }
        } catch (e3) { audioEl = null; }
        return audioEl;
    }

    function isPlaying() {
        return !!(audioEl && !audioEl.paused);
    }

    /* ------------------------------- fade -------------------------------- */

    function cancelFade() {
        if (fadeTimer) {
            try { clearInterval(fadeTimer); } catch (e) { }
            fadeTimer = 0;
        }
        fadeDone = null;
    }

    function setVolume(v) {
        var el = ensureAudio();
        if (!el) return 0;
        v = Number(v);
        if (!isFinite(v)) v = 0;
        v = Math.max(0, Math.min(1, v));
        try { el.volume = v; } catch (e) { }
        return v;
    }

    function fadeTo(target, ms, done) {
        var el = ensureAudio();
        if (!el) { if (done) done(); return; }
        cancelFade();
        target = Math.max(0, Math.min(1, Number(target) || 0));
        var dur = Math.max(0, Number(ms) || 0);
        var from = Number(el.volume) || 0;
        if (!dur) {
            setVolume(target);
            if (done) done();
            return;
        }
        var t0 = Date.now();
        fadeDone = done || null;
        fadeTimer = setInterval(function () {
            var k = Math.min(1, (Date.now() - t0) / dur);
            var v = from + (target - from) * k;
            setVolume(v);
            if (k >= 1) {
                var cb = fadeDone;
                cancelFade();
                if (cb) cb();
            }
        }, FADE_TICK);
    }

    /* --------------------------- состояние ------------------------------- */

    function persist() {
        try { localStorage.setItem(MUSIC_KEY, prefOn ? "1" : "0"); } catch (e) { }
    }

    function shouldPlay() {
        return !!(prefOn && masterOn && gestureDone && !document.hidden);
    }

    function dispatchState() {
        try {
            document.dispatchEvent(new CustomEvent("music:state", {
                detail: { on: prefOn && masterOn, playing: isPlaying() }
            }));
        } catch (e) { }
    }

    function pauseSoft(ms) {
        var el = audioEl;
        if (!el) return;
        if (el.paused) { setVolume(0); return; }
        fadeTo(0, ms == null ? FADE_MS : ms, function () {
            try { el.pause(); } catch (e) { }
            dispatchState();
        });
    }

    function tryPlay() {
        var el = ensureAudio();
        if (!el) return false;
        if (!shouldPlay()) return false;
        if (!el.paused) {
            /* Уже играет — просто выравниваем громкость, без «ямы». */
            if (el.volume < VOLUME - 0.005) fadeTo(VOLUME, 400);
            return true;
        }
        try {
            if (el.volume > VOLUME) setVolume(VOLUME);
        } catch (e0) { }
        try {
            el.volume = 0;
            var p = el.play();
            if (p && p.then) {
                p.then(function () {
                    fadeTo(VOLUME, FADE_MS);
                    dispatchState();
                }).catch(function () {
                    /* Автоплей ещё заблокирован — ждём следующий жест. */
                    dispatchState();
                });
            } else {
                fadeTo(VOLUME, FADE_MS);
                dispatchState();
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    function onAnyGesture() {
        gestureDone = true;
        if (shouldPlay() && !isPlaying()) tryPlay();
        else if (shouldPlay() && audioEl && audioEl.volume < VOLUME - 0.005) fadeTo(VOLUME, 400);
    }

    function onVisibility() {
        if (document.hidden) {
            pauseSoft(600);
        } else if (shouldPlay()) {
            tryPlay();
        }
    }

    /* ------------------------------ публичный API ------------------------ */

    function start() {
        prefOn = true;
        persist();
        if (!gestureDone) {
            /* Жест ещё не случился — трек стартует сам при первом касании. */
            dispatchState();
            return false;
        }
        var ok = tryPlay();
        dispatchState();
        return ok;
    }

    function stop() {
        prefOn = false;
        persist();
        pauseSoft(FADE_MS);
        dispatchState();
        return false;
    }

    var Music = {
        start: start,
        stop: stop,
        toggle: function () { return prefOn ? stop() : start(); },
        isOn: function () { return !!(prefOn && masterOn); },
        isPlaying: isPlaying,
        state: function () {
            return { on: !!(prefOn && masterOn), pref: prefOn, master: masterOn, playing: isPlaying(), gesture: gestureDone, src: DIR + TRACK_FILE };
        },
        /* Мастер-выключатель кнопки звука в шапке: не трогает выбор трека,
           только глушит/возвращает его. */
        setMaster: function (on) {
            masterOn = !!on;
            if (!masterOn) {
                pauseSoft(700);
            } else if (shouldPlay()) {
                tryPlay();
            }
            dispatchState();
            return masterOn;
        },
        setVolume: function (v) {
            VOLUME = Math.max(0, Math.min(0.5, Number(v) || 0));
            if (isPlaying()) setVolume(VOLUME);
            return VOLUME;
        },
        audio: function () { return audioEl; }
    };

    /* ---------------------------- регистрация ---------------------------- */

    window.Music = Music;

    /* Первый жест — единственная точка разблокировки аудио. Обработчики не
       снимаем: они же повторяют запуск, если автоплей сначала отклонили. */
    try {
        document.addEventListener("pointerdown", onAnyGesture, true);
        document.addEventListener("keydown", onAnyGesture, true);
        document.addEventListener("touchstart", onAnyGesture, true);
        document.addEventListener("visibilitychange", onVisibility);
    } catch (e) { }

    /* Аудио создаётся лениво: при первом жесте или вызове play(). */

    /* Мягкая регистрация: Juice мог загрузиться раньше music.js. */
    try { document.dispatchEvent(new CustomEvent("music:ready", { detail: { music: Music } })); } catch (e) { }
    if (window.Juice && typeof window.Juice.attachMusic === "function") {
        try { window.Juice.attachMusic(Music); } catch (e) { }
    }

    dispatchState();
})();
