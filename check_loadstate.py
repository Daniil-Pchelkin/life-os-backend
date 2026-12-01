"""Runtime-тест loadState: защита от отравленного localStorage.

Имитируем ситуацию, когда в localStorage оказался вредоносный JSON
(XSS-пейлоад, правка через DevTools, чужое расширение), и проверяем,
что состояние нормализуется и ничего опасного не проникает в UI.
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
# newline="" — не даём Python заменить \n на \r\n (иначе regexp с \n не совпадёт)
with open(app_js, "w", encoding="utf-8", newline="") as f:
    f.write(script)

harness = r"""
const fs = require('fs');
const src = fs.readFileSync(process.argv[2], 'utf8');

function grab(pattern) {
  const m = src.match(pattern);
  if (!m) { console.error('NOT FOUND: ' + pattern); process.exit(2); }
  return m[0];
}
const parts = [
  // COURSES вызывает courseArt() при создании объекта — заглушаем арт-функции,
  // они для проверки loadState не нужны.
  'const courseArt = () => "data:,"; const lessonArt = () => "data:,";',
  grab(/const PILLARS = \[[\s\S]*?\n        \];/),
  grab(/const COURSES = \[[\s\S]*?\n        \];/),
  grab(/const STORAGE_KEY = [^\n]+/),
  grab(/const DEFAULT_STATE = \{[\s\S]*?\n        \};/),
  grab(/function sanitizeNumber[\s\S]*?\n        \}/),
  grab(/function sanitizeText[\s\S]*?\n        \}/),
  grab(/function sanitizeNumText[\s\S]*?\n        \}/),
  grab(/function loadState\(\)[\s\S]*?\n        \}\n\n        function saveState/),
];
// Regexp выше захватывает заголовок saveState — отрезаем его.
parts[parts.length - 1] = parts[parts.length - 1]
  .replace(/\n\n        function saveState$/, "\n");

const POISON = {
  username: '<img src=x onerror=alert(1)>',
  sfx: 'yes-not-a-bool',
  sfxVol: 99999,
  musicVol: -50,
  streak: 'abc',
  englishDay: -7,
  englishMax: 1e12,
  selectedPillar: '<script>',
  courseFilter: 'nonsense',
  lbFilter: '"><svg>',
  completedCourses: ['c_english', 'c_english', '<xss>', 123, null],
  skills: ['<script>alert(1)</script>', 42, 'Навык'],
  stats: { mind: { xp: '<b>' }, body: { xp: -9999 }, evil: { xp: 5 } },
  watchedVideos: { 'c_english:d1': true, '<img>': true, 'c_english:d2': 'yes' },
  health: { sex: 'xyz', age: '<b>30</b>', height: '180', weight: '75', lung: 999 },
  bpLog: [{ sys: 120, dia: 80, pulse: 70, date: '01.12', time: '10:00' }, 'мусор'],
  records: { pushups: 25, 'bad-key': 5 },
  recordHistory: [{ id: 'pushups', value: 25, unit: 'РАЗ', ts: '01.12' }],
  interests: ['sport', 'нет-такого', 42],
  work: '<b>разработчик</b>',
  sleepLog: [{ bed: '23:00', wake: '07:00', quality: 99, hours: 8, date: '02.12' }],
  quests: { date: '02.12.2026', done: ['course', 'bad__'], claimed: 'yes' },
  achievements: ['first_course', '__bad__'],
  rivals: [
    { username: '<script>x</script>', mind: '<b>', body: -5, inner_state: 1, career: 2, connections: 3 },
    null,
  ],
};

globalThis.localStorage = {
  getItem: (k) => JSON.stringify(POISON),
  setItem: () => {},
};

const fnBody = parts.join('\n');
const sandbox = eval('(function(){ ' + fnBody + ' return { loadState, DEFAULT_STATE, COURSES, PILLARS }; })()');
const s = sandbox.loadState();

let failures = 0;
function check(name, cond, actual) {
  if (cond) { console.log('OK   ' + name + (actual !== undefined ? ' -> ' + JSON.stringify(actual) : '')); }
  else { console.log('FAIL ' + name + ' -> ' + JSON.stringify(actual)); failures++; }
}

console.log('--- нормализация отравленного localStorage ---');
check('username без разметки', !/[<>]/.test(s.username), s.username);
check('sfx вернулся к дефолту', s.sfx === sandbox.DEFAULT_STATE.sfx, s.sfx);
check('sfxVol в пределах 0..100', s.sfxVol <= 100 && s.sfxVol >= 0, s.sfxVol);
check('musicVol >= 0', s.musicVol >= 0, s.musicVol);
check('streak — число', typeof s.streak === 'number' && isFinite(s.streak), s.streak);
check('englishDay >= 1', s.englishDay >= 1, s.englishDay);
check('selectedPillar валиден', sandbox.PILLARS.some(p => p.id === s.selectedPillar), s.selectedPillar);
check('completedCourses очищены и без дублей',
      JSON.stringify(s.completedCourses) === '["c_english"]', s.completedCourses);
check('skills только строки без разметки',
      s.skills.every(x => typeof x === 'string' && !/[<>]/.test(x)), s.skills);
check('stats.xp неотрицательны',
      sandbox.PILLARS.every(p => typeof s.stats[p.id].xp === 'number' && s.stats[p.id].xp >= 0),
      Object.fromEntries(sandbox.PILLARS.map(p => [p.id, s.stats[p.id].xp])));
check('stats без внедрённых ключей', !('evil' in s.stats), Object.keys(s.stats));
check('watchedVideos только валидные ключи',
      Object.keys(s.watchedVideos).every(k => /^[a-z0-9_]+:d\d+$/i.test(k)), s.watchedVideos);
check('rivals очищены',
      s.rivals.every(r => typeof r.username === 'string' && !/[<>]/.test(r.username)),
      s.rivals.map(r => r.username));

console.log('\n--- сохранение здоровья и рекордов ---');
check('health.sex только допустимый', s.health.sex === '', s.health.sex);
check('health.age без разметки', !/[<>]/.test(s.health.age), s.health.age);
check('health.lung ограничен', s.health.lung == null || s.health.lung <= 20, s.health.lung);
check('bpLog только валидные записи', s.bpLog.length === 1, s.bpLog.length);
check('records без мусорных ключей', !('bad-key' in s.records), Object.keys(s.records));
check('recordHistory сохранена', s.recordHistory.length === 1, s.recordHistory.length);

console.log('\n--- новые поля ---');
check('interests отфильтрованы', JSON.stringify(s.interests) === '["sport"]', s.interests);
check('work без разметки', !/[<>]/.test(s.work), s.work);
check('sleepLog quality в 1..5', s.sleepLog.every(e => e.quality >= 1 && e.quality <= 5), s.sleepLog);
check('quests.done только валидные', s.quests.done.every(x => /^[a-z]{3,12}$/.test(x)), s.quests.done);
check('quests.claimed булево', typeof s.quests.claimed === 'boolean', s.quests.claimed);
check('achievements без мусора', !s.achievements.includes('__bad__'), s.achievements);

console.log('\nFAILURES: ' + failures);
process.exit(failures ? 1 : 0);
"""

h = work / "harness.js"
h.write_text(harness, encoding="utf-8")
r = subprocess.run([NODE, str(h), str(app_js)], capture_output=True,
                   text=True, encoding="utf-8", errors="replace")
print(r.stdout)
if r.returncode != 0:
    print(r.stderr[:4000])
    sys.exit(1)
print("ЗАЩИТА LOADSTATE ПОДТВЕРЖДЕНА")
