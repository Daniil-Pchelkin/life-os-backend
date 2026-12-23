"""Тарифы и деньги. Оплата — только по СБП через ЮKassa (модуль sbp.py).

Почему не Telegram Stars
========================
Звёзды Telegram — дорого: комиссия около 30 %, а вывести звёзды в деньги
можно лишь частично. ЮKassa за СБП берёт 0,4–2 %. С той же цены нам
приходит почти на треть больше, а человеку не нужно покупать звёзды:
он платит рублями из привычного банковского приложения по QR-коду.

Деньги
======
Все суммы ВНУТРИ кода — в КОПЕЙКАХ (целое число). Так нет ошибок
округления с плавающей точкой. В рубли переводим только на выводе
(`format_rub`), а в API ЮKassa отдаём строкой «149.00» (`rub_string`).

Цена всегда серверная
=====================
Клиент присылает только `plan_id`. Сумма берётся из этого каталога и
пишется в заказ ДО создания платежа. При подтверждении оплаты сумма из
ответа ЮKassa сверяется с заказом: нельзя «оплатить 1 ₽ и получить год».
"""

from __future__ import annotations

import datetime as dt
import logging
import re
from dataclasses import dataclass
from typing import Dict, List, Optional

logger = logging.getLogger("axiom.payments")

# ---------------------------------------------------------------------------
# Каталог тарифов
#
# Источник истины ДЛЯ БОТА и Mini App. В БД таблица `plans` должна
# совпадать (это проверяет check_schema.py). Цена никогда не приходит
# от клиента.
# ---------------------------------------------------------------------------

#: Цена месяца без скидок, в копейках. От неё считаются скидки.
BASE_MONTHLY_KOP = 29900

#: Минимальная сумма заказа для ЮKassa.
MIN_ORDER_KOP = 100


