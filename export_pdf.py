"""Экспорт истории Synapse в красивый PDF на русском языке.

ЧТО ИЗМЕНИЛОСЬ (версия 1.1.7)
-----------------------------
Раньше PDF собирался вручную на встроенных шрифтах Helvetica (Type1,
кодировка WinAnsi) — кириллицы в них нет. Поэтому весь русский текст
прогонялся через ГОСТ-транслит: «Настроение было нормальным» превращалось
в «Nastroenie bylo normalnom». Документ был текстовым, без графиков.

Теперь используется reportlab и встроенные TTF-шрифты DejaVu Sans /
DejaVu Sans Bold (каталог assets/fonts, свободная лицензия Bitstream Vera /
DejaVu). Шрифт встраивается в PDF как подмножество с ToUnicode CMap, поэтому
русский текст рисуется настоящими буквами и корректно извлекается/ищется.
Документ собирается векторно: карточки, графики, тепловая карта, таблицы.

ЧТО ВНУТРИ
----------
* generate_pdf(state, now=None) -> bytes        — точка входа /export/pdf и бота
* build_pdf(state, now=None) -> bytes           — то же (алиас)
* pdf_filename(now=None) -> str                 — synapse-history-ГГГГ-ММ-ДД.pdf
* pdf_summary(state, now=None) -> dict          — размер/страницы/имя/есть ли данные
* collect_lines(state, now=None) -> [(kind, text)] — текстовый план отчёта
* PdfLimits: MAX_TEXT_CHARS, MAX_ITEMS, MAX_PAGES — потолки размера
* translit()/_escape() оставлены для обратной совместимости; в вёрстке
  больше не используются (только как аварийный фолбэк при отсутствии шрифта).

Функции чистые: ни БД, ни сети, ни записи на диск — маршрут в main.py берёт
готовые байты и отдаёт как Response.
"""

from __future__ import annotations

import io
import os
import re
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Sequence, Tuple

from reportlab.lib.colors import Color, HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

MAX_TEXT_CHARS = 40000          # суммарный текст PDF (защита от гигантов)
MAX_ITEMS = 60                  # сколько строк списков показываем
MAX_PAGES = 12                  # жёсткий потолок страниц

PAGE_W, PAGE_H = 595.0, 842.0   # A4 в точках
MARGIN_L, MARGIN_R = 40.0, 40.0
MARGIN_T, MARGIN_B = 60.0, 52.0

# Имена шрифтов в resources и старые константы (для совместимости).
FONT_REG = "SynapseSans"
FONT_BOLD = "SynapseSans-Bold"
FONT_H = "F1"
FONT_HB = "F2"

_FONT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "fonts")

_ISO_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
_DOT_RE = re.compile(r"^(\d{2})\.(\d{2})\.(\d{4})$")

MONTH_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня",
             "июля", "августа", "сентября", "октября", "ноября", "декабря"]

# Транслит ГОСТ 7.79-2000 (упрощённый). Только аварийный фолбэк и совместимость.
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

# ---------------------------------------------------------------------------
# ПАЛИТРА (тёмная, в стиле приложения; высокий контраст для печати)
# ---------------------------------------------------------------------------
BG = HexColor("#121317")
PANEL = HexColor("#1B1E25")
PANEL_ALT = HexColor("#222631")
ROW_ALT = HexColor("#181B21")
BORDER = HexColor("#2F343F")
GRID = HexColor("#2A2F3A")
TRACK = HexColor("#262B35")
TEXT = HexColor("#F2F0EB")
MUTED = HexColor("#9CA1AB")
DIM = HexColor("#6E7480")
AMBER = HexColor("#E7BD7C")
AMBER_DIM = HexColor("#8C6F42")
GREEN = HexColor("#93C99E")
RED = HexColor("#E58A8A")
BLUE = HexColor("#8FB2D9")
PURPLE = HexColor("#B7A0D8")

PILLAR_ORDER = ("mind", "body", "inner_state", "career", "connections")
PILLAR_RU = {
    "mind": "Разум",
    "body": "Тело",
    "inner_state": "Внутреннее состояние",
    "career": "Карьера",
    "connections": "Общение",
}
PILLAR_COLORS = {
    "mind": AMBER,
    "body": GREEN,
    "inner_state": PURPLE,
    "career": BLUE,
    "connections": HexColor("#D99A7F"),
}

_CATEGORY_RU = {
    "food": "Еда",
    "transport": "Транспорт",
    "transportation": "Транспорт",
    "home": "Дом",
    "health": "Здоровье",
    "health2": "Здоровье",
    "fun": "Развлечения",
    "entertainment": "Развлечения",
    "other": "Прочее",
    "salary": "Зарплата",
    "education": "Образование",
    "shopping": "Покупки",
    "cafe": "Кафе",
    "rent": "Аренда",
    "gifts": "Подарки",
    "travel": "Путешествия",
    "sport": "Спорт",
    "subscriptions": "Подписки",
    "utilities": "Коммунальные",
    "clothes": "Одежда",
    "family": "Семья",
    "kids": "Дети",
    "car": "Автомобиль",
    "bonus": "Бонус",
    "freelance": "Фриланс",
    "invest": "Инвестиции",
}


# ---------------------------------------------------------------------------
# ШРИФТЫ
# ---------------------------------------------------------------------------

_FONT_CACHE: Optional[Tuple[str, str]] = None
_SUPPORT_CACHE: Dict[str, set] = {}


def _register_ttf(name: str, path: str) -> bool:
    try:
        if not os.path.isfile(path):
            return False
        if name not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont(name, path))
        return True
    except Exception:
        return False


def _fonts() -> Tuple[str, str]:
    """Вернуть (обычный, жирный) шрифты. Регистрирует DejaVu из assets/fonts."""
    global _FONT_CACHE
    if _FONT_CACHE:
        return _FONT_CACHE

    reg = os.path.join(_FONT_DIR, "DejaVuSans.ttf")
    bold = os.path.join(_FONT_DIR, "DejaVuSans-Bold.ttf")
    if _register_ttf(FONT_REG, reg) and _register_ttf(FONT_BOLD, bold):
        _FONT_CACHE = (FONT_REG, FONT_BOLD)
        return _FONT_CACHE

    # Аварийный фолбэк: Vera из комплекта reportlab (если есть), иначе Helvetica.
    try:
        import reportlab

        rl_fonts = os.path.join(os.path.dirname(os.path.abspath(reportlab.__file__)), "fonts")
        if _register_ttf("SynapseVera", os.path.join(rl_fonts, "Vera.ttf")):
            if _register_ttf("SynapseVera-Bold", os.path.join(rl_fonts, "VeraBd.ttf")):
                _FONT_CACHE = ("SynapseVera", "SynapseVera-Bold")
            else:
                _FONT_CACHE = ("SynapseVera", "SynapseVera")
            return _FONT_CACHE
    except Exception:
        pass

    _FONT_CACHE = ("Helvetica", "Helvetica-Bold")
    return _FONT_CACHE


def _supports(font: str, ch: str) -> bool:
    """Есть ли глиф в шрифте (кэшируется)."""
    supported = _SUPPORT_CACHE.get(font)
    if supported is None:
        supported = set()
        try:
            face = pdfmetrics.getFont(font).face
            mapping = getattr(face, "charToGlyph", None)
            if isinstance(mapping, dict):
                supported = set(mapping.keys())
            else:
                supported = set(range(32, 256))
        except Exception:
            supported = set(range(32, 256))
        _SUPPORT_CACHE[font] = supported

    cp = ord(ch)
    if cp in supported:
        return True
    if cp < 32:
        return False
    # Диапазон поддержки для базовых шрифтов (Helvetica).
    if font in ("Helvetica", "Helvetica-Bold"):
        return cp < 256
    return False


def translit(text: str) -> str:
    """Русский → латиница (совместимость; в вёрстке не используется)."""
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
    """Экранировать строку под PDF-литерал ( ... ) — совместимость."""
    return (text.replace("\\", "\\\\")
                .replace("(", "\\(")
                .replace(")", "\\)")
                .replace("\r", " ")
                .replace("\n", " "))


def _sanitize(text: Any, font: str) -> str:
    """Оставить только символы, которые есть в шрифте.

    Эмодзи и прочие отсутствующие глифы выкидываются, спецсимволы заменяются
    читаемыми аналогами. Для аварийного Helvetica кириллица уходит в транслит.
    """
    if text is None:
        return ""
    if not isinstance(text, str):
        text = str(text)
    out: List[str] = []
    for ch in text:
        if ch == "\n":
            out.append("\n")
            continue
        if ch == "\t":
            out.append(" ")
            continue
        if ord(ch) < 32:
            continue
        if _supports(font, ch):
            out.append(ch)
            continue
        repl = _EXTRA.get(ch)
        if repl is not None:
            out.append(repl)
            continue
        tr = translit(ch)
        if tr and tr != "?":
            out.append(tr)
        # иначе (эмодзи, редкий символ) — выбрасываем
    return "".join(out)


def _sw(text: str, font: str, size: float) -> float:
    try:
        return pdfmetrics.stringWidth(text, font, size)
    except Exception:
        return len(text) * size * 0.5


def _fit(text: Any, font: str, size: float, max_width: float) -> str:
    """Обрезать строку с многоточием под ширину."""
    s = _sanitize(text, font).replace("\n", " ")
    if max_width <= 0:
        return ""
    if _sw(s, font, size) <= max_width:
        return s
    ell = "…"
    while s and _sw(s + ell, font, size) > max_width:
        s = s[:-1]
    return s.rstrip() + ell


