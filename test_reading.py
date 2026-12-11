"""Тесты «Книг» и «Графа мыслей» (reading.py).

Живой Postgres в окружении нет, поэтому тесты делятся на два уровня:

* чистые функции (`build_stats`, сериализаторы, валидаторы) — без БД вообще;
* SQL-хелперы — на фейковом соединении в стиле `test_userstate.py`:
  `subscriptions.connection` подменяется контекстным менеджером, а курсор
  разбирает нормализованный SQL и хранит строки в обычных dict-ах.

Дополнительно проверяем, что все эндпоинты контракта
(docs/reading-graph-spec.md) зарегистрированы в приложении.

Запуск::

    cd life-os-backend
    python -m pytest test_reading.py -q
"""

from __future__ import annotations

import contextlib
import datetime as dt
import unittest
from unittest import mock

import testconfig  # noqa: E402  (единая настройка окружения)
import os

os.environ.setdefault("DATABASE_URL", "")

import reading  # noqa: E402

TODAY = dt.date(2026, 5, 20)


def book_row(**over):
    row = {
        "id": 1,
        "title": "Атомные привычки",
        "author": "Джеймс Клир",
        "cover_url": "https://example.com/cover.jpg",
        "category": "Дисциплина",
        "status": "reading",
        "total_pages": 320,
        "current_page": 40,
        "rating": None,
        "started_at": dt.date(2026, 5, 1),
        "finished_at": None,
        "created_at": dt.datetime(2026, 5, 1, 9, 0, 0),
        "format": "",
        "page_count": 320,
        "page_timings": [],
        "file_size": 0,
        "cover_seed": "",
    }
    row.update(over)
    return row


def _timings(value):
    """JSONB-строка/список -> список (как его вернул бы psycopg2)."""
    if isinstance(value, str):
        import json
        return json.loads(value or "[]")
    return value or []


def log_row(**over):
    row = {
        "id": 1,
        "book_id": 1,
        "pages": 20,
        "minutes": 30,
        "page_end": 60,
        "logged_on": TODAY,
    }
    row.update(over)
    return row


# ---------------------------------------------------------------------------
# Чистая статистика
# ---------------------------------------------------------------------------

