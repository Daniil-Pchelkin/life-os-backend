"""ИИ-ассистент Synapse: чат по данным приложения, действия с подтверждением, API.

Архитектура
===========
* ``llm.py`` — сеть: OpenAI-совместимый клиент с цепочкой бесплатных
  провайдеров и общим таймаутом. Здесь сети нет вообще (все вызовы — через
  ``llm.chat`` / ``llm.achat``), поэтому модуль легко тестировать с мок-LLM.
* Сводка состояния ``build_context`` — компактный текст о пользователе:
  сон, настроение, энергия, питание/вода/вес, привычки, финансы, план дня,
  цели, дневник, тренировки, симптомы, рекорды, учёба. Именно она уходит
  в системный промпт, так что модель отвечает по данным, а не по догадкам.
* LLM отвечает строгим JSON: ``{"reply": "...", "actions": [...]}``. Действия
  НИКОГДА не применяются из ответа модели напрямую: ``normalize_action``
  проверяет тип и поля по белому списку, а применение — только отдельным
  подтверждённым запросом ``POST /api/ai/apply`` (кнопка в чате/боте).
* Если LLM недоступен/ответил мусором/не уложился в таймаут — работает
  детерминированный слой ``fallback_answer``: разбор просьб по правилам и
  ответы о состоянии по тем же данным. Пользователь всегда получает ответ.
* ``apply_actions`` пишет в те же структуры, что читают модули фронтенда:
  ``moodLog``, ``sleepLog``, ``habits``/``habitLog``, ``diary``, ``goals``,
  ``records``/``recordHistory``, ``modules.calories``, ``modules.finance``,
  ``modules.coach2.manual``, ``modules.energy.points``.

API (роутер подключается в main.py: ``app.include_router(ai_chat.router)``):
    POST /api/ai/chat     {"message": str, "history": [{"role","content"}]}
                          -> {"reply", "actions", "rejected", "source", ...}
    POST /api/ai/apply    {"actions": [...]}  -> изменённое состояние
    GET  /api/ai/examples -> примеры вопросов/команд
Алиасы без /api (``/ai/chat`` и т.д.) — на случай базового URL без префикса.
Авторизация — как у остального API: ``X-App-Token`` или ``X-Telegram-Init-Data``
через ленивый вызов ``main.current_identity`` / ``main.require_active_access``.
"""

from __future__ import annotations

import asyncio
import datetime as dt
import hashlib
import json
import logging
import os
import re
import secrets
import string
import threading
import time
from collections import OrderedDict
from typing import Any, Dict, List, Literal, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

import ai
import ai_insights
import llm
import userstate

logger = logging.getLogger("axiom.ai_chat")

# ===========================================================================
# Константы
# ===========================================================================

#: Максимальная длина сообщения пользователя (как у голосового помощника).
MAX_MESSAGE = 1200
#: Озвучка ответов ассистента женским нейроголосом, как в рекламном ролике.
#: Синтез идёт на сервере (edge-tts): единый голос на всех устройствах.
TTS_VOICE = "ru-RU-SvetlanaNeural"
TTS_RATE = "-8%"
TTS_PITCH = "+3Hz"
TTS_MAX_CHARS = 1500
TTS_TIMEOUT_SECONDS = 25.0
TTS_CACHE_LIMIT = 24
_TTS_CACHE: "OrderedDict[str, bytes]" = OrderedDict()
_TTS_CACHE_LOCK = threading.Lock()
#: Если edge-tts недоступен с этого IP (VPS), не ждём таймаут на каждой озвучке.
_EDGE_TTS_DOWN_UNTIL = 0.0
#: Сколько прошлых реплик принимаем к контексту LLM (и сколько символов).
MAX_HISTORY_TURNS = 16
MAX_HISTORY_CHARS = 8000
MAX_TURN_CHARS = 2000
#: Ограничения на действия.
MAX_ACTIONS = 12
MAX_REPLY_CHARS = 2500
#: Сколько символов сводки состояния уходит в промпт.
CONTEXT_MAX_CHARS = 5500
#: Дневной лимит обращений к LLM на пользователя (на процесс).
DAILY_LIMIT_DEFAULT = 150

NOTICE_FALLBACK = "ИИ сейчас временно недоступен — отвечаю по данным приложения."

EXAMPLES = [
    "Почему я не могу уснуть?",
    "Как у меня с энергией и настроением за неделю?",
    "Добавь задачу: английский 20 минут, в 19:00",
    "Запиши: настроение 7, выпил 2 литра воды",
    "Сколько я потратил за неделю и на что?",
    "Отметь привычку «Чтение» и запиши вес 78,5",
]

GREETING = (
    "Привет! Я Synapse — твой ИИ-помощник. Вижу твои записи в приложении: сон, "
    "настроение, энергию, питание, привычки, финансы, план и цели. Спрашивай что "
    "угодно о саморазвитии — отвечу по твоим данным. А ещё могу записать: просто "
    "попроси «добавь задачу…», «запиши вес 78,5», «настроение 7»."
)

# ===========================================================================
# Мелкие утилиты
# ===========================================================================

_WEEKDAYS = ["понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"]
_MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля",
               "августа", "сентября", "октября", "ноября", "декабря"]
_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _today(today: Optional[dt.date] = None) -> dt.date:
    if isinstance(today, dt.datetime):
        return today.date()
    if isinstance(today, dt.date):
        return today
    return dt.date.today()


def _as_dict(value: Any) -> Dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _as_list(value: Any) -> List[Any]:
    return value if isinstance(value, list) else []


