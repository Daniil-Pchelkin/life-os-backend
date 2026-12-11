"""«Книги» и «Граф мыслей» — серверное хранение и агрегация.

Контракт: docs/reading-graph-spec.md. Модуль намеренно тонкий, как
`userstate.py` и `subscriptions.py`: SQL-хелперы + чистые функции, готовые
к JSON. Все запросы фильтруются по `telegram_id` — пользователь не может
прочитать или изменить чужие книги, заметки и логи.

Граница API: в БД поля snake_case (`cover_url`, `total_pages`), наружу —
camelCase (`coverUrl`, `totalPages`). Преобразование живёт здесь, чтобы
main.py оставался тонким и не дублировал маппинг.

Почему агрегация считается в Python, а не одним SQL: объём личных данных
(книги + логи за годы) — тысячи строк, зато чистую функцию `build_stats`
можно протестировать без Postgres. Это важно: в окружении нет живой БД.
"""

from __future__ import annotations

import datetime as dt
import json
import logging
from typing import Any, Dict, Iterable, List, Optional, Sequence

import subscriptions

logger = logging.getLogger("axiom.reading")

#: Фиксированный список категорий (контракт).
CATEGORIES = (
    "Психология",
    "Бизнес",
    "Дисциплина",
    "Философия",
    "Художественная",
    "Другое",
)

#: Допустимые статусы книги.
STATUSES = ("reading", "planned", "done", "dropped")

#: Пределы из ТЗ/контракта.
MAX_TITLE = 200
MAX_AUTHOR = 200
MAX_COVER_URL = 1000
MAX_PAGES = 10000
MAX_NOTE = 4000
MAX_TAGS = 10
MAX_TAG_LEN = 30
MAX_UID = 64
MAX_GRAPH_TITLE = 200
MAX_GRAPH_BODY = 4000

#: Форматы файлов, которые принимает импорт (reader.js/readers).
IMPORT_FORMATS = ("pdf", "txt", "epub", "fb2")

#: Пределы скрытых таймеров чтения.
MAX_TIMINGS = 2000            # записей {page, seconds} на книгу
MAX_VISIT_SECONDS = 300       # один визит на страницу: > 5 мин считаем AFK
MAX_PAGE_SECONDS = 86400      # накопленное время страницы (сутки)

#: Поля книги, которые можно создать/обновить (snake_case, как в БД).
BOOK_FIELDS = (
    "title",
    "author",
    "cover_url",
    "category",
    "status",
    "total_pages",
    "current_page",
    "rating",
    "started_at",
    "finished_at",
    "format",
    "page_count",
    "page_timings",
    "file_size",
    "cover_seed",
)

_BOOK_DEFAULTS: Dict[str, Any] = {
    "title": "",
    "author": "",
    "cover_url": "",
    "category": "Другое",
    "status": "planned",
    "total_pages": 0,
    "current_page": 0,
    "rating": None,
    "started_at": None,
    "finished_at": None,
    "format": "",
    "page_count": 0,
    "page_timings": [],
    "file_size": 0,
    "cover_seed": "",
}


# ---------------------------------------------------------------------------
# Сериализация (snake_case БД -> camelCase API)
# ---------------------------------------------------------------------------

def _iso_date(value: Any) -> Optional[str]:
    """DATE -> "YYYY-MM-DD" (None остаётся None)."""
    if value is None:
        return None
    if isinstance(value, dt.datetime):
        return value.date().isoformat()
    if isinstance(value, dt.date):
        return value.isoformat()
    return str(value)[:10] or None


def _iso_dt(value: Any) -> Optional[str]:
    """TIMESTAMPTZ -> ISO-8601."""
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def _coerce_timings(value: Any) -> List[Dict[str, int]]:
    """JSONB/строка/список -> чистый список `{page, seconds}`.

    Мусор и отрицательные значения отбрасываются: статистика темпа не
    должна падать из-за старых/битых данных в jsonb.
    """
    if value is None:
        return []
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except (TypeError, ValueError):
            return []
    if not isinstance(value, (list, tuple)):
        return []
    out: List[Dict[str, int]] = []
    for item in value:
        if not isinstance(item, dict):
            continue
        try:
            page = int(item.get("page"))
            seconds = int(item.get("seconds"))
        except (TypeError, ValueError):
            continue
        if page < 1 or page > MAX_PAGES or seconds <= 0:
            continue
        out.append({"page": page, "seconds": min(seconds, MAX_PAGE_SECONDS)})
    return out


