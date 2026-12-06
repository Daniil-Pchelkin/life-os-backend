"""Проверка целостности index.html после правок.

* теги head/script/style сбалансированы;
* все id, на которые ссылается JS через getElementById, существуют в разметке;
* CSP присутствует и не разрешает wildcard в script-src;
* в коде нет оставшихся `eval(` / `new Function` / `document.write`.
"""

import re
import sys
from pathlib import Path

HTML = Path(__file__).parent.parent / "life-os-frontend" / "index.html"
text = HTML.read_text(encoding="utf-8")
errors = []

# Для подсчёта тегов убираем HTML-комментарии: упоминание тега в комментарии
# не создаёт реальный элемент и ломает наивный подсчёт.
text_no_comments = re.sub(r"<!--[\s\S]*?-->", "", text)
# тег может упоминаться и в JS-комментарии («подписка на load НЕ у <head>»):
# это тоже не элемент, поэтому чистим и комментарии внутри скриптов
text_no_comments = re.sub(r"/\*[\s\S]*?\*/", "", text_no_comments)

# 1) баланс ключевых тегов
for tag in ("html", "head", "body"):
    o = len(re.findall(rf"<{tag}[\s>]", text_no_comments))
    c = len(re.findall(rf"</{tag}>", text_no_comments))
    print(f"<{tag}>: open={o} close={c}")
    if o != c:
        errors.append(f"несбалансированный <{tag}>")

script_open = len(re.findall(r"<script[\s>]", text_no_comments))
script_close = len(re.findall(r"</script>", text_no_comments))
print(f"<script>: open={script_open} close={script_close}")
# Код может содержать строку '<script' внутри JS (например, создание тега
# для загрузки модуля) и в комментариях к коду. Такой текст — не тег, но
# наивный подсчёт его видит. Разрешаем расхождение ровно на число таких
# строк: в кавычках ('<script') и в бэктиках (`<script`), плюс упоминания
# вида "<script> и в тексте" — считаем их по префиксу, иначе одна лишняя
# строка в комментарии роняет проверку.
embedded_open = len(re.findall(r"""["'`]\s*<script\b""", text_no_comments))
embedded_close = len(re.findall(r"""["'`]\s*</script\b""", text_no_comments))
if embedded_open or embedded_close:
    print(f"  (строк в JS: open={embedded_open} close={embedded_close})")
# Открывающие теги, не являющиеся реальной разметкой: строки '<script'
# внутри JS (динамическая загрузка модулей). Вычитаем их из подсчёта.
script_open_real = script_open - embedded_open
print(f"<script>: реальных открывающих={script_open_real} закрывающих={script_close}")
if script_open_real != script_close:
    errors.append("несбалансированный <script>")

# 2) все getElementById(...) имеют соответствующий id= в разметке
ids_used = set(re.findall(r"""getElementById\(["']([A-Za-z0-9_-]+)["']""", text))
ids_defined = set(re.findall(r"""\bid="([A-Za-z0-9_-]+)\"""", text))
# часть id создаётся динамически в шаблонных строках
ids_dynamic = set(re.findall(r"""id=["']?([A-Za-z0-9_-]*?)\$\{""", text))
# …либо модулями из js/*.js: их разметка живёт в отдельных файлах, а не в
# index.html. Собираем все id="..." оттуда, чтобы theme-switch и подобные
# не считались опечатками.
js_dir = Path(__file__).parent.parent / "life-os-frontend" / "js"
if js_dir.is_dir():
    for js_path in js_dir.glob("*.js"):
        try:
            js_src = js_path.read_text(encoding="utf-8")
        except OSError:
            continue
        ids_defined |= set(re.findall(r"""\bid=["']([A-Za-z0-9_-]+)["']""", js_src))
        # внутренние константы вида SWITCH_ID = "theme-switch": модуль сам
        # создаёт такой элемент из шаблона в рантайме
        ids_defined |= set(re.findall(
            r"""\b[A-Z][A-Z0-9_]*(?:_ID|_EL|_HOST)\s*=\s*["']([A-Za-z0-9_-]+)["']""",
            js_src))
