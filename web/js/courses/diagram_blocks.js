/* =====================================================================
   SVG-ПРИМИТИВЫ ДЛЯ БЛОКОВ УРОКА
   ---------------------------------------------------------------------
   Контракт: docs/course-blocks.md, типы diagram (flow / cycle / pyramid /
   matrix / timeline / wave), chart и anim. Всё рисуется инлайновым SVG,
   без внешних ассетов; цвета — из css/tokens.css через var(--...).
   Текст экранируется здесь же (esc), длинные подписи обрезаются.
   Стили и анимации — css/courses.css (.lbr-*).
   ===================================================================== */
(function () {
    "use strict";

    var uid = 0;

    function esc(value) {
        return String(value == null ? "" : value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    /* Обрезка длинной подписи по символам: SVG-текст не умеет ellipsis. */
    function truncate(value, max) {
        var s = String(value == null ? "" : value).replace(/\s+/g, " ").trim();
        if (!max || s.length <= max) return s;
        return s.slice(0, Math.max(1, max - 1)).trim() + "…";
    }

    function numberOr(value, fallback) {
        var n = parseFloat(value);
        return isFinite(n) ? n : fallback;
    }

    function pickNodes(spec, limit) {
        var src = spec && Array.isArray(spec.nodes) ? spec.nodes : [];
        var out = [];
        for (var i = 0; i < src.length && out.length < (limit || 12); i++) {
            var n = src[i];
            if (!n) continue;
            if (typeof n === "string") n = { label: n };
            var label = String(n.label == null ? "" : n.label).trim();
            if (!label) continue;
            out.push({ label: label, detail: String(n.detail == null ? "" : n.detail).trim() });
        }
        return out;
    }

    function svgOpen(w, h, cls, title) {
        var id = "lbr-svg-" + (++uid);
        return {
            id: id,
            open: '<svg class="lbr-svg ' + (cls || "") + '" viewBox="0 0 ' + w + " " + h +
                '" role="img" aria-label="' + esc(title || "Схема к уроку") + '" preserveAspectRatio="xMidYMid meet">'
        };
    }

    function text(x, y, value, opts) {
        opts = opts || {};
        var attrs = 'x="' + x + '" y="' + y + '"';
        if (opts.anchor) attrs += ' text-anchor="' + opts.anchor + '"';
        if (opts.size) attrs += ' font-size="' + opts.size + '"';
        if (opts.fill) attrs += ' fill="' + opts.fill + '"';
        if (opts.weight) attrs += ' font-weight="' + opts.weight + '"';
        if (opts.spacing) attrs += ' letter-spacing="' + opts.spacing + '"';
        if (opts.opacity) attrs += ' opacity="' + opts.opacity + '"';
        return "<text " + attrs + ">" + esc(value) + "</text>";
    }

    /* ---------------- diagram ---------------- */

    function flow(spec, nodes) {
        var W = 320, pad = 10, nodeH = 52, gap = 34;
        var H = pad * 2 + nodes.length * nodeH + (nodes.length - 1) * gap;
        var s = svgOpen(W, H, "lbr-svg-flow", spec.title);
        var body = '<defs><marker id="' + s.id + '-arr" viewBox="0 0 10 10" refX="8" refY="5" ' +
            'markerWidth="7" markerHeight="7" orient="auto-start-reverse">' +
            '<path d="M0,0 L10,5 L0,10 Z" fill="var(--amber-dim)"/></marker></defs>';
        for (var i = 0; i < nodes.length; i++) {
            var y = pad + i * (nodeH + gap);
            body += '<rect x="16" y="' + y + '" width="' + (W - 32) + '" height="' + nodeH +
                '" rx="6" fill="var(--bg-panel-2)" stroke="var(--line-bright)"/>';
            body += text(28, y + 20, truncate(nodes[i].label, 40), { size: 10.5, fill: "var(--amber)", weight: 700 });
            if (nodes[i].detail) {
                body += text(28, y + 38, truncate(nodes[i].detail, 52), { size: 8.5, fill: "var(--ash)" });
            }
            if (i < nodes.length - 1) {
                var x0 = W / 2, y1 = y + nodeH + 3, y2 = y + nodeH + gap - 7;
                body += '<line x1="' + x0 + '" y1="' + y1 + '" x2="' + x0 + '" y2="' + y2 +
                    '" stroke="var(--amber-dim)" stroke-width="1.4" marker-end="url(#' + s.id + '-arr)"/>';
            }
        }
        return s.open + body + "</svg>";
    }

    function cycle(spec, nodes) {
        var W = 320, cx = 160, cy = 118, r = 82, nw = 96, nh = 30;
        var legendTop = cy + r + 44;
        var H = legendTop + nodes.length * 14 + 6;
        var s = svgOpen(W, H, "lbr-svg-cycle", spec.title);
        var body = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r +
            '" fill="none" stroke="var(--line-bright)" stroke-dasharray="3 5"/>';
        for (var i = 0; i < nodes.length; i++) {
            var a = (Math.PI * 2 * i / nodes.length) - Math.PI / 2;
            var x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
            body += '<rect x="' + (x - nw / 2) + '" y="' + (y - nh / 2) + '" width="' + nw + '" height="' + nh +
                '" rx="5" fill="var(--bg-panel-2)" stroke="var(--amber-dim)"/>';
            body += text(x, y + 3.5, truncate(nodes[i].label, 15), { size: 9, fill: "var(--amber)", anchor: "middle", weight: 700 });
        }
        body += text(cx, cy + 3, truncate(spec.center || "ЦИКЛ", 12), { size: 9, fill: "var(--ash)", anchor: "middle", spacing: "1", opacity: 0.55 });
        for (var k = 0; k < nodes.length; k++) {
            var ly = legendTop + k * 14;
            body += text(22, ly, ("0" + (k + 1)).slice(-2), { size: 7.5, fill: "var(--amber-dim)" });
            body += text(42, ly, truncate(nodes[k].detail || nodes[k].label, 44), { size: 8, fill: "var(--ash)" });
        }
        return s.open + body + "</svg>";
    }

    function pyramid(spec, nodes) {
        var W = 320, pad = 10, levelH = 32, stepH = 46;
        var H = pad * 2 + nodes.length * stepH;
        var s = svgOpen(W, H, "lbr-svg-pyramid", spec.title);
        var body = "";
        var minW = 140, maxW = W - 32;
        for (var i = 0; i < nodes.length; i++) {
            var ratio = nodes.length === 1 ? 1 : i / (nodes.length - 1);
            var w = minW + (maxW - minW) * ratio;
            var x = (W - w) / 2;
            var y = pad + i * stepH;
            body += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + levelH +
                '" rx="4" fill="' + (i % 2 ? "var(--bg-panel-2)" : "var(--bg-panel)") + '" stroke="var(--line-bright)"/>';
            body += text(W / 2, y + 21, truncate(nodes[i].label, 34), { size: 9.5, fill: "var(--amber)", anchor: "middle", weight: 700 });
            if (nodes[i].detail) {
                body += text(W / 2, y + levelH + 11, truncate(nodes[i].detail, 48), { size: 8, fill: "var(--ash)", anchor: "middle" });
            }
        }
        return s.open + body + "</svg>";
    }

    function matrix(spec, nodes) {
        var W = 320, H = 236, pad = 16, top = 24;
        var gw = (W - pad * 2) / 2, gh = 92;
        var s = svgOpen(W, H, "lbr-svg-matrix", spec.title);
        var body = "";
        for (var i = 0; i < 4; i++) {
            var n = nodes[i] || { label: "", detail: "" };
            var col = i % 2, row = Math.floor(i / 2);
            var x = pad + col * gw, y = top + row * gh;
            body += '<rect x="' + (x + 3) + '" y="' + (y + 3) + '" width="' + (gw - 6) + '" height="' + (gh - 6) +
                '" rx="5" fill="var(--bg-panel-2)" stroke="var(--line-bright)"/>';
            body += text(x + gw / 2, y + 28, truncate(n.label, 18), { size: 9, fill: "var(--amber)", anchor: "middle", weight: 700 });
            body += text(x + gw / 2, y + 44, truncate(n.detail, 22), { size: 7.5, fill: "var(--ash)", anchor: "middle" });
        }
        body += '<line x1="' + (W / 2) + '" y1="' + (top + 6) + '" x2="' + (W / 2) + '" y2="' + (top + gh * 2 - 6) +
            '" stroke="var(--line)" stroke-dasharray="2 3"/>';
        body += '<line x1="' + (pad + 6) + '" y1="' + (top + gh) + '" x2="' + (W - pad - 6) + '" y2="' + (top + gh) +
            '" stroke="var(--line)" stroke-dasharray="2 3"/>';
        return s.open + body + "</svg>";
    }

    function timeline(spec, nodes) {
        var W = 320, top = 34, step = 62, axisX = 30;
        var H = top + (nodes.length - 1) * step + 34;
        var s = svgOpen(W, H, "lbr-svg-timeline", spec.title);
        var body = '<line x1="' + axisX + '" y1="' + (top - 14) + '" x2="' + axisX + '" y2="' + (H - 12) +
            '" stroke="var(--line-bright)"/>';
        for (var i = 0; i < nodes.length; i++) {
            var y = top + i * step;
            body += '<circle cx="' + axisX + '" cy="' + y + '" r="4" fill="var(--amber)"/>';
            body += '<circle cx="' + axisX + '" cy="' + y + '" r="8" fill="none" stroke="var(--amber-dim)" opacity=".55"/>';
            body += text(axisX + 18, y - 2, truncate(nodes[i].label, 38), { size: 10, fill: "var(--amber-bright)", weight: 700 });
            if (nodes[i].detail) {
                body += text(axisX + 18, y + 13, truncate(nodes[i].detail, 48), { size: 8, fill: "var(--ash)" });
            }
        }
        return s.open + body + "</svg>";
    }

    function wave(spec, nodes) {
        var W = 320, H = 176, axisY = 100, amp = 38, left = 18, right = W - 18;
        var s = svgOpen(W, H, "lbr-svg-wave", spec.title);
        var pts = [];
        for (var i = 0; i <= 80; i++) {
            var t = i / 80;
            var x = left + (right - left) * t;
            var y = axisY - Math.sin(t * Math.PI * 2 * 1.5) * amp;
            pts.push((i ? "L" : "M") + x.toFixed(1) + "," + y.toFixed(1));
        }
        var body = '<line x1="' + left + '" y1="' + axisY + '" x2="' + right + '" y2="' + axisY +
            '" stroke="var(--line-bright)" stroke-dasharray="3 4"/>';
        body += '<path d="' + pts.join(" ") + '" fill="none" stroke="var(--amber)" stroke-width="1.8" stroke-linecap="round"/>';
        var labels = nodes.slice(0, 4);
        for (var k = 0; k < labels.length; k++) {
            var lx = left + (right - left) * (labels.length === 1 ? 0.5 : k / (labels.length - 1));
            body += text(lx, axisY + 22, truncate(labels[k].label, 13), { size: 8, fill: "var(--amber-bright)", anchor: "middle", weight: 700 });
            if (labels[k].detail) {
                body += text(lx, axisY + 35, truncate(labels[k].detail, 15), { size: 7, fill: "var(--ash)", anchor: "middle" });
            }
        }
        return s.open + body + "</svg>";
    }

    function diagram(spec) {
        spec = spec || {};
        var variant = String(spec.variant || "flow").toLowerCase();
        var nodes = pickNodes(spec, 8);
        if (!nodes.length) return "";
        switch (variant) {
            case "cycle": return cycle(spec, nodes);
            case "pyramid": return pyramid(spec, nodes);
            case "matrix": return matrix(spec, nodes);
            case "timeline": return timeline(spec, nodes);
            case "wave": return wave(spec, nodes);
            default: return flow(spec, nodes);
        }
    }

    /* ---------------- chart ---------------- */

    function fmtValue(v) {
        if (typeof v !== "number" || !isFinite(v)) return String(v == null ? "" : v);
        if (Math.abs(v - Math.round(v)) < 0.0001) return String(Math.round(v));
        return String(Math.round(v * 10) / 10);
    }

    /* Подпись слева в две строки: длинные названия («Дыхание с длинным
       выдохом») в одну строку не влезают и превращаются в огрызок. */
    function wrapLabel(value, max) {
        var words = String(value == null ? "" : value).trim().split(/\s+/).filter(Boolean);
        if (!words.length) return [""];
        var line1 = "", line2 = "", i = 0;
        while (i < words.length) {
            var next = line1 ? line1 + " " + words[i] : words[i];
            if (next.length > max) break;
            line1 = next;
            i++;
        }
        if (!line1) { line1 = words[0]; i = 1; }
        if (i >= words.length) return [line1];
        while (i < words.length) {
            var next2 = line2 ? line2 + " " + words[i] : words[i];
            if (next2.length > max) break;
            line2 = next2;
            i++;
        }
        if (!line2) line2 = words[i] || "";
        if (i < words.length && line2.length > max) line2 = truncate(line2, max);
        else if (i < words.length) line2 += "…";
        return [line1, line2];
    }

    function chart(spec) {
        spec = spec || {};
        var bars = [];
        var src = Array.isArray(spec.bars) ? spec.bars : [];
        for (var i = 0; i < src.length && bars.length < 12; i++) {
            var b = src[i];
            if (!b) continue;
            var value = numberOr(b.value, NaN);
            if (!isFinite(value)) continue;
            bars.push({
                label: String(b.label == null ? "" : b.label).trim(),
                value: value,
                note: String(b.note == null ? "" : b.note).trim()
            });
        }
        if (!bars.length) return "";

        var hasNote = bars.some(function (b) { return !!b.note; });
        var unit = spec.unit ? String(spec.unit).trim() : "";
        var unitShort = unit && unit.length <= 5 ? unit : "";
        var unitLine = unit && !unitShort;
        var W = 320, pad = 10, rowH = hasNote ? 44 : 34;
        var H = pad * 2 + bars.length * rowH + (unitLine ? 14 : 0);
        var labelW = 96, valueW = 58, trackW = W - labelW - valueW - 14;
        var max = numberOr(spec.max, 0);
        if (!(max > 0)) {
            max = 0;
            bars.forEach(function (b) { if (b.value > max) max = b.value; });
            max = max > 0 ? max * 1.15 : 1;
        }
        var s = svgOpen(W, H, "lbr-svg-chart", spec.title);
        var body = "";
        for (var k = 0; k < bars.length; k++) {
            var y = pad + k * rowH;
            var bw = Math.max(2, Math.min(trackW, (bars[k].value / max) * trackW));
            var lines = wrapLabel(bars[k].label, 14);
            var lineY = lines.length > 1 ? y + 10 : y + 13;
            for (var ln = 0; ln < lines.length; ln++) {
                body += text(8, lineY + ln * 10, lines[ln], { size: 8.5, fill: "var(--ash)" });
            }
            body += '<rect x="' + labelW + '" y="' + (y + 3) + '" width="' + trackW + '" height="14" rx="3" fill="var(--bg-panel-2)" stroke="var(--line)"/>';
            body += '<rect x="' + labelW + '" y="' + (y + 3) + '" width="' + bw.toFixed(1) + '" height="14" rx="3" fill="var(--amber)"/>';
            body += text(labelW + trackW + 6, y + 14, fmtValue(bars[k].value) + (unitShort ? " " + unitShort : ""),
                { size: 8.5, fill: "var(--amber-bright)" });
            if (hasNote && bars[k].note) {
                body += text(labelW, y + 33, truncate(bars[k].note, 40), { size: 7.5, fill: "var(--ash)" });
            }
        }
        if (unitLine) {
            body += text(8, H - 6, truncate(unit, 52), { size: 7.5, fill: "var(--ash)" });
        }
        return s.open + body + "</svg>";
    }

    /* ---------------- anim ---------------- */

    function anim(spec) {
        spec = spec || {};
        var preset = String(spec.preset || "pulse").toLowerCase();
        if (preset === "orbit") {
            var o = svgOpen(160, 120, "lbr-svg-anim lbr-anim-orbit", spec.caption);
            return o.open +
                '<circle cx="80" cy="60" r="34" fill="none" stroke="var(--line-bright)" stroke-dasharray="2 4"/>' +
                '<circle cx="80" cy="60" r="20" fill="none" stroke="var(--line)" opacity=".7"/>' +
                '<g class="lbr-orbit-dot"><circle cx="80" cy="26" r="5" fill="var(--amber-bright)"/>' +
                '<circle cx="80" cy="94" r="3" fill="var(--amber-dim)"/></g>' +
                '<circle cx="80" cy="60" r="3" fill="var(--amber-dim)"/>' +
                "</svg>";
        }
        if (preset === "grow") {
            var g = svgOpen(160, 120, "lbr-svg-anim lbr-anim-grow", spec.caption);
            return g.open +
                '<line x1="30" y1="96" x2="130" y2="96" stroke="var(--line-bright)"/>' +
                '<rect class="lbr-grow-bar lbr-grow-1" x="46" y="62" width="14" height="34" rx="2" fill="var(--amber-dim)"/>' +
                '<rect class="lbr-grow-bar lbr-grow-2" x="73" y="42" width="14" height="54" rx="2" fill="var(--amber)"/>' +
                '<rect class="lbr-grow-bar lbr-grow-3" x="100" y="24" width="14" height="72" rx="2" fill="var(--amber-bright)"/>' +
                "</svg>";
        }
        if (preset === "flow") {
            var f = svgOpen(160, 120, "lbr-svg-anim lbr-anim-flow", spec.caption);
            return f.open +
                '<defs><marker id="' + f.id + '-a" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">' +
                '<path d="M0,0 L10,5 L0,10 Z" fill="var(--amber-dim)"/></marker></defs>' +
                '<path d="M28,88 C55,88 45,32 80,32 C115,32 105,88 132,88" fill="none" stroke="var(--line-bright)" stroke-width="2"/>' +
                '<path class="lbr-flow-dash" d="M28,88 C55,88 45,32 80,32 C115,32 105,88 132,88" fill="none" ' +
                'stroke="var(--amber)" stroke-width="2" stroke-dasharray="7 9" marker-end="url(#' + f.id + '-a)"/>' +
                '<circle cx="28" cy="88" r="3.5" fill="var(--amber-bright)"/>' +
                '<circle cx="132" cy="88" r="3.5" fill="var(--amber-bright)"/>' +
                "</svg>";
        }
        var p = svgOpen(160, 120, "lbr-svg-anim lbr-anim-pulse", spec.caption);
        return p.open +
            '<circle cx="80" cy="60" r="12" fill="var(--amber)" opacity=".9"/>' +
            '<circle class="lbr-pulse-ring lbr-pulse-1" cx="80" cy="60" r="26" fill="none" stroke="var(--amber)" stroke-width="1.5"/>' +
            '<circle class="lbr-pulse-ring lbr-pulse-2" cx="80" cy="60" r="26" fill="none" stroke="var(--amber-dim)" stroke-width="1.2"/>' +
            '<circle class="lbr-pulse-ring lbr-pulse-3" cx="80" cy="60" r="26" fill="none" stroke="var(--line-bright)" stroke-width="1"/>' +
            "</svg>";
    }

    /* =================================================================
       СЦЕНА УРОКА — анимированная SVG-иллюстрация для каждого урока.
       -----------------------------------------------------------------
       Рисуется в рантайме по courseId: палитра выводится из столпа курса
       и хеша id, сюжет (motif) — из карты MOTIF_BY_COURSE. Никаких
       внешних картинок и сетевых запросов: только inline SVG + CSS-
       анимации из css/courses.css (.lvis-*). prefers-reduced-motion
       отключает движение в CSS.
       ================================================================= */
    var sceneUid = 0;

    function hash32(str) {
        var h = 2166136261;
        var s = String(str || "");
        for (var i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = (h * 16777619) >>> 0;
        }
        return h >>> 0;
    }

    function hslHex(hue, sat, light) {
        hue = ((hue % 360) + 360) % 360;
        var c = (1 - Math.abs(2 * light - 1)) * sat;
        var x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
        var m = light - c / 2;
        var r = 0, g = 0, b = 0;
        if (hue < 60) { r = c; g = x; }
        else if (hue < 120) { r = x; g = c; }
        else if (hue < 180) { g = c; b = x; }
        else if (hue < 240) { g = x; b = c; }
        else if (hue < 300) { r = x; b = c; }
        else { r = c; b = x; }
        var to = function (v) {
            var n = Math.round((v + m) * 255);
            var t = Math.max(0, Math.min(255, n)).toString(16);
            return t.length < 2 ? "0" + t : t;
        };
        return "#" + to(r) + to(g) + to(b);
    }

    var PILLAR_HUE = { mind: 210, inner_state: 275, body: 150, career: 35, connections: 14 };

    /* Сюжет сцены для каждого из 60 курсов. */
    var MOTIF_BY_COURSE = {
        c_english: "letters",
        c_meditation: "lotus",
        c_psycho: "knot",
        c_body: "pulse",
        c_mnemonics: "network",
        c_memory_palace: "book",
        c_reading: "book",
        c_deep_focus: "target",
        c_logic: "scale",
        c_learning: "stairs",
        c_notes: "network",
        c_posture: "axis",
        c_strength: "pulse",
        c_mobility: "wave",
        c_running: "clock",
        c_nutrition: "leaf",
        c_breath: "wave",
        c_stress: "storm",
        c_anxiety: "cloud",
        c_emotions: "orbit",
        c_habits: "loop",
        c_sleep_hygiene: "moon",
        c_meditation_skeptic: "lamp",
        c_boundaries: "fence",
        c_vision: "eye",
        c_time: "clock",
        c_finance: "coins",
        c_invest: "chart",
        c_negotiation: "scale",
        c_writing: "envelope",
        c_career_growth: "stairs",
        c_personal_brand: "star",
        c_smalltalk: "bubbles",
        c_listening: "sound",
        c_conflict: "spark",
        c_networking: "network",
        c_public: "stage",
        c_requests: "door",
        c_trust: "bridge",
        c_nlp_anchoring: "knot",
        c_covert_provocation: "mask",
        c_recruitment_trust: "ladder",
        c_toxic_patterns: "spiral",
        c_group_dynamics: "orbit",
        c_scarcity_manipulation: "hourglass",
        c_cold_rage: "flame",
        c_antifragility: "shield",
        c_perfectionism: "diamond",
        c_solitude_power: "tower",
        c_self_sabotage: "knot",
        c_skill_hacking: "circuit",
        c_mental_models: "grid",
        c_probabilistic_thinking: "dice",
        c_nonverbal_dominance: "axis",
        c_voice_power: "sound",
        c_relationship_dynamics: "bridge",
        c_financial_audit: "coins",
        c_solopreneur: "rocket",
        c_hormones_drive: "pulse",
        c_hormesis: "droplet"
    };

    var MOTIF_GLYPH = {
        letters: "Aa", lotus: "❋", knot: "∞", pulse: "♥", network: "◈", book: "▤",
        target: "◎", scale: "⚖", stairs: "▰", axis: "⌶", wave: "∿", leaf: "❧",
        storm: "ϟ", cloud: "☁", orbit: "◌", loop: "↻", moon: "☾", lamp: "✦",
        fence: "║", eye: "◉", clock: "◷", coins: "¤", chart: "▁▃▅", envelope: "✉",
        star: "★", bubbles: "❝", sound: ")))", spark: "✳", stage: "◍", door: "▯",
        bridge: "⌒", mask: "◑", ladder: "目", spiral: "@", hourglass: "⧗",
        flame: "▲", shield: "⬟", diamond: "◆", tower: "♜", circuit: "⌘",
        grid: "▦", dice: "⚄", rocket: "➤", droplet: "◊"
    };

    /* SVG-сюжеты. Центр сцены — (320, 100), размер 640x210. */
    function sceneMotif(kind, p) {
        var a = p.a, b = p.b, s = p.seed, cx = 320, cy = 100;
        var i, ang, x, y, out = "";
        switch (kind) {
            case "letters":
                return '<g class="lv-float"><rect x="214" y="38" width="68" height="68" rx="12" fill="none" stroke="' + a + '" stroke-width="2"/>' +
                    '<text x="248" y="84" text-anchor="middle" font-size="36" font-weight="700" fill="' + a + '" font-family="Literata,sans-serif">Aa</text></g>' +
                    '<g class="lv-float lv-d2"><rect x="280" y="76" width="76" height="76" rx="12" fill="none" stroke="' + b + '" stroke-width="2"/>' +
                    '<text x="318" y="126" text-anchor="middle" font-size="38" font-weight="700" fill="' + b + '" font-family="Literata,sans-serif">Bb</text></g>' +
                    '<g class="lv-float lv-d3"><rect x="354" y="38" width="68" height="68" rx="12" fill="none" stroke="' + a + '" stroke-width="2"/>' +
                    '<text x="388" y="84" text-anchor="middle" font-size="36" font-weight="700" fill="' + a + '" font-family="Literata,sans-serif">Cc</text></g>' +
                    '<path class="lv-dash" d="M52,146 C120,116 170,156 222,136" fill="none" stroke="' + b + '" stroke-width="1.6" stroke-dasharray="4 8" opacity=".6"/>' +
                    '<circle cx="446" cy="66" r="4" fill="' + b + '" class="lv-twinkle"/>';
            case "lotus":
                out = "";
                for (i = 0; i < 7; i++) {
                    ang = -60 + i * 20;
                    out += '<ellipse cx="320" cy="62" rx="15" ry="38" fill="none" stroke="' + (i % 2 ? b : a) +
                        '" stroke-width="1.8" opacity=".85" transform="rotate(' + ang + ' 320 104)" class="lv-breathe" style="animation-delay:' +
                        (i * 0.18).toFixed(2) + 's"/>';
                }
                return out + '<circle cx="320" cy="104" r="11" fill="' + a + '" class="lv-breathe"/>' +
                    '<ellipse cx="320" cy="148" rx="74" ry="8" fill="none" stroke="' + b + '" stroke-width="1.4" class="lv-breathe lv-d2"/>';
            case "knot":
                return '<path d="M250,100 a44,44 0 1,1 88,0 a44,44 0 1,1 -88,0" fill="none" stroke="' + a + '" stroke-width="2.2" class="lv-dash" stroke-dasharray="6 6"/>' +
                    '<path d="M334,100 a44,44 0 1,1 88,0 a44,44 0 1,1 -88,0" fill="none" stroke="' + b + '" stroke-width="2.2" class="lv-dash" stroke-dasharray="6 6" style="animation-delay:.6s"/>' +
                    '<g class="lv-orbit" style="transform-origin:320px 100px;animation-duration:9s"><circle cx="320" cy="52" r="4" fill="' + a + '"/></g>' +
                    '<circle cx="320" cy="100" r="6" fill="' + b + '" class="lv-breathe"/>';
            case "pulse":
                return '<g class="lv-orbit" style="transform-origin:320px 100px;animation-duration:18s">' +
                    '<circle cx="320" cy="100" r="62" fill="none" stroke="' + b + '" stroke-width="1" stroke-dasharray="3 9" opacity=".5"/></g>' +
                    '<path d="M190,104 L250,104 L266,72 L286,132 L304,88 L318,104 L450,104" fill="none" stroke="' + a +
                    '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="lv-dash" stroke-dasharray="90 16"/>' +
                    '<circle cx="320" cy="100" r="8" fill="' + b + '" class="lv-breathe"/>' +
                    '<path d="M404,64 l0,-14 M397,57 l14,0" stroke="' + a + '" stroke-width="1.8" class="lv-twinkle"/>' +
                    '<path d="M228,58 l0,-10 M223,53 l10,0" stroke="' + b + '" stroke-width="1.6" class="lv-twinkle lv-d2"/>';
            case "network":
                out = "";
                for (i = 0; i < 6; i++) {
                    ang = (Math.PI * 2 * i) / 6 - Math.PI / 2;
                    x = cx + Math.cos(ang) * 98;
                    y = cy + Math.sin(ang) * 54;
                    out += '<line x1="' + cx + '" y1="' + cy + '" x2="' + x.toFixed(1) + '" y2="' + y.toFixed(1) +
                        '" stroke="' + a + '" stroke-width="1" opacity=".45"/>' +
                        '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="6" fill="' + (i % 2 ? b : a) +
                        '" class="lv-breathe" style="animation-delay:' + (i * 0.22).toFixed(2) + 's"/>';
                }
                return out + '<circle cx="' + cx + '" cy="' + cy + '" r="13" fill="none" stroke="' + b + '" stroke-width="2" class="lv-breathe"/>' +
                    '<circle cx="' + cx + '" cy="' + cy + '" r="5" fill="' + a + '"/>';
            case "book":
                return '<path d="M226,66 Q274,54 320,72 Q366,54 414,66 L414,142 Q366,130 320,148 Q274,130 226,142 Z" fill="none" stroke="' + a + '" stroke-width="2.2"/>' +
                    '<line x1="320" y1="72" x2="320" y2="148" stroke="' + a + '" stroke-width="1.4" opacity=".6"/>' +
                    '<g class="lv-float lv-d2"><path d="M334,62 Q362,52 392,58 L392,118 Q362,112 334,122 Z" fill="#111117" stroke="' + b + '" stroke-width="1.8"/></g>' +
                    '<path class="lv-dash" d="M244,88 Q280,80 304,90 M244,106 Q280,98 304,108 M244,124 Q280,116 304,126" fill="none" stroke="' + b + '" stroke-width="1.4" stroke-dasharray="5 5" opacity=".7"/>' +
                    '<circle cx="444" cy="150" r="4" fill="' + a + '" class="lv-twinkle"/>';
            case "target":
                return '<circle cx="320" cy="100" r="70" fill="none" stroke="' + a + '" stroke-width="1.6" opacity=".55"/>' +
                    '<circle cx="320" cy="100" r="46" fill="none" stroke="' + a + '" stroke-width="1.8" opacity=".7"/>' +
                    '<circle cx="320" cy="100" r="22" fill="none" stroke="' + b + '" stroke-width="2"/>' +
                    '<circle cx="320" cy="100" r="7" fill="' + b + '" class="lv-breathe"/>' +
                    '<g class="lv-orbit" style="transform-origin:320px 100px;animation-duration:7s"><path d="M320,100 L372,56" stroke="' + b + '" stroke-width="1.4" opacity=".7"/><circle cx="372" cy="56" r="4" fill="' + b + '"/></g>' +
                    '<path d="M420,40 L340,84" stroke="' + a + '" stroke-width="2" stroke-linecap="round"/>' +
                    '<path d="M420,40 l-20,2 l8,14 Z" fill="' + a + '"/>';
            case "scale":
                return '<line x1="320" y1="46" x2="320" y2="148" stroke="' + b + '" stroke-width="2.2"/>' +
                    '<g class="lv-tilt" style="transform-origin:320px 58px"><line x1="236" y1="58" x2="404" y2="58" stroke="' + a + '" stroke-width="2.4"/>' +
                    '<line x1="236" y1="58" x2="236" y2="92" stroke="' + a + '" stroke-width="1.2"/><line x1="404" y1="58" x2="404" y2="92" stroke="' + a + '" stroke-width="1.2"/>' +
                    '<ellipse cx="236" cy="98" rx="28" ry="8" fill="none" stroke="' + b + '" stroke-width="2"/>' +
                    '<ellipse cx="404" cy="98" rx="28" ry="8" fill="none" stroke="' + b + '" stroke-width="2"/></g>' +
                    '<circle cx="320" cy="58" r="7" fill="' + a + '" class="lv-breathe"/>' +
                    '<line x1="288" y1="150" x2="352" y2="150" stroke="' + b + '" stroke-width="2.4" stroke-linecap="round"/>';
            case "stairs":
                return '<g fill="none" stroke-linejoin="round">' +
                    '<path d="M212,146 h52 v-26 h52 v-26 h52 v-26 h52" stroke="' + a + '" stroke-width="2.4"/>' +
                    '<path d="M212,146 v-26 h52 v-26 h52 v-26 h52" stroke="' + b + '" stroke-width="1.2" opacity=".5" stroke-dasharray="4 6"/></g>' +
                    '<g class="lv-rise"><circle cx="212" cy="136" r="6" fill="' + a + '"/></g>' +
                    '<circle cx="420" cy="62" r="7" fill="' + b + '" class="lv-breathe"/>' +
                    '<path d="M398,32 l14,0 l-6,-7 M412,32 l-6,7" fill="none" stroke="' + a + '" stroke-width="1.6" class="lv-float"/>';
            case "axis":
                out = "";
                for (i = 0; i < 4; i++) {
                    y = 46 + i * 34;
                    out += '<circle cx="320" cy="' + y + '" r="7" fill="none" stroke="' + (i % 2 ? b : a) + '" stroke-width="1.8" class="lv-breathe" style="animation-delay:' + (i * 0.2).toFixed(2) + 's"/>';
                }
                return '<line x1="320" y1="30" x2="320" y2="152" stroke="' + b + '" stroke-width="1.6" stroke-dasharray="3 6" opacity=".7"/>' + out +
                    '<path d="M272,100 q48,-30 96,0" fill="none" stroke="' + a + '" stroke-width="1.8" class="lv-dash" stroke-dasharray="5 7"/>' +
                    '<path d="M272,100 q48,30 96,0" fill="none" stroke="' + a + '" stroke-width="1.2" opacity=".4"/>';
            case "wave":
                out = "";
                for (i = 0; i < 3; i++) {
                    var d = "", ph = i * 1.7, amp = 22 - i * 5;
                    for (var t = 0; t <= 40; t++) {
                        x = 150 + t * 8.5;
                        y = 100 + Math.sin(t / 5 + ph) * amp;
                        d += (t ? " L" : "M") + x.toFixed(1) + "," + y.toFixed(1);
                    }
                    out += '<path d="' + d + '" fill="none" stroke="' + (i % 2 ? b : a) + '" stroke-width="' + (2.2 - i * 0.4) +
                        '" opacity="' + (0.9 - i * 0.25) + '" class="lv-dash" stroke-dasharray="14 10" style="animation-delay:' + (i * 0.5).toFixed(2) + 's"/>';
                }
                return out + '<circle cx="482" cy="52" r="16" fill="none" stroke="' + b + '" stroke-width="1.8" class="lv-breathe"/>';
            case "leaf":
                return '<path d="M320,152 C286,120 284,64 320,34 C356,64 354,120 320,152 Z" fill="none" stroke="' + a + '" stroke-width="2.2"/>' +
                    '<path d="M320,152 L320,46 M320,84 l-22,-16 M320,84 l22,-16 M320,114 l-26,-16 M320,114 l26,-16" fill="none" stroke="' + b + '" stroke-width="1.4" opacity=".75"/>' +
                    '<circle cx="404" cy="54" r="14" fill="none" stroke="' + b + '" stroke-width="1.8" class="lv-breathe"/>' +
                    '<circle cx="244" cy="72" r="3" fill="' + a + '" class="lv-float"/><circle cx="418" cy="130" r="3" fill="' + a + '" class="lv-float lv-d3"/>';
            case "storm":
                return '<path d="M236,84 q-24,-4 -22,-24 q4,-22 30,-22 q10,-26 40,-24 q26,2 32,22 q28,-6 36,16 q6,24 -20,30 Z" fill="none" stroke="' + a + '" stroke-width="2.2"/>' +
                    '<path d="M318,70 L296,112 L316,112 L300,152 L344,102 L322,102 L340,70 Z" fill="' + b + '" class="lv-twinkle"/>' +
                    '<g stroke="' + b + '" stroke-width="1.6" stroke-linecap="round" class="lv-rain"><line x1="250" y1="108" x2="242" y2="132"/><line x1="272" y1="116" x2="264" y2="140"/><line x1="374" y1="108" x2="366" y2="132"/><line x1="396" y1="100" x2="388" y2="124"/></g>';
            case "cloud":
                return '<path d="M230,104 q-26,-2 -24,-24 q4,-24 32,-24 q8,-28 40,-26 q28,2 34,24 q30,-6 38,18 q6,26 -22,32 Z" fill="none" stroke="' + a + '" stroke-width="2.2"/>' +
                    '<g fill="' + b + '"><circle class="lv-rain" cx="262" cy="124" r="3"/><circle class="lv-rain lv-d2" cx="300" cy="134" r="3"/><circle class="lv-rain lv-d3" cx="338" cy="126" r="3"/></g>' +
                    '<circle cx="430" cy="58" r="18" fill="none" stroke="' + b + '" stroke-width="1.8" class="lv-breathe"/>' +
                    '<path d="M430,34 v-10 M454,58 h10 M448,40 l8,-8 M448,76 l8,8" stroke="' + b + '" stroke-width="1.4" opacity=".6" class="lv-twinkle"/>';
            case "orbit":
                return '<ellipse cx="320" cy="100" rx="112" ry="48" fill="none" stroke="' + a + '" stroke-width="1.2" opacity=".45"/>' +
                    '<ellipse cx="320" cy="100" rx="76" ry="32" fill="none" stroke="' + b + '" stroke-width="1.4" opacity=".6"/>' +
                    '<g class="lv-orbit" style="transform-origin:320px 100px;animation-duration:11s"><circle cx="432" cy="100" r="7" fill="' + a + '"/><circle cx="208" cy="100" r="4" fill="' + a + '" opacity=".6"/></g>' +
                    '<g class="lv-orbit" style="transform-origin:320px 100px;animation-duration:7s;animation-direction:reverse"><circle cx="396" cy="100" r="5" fill="' + b + '"/></g>' +
                    '<circle cx="320" cy="100" r="13" fill="none" stroke="' + b + '" stroke-width="2" class="lv-breathe"/><circle cx="320" cy="100" r="5" fill="' + a + '"/>';
            case "loop":
                return '<path d="M320,40 A60,60 0 1,1 260,100" fill="none" stroke="' + a + '" stroke-width="2.4" stroke-linecap="round" class="lv-dash" stroke-dasharray="120 40"/>' +
                    '<path d="M260,100 l-12,-14 l20,-4 Z" fill="' + a + '"/>' +
                    '<circle cx="320" cy="100" r="24" fill="none" stroke="' + b + '" stroke-width="1.6" class="lv-breathe"/>' +
                    '<path d="M308,100 l8,9 l16,-18" fill="none" stroke="' + b + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
                    '<circle cx="320" cy="40" r="4" fill="' + b + '" class="lv-twinkle"/>';
            case "moon":
                out = "";
                for (i = 0; i < 7; i++) {
                    x = 200 + ((i * 83 + s) % 260);
                    y = 38 + ((i * 47 + s) % 100);
                    out += '<circle cx="' + x + '" cy="' + y + '" r="' + (1.6 + (i % 3)) + '" fill="' + (i % 2 ? b : a) +
                        '" class="lv-twinkle" style="animation-delay:' + (i * 0.35).toFixed(2) + 's"/>';
                }
                return out + '<path d="M306,44 A58,58 0 1,0 306,156 A46,46 0 1,1 306,44 Z" fill="none" stroke="' + a + '" stroke-width="2.4"/>' +
                    '<g class="lv-float"><path d="M380,124 q-18,0 -16,-14 q2,-14 18,-12 q10,-14 28,-8 q16,6 12,20 q0,14 -16,14 Z" fill="none" stroke="' + b + '" stroke-width="1.6" opacity=".75"/></g>';
            case "lamp":
                out = "";
                for (i = 0; i < 8; i++) {
                    ang = (Math.PI * 2 * i) / 8;
                    out += '<line x1="' + (320 + Math.cos(ang) * 44).toFixed(1) + '" y1="' + (92 + Math.sin(ang) * 44).toFixed(1) +
                        '" x2="' + (320 + Math.cos(ang) * 62).toFixed(1) + '" y2="' + (92 + Math.sin(ang) * 62).toFixed(1) +
                        '" stroke="' + b + '" stroke-width="1.8" stroke-linecap="round" class="lv-twinkle" style="animation-delay:' + (i * 0.12).toFixed(2) + 's"/>';
                }
                return out + '<path d="M320,54 q-30,0 -30,34 q0,18 16,28 l0,10 h28 l0,-10 q16,-10 16,-28 q0,-34 -30,-34 Z" fill="none" stroke="' + a + '" stroke-width="2.2"/>' +
                    '<line x1="304" y1="136" x2="336" y2="136" stroke="' + a + '" stroke-width="2.2"/>' +
                    '<path d="M314,142 q6,10 12,0" fill="none" stroke="' + b + '" stroke-width="1.6"/>';
            case "fence":
                out = "";
                for (i = 0; i < 5; i++) {
                    x = 250 + i * 35;
                    out += '<line x1="' + x + '" y1="58" x2="' + x + '" y2="142" stroke="' + a + '" stroke-width="2.2" opacity=".8"/>';
                }
                return '<line x1="238" y1="84" x2="402" y2="84" stroke="' + a + '" stroke-width="2"/>' +
                    '<line x1="238" y1="116" x2="402" y2="116" stroke="' + a + '" stroke-width="2"/>' + out +
                    '<rect x="430" y="84" width="36" height="36" rx="6" fill="none" stroke="' + b + '" stroke-width="2" class="lv-breathe"/>' +
                    '<path d="M440,102 l8,8 l14,-16" fill="none" stroke="' + b + '" stroke-width="2.2" stroke-linecap="round"/>' +
                    '<path class="lv-dash" d="M180,100 h48" stroke="' + b + '" stroke-width="1.6" stroke-dasharray="4 6"/>';
            case "eye":
                return '<path d="M212,100 Q320,30 428,100 Q320,170 212,100 Z" fill="none" stroke="' + a + '" stroke-width="2.2"/>' +
                    '<circle cx="320" cy="100" r="34" fill="none" stroke="' + b + '" stroke-width="2"/>' +
                    '<g class="lv-orbit" style="transform-origin:320px 100px;animation-duration:12s"><circle cx="320" cy="76" r="12" fill="' + a + '"/></g>' +
                    '<circle cx="320" cy="100" r="6" fill="' + b + '"/>' +
                    '<circle cx="456" cy="52" r="3" fill="' + a + '" class="lv-twinkle"/><circle cx="190" cy="140" r="3" fill="' + b + '" class="lv-twinkle lv-d2"/>';
            case "clock":
                out = "";
                for (i = 0; i < 12; i++) {
                    ang = (Math.PI * 2 * i) / 12;
                    out += '<line x1="' + (320 + Math.cos(ang) * 48).toFixed(1) + '" y1="' + (100 + Math.sin(ang) * 48).toFixed(1) +
                        '" x2="' + (320 + Math.cos(ang) * 56).toFixed(1) + '" y2="' + (100 + Math.sin(ang) * 56).toFixed(1) +
                        '" stroke="' + a + '" stroke-width="' + (i % 3 ? 1 : 2) + '" opacity=".7"/>';
                }
                return '<circle cx="320" cy="100" r="64" fill="none" stroke="' + a + '" stroke-width="2.2"/>' + out +
                    '<g class="lv-orbit" style="transform-origin:320px 100px;animation-duration:12s"><line x1="320" y1="100" x2="320" y2="58" stroke="' + b + '" stroke-width="2.4" stroke-linecap="round"/></g>' +
                    '<g class="lv-orbit" style="transform-origin:320px 100px;animation-duration:48s"><line x1="320" y1="100" x2="356" y2="100" stroke="' + b + '" stroke-width="3" stroke-linecap="round"/></g>' +
                    '<circle cx="320" cy="100" r="5" fill="' + a + '"/>';
            case "coins":
                return '<g class="lv-float"><ellipse cx="262" cy="130" rx="38" ry="12" fill="none" stroke="' + a + '" stroke-width="2"/>' +
                    '<ellipse cx="262" cy="114" rx="38" ry="12" fill="none" stroke="' + a + '" stroke-width="2"/>' +
                    '<ellipse cx="262" cy="98" rx="38" ry="12" fill="none" stroke="' + a + '" stroke-width="2"/></g>' +
                    '<g class="lv-float lv-d2"><circle cx="366" cy="76" r="26" fill="none" stroke="' + b + '" stroke-width="2.2"/>' +
                    '<text x="366" y="84" text-anchor="middle" font-size="24" font-weight="700" fill="' + b + '" font-family="Literata,sans-serif">₽</text></g>' +
                    '<path d="M404,140 v-26 h18 v26 M430,140 v-44 h18 v44 M456,140 v-62 h18 v62" fill="none" stroke="' + a + '" stroke-width="2" opacity=".55" class="lv-rise"/>' +
                    '<path class="lv-dash" d="M196,154 h240" stroke="' + b + '" stroke-width="1.2" opacity=".35" stroke-dasharray="4 8"/>';
            case "chart":
                return '<path d="M206,148 V52 M206,148 H462" fill="none" stroke="' + a + '" stroke-width="1.4" opacity=".5"/>' +
                    '<path d="M214,132 L270,112 L320,120 L372,82 L426,68 L452,42" fill="none" stroke="' + b + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="lv-dash" stroke-dasharray="150 20"/>' +
                    '<g class="lv-float"><circle cx="452" cy="42" r="6" fill="' + a + '"/></g>' +
                    '<g fill="' + a + '" opacity=".45"><rect x="240" y="120" width="16" height="28"/><rect x="296" y="108" width="16" height="40"/><rect x="352" y="94" width="16" height="54"/><rect x="408" y="76" width="16" height="72"/></g>';
            case "envelope":
                return '<rect x="242" y="62" width="156" height="86" rx="8" fill="none" stroke="' + a + '" stroke-width="2.2"/>' +
                    '<path d="M242,66 L320,118 L398,66" fill="none" stroke="' + a + '" stroke-width="2"/>' +
                    '<g class="lv-slide"><rect x="310" y="28" width="52" height="34" rx="4" fill="#111117" stroke="' + b + '" stroke-width="1.8"/>' +
                    '<path d="M318,40 h36 M318,48 h26" stroke="' + b + '" stroke-width="1.4"/></g>' +
                    '<circle cx="430" cy="118" r="4" fill="' + b + '" class="lv-twinkle"/>' +
                    '<path class="lv-dash" d="M210,166 h220" stroke="' + b + '" stroke-width="1.2" opacity=".4" stroke-dasharray="4 8"/>';
            case "star":
                out = "";
                for (i = 0; i < 5; i++) {
                    ang = -Math.PI / 2 + (Math.PI * 2 * i) / 5;
                    x = 320 + Math.cos(ang) * 54;
                    y = 100 + Math.sin(ang) * 54;
                    out += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4" fill="' + b + '"/>';
                    ang = -Math.PI / 2 + (Math.PI * 2 * (i + 0.5)) / 5;
                    x = 320 + Math.cos(ang) * 24;
                    y = 100 + Math.sin(ang) * 24;
                    out += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4" fill="' + b + '"/>';
                }
                return '<polygon points="' + (function () {
                    var pts = [], k, an;
                    for (k = 0; k < 10; k++) {
                        an = -Math.PI / 2 + (Math.PI * k) / 5;
                        var rr = k % 2 ? 26 : 58;
                        pts.push((320 + Math.cos(an) * rr).toFixed(1) + "," + (100 + Math.sin(an) * rr).toFixed(1));
                    }
                    return pts.join(" ");
                })() + '" fill="none" stroke="' + a + '" stroke-width="2.2" class="lv-breathe"/>' + out +
                    '<circle cx="196" cy="56" r="3" fill="' + a + '" class="lv-twinkle"/><circle cx="446" cy="144" r="3" fill="' + a + '" class="lv-twinkle lv-d3"/>';
            case "bubbles":
                return '<g class="lv-float"><rect x="196" y="60" width="126" height="44" rx="16" fill="none" stroke="' + a + '" stroke-width="2"/>' +
                    '<path d="M220,104 l-4,18 l20,-18" fill="none" stroke="' + a + '" stroke-width="2"/>' +
                    '<circle cx="238" cy="82" r="3" fill="' + a + '"/><circle cx="259" cy="82" r="3" fill="' + a + '"/><circle cx="280" cy="82" r="3" fill="' + a + '"/></g>' +
                    '<g class="lv-float lv-d2"><rect x="322" y="88" width="126" height="44" rx="16" fill="none" stroke="' + b + '" stroke-width="2"/>' +
                    '<path d="M410,132 l6,18 l-22,-18" fill="none" stroke="' + b + '" stroke-width="2"/>' +
                    '<path d="M342,102 h84 M342,116 h58" stroke="' + b + '" stroke-width="1.6" opacity=".7"/></g>';
            case "sound":
                out = "";
                for (i = 0; i < 7; i++) {
                    var bh = 22 + ((i * 37 + s) % 54);
                    out += '<rect x="' + (258 + i * 18) + '" y="' + (108 - bh / 2) + '" width="8" height="' + bh +
                        '" rx="4" fill="' + (i % 2 ? b : a) + '" class="lv-bar" style="animation-delay:' + (i * 0.12).toFixed(2) + 's"/>';
                }
                return out + '<g class="lv-breathe"><circle cx="214" cy="100" r="14" fill="none" stroke="' + a + '" stroke-width="2"/>' +
                    '<circle cx="214" cy="100" r="5" fill="' + a + '"/></g>' +
                    '<path class="lv-dash" d="M402,84 q22,16 0,32 M420,70 q38,30 0,60" fill="none" stroke="' + b + '" stroke-width="2" stroke-dasharray="5 6"/>';
            case "spark":
                return '<g class="lv-breathe"><path d="M210,108 l44,-10 M254,98 l-10,-8 M254,98 l-8,10" fill="none" stroke="' + a + '" stroke-width="2.4" stroke-linecap="round"/></g>' +
                    '<g class="lv-breathe lv-d2"><path d="M430,86 l-44,10 M386,96 l10,8 M386,96 l8,-10" fill="none" stroke="' + a + '" stroke-width="2.4" stroke-linecap="round"/></g>' +
                    '<g class="lv-twinkle"><path d="M320,44 l0,26 M320,130 l0,26 M286,100 l26,0 M328,100 l26,0 M300,78 l14,14 M326,108 l14,14 M340,78 l-14,14 M314,108 l-14,14" stroke="' + b + '" stroke-width="2" stroke-linecap="round"/></g>' +
                    '<circle cx="320" cy="100" r="9" fill="' + b + '" class="lv-breathe"/>';
            case "stage":
                return '<ellipse cx="320" cy="150" rx="120" ry="20" fill="none" stroke="' + a + '" stroke-width="1.8" opacity=".6"/>' +
                    '<g class="lv-breathe"><path d="M292,148 q-2,-44 28,-52 q30,8 28,52 Z" fill="none" stroke="' + b + '" stroke-width="2"/>' +
                    '<circle cx="320" cy="82" r="13" fill="none" stroke="' + b + '" stroke-width="2"/></g>' +
                    '<path class="lv-dash" d="M150,40 L250,120 M490,40 L390,120" fill="none" stroke="' + a + '" stroke-width="1.2" opacity=".4" stroke-dasharray="5 7"/>' +
                    '<circle cx="196" cy="58" r="4" fill="' + a + '" class="lv-twinkle"/><circle cx="446" cy="58" r="4" fill="' + a + '" class="lv-twinkle lv-d2"/>';
            case "door":
                return '<rect x="262" y="46" width="116" height="112" rx="6" fill="none" stroke="' + a + '" stroke-width="2.4"/>' +
                    '<rect x="282" y="64" width="76" height="94" fill="none" stroke="' + a + '" stroke-width="1.6" opacity=".6"/>' +
                    '<circle cx="344" cy="112" r="4" fill="' + b + '" class="lv-breathe"/>' +
                    '<path class="lv-slide" d="M200,102 h58 M258,102 l-10,-8 M258,102 l-10,8" fill="none" stroke="' + b + '" stroke-width="2.2" stroke-linecap="round"/>' +
                    '<path d="M404,102 q24,-14 44,0" fill="none" stroke="' + b + '" stroke-width="1.6" opacity=".5" class="lv-dash" stroke-dasharray="4 6"/>';
            case "bridge":
                return '<path d="M206,136 Q320,40 434,136" fill="none" stroke="' + a + '" stroke-width="2.6" class="lv-dash" stroke-dasharray="10 8"/>' +
                    '<line x1="206" y1="70" x2="206" y2="150" stroke="' + b + '" stroke-width="3"/>' +
                    '<line x1="434" y1="70" x2="434" y2="150" stroke="' + b + '" stroke-width="3"/>' +
                    '<line x1="180" y1="150" x2="460" y2="150" stroke="' + b + '" stroke-width="1.4" opacity=".4"/>' +
                    '<g class="lv-float"><circle cx="206" cy="62" r="6" fill="' + b + '"/></g>' +
                    '<g class="lv-float lv-d3"><circle cx="434" cy="62" r="6" fill="' + b + '"/></g>' +
                    '<circle cx="320" cy="74" r="5" fill="' + a + '" class="lv-twinkle"/>';
            case "mask":
                return '<path d="M256,58 q-14,54 10,92 q30,20 54,4 q24,16 54,-4 q24,-38 10,-92 q-64,-18 -128,0 Z" fill="none" stroke="' + a + '" stroke-width="2.4"/>' +
                    '<ellipse cx="298" cy="96" rx="14" ry="9" fill="none" stroke="' + b + '" stroke-width="2"/>' +
                    '<ellipse cx="342" cy="96" rx="14" ry="9" fill="none" stroke="' + b + '" stroke-width="2"/>' +
                    '<path d="M306,130 q14,8 28,0" fill="none" stroke="' + b + '" stroke-width="1.8"/>' +
                    '<path class="lv-twinkle" d="M268,72 l24,-8 M372,128 l22,6" stroke="' + a + '" stroke-width="1.6" opacity=".6"/>';
            case "ladder":
                out = "";
                for (i = 0; i < 5; i++) {
                    out += '<line x1="280" y1="' + (60 + i * 20) + '" x2="360" y2="' + (60 + i * 20) + '" stroke="' + a + '" stroke-width="2" opacity=".7"/>';
                }
                return '<line x1="280" y1="46" x2="280" y2="154" stroke="' + b + '" stroke-width="3"/>' +
                    '<line x1="360" y1="46" x2="360" y2="154" stroke="' + b + '" stroke-width="3"/>' + out +
                    '<g class="lv-rise"><circle cx="320" cy="132" r="7" fill="' + a + '"/></g>' +
                    '<path d="M404,140 v-70 M396,78 l8,-10 l8,10" fill="none" stroke="' + a + '" stroke-width="1.8" class="lv-float"/>';
            case "spiral":
                return '<path d="M320,100 m0,-6 a6,6 0 1,1 -6,6 a12,12 0 1,1 12,-12 a24,24 0 1,1 -24,24 a40,40 0 1,1 40,-40 a58,58 0 1,1 -58,58" fill="none" stroke="' + a + '" stroke-width="2" stroke-linecap="round" class="lv-dash" stroke-dasharray="10 8"/>' +
                    '<circle cx="320" cy="100" r="5" fill="' + b + '" class="lv-breathe"/>' +
                    '<circle cx="200" cy="52" r="3" fill="' + b + '" class="lv-twinkle"/><circle cx="448" cy="146" r="3" fill="' + b + '" class="lv-twinkle lv-d2"/>';
            case "hourglass":
                return '<path d="M258,44 h124 M258,156 h124" stroke="' + a + '" stroke-width="3" stroke-linecap="round"/>' +
                    '<path d="M268,46 q0,40 52,54 q52,-14 52,-54 Z" fill="none" stroke="' + a + '" stroke-width="2"/>' +
                    '<path d="M268,154 q0,-40 52,-54 q52,14 52,54 Z" fill="none" stroke="' + a + '" stroke-width="2"/>' +
                    '<g fill="' + b + '" class="lv-rain"><circle cx="320" cy="106" r="3"/><circle cx="320" cy="118" r="3" style="animation-delay:.4s"/><circle cx="320" cy="132" r="3" style="animation-delay:.8s"/></g>' +
                    '<g class="lv-breathe"><ellipse cx="320" cy="144" rx="26" ry="6" fill="' + b + '" opacity=".6"/></g>';
            case "flame":
                return '<g class="lv-breathe"><path d="M320,34 q30,40 26,64 q22,-12 18,-34 q28,34 14,66 q-12,26 -58,26 q-46,0 -58,-26 q-14,-32 14,-66 q-4,22 18,34 q-4,-24 26,-64 Z" fill="none" stroke="' + a + '" stroke-width="2.4"/></g>' +
                    '<path d="M320,84 q16,22 12,38 q-12,14 -24,0 q-4,-16 12,-38 Z" fill="' + b + '" class="lv-breathe lv-d2"/>' +
                    '<circle cx="236" cy="54" r="3" fill="' + a + '" class="lv-float"/><circle cx="410" cy="70" r="3" fill="' + a + '" class="lv-float lv-d3"/>';
            case "shield":
                return '<path d="M320,36 L398,62 V104 q0,44 -78,70 q-78,-26 -78,-70 V62 Z" fill="none" stroke="' + a + '" stroke-width="2.6"/>' +
                    '<path class="lv-dash" d="M320,52 L380,72 V102 q0,34 -60,54 q-60,-20 -60,-54 V72 Z" fill="none" stroke="' + b + '" stroke-width="1.6" stroke-dasharray="6 6" opacity=".7"/>' +
                    '<path d="M292,100 l20,20 l36,-42" fill="none" stroke="' + b + '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="lv-twinkle"/>';
            case "diamond":
                return '<polygon points="320,38 384,74 320,160 256,74" fill="none" stroke="' + a + '" stroke-width="2.4"/>' +
                    '<path d="M256,74 H384 M320,38 L298,74 L320,160 M320,38 L342,74 L320,160" fill="none" stroke="' + b + '" stroke-width="1.2" opacity=".6"/>' +
                    '<path d="M282,66 l14,-10" stroke="' + b + '" stroke-width="2.2" class="lv-twinkle"/>' +
                    '<circle cx="196" cy="66" r="3" fill="' + a + '" class="lv-twinkle"/><circle cx="444" cy="122" r="3" fill="' + a + '" class="lv-twinkle lv-d2"/>';
            case "tower":
                return '<path d="M300,154 L300,74 L320,40 L340,74 L340,154 Z" fill="none" stroke="' + a + '" stroke-width="2.4"/>' +
                    '<line x1="282" y1="154" x2="358" y2="154" stroke="' + a + '" stroke-width="2.4"/>' +
                    '<circle cx="320" cy="40" r="6" fill="' + b + '" class="lv-breathe"/>' +
                    '<path d="M320,26 q22,-16 42,0 M320,14 q34,-24 62,0" fill="none" stroke="' + b + '" stroke-width="1.6" class="lv-breathe lv-d2"/>' +
                    '<circle cx="234" cy="70" r="2.6" fill="' + a + '" class="lv-twinkle"/><circle cx="410" cy="96" r="2.6" fill="' + a + '" class="lv-twinkle lv-d3"/>';
            case "circuit":
                return '<path d="M210,120 H268 V64 H320 V120 H380 V76 H430" fill="none" stroke="' + a + '" stroke-width="2" stroke-linejoin="round" class="lv-dash" stroke-dasharray="8 7"/>' +
                    '<path d="M210,72 H256 V128 H302 V150 H350" fill="none" stroke="' + b + '" stroke-width="1.6" opacity=".6" stroke-linejoin="round" class="lv-dash" stroke-dasharray="6 8" style="animation-delay:.5s"/>' +
                    '<g fill="' + a + '"><circle cx="210" cy="120" r="5"/><circle cx="320" cy="64" r="5"/><circle cx="430" cy="76" r="5"/></g>' +
                    '<circle cx="380" cy="120" r="6" fill="' + b + '" class="lv-breathe"/>';
            case "grid":
                out = "";
                for (i = 0; i < 9; i++) {
                    x = 262 + (i % 3) * 40;
                    y = 58 + Math.floor(i / 3) * 38;
                    out += '<rect x="' + x + '" y="' + y + '" width="32" height="30" rx="5" fill="none" stroke="' + a + '" stroke-width="1.6" opacity=".7" class="lv-cell" style="animation-delay:' + (i * 0.5).toFixed(1) + 's"/>';
                }
                return out + '<circle cx="454" cy="54" r="4" fill="' + b + '" class="lv-twinkle"/><circle cx="190" cy="146" r="4" fill="' + b + '" class="lv-twinkle lv-d2"/>';
            case "dice":
                return '<g class="lv-float"><rect x="230" y="62" width="64" height="64" rx="12" fill="none" stroke="' + a + '" stroke-width="2.4"/>' +
                    '<g fill="' + a + '"><circle cx="248" cy="80" r="4"/><circle cx="276" cy="80" r="4"/><circle cx="262" cy="94" r="4"/><circle cx="248" cy="108" r="4"/><circle cx="276" cy="108" r="4"/></g></g>' +
                    '<g class="lv-float lv-d2"><rect x="330" y="82" width="64" height="64" rx="12" fill="none" stroke="' + b + '" stroke-width="2.4"/>' +
                    '<g fill="' + b + '"><circle cx="348" cy="100" r="4"/><circle cx="376" cy="128" r="4"/><circle cx="362" cy="114" r="4"/></g></g>' +
                    '<path class="lv-dash" d="M210,152 H430" stroke="' + b + '" stroke-width="1.4" opacity=".4" stroke-dasharray="4 8"/>';
            case "rocket":
                return '<g class="lv-float"><path d="M320,36 q34,34 30,82 l-16,16 h-28 l-16,-16 q-4,-48 30,-82 Z" fill="none" stroke="' + a + '" stroke-width="2.4"/>' +
                    '<circle cx="320" cy="86" r="11" fill="none" stroke="' + b + '" stroke-width="2"/>' +
                    '<path d="M298,118 l-18,22 l24,-6 M342,118 l18,22 l-24,-6" fill="none" stroke="' + a + '" stroke-width="2"/></g>' +
                    '<g class="lv-breathe"><path d="M312,142 q8,22 8,34 q0,-12 8,-34 Z" fill="' + b + '"/></g>' +
                    '<circle cx="230" cy="54" r="3" fill="' + b + '" class="lv-twinkle"/><circle cx="416" cy="72" r="3" fill="' + b + '" class="lv-twinkle lv-d2"/>' +
                    '<path d="M228,124 h36 M244,108 v32" stroke="' + a + '" stroke-width="1.4" opacity=".35"/>';
            case "droplet":
                return '<path d="M320,38 q40,54 32,82 q-4,30 -32,30 q-28,0 -32,-30 q-8,-28 32,-82 Z" fill="none" stroke="' + a + '" stroke-width="2.4"/>' +
                    '<path d="M304,104 q-8,-18 8,-34" fill="none" stroke="' + b + '" stroke-width="2" stroke-linecap="round" class="lv-twinkle"/>' +
                    '<ellipse cx="320" cy="160" rx="66" ry="9" fill="none" stroke="' + b + '" stroke-width="1.6" class="lv-breathe"/>' +
                    '<ellipse cx="320" cy="160" rx="98" ry="14" fill="none" stroke="' + a + '" stroke-width="1" opacity=".4" class="lv-breathe lv-d2"/>' +
                    '<circle cx="230" cy="58" r="3" fill="' + b + '" class="lv-twinkle"/>';
            default:
                return '<circle cx="320" cy="100" r="54" fill="none" stroke="' + a + '" stroke-width="2" class="lv-breathe"/>' +
                    '<circle cx="320" cy="100" r="8" fill="' + b + '"/>';
        }
    }

    var sceneCount = 0;

    /* Публичный рендер сцены урока: (course, lesson, opts) -> HTML. */
    function visualScene(course, lesson, opts) {
        opts = opts || {};
        var cid = (course && course.id) || "c_default";
        var pillar = (course && course.pillar) || "mind";
        var h = hash32(cid);
        var base = PILLAR_HUE[pillar] || 35;
        var hue = (base + ((h % 37) - 18) + 360) % 360;
        var hue2 = (hue + ((h & 1) ? 152 : 42) + 360) % 360;
        var a = hslHex(hue, 0.62, 0.68);
        var b = hslHex(hue2, 0.56, 0.65);
        var motif = MOTIF_BY_COURSE[cid] || "orbit";
        var idx = Math.max(1, Number(opts.index) || 1);
        var total = Math.max(idx, Number(opts.total) || idx);
        var uid = "lvis" + (++sceneCount);
        var seed = (h % 997) + idx * 13;
        var inner = sceneMotif(motif, { a: a, b: b, seed: seed });
        var title = String((lesson && lesson.title) || "");
        var sub = String((lesson && lesson.sub) || "");
        var kicker = String((course && course.skillName) || (course && course.title) || "");
        var glyph = MOTIF_GLYPH[motif] || "◈";
        var lines = "";
        var i;
        for (i = 0; i < 7; i++) {
            lines += '<line x1="' + (i + 1) * 90 + '" y1="0" x2="' + (i + 1) * 90 + '" y2="210" stroke="rgba(226,190,125,.055)"/>';
        }
        for (i = 0; i < 4; i++) {
            lines += '<line x1="0" y1="' + (i + 1) * 52 + '" x2="640" y2="' + (i + 1) * 52 + '" stroke="rgba(226,190,125,.055)"/>';
        }
        var shown = Math.min(total, 12);
        var lit = Math.max(1, Math.round((idx / total) * shown));
        var ticks = "";
        for (i = 0; i < shown; i++) {
            ticks += '<rect x="' + (24 + i * 13) + '" y="188" width="8" height="4" rx="2" fill="' + (i < lit ? a : "rgba(255,255,255,.13)") + '"/>';
        }
        var label = (kicker ? kicker + " — " : "") + (title || "урок");
        var svg = '<svg class="lvis-svg" viewBox="0 0 640 210" role="img" aria-label="' + esc(label) +
            '" preserveAspectRatio="xMidYMid slice">' +
            '<defs>' +
            '<linearGradient id="' + uid + 'bg" x1="0" y1="0" x2="1" y2="1">' +
            '<stop offset="0" stop-color="#15151b"/><stop offset="1" stop-color="#0a0a0c"/></linearGradient>' +
            '<radialGradient id="' + uid + 'glow" cx="50%" cy="50%" r="50%">' +
            '<stop offset="0" stop-color="' + a + '" stop-opacity=".26"/><stop offset="1" stop-color="' + a + '" stop-opacity="0"/>' +
            '</radialGradient>' +
            '</defs>' +
            '<rect width="640" height="210" fill="url(#' + uid + 'bg)"/>' +
            '<g>' + lines + '</g>' +
            '<circle cx="320" cy="100" r="150" fill="url(#' + uid + 'glow)"/>' +
            '<rect x="0" y="0" width="4" height="210" fill="' + a + '"/>' +
            '<rect x=".5" y=".5" width="639" height="209" fill="none" stroke="rgba(226,190,125,.2)"/>' +
            inner + ticks +
            '<text x="616" y="30" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="10" fill="rgba(226,190,125,.55)" letter-spacing="2">SYNAPSE</text>' +
            '</svg>';
        return '<figure class="lvis lvis-' + esc(motif) + '" style="--lv-a:' + a + ';--lv-b:' + b + ';">' +
            svg +
            '<figcaption class="lvis-cap">' +
            '<span class="lvis-icon" aria-hidden="true">' + esc(glyph) + '</span>' +
            '<span class="lvis-cap-text">' +
            '<span class="lvis-kicker">' + esc(kicker) + (sub ? " // " + esc(sub) : "") + '</span>' +
            '<span class="lvis-title">' + esc(title) + '</span>' +
            '</span>' +
            '<span class="lvis-count" aria-label="Урок ' + idx + ' из ' + total + '">' + (idx < 10 ? "0" : "") + idx +
            '<i>/' + (total < 10 ? "0" : "") + total + '</i></span>' +
            '</figcaption>' +
            '</figure>';
    }

    window.LessonDiagramBlocks = {
        diagram: diagram,
        chart: chart,
        anim: anim,
        scene: visualScene,
        esc: esc,
        truncate: truncate
    };
})();
