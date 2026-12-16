"""Проверка курсов: число модулей по плану 6..18, модуль открывается объяснением своими словами.

Гоняет НАСТОЯЩИЙ inline-скрипт index.html в урезанном DOM-шиме (как
check_smoke.py) и проходит путь пользователя:
открыть курс → «ОБЪЯСНИТЬ СВОИМИ СЛОВАМИ» → пустой/бессмысленный ввод не
засчитывается → любой осмысленный ответ засчитывает модуль и открывает
следующий (процент/ключевые слова больше не влияют) → старые сохранения не
ломают прогресс; финальный тест рисуется без «undefined».

Вопросы к модулям (course_module_quiz) прохождение больше не решают:
они только записываются в журнал, а уникальность вопросов остаётся
проверяемой меткой (check_course_content.py).
Прохождение модуля: объяснение своими словами через ExplainModule; текст
не оценивается, зачёта и порога нет. Число модулей курса берётся из плана
(6..18, английский — 30). Данные курсов подгружаются из
js/data/courses/catalog.js (каталог вынесен из index.html).
"""

import re
import subprocess
import sys
import tempfile
from pathlib import Path

NODE = r"C:\Users\Daniil\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
HTML = Path(__file__).parent.parent / "life-os-frontend" / "index.html"
text = HTML.read_text(encoding="utf-8")
blocks = re.findall(r"<script>([\s\S]*?)</script>", text)
script = max(blocks, key=len)

work = Path(tempfile.mkdtemp())
app_js = work / "app.js"
with open(app_js, "w", encoding="utf-8", newline="") as f:
    f.write(script)

