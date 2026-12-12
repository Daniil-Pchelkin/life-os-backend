"""Сфера «Отношения» — пары, записки, задания и импульсы тепла.

Контракт: ``life-os-frontend/docs/relationship-contract.md``. Модуль
самодостаточный: DDL, функции БД, ``APIRouter`` с префиксом
``/relationships`` и хелпер уведомлений в Telegram.

Ключевые инварианты
===================
1. Пара — это две строки ``users``, связанные строкой ``pairs``. Пока
   второй участник не принял приглашение, ``pairs.user2_id IS NULL``:
   такая строка — «приглашение», а не пара. Все выборки активной пары
   требуют ``user2_id IS NOT NULL``.
2. Импульс тепла — не чаще одного раза в 15 минут **на пару**. Кулдаун
   проверяется под ``SELECT ... FOR UPDATE`` строки пары, поэтому два
   одновременных запроса не проскочат оба.
3. XP за совместное задание начисляет только сервер и только после
   подтверждения партнёром: +40 каждому в ``users.total_xp`` и +80 в
   ``pairs.pair_xp``. Инициатор не может подтвердить своё же задание.
4. Уведомления отправляются только если у пары ``notifications_on``,
   и никогда не ломают основной запрос: ошибка Telegram — это лог, а не
   500 для пользователя.
5. Пользователь определяется существующей зависимостью ``main.current_identity``
   (X-App-Token / Telegram initData). Импорт ленивый, чтобы не было
   циклического импорта ``main -> relationships -> main``.

Модуль можно импортировать без ``DATABASE_URL``: DDL применится лениво
при первом запросе к БД, а чистые функции (код, дни, кулдаун) тестируются
без Postgres.
"""

from __future__ import annotations

import datetime as dt
import hmac
import html
import json
import logging
import math
import os
import re
import secrets
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional, Tuple

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field, field_validator

import subscriptions

logger = logging.getLogger("axiom.relationships")

# ---------------------------------------------------------------------------
# Константы контракта
# ---------------------------------------------------------------------------

#: Алфавит кода приглашения. Без 0/O/1/I: код диктуют голосом и вводят
#: руками, а похожие символы — главный источник «код не подошёл».
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
#: Что принимаем на вход. Генератор избегает похожих 0/O и 1/I, но ручной
#: ввод и примеры из контракта (`ABC123`) должны работать: иначе человек
#: с кодом из письма/скриншота получит «неверный код».
CODE_INPUT_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
CODE_LENGTH = 6

#: Кулдаун импульса тепла (15 минут), секунды.
IMPULSE_COOLDOWN_SEC = 15 * 60

#: Награда за подтверждённое совместное задание.
XP_PER_PARTNER = 40
PAIR_XP_PER_TASK = XP_PER_PARTNER * 2  # +80

#: Допустимые настроения (совпадают с контентом фронтенда).
MOODS = ("miss", "hug", "drained", "fire", "food")

#: Во сколько по локальному времени сервера открываются «вечерние» записки.
EVENING_UNLOCK_HOUR = 20

#: Пределы размеров пользовательского текста.
MAX_NOTE_LEN = 500
MAX_CUSTOM_TITLE_LEN = 120
MAX_CODE_INPUT = 16
MAX_USERNAME_LEN = 64

#: Код пары в payload deep-link: https://t.me/<bot>?start=pair_ABC123
PAIR_PAYLOAD_PREFIX = "pair_"

#: Разделитель для ленивой загрузки контента.
_CONTENT_CACHE: Optional[Dict[str, Any]] = None

#: Признак, что DDL уже применён в этом процессе.
_schema_ready = False


# ---------------------------------------------------------------------------
# DDL (та же строка добавляется в schema.sql блоком "-- RELATIONSHIPS V1")
# ---------------------------------------------------------------------------

DDL = """
-- RELATIONSHIPS V1
CREATE TABLE IF NOT EXISTS pairs (
    id SERIAL PRIMARY KEY,
    user1_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    user2_id BIGINT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    pair_xp INTEGER NOT NULL DEFAULT 0 CHECK (pair_xp >= 0),
    pair_streak INTEGER NOT NULL DEFAULT 0 CHECK (pair_streak >= 0),
    invite_code VARCHAR(6) NULL,
    relationship_start_date DATE NULL,
    user1_mood VARCHAR(16) NULL,
    user2_mood VARCHAR(16) NULL,
    notifications_on BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT pairs_not_self CHECK (user2_id IS NULL OR user2_id <> user1_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS pairs_invite_code_uniq
    ON pairs (invite_code) WHERE invite_code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS pairs_one_active_user1
    ON pairs (user1_id) WHERE user2_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS pairs_one_active_user2
    ON pairs (user2_id) WHERE user2_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS pairs_pending_invite_idx
    ON pairs (user1_id) WHERE user2_id IS NULL;
CREATE TABLE IF NOT EXISTS pair_tasks (
    id SERIAL PRIMARY KEY,
    pair_id INTEGER NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
    task_id VARCHAR(32) NOT NULL,
    title VARCHAR(200) NOT NULL DEFAULT '',
    category VARCHAR(32) NOT NULL DEFAULT 'custom',
    kind VARCHAR(16) NOT NULL DEFAULT 'common',
    status VARCHAR(20) NOT NULL DEFAULT 'new',
    initiator_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    picked_at TIMESTAMP WITH TIME ZONE NULL,
    done_at TIMESTAMP WITH TIME ZONE NULL,
    completed_by BIGINT NULL REFERENCES users(telegram_id) ON DELETE SET NULL,
    CONSTRAINT pair_tasks_status_check
        CHECK (status IN ('new', 'picked', 'pending_confirm', 'done')),
    CONSTRAINT pair_tasks_kind_check CHECK (kind IN ('common', 'cute'))
);
CREATE INDEX IF NOT EXISTS pair_tasks_pair_idx ON pair_tasks (pair_id, status);
-- Для баз, где таблица уже создана прошлой версией блока.
ALTER TABLE pair_tasks
    ADD COLUMN IF NOT EXISTS completed_by BIGINT
    REFERENCES users(telegram_id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS warm_notes (
    id SERIAL PRIMARY KEY,
    pair_id INTEGER NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
    author_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    text VARCHAR(500) NOT NULL,
    unlock_evening BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    unlocked_at TIMESTAMP WITH TIME ZONE NULL,
    drawn_at TIMESTAMP WITH TIME ZONE NULL,
    drawn_by BIGINT NULL
);
CREATE INDEX IF NOT EXISTS warm_notes_pair_idx ON warm_notes (pair_id, created_at DESC);
ALTER TABLE warm_notes ADD COLUMN IF NOT EXISTS drawn_at TIMESTAMP WITH TIME ZONE NULL;
ALTER TABLE warm_notes ADD COLUMN IF NOT EXISTS drawn_by BIGINT NULL;
CREATE TABLE IF NOT EXISTS pair_impulses (
    id SERIAL PRIMARY KEY,
    pair_id INTEGER NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
    from_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS pair_impulses_pair_idx ON pair_impulses (pair_id, created_at DESC);
"""


# ---------------------------------------------------------------------------
# Чистые функции (тестируются без БД)
# ---------------------------------------------------------------------------

def normalize_pair_code(raw: object) -> Optional[str]:
    """Приводит код приглашения к канону ``ABC123`` или возвращает None.

    Принимает код как есть, с пробелами/дефисами и в любом регистре:
    человек мог набрать его вручную. Отбрасываем только разделители,
    чтобы не превратить «AB C123» в другой код.

    На входе допускаем все ``A-Z0-9`` (включая 0/O/1/I): примеры из
    контракта и коды, показанные пользователю, могут их содержать.
    Генератор при этом выбирает только однозначные символы.
    """
    if not isinstance(raw, str):
        return None
    cleaned = "".join(ch for ch in raw.upper() if ch.isalnum())
    if len(cleaned) != CODE_LENGTH:
        return None
    if any(ch not in CODE_INPUT_ALPHABET for ch in cleaned):
        return None
    return cleaned


def is_valid_pair_code(raw: object) -> bool:
    return normalize_pair_code(raw) is not None


