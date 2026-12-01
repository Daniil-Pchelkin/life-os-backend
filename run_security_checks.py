"""Единый прогон всех проверок безопасности.

    cd life-os-backend
    python run_security_checks.py

Код возврата 0 = всё зелёное.
"""

import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).parent
PY = sys.executable

CHECKS = [
    # ВСЕ тесты вместе: ловит загрязнение окружения между модулями
    # (например, перезапись BOT_TOKEN в os.environ другим тестовым файлом).
    ("ВСЕ тесты вместе (изоляция модулей)",
     [PY, "-m", "unittest", "test_security", "test_api", "test_bot", "test_payments_flow"]),
    ("Бэкенд: подпись initData, схемы, права", [PY, "-m", "unittest", "test_security"]),
    ("Бэкенд: HTTP-маршруты, заголовки, CORS", [PY, "-m", "unittest", "test_api"]),
    ("Бот: тарифы, скидки, диалог, рефералы", [PY, "-m", "unittest", "test_bot"]),
    ("Платежи: идемпотентность и подмена суммы", [PY, "-m", "unittest", "test_payments_flow"]),
    ("Бот: команды и кнопки зарегистрированы", [PY, "check_bot_commands.py"]),
    ("Схема БД: целостность и согласованность", [PY, "check_schema.py"]),
    ("SQL: разбор настоящим парсером PostgreSQL", [PY, "check_sql.py"]),
    ("Фронтенд: синтаксис и XSS-пейлоады", [PY, "check_frontend.py"]),
    ("Фронтенд: отравленный localStorage", [PY, "check_loadstate.py"]),
    ("Фронтенд: целостность HTML и CSP", [PY, "check_html.py"]),
    ("Фронтенд: smoke-тест инициализации", [PY, "check_smoke.py"]),
]

failed = []
for title, cmd in CHECKS:
    print("=" * 70)
    print(f"  {title}")
    print("=" * 70)
    r = subprocess.run(cmd, cwd=HERE, capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    # unittest пишет итог в stderr, остальные скрипты — в stdout.
    # Решение принимаем ТОЛЬКО по коду возврата, а вывод печатаем
    # как информационную сводку.
    combined = ((r.stdout or "") + "\n" + (r.stderr or ""))
    lines = [ln for ln in combined.splitlines() if ln.strip()]
    # пропускаем служебные строки логгера при выводе
    quiet = [
        ln for ln in lines
        if not ln.startswith(("20", "[main]", "строка:"))
    ]
    summary = None
    for ln in quiet:
        if ln.startswith(("Ran ", "OK", "FAILED", "ALL ", "ВСЕ", "LOADSTATE",
                          "HTML INTEGRITY", "SMOKE TEST", "FAILURES", "ПРОВАЛ")):
            summary = ln
    if summary:
        print("  " + summary)
    else:
        for ln in quiet[-3:]:
            print("  " + ln)
    if r.returncode != 0:
        failed.append(title)
        for line in quiet[-15:]:
            print("  ! " + line)
    print()

print("=" * 70)
if failed:
    print("ПРОВАЛЫ:")
    for f in failed:
        print("  - " + f)
    sys.exit(1)
print(f"ВСЕ {len(CHECKS)} ПРОВЕРОК ПРОЙДЕНЫ")
