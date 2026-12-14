import io, psycopg2
env = {}
for line in io.open(".env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        k, v = line.split("=", 1)
        env[k] = v
conn = psycopg2.connect(env["DATABASE_URL"].replace("-pooler",""), connect_timeout=20,
                        sslmode="require", options="-c statement_timeout=15000")
conn.autocommit = True
cur = conn.cursor()
cur.execute("""INSERT INTO promo_codes (code, bonus_days, discount_percent, max_uses,
                used_count, valid_until, is_active, lifetime)
               VALUES ('SYNAPSE3', 0, 0, 3, 0, NULL, TRUE, TRUE)
               ON CONFLICT (code) DO UPDATE SET lifetime=TRUE, bonus_days=0,
                 discount_percent=0, max_uses=3, used_count=0, valid_until=NULL,
                 is_active=TRUE""")
cur.execute("SELECT code, max_uses, used_count, lifetime, is_active FROM promo_codes WHERE code='SYNAPSE3'")
print("row:", cur.fetchone())
cur.close(); conn.close()
