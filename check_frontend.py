"""Извлекает <script>-блок из index.html и проверяет его синтаксис через Node.

Дополнительно прогоняет «атаки» на функции экранирования, чтобы убедиться,
что XSS-пейлоады нейтрализуются, а не просто выглядят безопасно.
"""

import re
import subprocess
import sys
import tempfile
from pathlib import Path

NODE = r"C:\Users\Daniil\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
HTML = Path(__file__).parent.parent / "life-os-frontend" / "index.html"

text = HTML.read_text(encoding="utf-8")

# Логика приложения — самый длинный inline <script>. Более раннее вхождение
# "<script>" встречается внутри HTML-комментария с описанием CSP.
blocks = re.findall(r"<script>([\s\S]*?)</script>", text)
if not blocks:
    print("FAIL: inline <script> не найден")
    sys.exit(1)
script = max(blocks, key=len)
print(f"извлечён скрипт: {len(script)} символов, {script.count(chr(10)) + 1} строк")

work = Path(tempfile.mkdtemp())

app_js = work / "app.js"
# newline="" — не даём Python заменить \n на \r\n (иначе регулярки с \n не совпадут)
with open(app_js, "w", encoding="utf-8", newline="") as f:
    f.write(script)

# 1) синтаксис
r = subprocess.run([NODE, "--check", str(app_js)], capture_output=True,
                   text=True, encoding="utf-8", errors="replace")
if r.returncode != 0:
    print("FAIL: синтаксическая ошибка\n", r.stderr[:3000])
    sys.exit(1)
print("PASS: синтаксис корректен")

# 2) функциональная проверка экранирования
harness = r"""
const fs = require('fs');
const src = fs.readFileSync(process.argv[2], 'utf8');

const fnSrc = [];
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
console.log('\n--- escHtml нейтрализует пейлоады ---');
for (const p of payloads) {
  const out = __escHtml(p);
  const dangerous = /<|>|"|'|`/.test(out);
  console.log((dangerous ? 'FAIL ' : 'OK   ') + JSON.stringify(p) + ' -> ' + JSON.stringify(out));
  if (dangerous) failures++;
}

console.log('\n--- safeYtId отвергает опасные id ---');
const badIds = ['"><script>alert(1)</script>', 'javascript:alert(1)', 'short', 'a-b_c-d-e_f-g', 'AAAAAAAAAAA"'];
for (const id of badIds) {
  const out = __safeYtId(id);
  const ok = out === '';
  console.log((ok ? 'OK   ' : 'FAIL ') + JSON.stringify(id) + ' -> ' + JSON.stringify(out));
  if (!ok) failures++;
}
const goodId = 'dQw4w9WgXcQ';
if (__safeYtId(goodId) !== goodId) { console.log('FAIL: валидный id отвергнут'); failures++; }
else console.log('OK   валидный id принят');

console.log('\n--- safeUrl блокирует javascript:/data: ---');
const urls = ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x'];
for (const u of urls) {
  const out = __safeUrl(u);
  const ok = out === '';
  console.log((ok ? 'OK   ' : 'FAIL ') + JSON.stringify(u) + ' -> ' + JSON.stringify(out));
  if (!ok) failures++;
}
if (__safeUrl('https://ok.example/a') === '') { console.log('FAIL: https отвергнут'); failures++; }
else console.log('OK   https принят');

console.log('\nFAILURES: ' + failures);
process.exit(failures ? 1 : 0);
"""
h = work / "harness.js"
h.write_text(harness, encoding="utf-8")
r2 = subprocess.run([NODE, str(h), str(app_js)], capture_output=True,
                    text=True, encoding="utf-8", errors="replace")
print(r2.stdout)
if r2.returncode != 0:
    print(r2.stderr[:3000])
    sys.exit(1)

# ---------------------------------------------------------------------------
# 3) Модули js/*.js
# Раньше проверялся только inline-скрипт index.html. Модули (цели, дневник,
# настроение, привычки, коуч, согласие) живут отдельными файлами и оставались
# без проверки — синтаксическая ошибка в них ломала бы только свою вкладку,
# но заметить это было нечем.
# ---------------------------------------------------------------------------
JS_DIR = HTML.parent / "js"
print("\n--- модули js/*.js ---")

if not JS_DIR.is_dir():
    print("FAIL: каталог js/ отсутствует")
    sys.exit(1)

modules = sorted(JS_DIR.glob("*.js"))
if not modules:
    print("FAIL: в js/ нет файлов")
    sys.exit(1)

module_failures = 0
for path in modules:
    # 3.1 синтаксис
    r = subprocess.run([NODE, "--check", str(path)], capture_output=True,
                       text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        print(f"FAIL {path.name}: синтаксическая ошибка")
        print(r.stderr[:1500])
        module_failures += 1
        continue

    src = path.read_text(encoding="utf-8")

    # 3.2 запрещённые конструкции (они ломают CSP и позволяют XSS)
    # Сначала вырезаем комментарии: упоминание «new Function» в комментарии
    # — это документирование запрета, а не его нарушение.
    code_only = re.sub(r"/\*[\s\S]*?\*/", "", src)
    code_only = re.sub(r"(?m)^\s*//.*$", "", code_only)
    code_only = re.sub(r"//[^\n]*", "", code_only)

    problems = []
    for bad, why in (("eval(", "eval запрещён CSP"),
                     ("new Function", "new Function запрещён CSP"),
                     ("document.write", "document.write ломает документ")):
        if bad in code_only:
            # номер строки ищем в исходнике для удобства правки
            for line_no, line in enumerate(src.splitlines(), 1):
                stripped = re.sub(r"/\*[\s\S]*?\*/", "", line)
                stripped = stripped.split("//")[0]
                if bad in stripped:
                    problems.append(f"{bad} ({why}) строка {line_no}")
                    break
            else:
                problems.append(f"{bad} ({why})")

    # 3.3 модуль обязан сообщить о загрузке; файлы только с данными
    # (vocab_data, vocab_extra, course_plan_data, course_deep_extra) регистрацию
    # не делают — они публикуют window.VOCAB_BASE / window.VOCAB_EXTRA /
    # window.COURSE_PLAN / window.DEEP_EXTRA_MORE, и это проверяют
    # check_vocab_extra.js, course_plan.py и check_course_deep_extra.js.
    if "__MODULES" not in src and not path.stem.startswith(("vocab_data", "vocab_extra",
                                                            "course_plan_data",
                                                            "course_deep_extra",
                                                            "explain_topics")):
        problems.append("не публикует window.__MODULES[name]")

    if problems:
        print(f"FAIL {path.name}:")
        for p in problems:
            print("     - " + p)
        module_failures += 1
    else:
        print(f"OK   {path.name} ({len(src)} байт)")

print(f"\nмодулей проверено: {len(modules)}, проблем: {module_failures}")
if module_failures:
    sys.exit(1)

print("ВСЕ ПРОВЕРКИ ФРОНТЕНДА ПРОЙДЕНЫ")
