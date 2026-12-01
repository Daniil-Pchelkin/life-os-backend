"""Подписки и платежи в Telegram Stars.

Почему разовые пакеты, а не автопродление
=========================================
Telegram допускает автосписание Stars только с фиксированным периодом
30 дней (`subscription_period=2592000`). Из-за этого нельзя продать
«год со скидкой 40%» как автоподписку — цена всегда месячная, а скидку
за длинный срок дать нечем.

Поэтому основной продукт — РАЗОВАЯ покупка срока (1/2/6/12 месяцев)
с реальными скидками. Из этого следует важное: продление НЕ происходит
само, и клиенту честно говорим «не продлится автоматически».
Автопродление (со сроком месяц) оставлено как отдельная опция.

Почему Telegram Stars
=====================
Это единственный платёжный метод, доступный любому боту в любой стране:
не нужен платёжный аккаунт, нет PCI-DSS (карты не касаются нас),
нет хранения платёжных данных. `provider_token=""` и `currency="XTR"`.
"""

from __future__ import annotations

import datetime as dt
import logging
import re
import secrets
from dataclasses import dataclass
from typing import Dict, List, Optional

logger = logging.getLogger("axiom.payments")

# ---------------------------------------------------------------------------
# Каталог тарифов
#
# Источник истины ДЛЯ БОТА. В БД таблица `plans` должна совпадать
# (это проверяет check_schema.py). Цена никогда не приходит от клиента.
# ---------------------------------------------------------------------------

#: Месячная цена без скидок, в Stars. От неё считаются скидки.
BASE_MONTHLY_STARS = 150


@dataclass(frozen=True)
class Plan:
    plan_id: str
    title: str
    months: int
    price_stars: int
    badge: str = ""
    featured: bool = False
    sort_order: int = 0

    @property
    def days(self) -> int:
        return self.months * 30

    @property
    def base_stars(self) -> int:
        return BASE_MONTHLY_STARS * self.months

    @property
    def discount_percent(self) -> int:
        base = self.base_stars
        if base <= 0:
            return 0
        return round((1 - self.price_stars / base) * 100)

    @property
    def per_month(self) -> int:
        return round(self.price_stars / self.months)

    @property
    def saved_stars(self) -> int:
        return max(0, self.base_stars - self.price_stars)


PLANS: Dict[str, Plan] = {
    p.plan_id: p
    for p in (
        Plan("m1", "1 месяц", 1, 150, "", False, 1),
        Plan("m2", "2 месяца", 2, 270, "−10%", False, 2),
        Plan("m6", "6 месяцев", 6, 630, "−30% ВЫГОДНО", True, 3),
        Plan("m12", "12 месяцев", 12, 1080, "−40% МАКСИМУМ", False, 4),
    )
}


def ordered_plans() -> List[Plan]:
    return sorted(PLANS.values(), key=lambda p: p.sort_order)


def get_plan(plan_id: str) -> Optional[Plan]:
    """Возвращает тариф строго по известному id. Никаких «угадываний»."""
    if not isinstance(plan_id, str):
        return None
    return PLANS.get(plan_id.strip().lower())


# ---------------------------------------------------------------------------
# Промокоды / скидки
# ---------------------------------------------------------------------------

_PROMO_RE = re.compile(r"^[A-Z0-9_-]{3,32}$")


def normalise_promo(raw: object) -> Optional[str]:
    """Приводит промокод к каноничному виду: верхний регистр, без пробелов.

    Возвращает None, если формат недопустим — дальше код не проверяется,
    чтобы нельзя было перебирать по «мусорным» значениям.
    """
    if not isinstance(raw, str):
        return None
    code = raw.strip().upper()
    return code if _PROMO_RE.fullmatch(code) else None


def price_with_discount(plan: Plan, discount_percent: int = 0) -> int:
    """Итоговая цена с дополнительной скидкой (промокодом).

    Гарантии:
      * никогда не 0 и не отрицательная — минимум 1 Star;
      * никогда не больше цены тарифа;
      * скидка ограничена 90%, чтобы промокод не обнулял подписку.
    """
    pct = max(0, min(90, int(discount_percent or 0)))
    price = plan.price_stars - round(plan.price_stars * pct / 100)
    return max(1, min(plan.price_stars, price))


# ---------------------------------------------------------------------------
# Сроки подписки
# ---------------------------------------------------------------------------

