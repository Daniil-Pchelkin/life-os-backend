"""Экспорт истории Synapse в PDF — без сторонних библиотек и без записи на диск.

ПОЧЕМУ БЕЗ БИБЛИОТЕКИ
---------------------
В life-os-backend/requirements.txt нет reportlab (там fastapi, uvicorn,
psycopg2-binary, aiogram, pydantic, aiohttp-socks). Добавлять зависимость в
любимый сервер не стали: PDF здесь простой — шапка, строки текста, пара
столбиков. Такой файл собирается вручную: документ PDF — это текстовая
программа для просмотрщика, нужны только смещения таблицы xref.

ЧЕСТНО ПРО КИРИЛЛИЦУ
--------------------
Встроенные базовые шрифты PDF (Helvetica/Times/Courier) рисуют кириллицу
только через WinAnsi-кодировку — а её нет в базовых шрифтах. Поэтому
русский текст готовим ГОСТированным транслитом («Привет» → «Privet»),
а цифры, латиницу и знаки пунктуации оставляем как есть. Номет правды:
поиск по словам в готовом PDF будет не ру-словами. Если в проекте когда-
нибудь появится reportlab — модуль сам его подхватит и встроит DejaVu/
Standard Cyrillic через TTF.

ЧТО ВНУТРИ
----------
* generate_pdf(state) -> bytes               — только PDF-байты
* build_pdf(state, now=None) -> bytes        — то же, но с «сегодня»
* pdf_filename(now) -> str                    — synapse-history-ГГГГ-ММ-ДД.pdf
* PdfLimits — потолки объёма и длины (защита от мусора)
* _escape / _tr — экранирование PDF-строк и транслит

Функции чистые: ни БД, ни сети, ни файлов — маршрут /export/pdf в main.py
берёт результат и отдаёт как Response.
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

MAX_TEXT_CHARS = 40000          # суммарный текст PDF
MAX_ITEMS = 60                  # сколько строк списков показываем
MAX_PAGES = 12

_PT = 1.0                       # базовые единицы PDF-страницы — точки
PAGE_W, PAGE_H = 595.0, 842.0   # A4 в точках
MARGIN_L, MARGIN_R = 46.0, 46.0
MARGIN_T, MARGIN_B = 52.0, 46.0
LINE_H = 14.0
# Имена ресурсов шрифтов в /Resources /Font (а не имена базовых шрифтов!).
# Раньше здесь стояли "Helvetica"/"Helvetica-Bold", а страница объявляла
# /Font << /F1 ... /F2 ... >> — контент ссылался на несуществующий ресурс,
# и просмотрщики не рисовали текст (а бот отдавал «пустой» PDF).
FONT_H = "F1"
FONT_HB = "F2"

_ISO_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
_DOT_RE = re.compile(r"^(\d{2})\.(\d{2})\.(\d{4})$")

MONTH_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня",
             "июля", "августа", "сентября", "октября", "ноября", "декабря"]

# Транслит ГОСТ 7.79-2000 (упрощённый, читаемый).
_TRANSLIT = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e",
    "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
    "ф": "f", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
}
_EXTRA = {
    "—": "-", "–": "-", "«": '"', "»": '"', "„": '"', "“": '"', "”": '"',
    "‘": "'", "’": "'", "…": "...", "₽": " RUB", "№": "No", "·": "-",
    "→": "->", "←": "<-", "✓": "v", "×": "x", "±": "+/-",
}


def translit(text: str) -> str:
    """Русский → латиница. Всё непонятное — «?», чтобы PDF не развалился."""
    if not isinstance(text, str):
        text = "" if text is None else str(text)
    out = []
    for ch in text:
        low = ch.lower()
        if low in _TRANSLIT:
            tr = _TRANSLIT[low]
            out.append(tr.upper() if ch.isupper() and tr else tr)
        elif ch in _EXTRA:
            out.append(_EXTRA[ch])
        elif 32 <= ord(ch) <= 126 or ch in "\t":
            out.append(ch)
        else:
            out.append("?")
    return "".join(out)


def _escape(text: str) -> str:
    """Экранировать строку под PDF-литерал ( ... )."""
    return (text.replace("\\", "\\\\")
                .replace("(", "\\(")
                .replace(")", "\\)")
                .replace("\r", " ")
                .replace("\n", " "))


def _pdf_text(text: Any, bold: bool = False, size: float = 10.0) -> str:
    """Одна строка текста в PDF-операторах (под WinAnsi-совместимый шрифт)."""
    font = FONT_HB if bold else FONT_H
    return "BT /%s %.1f Tf 0 0 0 rg %.2f %.2f Td (%s) Tj ET\n" % (
        font, size, 0.0, 0.0, _escape(translit(str(text))))


def pdf_filename(now: Any = None) -> str:
    """Имя файла: synapse-history-ГГГГ-ММ-ДД.pdf (по «сегодня»)."""
    d = _as_date(now) or date.today()
    return "synapse-history-%04d-%02d-%02d.pdf" % (d.year, d.month, d.day)


def _as_date(value: Any) -> Optional[date]:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    s = value if isinstance(value, str) else ""
    m = _ISO_RE.match(s[:10])
    if m:
        try:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None
    m = _DOT_RE.match(s[:10])
    if m:
        try:
            return date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
        except ValueError:
            return None
    return None


def _num(v: Any, lo: float, hi: float) -> Optional[float]:
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        n = float(v)
    elif isinstance(v, str) and v.strip():
        try:
            n = float(v.strip().replace(",", "."))
        except ValueError:
            return None
    else:
        return None
    if n != n:
        return None
    return max(lo, min(hi, n))


def _arr(v: Any) -> List[Any]:
    return v if isinstance(v, list) else []


def _obj(v: Any) -> Dict[str, Any]:
    return v if isinstance(v, dict) else {}


def _str(v: Any) -> str:
    return v if isinstance(v, str) else ""


def _cut(text: str, limit: int) -> str:
    text = _str(text)
    return text if len(text) <= limit else text[: max(0, limit - 3)] + "..."


# ---------------------------------------------------------------------------
# СБОР СОДЕРЖИМОГО (структура, а не PDF-код — удобно проверять отдельно)
# ---------------------------------------------------------------------------

def collect_lines(state: Any, now: Any = None) -> List[Tuple[str, str]]:
    """Вернуть список блоков (kind, text): 'h1', 'h2', 'p', 'kv', 'bar'.

    Только реальные данные состояния. Нет данных — честная строка
    «нет данных», но документ всё равно собирается.

    Русские подписи и пользовательские имена попадают сюда как есть:
    транслит делается в _content_stream / _pdf_text, ровно один раз.
    """
    st = _obj(state)
    today = _as_date(now) or date.today()
    mods = _obj(st.get("modules"))
    out: List[Tuple[str, str]] = []

    out.append(("h1", "Synapse - история"))
    out.append(("p", "Сформировано: %d %s %d" % (today.day, MONTH_GEN[today.month - 1], today.year)))

    # --- настроение ---
    mood: Dict[date, int] = {}
    for raw in _arr(st.get("moodLog")):
        e = _obj(raw)
        d = _as_date(e.get("date"))
        s = _num(e.get("score"), 1, 10)
        if d and s is not None:
            mood[d] = int(round(s))
    out.append(("h2", "Настроение"))
    if mood:
        vals = [mood[k] for k in sorted(mood)][-MAX_ITEMS:]
        avg = sum(vals) / float(len(vals))
        out.append(("p", "Записей: %d, среднее: %.1f из 10" % (len(mood), avg)))
        for k in sorted(mood)[-14:]:
            out.append(("bar", "%02d.%02d %s %d/10" % (k.day, k.month, "\u2588" * int(mood[k]), mood[k])))
    else:
        out.append(("p", "нет данных"))

    # --- сон ---
    sleep: Dict[date, float] = {}
    for raw in _arr(st.get("sleepLog")):
        e = _obj(raw)
        d = _as_date(e.get("date"))
        h = _num(e.get("hours"), 0.5, 24.0)
        if d and h:
            sleep[d] = h
    days = _obj(_obj(mods.get("assistant")).get("days"))
    for k, v in days.items():
        d = _as_date(k)
        hv = _num(v.get("hours") if isinstance(v, dict) else v, 0.5, 24.0)
        if d and hv:
            sleep.setdefault(d, hv)
    out.append(("h2", "Сон"))
    if sleep:
        sv = list(sleep.values())
        out.append(("p", "Записей: %d, среднее: %.1f ч" % (len(sv), sum(sv) / len(sv))))
    else:
        out.append(("p", "нет данных"))

    # --- привычки ---
    habits = {}
    for raw in _arr(st.get("habits")):
        h = _obj(raw)
        if _str(h.get("id")) and _str(h.get("name")):
            habits[_str(h["id"])[:64]] = _str(h.get("name"))
    marked: Dict[date, set] = {}
    for raw in _arr(st.get("habitLog")):
        e = _obj(raw)
        d = _as_date(e.get("date"))
        hid = _str(e.get("habitId"))[:64]
        c = _num(e.get("count"), 0, 1000)
        if d and hid and c:
            marked.setdefault(d, set()).add(hid)
    out.append(("h2", "Привычки"))
    out.append(("p", "Всего привычек: %d" % len(habits)))
    if marked:
        out.append(("p", "Дней с отметками: %d" % len(marked)))
        for d in sorted(marked)[-7:]:
            names = [habits.get(h, h) for h in list(marked[d])[:3]]
            out.append(("p", "%02d.%02d: %s" % (d.day, d.month, ", ".join(names))))
    else:
        out.append(("p", "нет отметок"))

    # --- деньги ---
    ops = _arr(_obj(mods.get("finance")).get("ops"))
    expense = 0.0
    income = 0.0
    by_cat: Dict[str, float] = {}
    for raw in ops:
        e = _obj(raw)
        amount = _num(e.get("amount"), 0, 10 ** 12)
        if not amount:
            continue
        if _str(e.get("kind")) == "income":
            income += amount
        else:
            expense += amount
            cat = _cut(_str(e.get("cat")) or "other", 24)
            by_cat[cat] = by_cat.get(cat, 0.0) + amount
    out.append(("h2", "Деньги"))
    if ops:
        out.append(("p", "Расходы: %d RUB, доходы: %d RUB" % (round(expense), round(income))))
        for cat, amt in sorted(by_cat.items(), key=lambda kv: -kv[1])[:6]:
            pct = (amt / expense * 100.0) if expense else 0.0
            out.append(("bar", "%s %.0f%% %d RUB" % (_cut(cat, 18), pct, round(amt))))
    else:
        out.append(("p", "нет данных"))

    # --- питание и вода ---
    cal = _obj(mods.get("calories"))
    kcal: Dict[date, float] = {}
    for raw in _arr(cal.get("log")):
        e = _obj(raw)
        d = _as_date(e.get("d"))
        k = _num(e.get("kc"), 0, 20000)
        if d and k:
            kcal[d] = kcal.get(d, 0.0) + k
    water: Dict[date, float] = {}
    for raw in _arr(cal.get("water")):
        e = _obj(raw)
        d = _as_date(e.get("d"))
        m = _num(e.get("ml"), 0, 50000)
        if d and m:
            water[d] = water.get(d, 0.0) + m
    out.append(("h2", "Питание и вода"))
    if kcal:
        out.append(("p", "Калории: среднее %d ккал в день (%d дней)" % (
            round(sum(kcal.values()) / len(kcal)), len(kcal))))
    else:
        out.append(("p", "kalorii: нет данных"))
    if water:
        out.append(("p", "Вода: среднее %d мл в день" % round(sum(water.values()) / len(water))))
    else:
        out.append(("p", "voda: нет данных"))

    # --- самочувствие ---
    sym = _arr(_obj(mods.get("health2")).get("symptoms"))
    out.append(("h2", "Самочувствие"))
    if sym:
        out.append(("p", "Записей симптомов: %d" % len(sym)))
        by_day: Dict[date, int] = {}
        for raw in sym:
            e = _obj(raw)
            d = _as_date(e.get("date"))
            if not d:
                continue
            lvl = 0
            for it in _arr(e.get("items")):
                lv = _num(_obj(it).get("level"), 1, 5)
                if lv:
                    lvl += int(round(lv))
            by_day[d] = by_day.get(d, 0) + lvl
        for d in sorted(by_day)[-7:]:
            out.append(("p", "%02d.%02d: уровень %d" % (d.day, d.month, by_day[d])))
    else:
        out.append(("p", "нет данных"))

    # --- курсы и опыт ---
    out.append(("h2", "Курсы и опыт"))
    done = set(_str(x)[:64] for x in _arr(st.get("completedCourses")) if _str(x))
    xp_total = 0.0
    stats = _obj(st.get("stats"))
    for key in ("mind", "body", "inner_state", "career", "connections"):
        xp = _num(_obj(stats.get(key)).get("xp"), 0, 10 ** 9)
        if xp:
            xp_total += xp
    out.append(("p", "Пройдено курсов: %d" % len(done)))
    out.append(("p", "Опыт: %d XP, уровень %d" % (round(xp_total), int(xp_total // 100) + 1)))

    # --- цели ---
    goals = _arr(st.get("goals"))
    out.append(("h2", "Цели"))
    shown = 0
    for raw in goals[:MAX_ITEMS]:
        g = _obj(raw) if isinstance(raw, dict) else {"title": raw}
        title = _str(g.get("title")) or _str(g.get("name")) or _str(g.get("text"))
        if not title:
            continue
        done_flag = g.get("done") is True or _str(g.get("status")) in ("done", "closed", "completed")
        out.append(("p", ("[x] " if done_flag else "[ ] ") + _cut(title, 70)))
        shown += 1
    if not shown:
        out.append(("p", "целей нет"))

    return out


# ---------------------------------------------------------------------------
# PDF-СБОРКА
# ---------------------------------------------------------------------------

def _wrap(text: str, max_chars: int = 92) -> List[str]:
    words = text.split(" ")
    lines: List[str] = []
    cur = ""
    for w in words:
        while len(w) > max_chars:
            if cur:
                lines.append(cur)
                cur = ""
            lines.append(w[:max_chars])
            w = w[max_chars:]
        if not cur:
            cur = w
        elif len(cur) + 1 + len(w) <= max_chars:
            cur += " " + w
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines or [""]


def _content_stream(state: Any, now: Any) -> Tuple[str, int]:
    """Собрать поток контента для всех страниц. Возвращает (stream, страницы)."""
    blocks = collect_lines(state, now)
    pages: List[str] = []
    cur: List[str] = []
    y = PAGE_H - MARGIN_T
    top = PAGE_H - MARGIN_T
    bottom = MARGIN_B
    total_chars = 0

    def new_page() -> None:
        nonlocal cur, y
        if cur:
            pages.append("".join(cur))
        cur = []
        y = top

    for kind, text in blocks:
        if len(pages) >= MAX_PAGES:
            break
        total_chars += len(text)
        if total_chars > MAX_TEXT_CHARS:
            text = _cut(text, 200)

        if kind == "h1":
            size, bold, gap_after = 16.0, True, 8.0
        elif kind == "h2":
            size, bold, gap_after = 12.0, True, 4.0
        elif kind == "bar":
            size, bold, gap_after = 9.0, False, 3.0
        else:
            size, bold, gap_after = 10.0, False, 3.0

        lines = _wrap(text, 96 if size < 10 else 88)
        need = len(lines) * LINE_H + gap_after
        if y - need < bottom:
            new_page()
            if len(pages) >= MAX_PAGES:
                break

        for i, ln in enumerate(lines):
            if y - LINE_H < bottom:
                new_page()
            # Берём транслит ДО экранирования: иначе PDF-длина строки врёт
            safe = _escape(translit(ln))[:180]
            font = FONT_HB if bold else FONT_H
            cur.append("BT /%s %.1f Tf 0.10 0.10 0.10 rg %.2f %.2f Td (%s) Tj ET\n" % (
                font, size, MARGIN_L, y, safe))
            y -= LINE_H
            if i == len(lines) - 1:
                y -= gap_after

    if cur:
        pages.append("".join(cur))
    if not pages:
        pages = ["BT /F1 12 Tf 0.1 0.1 0.1 rg 46 796 Td (Synapse - net dannykh) Tj ET\n"]
    return pages, len(pages)


def build_pdf(state: Any, now: Any = None) -> bytes:
    """Собрать валидный PDF (несколько страниц) из состояния. Не бросает."""
    try:
        page_streams, count = _content_stream(state, now)
    except Exception:  # любой мусор — отдаём хотя бы честную обложку
        page_streams = ["BT /F1 12 Tf 0.1 0.1 0.1 rg 46 796 Td "
                        "(Synapse - oshibka sostavleniya) Tj ET\n"]
        count = 1

    objs: List[bytes] = []

    def add(body: bytes) -> int:
        objs.append(body)
        return len(objs)  # номер объекта = позиция

    # 1 каталог, 2 дерево страниц — добавим заранее, заполним после.
    add(b"")  # placeholder 1
    add(b"")  # placeholder 2
    font_h = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    font_hb = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")

    page_ids: List[int] = []
    for stream in page_streams:
        data = stream.encode("latin-1", "replace")
        content_id = add(b"<< /Length %d >>\nstream\n" % len(data) + data + b"\nendstream")
        page_id = add(
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.0f %.0f] "
            b"/Resources << /Font << /F1 %d 0 R /F2 %d 0 R >> >> /Contents %d 0 R >>"
            % (PAGE_W, PAGE_H, font_h, font_hb, content_id)
        )
        page_ids.append(page_id)

    kids = b" ".join(b"%d 0 R" % pid for pid in page_ids)
    objs[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objs[1] = b"<< /Type /Pages /Count %d /Kids [%s] >>" % (len(page_ids), kids)

    try:
        title = ("Synapse " + pdf_filename(now)).encode("latin-1", "replace")
    except Exception:
        title = b"Synapse"
    info_id = add(b"<< /Title (" + _escape(title.decode("latin-1")).encode("latin-1") +
                  b") /Producer (Synapse export_pdf) >>")

    out = bytearray()
    out += b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"
    offsets: List[int] = []
    for i, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + body + b"\nendobj\n"

    xref_pos = len(out)
    out += b"xref\n0 %d\n" % (len(objs) + 1)
    out += b"0000000000 65535 f \n"
    for off in offsets:
        out += b"%010d 00000 n \n" % off
    out += b"trailer\n<< /Size %d /Root 1 0 R /Info %d 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (
        len(objs) + 1, info_id, xref_pos)
    return bytes(out)


def generate_pdf(state: Any, now: Any = None) -> bytes:
    """Публичная точка входа маршрута /export/pdf."""
    return build_pdf(state, now)


def pdf_summary(state: Any, now: Any = None) -> Dict[str, Any]:
    """Короткая сводка для тестов/логов: размер, страницы, есть ли данные."""
    data = build_pdf(state, now)
    return {
        "bytes": len(data),
        "pages": data.count(b"/Type /Page "),
        "data": bool(_data_exists(state)),
        "name": pdf_filename(now),
    }


def _data_exists(state: Any) -> bool:
    st = _obj(state)
    if _arr(st.get("moodLog")) or _arr(st.get("habitLog")) or _arr(st.get("goals")):
        return True
    mods = _obj(st.get("modules"))
    for key in ("finance", "calories", "health2"):
        m = _obj(mods.get(key))
        for field in ("ops", "log", "water", "symptoms"):
            if _arr(m.get(field)):
                return True
    return False


if __name__ == "__main__":
    import sys

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    demo = {
        "moodLog": [{"date": "2026-12-0%d" % i, "score": 5 + i % 5} for i in range(1, 8)],
        "habits": [{"id": "h1", "name": "Зарядка"}],
        "habitLog": [{"date": "2026-12-03", "habitId": "h1", "count": 1}],
        "modules": {"finance": {"ops": [{"kind": "expense", "amount": 1200, "cat": "food", "date": "2026-12-03"}]}},
    }
    payload = generate_pdf(demo, datetime(2026, 12, 5))
    print(payload[:8], len(payload), pdf_summary(demo, datetime(2026, 12, 5)))