def parse_pair_payload(payload: object) -> Optional[str]:
    """Достаёт код из deep-link payload ``pair_ABC123``.

    Возвращает None для любого другого payload (``ref123``, ``app_...``,
    ``get_apk``): обработчик /start не должен реагировать на чужие ветки.
    """
    if not isinstance(payload, str):
        return None
    raw = payload.strip()
    if not raw.lower().startswith(PAIR_PAYLOAD_PREFIX):
        return None
    return normalize_pair_code(raw[len(PAIR_PAYLOAD_PREFIX):])


def generate_pair_code() -> str:
    """Случайный код из 6 символов без похожих друг на друга знаков."""
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def _as_date(value: Any) -> Optional[dt.date]:
    if value is None:
        return None
    if isinstance(value, dt.datetime):
        return value.date()
    if isinstance(value, dt.date):
        return value
    try:
        return dt.date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def compute_together_days(start: Any, today: Optional[dt.date] = None) -> int:
    """«Вместе X дней»: день начала считается первым днём.

    None/битая дата/дата из будущего дают 0: счётчик не должен показывать
    отрицательное или выдуманное число.
    """
    start_date = _as_date(start)
    if start_date is None:
        return 0
    now = today or dt.date.today()
    delta = (now - start_date).days
    if delta < 0:
        return 0
    return delta + 1


def next_anniversary(start: Any, today: Optional[dt.date] = None) -> Optional[Dict[str, str]]:
    """Ближайшая годовщина: {label, date}.

    Если дата начала ещё не наступила — возвращаем её же (человек сам
    поставил будущую дату в настройках, и «ближайшая» для него — она).
    """
    start_date = _as_date(start)
    if start_date is None:
        return None
    now = today or dt.date.today()
    year = now.year
    candidate: Optional[dt.date] = None
    for _ in range(2):
        try:
            candidate = start_date.replace(year=year)
        except ValueError:
            # 29 февраля в невисокосный год празднуем 28-го.
            candidate = dt.date(year, 2, 28)
        if candidate >= now:
            break
        year += 1
    if candidate is None:
        return None
    return {"label": "Годовщина", "date": candidate.isoformat()}


def _now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def _normalize_dt(value: Any) -> Optional[dt.datetime]:
    """Приводит timestamp из БД к aware-UTC для честной разницы."""
    if value is None:
        return None
    if isinstance(value, dt.datetime):
        if value.tzinfo is None:
            return value.replace(tzinfo=dt.timezone.utc)
        return value.astimezone(dt.timezone.utc)
    try:
        return dt.datetime.fromisoformat(str(value).replace("Z", "+00:00")).astimezone(
            dt.timezone.utc
        )
    except (ValueError, TypeError):
        return None


def impulse_cooldown_remaining(
    last_at: Any,
    now: Optional[dt.datetime] = None,
    cooldown_sec: int = IMPULSE_COOLDOWN_SEC,
) -> int:
    """Сколько секунд ещё нельзя отправлять импульс (0 — можно)."""
    last = _normalize_dt(last_at)
    if last is None:
        return 0
    current = now or _now()
    if current.tzinfo is None:
        current = current.replace(tzinfo=dt.timezone.utc)
    elapsed = (current - last).total_seconds()
    if elapsed >= cooldown_sec:
        return 0
    return max(1, math.ceil(cooldown_sec - elapsed))


def is_evening_unlocked(
    now: Optional[dt.datetime] = None, unlock_hour: int = EVENING_UNLOCK_HOUR
) -> bool:
    """Открыты ли «вечерние» записки: с 20:00 по локальному времени."""
    current = now or dt.datetime.now()
    return current.hour >= unlock_hour


def is_note_unlocked(note: Dict[str, Any], now: Optional[dt.datetime] = None) -> bool:
    """Записка доступна, если она не вечерняя, уже открыта или уже вечер."""
    if not note.get("unlock_evening"):
        return True
    if note.get("unlocked_at"):
        return True
    return is_evening_unlocked(now)


def _clean_text(raw: str, limit: int) -> str:
    text = "".join(ch for ch in (raw or "") if ch.isprintable() or ch in "\n\t").strip()
    return text[:limit]


# ---------------------------------------------------------------------------
# Контент: категории, жесты (kind="cute"), задания (kind="common"), вопросы
# ---------------------------------------------------------------------------

