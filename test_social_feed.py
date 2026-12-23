"""Тесты ленты сообщества Synapse (``social_feed.py``).

Покрытие:
* чистые функции: теги, заголовок/текст, стиль, base64/видео, MIME, имя
  файла, токен, Range, сериализация постов/комментариев, демо-данные;
* DDL: структура, индексы, синхронность с ``schema.sql``;
* HTTP-маршруты через ``TestClient`` с подменой ``require_identity`` и
  in-memory фейком БД (``_cursor``), включая ленивое применение DDL и
  сценарии 503/404/403/422/429/416.

БД для тестов не нужна.
"""

from __future__ import annotations

import base64
import contextlib
import datetime as dt
import json
import re
import unittest
from pathlib import Path
from unittest import mock

import psycopg2
from fastapi import Request
from fastapi.testclient import TestClient

import social
import social_feed
import subscriptions

HERE = Path(__file__).resolve().parent
SCHEMA_PATH = HERE / "schema.sql"
CYRILLIC_RE = re.compile(r"[А-Яа-яЁё]")
BASE_TIME = dt.datetime(2026, 1, 15, 12, 0, 0, tzinfo=dt.timezone.utc)


# ---------------------------------------------------------------------------
# In-memory фейк БД для тестирования HTTP-слоя
# ---------------------------------------------------------------------------


class FakeDB:
    """Мини-хранилище таблиц ленты; живёт в памяти теста."""

    def __init__(self) -> None:
        self.users: dict = {}
        self.posts: dict = {}
        self.media: dict = {}
        self.reactions: dict = {}
        self.comments: dict = {}
        self.reposts: set = set()
        self.next_post_id = 1
        self.next_comment_id = 1
        self.assets: dict = {}
        self.photos: dict = {}
        self.messages: dict = {}
        self.next_asset_id = 1
        self.next_photo_id = 1
        self.next_message_id = 1
        self._last_ts = BASE_TIME

    def now(self) -> dt.datetime:
        # Строго возрастающие отметки времени: порядок ленты детерминирован.
        self._last_ts = self._last_ts + dt.timedelta(seconds=1)
        return self._last_ts

    def add_user(self, telegram_id, username, total_xp=0, streak_days=1):
        if telegram_id not in self.users:
            self.users[telegram_id] = {
                "telegram_id": telegram_id,
                "username": username or f"OPERATOR_{telegram_id}",
                "total_xp": total_xp,
                "streak_days": streak_days,
                "avatar_url": None,
            }

    def drop_post(self, post_id):
        self.posts.pop(post_id, None)
        for token in [t for t, m in self.media.items() if m["post_id"] == post_id]:
            self.media.pop(token, None)
        for key in [k for k in self.reactions if k[0] == post_id]:
            self.reactions.pop(key, None)
        for cid in [cid for cid, c in self.comments.items() if c["post_id"] == post_id]:
            self.comments.pop(cid, None)
        self.reposts = {r for r in self.reposts if r[0] != post_id}


def _as_bytes(value) -> bytes:
    if isinstance(value, memoryview):
        return value.tobytes()
    if isinstance(value, (bytes, bytearray)):
        return bytes(value)
    adapted = getattr(value, "adapted", None)
    if adapted is not None:
        return bytes(adapted)
    raise TypeError(f"unexpected bytes param: {value!r}")


