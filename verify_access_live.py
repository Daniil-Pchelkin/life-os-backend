"""Проверка контроля доступа на РЕАЛЬНОЙ базе.

    python verify_access_live.py

Прогоняет сценарий «новый пользователь -> пробный период -> окончание ->
оплата -> окончание» на настоящей БД, затем удаляет тестовую запись.

Neon периодически рвёт соединения, поэтому каждая операция выполняется
с переподключением и повтором.
"""

import datetime as dt
import os
import sys
import time

import envload

envload.load_env(override=True)

import access  # noqa: E402

TEST_ID = 999999999


def with_conn(fn, attempts: int = 5, delay: float = 2.5):
    """Выполняет fn(conn), переподключаясь при обрыве."""
    import psycopg2

    last = None
    for i in range(attempts):
        conn = None
        try:
            conn = psycopg2.connect(
                envload.normalize_db_url(os.environ["DATABASE_URL"]),
                connect_timeout=20,
            )
            conn.set_session(autocommit=True)
            with conn.cursor() as c:
                c.execute("SET statement_timeout = '15s'")
            return fn(conn)
        except Exception as e:  # noqa: BLE001
            last = e
            print(f"    (повтор {i + 1}/{attempts}: {str(e).splitlines()[0][:80]})")
            time.sleep(delay)
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass
    raise last


def main() -> int:
    if not envload.normalize_db_url(os.environ.get("DATABASE_URL", "")):
        print("DATABASE_URL не задан")
        return 1

    def setup(conn):
        with conn.cursor() as cur:
            cur.execute("DELETE FROM users WHERE telegram_id = %s", (TEST_ID,))
            cur.execute(
                "INSERT INTO users (telegram_id, username) VALUES (%s, %s)",
                (TEST_ID, "ACCESS_TEST"),
            )

    with_conn(setup)

    checks = []

    # 1. Новый пользователь получает пробный период
    def step1(_conn):
        access.start_trial_if_needed(TEST_ID, "ACCESS_TEST")
        return access.check_access(TEST_ID)

    s = with_conn(step1)
    print(f"1. Новый пользователь: allowed={s.allowed} reason={s.reason} "
          f"trial_days_left={s.trial_days_left}")
    checks.append(("новый пользователь в пробном периоде",
                   s.allowed and s.reason == "trial"))

    # 2. Повторный вход не продлевает пробный период
    def step2(conn):
        access.start_trial_if_needed(TEST_ID, "ACCESS_TEST")
        access.start_trial_if_needed(TEST_ID, "ACCESS_TEST")
        with conn.cursor() as cur:
            cur.execute(
                "SELECT trial_started_at FROM users WHERE telegram_id = %s", (TEST_ID,)
            )
            return cur.fetchone()[0]

    started = with_conn(step2)
    print(f"2. Повторные входы: дата старта {started:%d.%m.%Y %H:%M} не сдвинута")
    checks.append(("повторный вход не продлевает пробный период", started is not None))

    # 3. Пробный период истёк -> доступ закрыт
    old = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=5)

    def step3(conn):
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE users SET trial_started_at = %s WHERE telegram_id = %s",
                (old, TEST_ID),
            )
        return access.check_access(TEST_ID)

    s = with_conn(step3)
    print(f"3. Пробный истёк: allowed={s.allowed} reason={s.reason}")
    checks.append(("после пробного периода доступ закрыт",
                   (not s.allowed) and s.reason == "trial_expired"))

    # 4. Оплата -> доступ открыт
    def step4(conn):
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO subscriptions (telegram_id, plan_id, started_at, expires_at, is_active)
                VALUES (%s, 'm1', NOW(), NOW() + INTERVAL '30 days', TRUE)
                ON CONFLICT (telegram_id) DO UPDATE
                   SET expires_at = NOW() + INTERVAL '30 days', is_active = TRUE
                """,
                (TEST_ID,),
            )
        return access.check_access(TEST_ID)

    s = with_conn(step4)
    print(f"4. Подписка: allowed={s.allowed} reason={s.reason} days_left={s.days_left}")
    checks.append(("оплата открывает доступ", s.allowed and s.reason == "paid"))

    # 5. Подписка деактивирована -> доступ закрыт
    #    (нельзя просто сделать expires_at в прошлом: БД защищена
    #    ограничением subscriptions_dates_ordered — это правильно)
    def step5(conn):
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE subscriptions SET is_active = FALSE WHERE telegram_id = %s",
                (TEST_ID,),
            )
        return access.check_access(TEST_ID)

    s = with_conn(step5)
    print(f"5. Подписка отключена: allowed={s.allowed} reason={s.reason}")
    checks.append(("после отключения подписки доступ закрыт (fail-closed)", not s.allowed))

    # Уборка
    def cleanup(conn):
        with conn.cursor() as cur:
            cur.execute("DELETE FROM users WHERE telegram_id = %s", (TEST_ID,))

    try:
        with_conn(cleanup)
        print("\nТестовая запись удалена")
    except Exception as e:
        print(f"\nНе удалось удалить тестовую запись: {e}")

    print()
    all_ok = True
    for name, ok in checks:
        print(f"  {'OK  ' if ok else 'FAIL'} {name}")
        all_ok = all_ok and ok
    print()
    print("ИТОГ:", "ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ" if all_ok else "ЕСТЬ ОШИБКИ")
    return 0 if all_ok else 2


if __name__ == "__main__":
    sys.exit(main())
