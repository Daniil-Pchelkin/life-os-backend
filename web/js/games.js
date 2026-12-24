/* ============================================================================
   ИГРЫ РАЗУМА — тренировка памяти, внимания и скорости
   ----------------------------------------------------------------------------
   Новый раздел приложения «Игры». Шесть самостоятельных мини-игр:
   Memory Matrix, Phone Number, Name Recall, N-back 2, Perilous Path и
   «Сумка путешественника» (Tidal Treasures).

   Вёрстка: собственные стили с префиксом gm-, токены --u2-*. Модуль
   самодостаточен: не трогает чужие экраны, state и разметку index.html
   (кроме пустого контейнера #view-games). Результаты — localStorage
   so939_games_v1, без отправки на сервер.

   Таймеры безопасны: при уходе с раздела или возврате в меню все
   setTimeout/setInterval очищаются, поздние колбэки сверяют rt.id.
   ========================================================================== */
(function () {
    "use strict";

    if (window.__GAMES_INIT) return;
    window.__GAMES_INIT = true;
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["games"] = true;

    var LS_KEY = "so939_games_v1";
    var root = null;
    var rt = null;
    var timers = [];

    /* Уровни сложности: время показа, число жизней и нагрузка.
       Базовые таймеры уже увеличены; множитель time делает показ ещё
       комфортнее на лёгком уровне и строже на сложном. */
    var DIFFS = {
        easy: {
            key: "easy", label: "Лёгкий",
            desc: "Больше времени · 4 жизни",
            short: "+70% времени, меньше элементов",
            time: 1.7, lives: 4, targets: -1, items: -1,
            n: 1, total: 12, badge: "лёгкий"
        },
        medium: {
            key: "medium", label: "Средний",
            desc: "Больше времени · 3 жизни",
            short: "+30% времени, привычный темп",
            time: 1.3, lives: 3, targets: 0, items: 0,
            n: 2, total: 14, badge: "средний"
        },
        hard: {
            key: "hard", label: "Сложный",
            desc: "Короткий показ · 2 жизни",
            short: "Мало времени, больше элементов",
            time: 1.0, lives: 2, targets: 1, items: 1,
            n: 3, total: 16, badge: "сложный"
        }
    };
    var DIFF_ORDER = ["easy", "medium", "hard"];

    var GAMES = [
        {
            id: "matrix", title: "Матрица памяти", en: "Memory Matrix",
            tag: "Память", icon: "grid", color: "#a63a24",
            desc: "Запомни, где загорелись клетки, и отметь их по памяти. Поле и число клеток растут."
        },
        {
            id: "phone", title: "Номер телефона", en: "Phone Number",
            tag: "Память", icon: "phone", color: "#426073",
            desc: "Визитка или уведомление банка. Вспомни и введи, что видел — время зависит от сложности."
        },
        {
            id: "names", title: "Имена в лицо", en: "Name Recall",
            tag: "Память", icon: "users", color: "#68546e",
            desc: "Запомни лица и имена, затем правильно сопоставь их."
        },
        {
            id: "nback", title: "N-back", en: "Memory Match",
            tag: "Рабочая память", icon: "layers", color: "#a04336",
            desc: "Идут символы. Совпадает ли текущий с тем, что был N шагов назад? Сложность меняет N.", hard: true
        },
        {
            id: "path", title: "Тропа сквозь мины", en: "Perilous Path",
            tag: "Внимание", icon: "route", color: "#486a53",
            desc: "Запомни, где мины, и проведи безопасный путь от старта к финишу."
        },
        {
            id: "bag", title: "Сумка путешественника", en: "Tidal Treasures",
            tag: "Память", icon: "bag", color: "#a63a24",
            desc: "Предметы в сумке меняются. Запомни, что лежит внутри.", hard: true
        }
    ];

    var NAMES = ["Анна", "Михаил", "Ольга", "Дмитрий", "Елена", "Илья", "Мария", "Артём",
        "София", "Никита", "Ксения", "Павел"];
    var ROLES = ["дизайнер", "врач", "инженер", "преподаватель", "фотограф", "повар",
        "водитель", "архитектор", "редактор", "тренер", "музыкант", "маркетолог"];
    var AV_COLORS = ["#a63a24", "#426073", "#68546e", "#a04336", "#486a53", "#a63a24",
        "#426073", "#a04336", "#486a53", "#a04336", "#426073", "#a63a24"];
    var SKINS = ["#a63a24", "#a63a24", "#b5482e", "#a63a24", "#b5482e", "#a63a24"];
    var HAIRS = ["#e9e2d5", "#e0d7c8", "#e9e2d5", "#7a583a", "#e0d7c8", "#8f3520"];

    var ITEMS = [
        { id: "passport", e: "🛂", n: "Паспорт" },
        { id: "phone", e: "📱", n: "Телефон" },
        { id: "keys", e: "🔑", n: "Ключи" },
        { id: "wallet", e: "👛", n: "Кошелёк" },
        { id: "charger", e: "🔌", n: "Зарядка" },
        { id: "glasses", e: "🕶", n: "Очки" },
        { id: "book", e: "📖", n: "Книга" },
        { id: "water", e: "💧", n: "Вода" },
        { id: "headphones", e: "🎧", n: "Наушники" },
        { id: "map", e: "🗺", n: "Карта" },
        { id: "camera", e: "📷", n: "Камера" },
        { id: "snack", e: "🍫", n: "Шоколад" },
        { id: "umbrella", e: "☂", n: "Зонт" },
        { id: "notebook", e: "📓", n: "Блокнот" }
    ];

    var SYMBOLS = ["◆", "●", "▲", "■", "★", "✚"];

    var S = {
        activeGame: null,
        stats: null,
        diff: "medium"
    };

    /* ------------------------------------------------------------- storage -- */
    function loadStats() {
        var def = { plays: 0, best: {}, diff: "medium" };
        try {
            var raw = localStorage.getItem(LS_KEY);
            if (!raw) return def;
            var o = JSON.parse(raw);
            if (!o || typeof o !== "object") return def;
            var out = {
                plays: Number(o.plays) || 0,
                best: (o.best && typeof o.best === "object") ? o.best : {},
                diff: DIFFS[o.diff] ? o.diff : "medium"
            };
            return out;
        } catch (e) { return def; }
    }

    function saveStats() {
        try { localStorage.setItem(LS_KEY, JSON.stringify(S.stats)); } catch (e) { }
    }

    function bestOf(id, diff) {
        if (!S.stats || !S.stats.best) return {};
        var d = diff || S.diff || "medium";
        var key = id + ":" + d;
        if (S.stats.best[key]) return S.stats.best[key];
        // Старые рекорды (до появления сложности) считаем рекордами
        // среднего уровня — история не теряется.
        if (d === "medium" && S.stats.best[id]) return S.stats.best[id];
        return {};
    }

    function maxBest(id, patch, diff) {
        var d = diff || S.diff || "medium";
        var key = id + ":" + d;
        var b = (S.stats.best && S.stats.best[key]) || {};
        Object.keys(patch).forEach(function (k) {
            var cur = Number(b[k]) || 0;
            var nv = Number(patch[k]) || 0;
            b[k] = Math.max(cur, nv);
        });
        S.stats.best[key] = b;
        saveStats();
        return b;
    }

    function bestLabel(id) {
        var b = bestOf(id);
        if (id === "matrix" || id === "names" || id === "path" || id === "bag") {
            return b.level ? "Рекорд: ур. " + b.level : "Ещё не играл";
        }
        if (id === "phone") {
            return b.round ? "Рекорд: " + b.round + " подряд" : "Ещё не играл";
        }
        if (id === "nback") {
            return b.accuracy ? "Рекорд: " + Math.round(b.accuracy * 100) + "% точности" : "Ещё не играл";
        }
        return "Ещё не играл";
    }

    function curDiff() {
        return DIFFS[S.diff] || DIFFS.medium;
    }

    function diffChip(diff) {
        var d = DIFFS[diff || S.diff] || DIFFS.medium;
        return '<span class="gm-chip gm-chip-amber">' + icon("spark", 13) +
            '<span>' + esc(d.label) + '</span></span>';
    }

    function nbackWord(n) {
        n = Math.abs(Number(n) || 0) % 100;
        if (n === 1) return "шаг";
        if (n >= 2 && n <= 4) return "шага";
        return "шагов";
    }

    /* ------------------------------------------------------------- helpers -- */
    function $(id) { return document.getElementById(id); }

    function esc(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;")
            .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    function shuffle(arr) {
        var a = arr.slice();
        for (var i = a.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var t = a[i]; a[i] = a[j]; a[j] = t;
        }
        return a;
    }

    function pick(arr, n) { return shuffle(arr).slice(0, n); }

    function randInt(n) { return Math.floor(Math.random() * n); }

    function hexToRgba(hex, a) {
        var h = String(hex || "#a63a24").replace("#", "");
        if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
        var r = parseInt(h.slice(0, 2), 16) || 226;
        var g = parseInt(h.slice(2, 4), 16) || 190;
        var b = parseInt(h.slice(4, 6), 16) || 125;
        return "rgba(" + r + "," + g + "," + b + "," + a + ")";
    }

    function clearTimers() {
        for (var i = 0; i < timers.length; i++) {
            try { clearTimeout(timers[i]); } catch (e) { }
        }
        timers = [];
        if (rt && rt._interval) {
            try { clearInterval(rt._interval); } catch (e) { }
            rt._interval = null;
        }
    }

    function later(fn, ms) {
        var id = setTimeout(function () {
            for (var i = 0; i < timers.length; i++) {
                if (timers[i] === id) { timers.splice(i, 1); break; }
            }
            try { fn(); } catch (e) { }
        }, ms);
        timers.push(id);
        return id;
    }

    function updateBar(frac, secs) {
        var fill = $("gm-bar-fill");
        if (fill) fill.style.width = Math.max(0, Math.min(100, frac * 100)) + "%";
        var txt = $("gm-timer-text");
        if (txt) txt.textContent = Math.max(0, Math.ceil(secs)) + " с";
    }

    function startCountdown(ms, onDone) {
        if (!rt) return;
        if (rt._interval) { try { clearInterval(rt._interval); } catch (e) { } rt._interval = null; }
        var mine = rt;
        var tok = (mine._token = (mine._token || 0) + 1);
        var started = Date.now();
        updateBar(1, ms / 1000);
        mine._interval = setInterval(function () {
            if (rt !== mine || mine._token !== tok) {
                try { clearInterval(mine._interval); } catch (e) { }
                mine._interval = null;
                return;
            }
            var left = Math.max(0, ms - (Date.now() - started));
            updateBar(left / ms, left / 1000);
            if (left <= 0) {
                try { clearInterval(mine._interval); } catch (e) { }
                mine._interval = null;
                if (rt === mine) {
                    try { onDone(); } catch (e) { }
                }
            }
        }, 60);
    }

    function timerBox(caption, ms) {
        return '<div class="gm-timer">' +
            '<div class="gm-bar"><i id="gm-bar-fill"></i></div>' +
            '<div class="gm-timer-row"><span id="gm-timer-text">' + Math.ceil(ms / 1000) + ' с</span>' +
            '<span>' + esc(caption) + '</span></div></div>';
    }

    /* --------------------------------------------------------------- icons -- */
    function icon(name, size) {
        var s = size || 20;
        var p = {
            grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.4"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.4"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.4"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.4"/>',
            phone: '<path d="M6.2 3.8h3l1.5 4-2 1.3a12 12 0 0 0 5.9 5.9l1.3-2 4 1.5v3a1.6 1.6 0 0 1-1.8 1.6C10.5 18.6 5.4 13.5 4.6 5.6a1.6 1.6 0 0 1 1.6-1.8z"/>',
            users: '<circle cx="9" cy="8.4" r="3.2"/><path d="M3.6 19.6c.6-3.1 2.8-4.8 5.4-4.8s4.8 1.7 5.4 4.8"/><path d="M15.4 5.8a3 3 0 0 1 0 5.8"/><path d="M16.6 14.9c2 .4 3.4 1.9 3.8 4.7"/>',
            layers: '<path d="m12 4 8 4-8 4-8-4z"/><path d="m4 12 8 4 8-4"/><path d="m4 16 8 4 8-4"/>',
            route: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h4.5a3 3 0 0 0 0-6h-2a3 3 0 0 1 0-6H16"/>',
            bag: '<rect x="4" y="7.5" width="16" height="12" rx="2.4"/><path d="M9 7.5V6a3 3 0 0 1 6 0v1.5"/><path d="M9.5 13h5"/>',
            back: '<path d="m14.5 6-6 6 6 6"/>',
            arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
            play: '<path d="M8 5.5v13l11-6.5z"/>',
            trophy: '<path d="M8 4h8v4a4 4 0 0 1-8 0z"/><path d="M8 6H5v1.5a3 3 0 0 0 3 3"/><path d="M16 6h3v1.5a3 3 0 0 1-3 3"/><path d="M12 12v5"/><path d="M8.5 20h7"/><path d="M10 17h4"/>',
            eye: '<path d="M2.8 12S6 6.2 12 6.2 21.2 12 21.2 12 18 17.8 12 17.8 2.8 12 2.8 12z"/><circle cx="12" cy="12" r="2.6"/>',
            shield: '<path d="M12 3.5 19 6v5.5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z"/><path d="m9 12 2.2 2.2L15.4 10"/>',
            heart: '<path d="M12 20S4.8 15.4 4.8 10.5A4 4 0 0 1 12 7.8a4 4 0 0 1 7.2 2.7C19.2 15.4 12 20 12 20z"/>',
            info: '<circle cx="12" cy="12" r="8.6"/><path d="M12 10.6v5.2"/><circle cx="12" cy="7.6" r="0.8" fill="currentColor" stroke="none"/>',
            spark: '<path d="m12 3 2 5.2 5.2 2-5.2 2-2 5.2-2-5.2-5.2-2 5.2-2z"/><path d="m18.5 15 .9 2.2 2.2.9-2.2.9-.9 2.2-.9-2.2-2.2-.9 2.2-.9z"/>',
            rotate: '<path d="M20 11a8 8 0 1 0-2 6.4"/><path d="M20 5v6h-6"/>',
            check: '<path d="m5 12.5 4.3 4.3L19 7"/>'
        };
        return '<svg class="gm-svg" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" ' +
            'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" ' +
            'stroke-linejoin="round" aria-hidden="true" focusable="false">' + (p[name] || p.spark) + '</svg>';
    }

    /* ----------------------------------------------------------------- css -- */
    function injectStyle() {
        if (!document.head || $("gm-css")) return;
        var css = "" +
            ".gm-root{--gm-amber:var(--u2-amber,#a63a24);--gm-amber-hi:var(--u2-amber-hi,#a63a24);--gm-amber-dim:var(--u2-amber-dim,#8f3520);" +
            "--gm-text:var(--u2-text,#2c2822);--gm-muted:var(--u2-muted,#6b6357);--gm-panel:#f1ebe0;--gm-panel2:#f1ebe0;" +
            "--gm-line:rgba(44,40,34,.08);--gm-line2:rgba(44,40,34,.16);--gm-red:#8c3e34;--gm-green:#3e5e4a;" +
            "--gm-sans:var(--u2-sans,'Segoe UI',system-ui,-apple-system,Roboto,sans-serif);--gm-mono:var(--u2-mono,'JetBrains Mono',ui-monospace,Consolas,monospace);" +
            "font-family:var(--gm-sans);color:var(--gm-text);padding:2px 2px calc(128px + env(safe-area-inset-bottom,0px));max-width:100%;overflow-x:hidden;-webkit-font-smoothing:antialiased;}" +
            ".gm-root *{box-sizing:border-box;}" +
            ".gm-root button{font-family:inherit;-webkit-tap-highlight-color:transparent;}" +
            ".gm-svg{display:block;flex:none;}" +

            /* hub */
            ".gm-hero{position:relative;overflow:hidden;margin:4px 2px 16px;padding:20px 18px 16px;border:1px solid rgba(166,58,36,.2);" +
            "border-radius:22px;background:radial-gradient(130% 120% at 92% -18%,rgba(166,58,36,.2),transparent 58%),linear-gradient(180deg,#e9e2d5,#f1ebe0);" +
            "box-shadow:0 22px 60px rgba(248,244,235,.45),inset 0 1px 0 rgba(28,26,22,.05);}" +
            ".gm-hero-orb{position:absolute;right:-14px;top:-12px;width:132px;height:132px;border-radius:50%;display:flex;align-items:center;justify-content:center;" +
            "color:rgba(166,58,36,.28);background:radial-gradient(circle at 50% 50%,rgba(166,58,36,.16),transparent 68%);pointer-events:none;}" +
            ".gm-kicker{font-family:var(--gm-mono);font-size:8.5px;line-height:1.4;letter-spacing:.16em;text-transform:uppercase;color:var(--gm-amber);}" +
            ".gm-h1{margin:4px 0 0;font-size:32px;line-height:1.05;font-weight:650;letter-spacing:-.03em;color:var(--gm-text);}" +
            ".gm-sub{margin:7px 0 0;font-size:11.5px;line-height:1.5;color:var(--gm-muted);max-width:330px;}" +
            ".gm-hero-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:16px;position:relative;z-index:1;}" +
            ".gm-hero-stats div{padding:9px 10px;border:1px solid var(--gm-line);border-radius:12px;background:rgba(28,26,22,.025);}" +
            ".gm-hero-stats b{display:block;font:600 18px/1 var(--gm-mono);color:var(--gm-amber-hi);letter-spacing:-.02em;}" +
            ".gm-hero-stats span{display:block;margin-top:4px;font-size:9px;line-height:1.25;color:var(--gm-muted);}" +

            ".gm-sec-head{display:flex;align-items:center;justify-content:space-between;margin:0 3px 10px;font-family:var(--gm-mono);font-size:9px;" +
            "letter-spacing:.14em;text-transform:uppercase;color:var(--gm-amber-dim);}" +
            ".gm-diffs{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 2px 16px;}" +
            ".gm-diff-btn{display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-height:82px;padding:11px 10px;border-radius:14px;" +
            "border:1px solid var(--gm-line);background:linear-gradient(160deg,rgba(233,226,213,.96),rgba(241,235,224,.97));color:var(--gm-text);text-align:left;cursor:pointer;" +
            "transition:transform .12s ease,border-color .16s ease,background .16s ease,box-shadow .16s ease;}" +
            ".gm-diff-btn b{font-size:12px;line-height:1.2;font-weight:650;}" +
            ".gm-diff-btn span{font:500 8.5px/1.35 var(--gm-mono);letter-spacing:.02em;color:var(--gm-muted);}" +
            ".gm-diff-btn:active{transform:scale(.98);}" +
            ".gm-diff-btn.is-on{border-color:rgba(166,58,36,.55);background:radial-gradient(120% 120% at 100% 0,rgba(166,58,36,.2),transparent 65%),linear-gradient(160deg,#e9e2d5,#f1ebe0);" +
            "box-shadow:0 8px 24px rgba(248,244,235,.3),inset 0 1px 0 rgba(28,26,22,.05);}" +
            ".gm-diff-btn.is-on b{color:var(--gm-amber-hi);}" +
            ".gm-diff-btn.is-on span{color:var(--gm-amber-dim);}" +
            ".gm-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;}" +
            ".gm-card{position:relative;display:flex;flex-direction:column;align-items:flex-start;min-height:210px;width:100%;padding:13px 12px 11px;" +
            "text-align:left;cursor:pointer;border:1px solid var(--gm-line);border-radius:18px;color:var(--gm-text);overflow:hidden;" +
            "background:radial-gradient(120% 90% at 100% 0,var(--gm-card-glow,rgba(166,58,36,.10)),transparent 62%),linear-gradient(165deg,#e9e2d5,#f1ebe0);" +
            "box-shadow:0 12px 30px rgba(248,244,235,.28),inset 0 1px 0 rgba(28,26,22,.04);" +
            "transition:transform .16s ease,border-color .16s ease,box-shadow .16s ease;}" +
            ".gm-card:hover{border-color:rgba(166,58,36,.32);box-shadow:0 16px 36px rgba(248,244,235,.36);}" +
            ".gm-card:active{transform:scale(.98);}" +
            ".gm-card-top{display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:11px;}" +
            ".gm-card-ico{width:42px;height:42px;border-radius:13px;display:flex;align-items:center;justify-content:center;color:var(--gm-c,var(--gm-amber));" +
            "border:1px solid var(--gm-c-line,rgba(166,58,36,.26));background:var(--gm-c-bg,rgba(166,58,36,.10));}" +
            ".gm-badge{font:600 8px/1 var(--gm-mono);letter-spacing:.08em;text-transform:uppercase;color:#a04336;padding:4px 6px;border-radius:6px;" +
            "border:1px solid rgba(140,62,52,.27);background:rgba(140,62,52,.08);}" +
            ".gm-card-k{font:600 8px/1.3 var(--gm-mono);letter-spacing:.13em;text-transform:uppercase;color:var(--gm-c,var(--gm-amber));}" +
            ".gm-card-name{display:block;width:100%;margin-top:3px;font-size:15px;line-height:1.2;font-weight:650;letter-spacing:-.015em;color:var(--gm-text);}" +
            ".gm-card-en{display:block;width:100%;margin-top:2px;font:500 8.5px/1.3 var(--gm-mono);letter-spacing:.04em;color:var(--gm-amber-dim);}" +
            ".gm-card-desc{display:block;width:100%;margin-top:8px;font-size:10.5px;line-height:1.45;color:var(--gm-muted);flex:1;}" +
            ".gm-card-foot{display:flex;align-items:center;justify-content:space-between;width:100%;margin-top:10px;padding-top:9px;border-top:1px solid var(--gm-line);}" +
            ".gm-card-best{font-size:9.5px;line-height:1.3;color:var(--gm-amber-dim);}" +
            ".gm-card-go{width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:var(--gm-text);" +
            "background:rgba(28,26,22,.05);border:1px solid var(--gm-line);}" +
            ".gm-note{display:flex;gap:7px;align-items:flex-start;margin:14px 4px 0;font-size:10px;line-height:1.5;color:var(--gm-muted);}" +
            ".gm-note .gm-svg{margin-top:1px;color:var(--gm-amber-dim);}" +

            /* game top */
            ".gm-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:2px 2px 10px;}" +
            ".gm-back{display:inline-flex;align-items:center;gap:4px;min-height:34px;padding:0 10px 0 7px;border-radius:10px;border:1px solid var(--gm-line);" +
            "background:rgba(28,26,22,.03);color:var(--gm-text);font-size:11px;cursor:pointer;}" +
            ".gm-back:active{transform:scale(.97);}" +
            ".gm-crumb{font:600 8px/1.3 var(--gm-mono);letter-spacing:.14em;text-transform:uppercase;color:var(--gm-amber-dim);text-align:right;}" +
            ".gm-ghero{display:flex;gap:12px;align-items:flex-start;margin:0 2px 13px;padding:14px 14px 14px;border-radius:18px;border:1px solid var(--gm-line);" +
            "background:radial-gradient(120% 140% at 100% -20%,var(--gm-card-glow,rgba(166,58,36,.10)),transparent 58%),linear-gradient(170deg,#f1ebe0,#f1ebe0);}" +
            ".gm-gicon{flex:none;width:46px;height:46px;border-radius:14px;display:flex;align-items:center;justify-content:center;color:var(--gm-c,var(--gm-amber));" +
            "border:1px solid var(--gm-c-line,rgba(166,58,36,.26));background:var(--gm-c-bg,rgba(166,58,36,.10));}" +
            ".gm-ghero-body{min-width:0;}" +
            ".gm-gh1{font-size:23px;line-height:1.12;margin-top:3px;letter-spacing:-.022em;}" +
            ".gm-ghero .gm-sub{margin-top:5px;font-size:10.5px;}" +

            ".gm-status{display:flex;flex-wrap:wrap;gap:6px;margin:0 2px 10px;}" +
            ".gm-chip{display:inline-flex;align-items:center;gap:5px;min-height:25px;padding:0 8px;border-radius:8px;border:1px solid var(--gm-line);" +
            "background:rgba(28,26,22,.03);font:500 9.5px/1 var(--gm-mono);letter-spacing:.01em;color:var(--gm-muted);white-space:nowrap;}" +
            ".gm-chip-amber{color:var(--gm-amber-hi);border-color:rgba(166,58,36,.24);background:rgba(166,58,36,.08);}" +
            ".gm-chip-good{color:#486a53;border-color:rgba(62,94,74,.28);background:rgba(62,94,74,.10);}" +
            ".gm-chip-bad{color:#a04336;border-color:rgba(140,62,52,.28);background:rgba(140,62,52,.08);}" +

            ".gm-stage{margin:0 2px 12px;padding:14px 13px;border:1px solid var(--gm-line);border-radius:18px;" +
            "background:linear-gradient(180deg,rgba(241,235,224,.96),rgba(241,235,224,.97));box-shadow:0 16px 40px rgba(248,244,235,.28),inset 0 1px 0 rgba(28,26,22,.035);}" +
            ".gm-stage-center{text-align:center;display:flex;flex-direction:column;align-items:center;}" +
            ".gm-instruction{margin:12px 0 0;text-align:center;font-size:11px;line-height:1.45;color:var(--gm-muted);}" +
            ".gm-instruction b{color:var(--gm-amber-hi);font-weight:600;}" +
            ".gm-hint{margin:8px 0 0;font-size:10px;line-height:1.45;color:var(--gm-muted);text-align:center;}" +

            ".gm-timer{margin-top:12px;}" +
            ".gm-bar{height:6px;border-radius:99px;background:rgba(28,26,22,.07);overflow:hidden;box-shadow:inset 0 1px 2px rgba(248,244,235,.4);}" +
            ".gm-bar i{display:block;height:100%;width:100%;border-radius:99px;background:linear-gradient(90deg,#8f3520,var(--gm-amber) 70%,var(--gm-amber-hi));" +
            "box-shadow:0 0 14px rgba(166,58,36,.35);transition:width .08s linear;}" +
            ".gm-timer-row{display:flex;justify-content:space-between;gap:8px;margin-top:6px;font:500 8.5px/1.3 var(--gm-mono);letter-spacing:.06em;text-transform:uppercase;color:var(--gm-muted);}" +
            ".gm-timer-row span:first-child{color:var(--gm-amber-hi);}" +

            /* buttons & inputs */
            ".gm-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 16px;border-radius:12px;" +
            "border:1px solid var(--gm-line2);background:rgba(28,26,22,.035);color:var(--gm-text);font-size:12px;font-weight:500;cursor:pointer;" +
            "transition:transform .12s ease,background .16s ease,border-color .16s ease;text-decoration:none;}" +
            ".gm-btn:hover{background:rgba(166,58,36,.08);border-color:rgba(166,58,36,.3);}" +
            ".gm-btn:active{transform:scale(.975);}" +
            ".gm-btn:disabled{opacity:.42;pointer-events:none;}" +
            ".gm-btn-amber{border-color:rgba(166,58,36,.42);color:#f1ebe0;font-weight:650;" +
            "background:linear-gradient(180deg,var(--gm-amber-hi),var(--gm-amber));box-shadow:0 8px 22px rgba(166,58,36,.18),inset 0 1px 0 rgba(28,26,22,.35);}" +
            ".gm-btn-amber:hover{background:linear-gradient(180deg,#a63a24,#a63a24);}" +
            ".gm-btn-lg{min-height:50px;width:100%;font-size:13px;border-radius:14px;}" +
            ".gm-input{display:block;width:100%;min-height:54px;margin:14px 0 12px;padding:0 12px;border-radius:14px;border:1px solid var(--gm-line2);" +
            "background:#f1ebe0;color:var(--gm-text);font:600 20px/1 var(--gm-mono);letter-spacing:.04em;text-align:center;outline:none;}" +
            ".gm-input:focus{border-color:rgba(166,58,36,.55);box-shadow:0 0 0 3px rgba(166,58,36,.10);}" +
            ".gm-input::placeholder{color:rgba(107,99,87,.6);font-size:14px;letter-spacing:0;}" +

            /* matrix / path board */
            ".gm-board-wrap{display:flex;justify-content:center;}" +
            ".gm-board{display:grid;grid-template-columns:repeat(var(--gm-cols,3),1fr);gap:8px;width:100%;max-width:370px;}" +
            ".gm-cell{position:relative;aspect-ratio:1/1;min-height:42px;border-radius:14px;border:1px solid rgba(44,40,34,.11);" +
            "background:linear-gradient(160deg,#e9e2d5,#f1ebe0);color:var(--gm-text);cursor:pointer;padding:0;font-size:15px;font-weight:650;" +
            "display:flex;align-items:center;justify-content:center;transition:transform .12s ease,background .16s ease,border-color .16s ease,box-shadow .16s ease;}" +
            ".gm-cell:not(:disabled):hover{border-color:rgba(166,58,36,.28);}" +
            ".gm-cell:not(:disabled):active{transform:scale(.95);}" +
            ".gm-cell:disabled{cursor:default;}" +
            ".gm-cell.is-lit{background:radial-gradient(circle at 50% 40%,rgba(166,58,36,.98),rgba(166,58,36,.8) 55%,rgba(143,53,32,.6));" +
            "border-color:rgba(166,58,36,.85);box-shadow:0 0 24px rgba(166,58,36,.48),inset 0 1px 0 rgba(28,26,22,.45);}" +
            ".gm-cell.is-picked{background:linear-gradient(160deg,rgba(166,58,36,.26),rgba(166,58,36,.10));border-color:rgba(166,58,36,.72);" +
            "box-shadow:inset 0 0 0 1px rgba(166,58,36,.3),0 0 16px rgba(166,58,36,.14);}" +
            ".gm-cell.is-correct{background:linear-gradient(160deg,rgba(62,94,74,.26),rgba(62,94,74,.10));border-color:rgba(62,94,74,.6);" +
            "box-shadow:inset 0 0 0 1px rgba(62,94,74,.22);}" +
            ".gm-cell.is-wrong{background:linear-gradient(160deg,rgba(140,62,52,.24),rgba(140,62,52,.08));border-color:rgba(140,62,52,.6);}" +
            ".gm-cell.is-mine{background:linear-gradient(160deg,rgba(140,62,52,.34),rgba(224,215,200,.30));border-color:rgba(140,62,52,.7);color:#a54236;" +
            "box-shadow:0 0 18px rgba(140,62,52,.25);}" +
            ".gm-cell.is-current{border-color:rgba(166,58,36,.9);box-shadow:0 0 0 2px rgba(166,58,36,.32),0 0 22px rgba(166,58,36,.35);color:var(--gm-amber-hi);}" +
            ".gm-cell.is-goal{color:var(--gm-amber);}" +
            ".gm-cell.is-start{color:#486a53;}" +
            ".gm-cell.is-start.is-current{color:var(--gm-amber-hi);}" +

            /* phone */
            ".gm-biz{position:relative;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;min-height:178px;padding:17px 16px 16px;" +
            "border-radius:18px;border:1px solid rgba(66,96,115,.3);" +
            "background:radial-gradient(120% 130% at 100% 0,rgba(66,96,115,.24),transparent 60%),linear-gradient(150deg,#e9e2d5,#f1ebe0);" +
            "box-shadow:0 18px 45px rgba(248,244,235,.36),inset 0 1px 0 rgba(28,26,22,.06);}" +
            ".gm-biz::after{content:'';position:absolute;right:-34px;bottom:-46px;width:150px;height:150px;border-radius:50%;border:1px solid rgba(66,96,115,.16);" +
            "box-shadow:0 0 0 18px rgba(66,96,115,.04),0 0 0 36px rgba(66,96,115,.025);pointer-events:none;}" +
            ".gm-biz-top{display:flex;align-items:center;justify-content:space-between;gap:10px;position:relative;z-index:1;}" +
            ".gm-biz-kicker{font:600 8.5px/1.3 var(--gm-mono);letter-spacing:.16em;text-transform:uppercase;color:#426073;}" +
            ".gm-biz-name{font-size:24px;line-height:1.1;font-weight:650;letter-spacing:-.02em;margin-top:8px;position:relative;z-index:1;}" +
            ".gm-biz-role{margin-top:3px;font-size:10.5px;color:var(--gm-muted);position:relative;z-index:1;}" +
            ".gm-biz-phone{margin-top:14px;font:600 23px/1 var(--gm-mono);letter-spacing:.02em;color:#3b5e75;position:relative;z-index:1;}" +
            ".gm-biz-bank{border-color:rgba(166,58,36,.3);background:radial-gradient(120% 130% at 100% 0,rgba(166,58,36,.2),transparent 60%),linear-gradient(150deg,#e9e2d5,#f1ebe0);}" +
            ".gm-biz-bank .gm-biz-kicker{color:var(--gm-amber);}" +
            ".gm-biz-bankname{font-size:15px;font-weight:600;margin-top:8px;}" +
            ".gm-biz-code-label{margin-top:13px;font:500 9px/1.3 var(--gm-mono);letter-spacing:.1em;text-transform:uppercase;color:var(--gm-muted);}" +
            ".gm-biz-code{margin-top:4px;font:650 34px/1.1 var(--gm-mono);letter-spacing:.16em;color:var(--gm-amber-hi);}" +
            ".gm-biz-foot{margin-top:12px;font-size:9.5px;color:var(--gm-muted);}" +
            ".gm-ask-icon{width:52px;height:52px;border-radius:16px;display:flex;align-items:center;justify-content:center;color:var(--gm-amber);" +
            "border:1px solid rgba(166,58,36,.26);background:rgba(166,58,36,.09);margin-bottom:10px;}" +
            ".gm-ask-title{margin:0;font-size:19px;line-height:1.22;font-weight:650;letter-spacing:-.015em;}" +

            /* answers & options (names / n-back / bag) */
            ".gm-answers{display:grid;grid-template-columns:1fr 1fr;gap:8px;width:100%;margin-top:14px;}" +
            ".gm-answer{min-height:50px;padding:8px 10px;border-radius:12px;border:1px solid var(--gm-line2);background:rgba(28,26,22,.035);" +
            "color:var(--gm-text);font-size:13px;font-weight:500;cursor:pointer;transition:transform .12s ease,background .16s ease,border-color .16s ease;}" +
            ".gm-answer:not(:disabled):active{transform:scale(.97);}" +
            ".gm-answer:disabled{cursor:default;}" +
            ".gm-answer.is-correct{border-color:rgba(62,94,74,.65);background:rgba(62,94,74,.16);color:#464036;}" +
            ".gm-answer.is-wrong{border-color:rgba(140,62,52,.6);background:rgba(140,62,52,.12);color:#a04336;}" +
            ".gm-opt-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px;width:100%;}" +
            ".gm-opt{display:flex;align-items:center;gap:8px;min-height:48px;padding:7px 9px;border-radius:12px;border:1px solid var(--gm-line);" +
            "background:rgba(28,26,22,.03);color:var(--gm-text);font-size:11px;font-weight:500;text-align:left;cursor:pointer;transition:border-color .15s,background .15s,transform .12s;}" +
            ".gm-opt:not(:disabled):active{transform:scale(.97);}" +
            ".gm-opt:disabled{cursor:default;}" +
            ".gm-opt .gm-opt-e{font-size:19px;line-height:1;flex:none;}" +
            ".gm-opt .gm-opt-n{min-width:0;line-height:1.25;}" +
            ".gm-opt.is-on{border-color:rgba(166,58,36,.6);background:rgba(166,58,36,.14);}" +
            ".gm-opt.is-correct{border-color:rgba(62,94,74,.6);background:rgba(62,94,74,.14);}" +
            ".gm-opt.is-wrong{border-color:rgba(140,62,52,.6);background:rgba(140,62,52,.12);}" +
            ".gm-check-row{display:flex;flex-direction:column;gap:8px;margin-top:12px;width:100%;}" +

            /* names */
            ".gm-people{display:grid;grid-template-columns:1fr 1fr;gap:9px;width:100%;margin-top:12px;}" +
            ".gm-person{display:flex;align-items:center;gap:9px;padding:9px;border-radius:14px;border:1px solid var(--gm-line);" +
            "background:linear-gradient(160deg,rgba(233,226,213,.92),rgba(241,235,224,.94));text-align:left;min-width:0;}" +
            ".gm-person .gm-av{flex:none;width:44px;height:44px;border-radius:13px;display:block;}" +
            ".gm-person-name{min-width:0;font-size:12.5px;line-height:1.2;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block;width:100%;}" +
            ".gm-person-sub{display:block;margin-top:2px;font-size:8.5px;line-height:1.3;color:var(--gm-muted);}" +
            ".gm-quiz{display:flex;flex-direction:column;align-items:center;width:100%;}" +
            ".gm-quiz-avatar{width:96px;height:96px;border-radius:24px;padding:4px;border:1px solid rgba(166,58,36,.3);background:rgba(166,58,36,.06);margin-bottom:11px;}" +
            ".gm-quiz-avatar .gm-av{width:100%;height:100%;border-radius:19px;display:block;}" +
            ".gm-quiz-q{margin:0;font-size:19px;line-height:1.22;font-weight:650;letter-spacing:-.015em;text-align:center;}" +
            ".gm-nb-symbol{width:128px;height:128px;border-radius:30px;margin:14px auto 12px;display:flex;align-items:center;justify-content:center;" +
            "font-size:64px;line-height:1;color:var(--gm-amber-hi);border:1px solid rgba(166,58,36,.3);" +
            "background:radial-gradient(circle at 50% 40%,rgba(166,58,36,.2),rgba(166,58,36,.04) 70%);" +
            "box-shadow:0 0 42px rgba(166,58,36,.14),inset 0 1px 0 rgba(28,26,22,.08);}" +
            ".gm-nb-q{font-size:16px;margin-bottom:0;}" +
            ".gm-progress{margin-top:12px;width:100%;}" +
            ".gm-progress .gm-bar i{transition:width .25s ease;}" +

            /* bag */
            ".gm-bag-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;width:100%;margin-top:12px;}" +
            ".gm-bag-item{display:flex;align-items:center;gap:9px;min-height:54px;padding:8px 10px;border-radius:13px;border:1px solid var(--gm-line);" +
            "background:linear-gradient(160deg,rgba(233,226,213,.92),rgba(241,235,224,.94));}" +
            ".gm-bag-item .gm-bag-e{font-size:22px;line-height:1;flex:none;}" +
            ".gm-bag-item .gm-bag-n{font-size:11.5px;line-height:1.2;font-weight:500;}" +
            ".gm-bag-note{margin:8px 0 0;font-size:9.5px;line-height:1.4;color:var(--gm-amber-dim);text-align:center;font-family:var(--gm-mono);letter-spacing:.04em;}" +

            /* result */
            ".gm-result{margin:12px 2px 0;padding:18px 13px 16px;border-radius:18px;text-align:center;border:1px solid rgba(166,58,36,.18);" +
            "background:radial-gradient(120% 100% at 50% 0,rgba(166,58,36,.1),transparent 62%),linear-gradient(180deg,#f1ebe0,#f1ebe0);}" +
            ".gm-result-ico{width:50px;height:50px;margin:0 auto 9px;border-radius:16px;display:flex;align-items:center;justify-content:center;color:var(--gm-amber-hi);" +
            "border:1px solid rgba(166,58,36,.32);background:rgba(166,58,36,.12);}" +
            ".gm-result h2{margin:0;font-size:21px;line-height:1.15;font-weight:650;letter-spacing:-.02em;}" +
            ".gm-result .gm-sub{margin:6px auto 0;max-width:300px;}" +
            ".gm-result-score{margin-top:10px;font:600 38px/1 var(--gm-mono);letter-spacing:-.03em;color:var(--gm-amber-hi);}" +
            ".gm-result-lines{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-top:10px;}" +
            ".gm-actions{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:14px;}" +
            ".gm-actions .gm-btn{min-width:128px;flex:1 1 auto;max-width:220px;}" +

            "@media (max-width:374px){" +
            ".gm-h1{font-size:28px;}.gm-grid{gap:8px;}.gm-card{padding:11px 10px 10px;min-height:196px;}.gm-card-name{font-size:14px;}" +
            ".gm-biz-phone{font-size:20px;}.gm-board{gap:6px;}.gm-gh1{font-size:21px;}" +
            "}" +
            "@media (prefers-reduced-motion: reduce){" +
            ".gm-card,.gm-btn,.gm-cell,.gm-opt,.gm-answer,.gm-bar i{transition:none!important;animation:none!important;}" +
            "}";
        /* -- editorial pass: игры (полевая редакция) -- */
        css += [
            "/* —— полевая редакция: игры —— */",
            ".gm-root{--gm-amber:#b8472a;--gm-amber-hi:#8f3520;--gm-amber-dim:#8f3520;--gm-text:#1e1b16;--gm-muted:#6f6759;--gm-panel:#faf7ef;--gm-panel2:#efe7d9;--gm-line:rgba(30,27,22,.26);--gm-line2:rgba(30,27,22,.38);--gm-red:#8f3520;--gm-green:#496348;--gm-sans:'Golos Text',system-ui,sans-serif;--gm-mono:'JetBrains Mono',ui-monospace,monospace;}",
            ".gm-root .gm-hero{position:relative;overflow:hidden;margin:2px 2px 16px;padding:16px 16px 14px;border:1px solid rgba(30,27,22,.32);border-top:3px solid var(--ink);border-radius:3px;background:var(--paper-card,#faf7ef);background-image:none;box-shadow:none;}",
            ".gm-root .gm-hero-orb{display:none;}",
            ".gm-root .gm-kicker{font:600 8px/1.4 var(--gm-mono);letter-spacing:.16em;text-transform:uppercase;color:var(--accent-dark);}",
            ".gm-root .gm-h1{margin:6px 0 0;font-size:32px;line-height:1.04;font-weight:600!important;letter-spacing:-.022em;color:var(--ink)!important;}",
            ".gm-root .gm-sub{margin:7px 0 0;font-size:11.5px;line-height:1.55;color:var(--ink-soft,#443e35);max-width:340px;}",
            ".gm-root .gm-hero-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:0;margin-top:14px;border-top:1px solid rgba(30,27,22,.36);border-bottom:1px solid rgba(30,27,22,.36);}",
            ".gm-root .gm-hero-stats div{padding:8px 9px;border:0;border-right:1px solid rgba(30,27,22,.22);border-radius:0;background:transparent;}",
            ".gm-root .gm-hero-stats div:first-child{padding-left:0;}",
            ".gm-root .gm-hero-stats div:last-child{border-right:0;}",
            ".gm-root .gm-hero-stats b{display:block;font:600 18px/1 var(--gm-mono);color:var(--accent-dark);letter-spacing:-.02em;}",
            ".gm-root .gm-hero-stats span{display:block;margin-top:4px;font-size:9px;line-height:1.3;color:var(--ink-muted);}",
            ".gm-root .gm-sec-head{margin:0 2px 9px;font:600 8.5px/1.4 var(--gm-mono);letter-spacing:.14em;text-transform:uppercase;color:var(--accent-dark);}",
            ".gm-root .gm-diffs{gap:8px;margin:0 2px 16px;}",
            ".gm-root .gm-diff-btn{position:relative;min-width:0;min-height:80px;padding:11px 9px 9px;border-radius:2px;border:1px solid rgba(30,27,22,.26);background:transparent;background-image:none;color:var(--ink);gap:3px;box-shadow:none;transition:border-color .16s,background .16s;}",
            ".gm-root .gm-diff-btn b{font-family:var(--font-display,Literata),Georgia,serif;font-size:14.5px;line-height:1.2;font-weight:600;letter-spacing:0;color:var(--ink);}",
            ".gm-root .gm-diff-btn span{font:500 8.5px/1.42 var(--gm-mono);letter-spacing:.01em;color:var(--ink-muted);}",
            ".gm-root .gm-diff-btn:active{transform:none;}",
            ".gm-root .gm-diff-btn:hover{border-color:rgba(30,27,22,.55);}",
            ".gm-root .gm-diff-btn.is-on{border-color:var(--accent);background:var(--paper-tint,#efe7d9);background-image:none;box-shadow:none;}",
            ".gm-root .gm-diff-btn.is-on::before{content:'';position:absolute;left:-1px;right:-1px;top:-1px;height:3px;background:var(--accent);}",
            ".gm-root .gm-diff-btn.is-on b{color:var(--ink);}",
            ".gm-root .gm-diff-btn.is-on span{color:var(--ink-soft,#443e35);}",
            ".gm-root .gm-grid{gap:11px;}",
            ".gm-root .gm-card{--gm-c:#1e1b16!important;--gm-c-line:rgba(30,27,22,.42)!important;--gm-c-bg:#e8dfcf!important;--gm-card-glow:transparent!important;min-height:212px;padding:12px 11px 10px;border:1px solid rgba(30,27,22,.26);border-radius:3px;background:var(--paper-card,#faf7ef);background-image:none;box-shadow:none;color:var(--ink);transition:border-color .16s,background .16s;}",
            ".gm-root .gm-card:hover{border-color:rgba(30,27,22,.6);background:var(--paper-card,#faf7ef);box-shadow:none;}",
            ".gm-root .gm-card:active{transform:none;}",
            ".gm-root .gm-card-top{margin-bottom:10px;}",
            ".gm-root .gm-card-ico{width:42px;height:42px;border-radius:2px;color:var(--ink)!important;border:1px solid rgba(30,27,22,.45);background:#e8dfcf;background-image:none;}",
            ".gm-root .gm-badge{display:inline-flex;align-items:center;gap:4px;padding:0;border:0;border-radius:0;background:transparent;color:var(--accent-dark);font:600 7.5px/1 var(--gm-mono);letter-spacing:.12em;text-transform:uppercase;}",
            ".gm-root .gm-badge::before{content:'';display:inline-block;width:4px;height:4px;background:var(--accent);}",
            ".gm-root .gm-card-k{margin-top:0;font:600 8px/1.3 var(--gm-mono);letter-spacing:.14em;color:var(--accent-dark)!important;}",
            ".gm-root .gm-card-name{margin-top:4px;font-family:var(--font-display,Literata),Georgia,serif;font-size:17px;line-height:1.18;font-weight:600;letter-spacing:-.008em;color:var(--ink);text-wrap:balance;}",
            ".gm-root .gm-card-en{margin-top:3px;font:500 8px/1.3 var(--gm-mono);letter-spacing:.04em;color:var(--ink-muted);}",
            ".gm-root .gm-card-desc{margin-top:8px;font-size:10.5px;line-height:1.5;color:var(--ink-soft,#443e35);}",
            ".gm-root .gm-card-foot{margin-top:10px;padding-top:8px;border-top:1px solid rgba(30,27,22,.2);}",
            ".gm-root .gm-card-best{font:500 8px/1.4 var(--gm-mono);letter-spacing:.06em;color:var(--ink-muted);}",
            ".gm-root .gm-card-go{width:24px;height:24px;border-radius:2px;background:transparent;border:1px solid rgba(30,27,22,.36);color:var(--ink);}",
            ".gm-root .gm-note{gap:7px;margin:14px 2px 0;font-size:10px;line-height:1.5;color:var(--ink-muted);}",
            ".gm-root .gm-note .gm-svg{color:var(--accent-dark);}",
            "/* экраны самих игр */",
            ".gm-root .gm-top{gap:10px;margin:2px 2px 10px;}",
            ".gm-root .gm-back{min-height:34px;padding:0 10px 0 7px;border-radius:2px!important;border:1px solid rgba(30,27,22,.36);background:transparent;color:var(--ink);font:500 10.5px/1 var(--gm-sans);}",
            ".gm-root .gm-back:active{transform:none;}",
            ".gm-root .gm-crumb{font:600 8px/1.3 var(--gm-mono);letter-spacing:.14em;color:var(--accent-dark);}",
            ".gm-root .gm-ghero{gap:12px;margin:0 2px 12px;padding:12px;border-radius:3px;border:1px solid rgba(30,27,22,.28);background:var(--paper-card,#faf7ef);background-image:none;}",
            ".gm-root .gm-gicon{width:46px;height:46px;border-radius:2px;color:var(--ink);border:1px solid rgba(30,27,22,.42);background:#e8dfcf;}",
            ".gm-root .gm-gh1{font-size:22px;line-height:1.14;margin-top:3px;letter-spacing:-.015em;}",
            ".gm-root .gm-ghero .gm-sub{margin-top:5px;font-size:10.5px;color:var(--ink-soft,#443e35);}",
            ".gm-root .gm-status{gap:6px;}",
            ".gm-root .gm-chip{min-height:24px;padding:0 8px;border-radius:2px;border:1px solid rgba(30,27,22,.3);background:transparent;font:500 8.5px/1 var(--gm-mono);letter-spacing:.02em;color:var(--ink-soft,#443e35);}",
            ".gm-root .gm-chip-amber{color:var(--accent-dark);border-color:var(--accent);background:transparent;}",
            ".gm-root .gm-chip-good{color:#496348;border-color:rgba(73,99,72,.6);background:transparent;}",
            ".gm-root .gm-chip-bad{color:var(--accent-dark);border-color:rgba(143,53,32,.5);background:transparent;}",
            ".gm-root .gm-stage{margin:0 2px 12px;padding:14px 13px;border:1px solid rgba(30,27,22,.26);border-radius:3px;background:var(--paper-card,#faf7ef);background-image:none;box-shadow:none;}",
            ".gm-root .gm-instruction{font-size:11px;line-height:1.5;color:var(--ink-muted);}",
            ".gm-root .gm-instruction b{color:var(--accent-dark);font-weight:600;}",
            ".gm-root .gm-hint{font-size:10px;line-height:1.5;color:var(--ink-muted);}",
            ".gm-root .gm-timer{margin-top:12px;}",
            ".gm-root .gm-bar{height:3px;border-radius:0;background:rgba(30,27,22,.14);overflow:hidden;box-shadow:none;}",
            ".gm-root .gm-bar i{border-radius:0;background:var(--accent);background-image:none;box-shadow:none;}",
            ".gm-root .gm-timer-row{font:500 8.5px/1.3 var(--gm-mono);letter-spacing:.06em;text-transform:uppercase;color:var(--ink-muted);}",
            ".gm-root .gm-timer-row span:first-child{color:var(--accent-dark);}",
            ".gm-root .gm-btn{min-height:42px;padding:0 14px;border-radius:2px!important;border:1px solid rgba(30,27,22,.38);background:transparent;color:var(--ink);font:500 11.5px/1 var(--gm-sans);transition:background .16s,border-color .16s;}",
            ".gm-root .gm-btn:hover{background:#e8dfcf;border-color:rgba(30,27,22,.6);}",
            ".gm-root .gm-btn:active{transform:none;}",
            ".gm-root .gm-btn-amber{border-color:var(--accent);color:#faf7ef;font-weight:600;background:var(--accent);box-shadow:none;}",
            ".gm-root .gm-btn-amber:hover{background:var(--accent-dark,#8f3520);border-color:var(--accent-dark,#8f3520);}",
            ".gm-root .gm-btn-lg{min-height:48px;width:100%;font-size:12px;border-radius:2px!important;letter-spacing:.01em;}",
            ".gm-root .gm-input{display:block;width:100%;min-height:50px;margin:12px 0 10px;padding:0 12px;border-radius:2px!important;border:1px solid rgba(30,27,22,.38)!important;background:var(--paper-card,#faf7ef)!important;color:var(--ink)!important;font:600 20px/1 var(--gm-mono)!important;letter-spacing:.04em;text-align:center;outline:none;}",
            ".gm-root .gm-input:focus{border-color:var(--accent)!important;box-shadow:none;}",
            ".gm-root .gm-input::placeholder{color:rgba(111,103,89,.65);font-size:13px;letter-spacing:0;}",
            ".gm-root .gm-board{gap:8px;}",
            ".gm-root .gm-cell{border-radius:2px;border:1px solid rgba(30,27,22,.25);background:#e8dfcf;background-image:none;color:var(--ink);box-shadow:none;transition:background .16s,border-color .16s;}",
            ".gm-root .gm-cell:not(:disabled):hover{border-color:rgba(30,27,22,.6);}",
            ".gm-root .gm-cell:not(:disabled):active{transform:none;}",
            ".gm-root .gm-cell.is-lit{background:var(--accent);background-image:none;border-color:var(--accent-dark,#8f3520);box-shadow:none;color:#faf7ef;}",
            ".gm-root .gm-cell.is-picked{background:#efe7d9;background-image:none;border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent);}",
            ".gm-root .gm-cell.is-correct{background:#e6e8da;background-image:none;border-color:#496348;box-shadow:none;color:#33472f;}",
            ".gm-root .gm-cell.is-wrong{background:#f0ddd2;background-image:none;border-color:var(--accent);box-shadow:none;}",
            ".gm-root .gm-cell.is-mine{background:#f0ddd2;background-image:none;border-color:var(--accent-dark,#8f3520);color:var(--accent-dark);box-shadow:none;}",
            ".gm-root .gm-cell.is-current{border-color:var(--accent);box-shadow:inset 0 0 0 2px var(--accent);color:var(--accent-dark);}",
            ".gm-root .gm-cell.is-goal{color:var(--accent-dark);}",
            ".gm-root .gm-cell.is-start{color:#3c523b;}",
            ".gm-root .gm-cell.is-start.is-current{color:var(--accent-dark);}",
            ".gm-root .gm-biz{border-radius:3px;border:1px solid rgba(66,96,115,.45);background:var(--paper-card,#faf7ef);background-image:none;box-shadow:none;}",
            ".gm-root .gm-biz::after{content:none;}",
            ".gm-root .gm-biz-kicker{font:600 8px/1.3 var(--gm-mono);letter-spacing:.16em;color:#3b5e75;}",
            ".gm-root .gm-biz-name{font-family:var(--font-display,Literata),Georgia,serif;font-weight:600;font-size:23px;letter-spacing:-.012em;}",
            ".gm-root .gm-biz-role{font-size:10.5px;color:var(--ink-muted);}",
            ".gm-root .gm-biz-phone{font:600 23px/1 var(--gm-mono);letter-spacing:.02em;color:#3b5e75;}",
            ".gm-root .gm-biz-bank{border-color:rgba(184,71,42,.45);background:var(--paper-card,#faf7ef);background-image:none;}",
            ".gm-root .gm-biz-bank .gm-biz-kicker{color:var(--accent-dark);}",
            ".gm-root .gm-biz-bankname{font-size:15px;font-weight:600;}",
            ".gm-root .gm-biz-code-label{font:500 8.5px/1.3 var(--gm-mono);letter-spacing:.1em;color:var(--ink-muted);}",
            ".gm-root .gm-biz-code{font:600 32px/1.1 var(--gm-mono);letter-spacing:.14em;color:var(--accent-dark);}",
            ".gm-root .gm-biz-foot{font-size:9.5px;color:var(--ink-muted);}",
            ".gm-root .gm-ask-icon{width:50px;height:50px;border-radius:2px;color:var(--ink);border:1px solid rgba(30,27,22,.42);background:#e8dfcf;margin-bottom:10px;}",
            ".gm-root .gm-ask-title,.gm-root .gm-quiz-q{font-family:var(--font-display,Literata),Georgia,serif;font-weight:600;letter-spacing:-.008em;}",
            ".gm-root .gm-answers,.gm-root .gm-opt-grid{gap:8px;}",
            ".gm-root .gm-answer{min-height:48px;padding:8px 10px;border-radius:2px;border:1px solid rgba(30,27,22,.36);background:transparent;color:var(--ink);font-size:12.5px;}",
            ".gm-root .gm-answer:not(:disabled):active{transform:none;}",
            ".gm-root .gm-answer.is-correct{border-color:#496348;background:#e6e8da;color:#33472f;}",
            ".gm-root .gm-answer.is-wrong{border-color:var(--accent);background:#f0ddd2;color:var(--accent-dark);}",
            ".gm-root .gm-opt{min-height:46px;border-radius:2px;border:1px solid rgba(30,27,22,.3);background:transparent;color:var(--ink);}",
            ".gm-root .gm-opt:not(:disabled):active{transform:none;}",
            ".gm-root .gm-opt.is-on{border-color:var(--accent);background:#efe7d9;}",
            ".gm-root .gm-opt.is-correct{border-color:#496348;background:#e6e8da;}",
            ".gm-root .gm-opt.is-wrong{border-color:var(--accent);background:#f0ddd2;}",
            ".gm-root .gm-people{gap:9px;}",
            ".gm-root .gm-person{border-radius:2px;border:1px solid rgba(30,27,22,.26);background:#efe7d9;background-image:none;}",
            ".gm-root .gm-person .gm-av{border-radius:2px;}",
            ".gm-root .gm-quiz-avatar{border-radius:3px;padding:4px;border:1px solid rgba(30,27,22,.34);background:#e8dfcf;margin-bottom:11px;}",
            ".gm-root .gm-quiz-avatar .gm-av{border-radius:2px;}",
            ".gm-root .gm-nb-symbol{border-radius:2px;margin:14px auto 12px;border:1px solid rgba(30,27,22,.36);background:#e8dfcf;background-image:none;color:var(--accent-dark);box-shadow:none;font-family:var(--font-display,Literata),Georgia,serif;}",
            ".gm-root .gm-bag-item{border-radius:2px;border:1px solid rgba(30,27,22,.26);background:#efe7d9;background-image:none;}",
            ".gm-root .gm-bag-note{color:var(--ink-muted);}",
            ".gm-root .gm-result{margin:12px 2px 0;padding:18px 13px 16px;border-radius:3px;border:1px solid rgba(30,27,22,.3);background:var(--paper-card,#faf7ef);background-image:none;}",
            ".gm-root .gm-result-ico{width:50px;height:50px;border-radius:2px;color:var(--accent-dark);border:1px solid rgba(30,27,22,.42);background:#e8dfcf;}",
            ".gm-root .gm-result h2{font-family:var(--font-display,Literata),Georgia,serif;font-weight:600;letter-spacing:-.012em;}",
            ".gm-root .gm-result-score{margin-top:10px;font:600 36px/1 var(--gm-mono);letter-spacing:-.02em;color:var(--accent-dark);}",
            ".gm-root .gm-actions{gap:8px;}",
        ].join("");
        /* -- /editorial pass -- */
        var st = document.createElement("style");
        st.id = "gm-css";
        st.textContent = css;
        document.head.appendChild(st);
    }

    /* ------------------------------------------------------------- hub view -- */
    function page(g, body) {
        return '<div class="gm-root" style="--gm-c:' + g.color + ';--gm-card-glow:' + hexToRgba(g.color, 0.13) +
            ';--gm-c-line:' + hexToRgba(g.color, 0.28) + ';--gm-c-bg:' + hexToRgba(g.color, 0.10) + '">' +
            '<div class="gm-top">' +
            '<button type="button" class="gm-back" data-g-back="1">' + icon("back", 15) + '<span>Все игры</span></button>' +
            '<span class="gm-crumb">ИГРЫ // ' + esc(g.tag) + '</span>' +
            '</div>' +
            '<div class="gm-ghero">' +
            '<div class="gm-gicon">' + icon(g.icon, 26) + '</div>' +
            '<div class="gm-ghero-body">' +
            '<div class="gm-kicker">' + esc(g.en) + '</div>' +
            '<h1 class="gm-h1 gm-gh1">' + esc(g.title) + '</h1>' +
            '<p class="gm-sub">' + esc(g.desc) + '</p>' +
            '</div></div>' +
            body +
            '</div>';
    }

    function gameById(id) {
        for (var i = 0; i < GAMES.length; i++) if (GAMES[i].id === id) return GAMES[i];
        return null;
    }

    function cardHtml(g) {
        var style = "style=\"--gm-c:" + g.color + ";--gm-card-glow:" + hexToRgba(g.color, 0.13) +
            ";--gm-c-line:" + hexToRgba(g.color, 0.28) + ";--gm-c-bg:" + hexToRgba(g.color, 0.10) + "\"";
        return '<button type="button" class="gm-card" data-g-open="' + g.id + '" ' + style + '>' +
            '<span class="gm-card-top">' +
            '<span class="gm-card-ico">' + icon(g.icon, 22) + '</span>' +
            (g.hard ? '<span class="gm-badge">сложный</span>' : '') +
            '</span>' +
            '<span class="gm-card-k">' + esc(g.tag) + '</span>' +
            '<span class="gm-card-name">' + esc(g.title) + '</span>' +
            '<span class="gm-card-en">' + esc(g.en) + '</span>' +
            '<span class="gm-card-desc">' + esc(g.desc) + '</span>' +
            '<span class="gm-card-foot">' +
            '<span class="gm-card-best">' + esc(bestLabel(g.id)) + '</span>' +
            '<span class="gm-card-go">' + icon("arrow", 14) + '</span>' +
            '</span></button>';
    }

    function renderHub() {
        if (!root) return;
        var plays = Number(S.stats.plays) || 0;
        var withBest = 0;
        var bestKeys = (S.stats.best && typeof S.stats.best === "object") ? Object.keys(S.stats.best) : [];
        GAMES.forEach(function (g) {
            var has = bestKeys.some(function (k) {
                return (k === g.id || k.indexOf(g.id + ":") === 0) &&
                    S.stats.best[k] && Object.keys(S.stats.best[k]).length;
            });
            if (has) withBest++;
        });
        var diffsHtml = DIFF_ORDER.map(function (key) {
            var d = DIFFS[key];
            return '<button type="button" class="gm-diff-btn' + (S.diff === key ? ' is-on' : '') +
                '" data-g-diff="' + key + '" aria-pressed="' + (S.diff === key ? 'true' : 'false') + '">' +
                '<b>' + esc(d.label) + '</b><span>' + esc(d.desc) + '</span></button>';
        }).join('');
        var html = '<div class="gm-root">' +
            '<div class="gm-hero">' +
            '<div class="gm-hero-orb">' + icon("spark", 66) + '</div>' +
            '<div class="gm-kicker">ИГРЫ // ТРЕНИРОВКА</div>' +
            '<h1 class="gm-h1">Зарядка для ума</h1>' +
            '<p class="gm-sub">Короткие игры на память, внимание и скорость. Две–пять минут — и голова свежее.</p>' +
            '<div class="gm-hero-stats">' +
            '<div><b>' + plays + '</b><span>партий сыграно</span></div>' +
            '<div><b>' + withBest + '</b><span>игр с рекордом</span></div>' +
            '<div><b>' + GAMES.length + '</b><span>игр в наборе</span></div>' +
            '</div></div>' +
            '<div class="gm-sec-head"><span>Сложность</span><span>' + esc(curDiff().badge) + '</span></div>' +
            '<div class="gm-diffs">' + diffsHtml + '</div>' +
            '<div class="gm-sec-head"><span>Выбери игру</span><span>' + GAMES.length + ' игр</span></div>' +
            '<div class="gm-grid">' + GAMES.map(cardHtml).join('') + '</div>' +
            '<div class="gm-note">' + icon("info", 13) +
            '<span>Игры тренируют конкретные навыки: память, внимание и скорость мышления. Результаты хранятся только на этом устройстве.</span></div>' +
            '</div>';
        root.innerHTML = html;
    }

    /* -------------------------------------------------------- result & status -- */
    function resultBox(o) {
        var lines = (o.lines || []).map(function (l) {
            return '<span class="gm-chip">' + esc(l) + '</span>';
        }).join('');
        var acts = (o.buttons || []).map(function (b) {
            if (b.back) {
                return '<button type="button" class="gm-btn' + (b.primary ? ' gm-btn-amber' : '') +
                    '" data-g-back="1">' + esc(b.label) + '</button>';
            }
            return '<button type="button" class="gm-btn' + (b.primary ? ' gm-btn-amber' : '') +
                '" data-g-act="' + b.act + '">' + esc(b.label) + '</button>';
        }).join('');
        return '<div class="gm-result">' +
            '<div class="gm-result-ico">' + icon(o.icon || 'check', 26) + '</div>' +
            '<h2>' + esc(o.title) + '</h2>' +
            (o.score != null ? '<div class="gm-result-score">' + esc(String(o.score)) + '</div>' : '') +
            (o.sub ? '<p class="gm-sub">' + esc(o.sub) + '</p>' : '') +
            (lines ? '<div class="gm-result-lines">' + lines + '</div>' : '') +
            (acts ? '<div class="gm-actions">' + acts + '</div>' : '') +
            '</div>';
    }

    /* ============================================================== MATRIX == */
    function startMatrix() {
        rt = { id: "matrix", diff: S.diff, level: 1, score: 0, phase: "show", size: 3, targets: [], chosen: {}, showMs: 5000 };
        setupMatrixRound();
    }

    function setupMatrixRound() {
        var lvl = rt.level;
        var D = curDiff();
        var size = lvl <= 2 ? 3 : lvl <= 4 ? 4 : lvl <= 7 ? 5 : lvl <= 10 ? 6 : 7;
        var baseTargets = 3 + Math.floor((lvl - 1) / 2);
        var targets = Math.min(Math.floor(size * size / 2) - 1, Math.max(2, baseTargets + D.targets));
        var all = [];
        for (var i = 0; i < size * size; i++) all.push(i);
        rt.size = size;
        rt.targets = pick(all, targets);
        rt.chosen = {};
        rt.phase = "show";
        rt.showMs = Math.round(5000 * D.time);
        renderGame();
        startCountdown(rt.showMs, function () {
            if (!rt || rt.id !== "matrix" || rt.phase !== "show") return;
            rt.phase = "input";
            renderGame();
        });
    }

    function matrixEvaluate() {
        if (!rt || rt.id !== "matrix" || rt.phase !== "check") return;
        var chosen = Object.keys(rt.chosen).map(Number);
        var ok = chosen.length === rt.targets.length;
        if (ok) {
            for (var i = 0; i < rt.targets.length; i++) {
                if (!rt.chosen[rt.targets[i]]) { ok = false; break; }
            }
        }
        var b = bestOf("matrix", rt.diff);
        if (ok) {
            rt.phase = "ok";
            rt.score += 15 * rt.level;
            maxBest("matrix", { level: rt.level, score: rt.score }, rt.diff);
        } else {
            rt.phase = "over";
            maxBest("matrix", { level: Math.max(0, rt.level - 1), score: rt.score }, rt.diff);
        }
        renderGame();
    }

    function matrixAction(act, btn) {
        if (!rt || rt.id !== "matrix") return;
        if (act === "matrix-next" && rt.phase === "ok") {
            rt.level++;
            setupMatrixRound();
            return;
        }
        if (act === "matrix-cell" && rt.phase === "input") {
            var i = Number(btn.getAttribute("data-i"));
            if (isNaN(i)) return;
            if (rt.chosen[i]) delete rt.chosen[i]; else rt.chosen[i] = true;
            if (Object.keys(rt.chosen).length >= rt.targets.length) {
                rt.phase = "check";
                renderGame();
                later(matrixEvaluate, 180);
            } else {
                renderGame();
            }
        }
    }

    function matrixHtml(g) {
        var s = rt.size, total = s * s, cells = "";
        for (var i = 0; i < total; i++) {
            var cls = "gm-cell";
            var isT = rt.targets.indexOf(i) >= 0;
            if (rt.phase === "show" && isT) cls += " is-lit";
            if ((rt.phase === "input" || rt.phase === "check") && rt.chosen[i]) cls += " is-picked";
            if ((rt.phase === "ok" || rt.phase === "over") && isT) cls += " is-correct";
            if (rt.phase === "over" && !isT && rt.chosen[i]) cls += " is-wrong";
            var dis = (rt.phase === "input") ? "" : " disabled";
            cells += '<button type="button" class="' + cls + '" data-g-act="matrix-cell" data-i="' + i + '"' +
                dis + ' aria-label="Клетка ' + (i + 1) + '"></button>';
        }
        var head = '<div class="gm-status">' +
            '<span class="gm-chip gm-chip-amber">' + icon("grid", 13) + '<span>Уровень ' + rt.level + '</span></span>' +
            '<span class="gm-chip">Поле ' + s + '×' + s + '</span>' +
            '<span class="gm-chip">' + icon("trophy", 13) + '<span>' + rt.score + ' очк.</span></span>' +
            diffChip(rt.diff) +
            '</div>';
        var body = '<div class="gm-stage"><div class="gm-board-wrap"><div class="gm-board" style="--gm-cols:' + s + '">' +
            cells + '</div></div>';
        if (rt.phase === "show") {
            body += '<p class="gm-instruction">Запомни, где загорелись клетки.</p>' + timerBox("До исчезновения", rt.showMs);
        } else if (rt.phase === "input") {
            body += '<p class="gm-instruction">Отметь клетки, где горели огоньки. <b>' +
                Object.keys(rt.chosen).length + ' / ' + rt.targets.length + '</b></p>';
        } else if (rt.phase === "check") {
            body += '<p class="gm-instruction">Проверяю…</p>';
        }
        body += '</div>';
        if (rt.phase === "ok") {
            body += resultBox({
                icon: "check", title: "Уровень пройден", score: rt.score,
                sub: "Следующее поле будет сложнее.",
                lines: ["Уровень " + rt.level, "Запомнено клеток: " + rt.targets.length],
                buttons: [{ act: "matrix-next", label: "Следующий уровень", primary: true }, { back: true, label: "Все игры" }]
            });
        } else if (rt.phase === "over") {
            body += resultBox({
                icon: "rotate", title: "Не в этот раз", score: rt.score,
                sub: "Клетки, которые нужно было запомнить, подсвечены.",
                lines: ["Уровень " + rt.level, "Рекорд: ур. " + (bestOf("matrix", rt.diff).level || 0)],
                buttons: [{ act: "retry", label: "Ещё раз", primary: true }, { back: true, label: "Все игры" }]
            });
        }
        return page(g, head + body);
    }

    /* =============================================================== PHONE == */
    function makePhoneCard(level, timeScale) {
        var k = Number(timeScale) || 1;
        if (level % 3 === 0) {
            var len = level >= 6 ? 6 : 4;
            var code = "";
            for (var i = 0; i < len; i++) code += String(randInt(10));
            return { kind: "code", code: code, showMs: Math.round(4500 * k) };
        }
        var digits = "7";
        for (var j = 0; j < 10; j++) digits += String(randInt(10));
        var name = NAMES[randInt(NAMES.length)];
        var role = ROLES[randInt(ROLES.length)];
        return {
            kind: "phone", digits: digits, formatted: formatPhone(digits),
            name: name, role: role, showMs: Math.round(5000 * k)
        };
    }

    function formatPhone(d) {
        if (!d || d.length < 11) return d || "";
        return "+" + d[0] + " (" + d.slice(1, 4) + ") " + d.slice(4, 7) + "-" + d.slice(7, 9) + "-" + d.slice(9, 11);
    }

    function startPhone() {
        var D = curDiff();
        rt = { id: "phone", diff: S.diff, level: 1, score: 0, solved: 0, lives: D.lives, phase: "show", card: null, showMs: 5000 };
        nextPhoneCard();
    }

    function nextPhoneCard() {
        if (!rt || rt.id !== "phone") return;
        rt.card = makePhoneCard(rt.level, curDiff().time);
        rt.showMs = rt.card.showMs;
        rt.phase = "show";
        renderGame();
        startCountdown(rt.showMs, function () {
            if (!rt || rt.id !== "phone" || rt.phase !== "show") return;
            rt.phase = "input";
            renderGame();
            focusPhone();
        });
    }

    function focusPhone() {
        setTimeout(function () {
            if (!rt || rt.id !== "phone" || rt.phase !== "input") return;
            var el = $("gm-phone-input");
            if (el && document.activeElement !== el) {
                try { el.focus(); } catch (e) { }
            }
        }, 60);
    }

    function phoneAnswer() {
        if (!rt || rt.id !== "phone") return "";
        return rt.card.kind === "code" ? rt.card.code : rt.card.formatted;
    }

    function phoneEvaluate() {
        if (!rt || rt.id !== "phone" || rt.phase !== "input") return;
        var inp = $("gm-phone-input");
        var raw = inp ? String(inp.value || "") : "";
        var digits = raw.replace(/\D/g, "");
        if (!digits) return;
        var ok = false;
        if (rt.card.kind === "code") {
            ok = digits === rt.card.code;
        } else {
            if (digits.length === 11 && digits[0] === "8") digits = "7" + digits.slice(1);
            ok = digits === rt.card.digits || digits.slice(-10) === rt.card.digits.slice(-10);
        }
        if (ok) {
            rt.solved++;
            rt.score += (rt.card.kind === "code" ? 70 : 120) + rt.level * 5;
            maxBest("phone", { round: rt.solved, score: rt.score }, rt.diff);
            rt.phase = "ok";
        } else {
            rt.lives--;
            if (rt.lives <= 0) {
                maxBest("phone", { round: rt.solved, score: rt.score }, rt.diff);
                rt.phase = "over";
            } else {
                rt.phase = "wrong";
            }
        }
        renderGame();
    }

    function phoneAction(act) {
        if (!rt || rt.id !== "phone") return;
        if (act === "phone-submit") { phoneEvaluate(); return; }
        if (act === "phone-next") {
            if (rt.phase === "ok") rt.level++;
            if (rt.phase === "ok" || rt.phase === "wrong") nextPhoneCard();
        }
    }

    function phoneHtml(g) {
        var c = rt.card;
        var head = '<div class="gm-status">' +
            '<span class="gm-chip gm-chip-amber">' + icon("phone", 13) + '<span>Раунд ' + (rt.solved + 1) + '</span></span>' +
            '<span class="gm-chip">' + icon("heart", 13) + '<span>Жизни: ' + rt.lives + '</span></span>' +
            '<span class="gm-chip">' + icon("trophy", 13) + '<span>' + rt.score + ' очк.</span></span>' +
            diffChip(rt.diff) +
            '</div>';
        var body = "";
        if (rt.phase === "show") {
            var isBank = c.kind === "code";
            var card = isBank
                ? '<div class="gm-biz gm-biz-bank">' +
                    '<div class="gm-biz-top"><span class="gm-biz-kicker">Уведомление банка</span>' + icon("shield", 20) + '</div>' +
                    '<div class="gm-biz-bankname">Банк «Аврора»</div>' +
                    '<div class="gm-biz-code-label">Код подтверждения</div>' +
                    '<div class="gm-biz-code">' + esc(c.code.replace(/(\d{3})(?=\d)/g, "$1 ")) + '</div>' +
                    '<div class="gm-biz-foot">Никому не сообщайте код из уведомления</div>' +
                    '</div>'
                : '<div class="gm-biz">' +
                    '<div class="gm-biz-top"><span class="gm-biz-kicker">Визитка</span>' + icon("spark", 18) + '</div>' +
                    '<div class="gm-biz-name">' + esc(c.name) + '</div>' +
                    '<div class="gm-biz-role">' + esc(c.role) + '</div>' +
                    '<div class="gm-biz-phone">' + esc(c.formatted) + '</div>' +
                    '</div>';
            body = '<div class="gm-stage">' + card +
                '<p class="gm-hint">' + (isBank ? "Запомни код из уведомления." : "Запомни имя и номер телефона.") + '</p>' +
                timerBox("Карточка исчезнет", rt.showMs) + '</div>';
        } else if (rt.phase === "input") {
            var bank = c.kind === "code";
            body = '<div class="gm-stage gm-stage-center">' +
                '<div class="gm-ask-icon">' + icon(bank ? "shield" : "phone", 26) + '</div>' +
                '<h2 class="gm-ask-title">' + (bank ? "Введи код из уведомления" : "Какой номер был на визитке?") + '</h2>' +
                '<p class="gm-hint">' + (bank ? "Цифры кода — как на экране." : "Можно вводить с пробелами и скобками — важны цифры.") + '</p>' +
                '<input id="gm-phone-input" class="gm-input" type="text" inputmode="numeric" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="' +
                (bank ? "Код" : "+7 (___) ___-__-__") + '">' +
                '<button type="button" class="gm-btn gm-btn-amber gm-btn-lg" data-g-act="phone-submit">Проверить</button>' +
                '</div>';
        } else if (rt.phase === "ok") {
            body = resultBox({
                icon: "check", title: "Верно!", score: rt.score,
                sub: (c.kind === "code" ? "Код: " : "Номер: ") + phoneAnswer(),
                lines: ["Подряд: " + rt.solved, "Жизни: " + rt.lives],
                buttons: [{ act: "phone-next", label: "Следующая карточка", primary: true }, { back: true, label: "Все игры" }]
            });
        } else if (rt.phase === "wrong") {
            body = resultBox({
                icon: "rotate", title: "Не совпало",
                sub: "Правильный ответ: " + phoneAnswer(),
                lines: ["Осталось жизней: " + rt.lives, "Счёт: " + rt.score],
                buttons: [{ act: "phone-next", label: "Другая карточка", primary: true }, { back: true, label: "Все игры" }]
            });
        } else if (rt.phase === "over") {
            body = resultBox({
                icon: "rotate", title: "Карточки закончились", score: rt.score,
                sub: "Правильный ответ был: " + phoneAnswer(),
                lines: ["Верно подряд: " + rt.solved, "Рекорд: " + (bestOf("phone", rt.diff).round || 0)],
                buttons: [{ act: "retry", label: "Ещё раз", primary: true }, { back: true, label: "Все игры" }]
            });
        }
        return page(g, head + body);
    }

    /* =============================================================== NAMES == */
    function makePerson(name, idx) {
        var c = AV_COLORS[idx % AV_COLORS.length];
        return {
            name: name,
            bg: c,
            skin: SKINS[idx % SKINS.length],
            hair: HAIRS[(idx + randInt(3)) % HAIRS.length],
            variant: idx % 4
        };
    }

    function avatarSvg(p, px) {
        var v = p.variant || 0;
        var hair = "";
        if (v === 0) {
            hair = '<path d="M18 36c0-12 9-20 22-20s22 8 22 20c-5-6-12-9-22-9s-17 3-22 9z" fill="' + p.hair + '"/>';
        } else if (v === 1) {
            hair = '<path d="M17 38c0-14 9-22 23-22s23 8 23 22v12c-4-2-6-7-6-12-4 3-9 4-17 4s-13-1-17-4c0 5-2 10-6 12z" fill="' + p.hair + '"/>';
        } else if (v === 2) {
            hair = '<path d="M18 36c0-12 9-20 22-20s22 8 22 20c-5-6-12-9-22-9s-17 3-22 9z" fill="' + p.hair + '"/>' +
                '<circle cx="40" cy="13" r="7" fill="' + p.hair + '"/>';
        } else {
            hair = '<path d="M19 34c2-11 10-18 21-18 12 0 20 7 22 18-6-4-14-6-22-6-9 0-16 2-21 6z" fill="' + p.hair + '"/>';
        }
        var glasses = v === 3
            ? '<circle cx="32" cy="41" r="6.5" fill="none" stroke="#e0d7c8" stroke-width="1.8"/>' +
              '<circle cx="48" cy="41" r="6.5" fill="none" stroke="#e0d7c8" stroke-width="1.8"/>' +
              '<path d="M38.5 41h3" stroke="#e0d7c8" stroke-width="1.8"/>'
            : "";
        return '<svg class="gm-av" width="' + (px || 80) + '" height="' + (px || 80) + '" viewBox="0 0 80 80" role="img" aria-hidden="true">' +
            '<rect width="80" height="80" rx="20" fill="' + p.bg + '"/>' +
            '<circle cx="40" cy="44" r="20" fill="' + p.skin + '"/>' +
            hair +
            '<circle cx="33" cy="42" r="2.1" fill="#e9e2d5"/><circle cx="47" cy="42" r="2.1" fill="#e9e2d5"/>' +
            glasses +
            '<path d="M34 51c3.6 3.2 8.4 3.2 12 0" fill="none" stroke="#7c3c33" stroke-width="2" stroke-linecap="round"/>' +
            '</svg>';
    }

    function startNames() {
        var D = curDiff();
        rt = {
            id: "names", diff: S.diff, level: 1, score: 0, done: 0, lives: D.lives,
            phase: "study", people: [], quiz: [], qi: 0, options: [], selected: -1, showMs: 5000
        };
        setupNamesLevel();
    }

    function setupNamesLevel() {
        var D = curDiff();
        var n = Math.min(9, Math.max(3, 3 + (rt.level - 1) + D.items));
        var chosen = pick(NAMES, n);
        rt.people = chosen.map(function (nm, i) { return makePerson(nm, i + rt.level); });
        rt.quiz = shuffle(rt.people);
        rt.qi = 0;
        rt.selected = -1;
        rt.phase = "study";
        rt.showMs = Math.round(Math.min(9000, 3600 + n * 800) * D.time);
        renderGame();
        startCountdown(rt.showMs, function () {
            if (!rt || rt.id !== "names" || rt.phase !== "study") return;
            askNameQuestion();
        });
    }

    function askNameQuestion() {
        var target = rt.quiz[rt.qi];
        var others = NAMES.filter(function (nm) { return nm !== target.name; });
        var opts = [target.name].concat(pick(others, 3));
        rt.options = shuffle(opts);
        rt.selected = -1;
        rt.phase = "quiz";
        renderGame();
    }

    function namesNextQuestion() {
        if (!rt || rt.id !== "names") return;
        rt.qi++;
        if (rt.qi >= rt.people.length) {
            rt.phase = "ok";
            rt.done++;
            rt.score += 20 * rt.level;
            maxBest("names", { level: rt.done, score: rt.score }, rt.diff);
            renderGame();
        } else {
            askNameQuestion();
        }
    }

    function namesAction(act, btn) {
        if (!rt || rt.id !== "names") return;
        if (act === "names-level" && rt.phase === "ok") {
            rt.level++;
            setupNamesLevel();
            return;
        }
        if (act === "names-next" && rt.phase === "wrong") {
            namesNextQuestion();
            return;
        }
        if (act === "names-opt" && rt.phase === "quiz") {
            var idx = Number(btn.getAttribute("data-i"));
            if (isNaN(idx) || !rt.options[idx]) return;
            var target = rt.quiz[rt.qi];
            rt.selected = idx;
            if (rt.options[idx] === target.name) {
                rt.score += 12 * rt.level;
                rt.phase = "good";
                renderGame();
                later(function () {
                    if (!rt || rt.id !== "names" || rt.phase !== "good") return;
                    namesNextQuestion();
                }, 700);
            } else {
                rt.lives--;
                if (rt.lives <= 0) {
                    rt.phase = "over";
                    maxBest("names", { level: rt.done, score: rt.score }, rt.diff);
                } else {
                    rt.phase = "wrong";
                }
                renderGame();
            }
        }
    }

    function namesHtml(g) {
        var head = '<div class="gm-status">' +
            '<span class="gm-chip gm-chip-amber">' + icon("users", 13) + '<span>Уровень ' + rt.level + '</span></span>' +
            '<span class="gm-chip">' + icon("heart", 13) + '<span>Жизни: ' + rt.lives + '</span></span>' +
            '<span class="gm-chip">' + icon("trophy", 13) + '<span>' + rt.score + ' очк.</span></span>' +
            diffChip(rt.diff) +
            '</div>';
        var body = "";
        if (rt.phase === "study") {
            var cards = rt.people.map(function (p) {
                return '<div class="gm-person">' + avatarSvg(p, 44) +
                    '<span class="gm-person-name">' + esc(p.name) + '</span>' +
                    '<span class="gm-person-sub"></span></div>';
            }).join('');
            body = '<div class="gm-stage">' +
                '<p class="gm-instruction">Запомни, кто есть кто.</p>' +
                '<div class="gm-people">' + cards + '</div>' +
                timerBox("Карточки исчезнут", rt.showMs) +
                '</div>';
        } else if (rt.phase === "quiz" || rt.phase === "good" || rt.phase === "wrong") {
            var target = rt.quiz[rt.qi];
            var opts = rt.options.map(function (name, i) {
                var cls = "gm-answer";
                if (rt.phase === "good" && i === rt.selected) cls += " is-correct";
                if (rt.phase === "wrong") {
                    if (name === target.name) cls += " is-correct";
                    else if (i === rt.selected) cls += " is-wrong";
                }
                var dis = rt.phase === "quiz" ? "" : " disabled";
                return '<button type="button" class="' + cls + '" data-g-act="names-opt" data-i="' + i + '"' + dis + '>' +
                    esc(name) + '</button>';
            }).join('');
            var q = rt.phase === "good" ? "Верно!" : rt.phase === "wrong" ? "Не угадал" : "Как зовут этого человека?";
            body = '<div class="gm-stage gm-stage-center">' +
                '<div class="gm-quiz-avatar">' + avatarSvg(target, 88) + '</div>' +
                '<h2 class="gm-quiz-q">' + q + '</h2>' +
                '<div class="gm-answers">' + opts + '</div>' +
                (rt.phase === "wrong"
                    ? '<div class="gm-actions" style="width:100%"><button type="button" class="gm-btn gm-btn-amber" style="width:100%" data-g-act="names-next">Дальше</button></div>'
                    : '') +
                (rt.phase === "good" ? '<p class="gm-hint">Запоминаю ответ…</p>' : '') +
                '</div>';
        } else if (rt.phase === "ok") {
            body = resultBox({
                icon: "check", title: "Все имена на месте", score: rt.score,
                sub: "С каждым уровнем людей становится больше.",
                lines: ["Уровень " + rt.level, "Пройдено уровней: " + rt.done],
                buttons: [{ act: "names-level", label: "Следующий уровень", primary: true }, { back: true, label: "Все игры" }]
            });
        } else if (rt.phase === "over") {
            body = resultBox({
                icon: "rotate", title: "Имена закончились", score: rt.score,
                sub: "Попробуй ещё — с новыми лицами.",
                lines: ["Пройдено уровней: " + rt.done, "Рекорд: ур. " + (bestOf("names", rt.diff).level || 0)],
                buttons: [{ act: "retry", label: "Ещё раз", primary: true }, { back: true, label: "Все игры" }]
            });
        }
        return page(g, head + body);
    }

    /* =============================================================== N-BACK == */
    function makeNbackSeq(n) {
        var out = [];
        for (var i = 0; i < n; i++) {
            if (i >= 2 && Math.random() < 0.34) {
                out.push(out[i - 2]);
            } else {
                var sym = SYMBOLS[randInt(SYMBOLS.length)];
                if (i >= 2 && out[i - 2] === sym) {
                    var idx = (SYMBOLS.indexOf(sym) + 1 + randInt(SYMBOLS.length - 1)) % SYMBOLS.length;
                    sym = SYMBOLS[idx];
                }
                out.push(sym);
            }
        }
        return out;
    }

    function startNback() {
        var D = curDiff();
        rt = {
            id: "nback", diff: S.diff, n: D.n, total: D.total, idx: 0, seq: makeNbackSeq(D.total),
            correct: 0, started: Date.now(), score: 0, accuracy: 0
        };
        renderGame();
    }

    function finishNback() {
        var elapsed = Math.max(1, Math.round((Date.now() - rt.started) / 1000));
        var acc = rt.correct / rt.total;
        var score = rt.correct * 10 + (rt.correct === rt.total ? 20 : 0);
        rt.accuracy = acc;
        rt.score = score;
        rt.elapsed = elapsed;
        rt.phase = "done";
        maxBest("nback", { score: score, accuracy: acc }, rt.diff);
        renderGame();
    }

    function nbackAction(act) {
        if (!rt || rt.id !== "nback" || rt.phase === "done") return;
        if (act === "nback-next" && rt.idx < rt.n) {
            rt.idx++;
            renderGame();
            return;
        }
        if ((act === "nback-yes" || act === "nback-no") && rt.idx >= rt.n) {
            var expected = rt.seq[rt.idx] === rt.seq[rt.idx - rt.n];
            var answer = act === "nback-yes";
            if (expected === answer) rt.correct++;
            rt.idx++;
            if (rt.idx >= rt.total) finishNback();
            else renderGame();
        }
    }

    function nbackHtml(g) {
        var head = '<div class="gm-status">' +
            '<span class="gm-chip gm-chip-amber">' + icon("layers", 13) + '<span>Шаг ' + (rt.idx + 1) + ' / ' + rt.total + '</span></span>' +
            '<span class="gm-chip">N = ' + rt.n + '</span>' +
            '<span class="gm-chip">Совпало: ' + rt.correct + '</span>' +
            '<span class="gm-chip">' + icon("trophy", 13) + '<span>' + rt.correct + ' × 10 очк.</span></span>' +
            diffChip(rt.diff) +
            '</div>';
        if (rt.phase === "done") {
            var body = resultBox({
                icon: "check", title: "Серия завершена", score: rt.score,
                sub: "Сравнение текущего символа с тем, что был " + rt.n + " " + nbackWord(rt.n) + " назад.",
                lines: [
                    "Точно: " + rt.correct + " из " + rt.total,
                    "Точность: " + Math.round(rt.accuracy * 100) + "%",
                    "Время: " + rt.elapsed + " с",
                    "Рекорд: " + Math.round((Number(bestOf("nback", rt.diff).accuracy) || 0) * 100) + "%"
                ],
                buttons: [{ act: "retry", label: "Ещё раз", primary: true }, { back: true, label: "Все игры" }]
            });
            return page(g, head + body);
        }
        var pct = (rt.idx / rt.total) * 100;
        var body2 = '<div class="gm-stage gm-stage-center">' +
            '<div class="gm-nb-symbol" aria-live="polite">' + esc(rt.seq[rt.idx]) + '</div>';
        if (rt.idx < rt.n) {
            body2 += '<p class="gm-hint">Запомни символ. Дальше нужно будет сравнивать с тем, что был ' +
                rt.n + ' ' + nbackWord(rt.n) + ' назад.</p>' +
                '<div class="gm-actions" style="width:100%"><button type="button" class="gm-btn gm-btn-amber" style="width:100%" data-g-act="nback-next">Дальше</button></div>';
        } else {
            body2 += '<h2 class="gm-quiz-q gm-nb-q">Совпадает с символом, который был ' +
                rt.n + ' ' + nbackWord(rt.n) + ' назад?</h2>' +
                '<div class="gm-answers">' +
                '<button type="button" class="gm-btn gm-btn-amber" data-g-act="nback-yes">Совпадает</button>' +
                '<button type="button" class="gm-btn" data-g-act="nback-no">Не совпадает</button>' +
                '</div>';
        }
        body2 += '<div class="gm-progress"><div class="gm-bar"><i style="width:' + pct + '%"></i></div></div>';
        body2 += '</div>';
        return page(g, head + body2);
    }

    /* ================================================================ PATH == */
    function makeSafePath(size) {
        var r = 0, c = 0;
        var path = [0];
        while (r < size - 1 || c < size - 1) {
            if (r === size - 1) c++;
            else if (c === size - 1) r++;
            else if (Math.random() < 0.5) r++;
            else c++;
            path.push(r * size + c);
        }
        return path;
    }

    function startPath() {
        rt = { id: "path", diff: S.diff, level: 1, done: 0, score: 0, phase: "show", size: 4, path: [], mines: [], pos: 0, hit: -1, showMs: 5000 };
        setupPathLevel();
    }

    function setupPathLevel() {
        var D = curDiff();
        var size = rt.level <= 2 ? 4 : rt.level <= 4 ? 5 : rt.level <= 6 ? 6 : 7;
        var path = makeSafePath(size);
        var free = [];
        for (var i = 0; i < size * size; i++) if (path.indexOf(i) < 0) free.push(i);
        var mineCount = Math.min(free.length - 1, Math.max(2, Math.max(3, size - 1) + D.targets));
        rt.size = size;
        rt.path = path;
        rt.mines = pick(free, Math.max(1, mineCount));
        rt.pos = path[0];
        rt.hit = -1;
        rt.phase = "show";
        rt.showMs = Math.round(5000 * D.time);
        renderGame();
        startCountdown(rt.showMs, function () {
            if (!rt || rt.id !== "path" || rt.phase !== "show") return;
            rt.phase = "move";
            renderGame();
        });
    }

    function pathAction(act, btn) {
        if (!rt || rt.id !== "path") return;
        if (act === "path-next" && rt.phase === "ok") {
            rt.level++;
            setupPathLevel();
            return;
        }
        if (act === "path-cell" && rt.phase === "move") {
            var idx = Number(btn.getAttribute("data-i"));
            if (isNaN(idx)) return;
            var size = rt.size;
            var r1 = Math.floor(rt.pos / size), c1 = rt.pos % size;
            var r2 = Math.floor(idx / size), c2 = idx % size;
            if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return;
            if (rt.mines.indexOf(idx) >= 0) {
                rt.hit = idx;
                rt.phase = "over";
                maxBest("path", { level: rt.done, score: rt.score }, rt.diff);
                renderGame();
                return;
            }
            rt.pos = idx;
            if (idx === size * size - 1) {
                rt.phase = "ok";
                rt.done++;
                rt.score += 20 * rt.level;
                maxBest("path", { level: rt.done, score: rt.score }, rt.diff);
                renderGame();
                return;
            }
            renderGame();
        }
    }

    function pathHtml(g) {
        var s = rt.size, total = s * s, goal = total - 1, cells = "";
        var reveal = rt.phase === "show" || rt.phase === "over";
        for (var i = 0; i < total; i++) {
            var mine = rt.mines.indexOf(i) >= 0;
            var cls = "gm-cell";
            if (reveal && mine) cls += " is-mine";
            if (rt.phase === "over" && rt.path.indexOf(i) >= 0) cls += " is-correct";
            if (i === rt.pos) cls += " is-current";
            if (i === 0) cls += " is-start";
            if (i === goal) cls += " is-goal";
            if (rt.phase === "over" && i === rt.hit) cls += " is-wrong";
            var content = "";
            if (i === goal) content = "★";
            else if (i === rt.pos) content = "●";
            else if (i === 0) content = "С";
            else if (reveal && mine) content = "✕";
            var dis = rt.phase === "move" ? "" : " disabled";
            cells += '<button type="button" class="' + cls + '" data-g-act="path-cell" data-i="' + i + '"' + dis +
                ' aria-label="Клетка ' + (i + 1) + '">' + content + '</button>';
        }
        var head = '<div class="gm-status">' +
            '<span class="gm-chip gm-chip-amber">' + icon("route", 13) + '<span>Уровень ' + rt.level + '</span></span>' +
            '<span class="gm-chip">Поле ' + s + '×' + s + '</span>' +
            '<span class="gm-chip">' + icon("trophy", 13) + '<span>' + rt.score + ' очк.</span></span>' +
            diffChip(rt.diff) +
            '</div>';
        var body = '<div class="gm-stage"><div class="gm-board-wrap"><div class="gm-board" style="--gm-cols:' + s + '">' +
            cells + '</div></div>';
        if (rt.phase === "show") {
            body += '<p class="gm-instruction">Запомни, где мины. Потом проведи путь из <b>С</b> к <b>★</b>.</p>' +
                timerBox("Мины исчезнут", rt.showMs);
        } else if (rt.phase === "move") {
            body += '<p class="gm-instruction">Веди путь по соседним клеткам: только вверх, вниз, влево или вправо.</p>';
        }
        body += '</div>';
        if (rt.phase === "ok") {
            body += resultBox({
                icon: "check", title: "Путь пройден", score: rt.score,
                sub: "Следующее поле больше — и мин на нём тоже.",
                lines: ["Уровень " + rt.level, "Пройдено уровней: " + rt.done],
                buttons: [{ act: "path-next", label: "Следующий уровень", primary: true }, { back: true, label: "Все игры" }]
            });
        } else if (rt.phase === "over") {
            body += resultBox({
                icon: "rotate", title: "Наступил на мину", score: rt.score,
                sub: "Зелёным показан безопасный путь, красным — мины.",
                lines: ["Уровень " + rt.level, "Рекорд: ур. " + (bestOf("path", rt.diff).level || 0)],
                buttons: [{ act: "retry", label: "Ещё раз", primary: true }, { back: true, label: "Все игры" }]
            });
        }
        return page(g, head + body);
    }

    /* ================================================================= BAG == */
    function itemById(id) {
        for (var i = 0; i < ITEMS.length; i++) if (ITEMS[i].id === id) return ITEMS[i];
        return null;
    }

    function startBag() {
        var D = curDiff();
        rt = { id: "bag", diff: S.diff, level: 1, done: 0, score: 0, lives: D.lives, phase: "show", bag: [], options: [], selected: {}, showMs: 5600, changeNote: "" };
        setupBagRound(true);
    }

    function setupBagRound(first) {
        var D = curDiff();
        var targetSize = Math.min(8, Math.max(3, 3 + (rt.level - 1) + D.items));
        if (first || !rt.bag.length) {
            rt.bag = pick(ITEMS, targetSize).map(function (it) { return it.id; });
            rt.changeNote = "Собери сумку в дорогу";
        } else {
            var bag = rt.bag.slice();
            var avail = ITEMS.filter(function (it) { return bag.indexOf(it.id) < 0; }).map(function (it) { return it.id; });
            if (bag.length < targetSize && avail.length) {
                bag.push(avail[randInt(avail.length)]);
                rt.changeNote = "В сумке пополнение";
            } else if (avail.length) {
                var slot = randInt(bag.length);
                bag[slot] = avail[randInt(avail.length)];
                rt.changeNote = "Один предмет заменён";
            } else {
                rt.changeNote = "Запомни состав сумки";
            }
            rt.bag = bag;
        }
        var decoys = ITEMS.filter(function (it) { return rt.bag.indexOf(it.id) < 0; }).map(function (it) { return it.id; });
        var total = Math.min(11, Math.max(8, rt.bag.length + 4 + D.targets));
        var opts = rt.bag.slice();
        var extra = pick(decoys, Math.max(0, total - opts.length));
        opts = opts.concat(extra);
        rt.options = shuffle(opts);
        rt.selected = {};
        rt.phase = "show";
        rt.showMs = Math.round(Math.max(3600, 5600 - (rt.level - 1) * 260) * D.time);
        renderGame();
        startCountdown(rt.showMs, function () {
            if (!rt || rt.id !== "bag" || rt.phase !== "show") return;
            rt.phase = "pick";
            renderGame();
        });
    }

    function bagSelectedCount() { return Object.keys(rt.selected).length; }

    function bagAction(act, btn) {
        if (!rt || rt.id !== "bag") return;
        if (act === "bag-next" && rt.phase === "ok") {
            rt.level++;
            setupBagRound(false);
            return;
        }
        if (act === "bag-continue" && rt.phase === "wrong") {
            setupBagRound(false);
            return;
        }
        if (act === "bag-toggle" && rt.phase === "pick") {
            var id = btn.getAttribute("data-id");
            if (!id) return;
            if (rt.selected[id]) delete rt.selected[id]; else rt.selected[id] = true;
            renderGame();
            return;
        }
        if (act === "bag-check" && rt.phase === "pick") {
            if (!bagSelectedCount()) return;
            var ok = true;
            for (var i = 0; i < rt.bag.length; i++) if (!rt.selected[rt.bag[i]]) { ok = false; break; }
            if (bagSelectedCount() !== rt.bag.length) ok = false;
            if (ok) {
                rt.done++;
                rt.score += 15 * rt.level;
                maxBest("bag", { level: rt.done, score: rt.score }, rt.diff);
                rt.phase = "ok";
            } else {
                rt.lives--;
                if (rt.lives <= 0) {
                    maxBest("bag", { level: rt.done, score: rt.score }, rt.diff);
                    rt.phase = "over";
                } else {
                    rt.phase = "wrong";
                }
            }
            renderGame();
        }
    }

    function bagCorrectText() {
        return rt.bag.map(function (id) { var it = itemById(id); return it ? it.e + " " + it.n : id; }).join(", ");
    }

    function bagHtml(g) {
        var head = '<div class="gm-status">' +
            '<span class="gm-chip gm-chip-amber">' + icon("bag", 13) + '<span>Уровень ' + rt.level + '</span></span>' +
            '<span class="gm-chip">' + icon("heart", 13) + '<span>Жизни: ' + rt.lives + '</span></span>' +
            '<span class="gm-chip">' + icon("trophy", 13) + '<span>' + rt.score + ' очк.</span></span>' +
            diffChip(rt.diff) +
            '</div>';
        var body = "";
        if (rt.phase === "show") {
            var cards = rt.bag.map(function (id) {
                var it = itemById(id);
                if (!it) return "";
                return '<div class="gm-bag-item"><span class="gm-bag-e">' + it.e + '</span><span class="gm-bag-n">' + esc(it.n) + '</span></div>';
            }).join('');
            body = '<div class="gm-stage gm-stage-center">' +
                '<p class="gm-bag-note">' + esc(rt.changeNote || "Сумка в дорогу") + '</p>' +
                '<p class="gm-instruction">Запомни, что лежит в сумке.</p>' +
                '<div class="gm-bag-grid">' + cards + '</div>' +
                timerBox("Сумка закроется", rt.showMs) +
                '</div>';
        } else if (rt.phase === "pick" || rt.phase === "wrong" || rt.phase === "over") {
            var optsHtml = rt.options.map(function (id) {
                var it = itemById(id);
                if (!it) return "";
                var inBag = rt.bag.indexOf(id) >= 0;
                var sel = !!rt.selected[id];
                var cls = "gm-opt";
                if (rt.phase === "pick") {
                    if (sel) cls += " is-on";
                } else {
                    if (inBag) cls += " is-correct";
                    else if (sel) cls += " is-wrong";
                }
                var dis = rt.phase === "pick" ? "" : " disabled";
                return '<button type="button" class="' + cls + '" data-g-act="bag-toggle" data-id="' + id + '"' + dis + '>' +
                    '<span class="gm-opt-e">' + it.e + '</span><span class="gm-opt-n">' + esc(it.n) + '</span></button>';
            }).join('');
            body = '<div class="gm-stage gm-stage-center">' +
                (rt.phase === "pick"
                    ? '<p class="gm-instruction">Отметь всё, что лежало в сумке. <b>' + bagSelectedCount() + ' / ' + rt.bag.length + '</b></p>'
                    : '<p class="gm-instruction">В сумке лежали: <b>' + esc(bagCorrectText()) + '</b></p>') +
                '<div class="gm-opt-grid">' + optsHtml + '</div>';
            if (rt.phase === "pick") {
                body += '<div class="gm-check-row"><button type="button" class="gm-btn gm-btn-amber gm-btn-lg" data-g-act="bag-check">Проверить</button></div>';
            }
            body += '</div>';
        }
        if (rt.phase === "ok") {
            body += resultBox({
                icon: "check", title: "Сумка собрана точно", score: rt.score,
                sub: "На следующем уровне в сумке снова будут изменения.",
                lines: ["Уровень " + rt.level, "Пройдено уровней: " + rt.done],
                buttons: [{ act: "bag-next", label: "Следующий уровень", primary: true }, { back: true, label: "Все игры" }]
            });
        } else if (rt.phase === "wrong") {
            body += resultBox({
                icon: "rotate", title: "Не весь состав",
                sub: "Зелёным отмечено, что было в сумке. Попробуй следующую.",
                lines: ["Осталось жизней: " + rt.lives, "Счёт: " + rt.score],
                buttons: [{ act: "bag-continue", label: "Продолжить", primary: true }, { back: true, label: "Все игры" }]
            });
        } else if (rt.phase === "over") {
            body += resultBox({
                icon: "rotate", title: "Сумка закрылась", score: rt.score,
                sub: "Правильный состав: " + bagCorrectText(),
                lines: ["Пройдено уровней: " + rt.done, "Рекорд: ур. " + (bestOf("bag", rt.diff).level || 0)],
                buttons: [{ act: "retry", label: "Ещё раз", primary: true }, { back: true, label: "Все игры" }]
            });
        }
        return page(g, head + body);
    }

    /* ---------------------------------------------------------- dispatchers -- */
    function renderGame() {
        if (!root) return;
        if (!S.activeGame) { renderHub(); return; }
        var g = gameById(S.activeGame);
        if (!g) { S.activeGame = null; renderHub(); return; }
        var html = "";
        switch (S.activeGame) {
            case "matrix": html = matrixHtml(g); break;
            case "phone": html = phoneHtml(g); break;
            case "names": html = namesHtml(g); break;
            case "nback": html = nbackHtml(g); break;
            case "path": html = pathHtml(g); break;
            case "bag": html = bagHtml(g); break;
            default: html = ""; break;
        }
        root.innerHTML = html;
    }

    function startGame(id) {
        if (!gameById(id)) return;
        clearTimers();
        rt = null;
        S.activeGame = id;
        S.stats.plays = (Number(S.stats.plays) || 0) + 1;
        saveStats();
        try { window.scrollTo(0, 0); } catch (e) { }
        switch (id) {
            case "matrix": startMatrix(); break;
            case "phone": startPhone(); break;
            case "names": startNames(); break;
            case "nback": startNback(); break;
            case "path": startPath(); break;
            case "bag": startBag(); break;
        }
    }

    function stopActiveGame() {
        clearTimers();
        rt = null;
        S.activeGame = null;
    }

    function backToHub() {
        stopActiveGame();
        renderHub();
        try { window.scrollTo(0, 0); } catch (e) { }
    }

    function handleAction(act, btn) {
        if (!act) return;
        if (act === "retry") { startGame(S.activeGame); return; }
        switch (S.activeGame) {
            case "matrix": matrixAction(act, btn); break;
            case "phone": phoneAction(act); break;
            case "names": namesAction(act, btn); break;
            case "nback": nbackAction(act); break;
            case "path": pathAction(act, btn); break;
            case "bag": bagAction(act, btn); break;
        }
    }

    function bindRoot() {
        if (!root || root.__gmBound) return;
        root.__gmBound = true;
        root.addEventListener("click", function (ev) {
            var t = ev.target;
            while (t && t !== root) {
                if (t.getAttribute) {
                    var open = t.getAttribute("data-g-open");
                    if (open) {
                        ev.preventDefault();
                        if (!S.activeGame) startGame(open);
                        return;
                    }
                    var back = t.getAttribute("data-g-back");
                    if (back) {
                        ev.preventDefault();
                        backToHub();
                        return;
                    }
                    var diffKey = t.getAttribute("data-g-diff");
                    if (diffKey && DIFFS[diffKey]) {
                        ev.preventDefault();
                        if (!S.activeGame) {
                            S.diff = diffKey;
                            S.stats.diff = diffKey;
                            saveStats();
                            renderHub();
                        }
                        return;
                    }
                    var act = t.getAttribute("data-g-act");
                    if (act) {
                        ev.preventDefault();
                        handleAction(act, t);
                        return;
                    }
                }
                t = t.parentNode;
            }
        });
        root.addEventListener("keydown", function (ev) {
            if (ev.key === "Enter" || ev.keyCode === 13) {
                var t = ev.target;
                if (t && t.id === "gm-phone-input") {
                    ev.preventDefault();
                    phoneEvaluate();
                }
            }
        });
    }

    function hookSwitch() {
        if (window.__GM_SWITCH_HOOKED) return;
        if (typeof window.switchView !== "function") return;
        var prev = window.switchView;
        window.switchView = function (name) {
            if (name !== "games" && S.activeGame) stopActiveGame();
            var out = prev.apply(this, arguments);
            if (name === "games") render();
            return out;
        };
        window.__GM_SWITCH_HOOKED = true;
    }

    function render() {
        root = root || document.getElementById("view-games");
        if (!root) return;
        injectStyle();
        hookSwitch();
        bindRoot();
        if (S.activeGame) return;
        renderHub();
    }

    /* ----------------------------------------------------------- public API -- */
    window.GamesModule = {
        render: render,
        open: function (id) { if (gameById(id)) startGame(id); },
        stop: function () { backToHub(); },
        games: GAMES.map(function (g) { return g.id; }),
        stats: function () { return { plays: S.stats.plays, best: S.stats.best, diff: S.diff }; },
        difficulty: function (key) {
            if (!DIFFS[key]) return S.diff;
            S.diff = key;
            S.stats.diff = key;
            saveStats();
            if (!S.activeGame) renderHub();
            return S.diff;
        }
    };
    window.__GAMES = window.GamesModule;
    /* loader/renderAll ищут модуль по имени <view>Module */
    window.gamesModule = window.GamesModule;

    if (!S.stats) S.stats = loadStats();
    S.diff = (S.stats && DIFFS[S.stats.diff]) ? S.stats.diff : "medium";

    // Модуль может загрузиться до/после появления #view-games.
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", render);
    } else {
        render();
    }
    setTimeout(render, 0);
})();
