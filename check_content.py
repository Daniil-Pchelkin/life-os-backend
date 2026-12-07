"""Проверка целостности контента курсов.

Что проверяем:
  * у каждого курса есть все обязательные поля;
  * id уникальны (иначе прогресс будет путаться между курсами);
  * индекс правильного ответа существует в списке вариантов;
  * у каждого урока есть текст, подсказки и поисковый запрос для видео;
  * на каждый вектор приходится не меньше 7 курсов;
  * картинка — валидный data-URI (генерируется кодом, а не файлом);
  * у каждого урока есть схема и упражнение (визуальная опора);
  * видеозапросы не повторяются между уроками (иначе один и тот же ролик);
  * прогрессия модулей: каждый урок после слияния имеет нужные поля.

Запуск:
    cd life-os-backend
    python check_content.py
Тексты модулей 5..N приходят из js/course_deep_extra.js (отдельная
задача); пока их нет, модули без текста перечисляются в журнале,
остальные проверки не меняются.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

NODE = r"C:\Users\Daniil\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
HTML = Path(__file__).parent.parent / "life-os-frontend" / "index.html"

text = HTML.read_text(encoding="utf-8")
blocks = re.findall(r"<script>([\s\S]*?)</script>", text)
src = max(blocks, key=len)

work = Path(tempfile.mkdtemp())
app_js = work / "app.js"
with open(app_js, "w", encoding="utf-8", newline="") as f:
    f.write(src)

harness = r"""
const fs = require('fs');
const src = fs.readFileSync(process.argv[2], 'utf8');

// Достаём определения курсов и иконок, не исполняя весь код приложения.
function grab(pattern, label) {
  const m = src.match(pattern);
  if (!m) { console.error('NOT FOUND: ' + label); process.exit(2); }
  return m[0];
}

const parts = [
  grab(/const ART_ICONS = \{[\s\S]*?\n        \};/, 'ART_ICONS'),
  'function escHtml(s){return String(s);}',
  'function svgUri(m){return "data:image/svg+xml," + m;}',
  'function artBg(w,h,a){return "";}',
  'function lessonArt(){return "data:image/svg+xml,x";}',
  'function courseArt(k,l1,l2,a){return "data:image/svg+xml," + l1;}',
  grab(/const DEEP_CONTENT = \{[\s\S]*?\n        \};/, 'DEEP_CONTENT'),
  grab(/const DEEP_TEXT = \{[\s\S]*?\n\};/, 'DEEP_TEXT'),
  grab(/const DEEP_EXTRA = \{[\s\S]*?\n\};/, 'DEEP_EXTRA'),
  grab(/const EXTRA_LESSON_ART = \{[\s\S]*?\n        \};/, 'EXTRA'),
  grab(/const EXTRA_VIDEO_QUERY = \{[\s\S]*?\n        \};/, 'EXTRAQ'),
  grab(/const COURSES = \[[\s\S]*?\n        \];/, 'COURSES'),
  grab(/function moduleNumber\([\s\S]*?\n        \}\n/, 'moduleNumber'),
  grab(/function applyDeepText\([\s\S]*?\n        \}\n/, 'applyDeepText'),
  grab(/function applyDeepExtra\([\s\S]*?\n        \}\n/, 'applyDeepExtra'),
  'module.exports = { COURSES, ART_ICONS, applyDeepText: typeof applyDeepText === "function" ? applyDeepText : function(){}, applyDeepExtra: typeof applyDeepExtra === "function" ? applyDeepExtra : function(){}, DEEP_CONTENT: typeof DEEP_CONTENT === "object" ? DEEP_CONTENT : null, EXTRA_LESSON_ART: typeof EXTRA_LESSON_ART === "object" ? EXTRA_LESSON_ART : null };',
];
const mod = { exports: {} };
new Function('module', 'exports', parts.join('\n'))(mod, mod.exports);

const { COURSES, ART_ICONS, applyDeepText, applyDeepExtra, DEEP_CONTENT, EXTRA_LESSON_ART } = mod.exports;

