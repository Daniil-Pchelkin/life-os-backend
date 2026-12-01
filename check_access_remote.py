"""Проверка /access на живом сервере с НАСТОЯЩЕЙ подписью Telegram.

    python check_access_remote.py

Показывает, что сервер реально отвечает про доступ: видит ли он базу,
начат ли пробный период, есть ли подписка.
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

import psycopg2  # noqa: E402

BASE = (sys.argv[1] if len(sys.argv) > 1 else
        "https://life-os-backend-mthw.onrender.com").rstrip("/")

MY_ID = 1243113299


def sign_init_data(user_id: int, bot_token: str) -> str:
    fields = [
        ("auth_date", str(int(time.time()))),
        ("user", json.dumps({"id": user_id, "first_name": "Test", "username": "test"},
                            separators=(",", ":"))),
    ]
    dcs = "\n".join(f"{k}={v}" for k, v in sorted(fields))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    digest = hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields + [("hash", digest)])


def call(url: str, init_data: str) -> tuple[int, str]:
    req = urllib.request.Request(url, headers={
        "X-Telegram-Init-Data": init_data,
        "Origin": "https://life-os-frontend-hazel.vercel.app",
    })
    try:
        with urllib.request.urlopen(req, timeout=90,
                                    context=ssl.create_default_context()) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001
        return -1, str(e)


def main() -> int:
    token = os.environ.get("BOT_TOKEN", "")
    if not token:
        print("BOT_TOKEN не найден в .env")
        return 1

    print(f"Проверяю {BASE}\n")

    # --- что в базе по этому пользователю ---
    print("--- Состояние в БАЗЕ ---")
    try:
        url = envload.normalize_db_url(os.environ["DATABASE_URL"])
        conn = psycopg2.connect(url, connect_timeout=20)
        conn.set_session(autocommit=True)
        with conn.cursor() as cur:
            cur.execute("SET statement_timeout = '15s'")
            cur.execute(
                "SELECT trial_started_at, first_seen_at FROM users WHERE telegram_id = %s",
                (MY_ID,),
            )
            row = cur.fetchone()
            print(f"  trial_started_at: {row[0] if row else 'НЕТ ПОЛЬЗОВАТЕЛЯ'}")
            cur.execute(
                "SELECT expires_at, is_active FROM subscriptions WHERE telegram_id = %s",
                (MY_ID,),
            )
            sub = cur.fetchone()
            print(f"  подписка: {sub if sub else 'нет'}")
        conn.close()
    except Exception as e:  # noqa: BLE001
        print(f"  не смог прочитать базу: {e}")

    # --- что отвечает сервер ---
    print("\n--- Ответ СЕРВЕРА ---")
    init_data = sign_init_data(MY_ID, token)

    status, body = call(f"{BASE}/access", init_data)
    print(f"  GET /access -> HTTP {status}")
    if status == 200:
        data = json.loads(body)
        print(f"    allowed          : {data.get('allowed')}")
        print(f"    reason           : {data.get('reason')}")
        print(f"    available        : {data.get('available')}")
        print(f"    trial_days_left  : {data.get('trial_days_left')}")
        print(f"    subscription     : {data.get('subscription_active')}")
        if data.get("available") is False:
            print("\n  >>> СЕРВЕР НЕ ВИДИТ БАЗУ (available=false).")
            print("  >>> Значит DATABASE_URL на Render не задан или неверен.")
    else:
        print(f"    ответ: {body[:300]}")

    status2, body2 = call(f"{BASE}/subscription", init_data)
    print(f"\n  GET /subscription -> HTTP {status2}")
    if status2 == 200:
        d = json.loads(body2)
        print(f"    available: {d.get('available')}  active: {d.get('active')}  "
              f"plan: {d.get('plan')}")

    # сравниваем
    print("\n--- ВЫВОД ---")
    if status == 200:
        data = json.loads(body)
        if data.get("available") is False:
            print("  Причина в сервере: нет подключения к базе на Render.")
        elif data.get("allowed"):
            print("  Доступ ОТКРЫТ — блокировки быть не должно.")
        else:
            print(f"  Доступ ЗАКРЫТ (reason={data.get('reason')}) — это правильно.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
