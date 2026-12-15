/* =====================================================================
   СОДЕРЖИМОЕ УРОКА / МОДАЛКИ КУРСА — рендер блоков.
   ---------------------------------------------------------------------
   Перенесено из renderCourseLessons() и renderDayPlan() в index.html
   без изменения разметки: id (#explain-slot, #breath-status), классы
   .mc-*, .lesson-*, .day-*, .mod-*, .vocab-*, .video-*, onclick-хуки
   (gotoModule, moduleNext, moduleExplainNext, completeModule, gotoDay,
   blockedNextDay, startBreathing, renderCourseQuiz, quizLocked,
   loadVideo/noVideoFallback через videoBlock) — всё прежнее.
   Стили — css/courses.css.
   ===================================================================== */
(function () {
    "use strict";

    function pick(helpers, name) {
        if (helpers && typeof helpers[name] === "function") return helpers[name];
        if (typeof window[name] === "function") return window[name];
        return function () { return ""; };
    }

    function explainThreshold(helpers) {
        if (helpers && helpers.EXPLAIN_THRESHOLD != null) return helpers.EXPLAIN_THRESHOLD;
        if (typeof window.EXPLAIN_THRESHOLD !== "undefined") return window.EXPLAIN_THRESHOLD;
        return 60;
    }

    /* =================================================================
       YOUTUBE — единый нормализатор и рендер iframe.
       -----------------------------------------------------------------
       Контент новых курсов может отдавать video как ID, как ссылку
       watch?v=, youtu.be/, shorts/, embed/ или live/. Раньше такие
       строки не проходили safeYtId() и урок показывал «недоступно».
       Здесь всё приводится к 11-символьному ID, а битая ссылка даёт
       аккуратную плашку вместо пустого прямоугольника.
       ================================================================= */
    var YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
    var YT_ALLOW = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";

    function normalizeYoutubeId(value) {
        if (typeof value !== "string") return "";
        var raw = value.trim();
        if (!raw) return "";
        if (YT_ID_RE.test(raw)) return raw;
        var m = raw.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|embed\/|shorts\/|live\/|v\/))([A-Za-z0-9_-]{11})/i);
        if (m) return m[1];
        m = raw.match(/[?&]v=([A-Za-z0-9_-]{11})/i);
        if (m) return m[1];
        m = raw.match(/\/embed\/([A-Za-z0-9_-]{11})/i);
        if (m) return m[1];
        return "";
    }

    function youtubeEmbedUrl(id) {
        return "https://www.youtube.com/embed/" + id + "?rel=0&modestbranding=1&playsinline=1";
    }

    function escapeText(value) {
        return String(value == null ? "" : value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    /* Один iframe для всех курсов: YouTube + 16/9 + lazy + allow. */
    function youtubeFrame(idOrUrl, title, escfn) {
        var id = normalizeYoutubeId(idOrUrl);
        if (!id) return videoUnavailable(escfn, idOrUrl);
        var esc = escfn || escapeText;
        return `<div class="lbr-video-frame"><iframe
            src="${youtubeEmbedUrl(id)}"
            title="${esc(title || "Видео-урок")}"
            loading="lazy"
            referrerpolicy="strict-origin-when-cross-origin"
            allow="${YT_ALLOW}"
            allowfullscreen></iframe></div>`;
    }

    function videoUnavailable(escfn, raw) {
        var esc = escfn || escapeText;
        var text = String(raw == null ? "" : raw).trim();
        var href = "";
        if (/^https?:\/\//i.test(text)) href = text;
        else if (/^[A-Za-z0-9_-]{11}$/.test(text)) href = "https://www.youtube.com/watch?v=" + text;
        var btn = href
            ? '<a class="lbr-video-missing-btn" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" '
              + 'style="display:inline-block;margin-top:8px;padding:7px 11px;border:1px solid rgba(226,190,125,.35);'
              + 'border-radius:4px;color:#e2be7d;text-decoration:none;font-size:11px;letter-spacing:.08em">ОТКРЫТЬ В YOUTUBE</a>'
            : "";
        return `<div class="lbr-video-missing" role="note">
            <span class="lbr-video-missing-icon" aria-hidden="true">▣</span>
            <span><b>Видео недоступно</b><br>ссылка не распознана — проверь адрес ролика.</span>
            ${btn}
        </div>`;
    }

    /* Если главный скрипт не передал свой videoBlock (standalone-рендер,
       песочница, другой экран) — встраиваем тем же youtubeFrame, а не падаем. */
    function fallbackVideoBlock(videoId, searchQ, label, extra, dayNum) {
        var id = normalizeYoutubeId(videoId);
        var html = id
            ? youtubeFrame(id, label || searchQ || "Видео-урок")
            : videoUnavailable();
        if (Array.isArray(extra) && extra.length && !dayNum) {
            html += '<div class="lbr-video-more">';
            extra.slice(0, 3).forEach(function (v) {
                var xid = v && normalizeYoutubeId(v.id);
                if (xid) html += youtubeFrame(xid, (v && v.label) || "");
            });
            html += "</div>";
        }
        return '<div class="lbr-video-set">' + html + "</div>";
    }

    function safeBlockList(items) {
        return (Array.isArray(items) ? items : []).filter(function (x) {
            return x != null && String(x).trim() !== "";
        });
    }

    /* =================================================================
       БЛОКИ УРОКА (docs/course-blocks.md)
       ================================================================= */
    function renderBlocks(lesson, opts) {
        var H = (opts && opts.helpers) || {};
        var esc = (typeof H.escHtml === "function") ? H.escHtml : escapeText;
        var blocks = lesson && Array.isArray(lesson.blocks) ? lesson.blocks : [];
        var out = [];
        for (var i = 0; i < blocks.length; i++) {
            var b = blocks[i];
            if (!b || typeof b !== "object") continue;
            var html = "";
            switch (b.type) {
                case "diagram": html = blockDiagram(b, esc); break;
                case "chart": html = blockChart(b, esc); break;
                case "compare": html = blockCompare(b, esc); break;
                case "steps": html = blockSteps(b, esc); break;
                case "note": html = blockNote(b, esc); break;
                case "list": html = blockList(b, esc); break;
                case "anim": html = blockAnim(b, esc); break;
                case "video": html = blockVideo(b, esc); break;
                default: html = "";
            }
            if (html) out.push(html);
        }
        return out.length ? `<div class="lbr-blocks">${out.join("")}</div>` : "";
    }

    function blockHead(b, esc, extraCls) {
        var cls = "lbr-block" + (extraCls ? " " + extraCls : "");
        return `<section class="${cls}">` +
            (b.title ? `<div class="lbr-block-title">${esc(b.title)}</div>` : "");
    }

    function blockCaption(b, esc) {
        return b.caption ? `<div class="lbr-caption">${esc(b.caption)}</div>` : "";
    }

    function blockDiagram(b, esc) {
        var D = window.LessonDiagramBlocks;
        var svg = (D && typeof D.diagram === "function") ? D.diagram(b) : "";
        if (!svg) {
            var nodes = Array.isArray(b.nodes) ? b.nodes : [];
            if (!nodes.length) return "";
            svg = `<ul class="lbr-plain-list">${nodes.map(function (n) {
                if (typeof n === "string") return `<li>${esc(n)}</li>`;
                return `<li><b>${esc(n && n.label)}</b>${n && n.detail ? " — " + esc(n.detail) : ""}</li>`;
            }).join("")}</ul>`;
        }
        return blockHead(b, esc, "lbr-block-diagram") + svg + blockCaption(b, esc) + "</section>";
    }

    function blockChart(b, esc) {
        var D = window.LessonDiagramBlocks;
        var svg = (D && typeof D.chart === "function") ? D.chart(b) : "";
        if (!svg) return "";
        return blockHead(b, esc, "lbr-block-chart") + svg + blockCaption(b, esc) + "</section>";
    }

    function blockAnim(b, esc) {
        var D = window.LessonDiagramBlocks;
        var svg = (D && typeof D.anim === "function") ? D.anim(b) : "";
        if (!svg) return "";
        return blockHead(b, esc, "lbr-block-anim") + svg + blockCaption(b, esc) + "</section>";
    }

    function blockCompare(b, esc) {
        var left = b.left || {}, right = b.right || {};
        var li = function (items) {
            var list = safeBlockList(items);
            if (!list.length) return "";
            return `<ul>${list.map(function (x) { return `<li>${esc(x)}</li>`; }).join("")}</ul>`;
        };
        if (!li(left.items) && !li(right.items)) return "";
        return blockHead(b, esc, "lbr-block-compare") +
            `<div class="lbr-compare">
                <div class="lbr-compare-col"><div class="lbr-compare-head">${esc(left.title || "ЗА")}</div>${li(left.items)}</div>
                <div class="lbr-compare-col"><div class="lbr-compare-head">${esc(right.title || "ПРОТИВ")}</div>${li(right.items)}</div>
            </div>` + blockCaption(b, esc) + "</section>";
    }

    function blockSteps(b, esc) {
        var items = safeBlockList(b.items);
        if (!items.length) return "";
        var rows = items.map(function (it, i) {
            var title = it, text = "";
            if (it && typeof it === "object") {
                title = it.title || it.label || "";
                text = it.text || it.detail || "";
            }
            return `<div class="lbr-step">
                <span class="lbr-step-num">${i + 1}</span>
                <span class="lbr-step-body">${title ? `<b>${esc(title)}</b>` : ""}${text ? `<span>${esc(text)}</span>` : ""}</span>
            </div>`;
        }).join("");
        return blockHead(b, esc, "lbr-block-steps") + rows + blockCaption(b, esc) + "</section>";
    }

    function blockNote(b, esc) {
        var tone = (b.tone === "warn" || b.tone === "good") ? b.tone : "info";
        var icon = tone === "warn" ? "!" : (tone === "good" ? "✓" : "i");
        var label = tone === "warn" ? "ВАЖНО" : (tone === "good" ? "ХОРОШО" : "КОРОТКО");
        return `<section class="lbr-block lbr-block-note lbr-note-${tone}">
            <span class="lbr-note-icon" aria-hidden="true">${icon}</span>
            <span class="lbr-note-body">
                <span class="lbr-note-label">${label}${b.title ? " // " + esc(b.title) : ""}</span>
                ${b.text ? `<span class="lbr-note-text">${esc(b.text)}</span>` : ""}
            </span>
        </section>`;
    }

    function blockList(b, esc) {
        var items = safeBlockList(b.items);
        if (!items.length) return "";
        var tag = b.ordered ? "ol" : "ul";
        return blockHead(b, esc, "lbr-block-list") +
            `<${tag} class="lbr-list">${items.map(function (x) { return `<li>${esc(x)}</li>`; }).join("")}</${tag}>` +
            blockCaption(b, esc) + "</section>";
    }

    function blockVideo(b, esc) {
        var id = normalizeYoutubeId(b.youtubeId);
        if (!id) return blockHead(b, esc, "lbr-block-video") + videoUnavailable(esc) + "</section>";
        return blockHead(b, esc, "lbr-block-video") +
            youtubeFrame(id, b.title || "Видео-урок", esc) +
            (b.note ? `<div class="lbr-caption">${esc(b.note)}</div>` : "") +
            "</section>";
    }

    /* =================================================================
       СЦЕНА УРОКА + РАСШИРЕННЫЙ ТЕКСТ
       -----------------------------------------------------------------
       sceneHtml() — анимированная SVG-иллюстрация, генерируется в рантайме
       по courseId (LessonDiagramBlocks.scene). deepHtml() — блоки
       «Почему это работает / Пример из жизни / Частая ошибка / Как
       применить сегодня / Мини-проверка» из lesson.deep. Оба блока
       необязательны: если данных нет, разметка не добавляется.
       ================================================================= */
    function sceneHtml(course, lesson, opts) {
        var D = window.LessonDiagramBlocks;
        if (!D || typeof D.scene !== "function") return "";
        try {
            return D.scene(course, lesson, opts || {});
        } catch (e) {
            return "";
        }
    }

    var DEEP_FIELDS = [
        ["why", "ПОЧЕМУ ЭТО РАБОТАЕТ", "◇"],
        ["life", "ПРИМЕР ИЗ ЖИЗНИ", "▸"],
        ["mistake", "ЧАСТАЯ ОШИБКА", "!"],
        ["apply", "КАК ПРИМЕНИТЬ СЕГОДНЯ", "▣"],
        ["check", "МИНИ-ПРОВЕРКА", "?"]
    ];

    function deepHtml(lesson, escfn) {
        var esc = escfn || escapeText;
        var d = lesson && lesson.deep;
        if (!d || typeof d !== "object") return "";
        var rows = [];
        for (var i = 0; i < DEEP_FIELDS.length; i++) {
            var key = DEEP_FIELDS[i][0];
            var val = d[key];
            var body = "";
            if (Array.isArray(val)) {
                var items = safeBlockList(val);
                if (items.length) {
                    body = "<ul>" + items.map(function (x) { return `<li>${esc(x)}</li>`; }).join("") + "</ul>";
                }
            } else if (val != null && String(val).trim() !== "") {
                body = `<p>${esc(String(val))}</p>`;
            }
            if (!body) continue;
            rows.push(`<div class="lbr-deep-row lbr-deep-${key}" style="--di:${rows.length}">
                <div class="lbr-deep-label"><span class="lbr-deep-ico" aria-hidden="true">${DEEP_FIELDS[i][2]}</span>${DEEP_FIELDS[i][1]}</div>
                <div class="lbr-deep-text">${body}</div>
            </div>`);
        }
        if (!rows.length) return "";
        return `<section class="lbr-deep" aria-label="Разберём глубже">
            <div class="lbr-deep-head"><span class="lbr-deep-head-line"></span><span>РАЗБЕРЁМ ГЛУБЖЕ</span><span class="lbr-deep-head-line"></span></div>
            ${rows.join("")}
        </section>`;
    }

    /* ================= МОДУЛЬ (обычный курс) ================= */
    function renderModuleLesson(l, opts) {
        const H = (opts && opts.helpers) || {};
        const c = opts.course;
        const cur = opts.index;
        const total = opts.total;
        const done = opts.done;
        const allDone = !!opts.allDone;
        const unlocked = !!opts.unlocked;
        const escHtml = (H && typeof H.escHtml === "function") ? H.escHtml : escapeText;
        const schemBlock = pick(H, "schemBlock");
        const videoBlock = (H && typeof H.videoBlock === "function") ? H.videoBlock : fallbackVideoBlock;
        const isLessonDone = pick(H, "isLessonDone");
        const isLessonUnlocked = pick(H, "isLessonUnlocked");
        const courseModuleIsDone = pick(H, "courseModuleIsDone");
        const courseModuleQuizQuestions = pick(H, "courseModuleQuizQuestions");
        const courseQuizCount = pick(H, "courseQuizCount");
        const quizCount = (typeof courseQuizCount === "function") ? courseQuizCount(c) : (c.quiz || []).length;
        /* Процент с весом объяснения: модуль, закрытый «без объяснения»,
           даёт половину. Логику считает index.html, здесь только показ. */
        const partial = (opts && Number(opts.partial)) || 0;
        const pct = (opts && isFinite(Number(opts.pct)))
            ? Math.max(0, Math.min(100, Number(opts.pct)))
            : (total ? Math.round((done / total) * 100) : 0);
        const partialNote = partial ? ` // БЕЗ ОБЪЯСНЕНИЯ: ${partial}` : "";
        const TH = explainThreshold(H);
        const CI = window.CourseIcons || null;
        const hasVideo = !!opts.hasVideo;
        const videoId = normalizeYoutubeId(l.video);
        const videoBroken = typeof l.video === "string" && !!l.video.trim() && !videoId;
        const videoHtml = videoBroken
            ? videoUnavailable(escHtml)
            : ((hasVideo || l.videoSearch || videoId)
                ? videoBlock(videoId || l.video, l.videoSearch || l.videoLabel || l.title, l.videoLabel, l.videos)
                : "");

        return `
                <div class="mod-lock-bar ${allDone ? 'open' : (unlocked ? 'open' : '')}" style="${allDone ? 'border-color:rgba(94,214,133,.6); background:rgba(94,214,133,.08); color:#8ce0a8;' : ''}">
                    <span style="font-size:15px;">${(CI && CI.forStatus) ? CI.forStatus(allDone ? 'done' : (unlocked ? 'current' : 'locked')) : (allDone ? "✓" : "▣")}</span>
                    <span style="flex:1;">${allDone ? "КУРС ЗАВЕРШЁН // ВСЕ " + total + " МОДУЛЕЙ" : "МОДУЛЬ " + (cur + 1) + " ИЗ " + total + " // ПРОЙДЕНО " + done + " // ПОРОГ " + TH + "%" + partialNote}</span>
                    <span style="color:${allDone ? '#5ed685' : 'var(--amber)'};">${pct}%</span>
                </div>
                <div class="day-progress"><div class="day-progress-fill" style="width:${pct}%; background:${allDone ? '#5ed685' : 'var(--amber)'};"></div></div>
                <div class="mod-chip-row">
                    ${c.lessons.map((_, i) => {
                        const d = isLessonDone(c, i);
                        const u = isLessonUnlocked(c, i);
                        const cls = i === cur ? "cur" : (d ? "done" : (u ? "" : "locked"));
                        return `<button class="mod-chip ${cls}" onclick="gotoModule(${i})" title="${u ? "Модуль " + (i + 1) : "Сначала пройди предыдущий"}">${d ? "✓" : (u ? (i + 1) : "🔒")}</button>`;
                    }).join("")}
                </div>
                <div class="lesson-box">
                    ${l.sub ? `<div class="module-sub">${l.sub}</div>` : ""}
                    <div style="font-weight:700; color:var(--amber); margin-bottom:6px;">${escHtml(l.title)}</div>
                    ${schemBlock(l.schema)}
                    ${sceneHtml(c, l, { kind: "module", index: cur + 1, total: total })}
                    ${l.img ? `<img class="lesson-img" src="${l.img}" alt="${escHtml(l.title)}">` : ""}
                    ${l.text
                        ? `<div style="color:var(--text); line-height:1.6;">${l.text}</div>`
                        : (l.planDesc ? `<div style="color:var(--text); line-height:1.6;">${escHtml(l.planDesc)}.</div><div style="color:var(--ash); font-size:10px;">Практика. Внизу кнопка «Я ВЫПОЛНИЛ»: сделай шаг по теме модуля и разверни видео${l.tips && l.tips.length ? " и «КАК ПРИМЕНИТЬ»" : ""}.</div>` : "")}
                    ${renderBlocks(l, opts)}
                    ${deepHtml(l, escHtml)}
                    ${l.tips ? `<div class="module-sub" style="margin-top:10px;">КАК ПРИМЕНИТЬ</div><ul class="tips-list">${l.tips.map(t => `<li>${t}</li>`).join("")}</ul>` : ""}
                    ${l.practice ? `<div class="module-sub" style="margin-top:10px;">УПРАЖНЕНИЕ</div><div style="color:var(--text); line-height:1.55; border-left:2px solid var(--amber-dim); padding-left:10px;">${l.practice}</div>` : ""}
                    ${videoHtml ? `<div data-module-slot="${cur}">${videoHtml}</div>` : ""}
                    <div style="margin-top:12px; display:flex; flex-direction:column; gap:6px;">
                        ${courseModuleIsDone(c, cur)
                            ? `<button class="t-btn" style="width:100%; opacity:0.7;" onclick="moduleNext(${cur})">${cur + 1 < total ? "СЛЕДУЮЩИЙ МОДУЛЬ →" : "К ТЕСТУ →"}</button>`
                            : (courseModuleQuizQuestions(c, cur + 1).length
                                ? `<button class="t-btn t-btn-amber" style="width:100%;" onclick="moduleExplainNext(${cur})">ОБЪЯСНИТЬ СВОИМИ СЛОВАМИ → ОТКРЫТЬ МОДУЛЬ ${cur + 2 <= total ? cur + 2 : "ТЕСТ"}</button>`
                                : `<button class="t-btn t-btn-amber" style="width:100%;" onclick="completeModule(${cur})">Я ВЫПОЛНИЛ // ОТКРЫТЬ МОДУЛЬ ${cur + 2 <= total ? cur + 2 : "ТЕСТ"}</button>`)}
                    </div>
                    ${(window.ExplainModule && ExplainModule.render)
                        ? `<div id="explain-slot" data-course="${escHtml(c.id)}" data-lesson="${cur}" style="margin-top:10px;"></div>`
                        : ""}
                </div>
                ${c.hasBreathingWidget ? `
                    <div class="lesson-box" style="text-align:center;">
                        <div id="breath-status" style="font-weight:700; color:var(--amber-bright);">ДЫХАНИЕ 4-4-4-4</div>
                        <button class="t-btn" style="margin-top:8px;" onclick="startBreathing()">ЗАПУСТИТЬ ЦИКЛ (16 С)</button>
                    </div>
                ` : ""}
                <button class="t-btn t-btn-amber" style="width:100%; margin-top:4px; ${allDone ? '' : 'opacity:0.5;'}"
                        onclick="${allDone ? 'renderCourseQuiz()' : 'quizLocked()'}">
                    ${allDone ? `ПЕРЕЙТИ К ТЕСТУ (${quizCount} ВОПРОСОВ)` : `ТЕСТ ОТКРОЕТСЯ ПОСЛЕ ВСЕХ МОДУЛЕЙ (${done}/${total})`}
                </button>
            `;
    }

    /* ================= ДЕНЬ (курс с планом по дням) ================= */
    function renderDayLesson(d, opts) {
        const H = (opts && opts.helpers) || {};
        const c = opts.course;
        const day = opts.day;
        const watched = !!opts.watched;
        const doneCount = opts.doneCount;
        const lockedCount = opts.lockedCount;
        const week = opts.week || "";
        const escHtml = (H && typeof H.escHtml === "function") ? H.escHtml : escapeText;
        const videoBlock = (H && typeof H.videoBlock === "function") ? H.videoBlock : fallbackVideoBlock;
        const lessonArt = pick(H, "lessonArt");
        const isDayUnlocked = pick(H, "isDayUnlocked");
        const isDayVideoWatched = pick(H, "isDayVideoWatched");
        const courseQuizCount = pick(H, "courseQuizCount");
        const quizCount = (typeof courseQuizCount === "function") ? courseQuizCount(c) : (c.quiz || []).length;
        /* День без пересказа темы даёт частичный вес — показываем это прямо
           в полосе прогресса, чтобы «засчитано» не выглядело как «понято». */
        const dayPartial = (opts && Number(opts.partial)) || 0;
        const dayPct = (opts && isFinite(Number(opts.pct)))
            ? Math.max(0, Math.min(100, Number(opts.pct)))
            : (c.days.length ? Math.round((doneCount / c.days.length) * 100) : 0);
        const dayPartialNote = dayPartial ? ` // БЕЗ ОБЪЯСНЕНИЯ: ${dayPartial}` : "";
        const dayVideoId = normalizeYoutubeId(d.video);
        const dayVideoBroken = typeof d.video === "string" && !!d.video.trim() && !dayVideoId;
        const dayVideoHtml = dayVideoBroken
            ? videoUnavailable(escHtml)
            : videoBlock(dayVideoId || d.video, d.videoSearch || d.title, d.videoLabel, d.videos, day);

        return `
                <div class="day-nav">
                    <button class="t-btn" onclick="gotoDay(${day - 1})" ${day <= 1 ? 'style="visibility:hidden;"' : ''}>← ПРЕД.</button>
                    <span class="day-label">ДЕНЬ ${day} / ${c.days.length}</span>
                    <button class="t-btn" onclick="gotoDay(${day + 1})" ${day >= c.days.length ? 'style="visibility:hidden;"' : ''}>СЛЕД. →</button>
                </div>
                <div class="day-progress"><div class="day-progress-fill" style="width:${dayPct}%;"></div></div>
                <div style="display:flex; justify-content:space-between; font-size:9px; color:var(--ash); margin-bottom:8px; letter-spacing:0.06em;">
                    <span>ПРОЙДЕНО: <b style="color:var(--amber);">${doneCount} / ${c.days.length}</b> // ${dayPct}%${dayPartialNote}</span>
                    <span>${lockedCount ? `ЗАКРЫТО: ${lockedCount}` : "ВСЕ ДНИ ОТКРЫТЫ"}</span>
                </div>
                <div class="day-grid">
                    ${c.days.map((_, i) => {
                        const n = i + 1;
                        const unlocked = isDayUnlocked(c, n);
                        const w = isDayVideoWatched(c, n);
                        const cls = n === day ? 'cur' : (w ? 'done' : (unlocked ? '' : 'locked'));
                        const label = w ? '✓' : (unlocked ? n : '🔒');
                        return `<button class="day-chip ${cls}" onclick="gotoDay(${n})" title="${unlocked ? "День " + n : "Сначала пройди предыдущие дни"}">${label}</button>`;
                    }).join("")}
                </div>
                <div class="lesson-box">
                    <div class="module-sub">${week}</div>
                    <div style="font-weight:700; color:var(--amber); margin-bottom:2px;">День ${d.day}. ${d.title}</div>
                    ${d.en ? `<div style="font-size:12px; color:var(--amber-bright); font-weight:600; margin-bottom:6px; font-family:'Rajdhani',sans-serif;">${d.en}</div>` : ""}
                    ${sceneHtml(c, d, { kind: "day", index: d.day || day, total: c.days.length })}
                    <img class="lesson-img" src="${lessonArt(d.art || "book", "ДЕНЬ " + d.day, d.en || d.title)}" alt="${d.title}">
                    <div style="color:var(--text); line-height:1.55;">${d.text}</div>
                    ${renderBlocks(d, opts)}
                    ${deepHtml(d, escHtml)}
                    ${d.vocab && d.vocab.length ? `
                        <div class="module-sub" style="margin-top:10px;">СЛОВАРЬ ДНЯ</div>
                        <div class="vocab-grid">${d.vocab.map(v => `<div class="vocab-row"><span class="en">${v[0]}</span><span class="ru">${v[1]}</span></div>`).join("")}</div>
                    ` : ""}
                    ${d.tips ? `<ul class="tips-list">${d.tips.map(t => `<li>${t}</li>`).join("")}</ul>` : ""}
                    <div class="video-req ${watched ? 'video-ok' : 'video-must'}">
                        ${watched
                            ? `<span class="video-req-badge">✓ ДЕНЬ ПРОЙДЕН</span><span class="video-req-txt">Объяснение сохранено. Переходи к следующему дню.</span>`
                            : `<span class="video-req-badge">ЗАДАНИЕ ДНЯ</span><span class="video-req-txt">Видео — по желанию. День закрывает объяснение темы своими словами (панель ниже).</span>`}
                    </div>
                    <div data-video-day="${day}">${(d.video || d.videos || d.videoSearch) ? dayVideoHtml : ""}</div>
                    <div style="margin-top:12px;">
                        ${watched
                            ? (day >= c.days.length
                                ? `<button class="t-btn t-btn-amber" style="width:100%;" onclick="renderCourseQuiz()">КУРС ПРОЙДЕН // ПЕРЕЙДИ К ТЕСТУ</button>`
                                : `<button class="t-btn t-btn-amber" style="width:100%;" onclick="gotoDay(${day + 1})">СЛЕДУЮЩИЙ ДЕНЬ →</button>`)
                            : `<button class="t-btn" style="width:100%;" onclick="blockedNextDay(${day})">🔒 СНАЧАЛА ОБЪЯСНИ ТЕМУ ДНЯ</button>`}
                    </div>
                </div>
                <button class="t-btn t-btn-amber" style="width:100%; margin-top:4px;" onclick="renderCourseQuiz()">ПЕРЕЙТИ К ФИНАЛЬНОМУ ТЕСТУ (${quizCount} ВОПРОСОВ)</button>
            `;
    }

    /* Единая точка входа: render(lesson, opts).
       lesson — данные модуля/дня, opts.kind = "module" | "day". */
    function render(lesson, opts) {
        opts = opts || {};
        if (opts.kind === "day") return renderDayLesson(lesson, opts);
        return renderModuleLesson(lesson, opts);
    }

    window.LessonBlockRenderer = {
        render: render,
        renderModuleLesson: renderModuleLesson,
        renderDayLesson: renderDayLesson,
        renderBlocks: renderBlocks,
        deepHtml: deepHtml,
        sceneHtml: sceneHtml,
        normalizeYoutubeId: normalizeYoutubeId,
        youtubeEmbedUrl: youtubeEmbedUrl,
        youtubeFrame: youtubeFrame
    };
})();