#: Резервная копия контента. Фронтенд держит свой файл
#: ``js/data/relationship_content.js``; если он рядом (dev/монорепо),
#: читаем его, иначе работает эта копия. Так API не падает на сервере,
#: где каталог фронтенда не развёрнут.
_FALLBACK_CONTENT: Dict[str, Any] = {
    "categories": [
        {"id": "cute", "title": "Милые жесты"},
        {"id": "talk", "title": "Глубокий разговор"},
        {"id": "time", "title": "Время вдвоём"},
        {"id": "team", "title": "Команда и дисциплина"},
        {"id": "care", "title": "Внимание и действие"},
    ],
    "gestures": [
        {"id": "g01", "category": "cute", "title": "Молчаливые 20 секунд", "desc": "При встрече обними без слов и не отпускай двадцать секунд."},
        {"id": "g02", "category": "cute", "title": "Напиток без просьбы", "desc": "Принеси любимый напиток партнёра, когда он этого не ждёт."},
        {"id": "g03", "category": "cute", "title": "Кружочек с тремя вещами", "desc": "Запиши голосовое на минуту: три вещи, за которые ты ценишь партнёра сегодня."},
        {"id": "g04", "category": "cute", "title": "Вкусняшка по дороге", "desc": "Купи ту самую шоколадку или фрукт, который партнёр любит. Без повода."},
        {"id": "g05", "category": "cute", "title": "Пять минут плеч", "desc": "Сделай короткий массаж плеч, пока партнёр сидит с телефоном или после работы."},
        {"id": "g06", "category": "cute", "title": "Фото первого свидания", "desc": "Найди фотографию с первого свидания и пересмотрите её вместе."},
        {"id": "g07", "category": "cute", "title": "Мини-свидание дома", "desc": "Приглуши свет, убери телефоны на час, достань что-нибудь вкусное."},
        {"id": "g08", "category": "cute", "title": "Записка на зеркале", "desc": "Оставь короткую записку на зеркале в ванной или на экране ноутбука."},
        {"id": "g09", "category": "cute", "title": "Записка в кармане", "desc": "Подложи в карман куртки бумажку с тёплыми словами."},
        {"id": "g10", "category": "cute", "title": "Плейлист на двоих", "desc": "Собери короткий плейлист из песен, которые связаны с вами."},
        {"id": "g11", "category": "cute", "title": "Комплимент не про внешность", "desc": "Скажи вслух, что партнёр делает лучше тебя. Конкретно."},
        {"id": "g12", "category": "cute", "title": "Утренняя привычка", "desc": "Перед уходом на работу обними и скажи «до вечера»."},
        {"id": "g13", "category": "cute", "title": "Общая фотография", "desc": "Сделайте новое совместное фото — не постановочное, а в моменте."},
        {"id": "g14", "category": "cute", "title": "Любимый запах", "desc": "Принеси маленькую деталь: свечу, кофе, цветок — то, что партнёр любит по запаху."},
        {"id": "g15", "category": "cute", "title": "Миминутный фильм", "desc": "Выбери вместе короткий фильм или серию и смотрите без переписки в телефоне."},
        {"id": "g16", "category": "cute", "title": "Спасибо за мелочь", "desc": "Поблагодари за то, что обычно воспринимается как должное."},
        {"id": "g17", "category": "cute", "title": "Одно объятие в день", "desc": "Договоритесь: одно длинное объятие в день без спешки."},
        {"id": "g18", "category": "cute", "title": "Пожелание на завтра", "desc": "Скажи партнёру, чего хочешь для него завтра. Один конкретный пункт."},
        {"id": "g19", "category": "cute", "title": "Плед и чай", "desc": "Заверни партнёра в плед и принеси чай, если он замёрз или устал."},
        {"id": "g20", "category": "cute", "title": "Смешной мем", "desc": "Пришли мем, который напомнил о вас."},
        {"id": "g21", "category": "cute", "title": "Ужин без гаджетов", "desc": "Один приём пищи без телефонов на столе."},
        {"id": "g22", "category": "cute", "title": "Общая мечта вслух", "desc": "Назови одну вещь, которую хотите сделать вместе в этом году."},
        {"id": "g23", "category": "cute", "title": "Пять минут тишины", "desc": "Посидите рядом пять минут без слов и телефонов."},
        {"id": "g24", "category": "cute", "title": "Маленький подарок", "desc": "Купи что-то до 500 рублей просто так. Важен жест, не цена."},
        {"id": "g25", "category": "cute", "title": "Одно «спасибо» вслух", "desc": "Сегодня поблагодари трижды за мелочи, которые раньше не замечал."},
        {"id": "g26", "category": "cute", "title": "Прогулка без цели", "desc": "Пятнадцать минут пешком без маршрута. Телефоны в кармане."},
        {"id": "g27", "category": "cute", "title": "Любимая еда из детства", "desc": "Приготовь или закажи блюдо, которое партнёр любил в детстве."},
        {"id": "g28", "category": "cute", "title": "Утренний комплимент", "desc": "Первое сообщение за день — не про дела, а про то, что партнёр классный."},
        {"id": "g29", "category": "cute", "title": "Обнимашки-пауза", "desc": "Когда партнёр раздражён, сначала обними, потом спрашивай, что случилось."},
        {"id": "g30", "category": "cute", "title": "Своя маленькая традиция", "desc": "Придумайте одну традицию на двоих: пятничный чай, воскресный завтрак."},
    ],
    "tasks": [
        {"id": "t01", "category": "talk", "title": "Чек-ин недели", "desc": "Полчаса без экранов: что было хорошо, что было тяжело, чего хочется на следующей неделе."},
        {"id": "t02", "category": "talk", "title": "Ожидания начистоту", "desc": "Расскажите друг другу по одному ожиданию, которое вы не проговаривали вслух."},
        {"id": "t03", "category": "talk", "title": "Разговор о деньгах", "desc": "Обсудите траты за месяц без упрёков: что радовало, что тревожило, что меняем."},
        {"id": "t04", "category": "talk", "title": "Чего я боюсь в нас", "desc": "Один честный страх про отношения. Слушайте, не защищайтесь."},
        {"id": "t05", "category": "talk", "title": "Комплимент-аргумент", "desc": "Расскажите, за что влюбились, но с примером из последних месяцев."},
        {"id": "t06", "category": "time", "title": "Свидание без телефонов", "desc": "Два часа вместе, телефоны в сумке. Место — любое, кроме дивана с сериалом по привычке."},
        {"id": "t07", "category": "time", "title": "Новое блюдо", "desc": "Приготовьте вместе блюдо, которое никогда не готовили."},
        {"id": "t08", "category": "time", "title": "Новый маршрут", "desc": "Прогулка по незнакомому району или парку. Найдите место, куда захочется вернуться."},
        {"id": "t09", "category": "time", "title": "Утро вдвоём", "desc": "Проснитесь на полчаса раньше и проведите это время вместе."},
        {"id": "t10", "category": "team", "title": "Совместная тренировка", "desc": "Тридцать минут любой активности вдвоём. Темп — по слабейшему."},
        {"id": "t11", "category": "team", "title": "Семь дней без упрёков", "desc": "Неделя, в которой замечания заменяются просьбами."},
        {"id": "t12", "category": "team", "title": "Финансовый план месяца", "desc": "Распишите доходы, обязательные траты и одну общую цель на месяц."},
        {"id": "t13", "category": "team", "title": "Разгрузка задач", "desc": "Выпишите бытовые задачи и разделите честно."},
        {"id": "t14", "category": "team", "title": "Правила ссоры", "desc": "Придумайте три правила для конфликтов: без оскорблений, без ухода в тишину, без «ты всегда»."},
        {"id": "t15", "category": "care", "title": "Закрыть чужую задачу", "desc": "Сделайте одно дело партнёра без напоминаний и без просьбы."},
        {"id": "t16", "category": "care", "title": "Вечер без бытовухи", "desc": "Один вечер — без обсуждения счетов, ремонта и планов."},
        {"id": "t17", "category": "care", "title": "Позаботиться о сне", "desc": "Сделайте так, чтобы партнёр выспался."},
        {"id": "t18", "category": "care", "title": "Неожиданная помощь", "desc": "Возьмите на себя то, что партнёр терпеть не может."},
    ],
    "questions": [
        {"id": "q01", "text": "Какую свою черту ты прячешь от меня и почему?"},
        {"id": "q02", "text": "Что в наших отношениях ты терпишь молча?"},
        {"id": "q03", "text": "Какая моя привычка тебя задевает сильнее, чем ты показываешь?"},
        {"id": "q04", "text": "Что тебе нужно от меня в момент, когда ты злишься, — и чего ты точно не хочешь?"},
        {"id": "q05", "text": "Где твоя граница между «своим пространством» и «нашим»?"},
        {"id": "q06", "text": "Было ли так, что ты чувствовал(а) себя одиноко рядом со мной? Что тогда происходило?"},
        {"id": "q07", "text": "Что ты боишься потерять в нас больше всего?"},
        {"id": "q08", "text": "Какой разговор мы откладываем дольше всего?"},
        {"id": "q09", "text": "О чём ты жалел(а) в прошлом и чему это тебя научило про близость?"},
        {"id": "q10", "text": "Что для тебя значит «быть нужным» — и чувствуешь ли ты это сейчас?"},
        {"id": "q11", "text": "Что ты хочешь, чтобы я делал(а) чаще, даже если это мелочь?"},
        {"id": "q12", "text": "Что ты хочешь перестать делать ради нас?"},
        {"id": "q13", "text": "Какие ожидания от отношений ты принёс(ла) из своей семьи?"},
        {"id": "q14", "text": "Что для тебя выглядит как измена, а что — нет?"},
        {"id": "q15", "text": "Что ты чувствуешь, когда я молчу слишком долго?"},
        {"id": "q16", "text": "Какая тема про деньги тебя напрягает?"},
        {"id": "q17", "text": "Где ты чувствуешь, что я тебя не слышу?"},
        {"id": "q18", "text": "Что ты не решаешься просить, потому что боишься отказа?"},
        {"id": "q19", "text": "Как ты понимаешь, что тебя любят, — какие доказательства тебе нужны?"},
        {"id": "q20", "text": "Что ты прощаешь легко, а что — почти никогда?"},
        {"id": "q21", "text": "Какой образ «нас через пять лет» тебе ближе?"},
        {"id": "q22", "text": "Что тебе нужно, чтобы доверять полностью?"},
        {"id": "q23", "text": "Что в моём поведении кажется тебе равнодушием?"},
        {"id": "q24", "text": "Как ты хочешь, чтобы мы ссорились?"},
        {"id": "q25", "text": "Что ты чувствуешь, когда я прошу о помощи?"},
        {"id": "q26", "text": "Есть ли тема, где ты боишься потерять себя в отношениях?"},
        {"id": "q27", "text": "Что для тебя важнее: быть понятым или быть правым?"},
        {"id": "q28", "text": "Что ты хочешь рассказать мне, но не знаешь, как начать?"},
        {"id": "q29", "text": "Что ты сейчас чувствуешь ко мне — честно, без фильтра?"},
        {"id": "q30", "text": "В чём ты мне доверяешь меньше, чем хотел(а) бы?"},
        {"id": "q31", "text": "Что мы делаем вместе, что делает тебя счастливее?"},
        {"id": "q32", "text": "Какая часть нашей близости для тебя самая уязвимая?"},
        {"id": "q33", "text": "Что ты хочешь, чтобы мы перестали тащить в будущее?"},
        {"id": "q34", "text": "Что бы ты сказал(а) себе в начале наших отношений, зная то, что знаешь сейчас?"},
    ],
    "moods": [
        {"id": "miss", "label": "Скучаю по тебе", "hint": "Напиши первым или пришли фото момента, где тебя не хватает.", "partner_hint": "Он(а) скучает. Позвони или пришли что-то тёплое без повода."},
        {"id": "hug", "label": "Хочу обнимашек", "hint": "Скажи это вслух, когда будете рядом. Просьба — не слабость.", "partner_hint": "Нужны объятия. Подойди и обними, даже если это выглядит неловко."},
        {"id": "drained", "label": "Выжат(а), нужна поддержка", "hint": "Сегодня можно меньше. Скажи, что именно нужно: тишина, еда, помощь.", "partner_hint": "Завари чай, обними и не грузи бытовыми вопросами сегодня."},
        {"id": "fire", "label": "Настроение огонь", "hint": "Хороший день, чтобы сказать об этом вслух и заразить партнёра.", "partner_hint": "Он(а) на подъёме. Поддержите волну — это лучший момент для планов."},
        {"id": "food", "label": "Хочу вкусно поесть", "hint": "Предложи конкретное место или блюдо — не «куда-нибудь».", "partner_hint": "Он(а) голоден(на) и хочет вкусного. Закажи или предложи конкретное место."},
    ],
}