def _num(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    try:
        out = float(str(value).replace(",", ".")) if isinstance(value, str) else float(value)
    except (TypeError, ValueError):
        return None
    if out != out or out in (float("inf"), float("-inf")):
        return None
    return out


def _parse_iso(value: Any) -> Optional[dt.date]:
    if not isinstance(value, str):
        return None
    text = value.strip()
    try:
        return dt.date.fromisoformat(text[:10])
    except ValueError:
        pass
    m = re.match(r"^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$", text)
    if m:
        year = int(m.group(3))
        if year < 100:
            year += 2000
        try:
            return dt.date(year, int(m.group(2)), int(m.group(1)))
        except ValueError:
            return None
    return None


def _clean_plain(value: Any, limit: int) -> str:
    """Текст без управляющих символов, схлопнутые пробелы, обрезка."""
    if not isinstance(value, str):
        return ""
    text = _CTRL_RE.sub("", value).replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    if len(text) > limit:
        text = text[:limit].rstrip()
    return text


def _one_line(value: Any, limit: int) -> str:
    return re.sub(r"\s+", " ", _clean_plain(value, limit)).strip()


def _fmt_num(value: float) -> str:
    if abs(value - round(value)) < 1e-9:
        return str(int(round(value)))
    return ("%.2f" % value).rstrip("0").rstrip(".")


def _fmt_money(value: float) -> str:
    rounded = int(round(value))
    return "{:,}".format(rounded).replace(",", " ") + " ₽"


def _new_id(prefix: str) -> str:
    alphabet = string.ascii_lowercase + string.digits
    return prefix + "".join(secrets.choice(alphabet) for _ in range(8))


def _modules(state: Dict[str, Any]) -> Dict[str, Any]:
    mods = state.get("modules")
    if not isinstance(mods, dict):
        mods = {}
        state["modules"] = mods
    return mods


def _module(state: Dict[str, Any], name: str) -> Dict[str, Any]:
    mods = _modules(state)
    store = mods.get(name)
    if not isinstance(store, dict):
        store = {}
        mods[name] = store
    return store


def _sorted_dated(rows: List[Any], key: str = "date") -> List[Tuple[dt.date, Dict[str, Any]]]:
    out: List[Tuple[dt.date, Dict[str, Any]]] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        day = _parse_iso(row.get(key))
        if day is not None:
            out.append((day, row))
    out.sort(key=lambda item: item[0])
    return out


# ===========================================================================
# Каталоги: рекорды, категории финансов, привычки
# ===========================================================================

RECORD_DEFS: Dict[str, Dict[str, Any]] = {
    "pushups": {"title": "Отжимания", "unit": "раз", "lower": False, "min": 1, "max": 100000},
    "pullups": {"title": "Подтягивания", "unit": "раз", "lower": False, "min": 1, "max": 100000},
    "squats": {"title": "Приседания", "unit": "раз", "lower": False, "min": 1, "max": 100000},
    "plank": {"title": "Планка", "unit": "сек", "lower": False, "min": 1, "max": 100000},
    "abs": {"title": "Пресс", "unit": "раз", "lower": False, "min": 1, "max": 100000},
    "jump": {"title": "Прыжки на месте", "unit": "раз", "lower": False, "min": 1, "max": 100000},
    "burpees": {"title": "Берпи", "unit": "раз", "lower": False, "min": 1, "max": 100000},
    "run": {"title": "Бег 1 км", "unit": "мин", "lower": True, "min": 1, "max": 600},
    "lung": {"title": "Задержка дыхания", "unit": "сек", "lower": False, "min": 5, "max": 3600},
    "flex": {"title": "Наклон вперёд", "unit": "см", "lower": False, "min": 0, "max": 200},
}
_RECORD_ALIASES = {
    "pushups": "pushups", "push-ups": "pushups", "pushups": "pushups", "отжимания": "pushups",
    "отжиманий": "pushups", "отжимание": "pushups", "отжался": "pushups",
    "pullups": "pullups", "pull-ups": "pullups", "подтягивания": "pullups",
    "подтягиваний": "pullups", "подтягивание": "pullups",
    "squats": "squats", "приседания": "squats", "приседаний": "squats", "присед": "squats",
    "plank": "plank", "планка": "plank", "планку": "plank",
    "abs": "abs", "пресс": "abs", "пресса": "abs",
    "jump": "jump", "jumping": "jump", "прыжки": "jump", "прыжки на месте": "jump",
    "burpees": "burpees", "берпи": "burpees",
    "run": "run", "бег": "run", "бег 1 км": "run", "бег 1km": "run", "бег 1 км.": "run",
    "lung": "lung", "задержка дыхания": "lung", "задержка": "lung", "дыхание": "lung",
    "flex": "flex", "наклон": "flex", "наклон вперёд": "flex", "наклон вперед": "flex",
}

FINANCE_EXPENSE_CATS = ["food", "groceries", "transport", "housing", "health", "sport",
                        "study", "clothes", "tech", "fun", "subs", "comm", "gifts", "other"]
FINANCE_INCOME_CATS = ["salary", "side", "gift_in", "debt_back", "other_in"]
FINANCE_CAT_NAMES = {
    "food": "Еда", "groceries": "Продукты", "transport": "Транспорт",
    "housing": "Жильё и коммуналка", "health": "Здоровье", "sport": "Спорт",
    "study": "Учёба", "clothes": "Одежда", "tech": "Техника", "fun": "Развлечения",
    "subs": "Подписки", "comm": "Связь и интернет", "gifts": "Подарки",
    "other": "Прочее", "salary": "Зарплата", "side": "Подработка",
    "gift_in": "Подарок", "debt_back": "Возврат долга", "other_in": "Прочее",
}
_FINANCE_CAT_ALIASES = {
    "food": "food", "еда": "food", "еду": "food", "кафе": "food",
    "groceries": "groceries", "продукты": "groceries", "продуктов": "groceries",
    "transport": "transport", "транспорт": "transport", "такси": "transport",
    "housing": "housing", "жильё": "housing", "жилье": "housing", "квартира": "housing",
    "health": "health", "здоровье": "health", "аптека": "health",
    "sport": "sport", "спорт": "sport", "зал": "sport",
    "study": "study", "учёба": "study", "учеба": "study", "книги": "study",
    "clothes": "clothes", "одежда": "clothes", "одежду": "clothes",
    "tech": "tech", "техника": "tech", "технику": "tech",
    "fun": "fun", "развлечения": "fun", "кино": "fun",
    "subs": "subs", "подписки": "subs", "подписка": "subs",
    "comm": "comm", "связь": "comm", "интернет": "comm",
    "gifts": "gifts", "подарки": "gifts", "подарок": "gifts",
    "other": "other", "прочее": "other", "другое": "other",
    "salary": "salary", "зарплата": "salary", "зарплату": "salary",
    "side": "side", "подработка": "side", "фриланс": "side", "freelance": "side",
    "gift_in": "gift_in", "подарок деньгами": "gift_in", "подарили": "gift_in",
    "debt_back": "debt_back", "возврат долга": "debt_back", "долг": "debt_back",
    "other_in": "other_in", "прочий доход": "other_in",
}
_GOAL_HORIZONS = {"year": "year", "month": "month", "day": "day",
                  "год": "year", "месяц": "month", "день": "day"}
_HORIZON_NAMES = {"year": "год", "month": "месяц", "day": "день"}


# ===========================================================================
# Действия: схема, валидация, описание
# ===========================================================================


class ActionError(ValueError):
    """Действие не прошло проверку (текст — для человека)."""


def _need_number(raw: Dict[str, Any], keys: Tuple[str, ...], label: str) -> float:
    for key in keys:
        if key in raw and raw[key] is not None:
            value = _num(raw[key])
            if value is not None:
                return value
    raise ActionError("не указано число: " + label)


def _bounded(value: float, lo: float, hi: float, label: str) -> float:
    if value < lo or value > hi:
        raise ActionError("%s должно быть от %s до %s" % (label, _fmt_num(lo), _fmt_num(hi)))
    return value


def _parse_time(value: Any) -> str:
    if not isinstance(value, str):
        raise ActionError("время должно быть в формате ЧЧ:ММ")
    m = re.match(r"^\s*(\d{1,2}):(\d{2})\s*$", value)
    if not m:
        raise ActionError("время должно быть в формате ЧЧ:ММ")
    hour, minute = int(m.group(1)), int(m.group(2))
    if hour > 23 or minute > 59:
        raise ActionError("время должно быть в формате ЧЧ:ММ")
    return "%02d:%02d" % (hour, minute)


def _resolve_exercise(value: Any) -> str:
    if not isinstance(value, str):
        raise ActionError("не указано упражнение для рекорда")
    key = re.sub(r"\s+", " ", value.strip().lower().replace("ё", "е"))
    ex = _RECORD_ALIASES.get(key) or (key if key in RECORD_DEFS else None)
    if not ex:
        raise ActionError("неизвестное упражнение «%s»" % _one_line(value, 40))
    return ex


def _resolve_finance_cat(kind: str, value: Any) -> str:
    default = "other" if kind == "expense" else "other_in"
    if not isinstance(value, str) or not value.strip():
        return default
    key = value.strip().lower().replace("ё", "е")
    cat = _FINANCE_CAT_ALIASES.get(key)
    allowed = FINANCE_EXPENSE_CATS if kind == "expense" else FINANCE_INCOME_CATS
    if cat and cat in allowed:
        return cat
    return default


def normalize_action(raw: Any) -> Dict[str, Any]:
    """Проверяет одно действие и возвращает канонический словарь.

    Лишние поля от LLM отбрасываются: в результат попадают только поля из
    белого списка для конкретного типа. Неизвестный тип — ошибка.
    """
    if not isinstance(raw, dict):
        raise ActionError("действие должно быть объектом")
    typ = raw.get("type")
    if not isinstance(typ, str) or not typ.strip():
        raise ActionError("не указан тип действия")
    typ = typ.strip().lower()

    if typ == "task":
        title = _one_line(raw.get("title") if raw.get("title") is not None else raw.get("text"), 140)
        if not title:
            raise ActionError("у задачи нет названия")
        time_value: Optional[str] = None
        raw_time = raw.get("time")
        if raw_time not in (None, ""):
            time_value = _parse_time(raw_time)
        raw_dur = raw.get("duration") if raw.get("duration") is not None else raw.get("minutes")
        duration = 30
        if raw_dur not in (None, ""):
            dv = _num(raw_dur)
            if dv is None:
                raise ActionError("длительность задачи должна быть числом минут")
            duration = int(round(_bounded(dv, 5, 240, "Длительность")))
        note = _one_line(raw.get("note"), 280)
        out: Dict[str, Any] = {"type": "task", "title": title, "time": time_value,
                               "duration": duration, "note": note}

    elif typ == "record":
        exercise = _resolve_exercise(raw.get("exercise") if raw.get("exercise") is not None else raw.get("id"))
        meta = RECORD_DEFS[exercise]
        value = _need_number(raw, ("value", "amount"), "значение рекорда")
        value = _bounded(value, meta["min"], meta["max"], "Значение рекорда")
        out = {"type": "record", "exercise": exercise, "value": int(round(value))}

    elif typ == "energy":
        value = _need_number(raw, ("value",), "уровень энергии")
        value = _bounded(value, 1, 10, "Энергия")
        out = {"type": "energy", "value": int(round(value))}

    elif typ == "mood":
        value = _need_number(raw, ("value",), "настроение")
        value = _bounded(value, 1, 10, "Настроение")
        out = {"type": "mood", "value": int(round(value)), "note": _one_line(raw.get("note"), 300)}

    elif typ == "weight":
        value = _need_number(raw, ("value", "kg"), "вес")
        value = _bounded(value, 20, 400, "Вес")
        out = {"type": "weight", "value": round(value, 1)}

    elif typ == "water":
        value = _need_number(raw, ("ml", "value"), "объём воды")
        value = _bounded(value, 50, 5000, "Вода")
        out = {"type": "water", "ml": int(round(value))}

    elif typ == "habit":
        title = _one_line(raw.get("title") if raw.get("title") is not None else raw.get("name"), 80)
        if not title:
            raise ActionError("у привычки нет названия")
        raw_count = raw.get("count")
        count = 1
        if raw_count not in (None, ""):
            cv = _num(raw_count)
            if cv is None:
                raise ActionError("количество должно быть числом")
            count = int(round(_bounded(cv, 1, 20, "Количество")))
        out = {"type": "habit", "title": title, "count": count}

    elif typ == "diary":
        text = _one_line(raw.get("text") if raw.get("text") is not None else raw.get("note"), 1500)
        if not text:
            raise ActionError("пустая запись в дневник")
        mood_raw = raw.get("mood")
        mood: Optional[int] = None
        if mood_raw not in (None, ""):
            mv = _num(mood_raw)
            if mv is None:
                raise ActionError("настроение должно быть числом от 1 до 10")
            mood = int(round(_bounded(mv, 1, 10, "Настроение")))
        out = {"type": "diary", "text": text, "mood": mood}

    elif typ == "goal":
        title = _one_line(raw.get("title") if raw.get("title") is not None else raw.get("text"), 140)
        if not title:
            raise ActionError("у цели нет названия")
        raw_h = raw.get("horizon")
        if isinstance(raw_h, str) and raw_h.strip():
            horizon = _GOAL_HORIZONS.get(raw_h.strip().lower())
            if not horizon:
                raise ActionError("горизонт цели: year, month или day")
        else:
            horizon = "month"
        out = {"type": "goal", "title": title, "horizon": horizon}

    elif typ == "finance":
        raw_kind = raw.get("kind")
        kind = None
        if isinstance(raw_kind, str):
            k = raw_kind.strip().lower()
            kind = {"expense": "expense", "income": "income", "расход": "expense", "доход": "income"}.get(k)
        if not kind:
            raise ActionError("вид операции: expense или income")
        amount = _need_number(raw, ("amount", "value"), "сумма")
        amount = _bounded(amount, 0.01, 100_000_000, "Сумма")
        amount = round(amount, 2)
        cat = _resolve_finance_cat(kind, raw.get("category") if raw.get("category") is not None else raw.get("cat"))
        out = {"type": "finance", "kind": kind, "amount": amount, "category": cat,
               "note": _one_line(raw.get("note"), 200)}

    elif typ == "sleep":
        quality_raw = raw.get("quality")
        quality = 3
        if quality_raw not in (None, ""):
            qv = _num(quality_raw)
            if qv is None:
                raise ActionError("качество сна должно быть числом от 1 до 5")
            quality = int(round(_bounded(qv, 1, 5, "Качество сна")))
        bed = raw.get("bed")
        wake = raw.get("wake")
        bed_s = _parse_time(bed) if isinstance(bed, str) and bed.strip() else ""
        wake_s = _parse_time(wake) if isinstance(wake, str) and wake.strip() else ""
        hours_raw = raw.get("hours")
        hours: Optional[float] = None
        if hours_raw not in (None, ""):
            hv = _num(hours_raw)
            if hv is None:
                raise ActionError("часы сна должны быть числом")
            hours = round(_bounded(hv, 0.5, 16, "Часы сна"), 1)
        if bed_s and wake_s:
            bed_m = int(bed_s[:2]) * 60 + int(bed_s[3:])
            wake_m = int(wake_s[:2]) * 60 + int(wake_s[3:])
            diff = wake_m - bed_m
            if diff <= 0:
                diff += 24 * 60
            hours = round(diff / 60.0, 1)
            if hours < 0.5 or hours > 16:
                raise ActionError("между «лёг» и «встал» должно быть от 0,5 до 16 часов")
        if hours is None:
            raise ActionError("для сна нужны часы или время «лёг» и «встал»")
        if not (bed_s and wake_s):
            bed_s, wake_s = "", ""
        out = {"type": "sleep", "bed": bed_s, "wake": wake_s, "hours": hours, "quality": quality}

    else:
        raise ActionError("неизвестный тип действия «%s»" % _one_line(typ, 30))

    out["summary"] = describe_action(out)
    return out


def describe_action(action: Dict[str, Any]) -> str:
    """Короткая строка «что будет записано» для карточки подтверждения."""
    typ = action.get("type")
    if typ == "task":
        s = "Задача в план дня: «%s»" % action.get("title", "")
        extras = []
        if action.get("time"):
            extras.append("на %s" % action["time"])
        if action.get("duration"):
            extras.append("%s мин" % action["duration"])
        if extras:
            s += " (" + ", ".join(extras) + ")"
        return s
    if typ == "record":
        meta = RECORD_DEFS.get(action.get("exercise", ""), {})
        return "Рекорд: %s — %s %s" % (meta.get("title", action.get("exercise", "")),
                                       _fmt_num(_num(action.get("value")) or 0), meta.get("unit", ""))
    if typ == "energy":
        return "Энергия: %s/10" % action.get("value")
    if typ == "mood":
        s = "Настроение: %s/10" % action.get("value")
        if action.get("note"):
            s += " — «%s»" % _one_line(action["note"], 80)
        return s
    if typ == "weight":
        return "Вес: %s кг" % _fmt_num(_num(action.get("value")) or 0)
    if typ == "water":
        return "Вода: +%s мл" % action.get("ml")
    if typ == "habit":
        s = "Привычка: «%s» — отметить сегодня" % action.get("title", "")
        if int(action.get("count") or 1) != 1:
            s += " ×%s" % action.get("count")
        return s
    if typ == "diary":
        text = action.get("text", "")
        short = text if len(text) <= 80 else text[:79].rstrip() + "…"
        return "Запись в дневник: «%s»" % short
    if typ == "goal":
        h = _HORIZON_NAMES.get(action.get("horizon", "month"), "месяц")
        return "Цель (горизонт — %s): «%s»" % (h, action.get("title", ""))
    if typ == "finance":
        kind = "Расход" if action.get("kind") == "expense" else "Доход"
        s = "%s: %s" % (kind, _fmt_money(_num(action.get("amount")) or 0))
        if action.get("category"):
            s += " · %s" % FINANCE_CAT_NAMES.get(action["category"], action["category"])
        if action.get("note"):
            s += " — «%s»" % _one_line(action["note"], 60)
        return s
    if typ == "sleep":
        s = "Сон: %s ч" % _fmt_num(_num(action.get("hours")) or 0)
        if action.get("bed") and action.get("wake"):
            s += " (лёг %s, встал %s)" % (action["bed"], action["wake"])
        return s
    return str(typ or "действие")


def normalize_actions(raw_actions: Any) -> Tuple[List[Dict[str, Any]], List[Dict[str, str]]]:
    """Валидирует список действий. Возвращает (годные, отклонённые с причиной)."""
    accepted: List[Dict[str, Any]] = []
    rejected: List[Dict[str, str]] = []
    if not isinstance(raw_actions, list):
        if raw_actions in (None, []):
            return accepted, rejected
        return accepted, [{"summary": "действия", "reason": "действия должны быть списком"}]
    seen = set()
    for i, item in enumerate(raw_actions):
        if i >= MAX_ACTIONS:
            rejected.append({"summary": "действие", "reason": "слишком много действий за раз (максимум %d)" % MAX_ACTIONS})
            break
        try:
            norm = normalize_action(item)
        except ActionError as exc:
            summary = ""
            if isinstance(item, dict):
                raw = item.get("title") or item.get("exercise") or item.get("text") or item.get("type") or ""
                summary = _one_line(raw if isinstance(raw, str) else str(raw), 60)
            rejected.append({"summary": summary or "действие", "reason": str(exc)})
            continue
        sig = json.dumps({k: v for k, v in norm.items() if k != "summary"}, ensure_ascii=False, sort_keys=True)
        if sig in seen:
            rejected.append({"summary": norm.get("summary", "действие"), "reason": "повтор действия"})
            continue
        seen.add(sig)
        accepted.append(norm)
    return accepted, rejected


# ===========================================================================
# Применение действий к состоянию (только после подтверждения)
# ===========================================================================


def _apply_one(state: Dict[str, Any], a: Dict[str, Any], today: dt.date,
               now_iso: str, now_ms: int) -> Optional[str]:
    """Применяет одно нормализованное действие. Возвращает причину пропуска или None."""
    day_iso = today.isoformat()
    typ = a["type"]

    if typ == "task":
        coach = _module(state, "coach2")
        manual = coach.get("manual")
        if not isinstance(manual, list):
            manual = []
            coach["manual"] = manual
        if coach.get("date") != day_iso:
            old_date = coach.get("date")
            if isinstance(old_date, str) and old_date and old_date != day_iso and manual:
                coach["last"] = {"date": old_date, "focus": coach.get("focus") or "",
                                 "tasks": manual}
            manual = []
            coach["manual"] = manual
            coach["date"] = day_iso
            coach["focus"] = coach.get("focus") if isinstance(coach.get("focus"), str) else ""
        valid = [t for t in manual if isinstance(t, dict)]
        if len(valid) >= 60:
            return "в плане уже 60 задач — больше не поместится"
        wanted = a["title"].strip().lower()
        for t in valid:
            if isinstance(t.get("title"), str) and t["title"].strip().lower() == wanted:
                return "такая задача уже есть в плане на сегодня"
        task = {
            "id": _new_id("mt"), "title": a["title"], "time": a.get("time") or "",
            "dur": int(a.get("duration") or 30), "note": a.get("note") or "",
            "done": False, "doneAt": None, "createdAt": now_ms,
        }
        placed = False
        if task["time"]:
            for i, row in enumerate(manual):
                if isinstance(row, dict) and isinstance(row.get("time"), str) and row["time"] and row["time"] > task["time"]:
                    manual.insert(i, task)
                    placed = True
                    break
        if not placed:
            manual.append(task)
        return None

    if typ == "energy":
        energy = _module(state, "energy")
        points = energy.get("points")
        if not isinstance(points, list):
            points = []
            energy["points"] = points
        points.append({"d": day_iso, "t": dt.datetime.now().strftime("%H:%M"),
                       "v": int(a["value"]) * 10})
        energy["ver"] = 1
        return None

    if typ == "mood":
        log = state.get("moodLog")
        if not isinstance(log, list):
            log = []
            state["moodLog"] = log
        for entry in log:
            if isinstance(entry, dict) and entry.get("date") == day_iso:
                entry["score"] = a["value"]
                if a.get("note"):
                    entry["note"] = a["note"]
                break
        else:
            log.append({"date": day_iso, "score": a["value"], "note": a.get("note") or "",
                        "energy": None, "anxiety": None})
        return None

    if typ == "weight":
        cal = _module(state, "calories")
        profile = cal.get("profile")
        if not isinstance(profile, dict):
            profile = {"sex": "", "age": 0, "height": 0, "weight": 0}
            cal["profile"] = profile
        profile["weight"] = a["value"]
        health = state.get("health")
        if isinstance(health, dict):
            health["weight"] = _fmt_num(a["value"])
        return None

    if typ == "water":
        cal = _module(state, "calories")
        water = cal.get("water")
        if not isinstance(water, list):
            water = []
            cal["water"] = water
        for row in water:
            if isinstance(row, dict) and row.get("d") == day_iso:
                base = _num(row.get("ml")) or 0
                row["ml"] = int(base) + int(a["ml"])
                break
        else:
            water.append({"d": day_iso, "ml": int(a["ml"])})
        return None

    if typ == "habit":
        habits = state.get("habits")
        if not isinstance(habits, list):
            habits = []
            state["habits"] = habits
        wanted = re.sub(r"\s+", " ", a["title"].strip().lower().replace("ё", "е"))
        found = None
        for h in habits:
            if isinstance(h, dict) and isinstance(h.get("name"), str):
                name = re.sub(r"\s+", " ", h["name"].strip().lower().replace("ё", "е"))
                if name == wanted:
                    found = h
                    break
        if found is None:
            found = {"id": _new_id("h"), "name": a["title"], "kind": "good", "unit": "раз",
                     "dailyLimit": None, "costPerUnit": None, "startedAt": day_iso,
                     "quitDate": None, "notes": "", "createdAt": now_iso, "target": None}
            habits.append(found)
        hid = found.get("id")
        if not isinstance(hid, str) or not hid:
            return "у привычки нет идентификатора"
        log = state.get("habitLog")
        if not isinstance(log, list):
            log = []
            state["habitLog"] = log
        for row in log:
            if (isinstance(row, dict) and row.get("date") == day_iso
                    and row.get("habitId") == hid):
                row["count"] = int(_num(row.get("count")) or 0) + int(a.get("count") or 1)
                break
        else:
            log.append({"date": day_iso, "habitId": hid, "count": int(a.get("count") or 1)})
        return None

    if typ == "diary":
        log = state.get("diary")
        if not isinstance(log, list):
            log = []
            state["diary"] = log
        for entry in log:
            if isinstance(entry, dict) and entry.get("date") == day_iso:
                old = entry.get("text") if isinstance(entry.get("text"), str) else ""
                entry["text"] = (old + "\n\n" + a["text"]).strip() if old else a["text"]
                if a.get("mood") is not None:
                    entry["mood"] = a["mood"]
                entry["createdAt"] = now_iso
                break
        else:
            log.append({"date": day_iso, "text": a["text"], "mood": a.get("mood"),
                        "tags": [], "createdAt": now_iso})
        return None

    if typ == "goal":
        goals = state.get("goals")
        if not isinstance(goals, list):
            goals = []
            state["goals"] = goals
        goals.append({"id": _new_id("g"), "title": a["title"], "horizon": a["horizon"],
                      "done": False, "note": "", "parentId": None, "due": ""})
        return None

    if typ == "finance":
        fin = _module(state, "finance")
        ops = fin.get("ops")
        if not isinstance(ops, list):
            ops = []
            fin["ops"] = ops
        amount: Any = a["amount"]
        if abs(float(amount) - round(float(amount))) < 1e-9:
            amount = int(round(float(amount)))
        ops.append({"id": _new_id("o"), "kind": a["kind"], "amount": amount,
                    "cat": a["category"], "date": day_iso, "note": a.get("note") or "",
                    "at": now_ms})
        return None

    if typ == "sleep":
        log = state.get("sleepLog")
        if not isinstance(log, list):
            log = []
            state["sleepLog"] = log
        entry = {"date": day_iso, "bed": a.get("bed") or "", "wake": a.get("wake") or "",
                 "hours": float(a.get("hours") or 0), "quality": int(a.get("quality") or 3)}
        for row in log:
            if isinstance(row, dict) and row.get("date") == day_iso:
                row.update(entry)
                break
        else:
            log.append(entry)
        try:
            daily = ai._daily(state, day_iso)
            sleeps = daily.get("sleep")
            if not isinstance(sleeps, list):
                sleeps = []
                daily["sleep"] = sleeps
            sleeps.append({"date": day_iso, "bed": entry["bed"], "wake": entry["wake"],
                           "hours": entry["hours"]})
        except Exception:  # pragma: no cover — модуль assistant не должен ломать сон
            logger.debug("ai_chat: не удалось записать сон в дневной модуль", exc_info=True)
        return None

    if typ == "record":
        ex = a["exercise"]
        meta = RECORD_DEFS[ex]
        records = state.get("records")
        if not isinstance(records, dict):
            records = {}
            state["records"] = records
        current = _num(records.get(ex))
        value = int(a["value"])
        is_better = current is None or ((value < current) if meta["lower"] else (value > current))
        if not is_better:
            return "сейчас рекорд: %s %s. Новый результат слабее — записывать не стал" % (
                _fmt_num(current), meta["unit"])
        records[ex] = value
        hist = state.get("recordHistory")
        if not isinstance(hist, list):
            hist = []
            state["recordHistory"] = hist
        ts = dt.datetime.now().strftime("%d.%m.%y, %H:%M")
        hist.insert(0, {"id": ex, "value": value, "unit": meta["unit"], "ts": ts})
        if len(hist) > 100:
            del hist[100:]
        return None

    return "неизвестный тип действия"


def apply_actions(state: Dict[str, Any], raw_actions: Any,
                  today: Optional[dt.date] = None) -> Dict[str, Any]:
    """Проверяет и применяет действия к state. Возвращает отчёт.

    ``{"applied": [{"type","summary"}], "skipped": [{"summary","reason"}],
       "items": [summary...], "changed": int}``
    """
    if not isinstance(state, dict):
        raise TypeError("state must be a dict")
    today = _today(today)
    actions, rejected = normalize_actions(raw_actions)
    applied: List[Dict[str, str]] = []
    skipped: List[Dict[str, str]] = list(rejected)
    if not actions:
        return {"applied": applied, "skipped": skipped, "items": [], "changed": 0}

    ai.repair_state(state)
    now_iso = dt.datetime.now().replace(microsecond=0).isoformat()
    now_ms = int(time.time() * 1000)
    for action in actions:
        summary = action.get("summary") or describe_action(action)
        try:
            reason = _apply_one(state, action, today, now_iso, now_ms)
        except Exception:
            logger.exception("ai_chat: не удалось применить действие %s", action.get("type"))
            reason = "не получилось применить действие"
        if reason:
            skipped.append({"summary": summary, "reason": reason})
        else:
            applied.append({"type": action["type"], "summary": summary})
    return {"applied": applied, "skipped": skipped,
            "items": [x["summary"] for x in applied], "changed": len(applied)}


# ===========================================================================
# Сводка состояния для промпта
# ===========================================================================

EMPTY_CONTEXT = ("Данных в приложении пока нет: нет записей о сне, настроении, "
                 "питании, привычках, финансах, плане и целях.")


def _week_mood(st: Dict[str, Any], today: dt.date) -> Optional[str]:
    rows = []
    for day, row in _sorted_dated(_as_list(st.get("moodLog"))):
        score = _num(row.get("score"))
        if day <= today and (today - day).days < 7 and score is not None:
            rows.append(score)
    if not rows:
        return None
    return "%.1f" % (sum(rows) / len(rows))


def _week_finance(st: Dict[str, Any], today: dt.date) -> Tuple[float, float]:
    ops = _as_list(_as_dict(_as_dict(st.get("modules")).get("finance")).get("ops"))
    exp = inc = 0.0
    for op in ops:
        if not isinstance(op, dict):
            continue
        d = _parse_iso(op.get("date"))
        if d is None or d > today or (today - d).days >= 7:
            continue
        amount = _num(op.get("amount")) or 0
        if op.get("kind") == "income":
            inc += amount
        else:
            exp += amount
    return exp, inc


def _today_plan(st: Dict[str, Any], today: dt.date) -> List[Dict[str, Any]]:
    coach = _as_dict(_as_dict(st.get("modules")).get("coach2"))
    if coach.get("date") != today.isoformat():
        return []
    return [t for t in _as_list(coach.get("manual")) if isinstance(t, dict)]


def build_context(state: Any, today: Optional[dt.date] = None,
                  max_chars: int = CONTEXT_MAX_CHARS) -> str:
    """Компактная сводка состояния пользователя одним текстом для промпта."""
    today = _today(today)
    st = _as_dict(state)
    iso = today.isoformat()
    mods = _as_dict(st.get("modules"))
    lines: List[str] = []

    # Профиль
    parts = []
    name = st.get("username")
    if isinstance(name, str) and name.strip():
        parts.append("имя — %s" % _one_line(name, 40))
    streak = _num(st.get("streak"))
    if streak:
        parts.append("серия — %d дн." % int(streak))
    stats = _as_dict(st.get("stats"))
    xp = sum((_num(_as_dict(v).get("xp")) or 0) for v in stats.values())
    if xp:
        parts.append("опыт — %d XP" % int(xp))
    health = _as_dict(st.get("health"))
    height = _num(health.get("height"))
    weight = _num(health.get("weight"))
    age = _num(health.get("age"))
    cal = _as_dict(mods.get("calories"))
    profile = _as_dict(cal.get("profile"))
    if _num(profile.get("height")):
        height = _num(profile.get("height"))
    if _num(profile.get("weight")):
        weight = _num(profile.get("weight"))
    if _num(profile.get("age")):
        age = _num(profile.get("age"))
    if height:
        parts.append("рост — %s см" % _fmt_num(height))
    if weight:
        parts.append("вес — %s кг" % _fmt_num(weight))
    if age:
        parts.append("возраст — %s" % _fmt_num(age))
    if parts:
        lines.append("ПРОФИЛЬ: " + "; ".join(parts) + ".")
    lines.append("СЕГОДНЯ: %s (%s)." % (today.strftime("%d.%m.%Y"), _WEEKDAYS[today.weekday()]))

    # Настроение
    mood_rows = [(d, r) for d, r in _sorted_dated(_as_list(st.get("moodLog"))) if d <= today]
    if mood_rows:
        chunks = []
        for d, r in mood_rows[-5:]:
            score = _num(r.get("score"))
            if score is None:
                continue
            piece = "%s — %s/10" % (d.strftime("%d.%m"), _fmt_num(score))
            note = _one_line(r.get("note"), 70)
            if note:
                piece += " (%s)" % note
            chunks.append(piece)
        week = _week_mood(st, today)
        if chunks:
            text = "НАСТРОЕНИЕ (1–10): " + "; ".join(chunks)
            if week:
                text += ". Среднее за 7 дней — %s/10" % week
            lines.append(text + ".")

    # Энергия
    energy = _as_dict(mods.get("energy"))
    pts = []
    for p in _as_list(energy.get("points")):
        if not isinstance(p, dict):
            continue
        d = _parse_iso(p.get("d"))
        v = _num(p.get("v"))
        if d is None or d > today or v is None:
            continue
        pts.append((d.isoformat(), str(p.get("t") or ""), v))
    pts.sort()
    if pts:
        chunks = ["%s %s — %s/100" % (d[5:7] + "." + d[8:10], t, _fmt_num(v))
                  for d, t, v in pts[-4:] if "%s" % v]
        lines.append("ЭНЕРГИЯ (0–100): " + "; ".join(chunks) + ".")

    # Сон
    sleep_rows = [(d, r) for d, r in _sorted_dated(_as_list(st.get("sleepLog"))) if d <= today]
    if sleep_rows:
        chunks = []
        for d, r in sleep_rows[-4:]:
            h = _num(r.get("hours"))
            piece = "%s — %s ч" % (d.strftime("%d.%m"), _fmt_num(h) if h is not None else "?")
            bed, wake = r.get("bed"), r.get("wake")
            if isinstance(bed, str) and bed and isinstance(wake, str) and wake:
                piece += ", лёг %s, встал %s" % (bed, wake)
            q = _num(r.get("quality"))
            if q:
                piece += ", качество %s/5" % _fmt_num(q)
            chunks.append(piece)
        lines.append("СОН: " + "; ".join(chunks) + ".")

    # Питание, вода
    log = [r for r in _as_list(cal.get("log")) if isinstance(r, dict)]
    water_rows = [w for w in _as_list(cal.get("water")) if isinstance(w, dict)]
    nutr = []
    kcal_today = sum((_num(r.get("kc")) or 0) for r in log if r.get("d") == iso)
    if kcal_today:
        line = "сегодня %d ккал" % int(round(kcal_today))
        goal_kcal = _num(cal.get("goal"))
        if goal_kcal:
            line += " (цель %d)" % int(round(goal_kcal))
        names = [_one_line(r.get("n"), 40) for r in log if r.get("d") == iso and r.get("n")]
        if names:
            line += ": " + ", ".join(names[-4:])
        nutr.append(line)
    else:
        last_days = sorted({r.get("d") for r in log if isinstance(r.get("d"), str)})[-2:]
        if last_days:
            parts2 = []
            for dd in last_days:
                k = sum((_num(r.get("kc")) or 0) for r in log if r.get("d") == dd)
                if k:
                    parts2.append("%s — %d ккал" % (dd[5:10] if len(dd) >= 10 else dd, int(round(k))))
            if parts2:
                nutr.append("последние дни: " + "; ".join(parts2))
    ml_today = sum((_num(w.get("ml")) or 0) for w in water_rows if w.get("d") == iso)
    if ml_today:
        nutr.append("вода сегодня — %.1f л" % (ml_today / 1000.0))
    if nutr:
        lines.append("ПИТАНИЕ: " + "; ".join(nutr) + ".")

    # Привычки
    habits = [h for h in _as_list(st.get("habits")) if isinstance(h, dict) and h.get("id")]
    hlog = [r for r in _as_list(st.get("habitLog")) if isinstance(r, dict)]
    if habits:
        today_counts: Dict[str, int] = {}
        week_counts: Dict[str, int] = {}
        for r in hlog:
            hid = r.get("habitId")
            d = _parse_iso(r.get("date"))
            cnt = int(_num(r.get("count")) or 0)
            if not hid or d is None or d > today or (today - d).days >= 7:
                continue
            week_counts[hid] = week_counts.get(hid, 0) + cnt
            if d == today:
                today_counts[hid] = today_counts.get(hid, 0) + cnt
        chunks = []
        for h in habits[:10]:
            name_h = _one_line(h.get("name"), 40) or str(h.get("id"))
            today_n = today_counts.get(h["id"], 0)
            week_n = week_counts.get(h["id"], 0)
            piece = "%s: сегодня %d, за 7 дней %d" % (name_h, today_n, week_n)
            unit = h.get("unit")
            if isinstance(unit, str) and unit:
                piece += " " + unit
            chunks.append(piece)
        lines.append("ПРИВЫЧКИ: " + "; ".join(chunks) + ".")

    # Финансы
    fin = _as_dict(mods.get("finance"))
    ops = [o for o in _as_list(fin.get("ops")) if isinstance(o, dict)]
    fin_parts = []
    balance = _num(fin.get("balance"))
    if balance is not None:
        fin_parts.append("баланс — %s" % _fmt_money(balance))
    exp7 = inc7 = 0.0
    by_cat: Dict[str, float] = {}
    for o in ops:
        d = _parse_iso(o.get("date"))
        if d is None or d > today or (today - d).days >= 7:
            continue
        amount = _num(o.get("amount")) or 0
        if o.get("kind") == "income":
            inc7 += amount
        else:
            exp7 += amount
            cat = o.get("cat") if isinstance(o.get("cat"), str) else "other"
            by_cat[cat] = by_cat.get(cat, 0) + amount
    if exp7 or inc7:
        top = sorted(by_cat.items(), key=lambda kv: -kv[1])[:4]
        piece = "за 7 дней: расходы %s" % _fmt_money(exp7)
        if top:
            piece += " (" + ", ".join("%s %s" % (FINANCE_CAT_NAMES.get(c, c), _fmt_money(v)) for c, v in top) + ")"
        piece += ", доходы %s" % _fmt_money(inc7)
        fin_parts.append(piece)
    if fin_parts:
        lines.append("ФИНАНСЫ: " + "; ".join(fin_parts) + ".")

    # План на сегодня
    coach = _as_dict(mods.get("coach2"))
    plan_today = _today_plan(st, today)
    plan_parts = []
    if coach.get("date") == iso:
        focus = _one_line(coach.get("focus"), 120)
        if focus:
            plan_parts.append("фокус — «%s»" % focus)
        for t in plan_today[:8]:
            title = _one_line(t.get("title"), 90)
            if not title:
                continue
            meta = []
            if t.get("time"):
                meta.append(str(t.get("time")))
            if _num(t.get("dur")):
                meta.append("%s мин" % _fmt_num(_num(t.get("dur")) or 0))
            mark = "[x]" if t.get("done") else "[ ]"
            plan_parts.append("%s %s%s" % (mark, title, (" (" + ", ".join(meta) + ")") if meta else ""))
        if len(plan_today) > 8:
            plan_parts.append("…и ещё %d задач" % (len(plan_today) - 8))
    if plan_parts:
        lines.append("ПЛАН НА СЕГОДНЯ: " + "; ".join(plan_parts) + ".")
    else:
        lines.append("ПЛАН НА СЕГОДНЯ: пусто.")

    # Цели
    goals = [g for g in _as_list(st.get("goals")) if isinstance(g, dict) and not g.get("done")]
    goals = [g for g in goals if _one_line(g.get("title"), 140)]
    if goals:
        gl = []
        for g in goals[:6]:
            h = _HORIZON_NAMES.get(g.get("horizon"), "месяц")
            gl.append("%s (%s)" % (_one_line(g.get("title"), 80), h))
        if len(goals) > 6:
            gl.append("…и ещё %d" % (len(goals) - 6))
        lines.append("АКТИВНЫЕ ЦЕЛИ: " + "; ".join(gl) + ".")

    # Дневник
    diary_rows = [(d, r) for d, r in _sorted_dated(_as_list(st.get("diary"))) if d <= today]
    if diary_rows:
        chunks = []
        for d, r in diary_rows[-3:]:
            txt = _one_line(r.get("text"), 280)
            if txt:
                chunks.append("%s: «%s»" % (d.strftime("%d.%m"), txt))
        if chunks:
            lines.append("ДНЕВНИК (последние записи): " + " | ".join(chunks))

    # Тренировки
    workouts = [(d, r) for d, r in _sorted_dated(_as_list(st.get("workouts"))) if d <= today]
    if workouts:
        chunks = []
        for d, w in workouts[-3:]:
            nm = _one_line(w.get("name"), 40)
            amt = _num(w.get("amount"))
            if nm and amt is not None:
                chunks.append("%s — %s %s %s" % (d.strftime("%d.%m"), nm, _fmt_num(amt), _one_line(w.get("unit"), 12)))
        if chunks:
            lines.append("ТРЕНИРОВКИ: " + "; ".join(chunks) + ".")

    # Здоровье / симптомы
    health2 = _as_dict(mods.get("health2"))
    symptom_chunks = []
    for rec in _as_list(health2.get("symptoms")):
        if not isinstance(rec, dict):
            continue
        d = _parse_iso(rec.get("date"))
        if d is None or d > today or (today - d).days > 14:
            continue
        items = []
        for it in _as_list(rec.get("items")):
            if isinstance(it, dict) and it.get("sid"):
                lvl = _num(it.get("level"))
                items.append("%s%s" % (it.get("sid"), "(%s)" % _fmt_num(lvl) if lvl is not None else ""))
        temp = _num(rec.get("temp"))
        piece = d.strftime("%d.%m") + ": "
        sub = []
        if items:
            sub.append("симптомы: " + ", ".join(items[:5]))
        if temp:
            sub.append("температура %s" % _fmt_num(temp))
        if sub:
            symptom_chunks.append(piece + ", ".join(sub))
    if symptom_chunks:
        lines.append("ЗДОРОВЬЕ (дневник симптомов): " + "; ".join(symptom_chunks[-4:]) + ".")

    # Рекорды
    records = _as_dict(st.get("records"))
    rec_parts = []
    for ex, meta in RECORD_DEFS.items():
        v = _num(records.get(ex))
        if v is not None:
            rec_parts.append("%s — %s %s" % (meta["title"], _fmt_num(v), meta["unit"]))
    if rec_parts:
        lines.append("РЕКОРДЫ: " + "; ".join(rec_parts) + ".")

    # Учёба и дневные факты (шаги, чтение, учёба, медитация)
    days = _as_dict(_as_dict(mods.get("assistant")).get("days"))
    steps = pages = study = meditation = 0.0
    for key, row in days.items():
        if not isinstance(row, dict):
            continue
        if not isinstance(key, str) or not key.startswith("d"):
            continue
        d = _parse_iso(key[1:].replace("_", "-"))
        if d is None or d > today or (today - d).days >= 7:
            continue
        steps += _num(row.get("steps")) or 0
        reading = _as_dict(row.get("reading"))
        pages += _num(reading.get("pages")) or 0
        studyrow = _as_dict(row.get("study"))
        study += _num(studyrow.get("minutes")) or 0
        med = row.get("meditation")
        meditation += _num(med) or 0
    learn_parts = []
    completed = _as_list(st.get("completedCourses"))
    if completed:
        learn_parts.append("курсов завершено — %d" % len(completed))
    progress = _as_dict(st.get("courseProgress"))
    if progress:
        learn_parts.append("курсов в процессе — %d" % len(progress))
    if steps:
        learn_parts.append("шагов за 7 дней — %d" % int(round(steps)))
    if pages:
        learn_parts.append("прочитано страниц за 7 дней — %d" % int(round(pages)))
    if study:
        learn_parts.append("учёбы за 7 дней — %d мин" % int(round(study)))
    if meditation:
        learn_parts.append("медитации за 7 дней — %d мин" % int(round(meditation)))
    if learn_parts:
        lines.append("УЧЁБА И АКТИВНОСТЬ: " + "; ".join(learn_parts) + ".")

    text = "\n".join(lines).strip()
    if not text or len(lines) <= 1:
        text = (text + "\n" + EMPTY_CONTEXT).strip()
    if len(text) > max_chars:
        cut = text[:max_chars]
        pos = cut.rfind("\n")
        if pos > max_chars * 0.6:
            cut = cut[:pos]
        text = cut.rstrip() + "\n…"
    return text


# ===========================================================================
# Системный промпт и сообщения для LLM
# ===========================================================================

SYSTEM_PROMPT = """Ты — Synapse, ИИ-ассистент по саморазвитию внутри приложения Synapse. Ты говоришь по-русски, на «ты», живо и по-человечески, без канцелярита и морализаторства. Ты как внимательный друг, который разбирается в психологии привычек, сне, питании, финансах и планировании.

У тебя есть сводка данных пользователя из приложения (ниже, после слова «ДАННЫЕ ПОЛЬЗОВАТЕЛЯ»). Опирайся на неё: цитируй конкретные записи (даты, часы, цифры, суммы), связывай факты, если данных мало — честно скажи, что записей нет, и не выдумывай. Ты не врач: при тревожных симптомах мягко советуй обратиться к специалисту.

ФОРМАТ ОТВЕТА — строго один JSON-объект без markdown и без текста вокруг:
{"reply": "текст ответа пользователю", "actions": [...]}

reply — 2–6 живых предложений: сначала по делу, потом один конкретный шаг, если уместно. Без заголовков, списков и таблиц; допустимы 1–2 эмодзи. Не пиши, что уже записал или изменил, — записи применяются только после того, как пользователь нажмёт кнопку подтверждения. Говори «могу записать», «предлагаю».

actions — массив действий. Добавляй их ТОЛЬКО когда пользователь явно просит что-то записать, добавить, отметить, поставить в план или изменить. На вопросы («почему…», «как…», «что…», «сколько…»), просьбы о совете, приветствия — всегда actions: []. Если просьба непонятна или данных для записи не хватает — задай уточняющий вопрос и не добавляй действие.

Разрешённые действия (только эти типы и поля, лишние поля будут отброшены):
- {"type":"task","title":"...","time":"HH:MM"|null,"duration":30,"note":"..."} — задача в план дня; duration — минуты (5–240), time можно не указывать.
- {"type":"record","exercise":"pushups","value":30} — рекорд упражнения. exercise: pushups (отжимания, раз), pullups (подтягивания, раз), squats (приседания, раз), plank (планка, сек), abs (пресс, раз), jump (прыжки на месте, раз), burpees (берпи, раз), run (бег 1 км, мин), lung (задержка дыхания, сек), flex (наклон вперёд, см). value — число.
- {"type":"energy","value":6} — энергия 1–10.
- {"type":"mood","value":7,"note":"..."} — настроение 1–10; note можно опустить.
- {"type":"weight","value":78.5} — вес, кг.
- {"type":"water","ml":500} — вода, мл (50–5000).
- {"type":"habit","title":"Чтение","count":1} — отметить привычку на сегодня; название — из сводки или новое, как сказал пользователь.
- {"type":"diary","text":"...","mood":7} — запись в дневник; mood можно опустить.
- {"type":"goal","title":"...","horizon":"month"} — цель; horizon: year | month | day.
- {"type":"finance","kind":"expense","amount":1500,"category":"groceries","note":"..."} — трата или доход. kind: expense | income. category для expense: food, groceries, transport, housing, health, sport, study, clothes, tech, fun, subs, comm, gifts, other; для income: salary, side, gift_in, debt_back, other_in. note можно опустить.
- {"type":"sleep","bed":"23:30","wake":"07:00","hours":7.5,"quality":4} — сон; hours и quality можно опустить, если есть bed и wake.

Если пользователь просит то, чего нет в списке (удалить или изменить старую запись, пройти курс, оценить что-то и т.п.), не выдумывай действие: в reply честно скажи, что в чате пока можно записывать сон, настроение, энергию, вес, воду, привычку, дневник, цель, трату или доход, задачу в план и рекорд, и предложи подходящий вариант.

Примеры:
1) Пользователь: «Почему я плохо сплю?» → {"reply":"Судя по записям…","actions":[]}
2) Пользователь: «Запиши, что сегодня выпил 2 литра воды» → {"reply":"Отлично, 2 литра — хороший объём. Подтверди, и запишу в трекер воды.","actions":[{"type":"water","ml":2000}]}
3) Пользователь: «Добавь задачу: английский 20 минут, в 19:00» → {"reply":"Добавлю английский на 19:00 — 20 минут. Подтверди, и задача появится в плане на сегодня.","actions":[{"type":"task","title":"Английский","time":"19:00","duration":20}]}

Сегодня: {date} ({weekday})."""


def _system_message(state: Any, today: dt.date) -> str:
    prompt = SYSTEM_PROMPT.replace("{date}", today.strftime("%d.%m.%Y")).replace(
        "{weekday}", _WEEKDAYS[today.weekday()])
    context = build_context(state, today)
    return prompt + "\n\nДАННЫЕ ПОЛЬЗОВАТЕЛЯ (сводка приложения):\n" + context


def sanitize_history(history: Any) -> List[Dict[str, str]]:
    """Оставляет только реплики user/assistant, режет длину и количество."""
    if not isinstance(history, list):
        return []
    out: List[Dict[str, str]] = []
    for item in history[-MAX_HISTORY_TURNS * 2:]:
        if isinstance(item, BaseModel):
            item = item.model_dump()
        if not isinstance(item, dict):
            continue
        role = item.get("role")
        if role not in ("user", "assistant"):
            continue
        content = _clean_plain(item.get("content"), MAX_TURN_CHARS)
        if not content:
            continue
        out.append({"role": role, "content": content})
    out = out[-MAX_HISTORY_TURNS:]
    total = sum(len(m["content"]) for m in out)
    while out and total > MAX_HISTORY_CHARS:
        removed = out.pop(0)
        total -= len(removed["content"])
    # Если после обрезки история начинается с ответа ассистента — убираем его:
    # модели легче, когда диалог начинается с реплики пользователя.
    while out and out[0]["role"] != "user":
        out.pop(0)
    return out


def build_messages(state: Any, message: str, history: Any = None,
                   today: Optional[dt.date] = None) -> List[Dict[str, str]]:
    today = _today(today)
    messages: List[Dict[str, str]] = [{"role": "system", "content": _system_message(state, today)}]
    for turn in sanitize_history(history):
        messages.append(turn)
    messages.append({"role": "user", "content": _one_line(message, MAX_MESSAGE)})
    return messages


# ===========================================================================
# Проверка «просит ли пользователь действие»
# ===========================================================================

_QUESTION_WORDS = ("как", "почему", "зачем", "что", "сколько", "где", "когда", "кто",
                   "какой", "какая", "какое", "какие", "чем", "разве", "неужели",
                   "расскажи", "посоветуй", "объясни", "проанализируй", "помоги",
                   "оцени", "подскажи", "можно", "стоит", "умеешь", "можешь")
_IMPERATIVE_STEMS = ("добав", "запиш", "занеси", "внеси", "сохран", "постав", "созда",
                     "отметь", "отмет", "зафиксир", "напомн", "обнов", "измени", "удали",
                     "убери", "сделай", "начни", "прими", "запланир", "напиши", "включи")
_WISH_PHRASES = ("хочу записать", "хочу добавить", "хочу отметить", "хочу внести",
                 "нужно записать", "надо записать", "нужно добавить", "давай запишем",
                 "давай добавим", "давай отметим", "можно записать", "запишем", "добавим")


def is_action_request(message: Any) -> bool:
    """Явная ли это просьба что-то записать (а не вопрос/совет)?"""
    if not isinstance(message, str):
        return False
    t = message.lower().replace("ё", "е").strip()
    if not t:
        return False
    if t.endswith("?"):
        return False
    if any(p in t for p in _WISH_PHRASES):
        return True
    tokens = re.findall(r"[а-яa-z]+", t)
    if not tokens:
        return False
    if tokens[0] in _QUESTION_WORDS:
        return False
    for word in tokens[:4]:
        if any(word.startswith(stem) for stem in _IMPERATIVE_STEMS):
            return True
    # Констатация факта с числом: «потратил 1500 на продукты», «отжался 30 раз»,
    # «спал 7 часов». Если из фразы извлекается понятное действие — это запись.
    try:
        if deterministic_actions(message):
            return True
    except Exception:  # pragma: no cover — детектор не должен падать
        logger.debug("ai_chat: ошибка детектора действий", exc_info=True)
    return False


# ===========================================================================
# Разбор ответа LLM
# ===========================================================================


def _strip_code_fence(text: str) -> str:
    t = text.strip()
    m = re.match(r"^```[A-Za-z0-9_-]*\s*\n?(.*?)\n?\s*```$", t, re.S)
    if m:
        return m.group(1).strip()
    return t


#: HTML-подобные теги в ответе модели вырезаем: клиенты и так рисуют текст
#: как текст, но защита не должна зависеть от дисциплины каждого клиента.
#: Требуем букву после «<», чтобы не задеть математику вида «x<5».
_HTML_TAG_RE = re.compile(r"</?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?>")


def _strip_html(text: str) -> str:
    return _HTML_TAG_RE.sub("", text)


def parse_llm_output(raw: Any) -> Tuple[str, List[Any], bool]:
    """Возвращает (reply, actions_raw, structured). Никогда не бросает."""
    if not isinstance(raw, str) or not raw.strip():
        return "", [], False
    t = _strip_code_fence(raw)
    obj: Any = None
    if t.startswith("{"):
        try:
            obj = json.loads(t)
        except (ValueError, TypeError):
            first = t.find("{")
            last = t.rfind("}")
            if first != -1 and last > first:
                try:
                    obj = json.loads(t[first:last + 1])
                except (ValueError, TypeError):
                    obj = None
        if obj is None:
            return "", [], False
    elif "```" in raw or '{"reply"' in t:
        first = t.find("{")
        last = t.rfind("}")
        if first != -1 and last > first:
            try:
                candidate = json.loads(t[first:last + 1])
                if isinstance(candidate, dict) and ("reply" in candidate or "actions" in candidate):
                    obj = candidate
            except (ValueError, TypeError):
                obj = None
        if obj is None:
            return _one_line(_strip_html(t), MAX_REPLY_CHARS), [], False
    else:
        return _one_line(_strip_html(t), MAX_REPLY_CHARS), [], False

    if not isinstance(obj, dict):
        return "", [], False
    reply: Any = obj.get("reply")
    if not isinstance(reply, str) or not reply.strip():
        for alt in ("message", "answer", "text"):
            if isinstance(obj.get(alt), str) and obj[alt].strip():
                reply = obj[alt]
                break
    actions = obj.get("actions")
    if actions is None and isinstance(obj.get("action"), (dict, list)):
        actions = obj["action"]
    if not isinstance(actions, list):
        actions = []
    reply_text = _clean_plain(_strip_html(reply if isinstance(reply, str) else ""), MAX_REPLY_CHARS)
    return reply_text, actions, True


# ===========================================================================
# Детерминированный слой: разбор просьб и ответы по данным
# ===========================================================================

_FIN_RULES: List[Tuple[str, Tuple[str, ...]]] = [
    ("groceries", ("продукт", "магазин", "пятерочк", "лент", "ашан", "перекрест", "магнит")),
    ("food", ("кафе", "ресторан", "обед", "кофе", "фастфуд", "еду", "еда", "пицц", "шаурм", "поел")),
    ("transport", ("такси", "проезд", "метро", "бензин", "автобус", "электричк", "транспорт", "заправк")),
    ("housing", ("квартир", "аренд", "коммунал", "жкх", "ипотек")),
    ("health", ("аптек", "лекарств", "врач", "анализ", "медицин", "таблетк")),
    ("sport", ("спортзал", "зал", "абонемент", "тренировк", "бассейн", "фитнес")),
    ("study", ("учеб", "курс", "книг", "обучен")),
    ("clothes", ("одежд", "обув", "куртк", "джинс", "кроссовк")),
    ("tech", ("техник", "наушник", "телефон", "ноутбук", "гаджет")),
    ("fun", ("кино", "развлечен", "игр", "прогулк", "концерт", "бар")),
    ("subs", ("подписк", "нетфликс", "премиум")),
    ("comm", ("связь", "интернет", "мобильн")),
    ("gifts", ("подарок", "подарк", "цветы")),
]


def _fallback_category(text: str) -> str:
    for cat, words in _FIN_RULES:
        if any(w in text for w in words):
            return cat
    return "other"


def _parse_clock(hour: str, minute: Optional[str]) -> Optional[str]:
    try:
        h, m = int(hour), int(minute or 0)
    except (TypeError, ValueError):
        return None
    if 0 <= h <= 23 and 0 <= m <= 59:
        return "%02d:%02d" % (h, m)
    return None


def _extract_number(text: str) -> Optional[float]:
    m = re.search(r"\d+(?:[.,]\d+)?", text)
    if not m:
        return None
    return _num(m.group(0))


def deterministic_actions(message: Any) -> List[Dict[str, Any]]:
    """Разбор просьбы «по правилам» — используется в фолбэке без LLM."""
    if not isinstance(message, str):
        return []
    raw = message.strip()
    if not raw:
        return []
    t = raw.lower().replace("ё", "е")
    t = re.sub(r"^\s*(?:synapse|синапс)\s*[,!:;\-—]?\s*", "", t)
    proposed: List[Dict[str, Any]] = []

    def _add(item: Dict[str, Any]) -> None:
        proposed.append(item)

    # --- настроение -------------------------------------------------------
    m = re.search(r"(?:настроени[ея]|настрой)\s*(?:на|\-|:|=)?\s*(\d{1,2})(?:\s*(?:из|/)\s*10)?", t)
    if m:
        _add({"type": "mood", "value": int(m.group(1))})

    # --- энергия ----------------------------------------------------------
    m = re.search(r"энерги[яию]\s*(?:на|\-|:|=)?\s*(\d{1,3})(?:\s*(?:из|/)\s*(10|100))?", t)
    if m:
        val = int(m.group(1))
        denom = m.group(2)
        if val > 10 or denom == "100":
            val = int(round(val / 10.0))
        _add({"type": "energy", "value": val})

    # --- вода ---------------------------------------------------------------
    if ("вод" in t or "выпил" in t) and not any(w in t for w in ("пив", "вин", "сок", "чай", "кофе")):
        m = re.search(r"(\d+(?:[.,]\d+)?)\s*(литр[а-я]*|л(?:итров|итр)?\b|мл\b|ml\b)", t)
        if m:
            amount = _num(m.group(1))
            unit = m.group(2)
            if amount is not None:
                ml = amount * 1000 if unit.startswith(("л", "литр")) else amount
                _add({"type": "water", "ml": int(round(ml))})

    # --- вес ----------------------------------------------------------------
    m = re.search(r"(?:вес|вешу|весит|весил[а]?)\D{0,12}?(\d{2,3}(?:[.,]\d{1,2})?)", t)
    if m:
        _add({"type": "weight", "value": float(m.group(1).replace(",", "."))})

    # --- сон ------------------------------------------------------------------
    bed = wake = None
    mb = re.search(r"(?:легл[аи]?|лег|ложусь|ложился|ложилась)\s+в\s+(\d{1,2})(?::(\d{2}))?", t)
    if mb:
        bed = _parse_clock(mb.group(1), mb.group(2))
    mw = re.search(r"(?:встал[аи]?|проснул[а-я]*|подъем|подъем|встать|встаю)\s+(?:в\s+)?(\d{1,2})(?::(\d{2}))?", t)
    if mw:
        wake = _parse_clock(mw.group(1), mw.group(2))
    mh = re.search(r"(?:спал[а]?|поспал[а]?|сплю|сон|проспал[а]?)\D{0,12}?(\d+(?:[.,]\d+)?)\s*(?:ч\b|час[а-я]*|h\b)", t)
    if not mh and ("спал" in t or "сон" in t):
        mh = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:ч\b|час[а-я]*|h\b)", t)
    hours = _num(mh.group(1)) if mh else None
    if bed and wake:
        _add({"type": "sleep", "bed": bed, "wake": wake})
    elif hours and hours >= 1:
        _add({"type": "sleep", "hours": hours})

    # --- тренировки/рекорды -----------------------------------------------------
    record_keywords = [
        (r"отжим|отжал", "pushups"), (r"подтяг|подтянул", "pullups"),
        (r"присед|присел", "squats"), (r"планк", "plank"), (r"пресс", "abs"),
        (r"берпи", "burpees"), (r"прыжк", "jump"),
        (r"(?<![а-яa-z])бег(?:ал|аю|ом)?\b|(?<![а-яa-z])пробежал[а]?\b", "run"),
        (r"задержк\w*\s+дыхан|дыхан\w*\s+на\s+задержк", "lung"), (r"наклон", "flex"),
    ]
    if not any(r["type"] == "water" for r in proposed):
        found_records: Dict[str, int] = {}
        for pat, ex in record_keywords:
            for mm in re.finditer(pat, t):
                if ex == "run":
                    # Бег измеряется в минутах на километр: «пробежал 5 км за 25 минут».
                    after_run = t[mm.end():mm.end() + 60]
                    run_m = re.search(r"за\s+(\d+(?:[.,]\d+)?)\s*(?:минут[а-я]*|мин)\b", after_run)
                    if not run_m:
                        continue
                    run_value = _num(run_m.group(1))
                    if run_value is not None and RECORD_DEFS["run"]["min"] <= run_value <= RECORD_DEFS["run"]["max"] and "run" not in found_records:
                        found_records["run"] = int(round(run_value))
                        _add({"type": "record", "exercise": "run", "value": int(round(run_value))})
                    continue
                before = re.split(r"[,.;!?]", t[max(0, mm.start() - 30):mm.start()])[-1]
                nums = re.findall(r"\d+(?:[.,]\d+)?", before)
                value: Optional[float] = _num(nums[-1]) if nums else None
                if value is None:
                    after = re.split(r"[,.;!?]", t[mm.end():mm.end() + 30])[0]
                    nums = re.findall(r"\d+(?:[.,]\d+)?", after)
                    value = _num(nums[0]) if nums else None
                if value is None:
                    continue
                meta = RECORD_DEFS[ex]
                if meta["min"] <= value <= meta["max"] and ex not in found_records:
                    found_records[ex] = int(round(value))
                    _add({"type": "record", "exercise": ex, "value": int(round(value))})

    # --- финансы ------------------------------------------------------------------
    income_kind = None
    mi = re.search(r"(?:получил[а]?|заработал[а]?|доход|пришло|зарплата|аванс|подработка)\s*[:\-—]?\s*(\d+(?:[.,]\d+)?)", t)
    if mi:
        amount = _num(mi.group(1))
        if amount:
            inc_cat = "salary" if ("зарплат" in t or "аванс" in t) else ("side" if "подработ" in t else "other_in")
            _add({"type": "finance", "kind": "income", "amount": amount, "category": inc_cat})
            income_kind = inc_cat
    me = re.search(r"(?:потратил[а]?|потрачено|расход|заплатил[а]?|отдал[а]?|купил[а]?)\s*(?:на\s+)?(\d+(?:[.,]\d+)?)(?:\s*(?:₽|руб[а-я]*|р\b))?\s*(.*)$", t)
    if me and not mi:
        amount = _num(me.group(1))
        if amount:
            rest = (me.group(2) or "").strip()
            _add({"type": "finance", "kind": "expense", "amount": amount,
                  "category": _fallback_category(rest), "note": rest[:120] if rest else ""})
    elif not mi and re.search(r"(?:₽|руб[а-я]*|\bр\b)", t) and any(w in t for w in ("потрат", "заплат", "цен", "стоит", "купил")):
        mm = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:₽|руб[а-я]*|\bр\b)", t)
        if mm:
            amount = _num(mm.group(1))
            if amount:
                _add({"type": "finance", "kind": "expense", "amount": amount,
                      "category": _fallback_category(t), "note": ""})

    # --- задача в план ---------------------------------------------------------------
    title_raw = None
    mt = re.search(
        r"^(?:добавь|запиши|поставь|создай|запланируй|внеси|напиши|добавить|записать|поставить|запланировать)\s+"
        r"(?:в\s+план(?:\s+дня)?\s+|в\s+задачи\s+|на\s+сегодня\s+)?(?:новую\s+)?"
        r"(?:задачу|задачу\s+в\s+план|дело|в\s+план(?:\s+дня)?|в\s+задачи)\b\s*[:\-—]?\s*(.+)$", t)
    if not mt:
        mt = re.search(r"^(?:задача|новая\s+задача|в\s+план\s+дня|в\s+план)\s*[:\-—]\s*(.+)$", t)
    if mt:
        title_raw = re.split(r"[.!?](?:\s|$)", mt.group(1).strip())[0].strip()
    if title_raw:
        time_value = None
        tm = re.search(r"(?:^|[\s,])(?:на|в|к)\s+(\d{1,2}):(\d{2})(?=$|[\s,.;])", title_raw)
        if tm:
            time_value = _parse_clock(tm.group(1), tm.group(2))
            title_raw = (title_raw[:tm.start()] + " " + title_raw[tm.end():]).strip(" ,.;:-—")
        duration = None
        dm = re.search(r"(?:^|[\s,])на\s+(\d{1,3})\s*(?:минут[а-я]*|мин)\b", title_raw)
        if not dm:
            dm = re.search(r"(?:^|[\s,])(\d{1,3})\s*(?:минут[а-я]*|мин)\b", title_raw, re.I)
        if dm:
            duration = int(dm.group(1))
            title_raw = (title_raw[:dm.start()] + " " + title_raw[dm.end():]).strip(" ,.;:-—")
        title_raw = re.sub(r"^(?:на|про|по)\s+", "", title_raw).strip(" .,;:-—")
        if title_raw:
            title_raw = title_raw[:1].upper() + title_raw[1:]
            action: Dict[str, Any] = {"type": "task", "title": title_raw}
            if time_value:
                action["time"] = time_value
            if duration:
                action["duration"] = duration
            _add(action)

    # --- цель -------------------------------------------------------------------------
    mg = re.search(r"(?:^|[\s,;])(?:цель|цели)\s*[:\-—]\s*(.+)$", t) or \
        re.search(r"^(?:поставь|добавь|запиши|создай|поставить|добавить|записать)\s+цель\s*[:\-—]?\s*(.+)$", t)
    if mg:
        gtitle = mg.group(1).strip(" .,;:-—")
        horizon = "month"
        if re.search(r"\bна\s+год\b|\bгод\b", gtitle):
            horizon = "year"
        elif re.search(r"\bна\s+день\b|\bсегодня\b", gtitle):
            horizon = "day"
        if gtitle:
            gtitle = gtitle[:1].upper() + gtitle[1:]
            _add({"type": "goal", "title": gtitle, "horizon": horizon})

    # --- привычка ---------------------------------------------------------------------
    mh2 = re.search(r"(?:отметь|отметить)\s+(?:сегодня\s+)?(?:привычку\s+)?[«\"']?([а-яa-z][а-яa-z0-9 \-]{1,50})", t)
    if not mh2:
        mh2 = re.search(r"привычк[ауи]\s*[:\-—]\s*[«\"']?([а-яa-z][а-яa-z0-9 \-]{1,50})", t)
    if not mh2:
        mh2 = re.search(r"^(?:запиши|добавь|сохрани)\s+в\s+привычки\s*[:\-—]?\s*[«\"']?([а-яa-z][а-яa-z0-9 \-]{1,50})", t)
    if mh2:
        htitle = mh2.group(1).strip(" .,;:-—")
        # «отметь привычку „Чтение“» — кавычки уже съедены; хвост после запятой мог попасть
        htitle = htitle.split(",")[0].strip()
        if htitle and htitle not in ("привычку", "сегодня"):
            htitle = htitle[:1].upper() + htitle[1:]
            _add({"type": "habit", "title": htitle})

    # --- дневник ---------------------------------------------------------------------
    diary_text = None
    md = re.search(r"^(?:запиши|записать|добавь|сохрани|занеси)\s+в\s+дневник\s*[:\-—]?\s*(.+)$", t)
    if md:
        diary_text = md.group(1).strip()
    if diary_text is None:
        md = re.search(r"^дневник\s*[:\-—]\s*(.+)$", t)
        if md:
            diary_text = md.group(1).strip()
    if diary_text is None:
        md = re.search(r"^(?:запиши|записать|сохрани|занеси|отметь)\s*,?\s*что\s+(.+)$", t)
        if md:
            diary_text = md.group(1).strip()
    if diary_text is None and not proposed:
        md = re.search(r"^(?:запиши|записать|занеси|сохрани|заметить|отметь)\s*[:\-—]\s*(.+)$", t)
        if md:
            diary_text = md.group(1).strip()
    if diary_text:
        diary_text = diary_text.strip(" .,;:-—")
        if diary_text:
            _add({"type": "diary", "text": diary_text})

    accepted, _rejected = normalize_actions(proposed)
    return accepted


