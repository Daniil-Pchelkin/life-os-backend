import io, os
for line in io.open(".env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        k, v = line.split("=", 1)
        os.environ[k] = v
import subscriptions, access

code = "SYNAPSE3"
with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
    subscriptions._ensure_promo_lifetime_column(cur)
    cur.execute("SELECT code FROM promo_codes WHERE code=%s", (code,))
    exists = cur.fetchone() is not None
    if exists:
        cur.execute("""UPDATE promo_codes SET lifetime=TRUE, bonus_days=0,
                       discount_percent=0, max_uses=3, used_count=0,
                       valid_until=NULL, is_active=TRUE WHERE code=%s""", (code,))
    else:
        cur.execute("""INSERT INTO promo_codes
                       (code, bonus_days, discount_percent, max_uses, used_count,
                        valid_until, is_active, lifetime)
                       VALUES (%s, 0, 0, 3, 0, NULL, TRUE, TRUE)""", (code,))
    conn.commit()
    cur.execute("SELECT code, bonus_days, max_uses, used_count, lifetime, is_active FROM promo_codes WHERE code=%s", (code,))
    print("row:", cur.fetchone())

test_id = 900000001
res = subscriptions.redeem_promo(test_id, "promo_test", code, access.PROMO_MAX_GRANT_DAYS)
print("redeem:", res)
sub = subscriptions.get_subscription(test_id)
print("sub:", dict(sub) if sub else None)
st = access._check_access_uncached(test_id)
print("access:", st.allowed, st.reason, st.days_left)

with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
    cur.execute("DELETE FROM promo_redemptions WHERE telegram_id=%s", (test_id,))
    cur.execute("DELETE FROM subscriptions WHERE telegram_id=%s", (test_id,))
    cur.execute("DELETE FROM users WHERE telegram_id=%s", (test_id,))
    cur.execute("UPDATE promo_codes SET used_count=0 WHERE code=%s", (code,))
    conn.commit()
    cur.execute("SELECT used_count FROM promo_codes WHERE code=%s", (code,))
    print("used_count after cleanup:", cur.fetchone())
