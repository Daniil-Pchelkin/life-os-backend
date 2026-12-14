import io, os, time
env = {}
for line in io.open(".env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        k, v = line.split("=", 1)
        env[k] = v
url = env["DATABASE_URL"]
direct = url.replace("-pooler", "")
os.environ["DATABASE_URL"] = direct

import psycopg2
def connect(retries=4):
    last = None
    for _ in range(retries):
        try:
            c = psycopg2.connect(direct, connect_timeout=20, sslmode="require",
                                 options="-c statement_timeout=20000")
            c.autocommit = True
            return c
        except Exception as e:
            last = e; time.sleep(2)
    raise last

conn = connect()
cur = conn.cursor()
cur.execute("ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS lifetime BOOLEAN NOT NULL DEFAULT FALSE")
cur.execute("SELECT 1 FROM promo_codes WHERE code='SYNAPSE3'")
if cur.fetchone():
    cur.execute("""UPDATE promo_codes SET lifetime=TRUE, bonus_days=0, discount_percent=0,
                   max_uses=3, used_count=0, valid_until=NULL, is_active=TRUE
                   WHERE code='SYNAPSE3'""")
else:
    cur.execute("""INSERT INTO promo_codes
                   (code, bonus_days, discount_percent, max_uses, used_count,
                    valid_until, is_active, lifetime)
                   VALUES ('SYNAPSE3', 0, 0, 3, 0, NULL, TRUE, TRUE)""")
cur.execute("SELECT code, bonus_days, max_uses, used_count, lifetime, is_active FROM promo_codes WHERE code='SYNAPSE3'")
print("row:", cur.fetchone())
cur.close(); conn.close()
print("migrated")
