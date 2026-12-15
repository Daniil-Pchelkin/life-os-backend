"""Проверки для life-os-backend/export_pdf.py и маршрутов /export/* в main.py.

Запуск: py -3 check_export_pdf.py  (из папки life-os-backend)
Успех — код выхода 0, каждая проверка печатает OK.

Что проверяем:
  * PDF начинается с %PDF и заканчивается %%EOF, xref на месте;
  * размер > 1 КБ даже на пустом состоянии;
  * в PDF встроен TrueType-шрифт DejaVu с кириллицей (FontFile2 + ToUnicode),
    а текст извлекается русскими буквами (через pypdf, если установлен);
  * мусорные состояния не роняют генератор;
  * /export/pdf и /export/info есть в app.routes после import main;
  * в исходнике main.py новые маршруты стоят ПОСЛЕ последнего старого
    (маршруты только добавлены в конец, ничего не переписано) и
    используют require_active_access + лимитер, как остальные;
  * filename в Content-Disposition — synapse-history-ГГГГ-ММ-ДД.pdf.
"""

import ast
import os
import re
import sys
from datetime import datetime

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

failures = []
passes = 0


def check(name, cond, detail=""):
    global passes
    if cond:
        passes += 1
        print("OK   %s" % name)
    else:
        failures.append(name)
        print("FAIL %s%s" % (name, (" — " + str(detail)) if detail else ""))


def section(title):
    print("\n-- %s" % title)


import export_pdf  # noqa: E402

NOW = datetime(2026, 12, 5, 9, 0)

# ---------------------------------------------------------------------------
section("1. структура PDF")

FULL = {
    "username": "Дмитрий",
    "moodLog": [{"date": "2026-12-0%d" % i, "score": i,
                 "note": "Настроение было нормальным" if i == 3 else ""}
                for i in range(1, 8)],
    "habits": [{"id": "h1", "name": "Зарядка"}],
    "habitLog": [{"date": "2026-12-03", "habitId": "h1", "count": 1}],
    "completedCourses": ["c1", "c2"],
    "stats": {"mind": {"xp": 240}, "body": {"xp": 60}},
    "goals": [{"title": "Прочитать книгу", "done": False}],
    "modules": {
        "finance": {"ops": [{"kind": "expense", "amount": 350, "cat": "food",
                             "date": "2026-12-03", "note": "обед"}]},
        "calories": {"log": [{"d": "2026-12-03", "kc": 450}], "water": [{"d": "2026-12-03", "ml": 250}]},
        "health2": {"symptoms": [{"date": "2026-12-02", "items": [{"sid": "head", "level": 2}]}]},
    },
}

pdf = export_pdf.generate_pdf(FULL, NOW)
check("PDF начинается с %PDF", pdf[:5] == b"%PDF-", pdf[:8])
check("PDF больше 1 КБ", len(pdf) > 1024, len(pdf))
check("PDF заканчивается %%EOF", pdf.rstrip().endswith(b"%%EOF"), pdf[-20:])
check("PDF содержит startxref", b"startxref" in pdf)
page_re = re.compile(rb"/Type\s*/Page\b")


def page_count(data):
    return len(page_re.findall(data))


def extracted_text(data):
    """Текст PDF через pypdf, если он установлен (иначе None)."""
    try:
        import io
        import pypdf
    except Exception:
        return None
    try:
        reader = pypdf.PdfReader(io.BytesIO(data))
        return "\n".join((p.get_text() if hasattr(p, "get_text") else p.extract_text()) or ""
                         for p in reader.pages), len(reader.pages)
    except Exception:
        return None


check("PDF — число страниц в допустимых пределах",
      1 <= page_count(pdf) <= export_pdf.MAX_PAGES, page_count(pdf))

m = re.search(br"startxref\s+(\d+)\s+%%EOF", pdf)
check("startxref — число", bool(m))
if m:
    off = int(m.group(1))
    check("startxref указывает на 'xref'", pdf[off:off + 4] == b"xref", pdf[off:off + 8])