class TestBuildStats(unittest.TestCase):
    def test_empty_keeps_contract_shape(self):
        out = reading.build_stats([], [], None, days=30, today=TODAY)
        self.assertEqual(out["booksReadTotal"], 0)
        self.assertEqual(out["booksReadYear"], 0)
        self.assertEqual(out["goalBooks"], 0)
        self.assertEqual(out["goalYear"], 2026)
        self.assertEqual(out["pagesTotal"], 0)
        self.assertEqual(out["pages30"], 0)
        self.assertEqual(out["pagesPerDay30"], 0.0)
        self.assertIsNone(out["pagesPerHour"])
        self.assertEqual(out["streakDays"], 0)
        self.assertEqual(out["categories"], [])
        self.assertEqual(len(out["daily"]), 30)
        self.assertEqual(out["daily"][-1], {"date": "2026-05-20", "pages": 0})
        self.assertEqual(out["daily"][0]["date"], "2026-04-21")

    def test_daily_fills_empty_days_and_limits_window(self):
        logs = [
            log_row(logged_on=TODAY, pages=10),
            log_row(id=2, logged_on=TODAY - dt.timedelta(days=2), pages=7),
            log_row(id=3, logged_on=TODAY - dt.timedelta(days=15), pages=100),
        ]
        out = reading.build_stats([], logs, None, days=14, today=TODAY)
        daily = {d["date"]: d["pages"] for d in out["daily"]}
        self.assertEqual(len(daily), 14)
        self.assertEqual(daily["2026-05-20"], 10)
        self.assertEqual(daily["2026-05-18"], 7)
        self.assertNotIn("2026-05-05", daily)  # вне окна 14 дней
        self.assertEqual(out["pagesTotal"], 117)
        self.assertEqual(out["pages30"], 17)  # `pages30` = сумма в окне days
        self.assertEqual(out["pagesPerDay30"], round(17 / 14, 1))

    def test_days_is_clamped(self):
        out = reading.build_stats([], [], None, days=0, today=TODAY)
        self.assertEqual(len(out["daily"]), 1)
        out = reading.build_stats([], [], None, days=9999, today=TODAY)
        self.assertEqual(len(out["daily"]), 366)

    def test_pages_per_hour(self):
        logs = [log_row(pages=60, minutes=90)]
        out = reading.build_stats([], logs, None, days=30, today=TODAY)
        self.assertEqual(out["pagesPerHour"], 40.0)
        out = reading.build_stats([], [log_row(pages=30, minutes=0)], None,
                                  days=30, today=TODAY)
        self.assertIsNone(out["pagesPerHour"])

    def test_streak_counts_consecutive_days_from_today(self):
        logs = [
            log_row(logged_on=TODAY, pages=5),
            log_row(id=2, logged_on=TODAY - dt.timedelta(days=1), pages=5),
            log_row(id=3, logged_on=TODAY - dt.timedelta(days=2), pages=5),
            log_row(id=4, logged_on=TODAY - dt.timedelta(days=4), pages=5),
        ]
        out = reading.build_stats([], logs, None, days=30, today=TODAY)
        self.assertEqual(out["streakDays"], 3)

    def test_streak_survives_until_yesterday(self):
        logs = [
            log_row(logged_on=TODAY - dt.timedelta(days=1), pages=5),
            log_row(id=2, logged_on=TODAY - dt.timedelta(days=2), pages=5),
        ]
        out = reading.build_stats([], logs, None, days=30, today=TODAY)
        self.assertEqual(out["streakDays"], 2)

    def test_streak_zero_after_gap(self):
        logs = [log_row(logged_on=TODAY - dt.timedelta(days=2), pages=5)]
        out = reading.build_stats([], logs, None, days=30, today=TODAY)
        self.assertEqual(out["streakDays"], 0)

    def test_zero_page_days_do_not_break_or_extend_streak(self):
        logs = [
            log_row(logged_on=TODAY, pages=0, minutes=10),
            log_row(id=2, logged_on=TODAY - dt.timedelta(days=1), pages=5,
                    minutes=10),
        ]
        out = reading.build_stats([], logs, None, days=30, today=TODAY)
        self.assertEqual(out["streakDays"], 1)
        self.assertEqual(out["pagesTotal"], 5)
        self.assertEqual(out["pagesPerHour"], 15.0)

    def test_books_read_year_uses_finished_or_created(self):
        books = [
            {"id": 1, "status": "done", "category": "Бизнес",
             "finished_at": dt.date(2026, 2, 1), "created_at": dt.date(2025, 1, 1)},
            {"id": 2, "status": "done", "category": "Бизнес",
             "finished_at": None, "created_at": dt.date(2026, 3, 1)},
            {"id": 3, "status": "done", "category": "Философия",
             "finished_at": dt.date(2025, 12, 31), "created_at": dt.date(2025, 1, 1)},
            {"id": 4, "status": "reading", "category": "Философия",
             "finished_at": None, "created_at": dt.date(2026, 3, 1)},
        ]
        out = reading.build_stats(books, [], None, days=30, today=TODAY)
        self.assertEqual(out["booksReadTotal"], 3)
        self.assertEqual(out["booksReadYear"], 2)

    def test_goal_of_other_year_is_not_counted(self):
        goal = {"year": 2025, "targetBooks": 50}
        out = reading.build_stats([], [], goal, days=30, today=TODAY)
        self.assertEqual(out["goalYear"], 2025)
        self.assertEqual(out["goalBooks"], 0)

    def test_goal_current_year(self):
        out = reading.build_stats([], [], {"year": 2026, "targetBooks": 24},
                                  days=30, today=TODAY)
        self.assertEqual(out["goalBooks"], 24)

    def test_categories_ordered_and_pages_attributed(self):
        books = [
            {"id": 1, "status": "reading", "category": "Бизнес",
             "finished_at": None, "created_at": None},
            {"id": 2, "status": "reading", "category": "Психология",
             "finished_at": None, "created_at": None},
            {"id": 3, "status": "reading", "category": "Бизнес",
             "finished_at": None, "created_at": None},
        ]
        logs = [log_row(book_id=1, pages=10), log_row(id=2, book_id=3, pages=5),
                log_row(id=3, book_id=999, pages=100)]
        out = reading.build_stats(books, logs, None, days=30, today=TODAY)
        self.assertEqual(
            out["categories"],
            [
                {"category": "Психология", "books": 1, "pages": 0},
                {"category": "Бизнес", "books": 2, "pages": 15},
            ],
        )

    def test_result_is_json_serialisable(self):
        import json
        out = reading.build_stats([book_row()], [log_row()],
                                  {"year": 2026, "targetBooks": 12},
                                  days=14, today=TODAY)
        json.dumps(out)

    def test_tempo_from_page_timings(self):
        books = [book_row(page_timings=[
            {"page": 1, "seconds": 60},
            {"page": 2, "seconds": 180},
        ])]
        out = reading.build_stats(books, [], None, days=14, today=TODAY)
        self.assertEqual(out["tempo"]["samplePages"], 2)
        self.assertEqual(out["tempo"]["totalSeconds"], 240)
        self.assertEqual(out["tempo"]["secondsPerPage"], 120.0)
        self.assertEqual(out["tempo"]["pagesPerHour"], 30.0)
        self.assertEqual(out["tempo"]["medianSeconds"], 120.0)


class TestTimingTempo(unittest.TestCase):
    def test_empty_tempo_is_zero(self):
        self.assertEqual(reading.timing_tempo(None)["pagesPerHour"], 0)
        self.assertEqual(reading.timing_tempo([])["medianSeconds"], 0)

    def test_median_even_count(self):
        tempo = reading.timing_tempo([
            {"page": 1, "seconds": 10},
            {"page": 2, "seconds": 30},
        ])
        self.assertEqual(tempo["medianSeconds"], 20.0)
        self.assertEqual(tempo["secondsPerPage"], 20.0)

    def test_coerce_ignores_garbage(self):
        self.assertEqual(reading._coerce_timings("not json"), [])
        self.assertEqual(reading._coerce_timings({"page": 1}), [])
        self.assertEqual(reading._coerce_timings([
            {"page": 0, "seconds": 10},
            {"page": 1, "seconds": 0},
            {"page": 2, "seconds": -5},
            {"page": "x", "seconds": 5},
            {"page": 3, "seconds": 5},
        ]), [{"page": 3, "seconds": 5}])