class FakeCursor:
    """Интерпретирует SQL, который выполняет social_feed, над FakeDB."""

    def __init__(self, db: FakeDB) -> None:
        self.db = db
        self.rowcount = -1
        self._rows: list = []
        self._sql = ""

    # -- DB-API ---------------------------------------------------------
    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return list(self._rows)

    def _one(self, row):
        self._rows = [row] if row is not None else []

    # -- выполнение -----------------------------------------------------
    def execute(self, sql, params=None):  # noqa: C901 - большой диспетчер
        s = re.sub(r"\s+", " ", str(sql)).strip()
        p = tuple(params or ())
        self._sql = s
        self._rows = []
        self.rowcount = -1
        db = self.db

        if s.startswith("SELECT pg_advisory_xact_lock("):
            return None
        if (
            s.startswith("CREATE TABLE")
            or s.startswith("CREATE INDEX")
            or s.startswith("ALTER TABLE")
        ):
            return None

        if s == "SELECT COUNT(*) AS n FROM social_feed_posts":
            self._one({"n": len(db.posts)})
            return None

        # --- users ---
        if s.startswith(
            "INSERT INTO users (telegram_id, username, total_xp, streak_days) "
            "VALUES (%s, %s, %s, %s) ON CONFLICT (telegram_id) DO NOTHING"
        ):
            db.add_user(p[0], p[1], p[2], p[3])
            return None
        if s.startswith(
            "INSERT INTO users (telegram_id, username) VALUES (%s, %s) "
            "ON CONFLICT (telegram_id) DO NOTHING"
        ):
            db.add_user(p[0], p[1])
            return None
        if s.startswith("SELECT username FROM users WHERE telegram_id = %s"):
            user = db.users.get(p[0])
            self._one({"username": user["username"]} if user else None)
            return None

        # --- social_feed_posts ---
        if s.startswith(
            "INSERT INTO social_feed_posts (author_id, title, body, tags, "
            "style_json, content_json) VALUES"
        ):
            post_id = db.next_post_id
            db.next_post_id += 1
            created = db.now()
            db.posts[post_id] = {
                "id": post_id,
                "author_id": p[0],
                "title": p[1],
                "body": p[2],
                "tags": list(p[3]),
                "style_json": p[4],
                "content_json": json.loads(p[5]) if isinstance(p[5], str) else p[5],
                "created_at": created,
            }
            self._one({"id": post_id, "created_at": created})
            return None
        if s.startswith(
            "INSERT INTO social_feed_posts (author_id, title, body, tags, "
            "style_json, created_at) VALUES"
        ):
            post_id = db.next_post_id
            db.next_post_id += 1
            created = p[5]
            db.posts[post_id] = {
                "id": post_id,
                "author_id": p[0],
                "title": p[1],
                "body": p[2],
                "tags": list(p[3]),
                "style_json": p[4],
                "created_at": created,
            }
            self._one({"id": post_id, "created_at": created})
            return None
        if s.startswith(
            "INSERT INTO social_feed_posts (author_id, title, body, tags, "
            "style_json) VALUES"
        ):
            post_id = db.next_post_id
            db.next_post_id += 1
            created = db.now()
            db.posts[post_id] = {
                "id": post_id,
                "author_id": p[0],
                "title": p[1],
                "body": p[2],
                "tags": list(p[3]),
                "style_json": p[4],
                "created_at": created,
            }
            self._one({"id": post_id, "created_at": created})
            return None
        if s == "SELECT id FROM social_feed_posts WHERE id = %s":
            self._one({"id": p[0]} if p[0] in db.posts else None)
            return None
        if s == "SELECT author_id FROM social_feed_posts WHERE id = %s":
            post = db.posts.get(p[0])
            self._one({"author_id": post["author_id"]} if post else None)
            return None
        if s.startswith("DELETE FROM social_feed_posts WHERE id = %s AND author_id = %s"):
            post = db.posts.get(p[0])
            if post is not None and post["author_id"] == p[1]:
                db.drop_post(p[0])
                self.rowcount = 1
            else:
                self.rowcount = 0
            return None
        if s.startswith("SELECT p.id, p.author_id, p.title, p.body, p.tags"):
            viewer = p[0]
            rest = list(p[2:])
            where_id = None
            where_before = None
            where_author = None
            if "WHERE p.id = %s" in s:
                where_id = rest.pop(0)
            elif "WHERE p.id < %s" in s:
                where_before = rest.pop(0)
            elif "WHERE p.author_id = %s" in s:
                where_author = rest.pop(0)
            limit = rest[0]
            rows = []
            ordered = sorted(
                db.posts.values(),
                key=lambda post: (post["created_at"], post["id"]),
                reverse=True,
            )
            for post in ordered:
                if where_id is not None and post["id"] != where_id:
                    continue
                if where_before is not None and post["id"] >= where_before:
                    continue
                if where_author is not None and post["author_id"] != where_author:
                    continue
                author = db.users.get(post["author_id"])
                if author is None:
                    continue
                token = None
                for media in db.media.values():
                    if media["post_id"] == post["id"]:
                        token = media["token"]
                        break
                row = dict(post)
                row.update(
                    {
                        "author_username": author["username"],
                        "author_xp": author["total_xp"],
                        "author_streak": author["streak_days"],
                        "media_token": token,
                        "comments_count": sum(
                            1 for c in db.comments.values() if c["post_id"] == post["id"]
                        ),
                        "reposts_count": sum(
                            1 for r in db.reposts if r[0] == post["id"]
                        ),
                        "reposted": (post["id"], viewer) in db.reposts,
                        "my_reaction": db.reactions.get((post["id"], viewer)),
                    }
                )
                rows.append(row)
            self._rows = rows[:limit]
            return None

        # --- media ---
        if s.startswith(
            "INSERT INTO social_post_media (post_id, token, mime, filename, size, data)"
        ):
            db.media[p[1]] = {
                "post_id": p[0],
                "token": p[1],
                "mime": p[2],
                "filename": p[3],
                "size": p[4],
                "data": _as_bytes(p[5]),
            }
            return None
        if s.startswith("SELECT mime, filename, size, data FROM social_post_media WHERE token = %s"):
            media = db.media.get(p[0])
            self._one(
                None
                if media is None
                else {
                    "mime": media["mime"],
                    "filename": media["filename"],
                    "size": media["size"],
                    "data": memoryview(media["data"]),
                }
            )
            return None

        # --- reactions ---
        if s.startswith(
            "SELECT post_id, reaction, COUNT(*) AS n FROM social_post_reactions "
            "WHERE post_id = ANY(%s) GROUP BY post_id, reaction"
        ):
            wanted = set(p[0])
            counts: dict = {}
            for (post_id, _user_id), reaction in db.reactions.items():
                if post_id in wanted:
                    counts[(post_id, reaction)] = counts.get((post_id, reaction), 0) + 1
            self._rows = [
                {"post_id": post_id, "reaction": reaction, "n": n}
                for (post_id, reaction), n in counts.items()
            ]
            return None
        if s == "SELECT reaction FROM social_post_reactions WHERE post_id = %s AND user_id = %s":
            reaction = db.reactions.get((p[0], p[1]))
            self._one({"reaction": reaction} if reaction else None)
            return None
        if s == "DELETE FROM social_post_reactions WHERE post_id = %s AND user_id = %s":
            existed = db.reactions.pop((p[0], p[1]), None)
            self.rowcount = 1 if existed else 0
            return None
        if s.startswith(
            "UPDATE social_post_reactions SET reaction = %s, created_at = NOW() "
            "WHERE post_id = %s AND user_id = %s"
        ):
            if (p[1], p[2]) in db.reactions:
                db.reactions[(p[1], p[2])] = p[0]
                self.rowcount = 1
            else:
                self.rowcount = 0
            return None
        if s == "INSERT INTO social_post_reactions (post_id, user_id, reaction) VALUES (%s, %s, %s)":
            db.reactions[(p[0], p[1])] = p[2]
            return None
        if s == (
            "SELECT reaction, COUNT(*) AS n FROM social_post_reactions "
            "WHERE post_id = %s GROUP BY reaction"
        ):
            counts: dict = {}
            for (post_id, _user_id), reaction in db.reactions.items():
                if post_id == p[0]:
                    counts[reaction] = counts.get(reaction, 0) + 1
            self._rows = [
                {"reaction": reaction, "n": n} for reaction, n in counts.items()
            ]
            return None

        # --- comments ---
        if s.startswith("SELECT c.id, c.author_id, c.text, c.created_at, u.username AS author_username"):
            rows = []
            for comment in sorted(
                db.comments.values(), key=lambda item: (item["created_at"], item["id"])
            ):
                if comment["post_id"] != p[0]:
                    continue
                author = db.users.get(comment["author_id"])
                if author is None:
                    continue
                row = dict(comment)
                row["author_username"] = author["username"]
                rows.append(row)
            self._rows = rows[: p[1]]
            return None
        if s == "SELECT COUNT(*) AS n FROM social_post_comments WHERE post_id = %s":
            self._one(
                {"n": sum(1 for c in db.comments.values() if c["post_id"] == p[0])}
            )
            return None
        if s.startswith(
            "INSERT INTO social_post_comments (post_id, author_id, text) "
            "VALUES (%s, %s, %s) RETURNING id, created_at"
        ):
            comment_id = db.next_comment_id
            db.next_comment_id += 1
            created = db.now()
            db.comments[comment_id] = {
                "id": comment_id,
                "post_id": p[0],
                "author_id": p[1],
                "text": p[2],
                "created_at": created,
            }
            self._one({"id": comment_id, "created_at": created})
            return None

        # --- reposts ---
        if s == "SELECT 1 AS present FROM social_post_reposts WHERE post_id = %s AND user_id = %s":
            self._one({"present": 1} if (p[0], p[1]) in db.reposts else None)
            return None
        if s == "DELETE FROM social_post_reposts WHERE post_id = %s AND user_id = %s":
            existed = (p[0], p[1]) in db.reposts
            db.reposts.discard((p[0], p[1]))
            self.rowcount = 1 if existed else 0
            return None
        if s == "INSERT INTO social_post_reposts (post_id, user_id) VALUES (%s, %s)":
            db.reposts.add((p[0], p[1]))
            return None
        if s == "SELECT COUNT(*) AS n FROM social_post_reposts WHERE post_id = %s":
            self._one({"n": sum(1 for r in db.reposts if r[0] == p[0])})
            return None

        # --- user profiles ---
        if s == (
            "SELECT telegram_id, username, avatar_url, total_xp, streak_days "
            "FROM users WHERE telegram_id = %s"
        ):
            user = db.users.get(p[0])
            self._one(dict(user) if user else None)
            return None
        if s == (
            "SELECT telegram_id, username, avatar_url, total_xp, streak_days "
            "FROM users WHERE telegram_id = ANY(%s)"
        ):
            wanted = set(p[0] or [])
            self._rows = [dict(u) for uid, u in db.users.items() if uid in wanted]
            return None
        if s == "SELECT COUNT(*) AS n FROM social_feed_posts WHERE author_id = %s":
            self._one(
                {
                    "n": sum(
                        1 for post in db.posts.values() if post["author_id"] == p[0]
                    )
                }
            )
            return None

        # --- media assets ---
        if s.startswith(
            "INSERT INTO social_media_assets (token, owner_id, kind, mime, "
            "filename, size, data) VALUES"
        ):
            asset_id = db.next_asset_id
            db.next_asset_id += 1
            db.assets[p[0]] = {
                "id": asset_id,
                "token": p[0],
                "owner_id": p[1],
                "kind": p[2],
                "mime": p[3],
                "filename": p[4],
                "size": p[5],
                "data": _as_bytes(p[6]),
                "created_at": db.now(),
            }
            self.rowcount = 1
            return None
        if s == "SELECT mime, filename, size, data FROM social_media_assets WHERE token = %s":
            asset = db.assets.get(p[0])
            self._one(
                None
                if asset is None
                else {
                    "mime": asset["mime"],
                    "filename": asset["filename"],
                    "size": asset["size"],
                    "data": memoryview(asset["data"]),
                }
            )
            return None

        # --- profile photos ---
        if s == "SELECT COUNT(*) AS n FROM social_profile_photos WHERE user_id = %s":
            self._one(
                {
                    "n": sum(
                        1 for ph in db.photos.values() if ph["user_id"] == p[0]
                    )
                }
            )
            return None
        if s.startswith(
            "INSERT INTO social_profile_photos (user_id, token, mime, data) VALUES"
        ):
            photo_id = db.next_photo_id
            db.next_photo_id += 1
            created = db.now()
            db.photos[photo_id] = {
                "id": photo_id,
                "user_id": p[0],
                "token": p[1],
                "mime": p[2],
                "data": _as_bytes(p[3]),
                "created_at": created,
            }
            self._one({"id": photo_id, "created_at": created})
            return None
        if s == (
            "SELECT id, created_at FROM social_profile_photos WHERE user_id = %s "
            "ORDER BY created_at DESC, id DESC"
        ):
            self._rows = [
                {"id": ph["id"], "created_at": ph["created_at"]}
                for ph in sorted(
                    db.photos.values(),
                    key=lambda item: (item["created_at"], item["id"]),
                    reverse=True,
                )
                if ph["user_id"] == p[0]
            ]
            return None
        if s == "SELECT mime, data FROM social_profile_photos WHERE id = %s":
            ph = db.photos.get(p[0])
            self._one(
                None
                if ph is None
                else {"mime": ph["mime"], "data": memoryview(ph["data"])}
            )
            return None
        if s == "DELETE FROM social_profile_photos WHERE id = %s AND user_id = %s":
            ph = db.photos.get(p[0])
            if ph is not None and ph["user_id"] == p[1]:
                db.photos.pop(p[0], None)
                self.rowcount = 1
            else:
                self.rowcount = 0
            return None

        # --- chats (social_messages) ---
        if s.startswith(
            "SELECT peer_id, MAX(id) AS last_id FROM ( SELECT id, CASE WHEN "
            "from_id = %s THEN to_id ELSE from_id END AS peer_id FROM "
            "social_messages WHERE from_id = %s OR to_id = %s ) AS dialogs "
            "GROUP BY peer_id"
        ):
            me = p[0]
            pairs: dict = {}
            for msg in db.messages.values():
                if msg["from_id"] == me or msg["to_id"] == me:
                    peer = msg["to_id"] if msg["from_id"] == me else msg["from_id"]
                    pairs[peer] = max(pairs.get(peer, 0), msg["id"])
            self._rows = [
                {"peer_id": peer, "last_id": last_id}
                for peer, last_id in pairs.items()
            ]
            return None
        if s == (
            "SELECT id, from_id, to_id, text, card_json, created_at, read_at "
            "FROM social_messages WHERE id = ANY(%s)"
        ):
            wanted = set(p[0] or [])
            self._rows = [
                dict(db.messages[mid])
                for mid in sorted(wanted)
                if mid in db.messages
            ]
            return None
        if s == (
            "SELECT from_id, COUNT(*) AS n FROM social_messages "
            "WHERE to_id = %s AND read_at IS NULL GROUP BY from_id"
        ):
            counts: dict = {}
            for msg in db.messages.values():
                if msg["to_id"] == p[0] and msg["read_at"] is None:
                    counts[msg["from_id"]] = counts.get(msg["from_id"], 0) + 1
            self._rows = [
                {"from_id": from_id, "n": n} for from_id, n in counts.items()
            ]
            return None
        if s.startswith(
            "SELECT id, from_id, to_id, text, card_json, created_at, read_at "
            "FROM social_messages WHERE ((from_id = %s AND to_id = %s) OR "
            "(from_id = %s AND to_id = %s))"
        ):
            a, b = p[0], p[1]
            after = p[4] if "AND id > %s" in s else None
            limit = p[5] if after is not None else p[4]
            rows = [
                dict(msg)
                for msg in sorted(db.messages.values(), key=lambda item: item["id"])
                if (msg["from_id"] == a and msg["to_id"] == b)
                or (msg["from_id"] == b and msg["to_id"] == a)
            ]
            if after is not None:
                rows = [msg for msg in rows if msg["id"] > after][:limit]
            else:
                rows = rows[-limit:][::-1]
            self._rows = rows
            return None
        if s == (
            "SELECT COUNT(*) AS n FROM social_messages WHERE from_id = %s "
            "AND created_at > NOW() - INTERVAL '1 minute'"
        ):
            cutoff = db._last_ts - dt.timedelta(seconds=60)
            self._one(
                {
                    "n": sum(
                        1
                        for msg in db.messages.values()
                        if msg["from_id"] == p[0]
                        and msg["created_at"] is not None
                        and msg["created_at"] > cutoff
                    )
                }
            )
            return None
        if s == (
            "UPDATE social_messages SET read_at = NOW() WHERE from_id = %s "
            "AND to_id = %s AND read_at IS NULL"
        ):
            updated = 0
            for msg in db.messages.values():
                if (
                    msg["from_id"] == p[0]
                    and msg["to_id"] == p[1]
                    and msg["read_at"] is None
                ):
                    msg["read_at"] = db.now()
                    updated += 1
            self.rowcount = updated
            return None
        if s.startswith(
            "INSERT INTO social_messages (from_id, to_id, text, card_json) VALUES"
        ):
            message_id = db.next_message_id
            db.next_message_id += 1
            created = db.now()
            card_raw = p[3]
            db.messages[message_id] = {
                "id": message_id,
                "from_id": p[0],
                "to_id": p[1],
                "text": p[2],
                "card_json": (
                    json.loads(card_raw)
                    if isinstance(card_raw, str)
                    else card_raw
                ),
                "created_at": created,
                "read_at": None,
            }
            self._one(dict(db.messages[message_id]))
            return None

        raise AssertionError(f"FakeCursor: unexpected SQL: {s[:160]}")


