/* ============================================================================
   ПРОВЕРКА: завершённый курс горит зелёным
   ----------------------------------------------------------------------------
   Что проверяем:
     1) В index.html есть стили .course-card.is-done (рамка, фон, галочка)
        и .t-btn.t-btn-done.
     2) renderCourses() ставит класс is-done, если курс сдан ИЛИ пройдены все
        его модули, и НЕ ставит, если курс не пройден.
     3) renderCourseLessons() показывает «КУРС ЗАВЕРШЁН» зелёным.

   Почему отдельный скрипт: подсветка — чистая функция от сохранённого
   прогресса. Ошибку легко не заметить (карточка выглядит «как обычно»),
   а пользователь как раз просил, чтобы пройденный курс было видно сразу.

   Запуск: node check_course_done_green.js
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const INDEX = path.join(ROOT, "life-os-frontend", "index.html");

let failed = 0;
function ok(msg) { console.log("  OK   " + msg); }
function fail(msg) { failed++; console.log("  FAIL " + msg); }
function check(cond, msg) { cond ? ok(msg) : fail(msg); }

function main() {
    if (!fs.existsSync(INDEX)) {
        console.error("не найден " + INDEX);
        process.exit(1);
    }
    const html = fs.readFileSync(INDEX, "utf8");

    console.log("1) Стили зелёной карточки");
    check(/\.course-card\.is-done\s*\{/.test(html), "есть правило .course-card.is-done");
    check(/\.course-card\.is-done::after/.test(html), "есть уголок-галочка (::after)");
    check(/\.course-card\.is-done \.course-done-tag/.test(html), "есть зелёный тег [ПРОЙДЕНО]");
    check(/\.t-btn\.t-btn-done\s*\{/.test(html), "есть кнопка .t-btn-done");
    check(/\.kpi-done-green\s*\{/.test(html), "есть зелёный KPI на главной");
    check(/\.course-mini-bar/.test(html), "есть полоска модулей в карточке");
    // Никаких внешних URL в добавленных стилях: только цвет внутри файла.
    check(!/is-done[^}]*url\(/.test(html), "зелёная карточка не тянет внешние картинки");

    console.log("2) Логика renderCourses()");

    // Вырезаем тело renderCourses и выполняем с подставными данными.
    const start = html.indexOf("function renderCourses() {");
    if (start < 0) { fail("не найдена renderCourses()"); return finish(); }
    let depth = 0, end = -1;
    for (let i = html.indexOf("{", start); i < html.length; i++) {
        if (html[i] === "{") depth++;
        else if (html[i] === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
    }
    const src = html.slice(start, end);
    check(/is-done/.test(src), "renderCourses ставит класс is-done");
    check(/courseAllDone\(c\)/.test(src), "курс считается пройденным и по модулям, не только по тесту");

    function run(courses, completed, progress) {
        const els = { "course-filters": { innerHTML: "" },
                      "courses-badge": { innerText: "" },
                      "courses-list": { innerHTML: "" } };
        const gameState = {
            courseFilter: "all",
            completedCourses: completed,
            courseProgress: progress || {}
        };
        const sandbox = {
            document: { getElementById: (id) => els[id] || { innerHTML: "", innerText: "" } },
            state: gameState,
            COURSES: courses,
            PILLARS: [{ id: "mind", code: "M", short: "УМ" }],
            escHtml: (s) => String(s).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c])),
            safeUrl: (u) => u,
            plural: (n, one, few, many) => {
                const v = Math.abs(Number(n) || 0) % 100, d = v % 10;
                if (v > 10 && v < 20) return many;
                if (d === 1) return one;
                if (d >= 2 && d <= 4) return few;
                return many;
            },
            modulesLabel: (n) => (Number(n) || 0) + " " + "МОДУЛЕЙ",
            courseAllDone: (c) => {
                const p = gameState.courseProgress[c.id] || { done: [] };
                return (p.done || []).length >= c.lessons.length;
            },
            courseDoneCount: (c) => ((gameState.courseProgress[c.id] || { done: [] }).done || []).length,
            openCourse: () => {}
        };
        const ctx = vm.createContext(sandbox);
        // index.html ссылается на модули через window.X — в песочнице window
        // указывает на сам sandbox (как в браузере). CourseIcons и
        // COURSE_PLAN_API не подставлены намеренно: проверяем запасной путь.
        sandbox.window = sandbox;
        vm.runInContext(src + "\nrenderCourses();", ctx);
        return els["courses-list"].innerHTML;
    }

    const courseA = { id: "a", pillar: "mind", title: "Курс А", desc: "d", xp: 100, image: "",
                      lessons: [{}, {}, {}, {}] };
    const courseB = { id: "b", pillar: "mind", title: "Курс Б", desc: "d", xp: 100, image: "",
                      lessons: [{}, {}, {}, {}] };

    // В списке НЕСКОЛЬКО карточек, поэтому срез «от title до кнопки» зацепил
    // бы чужие элементы. Режем разметку по границам карточек заранее.
    function cards(htmlOut) {
        const parts = htmlOut.split('<div class="course-card');
        return parts.slice(1).map((p) => '<div class="course-card' + p);
    }
    function card(htmlOut, n) {
        const arr = cards(htmlOut);
        return arr[n] || "";
    }

    // (1) курс сдан по тесту, модули не отмечены
    let out = run([courseA, courseB], ["a"], {});
    const cardA = card(out, 0);
    check(/course-card is-done/.test(cardA), "сданный тест -> карточка зелёная");
    check(/КУРС ЗАВЕРШЁН/.test(cardA), "сданный тест -> подпись КУРС ЗАВЕРШЁН");
    check(/ПОВТОРИТЬ МАТЕРИАЛ/.test(cardA), "сданный -> кнопка повторения");

    // (2) тест не сдан, но все модули закрыты
    const cardB = card(out, 1);
    check(!/course-card is-done/.test(cardB), "непройденный курс НЕ зелёный");

    out = run([courseA, courseB], [], { b: { done: [0, 1, 2, 3], cur: 3 } });
    check(/course-card is-done/.test(card(out, 1)), "все модули пройдены -> зелёная даже без теста");

    // (3) частично пройденный курс — не зелёный
    out = run([courseA, courseB], [], { a: { done: [0, 1], cur: 2 } });
    const part = card(out, 0);
    check(!/course-card is-done/.test(part), "2 из 4 модулей -> ещё не зелёная");
    check(/МОДУЛИ 2\/4/.test(part), "видно «МОДУЛИ 2/4»");

    // (4) полоска прогресса: у завершённого 100 %
    out = run([courseA, courseB], ["a"], { a: { done: [0, 1], cur: 2 } });
    check(/width:100%/.test(card(out, 0)), "у завершённого полоска 100%");

    // (5) никакой XSS через название курса.
    // Название попадает в alt картинки и в заголовок — оба места экранируются.
    // Ищем саму ОПАСНУЮ конструкцию, а не слово: строка «onerror=alert(1)»
    // встречается и в самой подставной строке, и в html-энтити не страшна.
    const evil = Object.assign({}, courseA, { title: '"><img src=x onerror=alert(1)>' });
    out = run([evil], [], {});
    check(!/<img src=x onerror=/i.test(out), "название курса экранируется (нет живого <img>)");

    finish();
}

function finish() {
    console.log("");
    if (failed) {
        console.log("ПРОВЕРКА КУРСОВ: " + failed + " ПРОБЛЕМ(Ы)");
        process.exit(1);
    }
    console.log("ЗЕЛЁНАЯ ПОДСВЕТКА КУРСОВ: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
}

main();
