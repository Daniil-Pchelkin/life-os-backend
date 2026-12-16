"""LLM-клиент Synapse: OpenAI-совместимый chat/completions с цепочкой провайдеров.

Зачем отдельный модуль
======================
* ``ai.py`` и ``assistant_store.py`` остаются полностью оффлайновыми (их
  проверяет ``check_assistant.py``) — сеть живёт только здесь и в ai_chat.py.
* Провайдер по умолчанию бесплатный и без ключа: Kilo Gateway
  (``https://api.kilo.ai/api/gateway/chat/completions``, модель
  ``kilo-auto/free``, ключ ``anonymous``). В качестве резервных в цепочке
  идут OVH anonymous (gpt-oss-20b) и Pollinations. Всё настраивается env.
* Если все провайдеры недоступны/ответили ошибкой/не уложились в общий
  бюджет, бросается ``LLMError`` — вызывающий код (ai_chat.py) обязан
  поймать её и ответить детерминированным фолбэком.

Настройки (читаются на каждый вызов, чтобы тесты и env-изменения работали
без перезагрузки модуля):
    LLM_API_URL        URL провайдера (полный .../chat/completions или база)
    LLM_MODEL          модель основного провайдера
    LLM_API_KEY        ключ основного провайдера (пусто для Keyless OVH)
    LLM_TIMEOUT        общий бюджет ожидания LLM, секунды (по умолчанию 16)
    LLM_MAX_TOKENS     максимум токенов ответа (по умолчанию 1200)
    LLM_TEMPERATURE    температура (по умолчанию 0.4)
    LLM_FALLBACKS      "url|model|key; url|model|key" или "off"
"""

from __future__ import annotations

import logging
import os
import re
import time
from dataclasses import dataclass
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import httpx

logger = logging.getLogger("axiom.llm")

#: Бесплатный провайдер по умолчанию (проверен 2026-12: без ключа, OpenAI-совместимый).
DEFAULT_API_URL = "https://api.kilo.ai/api/gateway/chat/completions"
DEFAULT_MODEL = "kilo-auto/free"
DEFAULT_KEY = "anonymous"
DEFAULT_TIMEOUT = 16.0
DEFAULT_MAX_TOKENS = 1200
DEFAULT_TEMPERATURE = 0.4
#: Резервные провайдеры: url|model|key через ";". Пустой key — без Authorization.
DEFAULT_FALLBACKS = (
    "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions|gpt-oss-20b|;"
    "https://text.pollinations.ai/openai|openai-fast|"
)
#: Минимальный остаток бюджета, ради которого ещё стоит начинать попытку.
_MIN_ATTEMPT_SECONDS = 0.5


class LLMError(RuntimeError):
    """LLM недоступен: нет провайдеров, таймаут, HTTP-ошибка или пустой ответ."""


@dataclass
class LLMResult:
    content: str
    provider: str
    model: str
    elapsed_ms: int


# ---------------------------------------------------------------------------
# Конфигурация
# ---------------------------------------------------------------------------


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        value = float(str(raw).replace(",", ".").strip())
    except (TypeError, ValueError):
        return default
    if value != value or value <= 0 or value > 600:  # NaN/0/абсурд
        return default
    return value


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        value = int(str(raw).strip())
    except (TypeError, ValueError):
        return default
    if value <= 0:
        return default
    return value


def _endpoint(url: str) -> str:
    """Дописывает путь chat/completions, если дали только базу провайдера."""
    u = (url or "").strip().rstrip("/")
    if not u:
        return ""
    low = u.lower()
    if low.endswith("/chat/completions") or low.endswith("/openai"):
        return u
    host = (urlparse(u).hostname or "").lower()
    if host.endswith("pollinations.ai"):
        return u + "/openai"
    return u + "/chat/completions"


def _default_key(url: str, explicit: Optional[str]) -> str:
    if explicit is not None:
        return explicit.strip()
    host = (urlparse(url).hostname or "").lower()
    if host.endswith("kilo.ai"):
        return DEFAULT_KEY
    return ""


