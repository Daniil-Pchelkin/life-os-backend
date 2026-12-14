import io, time, psycopg2
env = {}
for line in io.open(".env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        k, v = line.split("=", 1)
        env[k] = v
url = env["DATABASE_URL"].replace("-pooler","")
test_id = 900000004
for attempt in range(3):
    try:
        conn = psycopg2.connect(url, connect_timeout=15, sslmode="require",
                                keepalives=1, keepalives_idle=20,
                                options="-c statement_timeout=10000")
        conn.autocommit = True
        cur = conn.cursor()
        cur.execute("INSERT INTO users (telegram_id, username) VALUES (%s,'pc') ON CONFLICT DO NOTHING", (test_id,))
        cur.execute("""INSERT INTO subscriptions (telegram_id, plan_id, started_at, expires_at, is_active, updated_at)
                       VALUES (%s,'m12',NOW(),NOW()+INTERVAL '200 years',TRUE,NOW())
                       ON CONFLICT (telegram_id) DO UPDATE SET plan_id='m12',
                         expires_at=GREATEST(subscriptions.expires_at,NOW()+INTERVAL '200 years'),
                         is_active=TRUE, updated_at=NOW()""", (test_id,))
        cur.execute("SELECT plan_id, expires_at > NOW() + INTERVAL '10 years' FROM subscriptions WHERE telegram_id=%s", (test_id,))
        print("sub ok:", cur.fetchone())
        cur.execute("DELETE FROM subscriptions WHERE telegram_id=%s", (test_id,))
        cur.execute("DELETE FROM users WHERE telegram_id=%s", (test_id,))
        cur.close(); conn.close()
        print("cleaned")
        break
    except Exception as e:
        print("attempt", attempt, type(e).__name__, str(e)[:80])
        time.sleep(2)
