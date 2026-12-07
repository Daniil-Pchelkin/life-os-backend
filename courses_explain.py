"""Проверка «объясни своими словами» для модулей курсов.

Алгоритм совпадает с клиентским ExplainModule.check из
life-os-frontend/js/explain.js — понятие считается найденным по основе
слова (три правила в _hit_word), процент — доля найденных понятий,
порог прохождения — 60%. Совпадение проверено прогоном обоих
движков на одном корпусе текстов (7,6 тыс. случаев).

Модуль ничего не импортирует из проекта: ни FastAPI, ни psycopg2. Это
чистая логика + SQL-строки, поэтому проверяется тестами без базы.
"""
from __future__ import annotations

import hashlib
import math
import time
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

# ---------------------------------------------------------------------------
# Константы
# ---------------------------------------------------------------------------

DEFAULT_THRESHOLD = 60      # порог прохождения модуля, %
MIN_TEXT = 15               # минимум символов в объяснении
MAX_TEXT = 600              # максимум символов (как maxlength у поля)
MIN_WORDS = 3               # минимум слов
MAX_KEYS = 20               # больше понятий в модуле не бывает
KEY_MIN_LEN = 1
KEY_MAX_LEN = 40

THRESHOLDS: Dict[str, int] = {"low": 30, "good": 70}

VERDICT_GOOD = "Хорошо"
VERDICT_PART = "Частично"
VERDICT_LOW = "Мало похоже"

MODULE_XP = 10              # XP за первый зачёт модуля
EXPLAIN_PER_HOUR = 120      # попыток на человека в час
DEDUP_WINDOW_SEC = 5.0      # окно склейки двойного клика

_STEM_MIN = 4
_HIT_DRIFT = 6
_STEM_ENDINGS: Tuple[str, ...] = (
    "ыми", "ими", "ать", "ять", "ить", "еть", "ого", "его", "ому", "ему",
    "ами", "ями", "ов", "ев", "ий", "ый", "ая", "яя", "ое", "ее", "ом",
    "ем", "ах", "ях", "ам", "ям", "ой", "ей", "ую", "юю", "ии", "ь", "а",
    "я", "ы", "и", "е", "о", "у", "ю", "й",
)

# ---------------------------------------------------------------------------
# Ключевые понятия
# ---------------------------------------------------------------------------

# Курсы, у которых набор понятий свой по урокам (остальные берут
# MODULE_KEYS по теме курса). Ключи — номера модулей, 1-based.
COURSE_KEYS: Dict[str, Dict[int, Tuple[str, ...]]] = {
    "c_english": {
        1: ("время", "вопрос", "порядок", "паттерн"),
        2: ("вопрос", "ответ", "диалог", "смысл"),
        3: ("запас", "слово", "контекст", "повтор"),
        4: ("слушать", "ритм", "произношение", "смысл"),
        5: ("ошибка", "исправление", "терпение", "практика"),
        6: ("пересказ", "смысл", "слово", "связь"),
        7: ("регулярность", "привычка", "прогресс", "цель"),
    },
    "c_english_speaking": {
        1: ("звук", "поток", "пауза", "смысл"),
        2: ("диалог", "вопрос", "ответ", "ошибка"),
    },
    "c_meditation": {
        1: ("фокус", "внимание", "мысль"),
        2: ("дыхание", "тело", "спокойствие"),
        3: ("осознанность", "ощущение", "наблюдение"),
    },
    "c_psycho": {
        1: ("эмоция", "паттерн", "мышление"),
    },
}

# Наборы по теме курса. Первый — общий: подходит любому уроку, где не
# задан свой набор, и не подсказывает ответ названием модуля (иначе
# человек проходил бы проверку, просто перепечатав заголовок).
MODULE_KEYS: Dict[str, Tuple[str, ...]] = {
    "default": ("смысл", "пример", "главное"),
    "stress": ("стресс", "реакция", "спокойствие"),
    "emotions": ("чувство", "эмоция", "реакция"),
    "money": ("доход", "расход", "план"),
    "notes": ("запись", "смысл", "повтор"),
    "sleep": ("сон", "режим", "отдых"),
    "focus": ("фокус", "внимание", "мысль"),
    "habits": ("сигнал", "действие", "награда"),
    "communication": ("слушать", "вопрос", "понимание"),
    "body": ("тело", "нагрузка", "удобный"),
    "learning": ("знание", "практика", "ошибка"),
    "career": ("навык", "польза", "запрос"),
    "time": ("время", "план", "приоритет"),
}

