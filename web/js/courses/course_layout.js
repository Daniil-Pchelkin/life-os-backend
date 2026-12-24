/* =====================================================================
   КАРТОЧКИ КУРСОВ — рендер списка курсов.
   ---------------------------------------------------------------------
   Публичный API не изменился:
       window.CourseLayout.cards(list, state, helpers)
       window.CourseLayout.renderInto(el, list, state, helpers)
       window.CourseLayout.cardHtml(course, state, helpers[, index])

   Разметка карточки расширена, но прежние классы и атрибуты сохранены:
   .course-card / .course-img / .course-body / .course-title /
   .course-mini-bar / .course-done-tag, onclick="openCourse(...)".
   Визуальный слой — css/courses.css.

   Производительность: разметка собирается строками, на контейнер
   навешивается не больше двух делегированных слушателей (tilt + клик),
   на сами карточки — ни одного. Появление — CSS-анимация с
   animation-delay из --card-i, без IntersectionObserver.
   ===================================================================== */
(function () {
    "use strict";

    /* Акценты по столпам. Печатные, приглушённые чернила из палитры темы:
       серая сталь, олива, баклажан, охра, вино. Никаких пастельных
       градиентов — цвет остаётся только в линии и пиктограмме. */
    var PILLAR_ACCENT = {
        mind: "#3b5e75",
        inner_state: "#6a4a6e",
        body: "#496348",
        career: "#8c5c2b",
        connections: "#8b4356"
    };

    var FALLBACK_ACCENT = "#9e9078";

    /* Хелперы приходят из index.html (или берём глобальные функции сами,
       поэтому модуль не падает, если что-то ещё не успело загрузиться). */
    function pick(helpers, name) {
        if (helpers && typeof helpers[name] === "function") return helpers[name];
        if (typeof window[name] === "function") return window[name];
        return function () { return ""; };
    }

    function icons() {
        return (window.CourseIcons) || null;
    }

        /* hex #rrggbb -> rgba(r,g,b,a). Нужен для тонких линий и подложек:
           старые WebView не умеют color-mix(), а rgba понимают все. */
    function tint(hex, alpha) {
        var h = String(hex || "").replace("#", "");
        if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
        if (!/^[0-9a-f]{6}$/i.test(h)) return "rgba(158,144,120," + alpha + ")";
        var n = parseInt(h, 16);
        return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + alpha + ")";
    }

    function accentFor(pillar) {
        return PILLAR_ACCENT[pillar] || FALLBACK_ACCENT;
    }

    function pillarOf(pillars, id) {
        var i;
        for (i = 0; i < (pillars || []).length; i++) {
            if (pillars[i] && pillars[i].id === id) return pillars[i];
        }
        return null;
    }

    /* Запасное склонение — если helpers.plural не передан (например,
       модуль рисуют в отдельной тестовой странице). */
    function pluralFallback(n, one, few, many) {
        var v = Math.abs(Number(n) || 0) % 100;
        var d = v % 10;
        if (v > 10 && v < 20) return many;
        if (d === 1) return one;
        if (d >= 2 && d <= 4) return few;
        return many;
    }

    function pluralFn(helpers) {
        return (helpers && typeof helpers.plural === "function") ? helpers.plural : pluralFallback;
    }

    /* Статус курса. Логика «пройден» в точности прежняя: сдан тест ИЛИ
       закрыты все модули, но у курса без модулей это не срабатывает. */
    function statusOf(c, state, helpers) {
        var courseAllDone = pick(helpers, "courseAllDone");
        var courseDoneCount = pick(helpers, "courseDoneCount");
        var courseProgressInfo = pick(helpers, "courseProgressInfo");
        var completed = (state && state.completedCourses) || [];
        var total = ((c.lessons && c.lessons.length) || (c.days && c.days.length) || 0);
        var info = (typeof courseProgressInfo === "function") ? courseProgressInfo(c) : null;
        var done = info ? Math.min(info.done, total) : (total ? Math.min(courseDoneCount(c) || 0, total) : 0);
        var isDone = completed.indexOf(c.id) >= 0
            || (((c.lessons || []).length > 0 || (c.days || []).length > 0) && !!courseAllDone(c));
        /* Процент считается с весом объяснения: модуль «без объяснения» — 0.5 */
        var pct = isDone ? 100 : (info ? info.pct : (total ? Math.round((done / total) * 100) : 0));
        return {
            isDone: isDone,
            started: !isDone && done > 0,
            total: total,
            done: done,
            partial: info ? info.partial : 0,
            pct: pct
        };
    }

    function badgeHtml(st, helpers) {
        var check = '<svg viewBox="0 0 12 12" width="9" height="9" aria-hidden="true" focusable="false">'
            + '<path d="M2 6.4 L4.8 9 L10 3.2" fill="none" stroke="currentColor"'
            + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        if (st.isDone) {
            return '<span class="course-badge course-badge-done course-done-tag">'
                + check + 'ПРОЙДЕНО</span>';
        }
        if (st.started) {
            return '<span class="course-badge course-badge-resume">'
                + '<i class="course-badge-dot" aria-hidden="true"></i>ПРОДОЛЖИТЬ</span>';
        }
        return '<span class="course-badge course-badge-new">НОВЫЙ КУРС</span>';
    }

    function progressHtml(st, helpers) {
        var CI = icons();
        var ring = (CI && CI.progressRing) ? CI.progressRing(st.pct) : "";
        var plural = pluralFn(helpers);
        return '<div class="course-progress-row">'
            + '<div class="course-ring">' + ring
            + '<span class="course-pct">' + st.pct + '%</span></div>'
            + '<div class="course-progress-main">'
            + '<div class="course-progress-label"><span>ПРОГРЕСС</span>'
            + '<span><b>' + st.done + '</b> / ' + st.total
            + (st.partial ? ' <i class="course-partial-note" style="font-style:normal; color:var(--ash);">без объяснения: ' + st.partial + '</i>' : '')
            + '</span></div>'
            + '<div class="course-mini-bar" title="' + plural(st.total, "МОДУЛЬ", "МОДУЛЯ", "МОДУЛЕЙ")
            + ' пройдено: ' + st.done + ' из ' + st.total + '">'
            + '<i style="width:' + st.pct + '%;"></i></div>'
            + '</div>'
            + '</div>';
    }

    /* Разметка одной карточки. 4-й аргумент необязательный — это индекс
       для каскадного появления; старые вызовы с тремя аргументами
       продолжают работать. */
    function cardHtml(c, state, helpers, index) {
        var escHtml = pick(helpers, "escHtml");
        var safeUrl = pick(helpers, "safeUrl");
        var plural = pluralFn(helpers);
        var pillars = (helpers && helpers.PILLARS) || (window.PILLARS) || [];
        var CI = icons();
        var idx = Number(index);
        if (!isFinite(idx) || idx < 0) idx = 0;

        var p = pillarOf(pillars, c.pillar) || pillars[0] || { code: "", short: "" };
        var st = statusOf(c, state || {}, helpers);
        var accent = accentFor(c.pillar);
        var cardStyle = "--pillar:" + accent
            + ";--pillar-soft:" + tint(accent, 0.12)
            + ";--pillar-tint:" + tint(accent, 0.05)
            + ";--pillar-line:" + tint(accent, 0.46)
            + ";--pillar-glow:transparent"
            + ";--card-i:" + Math.min(idx, 22);
        var title = String(c.title == null ? "" : c.title);
        var desc = String(c.desc == null ? "" : c.desc);
        var isDays = !!(c.days && c.days.length);
        var totalLabel = st.total
            ? (isDays
                ? st.total + " " + plural(st.total, "ДЕНЬ", "ДНЯ", "ДНЕЙ")
                : st.total + " " + plural(st.total, "МОДУЛЬ", "МОДУЛЯ", "МОДУЛЕЙ"))
            : "МАТЕРИАЛ";
        var note = st.isDone ? "КУРС ЗАВЕРШЁН" : (st.started ? "В ПРОЦЕССЕ" : "НЕ НАЧАТ");
        var buttonLabel = st.isDone ? "✓ ПОВТОРИТЬ МАТЕРИАЛ"
            : (st.started ? "ПРОДОЛЖИТЬ ОБУЧЕНИЕ" : "НАЧАТЬ ОБУЧЕНИЕ");
        var buttonClass = st.isDone ? "t-btn t-btn-done" : "t-btn t-btn-amber";

        /* Карточка = библиотечная карточка / печатная обложка:
           шифр и статус в верхней строке, гравировальная плашка с
           пиктограммой, название набором Literata. Цветной арт-заголовок
           (c.image) больше не выводится — он остаётся в данных курса. */
        var crest = (CI && CI.forCourse) ? CI.forCourse(c.id) : "";
        return '<div class="course-card' + (st.isDone ? ' is-done' : '')
            + (st.started ? ' is-started' : '') + '"'
            + ' data-course-id="' + escHtml(c.id) + '"'
            + ' data-pillar="' + escHtml(c.pillar) + '"'
            + ' onclick="openCourse(\'' + escHtml(c.id) + '\')"'
            + ' style="' + cardStyle + ';">'
            + '<div class="course-cover">'
            + '<div class="course-cover-top">'
            + (p.code ? '<span class="course-cover-code">' + escHtml(p.code) + ' // '
                + escHtml(p.short) + '</span>' : '<span class="course-cover-code"></span>')
            + badgeHtml(st, helpers)
            + '</div>'
            + '<div class="course-cover-main">'
            + '<span class="course-cover-emblem" aria-hidden="true">' + crest + '</span>'
            + '<h3 class="course-title">' + escHtml(title) + '</h3>'
            + '</div>'
            + '</div>'
            + '<div class="course-body">'
            + '<div class="course-desc">' + escHtml(desc) + '</div>'
            + '<div class="course-meta"><span>' + totalLabel + '</span>'
            + '<span class="course-xp">+' + escHtml(c.xp) + ' XP</span></div>'
            + (st.total ? progressHtml(st, helpers) : '')
            + '<div class="course-foot">'
            + '<span class="course-foot-note">' + note + '</span>'
            + '<button class="' + buttonClass + '">'
            + buttonLabel + '</button>'
            + '</div>'
            + '</div>'
            + '</div>';
    }

    function cards(list, state, helpers) {
        return (list || []).map(function (c, i) {
            return cardHtml(c, state || {}, helpers, i);
        }).join("");
    }

    /* Сводка по видимому списку: «N курсов · M пройдено · K в процессе». */
    function summaryHtml(list, state, helpers) {
        var plural = pluralFn(helpers);
        var done = 0;
        var live = 0;
        var i;
        for (i = 0; i < (list || []).length; i++) {
            var st = statusOf(list[i], state || {}, helpers);
            if (st.isDone) done++;
            else if (st.started) live++;
        }
        return '<div class="courses-summary">'
            + '<span><b>' + (list || []).length + '</b> '
            + plural((list || []).length, "КУРС", "КУРСА", "КУРСОВ") + '</span>'
            + '<span class="courses-summary-sep">·</span>'
            + '<span><b class="is-done-num">' + done + '</b> ПРОЙДЕНО</span>'
            + '<span class="courses-summary-sep">·</span>'
            + '<span><b class="is-live-num">' + live + '</b> В ПРОЦЕССЕ</span>'
            + '</div>';
    }

    /* Группировка по столпам для режима «ВСЕ». Порядок групп — как в
       PILLARS, внутри группы — исходный порядок списка. Неизвестные
       столпы не теряются: уходят в хвост отдельной группой. */
    function groupsOf(list, helpers) {
        var pillars = (helpers && helpers.PILLARS) || (window.PILLARS) || [];
        var known = {};
        var groups = [];
        var byId = {};
        var i;
        for (i = 0; i < pillars.length; i++) {
            if (pillars[i]) known[pillars[i].id] = true;
        }
        for (i = 0; i < (list || []).length; i++) {
            var c = list[i];
            var key = String(c.pillar || "other");
            if (!byId[key]) {
                byId[key] = { id: key, code: "", short: "ПРОЧЕЕ", courses: [] };
                groups.push(byId[key]);
            }
            byId[key].courses.push(c);
        }
        var ordered = [];
        for (i = 0; i < pillars.length; i++) {
            var p = pillars[i];
            if (p && byId[p.id]) {
                byId[p.id].code = p.code || "";
                byId[p.id].short = p.short || "";
                ordered.push(byId[p.id]);
            }
        }
        for (i = 0; i < groups.length; i++) {
            if (!known[groups[i].id]) ordered.push(groups[i]);
        }
        return ordered;
    }

    function emptyHtml(state, helpers) {
        var active = (state && state.courseFilter) || "all";
        var pillars = (helpers && helpers.PILLARS) || (window.PILLARS) || [];
        var p = pillarOf(pillars, active);
        var where = active === "all"
            ? "В академии пока нет курсов."
            : "В категории «" + String((p && p.short) || active) + "» пока нет курсов.";
        return '<div class="courses-empty">'
            + '<div class="courses-empty-mark">◌</div>'
            + '<div class="courses-empty-title">ЗДЕСЬ ПОКА ПУСТО</div>'
            + '<div class="courses-empty-text">' + where
            + ' Выбери «ВСЕ», чтобы увидеть всю академию.</div>'
            + (active !== "all"
                ? '<button class="t-btn" onclick="if(typeof setCourseFilter===\'function\')setCourseFilter(\'all\')">ПОКАЗАТЬ ВСЕ КУРСЫ</button>'
                : '')
            + '</div>';
    }

    /* ---- интерактив: один tilt-слушатель и один click на контейнер ---- */

    function cardFrom(target, root) {
        if (!target || !target.closest) return null;
        var card = target.closest(".course-card");
        return (card && root.contains(card)) ? card : null;
    }

    function resetTilt(card) {
        if (!card) return;
        card.style.setProperty("--rx", "0deg");
        card.style.setProperty("--ry", "0deg");
    }

    function bindInteractions(el) {
        if (!el || el.__courseBound) return;
        el.__courseBound = true;

        var fine = true;
        var reduce = false;
        try {
            fine = !window.matchMedia || window.matchMedia("(hover: hover) and (pointer: fine)").matches;
            reduce = !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        } catch (e) { /* без matchMedia считаем, что можно */ }

        /* Клик по карточке: короткая вспышка перед открытием модалки.
           Слушаем в capture, чтобы класс успел появиться до inline
           onclick="openCourse(...)"; сам клик не отменяем. */
        el.addEventListener("click", function (e) {
            var card = cardFrom(e.target, el);
            if (!card) return;
            card.classList.add("is-opening");
            window.setTimeout(function () {
                card.classList.remove("is-opening");
            }, 360);
        }, true);

        if (!fine || reduce) return;

        var activeCard = null;
        var rafId = 0;
        var lastX = 0;
        var lastY = 0;

        function apply() {
            rafId = 0;
            if (!activeCard) return;
            var r = activeCard.getBoundingClientRect();
            if (!r.width || !r.height) return;
            var px = (lastX - r.left) / r.width - 0.5;
            var py = (lastY - r.top) / r.height - 0.5;
            px = Math.max(-0.5, Math.min(0.5, px));
            py = Math.max(-0.5, Math.min(0.5, py));
            /* ±2.5° по горизонтали и ±2° по вертикали — «дорогой» наклон,
               но без карусели. */
            activeCard.style.setProperty("--ry", (px * 5).toFixed(2) + "deg");
            activeCard.style.setProperty("--rx", (-py * 4).toFixed(2) + "deg");
        }

        function schedule() {
            if (rafId) return;
            rafId = window.requestAnimationFrame
                ? window.requestAnimationFrame(apply)
                : window.setTimeout(apply, 16);
        }

        el.addEventListener("pointermove", function (e) {
            var card = cardFrom(e.target, el);
            if (card !== activeCard) {
                resetTilt(activeCard);
                activeCard = card;
            }
            if (!activeCard) return;
            lastX = e.clientX;
            lastY = e.clientY;
            schedule();
        });

        el.addEventListener("pointerleave", function () {
            resetTilt(activeCard);
            activeCard = null;
        });
    }

    /* Полная отрисовка: сводка, группы (в «ВСЕ») или плоский список,
       пустое состояние. Возвращает true, как и раньше. */
    function renderInto(el, list, state, helpers) {
        if (!el) return false;
        var items = list || [];
        var s = state || {};
        var isAll = !s.courseFilter || s.courseFilter === "all";
        /* Общая сводка «курсов / пройдено / в процессе» перенесена
           в хаб «Отчёты»: на карточках курсов остаётся компактный прогресс. */
        var html = "";
        var i = 0;

        if (!items.length) {
            html += emptyHtml(s, helpers);
        } else if (isAll) {
            var groups = groupsOf(items, helpers);
            var g;
            for (g = 0; g < groups.length; g++) {
                var group = groups[g];
                var accent = accentFor(group.id);
                var groupStyle = "--pillar:" + accent
                    + ";--pillar-soft:" + tint(accent, 0.14)
                    + ";--pillar-line:" + tint(accent, 0.38)
                    + ";--pillar-glow:" + tint(accent, 0.22);
                var groupCards = group.courses.map(function (c) {
                    return cardHtml(c, s, helpers, i++);
                }).join("");
                html += '<div class="course-group" style="' + groupStyle + '">'
                    + '<div class="course-group-head">'
                    + (group.code ? '<span class="course-group-code">' + group.code + '</span>' : '')
                    + '<span class="course-group-name">' + group.short + '</span>'
                    + '<span class="course-group-line" aria-hidden="true"></span>'
                    + '<span class="course-group-count">' + group.courses.length + ' '
                    + pluralFn(helpers)(group.courses.length, "КУРС", "КУРСА", "КУРСОВ")
                    + '</span>'
                    + '</div>'
                    + '<div class="course-grid">' + groupCards + '</div>'
                    + '</div>';
            }
        } else {
            html += '<div class="course-grid">' + items.map(function (c) {
                return cardHtml(c, s, helpers, i++);
            }).join("") + '</div>';
        }

        el.classList.add("courses-root");
        el.innerHTML = html;
        bindInteractions(el);
        return true;
    }

    window.CourseLayout = {
        cards: cards,
        renderInto: renderInto,
        cardHtml: cardHtml
    };
})();