@contextlib.contextmanager
def fake_db_scope(db: FakeDB):
    """Подменяет social_feed._cursor на фейковый курсор над ``db``."""

    @contextlib.contextmanager
    def _fake_cursor():
        yield FakeCursor(db)

    with mock.patch.object(social_feed, "_cursor", _fake_cursor):
        yield db


def sample_video_bytes(size: int = 64) -> bytes:
    return b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom" + b"\x01" * size


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


# ---------------------------------------------------------------------------
# Чистые функции
# ---------------------------------------------------------------------------


class SocialFeedPureTests(unittest.TestCase):
    def test_clean_tags_strips_hashes_trims_dedupes_and_drops_empty(self):
        tags = social_feed.clean_tags(
            [" #Саморазвитие ", "##привычки", "", "   ", "#", "привычки", "УТРО "]
        )
        self.assertEqual(tags, ["Саморазвитие", "привычки", "УТРО"])
        self.assertEqual(social_feed.clean_tags(None), [])
        self.assertEqual(social_feed.clean_tags("#один, #два"), ["один", "два"])

    def test_clean_tags_limits_count(self):
        eight = [f"тег{i}" for i in range(8)]
        self.assertEqual(len(social_feed.clean_tags(eight)), 8)
        with self.assertRaises(social_feed.FeedValidationError) as ctx:
            social_feed.clean_tags([f"тег{i}" for i in range(9)])
        self.assertIn("8", str(ctx.exception))
        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.clean_tags(123)

    def test_tag_is_truncated_to_24_chars(self):
        tag = social_feed.clean_tag(" #" + "я" * 40 + " ")
        self.assertEqual(len(tag), 24)
        self.assertEqual(tag, "я" * 24)
        self.assertEqual(social_feed.clean_tag("  #  много   пробелов "), "много пробелов")

    def test_clean_title_and_body_limits(self):
        self.assertEqual(social_feed.clean_title("  Моё\n\nназвание  "), "Моё название")
        self.assertEqual(len(social_feed.clean_title("а" * 120)), 120)
        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.clean_title("а" * 121)
        self.assertEqual(social_feed.clean_body("  Первая\n\nвторая  "), "Первая\n\nвторая")
        self.assertEqual(social_feed.clean_body(None), "")
        self.assertEqual(len(social_feed.clean_body("б" * 4000)), 4000)
        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.clean_body("б" * 4001)
        self.assertEqual(social_feed.clean_title(None), "")

    def test_normalize_style_whitelist_and_defaults(self):
        self.assertEqual(social_feed.normalize_style(None), social_feed.DEFAULT_STYLE)
        self.assertEqual(social_feed.normalize_style("строка"), social_feed.DEFAULT_STYLE)
        self.assertEqual(social_feed.normalize_style({}), social_feed.DEFAULT_STYLE)

        valid = social_feed.normalize_style(
            {
                "font": " SERIF ",
                "color": "#AABBCC",
                "size": "L",
                "align": "CENTER",
                "bold": True,
                "italic": True,
            }
        )
        self.assertEqual(
            valid,
            {
                "font": "serif",
                "color": "#aabbcc",
                "size": "l",
                "align": "center",
                "bold": True,
                "italic": True,
            },
        )

        broken = social_feed.normalize_style(
            {
                "font": "comic",
                "color": "red",
                "size": "xl",
                "align": "right",
                "bold": "yes",
                "italic": 1,
            }
        )
        self.assertEqual(broken, social_feed.DEFAULT_STYLE)

        self.assertEqual(
            social_feed.normalize_style({"color": "#12345G"}), social_feed.DEFAULT_STYLE
        )

    def test_validate_post_payload_requires_content(self):
        with self.assertRaises(social_feed.FeedValidationError) as ctx:
            social_feed.validate_post_payload({"title": "  ", "body": "", "tags": ["x"]})
        self.assertIn("название", str(ctx.exception).lower())

        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.validate_post_payload("не словарь")

        title_only = social_feed.validate_post_payload({"title": "Только заголовок"})
        self.assertEqual(title_only["title"], "Только заголовок")
        self.assertEqual(title_only["body"], "")
        self.assertIsNone(title_only["video"])
        self.assertEqual(title_only["tags"], [])
        self.assertEqual(title_only["style"], social_feed.DEFAULT_STYLE)

        body_only = social_feed.validate_post_payload({"body": "Только текст"})
        self.assertEqual(body_only["title"], "")
        self.assertEqual(body_only["body"], "Только текст")

        video_only = social_feed.validate_post_payload(
            {"video_base64": b64(sample_video_bytes()), "video_mime": "video/mp4"}
        )
        self.assertEqual(video_only["title"], "")
        self.assertEqual(video_only["video"]["mime"], "video/mp4")
        self.assertEqual(video_only["video"]["size"], len(sample_video_bytes()))

    def test_decode_video_plain_base64_and_data_url(self):
        data = sample_video_bytes(32)
        decoded = social_feed.decode_video(b64(data), "video/mp4", "C:\\Users\\x\\Мой ролик.MP4")
        self.assertEqual(decoded["data"], data)
        self.assertEqual(decoded["mime"], "video/mp4")
        self.assertEqual(decoded["size"], len(data))
        self.assertEqual(decoded["filename"], "Мой ролик.MP4")

        webm = social_feed.decode_video(
            "data:video/webm;base64," + b64(data), None, "clip"
        )
        self.assertEqual(webm["mime"], "video/webm")
        self.assertEqual(webm["data"], data)
        self.assertEqual(webm["filename"], "clip.webm")

        whitespace = social_feed.decode_video("  " + b64(data)[:8] + "\n" + b64(data)[8:] + " ", "video/mp4", "a.mp4")
        self.assertEqual(whitespace["data"], data)

        self.assertIsNone(social_feed.decode_video(None))
        self.assertIsNone(social_feed.decode_video("   "))
        self.assertIsNone(social_feed.decode_video("", "video/mp4", "a.mp4"))

    def test_decode_video_rejects_bad_base64(self):
        for bad in ["!!!not-base64!!!", "abc", "AAAA====", "A===", "тест-не-base64"]:
            with self.subTest(bad=bad):
                with self.assertRaises(social_feed.FeedValidationError) as ctx:
                    social_feed.decode_video(bad, "video/mp4", "a.mp4")
                self.assertRegex(str(ctx.exception), CYRILLIC_RE)

        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.decode_video("data:video/mp4;base64,", None, "a.mp4")
        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.decode_video("data:video/mp4;utf8," + b64(b"abc"), None, "a.mp4")
        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.decode_video("data:video/mp4;base64,@@@", "video/mp4", "a.mp4")
        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.decode_video(123, "video/mp4")
        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.decode_video("data:video/avi;base64," + b64(b"abc"), None, "a.avi")

    def test_video_mime_rules_and_mov(self):
        self.assertEqual(social_feed.resolve_video_mime(None, "clip.mov"), "video/quicktime")
        self.assertEqual(social_feed.resolve_video_mime(None, "CLIP.MOV"), "video/quicktime")
        self.assertEqual(social_feed.resolve_video_mime("video/quicktime", "clip.mov"), "video/quicktime")
        self.assertEqual(social_feed.resolve_video_mime("video/x-m4v", "clip.m4v"), "video/x-m4v")
        self.assertEqual(social_feed.resolve_video_mime("video/webm", "clip.webm"), "video/webm")
        self.assertEqual(social_feed.resolve_video_mime(None, "clip.mp4"), "video/mp4")
        self.assertEqual(
            social_feed.resolve_video_mime(None, None, "video/quicktime"), "video/quicktime"
        )
        self.assertEqual(
            social_feed.resolve_video_mime("video/mp4; codecs=avc1", "clip.mov"), "video/mp4"
        )
        self.assertEqual(
            social_feed.resolve_video_mime("video/mp4", "clip.mov"), "video/mp4"
        )
        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.resolve_video_mime("video/avi", "clip.avi")
        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.resolve_video_mime(None, "clip.avi")
        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.resolve_video_mime(None, "video.exe")
        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.resolve_video_mime(None, None)
        with self.assertRaises(social_feed.FeedValidationError):
            social_feed.resolve_video_mime(None, None, "image/png")

    def test_video_size_limit_12mb(self):
        self.assertEqual(social_feed.MAX_VIDEO_BYTES, 12 * 1024 * 1024)
        exactly = b"\x00" * social_feed.MAX_VIDEO_BYTES
        decoded = social_feed.decode_video(b64(exactly), "video/mp4", "big.mp4")
        self.assertEqual(decoded["size"], social_feed.MAX_VIDEO_BYTES)

        too_big = b"\x00" * (social_feed.MAX_VIDEO_BYTES + 1)
        with self.assertRaises(social_feed.FeedValidationError) as ctx:
            social_feed.decode_video(base64.b64encode(too_big).decode("ascii"), "video/mp4", "big.mp4")
        self.assertIn("12", str(ctx.exception))

    def test_safe_filename_sanitizes(self):
        self.assertEqual(
            social_feed.safe_filename("C:\\temp\\..\\evil name.mp4", "video/mp4"), "evil name.mp4"
        )
        self.assertEqual(social_feed.safe_filename("../../etc/passwd", "video/mp4"), "passwd.mp4")
        self.assertEqual(social_feed.safe_filename("script<>.mov", "video/quicktime"), "script.mov")
        self.assertEqual(social_feed.safe_filename("clip.mov", "video/quicktime"), "clip.mov")
        self.assertEqual(social_feed.safe_filename("", "video/webm"), "video.webm")
        self.assertEqual(social_feed.safe_filename(None, "video/mp4"), "video.mp4")
        self.assertEqual(social_feed.safe_filename("x.mp4.exe", "video/mp4"), "x.mp4")
        long_name = social_feed.safe_filename("я" * 300 + ".mp4", "video/mp4")
        self.assertLessEqual(len(long_name), 120)
        self.assertTrue(long_name.endswith(".mp4"))
        self.assertNotIn("/", long_name)
        self.assertNotIn("\\", long_name)
        self.assertNotIn("\x00", social_feed.safe_filename("a\x00b.mp4", "video/mp4"))

    def test_media_token_is_urlsafe_random_and_valid(self):
        tokens = {social_feed.new_media_token() for _ in range(50)}
        self.assertEqual(len(tokens), 50)
        for token in tokens:
            self.assertRegex(token, social_feed._TOKEN_RE)
            self.assertEqual(len(token), 24)
            self.assertNotIn("=", token)

    def test_seed_demo_data_shape(self):
        self.assertEqual(len(social_feed.SEED_USERS), 4)
        self.assertEqual(len(social_feed.SEED_POSTS), 4)
        ids = {user["telegram_id"] for user in social_feed.SEED_USERS}
        self.assertEqual(ids, {-1001, -1002, -1003, -1004})
        self.assertTrue(all(tid < 0 for tid in ids))
        usernames = {user["username"] for user in social_feed.SEED_USERS}
        self.assertEqual(len(usernames), 4)
        for user in social_feed.SEED_USERS:
            self.assertGreater(user["total_xp"], 0)
            self.assertGreater(user["streak_days"], 0)

        authors = set()
        titles = set()
        for post in social_feed.SEED_POSTS:
            self.assertIn(post["author_id"], ids)
            authors.add(post["author_id"])
            titles.add(post["title"])
            self.assertTrue(post["title"])
            self.assertTrue(post["body"])
            self.assertLessEqual(len(post["title"]), social_feed.MAX_TITLE_LEN)
            self.assertLessEqual(len(post["body"]), social_feed.MAX_BODY_LEN)
            self.assertTrue(1 <= len(post["tags"]) <= social_feed.MAX_TAGS)
            self.assertEqual(social_feed.clean_tags(post["tags"]), post["tags"])
            self.assertNotIn("video", post)
            self.assertNotIn("video_base64", post)
            self.assertEqual(
                social_feed.normalize_style(post["style"]), post["style"]
            )
            self.assertGreater(post["offset_hours"], 0)
        self.assertEqual(authors, ids)
        self.assertEqual(len(titles), 4)

    def test_ddl_statements_structure(self):
        statements = social_feed.ddl_statements()
        self.assertGreaterEqual(len(statements), 11)
        for statement in statements:
            self.assertTrue(
                statement.startswith("CREATE TABLE IF NOT EXISTS")
                or statement.startswith("CREATE INDEX IF NOT EXISTS")
                or statement.startswith("ALTER TABLE"),
                statement[:80],
            )
        self.assertEqual(len(statements), len(set(statements)))
        joined = ";\n".join(statements)
        self.assertEqual(joined, social_feed.DDL.strip().rstrip(";").strip())
        self.assertEqual(social_feed.DDL.count(";"), len(statements))

    def test_ddl_tables_columns_constraints_and_indexes(self):
        ddl = social_feed.DDL
        for table in (
            "social_feed_posts",
            "social_post_media",
            "social_post_reactions",
            "social_post_comments",
            "social_post_reposts",
            "social_media_assets",
            "social_profile_photos",
        ):
            self.assertIn(f"CREATE TABLE IF NOT EXISTS {table}", ddl)
        for index in (
            "social_feed_posts_created_idx",
            "social_feed_posts_author_idx",
            "social_post_media_created_idx",
            "social_post_reactions_user_idx",
            "social_post_comments_post_idx",
            "social_post_reposts_user_idx",
            "social_media_assets_owner_idx",
            "social_profile_photos_user_idx",
        ):
            self.assertIn(f"CREATE INDEX IF NOT EXISTS {index}", ddl)
        # Внешние ключи с каскадом (удаление поста чистит всё связанное).
        self.assertGreaterEqual(ddl.count("ON DELETE CASCADE"), 5)
        self.assertIn("REFERENCES users(telegram_id)", ddl)
        self.assertIn("token VARCHAR(64) NOT NULL UNIQUE", ddl)
        self.assertIn("style_json JSONB", ddl)
        self.assertIn("content_json JSONB NOT NULL DEFAULT '{}'::jsonb", ddl)
        self.assertIn("tags TEXT[]", ddl)
        self.assertIn("ADD COLUMN IF NOT EXISTS content_json JSONB", ddl)
        self.assertIn("ADD COLUMN IF NOT EXISTS avatar_url TEXT NULL", ddl)
        self.assertIn("DROP CONSTRAINT IF EXISTS social_post_reactions_type_check", ddl)
        self.assertIn(
            "CHECK (reaction IN ('like', 'heart', 'fire', 'strong', 'insight', 'support',\n"
            "                            'laugh', 'wow', 'sad', 'angry', 'dislike', 'sick'))",
            ddl,
        )
        for reaction in social_feed.REACTIONS:
            self.assertIn(f"'{reaction}'", ddl)
        self.assertEqual(ddl.count("ADD CONSTRAINT social_post_reactions_type_check"), 1)
        for mime in ("video/mp4", "video/webm", "video/quicktime", "video/x-m4v"):
            self.assertIn(f"'{mime}'", ddl)
        self.assertIn("char_length(title) <= 120", ddl)
        self.assertIn("char_length(body) <= 4000", ddl)
        self.assertIn("char_length(text) BETWEEN 1 AND 1000", ddl)
        self.assertIn("12582912", ddl)
        self.assertIn("PRIMARY KEY (post_id, user_id)", ddl)
        self.assertNotIn("OR TRUE", ddl)

    def test_schema_sql_contains_same_ddl_block_in_balanced_transaction(self):
        raw = SCHEMA_PATH.read_text(encoding="utf-8")
        self.assertIn("-- SOCIAL FEED V1", raw)
        self.assertIn(social_feed.DDL.strip(), raw)
        for table in (
            "social_feed_posts",
            "social_post_media",
            "social_post_reactions",
            "social_post_comments",
            "social_post_reposts",
        ):
            self.assertIn(table, raw)
        self.assertEqual(raw.count("BEGIN;"), raw.count("COMMIT;"))
        # Блок добавлен в самый конец schema.sql и обёрнут в транзакцию.
        tail = raw[raw.index("-- SOCIAL FEED V1") :]
        self.assertTrue(tail.startswith("-- SOCIAL FEED V1\nBEGIN;\n"))
        self.assertTrue(tail.rstrip().endswith("COMMIT;"))

    def test_parse_range_header_variants(self):
        parse = social_feed.parse_range_header
        self.assertEqual(parse("bytes=0-9", 100), (0, 9))
        self.assertEqual(parse("bytes=10-", 100), (10, 99))
        self.assertEqual(parse("bytes=-10", 100), (90, 99))
        self.assertEqual(parse("bytes=-500", 100), (0, 99))
        self.assertEqual(parse("bytes=0-999", 100), (0, 99))
        self.assertEqual(parse("bytes=0-0", 100), (0, 0))
        self.assertEqual(parse("Bytes=5-6", 100), (5, 6))
        self.assertEqual(parse("bytes=99-", 100), (99, 99))
        for header in (None, "", "items=0-1", "bytes=", "bytes=abc", "bytes=5-2",
                       "bytes=0-1,3-4", "bytes=1-2-3", "bytes=-", "bytes=  "):
            self.assertIsNone(parse(header, 100), header)
        self.assertIsNone(parse("bytes=0-1", 0))
        for header in ("bytes=100-", "bytes=100-200", "bytes=-0"):
            with self.subTest(header=header):
                with self.assertRaises(social_feed.RangeNotSatisfiable):
                    parse(header, 100)

    def test_post_payload_serialization_and_counts(self):
        counts = social_feed.fill_reaction_counts(
            [
                {"reaction": "fire", "n": 2},
                {"reaction": "heart", "n": 1},
                {"reaction": "unknown", "n": 99},
            ]
        )
        self.assertEqual(counts, {**{k: 0 for k in social_feed.REACTIONS}, "fire": 2, "heart": 1})
        self.assertEqual(list(counts), list(social_feed.REACTIONS))
        self.assertEqual(social_feed.empty_reactions(), {k: 0 for k in social_feed.REACTIONS})

        grouped = social_feed.group_reaction_counts(
            [
                {"post_id": 1, "reaction": "fire", "n": 2},
                {"post_id": 1, "reaction": "heart", "n": 1},
                {"post_id": 2, "reaction": "bad", "n": 5},
                {"post_id": 3, "reaction": "support", "n": 4},
            ]
        )
        self.assertEqual(grouped[1]["fire"], 2)
        self.assertEqual(grouped[1]["heart"], 1)
        self.assertNotIn(2, grouped)
        self.assertEqual(grouped[3]["support"], 4)

        row = {
            "id": 7,
            "author_id": 55,
            "author_username": "anna",
            "author_xp": 120,
            "author_streak": 4,
            "title": "Заголовок",
            "body": "Текст",
            "tags": ["утро", "фокус"],
            "style_json": json.dumps({"font": "serif", "bold": True}),
            "media_token": None,
            "created_at": BASE_TIME,
            "my_reaction": "fire",
            "reposted": True,
            "comments_count": 3,
            "reposts_count": 2,
        }
        payload = social_feed.post_payload(row, counts, viewer_id=55)
        self.assertEqual(payload["id"], 7)
        self.assertEqual(
            payload["author"],
            {"telegram_id": 55, "username": "anna", "xp": 120, "streak": 4},
        )
        self.assertEqual(payload["tags"], ["утро", "фокус"])
        self.assertEqual(payload["style"]["font"], "serif")
        self.assertTrue(payload["style"]["bold"])
        self.assertEqual(payload["style"]["size"], "m")
        self.assertIsNone(payload["video_url"])
        self.assertEqual(payload["created_at"], BASE_TIME.isoformat())
        self.assertEqual(payload["reactions"], counts)
        self.assertEqual(payload["my_reaction"], "fire")
        self.assertEqual(payload["comments_count"], 3)
        self.assertEqual(payload["reposts_count"], 2)
        self.assertTrue(payload["reposted"])
        self.assertTrue(payload["mine"])

        foreign = social_feed.post_payload(row, None, viewer_id=56)
        self.assertFalse(foreign["mine"])
        self.assertEqual(foreign["reactions"], social_feed.empty_reactions())

        with_media = dict(row, media_token="AbCdEfGhIjKlMnOpQrStUvWx", style_json="not json", my_reaction="bogus", tags='["a", "b"]')
        payload2 = social_feed.post_payload(with_media, None, viewer_id=55)
        self.assertEqual(payload2["video_url"], "/social/media/AbCdEfGhIjKlMnOpQrStUvWx")
        self.assertEqual(payload2["style"], social_feed.DEFAULT_STYLE)
        self.assertIsNone(payload2["my_reaction"])
        self.assertEqual(payload2["tags"], ["a", "b"])

        author_only = dict(row, author_username=None, author_xp=None, author_streak=None,
                           comments_count=None, reposts_count=None)
        payload3 = social_feed.post_payload(author_only, None, viewer_id=99)
        self.assertEqual(payload3["author"]["xp"], 0)
        self.assertEqual(payload3["author"]["streak"], 0)
        self.assertEqual(payload3["comments_count"], 0)
        self.assertFalse(payload3["mine"])

        comment = social_feed.comment_payload(
            {"id": 3, "author_id": 55, "author_username": "anna", "text": "Привет",
             "created_at": BASE_TIME}
        )
        self.assertEqual(
            comment,
            {"id": 3, "author": {"telegram_id": 55, "username": "anna"},
             "text": "Привет", "created_at": BASE_TIME.isoformat()},
        )

    def test_comment_and_reaction_normalizers(self):
        self.assertEqual(social_feed.normalize_comment_text("  Привет  "), "Привет")
        for bad in ("", "   ", "x" * 1001, 123, None):
            with self.subTest(bad=bad):
                with self.assertRaises(social_feed.FeedValidationError):
                    social_feed.normalize_comment_text(bad)
        for reaction in social_feed.REACTIONS:
            self.assertEqual(social_feed.normalize_reaction(" " + reaction.upper()), reaction)
        for bad in ("", "rocket", None, 5, "fire,heart"):
            with self.subTest(bad=bad):
                with self.assertRaises(social_feed.FeedValidationError):
                    social_feed.normalize_reaction(bad)