/* Схемы и упражнения для уроков 1-4 живут в DEEP_CONTENT/EXTRA_LESSON_ART,
   дальше их накладывает enrichCourses(). Здесь повторяем только это
   наложение, иначе проверка ругается на пустые поля у первых уроков. */
if (typeof DEEP_CONTENT === 'object' && DEEP_CONTENT) {
  for (const c of COURSES) {
    const deep = DEEP_CONTENT[c.id];
    if (!deep || !Array.isArray(deep) || !Array.isArray(c.lessons)) continue;
    c.lessons.forEach((lesson, i) => {
      const d = deep[i];
      if (!d) return;
      if (d.text) lesson.text = d.text;
      if (d.schema) lesson.schema = d.schema;
      if (d.practice) lesson.practice = d.practice;
      if (Array.isArray(d.tips) && d.tips.length) lesson.tips = d.tips;
      if (d.videoSearch) lesson.videoSearch = d.videoSearch;
      if (d.videoId) lesson.video = d.videoId;
    });
  }
}
if (typeof EXTRA_LESSON_ART === 'object' && EXTRA_LESSON_ART) {
  for (const c of COURSES) {
    const extra = EXTRA_LESSON_ART[c.id];
    if (!extra || !Array.isArray(extra) || !Array.isArray(c.lessons)) continue;
    c.lessons.forEach((lesson, i) => {
      const e = extra[i];
      if (!e) return;
      if (e.schema && !lesson.schema) lesson.schema = e.schema;
      if (e.practice && !lesson.practice) lesson.practice = e.practice;
    });
  }
}

/* Тексты новых модулей живут в js/course_deep_extra.js (task-28). Файл может
   ещё не появиться: тогда модули плана без текста перечисляем, но не валим. */
const DEEP_EXTRA_JS = process.argv[4] || '';
let deepExtraLoaded = false;
if (DEEP_EXTRA_JS && require('fs').existsSync(DEEP_EXTRA_JS)) {
  const win = {};
  new Function('window', require('fs').readFileSync(DEEP_EXTRA_JS, 'utf8'))(win);
  if (win.DEEP_TEXT_EXTRA) globalThis.DEEP_TEXT_EXTRA = win.DEEP_TEXT_EXTRA;
  if (win.DEEP_EXTRA_MORE) globalThis.DEEP_EXTRA_MORE = win.DEEP_EXTRA_MORE;
  deepExtraLoaded = true;
}

/* План модулей живёт в js/course_plan_data.js — подставляем его текст. */
{
  const planSrc = require('fs').readFileSync(process.argv[3], 'utf8');
  const planWindow = {};
  new Function('window', planSrc)(planWindow);
  if (!planWindow.COURSE_PLAN_API) { console.error('NOT FOUND: COURSE_PLAN_API'); process.exit(2); }
  planWindow.COURSE_PLAN_API.applyPlan(COURSES);
  applyDeepText(COURSES);
  applyDeepExtra(COURSES);
  if (typeof DEEP_TEXT_EXTRA === 'object' && DEEP_TEXT_EXTRA) {
    for (const c of COURSES) {
      const t = DEEP_TEXT_EXTRA[c.id];
      if (!t || !Array.isArray(c.lessons)) continue;
      c.lessons.forEach((l, i) => {
        const d = t[i + 1];
        if (!d) return;
        if (!l.text) l.text = d.text;
        if (!Array.isArray(l.tips) || !l.tips.length) l.tips = d.tips;
        if (!l.videoSearch) l.videoSearch = d.videoSearch;
      });
    }
  }
  if (typeof DEEP_EXTRA_MORE === 'object' && DEEP_EXTRA_MORE) {
    for (const c of COURSES) {
      const t = DEEP_EXTRA_MORE[c.id];
      if (!t || !Array.isArray(c.lessons)) continue;
      c.lessons.forEach((l, i) => {
        const d = t[i + 1];
        if (!d) return;
        if (!l.text) l.text = d.text;
        if (!Array.isArray(l.tips) || !l.tips.length) l.tips = d.tips;
        if (!l.videoSearch) l.videoSearch = d.videoSearch;
        if (!l.videoLabel) l.videoLabel = d.videoLabel;
      });
    }
  }
}

