"""Временный скрипт: снимает состояние схемы ДО/ПОСЛЕ применения.

Использует pg_catalog (не information_schema): на пулере Neon запросы к
information_schema могут висеть и рвать соединение. Каждый запрос — в
своём коротком подключении с повтором.
"""
import os
import sys
import time

import envload

envload.load_env(override=True)

url = envload.normalize_db_url(os.environ.get("DATABASE_URL", "").strip())
if not url:
    print("DATABASE_URL не задан")
    sys.exit(1)

import psycopg2

Q = {
    "users.bonus_days": """
        SELECT a.attname || ' :: ' || format_type(a.atttypid, a.atttypmod)
               || ' notnull=' || a.attnotnull
               || ' default=' || COALESCE(pg_get_expr(d.adbin, d.adrelid), '—')
          FROM pg_attribute a
          LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
         WHERE a.attrelid = 'public.users'::regclass
           AND a.attname = 'bonus_days' AND NOT a.attisdropped
    """,
    "referrals (to_regclass)": "SELECT to_regclass('public.referrals')::text",
    "referrals columns": """
        SELECT a.attname || ' :: ' || format_type(a.atttypid, a.atttypmod)
          FROM pg_attribute a
         WHERE a.attrelid = to_regclass('public.referrals')
           AND a.attnum > 0 AND NOT a.attisdropped
         ORDER BY a.attnum
    """,
    "referrals constraints": """
        SELECT conname || ' => ' || pg_get_constraintdef(oid)
          FROM pg_constraint WHERE conrelid = to_regclass('public.referrals')
         ORDER BY conname
    """,
    "user_state_size_limit": """
        SELECT pg_get_constraintdef(oid)
          FROM pg_constraint WHERE conname = 'user_state_size_limit'
    """,
    "users_bonus_days_non_negative": """
        SELECT pg_get_constraintdef(oid)
          FROM pg_constraint WHERE conname = 'users_bonus_days_non_negative'
    """,
    "idx_referrals_referrer": "SELECT to_regclass('public.idx_referrals_referrer')::text",
}


def run(sql: str):
    last = None
    for attempt in range(3):
        conn = None
        try:
            conn = psycopg2.connect(url, connect_timeout=25)
            conn.autocommit = True
            with conn.cursor() as cur:
                cur.execute("SET statement_timeout = '20s'")
                cur.execute(sql)
                return cur.fetchall()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.5)
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:  # noqa: BLE001
                    pass
    raise last  # type: ignore[misc]


for name, sql in Q.items():
    try:
        rows = run(sql)
    except Exception as e:  # noqa: BLE001
        print(f"{name}: ERROR {type(e).__name__}: {str(e).splitlines()[0][:150]}")
        continue
    if not rows:
        print(f"{name}: НЕТ (0 строк)")
    elif len(rows) == 1 and len(rows[0]) == 1:
        print(f"{name}: {rows[0][0]}")
    else:
        print(f"{name}:")
        for r in rows:
            print("   ", r[0])
