"""Хранилище подписок и заказов СБП в PostgreSQL.

Общее для бота и API: бот создаёт заказ и подтверждает оплату,
API проверяет доступ к премиум-контенту.

Ключевые инварианты безопасности
================================
1. Цена и срок берутся из каталога `payments` и записываются в заказ
   ДО оплаты, а не из данных, пришедших от платёжной системы.
2. `sbp_orders.token` уникален, `payment_id` уникален — повторное
   подтверждение не начислит срок дважды (условный UPDATE).
3. Всё изменение подписки — в одной транзакции, поэтому два
   одновременных платежа не потеряют один из сроков.
"""

from __future__ import annotations

import datetime as dt
import logging
import os
import threading
import time
from contextlib import contextmanager
from typing import Iterator, Optional, Tuple

import psycopg2
from psycopg2.extras import RealDictCursor

import envload
import payments
import sbp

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


# Пул переиспользует соединения между запросами: поднятие нового TCP+TLS
# соединения к внешней базе занимает 1-2 секунды, а API делает по 2-3 запроса
# на вызов. Без пула каждый экран приложения ждал эти секунды.
_POOL_LOCK = threading.Lock()
_CONNECTION_POOL = None
_POOL_URL = ""

#: Если база недоступна, ThreadedConnectionPool(minconn) пытается открыть
#: minconn соединений и падает — по connect_timeout на каждое. Без паузы
#: каждый запрос повторял бы эту попытку и занимал бы воркеры threadpool
#: на десятки секунд. Запоминаем провал и 5 секунд отвечаем сразу.
_POOL_FAILED_AT = 0.0
_POOL_FAILED_URL = ""
_POOL_RETRY_COOLDOWN_SEC = 5.0

#: Neon (как и любой managed Postgres за прокси) закрывает простаивающие
#: соединения со своей стороны. После этого psycopg2 видит «полуживой»
#: сокет: `SELECT 1` иногда проходит, а следующий запрос падает с
#: OperationalError. Поэтому:
#:   * pre-ping — дешёвый SELECT 1 после getconn (ниже в _acquire);
#:   * recycle — соединение старше 240 секунд пересоздаётся, чтобы не
#:     дожить до серверного idle timeout (обычно 300 с у Neon).
_POOL_MINCONN = 1
_POOL_MAXCONN = 15
_CONN_MAX_AGE_SEC = 240.0

#: Время «рождения» соединения (monotonic). Ключ — id(conn): psycopg2-объекты
#: не гарантированно поддерживают weakref, а запись удаляется при закрытии.
_CONN_AGE_LOCK = threading.Lock()
_CONN_ISSUED_AT = {}

#: Диагностика пула для /health: видно, реально ли переиспользуются
#: соединения или каждый запрос падает в запасной путь.
POOL_STATS = {
    "created": 0,
    "pool_hits": 0,
    "fallbacks": 0,
    "recycled": 0,
    "ping_failures": 0,
    "last_error": "",
}


def _mark_conn(conn) -> None:
    with _CONN_AGE_LOCK:
        _CONN_ISSUED_AT[id(conn)] = time.monotonic()


def _conn_age(conn) -> Optional[float]:
    with _CONN_AGE_LOCK:
        born = _CONN_ISSUED_AT.get(id(conn))
    if born is None:
        return None
    return time.monotonic() - born


def _forget_conn(conn) -> None:
    with _CONN_AGE_LOCK:
        _CONN_ISSUED_AT.pop(id(conn), None)


def _get_pool(url: str):
    global _CONNECTION_POOL, _POOL_URL, _POOL_FAILED_AT, _POOL_FAILED_URL
    with _POOL_LOCK:
        if _CONNECTION_POOL is None or _POOL_URL != url:
            if (
                _POOL_FAILED_URL == url
                and time.monotonic() - _POOL_FAILED_AT < _POOL_RETRY_COOLDOWN_SEC
            ):
                raise StorageError("пул недоступен: недавняя неудача подключения")
            from psycopg2.pool import ThreadedConnectionPool

            old_pool = _CONNECTION_POOL
            if old_pool is not None:
                # Сменился DATABASE_URL — старые сокеты к другой базе не нужны.
                try:
                    old_pool.closeall()
                except Exception:  # noqa: BLE001 — закрытие не должно мешать
                    pass
                with _CONN_AGE_LOCK:
                    _CONN_ISSUED_AT.clear()
            try:
                _CONNECTION_POOL = ThreadedConnectionPool(
                    _POOL_MINCONN,
                    _POOL_MAXCONN,
                    envload.normalize_db_url(url),
                    connect_timeout=10,
                    options="-c statement_timeout=30000",
                    keepalives=1,
                    keepalives_idle=30,
                    keepalives_interval=10,
                    keepalives_count=5,
                )
            except Exception:
                _POOL_FAILED_AT = time.monotonic()
                _POOL_FAILED_URL = url
                raise
            _POOL_URL = url
            _POOL_FAILED_AT = 0.0
            _POOL_FAILED_URL = ""
            POOL_STATS["created"] += 1
        return _CONNECTION_POOL