def providers() -> List[Dict[str, str]]:
    """Собирает цепочку провайдеров из env. Без сети."""
    url = (os.getenv("LLM_API_URL") or DEFAULT_API_URL).strip() or DEFAULT_API_URL
    model = (os.getenv("LLM_MODEL") or DEFAULT_MODEL).strip() or DEFAULT_MODEL
    key = _default_key(url, os.getenv("LLM_API_KEY"))
    out: List[Dict[str, str]] = []
    seen = set()

    def _add(raw_url: str, raw_model: str, raw_key: str, name: str) -> None:
        end = _endpoint(raw_url)
        if not end:
            return
        m = (raw_model or "").strip() or DEFAULT_MODEL
        sig = (end, m)
        if sig in seen:
            return
        seen.add(sig)
        out.append({"name": name, "url": end, "model": m, "key": (raw_key or "").strip()})

    _add(url, model, key, "primary")

    raw_fallbacks = os.getenv("LLM_FALLBACKS")
    if raw_fallbacks is None:
        raw_fallbacks = DEFAULT_FALLBACKS
    if raw_fallbacks.strip().lower() not in ("", "off", "0", "none", "disable", "disabled"):
        for i, chunk in enumerate(re.split(r"[;\n]+", raw_fallbacks)):
            chunk = chunk.strip()
            if not chunk:
                continue
            parts = [p.strip() for p in chunk.split("|")]
            if len(parts) < 2:
                continue  # без модели строку не понимаем
            _add(parts[0], parts[1], parts[2] if len(parts) > 2 else "", "fallback%d" % (i + 1))
    return out


def settings() -> Dict[str, Any]:
    """Текущие настройки (без секретов) — для логов и /api/ai/health."""
    return {
        "timeout": _env_float("LLM_TIMEOUT", DEFAULT_TIMEOUT),
        "max_tokens": _env_int("LLM_MAX_TOKENS", DEFAULT_MAX_TOKENS),
        "temperature": _env_float("LLM_TEMPERATURE", DEFAULT_TEMPERATURE),
        "providers": [{"name": p["name"], "model": p["model"]} for p in providers()],
    }


# ---------------------------------------------------------------------------
# Разбор ответа
# ---------------------------------------------------------------------------


def extract_content(data: Any) -> str:
    """Достаёт текст ответа из OpenAI-совместимого JSON. Бросает LLMError."""
    if not isinstance(data, dict):
        raise LLMError("ответ не JSON-объект")
    choices = data.get("choices")
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        raise LLMError("в ответе нет choices")
    first = choices[0]
    message = first.get("message")
    content: Any = None
    if isinstance(message, dict):
        content = message.get("content")
    if content is None:
        content = first.get("text")
    if isinstance(content, list):
        # Некоторые провайдеры отдают content частями: [{"type":"text","text":"..."}]
        pieces = []
        for part in content:
            if isinstance(part, dict) and isinstance(part.get("text"), str):
                pieces.append(part["text"])
            elif isinstance(part, str):
                pieces.append(part)
        content = "".join(pieces)
    if not isinstance(content, str) or not content.strip():
        raise LLMError("пустой ответ модели")
    return content.strip()


def _headers(provider: Dict[str, str]) -> Dict[str, str]:
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if provider.get("key"):
        headers["Authorization"] = "Bearer " + provider["key"]
    return headers


def _payload(provider: Dict[str, str], messages: List[Dict[str, str]],
             max_tokens: int, temperature: float) -> Dict[str, Any]:
    return {
        "model": provider["model"],
        "messages": messages,
        "max_tokens": int(max_tokens),
        "temperature": float(temperature),
    }


def _short_error(exc: BaseException) -> str:
    text = re.sub(r"\s+", " ", str(exc) or exc.__class__.__name__).strip()
    return text[:160]


def _attempt_budget(index: int, total: int, remaining: float) -> float:
    """Сколько ждать текущего провайдера: основному — большая часть бюджета."""
    if index >= total - 1:
        return remaining
    return max(2.5, remaining * 0.65)


# ---------------------------------------------------------------------------
# Синхронный и асинхронный вызовы
# ---------------------------------------------------------------------------


