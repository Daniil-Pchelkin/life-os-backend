"""Проверка задеплоенного API на Render.

    python check_deploy.py
    python check_deploy.py https://your-api.onrender.com

Показывает, какая версия кода запущена и всё ли готово к блокировке
по подписке.
"""

from __future__ import annotations

import json
import ssl
import sys
import urllib.error
import urllib.request

DEFAULT_URL = "https://life-os-backend-mthw.onrender.com"

G = "\033[92m"
R = "\033[91m"
Y = "\033[93m"
X = "\033[0m"
B = "\033[1m"


def get(url: str, method: str = "GET", headers: dict | None = None, timeout: int = 90):
    req = urllib.request.Request(url, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout,
                                    context=ssl.create_default_context()) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, ""
    except Exception as e:  # noqa: BLE001
        return -1, str(e)


def main() -> int:
    base = (sys.argv[1] if len(sys.argv) > 1 else DEFAULT_URL).rstrip("/")
    print(f"{B}Проверка {base}{X}\n")

    results = []

    def check(name: str, ok: bool, detail: str = "") -> None:
        results.append(ok)
        mark = f"{G}OK{X}" if ok else f"{R}FAIL{X}"
        print(f"  {mark}  {name}" + (f"  ({detail})" if detail else ""))

    # 1. Сервер отвечает
    status, body = get(f"{base}/")
    alive = status == 200 and "AXIOM" in body
    check("сервер доступен", alive, f"HTTP {status}")

    if not alive:
        print("\nСервер не отвечает. Возможно, он «спит» — повторите через 30 секунд.")
        return 1

    # 2. Новый эндпоинт /access (главный признак свежей версии)
    status, _ = get(f"{base}/access")
    check("/access существует (новая версия кода)", status in (401, 403, 422),
          f"HTTP {status}" + ("" if status != 404 else " — собран СТАРЫЙ код"))

    # 3. /access требует авторизацию
    check("/access закрыт без подписи", status == 401, f"HTTP {status}")

    # 4. Витрина тарифов
    status, body = get(f"{base}/plans")
    plans = []
    if status == 200:
        try:
            plans = json.loads(body).get("plans", [])
        except Exception:
            pass
    check("/plans отдаёт тарифы", len(plans) == 4, f"{len(plans)} тарифов")

    if plans:
        print("\n  Тарифы:")
        for p in plans:
            disc = p.get("discount_percent", 0)
            print(f"    • {p.get('title'):<12} {p.get('price_stars')} ⭐"
                  + (f"  −{disc}%" if disc else ""))

    # 5. Документация закрыта
    status, _ = get(f"{base}/docs")
    check("/docs закрыт (без утечки схемы)", status == 404, f"HTTP {status}")

    # 6. Ценные операции требуют авторизации
    for path in ("/courses/complete", "/workouts/submit"):
        status, _ = get(f"{base}{path}", method="POST",
                        headers={"Content-Type": "application/json"}, timeout=30)
        check(f"{path} требует подписи", status in (401, 403, 422), f"HTTP {status}")

    print()
    if all(results):
        print(f"{G}{B}ВСЁ ГОТОВО — API работает в новой версии{X}")
        return 0

    print(f"{Y}{B}ЕСТЬ ПРОБЛЕМЫ{X}\n")
    if results[1] is False:
        print("Главное: на Render запущен СТАРЫЙ код.")
        print("Решение:")
        print("  1. Откройте https://dashboard.render.com")
        print("  2. Ваш сервис (life-os-backend) → вкладка Events / Manual Deploy")
        print("  3. Нажмите 'Deploy latest commit'")
        print("  4. Дождитесь статуса Live (~3 минуты) и запустите проверку снова")
        print()
        print("Если хотите, чтобы будущие пуши деплоились сами:")
        print("  Settings → Build & Deploy → Auto-Deploy = Yes")
    return 2


if __name__ == "__main__":
    sys.exit(main())