def _acquire(pool):
    """Берёт живое соединение: idle-коннекты Neon/Postgres иногда рвёт.

    Это аналог SQLAlchemy pool_pre_ping + pool_recycle.
    """
    last_exc = None
    for _ in range(3):
        conn = None
        try:
            conn = pool.getconn()
            if getattr(conn, "closed", 0):
                _forget_conn(conn)
                pool.putconn(conn, close=True)
                continue
            age = _conn_age(conn)
            if age is None:
                _mark_conn(conn)
            elif age > _CONN_MAX_AGE_SEC:
                # recycle: не даём соединению дожить до серверного idle timeout.
                POOL_STATS["recycled"] += 1
                _forget_conn(conn)
                pool.putconn(conn, close=True)
                continue
            cur = conn.cursor()
            cur.execute("SELECT 1")
            cur.fetchone()
            cur.close()
            conn.rollback()
            if getattr(conn, "closed", 0) or getattr(
                conn, "status", 0
            ) != psycopg2.extensions.STATUS_READY:
                raise psycopg2.OperationalError("соединение не готово после ping")
            return conn
        except Exception as exc:
            last_exc = exc
            if isinstance(exc, (psycopg2.OperationalError, psycopg2.InterfaceError)):
                POOL_STATS["ping_failures"] += 1
            if conn is not None:
                _forget_conn(conn)
                try:
                    pool.putconn(conn, close=True)
                except Exception:
                    pass
    raise last_exc or StorageError("не удалось получить соединение из пула")


@contextmanager
def connection(timeout: int = 20) -> Iterator["psycopg2.extensions.connection"]:
    url = _database_url()
    if not url:
        raise StorageError("DATABASE_URL is not configured")
    conn = None
    pool = None
    try:
        pool = _get_pool(url)
        conn = _acquire(pool)
        POOL_STATS["pool_hits"] += 1
    except Exception as exc:
        # Пул не поднялся (нет драйвера, база недоступна) — обычное соединение.
        POOL_STATS["fallbacks"] += 1
        POOL_STATS["last_error"] = type(exc).__name__ + ": " + str(exc)[:120]
        pool = None
        conn = envload.db_connect(url, connect_timeout=int(timeout))
    try:
        yield conn
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        if pool is not None and conn is not None:
            try:
                broken = bool(getattr(conn, "closed", 0)) or getattr(
                    conn, "status", 0
                ) != psycopg2.extensions.STATUS_READY
                if broken:
                    _forget_conn(conn)
                pool.putconn(conn, close=broken)
            except Exception:
                _forget_conn(conn)
                try:
                    conn.close()
                except Exception:
                    pass
        elif conn is not None:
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
# Заказы СБП
#
# Один заказ = один QR. `token` — случайная строка (её нельзя угадать),
# именно она приходит в вебхуке и в кнопке «Я оплатил». Сумма и план
# хранятся В ЗАКАЗЕ и сверяются с ответом ЮKassa: клиент не может
# подменить цену.
#
# Платёж считается успешным ТОЛЬКО по ответу API ЮKassa
# (`sbp.fetch_payment_status`), а не по телу вебхука: тело может быть
# подделано, статус из API — нет.
# ---------------------------------------------------------------------------

#: Статусы заказа. `pending` → `paid` либо `failed/canceled/expired`.
ORDER_PENDING = "pending"
ORDER_PAID = "paid"
ORDER_FAILED = "failed"
ORDER_CANCELED = "canceled"
ORDER_EXPIRED = "expired"