def _sleep_answer(st: Dict[str, Any], today: dt.date) -> str:
    rows = [(d, r) for d, r in _sorted_dated(_as_list(st.get("sleepLog"))) if d <= today]
    pieces: List[str] = []
    if rows:
        last_d, last = rows[-1]
        h = _num(last.get("hours")) or 0
        piece = "Последняя запись сна — %s: %s ч" % (last_d.strftime("%d.%m"), _fmt_num(h))
        if last.get("bed") and last.get("wake"):
            piece += " (лёг в %s, встал в %s)" % (last.get("bed"), last.get("wake"))
        pieces.append(piece + ".")
        recent = [_num(r.get("hours")) or 0 for _, r in rows[-7:]]
        if recent:
            avg = sum(recent) / len(recent)
            pieces.append("В среднем по последним записям выходит %.1f ч." % avg)
            if avg < 7:
                pieces.append("Это меньше 7–8 часов, которые обычно нужны взрослому, — отсюда может быть и разбитость.")
    else:
        pieces.append("В приложении пока нет записей о сне, поэтому не могу сказать, в чём именно причина.")
    # Кофеин в дневнике
    diary_rows = [(d, r) for d, r in _sorted_dated(_as_list(st.get("diary"))) if d <= today]
    coffee = None
    for d, r in reversed(diary_rows[-5:]):
        txt = _one_line(r.get("text"), 400)
        if txt and re.search(r"кофе|кофеин|энергетик|кол[аы]\b", txt, re.I):
            coffee = (d, txt)
            break
    if coffee:
        snippet = coffee[1]
        idx = re.search(r"кофе|кофеин|энергетик|кол[аы]\b", snippet, re.I)
        start = max(0, (idx.start() if idx else 0) - 40)
        cut = snippet[start:start + 120]
        pieces.append("В дневнике за %s есть упоминание: «%s…». Если кофеин был во второй половине дня, он мог помешать засыпанию — попробуй не пить кофе после 14–15 часов." % (coffee[0].strftime("%d.%m"), cut.strip()))
    pieces.append("Что обычно помогает: ложиться и вставать в одно и то же время, за час до сна убрать экран и не пить кофеин после обеда.")
    if not rows:
        pieces.append("Запиши, во сколько лёг и встал, — тогда смогу посмотреть по твоим данным.")
    return " ".join(pieces)


