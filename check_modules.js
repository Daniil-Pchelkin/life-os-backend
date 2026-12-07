const fs = require('fs');
const h = fs.readFileSync('C:/Users/Daniil/Games/TelegramProject/life-os-frontend/index.html', 'utf8');
const b = [...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const s = b.reduce((a, c) => a.length > c.length ? a : c);

function grab(re, label) {
  const m = s.match(re);
  if (!m) { console.error('NOT FOUND ' + label); process.exit(2); }
  return m[0];
}

const problems = [];
const check = (name, cond, detail) => {
  if (!cond) problems.push(name + (detail !== undefined ? ': ' + JSON.stringify(detail) : ''));
  else console.log('  ok  ' + name);
};

// --- прогрессия модулей: только функции логики (без функций отрисовки) ---
const progBlock = grab(/function courseProgressOf\(c\)[\s\S]*?\n        function renderCourseLessons/, 'progression')
  .replace(/\n\s*function renderCourseLessons$/, '');

// песочница: state, PILLARS, saveState-заглушки
const sandboxCode = `
const window = { innerWidth: 400, innerHeight: 800 };
const document = { getElementById(){ return { innerHTML: "", style: {}, dataset: {} }; },
                   querySelector(){ return null; }, createElement(){ return { style:{}, dataset:{}, appendChild(){} }; } };
const PILLARS = [{id:'mind'},{id:'body'},{id:'inner_state'},{id:'career'},{id:'connections'}];
const state = { stats:{mind:{xp:0},body:{xp:0},inner_state:{xp:0},career:{xp:0},connections:{xp:0}},
                courseProgress:{}, watchedVideos:{} };
let activeCourse = null;
const savedCount = {n:0};
function saveState(){ savedCount.n++; }
function showToast(t){ savedCount.lastToast = t; }
function playGentleError(){}
function playSoftClick(){}
function playDayUnlock(){}
function burstParticles(){}
function floatXp(){}
function applyLevelChanges(){}
function renderCourseLessons(){}
function renderCourseQuiz(){}
function stopWatchTimer(){}
function isDayVideoWatched(){ return false; }
function schemBlock(){ return ""; }
function videoBlock(){ return ""; }
function escHtml(s){ return String(s == null ? "" : s); }
/* Настоящие функции проверки модуля: без них completeModule() ветвится
   по вопросам и сам модуль не засчитывается. Для проверки прогрессии
   считаем, что вопросов нет (их проверяет check_course_content.py). */
function courseModuleStrict(c, idx){ return true; }
function courseModuleQuizQuestions(c, n){ return []; }
function courseModuleQuizCount(c){ return Array.isArray(c && c.moduleQuiz) ? c.moduleQuiz.length : 0; }
function courseModuleMarkQuizDone(c, idx){}
function courseExplainAvailable(){
  try { if (typeof window !== "undefined" && window.ExplainModule && typeof window.ExplainModule.render === "function") return true; } catch (e) {}
  return typeof ExplainModule !== "undefined" && ExplainModule && typeof ExplainModule.render === "function";
}
function moduleExplainNext(idx, fromTimer){ applyModuleCompletion(activeCourse, Number(idx) || 0, !!fromTimer); }
${progBlock}
return { getState:()=>state, setCourse:(c)=>{activeCourse=c;}, savedCount,
         courseProgressOf, isLessonDone, isLessonUnlocked, firstOpenLesson,
         completeModule, gotoModule, courseDoneCount, courseAllDone };
`;
const sb = new Function(sandboxCode)();

console.log('\n[прогрессия модулей]');
const course = { id: 'c_test', pillar: 'mind', xp: 400, lessons: [{}, {}, {}, {}] };
sb.setCourse(course);

check('первый модуль открыт', sb.isLessonUnlocked(course, 0) === true);
check('второй модуль закрыт в начале', sb.isLessonUnlocked(course, 1) === false);
check('все модули закрыты кроме первого', sb.isLessonUnlocked(course, 2) === false && sb.isLessonUnlocked(course, 3) === false);
check('firstOpenLesson = 0', sb.firstOpenLesson(course) === 0);

// попытка пройти закрытый модуль — должна быть отклонена
sb.completeModule(2);
check('нельзя пройти закрытый модуль', sb.courseDoneCount(course) === 0);
check('было предупреждение', /ЗАКРЫТ/.test(sb.savedCount.lastToast || ''));

// проходим по порядку
sb.completeModule(0);
check('после 1 модуля пройден 1', sb.courseDoneCount(course) === 1);
check('открылся второй модуль', sb.isLessonUnlocked(course, 1) === true);
check('третий ещё закрыт', sb.isLessonUnlocked(course, 2) === false);

sb.completeModule(1);
sb.completeModule(2);
sb.completeModule(3);
check('все 4 пройдены', sb.courseDoneCount(course) === 4);
check('courseAllDone = true', sb.courseAllDone(course) === true);

// повторное прохождение не должно дублировать
const before = sb.courseDoneCount(course);
sb.completeModule(3);
check('повтор не дублирует модуль', sb.courseDoneCount(course) === before);

// XP начисляется только за новые модули
const xpAfterAll = sb.getState().stats.mind.xp;
sb.completeModule(0);
check('повтор не начисляет XP', sb.getState().stats.mind.xp === xpAfterAll, sb.getState().stats.mind.xp);
check('XP начислен', xpAfterAll === 400, xpAfterAll);

// --- мусор в courseProgress не открывает курсы ---
console.log('\n[защита от подделанного прогресса]');
sb.getState().courseProgress['c_test'] = { done: [99, -1, 'x', 2.5], cur: -5 };
const p = sb.courseProgressOf(course);
check('индекс 99 вне диапазона отброшен', p.done.indexOf(99) === -1, p.done);
check('отрицательный отброшен', p.done.indexOf(-1) === -1, p.done);
check('строка отброшена', p.done.indexOf('x') === -1, p.done);
check('дробное отброшено', p.done.indexOf(2.5) === -1, p.done);
check('cur приведён в диапазон', p.cur >= 0 && p.cur < course.lessons.length, p.cur);
check('мусорный прогресс не открыл модуль 3', sb.isLessonUnlocked(course, 3) === false);

// --- таймер ---
console.log('\n[таймер просмотра]');
const timerBlock = grab(/const WATCH_DEFAULT_SEC = 45;[\s\S]*?\n        function finishLessonManual\(\)[\s\S]*?\n        \}/, 'timer');