def timing_tempo(timings: Any) -> Dict[str, Any]:
    """Среднее/медиана по страницам: секунды на страницу, страниц в час.

    `timings` — уже агрегированные записи (одна страница = одна запись),
    поэтому делим на число записей, а не на число визитов.
    """
    entries = _coerce_timings(timings)
    seconds = [e["seconds"] for e in entries]
    if not seconds:
        return {
            "samplePages": 0,
            "totalSeconds": 0,
            "secondsPerPage": 0,
            "pagesPerHour": 0,
            "medianSeconds": 0,
        }
    total = sum(seconds)
    mean = total / len(seconds)
    ordered = sorted(seconds)
    mid = len(ordered) // 2
    median = ordered[mid] if len(ordered) % 2 else (ordered[mid - 1] + ordered[mid]) / 2
    return {
        "samplePages": len(seconds),
        "totalSeconds": total,
        "secondsPerPage": round(mean, 1),
        "pagesPerHour": round(3600 / mean, 1) if mean else 0,
        "medianSeconds": round(median, 1),
    }


def book_dict(row: Any) -> Dict[str, Any]:
    """Строка books -> Book из контракта."""
    timings = _coerce_timings(row.get("page_timings"))
    tempo = timing_tempo(timings)
    return {
        "id": row["id"],
        "title": row["title"] or "",
        "author": row["author"] or "",
        "coverUrl": row["cover_url"] or "",
        "category": row["category"] or "Другое",
        "status": row["status"] or "planned",
        "totalPages": int(row["total_pages"] or 0),
        "currentPage": int(row["current_page"] or 0),
        "rating": row["rating"],
        "startedAt": _iso_date(row["started_at"]),
        "finishedAt": _iso_date(row["finished_at"]),
        "createdAt": _iso_dt(row["created_at"]),
        # --- импортированные файлы и скрытые таймеры -----------------------
        "format": (row.get("format") or "").lower(),
        "pageCount": int(row.get("page_count") or 0),
        "pageTimings": timings,
        "fileSize": int(row.get("file_size") or 0),
        "coverSeed": row.get("cover_seed") or "",
        "tempo": tempo,
    }


def note_dict(row: Any) -> Dict[str, Any]:
    """Строка book_notes -> Note из контракта."""
    return {
        "id": row["id"],
        "bookId": row["book_id"],
        "page": row["page"],
        "text": row["text"] or "",
        "createdAt": _iso_dt(row["created_at"]),
    }


def log_dict(row: Any) -> Dict[str, Any]:
    """Строка reading_logs -> ReadingLog из контракта."""
    return {
        "id": row["id"],
        "bookId": row["book_id"],
        "pages": int(row["pages"] or 0),
        "minutes": int(row["minutes"] or 0),
        "pageEnd": row["page_end"],
        "loggedOn": _iso_date(row["logged_on"]),
    }


def graph_dict(row: Any) -> Dict[str, Any]:
    """Строка graph_notes -> GraphNote из контракта."""
    tags = row["tags"]
    if tags is None:
        tags = []
    return {
        "uid": row["uid"],
        "title": row["title"] or "",
        "body": row["body"] or "",
        "tags": [str(t) for t in tags],
        "createdAt": _iso_dt(row["created_at"]),
        "updatedAt": _iso_dt(row["updated_at"]),
    }


# ---------------------------------------------------------------------------
# Валидация (defence in depth; основная — pydantic в main.py)
# ---------------------------------------------------------------------------

def _as_date(value: Any) -> Optional[dt.date]:
    """Приводит date/ISO-строку к date. ValueError на мусоре."""
    if value is None or value == "":
        return None
    if isinstance(value, dt.datetime):
        return value.date()
    if isinstance(value, dt.date):
        return value
    if isinstance(value, str):
        try:
            return dt.date.fromisoformat(value[:10])
        except ValueError:
            raise ValueError("invalid date, expected YYYY-MM-DD")
    raise ValueError("invalid date, expected YYYY-MM-DD")


def _as_int(value: Any, name: str, low: int, high: int) -> int:
    if isinstance(value, bool):
        raise ValueError(f"{name} must be an integer")
    try:
        n = int(value)
    except (TypeError, ValueError):
        raise ValueError(f"{name} must be an integer")
    if n < low or n > high:
        raise ValueError(f"{name} must be between {low} and {high}")
    return n


