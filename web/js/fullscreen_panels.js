/* ==========================================================================
   SYNAPSE — FULLSCREEN PANELS (раскрытие панелей на весь экран)

   Модуль наблюдает за DOM и автоматически помечает видимые оверлеи и
   детальные экраны классами:
     .u2-fullscreen-panel  (+ .u2-fs-backdrop | .u2-fs-self, .u2-fs-scroll)
     .u2-fullscreen-surface (лист/карточка/диалог внутри оверлея)
   и ставит body.u2-panel-open (блокировка прокрутки фона, скрытие дока и
   верхней полосы). Стили — css/fullscreen_panels.css.

   Логика открытия/закрытия не меняется: никаких новых кнопок и обработчиков
   закрытия модуль не добавляет. Когда оверлей скрывается (снимается класс
   open / ставится hidden / узел удаляется из DOM), пометки снимаются и док
   с прокруткой страницы возвращаются сами.

   Настройки (#modal-settings) уже полноэкранные — пропускаем.
   Навигационный лист (.nav-sheet), тосты и мелкие поповеры не затрагиваем.
   ========================================================================== */
(function () {
    'use strict';

    if (window.__u2FullscreenPanels && window.__u2FullscreenPanels.__ready) return;

    var ROOT_CLS = 'u2-fullscreen-panel';
    var SURF_CLS = 'u2-fullscreen-surface';
    var BODY_CLS = 'u2-panel-open';
    var HOST_CLS = 'u2-fs-host-view';
    var MIN_Z = 9500;
    var FALLBACK_MS = 1500;

    /* Каждый target: селектор ВИДИМОГО корня + поверхность внутри него.
       kind: 'backdrop' — корень-сцена (тёмный фон, surface растягивается);
             'self'     — корень сам является экраном (surface не нужен). */
    var TARGETS = [
        /* Общие модальные окна: курс/урок (#modal-course), дуэль (#modal-rival) и др.
           Настройки (#modal-settings) уже полноэкранные — не трогаем. */
        {
            id: 'modal',
            root: '.modal-backdrop.open',
            surface: '.modal-box, .modal-panel',
            kind: 'backdrop',
            skip: function (root) { return root.id === 'modal-settings'; }
        },
        /* Полноэкранный компоновщик поста (соцсеть). Его слой выше всех (z 100010). */
        { id: 'composer', root: '.spc-root:not([hidden])', surface: '.spc-sheet', kind: 'backdrop' },
        /* Лист «Куда репостить?» в ленте. */
        { id: 'repost-sheet', root: '.sf-rp-root:not([hidden])', surface: '.sf-rp-sheet', kind: 'backdrop' },
        /* Предпросмотр плана тренера. */
        { id: 'coach-dialog', root: '.dp-modal-veil', surface: '.dp-modal', kind: 'backdrop' },
        /* Мастер ввода дня / привычек. */
        { id: 'intake', root: '.ci-overlay.open', surface: '.ci-box', kind: 'backdrop' },
        /* Замер пульса. */
        { id: 'pulse', root: '#ppg-modal.ppg-overlay:not([hidden])', surface: '.ppg-modal', kind: 'backdrop' },
        /* Настройки будильника / сна. */
        { id: 'sleep', root: '.slp-modal:not([hidden])', surface: '.slp-modal-card', kind: 'backdrop' },
        /* Детализация погоды. */
        { id: 'weather', root: '.wx-modal.is-open', surface: '.wx-modal-sheet', kind: 'backdrop' },
        /* Модальные окна друзей (добавить друга и т.п.). */
        { id: 'friends-modal', root: '.fr-modal:not(.is-hidden)', surface: '.fr-modal-panel', kind: 'backdrop' },
        /* Переписка в разделе «Друзья». */
        { id: 'friends-chat', root: '#view-friends.active #fr-chat:not(.is-hidden)', surface: null, kind: 'self' },
        /* Панель ИИ-помощника (оверлей, открывается классом u2-open). */
        { id: 'assistant', root: '#assistant-panel.u2-open', surface: null, kind: 'self' },
        /* Модальные окна книг (добавить книгу, настройки чтения и т.п.). */
        { id: 'books-modal', root: '.bk-modal.open', surface: '.bk-modal-panel', kind: 'backdrop' },
        /* Читалка книги: внутри свои скроллящиеся области. */
        { id: 'books-reader', root: '.bk-reader.open', surface: null, kind: 'self' },
        /* Листы раздела «Граф»/«Карта». */
        { id: 'graph-modal', root: '.gr-modal.open', surface: '.gr-sheet', kind: 'backdrop' },
        /* Sheets здоровья (создаются динамически; скрываются атрибутом hidden). */
        { id: 'health-sheet', root: '.h2-sheet:not([hidden])', surface: '.h2-sheet-card', kind: 'backdrop' },
        /* Экстренный экран здоровья. */
        { id: 'health-emergency', root: '.h2-emerg', surface: null, kind: 'self' },
        /* Внутренние экраны игр: .gm-root внутри активного вида, но не хаб
           (у хаба нет кнопки «назад» .gm-back). */
        {
            id: 'games',
            root: '#view-games.active .gm-root',
            surface: null,
            kind: 'self',
            scroll: true,
            filter: function (root) { return !!root.querySelector('.gm-back'); }
        }
    ];

    var records = [];        /* активные записи: {root, surface, classes, prevZVal, prevZPrio, host, target} */
    var observer = null;
    var queued = false;
    var fallbackTimer = null;
    var started = false;

    function toArray(list) {
        return Array.prototype.slice.call(list || []);
    }

    function qsa(sel, scope) {
        try {
            return toArray((scope || document).querySelectorAll(sel));
        } catch (e) {
            return [];
        }
    }

    /* Видим ли корень. Не смотрим на opacity/transform: часть панелей въезжает
       анимацией с opacity:0 → 1, и в первый кадр они "невидимы" по opacity. */
    function isShown(el) {
        if (!el || !el.isConnected) return false;
        if (el.hidden === true) return false;
        try {
            if (el.getAttribute('hidden') !== null) return false;
            var cs = window.getComputedStyle(el);
            if (!cs) return false;
            if (cs.display === 'none') return false;
            if (cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
        } catch (e) {
            return false;
        }
        return true;
    }

    function findRecord(root) {
        for (var i = 0; i < records.length; i++) {
            if (records[i].root === root) return records[i];
        }
        return null;
    }

    function zOf(el) {
        try {
            var z = parseInt(window.getComputedStyle(el).zIndex, 10);
            return isNaN(z) ? 0 : z;
        } catch (e) { return 0; }
    }

    function tag(d) {
        var root = d.root;
        var rec = {
            root: root,
            surface: d.surface || null,
            target: d.t,
            classes: [],
            prevZVal: root.style.getPropertyValue('--u2-fs-z'),
            prevZPrio: root.style.getPropertyPriority('--u2-fs-z'),
            host: null
        };
        rec.classes.push(ROOT_CLS);
        rec.classes.push(d.t.kind === 'backdrop' ? 'u2-fs-backdrop' : 'u2-fs-self');
        if (d.t.scroll) rec.classes.push('u2-fs-scroll');

        /* Сохраняем исходный слой, если он выше нашего (composer 100010,
           repost sheet 100020, будильник 99998 и т.п.). */
        var z = Math.max(zOf(root), MIN_Z);
        try { root.style.setProperty('--u2-fs-z', String(z)); } catch (e) { /* noop */ }

        try { root.classList.add.apply(root.classList, rec.classes); } catch (e) {
            for (var i = 0; i < rec.classes.length; i++) root.classList.add(rec.classes[i]);
        }
        if (rec.surface) {
            try { rec.surface.classList.add(SURF_CLS); } catch (e) { /* noop */ }
        }
        try { rec.host = root.closest ? root.closest('.view') : null; } catch (e) { rec.host = null; }
        records.push(rec);
    }

    function untag(rec) {
        var root = rec.root;
        if (!root) return;
        try { root.classList.remove.apply(root.classList, rec.classes); } catch (e) { /* noop */ }
        try {
            if (rec.prevZVal === '') root.style.removeProperty('--u2-fs-z');
            else root.style.setProperty('--u2-fs-z', rec.prevZVal, rec.prevZPrio);
        } catch (e2) { /* noop */ }
        if (rec.surface) {
            try { rec.surface.classList.remove(SURF_CLS); } catch (e3) { /* noop */ }
        }
        rec.root = null;
        rec.surface = null;
    }

    function doSync() {
        if (!document.body || !document.documentElement) return;

        var desired = [];
        var i, j, t, nodes, root, d;

        for (i = 0; i < TARGETS.length; i++) {
            t = TARGETS[i];
            nodes = qsa(t.root);
            for (j = 0; j < nodes.length; j++) {
                root = nodes[j];
                if (t.skip && t.skip(root)) continue;
                if (t.filter && !t.filter(root)) continue;
                if (!isShown(root)) continue;
                var surface = null;
                if (t.surface) {
                    surface = root.querySelector(t.surface);
                    if (!surface) continue;
                }
                desired.push({ t: t, root: root, surface: surface });
            }
        }

        var desiredRoots = desired.map(function (x) { return x.root; });

        /* Снять пометки с тех, кто больше не видим / скрыт / удалён. */
        for (i = records.length - 1; i >= 0; i--) {
            var rec = records[i];
            if (desiredRoots.indexOf(rec.root) === -1 || !rec.root.isConnected) {
                untag(rec);
                records.splice(i, 1);
            }
        }

        /* Пометить новые / обновить поверхность. */
        for (i = 0; i < desired.length; i++) {
            d = desired[i];
            var existing = findRecord(d.root);
            if (existing) {
                if (existing.target !== d.t || existing.surface !== d.surface) {
                    /* цель/поверхность сменились — переназначаем */
                    var at = records.indexOf(existing);
                    untag(existing);
                    if (at !== -1) records.splice(at, 1);
                    existing = null;
                }
            }
            if (!existing) tag(d);
        }

        /* Вид, внутри которого стоит полноэкранный слой, не должен въезжать
           с transform (иначе position:fixed считается от вида, а не окна). */
        var neededHosts = [];
        for (i = 0; i < records.length; i++) {
            if (records[i].host && neededHosts.indexOf(records[i].host) === -1) neededHosts.push(records[i].host);
        }
        var marked = qsa('.' + HOST_CLS);
        for (i = 0; i < marked.length; i++) {
            if (neededHosts.indexOf(marked[i]) === -1) marked[i].classList.remove(HOST_CLS);
        }
        for (i = 0; i < neededHosts.length; i++) {
            if (!neededHosts[i].classList.contains(HOST_CLS)) neededHosts[i].classList.add(HOST_CLS);
        }

        try { document.body.classList.toggle(BODY_CLS, records.length > 0); } catch (e) { /* noop */ }
    }

    function observe() {
        if (!observer || !document.documentElement) return;
        try {
            observer.observe(document.documentElement, {
                subtree: true,
                childList: true,
                attributes: true,
                attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-hidden']
            });
        } catch (e) { /* noop */ }
    }

    function sync() {
        queued = false;
        if (observer) { try { observer.disconnect(); } catch (e) { /* noop */ } }
        try { doSync(); } catch (e) {
            try { if (window.console && console.warn) console.warn('[u2-fullscreen] sync failed', e); } catch (e2) { /* noop */ }
        }
        observe();
    }

    function schedule() {
        if (queued) return;
        queued = true;
        if (typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(function () { sync(); });
        } else {
            setTimeout(sync, 16);
        }
    }

    function boot() {
        if (started) return;
        if (!document.documentElement || !document.body) return;
        started = true;

        if (typeof MutationObserver !== 'undefined') {
            observer = new MutationObserver(function () { schedule(); });
            observe();
        }
        window.addEventListener('resize', schedule);
        window.addEventListener('focus', schedule);
        document.addEventListener('visibilitychange', function () { if (!document.hidden) schedule(); });
        window.addEventListener('load', function () { schedule(); setTimeout(sync, 80); });

        /* Страховка: если видимость поменялась без мутации атрибутов
           (например, через CSS-медиа или внешний скрипт), догоняем. */
        if (!fallbackTimer) {
            fallbackTimer = setInterval(function () {
                if (document.visibilityState === 'hidden') return;
                sync();
            }, FALLBACK_MS);
        }

        sync();
        setTimeout(sync, 120);
        setTimeout(sync, 450);
    }

    window.__u2FullscreenPanels = {
        __ready: true,
        sync: sync,
        schedule: schedule,
        targets: TARGETS.map(function (t) { return { id: t.id, root: t.root, kind: t.kind }; }),
        active: function () {
            return records.map(function (r) {
                return { id: r.target.id, root: r.root, z: r.root ? window.getComputedStyle(r.root).zIndex : null };
            });
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
    /* На случай поздней инициализации body. */
    if (!started) {
        var tries = 0;
        var wait = setInterval(function () {
            tries++;
            if (started || tries > 100) { clearInterval(wait); return; }
            boot();
        }, 50);
    }

    /* Отметка о загрузке для check_frontend.py: файл подключается тегом <script defer>,
       а не через loadModule, поэтому ничего не перезагружает. */
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["fullscreen_panels"] = true;
})();
