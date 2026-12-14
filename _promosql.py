import io, psycopg2
env = {}
for line in io.open(".env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        k, v = line.split("=", 1)
        env[k] = v
conn = psycopg2.connect(env["DATABASE_URL"].replace("-pooler",""), connect_timeout=20, sslmode="require")
conn.autocommit = False
cur = conn.cursor()
test_id = 900000003
cur.execute("""INSERT INTO users (telegram_id, username) VALUES (%s, 'promo_check')
               ON CONFLICT (telegram_id) DO NOTHING""", (test_id,))
cur.execute("""UPDATE promo_codes SET used_count = used_count + 1
                WHERE code='SYNAPSE3' AND is_active
                  AND (max_uses IS NULL OR used_count < max_uses)
                RETURNING bonus_days, lifetime""")
print("returning:", cur.fetchone())
cur.execute("""INSERT INTO subscriptions (telegram_id, plan_id, started_at, expires_at, is_active, updated_at)
               VALUES (%s, 'm12', NOW(), NOW() + INTERVAL '200 years', TRUE, NOW())
               ON CONFLICT (telegram_id) DO UPDATE
                  SET plan_id='m12',
                      expires_at=GREATEST(subscriptions.expires_at, NOW() + INTERVAL '200 years'),
                      is_active=TRUE, updated_at=NOW()""", (test_id,))
cur.execute("SELECT plan_id, expires_at, is_active FROM subscriptions WHERE telegram_id=%s", (test_id,))
print("sub:", cur.fetchone())
conn.rollback()
print("rolled back")
cur.close(); conn.close()
