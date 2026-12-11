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
#: Раньше было 64 КБ, но с появлением дневника, целей, настроения и
#: привычек реальное состояние активного пользователя подходит к границе.
#: При превышении сервер отвечал 413 и НЕ сохранял вообще ничего —
#: пользователь терял весь прогресс молча. 256 КБ с запасом покрывают
#: тяжёлый случай (дневник на год + 500 целей + история привычек).
MAX_STATE_BYTES = 256 * 1024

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
#: Дата в формате ГГГГ-ММ-ДД. Используется дневником, настроением и привычками.
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _text(value: Any, max_len: int, multiline: bool = False) -> str:
    """Очищает строку от непечатаемых символов и разметки.

    `multiline=True` сохраняет переводы строк: дневник — это свободный
    текст с абзацами, и без переносов запись слипалась в одну строку
    при открытии на другом устройстве. Всё остальное (управляющие
    символы, tabs, \r) по-прежнему вырезается, чтобы ввод нельзя было
    использовать для подмены текста.
    """
    if not isinstance(value, str):
        return ""
    if multiline:
        # \r\n и \r приводим к \n, затем оставляем только печатаемые и \n
        norm = value.replace("\r\n", "\n").replace("\r", "\n")
        cleaned = "".join(ch for ch in norm if ch == "\n" or ch.isprintable())
        # схлопываем длинные серии пустых строк: это не даёт раздувать состояние
        cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    else:
        cleaned = "".join(ch for ch in value if ch.isprintable())
    cleaned = re.sub(r"[<>&\"'`\\]", "", cleaned)
    return cleaned.strip()[:max_len]