# ---------------------------------------------------------------------------
# Сериализация snake_case -> camelCase
# ---------------------------------------------------------------------------

class TestSerialisers(unittest.TestCase):
    def test_book_dict_contract_keys(self):
        out = reading.book_dict(book_row())
        self.assertEqual(
            list(out),
            ["id", "title", "author", "coverUrl", "category", "status",
             "totalPages", "currentPage", "rating", "startedAt", "finishedAt",
             "createdAt", "format", "pageCount", "pageTimings", "fileSize",
             "coverSeed", "tempo"],
        )
        self.assertEqual(out["coverUrl"], "https://example.com/cover.jpg")
        self.assertEqual(out["totalPages"], 320)
        self.assertEqual(out["format"], "")
        self.assertEqual(out["pageCount"], 320)
        self.assertEqual(out["pageTimings"], [])
        self.assertEqual(out["fileSize"], 0)
        self.assertEqual(out["tempo"]["samplePages"], 0)
        self.assertEqual(out["startedAt"], "2026-05-01")
        self.assertIsNone(out["finishedAt"])
        self.assertTrue(out["createdAt"].startswith("2026-05-01T09:00:00"))

    def test_book_dict_nullable_fields(self):
        out = reading.book_dict(book_row(
            title=None, author=None, cover_url=None, category=None,
            status=None, total_pages=None, current_page=None, rating=None,
            started_at=None, finished_at=None, created_at=None,
        ))
        self.assertEqual(out["title"], "")
        self.assertEqual(out["coverUrl"], "")
        self.assertEqual(out["category"], "Другое")
        self.assertEqual(out["status"], "planned")
        self.assertEqual(out["totalPages"], 0)
        self.assertEqual(out["currentPage"], 0)
        self.assertIsNone(out["createdAt"])

    def test_note_dict(self):
        out = reading.note_dict({
            "id": 5, "book_id": 2, "page": 10, "text": "цитата",
            "created_at": dt.datetime(2026, 5, 1, 10, 30),
        })
        self.assertEqual(out["bookId"], 2)
        self.assertEqual(out["page"], 10)
        self.assertEqual(out["text"], "цитата")

    def test_log_dict(self):
        out = reading.log_dict(log_row(logged_on="2026-05-20"))
        self.assertEqual(out["bookId"], 1)
        self.assertEqual(out["pageEnd"], 60)
        self.assertEqual(out["loggedOn"], "2026-05-20")
        self.assertEqual(out["minutes"], 30)

    def test_graph_dict_tags_default_empty(self):
        out = reading.graph_dict({
            "uid": "u1", "title": None, "body": None, "tags": None,
            "created_at": None, "updated_at": None,
        })
        self.assertEqual(out["title"], "")
        self.assertEqual(out["tags"], [])
        self.assertEqual(out["uid"], "u1")


# ---------------------------------------------------------------------------
# Валидация
# ---------------------------------------------------------------------------

class TestValidation(unittest.TestCase):
    def test_defaults(self):
        out = reading._normalize_book({"title": "Книга"})
        self.assertEqual(out["status"], "planned")
        self.assertEqual(out["category"], "Другое")
        self.assertEqual(out["total_pages"], 0)
        self.assertIsNone(out["rating"])

    def test_empty_title_rejected(self):
        for title in ("", "   ", None):
            with self.assertRaises(ValueError):
                reading._normalize_book({"title": title})

    def test_title_limit(self):
        reading._normalize_book({"title": "x" * reading.MAX_TITLE})
        with self.assertRaises(ValueError):
            reading._normalize_book({"title": "x" * (reading.MAX_TITLE + 1)})

    def test_bad_category_and_status(self):
        with self.assertRaises(ValueError):
            reading._normalize_book({"title": "T", "category": "Комиксы"})
        with self.assertRaises(ValueError):
            reading._normalize_book({"title": "T", "status": "reading_now"})

    def test_current_page_above_total_rejected(self):
        with self.assertRaises(ValueError):
            reading._normalize_book({"title": "T", "total_pages": 100,
                                     "current_page": 101})
        # totalPages = 0 значит «неизвестно» — ограничения нет
        reading._normalize_book({"title": "T", "total_pages": 0,
                                 "current_page": 50})

    def test_pages_and_rating_bounds(self):
        with self.assertRaises(ValueError):
            reading._normalize_book({"title": "T", "total_pages": 10001})
        with self.assertRaises(ValueError):
            reading._normalize_book({"title": "T", "rating": 0})
        with self.assertRaises(ValueError):
            reading._normalize_book({"title": "T", "rating": 6})
        self.assertEqual(
            reading._normalize_book({"title": "T", "rating": 5})["rating"], 5
        )

    def test_bool_is_not_int(self):
        with self.assertRaises(ValueError):
            reading._normalize_book({"title": "T", "total_pages": True})

    def test_dates_are_parsed(self):
        out = reading._normalize_book({"title": "T", "started_at": "2026-05-01"})
        self.assertEqual(out["started_at"], dt.date(2026, 5, 1))
        with self.assertRaises(ValueError):
            reading._normalize_book({"title": "T", "started_at": "not-a-date"})

    def test_merged_update_cannot_break_invariant(self):
        merged = {"total_pages": 100, "current_page": 50}
        with self.assertRaises(ValueError):
            reading._normalize_book({"current_page": 150}, merged=merged)

    def test_clean_tags(self):
        self.assertEqual(
            reading._clean_tags(["  dnd  ", "dnd", "", "чтение"]),
            ["dnd", "чтение"],
        )
        with self.assertRaises(ValueError):
            reading._clean_tags(["x" * (reading.MAX_TAG_LEN + 1)])
        with self.assertRaises(ValueError):
            reading._clean_tags(["t"] * (reading.MAX_TAGS + 1))
        with self.assertRaises(ValueError):
            reading._clean_tags([1])
        self.assertEqual(reading._clean_tags(None), [])

    def test_note_text_validation(self):
        reading._text("x" * reading.MAX_NOTE, "text", reading.MAX_NOTE,
                      allow_empty=False)
        with self.assertRaises(ValueError):
            reading._text("x" * (reading.MAX_NOTE + 1), "text",
                          reading.MAX_NOTE, allow_empty=False)
        with self.assertRaises(ValueError):
            reading._text("   ", "text", reading.MAX_NOTE, allow_empty=False)


