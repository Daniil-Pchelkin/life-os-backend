"""Подтверждение оплаты СБП — общая логика для бота и вебхука.

Зачем отдельный модуль
======================
Оплату подтверждают ДВА канала: кнопка «Я оплатил» в боте и вебхук от
ЮKassa. Оба обязаны делать одно и то же, иначе легко получить расхождение
(бот продлил, вебхук нет — или наоборот). Здесь одна точка входа.

Главное правило
===============
Никогда не верить тому, что пришло «снаружи» (тело вебхука, кнопка).
Статус всегда перепроверяется запросом в API ЮKassa, и только потом
начисляется срок. Сумма сверяется с заказом.
"""

from __future__ import annotations

import datetime as dt
import logging
from typing import Optional

import payments
import sbp
import subscriptions

logger = logging.getLogger("axiom.payment_flow")


def describe_error(exc: Exception) -> str:
    """Текст ошибки, который не стыдно показать человеку."""
    if isinstance(exc, sbp.SbpNotConfigured):
        return "Оплата временно недоступна. Попробуй позже."
    if isinstance(exc, sbp.SbpError):
        return "Платёжная система не ответила. Попробуй через минуту."
    return "Не удалось проверить оплату. Попробуй позже."


def is_order_expired(order: dict, now: Optional[dt.datetime] = None) -> bool:
    """Истёк ли срок жизни заказа (по TTL платежа)."""
    created = order.get("created_at")
    if not isinstance(created, dt.datetime):
        return False
    now = now or dt.datetime.now(dt.timezone.utc)
    if created.tzinfo is None:
        created = created.replace(tzinfo=dt.timezone.utc)
    ttl = dt.timedelta(minutes=sbp.order_ttl_minutes())
    return now - created > ttl


def refresh_order(token: str, payment_id: Optional[str] = None) -> dict:
    """Перепроверяет заказ у ЮKassa и начисляет срок, если оплачено.

    Возвращает словарь:
    * `status` — `paid` | `already` | `amount_mismatch` | `not_found`
      | `wrong_payment` | `pending` | `canceled` | `expired` | `failed`;
    * `order` — строка заказа (если найдена);
    * `plan`, `expires_at` — при успешном начислении.

    Исключения платёжной системы пробрасываются: вызывающий решает, что
    показать человеку.
    """
    order = subscriptions.get_sbp_order(token)
    if order is None:
        return {"status": "not_found", "order": None}

    if order["status"] == subscriptions.ORDER_PAID:
        return {"status": "already", "order": order}

    if not order.get("payment_id"):
        # Платёж ещё не привязан (редкая гонка с вебхуком) — берём id оттуда.
        if isinstance(payment_id, str) and 8 <= len(payment_id) <= 64:
            subscriptions.attach_sbp_payment(token, payment_id)
            order = subscriptions.get_sbp_order(token) or order
        if not order.get("payment_id"):
            return {"status": "pending", "order": order}

    status = sbp.fetch_payment_status(order["payment_id"])
    if not status["paid"]:
        if status["canceled"]:
            return {"status": "canceled", "order": order}
        if is_order_expired(order):
            return {"status": "expired", "order": order}
        return {"status": status["status"] or "pending", "order": order}

    # Сумма из ответа ЮKassa обязана совпасть с заказом.
    if not sbp.amount_matches(int(order["amount_kop"]), status["amount_kop"]):
        logger.error(
            "amount mismatch token=%s order=%s provider=%s",
            token, order["amount_kop"], status["amount_kop"],
        )
        return {"status": "amount_mismatch", "order": order,
                "expected": int(order["amount_kop"])}

    result = subscriptions.mark_sbp_order_paid(
        token,
        order["payment_id"],
        int(status["amount_kop"]),
        charge_id=str((status.get("raw") or {}).get("id") or "") or None,
    )
    result["order"] = order
    if result.get("status") in ("paid", "already"):
        result.setdefault("plan", payments.get_plan(order["plan_id"]))
    return result