def _content_path() -> Optional[Path]:
    override = (os.getenv("RELATIONSHIP_CONTENT_PATH") or "").strip()
    if override:
        return Path(override)
    # relationships.py -> life-os-backend -> TelegramProject
    return Path(__file__).resolve().parent.parent / "life-os-frontend" / "js" / "data" / "relationship_content.js"


def _js_object_to_json(raw: str) -> str:
    """Приводит JS-объект к JSON: кавычит голые ключи, убирает хвостовые запятые.

    Файл контента пишут руками, и в нём допустимы ``categories: [...]``
    и висячая запятая. Полноценный JS-парсер тащить в бэкенд ради этого
    нельзя, а ``eval`` — тем более. Сканер идёт по символам и не трогает
    содержимое строк, поэтому двоеточия и запятые внутри текста остаются
    как есть.
    """
    out: List[str] = []
    index, length = 0, len(raw)
    quote: Optional[str] = None
    while index < length:
        char = raw[index]
        if quote is not None:
            out.append(char)
            if char == "\\" and index + 1 < length:
                out.append(raw[index + 1])
                index += 2
                continue
            if char == quote:
                quote = None
            index += 1
            continue
        if char in "\"'`":
            quote = char
            out.append(char)
            index += 1
            continue
        if char in "{,":
            out.append(char)
            index += 1
            cursor = index
            while cursor < length and raw[cursor] in " \t\r\n":
                cursor += 1
            if cursor < length and (raw[cursor].isalpha() or raw[cursor] in "_$"):
                key_end = cursor
                while key_end < length and (
                    raw[key_end].isalnum() or raw[key_end] in "_$"
                ):
                    key_end += 1
                colon = key_end
                while colon < length and raw[colon] in " \t\r\n":
                    colon += 1
                if colon < length and raw[colon] == ":":
                    out.append('"' + raw[cursor:key_end] + '"')
                    index = key_end
                    continue
            continue
        out.append(char)
        index += 1
    cleaned = re.sub(r",(\s*[}\]])", r"\1", "".join(out))
    return cleaned


def _read_content_file(path: Path) -> Optional[Dict[str, Any]]:
    """Читает ``window.RELATIONSHIP_CONTENT = {...};`` как JSON.

    Файл контента — JS, но объект внутри — данные. Берём текст между
    первой ``{`` и последней ``}`` и сначала пробуем честный JSON, затем
    мягкий ремонт ключей. Без eval и исполнения чужого кода.
    """
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError:
        return None
    start, end = raw.find("{"), raw.rfind("}")
    if start < 0 or end <= start:
        return None
    body = raw[start : end + 1]
    data: Any = None
    try:
        data = json.loads(body)
    except (ValueError, TypeError):
        try:
            data = json.loads(_js_object_to_json(body))
        except (ValueError, TypeError):
            logger.warning("контент отношений не разобран: %s", path)
            return None
    if not isinstance(data, dict) or "questions" not in data:
        return None
    return data


def _content() -> Dict[str, Any]:
    global _CONTENT_CACHE
    if _CONTENT_CACHE is None:
        loaded = None
        path = _content_path()
        if path is not None:
            loaded = _read_content_file(path)
        _CONTENT_CACHE = loaded or _FALLBACK_CONTENT
    return _CONTENT_CACHE


def _catalog() -> List[Dict[str, Any]]:
    """Плоский каталог заданий: жесты (cute) + задания (common)."""
    content = _content()
    items: List[Dict[str, Any]] = []
    for gesture in content.get("gestures") or []:
        items.append(
            {
                "id": gesture["id"],
                "title": gesture.get("title", ""),
                "desc": gesture.get("desc", ""),
                "category": gesture.get("category", "cute"),
                "kind": "cute",
            }
        )
    for task in content.get("tasks") or []:
        items.append(
            {
                "id": task["id"],
                "title": task.get("title", ""),
                "desc": task.get("desc", ""),
                "category": task.get("category", "common"),
                "kind": "common",
            }
        )
    return items


def _catalog_by_id() -> Dict[str, Dict[str, Any]]:
    return {item["id"]: item for item in _catalog()}


def _mood_label(mood: str) -> str:
    for item in _content().get("moods") or []:
        if item.get("id") == mood:
            return item.get("label", mood)
    return mood


# ---------------------------------------------------------------------------
# Модели запросов
# ---------------------------------------------------------------------------

class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AcceptRequest(Strict):
    code: str = Field(min_length=1, max_length=MAX_CODE_INPUT)
    #: Заполняет только бот (вызов с X-Internal-Token). Клиент приложения
    #: это поле не присылает: свой id он доказать не может.
    telegram_id: Optional[int] = Field(default=None, gt=0)


class SettingsRequest(Strict):
    relationship_start_date: Optional[str] = Field(default=None, max_length=10)
    notifications_on: Optional[bool] = None


class MoodRequest(Strict):
    mood: str = Field(min_length=1, max_length=16)

    @field_validator("mood")
    @classmethod
    def _known_mood(cls, value: str) -> str:
        mood = value.strip().lower()
        if mood not in MOODS:
            raise ValueError("unknown mood")
        return mood


class NoteRequest(Strict):
    text: str = Field(min_length=1, max_length=MAX_NOTE_LEN)
    unlock_evening: bool = False

    @field_validator("text")
    @classmethod
    def _note_text(cls, value: str) -> str:
        cleaned = _clean_text(value, MAX_NOTE_LEN)
        if not cleaned:
            raise ValueError("empty note")
        return cleaned


class TaskRequest(Strict):
    task_id: str = Field(min_length=1, max_length=32)


class CustomTaskRequest(Strict):
    title: str = Field(min_length=1, max_length=MAX_CUSTOM_TITLE_LEN)
    for_partner: bool = False

    @field_validator("title")
    @classmethod
    def _title(cls, value: str) -> str:
        cleaned = _clean_text(value, MAX_CUSTOM_TITLE_LEN)
        if not cleaned:
            raise ValueError("empty title")
        return cleaned


# ---------------------------------------------------------------------------
# Аутентификация: переиспользуем main.current_identity (X-App-Token/initData)
# ---------------------------------------------------------------------------

async def require_identity(request: Request) -> Tuple[int, str]:
    """Единая проверка пользователя, как у остального API.

    Импорт ``main`` ленивый: ``main`` импортирует этот модуль на старте,
    и обычный импорт на уровне модуля дал бы цикл. К моменту запроса main
    уже полностью загружен.
    """
    import main as main_module

    return await main_module.current_identity(
        request,
        x_telegram_init_data=request.headers.get("X-Telegram-Init-Data"),
        x_app_token=request.headers.get("X-App-Token"),
    )


async def optional_identity(request: Request) -> Optional[Tuple[int, str]]:
    """То же, но без 401: бот подтверждает пару по X-Internal-Token."""
    try:
        return await require_identity(request)
    except HTTPException as exc:
        if exc.status_code == status.HTTP_401_UNAUTHORIZED:
            return None
        raise