# ---------------------------------------------------------------------------
# Фейковая БД
# ---------------------------------------------------------------------------

class FakeDB:
    """Минимальная in-memory эмуляция таблиц, которые трогает reading.py."""

    def __init__(self):
        self.books = {}
        self.logs = {}
        self.notes = {}
        self.goals = {}
        self.graph = {}
        self.seq = {"books": 0, "logs": 0, "notes": 0, "graph": 0}
        self.now = dt.datetime(2026, 5, 20, 12, 0, 0)

    def next_id(self, table):
        self.seq[table] += 1
        return self.seq[table]


class FakeCursor:
    def __init__(self, db):
        self.db = db
        self._rows = []

    # -- helpers -----------------------------------------------------------
    def _book(self, book_id, telegram_id):
        row = self.db.books.get(book_id)
        if row is not None and row["telegram_id"] == telegram_id:
            return row
        return None

    # -- dispatcher --------------------------------------------------------
    def execute(self, sql, params=()):
        s = " ".join(sql.split())
        db = self.db
        self._rows = []

        if s.startswith("INSERT INTO users"):
            return

        if s.startswith("INSERT INTO books ("):
            (tg, title, author, cover_url, category, status, total_pages,
             current_page, rating, started_at, finished_at, book_format,
             page_count, page_timings, file_size, cover_seed) = params
            book_id = db.next_id("books")
            row = {
                "id": book_id, "telegram_id": tg, "title": title,
                "author": author, "cover_url": cover_url, "category": category,
                "status": status, "total_pages": total_pages,
                "current_page": current_page, "rating": rating,
                "started_at": started_at, "finished_at": finished_at,
                "format": book_format, "page_count": page_count,
                "page_timings": _timings(page_timings),
                "file_size": file_size, "cover_seed": cover_seed,
                "created_at": db.now, "updated_at": db.now,
            }
            db.books[book_id] = row
            self._rows = [row]
            return

        if s.startswith("INSERT INTO reading_logs"):
            if len(params) == 5:
                # set_progress: logged_on = CURRENT_DATE
                tg, book_id, pages, minutes, page_end = params
                logged_on = dt.date.today()
            else:
                tg, book_id, pages, minutes, page_end, logged_on = params
            log_id = db.next_id("logs")
            row = {
                "id": log_id, "telegram_id": tg, "book_id": book_id,
                "pages": pages, "minutes": minutes, "page_end": page_end,
                "logged_on": logged_on, "created_at": db.now,
            }
            db.logs[log_id] = row
            self._rows = [row]
            return

        if s.startswith("INSERT INTO book_notes"):
            tg, book_id, page, text = params
            note_id = db.next_id("notes")
            row = {"id": note_id, "telegram_id": tg, "book_id": book_id,
                   "page": page, "text": text, "created_at": db.now}
            db.notes[note_id] = row
            self._rows = [row]
            return

        if s.startswith("INSERT INTO reading_goal"):
            tg, year, target = params
            db.goals[tg] = {"telegram_id": tg, "year": year,
                            "target_books": target}
            self._rows = [{"year": year, "target_books": target}]
            return

        if s.startswith("INSERT INTO graph_notes"):
            tg, uid, title, body, tags = params
            old = db.graph.get((tg, uid))
            if old is None:
                old = {"id": db.next_id("graph"), "telegram_id": tg,
                       "uid": uid, "created_at": db.now}
                db.graph[(tg, uid)] = old
            old.update({"title": title, "body": body, "tags": tags,
                        "updated_at": db.now})
            self._rows = [old]
            return

        if s.startswith("SELECT * FROM books WHERE telegram_id"):
            rows = [r for r in db.books.values() if r["telegram_id"] == params[0]]
            rows.sort(key=lambda r: (r["created_at"], r["id"]), reverse=True)
            self._rows = rows
            return

        if s.startswith("SELECT * FROM books WHERE id = %s AND telegram_id"):
            row = self._book(params[0], params[1])
            self._rows = [row] if row else []
            return

        if s.startswith("SELECT id, status, category, finished_at, created_at"):
            self._rows = [
                {"id": r["id"], "status": r["status"],
                 "category": r["category"], "finished_at": r["finished_at"],
                 "created_at": r["created_at"],
                 "page_timings": r.get("page_timings", [])}
                for r in db.books.values() if r["telegram_id"] == params[0]
            ]
            return

        if s.startswith("SELECT book_id, pages, minutes, logged_on"):
            self._rows = [
                {"book_id": r["book_id"], "pages": r["pages"],
                 "minutes": r["minutes"], "logged_on": r["logged_on"]}
                for r in db.logs.values() if r["telegram_id"] == params[0]
            ]
            return

        if s.startswith("UPDATE books SET title"):
            (title, author, cover_url, category, status, total_pages,
             current_page, rating, started_at, finished_at, book_format,
             page_count, page_timings, file_size, cover_seed, book_id,
             telegram_id) = params
            row = self._book(book_id, telegram_id)
            if row is None:
                self._rows = []
                return
            row.update({
                "title": title, "author": author, "cover_url": cover_url,
                "category": category, "status": status,
                "total_pages": total_pages, "current_page": current_page,
                "rating": rating, "started_at": started_at,
                "finished_at": finished_at, "format": book_format,
                "page_count": page_count,
                "page_timings": _timings(page_timings),
                "file_size": file_size, "cover_seed": cover_seed,
                "updated_at": db.now,
            })
            self._rows = [row]
            return

        if s.startswith("UPDATE books SET current_page = %s, page_timings"):
            page, timings_json, book_id, telegram_id = params
            row = self._book(book_id, telegram_id)
            if row is None:
                self._rows = []
                return
            row["current_page"] = page
            row["page_timings"] = _timings(timings_json)
            if row["started_at"] is None and row["status"] == "reading":
                row["started_at"] = dt.date.today()
            self._rows = [row]
            return

        if s.startswith("UPDATE books SET page_timings = %s::jsonb"):
            timings_json, book_id, telegram_id = params
            row = self._book(book_id, telegram_id)
            if row is None:
                self._rows = []
                return
            row["page_timings"] = _timings(timings_json)
            row["updated_at"] = db.now
            self._rows = [row]
            return

        if s.startswith("UPDATE books SET current_page = GREATEST"):
            page_end, logged_on, book_id, telegram_id = params
            row = self._book(book_id, telegram_id)
            if row is None:
                self._rows = []
                return
            row["current_page"] = max(row["current_page"], page_end)
            if row["started_at"] is None:
                row["started_at"] = logged_on
            self._rows = [row]
            return

        if s.startswith("DELETE FROM books WHERE id = %s AND telegram_id"):
            book_id, telegram_id = params
            row = self._book(book_id, telegram_id)
            if row is None:
                self._rows = []
                return
            db.books.pop(book_id)
            self._rows = [{"id": book_id}]
            return

        if s.startswith("SELECT * FROM book_notes WHERE telegram_id"):
            self._rows = sorted(
                (r for r in db.notes.values()
                 if r["telegram_id"] == params[0] and r["book_id"] == params[1]),
                key=lambda r: (r["created_at"], r["id"]),
                reverse=True,
            )
            return

        if s.startswith("DELETE FROM book_notes WHERE id = %s AND telegram_id"):
            note_id, telegram_id = params
            row = db.notes.get(note_id)
            if row is None or row["telegram_id"] != telegram_id:
                self._rows = []
                return
            db.notes.pop(note_id)
            self._rows = [{"id": note_id}]
            return

        if s.startswith("SELECT year, target_books FROM reading_goal"):
            row = db.goals.get(params[0])
            self._rows = [row] if row else []
            return

        if s.startswith("SELECT * FROM graph_notes WHERE telegram_id = %s ORDER"):
            rows = [r for r in db.graph.values() if r["telegram_id"] == params[0]]
            rows.sort(key=lambda r: (r["updated_at"], r["id"]), reverse=True)
            self._rows = rows
            return

        if s.startswith("SELECT * FROM graph_notes WHERE telegram_id = %s AND uid"):
            row = db.graph.get((params[0], params[1]))
            self._rows = [row] if row else []
            return

        if s.startswith("UPDATE graph_notes SET title"):
            title, body, tags, telegram_id, uid = params
            row = db.graph.get((telegram_id, uid))
            if row is None:
                self._rows = []
                return
            row.update({"title": title, "body": body, "tags": tags,
                        "updated_at": db.now})
            self._rows = [row]
            return

        if s.startswith("DELETE FROM graph_notes WHERE telegram_id = %s AND uid"):
            telegram_id, uid = params
            row = db.graph.pop((telegram_id, uid), None)
            self._rows = [{"id": row["id"]}] if row else []
            return

        raise AssertionError(f"неожиданный запрос: {s[:80]}")

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return list(self._rows)

    def close(self):
        pass


