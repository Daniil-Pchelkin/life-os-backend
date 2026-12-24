/* =====================================================================
   Synapse AI orb + assistant hint cleanup (UI-only, no backend changes).

   1) Orb: injects a golden line-sphere SVG (wireframe great circles +
      pentagon "synapse" plexus) INSIDE the existing #u2-assist-open button.
      The button node is never replaced, so ui_home.js drag/click/dock logic
      keeps working; styling lives in css/assistant_orb.css.
   2) Hints: removes example prompts / quick suggestion chips / "ПОДСКАЗКИ"
      toggle / hint line from the assistant panel and neutralises the
      placeholder. Error messages and save/cancel proposal UI are untouched.
   ===================================================================== */
(function () {
    'use strict';

    var orbSeq = 0;

    /* ---------- SVG: золотая сфера из тонких линий ---------- */
    function buildOrbSvg() {
        var id = 'so' + (++orbSeq);
        var defs = [
            '<defs>',
            '<radialGradient id="' + id + 'body" cx="34%" cy="24%" r="86%">',
            '<stop offset="0" stop-color="var(--orb-body-hi)"/>',
            '<stop offset=".34" stop-color="var(--orb-body)"/>',
            '<stop offset=".72" stop-color="var(--orb-body)"/>',
            '<stop offset="1" stop-color="var(--orb-body)"/>',
            '</radialGradient>',
            '<radialGradient id="' + id + 'sheen" cx="30%" cy="16%" r="60%">',
            '<stop offset="0" stop-color="var(--orb-line)" stop-opacity=".32"/>',
            '<stop offset=".4" stop-color="var(--orb-line)" stop-opacity=".1"/>',
            '<stop offset="1" stop-color="var(--orb-line)" stop-opacity="0"/>',
            '</radialGradient>',
            '<linearGradient id="' + id + 'line" x1="10%" y1="4%" x2="90%" y2="98%">',
            '<stop offset="0" stop-color="var(--orb-line)"/>',
            '<stop offset=".4" stop-color="var(--orb-line)"/>',
            '<stop offset=".74" stop-color="var(--orb-line)"/>',
            '<stop offset="1" stop-color="var(--orb-line2)"/>',
            '</linearGradient>',
            '<linearGradient id="' + id + 'rim" x1="10%" y1="6%" x2="90%" y2="94%">',
            '<stop offset="0" stop-color="var(--orb-line)" stop-opacity=".98"/>',
            '<stop offset=".45" stop-color="var(--orb-line)" stop-opacity=".65"/>',
            '<stop offset="1" stop-color="var(--orb-line2)" stop-opacity=".55"/>',
            '</linearGradient>',
            '<radialGradient id="' + id + 'hot" cx="32%" cy="22%" r="92%">',
            '<stop offset="0" stop-color="var(--orb-line)"/>',
            '<stop offset=".55" stop-color="var(--orb-line)"/>',
            '<stop offset="1" stop-color="var(--orb-line)"/>',
            '</radialGradient>',
            '<radialGradient id="' + id + 'halo" cx="50%" cy="50%" r="50%">',
            '<stop offset="0" stop-color="var(--orb-line)" stop-opacity=".55"/>',
            '<stop offset=".55" stop-color="var(--orb-line)" stop-opacity=".22"/>',
            '<stop offset="1" stop-color="var(--orb-line)" stop-opacity="0"/>',
            '</radialGradient>',
            '</defs>'
        ].join('');

        /* Каркас глобуса: меридианы (узкие эллипсы) + широты, наклонённые
           так, чтобы сфера читалась объёмной. Вся группа медленно вращается. */
        var wire = [
            '<g class="syn-orb__wire" fill="none" stroke="url(#' + id + 'line)" stroke-linecap="round">',
            '<g opacity=".62" stroke-width=".55">',
            '<ellipse cx="32" cy="32" rx="6.57" ry="25.4" transform="rotate(-18 32 32)"/>',
            '<ellipse cx="32" cy="32" rx="17.96" ry="25.4" transform="rotate(-18 32 32)"/>',
            '<ellipse cx="32" cy="32" rx="24.53" ry="25.4" transform="rotate(-18 32 32)"/>',
            '<ellipse cx="32" cy="32" rx="24.53" ry="25.4" transform="rotate(18 32 32)"/>',
            '<ellipse cx="32" cy="32" rx="17.96" ry="25.4" transform="rotate(18 32 32)"/>',
            '<ellipse cx="32" cy="32" rx="6.57" ry="25.4" transform="rotate(18 32 32)"/>',
            '</g>',
            '<g opacity=".7" stroke-width=".6">',
            '<ellipse cx="32" cy="32" rx="25.4" ry="8.68" transform="rotate(-18 32 32)"/>',
            '<ellipse cx="32" cy="32" rx="23.05" ry="7.88" transform="translate(0 -10.26) rotate(-18 32 32)"/>',
            '<ellipse cx="32" cy="32" rx="23.05" ry="7.88" transform="translate(0 10.26) rotate(-18 32 32)"/>',
            '<ellipse cx="32" cy="32" rx="15.9" ry="5.44" transform="translate(0 -19.06) rotate(-18 32 32)"/>',
            '<ellipse cx="32" cy="32" rx="15.9" ry="5.44" transform="translate(0 19.06) rotate(-18 32 32)"/>',
            '</g>',
            '</g>'
        ].join('');

        /* Синапс-плексус: пятиугольная сеть узлов со спицами к центру.
           Статичен поверх вращающегося каркаса — как созвездие на сфере. */
        var edges = [
            [32, 9.2, 45.6, 20.4], [45.6, 20.4, 42.2, 42.6],
            [42.2, 42.6, 24.4, 47.4], [24.4, 47.4, 16, 28.4],
            [16, 28.4, 32, 9.2],
            [32.2, 31.4, 32, 9.2], [32.2, 31.4, 45.6, 20.4],
            [32.2, 31.4, 42.2, 42.6], [32.2, 31.4, 24.4, 47.4],
            [32.2, 31.4, 16, 28.4],
            [45.6, 20.4, 50.2, 32.6], [42.2, 42.6, 50.2, 32.6]
        ];
        var spokes = [
            '<g class="syn-orb__links" fill="none" stroke="url(#' + id + 'hot)" stroke-linecap="round">',
            '<g stroke-width="1.02" opacity=".95">'
        ];
        var i;
        for (i = 0; i < 5; i++) {
            spokes.push('<line x1="' + edges[i][0] + '" y1="' + edges[i][1] + '" x2="' + edges[i][2] + '" y2="' + edges[i][3] + '"/>');
        }
        spokes.push('</g><g stroke-width=".66" opacity=".78">');
        for (i = 5; i < edges.length; i++) {
            spokes.push('<line x1="' + edges[i][0] + '" y1="' + edges[i][1] + '" x2="' + edges[i][2] + '" y2="' + edges[i][3] + '"/>');
        }
        spokes.push('</g></g>');

        var nodes = [
            [32, 9.2, 1.55], [45.6, 20.4, 1.4], [42.2, 42.6, 1.5],
            [24.4, 47.4, 1.3], [16, 28.4, 1.45], [50.2, 32.6, 1.05]
        ];
        var glyphs = [];
        for (i = 0; i < nodes.length; i++) {
            glyphs.push('<circle cx="' + nodes[i][0] + '" cy="' + nodes[i][1] + '" r="' + (nodes[i][2] + 2.1) + '" fill="url(#' + id + 'halo)"/>');
            glyphs.push('<circle cx="' + nodes[i][0] + '" cy="' + nodes[i][1] + '" r="' + nodes[i][2] + '" fill="var(--orb-line)"/>');
        }
        var plexus = [
            spokes.join(''),
            '<g class="syn-orb__nodes">', glyphs.join(''), '</g>',
            /* центральный синапс: кольцо + светящееся ядро */
            '<circle class="syn-orb__pulse" cx="32.2" cy="31.4" r="5.4" fill="url(#' + id + 'halo)"/>',
            '<circle cx="32.2" cy="31.4" r="3.35" fill="none" stroke="var(--orb-line)" stroke-width=".55" opacity=".7"/>',
            '<circle cx="32.2" cy="31.4" r="1.95" fill="var(--orb-line)"/>',
            '<circle cx="31.6" cy="30.8" r=".62" fill="var(--orb-inner-dot)" opacity=".9"/>'
        ].join('');

        var glint = '<path d="M11.6 25.2 A21.6 21.6 0 0 1 25.2 11.6" fill="none" stroke="var(--orb-line)" stroke-opacity=".5" stroke-width=".8" stroke-linecap="round"/>';

        return [
            '<svg class="syn-orb__svg" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">',
            defs,
            '<circle class="syn-orb__body" cx="32" cy="32" r="25.2" fill="url(#' + id + 'body)" stroke="url(#' + id + 'rim)" stroke-width="1.1"/>',
            '<circle class="syn-orb__sheen" cx="32" cy="32" r="24.9" fill="url(#' + id + 'sheen)"/>',
            wire,
            plexus,
            glint,
            '</svg>'
        ].join('');
    }

    /* ---------- 1) Орб ---------- */
    function enhance(btn) {
        if (!btn || btn.nodeType !== 1) btn = document.getElementById('u2-assist-open');
        if (!btn || btn.getAttribute('data-syn-orb') === '1') return false;
        var host = btn.querySelector('.syn-orb');
        if (!host) {
            host = document.createElement('span');
            host.className = 'syn-orb';
            host.setAttribute('aria-hidden', 'true');
            host.innerHTML = buildOrbSvg();
            btn.appendChild(host);
        }
        btn.classList.add('syn-orb-ready');
        btn.setAttribute('data-syn-orb', '1');
        /* Доступность: кнопка уже имеет aria-label от ui_home.js; не перетираем,
           но гарантируем, что имя есть, если разметка изменится. */
        if (!btn.getAttribute('aria-label') && !btn.getAttribute('title')) {
            btn.setAttribute('aria-label', 'Открыть ИИ-помощника Synapse');
        }
        btn.setAttribute('data-orb', 'synapse');
        return true;
    }

    function scanOrb() {
        var btn = document.getElementById('u2-assist-open');
        if (btn) enhance(btn);
    }

    /* ---------- 2) Подсказки/примеры в ИИ: убрать ---------- */
    var HINT_SELECTORS = [
        '#assist-example-list', '.assist-examples',
        '#assist-examples',
        '#assist-hint', '.assist-hint',
        '#assist-insights', '.assist-insights',
        '#assist-insight-list', '.assist-insight-list',
        '#assist-quick', '.assist-quick',
        '.assist-example-chip', '.assist-quick-chip', '.assist-insight-chip',
        '.assist-suggestion', '.assist-suggestions'
    ];

    function sweepHints(root) {
        root = root || document;
        for (var i = 0; i < HINT_SELECTORS.length; i++) {
            var nodes;
            try { nodes = root.querySelectorAll(HINT_SELECTORS[i]); } catch (e) { continue; }
            for (var j = 0; j < nodes.length; j++) {
                var n = nodes[j];
                if (n.getAttribute('data-syn-hint-hidden') === '1') continue;
                n.setAttribute('data-syn-hint-hidden', '1');
                n.setAttribute('aria-hidden', 'true');
                if (n.tagName === 'BUTTON') n.hidden = true;
                n.style.setProperty('display', 'none', 'important');
                /* Если это контейнер со списком — освобождаем его от узлов,
                   чтобы даже при снятии стиля ничего не всплыло. */
                if (n.id === 'assist-example-list' || n.id === 'assist-insight-list' || n.id === 'assist-quick' || n.classList.contains('assist-examples') || n.classList.contains('assist-insights')) {
                    while (n.firstChild) n.removeChild(n.firstChild);
                }
            }
        }
        /* Нейтральный placeholder вместо подсказки-примера. */
        var box = document.getElementById('assist-text');
        if (box) {
            var ph = box.getAttribute('placeholder') || '';
            if (ph.indexOf('Почему') !== -1 || ph.indexOf('/') !== -1 || ph === '') {
                box.setAttribute('placeholder', 'Напиши сообщение…');
            }
        }
        /* Кнопка «ПОДСКАЗКИ» могла быть скрыта только атрибутом hidden. */
        var toggle = document.getElementById('assist-examples');
        if (toggle) {
            toggle.hidden = true;
            toggle.style.setProperty('display', 'none', 'important');
        }
    }

    function init() {
        scanOrb();
        sweepHints(document);
    }

    window.SynapseOrb = {
        enhance: enhance,
        refresh: function () { scanOrb(); sweepHints(document); },
        svg: buildOrbSvg
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
    window.addEventListener('load', init);
    /* ui_home.js / ai_chat.js могут дорисовывать DOM после DOMContentLoaded. */
    setTimeout(init, 80);
    setTimeout(init, 400);
    setTimeout(function () { sweepHints(document); }, 1600);

    /* Лёгкий наблюдатель только за прямыми детьми body: кнопка орба добавляется
       ui_home.js в body. За подсказками следим, пока панель ассистента жива:
       ai_chat.js перерисовывает их только при новых данных, поэтому наблюдаем
       за контейнером панели (childList/subtree) с дешёвым sweep. */
    if (typeof MutationObserver === 'function') {
        try {
            var bodyObs = new MutationObserver(function (muts) {
                for (var i = 0; i < muts.length; i++) {
                    if (muts[i].addedNodes && muts[i].addedNodes.length) { scanOrb(); break; }
                }
            });
            if (document.body) bodyObs.observe(document.body, { childList: true });
            else bodyObs.observe(document.documentElement, { childList: true });
        } catch (e) { /* ignore */ }
    }

    /* Отметка о загрузке для check_frontend.py: файл подключается тегом <script defer>,
       а не через loadModule, поэтому ничего не перезагружает. */
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["assistant_orb"] = true;
})();