_ORDER_FINAL = (ORDER_PAID, ORDER_FAILED, ORDER_CANCELED, ORDER_EXPIRED)


def create_sbp_order(telegram_id: int, username: str, plan_id: str,
                     amount_kop: int, promo_code: Optional[str] = None) -> str:
    """Создаёт заказ до обращения к ЮKassa. Возвращает token.

    Сумма приходит уже с учётом промокода (её считает бот из каталога),
    но план обязан быть известен — иначе это не наш заказ.
    """
    plan = payments.get_plan(plan_id)
    if plan is None:
        raise ValueError("unknown plan")
    if not isinstance(amount_kop, int) or amount_kop < payments.MIN_ORDER_KOP:
        raise ValueError("invalid amount")

    token = sbp.make_token()
    with connection() as conn, cursor(conn) as cur:
        ensure_user(cur, telegram_id, username)
        cur.execute(
            """
            INSERT INTO sbp_orders
                (token, telegram_id, username, plan_id, amount_kop, status, promo_code)
            VALUES (%s, %s, %s, %s, %s, 'pending', %s)
            """,
            (token, telegram_id, (username or "")[:64], plan.plan_id,
             amount_kop, promo_code),
        )
    logger.info("created sbp order plan=%s amount=%s kop", plan.plan_id, amount_kop)
    return token


def create_donation_order(telegram_id: int, username: str, amount_kop: int) -> str:
    """Создаёт заказ добровольного пожертвования на произвольную сумму."""
    if not isinstance(amount_kop, int) or amount_kop < 1000 or amount_kop > 10_000_000:
        raise ValueError("invalid donation amount")
    token = sbp.make_token()
    with connection() as conn, cursor(conn) as cur:
        ensure_user(cur, telegram_id, username)
        # Заказ доната ссылается на plan_id='donate' по внешнему ключу.
        # Скрытый служебный план нужен только для целостности БД и не попадает
        # в витрину (он не описан в payments.PLANS и помечен is_active=false).
        cur.execute(
            """
            INSERT INTO plans
                (plan_id, title, months, price_kop, base_kop, badge,
                 is_featured, sort_order, is_active, is_lifetime)
            VALUES ('donate', 'Поддержка проекта', 1, 1000, 1000, NULL,
                    FALSE, 99, FALSE, FALSE)
            ON CONFLICT (plan_id) DO NOTHING
            """
        )
        cur.execute(
            """
            INSERT INTO sbp_orders
                (token, telegram_id, username, plan_id, amount_kop, status)
            VALUES (%s, %s, %s, 'donate', %s, 'pending')
            """,
            (token, telegram_id, (username or "")[:64], amount_kop),
        )
    logger.info("created sbp donation amount=%s kop", amount_kop)
    return token


def get_sbp_order(token: str) -> Optional[dict]:
    """Заказ по token. None, если не найден (или БД не настроена)."""
    if not sbp.valid_token(token):
        return None
    with connection() as conn, cursor(conn) as cur:
        cur.execute("SELECT * FROM sbp_orders WHERE token = %s", (token,))
        return cur.fetchone()


def attach_sbp_payment(token: str, payment_id: str,
                       qr_text: Optional[str] = None) -> None:
    """Сохраняет id платежа ЮKassa (и строку для QR) у заказа.

    `qr_text` нужен, чтобы страницу оплаты можно было открыть на другом
    устройстве и увидеть тот же QR, что и в боте.
    """
    with connection() as conn, cursor(conn) as cur:
        cur.execute(
            """
            UPDATE sbp_orders
               SET payment_id = %s,
                   qr_text = COALESCE(%s, qr_text),
                   updated_at = NOW()
             WHERE token = %s AND status = 'pending'
            """,
            (payment_id, (qr_text or "")[:512] or None, token),
        )


def close_sbp_order(token: str, status: str = ORDER_FAILED) -> None:
    """Закрывает незавершённый заказ (отмена, ошибка создания платежа)."""
    if status not in _ORDER_FINAL or status == ORDER_PAID:
        raise ValueError("invalid final status")
    with connection() as conn, cursor(conn) as cur:
        cur.execute(
            """
            UPDATE sbp_orders
               SET status = %s, updated_at = NOW()
             WHERE token = %s AND status = 'pending'
            """,
            (status, token),
        )


