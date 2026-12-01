"""Диагностика «почему на сервере не работает доступ».

    python diagnose_access.py

Проверяет по шагам:
  1. сервер отвечает;
  2. /health сообщает о конфигурации (BOT_TOKEN, база, CORS);
  3. запрос БЕЗ подписи -> должен быть 401;
  4. запрос с подписью, но битым хэшем -> должен быть 401
     (если 500/503 — на сервере не задан BOT_TOKEN);
  5. запрос с НАСТОЯЩЕЙ подписью -> должен быть 200.

Ходит через локальный прокси: в этой сети Render напрямую недоступен.
"""

import hashlib
import hmac
import json
import os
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

G, R, Y, X, B = "\033[92m", "\033[91m", "\033[93m", "\033[0m", "\033[1m"


def fetch(url: str, init_data: str = "", method: str = "GET",
          data: bytes | None = None) -> tuple[int, str]:
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({"http": PROXY, "https": PROXY})
    )
    headers = {"Origin": "https://life-os-frontend-hazel.vercel.app"}
    if init_data:
        headers["X-Telegram-Init-Data"] = init_data
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, method=method, headers=headers, data=data)
    try:
        with opener.open(req, timeout=90) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001
        return -1, str(e)


def sign(user_id: int, token: str, *, bogus: bool = False) -> str:
    fields = [
        ("auth_date", str(int(time.time()))),
        ("user", json.dumps({"id": user_id, "first_name": "Test"},
                            separators=(",", ":"))),
    ]
    dcs = "\n".join(f"{k}={v}" for k, v in sorted(fields))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    digest = hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()
    if bogus:
        digest = "0" * 64
    return urlencode(fields + [("hash", digest)])


def preflight(path: str, method: str) -> tuple[int, str]:
    """Настоящий CORS preflight — так же, как его делает браузер.

    Критично: обычные GET/POST-проверки не выполняют preflight, поэтому
    запрещённый метод (например PUT) выглядит работающим из curl, но
    блокируется в приложении. Именно так прогресс «не сохранялся».
    """
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({"http": PROXY, "https": PROXY})
    )
    req = urllib.request.Request(BASE + path, method="OPTIONS", headers={
        "Origin": "https://life-os-frontend-hazel.vercel.app",
        "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": "content-type,x-telegram-init-data",
    })
    try:
        with opener.open(req, timeout=90) as r:
            return r.status, r.headers.get("access-control-allow-methods", "")
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("access-control-allow-methods", "") or ""
    except Exception:  # noqa: BLE001
        return -1, ""


def main() -> int:
    token = os.environ.get("BOT_TOKEN", "")
    if not token:
        print("BOT_TOKEN не найден в .env")
        return 1

    ok_all = True

    def line(ok: bool, text: str, extra: str = "") -> None:
        nonlocal ok_all
        if not ok:
            ok_all = False
        print(f"  {G + 'OK  ' + X if ok else R + 'FAIL' + X}  {text}"
              + (f"   {extra}" if extra else ""))

    print(f"{B}Проверка доступа на сервере{X}\n{BASE}\n")

    # 1. Сервер жив
    st, _ = fetch(f"{BASE}/")
    line(st == 200, "сервер отвечает", f"HTTP {st}")
    if st != 200:
        print("\nСервер недоступен. Возможно, спит — повторите через 30 сек.")
        return 1

    # 2. Конфигурация
    st, body = fetch(f"{BASE}/health")
    if st == 200:
        h = json.loads(body)
        line(h.get("bot_token_set") is True, "BOT_TOKEN задан в сервисе API",
             "" if h.get("bot_token_set") else "<-- ПРИЧИНА ПРОБЛЕМЫ")
        line(h.get("database_url_set") is True, "DATABASE_URL задан")
        line(h.get("database_connected") is True, "база подключена",
             str(h.get("database_error") or ""))
        line(bool(h.get("allowed_origins")), "CORS настроен",
             ", ".join(h.get("allowed_origins") or []))
    else:
        line(False, "/health недоступен", f"HTTP {st}")

    # 3. Без подписи
    st, _ = fetch(f"{BASE}/access")
    line(st == 401, "запрос без подписи отклоняется", f"HTTP {st}")

    # 4. С хэшем, но битой подписью — здесь вылезает отсутствие BOT_TOKEN
    st, body = fetch(f"{BASE}/access", sign(MY_ID, token, bogus=True))
    if st == 503:
        line(False, "битая подпись -> 503", "на сервере НЕ задан BOT_TOKEN")
        print(f"\n{Y}{B}Причина найдена:{X} в веб-сервисе API нет BOT_TOKEN.")
        print("Без него подпись Telegram проверить невозможно.")
        print("\nРешение: Render -> ваш ВЕБ-сервис (не worker) -> Environment")
        print("  Key:   BOT_TOKEN")
        print("  Value: токен из .env (или из @BotFather)")
        print("Сохранить и дождаться перезапуска (~2 минуты).")
        return 3
    line(st in (401, 403), "битая подпись отклоняется", f"HTTP {st}")

    # 5. Настоящая подпись
    st, body = fetch(f"{BASE}/access", sign(MY_ID, token))
    if st == 200:
        d = json.loads(body)
        line(True, "запрос с верной подписью принят")
        print(f"\n  Статус: allowed={d.get('allowed')} reason={d.get('reason')} "
              f"trial_days_left={d.get('trial_days_left')}")
    elif st == 503:
        line(False, "верная подпись -> 503", "проверьте BOT_TOKEN")
    else:
        line(False, "верная подпись", f"HTTP {st}: {body[:120]}")

    # 6. CORS preflight для методов сохранения
    #    Без PUT/DELETE прогресс не сохраняется и не сбрасывается —
    #    и это не видно при обычных запросах.
    for method, path in (("PUT", "/state"), ("DELETE", "/state")):
        st, allowed = preflight(path, method)
        ok = st == 200 and method in (allowed or "")
        line(ok, f"CORS разрешает {method} {path}",
             "" if ok else f"preflight={st}, разрешено: {allowed or '—'}")

    print()
    if ok_all:
        print(f"{G}{B}ВСЁ РАБОТАЕТ{X}")
        return 0
    print(f"{R}{B}ЕСТЬ ПРОБЛЕМЫ — см. выше{X}")
    return 2


if __name__ == "__main__":
    sys.exit(main())
