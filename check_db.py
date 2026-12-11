"""Проверка готовности базы данных.

    python check_db.py

Использует системные каталоги (pg_class/pg_attribute) вместо
information_schema: на Neon и пулере запросы к information_schema
бывают очень медленными и могут «повиснуть».
"""

import sys

import envload

envload.load_env(override=True)

import os  # noqa: E402

REQUIRED = [
    "users", "user_pillars", "courses", "course_completions",
    "workout_submissions", "duels",
    "plans", "sbp_orders", "subscriptions", "promo_codes",
    "user_state",
]


def main() -> int:
    url = envload.normalize_db_url(os.environ.get("DATABASE_URL", "").strip())
    if not url:
        print("DATABASE_URL не задан в .env")
        return 1

    try:
        import psycopg2
    except ImportError:
        print("psycopg2 не установлен: pip install psycopg2-binary")
        return 1

    try:
        conn = psycopg2.connect(url, connect_timeout=20)
        conn.autocommit = True
    except Exception as e:
        print(f"НЕ УДАЛОСЬ ПОДКЛЮЧИТЬСЯ: {type(e).__name__}: {str(e)[:200]}")
        return 1

    try:
        with conn.cursor() as cur:
            cur.execute("SET statement_timeout = '15s'")
            cur.execute(
                """
                SELECT c.relname, a.attname
                  FROM pg_class c
                  JOIN pg_namespace n ON n.oid = c.relnamespace
                  LEFT JOIN pg_attribute a
                         ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                 WHERE c.relkind = 'r' AND n.nspname = 'public'
                """
            )
            columns: dict[str, set[str]] = {}
            for table, col in cur.fetchall():
                columns.setdefault(table, set()).add(col)
    finally:
        conn.close()

    print("ПОДКЛЮЧЕНИЕ: OK")
    print(f"Таблиц в базе: {len(columns)}")

    missing = [t for t in REQUIRED if t not in columns]
    if not missing:
        print(f"ВСЕ {len(REQUIRED)} ТАБЛИЦ НА МЕСТЕ")
    else:
        print(f"НЕ ХВАТАЕТ ({len(missing)}): {', '.join(missing)}")
        print("Решение: python apply_schema.py")

    checks = {
        "users": ["broadcast_opt_in", "created_at"],
        "subscriptions": ["expires_at", "is_active"],
        "sbp_orders": ["token", "status", "amount_kop", "payment_id", "qr_text"],
        "plans": ["price_kop", "base_kop", "months"],
    }
    problems = 0
    for table, cols in checks.items():
        if table not in columns:
            continue
        absent = [c for c in cols if c not in columns[table]]
        if absent:
            print(f"  В таблице {table} нет колонок: {', '.join(absent)}")
            problems += 1

    return 0 if not missing and not problems else 2


if __name__ == "__main__":
    sys.exit(main())