def expire_sbp_order(token: str) -> None:
    """Помечает заказ просроченным (после истечения TTL)."""
    close_sbp_order(token, ORDER_EXPIRED)


def mark_sbp_order_paid(token: str, payment_id: str, amount_kop: int,
                        charge_id: Optional[str] = None) -> dict:
    """Подтверждает оплату и продлевает подписку. Идемпотентно.

    Возвращает словарь со `status`:
    * `paid`             — начислено сейчас;
    * `already`          — платёж уже был обработан, срок НЕ начисляется снова;
    * `amount_mismatch`  — сумма не совпала с заказом (начисления нет);
    * `not_found`        — заказа с таким token нет;
    * `wrong_payment`    — у заказа уже другой payment_id.

    Начисление идёт одной транзакцией: заказ помечается оплаченным
    условным UPDATE (проиграть гонку нельзя), затем продлевается подписка.
    """
    if not sbp.valid_token(token):
        return {"status": "not_found"}
    if not isinstance(amount_kop, int) or amount_kop <= 0:
        return {"status": "amount_mismatch", "expected": None}

    now = dt.datetime.now(dt.timezone.utc)
    try:
        with connection() as conn, cursor(conn) as cur:
            # Атомарный «захват» заказа: из двух одновременных подтверждений
            # строку обновит только одно, второе получит 0 строк.
            cur.execute(
                """
                UPDATE sbp_orders
                   SET status = 'paid', paid_at = NOW(), updated_at = NOW(),
                       payment_id = COALESCE(payment_id, %s),
                       charge_id = COALESCE(%s, charge_id)
                 WHERE token = %s
                   AND status <> 'paid'
                   AND amount_kop = %s
                   AND (payment_id IS NULL OR payment_id = %s)
                RETURNING telegram_id, plan_id, amount_kop
                """,
                (payment_id, charge_id, token, amount_kop, payment_id),
            )
            claimed = cur.fetchone()
            if claimed is None:
                cur.execute(
                    "SELECT status, amount_kop, payment_id FROM sbp_orders WHERE token = %s",
                    (token,),
                )
                order = cur.fetchone()
                if order is None:
                    return {"status": "not_found"}
                if order["status"] == "paid":
                    return {"status": "already"}
                if order["amount_kop"] != amount_kop:
                    logger.error(
                        "sbp amount mismatch token=%s expected=%s got=%s",
                        token, order["amount_kop"], amount_kop,
                    )
                    return {"status": "amount_mismatch",
                            "expected": int(order["amount_kop"])}
                return {"status": "wrong_payment"}

            telegram_id = int(claimed["telegram_id"])
            plan_id = claimed["plan_id"]
            plan = payments.get_plan(plan_id)
            is_donation = plan is None
            if is_donation:
                return {"status": "paid", "telegram_id": telegram_id,
                        "plan_id": plan_id, "months": 0,
                        "expires_at": None, "lifetime": False,
                        "donation": True}
            months = plan.months if plan else 1
            is_lifetime_plan = bool(plan and plan.lifetime)

            cur.execute(
                "SELECT expires_at, plan_id FROM subscriptions WHERE telegram_id = %s FOR UPDATE",
                (telegram_id,),
            )
            row = cur.fetchone()
            current_expiry = row["expires_at"] if row else None
            current_plan_id = (row.get("plan_id") if hasattr(row, "get") else None) if row else None
            current_plan = payments.get_plan(current_plan_id) if current_plan_id else None
            lifetime = is_lifetime_plan or bool(current_plan and current_plan.lifetime) \
                or payments.is_lifetime_expiry(current_expiry, now=now)
            if is_lifetime_plan:
                if current_expiry is not None and current_expiry.tzinfo is None:
                    current_expiry = current_expiry.replace(tzinfo=dt.timezone.utc)
                fresh = payments.lifetime_expiry(now)
                new_expiry = max(current_expiry, fresh) if current_expiry else fresh
                stored_plan_id = "forever"
                months = 0
            elif lifetime:
                new_expiry = payments.extend_expiry(current_expiry, months, now=now)
                stored_plan_id = current_plan_id or plan_id
                months = 0
            else:
                new_expiry = payments.extend_expiry(current_expiry, months, now=now)
                stored_plan_id = plan_id
            plan_id = stored_plan_id

            cur.execute(
                """
                INSERT INTO subscriptions
                    (telegram_id, plan_id, started_at, expires_at, is_active, updated_at)
                VALUES (%s, %s, %s, %s, TRUE, NOW())
                ON CONFLICT (telegram_id) DO UPDATE
                   SET plan_id = EXCLUDED.plan_id,
                       expires_at = EXCLUDED.expires_at,
                       is_active = TRUE,
                       updated_at = NOW()
                """,
                (telegram_id, plan_id, now, new_expiry),
            )
    except Exception:
        # Ошибку наверх: вызывающий покажет «не удалось проверить» и не
        # начислит срок. Молча считать оплату успешной нельзя.
        logger.exception("failed to confirm sbp order")
        raise

    logger.info(
        "sbp order paid token=%s plan=%s until=%s",
        token, plan_id, new_expiry.date(),
    )
    # Событие воронки: оплата подтверждена (сюда доходим только при первом
    # переходе заказа в paid — повторный вебхук вернёт "already" выше).
    # Аналитика не должна ломать выдачу подписки: отдельное соединение,
    # ошибки только логируем.
    is_test_payment = isinstance(payment_id, str) and payment_id.startswith("test_")
    if not is_test_payment:
        try:
            import analytics

            with connection() as a_conn:
                analytics.record_event(
                    a_conn, telegram_id, "payment_paid",
                    {"plan": plan_id, "amount_kop": int(amount_kop)},
                )
        except Exception:  # noqa: BLE001 — аналитика не критична для оплаты
            logger.warning("analytics: payment_paid не записан", exc_info=True)
    return {
        "status": "paid",
        "telegram_id": telegram_id,
        "plan_id": plan_id,
        "months": months,
        "expires_at": new_expiry,
        "lifetime": lifetime,
    }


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
    row["lifetime"] = bool(row["active"]) and payments.is_lifetime_expiry(row["expires_at"])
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
        return "Не могу посмотреть подписку, база не отвечает. Попробуй позже."
    except Exception:
        logger.exception("failed to read subscription")
        return "Не могу посмотреть подписку, база не отвечает. Попробуй позже."

    if not sub:
        return "Подписки нет. Пробного периода, похоже, тоже. /plans."
    if sub["active"]:
        plan = payments.get_plan(sub["plan_id"])
        if sub.get("lifetime") or (plan and plan.lifetime):
            title = "Навсегда" if plan and plan.lifetime else (plan.title if plan else "Навсегда")
            if sub.get("lifetime"):
                title = "Навсегда"
            return f"Подписка навсегда, тариф «{title}». Продлевать ничего не нужно."
        until = sub["expires_at"].astimezone(dt.timezone.utc).strftime("%d.%m.%Y")
        title = plan.title if plan else sub["plan_id"]
        return f"Подписка до {until}, тариф «{title}». Осталось {sub['days_left']} дн."
    return "Подписка закончилась. Продлить можно когда угодно. /plans."


