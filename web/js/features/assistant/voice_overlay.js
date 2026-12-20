/* Плавающая кнопка голосового ИИ-чата поверх других приложений (Android).
   JS-мост к нативному плагину VoiceOverlay (Capacitor). */
(function () {
    'use strict';

    var SEQ_KEY = 'synapse_voice_overlay_enabling_v1';
    var busy = false;

    function plugin() {
        try {
            return (window.Capacitor && window.Capacitor.Plugins &&
                window.Capacitor.Plugins.VoiceOverlay) || null;
        } catch (e) {
            return null;
        }
    }

    function toast(msg) {
        try {
            if (typeof window.showToast === 'function') window.showToast(msg);
            else if (window.UI && typeof window.UI.toast === 'function') window.UI.toast(msg);
        } catch (e) { /* noop */ }
    }

    function paint(btn, row, st) {
        if (!btn) return;
        var on = !!(st && st.running);
        btn.innerText = on ? 'ВКЛ' : 'ВЫКЛ';
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (row) row.hidden = !plugin();
    }

    function refresh() {
        var btn = document.getElementById('sw-voice-overlay');
        var row = document.getElementById('row-voice-overlay');
        var p = plugin();
        if (row) row.hidden = !p;
        if (!btn || !p) return;
        try {
            var res = p.getState();
            if (res && typeof res.then === 'function') {
                res.then(function (st) {
                    paint(btn, row, st);
                    return st;
                }).catch(function () { paint(btn, row, { running: false }); });
            } else {
                paint(btn, row, res);
            }
        } catch (e) {
            paint(btn, row, { running: false });
        }
    }

    function requestPermissionAndWait() {
        var p = plugin();
        if (!p) return;
        try {
            window.sessionStorage.setItem(SEQ_KEY, '1');
        } catch (e) { /* noop */ }
        try {
            p.requestOverlayPermission();
        } catch (e) { /* noop */ }
        toast('Включи «Поверх других приложений» и вернись — кнопка включится сама');
    }

    function startOverlay() {
        var p = plugin();
        if (!p || busy) return;
        busy = true;
        var btn = document.getElementById('sw-voice-overlay');
        var row = document.getElementById('row-voice-overlay');
        if (btn) btn.innerText = '…';
        Promise.resolve().then(function () { return p.getState(); }).then(function (st) {
            if (!st.hasMic) {
                busy = false;
                paint(btn, row, st);
                toast('Разреши микрофон в Synapse — настройки → приложения → разрешения');
                return null;
            }
            if (!st.canDraw) {
                requestPermissionAndWait();
                busy = false;
                paint(btn, row, st);
                return null;
            }
            return p.start().then(function () {
                busy = false;
                try { window.sessionStorage.removeItem(SEQ_KEY); } catch (e) { /* noop */ }
                return p.getState();
            }).then(function (st2) {
                paint(btn, row, st2);
                toast('Кнопка включена — работает даже после закрытия Synapse');
            });
        }).catch(function (err) {
            busy = false;
            var msg = err && err.message ? String(err.message) : 'Не удалось включить кнопку';
            if (String(msg).indexOf('OVERLAY_PERMISSION') >= 0) {
                requestPermissionAndWait();
            } else {
                toast(msg);
            }
            refresh();
        });
    }

    function stopOverlay() {
        var p = plugin();
        if (!p || busy) return;
        busy = true;
        Promise.resolve().then(function () { return p.stop(); }).then(function () {
            busy = false;
            try { window.sessionStorage.removeItem(SEQ_KEY); } catch (e) { /* noop */ }
            refresh();
            toast('Плавающая кнопка выключена');
        }).catch(function () {
            busy = false;
            refresh();
        });
    }

    function onToggle() {
        var btn = document.getElementById('sw-voice-overlay');
        var on = !!(btn && btn.getAttribute('aria-pressed') === 'true');
        if (on) stopOverlay();
        else startOverlay();
    }

    function onBack() {
        var pending = null;
        try { pending = window.sessionStorage.getItem(SEQ_KEY); } catch (e) { /* noop */ }
        if (pending !== '1') { refresh(); return; }
        var p = plugin();
        if (!p) return;
        try {
            Promise.resolve(p.getState()).then(function (st) {
                if (st && st.canDraw && st.hasMic && !st.running) return p.start();
                return null;
            }).then(function () {
                try { window.sessionStorage.removeItem(SEQ_KEY); } catch (e) { /* noop */ }
                refresh();
            }).catch(function () { refresh(); });
        } catch (e) { /* noop */ }
    }

    function init() {
        var btn = document.getElementById('sw-voice-overlay');
        var row = document.getElementById('row-voice-overlay');
        var p = plugin();
        if (!p) {
            if (row) row.hidden = true;
            return;
        }
        if (btn && !btn.getAttribute('data-voice-overlay-bound')) {
            btn.setAttribute('data-voice-overlay-bound', '1');
            btn.addEventListener('click', onToggle);
        }
        document.addEventListener('visibilitychange', function () {
            if (!document.hidden) onBack();
        });
        window.addEventListener('focus', onBack);
        refresh();
    }

    window.VoiceOverlayUI = {
        refresh: refresh,
        start: startOverlay,
        stop: stopOverlay
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