check('таймер по умолчанию 45 сек', /WATCH_DEFAULT_SEC\s*=\s*45/.test(timerBlock));
check('длительность делится на 2', /full\s*\/\s*2/.test(timerBlock));
check('минимум 15 секунд', /Math\.max\(15,\s*Math\.round/.test(timerBlock));
check('есть пропуск таймера', /finishWatchTimer/.test(timerBlock));
check('по завершении вызывает callback', /if \(typeof cb === "function"\) cb\(\);/.test(timerBlock));

// --- видео НЕ уводит в YouTube ---
console.log('\n[видео не уводит в YouTube]');
const cardBlock = grab(/function videoCard\(videoId, searchQ, label, dayNum, isGameRequired\)[\s\S]*?\r?\n        \}\r?\n/, 'videoCard');
const loadBlock = grab(/function loadVideo\(el\)[\s\S]*?\r?\n        \}\r?\n/, 'loadVideo');
check('в видео-карточке нет target="_blank"', !/target="_blank"/.test(cardBlock));
check('в видео-карточке нет youtube.com/watch', !/youtube\.com\/watch/.test(cardBlock));
check('в загрузчике нет target="_blank"', !/target="_blank"/.test(loadBlock));
check('в загрузчике нет ссылки на watch', !/youtube\.com\/watch/.test(loadBlock));
check('плеер встраивается iframe embed', /youtube-nocookie\.com\/embed/.test(loadBlock));
check('нет sandbox у iframe', !/sandbox=/.test(loadBlock));
// referrerpolicy проверяем в самом iframe, а не в комментариях
const iframeAttr = (loadBlock.match(/referrerpolicy="[^"]*"/) || [''])[0];
check('есть referrerpolicy', iframeAttr.length > 0, iframeAttr);
check('referrerpolicy не no-referrer', iframeAttr.indexOf('no-referrer') === -1, iframeAttr);
check('есть фолбэк без видео', /finishLessonManual/.test(loadBlock));

// --- прогресс сохраняется и на сервере ---
console.log('\n[синхронизация прогресса]');
check('courseProgress в DEFAULT_STATE', /courseProgress:\s*\{\}/.test(s));
check('courseProgress сбрасывается', /base\.courseProgress = \{\}/.test(s));
const loadBlockState = grab(/function loadState\(\)[\s\S]*?\r?\n        \}\r?\n\r?\n        function saveState/, 'loadState');
check('loadState читает courseProgress', /parsed\.courseProgress/.test(loadBlockState));
check('ключи курсов валидируются', /\[\^a-z\]|\[a-z\]\[a-z0-9_\]|a-z0-9_/.test(loadBlockState));

console.log('\n' + '-'.repeat(50));
if (problems.length) {
  console.log('ПРОБЛЕМЫ (' + problems.length + '):');
  problems.forEach(p => console.log('  - ' + p));
  process.exit(1);
}
console.log('ЛОГИКА МОДУЛЕЙ, ТАЙМЕРА И ВИДЕО КОРРЕКТНА');
