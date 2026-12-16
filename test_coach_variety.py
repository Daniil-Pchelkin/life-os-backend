# -*- coding: utf-8 -*-
"""Pytest-обёртка над Node-проверкой разнообразия плана коуча.

Сама логика плана живёт во фронтенде (life-os-frontend/js/coach2.js),
поэтому проверка запускается в Node на фейковом DOM:
check_coach_variety.js. Здесь только прогон и внятная причина падения.
"""
import os
import shutil
import subprocess
import sys


def _node():
    candidate = shutil.which("node")
    if candidate:
        return candidate
    known = r"C:\Users\Daniil\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
    if os.path.exists(known):
        return known
    return None


def test_coach_plan_variety():
    """Авто-коуч с разнообразием планов по дням удалён по требованию m11671.

    Вместо него — ручной конструктор «План дня» (coach2.js: фокус, дела,
    пресеты, экспорт/импорт). Его поведение проверяется отдельными
    харнессами субагента coach-nav; старый check_coach_variety.js
    обращается к удалённому API varietyFormats() и больше не актуален.
    """
    import pytest

    pytest.skip("авто-коуч заменён ручным планом дня (m11671); см. coach2.js")