def rub_string(kop: int) -> str:
    """Копейки → строка для API ЮKassa: 19900 → «199.00»."""
    try:
        value = int(kop)
    except (TypeError, ValueError):
        return "0.00"
    if value < 0:
        value = 0
    return "%d.%02d" % (value // 100, value % 100)


def format_rub(kop: int) -> str:
    """Копейки → «199 ₽» (копейки показываем, только если они есть)."""
    try:
        value = int(kop)
    except (TypeError, ValueError):
        return "0 ₽"
    if value < 0:
        value = 0
    rub, cents = divmod(value, 100)
    body = "{:,}".format(rub).replace(",", "\u00a0")
    return f"{body},{cents:02d} ₽" if cents else f"{body} ₽"


def parse_rub(value: object) -> Optional[int]:
    """«199.00» / 199.0 / «199,5» → копейки. None, если не деньги."""
    if value is None:
        return None
    if isinstance(value, int) and not isinstance(value, bool):
        return value * 100
    if isinstance(value, float):
        return int(round(value * 100))
    if isinstance(value, str):
        text = value.strip().replace(",", ".").replace("\u00a0", "").replace(" ", "")
        if not re.fullmatch(r"\d{1,9}(\.\d{1,2})?", text):
            return None
        whole, _, frac = text.partition(".")
        frac = (frac + "00")[:2]
        return int(whole) * 100 + int(frac)
    return None


@dataclass(frozen=True)
class Plan:
    plan_id: str
    title: str
    months: int
    price_kop: int
    badge: str = ""
    featured: bool = False
    sort_order: int = 0
    lifetime: bool = False

    @property
    def days(self) -> int:
        return 0 if self.lifetime else self.months * 30

    @property
    def base_kop(self) -> int:
        return self.price_kop if self.lifetime else BASE_MONTHLY_KOP * self.months

    @property
    def discount_percent(self) -> int:
        if self.lifetime:
            return 0
        base = self.base_kop
        if base <= 0:
            return 0
        return round((1 - self.price_kop / base) * 100)

    @property
    def per_month_kop(self) -> int:
        if self.lifetime or self.months <= 0:
            return 0
        return round(self.price_kop / self.months)

    @property
    def saved_kop(self) -> int:
        if self.lifetime:
            return 0
        return max(0, self.base_kop - self.price_kop)


#: Тарифы (цены снижены на ~30% в декабре 2026). База — 299 ₽/мес,
#: скидки 42/47/65/71 % от базовой цены.
#:
#: Логика новых цен:
#: • 174 ₽ за месяц — входной тариф: дешевле одной чашки кофе.
#: • 314 ₽ за 2 месяца (157 ₽/мес) — мостик для тех, кто не готов платить
#:   за полгода вперёд, но уже понял ценность.
#: • 623 ₽ за 6 месяцев (~104 ₽/мес) — главный тариф: лучший баланс
#:   «дешёво для человека / деньги вперёд для нас».
#: • 1 043 ₽ за год (~87 ₽/мес) — якорь и максимум скидки −71%.
#:   Цена ниже 1 500 ₽ читается как «премиум за разумные деньги».
PLANS: Dict[str, Plan] = {
    p.plan_id: p
    for p in (
        Plan("m1", "1 месяц", 1, 17400, "", False, 1),
        Plan("m2", "2 месяца", 2, 31400, "−47%", False, 2),
        Plan("m6", "6 месяцев", 6, 62300, "−65% ВЫГОДНО", True, 3),
        Plan("m12", "12 месяцев", 12, 104300, "−71% МАКСИМУМ", False, 4),
        Plan("forever", "Навсегда", 0, 269000, "∞ НАВСЕГДА", False, 5, True),
    )
}


def ordered_plans() -> List[Plan]:
    return sorted(PLANS.values(), key=lambda p: p.sort_order)


def get_plan(plan_id: str) -> Optional[Plan]:
    """Возвращает тариф строго по известному id. Никаких «угадываний»."""
    if not isinstance(plan_id, str):
        return None
    return PLANS.get(plan_id.strip().lower())


def validate_catalog() -> List[str]:
    """Самопроверка каталога. Возвращает список проблем (пусто = всё ок)."""
    problems: List[str] = []
    seen = set()
    for plan in PLANS.values():
        if plan.plan_id in seen:
            problems.append(f"{plan.plan_id}: повтор")
        seen.add(plan.plan_id)
        if plan.lifetime:
            if plan.months != 0:
                problems.append(f"{plan.plan_id}: бессрочный тариф должен иметь 0 месяцев")
        elif plan.months <= 0 or plan.months > 36:
            problems.append(f"{plan.plan_id}: срок {plan.months} мес. вне 1..36")
        if plan.price_kop < MIN_ORDER_KOP:
            problems.append(f"{plan.plan_id}: цена ниже минимума ЮKassa")
        if plan.price_kop > plan.base_kop:
            problems.append(f"{plan.plan_id}: цена выше базовой")
        if plan.discount_percent >= 90:
            problems.append(f"{plan.plan_id}: скидка ≥ 90 %")
    ordered = ordered_plans()
    timed = [p for p in ordered if not p.lifetime]
    life = [p for p in ordered if p.lifetime]
    if len(life) > 1:
        problems.append("бессрочный тариф должен быть один")
    if life and any(p.sort_order >= life[0].sort_order for p in timed):
        problems.append("бессрочный тариф должен идти после срочных")
    # Чем дольше срок, тем дешевле месяц — иначе длинный тариф невыгоден.
    for prev, cur in zip(timed, timed[1:]):
        if cur.months <= prev.months:
            problems.append(f"{cur.plan_id}: порядок тарифов сбит")
        if cur.per_month_kop > prev.per_month_kop:
            problems.append(
                f"{cur.plan_id}: месяц дороже, чем в {prev.plan_id} "
                f"({format_rub(cur.per_month_kop)} > {format_rub(prev.per_month_kop)})"
            )
    return problems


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
    """Цена в копейках с учётом процента скидки (промокод).

    Скидка не может сделать цену отрицательной или нулевой: минимум —
    MIN_ORDER_KOP, иначе ЮKassa откажет в создании платежа.
    """
    try:
        pct = int(discount_percent)
    except (TypeError, ValueError):
        pct = 0
    pct = max(0, min(90, pct))
    if pct == 0:
        return plan.price_kop
    price = plan.price_kop - round(plan.price_kop * pct / 100)
    return max(MIN_ORDER_KOP, min(plan.price_kop, price))


# ---------------------------------------------------------------------------
# Срок подписки
# ---------------------------------------------------------------------------

def extend_expiry(current: Optional[dt.datetime], months: int,
                  now: Optional[dt.datetime] = None) -> dt.datetime:
    """Новая дата окончания подписки.

    Если подписка ещё действует — продлеваем ОТ ДАТЫ ОКОНЧАНИЯ (человек не
    теряет оплаченные дни). Если истекла — отсчёт от текущего момента.
    """
    now = now or dt.datetime.now(dt.timezone.utc)
    if current is not None and current.tzinfo is None:
        current = current.replace(tzinfo=dt.timezone.utc)
    start = current if (current is not None and current > now) else now
    # Защита от мусора в БД: срок всегда от 1 до 36 месяцев.
    months = max(1, min(36, int(months)))
    return start + dt.timedelta(days=30 * months)


#: Бессрочный тариф хранится как очень далёкая дата окончания.
LIFETIME_YEARS = 200


def lifetime_expiry(now: Optional[dt.datetime] = None) -> dt.datetime:
    now = now or dt.datetime.now(dt.timezone.utc)
    return now + dt.timedelta(days=365 * LIFETIME_YEARS)


def is_lifetime_plan(plan: Optional[Plan]) -> bool:
    return bool(plan and plan.lifetime)


def is_lifetime_expiry(expires_at: Optional[dt.datetime],
                       now: Optional[dt.datetime] = None) -> bool:
    """Дата окончания выглядит как бессрочный доступ (в т.ч. промо «навсегда»)."""
    if not isinstance(expires_at, dt.datetime):
        return False
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=dt.timezone.utc)
    now = now or dt.datetime.now(dt.timezone.utc)
    return expires_at > now + dt.timedelta(days=365 * 100)


