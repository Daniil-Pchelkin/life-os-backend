"""Оплата подписки по СБП (и картой) через ЮKassa.

Как это устроено
================
1. Человек выбирает тариф → сервер создаёт заказ (таблица `sbp_orders`)
   с ценой ИЗ КАТАЛОГА и платёж в ЮKassa.
2. ЮKassa возвращает ссылку на страницу оплаты. Бот показывает QR-код
   (рисуем сами, картинкой) и кнопку «Открыть оплату».
3. Когда человек заплатил, ЮKassa присылает уведомление на
   `/pay/webhook/yookassa`; мы спрашиваем у API подтверждение статуса и
   только после этого продлеваем подписку. Кнопка «Я оплатил» делает
   то же самое — спрашивает статус у ЮKassa. Сама по себе она НИЧЕГО не
   выдаёт.

Деньги
======
Все суммы внутри кода — В КОПЕЙКАХ. В ЮKassa уходит строка «199.00».

Один заказ = одна оплата
========================
У заказа уникальный `token`; у платежа — уникальный `provider_payment_id`
(уникальный индекс в БД). Повторное уведомление ничего не начислит второй
раз: «paid» ставится условным UPDATE, который вернёт 0 строк.

Настройки (переменные окружения)
================================
* `SBP_YOOKASSA_SHOP_ID`, `SBP_YOOKASSA_SECRET` — ключи магазина.
* `SBP_METHOD` — `sbp` (по умолчанию, если включён в кабинете) или `card`.
* `SBP_CONFIRMATION` — `redirect` (по умолчанию: страница выбора банка и
  переход в приложение банка) или `qr` (старый QR-код в боте).
* `SBP_TAX_SYSTEM_CODE` — необязательно: система налогообложения для чеков.
  Если не задана, чек не передаём.
* `SBP_PAYMENT_TTL_MINUTES` — сколько живёт заказ (по умолчанию 30).
* `PUBLIC_BASE_URL` — внешний адрес сервера (для вебхука и страницы оплаты).
"""

from __future__ import annotations

import base64
import datetime as dt
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import struct
import urllib.error
import urllib.parse
import urllib.request
import zlib
from typing import Dict, Optional, Tuple

logger = logging.getLogger("axiom.sbp")

# ---------------------------------------------------------------------------
# Настройки
# ---------------------------------------------------------------------------

#: Сколько живёт заказ по умолчанию. После — оплата не принимается.
ORDER_TTL_MINUTES = 30

#: Приставка payload заказа (отличается от старого звёздного `sub:`).
PAYLOAD_PREFIX = "sbp"

#: Статусы заказа.
STATUS_PENDING = "pending"
STATUS_PAID = "paid"
STATUS_EXPIRED = "expired"
STATUS_FAILED = "failed"
STATUS_CANCELED = "canceled"

PHONE_RE = re.compile(r"^\+?\d{10,15}$")
_TOKEN_RE = re.compile(r"^[0-9a-f]{24,64}$")


def _env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


def shop_id() -> str:
    return _env("SBP_YOOKASSA_SHOP_ID")


def secret_key() -> str:
    return _env("SBP_YOOKASSA_SECRET")


def provider_name() -> str:
    """Кто обслуживает оплату. Оставлено для совместимости: `yookassa`."""
    return (_env("SBP_PROVIDER") or "yookassa").lower()


def is_configured() -> bool:
    """Можно ли показать человеку оплату."""
    return bool(shop_id() and secret_key())


def config_hint() -> str:
    """Что именно не настроено — для лога и подсказки администратору."""
    if is_configured():
        return "ЮKassa настроена (магазин %s, способ: %s)" % (shop_id(), payment_method())
    missing = []
    if not shop_id():
        missing.append("SBP_YOOKASSA_SHOP_ID")
    if not secret_key():
        missing.append("SBP_YOOKASSA_SECRET")
    return "задайте в .env: " + ", ".join(missing)


def payment_method() -> str:
    """Диктуем ЮKassa способ оплаты.

    `sbp` — только СБП. `card` — карта/кошелёк (страница выбора).
    По умолчанию `sbp`: Telegram Stars из бота убраны, единственный способ
    оплаты — СБП. Значение `card` можно вернуть переменной окружения, если
    когда-нибудь понадобится страница выбора способа.
    """
    mode = (_env("SBP_METHOD") or "sbp").lower()
    return mode if mode in ("sbp", "card") else "sbp"


def confirmation_kind() -> str:
    """Как подтверждает платёж: `redirect` (выбор банка) или `qr`."""
    mode = (_env("SBP_CONFIRMATION") or "redirect").lower()
    return "qr" if mode == "qr" else "redirect"


