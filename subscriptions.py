"""Хранилище подписок и платежей в PostgreSQL.

Общее для бота и API: бот создаёт заказ и подтверждает оплату,
API проверяет доступ к премиум-контенту.

Ключевые инварианты безопасности
================================
1. Цена и срок берутся из `payments` (запись создана ДО оплаты), а не из
   данных, пришедших от Telegram в successful_payment.
2. `payload` уникален — повторное событие об оплате не начислит срок дважды.
3. Всё изменение подписки — в одной транзакции с `FOR UPDATE`, поэтому
   два одновременных платежа не потеряют один из сроков.
"""

from __future__ import annotations

import datetime as dt
import logging
import os
from contextlib import contextmanager
from typing import Iterator, Optional, Tuple

import psycopg2
from psycopg2.extras import RealDictCursor

import envload
import payments

logger = logging.getLogger("axiom.subscriptions")


class StorageError(RuntimeError):
    """БД недоступна или не настроена."""


def _database_url() -> str:
    """Читает DATABASE_URL КАЖДЫЙ раз, а не при импорте.

    Раньше здесь было `DATABASE_URL = os.getenv(...)` на уровне модуля.
    Но модуль импортируется раньше, чем вызывается `envload.load_env()`,
    поэтому значение из `.env` не подхватывалось — бот считал, что база
    не настроена, хотя строка подключения была. Именно из-за этого
    бот писал «Статус подписки временно недоступен».
    """
    return (os.getenv("DATABASE_URL") or "").strip()


def has_database() -> bool:
    """Настроена ли база. Используется вместо проверки пустого модульного атрибута."""
    return bool(_database_url())


@contextmanager
def connection() -> Iterator["psycopg2.extensions.connection"]:
    url = _database_url()
    if not url:
        raise StorageError("DATABASE_URL is not configured")
    conn = envload.db_connect(url, connect_timeout=20)
    try:
        yield conn
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


@contextmanager
def cursor(conn) -> Iterator["psycopg2.extras.RealDictCursor"]:
    cur = conn.cursor(cursor_factory=RealDictCursor)
    try:
        yield cur
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        cur.close()


# ---------------------------------------------------------------------------
# Пользователи
# ---------------------------------------------------------------------------

def ensure_user(cur, telegram_id: int, username: str) -> None:
    """Создаёт запись пользователя, если её нет.

    Обратите внимание: при конфликте НЕ перезаписываем username на пустую
    строку (иначе бот затрёт имя, заданное в Mini App).
    """
    safe = (username or "").strip()[:64] or f"OPERATOR_{telegram_id}"
    cur.execute(
        """
        INSERT INTO users (telegram_id, username) VALUES (%s, %s)
        ON CONFLICT (telegram_id) DO UPDATE
            SET username = CASE
                    WHEN users.username IS NULL OR users.username = '' THEN EXCLUDED.username
                    ELSE users.username
                END
        """,
        (telegram_id, safe),
    )


# ---------------------------------------------------------------------------
# Заказы
# ---------------------------------------------------------------------------

def create_pending_payment(telegram_id: int, username: str, plan_id: str,
                           amount_stars: int) -> str:
    """Создаёт заказ ДО показа инвойса. Возвращает payload.

    Именно эта запись — источник истины о том, что человек покупает:
    на этапе оплаты мы сверяемся с ней, а не с данными из инвойса.
    """
    plan = payments.get_plan(plan_id)
    if plan is None:
        raise ValueError("unknown plan")
    if not isinstance(amount_stars, int) or amount_stars <= 0:
        raise ValueError("invalid amount")

    payload = payments.build_payload(telegram_id, plan.plan_id)
    with connection() as conn, cursor(conn) as cur:
        ensure_user(cur, telegram_id, username)
        cur.execute(
            """
            INSERT INTO payments (telegram_id, plan_id, payload, amount_stars, currency, status)
            VALUES (%s, %s, %s, %s, 'XTR', 'pending')
            """,
            (telegram_id, plan.plan_id, payload, amount_stars),
        )
    logger.info("created pending payment plan=%s stars=%s", plan.plan_id, amount_stars)
    return payload