# ---------------------------------------------------------------------------
# Промокоды
# ---------------------------------------------------------------------------

#: Почему промокод не подошёл — для понятного ответа в боте.
PROMO_OK = "ok"
PROMO_UNKNOWN = "unknown"
PROMO_INACTIVE = "inactive"
PROMO_EXHAUSTED = "exhausted"
PROMO_EXPIRED = "expired"
PROMO_UNAVAILABLE = "unavailable"
PROMO_USED_BY_ME = "used_by_me"

#: Колонка promo_codes.lifetime уже проверена в этом процессе.
_PROMO_LIFETIME_READY = False


def _ensure_promo_lifetime_column(cur) -> None:
    """Добавляет promo_codes.lifetime в старые базы (идемпотентно)."""
    global _PROMO_LIFETIME_READY
    if _PROMO_LIFETIME_READY:
        return
    # Сначала спрашиваем каталог: ALTER берёт ACCESS EXCLUSIVE и может
    # ждать чужую транзакцию десятки секунд на каждом холодном старте.
    cur.execute(
        "SELECT 1 FROM information_schema.columns "
        " WHERE table_name = 'promo_codes' AND column_name = 'lifetime'"
    )
    if cur.fetchone():
        _PROMO_LIFETIME_READY = True
        return
    cur.execute(
        "ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS lifetime "
        "BOOLEAN NOT NULL DEFAULT FALSE"
    )
    _PROMO_LIFETIME_READY = True