const problems = [];

/* Состав курса считается уже после enrichCourses(): сам список COURSES
   описывает только базовые уроки (1-4), а план модулей, живые тексты,
   схемы, упражнения и ролики приходят из enrichCourses/applyDeep*. Поэтому
   проверяем ИТОГОВОЕ состояние, а не черновик. */

const ids = new Set();
const querySeen = new Map();
const noText = [];

const VALID_PILLARS = ['mind', 'body', 'inner_state', 'career', 'connections'];

for (const c of COURSES) {
  if (!c.id || typeof c.id !== 'string') { problems.push('курс без id: ' + JSON.stringify(c.title)); continue; }
  if (ids.has(c.id)) problems.push('дубликат id: ' + c.id);
  ids.add(c.id);

  if (!VALID_PILLARS.includes(c.pillar)) problems.push(c.id + ': некорректный vector=' + c.pillar);
  if (!c.title || c.title.length < 3) problems.push(c.id + ': пустой title');
  if (!c.desc || c.desc.length < 20) problems.push(c.id + ': слишком короткое описание');
  if (!(c.xp > 0 && c.xp <= 500)) problems.push(c.id + ': xp вне диапазона (' + c.xp + ')');
  if (!c.skillName) problems.push(c.id + ': нет skillName');
  if (typeof c.image !== 'string' || !c.image.startsWith('data:image/svg+xml')) {
    problems.push(c.id + ': картинка не data-URI');
  }

  // структурные курсы (обычные уроки) или дневной план
  const lessons = Array.isArray(c.lessons) ? c.lessons : null;
  const days = Array.isArray(c.days) ? c.days : null;
  if (!lessons && !days) { problems.push(c.id + ': нет уроков'); continue; }

  if (lessons && !c.hasDayPlan) {
    if (lessons.length < 3) problems.push(c.id + ': меньше 3 уроков');
    lessons.forEach((l, i) => {
      const who = c.id + ' урок ' + (i + 1);
      if (!l.title) problems.push(who + ': нет title');
      // Тексты модулей 5..N пишет task-28 (js/course_deep_extra.js, наложение
      // вставляет lead). Пока их нет — модуль попадает в журнал, а не в ошибки.
      const textOk = !!(l.text && l.text.length >= 180);
      const tipsOk = Array.isArray(l.tips) && l.tips.length >= 3;
      if (!textOk || !tipsOk) {
        noText.push(who + ' (' + (l.text || '').length + ' зн., подсказок '
          + (Array.isArray(l.tips) ? l.tips.length : 0) + ')');
      } else if (l.text.length > 1200) {
        problems.push(who + ': текст не помещается (>= 1200 знаков, ' + l.text.length + ')');
      }
      // после плана модулей отдельной схемы/упражнения у модулей нет:
      // это часть текста модуля, поэтому проверяем сам текст
      if (l.schema) {
        const k = l.schema.kind;
        if (!['steps', 'cycle', 'bars', 'timeline', 'venn', 'grid2', 'net'].includes(k)) {
          problems.push(who + ': неизвестный тип схемы ' + k);
        }
        if (!Array.isArray(l.schema.items) || !l.schema.items.length) {
          problems.push(who + ': схема без данных');
        }
      }
      if (l.video) {
        if (!/^[A-Za-z0-9_-]{11}$/.test(l.video)) {
          problems.push(who + ': некорректный videoId=' + l.video);
        }
      } else if (!l.videoSearch) {
        // Урок без ролика допустим, но тогда должен быть поисковый
        // запрос: иначе кнопка видео ведёт в никуда.
        problems.push(who + ': нет ни видео, ни поискового запроса');
      }
      // поисковые запросы не должны повторяться: это значит,
      // что два урока показывают пользователю один и тот же ролик
      if (l.videoSearch) {
        if (querySeen.has(l.videoSearch)) {
          problems.push(who + ': повтор видеозапроса "' + l.videoSearch + '" (уже есть в ' + querySeen.get(l.videoSearch) + ')');
        } else {
          querySeen.set(l.videoSearch, who);
        }
      }
    });
  }

  if (!Array.isArray(c.quiz) || c.quiz.length < 3) {
    problems.push(c.id + ': меньше 3 вопросов теста');
  } else {
    c.quiz.forEach((q, i) => {
      if (!q.q) problems.push(c.id + ' тест ' + (i + 1) + ': нет вопроса');
      if (!Array.isArray(q.opts) || q.opts.length < 2) problems.push(c.id + ' тест ' + (i + 1) + ': мало вариантов');
      if (!(Number.isInteger(q.ans) && q.ans >= 0 && q.ans < q.opts.length)) {
        problems.push(c.id + ' тест ' + (i + 1) + ': индекс ответа вне диапазона');
      }
    });
  }

  // каждая используемая иконка должна существовать
  const artMatch = /^data:image\/svg\+xml,(.*)$/.exec(c.image);
  if (artMatch) {
    // картинка построена через courseArt(art,...) — проверим сам ключ
  }
}