def extend_expiry(current_expiry: Optional[dt.datetime], months: int,
                  now: Optional[dt.datetime] = None) -> dt.datetime:
    """Считает новую дату окончания.

    Если подписка ещё активна — добавляем срок к её концу (пользователь
    не теряет оплаченные дни при покупке заранее). Если истекла — считаем
    от текущего момента.
    """
    now = now or dt.datetime.now(dt.timezone.utc)
    months = max(1, min(36, int(months)))
    base = current_expiry if (current_expiry and current_expiry > now) else now
    return base + dt.timedelta(days=months * 30)


def is_active(expires_at: Optional[dt.datetime], now: Optional[dt.datetime] = None) -> bool:
    if not expires_at:
        return False
    now = now or dt.datetime.now(dt.timezone.utc)
    return expires_at > now


def days_left(expires_at: Optional[dt.datetime], now: Optional[dt.datetime] = None) -> int:
    if not expires_at:
        return 0
    now = now or dt.datetime.now(dt.timezone.utc)
    delta = expires_at - now
    return max(0, delta.days + (1 if delta.seconds else 0))


# ---------------------------------------------------------------------------
# Payload инвойса
#
# payload — произвольная строка, которую Telegram возвращает нам в
# pre_checkout_query и successful_payment. Он должен:
#   * однозначно определять заказ (защита от повторного зачисления);
#   * быть непредсказуемым (не давать возможности подобрать чужой payload);
#   * содержать только безопасные символы.
# ---------------------------------------------------------------------------

def build_payload(telegram_id: int, plan_id: str) -> str:
    if not isinstance(telegram_id, int) or telegram_id <= 0:
        raise ValueError("invalid telegram_id")
    if plan_id not in PLANS:
        raise ValueError("unknown plan_id")
    nonce = secrets.token_hex(8)
    return f"sub:{telegram_id}:{plan_id}:{nonce}"


def parse_payload(payload: object) -> Optional[tuple[int, str]]:
    """Разбирает payload ОБРАТНО. Возвращает (telegram_id, plan_id) или None.

    Используется на этапе successful_payment: нельзя доверять полям из
    инвойса, поэтому владелец и тариф берутся из payload, который мы сами
    выпустили и уже сохранили в БД до оплаты.
    """
    if not isinstance(payload, str) or len(payload) > 128:
        return None
    parts = payload.split(":")
    if len(parts) != 4 or parts[0] != "sub":
        return None
    try:
        tg_id = int(parts[1])
    except ValueError:
        return None
    plan_id = parts[2]
    if tg_id <= 0 or plan_id not in PLANS:
        return None
    if not re.fullmatch(r"[0-9a-f]{16}", parts[3]):
        return None
    return tg_id, plan_id


# ---------------------------------------------------------------------------
# Тексты витрины (общие для бота и Mini App)
# ---------------------------------------------------------------------------

def format_stars(n: int) -> str:
    return f"{n} ⭐"


def plan_line(plan: Plan) -> str:
    """Строка витрины для одного тарифа."""
    if plan.discount_percent > 0:
        return (
            f"{plan.title} — {format_stars(plan.price_stars)} "
            f"(было {plan.base_stars}, −{plan.discount_percent}%)"
        )
    return f"{plan.title} — {format_stars(plan.price_stars)}"


def catalog_text() -> str:
    """Текст витрины для сообщения в боте."""
    lines = [
        "<b>AXIOM // LIFE_OS — ПОДПИСКА</b>",
        "",
        "Что открывает подписка:",
        "• все курсы и 30-дневные программы без ограничений",
        "• видео-уроки и разборы практик",
        "• экспорт прогресса и приоритетная поддержка",
        "",
        "<b>Тарифы (Telegram Stars):</b>",
    ]
    for p in ordered_plans():
        if p.discount_percent > 0:
            lines.append(
                f"• <b>{p.title}</b> — {p.price_stars} ⭐ "
                f"<s>{p.base_stars}</s> <b>−{p.discount_percent}%</b>"
                f" <i>({p.per_month} ⭐/мес)</i>"
            )
        else:
            lines.append(f"• <b>{p.title}</b> — {p.price_stars} ⭐")
    lines += [
        "",
        "Чем дольше срок, тем ниже цена месяца. Оплата разовая — "
        "списание не повторится само.",
    ]
    return "\n".join(lines)


if __name__ == "__main__":  # небольшая самопроверка
    for p in ordered_plans():
        print(f"{p.plan_id:5} {p.title:12} {p.price_stars:5}⭐ "
              f"base={p.base_stars:5} disc={p.discount_percent:3}% per_month={p.per_month}")
    for p in ordered_plans():
        assert 0 < p.price_stars <= 10000, p
        assert p.price_stars <= p.base_stars, p
    print("discount sanity: OK")
