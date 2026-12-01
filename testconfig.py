"""Общая конфигурация для всех тестовых модулей.

Проблема, которую это решает
============================
Раньше каждый тестовый файл сам выставлял `os.environ["BOT_TOKEN"]`.
При запуске `python -m unittest test_security test_api test_bot` модули
импортируются по очереди, и последний импортированный перезаписывал
токен для всех остальных — подписи, посчитанные с прежним токеном,
переставали проходить проверку (401 «Invalid initData signature»).

По отдельности все тесты проходили, а вместе — нет. Такой «зелёный
в изоляции» набор опасен: он маскирует регрессии.

Решение: один канонический тестовый токен, выставляемый идемпотентно,
до импорта кода приложения.
"""

from __future__ import annotations

import os

#: Единственный тестовый токен. Все модули считают подписи им же.
TEST_BOT_TOKEN = "123456:TEST-TOKEN-FOR-UNIT-TESTS_ONLY"
TEST_WEBAPP_URL = "https://test.example.com"


def configure() -> None:
    """Выставляет тестовое окружение. Идемпотентно и безопасно."""
    os.environ["BOT_TOKEN"] = TEST_BOT_TOKEN
    os.environ["WEBAPP_URL"] = TEST_WEBAPP_URL
    os.environ.setdefault("LOG_LEVEL", "CRITICAL")


configure()
