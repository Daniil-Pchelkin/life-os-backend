import io, os, time
env = {}
for line in io.open(".env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        k, v = line.split("=", 1)
        env[k] = v
os.environ["DATABASE_URL"] = env["DATABASE_URL"]
import subscriptions, access

def attempt(fn, tries=4):
    for i in range(tries):
        try:
            return fn()
        except Exception as e:
            print("retry", i, type(e).__name__)
            time.sleep(2)
    raise SystemExit("failed")

code = "SYNAPSE3"
def seed():
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute("SELECT 1 FROM promo_codes WHERE code=%s", (code,))
        if cur.fetchone():
            cur.execute("""UPDATE promo_codes SET lifetime=TRUE, bonus_days=0,
                           discount_percent=0, max_uses=3, used_count=0,
                           valid_until=NULL, is_active=TRUE WHERE code=%s""", (code,))
        else:
            cur.execute("""INSERT INTO promo_codes
                           (code, bonus_days, discount_percent, max_uses, used_count,
                            valid_until, is_active, lifetime)
                           VALUES (%s, 0, 0, 3, 0, NULL, TRUE, TRUE)""", (code,))
        cur.execute("SELECT code, max_uses, used_count, lifetime, is_active FROM promo_codes WHERE code=%s", (code,))
        print("row:", cur.fetchone())
attempt(seed)

print("lookup:", attempt(lambda: subscriptions.lookup_promo(code)))

test_id = 900000002
res = attempt(lambda: subscriptions.redeem_promo(test_id, "promo_test", code, access.PROMO_MAX_GRANT_DAYS))
print("redeem:", res)
sub = attempt(lambda: subscriptions.get_subscription(test_id))
print("sub active:", sub["active"], "days_left:", sub["days_left"], "plan:", sub["plan_id"])
st = attempt(lambda: access._check_access_uncached(test_id))
print("access:", st.allowed, st.reason)

def cleanup():
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute("DELETE FROM promo_redemptions WHERE telegram_id=%s", (test_id,))
        cur.execute("DELETE FROM subscriptions WHERE telegram_id=%s", (test_id,))
        cur.execute("DELETE FROM users WHERE telegram_id=%s", (test_id,))
        cur.execute("UPDATE promo_codes SET used_count=0 WHERE code=%s", (code,))
        cur.execute("SELECT used_count FROM promo_codes WHERE code=%s", (code,))
        print("used_count after cleanup:", cur.fetchone()[0])
attempt(cleanup)