class FakeConnection:
    def __init__(self, db):
        self.db = db

    def cursor(self, cursor_factory=None):
        return FakeCursor(self.db)

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass


class FakeDBTestCase(unittest.TestCase):
    def setUp(self):
        self.db = FakeDB()

        @contextlib.contextmanager
        def fake_connection():
            yield FakeConnection(self.db)

        patcher = mock.patch.object(
            reading.subscriptions, "connection", fake_connection
        )
        patcher.start()
        self.addCleanup(patcher.stop)


class TestBooksCRUD(FakeDBTestCase):
    def test_create_and_list(self):
        created = reading.create_book(
            1, "tester",
            {"title": "Атомные привычки", "author": "Клир",
             "category": "Дисциплина", "status": "reading",
             "total_pages": 320, "current_page": 10},
        )
        self.assertEqual(created["title"], "Атомные привычки")
        self.assertEqual(created["totalPages"], 320)
        self.assertEqual(created["currentPage"], 10)

        data = reading.list_books(1)
        self.assertEqual(len(data["books"]), 1)
        self.assertEqual(data["goal"], {"year": dt.date.today().year,
                                        "targetBooks": 0})
        # чужой пользователь ничего не видит
        self.assertEqual(reading.list_books(2)["books"], [])

    def test_update_partial_keeps_other_fields(self):
        created = reading.create_book(1, "u", {"title": "Книга",
                                               "total_pages": 200,
                                               "current_page": 50})
        updated = reading.update_book(1, created["id"], {"rating": 4})
        self.assertEqual(updated["rating"], 4)
        self.assertEqual(updated["currentPage"], 50)
        self.assertEqual(updated["totalPages"], 200)
        self.assertEqual(updated["title"], "Книга")

    def test_update_missing_returns_none(self):
        self.assertIsNone(reading.update_book(1, 999, {"rating": 5}))

    def test_update_cannot_exceed_total_pages(self):
        created = reading.create_book(1, "u", {"title": "Книга",
                                               "total_pages": 100})
        with self.assertRaises(ValueError):
            reading.update_book(1, created["id"], {"current_page": 101})

    def test_delete(self):
        created = reading.create_book(1, "u", {"title": "Книга"})
        self.assertTrue(reading.delete_book(1, created["id"]))
        self.assertFalse(reading.delete_book(1, created["id"]))
        # чужую книгу удалить нельзя
        other = reading.create_book(2, "u2", {"title": "Чужая"})
        self.assertFalse(reading.delete_book(1, other["id"]))
        self.assertEqual(len(self.db.books), 1)