# Подсказки «какая тема у курса»: по вхождению подстроки в id курса.
_TOPIC_HINTS: Tuple[Tuple[str, str], ...] = (
    ("stress", "stress"),
    ("anxiety", "stress"),
    ("burnout", "stress"),
    ("emotion", "emotions"),
    ("conflict", "emotions"),
    ("boundaries", "emotions"),
    ("psycho", "emotions"),
    ("invest", "money"),
    ("finance", "money"),
    ("money", "money"),
    ("budget", "money"),
    ("note", "notes"),
    ("memory", "notes"),
    ("mnemon", "notes"),
    ("sleep", "sleep"),
    ("rest", "sleep"),
    ("hygiene", "sleep"),
    ("focus", "focus"),
    ("attention", "focus"),
    ("deep", "focus"),
    ("meditation", "focus"),
    ("habit", "habits"),
    ("routine", "habits"),
    ("discipline", "habits"),
    ("communication", "communication"),
    ("listen", "communication"),
    ("smalltalk", "communication"),
    ("speak", "communication"),
    ("negotiat", "communication"),
    ("english", "communication"),
    ("network", "communication"),
    ("boundar", "communication"),
    ("conflict", "communication"),
    ("request", "communication"),
    ("public", "communication"),
    ("trust", "communication"),
    ("body", "body"),
    ("posture", "body"),
    ("strength", "body"),
    ("mobility", "body"),
    ("running", "body"),
    ("nutrition", "body"),
    ("breath", "body"),
    ("vision", "body"),
    ("learn", "learning"),
    ("read", "learning"),
    ("writing", "learning"),
    ("logic", "learning"),
    ("career", "career"),
    ("brand", "career"),
    ("time", "time"),
    ("plan", "time"),
)

# ---------------------------------------------------------------------------
# Нормализация и основы слов (зеркало explain.js)
# ---------------------------------------------------------------------------


def _is_word_char(ch: str) -> bool:
    """[a-zа-я0-9] из explain.js.

    В Python нельзя написать `[a-zа-я0-9]`: между «я» и «0» получился бы
    диапазон, а `re.IGNORECASE` с кириллицей ведёт себя не как JS. Поэтому
    символ проверяется явно.
    """
    return ("a" <= ch <= "z") or ("\u0430" <= ch <= "\u044f") or ("0" <= ch <= "9")


def _is_soft_space(ch: str) -> bool:
    """JS `\\s`: пробелы, табы, переводы строк, BOM, NBSP и юникодные пробелы."""
    return ch in "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005" \
        "\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def low(value: Any) -> str:
    """Приведение к нижнему регистру с «ё» → «е» (JS low())."""
    if value is None:
        text = ""
    else:
        text = str(value)
    return text.lower().replace("\u0451", "\u0435")


def norm(value: Any) -> List[str]:
    """Слова текста: всё, что не [a-zа-я0-9], — разделитель (JS norm())."""
    words: List[str] = []
    current: List[str] = []
    for ch in low(value).replace("\u00a0", " "):
        if _is_word_char(ch):
            current.append(ch)
        elif current:
            words.append("".join(current))
            current = []
    if current:
        words.append("".join(current))
    return words


def stem(word: Any) -> str:
    """Основа слова: без одного из окончаний, если остаётся 4+ буквы."""
    s = "".join(ch for ch in low(word) if _is_word_char(ch))
    if len(s) <= _STEM_MIN:
        return s
    for ending in _STEM_ENDINGS:
        if len(s) - len(ending) >= _STEM_MIN and s.endswith(ending):
            return s[: len(s) - len(ending)]
    return s


def words(text: Any) -> List[str]:
    """Все слова текста (JS words())."""
    return norm(text)


def _hit_word(text_words: Sequence[str], base: str) -> bool:
    """Найдена ли основа понятия среди слов текста (JS hitWord())."""
    if not base:
        return False
    for candidate in text_words:
        if candidate.startswith(base):
            return True
        if len(base) == 3 and candidate.startswith(base[:3]):
            return True
        if len(base) >= 4 and base in candidate and abs(len(candidate) - len(base)) <= _HIT_DRIFT:
            return True
    return False


def found(text_words: Sequence[str], key: Any) -> bool:
    """Найдено ли понятие: каждая часть ключа (через пробел) должна найтись."""
    parts = str(key or "").split()
    if not parts:
        return False
    for part in parts:
        if part and not _hit_word(text_words, stem(part)):
            return False
    return True