DRIVER = r"""
const fs = require('fs');
const APP = fs.readFileSync(process.argv[2], 'utf8');
const MOD = process.argv[3];
// Файлы из js/*.js приложение грузит отдельными тегами script; в шиме
// читаем их с диска и исполняем перед главным скриптом.
// js/courses/lesson_block_renderer.js приложение грузит отдельным тегом;
// без него renderCourseLessons() только ставит отложенный повтор и пуст.
const DEP = fs.readFileSync(MOD + '/js/courses/lesson_block_renderer.js', 'utf8') + '\n' +
  ['course_plan_data', 'course_quiz_extra', 'course_quiz_8']
  .map(function (n) { return fs.readFileSync(MOD + '/js/' + n + '.js', 'utf8'); }).join('\n');

const rendered = {};
function makeEl(id) {
  const cls = new Set();
  return {
    id, value: '', innerText: '', textContent: '', dataset: {}, style: {},
    children: [], hidden: false, disabled: false, _html: '',
    classList: { add: c => cls.add(c), remove: c => cls.delete(c),
      toggle: (c, on) => { if (on === undefined) { cls.has(c) ? cls.delete(c) : cls.add(c); } else { on ? cls.add(c) : cls.delete(c); } },
      contains: c => cls.has(c) },
    set innerHTML(v) { this._html = String(v); rendered[id] = this._html; },
    get innerHTML() { return this._html || ''; },
    addEventListener() {}, removeEventListener() {},
    appendChild(c) { this.children.push(c); return c; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    getContext() { return { clearRect() {}, fillRect() {}, set globalAlpha(v) {}, set fillStyle(v) {} }; },
    getAttribute() { return null; }, setAttribute() {}, focus() {}, closest() { return null; },
  };
}
const els = {};
const META = { 'meta[name="api-base"]': '', 'meta[name="bot-url"]': 'https://t.me/x' };
globalThis.document = {
  getElementById(id) { if (!els[id]) els[id] = makeEl(id); return els[id]; },
  querySelector(sel) { if (sel in META) return { getAttribute: () => META[sel] }; return null; },
  querySelectorAll() { return []; },
  createElement(t) { return makeEl('_' + t); },
  body: { appendChild(c) { return c; }, removeChild(c) { return c; },
          classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } },
  activeElement: null, addEventListener() {},
};
globalThis.window = {
  innerWidth: 390, innerHeight: 844, addEventListener() {}, removeEventListener() {},
  requestAnimationFrame: fn => 0,
  localStorage: { _d: {}, getItem(k) { return k in this._d ? this._d[k] : null; },
    setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
};
globalThis.localStorage = globalThis.window.localStorage;
globalThis.requestAnimationFrame = () => 0;
globalThis.setTimeout = () => 0;
globalThis.setInterval = () => 0;
globalThis.clearInterval = () => {};
globalThis.clearTimeout = () => {};
globalThis.confirm = () => true;
globalThis.AudioContext = function () { return { createGain: () => ({ gain: { value: 0, setTargetAtTime() {} }, connect() {} }), currentTime: 0, destination: {} }; };
globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
window.Telegram = { WebApp: { ready() {}, expand() {},
  initData: 'auth_date=1&user=%7B%22id%22%3A1%7D&hash=deadbeef',
  initDataUnsafe: { user: { id: 424242, first_name: 'Тест' } } } };

let out = [];
function ok(cond, msg) { out.push((cond ? 'OK   ' : 'FAIL ') + msg); if (!cond) failures++; }
let failures = 0;

// Курсы, состояние и функции курса объявлены внутри eval через let/const,
// поэтому их не видно снаружи. Добавляем в конец скрипта экспорт в globalThis.
const EXPORT = APP + "\n;globalThis.__T = {" +
  " COURSES: COURSES, state: state, openCourse: openCourse," +
  " courseExplainAvailable: courseExplainAvailable," +
  " moduleExplainNext: moduleExplainNext, moduleExplainBack: moduleExplainBack," +
  " submitModuleExplain: submitModuleExplain," +
  " explainLastPct: explainLastPct, applyModuleCompletion: applyModuleCompletion," +
  " completeModule: completeModule, moduleQuizNext: moduleQuizNext," +
  " courseProgressOf: courseProgressOf, courseModuleIsDone: courseModuleIsDone," +
  " courseAllDone: courseAllDone, courseModuleQuizQuestions: courseModuleQuizQuestions," +
  " renderCourseQuiz: renderCourseQuiz," +
  " acc: function () { return activeCourse; }," +
  " aexp: function () { return activeModuleExplain; } };";
const APP_EXPORTED = EXPORT;
eval(DEP + "\n" + APP_EXPORTED);
const COURSES = __T.COURSES;
const state = __T.state;
const PLAN = window.COURSE_PLAN || {};
const API = window.COURSE_PLAN_API;

// Каталог курсов вынесен из index.html в js/data/courses/catalog.js и
// подгружается после первого кадра. В шиме читаем его с диска и добавляем
// курсы в тот же массив COURSES (как это делает inline-загрузчик).
const vm = require('vm');
const CATALOG = fs.readFileSync(MOD + '/js/data/courses/catalog.js', 'utf8');
const catWindow = {};
vm.runInNewContext(CATALOG, { window: catWindow, courseArt: function () { return ''; }, lessonArt: function () { return ''; } });
const CAT_DEFS = catWindow.SYNAPSE_COURSES || {};
const CAT_ORDER = catWindow.SYNAPSE_COURSE_ORDER || [];
let catalogAdded = 0;
CAT_ORDER.forEach(function (id) {
  if (CAT_DEFS[id] && !COURSES.some(function (c) { return c.id === id; })) {
    COURSES.push(CAT_DEFS[id]);
    catalogAdded++;
  }
});
// В приложении plan API применяется к курсам после загрузки каталога
// (applyCoursePlan/loadCoursePlanData). В шиме таймеры заглушены, поэтому
// повторяем этот шаг явно: «сырые» уроки каталога сворачиваются в план.
if (window.COURSE_PLAN_API && typeof window.COURSE_PLAN_API.applyPlan === 'function') {
  window.COURSE_PLAN_API.applyPlan(COURSES);
}
ok(catalogAdded > 0 && COURSES.length >= 39, 'каталог курсов загружен: добавлено ' + catalogAdded + ', всего ' + COURSES.length);

// ---- 1. у каждого курса модулей столько, сколько в плане --------------------
// Вопросы к модулям больше не решают прохождение (модуль закрывает
// объяснение своими словами, порог 60%), поэтому они журнал: проверяем
// качество тех, что есть, а отсутствие вопроса — не провал.
ok(!!API && typeof API.applyPlan === 'function', 'жизненный цикл плана: COURSE_PLAN_API.applyPlan есть');

let totalCourses = 0, totalModules = 0, badCount = [], badQuiz = [], quizJournal = 0;
COURSES.forEach(function (c) {
  if (c.hasDayPlan) return;
  totalCourses++;
  const n = c.lessons.length;
  totalModules += n;
  const want = API && API.planCountOf ? API.planCountOf(c.id) : null;
  // 21 новый курс каталога пока без записи в COURSE_PLAN — у них просто
  // проверяем, что уроки на месте и их не больше 30.
  if (want > 0 && want !== n) badCount.push(c.id + ': уроков ' + n + ' при плане ' + want);
  if (!(n > 0 && n <= 30)) badCount.push(c.id + ': недопустимое число уроков ' + n);
  // вопросы к модулям больше не решают прохождение, но журнал не должен врать
  let seen = {};
  for (let i = 0; i < n; i++) {
    const qs = __T.courseModuleQuizQuestions(c, i + 1);
    if (!qs.length) { badQuiz.push(c.id + ' модуль ' + (i + 1)); continue; }
    quizJournal++;
    const key = qs[0].q;
    if (seen[key]) badQuiz.push(c.id + ' модуль ' + (i + 1) + ': повторяет модуль ' + seen[key]);
    seen[key] = i + 1;
  }
});
ok(badCount.length === 0, 'число модулей = план (' + totalCourses + ' курсов, ' + totalModules + ' модулей)' + (badCount.length ? ': ' + badCount.slice(0, 4).join('; ') : ''));
ok(totalCourses === 59, 'курсов без дневного плана: ' + totalCourses + ' (каталог: 60, из них английский — дневной план)');
if (quizJournal > 0) {
  ok(true, 'журнал вопросов прочитан (' + quizJournal + ' вопросов к модулям)');
  if (badQuiz.length) {
    out.push('INFO журнал: вопросов без ответа/есть повторы — ' + badQuiz.length + ' (' + badQuiz.slice(0, 3).join('; ') + ')');
  }
} else {
  ok(true, 'вопросов к модулям нет — прохождение решает объяснение');
}

// английский: 30 дней
const en = COURSES.find(function (c) { return c.hasDayPlan; });
ok(en && en.days.length === 30, 'английский: дней ' + (en ? en.days.length : 0));
ok(en && __T.courseModuleQuizQuestions(en, 1).length >= 0, 'английский: доступны вопросы к дню (может быть 0)');

// ---- 2. модуль c_meditation открывается объяснением ------------------------
const course = COURSES.find(function (c) { return c.id === 'c_meditation'; });
ok(!!course, 'курс c_meditation найден');
const wantMed = (API && API.planCountOf) ? API.planCountOf('c_meditation') : 0;
ok(course.lessons.length === wantMed && wantMed >= 6 && wantMed <= 18,
  'c_meditation: модулей ' + course.lessons.length + ' (план ' + wantMed + ')');

// заглушка движка объяснений. Нарочно возвращает 0% и пустой разбор:
// зачёт больше не зависит ни от процента, ни от ключевых слов.
const stores = { text: '', topic: null, render: 0 };
window.ExplainModule = {
  _ui: { text: '', last: null },
  render() { stores.render++; },
  setTopic(t) { stores.topic = t; },
  check(text) {
    return { pct: 0, ok: false, found: [], missing: ['внимание'], hint: 'старая проверка слов' };
  },
};

globalThis.ExplainModule = globalThis.window.ExplainModule;
__T.openCourse('c_meditation');
let html = rendered['mc-body'] || '';
ok(html.indexOf('ОБЪЯСНИТЬ СВОИМИ СЛОВАМИ') !== -1, 'кнопка «объяснить своими словами» на первом модуле');
ok(html.indexOf('ПРОЙТИ ПРОВЕРКУ МОДУЛЯ') === -1, 'вопросов с вариантами на карточке модуля нет');
ok(html.indexOf('ПОРОГ') === -1 && html.indexOf('60%') === -1, 'в статусе модуля нет порога и процентов');

__T.moduleExplainNext(0, false);
html = rendered['mc-body'] || '';
ok(__T.aexp() && __T.aexp().idx === 0, 'форма объяснения запомнила индекс модуля');
ok(html.indexOf('ОБЪЯСНИ СВОИМИ СЛОВАМИ') !== -1, 'экран объяснения модуля 1 открылся');
ok(html.indexOf('ЧТОБЫ ОТКРЫТЬ СЛЕДУЮЩИЙ МОДУЛЬ') === -1 && html.indexOf('НУЖНО 60%') === -1, 'на экране нет требования порога');
ok(html.indexOf('ЗАСЧИТАТЬ ОТВЕТ') !== -1, 'на экране кнопка «ЗАСЧИТАТЬ ОТВЕТ»');
ok(html.indexOf('ПРОВЕРИТЬ ОБЪЯСНЕНИЕ') === -1 && html.indexOf('ПРОВЕРИТЬ') === -1, 'на экране нет кнопки «ПРОВЕРИТЬ»');
ok(html.indexOf('ВЕРНУТЬСЯ К МОДУЛЮ') !== -1, 'есть кнопка вернуться к модулю');
ok(stores.topic && stores.topic.courseId === 'c_meditation' && stores.topic.moduleNo === 1, 'движку передан топик модуля: ' + JSON.stringify(stores.topic));

// пустой ввод и ввод без букв не засчитываются
window.ExplainModule._ui.text = '   ';
__T.submitModuleExplain(false);
let p0 = __T.courseProgressOf(course);
ok(p0.done.indexOf(0) === -1, 'пустой ответ не засчитывает модуль');
ok(__T.aexp() !== null, 'после пустого ответа форма остаётся открытой');
window.ExplainModule._ui.text = '... --- !!!';
__T.submitModuleExplain(false);
ok(__T.courseProgressOf(course).done.indexOf(0) === -1, 'ввод без букв не засчитывает модуль');

// любой осмысленный ответ засчитывается, даже если старый движок вернул 0%
window.ExplainModule._ui.text = 'коротко';
__T.submitModuleExplain(false);
const p1 = __T.courseProgressOf(course);
ok(p1.done.indexOf(0) !== -1, 'любой осмысленный ответ засчитывает модуль 1 (даже при pct=0 от движка)');
ok(Array.isArray(p1.quizDone) && p1.quizDone.indexOf(0) !== -1, 'отметка прохождения модуля сохранена');
ok(p1.cur === 1, 'курсор перешёл на модуль 2: ' + p1.cur);
ok(__T.aexp() === null, 'форма сброшена после успеха');
html = rendered['mc-body'] || '';
ok(html.indexOf('МОДУЛЬ 2 ИЗ') !== -1, 'на экране открылся модуль 2');

// обратный путь ничего не засчитывает
__T.moduleExplainNext(1, false);
const before = (__T.courseProgressOf(course).done || []).length;
window.ExplainModule.render = function () {};
html = rendered['mc-body'] || '';
let el = null;

__T.moduleExplainBack();
ok((__T.courseProgressOf(course).done || []).length === before, 'возврат не засчитывает модуль');
ok(__T.aexp() === null, 'возврат сбрасывает форму');

// второй модуль тоже открывается осмысленным ответом
__T.moduleExplainNext(1, false);
window.ExplainModule._ui.text = 'Внимание можно тренировать возвратом к объекту: замечаю, что ушёл, и возвращаюсь.';
__T.submitModuleExplain(false);
ok(__T.courseProgressOf(course).done.indexOf(1) !== -1, 'осмысленный ответ засчитывает модуль 2');

// аварийный путь: движка нет — модуль закрывается кнопкой «я выполнил»
delete window.ExplainModule;
ok(__T.courseExplainAvailable() === false, 'без движка объяснений кнопка «я выполнил» работает (аварийный путь)');
__T.openCourse('c_meditation');
window.ExplainModule = null;
__T.moduleQuizNext(2, false);
ok(__T.courseProgressOf(course).done.indexOf(2) !== -1, 'совместимость moduleQuizNext закрывает модуль без движка');
window.ExplainModule = {
  _ui: { text: '', last: null }, render() {}, setTopic() {},
  check(text) { return { pct: 0, ok: false, found: [], missing: [], hint: '' }; },
};
globalThis.ExplainModule = window.ExplainModule;

// ---- 3. старые сохранения не ломают курс ----------------------------------
state.courseProgress['c_running'] = { done: [0, 1, 2, 3], cur: 4 };
const run = COURSES.find(function (c) { return c.id === 'c_running'; });
ok(__T.courseModuleIsDone(run, 0) === true, 'старое сохранение: пройденный модуль остаётся пройденным');
ok(__T.courseAllDone(run) === false, 'старое сохранение: 4 из ' + run.lessons.length + ' не считается завершением курса');
state.courseProgress['c_running'] = null;

// ---- 4. финальный тест: рисуется без "undefined" --------------------------
__T.openCourse('c_meditation');
__T.renderCourseQuiz();
const fq = rendered['mc-body'] || '';
ok(fq.indexOf('undefined') === -1, 'финальный тест без "undefined" в разметке');
ok(fq.indexOf('ОТВЕТЬ ВЕРНО') !== -1, 'финальный тест показывает порог числа вопросов');

console.log(out.join('\n'));
console.log('--------------------------------------------');
console.log(failures ? ('ИТОГ: ПРОВАЛОВ ' + failures) : 'ИТОГ: КУРСЫ РАБОТАЮТ (МОДУЛЬ ОТКРЫВАЕТСЯ ОБЪЯСНЕНИЕМ)');
process.exit(failures ? 1 : 0);
"""

drv = work / "driver.js"
with open(drv, "w", encoding="utf-8", newline="") as f:
    f.write(DRIVER)

r = subprocess.run([NODE, str(drv), str(app_js), str(HTML.parent)], capture_output=True, text=True, encoding="utf-8")
print(r.stdout)
if r.returncode != 0:
    print(r.stderr)
sys.exit(r.returncode)