# xref-таблица: все смещения валидны
if b"xref" in pdf:
    xref_start = pdf.rindex(b"\nxref\n") + 1
    first_off_line = re.search(br"0 (\d+)\n", pdf[xref_start:xref_start + 60])
    check("xref: объявлен размер таблицы", bool(first_off_line))
    if first_off_line:
        count = int(first_off_line.group(1))
        entries = re.findall(br"(\d{10}) 00000 n ", pdf[xref_start:xref_start + 4000])
        check("xref: записей на 1 меньше объявленного",
              len(entries) == count - 1, (len(entries), count))
        ok_offsets = True
        for i, e in enumerate(entries, start=1):
            pos = int(e)
            if pdf[pos:pos + len(b"%d 0 obj" % i)] != b"%d 0 obj" % i:
                ok_offsets = False
                break
        check("xref: смещения ведут на нужные объекты", ok_offsets)

check("в PDF встроен TrueType-шрифт (FontFile2)", b"/FontFile2" in pdf)
check("в PDF есть ToUnicode CMap", b"/ToUnicode" in pdf)
check("встроен DejaVu Sans (кириллица)", b"DejaVuSans" in pdf and b"DejaVuSans-Bold" in pdf)
full_text = extracted_text(pdf)
if full_text is not None:
    text, n_pages = full_text
    check("текст извлекается и страницы совпадают", n_pages == page_count(pdf),
          (n_pages, page_count(pdf)))
    check("русский текст без транслита: имя", "Дмитрий" in text)
    check("русский текст без транслита: заметка",
          "Настроение было нормальным" in text)
    check("в тексте нет транслита", "Nastroenie" not in text and "Dmitrij" not in text)
else:
    print("SKIP текстовые проверки: pypdf не установлен")

section("2. пустое состояние")

empty = export_pdf.generate_pdf({}, NOW)
check("пустое состояние: PDF валиден", empty[:5] == b"%PDF-" and len(empty) > 1024, len(empty))
empty_text = extracted_text(empty)
if empty_text is not None:
    check("пустое состояние: честная строка про нет данных", "нет данных" in empty_text[0])
    check("пустое состояние: имя по умолчанию и прочерки",
          "Пользователь Synapse" in empty_text[0] and "—" in empty_text[0])
else:
    check("пустое состояние: встроенный шрифт с кириллицей",
          b"/FontFile2" in empty and b"/ToUnicode" in empty)

section("3. мусор не роняет генератор")

GARBAGE = [
    None, 42, "строка", [], [1, 2, 3], {"moodLog": "нет"}, {"moodLog": [None, 1, "x", {}]},
    {"habitLog": [{"date": 1e20, "habitId": None}]},
    {"modules": {"finance": {"ops": [{"amount": "не число"}, {"amount": float("nan")}]}}},
    {"modules": {"calories": {"log": [{"d": "9999-99-99", "kc": -5}]}}},
    {"modules": "не словарь"},
    {"goals": [{"title": None}, "просто строка", {"title": "Цель"}]},
    {"sleepLog": [{"date": "31.02.2026", "hours": 99}]},
]
garbage_ok = True
garbage_sizes = []
for i, item in enumerate(GARBAGE):
    try:
        out = export_pdf.generate_pdf(item, NOW)
        garbage_sizes.append(len(out))
        if not (out[:5] == b"%PDF-" and out.rstrip().endswith(b"%%EOF")):
            garbage_ok = False
    except Exception as exc:  # noqa: BLE001
        garbage_ok = False
        print("   на мусоре %d исключение: %r" % (i, exc))
check("13 мусорных состояний -> валидный PDF", garbage_ok, garbage_sizes)

section("4. транслит и экранирование")

check("транслит кириллицы", export_pdf.translit("Привет, мир") == "Privet, mir",
      export_pdf.translit("Привет, мир"))
check("транслит ё/ж/щ", export_pdf.translit("ёж щука") == "ezh shchuka",
      export_pdf.translit("ёж щука"))
check("транслит латиницы не меняется", export_pdf.translit("Synapse 2026") == "Synapse 2026")
check("транслит эмодзи -> ?", export_pdf.translit("ок 🙂") == "ok ?", export_pdf.translit("ок 🙂"))
esc = export_pdf._escape("a(b)c\\d")
check("скобки и обратный слэш экранированы", esc == "a\\(b\\)c\\\\d", esc)

