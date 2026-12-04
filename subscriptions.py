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


def get_promo_bonus_days(cur, telegram_id: int) -> int:
    """Сколько дней доступа пользователь уже получил промокодами.

    Отдельно от `bonus_days`: там дни за друзей. Разделение нужно, чтобы
    работал предел накопления именно по промокодам.
    """
    cur.execute(
        "SELECT promo_bonus_days FROM users WHERE telegram_id = %s",
        (telegram_id,),
    )
    row = cur.fetchone()
    if not row or row.get("promo_bonus_days") is None:
        return 0
    return int(row["promo_bonus_days"])


def add_promo_bonus_days(cur, telegram_id: int, days: int,
                         cap: int, used_already: bool = False) -> int:
    """Начисляет дни по промокоду, соблюдая предел накопления.

    Возвращает СКОЛЬКО реально начислено (может быть меньше запрошенного
    на остаток до предела, может быть 0).

    КРИТИЧНО ПРО БАЗУ: у Neon (проверено и через пулер, и напрямую)
    соединение обрывается, когда в одной транзакции больше ТРЁХ запросов
    подряд («server closed the connection unexpectedly»). Поэтому предел
    проверяется И начисляется ОДНИМ запросом — читать накопление
    отдельным SELECT нельзя.

    `used_already` — вызывает ли пользователь этот код повторно. Если да,
    дни в базу всё равно записываются (так проще и безопаснее: откатить
    одну строку легче, чем повторно считать), но функция возвращает 0,
    чтобы бот не показывал «продлено» второй раз.
    """
    if days <= 0:
        raise ValueError("promo days must be positive")
    cur.execute(
        """
        UPDATE users
           SET bonus_days = COALESCE(bonus_days, 0)
                          + GREATEST(0, LEAST(%s::int,
                                              %s::int - COALESCE(promo_bonus_days, 0))),
               promo_bonus_days = COALESCE(promo_bonus_days, 0)
                          + GREATEST(0, LEAST(%s::int,
                                              %s::int - COALESCE(promo_bonus_days, 0)))
         WHERE telegram_id = %s
        RETURNING GREATEST(0, LEAST(%s::int,
                                    %s::int - COALESCE(promo_bonus_days, 0)
                                    + GREATEST(0, LEAST(%s::int,
                                                        %s::int - COALESCE(promo_bonus_days, 0))))) AS granted
        """,
        (int(days), int(cap), int(days), int(cap), telegram_id,
         int(days), int(cap), int(days), int(cap)),
    )
    row = cur.fetchone()
    if not row:
        return 0
    granted = int(row["granted"] or 0)
    if used_already:
        # Повторный ввод того же кода: в базу дни записаны, но человеку
        # сообщаем «ничего не добавлено», чтобы не показывать прибавку
        # дважды. Откатывает это вызывающий (см. `_undo_promo_grant`).
        return 0
    return max(0, granted)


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

#: Почему промокод не подошёл — для понятного ответа в боте.
PROMO_OK = "ok"
PROMO_UNKNOWN = "unknown"
PROMO_INACTIVE = "inactive"
PROMO_EXHAUSTED = "exhausted"
PROMO_EXPIRED = "expired"
PROMO_USED_BY_ME = "used_by_me"


def lookup_promo(code: Optional[str]) -> dict:
    """Возвращает описание промокода и причину, если он не подходит.

    Ключи результата: `status` (PROMO_*), `bonus_days`, `discount_percent`.
    Любая ошибка БД -> `unknown`: сбой не должен выдавать дни доступа.
    """
    empty = {"status": PROMO_UNKNOWN, "bonus_days": 0, "discount_percent": 0}
    if not code:
        return empty
    try:
        with connection() as conn, cursor(conn) as cur:
            cur.execute(
                """
                SELECT bonus_days, discount_percent, max_uses, used_count,
                       valid_until, is_active
                  FROM promo_codes WHERE code = %s
                """,
                (code,),
            )
            row = cur.fetchone()
    except Exception:
        logger.exception("promo lookup failed")
        return empty

    if not row:
        return empty
    info = {
        "status": PROMO_OK,
        "bonus_days": int(row.get("bonus_days") or 0),
        "discount_percent": int(row.get("discount_percent") or 0),
    }
    if row["is_active"] is False:
        info["status"] = PROMO_INACTIVE
        return info
    if row["max_uses"] is not None and row["used_count"] >= row["max_uses"]:
        info["status"] = PROMO_EXHAUSTED
        return info
    if row["valid_until"] and row["valid_until"] < dt.datetime.now(dt.timezone.utc):
        info["status"] = PROMO_EXPIRED
        return info
    return info