missing = {i for i in ids_used if i not in ids_defined and not any(i.startswith(d) for d in ids_dynamic if d)}
# Мёртвые зоны: панель БИО-СКАНЕРА (scanner-svg, pillar-inspector, tele-table,
# vital-balance, kpi-courses) убрана с главной по просьбе пользователя, а
# соответствующие функции остались с защитой `if (!host) return;`. Такой
# id сознательно НЕ существует в разметке — ему место в списке, а не в ошибке.
ALLOWED_MISSING_IDS = {
    "scanner-svg", "pillar-inspector", "tele-table", "vital-balance", "kpi-courses",
    # полоска «часть приложения не загрузилась» создаётся в рантайме
    # функцией showModuleBanner() при сбое загрузки модуля
    "module-banner",
}
unexpected = missing - ALLOWED_MISSING_IDS
print(f"ids used={len(ids_used)} defined={len(ids_defined)} dynamic={len(ids_dynamic)}")
if unexpected:
    errors.append(f"getElementById на несуществующие id: {sorted(unexpected)}")

# 3) CSP
csp = re.search(r'http-equiv="Content-Security-Policy"\s+content="([^"]+)"', text, re.S)
if not csp:
    errors.append("CSP-мета отсутствует")
else:
    policy = " ".join(csp.group(1).split())
    print("CSP:", policy[:160], "...")
    if "script-src" not in policy:
        errors.append("CSP без script-src")
    if re.search(r"script-src[^;]*\*", policy):
        errors.append("CSP script-src содержит wildcard")
    for directive in ("object-src 'none'", "base-uri 'none'", "frame-ancestors"):
        if directive not in policy:
            errors.append(f"CSP без '{directive}'")

# 4) запрещённые небезопасные конструкции
forbidden = {
    r"\beval\s*\(": "eval()",
    r"new\s+Function\s*\(": "new Function()",
    r"document\.write": "document.write",
    r"innerHTML\s*=\s*[^`\"]*\+\s*[A-Za-z_$]": "конкатенация в innerHTML",
}
for pat, name in forbidden.items():
    hits = re.findall(pat, text)
    print(f"{name}: {len(hits)}")
    if hits:
        errors.append(f"найдено {name}: {len(hits)}")

# 5) rel=noopener на всех target=_blank
blank = re.findall(r'<a[^>]*target="_blank"[^>]*>', text)
bad_blank = [b for b in blank if "noopener" not in b]
print(f'target="_blank" anchors: {len(blank)}, без noopener: {len(bad_blank)}')
if bad_blank:
    errors.append(f"target=_blank без noopener: {bad_blank[:3]}")

# 6) РЕГРЕССИЯ ВИДЕО: YouTube не играет при no-referrer и в sandbox.
#    Подробности: error 153 = плееру не передали Referer; sandbox блокирует
#    скрипты плеера. Эти два атрибута уже один раз ломали воспроизведение.
print("\n--- YouTube iframe ---")
ref_meta = re.search(r'<meta name="referrer" content="([^"]+)"', text)
ref_val = ref_meta.group(1) if ref_meta else ""
print(f"referrer meta: {ref_val!r}")
if ref_val == "no-referrer":
    errors.append("referrer = no-referrer ломает воспроизведение YouTube (Error 153)")

iframe_src = re.findall(r"<iframe[^>]*youtube[^>]*>", text)
print(f"youtube iframes: {len(iframe_src)}")
for tag in iframe_src:
    if "sandbox=" in tag:
        errors.append("sandbox на YouTube-iframe блокирует плеер")
    if 'referrerpolicy="no-referrer"' in tag:
        errors.append("referrerpolicy=no-referrer на YouTube-iframe (Error 153)")
    if "referrerpolicy" not in tag:
        errors.append("на YouTube-iframe нет referrerpolicy")
    if "allowfullscreen" not in tag:
        errors.append("на YouTube-iframe нет allowfullscreen")

if errors:
    print("\nFAILED:")
    for e in errors:
        print("  -", e)
    sys.exit(1)
print("\nHTML INTEGRITY OK")
