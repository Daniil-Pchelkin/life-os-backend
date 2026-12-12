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

    var SLOTS = [
        { id: "morning", label: "УТРО", from: 6, to: 11, hint: "6-11" },
        { id: "day", label: "ДЕНЬ", from: 11, to: 16, hint: "11-16" },
        { id: "evening", label: "ВЕЧЕР", from: 16, to: 21, hint: "16-21" },
        { id: "night", label: "НОЧЬ", from: 21, to: 6, hint: "21-6" }
    ];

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

    function css() {
        return [
            ".en-card{border:1px solid var(--line);border-radius:10px;background:var(--bg-panel);padding:10px 12px;margin-bottom:8px}",
            ".en-h{font-size:11px;letter-spacing:.14em;color:var(--amber);margin-bottom:6px}",
            ".en-sub{font-size:10px;color:var(--ash);line-height:1.5}",
            ".en-slider{width:100%;margin:8px 0 2px;accent-color:var(--amber)}",
            ".en-val{font-size:26px;font-weight:700;color:var(--amber-bright)}",
            ".en-btn{border:1px solid var(--amber-dim);border-radius:8px;background:var(--bg-panel-2);color:var(--amber);font:600 11px/1 inherit;padding:9px 12px;cursor:pointer}",
            ".en-line{height:2px;fill:none;stroke:var(--amber);stroke-width:2;stroke-dasharray:1200;stroke-dashoffset:1200;animation:enDraw 1.5s ease forwards}",
            ".en-area{stroke:none;fill:url(#enGrad);opacity:0;animation:enFade 1.1s ease .35s forwards}",
            ".en-bar{fill:var(--amber-dim)}.en-bar.hi{fill:var(--amber-bright)}.en-bar.lo{fill:var(--ash-dark)}",
            ".en-bars{opacity:0;animation:enFade .9s ease .15s forwards}",
            ".en-legend{display:flex;gap:8px;flex-wrap:wrap;font-size:9px;color:var(--ash-dark);margin-top:4px}",
            ".en-slot{display:flex;justify-content:space-between;font-size:10px;color:var(--ash);padding:3px 0;border-bottom:1px dashed var(--line)}",
            ".en-slot b{color:var(--amber)}",
            ".en-tip{margin-top:6px;font-size:10px;line-height:1.55;color:var(--ash)}",
            ".en-tip b{color:var(--text)}",
            "@keyframes enDraw{to{stroke-dashoffset:0}}",
            "@keyframes enFade{to{opacity:1}}",
            "@media (prefers-reduced-motion:reduce){.en-line,.en-area,.en-bars{animation:none;opacity:1;stroke-dashoffset:0}}",
            "@media (min-width:480px){.en-wrap{display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:start}.en-card{margin-bottom:0}}",
            ".en-wrap.en-one{display:block}"
        ].join("\n");
    }

    function injectCss() {
        try {
            var d = sb().document;
            if (!d || !d.head) return;
            if (d.getElementById && d.getElementById("energy-css")) return;
            var st = d.createElement("style");
            st.id = "energy-css";
            st.innerHTML = css();
            d.head.appendChild(st);
        } catch (e) {}
    }

    function ringSvg(pct, size) {
        var s = size || 64, r = s / 2 - 5, c = 2 * Math.PI * r;
        var off = c * (1 - Math.max(0, Math.min(100, pct)) / 100);
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 ' + s + ' ' + s + '" aria-hidden="true">' +
            '<circle cx="' + (s / 2) + '" cy="' + (s / 2) + '" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="4"/>' +
            '<circle cx="' + (s / 2) + '" cy="' + (s / 2) + '" r="' + r + '" fill="none" stroke="var(--amber)" stroke-width="4" stroke-linecap="round"' +
            ' stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" transform="rotate(-90 ' + (s / 2) + ' ' + (s / 2) + ')"/></svg>';
    }

    function lineSvg(snap) {
        var pts = snap.points.slice(-60);
        var w = 320, h = 120, pad = 8;
        if (!pts.length) {
            return '<svg width="100%" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Линия энергии"><text x="' + (w / 2) + '" y="' + (h / 2) + '" text-anchor="middle" fill="var(--ash-dark)" font-size="11">Пусто</text></svg>';
        }
        var d = "";
        for (var i = 0; i < pts.length; i++) {
            var x = pad + (pts.length === 1 ? (w - pad * 2) / 2 : (i / (pts.length - 1)) * (w - pad * 2));
            var y = h - pad - (pts[i].v / 100) * (h - pad * 2);
            d += (i ? " L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
        }
        var area = d + " L" + (w - pad) + " " + (h - pad) + " L" + pad + " " + (h - pad) + " Z";
        return '<svg width="100%" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Линия энергии по записям">' +
            '<defs><linearGradient id="enGrad" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0%" stop-color="var(--amber)" stop-opacity="0.45"/>' +
            '<stop offset="100%" stop-color="var(--amber)" stop-opacity="0.02"/></linearGradient></defs>' +
            '<path class="en-area" d="' + area + '"/><path class="en-line" d="' + d + '" fill="none"/></svg>';
    }

    function barsSvg(snap) {
        var w = 320, h = 90, bw = w / 24 - 2, bars = "";
        for (var i = 0; i < 24; i++) {
            var v = snap.byHour[i];
            var x = (i * (bw + 2)).toFixed(1);
            if (v === null) {
                bars += '<rect class="en-bar" x="' + x + '" y="' + (h - 2) + '" width="' + bw.toFixed(1) + '" height="2" opacity="0.25"/>';
                continue;
            }
            var bh = Math.max(3, (v / 100) * (h - 8));
            var cls = v >= 70 ? "en-bar hi" : (v <= 35 ? "en-bar lo" : "en-bar");
            bars += '<rect class="' + cls + '" x="' + x + '" y="' + (h - bh).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '"><title>' + pad2(i) + ":00 - " + v + "</title></rect>";
        }
        return '<svg width="100%" viewBox="0 0 ' + w + ' ' + (h + 12) + '" role="img" aria-label="Карта суток по часам">' + bars +
            '<text x="0" y="' + (h + 10) + '" fill="var(--ash-dark)" font-size="8">0</text>' +
            '<text x="' + (w / 2 - 4) + '" y="' + (h + 10) + '" fill="var(--ash-dark)" font-size="8">12</text>' +
            '<text x="' + (w - 12) + '" y="' + (h + 10) + '" fill="var(--ash-dark)" font-size="8">23</text></svg>';
    }

    function cardSnapHtml(snap) {
        if (!snap.ready) {
            return '<div class="en-card"><div class="en-h">КАРТА ЭНЕРГИИ</div>' +
                '<div class="en-sub">' + esc(snap.text) + ' Отмечай энергию каждые 2-3 часа. Через две недели тут будет карта твоих пиков и провалов.</div>' +
                '<div style="display:flex;align-items:center;gap:10px;margin-top:8px">' + ringSvg(Math.round((snap.days / MIN_DAYS) * 100), 56) +
                '<div class="en-sub"><b style="color:var(--amber)">' + snap.days + " / " + MIN_DAYS + '</b> дней<br>точек: ' + snap.count + "</div></div></div>";
        }
        var out = '<div class="en-card"><div class="en-h">ТВОЯ КАРТА ЭНЕРГИИ</div>';
        out += '<div class="en-sub">Дней с записями: <b style="color:var(--amber)">' + snap.days + "</b> · точек: " + snap.count + " · в среднем " + snap.avg + "/100</div>";
        snap.slots.forEach(function (s) {
            out += '<div class="en-slot"><span>' + esc(s.label) + ' <span style="color:var(--ash-dark)">' + esc(s.hint) + '</span></span><b>' + (s.avg === null ? "нет" : s.avg + "\u2044 100") + "</b></div>";
        });
        out += '<div class="en-tip">Пики: <b>' + esc(snap.peakText || "нет") + '</b>. Провалы: <b>' + esc(snap.dipText || "нет") + "</b>.</div>";
        out += '<div class="en-tip">Тяжёлое ставь на пик (' + esc(snap.peakText || "сильные часы") + '): учёба, спорт, важные разговоры. Рутину на провал (' + esc(snap.dipText || "слабые часы") + '): уборка, почта, ответы в чатах.</div></div>';
        return out;
    }

    function buildHtml(st) {
        var snap = snapshot(st);
        var h = [];
        h.push('<div class="en-card"><div class="en-h">КАК ТЫ СЕЙЧАС?</div>');
        h.push('<div style="display:flex;align-items:baseline;gap:8px"><span class="en-val" id="en-val">' + UI.v + '</span><span class="en-sub">из 100</span></div>');
        h.push('<input class="en-slider" id="en-slider" type="range" min="0" max="100" step="5" value="' + UI.v + '" data-enin="v" aria-label="Уровень энергии">');
        h.push('<div class="en-sub">0-30: мало сил, 30-70: середина, 70-100: полный. Отмечай каждые 2-3 часа.</div>');
        h.push('<div style="margin-top:8px"><button type="button" class="en-btn" data-enact="log">ЗАПИСАТЬ</button></div>');
        if (UI.msg) h.push('<div class="en-sub" style="margin-top:6px;color:var(--amber)">' + esc(UI.msg) + "</div>");
        h.push("</div>");
        h.push(cardSnapHtml(snap));
        h.push('<div class="en-card"><div class="en-h">ЛИНИЯ ЭНЕРГИИ</div>' + lineSvg(snap) +
            '<div class="en-legend"><span>на графике ' + Math.min(60, snap.count) + " из " + snap.count + ' точек</span><span>храним до ' + MAX_POINTS + "</span></div></div>");
        h.push('<div class="en-card"><div class="en-h">КАРТА СУТОК</div>' + barsSvg(snap) +
            '<div class="en-legend"><span>столбик: средняя энергия часа</span><span>пропуск: нет записей</span></div></div>');
        return '<div class="en-wrap">' + h.join("") + "</div>";
    }

    function hostOf(target) {
        if (target && typeof target === "object") return target;
        try {
            var d = sb().document;
            if (!d || !d.getElementById) return null;
            var id = typeof target === "string" && target ? target : "energy-panel";
            return d.getElementById(id) || null;
        } catch (e) { return null; }
    }

    function bind(host) {
        if (!host || typeof host.addEventListener !== "function" || host.__enBound) return;
        host.__enBound = true;
        host.addEventListener("input", function (ev) {
            var t = ev && ev.target;
            if (!t || t.getAttribute("data-enin") !== "v") return;
            UI.v = clampV(t.value);
            var lab = host.querySelector && host.querySelector("#en-val");
            if (lab) lab.innerText = String(UI.v);
        });
        host.addEventListener("click", function (ev) {
            var t = ev && ev.target;
            if (!t) return;
            var act = t.getAttribute ? t.getAttribute("data-enact") : "";
            if (act === "log") {
                log(UI.v);
                render(host);
            }
        });
    }

    function render(target) {
        injectCss();
        var html = buildHtml(sb().state || {});
        var host = hostOf(target);
        if (host) {
            UI.target = host;
            host.innerHTML = html;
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
