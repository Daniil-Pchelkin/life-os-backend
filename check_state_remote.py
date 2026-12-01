"""Проверка сохранения и сброса прогресса на живом сервере.

    python check_state_remote.py

Повторяет то, что делает приложение:
  1. GET /state       — что сохранено сейчас;
  2. PUT /state       — сохранить тестовое состояние;
  3. GET /state       — убедиться, что сохранилось;
  4. DELETE /state    — сбросить;
  5. GET /state       — убедиться, что пусто.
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
PROXY = "http://127.0.0.1:10809"
MY_ID = 1243113299

G, R, X, B, Y = "\033[92m", "\033[91m", "\033[0m", "\033[1m", "\033[93m"


def sign(user_id: int, token: str) -> str:
    fields = [
        ("auth_date", str(int(time.time()))),
        ("user", json.dumps({"id": user_id, "first_name": "Test"},
                            separators=(",", ":"))),
    ]
    dcs = "\n".join(f"{k}={v}" for k, v in sorted(fields))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    digest = hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields + [("hash", digest)])


def call(path: str, init_data: str, method: str = "GET", payload=None) -> tuple[int, str]:
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({"http": PROXY, "https": PROXY})
    )
    headers = {
        "Origin": "https://life-os-frontend-hazel.vercel.app",
        "X-Telegram-Init-Data": init_data,
    }
    data = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(BASE + path, method=method, headers=headers, data=data)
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
        print("BOT_TOKEN не найден в .env")
        return 1

    init = sign(MY_ID, token)
    ok = True

    def step(name: str, passed: bool, detail: str = "") -> None:
        nonlocal ok
        if not passed:
            ok = False
        print(f"  {G + 'OK  ' + X if passed else R + 'FAIL' + X}  {name}"
              + (f"   {detail}" if detail else ""))

    print(f"{B}Сохранение и сброс на сервере{X}\n{BASE}\n")

    # 1. Исходное состояние
    st, body = call("/state", init)
    step("GET /state отвечает", st == 200, f"HTTP {st}: {body[:80] if st != 200 else ''}")
    before = None
    if st == 200:
        try:
            before = json.loads(body)
        except Exception:
            pass

    # 2. Сохраняем тестовые данные
    test_state = {
        "username": "ТЕСТ_СБРОСА",
        "streak": 99,
        "stats": {"mind": {"xp": 12345}},
        "completedCourses": ["c_english"],
        "skills": ["Тестовый навык"],
    }
    st, body = call("/state", init, method="PUT", payload={"state": test_state})
    step("PUT /state сохраняет", st == 200, f"HTTP {st}: {body[:120] if st != 200 else ''}")

    # 3. Проверяем, что сохранилось
    st, body = call("/state", init)
    saved = None
    if st == 200:
        try:
            saved = json.loads(body)
        except Exception:
            pass
    persisted = bool(saved and saved.get("exists") and
                     saved.get("state", {}).get("username") == "ТЕСТ_СБРОСА")
    step("данные реально записались", persisted,
         "" if persisted else f"получено: {(saved or {}).get('state', {}).get('username')}")

    # 4. Сбрасываем
    st, body = call("/state", init, method="DELETE")
    step("DELETE /state сбрасывает", st == 200,
         f"HTTP {st}: {body[:150] if st != 200 else ''}")

    # 5. Проверяем, что пусто
    st, body = call("/state", init)
    empty = False
    if st == 200:
        try:
            after = json.loads(body)
            empty = after.get("exists") is False
        except Exception:
            pass
    step("после сброса состояние пустое", empty, "" if empty else body[:150])

    print()
    if ok:
        print(f"{G}{B}СОХРАНЕНИЕ И СБРОС РАБОТАЮТ{X}")
        return 0
    print(f"{R}{B}ЕСТЬ ПРОБЛЕМЫ{X}")
    return 2


if __name__ == "__main__":
    sys.exit(main())
