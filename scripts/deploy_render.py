"""Триггер деплоя Render через Deploy Hook.

Зачем: пуш в GitHub не всегда запускает сборку (Auto-Deploy может быть
выключен или вебхук GitHub потерялся). Хук дёргает деплой напрямую.

Где взять URL: Render -> сервис -> Settings -> Deploy Hook. Пропишите его
в .env как RENDER_DEPLOY_HOOK (в git не попадает) и запускайте:

    python scripts/deploy_render.py

Скрипт только просит Render собрать текущий коммит ветки, ничего не удаляет
и не меняет настройки сервиса.
"""

from __future__ import annotations

import os
import sys

import httpx


def main() -> int:
    hook = os.getenv("RENDER_DEPLOY_HOOK", "").strip()
    if not hook:
        print(
            "RENDER_DEPLOY_HOOK не задан. Возьмите URL в Render -> Settings -> "
            "Deploy Hook и пропишите его в .env.",
            file=sys.stderr,
        )
        return 2

    try:
        response = httpx.post(hook, timeout=60.0, follow_redirects=True)
    except httpx.HTTPError as exc:
        print(f"Не удалось связаться с Render: {exc}", file=sys.stderr)
        return 1

    body = response.text.strip()
    if response.status_code >= 400:
        print(f"Render ответил {response.status_code}: {body[:300]}", file=sys.stderr)
        return 1

    print(f"Деплой запущен: {body[:300]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