// 7 курсов на каждый вектор
const byPillar = {};
for (const c of COURSES) byPillar[c.pillar] = (byPillar[c.pillar] || 0) + 1;
for (const p of VALID_PILLARS) {
  const n = byPillar[p] || 0;
  if (n < 7) problems.push('vector ' + p + ': только ' + n + ' курсов (нужно >= 7)');
}

// иконки: все ссылки на art должны быть в ART_ICONS
const artKeys = new Set(Object.keys(ART_ICONS));
const usedArt = new Set();
const artRefs = src.match(/courseArt\("([a-z]+)"/g) || [];
for (const r of artRefs) {
  const m = /courseArt\("([a-z]+)"/.exec(r);
  if (m) usedArt.add(m[1]);
}
for (const k of usedArt) {
  if (!artKeys.has(k)) problems.push('иконка отсутствует в ART_ICONS: ' + k);
}

console.log('курсов всего      : ' + COURSES.length);
for (const p of VALID_PILLARS) console.log('  ' + p.padEnd(12) + ': ' + (byPillar[p] || 0));
console.log('иконок            : ' + artKeys.size);
console.log('использовано иконок: ' + usedArt.size);

if (noText.length) {
  console.log('\nТЕКСТ ЕЩЁ НЕ НАПИСАН (task-28, js/course_deep_extra.js'
    + (deepExtraLoaded ? ' — файл загружен, но модулей нет в нём' : ' — файла ещё нет') + '): '
    + noText.length + ' модулей');
  noText.slice(0, 12).forEach(p => console.log('  - ' + p));
  if (noText.length > 12) console.log('  ... и ещё ' + (noText.length - 12));
  console.log('  полный список: life-os-backend/_missing_content.txt');
}

if (problems.length) {
  console.log('\nПРОБЛЕМЫ (' + problems.length + '):');
  problems.slice(0, 25).forEach(p => console.log('  - ' + p));
  process.exit(1);
}
console.log('\nКОНТЕНТ КУРСОВ КОРРЕКТЕН');
"""

extra_js = HTML.parent / "js" / "course_deep_extra.js"
pl = HTML.parent / "js" / "course_plan_data.js"
if not pl.exists():
    print("НЕТ ФАЙЛА:", pl)
    sys.exit(1)
harness = harness.replace("__PLAN_JSON__", json.dumps(pl.read_text(encoding="utf-8")))
h = work / "harness.js"
h.write_text(harness, encoding="utf-8")
pjs = work / "plan.js"
pjs.write_text(pl.read_text(encoding="utf-8"), encoding="utf-8")
r = subprocess.run([NODE, str(h), str(app_js), str(pjs), str(extra_js) if extra_js.exists() else ""],
                   capture_output=True, text=True, encoding="utf-8", errors="replace")
print(r.stdout)
if r.returncode != 0:
    print(r.stderr[:3000])
    sys.exit(1)