def get_pending_payment(payload: str) -> Optional[dict]:
    with connection() as conn, cursor(conn) as cur:
        cur.execute(
            "SELECT * FROM payments WHERE payload = %s", (payload,)
        )
        return cur.fetchone()


def cancel_payment(payload: str) -> None:
    """Помечает заказ как отменённый, если пользователь отменил оплату."""
    with connection() as conn, cursor(conn) as cur:
        cur.execute(
            "UPDATE payments SET status = 'failed' WHERE payload = %s AND status = 'pending'",
            (payload,),
        )


def mark_paid_and_extend(payload: str, telegram_id: int,
                         charge_id: Optional[str],
                         provider_charge_id: Optional[str]) -> Optional[dt.datetime]:
    """Подтверждает оплату и продлевает подписку. Идемпотентно.

    Возвращает новую дату окончания, либо None если платёж уже был обработан
    (повторное событие) — тогда срок повторно НЕ начисляется.
    """
    now = dt.datetime.now(dt.timezone.utc)
    with connection() as conn, cursor(conn) as cur:
        # Блокируем строку заказа: два параллельных подтверждения не пройдут.
        cur.execute("SELECT * FROM payments WHERE payload = %s FOR UPDATE", (payload,))
        pay = cur.fetchone()
        if pay is None:
            logger.warning("payment payload not found")
            return None
        if pay["status"] == "paid":
            logger.info("duplicate successful_payment ignored")
            return None
        if pay["status"] != "pending":
            # отменённый/неудачный заказ НЕЛЬЗЯ активировать, даже если
            # событие об оплате пришло (например, запоздавший вебхук).
            logger.error("refusing to activate payment with status=%s", pay["status"])
            return None
        if pay["telegram_id"] != telegram_id:
            # payload принадлежит другому пользователю — отказ без подробностей
            logger.error("payment payload owner mismatch: refusing")
            return None

        cur.execute(
            """
            UPDATE payments
               SET status = 'paid', paid_at = NOW(), charge_id = %s,
                   telegram_payment_charge_id = %s, provider_payment_charge_id = %s
             WHERE id = %s
            """,
            (charge_id, charge_id, provider_charge_id, pay["id"]),
        )

        plan_id = pay["plan_id"]
        plan = payments.get_plan(plan_id)
        months = plan.months if plan else 1

        cur.execute(
            "SELECT expires_at FROM subscriptions WHERE telegram_id = %s FOR UPDATE",
            (telegram_id,),
        )
        row = cur.fetchone()
        current_expiry = row["expires_at"] if row else None
        new_expiry = payments.extend_expiry(current_expiry, months, now=now)

        cur.execute(
            """
            INSERT INTO subscriptions (telegram_id, plan_id, started_at, expires_at, is_active, updated_at)
            VALUES (%s, %s, %s, %s, TRUE, NOW())
            ON CONFLICT (telegram_id) DO UPDATE
               SET plan_id = EXCLUDED.plan_id,
                   expires_at = EXCLUDED.expires_at,
                   is_active = TRUE,
                   updated_at = NOW()
            """,
            (telegram_id, plan_id, now, new_expiry),
        )
    logger.info("subscription extended until %s", new_expiry.date())
    return new_expiry


# ---------------------------------------------------------------------------
# Чтение статуса
# ---------------------------------------------------------------------------

def get_subscription(telegram_id: int) -> Optional[dict]:
    """Возвращает запись подписки с вычисленным полем `active`."""
    with connection() as conn, cursor(conn) as cur:
        cur.execute(
            "SELECT telegram_id, plan_id, expires_at, auto_renew, is_active "
            "FROM subscriptions WHERE telegram_id = %s",
            (telegram_id,),
        )
        row = cur.fetchone()
    if not row:
        return None
    row["active"] = bool(row["is_active"]) and payments.is_active(row["expires_at"])
    row["days_left"] = payments.days_left(row["expires_at"]) if row["active"] else 0
    return row


