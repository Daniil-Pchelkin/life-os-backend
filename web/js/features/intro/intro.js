/* ============================================================
   SYNAPSE // ИНТРО (v1)
   Полноэкранная кинематографичная история первого запуска:
   хаос -> усталость -> Synapse -> пять сфер -> ритм -> система -> SYNAPSE.

   API: window.SynapseIntro { show({force, seek, speed}), hide(), isDone() }
   localStorage: synapse_intro_v1_done = "1" (один раз на установку/версию)
   Зависимости: css/intro.css (если тега нет — файл подключается сам).
   Показ: только после снятия #splash и только когда онбординг пройден.
   ============================================================ */
(function () {
    "use strict";

    var KEY = "synapse_intro_v1_done";
    var ROOT_ID = "synapse-intro";
    var TOTAL = 24000;              /* длительность всей истории, мс */
    var STATIC_MS = 2600;           /* короткая статичная версия */
    var SCENES = [
        { key: "chaos",   label: "ХАОС",          start: 0,     end: 3400 },
        { key: "fog",     label: "ТУМАН",         start: 3400,  end: 6800 },
        { key: "awaken",  label: "ПРОБУЖДЕНИЕ",   start: 6800,  end: 9600 },
        { key: "spheres", label: "ПЯТЬ СФЕР",     start: 9600,  end: 14000 },
        { key: "rhythm",  label: "РИТМ",          start: 14000, end: 18200 },
        { key: "system",  label: "СИСТЕМА",       start: 18200, end: 21400 },
        { key: "finale",  label: "SYNAPSE",       start: 21400, end: 24000 }
    ];

    var state = null;      /* активный показ */
    var autoLauncher = null;

    /* ---------------- утилиты ---------------- */

    function hasStorage() {
        try { return !!window.localStorage; } catch (e) { return false; }
    }
    function isDone() {
        try { return localStorage.getItem(KEY) === "1"; } catch (e) { return false; }
    }
    function markDone() {
        try { localStorage.setItem(KEY, "1"); } catch (e) {}
    }
    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
    function psd() { /* safe float parse */
        var v = parseFloat(arguments[0]);
        return isFinite(v) ? v : 0;
    }
    function pad2(n) { return (n < 10 ? "0" : "") + n; }
    function fmtTime(ms) {
        var s = Math.max(0, Math.floor(ms / 1000));
        return Math.floor(s / 60) + ":" + pad2(s % 60);
    }
    function prefersReduced() {
        if (window.__SYNAPSE_FORCE_MOTION === true) return false;
        try { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }
        catch (e) { return false; }
    }
    function ensureCss() {
        try {
            if (document.querySelector('link[href*="intro.css"]')) return;
            var l = document.createElement("link");
            l.rel = "stylesheet";
            l.href = "css/intro.css";
            document.head.appendChild(l);
        } catch (e) {}
    }
    function dispatchDone(detail) {
        try {
            window.__SYNAPSE_INTRO_SETTLED = true;
            var ev;
            try { ev = new CustomEvent("synapse:intro-done", { detail: detail || {} }); }
            catch (e2) { ev = document.createEvent("CustomEvent"); ev.initCustomEvent("synapse:intro-done", false, false, detail || {}); }
            window.dispatchEvent(ev);
        } catch (e) {}
    }

    /* ---------------- разметка ---------------- */

    function notif(x, y, r, icon, text) {
        return '<div class="si-notif" data-at="0.10" style="--x:' + x + 'px;--y:' + y + 'px;--r:' + r + 'deg">' +
            '<b>' + icon + '</b>' + text + '</div>';
    }
    function sphere(id, name, val) {
        return '<div class="si-sphere" data-sphere="' + id + '" data-at="' + val.at + '">' +
            '<span class="si-sphere-name">' + name + '</span>' +
            '<span class="si-sphere-val"><span class="si-num" data-count="' + val.n + '">0</span><small>%</small></span>' +
            '</div>';
    }
    function stars(n, cls) {
        var out = "", i;
        for (i = 0; i < n; i++) out += '<span class="' + cls + '"></span>';
        return out;
    }

    function buildHtml() {
        var days = "", week = "", i;
        for (i = 0; i < 14; i++) days += "<span></span>";
        for (i = 0; i < 21; i++) week += "<span></span>";

        return '' +
        '<div class="si-bg" aria-hidden="true"></div>' +
        '<div class="si-grid" aria-hidden="true"></div>' +
        '<div class="si-dust" aria-hidden="true"></div>' +
        '<div class="si-vignette" aria-hidden="true"></div>' +

        '<div class="si-top">' +
            '<div class="si-brand">SYNAPSE // ИНТРО</div>' +
            '<button class="si-skip" type="button" aria-label="Пропустить интро">Пропустить</button>' +
        '</div>' +

        '<div class="si-scenes">' +

            /* 1. ХАОС */
            '<div class="si-scene" data-scene="chaos">' +
                '<div class="si-kicker si-r" data-at="0.03">07:42 // ЭКРАН ТЕЛЕФОНА</div>' +
                '<h2 class="si-chaos-title si-r" data-at="0.07">ДЕНЬ КАК ХАОС</h2>' +
                '<div class="si-stage">' +
                    notif(-96, -112, -7, "!", "ДЕДЛАЙН ЧЕРЕЗ ЧАС") +
                    notif(84, -146, 5, "✉", "9 НЕПРОЧИТАННЫХ") +
                    notif(-112, 6, 4, "×", "ТЫ ЗАБЫЛ ПРО ЦЕЛЬ") +
                    notif(104, 18, -4, "☾", "СОН 4 Ч 12 М") +
                    notif(-52, 132, 2, "+", "ЕЩЁ ОДИН СПИСОК") +
                    notif(96, 158, 6, "…", "ПОТОМ РАЗБЕРУ") +
                '</div>' +
                '<svg class="si-chaos-pulse si-r" data-at="0.28" viewBox="0 0 260 34" aria-hidden="true">' +
                    '<path d="M0 17 H58 L68 17 L74 6 L82 28 L90 12 L96 17 H150 L160 17 L170 9 L178 24 L186 15 L194 17 H260"/>' +
                '</svg>' +
                '<p class="si-sub si-r" data-at="0.42">Уведомления, дедлайны, забытые цели. Всё сразу — и ни одной системы.</p>' +
            '</div>' +

            /* 2. ТУМАН */
            '<div class="si-scene" data-scene="fog">' +
                '<div class="si-fog-blob si-fog-a" aria-hidden="true"></div>' +
                '<div class="si-fog-blob si-fog-b" aria-hidden="true"></div>' +
                '<div class="si-kicker si-r" data-at="0.05">23:58 // ВНУТРЕННИЙ ДИАЛОГ</div>' +
                '<h2 class="si-title si-r" data-at="0.09">СИЛЫ <span class="si-amber">НА ИСХОДЕ</span></h2>' +
                '<div class="si-goal-chips">' +
                    '<span class="si-goal-chip si-r" data-at="0.16">бег по утрам</span>' +
                    '<span class="si-goal-chip si-r" data-at="0.20">выспаться</span>' +
                    '<span class="si-goal-chip si-r" data-at="0.24">дочитать курс</span>' +
                    '<span class="si-goal-chip si-r" data-at="0.28">фокус на деле</span>' +
                '</div>' +
                '<div class="si-battery si-r" data-at="0.34" aria-hidden="true"><i></i></div>' +
                '<div class="si-battery-cap si-r" data-at="0.34"><span>ЭНЕРГИЯ</span><span>9%</span></div>' +
                '<p class="si-sub si-r" data-at="0.42">Ты не ленивый. Просто дни идут вразнос, а важное тонет в шуме.</p>' +
            '</div>' +

            /* 3. ПРОБУЖДЕНИЕ */
            '<div class="si-scene" data-scene="awaken">' +
                '<div class="si-kicker si-r" data-at="0.04">SYNAPSE // ЗАПУСК</div>' +
                '<div class="si-awaken-mark" data-at="0.10" aria-hidden="true"><i></i><i></i><i></i><div class="si-awaken-core"></div></div>' +
                '<h2 class="si-title si-r" data-at="0.20">ОДИН ВЗГЛЯД —<br><span class="si-amber">И ВСЁ НА МЕСТЕ</span></h2>' +
                '<p class="si-sub si-r" data-at="0.32">Synapse собирает сон, энергию, цели и прогресс в одну спокойную картину дня.</p>' +
                '<div class="si-awaken-lines si-r" data-at="0.44" aria-hidden="true"><span></span><span></span><span></span></div>' +
            '</div>' +

            /* 4. ПЯТЬ СФЕР */
            '<div class="si-scene" data-scene="spheres">' +
                '<div class="si-kicker si-r" data-at="0.02">ПЯТЬ СФЕР // ОДНА СИСТЕМА</div>' +
                '<h2 class="si-title si-r" data-at="0.05">КАРТА <span class="si-amber">ТВОЕЙ ЖИЗНИ</span></h2>' +
                '<div class="si-orbit">' +
                    '<svg class="si-links" viewBox="0 0 320 320" preserveAspectRatio="none" aria-hidden="true">' +
                        '<line x1="160" y1="144" x2="70" y2="54"/><line x1="160" y1="144" x2="250" y2="54"/>' +
                        '<line x1="160" y1="144" x2="38" y2="198"/><line x1="160" y1="144" x2="282" y2="198"/>' +
                        '<line x1="160" y1="144" x2="160" y2="282"/>' +
                        '<line x1="70" y1="54" x2="250" y2="54"/><line x1="38" y1="198" x2="282" y2="198"/>' +
                        '<line x1="70" y1="54" x2="38" y2="198"/><line x1="250" y1="54" x2="282" y2="198"/>' +
                    '</svg>' +
                    '<div class="si-core" aria-hidden="true">SYNAPSE</div>' +
                    sphere("mind",   "Разум",   { at: 0.12, n: 86 }) +
                    sphere("body",   "Тело",    { at: 0.20, n: 72 }) +
                    sphere("spirit", "Дух",     { at: 0.28, n: 64 }) +
                    sphere("career", "Карьера", { at: 0.36, n: 58 }) +
                    sphere("conn",   "Связи",   { at: 0.44, n: 81 }) +
                '</div>' +
                '<p class="si-sub si-r" data-at="0.58">Разум, тело, дух, карьера и связи — видно, где просело и что подтянуть.</p>' +
            '</div>' +

            /* 5. РИТМ */
            '<div class="si-scene" data-scene="rhythm">' +
                '<div class="si-kicker si-r" data-at="0.03">ДЕНЬ ЗА ДНЁМ</div>' +
                '<h2 class="si-title si-r" data-at="0.07">РИТМ <span class="si-amber">ВЫРАВНИВАЕТСЯ</span></h2>' +
                '<div class="si-rhythm">' +
                    '<div class="si-ring si-r" data-at="0.12">' +
                        '<svg viewBox="0 0 148 148" aria-hidden="true">' +
                            '<circle class="si-ring-bg" cx="74" cy="74" r="62" pathLength="100"/>' +
                            '<circle class="si-ring-fg" data-ring="95" cx="74" cy="74" r="62" pathLength="100"/>' +
                        '</svg>' +
                        '<div class="si-ring-center">' +
                            '<span class="si-ring-num"><span data-count="21">0</span></span>' +
                            '<span class="si-ring-cap">серия дней</span>' +
                        '</div>' +
                    '</div>' +
                    '<div class="si-curves si-r" data-at="0.22">' +
                        '<div class="si-curve si-curve-a"><span>СОН</span>' +
                            '<svg viewBox="0 0 160 30" preserveAspectRatio="none" aria-hidden="true"><path data-curve="1" pathLength="100" d="M0 22 C20 24 28 20 42 21 S62 8 78 12 S100 20 116 15 S146 8 160 11"/></svg>' +
                            '<b>7:48</b></div>' +
                        '<div class="si-curve si-curve-b"><span>ЭНЕРГИЯ</span>' +
                            '<svg viewBox="0 0 160 30" preserveAspectRatio="none" aria-hidden="true"><path data-curve="1" pathLength="100" d="M0 24 C20 25 30 21 44 20 S64 9 80 12 S102 18 118 13 S148 7 160 10"/></svg>' +
                            '<b>82%</b></div>' +
                    '</div>' +
                    '<div class="si-days si-r" data-at="0.30">' + days + '</div>' +
                '</div>' +
                '<p class="si-sub si-r" data-at="0.42">Чем дольше ты в системе, тем ровнее сон, энергия и фокус.</p>' +
            '</div>' +

            /* 6. СИСТЕМА */
            '<div class="si-scene" data-scene="system">' +
                '<div class="si-kicker si-r" data-at="0.03">ПРОГРЕСС // СВЯЗИ // ДНИ</div>' +
                '<h2 class="si-title si-r" data-at="0.07">ВСЁ СКЛАДЫВАЕТСЯ <span class="si-amber">В СИСТЕМУ</span></h2>' +
                '<div class="si-system">' +
                    '<div class="si-courses si-r" data-at="0.14">' +
                        '<div class="si-course"><span>МЫШЛЕНИЕ</span><b>64%</b><div class="si-course-bar"><i data-bar="64"></i></div></div>' +
                        '<div class="si-course"><span>ТЕЛО И ЭНЕРГИЯ</span><b>51%</b><div class="si-course-bar"><i data-bar="51"></i></div></div>' +
                        '<div class="si-course"><span>РЕЧЬ И ПОДАЧА</span><b>38%</b><div class="si-course-bar"><i data-bar="38"></i></div></div>' +
                    '</div>' +
                    '<div class="si-sys-row">' +
                        '<div class="si-panel-min si-r" data-at="0.24">' +
                            '<span class="si-mono">ГРАФ МЫСЛЕЙ</span>' +
                            '<svg class="si-graph" data-at="0.28" viewBox="0 0 120 86" aria-hidden="true">' +
                                '<line x1="60" y1="42" x2="24" y2="20"/><line x1="60" y1="42" x2="96" y2="18"/>' +
                                '<line x1="60" y1="42" x2="22" y2="66"/><line x1="60" y1="42" x2="98" y2="68"/>' +
                                '<line x1="60" y1="42" x2="60" y2="12"/><line x1="60" y1="42" x2="60" y2="78"/>' +
                                '<line x1="24" y1="20" x2="96" y2="18"/><line x1="22" y1="66" x2="98" y2="68"/>' +
                                '<circle class="si-g-node-hot" cx="60" cy="42" r="4.2"/>' +
                                '<circle cx="24" cy="20" r="3"/><circle cx="96" cy="18" r="3"/>' +
                                '<circle cx="22" cy="66" r="3"/><circle cx="98" cy="68" r="3"/>' +
                                '<circle cx="60" cy="12" r="2.6"/><circle cx="60" cy="78" r="2.6"/>' +
                            '</svg>' +
                        '</div>' +
                        '<div class="si-panel-min si-r" data-at="0.32">' +
                            '<span class="si-mono">ТВОИ ДНИ</span>' +
                            '<div class="si-week">' + week + '</div>' +
                        '</div>' +
                    '</div>' +
                '</div>' +
                '<p class="si-sub si-r" data-at="0.50">Курсы, мысли и привычки перестают быть списком. Они начинают работать вместе.</p>' +
            '</div>' +

            /* 7. ФИНАЛ */
            '<div class="si-scene" data-scene="finale">' +
                '<div class="si-final">' +
                    '<div class="si-final-mark si-r" data-at="0.03" aria-hidden="true"><i></i></div>' +
                    '<h2 class="si-final-word" data-at="0.07">' +
                        '<span style="transition-delay:.02s">S</span><span style="transition-delay:.06s">Y</span><span style="transition-delay:.10s">N</span>' +
                        '<span style="transition-delay:.14s">A</span><span style="transition-delay:.18s">P</span><span style="transition-delay:.22s">S</span><span style="transition-delay:.26s">E</span>' +
                    '</h2>' +
                    '<div class="si-final-slogan si-r" data-at="0.22">ЛИЧНАЯ ОПЕРАЦИОННАЯ</div>' +
                    '<p class="si-final-sub si-r" data-at="0.28">Порядок из хаоса — каждый день.<br>Пять сфер. Один ритм. Твоя система.</p>' +
                    '<div class="si-final-dots si-r" data-at="0.36" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>' +
                '</div>' +
            '</div>' +

        '</div>' +

        /* статичная версия для prefers-reduced-motion */
        '<div class="si-static">' +
            '<div class="si-final-mark" aria-hidden="true"><i></i></div>' +
            '<h2 class="si-final-word">SYNAPSE</h2>' +
            '<div class="si-final-slogan">ЛИЧНАЯ ОПЕРАЦИОННАЯ</div>' +
            '<div class="si-static-spheres" aria-hidden="true">' +
                '<span>РАЗУМ</span><span>ТЕЛО</span><span>ДУХ</span><span>КАРЬЕРА</span><span>СВЯЗИ</span>' +
            '</div>' +
            '<p class="si-final-sub">Порядок из хаоса — каждый день.<br>Пять сфер. Один ритм. Твоя система.</p>' +
        '</div>' +

        '<div class="si-bottom">' +
            '<div class="si-meta"><span class="si-scene-label">SYNAPSE // ИНТРО</span><span class="si-time">0:00 / ' + fmtTime(TOTAL) + '</span></div>' +
            '<div class="si-progress" aria-hidden="true"><i></i></div>' +
        '</div>';
    }

    function buildDust(root) {
        var host = root.querySelector(".si-dust");
        if (!host) return;
        var colors = ["#dbd7dd", "#dbd7dd", "#35332d", "#486a53", "#68546e", "#dbd7dd", "#dbd7dd"];
        var i, s, size, dur;
        for (i = 0; i < 34; i++) {
            s = document.createElement("span");
            size = (i % 5 === 0) ? 3 : (1 + (i % 3));
            dur = 14 + (i % 9) * 2.2;
            s.style.left = ((i * 37 + 11) % 100) + "%";
            s.style.top = (100 + (i % 4) * 8) + "%";
            s.style.width = size + "px";
            s.style.height = size + "px";
            s.style.background = colors[i % colors.length];
            s.style.setProperty("--o", (0.16 + (i % 5) * 0.07).toFixed(2));
            s.style.setProperty("--dx", ((i % 7) - 3) * 14 + "px");
            s.style.animationDuration = dur.toFixed(1) + "s";
            s.style.animationDelay = (-(i % 10) * 1.7) + "s";
            host.appendChild(s);
        }
    }

    /* ---------------- отрисовка таймлайна ---------------- */

    function applyReveal(scene, p) {
        if (!scene) return;
        var els = scene.querySelectorAll("[data-at]");
        var i, el, at;
        for (i = 0; i < els.length; i++) {
            el = els[i];
            at = psd(el.getAttribute("data-at"));
            if (p >= at && !el.classList.contains("is-in")) {
                el.classList.add("is-in");
                if (el.classList.contains("si-sphere")) el.classList.add("is-lit");
            }
        }

        /* счётчики (проценты, серия дней) */
        var nums = scene.querySelectorAll("[data-count]");
        for (i = 0; i < nums.length; i++) {
            el = nums[i];
            var host = el.closest ? el.closest("[data-at]") : null;
            at = host ? psd(host.getAttribute("data-at")) : 0;
            var e = clamp((p - at - 0.04) / 0.28, 0, 1);
            var val = Math.round(psd(el.getAttribute("data-count")) * e);
            if (el.textContent !== String(val)) el.textContent = String(val);
        }

        /* кольцо серии */
        var ring = scene.querySelector("[data-ring]");
        if (ring) {
            var re = clamp((p - 0.12) / 0.55, 0, 1);
            var off = 100 - 100 * psd(ring.getAttribute("data-ring")) * re;
            ring.style.strokeDashoffset = off.toFixed(2);
        }

        /* кривые сна и энергии */
        var curves = scene.querySelectorAll("[data-curve]");
        for (i = 0; i < curves.length; i++) {
            var ce = clamp((p - 0.22) / 0.5, 0, 1);
            curves[i].style.strokeDashoffset = (100 - 100 * ce).toFixed(2);
        }

        /* дни серии */
        var days = scene.querySelectorAll(".si-days span");
        for (i = 0; i < days.length; i++) {
            var lit = p >= 0.30 + i * 0.032;
            if (lit !== days[i].classList.contains("is-lit")) days[i].classList.toggle("is-lit", lit);
        }

        /* прогресс курсов */
        var bars = scene.querySelectorAll("[data-bar]");
        for (i = 0; i < bars.length; i++) {
            el = bars[i];
            var bhost = el.closest ? el.closest("[data-at]") : null;
            at = bhost ? psd(bhost.getAttribute("data-at")) : 0;
            var be = clamp((p - at - 0.02) / 0.35, 0, 1);
            el.style.width = (psd(el.getAttribute("data-bar")) * be).toFixed(1) + "%";
        }

        /* неделя */
        var week = scene.querySelectorAll(".si-week span");
        for (i = 0; i < week.length; i++) {
            var wl = p >= 0.36 + i * 0.016;
            if (wl !== week[i].classList.contains("is-lit")) week[i].classList.toggle("is-lit", wl);
        }
    }

    function switchScene(root, idx) {
        var scenes = root.querySelectorAll(".si-scene");
        var i;
        for (i = 0; i < scenes.length; i++) {
            scenes[i].classList.toggle("is-on", i === idx);
            scenes[i].classList.toggle("is-past", i < idx);
        }
        var label = root.querySelector(".si-scene-label");
        if (label) {
            var s = SCENES[idx];
            label.textContent = pad2(idx + 1) + " / " + pad2(SCENES.length) + " · " + s.label;
        }
        var orbit = root.querySelector(".si-orbit");
        if (orbit) orbit.classList.toggle("is-lit", idx > 3);
    }

    function tick() {
        if (!state || state.closing) return;
        var now = (window.performance && performance.now) ? performance.now() : Date.now();
        var elapsed = (state.seek || 0) + (now - state.startTime) * state.speed;
        var root = state.root;

        if (elapsed >= TOTAL) { closeIntro({ reason: "auto" }); return; }
        if (elapsed < 0) elapsed = 0;

        var progress = elapsed / TOTAL;
        var bar = root.querySelector(".si-progress i");
        if (bar) bar.style.width = (progress * 100).toFixed(2) + "%";
        var timeEl = root.querySelector(".si-time");
        if (timeEl) {
            var txt = fmtTime(elapsed) + " / " + fmtTime(TOTAL);
            if (timeEl.textContent !== txt) timeEl.textContent = txt;
        }

        var idx = 0, i;
        for (i = 0; i < SCENES.length; i++) {
            if (elapsed >= SCENES[i].start) idx = i;
        }
        if (idx !== state.sceneIndex) {
            state.sceneIndex = idx;
            switchScene(root, idx);
        }
        if (elapsed > 6500 && !root.classList.contains("is-awake")) root.classList.add("is-awake");
        if (elapsed < 6500 && root.classList.contains("is-awake")) root.classList.remove("is-awake");

        var s = SCENES[idx];
        var p = clamp((elapsed - s.start) / (s.end - s.start), 0, 1);
        applyReveal(root.querySelector('.si-scene[data-scene="' + s.key + '"]'), p);

        state.raf = requestAnimationFrame(tick);
    }

    /* ---------------- показ / закрытие ---------------- */

    function onKey(ev) {
        if (!state || state.closing) return;
        var k = ev.key || ev.keyCode;
        if (k === "Escape" || k === "Esc" || k === 27) {
            try { ev.preventDefault(); } catch (e) {}
            closeIntro({ reason: "escape" });
        }
    }

    function closeIntro(opts) {
        opts = opts || {};
        if (!state || state.closing) return false;
        state.closing = true;
        var root = state.root;
        var auto = !!state.auto;
        try { cancelAnimationFrame(state.raf); } catch (e) {}
        if (state.timer) { try { clearTimeout(state.timer); } catch (e2) {} }
        try { root.removeEventListener("click", state.onClick); } catch (e3) {}
        try { document.removeEventListener("keydown", onKey, true); } catch (e4) {}
        document.documentElement.classList.remove("si-lock");
        document.body.classList.remove("si-lock");
        root.classList.remove("is-open");
        markDone();
        var st = state;
        state = null;
        setTimeout(function () {
            try {
                if (root && root.parentNode) root.parentNode.removeChild(root);
            } catch (e5) {}
        }, 420);
        dispatchDone({
            auto: auto,
            skipped: opts.reason === "skip" || opts.reason === "escape" || opts.reason === "hide",
            reason: opts.reason || "hide",
            elapsed: st ? (st.elapsedAtClose || 0) : 0
        });
        return true;
    }

    function show(opts) {
        opts = opts || {};
        ensureCss();
        if (state) {
            if (!opts.force) return false;
            closeIntro({ reason: "restart" });
        }
        if (!opts.force && isDone()) return false;

        try {
            var old = document.getElementById(ROOT_ID);
            if (old && old.parentNode) old.parentNode.removeChild(old);
        } catch (e) {}

        var root = document.createElement("div");
        root.id = ROOT_ID;
        root.className = "synapse-intro";
        root.setAttribute("role", "dialog");
        root.setAttribute("aria-modal", "true");
        root.setAttribute("aria-label", "Знакомство с Synapse");
        root.innerHTML = buildHtml();
        document.body.appendChild(root);
        buildDust(root);

        var reduce = prefersReduced();
        var seek = clamp(psd(opts.seek || 0), 0, TOTAL - 1);
        var speed = clamp(psd(opts.speed || 1) || 1, 0.25, 8);

        state = {
            root: root,
            closing: false,
            reduce: reduce,
            speed: speed,
            seek: seek,
            startTime: (window.performance && performance.now) ? performance.now() : Date.now(),
            sceneIndex: -1,
            auto: !!opts.auto,
            raf: 0,
            timer: null,
            elapsedAtClose: 0
        };

        document.documentElement.classList.add("si-lock");
        document.body.classList.add("si-lock");

        state.onClick = function () {
            if (!state || state.closing) return;
            closeIntro({ reason: "skip" });
        };
        root.addEventListener("click", state.onClick);
        document.addEventListener("keydown", onKey, true);

        if (reduce) {
            root.classList.add("is-static");
            var lbl = root.querySelector(".si-scene-label");
            if (lbl) lbl.textContent = "SYNAPSE // ЗНАКОМСТВО";
            var barEl = root.querySelector(".si-progress i");
            if (barEl) barEl.style.width = "100%";
            var tm = root.querySelector(".si-time");
            if (tm) tm.textContent = "0:03 / 0:03";
            state.timer = setTimeout(function () {
                closeIntro({ reason: "auto" });
            }, STATIC_MS);
        } else {
            state.raf = requestAnimationFrame(tick);
        }

        /* плавное появление в следующем кадре */
        requestAnimationFrame(function () {
            if (state && state.root === root) {
                root.classList.add("is-open");
                var dust = root.querySelector(".si-dust");
                if (dust) dust.classList.add("is-on");
            }
        });
        return true;
    }

    function hide() {
        return closeIntro({ reason: "hide" });
    }

    /* ---------------- автозапуск первого показа ---------------- */

    function onboardingDone() {
        try {
            var st = window.state;
            if (st && st.modules && st.modules.onboarding &&
                typeof st.modules.onboarding.done === "boolean") {
                return st.modules.onboarding.done === true;
            }
            var raw = localStorage.getItem("so939_life_os_v5");
            if (raw) {
                var parsed = JSON.parse(raw);
                if (parsed && parsed.modules && parsed.modules.onboarding &&
                    typeof parsed.modules.onboarding.done === "boolean") {
                    return parsed.modules.onboarding.done === true;
                }
            }
        } catch (e) {}
        /* приложение без онбординга или state ещё не поднят — не блокируемся навсегда */
        return !window.OnboardingModule && !!window.state;
    }

    function launchAuto() {
        if (window.__SYNAPSE_DISABLE_AUTO) return;
        var startedAt = Date.now(), splashDoneAt = 0, decided = false;

        autoLauncher = setInterval(function () {
            if (decided) return;
            try {
                if (state) { decided = true; clearInterval(autoLauncher); return; }
                if (isDone()) {
                    decided = true;
                    clearInterval(autoLauncher);
                    dispatchDone({ auto: true, skipped: true, reason: "already-done", elapsed: 0 });
                    return;
                }
                if (document.hidden) return;

                var splash = document.getElementById("splash");
                if (splash) {
                    if (!splash.classList.contains("is-done")) { splashDoneAt = 0; return; }
                    if (!splashDoneAt) splashDoneAt = Date.now();
                    if (Date.now() - splashDoneAt < 400) return;
                }

                var onbOverlay = document.getElementById("onb-overlay");
                if (!onboardingDone()) {
                    /* онбординг ещё идёт — не мешаем; если его оверлея нет и прошло
                       много времени (старое сохранение), всё же показываем */
                    if (onbOverlay) return;
                    if (Date.now() - startedAt < 12000) return;
                }
                if (onbOverlay) return;

                var ui = document.getElementById("u2-hero") ||
                         document.getElementById("home-panel") ||
                         document.getElementById("view-home");
                if (!ui && Date.now() - startedAt < 9000) return;

                decided = true;
                clearInterval(autoLauncher);
                show({ auto: true });
            } catch (e) {}
        }, 250);
    }

    /* ---------------- кнопка в настройках ---------------- */

    function mountSettingsButton() {
        var tries = 0;
        function inject() {
            try {
                var box = document.querySelector("#modal-settings .modal-box");
                if (!box) return false;
                if (document.getElementById("btn-show-intro")) return true;
                var wrap = document.getElementById("synapse-guide-settings");
                if (!wrap) {
                    wrap = document.createElement("div");
                    wrap.id = "synapse-guide-settings";
                    wrap.className = "synapse-guide-settings";
                    wrap.innerHTML = '<div class="synapse-guide-title">ЗНАКОМСТВО</div>';
                    var reset = box.querySelector('button[onclick*="resetProgress"]');
                    if (reset && reset.parentNode === box) box.insertBefore(wrap, reset);
                    else box.appendChild(wrap);
                }
                var btn = document.createElement("button");
                btn.type = "button";
                btn.id = "btn-show-intro";
                btn.className = "t-btn synapse-guide-btn";
                btn.textContent = "ПОКАЗАТЬ ИНТРО";
                btn.addEventListener("click", function () {
                    try { if (typeof window.closeModals === "function") window.closeModals(); } catch (e) {}
                    show({ force: true });
                });
                wrap.appendChild(btn);
                return true;
            } catch (e) { return false; }
        }
        if (inject()) return;
        var iv = setInterval(function () {
            tries++;
            if (inject() || tries > 80) clearInterval(iv);
        }, 400);
    }

    /* ---------------- старт ---------------- */

    function boot() {
        ensureCss();
        mountSettingsButton();
        launchAuto();
    }

    window.SynapseIntro = {
        key: KEY,
        duration: TOTAL,
        show: show,
        hide: hide,
        isDone: isDone,
        isShowing: function () { return !!state; },
        _reset: function () { try { localStorage.removeItem(KEY); } catch (e) {} },
        _launchAuto: launchAuto
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () { setTimeout(boot, 0); });
    } else {
        setTimeout(boot, 0);
    }
})();