class TestProgressAndSessions(FakeDBTestCase):
    def test_progress_logs_only_the_delta(self):
        book = reading.create_book(1, "u", {"title": "Книга",
                                            "status": "reading",
                                            "total_pages": 300,
                                            "current_page": 40})
        result = reading.set_progress(1, "u", book["id"], 90, minutes=25)
        self.assertEqual(result["book"]["currentPage"], 90)
        self.assertEqual(result["log"]["pages"], 50)
        self.assertEqual(result["log"]["pageEnd"], 90)
        self.assertEqual(result["log"]["minutes"], 25)
        # назад — прогресс меняется, но лог не пишется и не отрицателен
        result = reading.set_progress(1, "u", book["id"], 10)
        self.assertEqual(result["book"]["currentPage"], 10)
        self.assertIsNone(result["log"])

    def test_progress_respects_total_and_ownership(self):
        book = reading.create_book(1, "u", {"title": "Книга",
                                            "total_pages": 100})
        with self.assertRaises(ValueError):
            reading.set_progress(1, "u", book["id"], 101)
        self.assertIsNone(reading.set_progress(2, "other", book["id"], 50))

    def test_status_is_not_auto_completed(self):
        book = reading.create_book(1, "u", {"title": "Книга",
                                            "status": "reading",
                                            "total_pages": 100})
        result = reading.set_progress(1, "u", book["id"], 100)
        self.assertEqual(result["book"]["status"], "reading")

    def test_session_inserts_log_and_advances_book(self):
        book = reading.create_book(1, "u", {"title": "Книга",
                                            "status": "reading",
                                            "total_pages": 300})
        result = reading.add_session(1, "u", book["id"], 120, 45, 60,
                                     "2026-05-01T18:00:00")
        self.assertEqual(result["log"]["pages"], 60)
        self.assertEqual(result["log"]["loggedOn"], "2026-05-01")
        self.assertEqual(result["book"]["currentPage"], 120)
        self.assertEqual(result["book"]["startedAt"], "2026-05-01")

    def test_session_bad_date_and_page(self):
        book = reading.create_book(1, "u", {"title": "Книга",
                                            "total_pages": 100})
        with self.assertRaises(ValueError):
            reading.add_session(1, "u", book["id"], 100, 10, 10, "2026-13-40")
        with self.assertRaises(ValueError):
            reading.add_session(1, "u", book["id"], 101, 10, 10)

    def test_session_missing_book(self):
        self.assertIsNone(reading.add_session(1, "u", 77, 10, 5, 5))