def round_half_up(value: float) -> int:
    """Math.round из JS: .5 округляется вверх (встроенный round — к чётному)."""
    return int(math.floor(float(value) + 0.5))


def percent(hit: int, total: int) -> int:
    """Доля найденных понятий в процентах, как Math.round(...) на клиенте."""
    if not total:
        return 0
    value = (int(hit) / int(total)) * 100
    return max(0, min(100, round_half_up(value)))


def verdict(score: int) -> Tuple[str, str]:
    """Слово вердикта и тон (как ExplainModule.verdict)."""
    value = int(score)
    if value > THRESHOLDS["good"]:
        return VERDICT_GOOD, "good"
    if value >= THRESHOLDS["low"]:
        return VERDICT_PART, "part"
    return VERDICT_LOW, "low"


def hint(text: str, ok: bool, score: int, missing: Sequence[str]) -> str:
    """Подсказка после проверки — те же формулировки, что на клиенте."""
    raw = "" if text is None else str(text)
    word, _tone = verdict(score)
    if not raw.strip():
        return "Напиши 2-3 предложения своими словами — проверю по ключевым понятиям урока."
    if not ok:
        return f"Слишком коротко. Нужно хотя бы {MIN_TEXT} символов и три слова."
    if word == VERDICT_GOOD:
        return "Ты передал почти все главные понятия. Проверь: сможешь объяснить так же другу без подсказки?"
    if word == VERDICT_PART:
        rest = ", ".join(missing) or "пример из жизни"
        return f"Половина понятий на месте. Добавь к объяснению: {rest}."
    first = " / ".join(list(missing)[:2]) or "главной мысли"
    return f"Похоже, главные понятия урока не упомянуты. Попробуй начать с: {first}."


def sanitize_text(raw: Any, max_len: int = MAX_TEXT) -> Tuple[str, bool]:
    """Чистит текст: убирает управляющие символы, режет по границе слова.

    Возвращает (текст, был_ли_обрезан). Режем по границе слова, чтобы не
    располовинить понятие на 600-м символе — иначе длинное объяснение
    теряло бы найденное понятие.
    """
    limit = int(max_len)
    if limit <= 0:
        return "", False
    if raw is None:
        return "", False
    text = "".join(
        ch for ch in str(raw)
        if ch in "\n\t" or (ord(ch) >= 32 and ord(ch) != 127)
    )
    if len(text) <= limit:
        return text, False
    cut = text[:limit]
    space = max(cut.rfind(" "), cut.rfind("\n"), cut.rfind("\t"))
    if space >= limit - 20:
        cut = cut[:space]
    return cut.rstrip(), True


def sanitize_keys(raw: Any, limit: int = MAX_KEYS) -> List[str]:
    """Приводит список понятий к безопасному виду: уникальные, короткие."""
    if raw is None:
        return []
    if isinstance(raw, (str, bytes)):
        items: Iterable[Any] = [raw]
    else:
        try:
            items = list(raw)
        except TypeError:
            items = [raw]
    out: List[str] = []
    seen = set()
    for item in items:
        if item is None:
            continue
        text = " ".join(str(item).replace("\u0451", "\u0435").split())
        if len(text) < KEY_MIN_LEN or len(text) > KEY_MAX_LEN:
            continue
        if text in seen:
            continue
        seen.add(text)
        out.append(text)
        if len(out) >= int(limit):
            break
    return out


def topic_of(course_id: Any) -> str:
    """Тема курса по его id: подбирает набор понятий по умолчанию."""
    text = low(course_id)
    for needle, topic in _TOPIC_HINTS:
        if needle and needle in text:
            return topic
    return "default"


def keys_for(course_id: Any, module_no: Any, title: Any = "") -> List[str]:
    """Понятия модуля, по которым сервер проверяет объяснение.

    Название модуля (title) намеренно НЕ используется как источник
    понятий: иначе проходной балл давало бы копирование заголовка.
    """
    course = low(course_id)
    try:
        number = int(module_no)
    except (TypeError, ValueError):
        number = 0
    table = COURSE_KEYS.get(course) or {}
    keys = table.get(number)
    if keys:
        return sanitize_keys(keys)
    return sanitize_keys(MODULE_KEYS.get(topic_of(course), MODULE_KEYS["default"]))


