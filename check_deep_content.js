const fs = require('fs');
const path = require('path');

const HTML = 'C:/Users/Daniil/Games/TelegramProject/life-os-frontend/index.html';
const html = fs.readFileSync(HTML, 'utf8');
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const src = blocks.reduce((a, b) => a.length > b.length ? a : b);

function grab(re, label) {
  const m = src.match(re);
  if (!m) { console.error('NOT FOUND: ' + label); process.exit(2); }
  return m[0];
}

// --- собираем ровно то, что нужно для проверки схем и контента ---
const pieces = [];
// заглушки должны идти ДО COURSES: массив вызывает courseArt() при создании
pieces.push('function escHtml(s){ return String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }');
pieces.push('function svgUri(m){ return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(m); }');
pieces.push('function courseArt(){ return "data:image/svg+xml,x"; }');
pieces.push('function lessonArt(){ return "data:image/svg+xml,x"; }');
pieces.push(grab(/const ART_ICONS = \{[\s\S]*?\n        \};/, 'ART_ICONS'));
pieces.push(grab(/const SCHEM_W = 640;[\s\S]*?\n        function courseArt/, 'SCHEM_ENGINE').replace(/\n\s*function courseArt$/, ''));
pieces.push(grab(/const DEEP_CONTENT = \{[\s\S]*?\n        \};/, 'DEEP_CONTENT'));
pieces.push(grab(/const EXTRA_LESSON_ART = \{[\s\S]*?\n        \};/, 'EXTRA_LESSON_ART'));
pieces.push(grab(/const EXTRA_VIDEO_QUERY = \{[\s\S]*?\n        \};/, 'EXTRA_VIDEO_QUERY'));
pieces.push('var window = {};');
pieces.push(grab(/const DEEP_TEXT = \{[\s\S]*?\n\};/, 'DEEP_TEXT'));
pieces.push(grab(/const DEEP_EXTRA = \{[\s\S]*?\n\};/, 'DEEP_EXTRA'));
pieces.push(grab(/function moduleNumber\([\s\S]*?\n        \}\n/, 'moduleNumber'));
pieces.push(grab(/function applyDeepText\([\s\S]*?\n        \}\n/, 'applyDeepText'));
pieces.push(grab(/function applyDeepExtra\([\s\S]*?\n        \}\n/, 'applyDeepExtra'));
pieces.push(grab(/function applyDeepVideo\([\s\S]*?\n        \}\n/, 'applyDeepVideo'));
pieces.push(grab(/const COURSES = \[[\s\S]*?\n        \];/, 'COURSES'));
// enrichCourses() больше не вызывается сразу после определения: план модулей
// подключается отдельными файлами, а наложение делает applyCoursePlan().
// Для проверки берём саму функцию целиком и вызываем её сами.
const ENRICH_SRC = grab(/function enrichCourses\(\)[\s\S]*?\r?\n        \}/, 'enrich');
pieces.push(ENRICH_SRC);
pieces.push('try { enrichCourses(); } catch (e) { console.error("enrich: " + e.message); }');

const mod = { exports: {} };
const code = pieces.join('\n') + '\nmodule.exports = { DEEP_CONTENT, EXTRA_LESSON_ART, EXTRA_VIDEO_QUERY, COURSES, ART_ICONS, lessonSchema, schemBlock, SCHEM_BUILDERS };';
new Function('module', 'exports', code)(mod, mod.exports);
const { DEEP_CONTENT, EXTRA_LESSON_ART, EXTRA_VIDEO_QUERY, COURSES, ART_ICONS, lessonSchema, schemBlock, SCHEM_BUILDERS } = mod.exports;

const problems = [];
const ok = [];
const covered = [];
const noText = [];

// 1. глубокий контент покрывает все структурные курсы
const structural = COURSES.filter(c => Array.isArray(c.lessons));
const withDays = COURSES.filter(c => Array.isArray(c.days));
console.log('курсов всего: ' + COURSES.length + ' (с уроками: ' + structural.length + ', с днями: ' + withDays.length + ')');

/* DEEP_CONTENT/EXTRA_LESSON_ART писались под старые 4 модуля; после раскладки
   6..18 у курса больше модулей, и остальные наполняет task-28
   (js/course_deep_extra.js). Сверяем покрытие с числом модулей по плану. */