def is_active(expires_at: Optional[dt.datetime],
              now: Optional[dt.datetime] = None) -> bool:
    """Действует ли оплаченный срок на момент `now`."""
    if not isinstance(expires_at, dt.datetime):
        return False
    now = now or dt.datetime.now(dt.timezone.utc)
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=dt.timezone.utc)
    return expires_at > now


def days_left(expires_at: Optional[dt.datetime],
              now: Optional[dt.datetime] = None) -> int:
    """Сколько полных дней осталось (0, если уже истекло)."""
    if not isinstance(expires_at, dt.datetime):
        return 0
    now = now or dt.datetime.now(dt.timezone.utc)
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=dt.timezone.utc)
    delta = expires_at - now
    return max(0, int(delta.total_seconds() // 86400))


# ---------------------------------------------------------------------------
# Тексты витрины (общие для бота и Mini App)
# ---------------------------------------------------------------------------

def plan_line(plan: Plan) -> str:
    """Строка витрины для одного тарифа."""
    if plan.discount_percent > 0:
        return (
            f"{plan.title}: {format_rub(plan.price_kop)} "
            f"(было {format_rub(plan.base_kop)}, −{plan.discount_percent}%)"
        )
    return f"{plan.title}: {format_rub(plan.price_kop)}"


def catalog_text() -> str:
    """Текст витрины для сообщения в боте."""
    from html import escape as _esc

    lines = [
        "<b>Подписка Synapse</b>",
        "",
        "Что входит:",
        "• курсы и 30-дневные программы целиком, без «первого урока бесплатно»",
        "• видео-уроки и разборы",
        "• арена: бои и споры с живыми людьми",
        "• экспорт прогресса и поддержка, которая отвечает",
        "",
        "<b>Тарифы. Платишь по СБП из приложения банка, карта не нужна:</b>",
    ]
    for p in ordered_plans():
        title = _esc(p.title, 60)
        if p.lifetime:
            lines.append(
                f"• <b>{title}</b>: {format_rub(p.price_kop)} — "
                f"один платёж, доступ без срока"
            )
        elif p.discount_percent > 0:
            lines.append(
                f"• <b>{title}</b>: {format_rub(p.price_kop)} "
                f"<s>{format_rub(p.base_kop)}</s> <b>−{p.discount_percent}%</b>"
                f" <i>({format_rub(p.per_month_kop)}/мес)</i>"
            )
        else:
            lines.append(f"• <b>{title}</b>: {format_rub(p.price_kop)}")
    lines += [
        "",
        "Дольше срок — дешевле месяц. «Навсегда» — один платёж без продлений. "
        "Само ничего не спишется.",
        "",
        "Ткни в тариф, покажу QR. Сканируешь, подтверждаешь, подписка "
        "включается сразу.",
    ]
    return "\n".join(lines)


if __name__ == "__main__":  # небольшая самопроверка
    for p in ordered_plans():
        print(f"{p.plan_id:5} {p.title:12} {format_rub(p.price_kop):>10} "
              f"base={format_rub(p.base_kop):>10} disc={p.discount_percent:3}% "
              f"per_month={format_rub(p.per_month_kop)}")
    problems = validate_catalog()
    for item in problems:
        print("ПРОБЛЕМА:", item)
    assert not problems, problems
    # деньги
    assert rub_string(19900) == "199.00"
    assert rub_string(5) == "0.05"
    assert parse_rub("199.00") == 19900
    assert parse_rub("199,5") == 19950
    assert parse_rub(199) == 19900
    assert parse_rub("abc") is None
    assert format_rub(99900) == "999 ₽"
    assert format_rub(19950) == "199,50 ₽"
    # срок
    now = dt.datetime(2026, 1, 1, tzinfo=dt.timezone.utc)
    assert extend_expiry(None, 1, now=now).date() == dt.date(2026, 1, 31)
    assert extend_expiry(now + dt.timedelta(days=10), 1, now=now).date() == dt.date(2026, 2, 10)
    assert not is_active(None, now=now)
    assert is_active(now + dt.timedelta(days=1), now=now)
    assert not is_active(now - dt.timedelta(days=1), now=now)
    assert days_left(now + dt.timedelta(days=10, hours=1), now=now) == 10
    assert days_left(now - dt.timedelta(days=5), now=now) == 0
    print("САМОПРОВЕРКА: OK")
