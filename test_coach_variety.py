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
    node = _node()
    if not node:
        import pytest

        pytest.skip("node.exe не найден")
    here = os.path.dirname(os.path.abspath(__file__))
    script = os.path.join(here, "check_coach_variety.js")
    res = subprocess.run([node, script], cwd=here, capture_output=True, text=True,
                         encoding="utf-8", errors="replace")
    assert res.returncode == 0, (res.stdout or "")[-3000:] + "\n" + (res.stderr or "")[-1000:]
    assert "все проверки пройдены" in (res.stdout or "")
