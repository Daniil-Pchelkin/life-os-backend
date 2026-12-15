/* ============================================================
   SYNAPSE // ОБУЧЕНИЕ (v1)
   Spotlight-тур по основным элементам приложения.
   - затемнение фона + «дырка» через box-shadow
   - карточка-подсказка: заголовок / текст / номер шага
   - кнопки «Дальше» / «Назад» / «Пропустить», финал «Готово»
   - прокрутка к элементу при необходимости, пересчёт позиции
   - показывается один раз (localStorage synapse_tutorial_v1_done)
   API: window.SynapseTour { start({force}), close(), isDone() }
   Автозапуск: после интро (window.SynapseIntro.isDone()) и онбординга,
   после снятия #splash; пока страница скрыта — ждёт.
   ============================================================ */
(function () {
    "use strict";

    var KEY = "synapse_tutorial_v1_done";
    var ROOT_ID = "synapse-tour";

    /* Шаги. Селекторы — в порядке приоритета: первый найденный видимый элемент. */
    var STEPS = [
        {
            id: "header",
            sels: ["#u2-top", ".top-strip", ".hud-shell .top-strip"],
            title: "Твой штаб",
            text: "Здесь — имя, уровень и опыт. Кнопка с шестерёнкой открывает настройки, интро и обучение."
        },
        {
            id: "hero",
            sels: ["#u2-hero"],
            title: "Серия и фокус",
            text: "Кольцо показывает, сколько дней подряд ты в системе. Ниже — главный фокус на сегодня."
        },
        {
            id: "assistant",
            sels: ["#u2-assist-open", "#assistant-panel"],
            title: "Скажи, что случилось",
            text: "Одна фраза — и Synapse разложит её по разделам: здоровье, деньги, цели, дневник."
        },
        {
            id: "today",
            sels: ["#home-panel"],
            title: "Блок «Сегодня»",
            text: "Твой день на одном экране: что сделать, что уже готово и к чему ты идёшь."
        },
        {
            id: "spheres",
            sels: ["#hudbar-panel"],
            title: "Пять сфер",
            text: "Разум, тело, дух, карьера и связи. Нажми на сферу — увидишь, где просело."
        },
        {
            id: "more",
            sels: ['.dock-btn[data-view="__more"]', ".bottom-dock .dock-btn:last-child"],
            title: "Всё остальное — в «Ещё»",
            text: "Курсы, финансы, книги, граф мыслей и другие разделы прячутся в нижнем доке."
        },
        {
            id: "health",
            sels: ['.dock-btn[data-view="health"]', '.bottom-dock .dock-btn[data-view="health"]'],
            title: "Здоровье",
            text: "Сон, энергия и симптомы. Всё, чтобы держать ритм и вовремя замечать усталость."
        }
    ];

    var st = null;          /* состояние открытого тура */
    var rafId = 0;
    var settingsBuilt = false;
    var autoStarted = false;
    var autoDecided = false;

    function reduceMotion() {
        try {
            return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        } catch (e) { return false; }
    }

    function lsGet(k) {
        try { return localStorage.getItem(k); } catch (e) { return null; }
    }
    function lsSet(k, v) {
        try { localStorage.setItem(k, v); } catch (e) {}
    }

    function isDone() { return lsGet(KEY) === "1"; }
    function markDone() { lsSet(KEY, "1"); }

    function getState() {
        return (window.state && typeof window.state === "object") ? window.state : null;
    }

    /* Онбординг уже пройден? (дублируется из intro.js, чтобы файлы были независимы) */
    function onboardingDone() {
        var s = getState();
        if (s && s.modules && s.modules.onboarding && s.modules.onboarding.done) return true;
        var raw = lsGet("so939_life_os_v5");
        if (raw) {
            try {
                var d = JSON.parse(raw);
                if (d && d.modules && d.modules.onboarding && d.modules.onboarding.done) return true;
            } catch (e) {}
        }
        if (!window.OnboardingModule && s) return true;
        return false;
    }

    function ensureCss() {
        var found = false;
        var links = document.querySelectorAll('link[rel="stylesheet"]');
        for (var i = 0; i < links.length; i++) {
            if ((links[i].getAttribute("href") || "").indexOf("tutorial.css") !== -1) { found = true; break; }
        }
        if (found) return;
        var l = document.createElement("link");
        l.rel = "stylesheet";
        l.href = "css/tutorial.css";
        document.head.appendChild(l);
    }

    /* Видимый ли элемент (не display:none / visibility:hidden)? */
    function isVisible(el) {
        if (!el || !document.documentElement.contains(el)) return false;
        var r = el.getBoundingClientRect();
        if (r.width < 2 && r.height < 2) return false;
        var cs = window.getComputedStyle(el);
        if (!cs || cs.display === "none" || cs.visibility === "hidden") return false;
        return true;
    }

    function resolveTarget(step) {
        for (var i = 0; i < step.sels.length; i++) {
            var el = null;
            try { el = document.querySelector(step.sels[i]); } catch (e) { el = null; }
            if (isVisible(el)) return el;
        }
        return null;
    }

    function isFixed(el) {
        var p = el;
        while (p && p !== document.body && p !== document.documentElement) {
            var cs = window.getComputedStyle(p);
            if (cs && (cs.position === "fixed" || cs.position === "sticky")) return true;
            p = p.parentElement;
        }
        return false;
    }

    function scrollToTarget(el) {
        var r = el.getBoundingClientRect();
        var vh = window.innerHeight || 800;
        var topLimit = 84;
        var bottomLimit = vh - 150;
        var fully = r.top >= topLimit && r.bottom <= bottomLimit;
        if (fully) return;
        var inDock = !!(el.closest && el.closest(".bottom-dock"));
        if (inDock) return;
        try {
            el.scrollIntoView({ block: "center", inline: "nearest", behavior: reduceMotion() ? "auto" : "smooth" });
        } catch (e) {
            try { el.scrollIntoView(); } catch (e2) {}
        }
    }

    function buildOverlay() {
        var root = document.createElement("div");
        root.id = ROOT_ID;
        root.setAttribute("role", "dialog");
        root.setAttribute("aria-modal", "true");
        root.setAttribute("aria-label", "Обучение Synapse");
        root.innerHTML =
            '<div class="st-block" aria-hidden="true"></div>' +
            '<div class="st-spot is-idle" aria-hidden="true"></div>' +
            '<div class="st-card" role="document">' +
                '<div class="st-card-top">' +
                    '<span class="st-step" aria-live="polite"></span>' +
                    '<button type="button" class="st-skip">Пропустить</button>' +
                '</div>' +
                '<div class="st-title"></div>' +
                '<div class="st-text"></div>' +
                '<div class="st-foot">' +
                    '<div class="st-dots" aria-hidden="true"></div>' +
                    '<div class="st-actions">' +
                        '<button type="button" class="st-back">Назад</button>' +
                        '<button type="button" class="st-next">Дальше</button>' +
                    '</div>' +
                '</div>' +
            '</div>';
        return root;
    }

    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

    function updateCard() {
        if (!st) return;
        var step = st.valid[st.pos].step;
        var n = st.pos + 1, m = st.valid.length;
        st.els.step.textContent = "ШАГ " + n + " ИЗ " + m;
        st.els.title.textContent = step.title;
        st.els.text.textContent = step.text;
        st.els.back.hidden = n <= 1;
        st.els.next.textContent = (n >= m) ? "Готово" : "Дальше";
        var dots = st.els.dots.children;
        for (var i = 0; i < dots.length; i++) {
            dots[i].className = (i === st.pos) ? "is-on" : "";
        }
    }

    function buildDots() {
        if (!st) return;
        st.els.dots.innerHTML = "";
        for (var i = 0; i < st.valid.length; i++) {
            var d = document.createElement("i");
            st.els.dots.appendChild(d);
        }
    }

    /* Пересчёт «дырки» и позиции карточки */
    function syncPos() {
        if (!st) return;
        var el = st.target;
        if (!el || !isVisible(el)) {
            var found = resolveTarget(st.valid[st.pos].step);
            if (found) { el = found; st.target = el; }
        }
        var vw = window.innerWidth || 360;
        var vh = window.innerHeight || 640;
        var spot = st.els.spot;
        var card = st.els.card;
        var hole;
        if (el && isVisible(el)) {
            var r = el.getBoundingClientRect();
            var pad = 4;
            var left = r.left - pad, top = r.top - pad;
            var w = r.width + pad * 2, h = r.height + pad * 2;
            /* обрезаем «дырку» по вьюпорту, чтобы тень не улетала за экран */
            var cl = clamp(left, -40, vw);
            var ct = clamp(top, -40, vh);
            var cw = clamp(left + w, 0, vw) - cl;
            var ch = clamp(top + h, 0, vh) - ct;
            if (cw < 8) cw = 8;
            if (ch < 8) ch = 8;
            hole = { left: cl, top: ct, width: cw, height: ch };
            spot.classList.remove("is-idle");
            spot.style.left = left + "px";
            spot.style.top = top + "px";
            spot.style.width = w + "px";
            spot.style.height = h + "px";
        } else {
            hole = { left: vw / 2 - 1, top: vh / 2 - 1, width: 2, height: 2 };
            spot.classList.add("is-idle");
            spot.style.left = hole.left + "px";
            spot.style.top = hole.top + "px";
            spot.style.width = "2px";
            spot.style.height = "2px";
        }

        /* позиция карточки: под дыркой, иначе над, иначе прижимаем к экрану */
        var margin = 12, gap = 12;
        var cw2 = card.offsetWidth || Math.min(340, vw - 24);
        var ch2 = card.offsetHeight || 170;
        var hb = hole.top + hole.height;
        var ty;
        if (hb + gap + ch2 <= vh - margin) {
            ty = hb + gap;
        } else if (hole.top - gap - ch2 >= margin) {
            ty = hole.top - gap - ch2;
        } else {
            ty = hb + gap;
            if (ty + ch2 > vh - margin) ty = Math.max(margin, vh - margin - ch2);
            if (ty < margin) ty = margin;
        }
        var tx = hole.left + hole.width / 2 - cw2 / 2;
        tx = clamp(tx, margin, Math.max(margin, vw - margin - cw2));
        card.style.left = tx + "px";
        card.style.top = ty + "px";
    }

    function frame() {
        if (!st) return;
        syncPos();
        rafId = window.requestAnimationFrame(frame);
    }

    /* ближайший шаг с видимым элементом, начиная с pos в направлении dir */
    function findFrom(pos, dir) {
        if (!st) return -1;
        for (var p = pos; p >= 0 && p < st.valid.length; p += dir) {
            if (resolveTarget(st.valid[p].step)) return p;
        }
        return -1;
    }

    function showPos(pos) {
        if (!st) return;
        if (pos < 0) pos = 0;
        if (pos >= st.valid.length) { close({ reason: "done" }); return; }
        var found = findFrom(pos, 1);
        if (found < 0 && pos > 0) found = findFrom(pos - 1, -1);
        if (found < 0) { close({ reason: "done" }); return; }
        pos = found;
        st.pos = pos;
        var item = st.valid[pos];
        st.target = resolveTarget(item.step);
        st.els.card.classList.remove("is-in");
        updateCard();
        /* карточке нужно успеть пересчитаться до появления */
        syncPos();
        window.requestAnimationFrame(function () {
            if (!st) return;
            syncPos();
            st.els.card.classList.add("is-in");
        });
        if (st.target) scrollToTarget(st.target);
    }

    function prevPos() {
        if (!st) return;
        if (st.pos <= 0) return;
        var p = findFrom(st.pos - 1, -1);
        if (p >= 0) showPos(p);
    }

    function nextPos() {
        if (!st) return;
        var p = findFrom(st.pos + 1, 1);
        if (p < 0) { close({ reason: "done" }); return; }
        showPos(p);
    }

    function onKey(e) {
        if (!st) return;
        if (e.key === "Escape") {
            e.preventDefault();
            close({ reason: "skip" });
        } else if (e.key === "ArrowRight" && !e.altKey && !e.ctrlKey && !e.metaKey) {
            if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || "")) return;
            e.preventDefault();
            nextPos();
        } else if (e.key === "ArrowLeft" && !e.altKey && !e.ctrlKey && !e.metaKey) {
            if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || "")) return;
            e.preventDefault();
            prevPos();
        }
    }

    function close(opts) {
        if (!st) return;
        var s = st;
        st = null;
        if (rafId) { try { window.cancelAnimationFrame(rafId); } catch (e) {} rafId = 0; }
        document.removeEventListener("keydown", onKey, true);
        markDone();
        try {
            window.dispatchEvent(new CustomEvent("synapse:tour-done", {
                detail: { reason: (opts && opts.reason) || "done" }
            }));
        } catch (e) {}
        try {
            if (s.root && s.root.parentNode) s.root.parentNode.removeChild(s.root);
        } catch (e) {
            try { var old = document.getElementById(ROOT_ID); if (old && old.parentNode) old.parentNode.removeChild(old); } catch (e2) {}
        }
    }

    function start(opts) {
        opts = opts || {};
        if (st) return false;
        if (document.hidden) return false;
        if (!opts.force && isDone()) return false;

        ensureCss();

        /* все шаги; наличие элемента проверяется лениво при показе */
        var valid = [];
        var anyAvailable = false;
        for (var i = 0; i < STEPS.length; i++) {
            valid.push({ step: STEPS[i] });
            if (!anyAvailable && resolveTarget(STEPS[i])) anyAvailable = true;
        }
        if (!anyAvailable) return false;

        /* удалить старый оверлей, если остался */
        var old = document.getElementById(ROOT_ID);
        if (old && old.parentNode) old.parentNode.removeChild(old);

        var root = buildOverlay();
        document.body.appendChild(root);
        var els = {
            root: root,
            block: root.querySelector(".st-block"),
            spot: root.querySelector(".st-spot"),
            card: root.querySelector(".st-card"),
            step: root.querySelector(".st-step"),
            skip: root.querySelector(".st-skip"),
            title: root.querySelector(".st-title"),
            text: root.querySelector(".st-text"),
            dots: root.querySelector(".st-dots"),
            back: root.querySelector(".st-back"),
            next: root.querySelector(".st-next")
        };

        st = { root: root, els: els, valid: valid, pos: 0, target: null };
        buildDots();

        /* старт с конкретного шага (для демо/тестов) */
        if (typeof opts.step === "number" && opts.step >= 0) {
            var wanted = Math.min(opts.step, valid.length - 1);
            st.pos = wanted;
        }

        /* обработчики */
        els.skip.addEventListener("click", function (e) { e.preventDefault(); close({ reason: "skip" }); });
        els.back.addEventListener("click", function (e) { e.preventDefault(); prevPos(); });
        els.next.addEventListener("click", function (e) { e.preventDefault(); nextPos(); });
        els.block.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); });
        els.block.addEventListener("touchstart", function (e) { /* не даём скроллить фон пальцем */ }, { passive: true });
        document.addEventListener("keydown", onKey, true);

        showPos(st.pos);
        if (rafId) { try { window.cancelAnimationFrame(rafId); } catch (e) {} }
        rafId = window.requestAnimationFrame(frame);

        try { window.dispatchEvent(new CustomEvent("synapse:tour-start")); } catch (e) {}

        /* фокус на кнопку «Дальше» для клавиатуры */
        try { els.next.focus({ preventScroll: true }); } catch (e) {}

        return true;
    }

    /* ---------- кнопка «Повторить обучение» в настройках ---------- */
    function mountSettingsButton() {
        if (settingsBuilt) return;
        var box = document.querySelector("#modal-settings .modal-box");
        if (!box) return;
        var block = document.getElementById("synapse-guide-settings");
        if (!block) {
            var resetBtn = box.querySelector('button[onclick*="resetProgress"]');
            block = document.createElement("div");
            block.id = "synapse-guide-settings";
            block.className = "synapse-guide-settings";
            if (resetBtn && resetBtn.parentNode) {
                resetBtn.parentNode.insertBefore(block, resetBtn);
            } else {
                box.appendChild(block);
            }
        }
        var hasTitle = block.querySelector(".synapse-guide-title");
        if (!hasTitle) {
            var title = document.createElement("div");
            title.className = "synapse-guide-title";
            title.textContent = "ЗНАКОМСТВО";
            block.insertBefore(title, block.firstChild);
        }
        var btn = document.getElementById("btn-tour-repeat");
        if (!btn) {
            btn = document.createElement("button");
            btn.type = "button";
            btn.id = "btn-tour-repeat";
            btn.className = "t-btn synapse-guide-btn";
            btn.textContent = "ПОВТОРИТЬ ОБУЧЕНИЕ";
            btn.addEventListener("click", function () {
                if (typeof window.closeModals === "function") {
                    try { window.closeModals(); } catch (e) {}
                } else {
                    var m = document.getElementById("modal-settings");
                    if (m) m.classList.remove("open");
                }
                start({ force: true });
            });
            block.appendChild(btn);
        }
        settingsBuilt = true;
    }

    function pollSettings() {
        if (!settingsBuilt) mountSettingsButton();
        return settingsBuilt;
    }

    /* ---------- автозапуск после интро/онбординга/снятия splash ---------- */
    function launchAuto() {
        if (autoStarted) return;
        if (window.__SYNAPSE_DISABLE_AUTO) return;
        /* ручной запуск из консоли/теста: start({force:true}) */
        if (window.__SYNAPSE_AUTO_MANUAL) return;
        autoStarted = true;

        var t0 = Date.now();
        var splashDoneAt = 0;
        var uiSeenAt = 0;

        function check() {
            if (autoDecided) return;
            if (st) { autoDecided = true; return; }
            if (document.hidden) return;
            if (isDone()) { autoDecided = true; return; }
            if (!onboardingDone()) return;
            var onb = document.getElementById("onb-overlay");
            if (onb) return;

            /* ждём снятия заставки */
            var splash = document.getElementById("splash");
            if (splash) {
                if (!splash.classList.contains("is-done")) { splashDoneAt = 0; return; }
                if (!splashDoneAt) splashDoneAt = Date.now();
                if (Date.now() - splashDoneAt < 350) return;
            } else {
                splashDoneAt = 0;
            }

            /* ждём интро: если оно ещё не завершено — тур не стартует */
            var introDone = true;
            if (window.SynapseIntro) {
                if (typeof window.SynapseIntro.isDone === "function" && !window.SynapseIntro.isDone()) introDone = false;
                if (typeof window.SynapseIntro.isShowing === "function" && window.SynapseIntro.isShowing()) introDone = false;
            } else if (window.__SYNAPSE_INTRO_SETTLED !== true) {
                /* если intro.js не подключён — не ждём его вечно */
                introDone = Date.now() - t0 > 6000;
            }
            if (!introDone) return;

            /* ждём появления интерфейса */
            var ready = document.getElementById("u2-hero") || document.getElementById("home-panel") || document.getElementById("view-home");
            if (!ready) {
                if (!uiSeenAt) uiSeenAt = Date.now();
                if (Date.now() - uiSeenAt < 9000) return;
            }

            autoDecided = true;
            start({ force: false, auto: true });
        }

        check();
        window.setInterval(check, 300);
        window.addEventListener("synapse:intro-done", function () {
            window.setTimeout(check, 450);
        });
    }

    function boot() {
        launchAuto();
        try { window.setInterval(pollSettings, 1200); pollSettings(); } catch (e) {}
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () { window.setTimeout(boot, 0); });
    } else {
        window.setTimeout(boot, 0);
    }

    /* ---------- публичный API ---------- */
    window.SynapseTour = {
        key: KEY,
        start: start,
        close: function () { close({ reason: "hide" }); },
        isDone: isDone,
        isShowing: function () { return !!st; },
        _reset: function () { try { localStorage.removeItem(KEY); } catch (e) {} },
        _launchAuto: function () { autoStarted = false; autoDecided = false; launchAuto(); },
        _steps: STEPS
    };
})();
