"""РР·РІР»РµРєР°РµС‚ <script>-Р±Р»РѕРє РёР· index.html Рё РїСЂРѕРІРµСЂСЏРµС‚ РµРіРѕ СЃРёРЅС‚Р°РєСЃРёСЃ С‡РµСЂРµР· Node.

Р”РѕРїРѕР»РЅРёС‚РµР»СЊРЅРѕ РїСЂРѕРіРѕРЅСЏРµС‚ В«Р°С‚Р°РєРёВ» РЅР° С„СѓРЅРєС†РёРё СЌРєСЂР°РЅРёСЂРѕРІР°РЅРёСЏ, С‡С‚РѕР±С‹ РїРѕРґС‚РІРµСЂРґРёС‚СЊ,
С‡С‚Рѕ XSS-РїРµР№Р»РѕР°РґС‹ РЅРµР№С‚СЂР°Р»РёР·СѓСЋС‚СЃСЏ, Р° РЅРµ РїСЂРѕСЃС‚Рѕ РІС‹РіР»СЏРґСЏС‚ Р±РµР·РѕРїР°СЃРЅРѕ.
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

# Р›РѕРіРёРєР° РїСЂРёР»РѕР¶РµРЅРёСЏ вЂ” СЌС‚Рѕ РџРћРЎР›Р•Р”РќРР™ inline <script> (Р±РµР· Р°С‚СЂРёР±СѓС‚РѕРІ src).
# Р‘РѕР»РµРµ СЂР°РЅРЅРµРµ РІС…РѕР¶РґРµРЅРёРµ "<script>" РІСЃС‚СЂРµС‡Р°РµС‚СЃСЏ РІРЅСѓС‚СЂРё HTML-РєРѕРјРјРµРЅС‚Р°СЂРёСЏ CSP.
blocks = re.findall(r"<script>([\s\S]*?)</script>", text)
if not blocks:
    print("FAIL: inline <script> not found")
    sys.exit(1)
script = max(blocks, key=len)
print(f"extracted inline script: {len(script)} chars, {script.count(chr(10))+1} lines")

work = Path(tempfile.mkdtemp())

# 1) СЃРёРЅС‚Р°РєСЃРёСЃ
app_js = work / "app.js"
app_js.write_text(script, encoding="utf-8")
r = subprocess.run([NODE, "--check", str(app_js)], capture_output=True, text=True, encoding="utf-8", errors="replace")
if r.returncode != 0:
    print("FAIL: syntax error\n", r.stderr[:3000])
    sys.exit(1)
print("PASS: syntax OK")

# 2) С„СѓРЅРєС†РёРѕРЅР°Р»СЊРЅС‹Р№ С‚РµСЃС‚ СЌРєСЂР°РЅРёСЂРѕРІР°РЅРёСЏ РІ РёР·РѕР»РёСЂРѕРІР°РЅРЅРѕРј РєРѕРЅС‚РµРєСЃС‚Рµ
harness = r"""
const fs = require('fs');
const src = fs.readFileSync(process.argv[2], 'utf8');

// Р”РѕСЃС‚Р°С‘Рј С‚РѕР»СЊРєРѕ С‡РёСЃС‚С‹Рµ С„СѓРЅРєС†РёРё (Р±РµР· РѕР±СЂР°С‰РµРЅРёСЏ Рє DOM РїСЂРё РѕРїСЂРµРґРµР»РµРЅРёРё).
const fnSrc = [];
// safeYtId Р·Р°РІРёСЃРёС‚ РѕС‚ РєРѕРЅСЃС‚Р°РЅС‚С‹ YT_ID_RE вЂ” Р·Р°Р±РёСЂР°РµРј РµС‘ РѕС‚РґРµР»СЊРЅРѕ.
const constMatch = src.match(/const YT_ID_RE = [^\n]+/);
if (constMatch) fnSrc.push(constMatch[0]);
for (const name of ['escHtml', 'safeUrl', 'safeYtId']) {
  const re = new RegExp('function ' + name + '[\\s\\S]*?\\n        \\}', 'm');
  const mm = src.match(re);
  if (!mm) { console.error('NOT FOUND: ' + name); process.exit(2); }
  fnSrc.push(mm[0]);
}
eval(fnSrc.join('\n') + '\nglobalThis.__escHtml = escHtml; globalThis.__safeUrl = safeUrl; globalThis.__safeYtId = safeYtId;');

const payloads = [
  '<script>alert(1)</script>',
  '"><script>alert(1)</script>',
  "'><img src=x onerror=alert(1)>",
  '<img src=x onerror=alert(1)>',
  '<svg onload=alert(1)>',
  'javascript:alert(1)',
  '</div><iframe src=//evil>',
  '`${alert(1)}`',
  '"><iframe srcdoc="<script>alert(1)</script>">',
];

let failures = 0;
console.log('\n--- escHtml neutralises payloads ---');
for (const p of payloads) {
  const out = __escHtml(p);
  const dangerous = /<|>|"|'|`/.test(out);
  console.log((dangerous ? 'FAIL ' : 'OK   ') + JSON.stringify(p) + ' -> ' + JSON.stringify(out));
  if (dangerous) failures++;
}

console.log('\n--- safeYtId rejects hostile ids ---');
const badIds = ['"><script>alert(1)</script>', 'javascript:alert(1)', 'short', 'a-b_c-d-e_f-g', 'AAAAAAAAAAA"'];
for (const id of badIds) {
  const out = __safeYtId(id);
  const ok = out === '';
  console.log((ok ? 'OK   ' : 'FAIL ') + JSON.stringify(id) + ' -> ' + JSON.stringify(out));
  if (!ok) failures++;
}
const goodId = 'dQw4w9WgXcQ';
if (__safeYtId(goodId) !== goodId) { console.log('FAIL: valid id rejected'); failures++; }
else console.log('OK   valid id accepted');

console.log('\n--- safeUrl blocks javascript:/data: ---');
const urls = ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x'];
for (const u of urls) {
  const out = __safeUrl(u);
  const ok = out === '';
  console.log((ok ? 'OK   ' : 'FAIL ') + JSON.stringify(u) + ' -> ' + JSON.stringify(out));
  if (!ok) failures++;
}
if (__safeUrl('https://ok.example/a') === '') { console.log('FAIL: https rejected'); failures++; }
else console.log('OK   https accepted');

console.log('\nFAILURES: ' + failures);
process.exit(failures ? 1 : 0);
"""
h = work / "harness.js"
h.write_text(harness, encoding="utf-8")
r2 = subprocess.run([NODE, str(h), str(app_js)], capture_output=True, text=True, encoding="utf-8", errors="replace")
print(r2.stdout)
if r2.returncode != 0:
    print(r2.stderr[:3000])
    sys.exit(1)
print("ALL FRONTEND CHECKS PASSED")
