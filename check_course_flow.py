"""Проверка курсов: б модулей/вопросов на курс, проверка модуля перед засчитыванием.

Гоняет НАСТОЯЩИЙ inline-скрипт index.html в урезанном DOM-шиме (как
check_smoke.py) и проходит путь пользователя: открыть курс → нажать
«Я ВЫПОЛНИЛ» → ответить неверно / верно → проверить, что модуль
засчитан только после верного ответа, а вопросы у модулей разные.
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
const DEP = ['course_plan_data', 'course_quiz_extra', 'course_quiz_8']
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
  " moduleQuizNext: moduleQuizNext, pickModuleAnswer: pickModuleAnswer," +
  " submitModuleQuiz: submitModuleQuiz, courseProgressOf: courseProgressOf," +
  " courseModuleIsDone: courseModuleIsDone, courseAllDone: courseAllDone," +
  " courseModuleQuizQuestions: courseModuleQuizQuestions," +
  " renderCourseQuiz: renderCourseQuiz," +
  " quiz: function () { return activeModuleQuiz; } };";
const APP_EXPORTED = EXPORT;
eval(DEP + "\n" + APP_EXPORTED);
const COURSES = __T.COURSES;
const state = __T.state;

// ---- 1. у каждого курса вопросы есть у каждого модуля ----------------------

let totalCourses = 0, totalModules = 0, badQuiz = [];
COURSES.forEach(function (c) {
  if (c.hasDayPlan) return;
  totalCourses++;
  const n = c.lessons.length;
  totalModules += n;
  const seen = {};
  for (let i = 0; i < n; i++) {
    const qs = __T.courseModuleQuizQuestions(c, i + 1);
    if (!qs.length) { badQuiz.push(c.id + ' модуль ' + (i + 1) + ': нет вопроса'); continue; }
    const key = qs[0].q;
    if (seen[key]) badQuiz.push(c.id + ' модуль ' + (i + 1) + ': вопрос повторяет модуль ' + seen[key]);
    seen[key] = i + 1;
  }
});
ok(badQuiz.length === 0, 'у каждого модуля свой вопрос (' + totalCourses + ' курсов, ' + totalModules + ' модулей)' + (badQuiz.length ? ': ' + badQuiz.slice(0, 5).join('; ') : ''));
ok(totalCourses === 38, 'курсов без дневного плана: ' + totalCourses);

// английский: 30 дней, вопрос на каждый день
const en = COURSES.find(function (c) { return c.hasDayPlan; });
let enBad = 0;
if (en) {
  for (let i = 0; i < en.days.length; i++) {
    if (!__T.courseModuleQuizQuestions(en, i + 1).length) enBad++;
  }
}
ok(en && en.days.length === 30, 'английский: дней ' + (en ? en.days.length : 0));
ok(enBad === 0, 'английский: вопрос есть на каждый день (нет у ' + enBad + ')');

// ---- 2. курс с проверкой модуля -------------------------------------------
const course = COURSES.find(function (c) { return c.id === 'c_meditation'; });
ok(!!course, 'курс c_meditation найден');
ok(course.lessons.length === 8, 'c_meditation: модулей ' + course.lessons.length);

__T.openCourse('c_meditation');
let html = rendered['mc-body'] || '';
ok(html.indexOf('ПРОЙТИ ПРОВЕРКУ МОДУЛЯ 1') !== -1, 'кнопка «пройти проверку модуля» на первом модуле');

// нажимаем «пройти проверку»
__T.moduleQuizNext(0);
html = rendered['mc-body'] || '';
ok(html.indexOf('ВОПРОС К МОДУЛЮ 1') !== -1, 'экран проверки модуля 1 открылся');
ok(html.indexOf('ВЕРНУТЬСЯ К МОДУЛЮ') !== -1, 'есть кнопка вернуться к модулю');

// неверный ответ: модуль НЕ засчитан
const st0 = __T.quiz();
ok(!!(st0 && st0.questions && st0.questions.length), 'проверка модуля открылась, вопросов: ' + (st0 && st0.questions ? st0.questions.length : 0));
const q0 = st0.questions[0];
ok(!!(q0 && q0.q && Array.isArray(q0.o) && q0.o.length >= 2), 'вопрос разобран в формат {q, o, ans}: ' + JSON.stringify(q0));
const opts = q0.o || q0.opts || [];
const wrong = (Number(q0.ans) + 1) % Math.max(2, opts.length);
__T.pickModuleAnswer(wrong);
__T.submitModuleQuiz();
const p0 = __T.courseProgressOf(course);
ok(p0.done.indexOf(0) === -1, 'после неверного ответа модуль 1 не засчитан');
ok(rendered['mc-body'].indexOf('ПОКА НЕ ВЕРНО') === -1, 'правильный ответ не раскрывается');

// верный ответ: модуль засчитан
__T.pickModuleAnswer(q0.ans);
__T.submitModuleQuiz();
const p1 = __T.courseProgressOf(course);
ok(p1.done.indexOf(0) !== -1, 'после верного ответа модуль 1 засчитан');
ok(Array.isArray(p1.quizDone) && p1.quizDone.indexOf(0) !== -1, 'отметка «проверка модуля 1 сдана»');

// второй модуль: свой вопрос, отличный от первого
__T.openCourse('c_meditation');
__T.moduleQuizNext(1);
const q1 = __T.quiz().questions[0];
ok(q1.q !== q0.q, 'у модуля 2 ДРУГОЙ вопрос');

// ---- 3. старые сохранения не ломают курс ----------------------------------
state.courseProgress['c_running'] = { done: [0, 1, 2, 3], cur: 4 };
const run = COURSES.find(function (c) { return c.id === 'c_running'; });
ok(__T.courseModuleIsDone(run, 0) === true, 'старое сохранение: пройденный модуль остаётся пройденным');
ok(__T.courseAllDone(run) === false, 'старое сохранение: курс не считается завершённым при 4 из 8');

// ---- 4. финальный тест: вопросы с полем o ---------------------------------
__T.openCourse('c_meditation');
__T.renderCourseQuiz();
const fq = rendered['mc-body'] || '';
ok(fq.indexOf('undefined') === -1, 'финальный тест без "undefined" в разметке');
ok(fq.indexOf('ВОПРОСОВ') !== -1, 'финальный тест показывает число вопросов');

console.log(out.join('\n'));
console.log('--------------------------------------------');
console.log(failures ? ('ИТОГ: ПРОВАЛОВ ' + failures) : 'ИТОГ: КУРСЫ РАБОТАЮТ');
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