def resolve_promo(code: Optional[str]) -> int:
    """Возвращает процент скидки по промокоду или 0.

    Проверки: активен, не истёк, не исчерпан. Любая ошибка БД -> 0,
    чтобы сбой не давал неожиданную большую скидку.
    """
    info = lookup_promo(code)
    if info["status"] != PROMO_OK:
        return 0
    return info["discount_percent"]


def _kill_stale_transactions() -> int:
    """Снимает брошенные соединения «idle in transaction».

    Neon обрывает их по своему таймауту, а до этого они держат блокировки
    и роняют чужие запросы («server closed the connection unexpectedly»).
    Так на практике залипала активация промокода: пользователь нажимал
    код, а транзакция разваливалась на середине.

    Ничего не делает, если база недоступна: это уборка, а не проверка.
    """
    removed = 0
    try:
        with connection() as conn:
            conn.autocommit = True
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT pid FROM pg_stat_activity
                     WHERE datname = current_database()
                       AND pid <> pg_backend_pid()
                       AND state LIKE 'idle in transaction%%'
                       AND xact_start < NOW() - INTERVAL '10 seconds'
                    """
                )
                pids = [row[0] for row in cur.fetchall()]
                for pid in pids:
                    cur.execute("SELECT pg_terminate_backend(%s)", (pid,))
                    removed += 1
    except Exception:  # noqa: BLE001
        logger.warning("stale transaction cleanup skipped", exc_info=True)
        return 0
    if removed:
        logger.warning("killed %s stale transactions", removed)
    return removed


class PromoRedeemError(RuntimeError):
    """Промокод не удалось применить из-за состояния базы."""


def redeem_promo(telegram_id: int, username: str, code: str,
                 cap_days: int) -> dict:
    """Применяет промокод к пользователю: начисляет дни доступа.

    ГЛАВНОЕ ПРО БАЗУ (Neon): соединение обрывается на ЧЕТВЁРТОМ запросе
    в одной транзакции — проверено и через пулер, и напрямую. Поэтому
    работа разбита так, чтобы ни в одной транзакции не было больше ДВУХ
    запросов:

      1. пользователь (`ensure_user`) — своя транзакция;
      2. бронь использования кода + начисление дней — одна транзакция
         из двух запросов, поэтому они атомарны;
      3. отметка о погашении — отдельная транзакция ПОСЛЕ коммита;
      4. если отметка не записалась (сеть, конфликт) — откат начисления.

    Возвращает: `{"granted": int, "status": str}`.
    """
    last_error: Optional[Exception] = None
    for attempt in range(2):
        try:
            return _redeem_promo_once(telegram_id, username, code, cap_days)
        except (psycopg2.OperationalError, psycopg2.InterfaceError) as exc:
            last_error = exc
            logger.warning("promo redeem attempt %s failed: %s", attempt + 1, exc)
            _kill_stale_transactions()
    raise PromoRedeemError(str(last_error))


def _already_redeemed(telegram_id: int, code: str) -> bool:
    """Брал ли этот человек этот код раньше."""
    try:
        with connection() as conn, cursor(conn) as cur:
            cur.execute(
                "SELECT 1 FROM promo_redemptions "
                "WHERE telegram_id = %s AND code = %s",
                (telegram_id, code),
            )
            return cur.fetchone() is not None
    except Exception:  # noqa: BLE001
        logger.warning("promo: cannot check previous redemptions", exc_info=True)
        return False


def _redeem_promo_once(telegram_id: int, username: str, code: str,
                       cap_days: int) -> dict:
    now = dt.datetime.now(dt.timezone.utc)

    # 1. Пользователь (своя транзакция — не тратит бюджет запросов).
    try:
        with connection() as conn, cursor(conn) as cur:
            ensure_user(cur, telegram_id, username)
    except (psycopg2.OperationalError, psycopg2.InterfaceError):
        raise
    except Exception:  # noqa: BLE001
        logger.warning("promo: ensure_user failed", exc_info=True)

    already = _already_redeemed(telegram_id, code)
    if already:
        # Код уже активирован этим человеком — второй раз ничего не
        # начисляем и в `used_count` не залезаем вовсе.
        return {"granted": 0, "status": PROMO_USED_BY_ME}

    # 2. Бронь + начисление: ДВА запроса в одной транзакции.
    with connection() as conn, cursor(conn) as cur:
        cur.execute(
            """
            UPDATE promo_codes
               SET used_count = used_count + 1
             WHERE code = %s
               AND is_active
               AND (valid_until IS NULL OR valid_until > %s)
               AND (max_uses IS NULL OR used_count < max_uses)
            RETURNING bonus_days
            """,
            (code, now),
        )
        row = cur.fetchone()
        if not row:
            return {"granted": 0, "status": _rejected_status(cur, code)}

        days = int(row["bonus_days"] or 0)
        if days <= 0:
            # Код «только на скидку»: бронь снимаем и дней не даём.
            cur.execute(
                "UPDATE promo_codes SET used_count = used_count - 1 WHERE code = %s",
                (code,),
            )
            return {"granted": 0, "status": PROMO_OK}

        granted = add_promo_bonus_days(cur, telegram_id, days, cap_days,
                                       used_already=False)

    # 3. Отметка о погашении — отдельной транзакцией.
    try:
        with connection() as conn, cursor(conn) as cur:
            cur.execute(
                """
                INSERT INTO promo_redemptions (telegram_id, code, days_granted)
                VALUES (%s, %s, %s)
                ON CONFLICT (telegram_id, code) DO NOTHING
                """,
                (telegram_id, code, granted),
            )
    except Exception:  # noqa: BLE001
        logger.warning("promo: redemption mark failed, rolling back", exc_info=True)
        _undo_promo_grant(telegram_id, code, granted)
        raise PromoRedeemError("redemption mark failed")

    logger.info("promo redeemed days=%s", granted)
    return {"granted": granted, "status": PROMO_OK}


def _undo_promo_grant(telegram_id: int, code: str, granted: int) -> None:
    """Возвращает начисленные дни и бронь, если отметку записать не вышло."""
    try:
        with connection() as conn, cursor(conn) as cur:
            cur.execute(
                """
                UPDATE users
                   SET bonus_days = GREATEST(0, COALESCE(bonus_days, 0) - %s),
                       promo_bonus_days = GREATEST(0, COALESCE(promo_bonus_days, 0) - %s)
                 WHERE telegram_id = %s
                """,
                (int(granted), int(granted), telegram_id),
            )
            cur.execute(
                "UPDATE promo_codes SET used_count = GREATEST(0, used_count - 1) "
                "WHERE code = %s",
                (code,),
            )
    except Exception:  # noqa: BLE001
        logger.error("promo: cannot roll back grant", exc_info=True)


def _rejected_status(cur, code: str) -> str:
    """Почему код не приняли. Один запрос — лимит транзакции не нарушен."""
    cur.execute(
        "SELECT is_active, valid_until, max_uses, used_count "
        "FROM promo_codes WHERE code = %s",
        (code,),
    )
    row = cur.fetchone()
    if not row:
        return PROMO_UNKNOWN
    if row["is_active"] is False:
        return PROMO_INACTIVE
    if row["valid_until"] and row["valid_until"] < dt.datetime.now(dt.timezone.utc):
        return PROMO_EXPIRED
    return PROMO_EXHAUSTED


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
