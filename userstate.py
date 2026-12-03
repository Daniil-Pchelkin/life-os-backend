"""Серверное хранение прогресса пользователя.

Зачем
=====
Раньше ВСЁ состояние приложения жило только в `localStorage` браузера.
Последствия:
  * очистил кэш / сменил устройство — прогресс потерян;
  * кнопка «Сбросить прогресс» не работала, потому что сервер о прогрессе
    ничего не знал;
  * данные легко подделать через DevTools.

Теперь состояние сохраняется в БД (`user_state`), а `localStorage`
остаётся быстрым кэшем для мгновенного старта.

Модель доверия
==============
Состояние присылает клиент, поэтому сервер его НЕ доверяет слепо:
  * белый список полей — неизвестные отбрасываются;
  * числа обрезаются по диапазону;
  * строки чистятся от разметки и обрезаются по длине;
  * XP и уровень НЕ принимаются от клиента напрямую — они пересчитываются
    из завершённых курсов и подтверждённых записей. Иначе состояние
    превратится в «накрути себе что угодно».

Ограничение размера — защита от «состояния» на десятки мегабайт.
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import re
from typing import Any, Dict

import envload
import subscriptions

logger = logging.getLogger("axiom.userstate")

#: Максимальный размер принимаемого JSON.
MAX_STATE_BYTES = 64 * 1024

VALID_PILLARS = ("mind", "body", "inner_state", "career", "connections")

#: Белый список полей. Всё остальное отбрасывается.
TEXT_FIELDS = {
    "username": 40,
}
NUMBER_FIELDS = {
    "streak": (0, 100000),
    "sfxVol": (0, 100),
    "musicVol": (0, 100),
    "englishDay": (1, 365),
    "englishMax": (1, 365),
}
BOOL_FIELDS = ("sfx", "music", "fxEnabled")
ENUM_FIELDS = {
    "selectedPillar": VALID_PILLARS,
    "courseFilter": ("all",) + VALID_PILLARS,
    "lbFilter": ("total",) + VALID_PILLARS,
}

_KEY_RE = re.compile(r"^[a-z0-9_]+:d\d{1,3}$", re.IGNORECASE)
_COURSE_ID_RE = re.compile(r"^[a-z][a-z0-9_]{2,40}$")


def _text(value: Any, max_len: int) -> str:
    if not isinstance(value, str):
        return ""
    cleaned = "".join(ch for ch in value if ch.isprintable())
    cleaned = re.sub(r"[<>&\"'`\\]", "", cleaned)
    return cleaned.strip()[:max_len]


def _number(value: Any, low: float, high: float) -> float | None:
    """Приводит число к диапазону. Возвращает None, если значение нечисловое.

    None означает «поле отбросить»: клиент применит свой дефолт. Обнулять
    нельзя — пользователь потерял бы настройку из-за одного битого поля.
    """
    if isinstance(value, bool):
        return None
    try:
        n = float(value)
    except (TypeError, ValueError):
        return None
    # NaN / +-Infinity не проходят в JSON, но защищаемся и от них
    if n != n or n in (float("inf"), float("-inf")):
        return None
    return max(low, min(high, n))


def sanitize_state(raw: Any) -> Dict[str, Any]:
    """Приводит присланное состояние к безопасному виду.

    Возвращает только известные поля с корректными типами. Никогда не бросает
    исключение: цель — починить мусор, а не упасть на нём.
    """
    if not isinstance(raw, dict):
        return {}

    out: Dict[str, Any] = {}

    for field, max_len in TEXT_FIELDS.items():
        if field in raw:
            out[field] = _text(raw[field], max_len)

    for field, (low, high) in NUMBER_FIELDS.items():
        if field in raw:
            n = _number(raw[field], low, high)
            if n is not None:
                out[field] = int(n)

    for field in BOOL_FIELDS:
        if field in raw:
            out[field] = bool(raw[field])

    for field, allowed in ENUM_FIELDS.items():
        value = raw.get(field)
        if isinstance(value, str) and value in allowed:
            out[field] = value

    # Завершённые курсы: только строки разумной длины
    if isinstance(raw.get("completedCourses"), list):
        courses = []
        for item in raw["completedCourses"][:100]:
            if isinstance(item, str) and re.fullmatch(r"[a-z0-9_]{1,64}", item):
                if item not in courses:
                    courses.append(item)
        out["completedCourses"] = courses

    # Навыки
    if isinstance(raw.get("skills"), list):
        skills = []
        for item in raw["skills"][:200]:
            s = _text(item, 120)
            if s and s not in skills:
                skills.append(s)
        out["skills"] = skills

    # Просмотренные видео: ключ «курс:dN», значение true
    if isinstance(raw.get("watchedVideos"), dict):
        watched = {}
        for key, value in list(raw["watchedVideos"].items())[:1000]:
            if isinstance(key, str) and _KEY_RE.fullmatch(key) and value is True:
                watched[key] = True
        out["watchedVideos"] = watched

    # Прогресс модулей курсов: { "<course_id>": {"done": [..], "cur": n} }.
    # Без этого поля сервер отбрасывал прогресс, и при входе с другого
    # устройства все модули снова оказывались закрыты.
    if isinstance(raw.get("courseProgress"), dict):
        progress: Dict[str, Any] = {}
        for course_id, entry in list(raw["courseProgress"].items())[:200]:
            if not isinstance(course_id, str) or not _COURSE_ID_RE.fullmatch(course_id):
                continue
            if not isinstance(entry, dict):
                continue
            done_raw = entry.get("done")
            if not isinstance(done_raw, list):
                continue
            done = []
            for idx in done_raw[:200]:
                if isinstance(idx, int) and not isinstance(idx, bool) and 0 <= idx < 500:
                    if idx not in done:
                        done.append(idx)
            cur = entry.get("cur")
            if not (isinstance(cur, int) and not isinstance(cur, bool) and 0 <= cur < 500):
                cur = 0
            progress[course_id] = {"done": done, "cur": cur}
        out["courseProgress"] = progress

    # XP по столпам — только для отображения; серверные данные важнее
    if isinstance(raw.get("stats"), dict):
        stats = {}
        for pillar in VALID_PILLARS:
            entry = raw["stats"].get(pillar)
            if isinstance(entry, dict):
                xp = _number(entry.get("xp"), 0, 10_000_000)
                if xp is not None:
                    stats[pillar] = {"xp": int(xp)}
        if stats:
            out["stats"] = stats

    # Здоровье
    if isinstance(raw.get("health"), dict):
        h = raw["health"]
        health = {
            "sex": h.get("sex") if h.get("sex") in ("m", "f", "") else "",
            "age": _text(h.get("age"), 8),
            "height": _text(h.get("height"), 8),
            "weight": _text(h.get("weight"), 8),
            "lung": None,
        }
        if h.get("lung") is not None:
            lung = _number(h.get("lung"), 0, 20)
            if lung is not None:
                health["lung"] = round(lung, 2)

        # Эти поля тоже сохраняем: без них терялся результат замера ЖЁЛ
        # и его история (в приложении они отображаются).
        if h.get("lungHeld") is not None:
            held = _number(h.get("lungHeld"), 0, 600)
            if held is not None:
                health["lungHeld"] = round(held, 2)
        if h.get("lungDoneAt") is not None:
            health["lungDoneAt"] = _text(h.get("lungDoneAt"), 20)
        if isinstance(h.get("lungHistory"), list):
            hist = []
            for item in h["lungHistory"][:20]:
                if not isinstance(item, dict):
                    continue
                litres = _number(item.get("liters"), 0, 20)
                if litres is None:
                    continue
                hist.append({
                    "liters": round(litres, 2),
                    "held": round(_number(item.get("held"), 0, 600) or 0, 2),
                    "date": _text(item.get("date"), 20),
                })
            health["lungHistory"] = hist
        out["health"] = health

    # Дневник давления
    if isinstance(raw.get("bpLog"), list):
        log = []
        for entry in raw["bpLog"][:200]:
            if not isinstance(entry, dict):
                continue
            sys_v = _number(entry.get("sys"), 0, 300)
            dia_v = _number(entry.get("dia"), 0, 200)
            pulse_v = _number(entry.get("pulse"), 0, 250)
            if sys_v is None or dia_v is None or pulse_v is None:
                continue   # неполная запись — пропускаем, а не обнуляем
            log.append({
                "sys": int(sys_v),
                "dia": int(dia_v),
                "pulse": int(pulse_v),
                "date": _text(entry.get("date"), 20),
                "time": _text(entry.get("time"), 20),
            })
        out["bpLog"] = log

    # Рекорды: числовые значения по известным ключам
    if isinstance(raw.get("records"), dict):
        records = {}
        for key, value in list(raw["records"].items())[:50]:
            if isinstance(key, str) and re.fullmatch(r"[a-z]{2,20}", key):
                num = _number(value, 0, 10000)
                if num is not None:
                    records[key] = round(num, 2)
        out["records"] = records

    # История рекордов: без неё в профиле терялся график прогресса
    if isinstance(raw.get("recordHistory"), list):
        history = []
        for item in raw["recordHistory"][:100]:
            if not isinstance(item, dict):
                continue
            rec_id = _text(item.get("id"), 20)
            if not rec_id:
                continue
            value = _number(item.get("value"), 0, 100000)
            history.append({
                "id": rec_id,
                "value": round(value, 2) if value is not None else 0,
                "unit": _text(item.get("unit"), 8),
                "ts": _text(item.get("ts"), 24),
            })
        out["recordHistory"] = history

    # Интересы и работа (влияют на советы коуча)
    if isinstance(raw.get("interests"), list):
        known = {"sport", "science", "languages", "business", "psychology",
                 "creative", "tech", "money", "social"}
        picked = []
        for item in raw["interests"][:12]:
            if isinstance(item, str) and item in known and item not in picked:
                picked.append(item)
        out["interests"] = picked
    if isinstance(raw.get("work"), str):
        out["work"] = _text(raw["work"], 60)

    # Журнал сна
    if isinstance(raw.get("sleepLog"), list):
        entries = []
        for item in raw["sleepLog"][:60]:
            if not isinstance(item, dict):
                continue
            hours = _number(item.get("hours"), 0, 16)
            if hours is None or hours <= 0:
                continue
            entries.append({
                "bed": _text(item.get("bed"), 5),
                "wake": _text(item.get("wake"), 5),
                "quality": int(_number(item.get("quality"), 1, 5) or 3),
                "hours": round(hours, 1),
                "date": _text(item.get("date"), 12),
            })
        out["sleepLog"] = entries

    # Ежедневные задания
    if isinstance(raw.get("quests"), dict):
        q = raw["quests"]
        done = []
        if isinstance(q.get("done"), list):
            for item in q["done"][:5]:
                if isinstance(item, str) and re.fullmatch(r"[a-z]{3,12}", item):
                    done.append(item)
        out["quests"] = {
            "date": _text(q.get("date"), 12),
            "done": done,
            "claimed": q.get("claimed") is True,
        }

    # Достижения
    if isinstance(raw.get("achievements"), list):
        got = []
        for item in raw["achievements"][:60]:
            if isinstance(item, str) and re.fullmatch(r"[a-z][a-z0-9_]{2,29}", item):
                if item not in got:
                    got.append(item)
        out["achievements"] = got

    return out


def get_state(telegram_id: int) -> Dict[str, Any] | None:
    """Читает сохранённое состояние или None, если записи нет."""
    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            cur.execute(
                "SELECT state, updated_at FROM user_state WHERE telegram_id = %s",
                (telegram_id,),
            )
            row = cur.fetchone()
    except subscriptions.StorageError:
        raise
    except Exception:
        logger.exception("не удалось прочитать состояние")
        raise

    if not row:
        return None

    data = row["state"]
    if isinstance(data, str):
        try:
            data = json.loads(data)
        except json.JSONDecodeError:
            return None
    return {
        "state": sanitize_state(data),
        "updated_at": row["updated_at"].isoformat() if row["updated_at"] else None,
    }


def save_state(telegram_id: int, username: str, raw_state: Any) -> Dict[str, Any]:
    """Сохраняет состояние. Возвращает то, что реально записано."""
    clean = sanitize_state(raw_state)

    payload = json.dumps(clean, ensure_ascii=False, separators=(",", ":"))
    if len(payload.encode("utf-8")) > MAX_STATE_BYTES:
        raise ValueError("state too large")

    now = dt.datetime.now(dt.timezone.utc)
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        subscriptions.ensure_user(cur, telegram_id, username)
        cur.execute(
            """
            INSERT INTO user_state (telegram_id, state, updated_at)
            VALUES (%s, %s::jsonb, %s)
            ON CONFLICT (telegram_id) DO UPDATE
               SET state = EXCLUDED.state, updated_at = EXCLUDED.updated_at
            """,
            (telegram_id, payload, now),
        )
    return {"state": clean, "updated_at": now.isoformat()}


def delete_state(telegram_id: int) -> None:
    """Полный сброс прогресса на сервере."""
    with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
        cur.execute("DELETE FROM user_state WHERE telegram_id = %s", (telegram_id,))
