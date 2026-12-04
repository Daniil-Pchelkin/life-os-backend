"""Сквозная проверка промокодов на живой базе.

Проверяет то, что заглушки проверить не могут: реальный SQL в
`subscriptions.redeem_promo` работает на PostgreSQL.

Запускать вручную (ходит в базу), в общий прогон НЕ включено.
Создаёт временного пользователя, промокод, начисляет дни, проверяет
результат и удаляет за собой всё созданное.
"""
from __future__ import annotations

import random
import string

import envload

envload.load_env()

import access  # noqa: E402
import subscriptions  # noqa: E402

TG = 777000000 + random.randint(1, 999)
CODE = "CHECK_TEST_" + "".join(random.choice(string.ascii_uppercase) for _ in range(6))
problems: list[str] = []


def kill_stale_backends() -> int:
    """Снимает брошенные соединения «idle in transaction».

    Из-за сетевого обрыва python может умереть, не закрыв транзакцию.
    Такой backend держит блокировки и роняет все следующие запросы
    («server closed the connection unexpectedly»). Перед проверкой
    снимаем их, иначе результат — лотерея.
    """
    killed = 0
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute(
            """
            SELECT pid FROM pg_stat_activity
             WHERE datname = current_database()
               AND pid <> pg_backend_pid()
               AND state LIKE 'idle in transaction%%'
            """
        )
        pids = [row["pid"] for row in cur.fetchall()]
    for pid in pids:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            cur.execute("SELECT pg_terminate_backend(%s)", (pid,))
        killed += 1
    return killed


def check(name: str, ok: bool, detail: str = "") -> None:
    print(("  OK   " if ok else "  FAIL ") + name + (f" — {detail}" if detail else ""))
    if not ok:
        problems.append(name)


def q(sql, params=()):
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute(sql, params)
        return [dict(r) for r in cur.fetchall()]


killed = kill_stale_backends()
print(f"Снято брошенных транзакций: {killed}")
print(f"Временный пользователь {TG}, код {CODE}")

with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
    cur.execute(
        """
        INSERT INTO promo_codes (code, bonus_days, discount_percent, is_active, max_uses)
        VALUES (%s, 10, 0, TRUE, NULL)
        """,
        (CODE,),
    )

try:
    before = access.check_access(TG).as_dict()
    check("до кода доступа нет", not before["allowed"], str(before["reason"]))

    info = subscriptions.lookup_promo(CODE)
    check("код найден", info["status"] == subscriptions.PROMO_OK, str(info))
    check("код даёт 10 дней", info["bonus_days"] == 10, str(info["bonus_days"]))

    result = subscriptions.redeem_promo(TG, "check_tmp", CODE,
                                        access.PROMO_MAX_GRANT_DAYS)
    check("начислено 10 дней", result["granted"] == 10, str(result))

    after = access.check_access(TG)
    check("доступ открыт", after.allowed, str(after.reason))
    check("осталось 10 дней", after.days_left == 10, str(after.days_left))
    check("показана дата окончания",
          bool(access.access_until_text(after)), str(access.access_until_text(after)))

    repeat = subscriptions.redeem_promo(TG, "check_tmp", CODE,
                                        access.PROMO_MAX_GRANT_DAYS)
    check("повторный ввод не даёт дней",
          repeat["granted"] == 0
          and repeat["status"] == subscriptions.PROMO_USED_BY_ME, str(repeat))

    row = q("SELECT used_count FROM promo_codes WHERE code = %s", (CODE,))
    check("использование учтено", row and row[0]["used_count"] == 1, str(row))
finally:
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute("DELETE FROM promo_redemptions WHERE telegram_id = %s", (TG,))
        cur.execute("DELETE FROM promo_codes WHERE code = %s", (CODE,))
        cur.execute("DELETE FROM users WHERE telegram_id = %s", (TG,))
    print("временные данные удалены")

print()
if problems:
    print("ИТОГ: ОШИБКИ:", ", ".join(problems))
    raise SystemExit(1)
print("ИТОГ: ПРОМОКОДЫ РАБОТАЮТ")
