"""Применяет оставшиеся выражения схемы, печатая результат сразу.

Каждое выражение — в отдельном коротком подключении с `statement_timeout`,
поставленным ПОСЛЕ подключения (пулер Neon не принимает его в options).
Вывод сбрасывается немедленно, поэтому видно, на чём зависает.

    python apply_rest.py
"""

import sys
from pathlib import Path

import envload

envload.load_env(override=True)

import os  # noqa: E402

from apply_schema_helper import split_sql  # noqa: E402

SCHEMA = Path(__file__).parent / "schema.sql"
DELAY = 0.8


def main() -> int:
    url = envload.normalize_db_url(os.environ.get("DATABASE_URL", "").strip())
    if not url:
        print("DATABASE_URL не задан")
        return 1

    import psycopg2

    statements = split_sql(SCHEMA.read_text(encoding="utf-8-sig"))
    print(f"Выражений: {len(statements)}", flush=True)

    ok = skipped = failed = 0

    for i, stmt in enumerate(statements, 1):
        head = " ".join(stmt.split())[:66]
        conn = None
        try:
            conn = psycopg2.connect(url, connect_timeout=20)
            conn.autocommit = True
            cur = conn.cursor()
            cur.execute("SET statement_timeout = '15s'")
            cur.execute(stmt)
            print(f"  [{i:2}] OK   {head}", flush=True)
            ok += 1
        except Exception as e:
            first = str(e).splitlines()[0][:120]
            if "already exists" in first or "does not exist" in first:
                print(f"  [{i:2}] SKIP {head}", flush=True)
                skipped += 1
            else:
                print(f"  [{i:2}] FAIL {head}\n        {first}", flush=True)
                failed += 1
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass
        import time
        time.sleep(DELAY)

    print(f"\nИтог: OK={ok} SKIP={skipped} FAIL={failed}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
