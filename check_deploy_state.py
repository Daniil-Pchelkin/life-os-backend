"""Подсказывает, что делать с деплоем бэкенда на Render.

Render здесь не даёт нам API-ключа, поэтому скрипт только сообщает:
живой коммит сервера и коммит, который уже лежит в git. Если они
разные — значит, Render ещё не подхватил изменения.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.request

API = "https://life-os-backend-mthw.onrender.com/health"
PROXY = os.environ.get("DEPLOY_PROXY") or "http://127.0.0.1:10809"


def git_head() -> str:
    out = subprocess.run(
        ["git", "rev-parse", "--short", "HEAD"],
        capture_output=True, text=True, encoding="utf-8",
    )
    return out.stdout.strip()


def fetch_health():
    handlers = []
    if PROXY:
        handlers.append(urllib.request.ProxyHandler({"http": PROXY, "https": PROXY}))
    opener = urllib.request.build_opener(*handlers)
    with opener.open(API, timeout=120) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main() -> int:
    local = git_head()
    print(f"git HEAD          : {local}")
    try:
        health = fetch_health()
    except Exception as exc:  # noqa: BLE001 — нужен любой ответ, не падаем
        print(f"сервер недоступен : {exc}")
        print("Проверьте деплой в панели Render.")
        return 2
    live = health.get("commit") or "?"
    print(f"живой коммит      : {live}")
    print(f"база подключена   : {health.get('database_connected')}")
    if live == local:
        print("ИТОГ: сервер на актуальном коде.")
        return 0
    print("ИТОГ: сервер отстаёт от git — нажмите Manual Deploy в Render.")
    return 1

if __name__ == "__main__":
    sys.exit(main())