def _mood_answer(st: Dict[str, Any], today: dt.date) -> str:
    pieces: List[str] = []
    mood_rows = [(d, r) for d, r in _sorted_dated(_as_list(st.get("moodLog"))) if d <= today]
    if mood_rows:
        chunks = []
        for d, r in mood_rows[-3:]:
            sc = _num(r.get("score"))
            if sc is None:
                continue
            note = _one_line(r.get("note"), 80)
            chunks.append("%s — %s/10%s" % (d.strftime("%d.%m"), _fmt_num(sc), " («%s»)" % note if note else ""))
        if chunks:
            pieces.append("Настроение: " + "; ".join(chunks) + ".")
        week = _week_mood(st, today)
        if week:
            pieces.append("Среднее за 7 дней — %s/10." % week)
    else:
        pieces.append("Отметок настроения в приложении пока нет.")
    pts = []
    for p in _as_list(_as_dict(_as_dict(st.get("modules")).get("energy")).get("points")):
        if not isinstance(p, dict):
            continue
        d = _parse_iso(p.get("d"))
        v = _num(p.get("v"))
        if d is not None and d <= today and v is not None:
            pts.append((d, str(p.get("t") or ""), v))
    pts.sort()
    if pts:
        d, tm, v = pts[-1]
        pieces.append("Энергия: последняя отметка — %s/100 (%s %s)." % (_fmt_num(v), d.strftime("%d.%m"), tm))
    if not mood_rows and not pts:
        pieces.append("Запиши настроение и энергию — например, «настроение 7, энергия 6» — и я посмотрю динамику.")
    else:
        pieces.append("Если настроение или силы держатся низкими несколько дней, начни с маленького шага: короткая прогулка, стакан воды, запись в дневник. И скажи об этом близкому человеку — это не слабость.")
    return " ".join(pieces)