def user_has_access(telegram_id: int) -> bool:
    """Единая проверка доступа к платному контенту."""
    sub = get_subscription(telegram_id)
    return bool(sub and sub["active"])


# ---------------------------------------------------------------------------
# Бонусные дни (награды за приглашённых друзей)
#
# Храним не «сдвинутый trial_started_at», а отдельный счётчик bonus_days:
# иначе ломается логика «осталось дней пробного периода», а бонус нельзя
# было бы применить к оплаченной подписке.
# ---------------------------------------------------------------------------

def get_bonus_days(cur, telegram_id: int) -> int:
    """Читает бонусные дни пользователя.

    Принимает УЖЕ открытый курсор: вызывается внутри транзакции начисления,
    чтобы чтение и запись шли согласованно, без лишнего подключения.
    Возвращает 0, если пользователя нет.
    """
    cur.execute(
        "SELECT bonus_days FROM users WHERE telegram_id = %s",
        (telegram_id,),
    )
    row = cur.fetchone()
    if not row or row.get("bonus_days") is None:
        return 0
    return int(row["bonus_days"])


def add_bonus_days(cur, telegram_id: int, days: int) -> int:
    """Начисляет бонусные дни пользователю и возвращает их новый итог.

    Принимает УЖЕ открытый курсор: вызывающий сам решает, в какой
    транзакции это будет сделано. Отрицательное значение не прибавляется —
    «забрать» бонус через этот вызов нельзя.
    """
    if days <= 0:
        raise ValueError("bonus days must be positive")
    cur.execute(
        """
        UPDATE users
           SET bonus_days = COALESCE(bonus_days, 0) + %s
         WHERE telegram_id = %s
        RETURNING bonus_days
        """,
        (days, telegram_id),
    )
    row = cur.fetchone()
    return int(row["bonus_days"]) if row else 0


def subscription_status_line(telegram_id: int) -> str:
    """Текст статуса для бота. Без исключений наружу."""
    try:
        sub = get_subscription(telegram_id)
    except StorageError:
        return "Статус подписки временно недоступен."
    except Exception:
        logger.exception("failed to read subscription")
        return "Статус подписки временно недоступен."

    if not sub:
        return "Подписка не оформлена."
    if sub["active"]:
        until = sub["expires_at"].astimezone(dt.timezone.utc).strftime("%d.%m.%Y")
        plan = payments.get_plan(sub["plan_id"])
        title = plan.title if plan else sub["plan_id"]
        return f"Подписка активна до {until} (тариф: {title}). Осталось дней: {sub['days_left']}."
    return "Подписка истекла. Можно продлить в любое время."


# ---------------------------------------------------------------------------
# Промокоды
# ---------------------------------------------------------------------------

def resolve_promo(code: Optional[str]) -> int:
    """Возвращает процент скидки по промокоду или 0.

    Проверки: активен, не истёк, не исчерпан. Любая ошибка БД -> 0,
    чтобы сбой не давал неожиданную большую скидку.
    """
    if not code:
        return 0
    try:
        with connection() as conn, cursor(conn) as cur:
            cur.execute(
                """
                SELECT discount_percent, max_uses, used_count, valid_until, is_active
                  FROM promo_codes WHERE code = %s
                """,
                (code,),
            )
            row = cur.fetchone()
    except Exception:
        logger.exception("promo lookup failed")
        return 0

    if not row or not row["is_active"]:
        return 0
    if row["max_uses"] is not None and row["used_count"] >= row["max_uses"]:
        return 0
    if row["valid_until"] and row["valid_until"] < dt.datetime.now(dt.timezone.utc):
        return 0
    return int(row["discount_percent"])


def consume_promo(code: str) -> None:
    """Списывает одно использование промокода (атомарно)."""
    with connection() as conn, cursor(conn) as cur:
        cur.execute(
            """
            UPDATE promo_codes SET used_count = used_count + 1
             WHERE code = %s
               AND (max_uses IS NULL OR used_count < max_uses)
            """,
            (code,),
        )
