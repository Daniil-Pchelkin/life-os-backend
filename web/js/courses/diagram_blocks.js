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

    window.LessonDiagramBlocks = {
        diagram: diagram,
        chart: chart,
        anim: anim,
        esc: esc,
        truncate: truncate
    };
})();
