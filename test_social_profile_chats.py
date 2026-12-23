"""Тесты Synapse social v2: rich-контент, ассеты, профили, фото и чаты.

Запуск: python -m pytest test_social_feed.py test_social.py test_social_profile_chats.py
"""

from __future__ import annotations

import datetime as dt
import re
import unittest
from pathlib import Path
from unittest import mock

from fastapi import Request
from fastapi.testclient import TestClient

import social_feed
from test_social_feed import (
    BASE_TIME,
    FakeDB,
    b64,
    fake_db_scope,
    sample_video_bytes,
)

HERE = Path(__file__).resolve().parent
SCHEMA_PATH = HERE / "schema.sql"
CYRILLIC_RE = re.compile(r"[А-Яа-яЁё]")

NEW_REACTIONS = (
    "like",
    "heart",
    "fire",
    "strong",
    "insight",
    "support",
    "laugh",
    "wow",
    "sad",
    "angry",
    "dislike",
    "sick",
)


def png_bytes(extra: int = 48) -> bytes:
    return b"\x89PNG\r\n\x1a\n" + b"\x00" * extra


def jpeg_bytes() -> bytes:
    return b"\xff\xd8\xff\xe0" + b"\x00" * 32


def gif_bytes() -> bytes:
    return b"GIF89a" + b"\x00" * 32


def webp_bytes() -> bytes:
    return b"RIFF" + (32).to_bytes(4, "little") + b"WEBP" + b"\x00" * 24


def webm_bytes() -> bytes:
    return b"\x1a\x45\xdf\xa3" + b"\x00" * 32


def data_url(mime: str, data: bytes) -> str:
    return f"data:{mime};base64,{b64(data)}"


# ---------------------------------------------------------------------------
# Чистые функции
# ---------------------------------------------------------------------------