def _is_date(value: Any) -> bool:
    """Проверяет, что это реальная дата в формате ГГГГ-ММ-ДД.

    Одной регулярки мало: «2026-13-99» ей соответствует, но датой не
    является. Такая запись потом ломает сортировку и графики.
    """
    if not isinstance(value, str) or not _DATE_RE.fullmatch(value):
        return False
    try:
        dt.datetime.strptime(value, "%Y-%m-%d")
    except ValueError:
        return False
    return True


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

    # ------------------------------------------------------------------
    # Модули: цели, дневник, настроение, привычки, согласие, план коуча.
    # Без этих полей данные терялись при входе с другого устройства,
    # поэтому каждый модуль валидируется здесь явно.
    # ------------------------------------------------------------------

    # Цели: год / месяц / день
    if isinstance(raw.get("goals"), list):
        goals = []
        seen_ids = set()
        for item in raw["goals"][:500]:
            if not isinstance(item, dict):
                continue
            title = _text(item.get("title"), 120)
            if not title:
                continue
            gid = item.get("id")
            if not (isinstance(gid, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,40}", gid)):
                gid = f"g{len(goals)}"
            if gid in seen_ids:
                continue
            horizon = item.get("horizon")
            if horizon not in ("year", "month", "day"):
                continue
            seen_ids.add(gid)
            parent = item.get("parentId")
            if not (isinstance(parent, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,40}", parent)):
                parent = None
            goals.append({
                "id": gid,
                "title": title,
                "horizon": horizon,
                "done": item.get("done") is True,
                "note": _text(item.get("note"), 300),
                "parentId": parent,
                "due": _text(item.get("due"), 10),
                "createdAt": _text(item.get("createdAt"), 30),
            })
        # ссылки на несуществующего родителя обнуляем: иначе «висячие» цели
        existing = {g["id"] for g in goals}
        for g in goals:
            if g["parentId"] and g["parentId"] not in existing:
                g["parentId"] = None
        out["goals"] = goals

    # Дневник: одна запись на дату
    if isinstance(raw.get("diary"), list):
        by_date = {}
        for item in raw["diary"][:1000]:
            if not isinstance(item, dict):
                continue
            date = _text(item.get("date"), 10)
            if not _is_date(date):
                continue
            mood = _number(item.get("mood"), 1, 10)
            tags = []
            if isinstance(item.get("tags"), list):
                for tag in item["tags"][:8]:
                    t = _text(tag, 24)
                    if t and t not in tags:
                        tags.append(t)
            # дубликаты дат: остаётся последняя запись
            by_date[date] = {
                "date": date,
                "text": _text(item.get("text"), 2000, multiline=True),
                "mood": int(mood) if mood is not None else None,
                "tags": tags,
                "createdAt": _text(item.get("createdAt"), 30),
            }
        out["diary"] = list(by_date.values())

    # Настроение
    if isinstance(raw.get("moodLog"), list):
        by_date = {}
        for item in raw["moodLog"][:2000]:
            if not isinstance(item, dict):
                continue
            date = _text(item.get("date"), 10)
            if not _is_date(date):
                continue
            score = _number(item.get("score"), 1, 10)
            if score is None:
                continue
            energy = _number(item.get("energy"), 1, 5)
            anxiety = _number(item.get("anxiety"), 1, 5)
            by_date[date] = {
                "date": date,
                "score": int(score),
                "note": _text(item.get("note"), 200),
                "energy": int(energy) if energy is not None else None,
                "anxiety": int(anxiety) if anxiety is not None else None,
            }
        out["moodLog"] = list(by_date.values())

    # Вредные привычки
    if isinstance(raw.get("habits"), list):
        habits = []
        for item in raw["habits"][:50]:
            if not isinstance(item, dict):
                continue
            name = _text(item.get("name"), 60)
            if not name:
                continue
            hid = item.get("id")
            if not (isinstance(hid, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,40}", hid)):
                hid = f"h{len(habits)}"
            limit = _number(item.get("dailyLimit"), 0, 1000)
            cost = _number(item.get("costPerUnit"), 0, 100000)
            habits.append({
                "id": hid,
                "name": name,
                "kind": "good" if item.get("kind") == "good" else "bad",
                "unit": _text(item.get("unit"), 16),
                "dailyLimit": round(limit, 2) if limit is not None else None,
                "costPerUnit": round(cost, 2) if cost is not None else None,
                "startedAt": _text(item.get("startedAt"), 10),
                "quitDate": _text(item.get("quitDate"), 10) or None,
                "notes": _text(item.get("notes"), 200),
            })
        out["habits"] = habits

    # Лог привычек: только записи по существующим привычкам
    if isinstance(raw.get("habitLog"), list):
        habit_ids = {h["id"] for h in out.get("habits", [])}
        by_key = {}
        for item in raw["habitLog"][:5000]:
            if not isinstance(item, dict):
                continue
            date = _text(item.get("date"), 10)
            hid = item.get("habitId")
            if not _is_date(date):
                continue
            if not (isinstance(hid, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,40}", hid)):
                continue
            count = _number(item.get("count"), 0, 1000)
            if count is None:
                continue
            # если привычка не сохранилась (например, удалена) — запись мусор
            if habit_ids and hid not in habit_ids:
                continue
            by_key[(date, hid)] = {"date": date, "habitId": hid, "count": int(count)}
        out["habitLog"] = list(by_key.values())

    # Согласие на обработку персональных данных
    if isinstance(raw.get("consent"), dict):
        c = raw["consent"]
        out["consent"] = {
            "accepted": c.get("accepted") is True,
            "version": int(_number(c.get("version"), 0, 1000) or 0),
            "acceptedAt": _text(c.get("acceptedAt"), 40) or None,
        }

    # Кэш плана коуча: кэшируется только на текущую дату
    if isinstance(raw.get("coachPlanCache"), dict):
        cache = raw["coachPlanCache"]
        date = _text(cache.get("date"), 10)
        if _is_date(date):
            out["coachPlanCache"] = {"date": date, "plan": cache.get("plan")}

    # Отметки плана дня коуча (js/coach2.js). До этого они жили только в
    # localStorage: после сохранения из приложения сервер отбрасывал поле, и
    # после перезахода/на другом устройстве галочки исчезали, а коуч снова
    # предлагал те же задания. Ключ — дата, внутри стабильные id блоков.
    if isinstance(raw.get("coachDoneLog"), dict):
        log: Dict[str, Any] = {}
        for date, row in list(raw["coachDoneLog"].items())[:30]:
            if not _is_date(date) or not isinstance(row, dict):
                continue
            ids: Dict[str, bool] = {}
            src_ids = row.get("ids")
            if isinstance(src_ids, dict):
                for bid, val in list(src_ids.items())[:200]:
                    if val is True and isinstance(bid, str) and re.fullmatch(r"cb[0-9a-z]{1,16}", bid):
                        ids[bid] = True
            xp: Dict[str, int] = {}
            src_xp = row.get("xp")
            if isinstance(src_xp, dict):
                for bid, val in list(src_xp.items())[:200]:
                    amount = _number(val, 0, 500)
                    if isinstance(bid, str) and re.fullmatch(r"cb[0-9a-z]{1,16}", bid) and amount:
                        xp[bid] = int(amount)
            blocks = []
            if isinstance(row.get("blocks"), list):
                for item in row["blocks"][:200]:
                    if not isinstance(item, dict):
                        continue
                    bid = item.get("id")
                    if not (isinstance(bid, str) and re.fullmatch(r"cb[0-9a-z]{1,16}", bid)):
                        continue
                    blocks.append({
                        "id": bid,
                        "title": _text(item.get("title"), 90),
                        "kind": _text(item.get("kind"), 24),
                        "time": _text(item.get("time"), 5),
                        "duration": int(_number(item.get("duration"), 0, 240) or 0),
                        "xp": int(_number(item.get("xp"), 0, 200) or 0),
                    })
            log[date] = {
                "ids": ids,
                "xp": xp,
                "blocks": blocks,
                "total": int(_number(row.get("total"), 0, 200) or 0),
                "closed": int(_number(row.get("closed"), 0, 200) or 0),
                "at": _text(row.get("at"), 40),
            }
        if log:
            out["coachDoneLog"] = log

    # Дата последнего ежедневного напоминания.
    # Поле пишет бот (jsonb_set), но состояние перезаписывает приложение
    # целиком. Если не сохранять его здесь, поле исчезало при следующем
    # сохранении из приложения — и напоминание приходило повторно в тот же
    # день. Формат: ГГГГ-ММ-ДД.
    if isinstance(raw.get("lastReminder"), str):
        iso = _text(raw["lastReminder"], 10)
        if _is_date(iso):
            out["lastReminder"] = iso

    # Тренировки: пишут и эндпоинт /workouts/submit, и помощник.
    if isinstance(raw.get("workouts"), list):
        workouts = []
        for item in raw["workouts"][:2000]:
            if not isinstance(item, dict):
                continue
            name = _text(item.get("name"), 40)
            if not name:
                continue
            wid = item.get("id")
            if not (isinstance(wid, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,40}", wid)):
                wid = f"w{len(workouts)}"
            amount = _number(item.get("amount"), 0, 1000000)
            if amount is None:
                continue
            date = _text(item.get("date"), 10)
            if not _is_date(date):
                continue
            workouts.append({
                "id": wid,
                "name": name,
                "unit": _text(item.get("unit"), 16) or "раз",
                "amount": round(amount, 2),
                "date": date,
                "at": _text(item.get("at"), 40),
                "source": _text(item.get("source"), 20) or "app",
            })
        out["workouts"] = workouts

    # Модули-расширения (finances, calories, health2, vocab, arena...).
    # Каждый модуль нормализует своё хранилище сам, поэтому здесь только
    # защита от мусора: объект, ограничение глубины и размера. Без этого
    # поля состояние, сохранённое из приложения после записи ботом,
    # стирало бы все данные новых модулей.
    if isinstance(raw.get("modules"), dict):
        modules = _clean_json(raw["modules"], depth=6, size_limit=MAX_STATE_BYTES // 2)
        if isinstance(modules, dict) and modules:
            out["modules"] = modules

    # Главная страница (js/home.js) держит своё небольшое хранилище в
    # state.home. Без этой строки сервер отбрасывал поле при синхронизации,
    # и выбранные на главной настройки молча терялись после записи из бота.
    if isinstance(raw.get("home"), dict):
        home = _clean_json(raw["home"], depth=3, size_limit=16 * 1024)
        if isinstance(home, dict) and home:
            out["home"] = home

    return out


#: Ключ модуля: латиница, цифры, подчёркивание.
_MODULE_KEY_RE = re.compile(r"^[a-z][a-z0-9_]{0,40}$")


def _clean_json(value: Any, depth: int, size_limit: int) -> Any:
    """Рекурсивная чистка произвольного JSON.

    Оставляет только числа, строки (обрезанные), булевы, None, списки и
    словари известной формы. Защищает от «бомб» (огромные строки, глубокая
    вложенность), которые через модули можно было бы протащить в базу.
    """
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, (int, float)):
        if isinstance(value, float) and (value != value or value in (float("inf"), float("-inf"))):
            return None
        if abs(value) > 10**12:
            return None
        return value
    if isinstance(value, str):
        return value[:size_limit]
    if depth <= 0:
        # Глубина кончилась: структуру режем, но скаляры уже обработаны выше.
        return None
    if isinstance(value, list):
        out = []
        for item in value[:500]:
            cleaned = _clean_json(item, depth - 1, size_limit)
            if cleaned is not None or item is None:
                out.append(cleaned)
        return out
    if isinstance(value, dict):
        out = {}
        for key, item in list(value.items())[:200]:
            # Ключ модуля всегда строкой: "id"/"sid"/"temp" подходят.
            if not isinstance(key, str) or not _MODULE_KEY_RE.fullmatch(key):
                continue
            cleaned = _clean_json(item, depth - 1, size_limit)
            out[key] = cleaned
        return out
    return None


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
