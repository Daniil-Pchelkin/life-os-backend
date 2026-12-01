"""Runtime-С‚РµСЃС‚ loadState: Р·Р°С‰РёС‚Р° РѕС‚ РѕС‚СЂР°РІР»РµРЅРЅРѕРіРѕ localStorage.

РРјРёС‚РёСЂСѓРµРј СЃРёС‚СѓР°С†РёСЋ, РєРѕРіРґР° РІ localStorage РѕРєР°Р·Р°Р»СЃСЏ РІСЂРµРґРѕРЅРѕСЃРЅС‹Р№ JSON
(XSS-РїРµР№Р»РѕР°Рґ, РїСЂР°РІРєР° С‡РµСЂРµР· DevTools, С‡СѓР¶РѕРµ СЂР°СЃС€РёСЂРµРЅРёРµ) Рё РїСЂРѕРІРµСЂСЏРµРј,
С‡С‚Рѕ СЃРѕСЃС‚РѕСЏРЅРёРµ РЅРѕСЂРјР°Р»РёР·СѓРµС‚СЃСЏ Рё РЅРёС‡РµРіРѕ РѕРїР°СЃРЅРѕРіРѕ РЅРµ РїСЂРѕРЅРёРєР°РµС‚ РІ UI.
"""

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
script = max(blocks, key=len)

work = Path(tempfile.mkdtemp())
app_js = work / "app.js"
# newline="" вЂ” РЅРµ РґР°С‘Рј Python Р·Р°РјРµРЅСЏС‚СЊ \n РЅР° \r\n (РёРЅР°С‡Рµ СЂРµРіРµРєСЃС‹ СЃ \n РЅРµ РјР°С‚С‡Р°С‚СЃСЏ)
with open(app_js, "w", encoding="utf-8", newline="") as f:
    f.write(script)

harness = r"""
const fs = require('fs');
const src = fs.readFileSync(process.argv[2], 'utf8');

// Р’С‹СЂРµР·Р°РµРј РЅСѓР¶РЅС‹Рµ РѕРїСЂРµРґРµР»РµРЅРёСЏ: PILLARS, COURSES, РєРѕРЅСЃС‚Р°РЅС‚С‹, sanitize-С„СѓРЅРєС†РёРё,
// DEFAULT_STATE Рё loadState. DOM РЅРµ С‚СЂРѕРіР°РµРј.
function grab(pattern) {
  const m = src.match(pattern);
  if (!m) { console.error('NOT FOUND: ' + pattern); process.exit(2); }
  return m[0];
}
const parts = [
  // COURSES РІС‹Р·С‹РІР°РµС‚ courseArt() РїСЂРё СЃРѕР·РґР°РЅРёРё РѕР±СЉРµРєС‚Р° вЂ” Р·Р°РіР»СѓС€Р°РµРј Р°СЂС‚-С„СѓРЅРєС†РёРё,
  // РѕРЅРё РґР»СЏ РїСЂРѕРІРµСЂРєРё loadState РЅРµ РЅСѓР¶РЅС‹.
  'const courseArt = () => "data:,"; const lessonArt = () => "data:,";',
  grab(/const PILLARS = \[[\s\S]*?\n        \];/),
  grab(/const COURSES = \[[\s\S]*?\n        \];/),
  grab(/const STORAGE_KEY = [^\n]+/),
  grab(/const DEFAULT_STATE = \{[\s\S]*?\n        \};/),
  grab(/function sanitizeNumber[\s\S]*?\n        \}/),
  grab(/function sanitizeText[\s\S]*?\n        \}/),
  grab(/function loadState\(\)[\s\S]*?\n        \}\n\n        function saveState/),
];
// Р РµРіРµРєСЃ РІС‹С€Рµ Р·Р°С…РІР°С‚С‹РІР°РµС‚ Рё Р·Р°РіРѕР»РѕРІРѕРє saveState вЂ” РѕС‚СЂРµР·Р°РµРј РµРіРѕ, РѕСЃС‚Р°РІР»СЏСЏ
// С‚РѕР»СЊРєРѕ С‚РµР»Рѕ loadState СЃ Р·Р°РєСЂС‹РІР°СЋС‰РµР№ СЃРєРѕР±РєРѕР№.
parts[parts.length - 1] = parts[parts.length - 1]
  .replace(/\n\n        function saveState$/, "\n");

// Р¤РµР№РєРѕРІС‹Р№ localStorage СЃ РѕС‚СЂР°РІР»РµРЅРЅС‹РјРё РґР°РЅРЅС‹РјРё.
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
  skills: ['<script>alert(1)</script>', 42, 'РќР°РІС‹Рє'],
  stats: { mind: { xp: '<b>' }, body: { xp: -9999 }, evil: { xp: 5 } },
  watchedVideos: { 'c_english:d1': true, '<img>': true, 'c_english:d2': 'yes' },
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

console.log('--- poisoned localStorage normalisation ---');
check('username stripped of markup', !/[<>]/.test(s.username), s.username);
check('sfx falls back to default', s.sfx === sandbox.DEFAULT_STATE.sfx, s.sfx);
check('sfxVol clamped <=100', s.sfxVol <= 100 && s.sfxVol >= 0, s.sfxVol);
check('musicVol clamped >=0', s.musicVol >= 0, s.musicVol);
check('streak is finite number', typeof s.streak === 'number' && isFinite(s.streak), s.streak);
check('englishDay >= 1', s.englishDay >= 1, s.englishDay);
check('selectedPillar is valid', sandbox.PILLARS.some(p => p.id === s.selectedPillar), s.selectedPillar);
check('courseFilter is valid', ['all', ...sandbox.PILLARS.map(p => p.id)].includes(s.courseFilter), s.courseFilter);
check('completedCourses deduped & filtered', JSON.stringify(s.completedCourses) === '["c_english"]', s.completedCourses);
check('skills only strings, markup stripped',
      s.skills.every(x => typeof x === 'string' && !/[<>]/.test(x)), s.skills);
check('stats.xp non-negative numbers',
      sandbox.PILLARS.every(p => typeof s.stats[p.id].xp === 'number' && s.stats[p.id].xp >= 0),
      Object.fromEntries(sandbox.PILLARS.map(p => [p.id, s.stats[p.id].xp])));
check('stats has no injected keys', !('evil' in s.stats), Object.keys(s.stats));
check('watchedVideos filtered to valid keys',
      Object.keys(s.watchedVideos).every(k => /^[a-z0-9_]+:d\d+$/i.test(k)), s.watchedVideos);
check('rivals sanitised', s.rivals.every(r => typeof r.username === 'string' && !/[<>]/.test(r.username)),
      s.rivals.map(r => r.username));

console.log('\nFAILURES: ' + failures);
process.exit(failures ? 1 : 0);
"""

h = work / "harness.js"
h.write_text(harness, encoding="utf-8")
r = subprocess.run([NODE, str(h), str(app_js)], capture_output=True, text=True, encoding="utf-8", errors="replace")
print(r.stdout)
if r.returncode != 0:
    print(r.stderr[:4000])
    sys.exit(1)
print("LOADSTATE HARDENING VERIFIED")