def lookup_promo(code: Optional[str]) -> dict:
    """Возвращает описание промокода и причину, если он не подходит.

    Ключи результата: `status` (PROMO_*), `bonus_days`, `discount_percent`.
    Любая ошибка БД -> `unknown`: сбой не должен выдавать дни доступа.
    """
    empty = {"status": PROMO_UNKNOWN, "bonus_days": 0,
             "discount_percent": 0, "lifetime": False}
    if not code:
        return empty

    def _lookup():
        """Проверка кода на отдельном свежем соединении.

        Пул в боте держит сокеты к Neon подолгу; после простоя Neon рвёт их,
        и первый же запрос падает с «server closed the connection
        unexpectedly». Для редкой команды /promo дешевле подключиться заново,
        чем ловить мёртвый коннект из пула.
        """
        from psycopg2.extras import RealDictCursor

        url = _database_url()
        if not url:
            raise StorageError("база не настроена")
        conn = envload.db_connect(url, connect_timeout=12)
        try:
            with conn:
                cur = conn.cursor(cursor_factory=RealDictCursor)
                try:
                    _ensure_promo_lifetime_column(cur)
                    cur.execute(
                        """
                        SELECT bonus_days, discount_percent, max_uses, used_count,
                               valid_until, is_active, lifetime
                          FROM promo_codes WHERE code = %s
                        """,
                        (code,),
                    )
                    return cur.fetchone()
                finally:
                    cur.close()
        finally:
            try:
                conn.close()
            except Exception:
                pass

    row = None
    for attempt in (1, 2):
        try:
            row = _lookup()
            break
        except Exception:
            logger.exception("promo lookup failed (attempt %s)", attempt)
            if attempt == 2:
                # База недоступна: нельзя врать «такого кода нет» — ошибка
                # соединения не значит, что кода не существует.
                return {"status": PROMO_UNAVAILABLE, "bonus_days": 0,
                        "discount_percent": 0, "lifetime": False}
    else:
        return {"status": PROMO_UNAVAILABLE, "bonus_days": 0,
                "discount_percent": 0, "lifetime": False}

    if not row:
        return empty
    info = {
        "status": PROMO_OK,
        "bonus_days": int(row.get("bonus_days") or 0),
        "discount_percent": int(row.get("discount_percent") or 0),
        "lifetime": bool(row.get("lifetime")),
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


def redeem_discount_promo(telegram_id: int, username: str, code: str) -> dict:
    """Резервирует скидочный промокод за пользователем (один раз на человека).

    Возвращает ``{"status": PROMO_*, "discount_percent": int}``.
    Код без скидки (только дни/навсегда) здесь не принимается.
    """
    already = _already_redeemed(telegram_id, code)
    if already:
        return {"status": PROMO_USED_BY_ME, "discount_percent": 0}
    now = dt.datetime.now(dt.timezone.utc)
    with connection() as conn, cursor(conn) as cur:
        ensure_user(cur, telegram_id, username)
        cur.execute(
            """
            UPDATE promo_codes
               SET used_count = used_count + 1
             WHERE code = %s
               AND is_active
               AND discount_percent > 0
               AND (valid_until IS NULL OR valid_until > %s)
               AND (max_uses IS NULL OR used_count < max_uses)
            RETURNING discount_percent
            """,
            (code, now),
        )
        row = cur.fetchone()
        if not row:
            return {"status": _rejected_status(cur, code),
                    "discount_percent": 0}
        cur.execute(
            """
            INSERT INTO promo_redemptions (telegram_id, code, days_granted)
            VALUES (%s, %s, 0)
            ON CONFLICT (telegram_id, code) DO NOTHING
            """,
            (telegram_id, code),
        )
    return {"status": PROMO_OK,
            "discount_percent": int(row.get("discount_percent") or 0)}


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


def redeem_lifetime_promo(telegram_id: int, username: str, code: str,
                          cap_days: int) -> dict:
    """Погашение «вечного» кода без пула: каждый шаг — своё соединение.

    Neon на этой базе рвёт коннект на 4-м запросе в одной транзакции
    (см. docstring redeem_promo). Вечный код — редкая операция, поэтому
    жертвуем скоростью (5 коротких подключений) ради надёжности: одно
    упавшее соединение не уносит с собой всё начисление.
    """
    from psycopg2.extras import RealDictCursor

    url = _database_url()
    if not url:
        raise StorageError("база не настроена")

    def q(sql, params=(), fetch=None):
        conn = envload.db_connect(url, connect_timeout=12)
        try:
            with conn:
                cur = conn.cursor(cursor_factory=RealDictCursor)
                try:
                    cur.execute(sql, params)
                    if fetch == "one":
                        return cur.fetchone()
                    if fetch == "all":
                        return cur.fetchall()
                    return None
                finally:
                    cur.close()
        finally:
            try:
                conn.close()
            except Exception:
                pass

    # 1. Пользователь.
    try:
        q("INSERT INTO users (telegram_id, username) VALUES (%s, %s) "
          "ON CONFLICT (telegram_id) DO NOTHING",
          (telegram_id, username or ""))
    except Exception:  # noqa: BLE001
        logger.warning("promo: ensure_user failed", exc_info=True)

    # 2. Уже брал этот код?
    row = q("SELECT 1 FROM promo_redemptions WHERE telegram_id = %s AND code = %s",
            (telegram_id, code), fetch="one")
    if row:
        return {"granted": 0, "status": PROMO_USED_BY_ME, "lifetime": True}

    # 3. Резервируем использование (атомарно).
    reserved = q(
        """UPDATE promo_codes SET used_count = used_count + 1
            WHERE code = %s AND is_active AND lifetime
              AND (max_uses IS NULL OR used_count < max_uses)
            RETURNING bonus_days, lifetime""",
        (code,), fetch="one",
    )
    if not reserved:
        info = lookup_promo(code)
        return {"granted": 0, "status": info.get("status", PROMO_EXHAUSTED),
                "lifetime": True}

    # 4. Отметка о погашении (если не запишется — доступ всё равно дадим).
    try:
        q("INSERT INTO promo_redemptions (telegram_id, code, days_granted) "
          "VALUES (%s, %s, 0) ON CONFLICT DO NOTHING", (telegram_id, code))
    except Exception:  # noqa: BLE001
        logger.warning("promo: redemption mark failed", exc_info=True)

    # 5. Подписка на 200 лет.
    q("""INSERT INTO subscriptions
             (telegram_id, plan_id, started_at, expires_at, is_active, updated_at)
           VALUES (%s, 'm12', NOW(), NOW() + INTERVAL '200 years', TRUE, NOW())
           ON CONFLICT (telegram_id) DO UPDATE
              SET plan_id = 'm12',
                  expires_at = GREATEST(subscriptions.expires_at,
                                        NOW() + INTERVAL '200 years'),
                  is_active = TRUE,
                  updated_at = NOW()""",
      (telegram_id,))

    return {"granted": 0, "status": PROMO_OK, "lifetime": True}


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
            RETURNING bonus_days, lifetime
            """,
            (code, now),
        )
        row = cur.fetchone()
        if not row:
            return {"granted": 0, "status": _rejected_status(cur, code)}

        if bool(row.get("lifetime")):
            _grant_lifetime_subscription(cur, telegram_id)
            granted = 0
        else:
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

    logger.info("promo redeemed days=%s lifetime=%s", granted,
                bool(row.get("lifetime")))
    return {"granted": granted, "status": PROMO_OK,
            "lifetime": bool(row.get("lifetime"))}


def _grant_lifetime_subscription(cur, telegram_id: int) -> None:
    """Ставит подписку на 200 лет вперёд — для промокода «навсегда».

    План `m12` взят лишь ради внешнего ключа на plans (FK), срок — 200 лет.
    Отдельная колонка `users.lifetime_access` не нужна: проверка доступа
    уже смотрит на `subscriptions.expires_at`, а 200 лет переживут любое
    обновление приложения.
    """
    cur.execute(
        """
        INSERT INTO subscriptions
            (telegram_id, plan_id, started_at, expires_at, is_active, updated_at)
        VALUES (%s, 'm12', NOW(), NOW() + INTERVAL '200 years', TRUE, NOW())
        ON CONFLICT (telegram_id) DO UPDATE
           SET plan_id = 'm12',
               expires_at = GREATEST(subscriptions.expires_at,
                                     NOW() + INTERVAL '200 years'),
               is_active = TRUE,
               updated_at = NOW()
        """,
        (telegram_id,),
    )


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