def _clean_tags(tags: Any) -> List[str]:
    """Список тегов: строки, без пустых, без дублей, лимиты контракта."""
    if tags is None:
        return []
    if not isinstance(tags, (list, tuple)):
        raise ValueError("tags must be a list")
    if len(tags) > MAX_TAGS:
        raise ValueError(f"tags: no more than {MAX_TAGS} items")
    out: List[str] = []
    for tag in tags:
        if not isinstance(tag, str):
            raise ValueError("tags must contain strings")
        cleaned = "".join(ch for ch in tag if ch.isprintable()).strip()
        if not cleaned:
            continue
        if len(cleaned) > MAX_TAG_LEN:
            raise ValueError(f"each tag must be at most {MAX_TAG_LEN} characters")
        if cleaned not in out:
            out.append(cleaned)
    return out


def _text(value: Any, name: str, max_len: int, *, allow_empty: bool = True) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{name} must be a string")
    cleaned = "".join(ch for ch in value if ch.isprintable() or ch in "\n\t").strip()
    if not cleaned and not allow_empty:
        raise ValueError(f"{name} must not be empty")
    if len(cleaned) > max_len:
        raise ValueError(f"{name} must be at most {max_len} characters")
    return cleaned


def _validate_timings(value: Any, *, max_entry: int = MAX_PAGE_SECONDS) -> List[Dict[str, int]]:
    """Строгая проверка pageTimings (для записи), ValueError на мусоре."""
    if value is None:
        return []
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except (TypeError, ValueError):
            raise ValueError("pageTimings must be valid JSON")
    if not isinstance(value, (list, tuple)):
        raise ValueError("pageTimings must be a list")
    if len(value) > MAX_TIMINGS:
        raise ValueError(f"pageTimings: no more than {MAX_TIMINGS} items")
    out: List[Dict[str, int]] = []
    for item in value:
        if not isinstance(item, dict):
            raise ValueError("pageTimings items must be objects")
        page = _as_int(item.get("page"), "pageTimings.page", 1, MAX_PAGES)
        seconds = _as_int(item.get("seconds"), "pageTimings.seconds", 0, max_entry)
        if seconds > 0:
            out.append({"page": page, "seconds": seconds})
    return out


def _merge_page_timings(existing: Any, incoming: Any) -> List[Dict[str, int]]:
    """Сливает новые визиты со старыми: одна строка на страницу.

    Новый визит ограничен MAX_VISIT_SECONDS (5 минут): всё, что дольше,
    считается AFK и не портит средний темп. Накопленное по странице
    ограничено сутками. При переполнении выбрасываются самые старые
    записи (начало списка), чтобы сохранять недавнюю историю.
    """
    visits = _validate_timings(incoming, max_entry=MAX_PAGE_SECONDS)
    merged = _coerce_timings(existing)
    index = {entry["page"]: pos for pos, entry in enumerate(merged)}
    for visit in visits:
        seconds = min(visit["seconds"], MAX_VISIT_SECONDS)
        if seconds <= 0:
            continue
        pos = index.get(visit["page"])
        if pos is None:
            index[visit["page"]] = len(merged)
            merged.append({"page": visit["page"], "seconds": seconds})
        else:
            merged[pos]["seconds"] = min(
                merged[pos]["seconds"] + seconds, MAX_PAGE_SECONDS
            )
    if len(merged) > MAX_TIMINGS:
        merged = merged[-MAX_TIMINGS:]
    return merged


def _timings_json(value: Any) -> str:
    """Список таймингов -> строка для `%s::jsonb`."""
    return json.dumps(_coerce_timings(value), ensure_ascii=False, separators=(",", ":"))


