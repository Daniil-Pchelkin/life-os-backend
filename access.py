"""Контроль доступа к приложению: пробный период и подписка.

Правило
=======
Пользователь получает доступ, если выполнено хотя бы одно:
  * у него активна оплаченная подписка;
  * пробный период (3 дня с первого запуска) ещё не закончился.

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
TRIAL_DAYS = int(os.getenv("TRIAL_DAYS", "3"))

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
            "trial_days": TRIAL_DAYS,
        }


def _trial_days_left(started_at: Optional[dt.datetime], now: dt.datetime) -> int:
    """Сколько полных дней пробного периода осталось.

    Возвращает 0, если пробный период не начат или уже истёк.
    """
    if started_at is None or TRIAL_DAYS <= 0:
        return 0
    if started_at.tzinfo is None:
        started_at = started_at.replace(tzinfo=UTC)
    ends = started_at + dt.timedelta(days=TRIAL_DAYS)
    if now >= ends:
        return 0
    remaining = ends - now
    # округляем вверх: если остался 1 час — это ещё «1 день»
    return max(1, int(-(-remaining.total_seconds() // 86400)))


def check_access(telegram_id: int) -> AccessState:
    """Определяет, можно ли пользователю открыть приложение.

    При ошибке БД доступ НЕ открывается (fail-closed): лучше отказать,
    чем случайно раздать платный продукт бесплатно.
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

    sub_active = bool(sub and sub["active"])
    expires_at = sub["expires_at"] if sub else None
    days_left = sub["days_left"] if sub else 0

    if sub_active:
        return AccessState(
            allowed=True, reason="paid", in_trial=False, trial_days_left=0,
            subscription_active=True, expires_at=expires_at, days_left=days_left,
        )

    # Подписки нет или истекла — смотрим пробный период
    trial_started = _get_trial_started_at(telegram_id)
    trial_left = _trial_days_left(trial_started, now)

    if trial_left > 0:
        return AccessState(
            allowed=True, reason="trial", in_trial=True, trial_days_left=trial_left,
            subscription_active=False, expires_at=None, days_left=trial_left,
        )

    reason = "trial_expired" if trial_started else "no_trial"
    if TRIAL_DAYS <= 0:
        reason = "no_trial"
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


def start_trial_if_needed(telegram_id: int, username: str) -> Optional[dt.datetime]:
    """Фиксирует начало пробного периода при ПЕРВОМ входе.

    Идемпотентно: повторный вызов не сдвигает дату — иначе можно было бы
    продлевать пробный период, перезапуская приложение.

    Возвращает дату начала либо None при ошибке.
    """
    if TRIAL_DAYS <= 0:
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
    if state.subscription_active:
        return f"Подписка активна, осталось дней: {state.days_left}"
    if state.in_trial:
        return f"Пробный период: осталось {state.trial_days_left} дн."
    return "Пробный период закончился"