def _internal_token_ok(header_value: Optional[str]) -> bool:
    """Сравнение с INTERNAL_TOKEN в постоянное время.

    Пустой INTERNAL_TOKEN выключает внутренний вход полностью (fail-closed):
    именно так бот и API понимают, что мост не настроен.
    """
    expected = (os.getenv("INTERNAL_TOKEN") or "").strip()
    provided = (header_value or "").strip()
    if not expected or not provided:
        return False
    return hmac.compare_digest(provided, expected)


# ---------------------------------------------------------------------------
# БД
# ---------------------------------------------------------------------------

def _ddl_statements() -> List[str]:
    return [part.strip() for part in DDL.split(";") if part.strip()]


def _ensure_schema() -> None:
    """Идемпотентно создаёт таблицы отдельной транзакцией.

    Важно не делать это в транзакции запроса: если запрос завершится
    ошибкой (например, 404), откат унёс бы и DDL, а флаг «схема готова»
    остался бы поднятым. Отдельное соединение гарантирует, что таблицы
    закоммичены до начала обработки.
    """
    global _schema_ready
    if _schema_ready or not subscriptions.has_database():
        return
    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            for statement in _ddl_statements():
                cur.execute(statement)
        _schema_ready = True
    except subscriptions.StorageError as exc:
        logger.error("БД отношений недоступна: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Storage unavailable",
        ) from exc


@contextmanager
def _cursor() -> Iterator[Any]:
    """Соединение + RealDictCursor.

    ``StorageError`` превращается в 503: клиент должен видеть «сервис
    недоступен», а не голый traceback Psycopg2.
    """
    _ensure_schema()
    try:
        with subscriptions.connection() as conn, subscriptions.cursor(conn) as cur:
            yield cur
    except subscriptions.StorageError as exc:
        logger.error("БД отношений недоступна: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Storage unavailable",
        ) from exc


def _ensure_user(cur, telegram_id: int, username: str = "") -> None:
    safe = _clean_text(username or "", MAX_USERNAME_LEN) or f"OPERATOR_{telegram_id}"
    cur.execute(
        """
        INSERT INTO users (telegram_id, username) VALUES (%s, %s)
        ON CONFLICT (telegram_id) DO NOTHING
        """,
        (telegram_id, safe),
    )


def _public_user(cur, telegram_id: int, fallback_name: str = "") -> Dict[str, Any]:
    cur.execute("SELECT username FROM users WHERE telegram_id = %s", (telegram_id,))
    row = cur.fetchone()
    username = (row or {}).get("username") or fallback_name or ""
    return {
        "telegram_id": telegram_id,
        "name": username,
        "username": username,
    }


def _active_pair(cur, telegram_id: int) -> Optional[Dict[str, Any]]:
    cur.execute(
        """
        SELECT * FROM pairs
        WHERE user2_id IS NOT NULL AND (user1_id = %s OR user2_id = %s)
        ORDER BY id DESC LIMIT 1
        """,
        (telegram_id, telegram_id),
    )
    return cur.fetchone()


def _pending_pair(cur, telegram_id: int) -> Optional[Dict[str, Any]]:
    cur.execute(
        """
        SELECT * FROM pairs
        WHERE user2_id IS NULL AND user1_id = %s
        ORDER BY id DESC LIMIT 1
        """,
        (telegram_id,),
    )
    return cur.fetchone()


def _partner_id(pair: Dict[str, Any], telegram_id: int) -> int:
    return pair["user2_id"] if pair["user1_id"] == telegram_id else pair["user1_id"]


def _moods_for(pair: Dict[str, Any], telegram_id: int) -> Dict[str, Optional[str]]:
    if pair["user1_id"] == telegram_id:
        return {"self": pair.get("user1_mood"), "partner": pair.get("user2_mood")}
    return {"self": pair.get("user2_mood"), "partner": pair.get("user1_mood")}


def _notes_summary(
    notes: List[Dict[str, Any]],
    now: Optional[dt.datetime] = None,
    viewer_id: Optional[int] = None,
) -> Dict[str, int]:
    """Счётчики банки.

    ``total`` — сколько записок лежит в банке сейчас: вынутые
    (``drawn_at``) из банки ушли, поэтому счётчик уменьшается.
    ``available`` — сколько из оставшихся можно вытянуть: только чужие
    и только доступные по времени. Свои записки лежат в банке, но
    вытянуть их нельзя.
    """
    jar = [note for note in notes if not note.get("drawn_at")]
    available = sum(
        1
        for note in jar
        if is_note_unlocked(note, now)
        and (viewer_id is None or note.get("author_id") != viewer_id)
    )
    secret = sum(
        1
        for note in jar
        if note.get("unlock_evening")
        and not note.get("unlocked_at")
        and not is_evening_unlocked(now)
    )
    return {"total": len(jar), "available": available, "secret_pending": secret}


def _partner_available_notes(
    rows: List[Dict[str, Any]],
    viewer_id: int,
    now: Optional[dt.datetime] = None,
) -> List[Dict[str, Any]]:
    """Записки, которые зритель вправе вытянуть: чужие, не вынутые, доступные."""
    return [
        row
        for row in rows
        if row.get("author_id") != viewer_id
        and not row.get("drawn_at")
        and is_note_unlocked(row, now)
    ]


def _note_payload(note: Dict[str, Any], viewer_id: int, now: Optional[dt.datetime] = None) -> Dict[str, Any]:
    unlocked = is_note_unlocked(note, now)
    visible = unlocked or note.get("author_id") == viewer_id
    created = note.get("created_at")
    return {
        "id": note["id"],
        "text": note["text"] if visible else "",
        "author": note.get("author_id"),
        "created_at": created.isoformat() if hasattr(created, "isoformat") else created,
        "unlock_evening": bool(note.get("unlock_evening")),
        "unlocked": bool(unlocked),
    }


def _task_payload(row: Dict[str, Any]) -> Dict[str, Any]:
    created = row.get("created_at")
    picked = row.get("picked_at")
    done = row.get("done_at")
    return {
        "id": row["task_id"],
        "pair_task_id": row["id"],
        "title": row.get("title", ""),
        "category": row.get("category", ""),
        "kind": row.get("kind", "common"),
        "status": row.get("status", "new"),
        "initiator_id": row.get("initiator_id"),
        "completed_by": row.get("completed_by"),
        "created_at": created.isoformat() if hasattr(created, "isoformat") else created,
        "picked_at": picked.isoformat() if hasattr(picked, "isoformat") else picked,
        "done_at": done.isoformat() if hasattr(done, "isoformat") else done,
    }


def _pair_payload(cur, pair: Dict[str, Any], viewer_id: int) -> Dict[str, Any]:
    partner_id = _partner_id(pair, viewer_id)
    partner = _public_user(cur, partner_id)
    now = _now()
    cur.execute(
        "SELECT created_at FROM pair_impulses WHERE pair_id = %s ORDER BY created_at DESC LIMIT 1",
        (pair["id"],),
    )
    last = cur.fetchone()
    cur.execute(
        """
        SELECT COUNT(*) AS total FROM pair_impulses
        WHERE pair_id = %s AND created_at >= date_trunc('day', NOW())
        """,
        (pair["id"],),
    )
    today = (cur.fetchone() or {}).get("total") or 0
    return {
        "id": pair["id"],
        "pair_xp": pair.get("pair_xp", 0),
        "pair_streak": pair.get("pair_streak", 0),
        "together_days": compute_together_days(pair.get("relationship_start_date")),
        "relationship_start_date": (
            pair["relationship_start_date"].isoformat()
            if hasattr(pair.get("relationship_start_date"), "isoformat")
            else pair.get("relationship_start_date")
        ),
        "invite_code": pair.get("invite_code"),
        "partner": partner,
        "moods": _moods_for(pair, viewer_id),
        "impulse_today": int(today),
        "impulse_cooldown_sec": impulse_cooldown_remaining(
            (last or {}).get("created_at"), now
        ),
    }


def _deep_link(code: str) -> str:
    username = (
        (os.getenv("RELATIONSHIP_BOT_USERNAME") or "").strip().lstrip("@")
        or (os.getenv("APP_BOT_USERNAME") or "").strip().lstrip("@")
        or (os.getenv("BOT_USERNAME") or "").strip().lstrip("@")
        or "Obsession_Learn_Bot"
    )
    return f"https://t.me/{username}?start={PAIR_PAYLOAD_PREFIX}{code}"