danger = {"goals": [{"title": ") Tj ET Q (\\x" * 3}]}
try:
    d = export_pdf.generate_pdf(danger, NOW)
    check("опасные скобки в данных не ломают PDF", d[:5] == b"%PDF-")
except Exception as exc:  # noqa: BLE001
    check("опасные скобки в данных не ломают PDF", False, exc)

section("5. имя файла")

check("имя файла по дате", export_pdf.pdf_filename(NOW) == "synapse-history-2026-12-05.pdf",
      export_pdf.pdf_filename(NOW))
check("имя файла без даты — тоже шаблон",
      re.match(r"^synapse-history-\d{4}-\d{2}-\d{2}\.pdf$", export_pdf.pdf_filename()) is not None)

section("6. объём: большое состояние")

big = {"moodLog": [{"date": "2026-%02d-%02d" % (1 + i % 12, 1 + i % 28), "score": 1 + i % 10}
                   for i in range(3000)],
       "goal" + "s": [{"title": "цель номер %d " % i * 5} for i in range(200)]}
big_pdf = export_pdf.generate_pdf(big, NOW)
check("большое состояние собирается", big_pdf[:5] == b"%PDF-", len(big_pdf))
check("большое состояние: страниц больше одной", page_count(big_pdf) > 1,
      page_count(big_pdf))
check("большое состояние: страниц не больше лимита", page_count(big_pdf) <= export_pdf.MAX_PAGES,
      page_count(big_pdf))

section("7. маршруты в main.py")

routes = []
try:
    import main  # noqa: F401

    routes = [getattr(r, "path", "") for r in main.app.routes]
    check("import main не падает", True)
except Exception as exc:  # noqa: BLE001
    check("import main не падает", False, repr(exc))

check("маршрут /export/pdf есть", "/export/pdf" in routes, routes[-6:])
check("маршрут /export/info есть", "/export/info" in routes)
check("маршрут /reports/summary есть", "/reports/summary" in routes)
check("маршруты только добавлялись: /state не пострадал",
      "/state" in routes and "/access" in routes)

with open(os.path.join(HERE, "main.py"), encoding="utf-8") as f:
    src = f.read()
tree = ast.parse(src)

old_tail = src.index("async def arena_moderate(")
new_block = src.index("export_pdf_route")
check("новые маршруты стоят ПОСЛЕ последнего старого маршрута", new_block > old_tail,
      (old_tail, new_block))

pdf_fn = None
for node in tree.body:
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == "export_pdf_route":
        pdf_fn = node
check("export_pdf_route найден на верхнем уровне", pdf_fn is not None)
if pdf_fn is not None:
    seg = ast.get_source_segment(src, pdf_fn) or ""
    check("/export/pdf: зависит от require_active_access", "Depends(require_active_access)" in seg)
    check("/export/pdf: лимитер WRITE_LIMITER", "enforce_rate_limit(WRITE_LIMITER" in seg)
    check("/export/pdf: application/pdf", 'media_type="application/pdf"' in seg)
    check("/export/pdf: Content-Disposition attachment", 'attachment; filename="%s"' in seg)
    check("/export/pdf: нет записи на диск", "open(" not in seg and "write(" not in seg.replace("write_text", ""))
    check("/export/pdf: проверка размера", "_pdf_check_size(body)" in seg)
    check("/export/pdf: проверка глубины", "_pdf_check_depth(body)" in seg)
    check("/export/pdf: записи на диск нет вообще (модуль)", "open(" not in src[new_block:])


section("8. литерал маршрута читается как POST")

pdf_decorators = []
for node in tree.body:
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == "export_pdf_route":
        for dec in node.decorator_list:
            if isinstance(dec, ast.Call) and isinstance(dec.func, ast.Attribute):
                args = [a.value for a in dec.args if isinstance(a, ast.Constant)]
                pdf_decorators.append((dec.func.attr, args))
check("export_pdf_route объявлен как POST /export/pdf",
      pdf_decorators == [("post", ["/export/pdf"])], pdf_decorators)

# ---------------------------------------------------------------------------
print("\n%d проверок пройдено, %d провалено" % (passes, len(failures)))
if failures:
    print("ПРОВАЛЕНО: " + ", ".join(failures))
    sys.exit(1)
print("ВСЁ ХОРОШО")
sys.exit(0)
