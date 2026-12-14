import io, time, psycopg2
env = {}
for line in io.open(".env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        k, v = line.split("=", 1)
        env[k] = v
url = env["DATABASE_URL"].replace("-pooler","")
def run(sql, params=None, fetch=False):
    for i in range(4):
        try:
            c = psycopg2.connect(url, connect_timeout=15, sslmode="require", options="-c statement_timeout=8000")
            c.autocommit = True
            cur = c.cursor(); cur.execute(sql, params)
            out = cur.fetchall() if fetch else None
            cur.close(); c.close()
            return out
        except Exception as e:
            print("retry", type(e).__name__)
            time.sleep(1)
    return None
ids = (900000001, 900000002, 900000003, 900000004)
for i in ids:
    run("DELETE FROM promo_redemptions WHERE telegram_id=%s", (i,))
    run("DELETE FROM subscriptions WHERE telegram_id=%s", (i,))
    run("DELETE FROM users WHERE telegram_id=%s", (i,))
run("UPDATE promo_codes SET used_count=0 WHERE code='SYNAPSE3'")
print(run("SELECT code, max_uses, used_count, lifetime, is_active FROM promo_codes WHERE code='SYNAPSE3'", fetch=True))
print("left subs:", run("SELECT count(*) FROM subscriptions WHERE telegram_id IN (900000001,900000002,900000003,900000004)", fetch=True))