def chat(messages: List[Dict[str, str]], *, timeout: Optional[float] = None,
         max_tokens: Optional[int] = None,
         temperature: Optional[float] = None) -> LLMResult:
    """Синхронный вызов. Возвращает LLMResult или бросает LLMError."""
    budget = _env_float("LLM_TIMEOUT", DEFAULT_TIMEOUT) if timeout is None else float(timeout)
    mt = _env_int("LLM_MAX_TOKENS", DEFAULT_MAX_TOKENS) if max_tokens is None else int(max_tokens)
    temp = _env_float("LLM_TEMPERATURE", DEFAULT_TEMPERATURE) if temperature is None else float(temperature)
    chain = providers()
    if not chain:
        raise LLMError("LLM не настроен")
    deadline = time.monotonic() + max(0.5, budget)
    errors: List[str] = []
    started = time.monotonic()
    with httpx.Client(follow_redirects=False) as client:
        for i, provider in enumerate(chain):
            remaining = deadline - time.monotonic()
            if remaining < _MIN_ATTEMPT_SECONDS:
                errors.append("timeout")
                break
            per = _attempt_budget(i, len(chain), remaining)
            t0 = time.monotonic()
            try:
                resp = client.post(provider["url"],
                                   json=_payload(provider, messages, mt, temp),
                                   headers=_headers(provider), timeout=min(per, remaining))
                if resp.status_code >= 400:
                    errors.append("%s HTTP %s" % (provider["model"], resp.status_code))
                    logger.warning("llm: %s HTTP %s: %s", provider["name"], resp.status_code,
                                   (resp.text or "")[:200])
                    continue
                try:
                    data = resp.json()
                except ValueError as exc:
                    errors.append("%s: не JSON" % provider["model"])
                    logger.warning("llm: %s ответ не JSON: %s", provider["name"], _short_error(exc))
                    continue
                content = extract_content(data)
                return LLMResult(content=content, provider=provider["name"],
                                 model=provider["model"], elapsed_ms=int((time.monotonic() - t0) * 1000))
            except (httpx.TimeoutException, httpx.HTTPError, LLMError) as exc:
                errors.append("%s: %s" % (provider["model"], _short_error(exc)))
                logger.warning("llm: %s не ответил: %s", provider["name"], _short_error(exc))
                continue
    logger.warning("llm: все провайдеры недоступны (%s)", "; ".join(errors[-4:]))
    raise LLMError("LLM unavailable: " + "; ".join(errors[-4:] or ["timeout"]))


async def achat(messages: List[Dict[str, str]], *, timeout: Optional[float] = None,
                max_tokens: Optional[int] = None,
                temperature: Optional[float] = None) -> LLMResult:
    """Асинхронный вызов — для FastAPI-эндпоинтов и aiogram-хендлеров."""
    budget = _env_float("LLM_TIMEOUT", DEFAULT_TIMEOUT) if timeout is None else float(timeout)
    mt = _env_int("LLM_MAX_TOKENS", DEFAULT_MAX_TOKENS) if max_tokens is None else int(max_tokens)
    temp = _env_float("LLM_TEMPERATURE", DEFAULT_TEMPERATURE) if temperature is None else float(temperature)
    chain = providers()
    if not chain:
        raise LLMError("LLM не настроен")
    deadline = time.monotonic() + max(0.5, budget)
    errors: List[str] = []
    started = time.monotonic()
    async with httpx.AsyncClient(follow_redirects=False) as client:
        for i, provider in enumerate(chain):
            remaining = deadline - time.monotonic()
            if remaining < _MIN_ATTEMPT_SECONDS:
                errors.append("timeout")
                break
            per = _attempt_budget(i, len(chain), remaining)
            t0 = time.monotonic()
            try:
                resp = await client.post(provider["url"],
                                         json=_payload(provider, messages, mt, temp),
                                         headers=_headers(provider), timeout=min(per, remaining))
                if resp.status_code >= 400:
                    errors.append("%s HTTP %s" % (provider["model"], resp.status_code))
                    logger.warning("llm: %s HTTP %s: %s", provider["name"], resp.status_code,
                                   (resp.text or "")[:200])
                    continue
                try:
                    data = resp.json()
                except ValueError as exc:
                    errors.append("%s: не JSON" % provider["model"])
                    logger.warning("llm: %s ответ не JSON: %s", provider["name"], _short_error(exc))
                    continue
                content = extract_content(data)
                return LLMResult(content=content, provider=provider["name"],
                                 model=provider["model"], elapsed_ms=int((time.monotonic() - t0) * 1000))
            except (httpx.TimeoutException, httpx.HTTPError, LLMError) as exc:
                errors.append("%s: %s" % (provider["model"], _short_error(exc)))
                logger.warning("llm: %s не ответил: %s", provider["name"], _short_error(exc))
                continue
    logger.warning("llm: все провайдеры недоступны (%s)", "; ".join(errors[-4:]))
    raise LLMError("LLM unavailable: " + "; ".join(errors[-4:] or ["timeout"]))
