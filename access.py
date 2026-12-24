"""Контроль доступа к приложению: пробный период и подписка.

Правило
=======
Пользователь получает доступ, если выполнено хотя бы одно:
  * у него активна оплаченная подписка;
  * пробный период (7 дней с первого запуска) ещё не закончился.

К обоим срокам прибавляются БОНУСНЫЕ ДНИ за приглашённых друзей
(поле `users.bonus_days`) — см. `apply_referral_bonus`.

Иначе доступ закрыт и приложение показывает экран оплаты.

Почему проверка живёт на сервере
================================
Проверка в JavaScript — это удобство (экран), а не защита: её обходят
через DevTools. Поэтому ВСЕ операции, дающие ценность (завершение курса,
отправка тренировки, рейтинг), дополнительно проверяют доступ на сервере
через `require_active_access`. Обойти экран можно — а получить прогресс
без подписки нельзя.
"""

from __future__ import annotations

import datetime as dt
import logging
import os
from dataclasses import dataclass
from typing import Optional

import payments
import subscriptions

logger = logging.getLogger("axiom.access")

#: Длина пробного периода в днях. 0 — проб не даётся (доступ строго по оплате).
TRIAL_DAYS = int(os.getenv("TRIAL_DAYS", "7"))

#: Режим «бесплатно + пожертвования». По умолчанию включён; весь код
#: подписок и пробного периода остаётся на месте. Чтобы вернуть оплату,
#: достаточно выставить SUBSCRIPTIONS_ENABLED=1 в окружении.
SUBSCRIPTIONS_ENABLED = os.getenv("SUBSCRIPTIONS_ENABLED", "0").strip().lower() in (
    "1", "true", "yes", "on",
)

#: Сколько дней доступа получает пригласивший за нового пользователя.
REFERRER_BONUS_DAYS = 3
#: Сколько дней доступа получает приглашённый.
INVITEE_BONUS_DAYS = 2

#: Максимум дней доступа, которые можно накопить промокодами.
#: Нужен, чтобы код нельзя было использовать как бесконечную подписку.
PROMO_MAX_GRANT_DAYS = 60

UTC = dt.timezone.utc


@dataclass(frozen=True)
class AccessState:
    """Результат проверки доступа."""

    allowed: bool
    reason: str                       # paid | trial | trial_expired | no_trial | no_user
    in_trial: bool
    trial_days_left: int
    subscription_active: bool
    expires_at: Optional[dt.datetime]
    days_left: int

    def as_dict(self) -> dict:
        return {
            "allowed": self.allowed,
            "reason": self.reason,
            "in_trial": self.in_trial,
            "trial_days_left": self.trial_days_left,
            "subscription_active": self.subscription_active,
            "expires_at": self.expires_at.isoformat() if self.expires_at else None,
            "days_left": self.days_left,
            "lifetime": bool(
                self.subscription_active and self.expires_at
                and payments.is_lifetime_expiry(self.expires_at)
            ),
            "trial_days": TRIAL_DAYS,
            "free_mode": not SUBSCRIPTIONS_ENABLED,
            "subscriptions_enabled": SUBSCRIPTIONS_ENABLED,
        }


