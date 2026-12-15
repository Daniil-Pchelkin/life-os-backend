# -*- coding: utf-8 -*-
"""Регрессионные тесты PDF-отчёта (экспорт истории).

Ловят поломку шрифтов: раньше /Font объявлял /F1 и /F1-Bold, а контент
ссылался на /Helvetica, из-за чего часть просмотрщиков показывала пустой
документ. Здесь проверяется, что каждый Tf-шрифт объявлен в ресурсах и что
файл — валидный PDF.
"""
import datetime as _dt
import re

import export_pdf


def _sample_state():
    today = _dt.date.today().isoformat()
    return {
        "username": "test",
        "moodLog": [{"date": today, "score": 6, "energy": 5, "anxiety": 4}],
        "sleepLog": [{"date": today, "hours": 7.5, "quality": 4}],
        "habits": [{"id": "h1", "name": "Вода", "kind": "good", "unit": "ст", "dailyGoal": 8}],
        "habitLog": [{"date": today, "habitId": "h1", "count": 5}],
        "goals": [{"id": "g1", "title": "Сдать проект", "horizon": "month", "done": False}],
        "transactions": [{"date": today, "type": "expense", "category": "Еда", "amount": 450}],
        "workouts": [{"id": "w1", "name": "Бег", "amount": 3, "unit": "км", "date": today}],
        "pillarXp": {"mind": 40, "body": 25, "inner_state": 30, "career": 20, "connections": 10},
        "streak": 5,
    }


def test_generate_pdf_is_valid():
    pdf = export_pdf.generate_pdf(_sample_state())
    assert isinstance(pdf, (bytes, bytearray))
    assert pdf[:5] == b"%PDF-"
    assert b"%%EOF" in pdf[-64:]
    assert len(pdf) > 1000


def test_pdf_fonts_are_declared_and_used():
    pdf = export_pdf.generate_pdf(_sample_state())
    declared = set(re.findall(rb"/(F\d+)\s+\d+\s+0\s+R", pdf))
    assert b"F1" in declared and b"F2" in declared
    # Каждый шрифт, который встречается в Tf, объявлен в ресурсах
    used = set(re.findall(rb"/([A-Za-z0-9]+)\s+[\d.]+\s+Tf", pdf))
    assert used, "в PDF нет ни одной команды выбора шрифта"
    missing = used - declared
    assert not missing, "шрифты не объявлены: %r" % (missing,)
    assert b"/F1" in used or b"F2" in used


def test_pdf_survives_empty_and_broken_state():
    for bad in (None, {}, "строка", 123, {"moodLog": "не список"}, []):
        pdf = export_pdf.generate_pdf(bad)
        assert pdf[:5] == b"%PDF-"
        assert b"%%EOF" in pdf[-64:]
        assert len(pdf) > 200


def test_pdf_has_no_raw_non_ascii_bytes():
    pdf = export_pdf.generate_pdf(_sample_state())
    body = pdf[5:]
    # В текстовых потоках кириллицы быть не должно (транслитерация),
    # а высокие байты допустимы только в сжатых потоках/идентификаторах.
    text_streams = re.findall(rb"stream\r?\n(.*?)\r?\nendstream", pdf, re.S)
    for s in text_streams:
        if b"BT" in s and b"Tf" in s:
            assert all(b < 127 for b in s), "сырой не-ASCII в текстовом потоке"


def test_pdf_filename_format():
    name = export_pdf.pdf_filename(_dt.datetime(2026, 12, 15, 10, 0))
    assert name.startswith("synapse-history-2026-12-15")
    assert name.endswith(".pdf")