# ---------------------------------------------------------------------------
# HTTP-маршруты
# ---------------------------------------------------------------------------


class SocialFeedApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import main

        cls.main = main
        cls.client = TestClient(main.app)
        cls._orig_schema_ready = social_feed._schema_ready

    @classmethod
    def tearDownClass(cls):
        social_feed._schema_ready = cls._orig_schema_ready

    def setUp(self):
        self.db = FakeDB()
        social_feed._schema_ready = True
        social_feed.reset_rate_limit()
        self.viewer = [1, "tester"]
        # Часы сида совпадают с часами FakeDB: демо-посты старше пользовательских.
        clock = mock.patch.object(social_feed, "_utc_now", return_value=BASE_TIME)
        clock.start()
        self.addCleanup(clock.stop)
        self.login()

    def tearDown(self):
        self.client.app.dependency_overrides.pop(social_feed.require_identity, None)
        social_feed.reset_rate_limit()
        social_feed._schema_ready = True

    # -- помощники ------------------------------------------------------
    def login(self, telegram_id=None, username=None):
        if telegram_id is not None:
            self.viewer[0] = telegram_id
        if username is not None:
            self.viewer[1] = username

        async def fake_identity(request: Request):
            return (self.viewer[0], self.viewer[1])

        self.client.app.dependency_overrides[social_feed.require_identity] = fake_identity

    def logout(self):
        self.client.app.dependency_overrides.pop(social_feed.require_identity, None)

    def use_db(self):
        ctx = fake_db_scope(self.db)
        ctx.__enter__()
        self.addCleanup(ctx.__exit__, None, None, None)

    def create_post(self, **overrides):
        payload = {"title": "Заголовок", "body": "Текст поста"}
        payload.update(overrides)
        return self.client.post("/social/posts", json=payload)

    def seed(self):
        response = self.client.get("/social/posts")
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def assertRussian(self, text):
        self.assertRegex(str(text), CYRILLIC_RE)

    # -- маршруты и авторизация ----------------------------------------
    def test_routes_registered_and_identity_shared(self):
        self.assertEqual(social_feed.router.prefix, "/social")
        self.assertIs(social_feed.require_identity, social.require_identity)
        routes = set()
        for route in self.main.app.routes:
            path = getattr(route, "path", "")
            methods = getattr(route, "methods", None) or set()
            for method in methods:
                routes.add((method, path))
        expected = {
            ("GET", "/social/posts"),
            ("POST", "/social/posts"),
            ("DELETE", "/social/posts/{post_id}"),
            ("POST", "/social/posts/{post_id}/reactions"),
            ("GET", "/social/posts/{post_id}/comments"),
            ("POST", "/social/posts/{post_id}/comments"),
            ("POST", "/social/posts/{post_id}/repost"),
            ("GET", "/social/media/{token}"),
            ("POST", "/social/assets/upload"),
            ("GET", "/social/assets/{token}"),
            ("GET", "/social/photos/{photo_id}"),
            ("POST", "/social/profile/photos"),
            ("DELETE", "/social/profile/photos/{photo_id}"),
            ("GET", "/social/profile"),
            ("GET", "/social/profile/{user_id}"),
            ("GET", "/social/chats"),
            ("GET", "/social/chats/{user_id}"),
            ("POST", "/social/chats/{user_id}"),
            ("POST", "/social/chats/{user_id}/read"),
        }
        self.assertTrue(expected.issubset(routes), expected - routes)
        self.assertEqual(len(social_feed.router.routes), 19)

    def test_feed_requires_auth_and_media_is_public(self):
        self.use_db()
        self.logout()
        response = self.client.get("/social/posts")
        self.assertEqual(response.status_code, 401)
        # Публичный media: без авторизации, но с проверкой токена (404).
        response = self.client.get("/social/media/bad!token")
        self.assertEqual(response.status_code, 404)
        self.assertRussian(response.json()["detail"])
        response = self.client.get("/social/media/" + "A" * 24)
        self.assertEqual(response.status_code, 404)
        self.assertEqual(self.db.posts, {})

    def test_dependency_override_accepts_identity(self):
        self.use_db()
        response = self.client.post(
            "/social/posts", json={"title": "Привет", "body": "Мир"}
        )
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json()["post"]["author"]["telegram_id"], 1)
        self.assertEqual(response.json()["post"]["author"]["username"], "tester")

    # -- лента и демо-данные -------------------------------------------
    def test_empty_feed_seeds_four_demo_posts_once(self):
        self.use_db()
        body = self.seed()
        self.assertTrue(body["ok"])
        self.assertEqual(len(body["posts"]), 4)
        self.assertIsNone(body["next_before_id"])
        self.assertEqual(len(self.db.posts), 4)
        self.assertEqual(len(self.db.users), 4)

        expected_users = {user["telegram_id"]: user for user in social_feed.SEED_USERS}
        authors = []
        for post in body["posts"]:
            author = post["author"]
            spec = expected_users[author["telegram_id"]]
            authors.append(author["telegram_id"])
            self.assertEqual(author["username"], spec["username"])
            self.assertEqual(author["xp"], spec["total_xp"])
            self.assertEqual(author["streak"], spec["streak_days"])
            self.assertFalse(post["mine"])
            self.assertIsNone(post["my_reaction"])
            self.assertIsNone(post["video_url"])
            self.assertFalse(post["reposted"])
            self.assertEqual(post["comments_count"], 0)
            self.assertEqual(post["reposts_count"], 0)
            self.assertEqual(post["reactions"], social_feed.empty_reactions())
            self.assertTrue(post["title"])
            self.assertTrue(post["body"])
            self.assertTrue(post["tags"])
            self.assertIsInstance(post["style"], dict)
            self.assertEqual(set(post["style"]), {"font", "color", "size", "align", "bold", "italic"})
            self.assertEqual(social_feed.normalize_style(post["style"]), post["style"])
            self.assertIsInstance(post["created_at"], str)
        self.assertEqual(set(authors), {-1001, -1002, -1003, -1004})
        ids = [post["id"] for post in body["posts"]]
        self.assertEqual(ids, sorted(ids, reverse=True))
        self.assertEqual(ids, [4, 3, 2, 1])
        created = [post["created_at"] for post in body["posts"]]
        self.assertEqual(created, sorted(created, reverse=True))

        # Повторное чтение (и другим пользователем) не создаёт дублей.
        self.login(2, "second")
        again = self.seed()
        self.assertEqual(len(again["posts"]), 4)
        self.assertEqual(len(self.db.posts), 4)
        self.assertEqual(len(self.db.users), 4)
        self.assertEqual({u["telegram_id"] for u in self.db.users.values()}, {-1001, -1002, -1003, -1004})

    def test_non_empty_feed_is_not_seeded(self):
        self.use_db()
        self.db.add_user(77, "existing")
        self.db.posts[10] = {
            "id": 10,
            "author_id": 77,
            "title": "Уже есть",
            "body": "Пост",
            "tags": [],
            "style_json": "{}",
            "created_at": BASE_TIME,
        }
        self.db.next_post_id = 11
        body = self.seed()
        self.assertEqual([post["id"] for post in body["posts"]], [10])
        self.assertEqual(len(self.db.posts), 1)
        self.assertEqual(set(self.db.users), {77})

    def test_feed_pagination_before_id_and_viewer_flags(self):
        self.use_db()
        self.seed()  # ids 1..4
        first = self.create_post(title="Мой первый", body="Раз")
        self.assertEqual(first.status_code, 201, first.text)
        post_a = first.json()["post"]
        social_feed.reset_rate_limit()
        second = self.create_post(title="Мой второй", body="Два")
        self.assertEqual(second.status_code, 201, second.text)
        post_b = second.json()["post"]
        self.assertGreater(post_b["id"], post_a["id"])
        self.assertTrue(post_a["mine"])
        self.assertTrue(post_b["mine"])
        self.assertEqual(post_a["author"], {"telegram_id": 1, "username": "tester", "xp": 0, "streak": 1})

        page1 = self.client.get("/social/posts?limit=2").json()
        self.assertEqual([p["id"] for p in page1["posts"]], [post_b["id"], post_a["id"]])
        self.assertEqual(page1["next_before_id"], post_a["id"])

        page2 = self.client.get(f"/social/posts?limit=2&before_id={page1['next_before_id']}").json()
        self.assertEqual([p["id"] for p in page2["posts"]], [4, 3])
        self.assertEqual(page2["next_before_id"], 3)

        page3 = self.client.get("/social/posts?limit=2&before_id=3").json()
        self.assertEqual([p["id"] for p in page3["posts"]], [2, 1])
        self.assertIsNone(page3["next_before_id"])

        full = self.client.get("/social/posts?limit=50").json()
        self.assertEqual(len(full["posts"]), 6)
        self.assertIsNone(full["next_before_id"])
        self.assertEqual(len({p["id"] for p in full["posts"]}), 6)
        # новые сверху: id убывают
        ids = [p["id"] for p in full["posts"]]
        self.assertEqual(ids, sorted(ids, reverse=True))
        mine = {p["id"]: p["mine"] for p in full["posts"]}
        self.assertTrue(mine[post_a["id"]])
        self.assertFalse(mine[1])

        # Реакция и репост пользователя 1 видны ему, но не другому зрителю.
        self.login(1, "tester")
        r = self.client.post(f"/social/posts/{post_a['id']}/reactions", json={"reaction": "heart"})
        self.assertEqual(r.status_code, 200, r.text)
        r = self.client.post(f"/social/posts/{post_a['id']}/repost", json={})
        self.assertEqual(r.status_code, 200, r.text)
        own = self.client.get("/social/posts?limit=50").json()
        target = next(p for p in own["posts"] if p["id"] == post_a["id"])
        self.assertEqual(target["my_reaction"], "heart")
        self.assertEqual(target["reactions"]["heart"], 1)
        self.assertEqual(target["reactions"]["fire"], 0)
        self.assertTrue(target["reposted"])
        self.assertEqual(target["reposts_count"], 1)

        self.login(2, "second")
        foreign = self.client.get("/social/posts?limit=50").json()
        target2 = next(p for p in foreign["posts"] if p["id"] == post_a["id"])
        self.assertIsNone(target2["my_reaction"])
        self.assertEqual(target2["reactions"]["heart"], 1)
        self.assertFalse(target2["reposted"])
        self.assertEqual(target2["reposts_count"], 1)
        self.assertFalse(target2["mine"])

    def test_feed_query_validation(self):
        self.use_db()
        for query in ("limit=0", "limit=51", "limit=abc", "limit=1.5", "before_id=abc", "before_id=0", "before_id=-5"):
            with self.subTest(query=query):
                response = self.client.get(f"/social/posts?{query}")
                self.assertEqual(response.status_code, 422, response.text)
                self.assertRussian(response.json()["detail"])
        self.assertEqual(self.client.get("/social/posts?limit=1").status_code, 200)
        self.assertEqual(self.client.get("/social/posts?limit=50&before_id=3").status_code, 200)
        self.assertEqual(self.client.get("/social/posts?limit=").status_code, 200)
        self.assertEqual(self.client.get("/social/posts?before_id=").status_code, 200)

    # -- создание постов ------------------------------------------------
    def test_create_post_stores_normalized_fields_and_style(self):
        self.use_db()
        response = self.create_post(
            title="  Мой   заголовок  ",
            body="  Первая строка\nВторая  ",
            tags=[" #утро ", "#фокус", "утро", "", "  "],
            style={
                "font": "serif",
                "color": "#AABBCC",
                "size": "l",
                "align": "center",
                "bold": True,
                "italic": False,
            },
        )
        self.assertEqual(response.status_code, 201, response.text)
        body = response.json()
        self.assertTrue(body["ok"])
        post = body["post"]
        self.assertEqual(post["title"], "Мой заголовок")
        self.assertEqual(post["body"], "Первая строка\nВторая")
        self.assertEqual(post["tags"], ["утро", "фокус"])
        self.assertEqual(
            post["style"],
            {"font": "serif", "color": "#aabbcc", "size": "l", "align": "center", "bold": True, "italic": False},
        )
        self.assertIsNone(post["video_url"])
        self.assertTrue(post["mine"])
        self.assertEqual(post["comments_count"], 0)
        self.assertEqual(post["reposts_count"], 0)
        self.assertFalse(post["reposted"])
        self.assertIsNone(post["my_reaction"])
        self.assertEqual(post["reactions"], social_feed.empty_reactions())
        self.assertEqual(post["author"], {"telegram_id": 1, "username": "tester", "xp": 0, "streak": 1})
        self.assertIsInstance(post["created_at"], str)
        stored = self.db.posts[post["id"]]
        self.assertEqual(stored["title"], "Мой заголовок")
        self.assertEqual(stored["tags"], ["утро", "фокус"])
        self.assertEqual(json.loads(stored["style_json"])["font"], "serif")
        self.assertEqual(stored["author_id"], 1)
        self.assertIn(1, self.db.users)

        social_feed.reset_rate_limit()
        default_style = self.create_post(title="Дефолт", style={"font": "comic", "bold": "yes"})
        self.assertEqual(default_style.status_code, 201, default_style.text)
        self.assertEqual(default_style.json()["post"]["style"], social_feed.DEFAULT_STYLE)

    def test_create_post_validation_errors_are_russian_422(self):
        self.use_db()
        cases = [
            {},
            {"title": "   ", "body": "  "},
            {"title": "а" * 121, "body": "ок"},
            {"title": "ок", "body": "б" * 4001},
            {"title": "ок", "tags": [f"т{i}" for i in range(9)]},
            {"title": "ок", "tags": 123},
            {"title": "ок", "video_base64": "!!!не base64!!!"},
            {"title": "ок", "video_base64": b64(sample_video_bytes()), "video_mime": "video/avi"},
            {"title": "ок", "video_base64": b64(sample_video_bytes()), "video_name": "clip.avi"},
        ]
        for payload in cases:
            with self.subTest(payload=str(payload)[:60]):
                response = self.client.post("/social/posts", json=payload)
                self.assertEqual(response.status_code, 422, response.text)
                detail = response.json()["detail"]
                self.assertIsInstance(detail, str)
                self.assertRussian(detail)
        self.assertEqual(self.db.posts, {})
        self.assertEqual(social_feed._last_post_at, {})
        # Неудачная валидация не расходует анти-спам-слот.
        ok = self.create_post(title="Всё хорошо")
        self.assertEqual(ok.status_code, 201, ok.text)

    def test_create_post_rate_limit_one_per_five_seconds(self):
        self.use_db()
        first = self.create_post(title="Первый")
        self.assertEqual(first.status_code, 201, first.text)
        second = self.create_post(title="Второй")
        self.assertEqual(second.status_code, 429, second.text)
        detail = second.json()["detail"]
        self.assertRussian(detail)
        self.assertIn("5", detail)
        retry_after = second.headers.get("retry-after")
        self.assertIsNotNone(retry_after)
        self.assertTrue(1 <= int(retry_after) <= 5)
        self.assertEqual(len(self.db.posts), 1)
        # Другой пользователь не ограничен чужим лимитом.
        self.login(2, "second")
        other = self.create_post(title="От второго")
        self.assertEqual(other.status_code, 201, other.text)
        self.assertEqual(len(self.db.posts), 2)
        # Сброс окна (в тесте) снова разрешает публикацию.
        self.login(1, "tester")
        social_feed.reset_rate_limit()
        third = self.create_post(title="Третий")
        self.assertEqual(third.status_code, 201, third.text)

    def test_rate_limit_reservation_released_on_db_failure(self):
        self.logout()  # без авторизации не должно ничего резервироваться
        self.login(1, "tester")
        social_feed._schema_ready = True

        def boom():
            raise subscriptions.StorageError("db down")

        with mock.patch.object(subscriptions, "connection", boom):
            failed = self.create_post(title="Упадёт")
        self.assertEqual(failed.status_code, 503, failed.text)
        self.assertRussian(failed.json()["detail"])
        self.assertNotIn(1, social_feed._last_post_at)

        self.use_db()
        ok = self.create_post(title="Теперь получится")
        self.assertEqual(ok.status_code, 201, ok.text)

    def test_create_video_only_post_and_media_serving_with_range(self):
        self.use_db()
        data = sample_video_bytes(120)
        response = self.create_post(
            title="",
            body="",
            video_base64=b64(data),
            video_mime="video/mp4",
            video_name="C:\\video\\demo clip.MP4",
        )
        self.assertEqual(response.status_code, 201, response.text)
        post = response.json()["post"]
        self.assertEqual(post["title"], "")
        self.assertEqual(post["body"], "")
        self.assertTrue(post["video_url"].startswith("/social/media/"))
        token = post["video_url"].rsplit("/", 1)[-1]
        self.assertRegex(token, social_feed._TOKEN_RE)
        self.assertEqual(len(token), 24)
        media = self.db.media[token]
        self.assertEqual(media["mime"], "video/mp4")
        self.assertEqual(media["filename"], "demo clip.MP4")
        self.assertEqual(media["size"], len(data))
        self.assertEqual(media["data"], data)
        self.assertEqual(media["post_id"], post["id"])

        # Видео доступно без авторизации.
        self.logout()
        url = post["video_url"]
        full = self.client.get(url)
        self.assertEqual(full.status_code, 200, full.text)
        self.assertEqual(full.content, data)
        self.assertEqual(full.headers["content-type"], "video/mp4")
        self.assertEqual(full.headers["accept-ranges"], "bytes")
        self.assertIn("immutable", full.headers["cache-control"])
        self.assertEqual(full.headers["x-content-type-options"], "nosniff")

        part = self.client.get(url, headers={"Range": "bytes=0-9"})
        self.assertEqual(part.status_code, 206)
        self.assertEqual(part.content, data[:10])
        self.assertEqual(part.headers["content-range"], f"bytes 0-9/{len(data)}")
        self.assertEqual(part.headers["accept-ranges"], "bytes")

        tail = self.client.get(url, headers={"Range": "bytes=10-"})
        self.assertEqual(tail.status_code, 206)
        self.assertEqual(tail.content, data[10:])
        self.assertEqual(tail.headers["content-range"], f"bytes 10-{len(data) - 1}/{len(data)}")

        suffix = self.client.get(url, headers={"Range": "bytes=-5"})
        self.assertEqual(suffix.status_code, 206)
        self.assertEqual(suffix.content, data[-5:])
        self.assertEqual(suffix.headers["content-range"], f"bytes {len(data) - 5}-{len(data) - 1}/{len(data)}")

        clipped = self.client.get(url, headers={"Range": "bytes=0-999999"})
        self.assertEqual(clipped.status_code, 206)
        self.assertEqual(clipped.content, data)

        # Неподдерживаемый формат Range игнорируем и отдаём файл целиком.
        ignored = self.client.get(url, headers={"Range": "bytes=0-1,3-4"})
        self.assertEqual(ignored.status_code, 200)
        self.assertEqual(ignored.content, data)

        unsatisfiable = self.client.get(url, headers={"Range": "bytes=999999-"})
        self.assertEqual(unsatisfiable.status_code, 416)
        self.assertEqual(unsatisfiable.headers["content-range"], f"bytes */{len(data)}")
        self.assertEqual(unsatisfiable.content, b"")

        # Несуществующий/битый токен → 404, тело видео не утекает.
        missing = self.client.get("/social/media/" + "B" * 24)
        self.assertEqual(missing.status_code, 404)
        self.assertRussian(missing.json()["detail"])
        malformed = self.client.get("/social/media/../../schema.sql")
        self.assertIn(malformed.status_code, (404, 422))

        # В ленте есть video_url того же поста.
        self.login(1, "tester")
        feed = self.seed()
        found = next(p for p in feed["posts"] if p["id"] == post["id"])
        self.assertEqual(found["video_url"], url)

    def test_mov_data_url_video_gets_quicktime_mime(self):
        self.use_db()
        data = sample_video_bytes(40)
        response = self.create_post(
            title="MOV-ролик",
            video_base64="data:video/quicktime;base64," + b64(data),
            video_name="clip.mov",
        )
        self.assertEqual(response.status_code, 201, response.text)
        post = response.json()["post"]
        token = post["video_url"].rsplit("/", 1)[-1]
        self.assertEqual(self.db.media[token]["mime"], "video/quicktime")
        self.assertEqual(self.db.media[token]["filename"], "clip.mov")
        self.logout()
        served = self.client.get(post["video_url"])
        self.assertEqual(served.status_code, 200)
        self.assertEqual(served.headers["content-type"], "video/quicktime")
        self.assertEqual(served.content, data)

    # -- реакции ---------------------------------------------------------
    def test_reactions_toggle_replace_counts_and_errors(self):
        self.use_db()
        body = self.seed()
        post_id = body["posts"][0]["id"]
        url = f"/social/posts/{post_id}/reactions"

        first = self.client.post(url, json={"reaction": "fire"})
        self.assertEqual(first.status_code, 200, first.text)
        self.assertEqual(first.json(), {"ok": True, "reactions": {**social_feed.empty_reactions(), "fire": 1}, "my_reaction": "fire"})

        undone = self.client.post(url, json={"reaction": "fire"})
        self.assertEqual(undone.json(), {"ok": True, "reactions": social_feed.empty_reactions(), "my_reaction": None})
        self.assertEqual(self.db.reactions, {})

        heart = self.client.post(url, json={"reaction": "heart"})
        self.assertEqual(heart.json()["my_reaction"], "heart")
        self.assertEqual(heart.json()["reactions"]["heart"], 1)

        replaced = self.client.post(url, json={"reaction": "strong"})
        self.assertEqual(replaced.status_code, 200)
        self.assertEqual(replaced.json()["my_reaction"], "strong")
        self.assertEqual(replaced.json()["reactions"]["strong"], 1)
        self.assertEqual(replaced.json()["reactions"]["heart"], 0)
        self.assertEqual(replaced.json()["reactions"]["fire"], 0)
        self.assertEqual(self.db.reactions[(post_id, 1)], "strong")

        # Второй пользователь добавляет ту же реакцию → счётчик 2.
        self.login(2, "second")
        second = self.client.post(url, json={"reaction": "strong"})
        self.assertEqual(second.json()["reactions"]["strong"], 2)
        self.assertEqual(second.json()["my_reaction"], "strong")

        # Первый меняет на support → strong становится 1.
        self.login(1, "tester")
        changed = self.client.post(url, json={"reaction": "support"})
        self.assertEqual(changed.json()["reactions"]["strong"], 1)
        self.assertEqual(changed.json()["reactions"]["support"], 1)
        self.assertEqual(changed.json()["my_reaction"], "support")

        feed = self.client.get("/social/posts").json()
        target = next(p for p in feed["posts"] if p["id"] == post_id)
        self.assertEqual(target["my_reaction"], "support")
        self.assertEqual(target["reactions"]["support"], 1)
        self.assertEqual(target["reactions"]["strong"], 1)
        self.assertEqual(sum(target["reactions"].values()), 2)

        # Ошибки: неизвестный тип/отсутствие типа — 422 по-русски; нет поста — 404.
        for bad in ({"reaction": "rocket"}, {}, {"reaction": None}, {"reaction": ["fire"]}):
            with self.subTest(bad=bad):
                response = self.client.post(url, json=bad)
                self.assertEqual(response.status_code, 422, response.text)
                self.assertRussian(response.json()["detail"])
        missing = self.client.post("/social/posts/9999/reactions", json={"reaction": "fire"})
        self.assertEqual(missing.status_code, 404)
        self.assertRussian(missing.json()["detail"])
        self.assertEqual(self.db.reactions.keys(), {(post_id, 1), (post_id, 2)})

    # -- комментарии -----------------------------------------------------
    def test_comments_create_list_and_validation(self):
        self.use_db()
        body = self.seed()
        post_1 = body["posts"][0]["id"]
        post_2 = body["posts"][1]["id"]
        url = f"/social/posts/{post_1}/comments"

        created = self.client.post(url, json={"text": "  Первый комментарий  "})
        self.assertEqual(created.status_code, 201, created.text)
        payload = created.json()
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["comments_count"], 1)
        comment = payload["comment"]
        self.assertEqual(comment["text"], "Первый комментарий")
        self.assertEqual(comment["author"], {"telegram_id": 1, "username": "tester"})
        self.assertIsInstance(comment["id"], int)
        self.assertIsInstance(comment["created_at"], str)

        self.login(2, "second")
        second = self.client.post(url, json={"text": "Ответ второго"})
        self.assertEqual(second.status_code, 201, second.text)
        self.assertEqual(second.json()["comments_count"], 2)
        self.assertEqual(second.json()["comment"]["author"], {"telegram_id": 2, "username": "second"})

        listing = self.client.get(url)
        self.assertEqual(listing.status_code, 200, listing.text)
        data = listing.json()
        self.assertTrue(data["ok"])
        self.assertEqual(data["total"], 2)
        self.assertEqual([c["text"] for c in data["comments"]], ["Первый комментарий", "Ответ второго"])
        self.assertEqual([c["author"]["username"] for c in data["comments"]], ["tester", "second"])
        self.assertEqual(data["comments"][0]["id"], comment["id"])

        limited = self.client.get(url + "?limit=1").json()
        self.assertEqual(len(limited["comments"]), 1)
        self.assertEqual(limited["total"], 2)
        self.assertEqual(limited["comments"][0]["text"], "Первый комментарий")

        empty = self.client.get(f"/social/posts/{post_2}/comments").json()
        self.assertEqual(empty["comments"], [])
        self.assertEqual(empty["total"], 0)

        # Ошибки валидации.
        for bad in ({"text": "   "}, {"text": ""}, {"text": "х" * 1001}, {"text": 5}, {}):
            with self.subTest(bad=str(bad)[:30]):
                response = self.client.post(url, json=bad)
                self.assertEqual(response.status_code, 422, response.text)
                self.assertRussian(response.json()["detail"])
        for query in ("limit=0", "limit=101", "limit=abc"):
            response = self.client.get(url + "?" + query)
            self.assertEqual(response.status_code, 422, response.text)
            self.assertRussian(response.json()["detail"])
        missing = self.client.get("/social/posts/9999/comments")
        self.assertEqual(missing.status_code, 404)
        self.assertRussian(missing.json()["detail"])
        missing_create = self.client.post("/social/posts/9999/comments", json={"text": "Привет"})
        self.assertEqual(missing_create.status_code, 404)
        self.assertEqual(len(self.db.comments), 2)

        # Счётчик комментариев в ленте обновился.
        self.login(1, "tester")
        feed = self.client.get("/social/posts").json()
        target = next(p for p in feed["posts"] if p["id"] == post_1)
        self.assertEqual(target["comments_count"], 2)

    # -- репосты ---------------------------------------------------------
    def test_repost_toggle_counts_and_errors(self):
        self.use_db()
        body = self.seed()
        post_id = body["posts"][1]["id"]
        url = f"/social/posts/{post_id}/repost"

        on = self.client.post(url)  # без тела
        self.assertEqual(on.status_code, 200, on.text)
        self.assertEqual(on.json(), {"ok": True, "reposted": True, "reposts_count": 1})

        off = self.client.post(url, json={})
        self.assertEqual(off.status_code, 200, off.text)
        self.assertEqual(off.json(), {"ok": True, "reposted": False, "reposts_count": 0})

        on2 = self.client.post(url, json={"comment": "лишнее поле игнорируется"})
        self.assertEqual(on2.status_code, 200, on2.text)
        self.assertTrue(on2.json()["reposted"])
        self.assertEqual(self.db.reposts, {(post_id, 1)})

        self.login(2, "second")
        second = self.client.post(url)
        self.assertEqual(second.json()["reposts_count"], 2)
        self.assertTrue(second.json()["reposted"])

        self.login(1, "tester")
        feed = self.client.get("/social/posts").json()
        target = next(p for p in feed["posts"] if p["id"] == post_id)
        self.assertTrue(target["reposted"])
        self.assertEqual(target["reposts_count"], 2)

        self.login(3, "third")
        feed = self.client.get("/social/posts").json()
        target = next(p for p in feed["posts"] if p["id"] == post_id)
        self.assertFalse(target["reposted"])
        self.assertEqual(target["reposts_count"], 2)
        self.assertFalse(target["mine"])

        self.login(1, "tester")
        off_again = self.client.post(url)
        self.assertFalse(off_again.json()["reposted"])
        self.assertEqual(off_again.json()["reposts_count"], 1)
        self.assertEqual(self.db.reposts, {(post_id, 2)})

        missing = self.client.post("/social/posts/9999/repost")
        self.assertEqual(missing.status_code, 404)
        self.assertRussian(missing.json()["detail"])

    # -- удаление --------------------------------------------------------
    def test_delete_post_only_owner_and_cascade(self):
        self.use_db()
        self.seed()
        data = sample_video_bytes(16)
        created = self.create_post(title="Удаляемый", video_base64=b64(data), video_mime="video/mp4", video_name="a.mp4")
        self.assertEqual(created.status_code, 201, created.text)
        post = created.json()["post"]
        post_id = post["id"]
        token = post["video_url"].rsplit("/", 1)[-1]

        # Чужой пользователь добавляет активность.
        self.login(2, "second")
        self.assertEqual(self.client.post(f"/social/posts/{post_id}/reactions", json={"reaction": "fire"}).status_code, 200)
        self.assertEqual(self.client.post(f"/social/posts/{post_id}/comments", json={"text": "Класс"}).status_code, 201)
        self.assertEqual(self.client.post(f"/social/posts/{post_id}/repost").status_code, 200)

        forbidden = self.client.delete(f"/social/posts/{post_id}")
        self.assertEqual(forbidden.status_code, 403, forbidden.text)
        self.assertRussian(forbidden.json()["detail"])
        self.assertIn(post_id, self.db.posts)
        self.assertIn(token, self.db.media)

        # Автор не может удалить чужой (системный) пост.
        self.login(1, "tester")
        foreign_seed = self.client.delete("/social/posts/1")
        self.assertEqual(foreign_seed.status_code, 403)

        deleted = self.client.delete(f"/social/posts/{post_id}")
        self.assertEqual(deleted.status_code, 200, deleted.text)
        self.assertEqual(deleted.json(), {"ok": True, "deleted": True})
        self.assertNotIn(post_id, self.db.posts)
        self.assertNotIn(token, self.db.media)
        self.assertEqual([k for k in self.db.reactions if k[0] == post_id], [])
        self.assertEqual([c for c in self.db.comments.values() if c["post_id"] == post_id], [])
        self.assertEqual([r for r in self.db.reposts if r[0] == post_id], [])

        feed = self.client.get("/social/posts").json()
        self.assertNotIn(post_id, [p["id"] for p in feed["posts"]])
        again = self.client.delete(f"/social/posts/{post_id}")
        self.assertEqual(again.status_code, 404)
        self.assertRussian(again.json()["detail"])
        self.assertEqual(self.client.delete("/social/posts/9999").status_code, 404)

        self.logout()
        gone = self.client.get(post["video_url"])
        self.assertEqual(gone.status_code, 404)

    # -- DDL и отказоустойчивость ---------------------------------------
    def test_lazy_ddl_applied_once_and_ensure_schema_safe(self):
        executed: list = []

        class RecordingCursor:
            def execute(self, sql, params=None):
                executed.append(re.sub(r"\s+", " ", str(sql)).strip())

            def fetchone(self):
                return None

            def fetchall(self):
                return []

        @contextlib.contextmanager
        def fake_connection():
            yield object()

        @contextlib.contextmanager
        def fake_cursor(conn):
            yield RecordingCursor()

        social_feed._schema_ready = False
        with mock.patch.object(subscriptions, "connection", fake_connection), \
                mock.patch.object(subscriptions, "cursor", fake_cursor):
            social_feed.ensure_schema()
            self.assertTrue(social_feed._schema_ready)
            applied = list(executed)
            self.assertEqual(applied[0], "SELECT pg_advisory_xact_lock(%s)")
            expected_statements = [
                re.sub(r"\s+", " ", stmt).strip() for stmt in social_feed.ddl_statements()
            ]
            self.assertEqual(applied[1:], expected_statements)
            executed.clear()
            social_feed.ensure_schema()
            self.assertEqual(executed, [])

            # ensure_schema_safe глотает любые ошибки (старт приложения живёт).
            def broken_cursor():
                raise RuntimeError("no db at import time")

            with mock.patch.object(social_feed, "_cursor", broken_cursor):
                self.assertIsNone(social_feed.ensure_schema_safe())
        social_feed._schema_ready = True

    def test_database_storage_error_returns_503(self):
        # Намеренно не вызываем use_db(): _cursor должен дойти до настоящего
        # subscriptions.connection, который здесь падает StorageError.
        social_feed._last_post_at.clear()

        def broken_connection():
            raise subscriptions.StorageError("connection refused")

        with mock.patch.object(subscriptions, "connection", broken_connection):
            response = self.client.get("/social/posts")
            self.assertEqual(response.status_code, 503, response.text)
            detail = response.json()["detail"]
            self.assertRussian(detail)
            self.assertEqual(detail, social_feed.SERVICE_UNAVAILABLE_DETAIL)

            response = self.client.post("/social/posts", json={"title": "Не судьба"})
            self.assertEqual(response.status_code, 503)
            self.assertRussian(response.json()["detail"])
            self.assertNotIn(1, social_feed._last_post_at)

            response = self.client.post("/social/posts/1/reactions", json={"reaction": "fire"})
            self.assertEqual(response.status_code, 503)

    def test_database_psycopg2_error_returns_503(self):
        @contextlib.contextmanager
        def fake_connection():
            yield object()

        @contextlib.contextmanager
        def broken_cursor(conn):
            raise psycopg2.OperationalError("server closed the connection unexpectedly")
            yield  # pragma: no cover

        with mock.patch.object(subscriptions, "connection", fake_connection), \
                mock.patch.object(subscriptions, "cursor", broken_cursor):
            response = self.client.get("/social/posts")
        self.assertEqual(response.status_code, 503, response.text)
        detail = response.json()["detail"]
        self.assertEqual(detail, social_feed.SERVICE_UNAVAILABLE_DETAIL)
        self.assertNotIn("OperationalError", detail)
        self.assertNotIn("connection", detail.lower())


if __name__ == "__main__":
    unittest.main()