def _finance_answer(st: Dict[str, Any], today: dt.date) -> str:
    fin = _as_dict(_as_dict(st.get("modules")).get("finance"))
    ops = [o for o in _as_list(fin.get("ops")) if isinstance(o, dict)]
    exp7, inc7 = _week_finance(st, today)
    balance = _num(fin.get("balance"))
    if not ops:
        return "Записей о тратах и доходах пока нет. Скажи, например, «потратил 500 на продукты» — и я запишу."
    pieces = []
    if exp7 or inc7:
        pieces.append("За последние 7 дней: расходы — %s, доходы — %s." % (_fmt_money(exp7), _fmt_money(inc7)))
    by_cat: Dict[str, float] = {}
    for o in ops:
        d = _parse_iso(o.get("date"))
        if d is None or d > today or (today - d).days >= 7 or o.get("kind") == "income":
            continue
        cat = o.get("cat") if isinstance(o.get("cat"), str) else "other"
        by_cat[cat] = by_cat.get(cat, 0) + (_num(o.get("amount")) or 0)
    if by_cat:
        top = sorted(by_cat.items(), key=lambda kv: -kv[1])[:4]
        pieces.append("Больше всего ушло: " + ", ".join("%s — %s" % (FINANCE_CAT_NAMES.get(c, c), _fmt_money(v)) for c, v in top) + ".")
    if balance is not None:
        pieces.append("Баланс сейчас — %s." % _fmt_money(balance))
    return " ".join(pieces) or "За последнюю неделю трат и доходов не записано."


