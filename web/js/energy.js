/* ============================================================
   ЭНЕРГИЯ.JS — окна энергии (SYNAPSE)
   Раз в 2-3 часа человек ставит энергию ползунком 0-100.
   Через 14 дней с данными строится личная карта: средняя по слотам,
   пики и провалы по часам, совет «сложное на пик, рутину на провал».
   Данные: state.modules.energy.points = [{ d: "YYYY-MM-DD", t: "HH:MM", v: 0..100 }]
   Лимит 200 последних точек. Внешних запросов нет.
   ============================================================ */
(function () {
    "use strict";

    var MAX_POINTS = 200;
    var MIN_DAYS = 14;
    var MOD = "energy";
    var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
    var TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
    var RING_R = 56;
    var RING_C = 2 * Math.PI * RING_R;

    var SLOTS = [
        { id: "morning", label: "УТРО", from: 6, to: 11, hint: "6-11" },
        { id: "day", label: "ДЕНЬ", from: 11, to: 16, hint: "11-16" },
        { id: "evening", label: "ВЕЧЕР", from: 16, to: 21, hint: "16-21" },
        { id: "night", label: "НОЧЬ", from: 21, to: 6, hint: "21-6" }
    ];

    var SLOT_NAMES = { morning: "Утро", day: "День", evening: "Вечер", night: "Ночь" };

    var UI = { v: 50, msg: "", lastSnap: null, target: null };

    function sb() { return (typeof window !== "undefined" && window) ? window : ((typeof self !== "undefined" && self) ? self : {}); }

    function esc(v) {
        try { if (typeof sb().escHtml === "function") return sb().escHtml(v); } catch (e) {}
        return String(v == null ? "" : v)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function pad2(n) { return (n < 10 ? "0" : "") + n; }

    function isoOf(v) {
        if (v instanceof Date) {
            if (isNaN(v.getTime())) return "";
            return v.getFullYear() + "-" + pad2(v.getMonth() + 1) + "-" + pad2(v.getDate());
        }
        var s = String(v == null ? "" : v).trim();
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
        if (m) return m[1] + "-" + m[2] + "-" + m[3];
        m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
        if (m) return m[3] + "-" + pad2(Number(m[2])) + "-" + pad2(Number(m[1]));
        return "";
    }

    function todayIso() {
        try {
            var w = sb();
            if (typeof w.todayIso === "function") { var t = isoOf(w.todayIso()); if (t) return t; }
            if (w.state && typeof w.state.lastActive === "string") { var t2 = isoOf(w.state.lastActive); if (t2) return t2; }
        } catch (e) {}
        return isoOf(new Date());
    }

    function nowTime() { var d = new Date(); return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }

    function timeOf(v) {
        var m = TIME_RE.exec(String(v == null ? "" : v).trim());
        return m ? pad2(parseInt(m[1], 10)) + ":" + m[2] : "";
    }

    function hourOf(t) {
        var h = parseInt(String(t || "").slice(0, 2), 10);
        return isFinite(h) ? h : 0;
    }

    function num(v) { var n = Math.round(Number(v)); return isFinite(n) ? n : 0; }
    function clampV(v) { var n = num(v); return n < 0 ? 0 : (n > 100 ? 100 : n); }

    function slotOf(h) {
        for (var i = 0; i < SLOTS.length; i++) {
            var s = SLOTS[i];
            if (s.from < s.to) { if (h >= s.from && h < s.to) return s.id; }
            else if (h >= s.from || h < s.to) return s.id;
        }
        return "night";
    }

    function modsOf(st) {
        var s = st && typeof st === "object" ? st : {};
        if (!s.modules || typeof s.modules !== "object" || Array.isArray(s.modules)) s.modules = {};
        var e = s.modules[MOD];
        if (!e || typeof e !== "object" || Array.isArray(e)) e = s.modules[MOD] = {};
        return e;
    }

    function normPoint(p) {
        if (!p || typeof p !== "object") return null;
        var t = timeOf(p.t);
        if (!t) return null;
        if (p.v == null || (typeof p.v !== "number" && typeof p.v !== "string")) return null;
        if (String(p.v).trim() === "" || !isFinite(Number(p.v))) return null;
        return { d: isoOf(p.d) || todayIso(), t: t, v: clampV(p.v) };
    }

    function normalizeState(st) {
        var s = st === undefined || st === null ? (sb().state || {}) : st;
        var e = modsOf(s);
        var raw = Array.isArray(e.points) ? e.points : [];
        var list = [];
        for (var i = 0; i < raw.length; i++) {
            var p = normPoint(raw[i]);
            if (p) list.push(p);
        }
        list.sort(function (a, b) {
            if (a.d !== b.d) return a.d < b.d ? -1 : 1;
            return a.t < b.t ? -1 : (a.t > b.t ? 1 : 0);
        });
        if (list.length > MAX_POINTS) list = list.slice(list.length - MAX_POINTS);
        e.points = list;
        e.ver = 1;
        return e;
    }

    function log(v, when) {
        var w = sb();
        var st = w.state || {};
        var e = normalizeState(st);
        var d = todayIso();
        var t = nowTime();
        if (when && typeof when === "object") {
            d = isoOf(when.d) || d;
            t = timeOf(when.t) || t;
        }
        var p = { d: d, t: t, v: clampV(v === undefined ? UI.v : v) };
        e.points.push(p);
        if (e.points.length > MAX_POINTS) e.points = e.points.slice(e.points.length - MAX_POINTS);
        UI.v = p.v;
        UI.msg = "Записал: " + p.v + "/100";
        /* серия дней учитывает и отметку энергии */
        try { if (w.StreakModule && typeof w.StreakModule.mark === "function") w.StreakModule.mark(p.d); } catch (e2) {}
        try { if (typeof w.saveState === "function") w.saveState(); } catch (e3) {}
        return p;
    }

    function slots(st) {
        var e = normalizeState(st === undefined || st === null ? (sb().state || {}) : st);
        var acc = {};
        SLOTS.forEach(function (s) { acc[s.id] = { sum: 0, n: 0 }; });
        e.points.forEach(function (p) {
            var a = acc[slotOf(hourOf(p.t))];
            a.sum += p.v;
            a.n += 1;
        });
        return SLOTS.map(function (s) {
            var a = acc[s.id];
            return { id: s.id, label: s.label, hint: s.hint, from: s.from, to: s.to, count: a.n, avg: a.n ? Math.round(a.sum / a.n) : null };
        });
    }

    function hourAvg(pts) {
        var sums = [], counts = [];
        for (var i = 0; i < 24; i++) { sums.push(0); counts.push(0); }
        pts.forEach(function (p) {
            var h = hourOf(p.t);
            if (h < 0 || h > 23) return;
            sums[h] += p.v;
            counts[h] += 1;
        });
        var out = [];
        for (var k = 0; k < 24; k++) out.push(counts[k] ? Math.round(sums[k] / counts[k]) : null);
        return out;
    }

    function dayCount(pts) {
        var set = {};
        pts.forEach(function (p) { if (p.d) set[p.d] = 1; });
        return Object.keys(set).length;
    }

    function ranges(arr) {
        var hours = arr.map(function (x) { return x.h; }).sort(function (a, b) { return a - b; });
        var out = [], start = null, prev = null;
        hours.forEach(function (h) {
            if (start === null) { start = h; prev = h; return; }
            if (h === prev + 1) { prev = h; return; }
            out.push(start === prev ? pad2(start) : pad2(start) + "-" + pad2(prev));
            start = h;
            prev = h;
        });
        if (start !== null) out.push(start === prev ? pad2(start) : pad2(start) + "-" + pad2(prev));
        return out.join(", ");
    }

    function snapshot(st) {
        var s = st === undefined || st === null ? (sb().state || {}) : st;
        var e = normalizeState(s);
        var pts = e.points;
        var days = dayCount(pts);
        var byHour = hourAvg(pts);
        var hours = [];
        for (var i = 0; i < 24; i++) if (byHour[i] !== null) hours.push({ h: i, avg: byHour[i] });
        var best = hours.length ? Math.max.apply(null, hours.map(function (x) { return x.avg; })) : 0;
        var worst = hours.length ? Math.min.apply(null, hours.map(function (x) { return x.avg; })) : 0;
        var peaks = hours.filter(function (x) { return x.avg >= best - 4; }).slice(0, 3);
        if (!peaks.length) peaks = hours.slice().sort(function (a, b) { return b.avg - a.avg; }).slice(0, 1);
        var dips = hours.filter(function (x) { return x.avg <= worst + 4; }).slice(0, 3);
        if (!dips.length) dips = hours.slice().sort(function (a, b) { return a.avg - b.avg; }).slice(0, 1);
        var total = 0;
        pts.forEach(function (p) { total += p.v; });
        return {
            points: pts,
            count: pts.length,
            days: days,
            need: MIN_DAYS,
            ready: days >= MIN_DAYS,
            byHour: byHour,
            slots: slots(s),
            peaks: peaks,
            dips: dips,
            avg: pts.length ? Math.round(total / pts.length) : null,
            peakText: peaks.length ? ranges(peaks) : "",
            dipText: dips.length ? ranges(dips) : "",
            text: days >= MIN_DAYS ? "" : ("Набралось " + days + " из " + MIN_DAYS + " дней.")
        };
    }

    /* ============================================================
       ОФОРМЛЕНИЕ. CSS привязан к #view-energy .en-wrap, чтобы
       перекрывать старые правила ui_screens (у них тот же id).
       ============================================================ */

    var P = "#view-energy .en-wrap";

    function css() {
        return [
            /* --- каркас --- */
            "#view-energy{" +
                "--en-amber:var(--ink);--en-hi:#1e1b16;--en-dim:#35332d;--en-text:#1e1b16;--en-mute:#6f6759;" +
                "--en-line:rgba(30,27,22,.12);--en-panel:#faf7ef;--en-ok:#566b4a;}",
            P + "{display:flex;flex-direction:column;gap:14px;font-family:var(--u2-sans,'Segoe UI',system-ui,-apple-system,Roboto,sans-serif);color:var(--en-text);}",
            P + " .en-card{position:relative;overflow:hidden;margin:0;padding:18px 16px 16px;border-radius:20px;" +
                "border:1px solid rgba(44,40,34,.085);" +
                "background:radial-gradient(120% 90% at 100% 0,rgba(42,38,32,.075),transparent 55%),radial-gradient(90% 80% at 0 100%,rgba(42,38,32,.055),transparent 60%),linear-gradient(180deg,#f1ebe0 0%,#f1ebe0 100%);" +
                "box-shadow:0 14px 34px rgba(248,244,235,.36),inset 0 1px 0 rgba(28,26,22,.035);" +
                "animation:enRise .55s cubic-bezier(.22,.61,.36,1) both;animation-delay:var(--en-d,0ms);}",
            P + " .en-card::before{content:'';position:absolute;left:18px;right:18px;top:0;height:1px;pointer-events:none;" +
                "background:linear-gradient(90deg,transparent,rgba(42,38,32,.34),transparent);}",
            P + " .en-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 14px;}",
            P + " .en-h{margin:0;display:flex;align-items:center;gap:8px;font-family:var(--u2-mono,'JetBrains Mono',ui-monospace,Consolas,monospace);" +
                "font-size:10px;font-weight:600;line-height:1.4;letter-spacing:.14em;text-transform:uppercase;color:var(--en-amber);}",
            P + " .en-h::before{content:'';flex:0 0 5px;width:5px;height:5px;border-radius:50%;background:var(--ink);box-shadow:0 0 8px rgba(42,38,32,.85);}",
            P + " .en-sub{margin:0;font-family:var(--u2-sans);font-size:11.5px;line-height:1.6;color:var(--en-mute);}",
            P + " .en-badge{flex:0 0 auto;font-family:var(--u2-mono,monospace);font-size:9.5px;font-weight:600;line-height:1;letter-spacing:.04em;white-space:nowrap;" +
                "padding:5px 9px;border-radius:999px;border:1px solid rgba(42,38,32,.24);background:rgba(42,38,32,.08);color:var(--en-hi);text-transform:none;}",

            /* --- герой: заряд сейчас --- */
            P + " .en-hero-main{display:flex;align-items:center;gap:16px;}",
            P + " .en-gauge{position:relative;flex:0 0 132px;width:132px;height:132px;display:flex;align-items:center;justify-content:center;}",
            P + " .en-gauge svg{position:absolute;inset:0;display:block;width:132px;height:132px;overflow:visible;}",
            P + " .en-gauge-c{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1;pointer-events:none;}",
            P + " .en-val{display:block;font-family:var(--u2-mono,monospace);font-size:38px;font-weight:600;line-height:.95;letter-spacing:-.02em;color:var(--ink);" +
                "text-shadow:0 0 22px rgba(42,38,32,.45);font-variant-numeric:tabular-nums;}",
            P + " .en-gauge-cap{margin-top:6px;font-family:var(--u2-mono,monospace);font-size:8px;font-weight:600;line-height:1;letter-spacing:.16em;text-transform:uppercase;color:var(--en-mute);}",
            P + " .en-ring-bg{fill:none;stroke:rgba(44,40,34,.075);stroke-width:6.5;}",
            P + " .en-ring-fg{fill:none;stroke:url(#enRingGrad);stroke-width:6.5;stroke-linecap:round;transition:stroke-dashoffset .4s cubic-bezier(.22,.61,.36,1);filter:drop-shadow(0 0 5px rgba(42,38,32,.55));}",
            P + " .en-ring-ticks{fill:none;stroke:rgba(42,38,32,.26);stroke-width:1.1;stroke-dasharray:1 10.4;stroke-linecap:round;}",
            P + " .en-side{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:9px;}",
            P + " .en-mood{display:flex;align-items:center;gap:8px;font-family:var(--u2-sans);font-size:15px;font-weight:600;line-height:1.2;letter-spacing:.01em;color:var(--en-hi);}",
            P + " .en-mood::before{content:'';flex:0 0 6px;width:6px;height:6px;border-radius:50%;background:var(--en-amber);box-shadow:0 0 0 4px rgba(42,38,32,.12);}",
            P + " .en-mood[data-lvl='low']{color:var(--ink);}",
            P + " .en-mood[data-lvl='low']::before{background:#6b6357;box-shadow:0 0 0 4px rgba(107,99,87,.15);}",
            P + " .en-mood[data-lvl='high']{color:var(--ink);}",
            P + " .en-mood[data-lvl='high']::before{background:var(--ink);box-shadow:0 0 0 4px rgba(42,38,32,.16),0 0 10px rgba(42,38,32,.65);}",
            P + " .en-slider{-webkit-appearance:none;appearance:none;display:block;width:100%;height:26px;margin:0;padding:0;background:transparent;cursor:pointer;touch-action:pan-y;outline:none;}",
            P + " .en-slider::-webkit-slider-runnable-track{height:6px;border-radius:999px;" +
                "background:linear-gradient(90deg,#dbd7dd 0%,#dbd7dd var(--en-fill,50%),rgba(44,40,34,.10) var(--en-fill,50%),rgba(44,40,34,.10) 100%);" +
                "box-shadow:inset 0 1px 2px rgba(248,244,235,.45);}",
            P + " .en-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:22px;height:22px;margin-top:-8px;border-radius:50%;" +
                "border:2px solid #dbd7dd;background:radial-gradient(circle at 35% 30%,#dbd7dd,#dbd7dd 58%,#35332d 100%);" +
                "box-shadow:0 0 0 4px rgba(42,38,32,.14),0 0 14px rgba(42,38,32,.6),0 2px 4px rgba(248,244,235,.5);transition:box-shadow .2s;}",
            P + " .en-slider:active::-webkit-slider-thumb{box-shadow:0 0 0 6px rgba(42,38,32,.2),0 0 18px rgba(42,38,32,.8);}",
            P + " .en-slider:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 5px rgba(42,38,32,.3),0 0 16px rgba(42,38,32,.7);}",
            P + " .en-slider::-moz-range-track{height:6px;border-radius:999px;background:rgba(44,40,34,.10);}",
            P + " .en-slider::-moz-range-progress{height:6px;border-radius:999px;background:linear-gradient(90deg,#dbd7dd,#dbd7dd);}",
            P + " .en-slider::-moz-range-thumb{width:20px;height:20px;border:2px solid #dbd7dd;border-radius:50%;background:var(--ink);box-shadow:0 0 12px rgba(42,38,32,.6);}",
            P + " .en-scale{display:flex;justify-content:space-between;margin-top:-4px;font-family:var(--u2-mono,monospace);font-size:8px;font-weight:600;line-height:1;letter-spacing:.05em;color:rgba(107,99,87,.72);}",
            P + " .en-cta-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:14px;}",
            P + " .en-btn{position:relative;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;margin:0;padding:0 20px;border-radius:14px;" +
                "border:1px solid rgba(42,38,32,.5);background:linear-gradient(180deg,#dbd7dd 0%,#dbd7dd 100%);color:#f1ebe0;" +
                "font-family:var(--u2-sans,'Segoe UI',sans-serif);font-size:13.5px;font-weight:700;line-height:1;letter-spacing:.01em;text-transform:none;cursor:pointer;" +
                "box-shadow:0 8px 22px rgba(42,38,32,.22),inset 0 1px 0 rgba(28,26,22,.45);" +
                "transition:transform .15s cubic-bezier(.22,.61,.36,1),box-shadow .2s,filter .2s;}",
            P + " .en-btn::after{content:'';position:absolute;top:-2px;bottom:-2px;left:0;width:38%;pointer-events:none;transform:translateX(-130%);" +
                "background:linear-gradient(90deg,transparent,rgba(28,26,22,.38),transparent);animation:enSheen 4.2s ease-in-out 1.4s infinite;}",
            P + " .en-btn svg{width:15px;height:15px;flex:0 0 15px;display:block;pointer-events:none;}",
            P + " .en-btn span{pointer-events:none;}",
            P + " .en-btn:hover{filter:brightness(1.06);box-shadow:0 10px 26px rgba(42,38,32,.32),inset 0 1px 0 rgba(28,26,22,.5);}",
            P + " .en-btn:active{transform:scale(.97);}",
            P + " .en-btn:focus-visible{outline:2px solid #dbd7dd;outline-offset:2px;}",
            P + " .en-msg{display:inline-flex;align-items:center;gap:6px;font-family:var(--u2-sans);font-size:12px;font-weight:600;line-height:1.3;color:var(--ink);" +
                "padding:7px 11px;border-radius:999px;border:1px solid rgba(42,38,32,.25);background:rgba(42,38,32,.08);animation:enPop .32s cubic-bezier(.22,.61,.36,1) both;}",
            P + " .en-msg::before{content:'\\2713';font-size:11px;color:#486a53;}",
            P + " .en-hint{display:flex;align-items:center;gap:7px;margin-top:12px;font-family:var(--u2-sans);font-size:11px;line-height:1.5;color:rgba(107,99,87,.92);}",
            P + " .en-hint::before{content:'';flex:0 0 14px;width:14px;height:1px;background:rgba(42,38,32,.4);}",

            /* --- карта энергии: прогресс --- */
            P + " .en-progress{height:6px;border-radius:999px;background:rgba(44,40,34,.08);overflow:hidden;margin:0 0 12px;}",
            P + " .en-progress i{display:block;height:100%;width:var(--en-p,0%);transform-origin:0 50%;border-radius:999px;background:linear-gradient(90deg,#35332d,#dbd7dd);box-shadow:0 0 10px rgba(42,38,32,.5);animation:enGrow .9s cubic-bezier(.22,.61,.36,1) both;}",
            P + " .en-dots{display:flex;gap:5px;margin:13px 0 4px;}",
            P + " .en-dots i{flex:1 1 0;height:4px;border-radius:2px;background:rgba(44,40,34,.09);}",
            P + " .en-dots i.on{background:linear-gradient(90deg,#dbd7dd,#dbd7dd);box-shadow:0 0 6px rgba(42,38,32,.45);}",
            P + " .en-dot-cap{display:flex;justify-content:space-between;margin-bottom:3px;font-family:var(--u2-mono,monospace);font-size:8.5px;font-weight:600;line-height:1.3;letter-spacing:.05em;color:rgba(107,99,87,.82);}",

            /* --- карта энергии: готовая сводка --- */
            P + " .en-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0 0 12px;}",
            P + " .en-stat{display:flex;flex-direction:column;gap:4px;min-width:0;padding:10px 12px;border-radius:14px;background:rgba(28,26,22,.025);border:1px solid rgba(44,40,34,.06);}",
            P + " .en-stat b{font-family:var(--u2-mono,monospace);font-size:21px;font-weight:600;line-height:1.05;letter-spacing:-.01em;color:var(--ink);}",
            P + " .en-stat span{font-family:var(--u2-mono,monospace);font-size:8.5px;font-weight:600;line-height:1.3;letter-spacing:.08em;text-transform:uppercase;color:var(--en-mute);white-space:nowrap;}",
            P + " .en-slots{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0 0 12px;}",
            P + " .en-slot{display:flex;align-items:center;justify-content:flex-start;gap:9px;margin:0;padding:10px;border-radius:14px;min-width:0;" +
                "border:1px solid rgba(44,40,34,.065);border-bottom:1px solid rgba(44,40,34,.065);background:linear-gradient(160deg,rgba(28,26,22,.035),rgba(28,26,22,.012));}",
            P + " .en-slot-ico{display:flex;align-items:center;justify-content:center;flex:0 0 30px;width:30px;height:30px;border-radius:10px;color:var(--ink);background:rgba(42,38,32,.09);border:1px solid rgba(42,38,32,.16);}",
            P + " .en-slot-ico svg{display:block;width:17px;height:17px;}",
            P + " .en-slot-body{flex:1 1 auto;min-width:0;}",
            P + " .en-slot-top{display:flex;align-items:baseline;justify-content:space-between;gap:5px;line-height:1.2;}",
            P + " .en-slot-name{font-family:var(--u2-sans);font-size:12px;font-weight:600;line-height:1.2;letter-spacing:.01em;color:#2c2822;}",
            P + " .en-slot-hint{font-family:var(--u2-mono,monospace);font-size:8px;font-weight:500;line-height:1;letter-spacing:.02em;color:rgba(107,99,87,.8);}",
            P + " .en-slot-bar{height:3px;border-radius:2px;background:rgba(44,40,34,.08);margin-top:6px;overflow:hidden;}",
            P + " .en-slot-bar i{display:block;height:100%;width:var(--en-w,0%);transform-origin:0 50%;border-radius:2px;background:linear-gradient(90deg,#35332d,#dbd7dd);animation:enGrow .9s cubic-bezier(.22,.61,.36,1) both;animation-delay:var(--en-d,0ms);}",
            P + " .en-slot-val{flex:0 0 auto;min-width:28px;text-align:right;font-family:var(--u2-mono,monospace);font-size:17px;font-weight:600;line-height:1;color:var(--ink);font-variant-numeric:tabular-nums;}",
            P + " .en-slot-val.none{font-size:13px;font-weight:500;color:rgba(107,99,87,.7);}",
            P + " .en-tips{display:flex;flex-wrap:wrap;gap:8px;margin:2px 0 10px;}",
            P + " .en-chip{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;padding:6px 10px;border-radius:999px;border:1px solid rgba(44,40,34,.08);background:rgba(28,26,22,.025);font-family:var(--u2-sans);font-size:10.5px;font-weight:500;line-height:1.2;color:var(--en-mute);}",
            P + " .en-chip i{flex:0 0 6px;width:6px;height:6px;border-radius:50%;background:#6b6357;}",
            P + " .en-chip b{font-family:var(--u2-mono,monospace);font-size:10.5px;font-weight:600;letter-spacing:.01em;color:#2c2822;}",
            P + " .en-chip.peak{border-color:rgba(42,38,32,.22);background:rgba(42,38,32,.06);}",
            P + " .en-chip.peak i{background:var(--ink);box-shadow:0 0 8px rgba(42,38,32,.7);}",
            P + " .en-chip.peak b{color:var(--ink);}",
            P + " .en-chip.dip i{background:#35332d;}",
            P + " .en-advice{display:flex;gap:9px;align-items:flex-start;padding:11px 12px;border-radius:14px;border:1px solid rgba(44,40,34,.06);border-left:2px solid rgba(42,38,32,.55);" +
                "background:linear-gradient(90deg,rgba(42,38,32,.055),rgba(42,38,32,.012));font-family:var(--u2-sans);font-size:11.5px;line-height:1.62;color:#6b6357;}",
            P + " .en-advice svg{flex:0 0 15px;width:15px;height:15px;display:block;margin-top:2px;color:var(--ink);}",
            P + " .en-advice b{font-weight:600;color:var(--ink);}",

            /* --- графики --- */
            P + " .en-chart-meta{flex:0 0 auto;font-family:var(--u2-mono,monospace);font-size:9px;font-weight:500;line-height:1.2;letter-spacing:.02em;color:rgba(107,99,87,.85);white-space:nowrap;}",
            P + " .en-chart > svg," + P + " .en-clock > svg{display:block;width:100%;height:auto;overflow:visible;}",
            P + " .en-chart .en-grid{stroke:rgba(44,40,34,.06);stroke-width:1;stroke-dasharray:2 5;}",
            P + " .en-card svg text.en-axis{fill:rgba(107,99,87,.66);font-family:var(--u2-mono,ui-monospace,monospace);font-size:7.5px;font-weight:500;letter-spacing:.04em;text-transform:none;}",
            P + " .en-card svg text.en-chart-note{fill:rgba(107,99,87,.78);font-family:var(--u2-mono,ui-monospace,monospace);font-size:8.5px;font-weight:500;letter-spacing:.05em;text-transform:none;}",
            P + " .en-card svg text.en-slotlab{fill:rgba(42,38,32,.5);font-family:var(--u2-mono,ui-monospace,monospace);font-size:7px;font-weight:600;letter-spacing:.09em;text-transform:uppercase;}",
            P + " .en-area{fill:url(#enGrad);opacity:0;animation:enFade 1.1s ease .3s forwards;}",
            P + " .en-line{fill:none;stroke:url(#enStroke);stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1;animation:enDraw 1.55s cubic-bezier(.3,.5,.3,1) .08s forwards;filter:drop-shadow(0 0 4px rgba(42,38,32,.45));}",
            P + " .en-line.en-line-empty{stroke:rgba(42,38,32,.32);stroke-width:1.4;stroke-dasharray:3 6;stroke-dashoffset:0;animation:none;filter:none;}",
            P + " .en-empty-area{fill:url(#enGrad);opacity:.22;}",
            P + " .en-guide{stroke:rgba(42,38,32,.22);stroke-width:1;stroke-dasharray:2 4;}",
            P + " .en-spark-halo{fill:rgba(42,38,32,.16);transform-box:fill-box;transform-origin:center;animation:enHalo 2.8s ease-in-out infinite;}",
            P + " .en-spark{fill:var(--ink);filter:drop-shadow(0 0 5px rgba(42,38,32,.9));}",
            P + " .en-bars .en-bar{fill:url(#enBarGrad);transform-box:fill-box;transform-origin:50% 100%;animation:enBar .7s cubic-bezier(.22,.61,.36,1) both;animation-delay:var(--en-d,0ms);}",
            P + " .en-bars .en-bar.hi{fill:url(#enBarHi);}",
            P + " .en-bars .en-bar.lo{fill:rgba(107,99,87,.52);}",
            P + " .en-bars .en-bar.empty{fill:rgba(44,40,34,.15);animation:none;}",
            P + " .en-slotline{stroke:rgba(44,40,34,.05);stroke-width:1;}",
            P + " .en-base{stroke:rgba(44,40,34,.1);stroke-width:1;}",
            P + " .en-legend{display:flex;justify-content:space-between;gap:6px 12px;flex-wrap:wrap;margin-top:9px;font-family:var(--u2-mono,monospace);font-size:9.5px;font-weight:500;line-height:1.5;letter-spacing:.02em;text-transform:none;color:rgba(107,99,87,.85);}",
            P + " .en-legend span{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;}",
            P + " .en-legend span:first-child::before{content:'';width:12px;height:2px;border-radius:2px;background:linear-gradient(90deg,#dbd7dd,#dbd7dd);}",

            /* ======== ПОЛЕВАЯ ПРАВКА: прибор на бумаге, чернила + терракота ======== */
            P + " .en-card{background:#faf7ef;border:1px solid #cfc4b0;border-radius:4px;box-shadow:none;padding:18px 16px 16px;}",
            P + " .en-card::before{display:none;}",
            P + " .en-head{align-items:baseline;margin:0 0 15px;padding-bottom:10px;border-bottom:1px solid #ded5c3;}",
            P + " .en-h{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9px;font-weight:700;line-height:1.4;letter-spacing:.22em;color:var(--ink);}",
            P + " .en-h::before{content:'';flex:0 0 6px;width:6px;height:6px;border-radius:0;background:var(--ink);box-shadow:none;}",
            P + " .en-badge{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8.5px;font-weight:600;line-height:1;letter-spacing:.08em;white-space:nowrap;padding:5px 7px;border-radius:2px;border:1px solid #d9b3a6;background:#faf7ef;color:var(--ink);text-transform:uppercase;}",
            P + " .en-sub{font-family:'Golos Text',system-ui,sans-serif;font-size:12.5px;line-height:1.6;color:#443e35;}",
            P + " .en-hero-main{gap:16px;}",
            P + " .en-dial{fill:none;stroke:#d8cebb;stroke-width:1;}",
            P + " .en-tick{stroke:rgba(30,27,22,.38);stroke-width:1;stroke-linecap:butt;}",
            P + " .en-tick.major{stroke:rgba(30,27,22,.85);stroke-width:1.4;}",
            P + " .en-val{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:42px;font-weight:500;line-height:.95;letter-spacing:-.02em;color:#1e1b16;text-shadow:none;font-variant-numeric:tabular-nums;}",
            P + " .en-gauge-cap{margin-top:7px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8px;font-weight:600;line-height:1;letter-spacing:.2em;color:#6f6759;}",
            P + " .en-ring-bg{fill:none;stroke:#e2d8c5;stroke-width:6.5;}",
            P + " .en-ring-fg{fill:none;stroke:var(--ink);stroke-width:6.5;stroke-linecap:butt;filter:none;transition:stroke-dashoffset .4s cubic-bezier(.22,.61,.36,1);}",
            P + " .en-mood{font-family:'Literata',Georgia,'Times New Roman',serif;font-size:18px;font-weight:500;line-height:1.2;letter-spacing:0;color:#1e1b16;}",
            P + " .en-mood::before{content:'';flex:0 0 6px;width:6px;height:6px;border-radius:0;background:var(--ink);box-shadow:none;}",
            P + " .en-mood[data-lvl='low']{color:#6f6759;}",
            P + " .en-mood[data-lvl='low']::before{background:#6f6759;box-shadow:none;}",
            P + " .en-mood[data-lvl='high']{color:#1e1b16;}",
            P + " .en-mood[data-lvl='high']::before{background:var(--ink);box-shadow:none;}",
            P + " .en-slider{height:24px;}",
            P + " .en-slider::-webkit-slider-runnable-track{height:4px;border-radius:0;background:linear-gradient(90deg,#dbd7dd 0%,#dbd7dd var(--en-fill,50%),rgba(30,27,22,.14) var(--en-fill,50%),rgba(30,27,22,.14) 100%);box-shadow:none;}",
            P + " .en-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:16px;height:16px;margin-top:-6px;border-radius:50%;border:2px solid #faf7ef;background:var(--ink);box-shadow:none;outline:1px solid #dbd7dd;transition:outline .2s;}",
            P + " .en-slider:active::-webkit-slider-thumb{outline:2px solid #35332d;}",
            P + " .en-slider:focus-visible::-webkit-slider-thumb{outline:2px solid #dbd7dd;outline-offset:2px;}",
            P + " .en-slider::-moz-range-track{height:4px;border-radius:0;background:rgba(30,27,22,.14);}",
            P + " .en-slider::-moz-range-progress{height:4px;border-radius:0;background:var(--ink);}",
            P + " .en-slider::-moz-range-thumb{width:14px;height:14px;border:2px solid #faf7ef;border-radius:50%;background:var(--ink);box-shadow:none;outline:1px solid #dbd7dd;}",
            P + " .en-scale{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8.5px;font-weight:500;letter-spacing:.06em;color:#6b6357;margin-top:-2px;}",
            P + " .en-btn{border-radius:2px;border:1px solid #dbd7dd;background:var(--ink);color:#faf7ef;padding:0 18px;min-height:42px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9.5px;font-weight:700;line-height:1;letter-spacing:.16em;text-transform:uppercase;box-shadow:none;transition:background .15s,transform .15s;}",
            P + " .en-btn::after{display:none;animation:none;}",
            P + " .en-btn:hover{filter:none;background:#35332d;border-color:#35332d;box-shadow:none;}",
            P + " .en-btn:focus-visible{outline:2px solid #dbd7dd;outline-offset:3px;}",
            P + " .en-msg{border-radius:2px;border:1px solid #9aa582;background:#faf7ef;color:#566b4a;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8.5px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;padding:7px 9px;}",
            P + " .en-msg::before{color:#566b4a;}",
            P + " .en-hint{font-family:'Golos Text',system-ui,sans-serif;font-size:11.5px;line-height:1.55;color:#6f6759;gap:8px;}",
            P + " .en-hint::before{content:'';flex:0 0 14px;width:14px;height:1px;background:var(--ink);}",
            P + " .en-progress{height:4px;border-radius:0;background:rgba(30,27,22,.10);margin-bottom:13px;}",
            P + " .en-progress i{border-radius:0;background:var(--ink);box-shadow:none;}",
            P + " .en-dots{gap:4px;margin:14px 0 4px;}",
            P + " .en-dots i{height:3px;border-radius:0;background:rgba(30,27,22,.10);}",
            P + " .en-dots i.on{background:var(--ink);box-shadow:none;}",
            P + " .en-dot-cap{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8px;font-weight:500;letter-spacing:.1em;color:#6b6357;text-transform:uppercase;}",
            P + " .en-stats{gap:7px;margin-bottom:12px;}",
            P + " .en-stat{border-radius:2px;background:#f5f0e4;border:1px solid #e3dac8;padding:10px 11px;gap:5px;}",
            P + " .en-stat b{font-family:'Literata',Georgia,serif;font-size:23px;font-weight:500;line-height:1.05;letter-spacing:-.01em;color:#1e1b16;}",
            P + " .en-stat span{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8px;font-weight:500;letter-spacing:.12em;color:#6f6759;}",
            P + " .en-slots{gap:7px;}",
            P + " .en-slot{border-radius:2px;border:1px solid #e0d7c5;background:#f5f0e4;padding:10px 9px;gap:9px;}",
            P + " .en-slot-ico{flex:0 0 28px;width:28px;height:28px;border-radius:2px;color:var(--ink);background:#faf7ef;border:1px solid #cfc4b0;}",
            P + " .en-slot-ico svg{width:16px;height:16px;}",
            P + " .en-slot-name{font-family:'Golos Text',system-ui,sans-serif;font-size:12px;font-weight:600;color:#1e1b16;letter-spacing:.01em;}",
            P + " .en-slot-hint{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:7.5px;font-weight:500;letter-spacing:.04em;color:#6b6357;}",
            P + " .en-slot-bar{height:3px;border-radius:0;background:rgba(30,27,22,.10);margin-top:6px;}",
            P + " .en-slot-bar i{border-radius:0;background:var(--ink);}",
            P + " .en-slot-val{font-family:'Literata',Georgia,serif;font-size:19px;font-weight:500;color:#1e1b16;}",
            P + " .en-slot-val.none{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10px;letter-spacing:.08em;color:#9a907e;}",
            P + " .en-tips{gap:6px;margin:2px 0 10px;}",
            P + " .en-chip{border-radius:2px;border:1px solid #d9d0be;background:#faf7ef;padding:6px 8px;font-family:'Golos Text',system-ui,sans-serif;font-size:10.5px;font-weight:400;color:#6f6759;gap:6px;}",
            P + " .en-chip i{flex:0 0 6px;width:6px;height:6px;border-radius:0;background:#6f6759;}",
            P + " .en-chip b{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:9.5px;font-weight:600;color:#1e1b16;letter-spacing:.02em;}",
            P + " .en-chip.peak{border-color:#d9b3a6;background:#faf7ef;}",
            P + " .en-chip.peak i{background:var(--ink);box-shadow:none;}",
            P + " .en-chip.peak b{color:var(--ink);}",
            P + " .en-chip.dip i{background:#566b4a;}",
            P + " .en-advice{border-radius:2px;border:1px solid #e3dac8;border-left:2px solid #dbd7dd;background:#f5f0e4;padding:11px 12px;font-family:'Golos Text',system-ui,sans-serif;font-size:11.5px;line-height:1.65;color:#443e35;gap:9px;}",
            P + " .en-advice svg{color:var(--ink);}",
            P + " .en-advice b{font-weight:600;color:#1e1b16;}",
            P + " .en-chart-meta{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:8px;font-weight:500;line-height:1.2;letter-spacing:.12em;text-transform:uppercase;color:#6f6759;}",
            P + " .en-chart .en-grid{stroke:rgba(30,27,22,.14);stroke-width:1;stroke-dasharray:1 4;}",
            P + " .en-card svg text.en-axis{fill:#6b6357;font-family:'Golos Text',system-ui,sans-serif;font-size:8px;font-weight:400;letter-spacing:.02em;}",
            P + " .en-card svg text.en-chart-note{fill:#7a7162;font-family:'Golos Text',system-ui,sans-serif;font-size:9.5px;font-weight:400;letter-spacing:.01em;}",
            P + " .en-card svg text.en-slotlab{fill:#6b6357;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:7px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;}",
            P + " .en-area{fill:rgba(42,38,32,.10);opacity:0;animation:enFade 1.1s ease .3s forwards;}",
            P + " .en-line{fill:none;stroke:var(--ink);stroke-width:2;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1;animation:enDraw 1.55s cubic-bezier(.3,.5,.3,1) .08s forwards;filter:none;}",
            P + " .en-line.en-line-empty{stroke:rgba(42,38,32,.42);stroke-width:1.2;stroke-dasharray:3 5;stroke-dashoffset:0;animation:none;filter:none;}",
            P + " .en-empty-area{fill:rgba(42,38,32,.055);opacity:1;animation:none;}",
            P + " .en-guide{stroke:rgba(42,38,32,.35);stroke-width:1;stroke-dasharray:2 3;}",
            P + " .en-spark-halo{fill:none;stroke:var(--ink);stroke-width:.9;opacity:.55;animation:none;transform:none;}",
            P + " .en-spark{fill:var(--ink);stroke:#faf7ef;stroke-width:1.2;filter:none;}",
            P + " .en-bars .en-bar{fill:var(--ink);transform-box:fill-box;transform-origin:50% 100%;animation:enBar .7s cubic-bezier(.22,.61,.36,1) both;animation-delay:var(--en-d,0ms);}",
            P + " .en-bars .en-bar.hi{fill:var(--ink);}",
            P + " .en-bars .en-bar.lo{fill:#a08d77;}",
            P + " .en-bars .en-bar.empty{fill:rgba(30,27,22,.12);animation:none;}",
            P + " .en-slotline{stroke:rgba(30,27,22,.10);stroke-width:1;stroke-dasharray:1 3;}",
            P + " .en-base{stroke:rgba(30,27,22,.32);stroke-width:1;}",
            P + " .en-legend{font-family:'Golos Text',system-ui,sans-serif;font-size:10.5px;font-weight:400;line-height:1.5;letter-spacing:.01em;color:#6f6759;margin-top:10px;gap:6px 12px;}",
            P + " .en-legend span:first-child::before{content:'';width:12px;height:2px;border-radius:0;background:var(--ink);}",

            /* --- анимации --- */
            "@keyframes enRise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}",
            "@keyframes enDraw{to{stroke-dashoffset:0}}",
            "@keyframes enFade{to{opacity:1}}",
            "@keyframes enGrow{from{transform:scaleX(0)}to{transform:scaleX(1)}}",
            "@keyframes enBar{from{transform:scaleY(0);opacity:0}to{transform:scaleY(1);opacity:1}}",
            "@keyframes enPop{from{opacity:0;transform:translateY(4px) scale(.96)}to{opacity:1;transform:none}}",
            "@keyframes enHalo{0%,100%{opacity:.45;transform:scale(.85)}50%{opacity:1;transform:scale(1.25)}}",
            "@keyframes enSheen{0%{transform:translateX(-130%)}55%,100%{transform:translateX(280%)}}",

            /* --- доступность движения --- */
            "@media (prefers-reduced-motion:reduce){" +
                P + " .en-card," + P + " .en-area," + P + " .en-line," + P + " .en-bars .en-bar," + P + " .en-progress i," +
                P + " .en-slot-bar i," + P + " .en-msg," + P + " .en-spark-halo{animation:none!important;opacity:1!important;stroke-dashoffset:0!important;transform:none!important;}" +
                P + " .en-btn," + P + " .en-btn::after," + P + " .en-ring-fg{animation:none!important;transition:none!important;}" +
                P + " .en-btn::after{display:none;}" +
            "}",

            /* --- узкие экраны 360 и меньше --- */
            "@media (max-width:380px){" +
                P + " .en-card{padding:16px 13px 14px;border-radius:4px;}" +
                P + " .en-gauge{flex-basis:112px;width:112px;height:112px;}" +
                P + " .en-gauge svg{width:112px;height:112px;}" +
                P + " .en-val{font-size:33px;}" +
                P + " .en-hero-main{gap:12px;}" +
                P + " .en-mood{font-size:14px;}" +
                P + " .en-slot{gap:7px;padding:9px 8px;}" +
                P + " .en-slot-ico{flex-basis:26px;width:26px;height:26px;border-radius:2px;}" +
                P + " .en-slot-ico svg{width:15px;height:15px;}" +
                P + " .en-slot-hint{display:none;}" +
                P + " .en-slot-val{min-width:24px;font-size:15px;}" +
                P + " .en-stat{padding:9px 9px;}" +
                P + " .en-stat b{font-size:19px;}" +
                P + " .en-stats{gap:6px;}" +
                P + " .en-slots{gap:6px;}" +
                P + " .en-chart-meta{font-size:8px;}" +
            "}",
            "@media (max-width:339px){" + P + " .en-slots{grid-template-columns:1fr;}" + P + " .en-slot-hint{display:inline;}" + "}",
            "@media (min-width:600px){" + P + " .en-hero-main{gap:22px;}" + "}"
        ].join("\n");
    }

    function injectCss() {
        try {
            var d = sb().document;
            if (!d || !d.head) return;
            if (d.getElementById && d.getElementById("energy-css")) return;
            var st = d.createElement("style");
            st.id = "energy-css";
            st.textContent = css();
            d.head.appendChild(st);
        } catch (e) {}
    }

    /* ======================= SVG-иллюстрации ======================= */

    function iconSvg(kind) {
        var open = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
        if (kind === "bolt") return '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M13.2 2 4.6 13.4h6.1L9.8 22l8.9-11.8h-6.2L13.2 2z"/></svg>';
        if (kind === "morning") return open + '<circle cx="12" cy="13" r="4"/><path d="M12 5v2M5.2 8.2l1.4 1.4M18.8 8.2l-1.4 1.4M3 18h18M8 21h8"/></svg>';
        if (kind === "day") return open + '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/></svg>';
        if (kind === "evening") return open + '<path d="M5 17h14M7.5 17a4.5 4.5 0 0 1 9 0M12 4v3M5.5 8l1.4 1.4M18.5 8l-1.4 1.4M3 20.5h18M9.5 14.2 12 16.7l2.5-2.5"/></svg>';
        if (kind === "night") return open + '<path d="M20 14.4A8.4 8.4 0 1 1 9.6 4a6.7 6.7 0 0 0 10.4 10.4z"/><path d="M17 4.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z" fill="currentColor" stroke="none"/></svg>';
        if (kind === "spark") return open + '<path d="M12 3l1.9 5.3L19 10l-5.1 1.7L12 17l-1.9-5.3L5 10l5.1-1.7L12 3z"/><path d="M18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" fill="currentColor" stroke="none"/></svg>';
        return open + "</svg>";
    }

    function moodOf(v) {
        if (v < 20) return { t: "Почти на нуле", l: "low" };
        if (v < 40) return { t: "Мало сил", l: "low" };
        if (v < 60) return { t: "Середина", l: "mid" };
        if (v < 80) return { t: "Бодрый темп", l: "high" };
        return { t: "Полный заряд", l: "high" };
    }

    function ringSvg(v) {
        var val = clampV(v);
        var off = RING_C * (1 - val / 100);
        /* деления прибора: 20 малых, каждое пятое — длинное */
        var ticks = "";
        for (var i = 0; i <= 20; i++) {
            var a = (-90 + i * 18) * Math.PI / 180;
            var major = i % 5 === 0;
            var r1 = 62.4, r2 = major ? 67.4 : 64.6;
            ticks += '<line class="en-tick' + (major ? ' major' : '') + '" x1="' + (70 + Math.cos(a) * r1).toFixed(2) + '" y1="' + (70 + Math.sin(a) * r1).toFixed(2) +
                '" x2="' + (70 + Math.cos(a) * r2).toFixed(2) + '" y2="' + (70 + Math.sin(a) * r2).toFixed(2) + '"/>';
        }
        return '<svg viewBox="0 0 140 140" aria-hidden="true" focusable="false">' +
            '<circle class="en-dial" cx="70" cy="70" r="42"/>' +
            '<circle class="en-ring-bg" cx="70" cy="70" r="' + RING_R + '"/>' +
            '<circle class="en-ring-fg" id="en-ring" cx="70" cy="70" r="' + RING_R + '" stroke-dasharray="' + RING_C.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" transform="rotate(-90 70 70)"/>' +
            ticks +
            '</svg>';
    }

    /* Плавная кривая (Catmull-Rom -> кубические Безье), без острых углов. */
    function smoothPath(ps) {
        var n = ps.length;
        var d = "M" + ps[0].x.toFixed(1) + " " + ps[0].y.toFixed(1);
        if (n === 1) return d + " L" + (ps[0].x + 0.1).toFixed(1) + " " + ps[0].y.toFixed(1);
        for (var i = 0; i < n - 1; i++) {
            var p0 = ps[Math.max(0, i - 1)], p1 = ps[i], p2 = ps[i + 1], p3 = ps[Math.min(n - 1, i + 2)];
            var c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6;
            var c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6;
            c1y = Math.max(12, Math.min(114, c1y));
            c2y = Math.max(12, Math.min(114, c2y));
            d += " C" + c1x.toFixed(1) + " " + c1y.toFixed(1) + " " + c2x.toFixed(1) + " " + c2y.toFixed(1) + " " + p2.x.toFixed(1) + " " + p2.y.toFixed(1);
        }
        return d;
    }

    function lineDefs() {
        /* печатная графика: плоские чернила и терракота, без градиентных заливок */
        return '';
    }

    function lineSvg(snap) {
        var pts = snap.points.slice(-60);
        var w = 320, h = 126, x0 = 20, x1 = 308, yT = 16, yB = 108;
        var grid = "", gy;
        [25, 50, 75].forEach(function (gv) {
            gy = yB - (gv / 100) * (yB - yT);
            grid += '<line class="en-grid" x1="' + x0 + '" y1="' + gy.toFixed(1) + '" x2="' + x1 + '" y2="' + gy.toFixed(1) + '"/>';
        });
        var axis = '<text class="en-axis" x="2" y="' + (yT + 3) + '">100</text>' +
            '<text class="en-axis" x="2" y="' + (yB + 3) + '">0</text>';
        if (!pts.length) {
            var ph = [];
            for (var k = 0; k <= 12; k++) {
                ph.push({ x: x0 + (k / 12) * (x1 - x0), y: yB - (0.5 + 0.075 * Math.sin(k * 0.86)) * (yB - yT) });
            }
            var pd = smoothPath(ph);
            var pArea = pd + " L" + x1 + " " + yB + " L" + x0 + " " + yB + " Z";
            return '<svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Линия энергии: пока нет отметок">' + lineDefs() + grid + axis +
                '<path class="en-empty-area" d="' + pArea + '"/><path class="en-line en-line-empty" d="' + pd + '"/>' +
                '<text class="en-chart-note" x="' + ((x0 + x1) / 2) + '" y="' + (yT + 20) + '" text-anchor="middle">здесь появится твоя волна</text>' +
                '</svg>';
        }
        var ps = pts.map(function (p, i) {
            return {
                x: x0 + (pts.length === 1 ? 0.5 : i / (pts.length - 1)) * (x1 - x0),
                y: yB - (clampV(p.v) / 100) * (yB - yT)
            };
        });
        var d = smoothPath(ps);
        var last = ps[ps.length - 1];
        var area = d + " L" + last.x.toFixed(1) + " " + yB + " L" + ps[0].x.toFixed(1) + " " + yB + " Z";
        return '<svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Линия энергии по последним отметкам">' + lineDefs() + grid + axis +
            '<line class="en-guide" x1="' + last.x.toFixed(1) + '" y1="' + last.y.toFixed(1) + '" x2="' + last.x.toFixed(1) + '" y2="' + yB + '"/>' +
            '<path class="en-area" d="' + area + '"/>' +
            '<path class="en-line" pathLength="1" d="' + d + '"/>' +
            '<circle class="en-spark-halo" cx="' + last.x.toFixed(1) + '" cy="' + last.y.toFixed(1) + '" r="9"/>' +
            '<circle class="en-spark" cx="' + last.x.toFixed(1) + '" cy="' + last.y.toFixed(1) + '" r="3"/>' +
            '</svg>';
    }

    function barsSvg(snap) {
        var w = 320, h = 114, top = 20, base = 92, x0 = 8, x1 = 312, n = 24, gap = 3.2;
        var bw = (x1 - x0 - gap * (n - 1)) / n;
        function cx(hh) { return x0 + hh * (bw + gap) + bw / 2; }
        var bars = "", maxI = -1, maxV = -1;
        for (var i = 0; i < n; i++) {
            var v = snap.byHour[i];
            if (v !== null && v > maxV) { maxV = v; maxI = i; }
        }
        for (i = 0; i < n; i++) {
            v = snap.byHour[i];
            var x = x0 + i * (bw + gap);
            if (v === null) {
                /* height=4 (>3) — это важно: ui_screens не прячет график,
                   если в «Карте суток» есть столбики .en-bar. */
                bars += '<rect class="en-bar empty" x="' + x.toFixed(1) + '" y="' + (base - 4) + '" width="' + bw.toFixed(1) + '" height="4" rx="1"/>';
                continue;
            }
            var bh = Math.max(7, (clampV(v) / 100) * (base - top));
            var cls = v >= 70 ? "en-bar hi" : (v <= 35 ? "en-bar lo" : "en-bar");
            if (i === maxI && v >= 55) cls += " hi";
            bars += '<rect class="' + cls + '" x="' + x.toFixed(1) + '" y="' + (base - bh).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="1.2" style="--en-d:' + (i * 18) + 'ms">' +
                '<title>' + pad2(i) + ':00 — ' + v + ' из 100</title></rect>';
        }
        var seps = "";
        [6, 11, 16, 21].forEach(function (hh) {
            var sx = (x0 + hh * (bw + gap) - gap / 2).toFixed(1);
            seps += '<line class="en-slotline" x1="' + sx + '" y1="' + (top - 5) + '" x2="' + sx + '" y2="' + (base + 3) + '"/>';
        });
        var slotLabs = [[2.8, "ночь"], [8.5, "утро"], [13.5, "день"], [18.5, "вечер"], [22.5, "ночь"]].map(function (m) {
            return '<text class="en-slotlab" x="' + cx(m[0]).toFixed(1) + '" y="9" text-anchor="middle">' + m[1] + '</text>';
        }).join("");
        var hourLabs = "";
        [[0, "start"], [6, "middle"], [12, "middle"], [18, "middle"], [23, "end"]].forEach(function (m) {
            var hx = m[1] === "start" ? x0 : (m[1] === "end" ? x1 : cx(m[0]));
            hourLabs += '<text class="en-axis" x="' + hx.toFixed(1) + '" y="' + (base + 14) + '" text-anchor="' + m[1] + '">' + pad2(m[0]) + '</text>';
        });
        return '<svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Карта суток: средняя энергия по часам">' +
            slotLabs + seps + '<g class="en-bars">' + bars + '</g>' +
            '<line class="en-base" x1="' + x0 + '" y1="' + base + '" x2="' + x1 + '" y2="' + base + '"/>' + hourLabs + '</svg>';
    }

    /* ============================ разметка ============================ */

    function cardSnapHtml(snap) {
        if (!snap.ready) {
            var pct = Math.min(100, Math.round((snap.days / MIN_DAYS) * 100));
            var dots = "";
            for (var i = 0; i < MIN_DAYS; i++) dots += '<i class="' + (i < snap.days ? "on" : "") + '"></i>';
            return '<div class="en-card en-map" style="--en-d:60ms">' +
                '<div class="en-head"><span class="en-h">Карта энергии</span><span class="en-badge">' + snap.days + " / " + MIN_DAYS + ' дней</span></div>' +
                '<div class="en-progress"><i style="--en-p:' + pct + '%"></i></div>' +
                '<div class="en-sub">' + esc(snap.text) + ' Отмечай энергию каждые 2–3 часа. Через две недели здесь появится карта твоих пиков и провалов.</div>' +
                '<div class="en-dot-cap"><span>старт</span><span>14 дней — карта готова</span></div>' +
                '<div class="en-dots">' + dots + '</div>' +
                '</div>';
        }
        var out = '<div class="en-card en-map" style="--en-d:60ms">' +
            '<div class="en-head"><span class="en-h">Твоя карта энергии</span><span class="en-badge">' + snap.days + ' дн. с записями</span></div>' +
            '<div class="en-stats">' +
            '<div class="en-stat"><b>' + snap.days + '</b><span>дней</span></div>' +
            '<div class="en-stat"><b>' + snap.count + '</b><span>точек</span></div>' +
            '<div class="en-stat"><b>' + (snap.avg === null ? "—" : snap.avg) + '</b><span>средняя / 100</span></div>' +
            '</div><div class="en-slots">';
        snap.slots.forEach(function (s, idx) {
            var val = s.avg;
            var w = val === null ? 0 : Math.max(4, Math.min(100, val));
            out += '<div class="en-slot en-slot-' + s.id + '" style="--en-d:' + (110 + idx * 60) + 'ms">' +
                '<div class="en-slot-ico">' + iconSvg(s.id) + '</div>' +
                '<div class="en-slot-body">' +
                '<div class="en-slot-top"><span class="en-slot-name">' + esc(SLOT_NAMES[s.id] || s.label) + '</span>' +
                '<span class="en-slot-hint">' + esc(String(s.from) + "–" + String(s.to)) + '</span></div>' +
                '<div class="en-slot-bar"><i style="--en-w:' + w + '%;--en-d:' + (160 + idx * 60) + 'ms"></i></div>' +
                '</div>' +
                (val === null ? '<div class="en-slot-val none">нет</div>' : '<div class="en-slot-val">' + val + '</div>') +
                '</div>';
        });
        out += '</div>' +
            '<div class="en-tips">' +
            '<span class="en-chip peak"><i></i>Пики <b>' + esc(snap.peakText || "нет") + '</b></span>' +
            '<span class="en-chip dip"><i></i>Провалы <b>' + esc(snap.dipText || "нет") + '</b></span>' +
            '</div>' +
            '<div class="en-advice">' + iconSvg("spark") +
            '<div>Тяжёлое ставь на пик (<b>' + esc(snap.peakText || "сильные часы") + '</b>): учёба, спорт, важные разговоры. Рутину на провал (<b>' + esc(snap.dipText || "слабые часы") + '</b>): уборка, почта, ответы в чатах.</div>' +
            '</div></div>';
        return out;
    }

    function buildHtml(st) {
        var snap = snapshot(st);
        var v = clampV(UI.v);
        var mood = moodOf(v);
        var h = [];
        h.push('<div class="en-card en-hero" style="--en-d:0ms">');
        h.push('<div class="en-head"><span class="en-h">Заряд сейчас</span><span class="en-badge">шаг 5</span></div>');
        h.push('<div class="en-hero-main">');
        h.push('<div class="en-gauge" role="img" aria-label="Уровень энергии ' + v + ' из 100">' + ringSvg(v) +
            '<div class="en-gauge-c"><span class="en-val" id="en-val">' + v + '</span><span class="en-gauge-cap">из 100</span></div></div>');
        h.push('<div class="en-side">');
        h.push('<div class="en-mood" id="en-mood" data-lvl="' + mood.l + '" aria-live="polite">' + mood.t + '</div>');
        h.push('<input class="en-slider" id="en-slider" type="range" min="0" max="100" step="5" value="' + v + '" data-enin="v" aria-label="Уровень энергии" style="--en-fill:' + v + '%">');
        h.push('<div class="en-scale" aria-hidden="true"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>');
        h.push('</div></div>');
        h.push('<div class="en-cta-row"><button type="button" class="en-btn" data-enact="log">' + iconSvg("bolt") + '<span>Записать отметку</span></button>');
        if (UI.msg) h.push('<span class="en-msg" role="status" aria-live="polite">' + esc(UI.msg) + '</span>');
        h.push('</div>');
        h.push('<div class="en-hint">0–30 — мало сил, 30–70 — середина, 70–100 — полный заряд. Отмечай каждые 2–3 часа.</div>');
        h.push('</div>');
        h.push(cardSnapHtml(snap));

        /* линия энергии */
        var meta = snap.avg === null ? "ждём отметок" : "средняя " + snap.avg + " / 100";
        h.push('<div class="en-card en-chart" style="--en-d:120ms">' +
            '<div class="en-head"><span class="en-h">Линия энергии</span><span class="en-chart-meta">' + esc(meta) + '</span></div>' +
            lineSvg(snap) +
            '<div class="en-legend"><span>на графике ' + Math.min(60, snap.count) + " из " + snap.count + ' точек</span><span>храним до ' + MAX_POINTS + '</span></div></div>');

        /* карта суток */
        var nowP = snap.byHour.length ? snap.byHour[new Date().getHours()] : null;
        var clockMeta = nowP === null ? "средняя по часам" : "сейчас ≈ " + nowP + " / 100";
        h.push('<div class="en-card en-clock" style="--en-d:180ms">' +
            '<div class="en-head"><span class="en-h">Карта суток</span><span class="en-chart-meta">' + esc(clockMeta) + '</span></div>' +
            barsSvg(snap) +
            '<div class="en-legend"><span>столбик: средняя энергия часа</span><span>пропуск: нет записей</span></div></div>');

        return '<div class="en-wrap" data-en-v="' + v + '">' + h.join("") + "</div>";
    }

    /* ====================== монтирование и события ====================== */

    function hostOf(target) {
        if (target && typeof target === "object") return target;
        try {
            var d = sb().document;
            if (!d || !d.getElementById) return null;
            var id = typeof target === "string" && target ? target : "energy-panel";
            return d.getElementById(id) || null;
        } catch (e) { return null; }
    }

    /* Живое обновление героя без перерисовки всего экрана. */
    function syncLive(host) {
        if (!host) return;
        var val = clampV(UI.v);
        var lab = host.querySelector && host.querySelector("#en-val");
        if (lab) lab.textContent = String(val);
        var ring = host.querySelector && host.querySelector("#en-ring");
        if (ring) ring.style.strokeDashoffset = (RING_C * (1 - val / 100)).toFixed(1);
        var mood = host.querySelector && host.querySelector("#en-mood");
        if (mood) {
            var m = moodOf(val);
            mood.textContent = m.t;
            mood.setAttribute("data-lvl", m.l);
        }
        var sl = host.querySelector && host.querySelector("#en-slider");
        if (sl) sl.style.setProperty("--en-fill", val + "%");
        var gauge = host.querySelector && host.querySelector(".en-gauge");
        if (gauge) gauge.setAttribute("aria-label", "Уровень энергии " + val + " из 100");
        if (host.setAttribute) host.setAttribute("data-en-v", String(val));
    }

    function bind(host) {
        if (!host || typeof host.addEventListener !== "function" || host.__enBound) return;
        host.__enBound = true;
        host.addEventListener("input", function (ev) {
            var t = ev && ev.target;
            if (!t || !t.getAttribute || t.getAttribute("data-enin") !== "v") return;
            UI.v = clampV(t.value);
            syncLive(host);
        });
        host.addEventListener("click", function (ev) {
            var t = ev && ev.target;
            if (!t || !t.closest) return;
            var btn = t.closest("[data-enact=\"log\"]");
            if (!btn || !host.contains(btn)) return;
            log(UI.v);
            host.__enHtml = null;   /* подтверждение всегда перерисовываем */
            render(host);
        });
    }

    function render(target) {
        injectCss();
        var html = buildHtml(sb().state || {});
        var host = hostOf(target);
        if (host) {
            UI.target = host;
            /* Если разметка не изменилась (повторный renderAll на том же
               экране) — не пересобираем DOM: фокус, слайдер и уже
               проигранные анимации остаются на месте, экран не дёргается. */
            if (host.__enHtml !== html) {
                host.innerHTML = html;
                host.__enHtml = html;
            }
            bind(host);
        }
        UI.lastSnap = snapshot(sb().state || {});
        return html;
    }

    function onEnter(target) {
        UI.msg = "";
        return render(target || UI.target);
    }

    function init() {
        try {
            injectCss();
            UI.v = 50;
        } catch (e) {}
    }

    sb().EnergyModule = {
        render: render,
        onEnter: onEnter,
        log: log,
        normalizeState: normalizeState,
        snapshot: snapshot,
        slots: slots,
        _ui: UI,
        MAX_POINTS: MAX_POINTS,
        MIN_DAYS: MIN_DAYS,
        SLOTS: SLOTS,
        css: css
    };
    try { if (sb().__MODULES && typeof sb().__MODULES === "object") sb().__MODULES["energy"] = true; } catch (e) {}
    try { init(); } catch (e2) {}
})();
