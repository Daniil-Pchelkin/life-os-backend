/* =====================================================================
   js/features/visuals/visuals.js — Synapse visual layer
   ---------------------------------------------------------------------
   Отвечает за раздел «Рекорды» (его разметка статична в index.html и
   перерисовывается renderRecords()): hero-карточка с иллюстрацией и
   компактной аналитикой, иконки в карточках рекордов, аккуратное
   пустое состояние истории. Остальные разделы (финансы, цели,
   привычки, настроение, арена) рисуют свои SVG в своих модулях, а
   общие стили лежат в css/visuals.css.

   Ничего не хранит и не меняет state; только дополняет DOM.
   ===================================================================== */
(function () {
    "use strict";

    if (typeof document === "undefined") return;

    var ICONS = {
        pushups: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 16h5l3-5 4 4 4-6"/><circle cx="19" cy="5" r="2"/><path d="M4 20h16"/></svg>',
        pullups: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16"/><path d="M8 4v5a4 4 0 0 0 8 0V4"/><path d="M9 15h6l-1 5h-4z"/></svg>',
        squats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="4.5" r="2"/><path d="M12 7v5l-4 3 2 5"/><path d="M12 12l5 2-1 5"/><path d="M8 10l4 1 4-2"/></svg>',
        plank: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="20" cy="9" r="2"/><path d="M18 11l-7 2-6 4"/><path d="M11 13l3 4"/><path d="M3 20h18"/></svg>',
        press: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="4" r="2"/><path d="M5 10l7 1 7-1"/><path d="M9 12l-2 5"/><path d="M15 12l2 5"/><path d="M7 20h10"/></svg>',
        jumps: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="5" r="2"/><path d="M12 8l-3 4 3 3 3-3z"/><path d="M8 20l2-5"/><path d="M16 20l-2-5"/><path d="M5 9l2-3"/><path d="M19 9l-2-3"/></svg>',
        burpees: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="14" cy="4.5" r="2"/><path d="M13 7l-3 5 5 3-2 5"/><path d="M10 12l-5 3"/><path d="M4 20h16"/></svg>',
        run: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="16" cy="4.5" r="2"/><path d="M15 7l-4 5 5 3-2 5"/><path d="M11 12l-5 2"/><path d="M5 9l3-1"/></svg>',
        hold: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></svg>',
        forward: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="17" cy="7" r="2"/><path d="M16 10l-6 3-5 4"/><path d="M10 13l2 5"/><path d="M3 14l3-1"/></svg>',
        default: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M12 14v4"/><path d="M8 21h8"/><path d="M7 6H4a3 3 0 0 0 3 4"/><path d="M17 6h3a3 3 0 0 1-3 4"/></svg>'
    };

    var TROPHY_ART =
        '<svg viewBox="0 0 96 96" fill="none" aria-hidden="true">' +
        '<defs>' +
        '<radialGradient id="vuRecGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#a63a24" stop-opacity=".32"/><stop offset="1" stop-color="#a63a24" stop-opacity="0"/></radialGradient>' +
        '<linearGradient id="vuRecGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a63a24"/><stop offset="1" stop-color="#b5482e"/></linearGradient>' +
        '</defs>' +
        '<circle cx="48" cy="48" r="45" fill="url(#vuRecGlow)"/>' +
        '<circle class="vu-fx-pulse" cx="48" cy="48" r="34" stroke="#a63a24" stroke-opacity=".25" stroke-width="1" stroke-dasharray="2 5"/>' +
        '<g class="vu-fx-swing">' +
        '<path d="M34 22h28v13a14 14 0 0 1-28 0z" fill="#f1ebe0" stroke="#a63a24" stroke-width="1.7"/>' +
        '<path d="M34 26H23a10 10 0 0 0 11 12M62 26h11a10 10 0 0 1-11 12" stroke="#a63a24" stroke-opacity=".65" stroke-width="1.5" stroke-linecap="round"/>' +
        '<path d="M48 29l2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8z" fill="url(#vuRecGrad)"/>' +
        '</g>' +
        '<path d="M48 51v13" stroke="#a63a24" stroke-width="1.7" stroke-linecap="round"/>' +
        '<path d="M35 71h26" stroke="#a63a24" stroke-width="1.8" stroke-linecap="round"/>' +
        '<circle class="vu-fx-float" cx="17" cy="30" r="2" fill="#a63a24"/>' +
        '<circle class="vu-fx-float2" cx="80" cy="40" r="1.6" fill="#a63a24" opacity=".7"/>' +
        '<circle class="vu-fx-float" cx="75" cy="16" r="1.2" fill="#a63a24" opacity=".7"/>' +
        '</svg>';

    var MEDAL_EMPTY_ART =
        '<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">' +
        '<circle cx="32" cy="24" r="13" stroke="#a63a24" stroke-width="1.6" opacity=".7"/>' +
        '<circle cx="32" cy="24" r="8" stroke="#a63a24" stroke-width="1" opacity=".4"/>' +
        '<path d="M25 35l-6 22 13-7 13 7-6-22" stroke="#a63a24" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity=".7"/>' +
        '<circle cx="32" cy="24" r="2" fill="#a63a24" opacity=".8"/>' +
        '</svg>';

    var HERO_HTML =
        '<div class="vu-hero vu-hero-records" data-vu-records="1">' +
        '<div class="vu-hero-art">' + TROPHY_ART + '</div>' +
        '<div class="vu-hero-main">' +
        '<div class="vu-hero-kicker">Личные вершины</div>' +
        '<div class="vu-hero-big"><span id="vu-rec-filled">0</span><span id="vu-rec-of">из 0</span><small>рекордов</small></div>' +
        '<div class="vu-hero-line" id="vu-rec-line">Внеси результат — покажу уровень.</div>' +
        '<div class="vu-meter"><span class="vu-meter-fill" id="vu-rec-bar" style="width:0%"></span></div>' +
        '</div>' +
        '</div>';

    function iconForName(name) {
        var n = String(name || "").toLowerCase();
        if (n.indexOf("отжим") >= 0) return ICONS.pushups;
        if (n.indexOf("подтяг") >= 0) return ICONS.pullups;
        if (n.indexOf("присед") >= 0) return ICONS.squats;
        if (n.indexOf("планк") >= 0) return ICONS.plank;
        if (n.indexOf("пресс") >= 0) return ICONS.press;
        if (n.indexOf("прыж") >= 0) return ICONS.jumps;
        if (n.indexOf("берпи") >= 0) return ICONS.burpees;
        if (n.indexOf("бег") >= 0 || n.indexOf("1 км") >= 0 || n.indexOf("1км") >= 0) return ICONS.run;
        if (n.indexOf("задержк") >= 0 || n.indexOf("дыхан") >= 0) return ICONS.hold;
        if (n.indexOf("наклон") >= 0) return ICONS.forward;
        return ICONS.default;
    }

    function plural(n, one, few, many) {
        var m10 = n % 10, m100 = n % 100;
        if (m10 === 1 && m100 !== 11) return one;
        if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
        return many;
    }

    function ensureHero(section) {
        if (section.querySelector(".vu-hero-records")) return;
        var firstPanel = section.querySelector(".t-panel");
        var hero = document.createElement("div");
        hero.innerHTML = HERO_HTML;
        var node = hero.firstChild;
        if (firstPanel && firstPanel.parentNode === section) {
            section.insertBefore(node, firstPanel);
        } else {
            section.insertBefore(node, section.firstChild);
        }
    }

    function markPanels(section) {
        var panels = section.querySelectorAll(":scope > .t-panel");
        for (var i = 0; i < panels.length; i++) {
            var p = panels[i];
            if (p.querySelector("#records-grid")) p.classList.add("vu-rec-panel-main");
            else if (p.querySelector("#record-inputs")) p.classList.add("vu-rec-panel-form");
            else if (p.querySelector("#record-history")) p.classList.add("vu-rec-panel-hist");
        }
    }

    function setText(el, text) {
        if (el && el.textContent !== text) el.textContent = text;
    }

    function normalizeCopy(section) {
        var rows = section.querySelectorAll(".t-panel > .micro-row");
        for (var i = 0; i < rows.length; i++) {
            var row = rows[i];
            var spans = row.querySelectorAll(":scope > span");
            if (!spans.length) continue;
            var panel = row.parentNode;
            if (panel.classList.contains("vu-rec-panel-form")) {
                setText(spans[0], "Новый результат");
                if (spans[1]) setText(spans[1], "Побей свой рекорд");
            } else if (panel.classList.contains("vu-rec-panel-hist")) {
                setText(spans[0], "История рекордов");
                var cntSpan = spans[1];
                if (cntSpan) {
                    var hist = section.querySelector("#record-history");
                    var n = hist ? hist.querySelectorAll(".tele-row").length : 0;
                    setText(cntSpan, n + " " + plural(n, "запись", "записи", "записей"));
                }
            }
        }
    }

    /* Разметка «Рекордов» в index.html написана КАПСОМ («ОТЖИМАНИЯ (РАЗ)»).
       Приводим подписи строк и единицы к обычному предложению, чтобы
       форма и история читались как часть нового UI. */
    function sentenceCase(s) {
        if (!s) return s;
        var t = s.toLowerCase();
        var i = 0;
        while (i < t.length && /[\s\u00a0]/.test(t.charAt(i))) i++;
        if (i < t.length) t = t.slice(0, i) + t.charAt(i).toUpperCase() + t.slice(i + 1);
        return t;
    }

    function setOwnText(node, text) {
        if (node && node.textContent !== text) node.textContent = text;
    }

    function normalizeRecordText(section) {
        var labels = section.querySelectorAll("#record-inputs .rec-input-label");
        for (var i = 0; i < labels.length; i++) {
            var label = labels[i];
            for (var n = label.firstChild; n; n = n.nextSibling) {
                if (n.nodeType === 3) {
                    var nv = sentenceCase(n.nodeValue);
                    if (nv !== n.nodeValue) n.nodeValue = nv;
                } else if (n.nodeType === 1 && n.tagName === "SMALL") {
                    setOwnText(n, sentenceCase(n.textContent));
                }
            }
        }
        var units = section.querySelectorAll(".rec-value .rec-unit");
        for (var j = 0; j < units.length; j++) {
            var u = String(units[j].textContent || "").toLowerCase();
            setOwnText(units[j], u);
        }
        var rows = section.querySelectorAll("#record-history .tele-row");
        for (var k = 0; k < rows.length; k++) {
            var cells = rows[k].children;
            if (cells[0]) setOwnText(cells[0], sentenceCase(cells[0].textContent));
            if (cells[1]) setOwnText(cells[1], sentenceCase(cells[1].textContent));
        }
    }

    function addIcons(section) {
        var cards = section.querySelectorAll(".rec-card");
        for (var i = 0; i < cards.length; i++) {
            var card = cards[i];
            if (card.querySelector(".vu-rec-ico")) continue;
            var head = card.querySelector(".rec-head");
            if (!head) continue;
            var nameEl = head.querySelector(".rec-name");
            var name = nameEl ? nameEl.textContent : "";
            var ico = document.createElement("span");
            ico.className = "vu-rec-ico";
            ico.innerHTML = iconForName(name);
            head.insertBefore(ico, head.firstChild);
        }
    }

    function fixHistoryEmpty(section) {
        var hist = section.querySelector("#record-history");
        if (!hist) return;
        if (hist.querySelector(".tele-row") || hist.querySelector(".vu-empty")) return;
        hist.innerHTML = '<div class="vu-empty vu-empty-sm">' +
            '<span class="vu-empty-art">' + MEDAL_EMPTY_ART + '</span>' +
            '<p>История пока пуста. Внеси первый рекорд — и он появится здесь.</p>' +
            '</div>';
    }

    function updateHero(section) {
        var cards = section.querySelectorAll(".rec-card");
        var total = cards.length;
        var filled = 0;
        var strong = 0;
        for (var i = 0; i < cards.length; i++) {
            if (!cards[i].querySelector(".rec-empty")) filled++;
            var badge = cards[i].querySelector(".rec-badge");
            if (badge && /сильн/i.test(badge.textContent || "")) strong++;
        }
        var hist = section.querySelector("#record-history");
        var hCount = hist ? hist.querySelectorAll(".tele-row").length : 0;
        setText(section.querySelector("#vu-rec-filled"), String(filled));
        setText(section.querySelector("#vu-rec-of"), "из " + total);
        var line = section.querySelector("#vu-rec-line");
        if (line) {
            var html;
            if (filled > 0) {
                html = "Сильных результатов: <b>" + strong + "</b> · в истории <b>" + hCount + "</b> " +
                    plural(hCount, "запись", "записи", "записей");
            } else {
                html = "Пока пусто. Внеси первый результат в форме ниже.";
            }
            if (line.innerHTML !== html) line.innerHTML = html;
        }
        var bar = section.querySelector("#vu-rec-bar");
        if (bar) {
            var pct = total ? Math.round((filled / total) * 100) : 0;
            var w = pct + "%";
            if (bar.style.width !== w) bar.style.width = w;
            bar.classList.toggle("is-danger", false);
        }
    }

    function decorate() {
        var section = document.getElementById("view-records");
        if (!section) return;
        ensureHero(section);
        markPanels(section);
        normalizeCopy(section);
        normalizeRecordText(section);
        addIcons(section);
        fixHistoryEmpty(section);
        updateHero(section);
    }

    function start() {
        var section = document.getElementById("view-records");
        if (!section) return;
        var scheduled = false;
        function schedule() {
            if (scheduled) return;
            scheduled = true;
            (window.requestAnimationFrame || setTimeout)(function () {
                scheduled = false;
                try { decorate(); } catch (e) {}
            });
        }
        decorate();
        try {
            var mo = new MutationObserver(schedule);
            mo.observe(section, { childList: true, subtree: true, characterData: true });
        } catch (e) {}
        // страховка на случай поздней отрисовки секции загрузчиком
        setTimeout(decorate, 400);
        setTimeout(decorate, 1500);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start);
    } else {
        start();
    }

    window.__VU_visuals = { decorate: decorate };
})();