def evaluate(text: Any, keys: Any, threshold: int = DEFAULT_THRESHOLD) -> Dict[str, Any]:
    """Оценка объяснения. Чистая функция: ни БД, ни сети, ни состояния.

    Возвращает ровно те поля, которые отдаёт маршрут:
    pct / passed / found / missing / verdict / hint / threshold.
    Исключений не бросает: даже None вместо текста — это pct=0.
    """
    threshold = int(threshold)
    clean, _truncated = sanitize_text(text)
    safe_keys = sanitize_keys(keys)
    text_words = words(clean)

    hit: List[str] = []
    miss: List[str] = []
    for key in safe_keys:
        (hit if found(text_words, key) else miss).append(key)

    score = percent(len(hit), len(safe_keys))
    # Длину проверяем по ИСХОДНОМУ тексту (как raw.trim().length на
    # клиенте), иначе одинаковый текст проходил бы на одном слое.
    raw_text = "" if text is None else str(text)
    ok = len(text_words) >= MIN_WORDS and len(raw_text.strip()) >= MIN_TEXT
    if not ok:
        score = 0
    word, _tone = verdict(score)
    return {
        "pct": int(score),
        "passed": bool(score >= threshold),
        "found": hit,
        "missing": miss,
        "verdict": word,
        "hint": hint(clean, ok, score, miss),
        "threshold": threshold,
    }


