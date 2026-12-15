# -*- coding: utf-8 -*-
"""Регрессионные тесты PDF-отчёта (экспорт истории).

Отчёт должен быть валидным PDF на русском языке: шрифты DejaVu с кириллицей
встраиваются как TrueType-подмножества (FontFile2 + ToUnicode), поэтому текст
извлекается настоящими русскими буквами, без транслитерации.
"""
import datetime as _dt
import re
import zlib
import base64

import pytest

import export_pdf


def _extract_text(pdf):
    """Текст всех страниц через pypdf (если установлен)."""
    pypdf = pytest.importorskip("pypdf")
    import io

    reader = pypdf.PdfReader(io.BytesIO(pdf))
    return "\n".join((page.extract_text() or "") for page in reader.pages), len(reader.pages)


def _content_streams(pdf):
    """Распакованные потоки PDF (reportlab сжимает контент страниц)."""
    out = []
    for m in re.finditer(rb"stream\r?\n(.*?)endstream", pdf, re.S):
        raw = m.group(1)
        candidates = [raw.strip()]
        if raw.strip().endswith(b"~>"):
            candidates.append(raw.strip()[:-2])
        for data in candidates:
            for decode in (zlib.decompress, lambda b: zlib.decompress(base64.a85decode(b))):
                try:
                    raw = decode(data)
                    break
                except Exception:
                    continue
            else:
                continue
            break
        out.append(raw)
    return out


def _sample_state():
    today = _dt.date.today()
    iso = today.isoformat()
    day = lambda n: (today - _dt.timedelta(days=n)).isoformat()
    return {
        "username": "Дмитрий",
        "moodLog": [
            {"date": day(2), "score": 5, "energy": 3, "anxiety": 3, "note": "Устал, но день прошёл"},
            {"date": day(1), "score": 7, "energy": 4, "anxiety": 2, "note": ""},
            {"date": iso, "score": 8, "energy": 4, "anxiety": 2,
             "note": "Настроение было нормальным"},
        ],
        "sleepLog": [
            {"date": day(2), "hours": 6.5, "quality": 3},
            {"date": day(1), "hours": 8.0, "quality": 4},
            {"date": iso, "hours": 7.2, "quality": 4},
        ],
        "habits": [
            {"id": "h1", "name": "Вода", "kind": "good", "unit": "ст", "dailyGoal": 8},
            {"id": "h2", "name": "Зарядка", "kind": "good"},
        ],
        "habitLog": [
            {"date": day(1), "habitId": "h1", "count": 6},
            {"date": iso, "habitId": "h1", "count": 8},
            {"date": iso, "habitId": "h2", "count": 1},
        ],
        "goals": [
            {"id": "g1", "title": "Сдать проект", "horizon": "month", "done": True},
            {"id": "g2", "title": "Прочитать книгу по психологии", "horizon": "month", "done": False},
        ],
        "transactions": [
            {"date": iso, "type": "income", "category": "Зарплата", "amount": 80000},
            {"date": iso, "type": "expense", "category": "Еда", "amount": 1450},
            {"date": day(1), "type": "expense", "category": "Транспорт", "amount": 300},
        ],
        "workouts": [
            {"id": "w1", "name": "Бег", "amount": 3, "unit": "км", "date": day(1)},
            {"id": "w2", "name": "Силовая", "amount": 45, "unit": "мин", "date": iso},
        ],
        "pillarXp": {"mind": 40, "body": 25, "inner_state": 30, "career": 20, "connections": 10},
        "streak": 5,
        "modules": {
            "calories": {
                "log": [{"d": day(1), "kc": 2100}, {"d": iso, "kc": 2300}],
                "water": [{"d": day(1), "ml": 1800}, {"d": iso, "ml": 2100}],
            },
            "health2": {
                "symptoms": [
                    {"date": iso, "items": [{"sid": "head", "level": 2}], "memo": "После работы", "temp": 36.6},
                ],
                "profile": {"height": 180, "weight": 78, "age": 30},
                "bpLog": [{"date": day(1), "sys": 118, "dia": 78, "pulse": 66}],
            },
        },
        "diary": [{"date": iso, "text": "Спокойный вечер, много успел."}],
        "completedCourses": ["c_meditation"],
        "courseProgress": {"c_english": {"done": [1, 2, 3], "cur": 3}},
    }


def test_generate_pdf_is_valid():
    pdf = export_pdf.generate_pdf(_sample_state())
    assert isinstance(pdf, (bytes, bytearray))
    assert pdf[:5] == b"%PDF-"
    assert b"%%EOF" in pdf[-64:]
    assert len(pdf) > 5000


def test_fonts_are_embedded_truetype_with_cyrillic():
    pdf = export_pdf.generate_pdf(_sample_state())
    assert b"/FontFile2" in pdf, "TrueType-шрифт не встроен (нет FontFile2)"
    assert b"/ToUnicode" in pdf, "нет ToUnicode CMap — русский текст не извлечь"
    assert b"DejaVu" in pdf, "не найден шрифт DejaVu"
    # Он должен быть подмножеством (6 букв + '+'), а не ссылкой на базовый шрифт
    assert re.search(rb"/[A-Z]{6}\+DejaVuSans", pdf)