def _habits_answer(st: Dict[str, Any], today: dt.date) -> str:
    habits = [h for h in _as_list(st.get("habits")) if isinstance(h, dict) and h.get("id")]
    if not habits:
        return "Привычек пока нет. Можешь попросить: «Отметь привычку „Чтение“» — я создам её и отмечу на сегодня."
    iso = today.isoformat()
    counts: Dict[str, int] = {}
    for r in _as_list(st.get("habitLog")):
        if isinstance(r, dict) and r.get("date") == iso:
            counts[r.get("habitId")] = counts.get(r.get("habitId"), 0) + int(_num(r.get("count")) or 0)
    done = []
    for h in habits[:8]:
        name = _one_line(h.get("name"), 40) or str(h.get("id"))
        n = counts.get(h.get("id"), 0)
        if n:
            done.append("%s — %d" % (name, n))
    pieces = []
    if done:
        pieces.append("Сегодня отмечено: " + "; ".join(done) + ".")
    else:
        pieces.append("Сегодня привычки ещё не отмечены.")
    streak = _num(st.get("streak"))
    if streak:
        pieces.append("Серия — %d дн." % int(streak))
    pieces.append("Отметить привычку можно так: «Отметь привычку „Чтение“».")
    return " ".join(pieces)


def _plan_answer(st: Dict[str, Any], today: dt.date) -> str:
    plan = _today_plan(st, today)
    goals = [g for g in _as_list(st.get("goals")) if isinstance(g, dict) and not g.get("done") and _one_line(g.get("title"), 100)]
    pieces = []
    if plan:
        chunks = []
        for t in plan[:6]:
            title = _one_line(t.get("title"), 80)
            if not title:
                continue
            chunks.append("%s%s%s" % ("✅ " if t.get("done") else "", title, " (%s)" % t["time"] if t.get("time") else ""))
        pieces.append("План на сегодня: " + "; ".join(chunks) + ".")
        left = sum(1 for t in plan if isinstance(t, dict) and not t.get("done"))
        if left:
            pieces.append("Осталось задач: %d." % left)
    else:
        pieces.append("На сегодня в плане пока пусто.")
    if goals:
        pieces.append("Активные цели: " + "; ".join("%s (%s)" % (_one_line(g.get("title"), 70), _HORIZON_NAMES.get(g.get("horizon"), "месяц")) for g in goals[:4]) + ".")
    pieces.append("Могу добавить задачу: «Добавь задачу: английский 20 минут, в 19:00».")
    return " ".join(pieces)