def _wrap(text: Any, font: str, size: float, max_width: float) -> List[str]:
    """Перенос по словам с учётом реальной ширины глифов."""
    s = _sanitize(text, font)
    if max_width <= 0:
        return [""]
    lines: List[str] = []
    for para in s.split("\n"):
        para = para.strip()
        if not para:
            lines.append("")
            continue
        cur = ""
        for word in para.split(" "):
            if not word:
                continue
            if not cur:
                candidate = word
            else:
                candidate = cur + " " + word
            if _sw(candidate, font, size) <= max_width:
                cur = candidate
                continue
            if cur:
                lines.append(cur)
                cur = ""
            # слишком длинное слово — режем по символам
            while _sw(word, font, size) > max_width and len(word) > 1:
                cut = len(word) - 1
                while cut > 1 and _sw(word[:cut], font, size) > max_width:
                    cut -= 1
                lines.append(word[:cut])
                word = word[cut:]
            cur = word
        if cur:
            lines.append(cur)
    if not lines:
        lines = [""]
    return lines


# ---------------------------------------------------------------------------
# МЕЛКИЕ УТИЛИТЫ
# ---------------------------------------------------------------------------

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
    if n != n or n in (float("inf"), float("-inf")):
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
    return text if len(text) <= limit else text[: max(0, limit - 1)] + "…"


def _fmt_num(v: Any, digits: int = 0) -> str:
    """Число в русском формате: 1 234,5."""
    try:
        x = float(v)
    except (TypeError, ValueError):
        return "—"
    if x != x:
        return "—"
    s = ("{:,.%df}" % digits).format(x).replace(",", " ")
    if digits:
        s = s.replace(".", ",")
    return s


def _fmt_date_long(d: date) -> str:
    return "%d %s %d" % (d.day, MONTH_GEN[d.month - 1], d.year)


def _fmt_date_short(d: date) -> str:
    return "%02d.%02d.%d" % (d.day, d.month, d.year)


def _fmt_axis(d: date) -> str:
    return "%02d.%02d" % (d.day, d.month)


def _period_text(d: Dict[str, Any]) -> str:
    dates = d["all_dates"]
    today = d["today"]
    if dates:
        start = min(dates)
        return "Период: %s — %s" % (_fmt_date_short(start), _fmt_date_short(today))
    return "Период: данных пока нет"


def _data_exists(state: Any) -> bool:
    st = _obj(state)
    if _arr(st.get("moodLog")) or _arr(st.get("habitLog")) or _arr(st.get("goals")):
        return True
    if _arr(st.get("sleepLog")) or _arr(st.get("workouts")) or _arr(st.get("diary")):
        return True
    mods = _obj(st.get("modules"))
    for key in ("finance", "calories", "health2"):
        m = _obj(mods.get(key))
        for field in ("ops", "log", "water", "symptoms", "bpLog"):
            if _arr(m.get(field)):
                return True
    return False


# ---------------------------------------------------------------------------
# СБОР ДАННЫХ ИЗ STATE
# ---------------------------------------------------------------------------

def _collect(state: Any, now: Any = None) -> Dict[str, Any]:
    st = _obj(state)
    today = _as_date(now) or date.today()
    mods = _obj(st.get("modules"))
    all_dates: set = set()

    # --- настроение ---
    mood_by_date: Dict[date, Dict[str, Any]] = {}
    for raw in _arr(st.get("moodLog")):
        e = _obj(raw)
        d = _as_date(e.get("date"))
        s = _num(e.get("score"), 1, 10)
        if not d or s is None:
            continue
        note = _str(e.get("note")).strip()
        if len(note) > 300:
            note = note[:299] + "…"
        energy = _num(e.get("energy"), 1, 5)
        anxiety = _num(e.get("anxiety"), 1, 5)
        mood_by_date[d] = {
            "date": d,
            "score": int(round(s)),
            "note": note,
            "energy": energy,
            "anxiety": anxiety,
        }
    mood = sorted(mood_by_date.values(), key=lambda x: x["date"])
    all_dates.update(m["date"] for m in mood)

    # --- сон ---
    sleep_by_date: Dict[date, Dict[str, Any]] = {}
    for raw in _arr(st.get("sleepLog")):
        e = _obj(raw)
        d = _as_date(e.get("date"))
        h = _num(e.get("hours"), 0.5, 24.0)
        if not d or not h:
            continue
        q = _num(e.get("quality"), 1, 5)
        sleep_by_date[d] = {"date": d, "hours": h, "quality": q}
    days = _obj(_obj(mods.get("assistant")).get("days"))
    for k, v in days.items():
        d = _as_date(k)
        if not d:
            continue
        hv = _num(v.get("hours") if isinstance(v, dict) else v, 0.5, 24.0)
        if hv and d not in sleep_by_date:
            sleep_by_date[d] = {"date": d, "hours": hv, "quality": None}
    sleep = sorted(sleep_by_date.values(), key=lambda x: x["date"])
    all_dates.update(s["date"] for s in sleep)

    # --- привычки ---
    habits: List[Dict[str, str]] = []
    habit_names: Dict[str, str] = {}
    for raw in _arr(st.get("habits")):
        h = _obj(raw)
        hid = _str(h.get("id"))[:64].strip()
        name = _str(h.get("name")).strip()[:60]
        if hid and name and hid not in habit_names:
            habit_names[hid] = name
            habits.append({"id": hid, "name": name})
    habit_marks: Dict[date, Dict[str, float]] = {}
    for raw in _arr(st.get("habitLog")):
        e = _obj(raw)
        d = _as_date(e.get("date"))
        hid = _str(e.get("habitId"))[:64].strip()
        cnt = _num(e.get("count"), 0, 1000)
        if not d or not hid or not cnt:
            continue
        bucket = habit_marks.setdefault(d, {})
        bucket[hid] = bucket.get(hid, 0.0) + cnt
    # привычки, которые встречаются только в логе
    for bucket in habit_marks.values():
        for hid in bucket:
            if hid not in habit_names:
                habit_names[hid] = hid
                habits.append({"id": hid, "name": hid})
    all_dates.update(habit_marks.keys())

    # --- тренировки ---
    workouts: List[Dict[str, Any]] = []
    raw_workouts = _arr(st.get("workouts")) or _arr(st.get("trainings"))
    for raw in raw_workouts:
        e = _obj(raw)
        d = _as_date(e.get("date"))
        name = (_str(e.get("name")) or _str(e.get("title")) or "Тренировка").strip()
        amount = _num(e.get("amount"), 0, 10 ** 6)
        unit = _str(e.get("unit"))[:16].strip()
        if not d:
            continue
        workouts.append({"date": d, "name": name[:90], "amount": amount, "unit": unit})
    workouts.sort(key=lambda x: x["date"])
    all_dates.update(w["date"] for w in workouts)

    # --- финансы ---
    fin = _obj(mods.get("finance"))
    raw_ops = _arr(fin.get("ops"))
    if not raw_ops:
        raw_ops = _arr(st.get("transactions"))
    income = 0.0
    expense = 0.0
    by_cat: Dict[str, float] = {}
    ops_valid = 0
    ops_by_day: Dict[date, float] = {}
    for raw in raw_ops:
        e = _obj(raw)
        kind = (_str(e.get("kind")) or _str(e.get("type")) or "expense").strip().lower()
        amount = _num(e.get("amount"), 0, 10 ** 12)
        if not amount:
            continue
        ops_valid += 1
        d = _as_date(e.get("date"))
        if d:
            all_dates.add(d)
        if kind == "income":
            income += amount
        else:
            expense += amount
            cat_raw = (_str(e.get("cat")) or _str(e.get("category")) or "other").strip()
            cat = _CATEGORY_RU.get(cat_raw.lower(), cat_raw or "Прочее")
            cat = _cut(cat, 24)
            by_cat[cat] = by_cat.get(cat, 0.0) + amount
            if d:
                ops_by_day[d] = ops_by_day.get(d, 0.0) + amount

    # --- питание и вода ---
    cal = _obj(mods.get("calories"))
    kcal: Dict[date, float] = {}
    for raw in _arr(cal.get("log")):
        e = _obj(raw)
        d = _as_date(e.get("d")) or _as_date(e.get("date"))
        k = _num(e.get("kc"), 0, 20000)
        if d and k:
            kcal[d] = kcal.get(d, 0.0) + k
    water: Dict[date, float] = {}
    for raw in _arr(cal.get("water")):
        e = _obj(raw)
        d = _as_date(e.get("d")) or _as_date(e.get("date"))
        m = _num(e.get("ml"), 0, 50000)
        if d and m:
            water[d] = water.get(d, 0.0) + m
    all_dates.update(kcal.keys())
    all_dates.update(water.keys())

    # --- самочувствие ---
    h2 = _obj(mods.get("health2"))
    symptoms: List[Dict[str, Any]] = []
    for raw in _arr(h2.get("symptoms")):
        e = _obj(raw)
        d = _as_date(e.get("date"))
        if not d:
            continue
        level = 0.0
        cnt = 0
        for it in _arr(e.get("items")):
            lv = _num(_obj(it).get("level"), 1, 5)
            if lv:
                level += lv
                cnt += 1
        symptoms.append({
            "date": d,
            "level": int(round(level)),
            "count": cnt,
            "memo": _cut(_str(e.get("memo")).strip(), 200),
            "temp": _num(e.get("temp"), 30, 45),
        })
    symptoms.sort(key=lambda x: x["date"])
    all_dates.update(s["date"] for s in symptoms)

    bp: List[Dict[str, Any]] = []
    bp_raw = _arr(st.get("bpLog")) or _arr(h2.get("bpLog"))
    for raw in bp_raw:
        e = _obj(raw)
        d = _as_date(e.get("ts")) or _as_date(e.get("date"))
        sys_v = _num(e.get("sys"), 50, 260)
        dia_v = _num(e.get("dia"), 30, 180)
        pulse_v = _num(e.get("pulse"), 25, 250)
        if not d or not sys_v or not dia_v:
            continue
        bp.append({
            "date": d,
            "sys": int(round(sys_v)),
            "dia": int(round(dia_v)),
            "pulse": int(round(pulse_v)) if pulse_v else None,
        })
        all_dates.add(d)
    bp.sort(key=lambda x: x["date"])

    profile = _obj(h2.get("profile"))
    profile_info = {
        "height": _num(profile.get("height"), 50, 260),
        "weight": _num(profile.get("weight"), 10, 500),
        "age": _num(profile.get("age"), 1, 130),
        "steps": _num(profile.get("steps"), 0, 200000),
    }

    # --- дневник ---
    diary: List[Dict[str, Any]] = []
    for raw in _arr(st.get("diary")):
        e = _obj(raw)
        text = _str(e.get("text")).strip()
        if not text:
            continue
        d = _as_date(e.get("date")) or today
        diary.append({"date": d, "text": _cut(text, 900)})
        all_dates.add(d)
    diary.sort(key=lambda x: x["date"])

    # --- курсы ---
    completed: List[str] = []
    seen = set()
    for x in _arr(st.get("completedCourses")):
        cid = _str(x)[:64].strip()
        if cid and cid not in seen:
            seen.add(cid)
            completed.append(cid)
    progress: Dict[str, int] = {}
    for cid, v in _obj(st.get("courseProgress")).items():
        cid_s = _str(cid)[:64].strip()
        if not cid_s:
            continue
        done_list = _arr(_obj(v).get("done"))
        done_n = 0
        for x in done_list:
            if isinstance(x, bool):
                continue
            if isinstance(x, (int, float)):
                done_n += 1
        progress[cid_s] = done_n

    # --- опыт ---
    stats = _obj(st.get("stats"))
    legacy = _obj(st.get("pillarXp"))
    pillar_xp: Dict[str, float] = {}
    for key in PILLAR_ORDER:
        v = _num(_obj(stats.get(key)).get("xp"), 0, 10 ** 9)
        if v is None:
            v = _num(legacy.get(key), 0, 10 ** 9)
        pillar_xp[key] = v or 0.0
    xp_total = sum(pillar_xp.values())

    # --- цели ---
    goals: List[Dict[str, Any]] = []
    for raw in _arr(st.get("goals")):
        g = _obj(raw) if isinstance(raw, dict) else {"title": raw}
        title = _str(g.get("title")) or _str(g.get("name")) or _str(g.get("text"))
        title = title.strip()
        if not title:
            continue
        done_flag = g.get("done") is True or _str(g.get("status")) in ("done", "closed", "completed")
        goals.append({"title": _cut(title, 160), "done": done_flag})
        if len(goals) >= MAX_ITEMS:
            break

    streak = _num(st.get("streak"), 0, 100000)
    username = _str(st.get("username")).strip()[:40]

    return {
        "today": today,
        "username": username,
        "mood": mood,
        "sleep": sleep,
        "habits": habits,
        "habit_marks": habit_marks,
        "workouts": workouts,
        "income": income,
        "expense": expense,
        "by_cat": by_cat,
        "ops_valid": ops_valid,
        "ops_by_day": ops_by_day,
        "kcal": kcal,
        "water": water,
        "symptoms": symptoms,
        "bp": bp,
        "profile": profile_info,
        "diary": diary,
        "completed": completed,
        "progress": progress,
        "pillar_xp": pillar_xp,
        "xp_total": xp_total,
        "goals": goals,
        "streak": int(round(streak)) if streak else 0,
        "all_dates": all_dates,
    }


