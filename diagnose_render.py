"""Диагностика деплоя на Render.

    python diagnose_render.py

Показывает:
  * какая ВЕРСИЯ кода реально запущена на Render;
  * видит ли сервер базу;
  * что именно работает, а что нет.

Ходит через локальный прокси (Render/Telegram в вашей сети блокируются).
"""

import json
import os
import ssl
import sys
import urllib.error
import urllib.request

import envload

envload.load_env(override=True)

BASE = "https://life-os-backend-mthw.onrender.com"
PROXY = "http://127.0.0.1:10809"

G, R, Y, X, B = "\033[92m", "\033[91m", "\033[93m", "\033[0m", "\033[1m"


def fetch(url: str) -> tuple[int, str]:
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({"http": PROXY, "https": PROXY})
    )
    try:
        with opener.open(urllib.request.Request(url), timeout=90) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001
        return -1, str(e)


def main() -> int:
    print(f"{B}Диагностика деплоя{X}\n")
    print(f"Сервер: {BASE}\n")

    features = {}
    for path, name in [
        ("/", "базовый ответ"),
        ("/plans", "тарифы (первый деплой)"),
        ("/access", "контроль доступа (первый деплой)"),
        ("/health", "диагностика (ПОСЛЕДНИЙ коммит)"),
    ]:
        status, body = fetch(f"{BASE}{path}")
        exists = status not in (404, -1)
        features[name] = exists
        mark = f"{G}есть{X}" if exists else f"{R}НЕТ {X}"
        print(f"  {mark}  {path:<10} {name}  [HTTP {status}]")

    print()
    # Вывод о версии
    if features.get("диагностика (ПОСЛЕДНИЙ коммит)"):
        print(f"{G}{B}Задеплоена ПОСЛЕДНЯЯ версия кода.{X}")
    elif features.get("контроль доступа (первый деплой)"):
        print(f"{Y}{B}Задеплоена СТАРАЯ версия кода.{X}")
        print("  На Render есть контроль доступа, но нет последних исправлений")
        print("  (фикс DATABASE_URL, защита от 500, /health).")
        print()
        print(f"{B}Что делать:{X}")
        print("  1. https://dashboard.render.com")
        print("  2. Ваш сервис API (НЕ worker)")
        print("  3. Кнопка 'Manual Deploy' → 'Deploy latest commit'")
        print("  4. Ждать статус Live (2-4 минуты)")
        print("  5. Запустить этот скрипт снова")
        print()
        print("  Если хотите, чтобы дальше деплоилось само:")
        print("  Settings → Build & Deploy → Auto-Deploy = Yes")
        return 2
    else:
        print(f"{R}{B}Сервер не отвечает или развёрнут некорректно.{X}")
        return 1

    # Сервер новый — проверяем базу
    status, body = fetch(f"{BASE}/health")
    if status == 200:
        h = json.loads(body)
        print(f"\n{B}Состояние сервера:{X}")
        print(f"  DATABASE_URL задан : {h.get('database_url_set')}")
        print(f"  база подключена    : {h.get('database_connected')}")
        if h.get("database_error"):
            print(f"  ошибка БД          : {h.get('database_error')}")
        print(f"  колонки пробного   : {h.get('has_trial_columns')}")
        print(f"  ALLOWED_ORIGINS    : {h.get('allowed_origins')}")
        print(f"  пробный период     : {h.get('trial_days')} дн.")

        ok = h.get("database_url_set") and h.get("database_connected")
        if not ok:
            print(f"\n{R}Проблема: сервер не видит базу.{X}")
            print("Render → Environment → добавить DATABASE_URL")
            return 3
        print(f"\n{G}{B}Всё в порядке.{X}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