def _health_answer(st: Dict[str, Any], today: dt.date) -> str:
    pieces = []
    health = _as_dict(st.get("health"))
    cal_prof = _as_dict(_as_dict(_as_dict(st.get("modules")).get("calories")).get("profile"))
    weight = _num(cal_prof.get("weight")) or _num(health.get("weight"))
    if weight:
        pieces.append("Вес по последним данным — %s кг." % _fmt_num(weight))
    records = _as_dict(st.get("records"))
    rec = []
    for ex, meta in RECORD_DEFS.items():
        v = _num(records.get(ex))
        if v is not None:
            rec.append("%s — %s %s" % (meta["title"], _fmt_num(v), meta["unit"]))
    if rec:
        pieces.append("Рекорды: " + "; ".join(rec) + ".")
    chunks = []
    for rec_row in _as_list(_as_dict(_as_dict(st.get("modules")).get("health2")).get("symptoms")):
        if not isinstance(rec_row, dict):
            continue
        d = _parse_iso(rec_row.get("date"))
        if d is None or d > today or (today - d).days > 14:
            continue
        sub = []
        for it in _as_list(rec_row.get("items")):
            if isinstance(it, dict) and it.get("sid"):
                lvl = _num(it.get("level"))
                sub.append("%s%s" % (it.get("sid"), "(%s)" % _fmt_num(lvl) if lvl is not None else ""))
        temp = _num(rec_row.get("temp"))
        if temp:
            sub.append("температура %s" % _fmt_num(temp))
        if sub:
            chunks.append("%s: %s" % (d.strftime("%d.%m"), ", ".join(sub)))
    if chunks:
        pieces.append("Недавние записи о самочувствии: " + "; ".join(chunks[-3:]) + ". Это не диагноз и не замена врачу: если что-то повторяется или не проходит, покажись врачу.")
    if not pieces:
        return "Пока нет данных о весе, рекордах или самочувствии. Запиши, например, «вес 78,5» или «вес 78,5, отжался 30 раз» — и я запомню."
    pieces.append("Записать можно так: «вес 78,5» или «отжался 30 раз».")
    return " ".join(pieces)


def _general_answer(st: Dict[str, Any], today: dt.date) -> str:
    facts = []
    sleep_rows = [(d, r) for d, r in _sorted_dated(_as_list(st.get("sleepLog"))) if d <= today]
    if sleep_rows:
        h = _num(sleep_rows[-1][1].get("hours"))
        if h is not None:
            facts.append("сон — %s ч" % _fmt_num(h))
    mood_rows = [(d, r) for d, r in _sorted_dated(_as_list(st.get("moodLog"))) if d <= today]
    if mood_rows:
        sc = _num(mood_rows[-1][1].get("score"))
        if sc is not None:
            facts.append("настроение — %s/10" % _fmt_num(sc))
    pts = []
    for p in _as_list(_as_dict(_as_dict(st.get("modules")).get("energy")).get("points")):
        if isinstance(p, dict) and _num(p.get("v")) is not None and _parse_iso(p.get("d")) and _parse_iso(p.get("d")) <= today:
            pts.append((p.get("d"), _num(p.get("v"))))
    if pts:
        pts.sort()
        facts.append("энергия — %s/100" % _fmt_num(pts[-1][1] or 0))
    exp7, inc7 = _week_finance(st, today)
    if exp7 or inc7:
        facts.append("траты за 7 дней — %s" % _fmt_money(exp7))
    plan = _today_plan(st, today)
    if plan:
        facts.append("в плане на сегодня — %d задач" % len(plan))
    streak = _num(st.get("streak"))
    if streak:
        facts.append("серия — %d дн." % int(streak))
    if facts:
        return ("Сейчас ИИ-модель недоступна, поэтому отвечаю по данным приложения. "
                "Коротко: " + "; ".join(facts) + ". Спроси про сон, настроение и энергию, финансы, привычки или план — разберу подробнее. А если хочешь что-то записать, скажи, например: «Добавь задачу: прогулка 30 минут».")
    return ("Сейчас ИИ-модель недоступна, а записей в приложении пока мало. Запиши сон, настроение, энергию, траты или задачи — например, «настроение 7, энергия 6» — и я смогу отвечать по делу. Задачи тоже могу добавлять в план: «Добавь задачу: прогулка 30 минут».")


def data_answer(st: Dict[str, Any], message: str, today: Optional[dt.date] = None) -> str:
    """Ответ по данным без LLM: выбирает тему по словам вопроса."""
    today = _today(today)
    t = (message or "").lower().replace("ё", "е")
    topics: List[Tuple[Tuple[str, ...], Any]] = [
        (("уснуть", "заснуть", "бессонн", "не сплю", "плохо сплю", "сон", "спать", "сплю", "просыпа", "высыпа"), _sleep_answer),
        (("настроен", "настроени", "груст", "тревог", "плохо", "энерги", "сил", "устал", "выгорел", "апати"), _mood_answer),
        (("деньг", "финанс", "потрат", "расход", "бюджет", "баланс", "заработ", "доход", "трат"), _finance_answer),
        (("привычк", "серия", "streak", "дисциплин"), _habits_answer),
        (("план", "сегодня", "задач", "сделать", "цел"), _plan_answer),
        (("здоров", "болит", "температур", "симптом", "вес", "рекорд", "отжим", "подтяг", "присед", "бег", "планк"), _health_answer),
    ]
    for words, fn in topics:
        if any(w in t for w in words):
            return fn(st, today)
    return _general_answer(st, today)


def fallback_answer(state: Any, message: str, today: Optional[dt.date] = None) -> Dict[str, Any]:
    """Детерминированный ответ, когда LLM недоступен или вернул мусор."""
    today = _today(today)
    st = _as_dict(state)
    msg = _one_line(message, MAX_MESSAGE)
    if ai_insights.is_insight_question(msg):
        return insights_answer(st, today)
    actions: List[Dict[str, Any]] = []
    if is_action_request(msg):
        try:
            actions = deterministic_actions(msg)
        except Exception:  # pragma: no cover — фолбэк не должен падать
            logger.exception("ai_chat: детерминированный разбор упал")
            actions = []
    if actions:
        reply = ("Готов записать это в приложение. Проверь, что я понял правильно, и нажми "
                 "«Подтвердить» — без твоего согласия ничего не меняю.")
        return {"reply": reply, "actions": actions, "rejected": [], "source": "fallback",
                "notice": NOTICE_FALLBACK, "model": None}
    try:
        reply = data_answer(st, msg, today)
    except Exception:  # pragma: no cover
        logger.exception("ai_chat: ответ по данным упал")
        reply = ("Сейчас ИИ временно недоступен. Попробуй ещё раз чуть позже — "
                 "или попроси записать что-то простым текстом, например «настроение 7».")
    return {"reply": reply, "actions": [], "rejected": [], "source": "fallback",
            "notice": NOTICE_FALLBACK, "model": None}


def insights_answer(state: Any, today: Optional[dt.date] = None) -> Dict[str, Any]:
    """Ответ на вопрос «что ты замечаешь» — только наблюдения по данным.

    Детерминированно и без LLM: цифры берутся из state, поэтому модель не
    может ничего придумать. Если данных мало — честно говорит об этом.
    """
    try:
        reply = ai_insights.insights_reply(state, _today(today))
    except Exception:  # pragma: no cover — фолбэк не должен падать
        logger.exception("ai_chat: не удалось собрать наблюдения")
        reply = ai_insights.EMPTY_TEXT
    return {"reply": reply, "actions": [], "rejected": [], "source": "fallback",
            "notice": None, "model": None}


# ===========================================================================
# Основной вход: ответ ассистента (sync и async)
# ===========================================================================


def _finalize_llm(raw: str, message: str, state: Any, today: dt.date,
                  result: Any) -> Dict[str, Any]:
    reply, raw_actions, structured = parse_llm_output(raw)
    if not reply:
        fb = fallback_answer(state, message, today)
        fb["notice"] = "Не смог разобрать ответ ИИ — отвечаю по данным приложения."
        fb["model"] = getattr(result, "model", None)
        return fb
    actions: List[Dict[str, Any]] = []
    rejected: List[Dict[str, str]] = []
    if structured and raw_actions and is_action_request(message):
        actions, rejected = normalize_actions(raw_actions)
    return {"reply": reply, "actions": actions, "rejected": rejected, "source": "llm",
            "notice": None, "model": getattr(result, "model", None)}


def _prepare(message: Any, history: Any) -> str:
    msg = _one_line(message, MAX_MESSAGE)
    return msg


def answer(state: Any, message: Any, history: Any = None,
           today: Optional[dt.date] = None, *, use_llm: bool = True) -> Dict[str, Any]:
    """Синхронно получает ответ ассистента. Никогда не бросает из-за LLM."""
    day = _today(today)
    msg = _prepare(message, history)
    if not msg:
        return {"reply": "Напиши, что хочешь спросить или записать.", "actions": [],
                "rejected": [], "source": "fallback", "notice": None, "model": None}
    if ai_insights.is_insight_question(msg):
        return insights_answer(state, day)
    if not use_llm:
        return fallback_answer(state, msg, day)
    messages = build_messages(state, msg, history, day)
    try:
        result = llm.chat(messages)
    except llm.LLMError as exc:
        logger.warning("ai_chat: LLM недоступен: %s", exc)
        return fallback_answer(state, msg, day)
    except Exception:
        logger.exception("ai_chat: неожиданная ошибка LLM")
        return fallback_answer(state, msg, day)
    return _finalize_llm(getattr(result, "content", "") or "", msg, state, day, result)


