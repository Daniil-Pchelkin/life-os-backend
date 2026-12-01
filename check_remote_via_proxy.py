"""Проверка /access на живом сервере через ПРОКСИ.

    python check_remote_via_proxy.py

Сеть в проекте: api.telegram.org и Render доступны только через ваш
локальный прокси (Xray на 10809/10808). Python `urllib` системный прокси
не использует, поэтому ходим явно через него.
"""

import hashlib
import hmac
import json
import os
import ssl
import sys
import time
import urllib.error
import urllib.request
from urllib.parse import urlencode

import envload

envload.load_env(override=True)

BASE = "https://life-os-backend-mthw.onrender.com"
PROXY = os.environ.get("HTTP_PROXY_URL", "http://127.0.0.1:10809")
MY_ID = 1243113299


def sign_init_data(user_id: int, bot_token: str) -> str:
    fields = [
        ("auth_date", str(int(time.time()))),
        ("user", json.dumps({"id": user_id, "first_name": "Test"},
                            separators=(",", ":"))),
    ]
    dcs = "\n".join(f"{k}={v}" for k, v in sorted(fields))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    digest = hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields + [("hash", digest)])


def fetch(url: str, init_data: str = "") -> tuple[int, str]:
    handler = urllib.request.ProxyHandler({
        "http": PROXY,
        "https": PROXY,
    })
    opener = urllib.request.build_opener(handler)
    headers = {"Origin": "https://life-os-frontend-hazel.vercel.app"}
    if init_data:
        headers["X-Telegram-Init-Data"] = init_data
    req = urllib.request.Request(url, headers=headers)
    try:
        with opener.open(req, timeout=90) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001
        return -1, str(e)


def main() -> int:
    token = os.environ.get("BOT_TOKEN", "")
    if not token:
        print("BOT_TOKEN не найден")
        return 1

    print(f"Проверяю {BASE} (через прокси {PROXY})\n")

    status, body = fetch(f"{BASE}/")
    print(f"1. Сервер доступен: HTTP {status}  {body[:60]}")
    if status != 200:
        return 1

    init_data = sign_init_data(MY_ID, token)

    status, body = fetch(f"{BASE}/access", init_data)
    print(f"\n2. GET /access -> HTTP {status}")
    if status != 200:
        print(f"   ответ: {body[:300]}")
        return 2

    d = json.loads(body)
    print(f"   allowed         : {d.get('allowed')}")
    print(f"   reason          : {d.get('reason')}")
    print(f"   available       : {d.get('available')}   <- значит сервер ВИДИТ базу")
    print(f"   trial_days_left : {d.get('trial_days_left')}")
    print(f"   subscription    : {d.get('subscription_active')}")
    print(f"   message         : {d.get('message')}")

    status, body = fetch(f"{BASE}/subscription", init_data)
    print(f"\n3. GET /subscription -> HTTP {status}")
    if status == 200:
        s = json.loads(body)
        print(f"   available: {s.get('available')}  active: {s.get('active')}")

    print("\n--- ВЫВОД ---")
    if d.get("available") is False:
        print("  Сервер НЕ видит базу: DATABASE_URL на Render не подхватился.")
        print("  Проверьте переменную в Render → ваш ВЕБ-сервис → Environment.")
    elif d.get("allowed"):
        print(f"  Доступ ОТКРЫТ (reason={d.get('reason')}). Блокировки нет — верно.")
    else:
        print(f"  Доступ ЗАКРЫТ (reason={d.get('reason')}). Блокировка работает.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
