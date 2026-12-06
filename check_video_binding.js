const fs = require('fs');
const h = fs.readFileSync('C:/Users/Daniil/Games/TelegramProject/life-os-frontend/index.html', 'utf8');
const b = [...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const s = b.reduce((a, c) => a.length > c.length ? a : c);

function grab(re, label) {
  const m = s.match(re);
  if (!m) { console.error('NOT FOUND ' + label); process.exit(2); }
  return m[0];
}

const body = 'function courseArt(){return "";}\nfunction lessonArt(){return "";}\nvar window={};\n' +
  grab(/const DEEP_CONTENT = \{[\s\S]*?\r?\n        \};/, 'DEEP') + '\n' +
  grab(/const EXTRA_LESSON_ART = \{[\s\S]*?\r?\n        \};/, 'EXTRA') + '\n' +
  grab(/const EXTRA_VIDEO_QUERY = \{[\s\S]*?\r?\n        \};/, 'EXTRAQ') + '\n' +
  grab(/const COURSES = \[[\s\S]*?\r?\n        \];/, 'COURSES') + '\n' +
  grab(/const DEEP_TEXT = \{[\s\S]*?\r?\n\};/, 'DEEPTEXT') + '\n' +
  grab(/const DEEP_EXTRA = \{[\s\S]*?\r?\n\};/, 'DEEPEXTRA') + '\n' +
  grab(/function moduleNumber\([\s\S]*?\r?\n        \}\r?\n/, 'moduleNumber') + '\n' +
  grab(/function applyDeepText\([\s\S]*?\r?\n        \}\r?\n/, 'applyDeepText') + '\n' +
  grab(/function applyDeepExtra\([\s\S]*?\r?\n        \}\r?\n/, 'applyDeepExtra') + '\n' +
  grab(/function applyDeepVideo\([\s\S]*?\r?\n        \}\r?\n/, 'applyDeepVideo') + '\n' +
  // enrichCourses() вызывает applyCoursePlan() уже после загрузки плана,
  // поэтому берём саму функцию и вызываем её сами
  grab(/function enrichCourses\(\)[\s\S]*?\r?\n        \}/, 'enrich') + '\n' +
  'try { enrichCourses(); } catch (e) { console.error("enrich: " + e.message); }' +
  '\nmodule.exports={COURSES};';
const mod = { exports: {} };
new Function('module', body)(mod);
const C = mod.exports.COURSES;

const problems = [];
const check = (n, c, d) => { if (!c) problems.push(n + (d !== undefined ? ': ' + JSON.stringify(d) : '')); };

// после слияния у урока должен появиться videoId
let withId = 0, withoutId = 0, withQuery = 0, neither = 0;
const allIds = [];
for (const c of C) {
  if (!Array.isArray(c.lessons)) continue;
  for (const l of c.lessons) {
    if (l.video) {
      withId++;
      allIds.push(l.video);
      if (!/^[A-Za-z0-9_-]{11}$/.test(l.video)) problems.push(c.id + ': битый id ' + l.video);
    } else if (l.videoSearch) {
      withoutId++;
      withQuery++;
    } else {
      neither++;
      problems.push(c.id + ': нет ни видео, ни запроса — ' + l.title);
    }
  }
}
check('уроков с готовым видео', withId > 0, withId);
check('нет уроков без видео и без запроса', neither === 0, neither);
check('нет повторяющихся videoId', new Set(allIds).size === allIds.length,
      { total: allIds.length, unique: new Set(allIds).size });

console.log('уроков с готовым videoId : ' + withId);
console.log('уроков с поисковым запросом: ' + withoutId);
console.log('уникальных videoId        : ' + new Set(allIds).size + ' из ' + allIds.length);

console.log('\n' + '-'.repeat(50));
if (problems.length) {
  console.log('ПРОБЛЕМЫ (' + problems.length + '):');
  problems.slice(0, 20).forEach(p => console.log('  - ' + p));
  process.exit(1);
}
console.log('ВИДЕО ПРИВЯЗАНЫ К УРОКАМ КОРРЕКТНО');