async def answer_async(state: Any, message: Any, history: Any = None,
                       today: Optional[dt.date] = None, *, use_llm: bool = True) -> Dict[str, Any]:
    """Асинхронно получает ответ ассистента. Никогда не бросает из-за LLM."""
    day = _today(today)
    msg = _prepare(message, history)
    if not msg:
        return {"reply": "Напиши, что хочешь спросить или записать.", "actions": [],
                "rejected": [], "source": "fallback", "notice": None, "model": None}
    if ai_insights.is_insight_question(msg):
        return insights_answer(state, day)
    if not use_llm:
        return fallback_answer(state, msg, day)
    messages = build_messages(state, msg, history, day)
    try:
        result = await llm.achat(messages)
    except llm.LLMError as exc:
        logger.warning("ai_chat: LLM недоступен: %s", exc)
        return fallback_answer(state, msg, day)
    except Exception:
        logger.exception("ai_chat: неожиданная ошибка LLM")
        return fallback_answer(state, msg, day)
    return _finalize_llm(getattr(result, "content", "") or "", msg, state, day, result)


# ===========================================================================
# Дневной лимит обращений к LLM (на процесс)
# ===========================================================================

_DAILY: Dict[str, Tuple[str, int]] = {}
_DAILY_LOCK = threading.Lock()


def _daily_limit() -> int:
    raw = os.getenv("AI_DAILY_LIMIT")
    try:
        value = int(str(raw).strip()) if raw is not None else DAILY_LIMIT_DEFAULT
    except (TypeError, ValueError):
        value = DAILY_LIMIT_DEFAULT
    return value if value > 0 else DAILY_LIMIT_DEFAULT


def take_daily(tg_id: Any, today: Optional[dt.date] = None,
               limit: Optional[int] = None) -> bool:
    """True, если в пределах дневного лимита; иначе False."""
    lim = limit if limit is not None else _daily_limit()
    day_iso = _today(today).isoformat()
    key = str(tg_id)
    with _DAILY_LOCK:
        if len(_DAILY) > 20000:
            _DAILY.clear()
        prev = _DAILY.get(key)
        used = prev[1] if prev and prev[0] == day_iso else 0
        if used >= lim:
            return False
        _DAILY[key] = (day_iso, used + 1)
        return True


# ===========================================================================
# FastAPI-роутер
# ===========================================================================


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ChatTurn(Strict):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class ChatIn(Strict):
    message: str = Field(min_length=1, max_length=MAX_MESSAGE)
    history: List[ChatTurn] = Field(default_factory=list, max_length=32)

    @field_validator("message")
    @classmethod
    def _clean_message(cls, value: str) -> str:
        text = _CTRL_RE.sub("", value).strip()
        if not text:
            raise ValueError("empty message")
        return text


class TtsIn(Strict):
    text: str = Field(min_length=1, max_length=TTS_MAX_CHARS)

    @field_validator("text")
    @classmethod
    def _clean_text(cls, value: str) -> str:
        text = _CTRL_RE.sub(" ", value)
        text = re.sub(r"\s+", " ", text).strip()
        if not text:
            raise ValueError("empty text")
        return text


class ApplyIn(Strict):
    actions: List[Dict[str, Any]] = Field(default_factory=list, max_length=32)


async def require_identity(request: Request) -> Tuple[int, str]:
    """Единая проверка пользователя, как у остального API (ленивый импорт main)."""
    import main as main_module

    return await main_module.current_identity(
        request,
        x_telegram_init_data=request.headers.get("X-Telegram-Init-Data"),
        x_app_token=request.headers.get("X-App-Token"),
    )


async def require_active_access(
    request: Request,
    identity: Tuple[int, str] = Depends(require_identity),
) -> Tuple[int, str]:
    import main as main_module

    return await main_module.require_active_access(request, identity)


async def _rate_limit(request: Request, tg_id: int, *, write: bool) -> None:
    """Лимитеры основного приложения; тесты подменяют эту функцию."""
    import main as main_module

    limiter = main_module.WRITE_LIMITER if write else main_module.READ_LIMITER
    key = ("w:%s" if write else "r:%s") % tg_id
    await main_module.security.enforce_rate_limit(limiter, request, key=key)


def _load_state(tg_id: int) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    try:
        saved = userstate.get_state(tg_id)
    except Exception:
        logger.exception("ai_chat: не удалось прочитать состояние")
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                            detail="Service unavailable")
    saved = saved if isinstance(saved, dict) else {}
    state = saved.get("state") if isinstance(saved.get("state"), dict) else {}
    return state, saved


def _tts_clean_text(text: str) -> str:
    """Убирает markdown/эмодзи, чтобы голос читал обычную речь, а не звёздочки."""
    clean = re.sub(r"```.*?```", " ", text, flags=re.S)
    clean = re.sub(r"`([^`]*)`", r"\1", clean)
    clean = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", clean)
    clean = re.sub(r"https?://\S+", "ссылка", clean)
    clean = re.sub(r"[*_#~>|]+", " ", clean)
    # Эмодзи и пиктограммы не читаем вслух.
    clean = re.sub(
        "[\U0001F000-\U0001FAFF\U00002600-\U000027BF\U0001F1E6-\U0001F1FF\uFE0F\u200D]+",
        " ",
        clean,
    )
    clean = re.sub(r"\s+", " ", clean).strip()
    return clean


async def _synthesize_edge_tts(text: str) -> bytes:
    """Основной голос — ru-RU-SvetlanaNeural, как в ролике Synapse."""
    import edge_tts

    communicate = edge_tts.Communicate(
        text, voice=TTS_VOICE, rate=TTS_RATE, pitch=TTS_PITCH
    )
    audio = bytearray()
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            audio.extend(chunk["data"])
    if not audio:
        raise RuntimeError("empty tts audio")
    return bytes(audio)


def _split_tts_chunks(text: str, limit: int = 180) -> List[str]:
    """Режет текст на куски для Google TTS (лимит длины запроса ~200 символов)."""
    parts: List[str] = []
    for sentence in re.split(r"(?<=[.!?…])\s+", text):
        sentence = sentence.strip()
        if not sentence:
            continue
        while len(sentence) > limit:
            cut = sentence.rfind(" ", 0, limit)
            if cut <= 0:
                cut = limit
            parts.append(sentence[:cut].strip())
            sentence = sentence[cut:].strip()
        if sentence:
            parts.append(sentence)
    return parts or [text]


async def _synthesize_google_tts(text: str) -> bytes:
    """Запасной женский голос: edge-tts бывает недоступен с VPS (обрыв 1006)."""
    import httpx

    chunks = _split_tts_chunks(text)
    audio = bytearray()
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(12.0, connect=6.0),
        headers={"User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36"},
        follow_redirects=True,
    ) as client:
        for chunk in chunks:
            response = await client.get(
                "https://translate.google.com/translate_tts",
                params={
                    "ie": "UTF-8",
                    "q": chunk,
                    "tl": "ru",
                    "client": "tw-ob",
                    "ttsspeed": "0.9",
                },
            )
            response.raise_for_status()
            if not response.content:
                raise RuntimeError("empty google tts audio")
            audio.extend(response.content)
    return bytes(audio)


async def _synthesize_tts(text: str) -> bytes:
    """Синтез речи женским голосом: edge-tts, при недоступности — Google TTS."""
    global _EDGE_TTS_DOWN_UNTIL
    if time.monotonic() >= _EDGE_TTS_DOWN_UNTIL:
        try:
            result = await asyncio.wait_for(_synthesize_edge_tts(text), timeout=2.5)
            return result
        except Exception as exc:  # сеть edge-tts иногда рвёт поток / IP VPS заблокирован
            _EDGE_TTS_DOWN_UNTIL = time.monotonic() + 600.0
            logger.warning(
                "ai_chat: edge-tts недоступен (%s), на 10 минут переключаюсь на запасной голос",
                type(exc).__name__,
            )
    return await _synthesize_google_tts(text)


router = APIRouter(tags=["ai"])


@router.post("/api/ai/chat")
@router.post("/ai/chat", include_in_schema=False)
async def ai_chat_endpoint(
    data: ChatIn,
    request: Request,
    identity: Tuple[int, str] = Depends(require_active_access),
) -> Dict[str, Any]:
    """ИИ-чат: отвечает по данным пользователя и предлагает действия.

    Ничего не сохраняет в состояние. Действия из ответа применяются только
    через POST /api/ai/apply после подтверждения пользователем.
    """
    tg_id, _username = identity
    await _rate_limit(request, tg_id, write=False)
    if not take_daily(tg_id):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                            detail="AI daily limit reached")
    state, _saved = _load_state(tg_id)
    history = [turn.model_dump() for turn in data.history]
    result = await answer_async(state, data.message, history)
    return {
        "status": "success",
        "ok": True,
        "reply": result.get("reply") or "",
        "actions": result.get("actions") or [],
        "rejected": result.get("rejected") or [],
        "source": result.get("source") or "fallback",
        "notice": result.get("notice"),
        "model": result.get("model"),
    }


@router.post("/api/ai/tts")
@router.post("/ai/tts", include_in_schema=False)
async def ai_tts_endpoint(
    data: TtsIn,
    request: Request,
    identity: Tuple[int, str] = Depends(require_active_access),
) -> Response:
    """Озвучка ответа ИИ женским голосом (mp3). Кэширует повторы в памяти."""
    tg_id, _username = identity
    await _rate_limit(request, tg_id, write=False)
    clean = _tts_clean_text(data.text)
    if not clean:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail="empty text")
    cache_key = hashlib.sha256(
        f"{TTS_VOICE}|{TTS_RATE}|{TTS_PITCH}|{clean}".encode("utf-8")
    ).hexdigest()
    with _TTS_CACHE_LOCK:
        cached = _TTS_CACHE.get(cache_key)
        if cached is not None:
            _TTS_CACHE.move_to_end(cache_key)
    if cached is None:
        try:
            audio = await asyncio.wait_for(
                _synthesize_tts(clean), timeout=TTS_TIMEOUT_SECONDS
            )
        except Exception:
            logger.exception("ai_chat: не удалось озвучить ответ")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="TTS unavailable",
            )
        with _TTS_CACHE_LOCK:
            _TTS_CACHE[cache_key] = audio
            _TTS_CACHE.move_to_end(cache_key)
            while len(_TTS_CACHE) > TTS_CACHE_LIMIT:
                _TTS_CACHE.popitem(last=False)
        cached = audio
    return Response(
        content=cached,
        media_type="audio/mpeg",
        headers={
            "Cache-Control": "private, max-age=86400",
            "Content-Disposition": 'inline; filename="synapse-voice.mp3"',
        },
    )


@router.post("/api/ai/apply")
@router.post("/ai/apply", include_in_schema=False)
async def ai_apply_endpoint(
    data: ApplyIn,
    request: Request,
    identity: Tuple[int, str] = Depends(require_active_access),
) -> Dict[str, Any]:
    """Применяет подтверждённые действия к состоянию пользователя."""
    tg_id, username = identity
    await _rate_limit(request, tg_id, write=True)
    if len(data.actions) > MAX_ACTIONS:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail="Too many actions")
    state, saved = _load_state(tg_id)
    result = apply_actions(state, data.actions)
    new_state: Dict[str, Any] = state
    updated_at = saved.get("updated_at")
    if result["changed"] > 0:
        try:
            stored = userstate.save_state(tg_id, username, state)
        except ValueError:
            raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                                detail="State too large")
        except Exception:
            logger.exception("ai_chat: не удалось сохранить состояние")
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                                detail="Service unavailable")
        new_state = stored.get("state") if isinstance(stored, dict) and isinstance(stored.get("state"), dict) else state
        updated_at = stored.get("updated_at") if isinstance(stored, dict) else updated_at
    return {
        "status": "success",
        "ok": True,
        "applied": result["applied"],
        "skipped": result["skipped"],
        "items": result["items"],
        "changed": result["changed"],
        "state": new_state,
        "updated_at": updated_at,
    }


@router.get("/api/ai/examples")
@router.get("/ai/examples", include_in_schema=False)
async def ai_examples_endpoint(
    request: Request,
    identity: Tuple[int, str] = Depends(require_active_access),
) -> Dict[str, Any]:
    """Примеры вопросов и команд для быстрых подсказок в чате."""
    tg_id, _username = identity
    await _rate_limit(request, tg_id, write=False)
    return {
        "status": "success",
        "ok": True,
        "examples": list(EXAMPLES),
        "greeting": GREETING,
        "max_len": MAX_MESSAGE,
        "daily_limit": _daily_limit(),
    }


@router.get("/api/ai/insights")
@router.get("/api/assistant/insights", include_in_schema=False)
@router.get("/assistant/insights", include_in_schema=False)
@router.get("/ai/insights", include_in_schema=False)
async def ai_insights_endpoint(
    request: Request,
    identity: Tuple[int, str] = Depends(require_active_access),
) -> Dict[str, Any]:
    """Наблюдения Synapse по реальным данным пользователя (без LLM).

    Отдаёт до трёх детерминированных наблюдений: сон, настроение, привычки,
    расходы. Ничего не сохраняет и не меняет. Если данных мало — пустой
    список, фронтенд показывает только быстрые действия.
    """
    tg_id, _username = identity
    await _rate_limit(request, tg_id, write=False)
    state, _saved = _load_state(tg_id)
    try:
        items = ai_insights.build_insights(state)
    except Exception:  # pragma: no cover — модуль сам ловит ошибки данных
        logger.exception("ai_chat: не удалось собрать наблюдения")
        items = []
    return {
        "status": "success",
        "ok": True,
        "insights": items[:ai_insights.MAX_INSIGHTS],
    }