class TestImportAndTimings(FakeDBTestCase):
    def test_import_creates_metadata_book(self):
        book = reading.import_book(1, "u", {
            "title": "Война и мир", "author": "Толстой", "format": "PDF",
            "page_count": 1300, "file_size": 2_500_000,
            "cover_seed": "abc123", "category": "Художественная",
        })
        self.assertEqual(book["format"], "pdf")
        self.assertEqual(book["pageCount"], 1300)
        self.assertEqual(book["totalPages"], 1300)
        self.assertEqual(book["currentPage"], 0)
        self.assertEqual(book["status"], "reading")
        self.assertEqual(book["fileSize"], 2_500_000)
        self.assertEqual(book["coverSeed"], "abc123")
        self.assertEqual(book["pageTimings"], [])
        self.assertEqual(book["category"], "Художественная")

    def test_import_rejects_unknown_format_and_zero_pages(self):
        with self.assertRaises(ValueError):
            reading.import_book(1, "u", {"title": "T", "format": "docx",
                                         "page_count": 10})
        with self.assertRaises(ValueError):
            reading.import_book(1, "u", {"title": "T", "format": "pdf",
                                         "page_count": 0})
        with self.assertRaises(ValueError):
            reading.import_book(1, "u", {"title": "T", "format": "pdf"})

    def test_progress_merges_timings_and_caps_afk(self):
        book = reading.create_book(1, "u", {
            "title": "PDF", "format": "pdf", "total_pages": 10,
            "status": "reading",
        })
        result = reading.set_progress(
            1, "u", book["id"], 2,
            page_timings=[
                {"page": 1, "seconds": 600},   # AFK: обрезается до 300
                {"page": 2, "seconds": 40},
            ],
        )
        self.assertEqual(
            result["book"]["pageTimings"],
            [{"page": 1, "seconds": 300}, {"page": 2, "seconds": 40}],
        )
        self.assertEqual(result["book"]["tempo"]["samplePages"], 2)
        self.assertEqual(result["book"]["tempo"]["secondsPerPage"], 170.0)

        # второй визит на ту же страницу суммируется
        result = reading.set_progress(
            1, "u", book["id"], 2,
            page_timings=[{"page": 1, "seconds": 20}],
        )
        self.assertEqual(result["book"]["pageTimings"][0],
                         {"page": 1, "seconds": 320})

    def test_set_timings_keeps_current_page(self):
        book = reading.create_book(1, "u", {
            "title": "PDF", "format": "pdf", "total_pages": 10,
            "current_page": 4,
        })
        updated = reading.set_timings(1, book["id"],
                                      [{"page": 4, "seconds": 55}])
        self.assertEqual(updated["currentPage"], 4)
        self.assertEqual(updated["pageTimings"],
                         [{"page": 4, "seconds": 55}])
        self.assertEqual(updated["tempo"]["pagesPerHour"], 65.5)
        # чужая книга
        self.assertIsNone(reading.set_timings(2, book["id"],
                                              [{"page": 4, "seconds": 5}]))

    def test_timings_reject_bad_values(self):
        book = reading.create_book(1, "u", {"title": "T"})
        with self.assertRaises(ValueError):
            reading.set_timings(1, book["id"], [{"page": 0, "seconds": 5}])
        with self.assertRaises(ValueError):
            reading.set_timings(1, book["id"],
                                [{"page": 1, "seconds": 999999}])
        with self.assertRaises(ValueError):
            reading.set_progress(1, "u", book["id"], 1,
                                 page_timings="not a list")

    def test_timings_history_capped(self):
        existing = [{"page": i, "seconds": 1} for i in range(1, 2001)]
        merged = reading._merge_page_timings(
            existing, [{"page": 9999, "seconds": 5}]
        )
        self.assertEqual(len(merged), reading.MAX_TIMINGS)
        self.assertEqual(merged[0]["page"], 2)
        self.assertEqual(merged[-1], {"page": 9999, "seconds": 5})

    def test_update_book_keeps_timings(self):
        book = reading.create_book(1, "u", {
            "title": "T", "format": "pdf", "page_count": 100,
            "page_timings": [{"page": 1, "seconds": 30}],
        })
        updated = reading.update_book(1, book["id"], {"rating": 5})
        self.assertEqual(updated["rating"], 5)
        self.assertEqual(updated["pageTimings"],
                         [{"page": 1, "seconds": 30}])
        self.assertEqual(updated["pageCount"], 100)


class TestNotes(FakeDBTestCase):
    def test_add_list_delete(self):
        book = reading.create_book(1, "u", {"title": "Книга"})
        note = reading.add_note(1, "u", book["id"], "важная цитата", page=12)
        self.assertEqual(note["bookId"], book["id"])
        self.assertEqual(note["page"], 12)

        notes = reading.list_notes(1, book["id"])
        self.assertEqual(len(notes), 1)
        self.assertEqual(notes[0]["text"], "важная цитата")

        self.assertTrue(reading.delete_note(1, note["id"]))
        self.assertFalse(reading.delete_note(1, note["id"]))
        self.assertEqual(reading.list_notes(1, book["id"]), [])

    def test_missing_or_foreign_book(self):
        self.assertIsNone(reading.add_note(1, "u", 99, "текст"))
        self.assertIsNone(reading.list_notes(1, 99))
        book = reading.create_book(2, "u2", {"title": "Чужая"})
        self.assertIsNone(reading.add_note(1, "u", book["id"], "текст"))
        self.assertIsNone(reading.list_notes(1, book["id"]))

    def test_note_requires_text(self):
        book = reading.create_book(1, "u", {"title": "Книга"})
        with self.assertRaises(ValueError):
            reading.add_note(1, "u", book["id"], "   ")