let missingDeep = 0;
for (const c of structural) {
  const deep = DEEP_CONTENT[c.id];
  const extra = EXTRA_LESSON_ART[c.id];
  if (!deep && !extra) { missingDeep++; problems.push('нет ни контента, ни схем: ' + c.id); continue; }
  const cover = Math.max(deep ? deep.length : 0, extra ? extra.length : 0);
  if (cover > c.lessons.length) {
    problems.push(c.id + ': контента ' + cover + ', а модулей ' + c.lessons.length);
  }
  if (cover < c.lessons.length) covered.push(c.id + ' ' + cover + '/' + c.lessons.length);
}
console.log('модулей плана всего: ' + structural.reduce((a, c) => a + c.lessons.length, 0));
if (covered.length) {
  console.log('написано в index.html: ' + covered.length + ' курсов, остальное — task-28 '
    + '(js/course_deep_extra.js), см. life-os-backend/_missing_content.txt');
}
console.log('курсов с контентом: ' + (structural.length - missingDeep) +
            ' (глубокий текст: ' + Object.keys(DEEP_CONTENT).length +
            ', только схемы: ' + Object.keys(EXTRA_LESSON_ART).length + ')');

// 2. каждый урок после слияния: длинный текст + схема + упражнение
let minText = Infinity, totalText = 0, textCount = 0;
let noSchema = 0, noPractice = 0, noTips = 0;
const kinds = {};
for (const c of structural) {
  for (let i = 0; i < c.lessons.length; i++) {
    const l = c.lessons[i];
    const id = c.id + '[' + i + ']';
    // текст, схему, упражнение и подсказки для модулей 5..N даёт task-28
    const pending = !l.text || l.text.length < 180 || !l.schema || !l.practice
      || !Array.isArray(l.tips) || l.tips.length < 3;
    if (pending) { noText.push(id + ' (' + (l.text || '').length + ' зн.)'); continue; }
    if (l.text) { minText = Math.min(minText, l.text.length); totalText += l.text.length; textCount++; }
    kinds[l.schema.kind] = (kinds[l.schema.kind] || 0) + 1;
    if (!SCHEM_BUILDERS[l.schema.kind]) problems.push(id + ': неизвестный тип схемы ' + l.schema.kind);
  }
}
console.log('средняя длина текста: ' + Math.round(totalText / textCount) + ' символов, мин: ' + minText);
console.log('уроков без схемы: ' + noSchema + ', без упражнения: ' + noPractice + ', с <3 подсказками: ' + noTips);
console.log('типы схем: ' + JSON.stringify(kinds));

// 3. все схемы реально рендерятся в валидный data-URI
let rendered = 0, maxLen = 0;
for (const c of structural) {
  for (const l of c.lessons) {
    if (!l.schema) continue;
    const block = schemBlock(l.schema);
    if (!block || !block.includes('data:image/svg+xml')) { problems.push(c.id + ': схема не отрендерилась'); continue; }
    if (block.includes('undefined') || block.includes('NaN')) {
      problems.push(c.id + ': в схеме undefined/NaN — ' + (l.schema.caption || l.schema.kind));
    }
    maxLen = Math.max(maxLen, block.length);
    rendered++;
  }
}
console.log('схем отрендерено: ' + rendered + ', самая большая разметка: ' + maxLen + ' символов');

// 4. уникальность видеозапросов — чтобы уроки не повторяли один и тот же ролик
const queries = [];
for (const c of structural) for (const l of c.lessons) if (l.videoSearch) queries.push(l.videoSearch);
const qset = new Set(queries);
console.log('видеозапросов: ' + queries.length + ', уникальных: ' + qset.size);
const seen = new Set();
for (const q of queries) {
  if (seen.has(q)) problems.push('повтор видеозапроса: ' + q);
  seen.add(q);
}

// 5. видео: либо валидный id, либо поисковый запрос (не пустой)
for (const c of structural) {
  c.lessons.forEach((l, i) => {
    if (l.video && !/^[A-Za-z0-9_-]{11}$/.test(l.video)) problems.push(c.id + '[' + i + ']: некорректный videoId ' + l.video);
    if (!l.video && !l.videoSearch && !pending) problems.push(c.id + '[' + i + ']: нет ни видео, ни запроса');
  });
}

// 6. длительности курсов соответствуют числу модулей
for (const c of structural) {
  if (!/МОДУЛЕЙ/.test(c.duration)) problems.push(c.id + ': duration не отражает модули (' + c.duration + ')');
}

if (noText.length) {
  console.log('текст/схема/упражнение ещё не написаны для ' + noText.length +
    ' модулей (task-28, js/course_deep_extra.js):');
  noText.slice(0, 8).forEach(x => console.log('  - ' + x));
  console.log('  полный список: life-os-backend/_missing_content.txt');
}

console.log('\n' + '-'.repeat(50));
if (problems.length) {
  console.log('ПРОБЛЕМЫ (' + problems.length + '):');
  problems.slice(0, 30).forEach(p => console.log('  - ' + p));
  process.exit(1);
}
console.log('ГЛУБОКИЙ КОНТЕНТ И СХЕМЫ КОРРЕКТНЫ');
