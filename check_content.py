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
  'const ART_ICONS = ' + grab(/const ART_ICONS = \{[\s\S]*?\n        \};/, 'ART_ICONS').slice('const ART_ICONS = '.length),
  'function escHtml(s){return String(s);}',
  'function svgUri(m){return "data:image/svg+xml," + m;}',
  'function artBg(w,h,a){return "";}',
  'function lessonArt(){return "data:image/svg+xml,x";}',
  'function courseArt(k,l1,l2,a){return "data:image/svg+xml," + l1;}',
  'const DEEP_CONTENT = ' + grab(/const DEEP_CONTENT = \{[\s\S]*?\n        \};/, 'DEEP_CONTENT').slice('const DEEP_CONTENT = '.length),
  'const EXTRA_LESSON_ART = ' + grab(/const EXTRA_LESSON_ART = \{[\s\S]*?\n        \};/, 'EXTRA').slice('const EXTRA_LESSON_ART = '.length),
  'const EXTRA_VIDEO_QUERY = ' + grab(/const EXTRA_VIDEO_QUERY = \{[\s\S]*?\n        \};/, 'EXTRAQ').slice('const EXTRA_VIDEO_QUERY = '.length),
  'const COURSES = ' + grab(/const COURSES = \[[\s\S]*?\n        \];/, 'COURSES').slice('const COURSES = '.length),
  grab(/function enrichCourses\(\)[\s\S]*?\n        \}\s*\n        enrichCourses\(\);/, 'enrich'),
  'module.exports = { COURSES, ART_ICONS };',
];

const mod = { exports: {} };
new Function('module', 'exports', parts.join('\n'))(mod, mod.exports);

const { COURSES, ART_ICONS } = mod.exports;
const problems = [];
const ids = new Set();
const querySeen = new Map();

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

  if (lessons) {
    if (lessons.length < 3) problems.push(c.id + ': меньше 3 уроков');
    lessons.forEach((l, i) => {
      const who = c.id + ' урок ' + (i + 1);
      if (!l.title) problems.push(who + ': нет title');
      if (!l.text || l.text.length < 180) problems.push(who + ': короткий текст (' + (l.text || '').length + ')');
      if (!Array.isArray(l.tips) || l.tips.length < 3) problems.push(who + ': меньше 3 подсказок');
      // визуальная опора: без схемы урок сложнее понять
      if (!l.schema) problems.push(who + ': нет схемы');
      else {
        const k = l.schema.kind;
        if (!['steps', 'cycle', 'bars', 'timeline', 'venn', 'grid2', 'net'].includes(k)) {
          problems.push(who + ': неизвестный тип схемы ' + k);
        }
        if (!Array.isArray(l.schema.items) || !l.schema.items.length) {
          problems.push(who + ': схема без данных');
        }
      }
      if (!l.practice || l.practice.length < 20) problems.push(who + ': нет упражнения');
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

if (problems.length) {
  console.log('\nПРОБЛЕМЫ (' + problems.length + '):');
  problems.slice(0, 25).forEach(p => console.log('  - ' + p));
  process.exit(1);
}
console.log('\nКОНТЕНТ КУРСОВ КОРРЕКТЕН');
"""

h = work / "harness.js"
h.write_text(harness, encoding="utf-8")
r = subprocess.run([NODE, str(h), str(app_js)],
                   capture_output=True, text=True, encoding="utf-8", errors="replace")
print(r.stdout)
if r.returncode != 0:
    print(r.stderr[:3000])
    sys.exit(1)