class SocialV2PureTests(unittest.TestCase):
    def assertRussian(self, text):
        self.assertRegex(str(text), CYRILLIC_RE)

    def test_reactions_are_ordered_tuple_of_twelve(self):
        self.assertIsInstance(social_feed.REACTIONS, tuple)
        self.assertEqual(social_feed.REACTIONS, NEW_REACTIONS)
        self.assertEqual(social_feed.REACTIONS[:2], ("like", "heart"))
        self.assertEqual(list(social_feed.empty_reactions()), list(NEW_REACTIONS))
        self.assertTrue(all(v == 0 for v in social_feed.empty_reactions().values()))
        for reaction in NEW_REACTIONS:
            self.assertEqual(social_feed.normalize_reaction(reaction), reaction)
            self.assertEqual(social_feed.normalize_reaction("  " + reaction.upper() + " "), reaction)
        for bad in ("rocket", "", None, 5, ["like"]):
            with self.subTest(bad=bad):
                with self.assertRaises(social_feed.FeedValidationError) as ctx:
                    social_feed.normalize_reaction(bad)
                self.assertRussian(str(ctx.exception))
        counts = social_feed.fill_reaction_counts(
            [{"reaction": "dislike", "n": 3}, {"reaction": "sick", "n": 1}]
        )
        self.assertEqual(list(counts), list(NEW_REACTIONS))
        self.assertEqual(counts["dislike"], 3)
        self.assertEqual(counts["sick"], 1)
        self.assertEqual(counts["like"], 0)

    def test_normalize_content_valid_blocks_and_marks(self):
        raw = {
            "v": 1,
            "blocks": [
                {
                    "type": "text",
                    "text": "  Привет\nмир  ",
                    "marks": {
                        "bold": True,
                        "italic": "yes",
                        "underline": True,
                        "strike": True,
                        "color": "#ABC",
                        "font": "Display",
                        "size": "L",
                        "unknown": True,
                    },
                    "extra": "drop me",
                },
                {"type": "text", "text": "   "},
                {"type": "link", "text": " сайт ", "url": " https://example.com/a?b=1 "},
                {"type": "link", "url": "http://example.com"},
                {"type": "image", "url": "/social/assets/abc_DEF-123", "caption": "x"},
                {"type": "gif", "url": "/social/assets/gif-token"},
                {"type": "video", "url": "/social/assets/vid-token"},
                {"type": "quote", "text": "unknown types are dropped"},
                {"type": "TEXT", "text": "регистр типа"},
            ],
        }
        content = social_feed.normalize_content(raw)
        self.assertEqual(content["v"], 1)
        blocks = content["blocks"]
        self.assertEqual(
            [b["type"] for b in blocks],
            ["text", "link", "link", "image", "image", "video", "text"],
        )
        first = blocks[0]
        # Текст не strip()-ается: ведущие/хвостовые пробелы и переводы строк
        # значимы для склейки runs форматирования на фронтенде.
        self.assertEqual(first["text"], "  Привет\nмир  ")
        self.assertEqual(
            first["marks"],
            {
                "bold": True,
                "underline": True,
                "strike": True,
                "color": "#aabbcc",
                "font": "display",
                "size": "l",
            },
        )
        self.assertEqual(blocks[1], {"type": "link", "url": "https://example.com/a?b=1", "text": " сайт "})
        self.assertEqual(blocks[2], {"type": "link", "url": "http://example.com", "text": ""})
        self.assertEqual(blocks[3], {"type": "image", "url": "/social/assets/abc_DEF-123"})
        self.assertEqual(blocks[4], {"type": "image", "url": "/social/assets/gif-token"})
        self.assertEqual(blocks[5], {"type": "video", "url": "/social/assets/vid-token"})
        self.assertEqual(blocks[6]["text"], "регистр типа")
        # Неизвестные типы и лишние поля не попадают в нормализованный контент.
        self.assertNotIn("extra", blocks[0])
        self.assertNotIn("caption", blocks[3])
        # Пустой контент.
        self.assertEqual(social_feed.normalize_content(None), {})
        self.assertEqual(social_feed.normalize_content({}), {})
        self.assertEqual(social_feed.normalize_content({"v": 1, "blocks": []}), {})
        # Склейка mark-runs: перевод строки в конце run сохраняется.
        runs = social_feed.normalize_content(
            {
                "v": 1,
                "blocks": [
                    {"type": "text", "text": "Строка1\n", "marks": {"bold": True}},
                    {"type": "text", "text": "Строка2"},
                ],
            }
        )
        self.assertEqual([b["text"] for b in runs["blocks"]], ["Строка1\n", "Строка2"])
        self.assertEqual(runs["blocks"][0]["marks"], {"bold": True})
        self.assertEqual(
            social_feed.normalize_content(
                {"v": 1, "blocks": [{"type": "text", "text": " \n\t "}]}
            ),
            {},
        )
        self.assertEqual(
            social_feed.normalize_content(
                {"v": 1, "blocks": [{"type": "link", "url": "https://example.com", "text": "  \n "}]}
            ),
            {"v": 1, "blocks": [{"type": "link", "url": "https://example.com", "text": ""}]},
        )
        self.assertEqual(
            social_feed.normalize_content({"blocks": [{"type": "quote", "text": "x"}]}), {}
        )
        self.assertEqual(
            social_feed.normalize_content({"v": 1, "blocks": [{"type": "text", "text": "a"}]}),
            {"v": 1, "blocks": [{"type": "text", "text": "a", "marks": {}}]},
        )

    def test_content_marks_whitelist_and_six_digit_color(self):
        marks = social_feed._normalize_content_marks(
            {
                "bold": 1,
                "italic": False,
                "color": "#A1B2C3",
                "font": " SERIF ",
                "size": "S",
            }
        )
        self.assertEqual(marks, {"color": "#a1b2c3", "font": "serif", "size": "s"})
        for bad_color in ("red", "#12", "#12345", "#zzzzzz", "rgb(1,2,3)", "#1234567", 5):
            marks = social_feed._normalize_content_marks({"color": bad_color})
            self.assertNotIn("color", marks, bad_color)
        self.assertEqual(social_feed._normalize_content_marks({"font": "comic", "size": "xl"}), {})

    def test_content_rejects_unsafe_values_and_limits(self):
        cases = [
            "not-a-dict",
            [],
            {"v": 2, "blocks": []},
            {"v": True, "blocks": []},
            {"v": 1, "blocks": "nope"},
            {"v": 1, "blocks": ["not-a-block"]},
            {"v": 1, "blocks": [{"type": "text", "text": 5}]},
            {"v": 1, "blocks": [{"type": "text", "text": "x" * 4001}]},
            {"v": 1, "blocks": [{"type": "link", "url": "javascript:alert(1)", "text": "x"}]},
            {"v": 1, "blocks": [{"type": "link", "url": "data:text/html,<b>x</b>", "text": "x"}]},
            {"v": 1, "blocks": [{"type": "link", "url": "ftp://example.com/file", "text": "x"}]},
            {"v": 1, "blocks": [{"type": "link", "url": "//example.com", "text": "x"}]},
            {"v": 1, "blocks": [{"type": "link", "url": "/relative", "text": "x"}]},
            {"v": 1, "blocks": [{"type": "link", "url": "https://example.com/" + "a" * 2048}]},
            {"v": 1, "blocks": [{"type": "link", "url": 5}]},
            {"v": 1, "blocks": [{"type": "link", "url": "https://exa mple.com"}]},
            {"v": 1, "blocks": [{"type": "image", "url": "https://example.com/x.png"}]},
            {"v": 1, "blocks": [{"type": "image", "url": "/social/media/abc"}]},
            {"v": 1, "blocks": [{"type": "image", "url": "/social/assets/"}]},
            {"v": 1, "blocks": [{"type": "image", "url": "/social/assets/a b"}]},
            {"v": 1, "blocks": [{"type": "video", "url": "javascript:alert(1)"}]},
            {"v": 1, "blocks": [{"type": "video"}]},
            {"v": 1, "blocks": [{"type": "text", "text": "x"}] * 81},
            {"v": 1, "blocks": [{"type": "text", "text": "x" * 4000}] * 3 + [{"type": "link", "url": "https://example.com", "text": "x"}]},
        ]
        for raw in cases:
            with self.subTest(raw=str(raw)[:80]):
                with self.assertRaises(social_feed.FeedValidationError) as ctx:
                    social_feed.normalize_content(raw)
                self.assertRussian(str(ctx.exception))

        # Ровно лимиты — допустимы.
        ok80 = social_feed.normalize_content(
            {"v": 1, "blocks": [{"type": "image", "url": f"/social/assets/t{i}"} for i in range(80)]}
        )
        self.assertEqual(len(ok80["blocks"]), 80)
        ok_total = social_feed.normalize_content(
            {"v": 1, "blocks": [{"type": "text", "text": "x" * 4000}] * 3}
        )
        self.assertEqual(sum(len(b["text"]) for b in ok_total["blocks"]), 12000)
        ok_link = social_feed.normalize_content(
            {"v": 1, "blocks": [{"type": "link", "url": "https://example.com/" + "a" * 2028, "text": "ok"}]}
        )
        self.assertEqual(len(ok_link["blocks"][0]["url"]), 2048)

    def test_validate_post_payload_with_rich_content_and_legacy_limits(self):
        content = {
            "v": 1,
            "blocks": [
                {"type": "text", "text": "Б" * 4000},
                {"type": "text", "text": "В" * 4000},
                {"type": "text", "text": "Г" * 4000},
            ],
        }
        data = social_feed.validate_post_payload(
            {"title": "Rich", "body": "Б" * 4000, "content": content}
        )
        self.assertEqual(data["body"], "Б" * 4000)
        self.assertEqual(data["content"]["v"], 1)
        self.assertEqual(len(data["content"]["blocks"]), 3)
        self.assertEqual(data["style"], social_feed.normalize_style(None))
        self.assertIsNone(data["video"])
        # Только rich-контент, без title/body/video — допустим.
        only = social_feed.validate_post_payload(
            {"content": {"v": 1, "blocks": [{"type": "text", "text": "Привет"}]}}
        )
        self.assertEqual(only["title"], "")
        self.assertEqual(only["body"], "")
        self.assertEqual(only["content"]["blocks"][0]["text"], "Привет")
        # Без content — {}.
        legacy = social_feed.validate_post_payload({"title": "T", "body": "B"})
        self.assertEqual(legacy["content"], {})
        # Ошибки.
        for raw in (
            {"body": "x" * 4001, "title": "T"},
            {"title": "x" * 121, "body": "ok"},
            {},
            {"content": {"v": 1, "blocks": []}},
            {"content": "bad", "body": "x"},
            {"title": "T", "content": {"v": 1, "blocks": [{"type": "image", "url": "https://x/y.png"}]}},
        ):
            with self.subTest(raw=str(raw)[:60]):
                with self.assertRaises(social_feed.FeedValidationError) as ctx:
                    social_feed.validate_post_payload(raw)
                self.assertRussian(str(ctx.exception))

    def test_post_payload_content_and_reaction_order(self):
        row = {
            "id": 7,
            "author_id": 55,
            "author_username": "anna",
            "author_xp": 10,
            "author_streak": 2,
            "title": "Заголовок",
            "body": "Текст",
            "tags": ["тег"],
            "style_json": {"font": "serif"},
            "content_json": {
                "v": 1,
                "blocks": [
                    {"type": "text", "text": "Привет", "marks": {"bold": True}},
                    {"type": "image", "url": "/social/assets/token1"},
                ],
            },
            "created_at": BASE_TIME,
            "my_reaction": "sick",
        }
        payload = social_feed.post_payload(row, {"sick": 2, "like": 1}, viewer_id=55)
        self.assertEqual(list(payload["reactions"]), list(NEW_REACTIONS))
        self.assertEqual(payload["reactions"]["sick"], 2)
        self.assertEqual(payload["reactions"]["like"], 1)
        self.assertEqual(payload["reactions"]["heart"], 0)
        self.assertEqual(payload["my_reaction"], "sick")
        self.assertEqual(payload["content"]["v"], 1)
        self.assertEqual(payload["content"]["blocks"][0]["marks"], {"bold": True})
        self.assertEqual(payload["content"]["blocks"][1]["type"], "image")
        self.assertTrue(payload["mine"])
        # content_json как JSON-строка и пустой/отсутствующий контент.
        row_json = dict(row, content_json='{"v":1,"blocks":[{"type":"text","text":"A"}]}')
        row_json["my_reaction"] = "unknown"
        payload_json = social_feed.post_payload(row_json)
        self.assertEqual(payload_json["content"], {"v": 1, "blocks": [{"type": "text", "text": "A", "marks": {}}]})
        self.assertIsNone(payload_json["my_reaction"])
        for empty in ({}, None, "{}"):
            row_empty = dict(row, content_json=empty)
            self.assertEqual(social_feed.post_payload(row_empty)["content"], {})

    def test_media_asset_validation_magic_types_and_limits(self):
        png = png_bytes()
        decoded = social_feed.decode_media_asset(data_url("image/png", png), "Photo.PNG")
        self.assertEqual(decoded["mime"], "image/png")
        self.assertEqual(decoded["kind"], "image")
        self.assertEqual(decoded["size"], len(png))
        self.assertEqual(decoded["data"], png)
        self.assertEqual(decoded["filename"], "Photo.PNG")
        for mime, raw in (
            ("image/jpeg", jpeg_bytes()),
            ("image/webp", webp_bytes()),
            ("image/gif", gif_bytes()),
            ("video/mp4", sample_video_bytes()),
            ("video/webm", webm_bytes()),
            ("video/quicktime", sample_video_bytes()),
            ("video/x-m4v", sample_video_bytes()),
        ):
            item = social_feed.decode_media_asset(data_url(mime, raw))
            self.assertEqual(item["mime"], mime)
            self.assertEqual(item["kind"], "image" if mime.startswith("image/") else "video")
            self.assertEqual(item["data"], raw)
        # Имя файла санитизируется под расширение MIME.
        self.assertEqual(social_feed.decode_media_asset(data_url("image/jpeg", jpeg_bytes()), "../../evil.exe")["filename"], "evil.jpg")
        self.assertEqual(social_feed.decode_media_asset(data_url("video/mp4", sample_video_bytes()), None)["filename"], "video.mp4")
        self.assertEqual(social_feed.decode_media_asset(data_url("image/png", png), "")["filename"], "image.png")
        bad_cases = [
            (data_url("image/svg+xml", png), None),
            (data_url("video/mpeg", sample_video_bytes()), None),
            (data_url("text/plain", png), None),
            (data_url("image/png", jpeg_bytes()), "формат"),
            (data_url("video/mp4", webm_bytes()), "формат"),
            (data_url("image/webp", png), "формат"),
            ("data:image/png;base64,@@@", None),
            ("data:image/png,plain", None),
            ("not-a-data-url", None),
            ("", None),
            (None, None),
            ("data:image/png;base64,", None),
            (data_url("image/png", png_bytes(3 * 1024 * 1024 - 8 + 1)), "3 МБ"),
            (data_url("video/mp4", sample_video_bytes(12 * 1024 * 1024)), "12 МБ"),
        ]
        for raw, fragment in bad_cases:
            with self.subTest(raw=str(raw)[:60]):
                with self.assertRaises(social_feed.FeedValidationError) as ctx:
                    social_feed.decode_media_asset(raw)
                self.assertRussian(str(ctx.exception))
                if fragment:
                    self.assertIn(fragment, str(ctx.exception))
        # Ровно 3 МБ изображение допустимо.
        exact = png_bytes(3 * 1024 * 1024 - 8)
        self.assertEqual(len(exact), 3 * 1024 * 1024)
        self.assertEqual(social_feed.decode_media_asset(data_url("image/png", exact))["size"], 3 * 1024 * 1024)
        # data URL с параметрами charset и переносами base64.
        spaced = "data:image/png;charset=utf-8;base64," + b64(png)[:8] + "\n" + b64(png)[8:]
        self.assertEqual(social_feed.decode_media_asset(spaced)["data"], png)

    def test_profile_photo_validation_limits(self):
        png = png_bytes()
        decoded = social_feed.decode_profile_photo(data_url("image/png", png))
        self.assertEqual(decoded, {"mime": "image/png", "data": png, "size": len(png)})
        for mime, raw in (("image/jpeg", jpeg_bytes()), ("image/webp", webp_bytes())):
            self.assertEqual(social_feed.decode_profile_photo(data_url(mime, raw))["mime"], mime)
        # GIF не разрешён для фото профиля.
        for raw in (
            data_url("image/gif", gif_bytes()),
            data_url("video/mp4", sample_video_bytes()),
            data_url("image/png", jpeg_bytes()),
            "data:image/png;base64,@@",
            None,
            data_url("image/png", png_bytes(2 * 1024 * 1024 - 8 + 1)),
        ):
            with self.subTest(raw=str(raw)[:60]):
                with self.assertRaises(social_feed.FeedValidationError) as ctx:
                    social_feed.decode_profile_photo(raw)
                self.assertRussian(str(ctx.exception))
        oversize = None
        try:
            social_feed.decode_profile_photo(
                data_url("image/png", png_bytes(2 * 1024 * 1024 - 8 + 1))
            )
        except social_feed.FeedValidationError as exc:
            oversize = str(exc)
        self.assertIn("2 МБ", oversize or "")
        # Ровно 2 МБ — допустимо.
        exact = png_bytes(2 * 1024 * 1024 - 8)
        self.assertEqual(social_feed.decode_profile_photo(data_url("image/png", exact))["size"], 2 * 1024 * 1024)
        self.assertEqual(
            social_feed.photo_payload({"id": 5, "created_at": BASE_TIME}),
            {"id": 5, "url": "/social/photos/5", "created_at": BASE_TIME.isoformat()},
        )

    def test_chat_text_and_card_validation(self):
        self.assertEqual(social_feed.normalize_chat_text("  Привет\nмир  "), "Привет\nмир")
        self.assertEqual(social_feed.normalize_chat_text(None), "")
        self.assertEqual(len(social_feed.normalize_chat_text("x" * 2000)), 2000)
        for bad in ("x" * 2001, 123, ["x"]):
            with self.assertRaises(social_feed.FeedValidationError) as ctx:
                social_feed.normalize_chat_text(bad)
            self.assertRussian(str(ctx.exception))

        self.assertEqual(social_feed.validate_chat_message("Привет", None), {"text": "Привет", "card": None})
        self.assertIsNone(social_feed.normalize_chat_card(None))
        self.assertIsNone(social_feed.normalize_chat_card({}))
        card = social_feed.validate_chat_message(
            "",
            {
                "kind": "repost",
                "post_id": "7",
                "title": "Т" * 200 + "\nвторая строка",
                "excerpt": " Э " * 300,
                "author": {"telegram_id": -1001, "username": "anna_grows", "extra": "x"},
                "evil": "drop",
            },
        )["card"]
        self.assertEqual(card["kind"], "repost")
        self.assertEqual(card["post_id"], 7)
        self.assertIsInstance(card["post_id"], int)
        self.assertEqual(len(card["title"]), 120)
        self.assertNotIn("\n", card["title"])
        self.assertEqual(len(card["excerpt"]), 240)
        self.assertEqual(card["author"], {"telegram_id": -1001, "username": "anna_grows"})
        self.assertEqual(set(card), {"kind", "post_id", "title", "excerpt", "author"})
        # author с мусором отбрасывается/чистится.
        no_author = social_feed.normalize_chat_card(
            {"kind": "repost", "post_id": 1, "author": {"telegram_id": True, "username": 5}, "title": ""}
        )
        self.assertEqual(no_author, {"kind": "repost", "post_id": 1})
        # Стандартные карточки social.py по-прежнему поддерживаются.
        achievement = social_feed.normalize_chat_card(
            {"kind": "achievement", "title": "Первая победа", "text": "Ура", "icon": "🏆"}
        )
        self.assertEqual(achievement["kind"], "achievement")
        self.assertEqual(achievement["title"], "Первая победа")
        # Произвольный небольшой dict очищается и сохраняется.
        generic = {"kind": "note", "foo": "bar", "n": 1, "ok": True, "list": [1, "a"], "none": None}
        self.assertEqual(social_feed.normalize_chat_card(dict(generic)), generic)
        self.assertEqual(
            social_feed.normalize_chat_card({"deep": {"x": [{"y": 1}]}}),
            {"deep": {"x": [{"y": 1}]}},
        )
        bad_cards = [
            "string",
            [1, 2],
            5,
            {"kind": "repost"},
            {"kind": "repost", "post_id": "abc"},
            {"kind": "repost", "post_id": None},
            {"kind": "repost", "post_id": True},
            {"kind": "repost", "post_id": 0},
            {"kind": "repost", "post_id": -5},
            {"kind": "repost", "post_id": 1.5},
            {"kind": "achievement"},
            {"kind": "achievement", "title": 5},
            {"blob": "x" * 5000},
            {"a": "x" * 5000, "b": [1, 2, 3]},
        ]
        for bad in bad_cards:
            with self.subTest(bad=str(bad)[:60]):
                with self.assertRaises(social_feed.FeedValidationError) as ctx:
                    social_feed.normalize_chat_card(bad)
                self.assertRussian(str(ctx.exception))
        for raw_text, raw_card in (("", None), ("   ", {}), (None, None), ("", {"kind": "repost", "post_id": "x"})):
            with self.assertRaises(social_feed.FeedValidationError) as ctx:
                social_feed.validate_chat_message(raw_text, raw_card)
            self.assertRussian(str(ctx.exception))

    def test_profile_level_and_ddl_migration_contract(self):
        self.assertEqual(social_feed.profile_level(0), 1)
        self.assertEqual(social_feed.profile_level(None), 1)
        self.assertEqual(social_feed.profile_level(249), 1)
        self.assertEqual(social_feed.profile_level(250), 2)
        self.assertEqual(social_feed.profile_level(500), 3)
        self.assertEqual(social_feed.profile_level(4820), 20)
        self.assertEqual(social_feed.profile_level(-100), 1)

        ddl = social_feed.DDL
        for table in ("social_media_assets", "social_profile_photos"):
            self.assertIn(f"CREATE TABLE IF NOT EXISTS {table}", ddl)
        self.assertIn("ADD COLUMN IF NOT EXISTS content_json JSONB NOT NULL DEFAULT '{}'::jsonb", ddl)
        self.assertIn("ADD COLUMN IF NOT EXISTS avatar_url TEXT NULL", ddl)
        drop_at = ddl.index("DROP CONSTRAINT IF EXISTS social_post_reactions_type_check")
        add_at = ddl.index("ADD CONSTRAINT social_post_reactions_type_check")
        self.assertLess(drop_at, add_at)
        check = ddl[add_at : add_at + 400]
        for reaction in NEW_REACTIONS:
            self.assertIn(f"'{reaction}'", check)
        for old in ("fire", "strong", "insight", "support", "heart"):
            self.assertIn(f"'{old}'", check)
        self.assertEqual(ddl.count("ADD CONSTRAINT social_post_reactions_type_check"), 1)
        statements = social_feed.ddl_statements()
        self.assertTrue(all(
            st.startswith(("CREATE TABLE IF NOT EXISTS", "CREATE INDEX IF NOT EXISTS", "ALTER TABLE"))
            for st in statements
        ))
        self.assertEqual(len(statements), len(set(statements)))
        # Все ALTER идемпотентны.
        for st in statements:
            if st.startswith("ALTER TABLE") and "ADD CONSTRAINT" not in st:
                self.assertTrue(
                    "IF NOT EXISTS" in st or "IF EXISTS" in st,
                    st[:100],
                )
        schema = SCHEMA_PATH.read_text(encoding="utf-8")
        self.assertIn(social_feed.DDL.strip(), schema)
        for table in ("social_media_assets", "social_profile_photos"):
            self.assertIn(table, schema)
        self.assertEqual(schema.count("BEGIN;"), schema.count("COMMIT;"))