def _unique_code(cur) -> str:
    for _ in range(20):
        code = generate_pair_code()
        cur.execute("SELECT 1 FROM pairs WHERE invite_code = %s", (code,))
        if cur.fetchone() is None:
            return code
    # 32^6 комбинаций; сюда попасть практически невозможно.
    raise HTTPException(status_code=500, detail="Could not allocate invite code")


# ---------------------------------------------------------------------------
# Уведомления Telegram
# ---------------------------------------------------------------------------

async def send_telegram_message(telegram_id: int, text: str) -> bool:
    """Шлёт сообщение через Bot API. Никогда не бросает исключений.

    Возвращает True при успехе — только для логов/тестов; вызывающий код
    не должен зависеть от доставки.
    """
    token = (os.getenv("BOT_TOKEN") or "").strip()
    if not token or not telegram_id:
        return False
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            response = await client.post(
                url,
                json={
                    "chat_id": int(telegram_id),
                    "text": text,
                    "parse_mode": "HTML",
                    "disable_web_page_preview": True,
                },
            )
        if response.status_code != 200:
            logger.warning(
                "Telegram sendMessage %s: %s", response.status_code, response.text[:200]
            )
            return False
        return True
    except Exception:  # noqa: BLE001 — уведомление не должно ломать API
        logger.exception("не удалось отправить уведомление в Telegram")
        return False


async def notify_partner(
    pair: Dict[str, Any], from_id: int, text: str, actor_name: str = ""
) -> bool:
    """Уведомляет партнёра, если у пары включены уведомления."""
    if not pair.get("notifications_on", True):
        return False
    partner_id = _partner_id(pair, from_id)
    if not partner_id:
        return False
    prefix = ""
    if actor_name:
        prefix = f"<b>{html.escape(actor_name)}</b>\n"
    return await send_telegram_message(partner_id, prefix + text)


# ---------------------------------------------------------------------------
# Роутер
# ---------------------------------------------------------------------------

router = APIRouter(prefix="/relationships", tags=["relationships"])


@router.get("/state")
async def relationship_state(identity: Tuple[int, str] = Depends(require_identity)) -> Dict[str, Any]:
    """Состояние сферы: я, пара, счётчики, записки, настройки."""
    telegram_id, username = identity
    with _cursor() as cur:
        _ensure_user(cur, telegram_id, username)
        self_user = _public_user(cur, telegram_id, username)
        pair = _active_pair(cur, telegram_id)
        if pair is None:
            return {
                "self": self_user,
                "pair": None,
                "next_date": None,
                "notes": {"total": 0, "available": 0, "secret_pending": 0},
                "notifications_on": True,
            }

        pair_payload = _pair_payload(cur, pair, telegram_id)
        cur.execute(
            "SELECT * FROM warm_notes WHERE pair_id = %s ORDER BY created_at DESC",
            (pair["id"],),
        )
        notes = cur.fetchall()
        now = _now()
        return {
            "self": self_user,
            "pair": pair_payload,
            "next_date": next_anniversary(pair.get("relationship_start_date")),
            "notes": _notes_summary(notes, now, telegram_id),
            "notifications_on": bool(pair.get("notifications_on", True)),
        }


@router.post("/invite")
async def create_invite(identity: Tuple[int, str] = Depends(require_identity)) -> Dict[str, str]:
    """Выдаёт (или переиспользует) 6-значный код и deep-link на бота."""
    telegram_id, username = identity
    with _cursor() as cur:
        _ensure_user(cur, telegram_id, username)
        if _active_pair(cur, telegram_id) is not None:
            raise HTTPException(status_code=409, detail="Already paired")
        pending = _pending_pair(cur, telegram_id)
        if pending is not None and pending.get("invite_code"):
            code = pending["invite_code"]
        else:
            if pending is not None:
                # Старая заготовка без кода (теоретически) — удаляем.
                cur.execute("DELETE FROM pairs WHERE id = %s", (pending["id"],))
            code = _unique_code(cur)
            cur.execute(
                "INSERT INTO pairs (user1_id, invite_code) VALUES (%s, %s)",
                (telegram_id, code),
            )
    return {"code": code, "deep_link": _deep_link(code)}


@router.post("/pair/accept")
async def accept_pair(
    body: AcceptRequest,
    request: Request,
    x_internal_token: Optional[str] = Header(default=None, alias="X-Internal-Token"),
) -> Dict[str, Any]:
    """Принимает приглашение по коду.

    Два входа:

    * приложение — обычная авторизация (X-App-Token/initData), id берётся
      из подписи;
    * бот — ``X-Internal-Token: INTERNAL_TOKEN`` и ``telegram_id`` в теле.
      Это единственный способ назвать id, который бот получил от Telegram.
    """
    internal = _internal_token_ok(x_internal_token)
    if internal:
        if not body.telegram_id:
            raise HTTPException(status_code=400, detail="telegram_id required")
        telegram_id, username = int(body.telegram_id), ""
    else:
        # Не Depends: иначе FastAPI потребует заголовки авторизации и для
        # внутреннего вызова бота, который приходит вообще без них.
        identity = await optional_identity(request)
        if identity is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized"
            )
        telegram_id, username = identity

    code = normalize_pair_code(body.code)
    if code is None:
        raise HTTPException(status_code=404, detail="Pair not found")

    with _cursor() as cur:
        _ensure_user(cur, telegram_id, username)
        cur.execute(
            "SELECT * FROM pairs WHERE invite_code = %s AND user2_id IS NULL FOR UPDATE",
            (code,),
        )
        pair = cur.fetchone()
        if pair is None:
            raise HTTPException(status_code=404, detail="Pair not found")
        if pair["user1_id"] == telegram_id:
            raise HTTPException(status_code=400, detail="Cannot pair with yourself")
        if _active_pair(cur, telegram_id) is not None:
            raise HTTPException(status_code=409, detail="Already paired")

        # Своя незакрытая заготовка приглашения больше не нужна: два
        # ожидающих приглашения от одного человека — это хаос.
        cur.execute(
            "DELETE FROM pairs WHERE user1_id = %s AND user2_id IS NULL AND id <> %s",
            (telegram_id, pair["id"]),
        )
        cur.execute(
            """
            UPDATE pairs
            SET user2_id = %s,
                invite_code = NULL,
                relationship_start_date = COALESCE(relationship_start_date, CURRENT_DATE)
            WHERE id = %s
            RETURNING *
            """,
            (telegram_id, pair["id"]),
        )
        pair = cur.fetchone()
        partner_payload = _pair_payload(cur, pair, telegram_id)
        accepter_name = (username or "").strip() or "Партнёр"

    if not internal and pair is not None:
        # Внутренний путь (бот) сам приветствует обоих — не дублируем.
        notified = await notify_partner(
            pair,
            telegram_id,
            f"💞 {html.escape(accepter_name)} принял(а) приглашение. Теперь вы вместе в Synapse.",
        )
        if notified:
            logger.info("pair %s: партнёр уведомлён", pair["id"])
    return {"pair": partner_payload}


@router.post("/pair/unlink")
async def unlink_pair(identity: Tuple[int, str] = Depends(require_identity)) -> Dict[str, bool]:
    """Растворяет пару. Записки/задания/импульсы уходят каскадом."""
    telegram_id, _username = identity
    with _cursor() as cur:
        pair = _active_pair(cur, telegram_id)
        if pair is None:
            raise HTTPException(status_code=404, detail="Pair not found")
        cur.execute("DELETE FROM pairs WHERE id = %s", (pair["id"],))
    return {"ok": True}


