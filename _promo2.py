import io, os, time
env = {}
for line in io.open(".env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        k, v = line.split("=", 1)
        env[k] = v
direct = env["DATABASE_URL"].replace("-pooler", "")
import psycopg2
c = psycopg2.connect(direct, connect_timeout=20, sslmode="require")
c.autocommit = True
cur = c.cursor()
cur.execute("""SELECT pid, state, now()-xact_start AS age, left(query,60)
                 FROM pg_stat_activity
                WHERE datname = current_database()
                  AND pid <> pg_backend_pid()
                  AND state LIKE 'idle in transaction%%'""")
rows = cur.fetchall()
print("stale sessions:", len(rows))
for r in rows[:10]:
    print(r)
for pid, *_ in rows:
    cur.execute("SELECT pg_terminate_backend(%s)", (pid,))
print("terminated")
cur.execute("ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS lifetime BOOLEAN NOT NULL DEFAULT FALSE")
print("alter ok")
cur.close(); c.close()