def _trial_days_left(started_at: Optional[dt.datetime], now: dt.datetime,
                     bonus_days: int = 0) -> int:
    """Сколько полных дней пробного периода осталось.

    `bonus_days` — бонусные дни (рефералы): они продлевают тот же срок,
    но не создают пробный период с нуля — если человек ни разу не
    запускал бота, бонусу не от чего отсчитываться.

    Возвращает 0, если пробный период не начат или уже истёк.
    """
    if started_at is None or TRIAL_DAYS <= 0:
        return 0
    if started_at.tzinfo is None:
        started_at = started_at.replace(tzinfo=UTC)
    ends = started_at + dt.timedelta(days=TRIAL_DAYS + max(0, int(bonus_days)))
    if now >= ends:
        return 0
    remaining = ends - now
    # округляем вверх: если остался 1 час — это ещё «1 день»
    return max(1, int(-(-remaining.total_seconds() // 86400)))


def _sub_with_bonus(sub: Optional[dict], bonus_days: int,
                    now: dt.datetime) -> tuple[bool, Optional[dt.datetime], int]:
    """Пересчитывает подписку с учётом бонусных дней.

    Возвращает (активна, дата окончания с бонусом, осталось дней).

    Бонус добавляется к дате окончания подписки, поэтому работает и для
    активной подписки (она просто заканчивается позже), и для истёкшей:
    если бонусных дней хватает, чтобы «дотянуть» до сегодня, подписка
    снова активна — не пропадать же оплаченному бонусу.

    Ошибка в данных не должна давать лишний доступ, поэтому при
    некорректном expires_at считаем подписку неактивной.
    """
    if not sub or not sub.get("expires_at"):
        return False, None, 0

    expires_at = sub["expires_at"]
    if not isinstance(expires_at, dt.datetime):
        return False, None, 0
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)

    bonus = max(0, int(bonus_days or 0))
    if bonus:
        expires_at = expires_at + dt.timedelta(days=bonus)

    active = expires_at > now
    return active, expires_at, payments.days_left(expires_at, now) if active else 0


#: Разрешённый доступ кешируем на минуту: один экран приложения делает
#: несколько запросов, и каждый заново читал подписку/пробный период из Neon.
#: Отказы НЕ кешируем: после оплаты доступ должен открыться сразу.
_ALLOWED_CACHE: dict = {}
_ALLOWED_TTL = 60.0


def check_access(telegram_id: int) -> AccessState:
    """Возвращает доступ, переиспользуя недавний положительный ответ."""
    if not SUBSCRIPTIONS_ENABLED:
        return AccessState(True, "free", False, 0, False, None, 0)

    import time as _time

    now = _time.monotonic()
    cached = _ALLOWED_CACHE.get(telegram_id)
    if cached is not None and now - cached[0] < _ALLOWED_TTL:
        return cached[1]
    state = _check_access_uncached(telegram_id)
    if state.allowed:
        if len(_ALLOWED_CACHE) > 5000:
            _ALLOWED_CACHE.clear()
        _ALLOWED_CACHE[telegram_id] = (now, state)
    else:
        _ALLOWED_CACHE.pop(telegram_id, None)
    return state


def _check_access_uncached(telegram_id: int) -> AccessState:
    """Определяет, можно ли пользователю открыть приложение.

    Бонусные дни за приглашённых друзей прибавляются и к пробному периоду,
    и к оплаченной подписке.

    При ошибке БД доступ НЕ открывается (fail-closed): лучше отказать,
    чем случайно раздать платный продукт бесплатно. Если не удалось
    прочитать только бонусные дни, доступ считается БЕЗ бонуса — то есть
    ошибка не может продлить срок.
    """
    now = dt.datetime.now(UTC)

    try:
        sub = subscriptions.get_subscription(telegram_id)
    except subscriptions.StorageError:
        logger.warning("access check: база не настроена")
        return AccessState(False, "no_user", False, 0, False, None, 0)
    except Exception:
        logger.exception("access check failed")
        return AccessState(False, "no_user", False, 0, False, None, 0)

    bonus_days = _get_bonus_days(telegram_id)

    sub_active, expires_at, days_left = _sub_with_bonus(sub, bonus_days, now)

    if sub_active:
        return AccessState(
            allowed=True, reason="paid", in_trial=False, trial_days_left=0,
            subscription_active=True, expires_at=expires_at, days_left=days_left,
        )

    # Подписки нет или истекла — смотрим пробный период
    trial_started = _get_trial_started_at(telegram_id)

    if trial_started is None:
        # Человек ещё не начинал пробный период: бонусные дни от
        # промокода/друзей САМИ создают срок доступа. Иначе промокод,
        # выданный до первого запуска, выглядел бы как «нет доступа».
        bonus = max(0, int(bonus_days or 0))
        if bonus > 0:
            return AccessState(
                allowed=True, reason="promo", in_trial=True,
                trial_days_left=bonus, subscription_active=False,
                expires_at=now + dt.timedelta(days=bonus), days_left=bonus,
            )
        reason = "no_trial"
    else:
        trial_left = _trial_days_left(trial_started, now, bonus_days)
        if trial_left > 0:
            return AccessState(
                allowed=True, reason="trial", in_trial=True,
                trial_days_left=trial_left, subscription_active=False,
                expires_at=None, days_left=trial_left,
            )
        reason = "trial_expired"

    if TRIAL_DAYS <= 0:
        reason = "no_trial"
    # Показываем дату окончания подписки (с бонусом), даже если она в
    # прошлом: клиенту так понятнее, чем «доступ ниоткуда».
    return AccessState(
        allowed=False, reason=reason, in_trial=False, trial_days_left=0,
        subscription_active=False, expires_at=expires_at, days_left=0,
    )


def _get_trial_started_at(telegram_id: int) -> Optional[dt.datetime]:
    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            cur.execute(
                "SELECT trial_started_at, first_seen_at FROM users WHERE telegram_id = %s",
                (telegram_id,),
            )
            row = cur.fetchone()
    except Exception:
        logger.exception("не удалось прочитать дату старта пробного периода")
        return None
    if not row:
        return None
    return row.get("trial_started_at") or row.get("first_seen_at")


def _get_bonus_days(telegram_id: int) -> int:
    """Бонусные дни пользователя. Любая ошибка -> 0 (fail-closed, без бонуса)."""
    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            return subscriptions.get_bonus_days(cur, telegram_id)
    except Exception:
        logger.exception("не удалось прочитать бонусные дни")
        return 0


def start_trial_if_needed(telegram_id: int, username: str) -> Optional[dt.datetime]:
    """Фиксирует начало пробного периода при ПЕРВОМ входе.

    Идемпотентно: повторный вызов не сдвигает дату — иначе можно было бы
    продлевать пробный период, перезапуская приложение.

    Возвращает дату начала либо None при ошибке.
    """
    if not SUBSCRIPTIONS_ENABLED or TRIAL_DAYS <= 0:
        return None
    now = dt.datetime.now(UTC)
    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            subscriptions.ensure_user(cur, telegram_id, username)
            # COALESCE гарантирует: существующее значение не перезаписывается
            cur.execute(
                """
                UPDATE users
                   SET trial_started_at = COALESCE(trial_started_at, %s),
                       first_seen_at   = COALESCE(first_seen_at, %s)
                 WHERE telegram_id = %s
                RETURNING trial_started_at
                """,
                (now, now, telegram_id),
            )
            row = cur.fetchone()
            return row["trial_started_at"] if row else None
    except Exception:
        logger.exception("не удалось зафиксировать начало пробного периода")
        return None


def trial_expiry_text(state: AccessState) -> str:
    """Короткая фраза для UI."""
    if not SUBSCRIPTIONS_ENABLED:
        return "Synapse бесплатный. Спасибо, что пользуешься."
    if state.subscription_active:
        if payments.is_lifetime_expiry(state.expires_at):
            return "Подписка активна навсегда."
        return f"Подписка активна. Осталось дней: {state.days_left}. Не тяни до последнего."
    if state.in_trial:
        return f"Пробный период: {state.trial_days_left} дн. Хватит, чтобы понять, твоё или нет."
    return "Пробный период закончился. Точнее, просто вышел."


def access_until_text(state: AccessState) -> Optional[str]:
    """Дата окончания доступа — «Доступ до 14.12.2026».

    Нужна для понятного ответа на активацию промокода: человек должен
    увидеть, до какого числа ему продлили. Возвращает None, если доступа
    нет (тогда даты для показа нет).
    """
    if not state.allowed:
        return None
    if state.subscription_active and state.expires_at:
        if payments.is_lifetime_expiry(state.expires_at):
            return "Доступ навсегда"
        until = state.expires_at
        if until.tzinfo is None:
            until = until.replace(tzinfo=UTC)
        return "Доступ до " + until.astimezone(UTC).strftime("%d.%m.%Y")
    if state.in_trial:
        left = max(0, int(state.trial_days_left))
        until = dt.datetime.now(UTC) + dt.timedelta(days=left)
        return "Доступ до " + until.strftime("%d.%m.%Y") + f" (осталось {left} дн.)"
    return None


# ---------------------------------------------------------------------------
# Рефералы: награды за приглашённых друзей
#
# Правила
# =======
#   * пригласивший получает REFERRER_BONUS_DAYS, приглашённый —
#     INVITEE_BONUS_DAYS;
#   * начисление происходит РОВНО ОДИН РАЗ на пару (пригласивший,
#     приглашённый). Строка в таблице `referrals` с UNIQUE (invitee_id)
#     ставится первой: повторный /start по той же ссылке даёт конфликт
#     и бонус не начисляется;
#   * самоприглашение и приглашение «задним числом» (когда приглашённый
#     уже пользовался ботом) отклоняются;
#   * любая ошибка БД -> None. /start из-за награды упасть не может.
# ---------------------------------------------------------------------------

#: Сколько раз пробуем начислить бонус, если БД сообщила о гонке.
#: Повтор безопасен: вторая попытка увидит уже занятую запись referrals
#: и вернёт None, а не начислит бонус дважды.
_REFERRAL_ATTEMPTS = 2


def _is_unique_violation(exc: BaseException) -> bool:
    """psycopg2.UniqueViolation или совместимое исключение другого драйвера."""
    if exc.__class__.__name__ == "UniqueViolation":
        return True
    # SQLSTATE 23505 — unique_violation (работает и для обёрнутых ошибок)
    return getattr(exc, "pgcode", None) == "23505"


def _apply_referral_bonus_once(referrer_id: int, invitee_id: int) -> Optional[dict]:
    """Одна попытка начисления. Может бросить исключение БД — его ловит обёртка."""
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        # 1) Запись о приглашении. Идемпотентность держится здесь:
        #    invitee_id UNIQUE -> повторная вставка не пройдёт.
        cur.execute(
            """
            INSERT INTO referrals (referrer_id, invitee_id, rewarded)
            VALUES (%s, %s, FALSE)
            ON CONFLICT (invitee_id) DO NOTHING
            RETURNING id
            """,
            (referrer_id, invitee_id),
        )
        if cur.fetchone() is None:
            logger.info(
                "referral bonus skipped: %s уже был приглашён (referrer=%s)",
                invitee_id, referrer_id,
            )
            return None

        # 2) Приглашённый должен быть новичком: если он уже был в базе,
        #    значит пользовался ботом раньше — «задним числом» не награждаем.
        #    Проверяем ПОСЛЕ вставки, чтобы гонки разбирала уникальность.
        cur.execute(
            "SELECT created_at FROM users WHERE telegram_id = %s",
            (invitee_id,),
        )
        if cur.fetchone() is not None:
            logger.info("referral bonus rejected: %s уже зарегистрирован", invitee_id)
            # Транзакция откатится, строка referrals тоже — повтора не будет.
            raise _ReferralRejected("приглашённый уже пользовался ботом")

        # 3) Пользователи обязаны существовать: у бонуса есть владелец.
        #    Приглашённого создаём без username — его проставит /start.
        subscriptions.ensure_user(cur, invitee_id, "")
        subscriptions.ensure_user(cur, referrer_id, "")
        # Пробный период должен начаться с этого же момента, иначе
        # приглашённый потратит бонус на уже идущие дни.
        now = dt.datetime.now(UTC)
        cur.execute(
            """
            UPDATE users
               SET trial_started_at = COALESCE(trial_started_at, %s),
                   first_seen_at   = COALESCE(first_seen_at, %s)
             WHERE telegram_id = %s
            """,
            (now, now, invitee_id),
        )

        # 4) Начисление дней.
        referrer_total = subscriptions.add_bonus_days(
            cur, referrer_id, REFERRER_BONUS_DAYS
        )
        invitee_total = subscriptions.add_bonus_days(
            cur, invitee_id, INVITEE_BONUS_DAYS
        )

        # 5) Отмечаем запись как оплаченную.
        cur.execute(
            "UPDATE referrals SET rewarded = TRUE WHERE invitee_id = %s",
            (invitee_id,),
        )
    logger.info(
        "referral bonus applied: referrer=%s +%s (итого %s), invitee=%s +%s (итого %s)",
        referrer_id, REFERRER_BONUS_DAYS, referrer_total,
        invitee_id, INVITEE_BONUS_DAYS, invitee_total,
    )
    return {
        "referrer_days": REFERRER_BONUS_DAYS,
        "invitee_days": INVITEE_BONUS_DAYS,
        "referrer_total_days": referrer_total,
        "invitee_total_days": invitee_total,
    }


class _ReferralRejected(Exception):
    """Внутренний сигнал: начислять не нужно, это не ошибка БД."""


def apply_referral_bonus(referrer_id: int, invitee_id: int) -> Optional[dict]:
    """Начисляет награду за реферала. Идемпотентно.

    Возвращает:
      * ``{'referrer_days': 3, 'invitee_days': 2, ...}`` — бонус начислен;
      * ``None`` — бонус уже был, это самоприглашение, приглашённый
        пользовался ботом раньше, или произошла ошибка БД.

    Функция НИКОГДА не бросает исключений: её вызывает обработчик /start,
    и сбой БД не должен мешать человеку войти в бота (fail-closed —
    просто без бонуса).
    """
    try:
        referrer = int(referrer_id)
        invitee = int(invitee_id)
    except (TypeError, ValueError):
        logger.warning("referral bonus: некорректные id пригласившего/приглашённого")
        return None

    if referrer <= 0 or invitee <= 0:
        logger.warning("referral bonus: id должен быть положительным")
        return None
    if referrer == invitee:
        # Самоприглашение: иначе можно бесконечно продлевать себе доступ.
        logger.info("referral bonus rejected: самоприглашение %s", referrer)
        return None

    for attempt in range(1, _REFERRAL_ATTEMPTS + 1):
        try:
            return _apply_referral_bonus_once(referrer, invitee)
        except _ReferralRejected:
            return None
        except Exception as exc:
            if _is_unique_violation(exc):
                # Параллельный /start того же приглашённого успел раньше.
                logger.info(
                    "referral bonus skipped: конфликт уникальности по invitee=%s",
                    invitee,
                )
                return None
            if attempt < _REFERRAL_ATTEMPTS:
                # Возможна гонка по блокировке (deadlock/serialization):
                # повтор безопасен — уникальность не даст начислить дважды.
                logger.warning(
                    "referral bonus: ошибка БД, попытка %s/%s",
                    attempt, _REFERRAL_ATTEMPTS, exc_info=True,
                )
                continue
            logger.exception("не удалось начислить бонус за реферала")
            return None
    return None


def revoke_referral_bonus(invitee_id: int) -> bool:
    """Откатывает бонус за приглашённого, если доставку ему не удалось.

    Строка `referrals` удаляется, `rewarded` обязательно должен быть TRUE
    (иначе начисление не завершилось и откатывать нечего). Дни списываются
    у обоих участников, но не ниже нуля и только ровно начисленные.

    Функция НЕ бросает исключений и не должна ломать /start.
    """
    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            cur.execute(
                "DELETE FROM referrals WHERE invitee_id = %s AND rewarded = TRUE "
                "RETURNING referrer_id",
                (invitee_id,),
            )
            row = cur.fetchone()
            if row is None:
                return False
            referrer_id = row["referrer_id"]
            cur.execute(
                """
                UPDATE users
                   SET bonus_days = GREATEST(COALESCE(bonus_days, 0) - %s, 0)
                 WHERE telegram_id = %s
                """,
                (REFERRER_BONUS_DAYS, referrer_id),
            )
            cur.execute(
                """
                UPDATE users
                   SET bonus_days = GREATEST(COALESCE(bonus_days, 0) - %s, 0)
                 WHERE telegram_id = %s
                """,
                (INVITEE_BONUS_DAYS, invitee_id),
            )
    except Exception:
        logger.exception("не удалось откатить бонус за реферала")
        return False
    logger.info("referral bonus revoked: invitee=%s", invitee_id)
    return True