@router.post("/settings")
async def update_settings(
    body: SettingsRequest, identity: Tuple[int, str] = Depends(require_identity)
) -> Dict[str, Any]:
    """Дата начала отношений и тумблер уведомлений."""
    telegram_id, _username = identity
    if body.relationship_start_date is None and body.notifications_on is None:
        raise HTTPException(status_code=400, detail="Nothing to update")

    start_value: Any = None
    has_start = body.relationship_start_date is not None
    if has_start:
        raw = (body.relationship_start_date or "").strip()
        if raw:
            try:
                start_value = dt.date.fromisoformat(raw)
            except ValueError:
                raise HTTPException(status_code=400, detail="Invalid date")
        else:
            start_value = None

    with _cursor() as cur:
        pair = _active_pair(cur, telegram_id)
        if pair is None:
            raise HTTPException(status_code=404, detail="Pair not found")
        if has_start:
            cur.execute(
                "UPDATE pairs SET relationship_start_date = %s WHERE id = %s",
                (start_value, pair["id"]),
            )
        if body.notifications_on is not None:
            cur.execute(
                "UPDATE pairs SET notifications_on = %s WHERE id = %s",
                (bool(body.notifications_on), pair["id"]),
            )
        cur.execute("SELECT * FROM pairs WHERE id = %s", (pair["id"],))
        pair = cur.fetchone()
    return {
        "ok": True,
        "relationship_start_date": (
            pair["relationship_start_date"].isoformat()
            if pair.get("relationship_start_date")
            else None
        ),
        "notifications_on": bool(pair.get("notifications_on", True)),
    }


@router.post("/mood")
async def set_mood(
    body: MoodRequest, identity: Tuple[int, str] = Depends(require_identity)
) -> Dict[str, Any]:
    """Текущее настроение; партнёр получает тёплое уведомление."""
    telegram_id, username = identity
    with _cursor() as cur:
        pair = _active_pair(cur, telegram_id)
        if pair is None:
            raise HTTPException(status_code=404, detail="Pair not found")
        column = "user1_mood" if pair["user1_id"] == telegram_id else "user2_mood"
        cur.execute(
            f"UPDATE pairs SET {column} = %s WHERE id = %s RETURNING *",
            (body.mood, pair["id"]),
        )
        pair = cur.fetchone()
        actor = (username or "Партнёр").strip()
        label = _mood_label(body.mood)
        partner_id = _partner_id(pair, telegram_id)
        notifications_on = bool(pair.get("notifications_on", True))

    if notifications_on:
        await send_telegram_message(
            partner_id,
            f"🌤 <b>{html.escape(actor)}</b>: {html.escape(label)}",
        )
    return {"ok": True, "mood": body.mood, "moods": _moods_for(pair, telegram_id)}


@router.post("/impulse")
async def send_impulse(identity: Tuple[int, str] = Depends(require_identity)) -> Dict[str, Any]:
    """Импульс тепла: кулдаун 15 минут на пару, иначе 429."""
    telegram_id, username = identity
    with _cursor() as cur:
        pair = _active_pair(cur, telegram_id)
        if pair is None:
            raise HTTPException(status_code=404, detail="Pair not found")
        # Блокируем строку пары: два одновременных импульса не должны
        # оба пройти проверку кулдауна.
        cur.execute("SELECT * FROM pairs WHERE id = %s FOR UPDATE", (pair["id"],))
        pair = cur.fetchone()
        cur.execute(
            "SELECT created_at FROM pair_impulses WHERE pair_id = %s ORDER BY created_at DESC LIMIT 1",
            (pair["id"],),
        )
        last = cur.fetchone()
        remaining = impulse_cooldown_remaining((last or {}).get("created_at"))
        if remaining > 0:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={"error": "cooldown", "cooldown_sec": remaining},
                headers={"Retry-After": str(remaining)},
            )
        cur.execute(
            "INSERT INTO pair_impulses (pair_id, from_id) VALUES (%s, %s)",
            (pair["id"], telegram_id),
        )
        cur.execute(
            """
            SELECT COUNT(*) AS total FROM pair_impulses
            WHERE pair_id = %s AND created_at >= date_trunc('day', NOW())
            """,
            (pair["id"],),
        )
        impulse_today = int((cur.fetchone() or {}).get("total") or 0)
        partner_id = _partner_id(pair, telegram_id)
        notifications_on = bool(pair.get("notifications_on", True))
        actor = (username or "Партнёр").strip()

    if notifications_on:
        await send_telegram_message(
            partner_id,
            f"💛 <b>{html.escape(actor)}</b> прислал(а) импульс тепла. Почувствуй.",
        )
    return {
        "ok": True,
        "impulse_today": impulse_today,
        "cooldown_sec": IMPULSE_COOLDOWN_SEC,
    }


# ---------------------------------------------------------------------------
# Банка записок
# ---------------------------------------------------------------------------

@router.get("/notes")
async def list_notes(
    unlocked: int = Query(default=0, ge=0, le=1),
    identity: Tuple[int, str] = Depends(require_identity),
) -> Dict[str, Any]:
    """Записки пары, которые можно показать зрителю.

    Отдаём только свои записки: чужие нельзя видеть, пока зритель их
    не вытянул — иначе «партнёр не должен видеть сразу» обходится одним
    запросом. Вынутые из банки не показываем: их уже читали, и счётчик
    «в банке» должен совпадать со списком.
    ``unlocked=1`` дополнительно оставляет только доступные сейчас.
    """
    telegram_id, _username = identity
    with _cursor() as cur:
        pair = _active_pair(cur, telegram_id)
        if pair is None:
            raise HTTPException(status_code=404, detail="Pair not found")
        cur.execute(
            """SELECT * FROM warm_notes
               WHERE pair_id = %s AND author_id = %s AND drawn_at IS NULL
               ORDER BY created_at DESC""",
            (pair["id"], telegram_id),
        )
        rows = cur.fetchall()
    now = _now()
    notes = [_note_payload(row, telegram_id, now) for row in rows]
    if unlocked:
        notes = [note for note in notes if note["unlocked"]]
    return {"notes": notes}


@router.post("/notes")
async def create_note(
    body: NoteRequest, identity: Tuple[int, str] = Depends(require_identity)
) -> Dict[str, Any]:
    """Кладёт записку в банку. ``unlock_evening`` — откроется после 20:00."""
    telegram_id, username = identity
    with _cursor() as cur:
        pair = _active_pair(cur, telegram_id)
        if pair is None:
            raise HTTPException(status_code=404, detail="Pair not found")
        cur.execute(
            """
            INSERT INTO warm_notes (pair_id, author_id, text, unlock_evening)
            VALUES (%s, %s, %s, %s) RETURNING *
            """,
            (pair["id"], telegram_id, body.text, bool(body.unlock_evening)),
        )
        note = cur.fetchone()
        cur.execute(
            "SELECT * FROM warm_notes WHERE pair_id = %s ORDER BY created_at DESC",
            (pair["id"],),
        )
        rows = cur.fetchall()
        partner_id = _partner_id(pair, telegram_id)
        notifications_on = bool(pair.get("notifications_on", True))
        actor = (username or "Партнёр").strip()

    if notifications_on:
        suffix = " Откроется вечером после 20:00." if body.unlock_evening else ""
        await send_telegram_message(
            partner_id,
            f"🫙 <b>{html.escape(actor)}</b> оставил(а) записку в банке.{suffix}",
        )
    return {
        "note": _note_payload(note, telegram_id),
        "notes": _notes_summary(rows, _now(), telegram_id),
    }


@router.post("/notes/draw")
async def draw_note(identity: Tuple[int, str] = Depends(require_identity)) -> Dict[str, Any]:
    """Тянет случайную записку партнёра и убирает её из банки.

    Свои записки вытянуть нельзя; вытянутая помечается
    ``drawn_at``/``drawn_by``, поэтому счётчик банки уменьшается.
    404 — в банке нет доступных записок партнёра.
    """
    telegram_id, _username = identity
    now = _now()
    with _cursor() as cur:
        pair = _active_pair(cur, telegram_id)
        if pair is None:
            raise HTTPException(status_code=404, detail="Pair not found")
        cur.execute(
            """SELECT * FROM warm_notes
               WHERE pair_id = %s AND author_id <> %s AND drawn_at IS NULL
               ORDER BY created_at DESC""",
            (pair["id"], telegram_id),
        )
        rows = cur.fetchall()
        available = _partner_available_notes(rows, telegram_id, now)
        if not available:
            raise HTTPException(status_code=404, detail="No partner notes")
        note = secrets.choice(available)
        cur.execute(
            """UPDATE warm_notes SET drawn_at = %s, drawn_by = %s
               WHERE id = %s AND drawn_at IS NULL RETURNING *""",
            (now, telegram_id, note["id"]),
        )
        drawn = cur.fetchone()
        if drawn is None:
            raise HTTPException(status_code=409, detail="Note already drawn")
        note = drawn
        cur.execute(
            "SELECT * FROM warm_notes WHERE pair_id = %s ORDER BY created_at DESC",
            (pair["id"],),
        )
        rows = cur.fetchall()
    return {
        "note": _note_payload(note, telegram_id, now),
        "notes": _notes_summary(rows, now, telegram_id),
    }


