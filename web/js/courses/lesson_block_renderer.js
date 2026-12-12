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

    /* ================= МОДУЛЬ (обычный курс) ================= */
    function renderModuleLesson(l, opts) {
        const H = (opts && opts.helpers) || {};
        const c = opts.course;
        const cur = opts.index;
        const total = opts.total;
        const done = opts.done;
        const allDone = !!opts.allDone;
        const unlocked = !!opts.unlocked;
        const escHtml = pick(H, "escHtml");
        const schemBlock = pick(H, "schemBlock");
        const videoBlock = pick(H, "videoBlock");
        const isLessonDone = pick(H, "isLessonDone");
        const isLessonUnlocked = pick(H, "isLessonUnlocked");
        const courseModuleIsDone = pick(H, "courseModuleIsDone");
        const courseModuleQuizQuestions = pick(H, "courseModuleQuizQuestions");
        const TH = explainThreshold(H);
        const CI = window.CourseIcons || null;
        const hasVideo = !!opts.hasVideo;

        return `
                <div class="mod-lock-bar ${allDone ? 'open' : (unlocked ? 'open' : '')}" style="${allDone ? 'border-color:rgba(94,214,133,.6); background:rgba(94,214,133,.08); color:#8ce0a8;' : ''}">
                    <span style="font-size:15px;">${(CI && CI.forStatus) ? CI.forStatus(allDone ? 'done' : (unlocked ? 'current' : 'locked')) : (allDone ? "✓" : "▣")}</span>
                    <span style="flex:1;">${allDone ? "КУРС ЗАВЕРШЁН // ВСЕ " + total + " МОДУЛЕЙ" : "МОДУЛЬ " + (cur + 1) + " ИЗ " + total + " // ПРОЙДЕНО " + done + " // ПОРОГ " + TH + "%"}</span>
                    <span style="color:${allDone ? '#5ed685' : 'var(--amber)'};">${Math.round((done / total) * 100)}%</span>
                </div>
                <div class="day-progress"><div class="day-progress-fill" style="width:${(done / total) * 100}%; background:${allDone ? '#5ed685' : 'var(--amber)'};"></div></div>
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
                    ${l.img ? `<img class="lesson-img" src="${l.img}" alt="${escHtml(l.title)}">` : ""}
                    ${l.text
                        ? `<div style="color:var(--text); line-height:1.6;">${l.text}</div>`
                        : (l.planDesc ? `<div style="color:var(--text); line-height:1.6;">${escHtml(l.planDesc)}.</div><div style="color:var(--ash); font-size:10px;">Практика. Внизу кнопка «Я ВЫПОЛНИЛ»: сделай шаг по теме модуля и разверни видео${l.tips && l.tips.length ? " и «КАК ПРИМЕНИТЬ»" : ""}.</div>` : "")}
                    ${l.tips ? `<div class="module-sub" style="margin-top:10px;">КАК ПРИМЕНИТЬ</div><ul class="tips-list">${l.tips.map(t => `<li>${t}</li>`).join("")}</ul>` : ""}
                    ${l.practice ? `<div class="module-sub" style="margin-top:10px;">УПРАЖНЕНИЕ</div><div style="color:var(--text); line-height:1.55; border-left:2px solid var(--amber-dim); padding-left:10px;">${l.practice}</div>` : ""}
                    ${(hasVideo || l.videoSearch) ? `<div data-module-slot="${cur}">${videoBlock(l.video, l.videoSearch || l.videoLabel || l.title, l.videoLabel, l.videos)}</div>` : ""}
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
                    ${allDone ? `ПЕРЕЙТИ К ТЕСТУ (${(c.quiz || []).length} ВОПРОСОВ)` : `ТЕСТ ОТКРОЕТСЯ ПОСЛЕ ВСЕХ МОДУЛЕЙ (${done}/${total})`}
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
        const escHtml = pick(H, "escHtml");
        const videoBlock = pick(H, "videoBlock");
        const lessonArt = pick(H, "lessonArt");
        const isDayUnlocked = pick(H, "isDayUnlocked");
        const isDayVideoWatched = pick(H, "isDayVideoWatched");

        return `
                <div class="day-nav">
                    <button class="t-btn" onclick="gotoDay(${day - 1})" ${day <= 1 ? 'style="visibility:hidden;"' : ''}>← ПРЕД.</button>
                    <span class="day-label">ДЕНЬ ${day} / ${c.days.length}</span>
                    <button class="t-btn" onclick="gotoDay(${day + 1})" ${day >= c.days.length ? 'style="visibility:hidden;"' : ''}>СЛЕД. →</button>
                </div>
                <div class="day-progress"><div class="day-progress-fill" style="width:${(doneCount / c.days.length) * 100}%;"></div></div>
                <div style="display:flex; justify-content:space-between; font-size:9px; color:var(--ash); margin-bottom:8px; letter-spacing:0.06em;">
                    <span>ПРОЙДЕНО: <b style="color:var(--amber);">${doneCount} / ${c.days.length}</b></span>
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
                    <img class="lesson-img" src="${lessonArt(d.art || "book", "ДЕНЬ " + d.day, d.en || d.title)}" alt="${d.title}">
                    <div style="color:var(--text); line-height:1.55;">${d.text}</div>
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
                    <div data-video-day="${day}">${(d.video || d.videos || d.videoSearch) ? videoBlock(d.video, d.videoSearch || d.title, d.videoLabel, d.videos, day) : ""}</div>
                    <div style="margin-top:12px;">
                        ${watched
                            ? (day >= c.days.length
                                ? `<button class="t-btn t-btn-amber" style="width:100%;" onclick="renderCourseQuiz()">КУРС ПРОЙДЕН // ПЕРЕЙДИ К ТЕСТУ</button>`
                                : `<button class="t-btn t-btn-amber" style="width:100%;" onclick="gotoDay(${day + 1})">СЛЕДУЮЩИЙ ДЕНЬ →</button>`)
                            : `<button class="t-btn" style="width:100%;" onclick="blockedNextDay(${day})">🔒 СНАЧАЛА ОБЪЯСНИ ТЕМУ ДНЯ</button>`}
                    </div>
                </div>
                <button class="t-btn t-btn-amber" style="width:100%; margin-top:4px;" onclick="renderCourseQuiz()">ПЕРЕЙТИ К ФИНАЛЬНОМУ ТЕСТУ (${(c.quiz || []).length} ВОПРОСОВ)</button>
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
        renderDayLesson: renderDayLesson
    };
})();