def _course_catalog() -> Dict[str, Dict[str, Any]]:
    """Названия и число модулей курсов из course_plan.py (мягко, если нет)."""
    try:
        import course_plan  # type: ignore

        plan = getattr(course_plan, "COURSE_PLAN", None)
        if isinstance(plan, dict):
            return plan
    except Exception:
        pass
    return {}


def _course_title(catalog: Dict[str, Dict[str, Any]], cid: str) -> str:
    item = _obj(catalog.get(cid))
    title = _str(item.get("title")).strip()
    return title or cid


def _course_total(catalog: Dict[str, Dict[str, Any]], cid: str) -> int:
    item = _obj(catalog.get(cid))
    return len(_arr(item.get("modules")))


# ---------------------------------------------------------------------------
# ТЕКСТОВЫЙ ПЛАН (для тестов/логов; русский, без транслита)
# ---------------------------------------------------------------------------

def collect_lines(state: Any, now: Any = None) -> List[Tuple[str, str]]:
    """Вернуть список блоков (kind, text): 'h1', 'h2', 'p', 'kv', 'bar'.

    Только реальные данные состояния; пустые разделы — «нет данных».
    """
    d = _collect(state, now)
    today = d["today"]
    out: List[Tuple[str, str]] = []

    out.append(("h1", "Synapse — личная история"))
    out.append(("p", "Сформировано: %s" % _fmt_date_long(today)))

    mood = d["mood"]
    out.append(("h2", "Настроение"))
    if mood:
        avg = sum(m["score"] for m in mood) / float(len(mood))
        out.append(("p", "Записей: %d, среднее: %s из 10" % (len(mood), _fmt_num(avg, 1))))
        for m in mood[-14:]:
            text = "%s %d/10" % (_fmt_date_short(m["date"]), m["score"])
            if m["note"]:
                text += " — %s" % m["note"]
            out.append(("bar", text))
    else:
        out.append(("p", "нет данных"))

    out.append(("h2", "Сон"))
    if d["sleep"]:
        avg_s = sum(s["hours"] for s in d["sleep"]) / float(len(d["sleep"]))
        out.append(("p", "Записей: %d, среднее: %s ч" % (len(d["sleep"]), _fmt_num(avg_s, 1))))
    else:
        out.append(("p", "нет данных"))

    out.append(("h2", "Привычки"))
    out.append(("p", "Всего привычек: %d" % len(d["habits"])))
    if d["habit_marks"]:
        out.append(("p", "Дней с отметками: %d" % len(d["habit_marks"])))
        names = {h["id"]: h["name"] for h in d["habits"]}
        for day in sorted(d["habit_marks"])[-7:]:
            ids = list(d["habit_marks"][day].keys())[:4]
            out.append(("p", "%s: %s" % (_fmt_date_short(day), ", ".join(names.get(i, i) for i in ids))))
    else:
        out.append(("p", "нет данных"))

    out.append(("h2", "Деньги"))
    if d["ops_valid"]:
        out.append(("p", "Расходы: %s ₽, доходы: %s ₽" % (_fmt_num(d["expense"]), _fmt_num(d["income"]))))
        for cat, amt in sorted(d["by_cat"].items(), key=lambda kv: -kv[1])[:6]:
            pct = (amt / d["expense"] * 100.0) if d["expense"] else 0.0
            out.append(("bar", "%s — %s ₽ (%s%%)" % (cat, _fmt_num(amt), _fmt_num(pct))))
    else:
        out.append(("p", "нет данных"))

    out.append(("h2", "Питание и вода"))
    if d["kcal"]:
        avg_k = sum(d["kcal"].values()) / float(len(d["kcal"]))
        out.append(("p", "Калории: среднее %s ккал в день (%d дн.)" % (_fmt_num(avg_k), len(d["kcal"]))))
    else:
        out.append(("p", "нет данных"))
    if d["water"]:
        avg_w = sum(d["water"].values()) / float(len(d["water"]))
        out.append(("p", "Вода: среднее %s мл в день" % _fmt_num(avg_w)))
    else:
        out.append(("p", "нет данных"))

    out.append(("h2", "Самочувствие"))
    if d["symptoms"]:
        out.append(("p", "Записей симптомов: %d" % len(d["symptoms"])))
        for s in d["symptoms"][-7:]:
            out.append(("p", "%s: уровень %d" % (_fmt_date_short(s["date"]), s["level"])))
    else:
        out.append(("p", "нет данных"))

    out.append(("h2", "Курсы и опыт"))
    out.append(("p", "Пройдено курсов: %d" % len(d["completed"])))
    out.append(("p", "Опыт: %s XP, уровень %d" % (_fmt_num(d["xp_total"]), int(d["xp_total"] // 100) + 1)))

    out.append(("h2", "Цели"))
    if d["goals"]:
        for g in d["goals"][:MAX_ITEMS]:
            out.append(("p", ("[x] " if g["done"] else "[ ] ") + g["title"]))
    else:
        out.append(("p", "нет данных"))

    return out


# ---------------------------------------------------------------------------
# ВЁРСТКА
# ---------------------------------------------------------------------------

def _mix(c1: HexColor, c2: HexColor, t: float) -> HexColor:
    t = max(0.0, min(1.0, t))
    return Color(
        c1.red + (c2.red - c1.red) * t,
        c1.green + (c2.green - c1.green) * t,
        c1.blue + (c2.blue - c1.blue) * t,
    )


def _plural(n: int, one: str, few: str, many: str) -> str:
    n = abs(int(n))
    n10, n100 = n % 10, n % 100
    if n10 == 1 and n100 != 11:
        return one
    if 2 <= n10 <= 4 and not (12 <= n100 <= 14):
        return few
    return many


def _summary_bullets(d: Dict[str, Any]) -> List[str]:
    b: List[str] = []
    today = d["today"]
    mood = d["mood"]
    if mood:
        avg = sum(m["score"] for m in mood) / float(len(mood))
        s = "Настроение: в среднем %s из 10 за %d дн." % (_fmt_num(avg, 1), len(mood))
        best = max(mood, key=lambda m: (m["score"], m["date"]))
        worst = min(mood, key=lambda m: (m["score"], m["date"]))
        s += "; лучший день — %s (%d из 10), самый низкий — %s (%d из 10)" % (
            _fmt_date_short(best["date"]), best["score"],
            _fmt_date_short(worst["date"]), worst["score"])
        b.append(s + ".")
    sleep = d["sleep"]
    if sleep:
        avg_s = sum(s["hours"] for s in sleep) / float(len(sleep))
        good = sum(1 for s in sleep if s["hours"] >= 7.0)
        b.append("Сон: в среднем %s ч; %d из %d ночей — 7 ч и больше." % (
            _fmt_num(avg_s, 1), good, len(sleep)))
    if d["habit_marks"]:
        since = today - timedelta(days=29)
        recent = [day for day in d["habit_marks"] if day >= since]
        s = "Привычки: %d дн. с отметками за последние 30 дней" % len(recent)
        if d["habits"]:
            counts: Dict[str, int] = {}
            for day in recent:
                for hid in d["habit_marks"][day]:
                    counts[hid] = counts.get(hid, 0) + 1
            if counts:
                top_id = max(counts, key=lambda k: counts[k])
                names = {h["id"]: h["name"] for h in d["habits"]}
                s += "; чаще всего — «%s» (%d дн.)" % (names.get(top_id, top_id), counts[top_id])
        b.append(s + ".")
    if d["ops_valid"]:
        bal = d["income"] - d["expense"]
        sign = "+" if bal >= 0 else "−"
        b.append("Финансы: расходы %s ₽, доходы %s ₽, баланс %s%s ₽." % (
            _fmt_num(d["expense"]), _fmt_num(d["income"]), sign, _fmt_num(abs(bal))))
    if d["workouts"]:
        b.append("Тренировки: %d %s за период." % (
            len(d["workouts"]), _plural(len(d["workouts"]), "занятие", "занятия", "занятий")))
    if d["kcal"]:
        avg_k = sum(d["kcal"].values()) / float(len(d["kcal"]))
        s = "Питание: в среднем %s ккал в день" % _fmt_num(avg_k)
        if d["water"]:
            s += ", вода — %s мл" % _fmt_num(sum(d["water"].values()) / float(len(d["water"])))
        b.append(s + ".")
    if d["completed"] or d["progress"] or d["xp_total"]:
        inprog = len([cid for cid in d["progress"] if cid not in set(d["completed"])])
        b.append("Курсы: пройдено %d, в процессе %d; опыт — %s XP (уровень %d)." % (
            len(d["completed"]), inprog, _fmt_num(d["xp_total"]), int(d["xp_total"] // 100) + 1))
    if d["goals"]:
        done = sum(1 for g in d["goals"] if g["done"])
        b.append("Цели: выполнено %d из %d." % (done, len(d["goals"])))
    if d["bp"]:
        last = d["bp"][-1]
        s = "Самочувствие: давление %d/%d" % (last["sys"], last["dia"])
        if last["pulse"]:
            s += ", пульс %d" % last["pulse"]
        b.append(s + ".")
    if not b:
        b.append("Данных пока нет. Добавьте записи в Synapse — и отчёт наполнится "
                 "графиками, таблицами и выводами.")
    return b[:6]


_EMPTY_MOOD = "Пока нет данных о настроении — добавьте первую запись в приложении."
_EMPTY_SLEEP = "Пока нет данных о сне — запишите ночь в разделе «Сон»."
_EMPTY_HABITS = "Пока нет данных о привычках — создайте привычку и отметьте первый день."
_EMPTY_WORKOUTS = "Пока нет данных о тренировках — добавьте первое занятие."
_EMPTY_KCAL = "Пока нет данных о калориях."
_EMPTY_WATER = "Пока нет данных о воде."
_EMPTY_FINANCE = "Пока нет данных о финансах — добавьте доход или расход."
_EMPTY_HEALTH = "Пока нет данных о самочувствии — измерьте давление или запишите симптомы."
_EMPTY_COURSES = "Пока нет данных о курсах — начните первый курс в приложении."
_EMPTY_GOALS = "Целей пока нет — добавьте первую цель."


class _Report:
    """Постраничная векторная вёрстка отчёта."""

    BOTTOM = 54.0

    def __init__(self, data: Dict[str, Any], total_pages: int = 0) -> None:
        self.d = data
        self.total = total_pages
        self.reg, self.bold = _fonts()
        self.buf = io.BytesIO()
        self.c = canvas.Canvas(self.buf, pagesize=(PAGE_W, PAGE_H), pageCompression=1)
        self.c.setTitle("Synapse — личный отчёт")
        self.c.setAuthor("Synapse")
        self.c.setCreator("Synapse export_pdf")
        self.ML = MARGIN_L
        self.MR = MARGIN_R
        self.cw = PAGE_W - MARGIN_L - MARGIN_R
        self.page_no = 1
        self.done = False
        self.y = PAGE_H - MARGIN_T
        self._paint_page()
        self._cover()

    # --- страницы ---
    def _paint_page(self) -> None:
        c = self.c
        c.setFillColor(BG)
        c.rect(0, 0, PAGE_W, PAGE_H, fill=1, stroke=0)
        c.setFillColor(AMBER)
        c.rect(0, PAGE_H - 3, PAGE_W, 3, fill=1, stroke=0)
        # футер
        c.setStrokeColor(BORDER)
        c.setLineWidth(0.5)
        c.line(self.ML, 38, PAGE_W - self.MR, 38)
        c.setFillColor(MUTED)
        c.setFont(self.reg, 7.2)
        c.drawString(self.ML, 25, "SYNAPSE · Личный отчёт")
        right = ("стр. %d из %d" % (self.page_no, self.total)) if self.total else ("стр. %d" % self.page_no)
        c.drawRightString(PAGE_W - self.MR, 25, right)

    def _running_header(self) -> None:
        c = self.c
        self._text_spaced(self.ML, PAGE_H - 42, "SYNAPSE", self.bold, 8.2, AMBER, 2.0)
        c.setFillColor(MUTED)
        c.setFont(self.reg, 7.6)
        c.drawRightString(PAGE_W - self.MR, PAGE_H - 42, _period_text(self.d))
        c.setStrokeColor(BORDER)
        c.setLineWidth(0.5)
        c.line(self.ML, PAGE_H - 50, PAGE_W - self.MR, PAGE_H - 50)

    def _new_page(self) -> bool:
        if self.page_no >= MAX_PAGES:
            self.done = True
            return False
        self.c.showPage()
        self.page_no += 1
        self._paint_page()
        self._running_header()
        self.y = PAGE_H - MARGIN_T
        return True

    def ensure(self, height: float) -> bool:
        if self.done:
            return False
        if self.y - height < self.BOTTOM:
            return self._new_page()
        return True

    def finish(self) -> Tuple[bytes, int]:
        self.c.showPage()
        self.c.save()
        return self.buf.getvalue(), self.page_no

    # --- примитивы ---
    def _text(self, x: float, y: float, text: Any, font: str, size: float,
              color: HexColor, align: str = "left") -> None:
        s = _sanitize(text, font)
        if not s:
            return
        c = self.c
        c.setFillColor(color)
        c.setFont(font, size)
        if align == "right":
            c.drawRightString(x, y, s)
        elif align == "center":
            c.drawCentredString(x, y, s)
        else:
            c.drawString(x, y, s)

    def _text_spaced(self, x: float, y: float, text: Any, font: str, size: float,
                     color: HexColor, spacing: float = 2.0, align: str = "left") -> None:
        """Текст с межбуквенным интервалом (у Canvas нет setCharSpace)."""
        s = _sanitize(text, font)
        if not s:
            return
        width = _sw(s, font, size) + spacing * max(0, len(s) - 1)
        if align == "right":
            x -= width
        elif align == "center":
            x -= width / 2.0
        t = self.c.beginText(x, y)
        t.setFont(font, size)
        t.setCharSpace(spacing)
        t.setFillColor(color)
        t.textOut(s)
        # Tc — параметр графического состояния PDF и переживает ET:
        # без сброса весь последующий текст на странице получил бы разрядку.
        t.setCharSpace(0)
        self.c.drawText(t)

    def _panel_at(self, top: float, height: float, title: str = "",
                  note: str = "") -> None:
        c = self.c
        c.setFillColor(PANEL)
        c.setStrokeColor(BORDER)
        c.setLineWidth(0.6)
        c.roundRect(self.ML, top - height, self.cw, height, 6, fill=1, stroke=1)
        if title:
            self._text(self.ML + 12, top - 16, title, self.bold, 8.8, TEXT)
        if note:
            self._text(PAGE_W - self.MR - 12, top - 16, note, self.reg, 7.4, MUTED, "right")

    def section(self, title: str, note: str = "") -> None:
        # Заголовок не должен оставаться один внизу страницы без содержимого.
        if self.done or not self.ensure(96):
            return
        top = self.y
        c = self.c
        c.setFillColor(AMBER)
        c.roundRect(self.ML, top - 14, 3.6, 14, 1.6, fill=1, stroke=0)
        self._text(self.ML + 12, top - 11, title, self.bold, 14.2, TEXT)
        if note:
            self._text(PAGE_W - self.MR, top - 11, note, self.reg, 7.8, MUTED, "right")
        c.setStrokeColor(BORDER)
        c.setLineWidth(0.45)
        c.line(self.ML, top - 20, PAGE_W - self.MR, top - 20)
        self.y = top - 30

    def paragraph(self, text: Any, size: float = 9.0, color: HexColor = TEXT,
                  font: Optional[str] = None, leading: Optional[float] = None,
                  gap: float = 3.0, x: Optional[float] = None,
                  width: Optional[float] = None) -> None:
        if self.done:
            return
        font = font or self.reg
        leading = leading or size * 1.35
        x = self.ML if x is None else x
        width = self.cw if width is None else width
        lines = _wrap(text, font, size, width)
        for ln in lines:
            if not self.ensure(leading):
                return
            if ln:
                self._text(x, self.y - size * 0.82, ln, font, size, color)
            self.y -= leading
        self.y -= gap

    def bullets(self, items: Sequence[str]) -> None:
        for item in items:
            if self.done:
                return
            lines = _wrap(item, self.reg, 8.9, self.cw - 16)
            leading = 12.2
            if not self.ensure(leading * len(lines) + 3):
                return
            self._text(self.ML + 3, self.y - 9.2, "• ", self.bold, 9.0, AMBER)
            for ln in lines:
                self._text(self.ML + 14, self.y - 8.1, ln, self.reg, 8.9, TEXT)
                self.y -= leading
            self.y -= 3.0

    def empty_panel(self, text: str, height: float = 48.0) -> None:
        if self.done or not self.ensure(height + 8):
            return
        top = self.y
        self._panel_at(top, height)
        self._text(self.ML + 14, top - height / 2 - 2.6, _fit(text, self.reg, 8.6, self.cw - 28),
                   self.reg, 8.6, MUTED)
        self.y = top - height - 10

    def cards(self, items: Sequence[Tuple[str, str, str]], cols: int = 4,
              height: float = 64.0, gap: float = 10.0) -> None:
        if not items or self.done:
            return
        rows = (len(items) + cols - 1) // cols
        total = rows * height + (rows - 1) * gap
        if not self.ensure(total + 8):
            return
        top = self.y
        card_w = (self.cw - (cols - 1) * gap) / float(cols)
        for idx, (label, value, sub) in enumerate(items):
            r, col = divmod(idx, cols)
            x = self.ML + col * (card_w + gap)
            y_top = top - r * (height + gap)
            c = self.c
            c.setFillColor(PANEL)
            c.setStrokeColor(BORDER)
            c.setLineWidth(0.6)
            c.roundRect(x, y_top - height, card_w, height, 6, fill=1, stroke=1)
            c.setFillColor(AMBER)
            c.roundRect(x + 10, y_top - height + 10, 2.2, height - 20, 1.1, fill=1, stroke=0)
            self._text(x + 18, y_top - 16, label, self.bold, 6.8, MUTED)
            v_size = 17.0
            v_text = _sanitize(value, self.bold)
            while v_size > 11.0 and _sw(v_text, self.bold, v_size) > card_w - 28:
                v_size -= 0.5
            self._text(x + 18, y_top - 38, _fit(v_text, self.bold, v_size, card_w - 28),
                       self.bold, v_size, TEXT)
            if sub:
                self._text(x + 18, y_top - 53, _fit(sub, self.reg, 7.2, card_w - 28),
                           self.reg, 7.2, MUTED)
        self.y = top - total - 12

    # --- обложка ---
    def _cover(self) -> None:
        c = self.c
        d = self.d
        self._text_spaced(PAGE_W - self.MR, PAGE_H - 46, "ЛИЧНЫЙ ОТЧЁТ",
                          self.reg, 7.6, MUTED, 2.2, "right")

        self._text_spaced(self.ML, PAGE_H - 96, "SYNAPSE", self.bold, 34, AMBER, 5.0)
        c.setFillColor(AMBER)
        c.rect(self.ML, PAGE_H - 108, 64, 2.4, fill=1, stroke=0)

        name = d["username"] or "Пользователь Synapse"
        self._text(self.ML, PAGE_H - 146, _fit(name, self.bold, 21.0, self.cw),
                   self.bold, 21.0, TEXT)
        meta = "%s · Сформирован %s" % (_period_text(d), _fmt_date_long(d["today"]))
        self._text(self.ML, PAGE_H - 164, _fit(meta, self.reg, 8.4, self.cw),
                   self.reg, 8.4, MUTED)

        self.y = PAGE_H - 190
        self.cards(self._summary_cards(), cols=4, height=64, gap=10)

        if self.done:
            return
        self._text(self.ML, self.y - 8, "КОРОТКО", self.bold, 7.6, AMBER)
        self.y -= 18
        self.bullets(_summary_bullets(d))
        self.y -= 6

    def _summary_cards(self) -> List[Tuple[str, str, str]]:
        d = self.d
        today = d["today"]
        mood = d["mood"]
        sleep = d["sleep"]
        kcal = d["kcal"]
        water = d["water"]
        cards: List[Tuple[str, str, str]] = []

        if mood:
            avg = sum(m["score"] for m in mood) / float(len(mood))
            cards.append(("НАСТРОЕНИЕ", "%s / 10" % _fmt_num(avg, 1),
                          "%d %s" % (len(mood), _plural(len(mood), "запись", "записи", "записей"))))
        else:
            cards.append(("НАСТРОЕНИЕ", "—", "нет данных"))

        if sleep:
            avg_s = sum(s["hours"] for s in sleep) / float(len(sleep))
            cards.append(("СОН", "%s ч" % _fmt_num(avg_s, 1),
                          "%d %s" % (len(sleep), _plural(len(sleep), "ночь", "ночи", "ночей"))))
        else:
            cards.append(("СОН", "—", "нет данных"))

        if d["habits"]:
            since = today - timedelta(days=6)
            marked_days = sum(1 for day in d["habit_marks"] if day >= since)
            cards.append(("ПРИВЫЧКИ", "%d / 7" % marked_days, "%d дн. с отметками" % marked_days))
        else:
            cards.append(("ПРИВЫЧКИ", "—", "нет данных"))

        if d["workouts"]:
            cards.append(("ТРЕНИРОВКИ", str(len(d["workouts"])),
                          "%s за период" % _plural(len(d["workouts"]), "занятие", "занятия", "занятий")))
        else:
            cards.append(("ТРЕНИРОВКИ", "—", "нет данных"))

        if kcal:
            avg_k = sum(kcal.values()) / float(len(kcal))
            cards.append(("ПИТАНИЕ", "%s ккал" % _fmt_num(avg_k), "%d дн. с записями" % len(kcal)))
        else:
            cards.append(("ПИТАНИЕ", "—", "нет данных"))

        if water:
            avg_w = sum(water.values()) / float(len(water))
            cards.append(("ВОДА", "%s мл" % _fmt_num(avg_w), "%d дн. с записями" % len(water)))
        else:
            cards.append(("ВОДА", "—", "нет данных"))

        if d["ops_valid"]:
            cards.append(("ФИНАНСЫ", "%s ₽" % _fmt_num(d["expense"]),
                          "расходы за период"))
        else:
            cards.append(("ФИНАНСЫ", "—", "нет данных"))

        last_bp = d["bp"][-1] if d["bp"] else None
        if last_bp:
            if last_bp["pulse"]:
                cards.append(("ПУЛЬС", "%d" % last_bp["pulse"],
                              "уд/мин · %d/%d" % (last_bp["sys"], last_bp["dia"])))
            else:
                cards.append(("ДАВЛЕНИЕ", "%d/%d" % (last_bp["sys"], last_bp["dia"]),
                              "последнее измерение"))
        else:
            cards.append(("ПУЛЬС", "—", "нет данных"))

        if d["completed"] or d["progress"]:
            inprog = len([cid for cid in d["progress"] if cid not in set(d["completed"])])
            cards.append(("КУРСЫ", str(len(d["completed"])), "пройдено · %d в процессе" % inprog))
        else:
            cards.append(("КУРСЫ", "—", "нет данных"))

        if d["xp_total"]:
            cards.append(("ОПЫТ", "%s XP" % _fmt_num(d["xp_total"]),
                          "уровень %d" % (int(d["xp_total"] // 100) + 1)))
        else:
            cards.append(("ОПЫТ", "—", "нет данных"))

        if d["streak"]:
            cards.append(("СЕРИЯ", "%d дн." % d["streak"], "подряд с активностью"))
        else:
            cards.append(("СЕРИЯ", "—", "нет данных"))

        if d["goals"]:
            done = sum(1 for g in d["goals"] if g["done"])
            cards.append(("ЦЕЛИ", "%d / %d" % (done, len(d["goals"])), "выполнено"))
        else:
            cards.append(("ЦЕЛИ", "—", "нет данных"))

        return cards

    # --- графики ---
    def _chart_frame(self, title: str, height: float, note: str = "") -> Optional[float]:
        panel_h = height + 46.0
        if not self.ensure(panel_h + 10):
            return None
        top = self.y
        self._panel_at(top, panel_h, title, note)
        return top

    def bar_chart(self, title: str, points: Sequence[Tuple[date, float]],
                  note: str = "", y_max: Optional[float] = None,
                  ref: Optional[float] = None, ref_label: str = "",
                  height: float = 108.0, color: HexColor = AMBER) -> None:
        top = self._chart_frame(title, height, note)
        if top is None:
            return
        c = self.c
        panel_h = height + 46.0
        left = self.ML + 42
        right = PAGE_W - self.MR - 14
        p_top = top - 30
        p_bot = p_top - height
        if not points:
            self._text(self.ML + 14, p_bot + height / 2 - 3, "нет данных", self.reg, 8.6, MUTED)
            self.y = top - panel_h - 10
            return
        vals = [float(v) for _, v in points]
        vmax = y_max if y_max else (max(vals) * 1.15 if max(vals) > 0 else 1.0)
        if vmax <= 0:
            vmax = 1.0
        # сетка и подписи оси Y
        c.setFont(self.reg, 6.8)
        for i in range(4):
            frac = i / 3.0
            gy = p_bot + height * frac
            c.setStrokeColor(GRID)
            c.setLineWidth(0.4)
            c.line(left, gy, right, gy)
            lbl = _fmt_num(vmax * frac, 0 if vmax >= 10 else 1)
            c.setFillColor(DIM)
            c.drawRightString(left - 6, gy - 2.2, lbl)
        # столбцы
        n = len(points)
        slot = (right - left) / float(n)
        bw = max(2.0, min(16.0, slot * 0.62))
        for i, (_, v) in enumerate(points):
            v = max(0.0, float(v))
            bh = (v / vmax) * height
            if bh > 0:
                x = left + i * slot + (slot - bw) / 2.0
                c.setFillColor(color)
                c.roundRect(x, p_bot, bw, bh, min(2.0, bw / 2.0), fill=1, stroke=0)
        # подписи дат
        step = max(1, int(round(n / 8.0)))
        c.setFont(self.reg, 6.2)
        c.setFillColor(MUTED)
        for i, (d, _) in enumerate(points):
            if i % step == 0 or i == n - 1:
                x = left + i * slot + slot / 2.0
                c.drawCentredString(x, p_bot - 11, _fmt_axis(d))
        if ref is not None and ref > 0 and ref <= vmax * 1.35:
            ry = p_bot + min(ref / vmax, 1.0) * height
            c.setStrokeColor(AMBER_DIM)
            c.setLineWidth(0.7)
            c.setDash(2, 2)
            c.line(left, ry, right, ry)
            c.setDash()
            if ref_label:
                c.setFillColor(MUTED)
                c.setFont(self.reg, 6.4)
                c.drawRightString(right, ry + 3, ref_label)
        self.y = top - panel_h - 10

    def line_chart(self, title: str, points: Sequence[Tuple[date, float]],
                   note: str = "", y_max: float = 10.0, height: float = 118.0,
                   color: HexColor = AMBER, unit: str = "") -> None:
        top = self._chart_frame(title, height, note)
        if top is None:
            return
        c = self.c
        panel_h = height + 46.0
        left = self.ML + 42
        right = PAGE_W - self.MR - 14
        p_top = top - 30
        p_bot = p_top - height
        if not points:
            self._text(self.ML + 14, p_bot + height / 2 - 3, "нет данных", self.reg, 8.6, MUTED)
            self.y = top - panel_h - 10
            return
        vmax = max(1.0, float(y_max))
        c.setFont(self.reg, 6.8)
        ticks = 5
        for i in range(ticks):
            frac = i / float(ticks - 1)
            gy = p_bot + height * frac
            c.setStrokeColor(GRID)
            c.setLineWidth(0.4)
            c.line(left, gy, right, gy)
            val = vmax * frac
            lbl = _fmt_num(val, 0 if vmax >= 8 else 1)
            if unit:
                lbl += " " + unit
            c.setFillColor(DIM)
            c.drawRightString(left - 6, gy - 2.2, lbl)
        # координаты X: по дням, если диапазон разумный, иначе по индексу
        first, last = points[0][0], points[-1][0]
        span = (last - first).days
        use_days = span > 0 and span <= 366
        xy: List[Tuple[float, float]] = []
        n = len(points)
        for i, (d, v) in enumerate(points):
            if use_days:
                x = left + ((d - first).days / float(span)) * (right - left)
            else:
                x = left + (i / float(max(1, n - 1))) * (right - left)
            yv = p_bot + (max(0.0, float(v)) / vmax) * height
            xy.append((x, min(yv, p_top)))
        # заливка под линией
        if len(xy) >= 2:
            path = c.beginPath()
            path.moveTo(xy[0][0], p_bot)
            for x, yv in xy:
                path.lineTo(x, yv)
            path.lineTo(xy[-1][0], p_bot)
            path.close()
            c.saveState()
            c.setFillColor(color)
            c.setFillAlpha(0.13)
            c.drawPath(path, fill=1, stroke=0)
            c.restoreState()
            c.setStrokeColor(color)
            c.setLineWidth(1.35)
            p = c.beginPath()
            p.moveTo(xy[0][0], xy[0][1])
            for x, yv in xy[1:]:
                p.lineTo(x, yv)
            c.drawPath(p, fill=0, stroke=1)
        for x, yv in xy:
            c.setFillColor(PANEL)
            c.setStrokeColor(color)
            c.setLineWidth(0.9)
            c.circle(x, yv, 2.1, fill=1, stroke=1)
        # подписи дат
        c.setFont(self.reg, 6.2)
        c.setFillColor(MUTED)
        idxs = {0, n - 1}
        if n > 2:
            idxs.add(n // 2)
        for i in sorted(idxs):
            x = xy[i][0]
            x = max(left, min(right, x))
            c.drawCentredString(x, p_bot - 11, _fmt_axis(points[i][0]))
        self.y = top - panel_h - 10

    def heatmap(self, title: str, ratio_by_date: Dict[date, float], today: date,
                note: str = "", weeks: int = 10, cell: float = 12.0,
                gap: float = 3.0) -> None:
        panel_h = 32 + 7 * (cell + gap) + 14
        if not self.ensure(panel_h + 10):
            return
        top = self.y
        self._panel_at(top, panel_h, title, note)
        c = self.c
        start = today - timedelta(days=today.weekday()) - timedelta(days=(weeks - 1) * 7)
        left = self.ML + 34
        grid_top = top - 30
        for row, label in enumerate(("Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс")):
            if row in (0, 2, 4, 6):
                c.setFont(self.reg, 6.2)
                c.setFillColor(DIM)
                c.drawRightString(left - 6, grid_top - row * (cell + gap) - cell + 2, label)
        for col in range(weeks):
            for row in range(7):
                d = start + timedelta(days=col * 7 + row)
                if d > today:
                    continue
                ratio = ratio_by_date.get(d, 0.0)
                if ratio <= 0:
                    colr = TRACK
                else:
                    colr = _mix(TRACK, AMBER, 0.22 + 0.78 * min(1.0, ratio))
                x = left + col * (cell + gap)
                y = grid_top - row * (cell + gap) - cell
                c.setFillColor(colr)
                c.roundRect(x, y, cell, cell, 2.0, fill=1, stroke=0)
        # легенда
        lx = PAGE_W - self.MR - 14 - 70
        ly = top - panel_h + 9
        c.setFont(self.reg, 6.2)
        c.setFillColor(DIM)
        c.drawRightString(lx - 4, ly, "меньше")
        for k in range(5):
            c.setFillColor(_mix(TRACK, AMBER, k / 4.0))
            c.roundRect(lx + k * 9, ly - 1, 7, 8, 1.5, fill=1, stroke=0)
        c.setFillColor(DIM)
        c.drawString(lx + 5 * 9 + 3, ly, "больше")
        self.y = top - panel_h - 10

    def hbars(self, title: str, rows: Sequence[Tuple[str, float, str, HexColor]],
              note: str = "", label_width: float = 150.0,
              value_width: float = 92.0, row_h: float = 20.0) -> None:
        if not rows:
            return
        n = len(rows)
        panel_h = 32 + n * row_h + 8
        if not self.ensure(panel_h + 10):
            return
        top = self.y
        self._panel_at(top, panel_h, title, note)
        c = self.c
        x_label = self.ML + 12
        bar_left = x_label + label_width
        bar_right = PAGE_W - self.MR - 12 - value_width
        bar_w = max(20.0, bar_right - bar_left)
        for i, (label, frac, value, color) in enumerate(rows):
            base_y = top - 36 - i * row_h
            self._text(x_label, base_y, _fit(label, self.reg, 8.2, label_width - 10),
                       self.reg, 8.2, TEXT)
            c.setFillColor(TRACK)
            c.roundRect(bar_left, base_y - 1.5, bar_w, 7.0, 3.0, fill=1, stroke=0)
            frac = max(0.0, min(1.0, float(frac)))
            if frac > 0:
                c.setFillColor(color)
                c.roundRect(bar_left, base_y - 1.5, max(2.0, bar_w * frac), 7.0, 3.0, fill=1, stroke=0)
            self._text(PAGE_W - self.MR - 12, base_y, value, self.reg, 7.8, MUTED, "right")
        self.y = top - panel_h - 10

    # --- таблицы ---
    def table(self, headers: Sequence[str], rows: Sequence[Sequence[Any]],
              widths: Sequence[float], aligns: Optional[Sequence[str]] = None,
              size: float = 8.2) -> None:
        if self.done:
            return
        total_w = sum(widths) or 1.0
        col_w = [w / total_w * self.cw for w in widths]
        xs = [self.ML]
        for w in col_w[:-1]:
            xs.append(xs[-1] + w)
        aligns = list(aligns or ["left"] * len(headers))
        pad = 5.0
        leading = size * 1.32
        hdr_h = leading + 9.0

        def draw_header() -> bool:
            if not self.ensure(hdr_h):
                return False
            top = self.y
            c = self.c
            c.setFillColor(PANEL_ALT)
            c.rect(self.ML, top - hdr_h, self.cw, hdr_h, fill=1, stroke=0)
            for ci, h in enumerate(headers):
                txt = _fit(h.upper(), self.bold, 6.9, col_w[ci] - 2 * pad)
                if ci < len(headers) - 1:
                    txt += " "
                self._text(xs[ci] + pad, top - hdr_h + 5.5, txt, self.bold, 6.9, AMBER)
            c.setStrokeColor(BORDER)
            c.setLineWidth(0.5)
            c.line(self.ML, top - hdr_h, self.ML + self.cw, top - hdr_h)
            self.y = top - hdr_h
            return True

        if not draw_header():
            return
        for ri, row in enumerate(rows):
            if self.done:
                return
            wrapped: List[List[str]] = []
            for ci in range(len(headers)):
                cell = row[ci] if ci < len(row) else ""
                wrapped.append(_wrap("—" if cell is None or cell == "" else cell,
                                     self.reg, size, col_w[ci] - 2 * pad))
            nlines = max(len(w) for w in wrapped) if wrapped else 1
            row_h = nlines * leading + 9.0
            page_before = self.page_no
            if not self.ensure(row_h) and self.done:
                return
            if self.page_no != page_before:
                # Строка не поместилась — началась новая страница,
                # поэтому повторяем шапку таблицы.
                if not draw_header():
                    return
            top = self.y
            c = self.c
            if ri % 2 == 1:
                c.setFillColor(ROW_ALT)
                c.rect(self.ML, top - row_h, self.cw, row_h, fill=1, stroke=0)
            for ci, lines in enumerate(wrapped):
                for li, ln in enumerate(lines):
                    base = top - 4.0 - size * 0.82 - li * leading + 1.0
                    if ci < len(wrapped) - 1:
                        ln += " "
                    if aligns[ci] == "right":
                        self._text(xs[ci] + col_w[ci] - pad, base, ln, self.reg, size, TEXT, "right")
                    elif aligns[ci] == "center":
                        self._text(xs[ci] + col_w[ci] / 2.0, base, ln, self.reg, size, TEXT, "center")
                    else:
                        self._text(xs[ci] + pad, base, ln, self.reg, size, TEXT)
            c.setStrokeColor(GRID)
            c.setLineWidth(0.35)
            c.line(self.ML, top - row_h, self.ML + self.cw, top - row_h)
            self.y = top - row_h
        self.y -= 10

    # --- разделы ---
    def render_sections(self) -> None:
        self._sec_mood()
        self._sec_sleep()
        self._sec_habits()
        self._sec_workouts()
        self._sec_nutrition()
        self._sec_finance()
        self._sec_health()
        self._sec_courses()
        self._sec_goals()
        self._sec_diary()

    def _sec_mood(self) -> None:
        if self.done:
            return
        d = self.d
        mood = d["mood"]
        self.section("Настроение", note="шкала 1–10")
        if not mood:
            self.empty_panel(_EMPTY_MOOD)
            return
        avg = sum(m["score"] for m in mood) / float(len(mood))
        parts = ["Среднее: %s из 10" % _fmt_num(avg, 1), "Записей: %d" % len(mood)]
        energies = [m["energy"] for m in mood if m["energy"]]
        anxieties = [m["anxiety"] for m in mood if m["anxiety"]]
        if energies:
            parts.append("Энергия: %s из 5" % _fmt_num(sum(energies) / len(energies), 1))
        if anxieties:
            parts.append("Тревога: %s из 5" % _fmt_num(sum(anxieties) / len(anxieties), 1))
        self.paragraph(" · ".join(parts), size=8.8, color=MUTED, gap=6)
        chart_pts = [(m["date"], float(m["score"])) for m in mood[-30:]]
        self.line_chart("Динамика настроения", chart_pts, y_max=10.0,
                        note="последние 30 записей" if len(mood) > 30 else "")
        rows: List[List[Any]] = []
        for m in reversed(mood[-40:]):
            rows.append([
                _fmt_date_short(m["date"]),
                "%d / 10" % m["score"],
                _fmt_num(m["energy"], 1) if m["energy"] else "—",
                _fmt_num(m["anxiety"], 1) if m["anxiety"] else "—",
                m["note"] or "—",
            ])
        if rows:
            self.table(["Дата", "Оценка", "Энергия", "Тревога", "Заметка"],
                       rows, [0.16, 0.10, 0.10, 0.11, 0.53],
                       ["left", "center", "center", "center", "left"])
        self.y -= 4

    def _sec_sleep(self) -> None:
        if self.done:
            return
        d = self.d
        sleep = d["sleep"]
        self.section("Сон", note="часы за ночь")
        if not sleep:
            self.empty_panel(_EMPTY_SLEEP)
            return
        avg = sum(s["hours"] for s in sleep) / float(len(sleep))
        parts = ["Среднее: %s ч" % _fmt_num(avg, 1), "Ночей: %d" % len(sleep)]
        quals = [s["quality"] for s in sleep if s["quality"]]
        if quals:
            parts.append("Качество: %s из 5" % _fmt_num(sum(quals) / len(quals), 1))
        good = sum(1 for s in sleep if s["hours"] >= 7.0)
        parts.append("7 ч и больше: %d ночей" % good)
        self.paragraph(" · ".join(parts), size=8.8, color=MUTED, gap=6)
        pts = [(s["date"], float(s["hours"])) for s in sleep[-21:]]
        y_max = max(10.0, max(s["hours"] for s in sleep))
        self.bar_chart("Сон по дням", pts, y_max=max(12.0, y_max),
                       ref=8.0, ref_label="цель 8 ч", height=104.0)
        self.y -= 4

    def _sec_habits(self) -> None:
        if self.done:
            return
        d = self.d
        habits = d["habits"]
        marks = d["habit_marks"]
        today = d["today"]
        self.section("Привычки", note="отметки за 30 дней и тепловая карта за 10 недель")
        if not habits and not marks:
            self.empty_panel(_EMPTY_HABITS)
            return
        since = today - timedelta(days=29)
        recent = [day for day in marks if day >= since]
        parts = ["Привычек: %d" % len(habits), "Дней с отметками за 30 дней: %d" % len(recent)]
        possible = len(habits) * 30 if habits else 0
        if possible:
            parts.append("Отметок: %d из %d" % (sum(len(marks[day]) for day in recent), possible))
        self.paragraph(" · ".join(parts), size=8.8, color=MUTED, gap=6)

        if marks and habits:
            ratio_map: Dict[date, float] = {}
            for day, bucket in marks.items():
                ratio_map[day] = len(bucket) / float(max(1, len(habits)))
            start = today - timedelta(days=today.weekday()) - timedelta(days=9 * 7)
            self.heatmap("Тепловая карта привычек", ratio_map, today,
                         note="%s — %s" % (_fmt_axis(start), _fmt_axis(today)))

        counts: Dict[str, int] = {}
        for day in recent:
            for hid in marks[day]:
                counts[hid] = counts.get(hid, 0) + 1
        rows = []
        ordered = sorted(habits, key=lambda h: (-counts.get(h["id"], 0), h["name"]))
        for h in ordered:
            cnt = counts.get(h["id"], 0)
            rows.append((h["name"], cnt / 30.0, "%d дн." % cnt, AMBER))
        if rows:
            self.hbars("Привычки за 30 дней", rows[:10],
                       note="дни с отметкой / 30 дней", label_width=160.0, value_width=56.0)

        # лента активности
        if marks:
            self._activity_strip()

    def _activity_strip(self) -> None:
        d = self.d
        today = d["today"]
        days = 60
        active = d["all_dates"]
        start = today - timedelta(days=days - 1)
        panel_h = 58.0
        if not self.ensure(panel_h + 10):
            return
        top = self.y
        self._panel_at(top, panel_h, "Активность по дням", "60 дней · закрашен — есть записи")
        c = self.c
        left = self.ML + 12
        right = PAGE_W - self.MR - 12
        cell_w = (right - left - (days - 1) * 2.0) / float(days)
        for i in range(days):
            day = start + timedelta(days=i)
            c.setFillColor(AMBER if day in active else TRACK)
            c.roundRect(left + i * (cell_w + 2.0), top - 44, max(1.5, cell_w), 14, 2.0, fill=1, stroke=0)
        c.setFillColor(DIM)
        c.setFont(self.reg, 6.2)
        c.drawString(left, top - 54, _fmt_date_short(start))
        c.drawRightString(right, top - 54, _fmt_date_short(today))
        self.y = top - panel_h - 10

    def _sec_workouts(self) -> None:
        if self.done:
            return
        d = self.d
        workouts = d["workouts"]
        self.section("Тренировки", note="последние занятия")
        if not workouts:
            self.empty_panel(_EMPTY_WORKOUTS)
            return
        self.paragraph("Всего занятий: %d" % len(workouts), size=8.8, color=MUTED, gap=6)
        rows: List[List[Any]] = []
        for w in reversed(workouts[-25:]):
            amount = "—"
            if w["amount"]:
                amount = ("%s %s" % (_fmt_num(w["amount"], 1 if w["amount"] % 1 else 0),
                                     w["unit"])).strip()
            rows.append([_fmt_date_short(w["date"]), w["name"], amount])
        self.table(["Дата", "Тренировка", "Объём"], rows, [0.18, 0.50, 0.32],
                   ["left", "left", "left"])
        self.y -= 4

    def _sec_nutrition(self) -> None:
        if self.done:
            return
        d = self.d
        kcal = d["kcal"]
        water = d["water"]
        self.section("Питание и вода", note="калории и вода по дням")
        parts = []
        if kcal:
            avg_k = sum(kcal.values()) / float(len(kcal))
            parts.append("Калории: в среднем %s ккал/день (%d дн.)" % (_fmt_num(avg_k), len(kcal)))
        if water:
            avg_w = sum(water.values()) / float(len(water))
            parts.append("Вода: в среднем %s мл/день (%d дн.)" % (_fmt_num(avg_w), len(water)))
        if parts:
            self.paragraph(" · ".join(parts), size=8.8, color=MUTED, gap=6)
        if kcal:
            pts = [(day, kcal[day]) for day in sorted(kcal)[-14:]]
            self.bar_chart("Калории по дням, ккал", pts, height=92.0, color=AMBER)
        else:
            self.empty_panel(_EMPTY_KCAL)
        if water:
            pts_w = [(day, water[day]) for day in sorted(water)[-14:]]
            self.bar_chart("Вода по дням, мл", pts_w, height=92.0, color=BLUE)
        else:
            self.empty_panel(_EMPTY_WATER)
        self.y -= 4

    def _sec_finance(self) -> None:
        if self.done:
            return
        d = self.d
        self.section("Финансы", note="доходы, расходы и категории")
        if not d["ops_valid"]:
            self.empty_panel(_EMPTY_FINANCE)
            return
        bal = d["income"] - d["expense"]
        sign = "+" if bal >= 0 else "−"
        self.cards([
            ("ДОХОДЫ", "%s ₽" % _fmt_num(d["income"]), "за период"),
            ("РАСХОДЫ", "%s ₽" % _fmt_num(d["expense"]), "за период"),
            ("БАЛАНС", "%s%s ₽" % (sign, _fmt_num(abs(bal))), "доходы минус расходы"),
        ], cols=3, height=64, gap=10)
        if d["by_cat"]:
            total = d["expense"] or 1.0
            rows = []
            for cat, amt in sorted(d["by_cat"].items(), key=lambda kv: -kv[1])[:8]:
                rows.append((cat, amt / total, "%s ₽ · %s%%" % (
                    _fmt_num(amt), _fmt_num(amt / total * 100.0)), AMBER))
            self.hbars("Расходы по категориям", rows, label_width=130.0, value_width=120.0)
        self.y -= 4

    def _sec_health(self) -> None:
        if self.done:
            return
        d = self.d
        bp = d["bp"]
        sym = d["symptoms"]
        self.section("Самочувствие и здоровье", note="давление, пульс, симптомы")
        prof = d["profile"]
        prof_parts = []
        if prof["height"]:
            prof_parts.append("рост %s см" % _fmt_num(prof["height"]))
        if prof["weight"]:
            prof_parts.append("вес %s кг" % _fmt_num(prof["weight"], 1 if prof["weight"] % 1 else 0))
        if prof["age"]:
            prof_parts.append("возраст %s" % _fmt_num(prof["age"]))
        if prof_parts:
            self.paragraph(" · ".join(prof_parts), size=8.8, color=MUTED, gap=6)
        last = bp[-1] if bp else None
        self.cards([
            ("ДАВЛЕНИЕ", "%d/%d" % (last["sys"], last["dia"]) if last else "—",
             "последнее измерение" if last else "нет данных"),
            ("ПУЛЬС", ("%d" % last["pulse"]) if last and last["pulse"] else "—",
             "уд/мин" if last and last["pulse"] else "нет данных"),
            ("ЗАПИСЕЙ СИМПТОМОВ", str(len(sym)), "за период" if sym else "нет данных"),
        ], cols=3, height=64, gap=10)
        if not bp and not sym:
            self.empty_panel(_EMPTY_HEALTH)
            return
        if sym:
            rows: List[List[Any]] = []
            for s in reversed(sym[-12:]):
                rows.append([
                    _fmt_date_short(s["date"]),
                    str(s["count"]),
                    str(s["level"]),
                    _fmt_num(s["temp"], 1) if s["temp"] else "—",
                    s["memo"] or "—",
                ])
            self.table(["Дата", "Симптомов", "Сумма уровней", "Темп.", "Заметка"],
                       rows, [0.17, 0.14, 0.17, 0.12, 0.40],
                       ["left", "center", "center", "center", "left"])
        elif bp:
            rows = []
            for b in reversed(bp[-12:]):
                rows.append([_fmt_date_short(b["date"]), "%d/%d" % (b["sys"], b["dia"]),
                             str(b["pulse"]) if b["pulse"] else "—"])
            self.table(["Дата", "Давление", "Пульс"], rows, [0.30, 0.35, 0.35],
                       ["left", "center", "center"])
        self.y -= 4

    def _sec_courses(self) -> None:
        if self.done:
            return
        d = self.d
        self.section("Курсы и опыт", note="прогресс курсов и опыт по сферам")
        completed = d["completed"]
        progress = d["progress"]
        xp = d["xp_total"]
        if not completed and not progress and not xp:
            self.empty_panel(_EMPTY_COURSES)
            return
        catalog = _course_catalog()
        inprog = [cid for cid in progress if cid not in set(completed)]
        parts = ["Пройдено: %d" % len(completed), "В процессе: %d" % len(inprog),
                 "Опыт: %s XP" % _fmt_num(xp), "Уровень: %d" % (int(xp // 100) + 1)]
        self.paragraph(" · ".join(parts), size=8.8, color=MUTED, gap=6)
        if xp > 0:
            max_xp = max(d["pillar_xp"].values()) or 1.0
            rows = []
            for key in PILLAR_ORDER:
                val = d["pillar_xp"][key]
                rows.append((PILLAR_RU[key], val / max_xp, "%s XP" % _fmt_num(val),
                             PILLAR_COLORS[key]))
            self.hbars("Опыт по сферам", rows, label_width=160.0, value_width=80.0, row_h=18.0)
        if completed or progress:
            course_rows: List[Tuple[str, float, str, HexColor]] = []
            seen = set()
            for cid in inprog:
                if cid in seen:
                    continue
                seen.add(cid)
                total = _course_total(catalog, cid)
                done = max(0, min(progress.get(cid, 0), total if total else 10 ** 6))
                title = _course_title(catalog, cid)
                if total:
                    frac = done / float(total)
                    value = "%d / %d" % (done, total)
                else:
                    frac = 0.0
                    value = "%d" % done
                course_rows.append((title, frac, value, AMBER))
            for cid in completed:
                if cid in seen:
                    continue
                seen.add(cid)
                total = _course_total(catalog, cid)
                title = _course_title(catalog, cid)
                if total:
                    course_rows.append((title, 1.0, "%d / %d" % (total, total), GREEN))
                else:
                    course_rows.append((title, 1.0, "пройден", GREEN))
            if course_rows:
                self.hbars("Прогресс курсов", course_rows[:10],
                           note="модули", label_width=200.0, value_width=76.0, row_h=19.0)
        self.y -= 4

    def _sec_goals(self) -> None:
        if self.done:
            return
        d = self.d
        goals = d["goals"]
        self.section("Цели", note="выполненные отмечены")
        if not goals:
            self.empty_panel(_EMPTY_GOALS)
            return
        done = sum(1 for g in goals if g["done"])
        self.paragraph("Выполнено: %d из %d" % (done, len(goals)), size=8.8, color=MUTED, gap=7)
        c = self.c
        for g in goals[:30]:
            if self.done:
                return
            lines = _wrap(g["title"], self.reg, 9.0, self.cw - 24)
            need = len(lines) * 13.0 + 5.0
            if not self.ensure(need):
                return
            top = self.y
            box = 8.2
            c.setStrokeColor(AMBER if not g["done"] else AMBER_DIM)
            c.setLineWidth(0.8)
            if g["done"]:
                c.setFillColor(AMBER)
                c.roundRect(self.ML + 1, top - 11.5, box, box, 1.6, fill=1, stroke=0)
                c.setStrokeColor(BG)
                c.setLineWidth(1.2)
                c.line(self.ML + 3.0, top - 7.5, self.ML + 4.7, top - 9.6)
                c.line(self.ML + 4.7, top - 9.6, self.ML + 7.5, top - 5.0)
            else:
                c.roundRect(self.ML + 1, top - 11.5, box, box, 1.6, fill=0, stroke=1)
            for i, ln in enumerate(lines):
                self._text(self.ML + 18, top - 10.5 - i * 13.0, ln, self.reg, 9.0,
                           MUTED if g["done"] else TEXT)
            self.y = top - len(lines) * 13.0 - 4.0
        self.y -= 6

    def _sec_diary(self) -> None:
        if self.done:
            return
        d = self.d
        diary = d["diary"]
        if not diary:
            return
        self.section("Дневник", note="последние записи")
        for e in reversed(diary[-6:]):
            if self.done:
                return
            self._text(self.ML, self.y - 9, _fmt_date_short(e["date"]), self.bold, 8.2, AMBER)
            self.y -= 14
            self.paragraph(e["text"], size=8.9, color=TEXT, leading=12.0, gap=4,
                           x=self.ML, width=self.cw)
            if not self.done:
                self.c.setStrokeColor(GRID)
                self.c.setLineWidth(0.4)
                self.c.line(self.ML, self.y, self.ML + self.cw, self.y)
            self.y -= 8


def _render(data: Dict[str, Any], total_pages: int = 0) -> Tuple[bytes, int]:
    rep = _Report(data, total_pages)
    if not rep.done:
        rep.render_sections()
    return rep.finish()


def build_pdf(state: Any, now: Any = None) -> bytes:
    """Собрать валидный PDF из состояния. Не бросает исключений наружу."""
    data = _collect(state, now)
    try:
        pdf, pages = _render(data, 0)
        if pages > 1:
            pdf, pages = _render(data, pages)
        return pdf
    except Exception:  # любой мусор — отдаём честную минимальную обложку
        return _fallback_pdf()


def _fallback_pdf() -> bytes:
    try:
        data = _collect({}, None)
        pdf, _ = _render(data, 1)
        return pdf
    except Exception:
        buf = io.BytesIO()
        c = canvas.Canvas(buf, pagesize=(PAGE_W, PAGE_H))
        c.setFont("Helvetica", 12)
        c.drawString(46, 796, "Synapse: error while building report")
        c.showPage()
        c.save()
        return buf.getvalue()


def generate_pdf(state: Any, now: Any = None) -> bytes:
    """Публичная точка входа маршрута /export/pdf."""
    return build_pdf(state, now)


def pdf_summary(state: Any, now: Any = None) -> Dict[str, Any]:
    """Короткая сводка для тестов/логов: размер, страницы, есть ли данные."""
    data = build_pdf(state, now)
    pages = len(re.findall(rb"/Type\s*/Page\b", data))
    return {
        "bytes": len(data),
        "pages": pages,
        "data": bool(_data_exists(state)),
        "name": pdf_filename(now),
    }


if __name__ == "__main__":
    import sys

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    demo = {
        "username": "Дмитрий",
        "moodLog": [
            {"date": "2026-12-0%d" % i, "score": 5 + i % 5,
             "note": "Настроение было нормальным" if i == 3 else ""}
            for i in range(1, 8)
        ],
        "habits": [{"id": "h1", "name": "Зарядка"}],
        "habitLog": [{"date": "2026-12-03", "habitId": "h1", "count": 1}],
        "modules": {"finance": {"ops": [{"kind": "expense", "amount": 1200,
                                          "cat": "food", "date": "2026-12-03"}]}},
    }
    payload = generate_pdf(demo, datetime(2026, 12, 5))
    print(payload[:8], len(payload), pdf_summary(demo, datetime(2026, 12, 5)))