def test_pdf_has_russian_text_and_note():
    pdf = export_pdf.generate_pdf(_sample_state())
    text, pages = _extract_text(pdf)
    assert pages >= 2
    for needle in (
        "SYNAPSE",
        "Дмитрий",
        "Настроение",
        "Настроение было нормальным",
        "Сон",
        "Привычки",
        "Финансы",
        "Тренировки",
        "Питание",
        "Курсы",
        "Цели",
    ):
        assert needle in text, "в PDF нет текста %r" % (needle,)
    assert "Nastroenie" not in text, "осталась транслитерация"
    assert "Dmitrij" not in text
    assert "—" in text


def test_pdf_fonts_are_declared_and_used():
    pdf = export_pdf.generate_pdf(_sample_state())
    declared = set(re.findall(rb"/([A-Za-z0-9+]+)\s+\d+\s+0\s+R", pdf))
    # Каждый шрифт, который встречается в Tf, объявлен в ресурсах
    used = set()
    for stream in _content_streams(pdf):
        used.update(re.findall(rb"/([A-Za-z0-9+]+)\s+[\d.]+\s+Tf", stream))
    assert used, "в PDF нет ни одной команды выбора шрифта"
    missing = used - declared
    assert not missing, "шрифты не объявлены: %r" % (missing,)
    assert not any(b"Helvetica" in name for name in used), "используется базовый шрифт без кириллицы"
    assert b"/BaseFont /AAAAAA+DejaVuSans" in pdf
    assert b"/BaseFont /AAAAAA+DejaVuSans-Bold" in pdf


def test_pdf_survives_empty_and_broken_state():
    for bad in (None, {}, "строка", 123, {"moodLog": "не список"}, []):
        pdf = export_pdf.generate_pdf(bad)
        assert pdf[:5] == b"%PDF-"
        assert b"%%EOF" in pdf[-64:]
        assert len(pdf) > 200


def test_empty_state_pdf_is_russian_and_valid():
    pdf = export_pdf.generate_pdf({})
    text, pages = _extract_text(pdf)
    assert pages >= 1
    assert "Пользователь Synapse" in text
    assert "нет данных" in text
    assert "—" in text
    assert "Настроение" in text and "Финансы" in text
    assert "Nastroenie" not in text


def test_pdf_has_no_raw_non_ascii_bytes():
    """Контент-потоки сжаты и используют CID-шрифты, а не WinAnsi-байты."""
    pdf = export_pdf.generate_pdf(_sample_state())
    text_streams = re.findall(rb"stream\r?\n(.*?)\r?\nendstream", pdf, re.S)
    readable = [s for s in text_streams if b"BT" in s and b"Tf" in s]
    # pageCompression=1: если поток всё же не сжат, в нём не должно быть сырой кириллицы
    for s in readable:
        assert all(b < 127 for b in s), "сырой не-ASCII в текстовом потоке"


def test_large_state_paginates_and_stays_bounded():
    today = _dt.date.today()
    state = {
        "username": "Нагрузка",
        "moodLog": [
            {"date": (today - _dt.timedelta(days=i)).isoformat(), "score": 1 + i % 10,
             "note": "Заметка номер %d, довольно длинная строка для проверки переноса" % i}
            for i in range(120)
        ],
        "sleepLog": [
            {"date": (today - _dt.timedelta(days=i)).isoformat(), "hours": 5 + (i % 5), "quality": 3}
            for i in range(60)
        ],
        "habits": [{"id": "h%d" % i, "name": "Привычка %d" % i} for i in range(12)],
        "habitLog": [
            {"date": (today - _dt.timedelta(days=i)).isoformat(), "habitId": "h%d" % (i % 12), "count": 1}
            for i in range(120)
        ],
        "workouts": [
            {"date": (today - _dt.timedelta(days=i)).isoformat(), "name": "Тренировка %d" % i,
             "amount": 30 + i, "unit": "мин"}
            for i in range(40)
        ],
        "goals": [{"title": "Цель %d" % i, "done": i % 2 == 0} for i in range(40)],
        "transactions": [
            {"date": (today - _dt.timedelta(days=i)).isoformat(), "type": "expense",
             "category": "Еда", "amount": 100 + i}
            for i in range(80)
        ],
        "pillarXp": {"mind": 123, "body": 55, "inner_state": 77, "career": 12, "connections": 40},
        "courseProgress": {"c_english": {"done": list(range(10))}, "c_psycho": {"done": [1, 2]}},
        "completedCourses": ["c_meditation"],
    }
    pdf = export_pdf.generate_pdf(state)
    assert pdf[:5] == b"%PDF-"
    assert b"%%EOF" in pdf[-64:]
    pages = len(re.findall(rb"/Type\s*/Page\b", pdf))
    assert 1 < pages <= export_pdf.MAX_PAGES
    text, extracted_pages = _extract_text(pdf)
    assert extracted_pages == pages
    assert "стр. 1 из %d" % pages in text
    assert "стр. %d из %d" % (pages, pages) in text


def test_pdf_filename_format():
    name = export_pdf.pdf_filename(_dt.datetime(2026, 12, 15, 10, 0))
    assert name.startswith("synapse-history-2026-12-15")
    assert name.endswith(".pdf")


def test_public_text_plan_is_russian():
    lines = export_pdf.collect_lines(_sample_state())
    kinds = [k for k, _ in lines]
    assert kinds[0] == "h1"
    joined = "\n".join(t for _, t in lines)
    assert "Synapse" in joined
    assert "нет данных" in joined or "Записей" in joined
    assert "Nastroenie" not in joined