# ---------------------------------------------------------------------------
# HTTP-слой (TestClient + in-memory FakeDB)
# ---------------------------------------------------------------------------


class SocialV2ApiTests(unittest.TestCase):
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

    def assertRussian(self, text):
        self.assertRegex(str(text), CYRILLIC_RE)

    def upload_png(self, data=None):
        data = data if data is not None else png_bytes()
        return self.client.post(
            "/social/assets/upload",
            json={"data_url": data_url("image/png", data)},
        )

    def make_post(self, **payload):
        social_feed.reset_rate_limit()
        return self.client.post("/social/posts", json=payload)

    # -- профили --------------------------------------------------------
    def test_profiles_me_seed_other_404_and_viewer_context(self):
        self.use_db()
        # Сид ещё не запускался: профиль seed-пользователя всё равно доступен.
        pre = self.client.get("/social/profile/-1003")
        self.assertEqual(pre.status_code, 200, pre.text)
        self.assertEqual(pre.json()["username"], "lena_balance")
        self.assertEqual(pre.json()["posts"], [])
        self.assertEqual(pre.json()["posts_count"], 0)

        me = self.client.get("/social/profile")
        self.assertEqual(me.status_code, 200, me.text)
        body = me.json()
        self.assertEqual(body["telegram_id"], 1)
        self.assertEqual(body["username"], "tester")
        self.assertIsNone(body["avatar_url"])
        self.assertEqual(body["xp"], 0)
        # users.streak_days у только что созданной строки имеет дефолт БД (1).
        self.assertEqual(body["streak"], 1)
        self.assertEqual(body["level"], 1)
        self.assertEqual(body["photos"], [])
        self.assertEqual(body["posts"], [])
        self.assertEqual(body["posts_count"], 0)
        self.assertIs(body["is_me"], True)
        self.assertIs(body["can_message"], False)
        self.assertNotIn("token", body)
        self.assertNotIn("telegram_token", body)

        self.db.add_user(2, "bob", total_xp=300, streak_days=5)
        self.db.users[2]["avatar_url"] = "https://img.example/avatar.jpg"
        other = self.client.get("/social/profile/2")
        self.assertEqual(other.status_code, 200, other.text)
        ob = other.json()
        self.assertEqual(ob["telegram_id"], 2)
        self.assertEqual(ob["username"], "bob")
        self.assertEqual(ob["avatar_url"], "https://img.example/avatar.jpg")
        self.assertEqual(ob["xp"], 300)
        self.assertEqual(ob["streak"], 5)
        self.assertEqual(ob["level"], 2)
        self.assertEqual(ob["photos"], [])
        self.assertEqual(ob["posts"], [])
        self.assertEqual(ob["posts_count"], 0)
        self.assertIs(ob["is_me"], False)
        self.assertIs(ob["can_message"], True)
        self.assertNotIn("token", ob)

        missing = self.client.get("/social/profile/999")
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json()["detail"], "Пользователь не найден")
        missing = self.client.get("/social/profile/-9999")
        self.assertEqual(missing.status_code, 404)
        self.assertNotIn(-9999, self.db.users)

        # Первый GET ленты сеет 4 демо-поста и пользователей.
        feed = self.client.get("/social/posts")
        self.assertEqual(feed.status_code, 200, feed.text)
        self.assertEqual(len(feed.json()["posts"]), 4)
        for uid, name, xp, streak, level in (
            (-1001, "anna_grows", 4820, 21, 20),
            (-1002, "mikhail_focus", 3160, 12, 13),
            (-1003, "lena_balance", 6240, 34, 25),
            (-1004, "ivan_practice", 2590, 8, 11),
        ):
            with self.subTest(uid=uid):
                r = self.client.get(f"/social/profile/{uid}")
                self.assertEqual(r.status_code, 200, r.text)
                p = r.json()
                self.assertEqual(p["telegram_id"], uid)
                self.assertEqual(p["username"], name)
                self.assertIsNone(p["avatar_url"])
                self.assertEqual(p["xp"], xp)
                self.assertEqual(p["streak"], streak)
                self.assertEqual(p["level"], level)
                self.assertEqual(len(p["posts"]), 1)
                self.assertTrue(all(post["author"]["telegram_id"] == uid for post in p["posts"]))
                self.assertEqual(p["posts_count"], 1)
                self.assertEqual(p["photos"], [])
                self.assertIs(p["is_me"], False)
                self.assertIs(p["can_message"], True)
                self.assertEqual(list(p["posts"][0]["reactions"]), list(NEW_REACTIONS))
                self.assertEqual(p["posts"][0]["content"], {})

        # Свой пост в профиле: mine=True, content на месте, posts_count растёт.
        created = self.make_post(title="Мой", body="Текст", content={"v": 1, "blocks": [{"type": "text", "text": "Я"}]})
        self.assertEqual(created.status_code, 201, created.text)
        own = self.client.get("/social/profile").json()
        self.assertEqual(own["posts_count"], 1)
        self.assertEqual(len(own["posts"]), 1)
        self.assertTrue(own["posts"][0]["mine"])
        self.assertEqual(own["posts"][0]["content"]["blocks"][0]["text"], "Я")
        self.assertIs(own["can_message"], False)

    def test_profile_posts_latest_30_newest_first(self):
        self.use_db()
        self.login(2, "bob")
        for i in range(35):
            r = self.make_post(title=f"P{i}", body="Текст")
            self.assertEqual(r.status_code, 201, r.text)
        self.login(1, "tester")
        profile = self.client.get("/social/profile/2")
        self.assertEqual(profile.status_code, 200, profile.text)
        data = profile.json()
        self.assertEqual(data["posts_count"], 35)
        self.assertEqual(len(data["posts"]), 30)
        titles = [post["title"] for post in data["posts"]]
        self.assertEqual(titles, [f"P{i}" for i in range(34, 4, -1)])
        ids = [post["id"] for post in data["posts"]]
        self.assertEqual(ids, sorted(ids, reverse=True))
        self.assertTrue(all(post["mine"] is False for post in data["posts"]))
        self.assertTrue(all(post["author"]["telegram_id"] == 2 for post in data["posts"]))
        self.assertTrue(all("content" in post for post in data["posts"]))

    # -- фото профиля ---------------------------------------------------
    def test_profile_photos_upload_public_get_limit_and_delete(self):
        self.use_db()
        png = png_bytes()
        created = self.client.post(
            "/social/profile/photos", json={"data_url": data_url("image/png", png)}
        )
        self.assertEqual(created.status_code, 201, created.text)
        photo = created.json()
        self.assertEqual(set(photo), {"id", "url", "created_at"})
        self.assertEqual(photo["id"], 1)
        self.assertEqual(photo["url"], "/social/photos/1")
        self.assertIsInstance(photo["created_at"], str)
        self.assertEqual(self.db.photos[1]["mime"], "image/png")
        self.assertEqual(self.db.photos[1]["data"], png)

        # Публичное чтение без авторизации.
        self.logout()
        got = self.client.get("/social/photos/1")
        self.assertEqual(got.status_code, 200)
        self.assertEqual(got.content, png)
        self.assertTrue(got.headers["content-type"].startswith("image/png"))
        self.assertIn("public", got.headers["cache-control"])
        self.assertIn("max-age", got.headers["cache-control"])
        self.assertEqual(got.headers["x-content-type-options"], "nosniff")
        self.assertEqual(self.client.get("/social/photos/999").status_code, 404)

        # Лимит 12 фото на пользователя.
        self.login()
        for _ in range(11):
            r = self.client.post(
                "/social/profile/photos", json={"data_url": data_url("image/png", png)}
            )
            self.assertEqual(r.status_code, 201, r.text)
        self.assertEqual(len(self.db.photos), 12)
        thirteenth = self.client.post(
            "/social/profile/photos", json={"data_url": data_url("image/png", png)}
        )
        self.assertEqual(thirteenth.status_code, 422)
        self.assertRussian(thirteenth.json()["detail"])
        self.assertIn("12", thirteenth.json()["detail"])
        self.assertEqual(len(self.db.photos), 12)

        profile = self.client.get("/social/profile").json()
        self.assertEqual(len(profile["photos"]), 12)
        self.assertEqual([p["id"] for p in profile["photos"]], list(range(12, 0, -1)))
        self.assertEqual(profile["photos"][0]["url"], "/social/photos/12")
        self.assertEqual(set(profile["photos"][0]), {"id", "url", "created_at"})

        # Ошибки валидации.
        bad_payloads = [
            {"data_url": data_url("image/gif", gif_bytes())},
            {"data_url": data_url("image/svg+xml", png)},
            {"data_url": data_url("video/mp4", sample_video_bytes())},
            {"data_url": data_url("image/png", jpeg_bytes())},
            {"data_url": "data:image/png;base64,@@@"},
            {"data_url": "not-a-data-url"},
            {},
            {"data_url": data_url("image/png", png_bytes(2 * 1024 * 1024 - 8 + 1))},
        ]
        for payload in bad_payloads:
            with self.subTest(payload=str(payload)[:60]):
                r = self.client.post("/social/profile/photos", json=payload)
                self.assertEqual(r.status_code, 422, r.text)
                self.assertRussian(r.json()["detail"])
        self.assertEqual(len(self.db.photos), 12)

        # Чужое фото удалить нельзя (404), владелец может.
        self.login(2, "bob")
        foreign = self.client.delete("/social/profile/photos/1")
        self.assertEqual(foreign.status_code, 404)
        self.assertIn(1, self.db.photos)
        self.login(1, "tester")
        denied = self.client.delete("/social/profile/photos/9999")
        self.assertEqual(denied.status_code, 404)
        deleted = self.client.delete("/social/profile/photos/1")
        self.assertEqual(deleted.status_code, 200, deleted.text)
        self.assertEqual(deleted.json(), {"ok": True, "deleted": True})
        self.assertNotIn(1, self.db.photos)
        self.assertEqual(self.client.get("/social/photos/1").status_code, 404)
        self.assertEqual(self.client.delete("/social/profile/photos/1").status_code, 404)

        # После удаления снова можно загрузить.
        again = self.client.post(
            "/social/profile/photos", json={"data_url": data_url("image/png", png)}
        )
        self.assertEqual(again.status_code, 201, again.text)
        self.assertEqual(again.json()["id"], 13)
        self.assertEqual(len(self.db.photos), 12)

        self.logout()
        self.assertEqual(
            self.client.post("/social/profile/photos", json={"data_url": data_url("image/png", png)}).status_code,
            401,
        )
        self.assertEqual(self.client.delete("/social/profile/photos/13").status_code, 401)

    # -- ассеты ---------------------------------------------------------
    def test_assets_upload_public_get_range_and_validation(self):
        self.use_db()
        png = png_bytes()
        self.logout()
        self.assertEqual(self.upload_png().status_code, 401)
        self.login()

        created = self.client.post(
            "/social/assets/upload",
            json={"data_url": data_url("image/png", png), "filename": "pic.png"},
        )
        self.assertEqual(created.status_code, 201, created.text)
        data = created.json()
        self.assertEqual(set(data), {"token", "url", "kind", "mime", "size"})
        self.assertEqual(data["url"], f"/social/assets/{data['token']}")
        self.assertEqual(data["kind"], "image")
        self.assertEqual(data["mime"], "image/png")
        self.assertEqual(data["size"], len(png))
        self.assertEqual(self.db.assets[data["token"]]["owner_id"], 1)
        self.assertEqual(self.db.assets[data["token"]]["data"], png)
        self.assertEqual(self.db.assets[data["token"]]["filename"], "pic.png")

        self.logout()
        url = data["url"]
        got = self.client.get(url)
        self.assertEqual(got.status_code, 200)
        self.assertEqual(got.content, png)
        self.assertTrue(got.headers["content-type"].startswith("image/png"))
        self.assertIn("public", got.headers["cache-control"])
        self.assertEqual(got.headers["accept-ranges"], "bytes")
        self.assertEqual(got.headers["x-content-type-options"], "nosniff")
        self.assertEqual(self.client.get("/social/assets/bad!token").status_code, 404)
        self.assertEqual(self.client.get("/social/assets/" + "A" * 24).status_code, 404)

        self.login()
        # GIF — это image.
        r = self.client.post("/social/assets/upload", json={"data_url": data_url("image/gif", gif_bytes())})
        self.assertEqual(r.status_code, 201, r.text)
        self.assertEqual((r.json()["kind"], r.json()["mime"]), ("image", "image/gif"))
        r = self.client.post("/social/assets/upload", json={"data_url": data_url("image/jpeg", jpeg_bytes())})
        self.assertEqual(r.status_code, 201, r.text)
        self.assertEqual(r.json()["kind"], "image")
        r = self.client.post("/social/assets/upload", json={"data_url": data_url("image/webp", webp_bytes())})
        self.assertEqual(r.status_code, 201, r.text)

        # Видео + Range (206/416).
        mp4 = sample_video_bytes()
        video = self.client.post(
            "/social/assets/upload",
            json={"data_url": data_url("video/mp4", mp4), "filename": "clip.mov"},
        )
        self.assertEqual(video.status_code, 201, video.text)
        vdata = video.json()
        self.assertEqual(vdata["kind"], "video")
        self.assertEqual(vdata["mime"], "video/mp4")
        self.assertEqual(vdata["size"], len(mp4))
        self.assertEqual(self.db.assets[vdata["token"]]["filename"], "clip.mp4")
        self.logout()
        part = self.client.get(vdata["url"], headers={"Range": "bytes=0-9"})
        self.assertEqual(part.status_code, 206)
        self.assertEqual(part.content, mp4[:10])
        self.assertEqual(part.headers["content-range"], f"bytes 0-9/{len(mp4)}")
        self.assertEqual(part.headers["accept-ranges"], "bytes")
        self.assertTrue(part.headers["content-type"].startswith("video/mp4"))
        suffix = self.client.get(vdata["url"], headers={"Range": "bytes=-10"})
        self.assertEqual(suffix.status_code, 206)
        self.assertEqual(suffix.content, mp4[-10:])
        self.assertEqual(suffix.headers["content-range"], f"bytes {len(mp4) - 10}-{len(mp4) - 1}/{len(mp4)}")
        too_far = self.client.get(vdata["url"], headers={"Range": f"bytes={len(mp4)}-"})
        self.assertEqual(too_far.status_code, 416)
        self.assertEqual(too_far.headers["content-range"], f"bytes */{len(mp4)}")
        full = self.client.get(vdata["url"])
        self.assertEqual(full.status_code, 200)
        self.assertEqual(full.content, mp4)

        self.login()
        for mime, raw in (
            ("video/webm", webm_bytes()),
            ("video/quicktime", sample_video_bytes()),
            ("video/x-m4v", sample_video_bytes()),
        ):
            r = self.client.post("/social/assets/upload", json={"data_url": data_url(mime, raw)})
            self.assertEqual(r.status_code, 201, r.text)
            self.assertEqual(r.json()["kind"], "video")
            self.assertEqual(r.json()["mime"], mime)

        # Ровно 3 МБ изображение — допустимо.
        exact = png_bytes(3 * 1024 * 1024 - 8)
        r = self.client.post("/social/assets/upload", json={"data_url": data_url("image/png", exact)})
        self.assertEqual(r.status_code, 201, r.text)
        self.assertEqual(r.json()["size"], 3 * 1024 * 1024)

        assets_before = len(self.db.assets)
        bad_cases = [
            ({"data_url": data_url("image/svg+xml", png)}, None),
            ({"data_url": data_url("video/mpeg", sample_video_bytes())}, None),
            ({"data_url": data_url("text/plain", png)}, None),
            ({"data_url": data_url("image/png", jpeg_bytes())}, "формат"),
            ({"data_url": data_url("video/mp4", webm_bytes())}, "формат"),
            ({"data_url": "data:image/png;base64,@@notbase64@@"}, None),
            ({"data_url": "not-a-data-url"}, None),
            ({}, None),
            ({"data_url": data_url("image/png", b"")}, None),
            ({"data_url": data_url("image/png", png_bytes(3 * 1024 * 1024 - 8 + 1))}, "3 МБ"),
            ({"data_url": data_url("video/mp4", sample_video_bytes(12 * 1024 * 1024))}, "12 МБ"),
        ]
        for payload, fragment in bad_cases:
            with self.subTest(payload=str(payload)[:60]):
                r = self.client.post("/social/assets/upload", json=payload)
                self.assertEqual(r.status_code, 422, r.text)
                self.assertRussian(r.json()["detail"])
                if fragment:
                    self.assertIn(fragment, r.json()["detail"])
        self.assertEqual(len(self.db.assets), assets_before)

    # -- rich-контент + реакции ----------------------------------------
    def test_rich_post_round_trip_and_new_reactions_over_http(self):
        self.use_db()
        uploaded = self.upload_png()
        self.assertEqual(uploaded.status_code, 201, uploaded.text)
        asset_url = uploaded.json()["url"]
        self.assertTrue(asset_url.startswith("/social/assets/"))

        content = {
            "v": 1,
            "blocks": [
                {
                    "type": "text",
                    "text": "  Привет  ",
                    "marks": {"bold": True, "color": "#ABC", "italic": "yes"},
                    "evil": "drop",
                },
                {"type": "link", "text": "сайт", "url": "https://example.com/a"},
                {"type": "image", "url": asset_url},
                {"type": "gif", "url": asset_url},
                {"type": "video", "url": asset_url},
                {"type": "quote", "text": "unknown type is dropped"},
            ],
        }
        expected = {
            "v": 1,
            "blocks": [
                {"type": "text", "text": "  Привет  ", "marks": {"bold": True, "color": "#aabbcc"}},
                {"type": "link", "url": "https://example.com/a", "text": "сайт"},
                {"type": "image", "url": asset_url},
                {"type": "image", "url": asset_url},
                {"type": "video", "url": asset_url},
            ],
        }
        r = self.make_post(title="Rich", body="Б" * 4000, content=content)
        self.assertEqual(r.status_code, 201, r.text)
        post = r.json()["post"]
        self.assertEqual(post["content"], expected)
        self.assertEqual(post["body"], "Б" * 4000)
        self.assertEqual(post["title"], "Rich")
        self.assertIn("style", post)
        self.assertEqual(list(post["reactions"]), list(NEW_REACTIONS))
        self.assertTrue(all(v == 0 for v in post["reactions"].values()))
        self.assertEqual(self.db.posts[post["id"]]["content_json"], expected)

        feed = self.client.get("/social/posts").json()
        target = next(p for p in feed["posts"] if p["id"] == post["id"])
        self.assertEqual(target["content"], expected)
        self.assertEqual(list(target["reactions"]), list(NEW_REACTIONS))
        self.assertEqual(list(feed["posts"][0]["reactions"]), list(NEW_REACTIONS))

        # Только rich-контент.
        only = self.make_post(content={"v": 1, "blocks": [{"type": "text", "text": "Только контент"}]})
        self.assertEqual(only.status_code, 201, only.text)
        only_post = only.json()["post"]
        self.assertEqual(only_post["title"], "")
        self.assertEqual(only_post["body"], "")
        self.assertEqual(
            only_post["content"],
            {"v": 1, "blocks": [{"type": "text", "text": "Только контент", "marks": {}}]},
        )

        # Легаси-пост без content отдаёт {}.
        legacy = self.make_post(title="Legacy", body="Просто текст")
        self.assertEqual(legacy.status_code, 201, legacy.text)
        self.assertEqual(legacy.json()["post"]["content"], {})
        self.assertEqual(legacy.json()["post"]["style"], social_feed.normalize_style(None))

        # Новые негативные/позитивные реакции по HTTP: замена и порядок ключей.
        post_id = post["id"]
        url = f"/social/posts/{post_id}/reactions"
        for reaction in NEW_REACTIONS:
            resp = self.client.post(url, json={"reaction": reaction})
            self.assertEqual(resp.status_code, 200, (reaction, resp.text))
            body = resp.json()
            self.assertEqual(body["my_reaction"], reaction)
            self.assertEqual(list(body["reactions"]), list(NEW_REACTIONS))
            self.assertEqual(body["reactions"][reaction], 1)
            self.assertEqual(sum(body["reactions"].values()), 1)
        feed = self.client.get("/social/posts").json()
        target = next(p for p in feed["posts"] if p["id"] == post_id)
        self.assertEqual(target["my_reaction"], "sick")
        self.assertEqual(target["reactions"]["sick"], 1)
        self.assertEqual(list(target["reactions"]), list(NEW_REACTIONS))
        bad = self.client.post(url, json={"reaction": "rocket"})
        self.assertEqual(bad.status_code, 422)
        self.assertRussian(bad.json()["detail"])

        # Ошибки валидации rich-поста (422, русский detail, пост не создаётся).
        posts_before = len(self.db.posts)
        bad_posts = [
            {"body": "x" * 4001, "title": "T"},
            {"body": "x" * 4000, "content": {"v": 1, "blocks": [{"type": "link", "url": "javascript:alert(1)", "text": "x"}]}},
            {"content": {"v": 1, "blocks": [{"type": "image", "url": "https://evil.example/x.png"}]}},
            {"content": {"v": 1, "blocks": [{"type": "video", "url": "/social/media/abc"}]}},
            {"content": {"v": 1, "blocks": [{"type": "text", "text": "x"}] * 81}},
            {"content": {"v": 1, "blocks": [{"type": "text", "text": "x" * 4001}]}},
            {"content": {"v": 1, "blocks": [{"type": "text", "text": "x" * 4000}] * 3 + [{"type": "link", "url": "https://example.com", "text": "x"}]}},
            {"content": {"v": 1, "blocks": [{"type": "link", "url": "ftp://example.com", "text": "x"}]}},
            {"content": {"v": 2, "blocks": []}},
            {"content": "text"},
            {"content": {"v": 1, "blocks": "nope"}},
            {"content": {"v": 1, "blocks": []}},
            {"title": "T", "content": {"v": 1, "blocks": [{"type": "text", "text": 5}]}},
        ]
        for payload in bad_posts:
            with self.subTest(payload=str(payload)[:70]):
                resp = self.make_post(**payload)
                self.assertEqual(resp.status_code, 422, resp.text)
                self.assertRussian(resp.json()["detail"])
        self.assertEqual(len(self.db.posts), posts_before)

    # -- чаты -----------------------------------------------------------
    def test_chats_send_list_thread_read_seed_and_errors(self):
        self.use_db()
        self.db.add_user(2, "bob", total_xp=300, streak_days=5)

        self.logout()
        for method, url, kwargs in (
            ("get", "/social/chats", {}),
            ("get", "/social/chats/2", {}),
            ("post", "/social/chats/2", {"json": {"text": "x"}}),
            ("post", "/social/chats/2/read", {}),
        ):
            with self.subTest(method=method, url=url):
                resp = getattr(self.client, method)(url, **kwargs)
                self.assertEqual(resp.status_code, 401, resp.text)
        self.login()

        self.assertEqual(self.client.get("/social/chats").json(), {"chats": []})
        missing = self.client.get("/social/chats/999")
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json()["detail"], "Пользователь не найден")
        missing_send = self.client.post("/social/chats/999", json={"text": "Привет"})
        self.assertEqual(missing_send.status_code, 404)
        self.assertEqual(missing_send.json()["detail"], "Пользователь не найден")

        self_msg = self.client.post("/social/chats/1", json={"text": "Себе"})
        self.assertEqual(self_msg.status_code, 422)
        self.assertEqual(self_msg.json()["detail"], "Нельзя писать самому себе")
        self.assertEqual(self.client.get("/social/chats/1").status_code, 422)
        self.assertEqual(self.client.post("/social/chats/1/read").status_code, 422)

        bad_payloads = [
            {"text": ""},
            {},
            {"text": "   "},
            {"card": {}},
            {"text": "x" * 2001},
            {"text": 123},
            {"card": "string"},
            {"card": [1, 2]},
            {"card": {"kind": "repost"}},
            {"card": {"kind": "repost", "post_id": "abc"}},
            {"card": {"kind": "repost", "post_id": True}},
            {"card": {"kind": "repost", "post_id": 0}},
            {"card": {"blob": "x" * 5000}},
            {"text": "ok", "card": "nope"},
        ]
        for payload in bad_payloads:
            with self.subTest(payload=str(payload)[:60]):
                resp = self.client.post("/social/chats/2", json=payload)
                self.assertEqual(resp.status_code, 422, resp.text)
                self.assertRussian(resp.json()["detail"])
        self.assertEqual(self.db.messages, {})

        # Текст.
        first = self.client.post("/social/chats/2", json={"text": "  Привет, Боб!  "})
        self.assertEqual(first.status_code, 200, first.text)
        msg = first.json()["message"]
        self.assertEqual(
            set(msg), {"id", "from_id", "to_id", "text", "card", "created_at", "read_at", "mine"}
        )
        self.assertEqual(msg["id"], 1)
        self.assertEqual(msg["from_id"], 1)
        self.assertEqual(msg["to_id"], 2)
        self.assertEqual(msg["text"], "Привет, Боб!")
        self.assertIsNone(msg["card"])
        self.assertIsNone(msg["read_at"])
        self.assertIs(msg["mine"], True)
        self.assertIsInstance(msg["created_at"], str)

        # Карточка репоста: санитайзинг и лимиты полей.
        title = "Т" * 130
        excerpt = "Э" * 300
        second = self.client.post(
            "/social/chats/2",
            json={
                "text": "Смотри",
                "card": {
                    "kind": "repost",
                    "post_id": "7",
                    "title": title,
                    "excerpt": excerpt,
                    "author": {"telegram_id": -1001, "username": "anna_grows", "extra": "x"},
                    "evil": "drop",
                },
            },
        )
        self.assertEqual(second.status_code, 200, second.text)
        card_msg = second.json()["message"]
        self.assertEqual(card_msg["id"], 2)
        self.assertIs(card_msg["mine"], True)
        card = card_msg["card"]
        self.assertEqual(card["kind"], "repost")
        self.assertEqual(card["post_id"], 7)
        self.assertIsInstance(card["post_id"], int)
        self.assertEqual(card["title"], title[:120])
        self.assertEqual(len(card["title"]), 120)
        self.assertEqual(card["excerpt"], excerpt[:240])
        self.assertEqual(len(card["excerpt"]), 240)
        self.assertEqual(card["author"], {"telegram_id": -1001, "username": "anna_grows"})
        self.assertNotIn("evil", card)
        self.assertEqual(self.db.messages[2]["card_json"], card)

        # Произвольная карточка.
        generic = {"foo": "bar", "n": 1, "ok": True, "list": [1, "a"], "none": None}
        third = self.client.post("/social/chats/2", json={"card": generic})
        self.assertEqual(third.status_code, 200, third.text)
        third_msg = third.json()["message"]
        self.assertEqual(third_msg["id"], 3)
        self.assertEqual(third_msg["card"], generic)
        self.assertEqual(third_msg["text"], "")
        self.assertIs(third_msg["mine"], True)

        # Боб видит диалог, непрочитанные и отвечает.
        self.login(2, "bob")
        chats = self.client.get("/social/chats").json()["chats"]
        self.assertEqual(len(chats), 1)
        chat = chats[0]
        self.assertEqual(
            chat["user"],
            {"telegram_id": 1, "username": "tester", "avatar_url": None, "xp": 0, "streak": 1},
        )
        self.assertEqual(chat["unread"], 3)
        last = chat["last_message"]
        self.assertEqual(last["id"], 3)
        self.assertIs(last["mine"], False)
        self.assertEqual(last["from_id"], 1)
        self.assertEqual(last["to_id"], 2)
        self.assertEqual(last["card"], generic)
        self.assertEqual(chat["updated_at"], last["created_at"])

        reply = self.client.post("/social/chats/1", json={"text": "Ответ"})
        self.assertEqual(reply.status_code, 200, reply.text)
        reply_msg = reply.json()["message"]
        self.assertEqual(reply_msg["id"], 4)
        self.assertEqual(reply_msg["from_id"], 2)
        self.assertEqual(reply_msg["to_id"], 1)
        self.assertIs(reply_msg["mine"], True)
        self.assertIsNone(reply_msg["read_at"])
        self.assertIsNone(self.db.messages[4]["read_at"])
        another = self.client.post("/social/chats/1", json={"text": "Ещё одно"})
        self.assertEqual(another.status_code, 200, another.text)
        self.assertEqual(another.json()["message"]["id"], 5)

        chats = self.client.get("/social/chats").json()["chats"]
        self.assertEqual(len(chats), 1)
        self.assertEqual(chats[0]["unread"], 3)  # входящие от 1 ещё не прочитаны
        self.assertEqual(chats[0]["last_message"]["id"], 5)
        self.assertIs(chats[0]["last_message"]["mine"], True)
        self.assertEqual(chats[0]["last_message"]["text"], "Ещё одно")

        # Боб открывает переписку: входящие 1..3 прочитаны, исходящие 4..5 — нет.
        thread = self.client.get("/social/chats/1")
        self.assertEqual(thread.status_code, 200, thread.text)
        tb = thread.json()
        self.assertEqual(tb["user"]["telegram_id"], 1)
        self.assertEqual([m["id"] for m in tb["messages"]], [1, 2, 3, 4, 5])
        self.assertEqual([m["mine"] for m in tb["messages"]], [False, False, False, True, True])
        for mid in (1, 2, 3):
            self.assertIsNotNone(self.db.messages[mid]["read_at"])
        self.assertIsNone(self.db.messages[4]["read_at"])
        self.assertIsNone(self.db.messages[5]["read_at"])
        self.assertEqual(self.client.get("/social/chats").json()["chats"][0]["unread"], 0)

        # Теперь зритель 1: входящие от Боба (4,5) непрочитаны.
        self.login(1, "tester")
        chats = self.client.get("/social/chats").json()["chats"]
        self.assertEqual(len(chats), 1)
        chat = chats[0]
        self.assertEqual(
            chat["user"],
            {"telegram_id": 2, "username": "bob", "avatar_url": None, "xp": 300, "streak": 5},
        )
        self.assertEqual(chat["unread"], 2)
        self.assertEqual(chat["last_message"]["id"], 5)
        self.assertIs(chat["last_message"]["mine"], False)
        thread = self.client.get("/social/chats/2")
        self.assertEqual(thread.status_code, 200, thread.text)
        t1 = thread.json()
        self.assertEqual(t1["user"]["telegram_id"], 2)
        self.assertEqual(t1["user"]["xp"], 300)
        self.assertEqual(t1["user"]["streak"], 5)
        self.assertEqual([m["id"] for m in t1["messages"]], [1, 2, 3, 4, 5])
        self.assertEqual([m["mine"] for m in t1["messages"]], [True, True, True, False, False])
        self.assertIsNotNone(self.db.messages[4]["read_at"])
        self.assertIsNotNone(self.db.messages[5]["read_at"])
        self.assertEqual(self.client.get("/social/chats").json()["chats"][0]["unread"], 0)

        # Явный /read: новое входящее от Боба.
        self.login(2, "bob")
        sixth = self.client.post("/social/chats/1", json={"text": "Новое"})
        self.assertEqual(sixth.status_code, 200, sixth.text)
        self.assertEqual(sixth.json()["message"]["id"], 6)
        self.assertIsNone(self.db.messages[6]["read_at"])
        self.login(1, "tester")
        chats = self.client.get("/social/chats").json()["chats"]
        self.assertEqual(chats[0]["unread"], 1)
        marked = self.client.post("/social/chats/2/read")
        self.assertEqual(marked.status_code, 200, marked.text)
        self.assertEqual(marked.json(), {"ok": True, "updated": 1})
        self.assertIsNotNone(self.db.messages[6]["read_at"])
        again = self.client.post("/social/chats/2/read")
        self.assertEqual(again.json(), {"ok": True, "updated": 0})
        self.assertEqual(self.client.get("/social/chats").json()["chats"][0]["unread"], 0)
        self.assertEqual(self.client.post("/social/chats/999/read").status_code, 404)
        self.assertEqual(self.client.post("/social/chats/1/read").status_code, 422)

        # Чат с seed-пользователем без дружбы: пользователь создаётся лениво.
        seed_send = self.client.post("/social/chats/-1001", json={"text": "Привет, Анна"})
        self.assertEqual(seed_send.status_code, 200, seed_send.text)
        self.assertEqual(seed_send.json()["message"]["id"], 7)
        self.assertIn(-1001, self.db.users)
        seed_profile = self.client.get("/social/profile/-1001")
        self.assertEqual(seed_profile.status_code, 200, seed_profile.text)
        sp = seed_profile.json()
        self.assertEqual(sp["username"], "anna_grows")
        self.assertEqual(sp["xp"], 4820)
        self.assertEqual(sp["level"], 20)
        self.assertEqual(sp["posts"], [])

        # Сортировка диалогов по последнему сообщению.
        chats = self.client.get("/social/chats").json()["chats"]
        self.assertEqual([c["user"]["telegram_id"] for c in chats], [-1001, 2])
        self.assertEqual(chats[0]["last_message"]["id"], 7)
        self.assertIs(chats[0]["last_message"]["mine"], True)
        self.assertEqual(chats[1]["last_message"]["id"], 6)
        eighth = self.client.post("/social/chats/2", json={"text": "Ещё"})
        self.assertEqual(eighth.status_code, 200, eighth.text)
        self.assertEqual(eighth.json()["message"]["id"], 8)
        chats = self.client.get("/social/chats").json()["chats"]
        self.assertEqual([c["user"]["telegram_id"] for c in chats], [2, -1001])
        self.assertEqual(chats[0]["last_message"]["id"], 8)
        self.assertIs(chats[0]["last_message"]["mine"], True)

        # Пустой диалог с существующим seed-пользователем (создаётся при чтении).
        empty_thread = self.client.get("/social/chats/-1002")
        self.assertEqual(empty_thread.status_code, 200, empty_thread.text)
        et = empty_thread.json()
        self.assertEqual(et["user"]["telegram_id"], -1002)
        self.assertEqual(et["user"]["username"], "mikhail_focus")
        self.assertEqual(et["user"]["xp"], 3160)
        self.assertEqual(et["messages"], [])
        self.assertIn(-1002, self.db.users)

    def test_chat_thread_window_after_id_and_limit(self):
        self.use_db()
        self.db.add_user(2, "bob")
        start = BASE_TIME + dt.timedelta(minutes=1)
        for i in range(1, 206):
            sender, receiver = (1, 2) if i % 2 else (2, 1)
            self.db.messages[i] = {
                "id": i,
                "from_id": sender,
                "to_id": receiver,
                "text": f"m{i}",
                "card_json": None,
                "created_at": start + dt.timedelta(seconds=i),
                "read_at": None,
            }
        self.db.next_message_id = 206

        full = self.client.get("/social/chats/2")
        self.assertEqual(full.status_code, 200, full.text)
        messages = full.json()["messages"]
        self.assertEqual(len(messages), 200)
        self.assertEqual([m["id"] for m in messages], list(range(6, 206)))
        self.assertEqual(messages, sorted(messages, key=lambda m: m["id"]))
        self.assertTrue(all(m["mine"] == (m["from_id"] == 1) for m in messages))
        # Открытие переписки помечает прочитанными ВСЕ входящие (чётные id 2..204),
        # включая сообщения вне окна последних 200.
        for mid in range(6, 206):
            if mid % 2 == 0:
                self.assertIsNotNone(self.db.messages[mid]["read_at"])
            else:
                self.assertIsNone(self.db.messages[mid]["read_at"])
        self.assertIsNotNone(self.db.messages[2]["read_at"])
        self.assertIsNotNone(self.db.messages[4]["read_at"])
        self.assertIsNone(self.db.messages[5]["read_at"])

        chats = self.client.get("/social/chats").json()["chats"]
        self.assertEqual(len(chats), 1)
        self.assertEqual(chats[0]["unread"], 0)
        self.assertEqual(chats[0]["last_message"]["id"], 205)
        self.assertIs(chats[0]["last_message"]["mine"], True)

        # after_id: только более новые сообщения, тоже не больше 200.
        newer = self.client.get("/social/chats/2?after_id=200")
        self.assertEqual(newer.status_code, 200, newer.text)
        self.assertEqual([m["id"] for m in newer.json()["messages"]], [201, 202, 203, 204, 205])
        capped = self.client.get("/social/chats/2?after_id=2")
        self.assertEqual(capped.status_code, 200, capped.text)
        ids = [m["id"] for m in capped.json()["messages"]]
        self.assertEqual(len(ids), 200)
        self.assertEqual(ids[0], 3)
        self.assertEqual(ids[-1], 202)
        nothing = self.client.get("/social/chats/2?after_id=205")
        self.assertEqual(nothing.status_code, 200)
        self.assertEqual(nothing.json()["messages"], [])
        for raw in ("", "0", "-3"):
            r = self.client.get(f"/social/chats/2?after_id={raw}")
            self.assertEqual(r.status_code, 200)
            self.assertEqual([m["id"] for m in r.json()["messages"]], list(range(6, 206)))
        bad = self.client.get("/social/chats/2?after_id=abc")
        self.assertEqual(bad.status_code, 422)
        self.assertRussian(bad.json()["detail"])

        # Повторное явное прочтение: непрочитанных входящих уже нет.
        marked = self.client.post("/social/chats/2/read")
        self.assertEqual(marked.json(), {"ok": True, "updated": 0})
        self.assertEqual(self.client.get("/social/chats").json()["chats"][0]["unread"], 0)

    def test_auth_required_and_public_reads_do_not_require_auth(self):
        self.use_db()
        self.logout()
        calls = [
            ("get", "/social/profile", {}),
            ("get", "/social/profile/2", {}),
            ("post", "/social/profile/photos", {"json": {"data_url": data_url("image/png", png_bytes())}}),
            ("delete", "/social/profile/photos/1", {}),
            ("get", "/social/chats", {}),
            ("get", "/social/chats/2", {}),
            ("post", "/social/chats/2", {"json": {"text": "x"}}),
            ("post", "/social/chats/2/read", {}),
            ("post", "/social/assets/upload", {"json": {"data_url": data_url("image/png", png_bytes())}}),
        ]
        for method, url, kwargs in calls:
            with self.subTest(method=method, url=url):
                resp = getattr(self.client, method)(url, **kwargs)
                self.assertEqual(resp.status_code, 401, resp.text)
        # Публичные GET-чтения без авторизации отвечают 404 (не 401) для несуществующих.
        self.assertEqual(self.client.get("/social/photos/1").status_code, 404)
        self.assertEqual(self.client.get("/social/assets/" + "A" * 24).status_code, 404)
        self.assertEqual(self.client.get("/social/assets/bad!token").status_code, 404)


if __name__ == "__main__":
    unittest.main()