def _normalize_book(data: Dict[str, Any], *, merged: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Проверяет и нормализует поля книги. Возвращает только BOOK_FIELDS.

    `merged` — итоговое состояние (для частичного обновления), чтобы
    проверить `current_page <= total_pages` с учётом старых значений.
    """
    if not isinstance(data, dict):
        raise ValueError("invalid book payload")
    out: Dict[str, Any] = {}
    for key in BOOK_FIELDS:
        if key in data:
            out[key] = data[key]

    state = dict(merged or {})
    state.update(out)

    title = _text(state.get("title", ""), "title", MAX_TITLE, allow_empty=False)
    author = _text(state.get("author", ""), "author", MAX_AUTHOR)
    cover_url = _text(state.get("cover_url", ""), "coverUrl", MAX_COVER_URL)
    category = state.get("category") or "Другое"
    if category not in CATEGORIES:
        raise ValueError("category is not in the allowed list")
    status = state.get("status") or "planned"
    if status not in STATUSES:
        raise ValueError("status is not in the allowed list")
    total_pages = _as_int(state.get("total_pages", 0), "totalPages", 0, MAX_PAGES)
    current_page = _as_int(state.get("current_page", 0), "currentPage", 0, MAX_PAGES)
    if total_pages and current_page > total_pages:
        raise ValueError("currentPage must not exceed totalPages")

    rating = state.get("rating")
    if rating is not None:
        rating = _as_int(rating, "rating", 1, 5)

    started_at = _as_date(state.get("started_at"))
    finished_at = _as_date(state.get("finished_at"))

    book_format = _text(state.get("format", ""), "format", 8).lower()
    if book_format and book_format not in IMPORT_FORMATS:
        raise ValueError("format must be one of: " + ", ".join(IMPORT_FORMATS))
    page_count = _as_int(state.get("page_count", 0), "pageCount", 0, MAX_PAGES)
    file_size = _as_int(state.get("file_size", 0), "fileSize", 0, 10**10)
    cover_seed = _text(state.get("cover_seed", ""), "coverSeed", 32)
    if "page_timings" in data:
        page_timings = _validate_timings(state.get("page_timings"))
    else:
        page_timings = _coerce_timings(state.get("page_timings"))
    # Файловая книга без отдельного totalPages: страницы = pageCount.
    if not total_pages and page_count:
        total_pages = page_count
        if total_pages and current_page > total_pages:
            raise ValueError("currentPage must not exceed totalPages")

    return {
        "title": title,
        "author": author,
        "cover_url": cover_url,
        "category": category,
        "status": status,
        "total_pages": total_pages,
        "current_page": current_page,
        "rating": rating,
        "started_at": started_at,
        "finished_at": finished_at,
        "format": book_format,
        "page_count": page_count,
        "page_timings": page_timings,
        "file_size": file_size,
        "cover_seed": cover_seed,
    }


def _normalize_graph(data: Dict[str, Any], *, existing: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Проверяет частичное обновление заметки графа."""
    out: Dict[str, Any] = {}
    if "title" in data:
        out["title"] = _text(data["title"], "title", MAX_GRAPH_TITLE)
    if "body" in data:
        out["body"] = _text(data["body"], "body", MAX_GRAPH_BODY)
    if "tags" in data:
        out["tags"] = _clean_tags(data["tags"])
    if existing is not None:
        # Проверяем итог, даже если пришло только одно поле.
        _text(existing.get("title", ""), "title", MAX_GRAPH_TITLE)
        _text(existing.get("body", ""), "body", MAX_GRAPH_BODY)
        _clean_tags(existing.get("tags", []))
    return out


# ---------------------------------------------------------------------------
# Чистая агрегация статистики (тестируется без БД)
# ---------------------------------------------------------------------------

def build_stats(
    books: Iterable[Dict[str, Any]],
    logs: Iterable[Dict[str, Any]],
    goal: Optional[Dict[str, Any]],
    *,
    days: int = 30,
    today: Optional[dt.date] = None,
) -> Dict[str, Any]:
    """Собирает объект `/books/stats` из строк books/reading_logs/goal.

    `days` — длина daily-окна (контракт использует 14/30). Пустые дни
    заполняются нулями, поэтому график на фронте не «прыгает».

    Стрик: подряд идущие дни с pages > 0, начиная с сегодня ИЛИ вчера.
    Если сегодня ещё не читали, но вчера читали — стрик сохраняется, иначе
    он обнулялся бы каждое утро до первой сессии.
    """
    today = today or dt.date.today()
    days = max(1, min(int(days), 366))

    books = [b for b in books if isinstance(b, dict)]
    logs = [l for l in logs if isinstance(l, dict)]

    pages_by_day: Dict[dt.date, int] = {}
    pages_total = 0
    minutes_total = 0
    for entry in logs:
        pages = int(entry.get("pages") or 0)
        pages_total += pages
        minutes_total += int(entry.get("minutes") or 0)
        day = _as_date(entry.get("logged_on"))
        if day is not None and pages > 0:
            pages_by_day[day] = pages_by_day.get(day, 0) + pages

    daily: List[Dict[str, Any]] = []
    pages_in_window = 0
    for offset in range(days - 1, -1, -1):
        day = today - dt.timedelta(days=offset)
        pages = pages_by_day.get(day, 0)
        pages_in_window += pages
        daily.append({"date": day.isoformat(), "pages": pages})

    streak = 0
    cursor = today
    if pages_by_day.get(cursor, 0) <= 0:
        cursor = today - dt.timedelta(days=1)
    while pages_by_day.get(cursor, 0) > 0:
        streak += 1
        cursor -= dt.timedelta(days=1)

    books_read_total = sum(1 for b in books if b.get("status") == "done")
    books_read_year = 0
    for b in books:
        if b.get("status") != "done":
            continue
        # finished_at может быть не заполнен, если книгу отметили «done»
        # без даты. Тогда берём дату создания — иначе годовая цель молча
        # теряла бы прочитанные книги.
        stamp = _as_date(b.get("finished_at")) or _as_date(b.get("created_at"))
        if stamp is not None and stamp.year == today.year:
            books_read_year += 1

    goal_year = int(goal.get("year") or today.year) if goal else today.year
    goal_books = int(goal.get("targetBooks") or 0) if goal else 0
    # Цель прошлого года не должна «выполняться» в новом: показываем 0,
    # пока фронт не обновит goal.year.
    if goal_year != today.year:
        goal_books = 0

    category_books: Dict[str, int] = {}
    book_category: Dict[Any, str] = {}
    for b in books:
        category = b.get("category") or "Другое"
        category_books[category] = category_books.get(category, 0) + 1
        book_category[b.get("id")] = category

    category_pages: Dict[str, int] = {}
    for entry in logs:
        category = book_category.get(entry.get("book_id"))
        if category is None:
            continue
        category_pages[category] = category_pages.get(category, 0) + int(entry.get("pages") or 0)

    ordered = [c for c in CATEGORIES if c in category_books]
    ordered += sorted(c for c in category_books if c not in CATEGORIES)
    categories = [
        {
            "category": c,
            "books": category_books.get(c, 0),
            "pages": category_pages.get(c, 0),
        }
        for c in ordered
    ]

    # Скрытые таймеры страниц: средний темп по всем книгам. Считается по
    # page_timings (jsonb), поэтому одинаково работает и без ручных сессий.
    tempo_entries: List[Dict[str, int]] = []
    for b in books:
        tempo_entries.extend(_coerce_timings(b.get("page_timings")))
    tempo = timing_tempo(tempo_entries)

    return {
        "booksReadTotal": books_read_total,
        "booksReadYear": books_read_year,
        "goalBooks": goal_books,
        "goalYear": goal_year,
        "pagesTotal": pages_total,
        "pages30": pages_in_window,
        "pagesPerDay30": round(pages_in_window / days, 1),
        "pagesPerHour": round(pages_total / minutes_total * 60, 1) if minutes_total > 0 else None,
        "streakDays": streak,
        "daily": daily,
        "categories": categories,
        "tempo": tempo,
    }


# ---------------------------------------------------------------------------
# SQL-хелперы
# ---------------------------------------------------------------------------

def _fetch_books(cur, telegram_id: int) -> List[Any]:
    cur.execute(
        "SELECT * FROM books WHERE telegram_id = %s ORDER BY created_at DESC, id DESC",
        (telegram_id,),
    )
    return cur.fetchall() or []


def _fetch_book(cur, telegram_id: int, book_id: int) -> Optional[Any]:
    cur.execute(
        "SELECT * FROM books WHERE id = %s AND telegram_id = %s",
        (book_id, telegram_id),
    )
    return cur.fetchone()


def _fetch_goal(cur, telegram_id: int) -> Dict[str, Any]:
    cur.execute(
        "SELECT year, target_books FROM reading_goal WHERE telegram_id = %s",
        (telegram_id,),
    )
    row = cur.fetchone()
    if not row:
        return {"year": dt.date.today().year, "targetBooks": 0}
    return {"year": int(row["year"] or dt.date.today().year),
            "targetBooks": int(row["target_books"] or 0)}


def list_books(telegram_id: int) -> Dict[str, Any]:
    """GET /books: книги + текущая цель."""
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        rows = _fetch_books(cur, telegram_id)
        goal = _fetch_goal(cur, telegram_id)
    return {"books": [book_dict(r) for r in rows], "goal": goal}


def create_book(telegram_id: int, username: str, data: Dict[str, Any]) -> Dict[str, Any]:
    """POST /books. Возвращает созданную книгу."""
    fields = _normalize_book(data)
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        subscriptions.ensure_user(cur, telegram_id, username)
        cur.execute(
            """
            INSERT INTO books (telegram_id, title, author, cover_url, category,
                               status, total_pages, current_page, rating,
                               started_at, finished_at, format, page_count,
                               page_timings, file_size, cover_seed)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                    %s, %s, %s::jsonb, %s, %s)
            RETURNING *
            """,
            (
                telegram_id,
                fields["title"],
                fields["author"],
                fields["cover_url"],
                fields["category"],
                fields["status"],
                fields["total_pages"],
                fields["current_page"],
                fields["rating"],
                fields["started_at"],
                fields["finished_at"],
                fields["format"],
                fields["page_count"],
                _timings_json(fields["page_timings"]),
                fields["file_size"],
                fields["cover_seed"],
            ),
        )
        row = cur.fetchone()
    return book_dict(row)


def import_book(telegram_id: int, username: str, data: Dict[str, Any]) -> Dict[str, Any]:
    """POST /books/import: метаданные файла, сам файл живёт в IndexedDB.

    Создаёт книгу формата pdf/txt/epub/fb2. Если статус не задан — сразу
    `reading`, потому что импорт означает «начинаю читать».
    """
    if not isinstance(data, dict):
        raise ValueError("invalid import payload")
    book_format = _text(data.get("format", ""), "format", 8).lower()
    if book_format not in IMPORT_FORMATS:
        raise ValueError("format must be one of: " + ", ".join(IMPORT_FORMATS))
    payload = dict(data)
    payload["format"] = book_format
    payload.setdefault("status", "reading")
    payload.setdefault("category", "Другое")
    page_count = _as_int(payload.get("page_count", 0), "pageCount", 1, MAX_PAGES)
    payload["page_count"] = page_count
    if not payload.get("total_pages"):
        payload["total_pages"] = page_count
    return create_book(telegram_id, username, payload)


def update_book(telegram_id: int, book_id: int, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """PUT /books/{id}: частичное обновление. None — книги нет/чужая."""
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        row = _fetch_book(cur, telegram_id, book_id)
        if row is None:
            return None
        current = {key: row[key] for key in BOOK_FIELDS if key in row}
        fields = _normalize_book(data, merged=current)

        cur.execute(
            """
            UPDATE books
               SET title = %s, author = %s, cover_url = %s, category = %s,
                   status = %s, total_pages = %s, current_page = %s,
                   rating = %s, started_at = %s, finished_at = %s,
                   format = %s, page_count = %s, page_timings = %s::jsonb,
                   file_size = %s, cover_seed = %s,
                   updated_at = NOW()
             WHERE id = %s AND telegram_id = %s
            RETURNING *
            """,
            (
                fields["title"],
                fields["author"],
                fields["cover_url"],
                fields["category"],
                fields["status"],
                fields["total_pages"],
                fields["current_page"],
                fields["rating"],
                fields["started_at"],
                fields["finished_at"],
                fields["format"],
                fields["page_count"],
                _timings_json(fields["page_timings"]),
                fields["file_size"],
                fields["cover_seed"],
                book_id,
                telegram_id,
            ),
        )
        updated = cur.fetchone()
    return book_dict(updated)


def delete_book(telegram_id: int, book_id: int) -> bool:
    """DELETE /books/{id}. Логи/заметки удаляются каскадом в БД."""
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute(
            "DELETE FROM books WHERE id = %s AND telegram_id = %s RETURNING id",
            (book_id, telegram_id),
        )
        return cur.fetchone() is not None


def set_progress(
    telegram_id: int,
    username: str,
    book_id: int,
    page: int,
    *,
    minutes: int = 0,
    log: bool = True,
    page_timings: Any = None,
) -> Optional[Dict[str, Any]]:
    """POST /books/{id}/progress.

    Статус автоматически НЕ меняется (контракт): если страница дошла до
    конца, фронт сам предложит отметить книгу прочитанной.

    `pages` в логе — разница между новой и старой страницей: прогресс
    «прыгнул» на 50 страниц, значит прочитано 50, а не 250.

    `page_timings` — пачка скрытых таймеров `[{page, seconds}]`, которая
    сливается с уже сохранённой в jsonb. Так прогресс и время страниц
    уезжают на сервер одним запросом при листании.
    """
    page = _as_int(page, "page", 0, MAX_PAGES)
    minutes = _as_int(minutes, "minutes", 0, 10000)

    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        subscriptions.ensure_user(cur, telegram_id, username)
        row = _fetch_book(cur, telegram_id, book_id)
        if row is None:
            return None
        total = int(row["total_pages"] or 0)
        if total and page > total:
            raise ValueError("page must not exceed totalPages")
        old_page = int(row["current_page"] or 0)
        read_pages = max(0, page - old_page)
        timings = _merge_page_timings(row.get("page_timings"), page_timings)

        cur.execute(
            """
            UPDATE books
               SET current_page = %s,
                   page_timings = %s::jsonb,
                   started_at = CASE
                       WHEN started_at IS NULL AND status = 'reading' THEN CURRENT_DATE
                       ELSE started_at
                   END,
                   updated_at = NOW()
             WHERE id = %s AND telegram_id = %s
            RETURNING *
            """,
            (page, _timings_json(timings), book_id, telegram_id),
        )
        book = book_dict(cur.fetchone())

        log_row = None
        if log and read_pages > 0:
            cur.execute(
                """
                INSERT INTO reading_logs (telegram_id, book_id, pages, minutes,
                                          page_end, logged_on)
                VALUES (%s, %s, %s, %s, %s, CURRENT_DATE)
                RETURNING *
                """,
                (telegram_id, book_id, read_pages, minutes, page),
            )
            log_row = log_dict(cur.fetchone())

    return {"book": book, "log": log_row}


def set_timings(telegram_id: int, book_id: int, page_timings: Any) -> Optional[Dict[str, Any]]:
    """PUT /books/{id}/timings: доливка скрытых таймеров без смены страницы.

    Нужна, когда читатель закрывают/сворачивают на той же странице: время
    страницы надо сохранить, а `current_page` не изменился.
    """
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        row = _fetch_book(cur, telegram_id, book_id)
        if row is None:
            return None
        timings = _merge_page_timings(row.get("page_timings"), page_timings)
        cur.execute(
            """
            UPDATE books
               SET page_timings = %s::jsonb, updated_at = NOW()
             WHERE id = %s AND telegram_id = %s
            RETURNING *
            """,
            (_timings_json(timings), book_id, telegram_id),
        )
        updated = cur.fetchone()
    return book_dict(updated)


def add_session(
    telegram_id: int,
    username: str,
    book_id: int,
    page_end: int,
    minutes: int,
    pages: int,
    started_at: Any = None,
) -> Optional[Dict[str, Any]]:
    """POST /reading/sessions: явная сессия чтения.

    Возвращает `{log, book}`; None — книги нет/чужая. Дату сессии берём из
    `startedAt` (клиент может прислать ISO-дату/дату-время), иначе сегодня.
    """
    page_end = _as_int(page_end, "pageEnd", 0, MAX_PAGES)
    minutes = _as_int(minutes, "minutes", 0, 10000)
    pages = _as_int(pages, "pages", 0, MAX_PAGES)
    logged_on = _as_date(started_at) or dt.date.today()

    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        subscriptions.ensure_user(cur, telegram_id, username)
        row = _fetch_book(cur, telegram_id, book_id)
        if row is None:
            return None
        total = int(row["total_pages"] or 0)
        if total and page_end > total:
            raise ValueError("pageEnd must not exceed totalPages")

        cur.execute(
            """
            INSERT INTO reading_logs (telegram_id, book_id, pages, minutes,
                                      page_end, logged_on)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING *
            """,
            (telegram_id, book_id, pages, minutes, page_end, logged_on),
        )
        log_row = log_dict(cur.fetchone())

        cur.execute(
            """
            UPDATE books
               SET current_page = GREATEST(current_page, %s),
                   started_at = COALESCE(started_at, %s),
                   updated_at = NOW()
             WHERE id = %s AND telegram_id = %s
            RETURNING *
            """,
            (page_end, logged_on, book_id, telegram_id),
        )
        book = book_dict(cur.fetchone())

    return {"log": log_row, "book": book}


def list_notes(telegram_id: int, book_id: int) -> Optional[List[Dict[str, Any]]]:
    """GET /books/{id}/notes. None — книги нет/чужая (404 на API)."""
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        if _fetch_book(cur, telegram_id, book_id) is None:
            return None
        cur.execute(
            """
            SELECT * FROM book_notes
             WHERE telegram_id = %s AND book_id = %s
             ORDER BY created_at DESC, id DESC
            """,
            (telegram_id, book_id),
        )
        return [note_dict(r) for r in (cur.fetchall() or [])]


def add_note(
    telegram_id: int,
    username: str,
    book_id: int,
    text: str,
    page: Optional[int] = None,
) -> Optional[Dict[str, Any]]:
    """POST /books/{id}/notes. None — книги нет/чужая."""
    text = _text(text, "text", MAX_NOTE, allow_empty=False)
    page = None if page is None else _as_int(page, "page", 0, MAX_PAGES)

    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        subscriptions.ensure_user(cur, telegram_id, username)
        if _fetch_book(cur, telegram_id, book_id) is None:
            return None
        cur.execute(
            """
            INSERT INTO book_notes (telegram_id, book_id, page, text)
            VALUES (%s, %s, %s, %s)
            RETURNING *
            """,
            (telegram_id, book_id, page, text),
        )
        return note_dict(cur.fetchone())


def delete_note(telegram_id: int, note_id: int) -> bool:
    """DELETE /books/notes/{id}."""
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute(
            "DELETE FROM book_notes WHERE id = %s AND telegram_id = %s RETURNING id",
            (note_id, telegram_id),
        )
        return cur.fetchone() is not None


def get_goal(telegram_id: int) -> Dict[str, Any]:
    """GET /books/goal. Если строки нет — текущий год и 0 книг."""
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        return _fetch_goal(cur, telegram_id)


def set_goal(
    telegram_id: int, username: str, year: int, target_books: int
) -> Dict[str, Any]:
    """PUT /books/goal (upsert: одна строка на пользователя)."""
    year = _as_int(year, "year", 2000, 2100)
    target_books = _as_int(target_books, "targetBooks", 0, MAX_PAGES)
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        subscriptions.ensure_user(cur, telegram_id, username)
        cur.execute(
            """
            INSERT INTO reading_goal (telegram_id, year, target_books)
            VALUES (%s, %s, %s)
            ON CONFLICT (telegram_id) DO UPDATE
               SET year = EXCLUDED.year,
                   target_books = EXCLUDED.target_books
            RETURNING year, target_books
            """,
            (telegram_id, year, target_books),
        )
        row = cur.fetchone()
    return {"year": int(row["year"]), "targetBooks": int(row["target_books"])}


def stats(telegram_id: int, days: int = 30) -> Dict[str, Any]:
    """GET /books/stats?days=N."""
    days = max(1, min(int(days), 366))
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute(
            "SELECT id, status, category, finished_at, created_at, page_timings "
            "FROM books WHERE telegram_id = %s",
            (telegram_id,),
        )
        books = cur.fetchall() or []
        cur.execute(
            "SELECT book_id, pages, minutes, logged_on "
            "FROM reading_logs WHERE telegram_id = %s",
            (telegram_id,),
        )
        logs = cur.fetchall() or []
        goal = _fetch_goal(cur, telegram_id)
    return build_stats(books, logs, goal, days=days)


# ---------------------------------------------------------------------------
# «Граф мыслей»
# ---------------------------------------------------------------------------

def list_graph_notes(telegram_id: int) -> List[Dict[str, Any]]:
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute(
            "SELECT * FROM graph_notes WHERE telegram_id = %s "
            "ORDER BY updated_at DESC, id DESC",
            (telegram_id,),
        )
        return [graph_dict(r) for r in (cur.fetchall() or [])]


def upsert_graph_note(
    telegram_id: int,
    username: str,
    uid: str,
    title: str,
    body: str,
    tags: Sequence[str],
) -> Dict[str, Any]:
    """POST /graph/notes: upsert по (telegram_id, uid)."""
    uid = _text(uid, "uid", MAX_UID, allow_empty=False)
    title = _text(title, "title", MAX_GRAPH_TITLE)
    body = _text(body, "body", MAX_GRAPH_BODY)
    tag_list = _clean_tags(list(tags or []))

    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        subscriptions.ensure_user(cur, telegram_id, username)
        cur.execute(
            """
            INSERT INTO graph_notes (telegram_id, uid, title, body, tags)
            VALUES (%s, %s, %s, %s, %s)
            ON CONFLICT (telegram_id, uid) DO UPDATE
               SET title = EXCLUDED.title,
                   body = EXCLUDED.body,
                   tags = EXCLUDED.tags,
                   updated_at = NOW()
            RETURNING *
            """,
            (telegram_id, uid, title, body, tag_list),
        )
        return graph_dict(cur.fetchone())


def update_graph_note(
    telegram_id: int, uid: str, data: Dict[str, Any]
) -> Optional[Dict[str, Any]]:
    """PUT /graph/notes/{uid}: частичное обновление. None — заметки нет."""
    uid = _text(uid, "uid", MAX_UID, allow_empty=False)
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute(
            "SELECT * FROM graph_notes WHERE telegram_id = %s AND uid = %s",
            (telegram_id, uid),
        )
        row = cur.fetchone()
        if row is None:
            return None

        existing = {
            "title": row["title"] or "",
            "body": row["body"] or "",
            "tags": list(row["tags"] or []),
        }
        fields = _normalize_graph(data, existing=existing)

        title = fields.get("title", existing["title"])
        body = fields.get("body", existing["body"])
        tags = fields.get("tags", existing["tags"])

        cur.execute(
            """
            UPDATE graph_notes
               SET title = %s, body = %s, tags = %s, updated_at = NOW()
             WHERE telegram_id = %s AND uid = %s
            RETURNING *
            """,
            (title, body, tags, telegram_id, uid),
        )
        return graph_dict(cur.fetchone())


def delete_graph_note(telegram_id: int, uid: str) -> bool:
    uid = _text(uid, "uid", MAX_UID, allow_empty=False)
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute(
            "DELETE FROM graph_notes WHERE telegram_id = %s AND uid = %s RETURNING id",
            (telegram_id, uid),
        )
        return cur.fetchone() is not None