def attempt_hash(course_id: Any, module_no: Any, text: Any) -> str:
    """Хэш попытки: склейка двойного клика и журнал без копии текста."""
    import json

    payload = json.dumps(
        [str(course_id or ""), str(module_no or 0), str(text or "")],
        ensure_ascii=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def time_now() -> float:
    """Время для окон квоты (отдельная функция — удобно подменять в тестах)."""
    return time.monotonic()


# ---------------------------------------------------------------------------
# Прогресс по модулям курса
# ---------------------------------------------------------------------------


def _row_get(row: Any, name: str, index: int) -> Any:
    """Поле строки курсора: dict-строка (RealDictRow) или кортеж."""
    try:
        return row[name]
    except (TypeError, KeyError, IndexError):
        pass
    try:
        return row[index]
    except (TypeError, IndexError):
        return None


def progress_modules(rows: Iterable[Any], total_modules: int,
                     threshold: int = DEFAULT_THRESHOLD) -> List[Dict[str, Any]]:
    """Список модулей курса для GET /courses/module/progress.

    Все модули присутствуют, даже не начатые: клиент рисует сетку по
    длине списка, и пропущенный модуль он бы «потерял».
    """
    best: Dict[int, int] = {}
    for row in rows or []:
        try:
            number = int(_row_get(row, "module_no", 0))
            value = int(_row_get(row, "best_pct", 1) or 0)
        except (TypeError, ValueError):
            continue
        if value > best.get(number, -1):
            best[number] = value
    out = []
    for number in range(1, max(0, int(total_modules)) + 1):
        value = max(0, min(100, best.get(number, 0)))
        out.append({"module_no": number, "best_pct": value,
                    "passed": value >= int(threshold)})
    return out


def next_unlocked(rows: Iterable[Any], total_modules: int,
                  threshold: int = DEFAULT_THRESHOLD) -> int:
    """Номер первого непройденного модуля (1-based).

    Модуль 1 открыт всегда; если пройдены все — возвращаем total + 1, то
    есть «открыто всё».
    """
    total = max(0, int(total_modules))
    passed = set()
    for row in rows or []:
        try:
            number = int(_row_get(row, "module_no", 0))
            best = int(_row_get(row, "best_pct", 1) or 0)
        except (TypeError, ValueError):
            continue
        if best >= int(threshold) or _row_get(row, "passed_at", 2):
            passed.add(number)
    for number in range(1, total + 1):
        if number not in passed:
            return number
    return total + 1


# ---------------------------------------------------------------------------
# Квота и склейка двойных кликов (в памяти процесса)
# ---------------------------------------------------------------------------


class ExplainLimit:
    """Скользящее окно попыток: не более limit за window_sec на человека.

    В отличие от токен-корзины проекта здесь честное окно: человек может
    исписать 120 попыток подряд и получить отказ на час — тогда как
    корзина позволяла бы по 2 в секунду вечно.
    """

    def __init__(self, limit: int = EXPLAIN_PER_HOUR, window_sec: int = 3600) -> None:
        self.limit = int(limit)
        self.window_sec = int(window_sec)
        self._hits: Dict[str, List[float]] = {}

    def _prune(self, key: str, now: float) -> List[float]:
        stamps = [t for t in self._hits.get(key, []) if now - t < self.window_sec]
        self._hits[key] = stamps
        return stamps

    def allow(self, key: str, now: Optional[float] = None) -> bool:
        """True — попытку можно записать; False — квота исчерпана (429)."""
        moment = time_now() if now is None else float(now)
        return len(self._prune(str(key), moment)) < self.limit

    def take(self, key: str, now: Optional[float] = None) -> bool:
        """Занимает одну попытку, если она есть в квоте."""
        moment = time_now() if now is None else float(now)
        stamps = self._prune(str(key), moment)
        if len(stamps) >= self.limit:
            return False
        stamps.append(moment)
        if len(self._hits) > 5000:
            self._sweep(moment)
        return True

    def left(self, key: str, now: Optional[float] = None) -> int:
        """Сколько попыток осталось (для тестов и диагностики)."""
        moment = time_now() if now is None else float(now)
        return max(0, self.limit - len(self._prune(str(key), moment)))

    def _sweep(self, now: float) -> None:
        """Выбрасывает ключи, у которых окно уже пустое."""
        dead = [k for k in self._hits if not self._prune(k, now)]
        for key in dead:
            del self._hits[key]

    def reset(self) -> None:
        self._hits.clear()


class ExplainDedup:
    """Склейка одинаковых попыток в коротком окне (двойной клик).

    Возвращает прошлый результат для той же тройки
    (человек, курс+модуль, хэш текста), если он моложе window_sec. Так
    повторная отправка не даёт второй XP и не расходует квоту.
    """

    def __init__(self, window_sec: float = DEDUP_WINDOW_SEC,
                 max_entries: int = 4000) -> None:
        self.window_sec = float(window_sec)
        self.max_entries = int(max_entries)
        self._seen: Dict[str, Tuple[float, Dict[str, Any]]] = {}

    def get(self, key: str, now: Optional[float] = None) -> Optional[Dict[str, Any]]:
        moment = time_now() if now is None else float(now)
        entry = self._seen.get(str(key))
        if not entry:
            return None
        stamp, result = entry
        if moment - stamp > self.window_sec:
            self._seen.pop(str(key), None)
            return None
        return dict(result)

    def put(self, key: str, result: Dict[str, Any], now: Optional[float] = None) -> None:
        moment = time_now() if now is None else float(now)
        if len(self._seen) >= self.max_entries:
            self._drop_stale(moment)
        self._seen[str(key)] = (moment, dict(result))

    def _drop_stale(self, now: float) -> None:
        dead = [k for k, (stamp, _r) in self._seen.items()
                if now - stamp > self.window_sec]
        for key in dead:
            del self._seen[key]
        if len(self._seen) >= self.max_entries:
            # Всё ещё полно (много разных людей за 5 секунд): освобождаем
            # половину по времени — точность склейки важнее памяти.
            for key, _entry in sorted(self._seen.items(), key=lambda kv: kv[1][0])[
                    : self.max_entries // 2]:
                del self._seen[key]

    def reset(self) -> None:
        self._seen.clear()


# ---------------------------------------------------------------------------
# SQL (строки, а не запросы: логика соединений — в main.py)
# ---------------------------------------------------------------------------

COURSE_MODULE_PROGRESS_SQL: Dict[str, str] = {
    "select": """
        SELECT module_no, best_pct, passed_at
          FROM course_module_progress
         WHERE telegram_id = %s AND course_id = %s
         ORDER BY module_no
    """,
    "attempts_recent": """
        SELECT COUNT(*) AS n
          FROM course_module_attempts
         WHERE telegram_id = %s
           AND created_at >= NOW() - INTERVAL '1 hour'
    """,
    "upsert": """
        INSERT INTO course_module_progress
            (telegram_id, course_id, module_no, best_pct, passed_at, updated_at)
        VALUES (%s, %s, %s, %s, %s, NOW())
        ON CONFLICT (telegram_id, course_id, module_no)
        DO UPDATE SET best_pct = GREATEST(course_module_progress.best_pct,
                                          EXCLUDED.best_pct),
                      passed_at = COALESCE(course_module_progress.passed_at,
                                           EXCLUDED.passed_at),
                      updated_at = NOW()
    """,
    "insert_attempt": """
        INSERT INTO course_module_attempts
            (telegram_id, course_id, module_no, attempt_hash, pct)
        VALUES (%s, %s, %s, %s, %s)
    """,
}