class TestGoal(FakeDBTestCase):
    def test_default_goal(self):
        self.assertEqual(reading.get_goal(1), {"year": dt.date.today().year,
                                               "targetBooks": 0})

    def test_set_and_read_goal_upserts(self):
        reading.set_goal(1, "u", 2026, 24)
        reading.set_goal(1, "u", 2027, 30)
        self.assertEqual(reading.get_goal(1), {"year": 2027, "targetBooks": 30})

    def test_goal_validation(self):
        with self.assertRaises(ValueError):
            reading.set_goal(1, "u", 1999, 10)
        with self.assertRaises(ValueError):
            reading.set_goal(1, "u", 2026, -1)


class TestStatsFromDB(FakeDBTestCase):
    def test_stats_reads_books_logs_and_goal(self):
        reading.set_goal(1, "u", dt.date.today().year, 12)
        book = reading.create_book(1, "u", {"title": "Книга",
                                            "category": "Бизнес",
                                            "status": "reading",
                                            "total_pages": 200})
        reading.add_session(1, "u", book["id"], 50, 30, 50)
        out = reading.stats(1, 14)
        self.assertEqual(len(out["daily"]), 14)
        self.assertEqual(out["pagesTotal"], 50)
        self.assertEqual(out["goalBooks"], 12)
        self.assertEqual(out["categories"][0]["category"], "Бизнес")


class TestGraphNotes(FakeDBTestCase):
    def test_upsert_list_update_delete(self):
        created = reading.upsert_graph_note(1, "u", "uid-1", "Идея",
                                            "текст", ["dnd", "чтение"])
        self.assertEqual(created["tags"], ["dnd", "чтение"])

        updated = reading.update_graph_note(1, "uid-1", {"tags": ["dnd"],
                                                         "title": "Идея 2"})
        self.assertEqual(updated["title"], "Идея 2")
        self.assertEqual(updated["tags"], ["dnd"])
        self.assertEqual(updated["body"], "текст")

        notes = reading.list_graph_notes(1)
        self.assertEqual(len(notes), 1)
        self.assertEqual(notes[0]["uid"], "uid-1")

        self.assertTrue(reading.delete_graph_note(1, "uid-1"))
        self.assertFalse(reading.delete_graph_note(1, "uid-1"))
        self.assertEqual(reading.list_graph_notes(1), [])

    def test_upsert_is_per_user(self):
        reading.upsert_graph_note(1, "u", "same", "Моя", "", [])
        reading.upsert_graph_note(2, "u2", "same", "Чужая", "", [])
        self.assertEqual(reading.update_graph_note(1, "same", {"title": "X"})["title"], "X")
        self.assertEqual(reading.list_graph_notes(2)[0]["title"], "Чужая")

    def test_graph_update_missing(self):
        self.assertIsNone(reading.update_graph_note(1, "nope", {"title": "X"}))

    def test_graph_limits(self):
        with self.assertRaises(ValueError):
            reading.upsert_graph_note(1, "u", "x" * 65, "t", "", [])
        with self.assertRaises(ValueError):
            reading.upsert_graph_note(1, "u", "u1", "t", "", ["x" * 31])
        with self.assertRaises(ValueError):
            reading.upsert_graph_note(1, "u", "u1", "t", "", ["t"] * 11)


# ---------------------------------------------------------------------------
# Роуты контракта
# ---------------------------------------------------------------------------

class TestRoutesRegistered(unittest.TestCase):
    EXPECTED = {
        ("GET", "/books"), ("POST", "/books"),
        ("GET", "/books/stats"), ("GET", "/books/goal"), ("PUT", "/books/goal"),
        ("PUT", "/books/{book_id}"), ("DELETE", "/books/{book_id}"),
        ("POST", "/books/import"),
        ("POST", "/books/{book_id}/progress"),
        ("PUT", "/books/{book_id}/timings"),
        ("GET", "/books/{book_id}/notes"), ("POST", "/books/{book_id}/notes"),
        ("DELETE", "/books/notes/{note_id}"),
        ("POST", "/reading/sessions"),
        ("GET", "/graph/notes"), ("POST", "/graph/notes"),
        ("PUT", "/graph/notes/{uid}"), ("DELETE", "/graph/notes/{uid}"),
    }

    def test_all_contract_routes_exist(self):
        import main

        available = {
            (method, route.path)
            for route in main.app.routes
            for method in getattr(route, "methods", set())
        }
        missing = self.EXPECTED - available
        self.assertEqual(missing, set(), f"нет роутов: {sorted(missing)}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