def method_label() -> str:
    return "СБП" if payment_method() == "sbp" else "карта или СБП"


def order_ttl_minutes() -> int:
    try:
        value = int(_env("SBP_PAYMENT_TTL_MINUTES") or ORDER_TTL_MINUTES)
    except ValueError:
        return ORDER_TTL_MINUTES
    return max(5, min(1440, value))


def public_base_url() -> str:
    """Внешний адрес нашего сервера — для картинки QR и вебхука."""
    return (_env("PUBLIC_BASE_URL") or "https://life-os-backend-mthw.onrender.com").rstrip("/")


def webhook_secret() -> str:
    """Секрет для подписи вебхука (необязателен для ЮKassa)."""
    return _env("SBP_WEBHOOK_SECRET")


def webhook_url() -> str:
    return public_base_url() + "/pay/webhook/yookassa"


# ---------------------------------------------------------------------------
# Деньги
# ---------------------------------------------------------------------------

def kop_to_str(kop: int) -> str:
    """Копейки → строковый формат ЮKassa: 19900 → «199.00»."""
    try:
        value = int(kop)
    except (TypeError, ValueError):
        return "0.00"
    if value < 0:
        value = 0
    return "%d.%02d" % (value // 100, value % 100)


def format_rub(kop: int) -> str:
    """19900 → «199 ₽», 19950 → «199,50 ₽»."""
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
    # Делегируем, чтобы правило разбора денег было одно на проект.
    from payments import parse_rub as _parse

    return _parse(value)


def amount_matches(order_kop: int, provider_kop: int) -> bool:
    """Сумма от провайдера должна СОВПАСТЬ с заказом.

    Допускаем только точное равенство: недоплата и «переплата» — повод
    не засчитывать, а разбираться руками.
    """
    try:
        return int(order_kop) > 0 and int(order_kop) == int(provider_kop)
    except (TypeError, ValueError):
        return False


# ---------------------------------------------------------------------------
# Payload и токен заказа
# ---------------------------------------------------------------------------

def build_payload(telegram_id: int, plan_id: str) -> str:
    """Payload заказа: `sbp:<tg_id>:<plan_id>:<nonce>`."""
    if not isinstance(telegram_id, int) or telegram_id <= 0:
        raise ValueError("invalid telegram_id")
    if not re.fullmatch(r"[a-z0-9_]{1,32}", str(plan_id or "")):
        raise ValueError("invalid plan_id")
    return f"{PAYLOAD_PREFIX}:{telegram_id}:{plan_id}:{secrets.token_hex(8)}"


def parse_payload(payload: object) -> Optional[Tuple[int, str]]:
    """Обратный разбор. Возвращает (telegram_id, plan_id) или None."""
    if not isinstance(payload, str) or len(payload) > 128:
        return None
    parts = payload.split(":")
    if len(parts) != 4 or parts[0] != PAYLOAD_PREFIX:
        return None
    try:
        tg_id = int(parts[1])
    except ValueError:
        return None
    plan_id = parts[2]
    if tg_id <= 0 or not re.fullmatch(r"[a-z0-9_]{1,32}", plan_id):
        return None
    if not re.fullmatch(r"[0-9a-f]{16}", parts[3]):
        return None
    return tg_id, plan_id


def make_token() -> str:
    """Публичный токен заказа — им подписан вебхук и страница оплаты."""
    return secrets.token_hex(16)


def valid_token(token: object) -> bool:
    return isinstance(token, str) and bool(_TOKEN_RE.match(token))


def order_url(token: str) -> str:
    return f"{public_base_url()}/pay/sbp/{token}"


def qr_url(token: str) -> str:
    return f"{public_base_url()}/pay/sbp/qr.png?token={token}"


# ---------------------------------------------------------------------------
# Ссылки и проверка
# ---------------------------------------------------------------------------

#: Хостам из этого списка доверяем в ссылке на оплату. Чужой хост = отказ:
#: иначе подсунутая ссылка уводила бы деньги не туда.
TRUSTED_HOSTS = (
    "qr.nspk.ru",
    "sbp.nspk.ru",
    "yoomoney.ru",
    "yookassa.ru",
    "tbank.ru",
    "tinkoff.ru",
    "sberbank.ru",
    "sber.ru",
    "alfabank.ru",
    "vtb.ru",
)


def is_trusted_url(url: object) -> bool:
    if not isinstance(url, str) or not url.startswith("https://"):
        return False
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    return any(host == h or host.endswith("." + h) for h in TRUSTED_HOSTS)


# ---------------------------------------------------------------------------
# ЮKassa
# ---------------------------------------------------------------------------

YOOKASSA_API = "https://api.yookassa.ru/v3"


class SbpError(RuntimeError):
    """Ошибка оплаты, текст которой можно показать человеку."""


class SbpNotConfigured(SbpError):
    pass


class PaymentNotFound(SbpError):
    pass


def _auth_header() -> str:
    raw = f"{shop_id()}:{secret_key()}".encode("utf-8")
    return "Basic " + base64.b64encode(raw).decode("ascii")


def _http_json(method: str, url: str, body: Optional[dict] = None,
               headers: Optional[dict] = None, timeout: int = 20) -> dict:
    data = None
    hdrs = {"Accept": "application/json"}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        hdrs["Content-Type"] = "application/json"
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", "replace") if exc.fp else ""
        if exc.code == 404:
            raise PaymentNotFound("payment not found") from exc
        raise SbpError(f"provider http {exc.code}: {raw[:200]}") from exc
    except (urllib.error.URLError, OSError) as exc:
        raise SbpError(f"provider unreachable: {exc}") from exc
    try:
        parsed = json.loads(raw)
    except ValueError as exc:
        raise SbpError("provider returned non-json") from exc
    if not isinstance(parsed, dict):
        raise SbpError("provider returned non-object")
    return parsed


def _receipt(amount_kop: int, description: str) -> Optional[dict]:
    """Чек для 54-ФЗ. Если система налогообложения не задана — без чека."""
    tax_system = _env("SBP_TAX_SYSTEM_CODE")
    if not tax_system:
        return None
    try:
        code = int(tax_system)
    except ValueError:
        return None
    item: Dict[str, object] = {
        "description": description[:128],
        "quantity": "1.00",
        "amount": {"value": kop_to_str(amount_kop), "currency": "RUB"},
        "vat_code": 1,
        "payment_subject": "service",
        "payment_mode": "full_payment",
    }
    receipt: Dict[str, object] = {"customer": {}, "items": [item]}
    if 1 <= code <= 6:
        receipt["tax_system_code"] = code
    return receipt


def create_payment(amount_kop: int, description: str, token: str,
                   telegram_id: Optional[int] = None,
                   email: str = "") -> dict:
    """Создаёт платёж в ЮKassa.

    Возвращает `{url, payment_id, qr_text, method, raw, expires_at}`:
    `url` — страница оплаты, `payment_id` — id платежа у ЮKassa,
    `qr_text` — что кодировать в QR (ссылка или СБП-строка).
    """
    if not is_configured():
        raise SbpNotConfigured(config_hint())
    if not valid_token(token):
        raise SbpError("invalid order token")
    if not isinstance(amount_kop, int) or amount_kop <= 0:
        raise SbpError("invalid amount")

    ttl = order_ttl_minutes()
    now = dt.datetime.now(dt.timezone.utc)
    expires_at = now + dt.timedelta(minutes=ttl)

    body: Dict[str, object] = {
        "amount": {"value": kop_to_str(amount_kop), "currency": "RUB"},
        "capture": True,
        "confirmation": {
            "type": "redirect",
            "return_url": order_url(token),
        },
        "description": description[:128],
        "metadata": {"order_token": token},
        "expires_at": expires_at.strftime("%Y-%m-%dT%H:%M:%S.000Z"),
    }
    if telegram_id:
        body["metadata"] = {"order_token": token, "telegram_id": str(telegram_id)}

    method = payment_method()
    if method == "sbp":
        # redirect — страница ЮKassa с выбором банка, оттуда человек
        # переходит в приложение банка и подтверждает платёж.
        # qr — старый сценарий: ЮKassa отдаёт строку СБП (confirmation_data).
        body["payment_method_data"] = {"type": "sbp"}
        body["confirmation"] = {
            "type": confirmation_kind(),
            "return_url": order_url(token),
        }
    receipt = _receipt(amount_kop, description)
    if receipt is not None:
        if email and "@" in email:
            receipt["customer"] = {"email": email}
        elif (receipt.get("customer") or {}) == {}:
            receipt = None
        if receipt is not None:
            body["receipt"] = receipt

    res = _http_json(
        "POST",
        YOOKASSA_API + "/payments",
        body,
        {
            "Authorization": _auth_header(),
            # Ключ идемпотентности: повторный запрос с тем же ключом не
            # создаст вторую платёжку.
            "Idempotence-Key": token,
        },
    )
    conf = res.get("confirmation") or {}
    pay_id = res.get("id")
    conf_data = conf.get("confirmation_data")
    url = conf.get("url") or conf.get("confirmation_url") or conf_data
    qr_text = conf_data
    if not isinstance(pay_id, str) or not is_trusted_url(url):
        raise SbpError("provider returned unexpected payment")
    return {
        "url": url,
        "payment_id": pay_id,
        "qr_text": qr_text,
        "confirmation_type": conf.get("type") or ("qr" if conf_data else "redirect"),
        "method": method,
        "expires_at": expires_at,
        "raw": res,
    }


def _amount_kop_from(value: object) -> int:
    """`{"value": "199.00", "currency": "RUB"}` → 19900."""
    if isinstance(value, dict):
        amount = parse_rub(value.get("value"))
        return amount if amount is not None else 0
    amount = parse_rub(value)
    return amount if amount is not None else 0


def fetch_payment_status(payment_id: str) -> dict:
    """Спрашивает у ЮKassa статус платежа.

    Возвращает `{status, paid, canceled, amount_kop, refunded, raw}`.
    `paid=True` только когда ЮKassa считает платёж прошедшим. Сверку
    суммы делает вызывающий код.
    """
    if not isinstance(payment_id, str) or not payment_id:
        return {"status": "", "paid": False, "canceled": False, "amount_kop": 0, "raw": {}}
    if not is_configured():
        raise SbpNotConfigured(config_hint())
    res = _http_json(
        "GET",
        YOOKASSA_API + "/payments/" + urllib.parse.quote(payment_id),
        headers={"Authorization": _auth_header()},
    )
    status = str(res.get("status") or "").lower()
    return {
        "status": status,
        "paid": status == "succeeded",
        "canceled": status == "canceled",
        "refunded": bool(res.get("refunded") or status == "refunded"),
        "amount_kop": _amount_kop_from(res.get("amount")),
        "raw": res,
    }


# ---------------------------------------------------------------------------
# Вебхук
# ---------------------------------------------------------------------------

def webhook_signature(body: bytes, secret: Optional[str] = None) -> str:
    """HMAC-SHA256 тела вебхука — в hex.

    ЮKassa по умолчанию подпись НЕ шлёт, поэтому основной механизм
    защиты — повторная проверка платежа через API в `fetch_payment_status`.
    Если `SBP_WEBHOOK_SECRET` задан, дополнительно проверяем подпись.
    """
    key = (secret if secret is not None else webhook_secret()).encode("utf-8")
    return hmac.new(key, body or b"", hashlib.sha256).hexdigest()


def verify_webhook(body: bytes, signature: Optional[str], secret: Optional[str] = None) -> bool:
    """Проверка подписи вебхука в постоянное время."""
    if not signature:
        return False
    if not (secret or webhook_secret()):
        return False
    expected = webhook_signature(body, secret)
    sig = signature.strip().lower()
    if sig.startswith("sha256="):
        sig = sig[7:]
    return hmac.compare_digest(expected, sig)


def parse_webhook(body: bytes) -> Optional[dict]:
    """Разбирает тело уведомления ЮKassa в наш нейтральный вид.

    Возвращает `{token, payment_id, amount_kop, status, kind}` или None.
    """
    try:
        data = json.loads((body or b"").decode("utf-8", "replace"))
    except ValueError:
        return None
    if not isinstance(data, dict):
        return None

    kind = str(data.get("event") or "").lower()
    obj = data.get("object") if isinstance(data.get("object"), dict) else data
    meta = obj.get("metadata") if isinstance(obj.get("metadata"), dict) else {}
    token = meta.get("order_token") or obj.get("order_token") or ""
    payment_id = obj.get("id") or obj.get("payment_id") or ""
    status = str(obj.get("status") or data.get("status") or "").lower()
    if not valid_token(token):
        return None
    return {
        "kind": kind,
        "token": str(token),
        "payment_id": str(payment_id),
        "amount_kop": _amount_kop_from(obj.get("amount")),
        "status": status,
    }


def webhook_says_paid(status: str, kind: str = "") -> bool:
    if kind and kind not in ("payment.succeeded",):
        return False
    return str(status or "").lower() in ("paid", "succeeded", "success", "completed", "done")


# ---------------------------------------------------------------------------
# QR-код
# ---------------------------------------------------------------------------
#
# Своего QR-генератора в проекте нет, а тянуть зависимость ради одной
# картинки не хочется: на сервере разрешён только стандартный набор.
# Поэтому ниже — минимальный кодировщик QR версии 10 (57×57 модулей),
# уровень исправления L, байтовый режим (до ~270 байт). Проверено
# побайтовым сравнением с эталонным segno и реальным декодером OpenCV.

_QR_VERSION = 10
_QR_SIZE = 17 + 4 * _QR_VERSION

_QR_VERSION_INFO = 42195

_QR_BLOCK_DATA = (68, 68, 69, 69)
_QR_BLOCK_ECC = (18, 18, 18, 18)
_QR_DATA_CW = sum(_QR_BLOCK_DATA)   # 274
_QR_ECC_CW = sum(_QR_BLOCK_ECC)     # 72
_QR_TOTAL_CW = _QR_DATA_CW + _QR_ECC_CW  # 346


def _gf_mul(x: int, y: int) -> int:
    z = 0
    for i in reversed(range(8)):
        z = (z << 1) ^ ((z >> 7) * 0x11D)
        z ^= ((y >> i) & 1) * x
    return z & 0xFF


def _rs_generator(n: int) -> list:
    """Порождающий многочлен Рида—Соломона: (x-a^0)(x-a^1)...(x-a^(n-1)).

    ВАЖНО: это коэффициенты в ПРЯМОМ порядке, старший — первыми, то есть
    без ведущей единицы для деления в `_rs_ecc` (там gen = poly[1:]).
    """
    poly = [1]
    for i in range(n):
        root = _qr_pow2(i)
        nxt = [0] * (len(poly) + 1)
        for j, coef in enumerate(poly):
            nxt[j] ^= coef                 # умножение на x
            nxt[j + 1] ^= _gf_mul(coef, root)  # ... плюс корень
        poly = nxt
    return poly


def _qr_pow2(n: int) -> int:
    v = 1
    for _ in range(n):
        v = _gf_mul(v, 2)
    return v


def _rs_ecc(data: bytes, n: int) -> bytes:
    """Код Рида—Соломона (остаток от деления на порождающий многочлен)."""
    gen = _rs_generator(n)[1:]
    rem = [0] * n
    for byte in data:
        coef = byte ^ rem[0]
        rem = rem[1:] + [0]
        if coef:
            for j, g in enumerate(gen):
                rem[j] ^= _gf_mul(g, coef)
    return bytes(rem)


def _qr_format_bits(mask: int) -> int:
    # 2 бита уровня коррекции L (=01) + 3 бита маски, BCH(15) + xor 0x5412.
    data = (0b01 << 3) | mask
    value = data << 10
    poly = 0b10100110111
    for i in range(4, -1, -1):
        if value & (1 << (i + 10)):
            value ^= poly << i
    return ((data << 10) | value) ^ 0b101010000010010


#: «Глаза» (поисковые узоры) 7×7.
_FINDER_PATTERN = [
    (1, 1, 1, 1, 1, 1, 1),
    (1, 0, 0, 0, 0, 0, 1),
    (1, 0, 1, 1, 1, 0, 1),
    (1, 0, 1, 1, 1, 0, 1),
    (1, 0, 1, 1, 1, 0, 1),
    (1, 0, 0, 0, 0, 0, 1),
    (1, 1, 1, 1, 1, 1, 1),
]

#: Выравнивающий узор 5×5.
_ALIGNMENT_PATTERN = [
    (1, 1, 1, 1, 1),
    (1, 0, 0, 0, 1),
    (1, 0, 1, 0, 1),
    (1, 0, 0, 0, 1),
    (1, 1, 1, 1, 1),
]

#: Центры выравнивающих узоров для версии 10 (ISO/IEC 18004, таблица E.1).
_ALIGNMENT_CENTERS = (6, 28, 50)

#: Служебные (не данные) модули. Светлые служебные — тоже служебные:
#: именно на этой ошибке раньше терялись глаза и код не читался.
_FUNC = True


def _put_if_free(matrix, row: int, col: int, dark: bool) -> None:
    """Ставит служебный модуль, не затирая уже занятые клетки."""
    if row < 0 or col < 0 or row >= _QR_SIZE or col >= _QR_SIZE:
        return
    current = matrix[row][col]
    if current is None:  # свободно
        matrix[row][col] = dark


def _add_pattern(matrix, r0: int, c0: int, pattern) -> None:
    for dr, line in enumerate(pattern):
        for dc, value in enumerate(line):
            r, c = r0 + dr, c0 + dc
            if 0 <= r < _QR_SIZE and 0 <= c < _QR_SIZE:
                matrix[r][c] = bool(value)


def _add_finder_patterns(matrix) -> None:
    size = _QR_SIZE
    for (r0, c0) in ((0, 0), (0, size - 7), (size - 7, 0)):
        _add_pattern(matrix, r0, c0, _FINDER_PATTERN)
    # Разделители (всегда светлые, 1 модуль вокруг каждого глаза).
    for i in range(8):
        _put_if_free(matrix, 7, i, False)                 # под левым верхним
        _put_if_free(matrix, i, 7, False)                 # справа от левого верхнего
        _put_if_free(matrix, 7, size - 1 - i, False)      # под правым верхним
        _put_if_free(matrix, i, size - 8, False)          # слева от правого верхнего
        _put_if_free(matrix, size - 8, i, False)          # над левым нижним
        _put_if_free(matrix, size - 1 - i, 7, False)      # справа от левого нижнего


def _add_alignment_patterns(matrix) -> None:
    for r in _ALIGNMENT_CENTERS:
        for c in _ALIGNMENT_CENTERS:
            # Не пересекаемся с глазами: три угла заняты.
            if (r, c) in ((6, 6), (6, 50), (50, 6)):
                continue
            _add_pattern(matrix, r - 2, c - 2, _ALIGNMENT_PATTERN)


def _add_timing_patterns(matrix) -> None:
    size = _QR_SIZE
    for i in range(8, size - 8):
        _put_if_free(matrix, 6, i, i % 2 == 0)
        _put_if_free(matrix, i, 6, i % 2 == 0)


def _apply_mask(value: int, mask: int, row: int, col: int) -> bool:
    """Маска XOR по стандарту ISO/IEC 18004, пункт 8.8."""
    if mask == 0:
        return (row + col) % 2 == 0
    if mask == 1:
        return row % 2 == 0
    if mask == 2:
        return col % 3 == 0
    if mask == 3:
        return (row + col) % 3 == 0
    if mask == 4:
        return (row // 2 + col // 3) % 2 == 0
    if mask == 5:
        return (row * col) % 2 + (row * col) % 3 == 0
    if mask == 6:
        return ((row * col) % 2 + (row * col) % 3) % 2 == 0
    return ((row + col) % 2 + (row * col) % 3) % 2 == 0


def _bits_to_bytes(bits: list) -> list:
    """Биты → байты, где элемент с индексом 0 — МЛАДШИЙ бит байта.

    Так задан порядок в QR: «данные размещаются начиная со старшего бита
    первого код-слова», а само код-слово собирается из битов, пришедших
    от младшего. Проверено побайтовым сравнением с эталоном.
    """
    out = []
    for i in range(0, len(bits) - len(bits) % 8, 8):
        value = 0
        for j, bit in enumerate(bits[i:i + 8]):
            value |= (bit & 1) << j
        out.append(value)
    return out


def _qr_codewords(payload: bytes) -> Optional[list]:
    """Данные → код-слова (байтовый режим, версия 10). None, если не влезло."""
    capacity_bits = _QR_DATA_CW * 8
    bits = []

    def put(value: int, width: int) -> None:
        for i in reversed(range(width)):
            bits.append((value >> i) & 1)

    put(0b0100, 4)          # байтовый режим
    put(len(payload), 16)   # длина для версии 10
    for byte in payload:
        put(byte, 8)
    if len(bits) > capacity_bits:
        return None
    # ПОРЯДОК ПАДДИНГА (как в эталонном кодировщике):
    #   1) если после текста оставался зазор до границы байта (для
    #      4+16+8n бит это ровно 4 бита, а при полной ёмкости — 0),
    #      добиваем его нулями;
    #   2) если поток уже стоит на границе байта и место осталось —
    #      дописываем ЕЩЁ ОДИН нулевой байт;
    #   3) остаток ёмкости заполняем паддинг-байтами 0xEC, 0x11, 0xEC…
    # Сверено с эталоном на n = 0, 1, 5, 20, 30, 40, 48, 94, 122, 123,
    # 200, 250 байт — поток код-слов совпадает во всех случаях.
    gap = len(bits) % 8
    if gap:
        bits.extend([0] * (8 - gap))
    elif len(bits) < capacity_bits:
        bits.extend([0] * 8)
    codewords = [
        int("".join(str(b) for b in bits[i:i + 8]), 2)
        for i in range(0, len(bits), 8)
    ]
    pad = (0xEC, 0x11)
    # Индекс паддинга считается от числа уже добавленных паддинг-байт,
    # а не от длины собранных код-слов (иначе он сдвигается).
    filled = 0
    while len(codewords) < _QR_DATA_CW:
        codewords.append(pad[filled % 2])
        filled += 1
    return codewords


def _qr_stream(payload: bytes) -> Optional[list]:
    """Данные → перемешанный поток код-слов (данные + коррекция)."""
    codewords = _qr_codewords(payload)
    if codewords is None:
        return None
    ec_len = _QR_ECC_CW // len(_QR_BLOCK_DATA)
    blocks = []
    ecs = []
    offset = 0
    for count in _QR_BLOCK_DATA:
        chunk = bytes(codewords[offset:offset + count])
        blocks.append(chunk)
        ecs.append(_rs_ecc(chunk, ec_len))
        offset += count
    # ПЕРЕМЕШИВАНИЕ БЛОКОВ (ISO/IEC 18004, п. 8.6): берём i-й байт из
    # каждого блока по очереди. Блоки одинаковой длины — просто чередуем;
    # короткие (68 байт) заканчиваются раньше, и на последних кругах
    # добавляются только оставшиеся длинные (69 байт).
    stream = []
    for i in range(max(_QR_BLOCK_DATA)):
        for block in blocks:
            if i < len(block):
                stream.append(block[i])
    # Коррекция перемешивается точно так же, но уже по своим блокам.
    for i in range(ec_len):
        for ec in ecs:
            stream.append(ec[i])
    return stream


def _qr_matrix_bits(payload: bytes, mask: int = 0) -> Optional[list]:
    """Строит матрицу QR версии 10, уровня L, заданной маски.

    Возвращает список строк из 0/1 или None, если данные не влезли.
    """
    stream = _qr_stream(payload)
    if stream is None:
        return None

    # матрица; None = свободная клетка
    size = _QR_SIZE
    matrix = [[None] * size for _ in range(size)]
    _add_finder_patterns(matrix)
    _add_alignment_patterns(matrix)
    _add_timing_patterns(matrix)
    # тёмный модуль (рядом с левым нижним глазом)
    _put_if_free(matrix, size - 8, 8, True)
    # резерв под формат
    for i in range(9):
        _put_if_free(matrix, 8, i, False)
        _put_if_free(matrix, i, 8, False)
    for i in range(8):
        _put_if_free(matrix, 8, size - 1 - i, False)
        _put_if_free(matrix, size - 1 - i, 8, False)
    # резерв под версию (6×3 в двух местах)
    for i in range(6):
        for j in range(3):
            _put_if_free(matrix, i, size - 11 + j, False)
            _put_if_free(matrix, size - 11 + j, i, False)

    # данные: змейкой снизу вверх, парами столбцов справа налево
    bit_index = 0
    total_bits = len(stream) * 8
    right = size - 1
    upward = True
    while right > 0:
        if right == 6:      # столбец синхронизации пропускаем ОДИН раз
            right -= 1
        rows = range(size - 1, -1, -1) if upward else range(size)
        for row in rows:
            for col in (right, right - 1):
                if matrix[row][col] is not None:
                    continue
                bit = 0
                if bit_index < total_bits:
                    byte = stream[bit_index // 8]
                    bit = (byte >> (7 - (bit_index % 8))) & 1
                bit_index += 1
                matrix[row][col] = bool(bit ^ _apply_mask(bit, mask, row, col))
        upward = not upward
        right -= 2
    # формат: 15 бит, младший разряд — i = 0
    fmt = _qr_format_bits(mask)
    for i in range(15):
        dark = bool((fmt >> i) & 1)
        # копия №1 — вокруг левого верхнего глаза
        if i < 6:
            matrix[i][8] = dark
        elif i == 6:
            matrix[7][8] = dark
        elif i == 7:
            matrix[8][8] = dark
        elif i == 8:
            matrix[8][7] = dark
        else:
            matrix[8][14 - i] = dark
        # копия №2 — справа сверху и снизу слева
        if i < 8:
            matrix[8][size - 1 - i] = dark
        else:
            matrix[size - 15 + i][8] = dark

    # версия: 18 бит
    vi = _QR_VERSION_INFO
    for i in range(18):
        dark = bool((vi >> i) & 1)
        matrix[i // 3][size - 11 + i % 3] = dark
        matrix[size - 11 + i % 3][i // 3] = dark

    return [[1 if cell else 0 for cell in row] for row in matrix]


def _penalty(matrix) -> int:
    """Штраф по стандарту: чем меньше, тем лучше читается код."""
    size = _QR_SIZE
    score = 0
    # 1) серии одинаковых модулей в строке/столбце (5+ подряд)
    for line in list(matrix) + [list(col) for col in zip(*matrix)]:
        run = 1
        for i in range(1, size):
            if line[i] == line[i - 1]:
                run += 1
            else:
                if run >= 5:
                    score += 3 + (run - 5)
                run = 1
        if run >= 5:
            score += 3 + (run - 5)
    # 2) блоки 2×2 одного цвета
    for r in range(size - 1):
        for c in range(size - 1):
            v = matrix[r][c]
            if v == matrix[r][c + 1] == matrix[r + 1][c] == matrix[r + 1][c + 1]:
                score += 3
    # 3) узор 1:1:3:1:1 (глаз) в неправильном месте
    eye = [1, 0, 1, 1, 1, 0, 1]
    pad = [0, 0, 0, 0]
    for line in list(matrix) + [list(col) for col in zip(*matrix)]:
        for i in range(size - 6):
            if line[i:i + 7] == eye:
                left = line[max(0, i - 4):i]
                right = line[i + 7:i + 11]
                if (len(left) == 4 and left == pad) or (len(right) == 4 and right == pad):
                    score += 40
    # 4) доля тёмных модулей
    dark = sum(sum(row) for row in matrix)
    total = size * size
    percent = dark * 100 // total
    score += 10 * (abs(percent - 50) // 5)
    return score


def qr_encode(text: str) -> Optional[list]:
    """Текст → матрица QR (список строк из 0/1). None, если не влезло.

    Маска выбирается по стандарту: берём ту из восьми, что даёт
    наименьший штраф. С фиксированной маской код тоже читается, но может
    попадать в неудачный случай (например, сплошной «шахматный» рисунок).
    """
    if not isinstance(text, str) or not text:
        return None
    payload = text.encode("utf-8")
    best = None
    best_score = None
    for mask in range(8):
        matrix = _qr_matrix_bits(payload, mask)
        if matrix is None:
            return None
        score = _penalty(matrix)
        if best_score is None or score < best_score:
            best, best_score = matrix, score
    return best


def _png_chunk(tag: bytes, data: bytes) -> bytes:
    body = tag + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)


def render_png(text: str, box: int = 6, margin: int = 4) -> Optional[bytes]:
    """QR-код как PNG (чёрные модули на белом фоне)."""
    mat = qr_encode(text)
    if mat is None:
        return None
    size = len(mat)
    dim = (size + margin * 2) * box
    rows = []
    for py in range(dim):
        row = bytearray([0])  # фильтр PNG «None»
        my = py // box - margin
        for px in range(dim):
            mx = px // box - margin
            dark = 0 <= my < size and 0 <= mx < size and mat[my][mx] == 1
            row += b"\x00\x00\x00" if dark else b"\xff\xff\xff"
        rows.append(bytes(row))
    raw = b"".join(rows)
    png = b"\x89PNG\r\n\x1a\n"
    png += _png_chunk(b"IHDR", struct.pack(">IIBBBBB", dim, dim, 8, 2, 0, 0, 0))
    png += _png_chunk(b"IDAT", zlib.compress(raw, 9))
    png += _png_chunk(b"IEND", b"")
    return png


def qr_data_url(text: str, box: int = 6) -> str:
    """QR как data:image/png — для вставки в HTML приложения."""
    png = render_png(text, box=box)
    if not png:
        return ""
    return "data:image/png;base64," + base64.b64encode(png).decode("ascii")


# ---------------------------------------------------------------------------
# Заказ: сроки и проверки
# ---------------------------------------------------------------------------

def now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def is_expired(created_at, ttl_minutes: Optional[int] = None) -> bool:
    if not isinstance(created_at, dt.datetime):
        return True
    when = created_at if created_at.tzinfo else created_at.replace(tzinfo=dt.timezone.utc)
    ttl = order_ttl_minutes() if ttl_minutes is None else ttl_minutes
    return now() - when > dt.timedelta(minutes=ttl)


def order_state(created_at, status: str, ttl_minutes: Optional[int] = None) -> str:
    """Видимое состояние заказа: pending может «протухнуть» в expired."""
    status = str(status or STATUS_PENDING).lower()
    if status == STATUS_PENDING and is_expired(created_at, ttl_minutes):
        return STATUS_EXPIRED
    return status


if __name__ == "__main__":  # небольшая самопроверка
    print("ЮKassa:", config_hint(), "| способ:", method_label())
    assert kop_to_str(19900) == "199.00"
    assert kop_to_str(5) == "0.05"
    assert format_rub(19900) == "199 ₽"
    assert amount_matches(19900, 19900) and not amount_matches(19900, 19800)
    assert not is_trusted_url("https://evil.example/qr")
    assert is_trusted_url("https://yoomoney.ru/checkout/payments/v2/contract")
    pay = build_payload(1243113299, "m1")
    assert parse_payload(pay) == (1243113299, "m1"), pay
    png = render_png("https://yoomoney.ru/checkout/payments/v2/contract?orderId=ABCDEF")
    assert png and png[:8] == b"\x89PNG\r\n\x1a\n", "png"
    print("QR PNG, байт:", len(png))
    hook = parse_webhook(json.dumps({
        "event": "payment.succeeded",
        "object": {"id": "2f1c", "status": "succeeded",
                   "amount": {"value": "199.00", "currency": "RUB"},
                   "metadata": {"order_token": "a" * 32}},
    }).encode())
    assert hook and hook["amount_kop"] == 19900 and webhook_says_paid(hook["status"], hook["kind"]), hook
    print("sbp sanity: OK")