# ---------------------------------------------------------------------------
# Совместные задания
# ---------------------------------------------------------------------------

@router.get("/tasks")
async def list_tasks() -> Dict[str, Any]:
    """Каталог: 5 категорий, жесты (cute) и задания (common)."""
    content = _content()
    return {
        "categories": [
            {"id": item.get("id", ""), "title": item.get("title", "")}
            for item in content.get("categories") or []
        ],
        "tasks": _catalog(),
    }


@router.post("/tasks/pick")
async def pick_task(
    body: TaskRequest, identity: Tuple[int, str] = Depends(require_identity)
) -> Dict[str, Any]:
    """Выбирает задание из каталога. Повторный pick идемпотентен."""
    telegram_id, _username = identity
    catalog = _catalog_by_id()
    item = catalog.get(body.task_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Task not found")

    with _cursor() as cur:
        pair = _active_pair(cur, telegram_id)
        if pair is None:
            raise HTTPException(status_code=404, detail="Pair not found")
        cur.execute(
            """
            SELECT * FROM pair_tasks
            WHERE pair_id = %s AND task_id = %s AND status IN ('picked', 'pending_confirm')
            ORDER BY id DESC LIMIT 1
            """,
            (pair["id"], body.task_id),
        )
        existing = cur.fetchone()
        if existing is not None:
            return {"task": _task_payload(existing)}
        cur.execute(
            """
            INSERT INTO pair_tasks
                (pair_id, task_id, title, category, kind, status, initiator_id, picked_at)
            VALUES (%s, %s, %s, %s, %s, 'picked', %s, NOW())
            RETURNING *
            """,
            (
                pair["id"],
                item["id"],
                item["title"],
                item["category"],
                item["kind"],
                telegram_id,
            ),
        )
        task = cur.fetchone()
    return {"task": _task_payload(task)}


@router.post("/tasks/complete")
async def complete_task(
    body: TaskRequest, identity: Tuple[int, str] = Depends(require_identity)
) -> Dict[str, Any]:
    """Отмечает задание выполненным — ждём подтверждения партнёра."""
    telegram_id, username = identity
    with _cursor() as cur:
        pair = _active_pair(cur, telegram_id)
        if pair is None:
            raise HTTPException(status_code=404, detail="Pair not found")
        cur.execute(
            """
            SELECT * FROM pair_tasks
            WHERE pair_id = %s AND task_id = %s AND status = 'picked'
            ORDER BY id DESC LIMIT 1 FOR UPDATE
            """,
            (pair["id"], body.task_id),
        )
        task = cur.fetchone()
        if task is None:
            raise HTTPException(status_code=404, detail="Task not found")
        cur.execute(
            "UPDATE pair_tasks SET status = 'pending_confirm', completed_by = %s WHERE id = %s RETURNING *",
            (telegram_id, task["id"]),
        )
        task = cur.fetchone()
        partner_id = _partner_id(pair, telegram_id)
        notifications_on = bool(pair.get("notifications_on", True))
        actor = (username or "Партнёр").strip()
        title = task.get("title", "")

    if notifications_on:
        await send_telegram_message(
            partner_id,
            f"✅ <b>{html.escape(actor)}</b> выполнил(а) задание «{html.escape(title)}». Подтверди, когда увидишь.",
        )
    return {"task": _task_payload(task)}


@router.post("/tasks/confirm")
async def confirm_task(
    body: TaskRequest, identity: Tuple[int, str] = Depends(require_identity)
) -> Dict[str, Any]:
    """Партнёр подтверждает задание: +40 XP каждому и +80 pair_xp."""
    telegram_id, username = identity
    with _cursor() as cur:
        pair = _active_pair(cur, telegram_id)
        if pair is None:
            raise HTTPException(status_code=404, detail="Pair not found")
        cur.execute(
            """
            SELECT * FROM pair_tasks
            WHERE pair_id = %s AND task_id = %s AND status = 'pending_confirm'
            ORDER BY id DESC LIMIT 1 FOR UPDATE
            """,
            (pair["id"], body.task_id),
        )
        task = cur.fetchone()
        if task is None:
            raise HTTPException(status_code=404, detail="Task not found")
        # Подтверждает партнёр, а не тот, кто отметил выполнение: иначе
        # «+40» можно начислить самому себе одним запросом. Для старых
        # pending_confirm без completed_by опираемся на initiator_id.
        completed_by = task.get("completed_by") or task["initiator_id"]
        if int(completed_by) == telegram_id:
            raise HTTPException(status_code=403, detail="Partner must confirm")
        partner_id = _partner_id(pair, telegram_id)

        cur.execute(
            "UPDATE pair_tasks SET status = 'done', done_at = NOW() WHERE id = %s RETURNING *",
            (task["id"],),
        )
        task = cur.fetchone()
        cur.execute(
            "UPDATE pairs SET pair_xp = pair_xp + %s WHERE id = %s RETURNING pair_xp",
            (PAIR_XP_PER_TASK, pair["id"]),
        )
        pair_xp = int((cur.fetchone() or {}).get("pair_xp") or 0)
        cur.execute(
            "UPDATE users SET total_xp = total_xp + %s WHERE telegram_id = ANY(%s)",
            (XP_PER_PARTNER, [pair["user1_id"], pair["user2_id"]]),
        )
        notifications_on = bool(pair.get("notifications_on", True))
        actor = (username or "Партнёр").strip()

    if notifications_on:
        await send_telegram_message(
            partner_id,
            f"🤝 <b>{html.escape(actor)}</b> подтвердил(а) задание. +{XP_PER_PARTNER} XP каждому, +{PAIR_XP_PER_TASK} в копилку пары.",
        )
    return {"task": _task_payload(task), "pair_xp": pair_xp}


@router.post("/tasks/custom")
async def create_custom_task(
    body: CustomTaskRequest, identity: Tuple[int, str] = Depends(require_identity)
) -> Dict[str, Any]:
    """Своё задание. ``for_partner`` сразу назначает его партнёру."""
    telegram_id, username = identity
    with _cursor() as cur:
        pair = _active_pair(cur, telegram_id)
        if pair is None:
            raise HTTPException(status_code=404, detail="Pair not found")
        status_value = "picked" if body.for_partner else "new"
        cur.execute(
            """
            INSERT INTO pair_tasks
                (pair_id, task_id, title, category, kind, status, initiator_id,
                 picked_at, created_at)
            VALUES (%s, %s, %s, 'custom', 'common', %s, %s, NOW(), NOW())
            RETURNING *
            """,
            (
                pair["id"],
                "custom_" + secrets.token_hex(4),
                body.title,
                status_value,
                telegram_id,
            ),
        )
        task = cur.fetchone()
        partner_id = _partner_id(pair, telegram_id)
        notifications_on = bool(pair.get("notifications_on", True))
        actor = (username or "Партнёр").strip()
        title = body.title

    if body.for_partner and notifications_on:
        await send_telegram_message(
            partner_id,
            f"🎯 <b>{html.escape(actor)}</b> придумал(а) для тебя задание: «{html.escape(title)}».",
        )
    return {"task": _task_payload(task)}


@router.get("/questions")
async def list_questions() -> Dict[str, Any]:
    """Колода глубоких вопросов из контента."""
    questions = _content().get("questions") or []
    return {
        "questions": [
            {"id": item.get("id", ""), "text": item.get("text", "")}
            for item in questions
        ]
    }
